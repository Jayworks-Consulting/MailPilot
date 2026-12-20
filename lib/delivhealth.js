// Deliverability health: one score and a short "fix these first" list, built from your domain checks, how your last 30 days went, how clean your list is and how well sending is set up.
import { all, get, getSetting, setSetting, now } from './db.js';
import { safeJson } from './render.js';

const DAY = 86400000, WEEK = 7 * DAY;

// ---------------------------------------------------------------- settings
export const DELIV_DEFAULT = { auto_pause: true, bounce_pause: 2, complaint_pause: 0.1, sunset_days: 0, sunset_min_sends: 3, soft_limit: 3, soft_days: 30 };
export function cleanDelivSettings(x) {
  x = x && typeof x === 'object' ? x : {};
  const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : d; };
  return {
    auto_pause: x.auto_pause !== false, bounce_pause: num(x.bounce_pause, 0.5, 20, DELIV_DEFAULT.bounce_pause), complaint_pause: num(x.complaint_pause, 0.02, 2, DELIV_DEFAULT.complaint_pause),
    sunset_days: [0, 90, 180, 365].includes(Number(x.sunset_days)) ? Number(x.sunset_days) : 0, sunset_min_sends: Math.round(num(x.sunset_min_sends, 2, 10, DELIV_DEFAULT.sunset_min_sends)),
    soft_limit: x.soft_limit === undefined || x.soft_limit === null || x.soft_limit === '' ? DELIV_DEFAULT.soft_limit : Math.round(num(x.soft_limit, 0, 10, DELIV_DEFAULT.soft_limit)),
    soft_days: [7, 14, 30, 60, 90].includes(Number(x.soft_days)) ? Number(x.soft_days) : DELIV_DEFAULT.soft_days,
  };
}
export const delivSettings = () => cleanDelivSettings(safeJson(getSetting('deliv_settings', '{}'), {}));
export const saveDelivSettings = (x) => { const s = cleanDelivSettings(x); setSetting('deliv_settings', JSON.stringify(s)); return s; };

// ---------------------------------------------------------------- what we remember from domain and blocklist checks
export const savedDomains = () => safeJson(getSetting('deliv_domains', '{}'), {});
export function rememberDomain(r) {
  const all_ = savedDomains();
  all_[r.domain] = { at: now(), summary: r.summary, provider: r.provider || null, items: (r.items || []).map(({ id, title, status, detail, fix }) => ({ id, title, status, detail, fix })) };
  const keep = Object.entries(all_).sort((a, b) => b[1].at - a[1].at).slice(0, 30);
  setSetting('deliv_domains', JSON.stringify(Object.fromEntries(keep)));
}
export const savedBlocklist = () => safeJson(getSetting('deliv_blocklist', 'null'), null);
export function rememberBlocklist(results) {
  const listed = results.filter((t) => t.results.some((x) => x.status === 'listed')).map((t) => t.value);
  setSetting('deliv_blocklist', JSON.stringify({ at: now(), checked: results.length, listed }));
}

/** The domains you send from (real accounts only). */
export const sendingDomains = () => [...new Set(all("SELECT from_email, from_extra FROM accounts WHERE type<>'sink'")
  .flatMap((a) => [a.from_email, ...String(a.from_extra || '').split('\n')])
  .map((line) => String(line || '').match(/@([A-Za-z0-9.-]+)/)?.[1]?.toLowerCase()).filter((d) => d && !d.endsWith('.local')))];

// ---------------------------------------------------------------- numbers
const n = (sql, ...p) => get(sql, ...p)?.n || 0;
/** Emails that went out and what happened, per week, newest last. */
export function weeklyTrend(weeks = 8) {
  const t1 = now(), start = t1 - weeks * WEEK, out = Array.from({ length: weeks }, (_, i) => ({ from: start + i * WEEK, sent: 0, bounced: 0, complaints: 0, unsubs: 0, opens: 0 }));
  const at = (t) => Math.min(weeks - 1, Math.floor((t - start) / WEEK));
  for (const r of all("SELECT status, sent_at FROM messages WHERE status IN ('sent','bounced') AND sent_at>=?", start)) { const w = out[at(r.sent_at)]; if (r.status === 'sent') w.sent++; else w.bounced++; }
  for (const r of all("SELECT type, created_at FROM events WHERE type IN ('complaint','unsub','open') AND created_at>=?", start)) { const w = out[at(r.created_at)], k = r.type === 'complaint' ? 'complaints' : r.type === 'unsub' ? 'unsubs' : 'opens'; w[k]++; }
  return out.map((w) => ({ ...w, bounceRate: w.sent + w.bounced ? w.bounced / (w.sent + w.bounced) : null, complaintRate: w.sent ? w.complaints / w.sent : null, unsubRate: w.sent ? w.unsubs / w.sent : null }));
}
/** People who were emailed several times lately and never opened or clicked. */
export function unengaged(days, minSends) {
  const since = now() - days * DAY;
  return n(`SELECT COUNT(*) n FROM contacts c WHERE c.status='subscribed' AND c.created_at<? AND c.email NOT IN (SELECT email FROM suppressions)
    AND (SELECT COUNT(*) FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.sent_at>?)>=?
    AND NOT EXISTS (SELECT 1 FROM events e WHERE e.contact_id=c.id AND e.type IN ('open','click') AND e.created_at>?)`, since, since, minSends, since);
}
/** The same people, as SQL used by the audience (so "skip unengaged" and the counts always agree). */
export const unengagedSql = (days, minSends) => {
  const since = now() - days * DAY;
  return { sql: `(c.created_at<? AND (SELECT COUNT(*) FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.sent_at>?)>=? AND NOT EXISTS (SELECT 1 FROM events e WHERE e.contact_id=c.id AND e.type IN ('open','click') AND e.created_at>?))`, params: [since, since, minSends, since] };
};

// ---------------------------------------------------------------- the score
const grade = (s) => (s >= 85 ? ['excellent', 'Excellent'] : s >= 70 ? ['good', 'Good'] : s >= 50 ? ['work', 'Needs work'] : ['risk', 'At risk']);
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));

export function healthReport({ baseUrl = '' } = {}) {
  const ds = delivSettings(), t30 = now() - 30 * DAY, todo = [];
  const add = (severity, id, title, why, action) => todo.push({ id, severity, title, why, action });
  const accounts = all('SELECT * FROM accounts ORDER BY id'), real = accounts.filter((a) => a.type !== 'sink');

  // ---- 1. authentication
  const domains = sendingDomains(), saved = savedDomains();
  const dom = domains.map((d) => ({ domain: d, checked: !!saved[d], at: saved[d]?.at || null, summary: saved[d]?.summary || 'unchecked', items: (saved[d]?.items || []).map((i) => ({ id: i.id, title: i.title, status: i.status, detail: i.detail || '', fix: i.fix || '' })), provider: saved[d]?.provider || null }));
  let auth = null;
  if (dom.length) {
    auth = clamp(dom.reduce((t, d) => t + ({ ok: 100, warn: 60, fail: 20, unchecked: 35 }[d.summary] ?? 35), 0) / dom.length);
    for (const d of dom) {
      if (!d.checked) add('high', 'auth-' + d.domain, `Check the email setup for ${d.domain}`, 'Gmail and Yahoo reject bulk email that is not signed with SPF, DKIM and DMARC.', { tab: 'auth', label: 'Check it now' });
      else for (const i of d.items.filter((x) => x.status === 'fail' || x.status === 'warn')) add(i.status === 'fail' ? 'high' : 'med', `auth-${d.domain}-${i.id}`, `${i.title} on ${d.domain}: ${i.status === 'fail' ? 'needs fixing' : 'could be better'}`, i.fix || 'See the Email setup tab for the exact record to add.', { tab: 'auth', label: 'See how to fix it' });
    }
  }

  // ---- 2. reputation (last 30 days)
  const sent = n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>?", t30), bounced = n("SELECT COUNT(*) n FROM messages WHERE status='bounced' AND sent_at>?", t30);
  const complaints = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='complaint' AND created_at>?", t30), unsubs = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='unsub' AND created_at>?", t30);
  const bRate = sent + bounced ? bounced / (sent + bounced) : 0, cRate = sent ? complaints / sent : 0, uRate = sent ? unsubs / sent : 0;
  let rep = null;
  if (sent + bounced >= 20) {
    rep = clamp(100 - (bRate < 0.01 ? 0 : bRate < 0.02 ? 15 : bRate < 0.05 ? 45 : 75) - (cRate === 0 ? 0 : cRate <= 0.0005 ? 10 : cRate <= 0.001 ? 30 : 70) - (uRate > 0.02 ? 30 : uRate > 0.01 ? 15 : 0));
    if (bRate >= 0.02) add('high', 'bounces', `Bounce rate is ${(bRate * 100).toFixed(1)}%`, 'Above 2% harms your sender reputation. Verify your list and remove invalid addresses.', { tab: 'list', label: 'Clean the list' });
    else if (bRate >= 0.01) add('med', 'bounces', `Bounce rate is ${(bRate * 100).toFixed(1)}%`, 'Aim for under 1%. Verifying your list usually fixes it.', { tab: 'list', label: 'Verify the list' });
    if (cRate > 0.0005) add('high', 'complaints', `${complaints} spam complaint${complaints === 1 ? '' : 's'} in 30 days`, 'More than 1 in 1,000 is risky. Send only to people who asked, and make unsubscribing easy.', { tab: 'reputation', label: 'See the trend' });
    if (uRate > 0.01) add('med', 'unsubs', `${(uRate * 100).toFixed(1)}% unsubscribed in 30 days`, 'Try sending less often, or to smaller, more relevant groups.', { tab: 'reputation', label: 'See the trend' });
  }

  // ---- 3. the list
  const sub = n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"), v = (s) => n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed' AND verify='" + s + "'");
  const verify = { ok: v('ok'), risky: v('risky'), invalid: v('invalid'), unchecked: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed' AND COALESCE(verify,'')=''") };
  const un90 = unengaged(90, ds.sunset_min_sends), un180 = unengaged(180, ds.sunset_min_sends), un365 = unengaged(365, ds.sunset_min_sends);
  let list = null;
  if (sub) {
    const invalidShare = verify.invalid / sub, riskyShare = verify.risky / sub, uncheckedShare = verify.unchecked / sub, coldShare = un180 / sub;
    list = clamp(100 - invalidShare * 150 - riskyShare * 50 - (uncheckedShare > 0.8 ? 20 : uncheckedShare > 0.4 ? 10 : 0) - (coldShare > 0.3 ? 25 : coldShare > 0.15 ? 12 : 0));
    if (verify.invalid) add('high', 'invalid', `${verify.invalid} invalid address${verify.invalid === 1 ? '' : 'es'} on your list`, 'They will bounce. Stop emailing them with one click.', { tab: 'list', label: 'Remove them' });
    if (uncheckedShare > 0.4 && sub >= 20) add('med', 'unverified', `${verify.unchecked} contacts have never been checked`, 'Verifying finds typos, fake domains and throwaway addresses before they bounce.', { tab: 'list', label: 'Verify the list' });
    if (un180 >= Math.max(10, sub * 0.1) && !ds.sunset_days) add('med', 'sunset', `${un180} people have not opened in 6 months`, 'Mailing people who never engage lowers your inbox placement for everyone. Skip them automatically.', { tab: 'list', label: 'See options' });
  }

  // ---- 4. how sending is set up
  const bl = savedBlocklist(), checks = [];
  const chk = (id, label, weight, ok, applicable, fix) => { checks.push({ id, label, weight, ok: applicable ? ok : null }); if (applicable && !ok) add(fix.severity, 'setup-' + id, fix.title, fix.why, fix.action); };
  chk('account', 'A sending account is connected', 20, real.length > 0, true, { severity: 'high', title: 'Connect a sending account', why: 'Nothing can be sent until you add one.', action: { route: '#/settings', label: 'Open Settings' } });
  chk('login', 'Every account signs in', 15, !real.some((a) => a.auth_error), real.length > 0, { severity: 'high', title: 'A sending account cannot sign in', why: 'Its campaigns are paused until the username or password is fixed.', action: { route: '#/settings', label: 'Fix it' } });
  chk('address', 'Your business address is in every footer', 15, !!getSetting('company_address'), true, { severity: 'med', title: 'Add your business address', why: 'Anti-spam laws (like CAN-SPAM) require a postal address in every marketing email.', action: { route: '#/settings', label: 'Add it' } });
  chk('url', 'Tracking and unsubscribe links work for everyone', 15, !/localhost|127\.0\.0\.1|\[::1\]/i.test(baseUrl || 'http://localhost'), true, { severity: 'med', title: 'Your public web address is still “localhost”', why: 'Unsubscribe and tracking links only work on this computer, so recipients cannot opt out.', action: { route: '#/settings', label: 'Set the address' } });
  chk('blocklist', 'Not listed on a public blocklist', 15, !!bl && now() - bl.at < 30 * DAY && !bl.listed.length, real.length > 0, { severity: bl?.listed?.length ? 'high' : 'low', title: bl?.listed?.length ? `Listed on a blocklist: ${bl.listed.join(', ')}` : 'Check the blocklists', why: bl?.listed?.length ? 'Being listed sends mail to spam. Follow each list’s removal steps.' : 'Takes seconds and catches the most common cause of junk-folder delivery.', action: { tab: 'blocklists', label: bl?.listed?.length ? 'See details' : 'Check now' } });
  const young = real.filter((a) => n('SELECT COUNT(*) n FROM messages WHERE account_id=? AND status=\'sent\'', a.id) < 500 && !a.warmup);
  chk('warmup', 'New accounts are warming up', 15, young.length === 0, real.some((a) => n('SELECT COUNT(*) n FROM messages WHERE account_id=? AND status=\'sent\'', a.id) < 500), { severity: 'med', title: `Turn on warm-up for ${young.map((a) => a.name).slice(0, 2).join(', ')}`, why: 'A new sender that suddenly sends a lot looks like spam. Warm-up raises the daily limit gradually.', action: { tab: 'sending', label: 'Set up warm-up' } });
  chk('alert', 'You are emailed when something needs attention', 5, !!getSetting('alert_email'), true, { severity: 'low', title: 'Add an alert email', why: 'Be told right away about login problems and paused campaigns.', action: { route: '#/settings', label: 'Add it' } });
  const wTotal = checks.filter((c) => c.ok !== null).reduce((t, c) => t + c.weight, 0), setup = wTotal ? clamp(checks.filter((c) => c.ok).reduce((t, c) => t + c.weight, 0) / wTotal * 100) : null;

  // ---- put it together
  const parts = [{ id: 'auth', label: 'Email setup (SPF, DKIM, DMARC)', weight: 30, score: auth, note: auth === null ? 'Connect a sending account first' : dom.every((d) => d.checked) ? `${dom.length} domain${dom.length === 1 ? '' : 's'} checked` : 'Not checked yet' },
    { id: 'reputation', label: 'Sending reputation (30 days)', weight: 30, score: rep, note: rep === null ? 'Not enough sending yet (needs about 20 emails)' : `${(bRate * 100).toFixed(1)}% bounced · ${(cRate * 100).toFixed(2)}% complaints` },
    { id: 'list', label: 'List quality', weight: 20, score: list, note: list === null ? 'No contacts yet' : `${verify.invalid} invalid · ${verify.risky} risky · ${verify.unchecked} unchecked` },
    { id: 'setup', label: 'Sending set-up', weight: 20, score: setup, note: `${checks.filter((c) => c.ok).length} of ${checks.filter((c) => c.ok !== null).length} checks pass` }];
  const have = parts.filter((p) => p.score !== null), wsum = have.reduce((t, p) => t + p.weight, 0);
  const score = have.length ? clamp(have.reduce((t, p) => t + p.score * p.weight, 0) / wsum) : null;
  const [gid, glabel] = score === null ? ['none', 'Not enough information yet'] : grade(score);
  const order = { high: 0, med: 1, low: 2 };
  todo.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    score, grade: gid, label: glabel, parts, todo: todo.slice(0, 10), settings: ds, domains: dom, setup: checks,
    month: { sent, bounced, complaints, unsubs, bounceRate: bRate, complaintRate: cRate, unsubRate: uRate },
    list: { subscribed: sub, verify, unengaged: { d90: un90, d180: un180, d365: un365 }, suppressed: n('SELECT COUNT(*) n FROM suppressions') },
    blocklist: bl,
  };
}
