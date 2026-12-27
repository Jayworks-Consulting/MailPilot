// Background sender: schedules campaigns, advances automations, sends queued messages at the configured pace.
import { all, get, run, tx, now, getSetting, setSetting, suppress, currentWs, forEachWorkspace, maintenance, breathe, optimize, db } from './db.js';
import { checkClient, isPaused } from './clientguard.js';
import { record } from './activity.js';
import { scanAll } from './bounces.js';
import { segmentWhere } from './segments.js';
import { buildEmail, newToken, safeJson, utmOf } from './render.js';
import { replyOf } from './reply.js';
import { senderFor, checkFrom, parseHeaders } from './sender.js';
import { sendMail, friendlyError, isAuthError, isSenderProblem, isPolicyRefusal, verifyAccount } from './mail.js';
import { approvalOk, NEEDS_APPROVAL } from './approvals.js';
import { enrollInAutomations, preDelay, advanceAutomations, runDateTriggers } from './automations.js';
import { runReportSchedule } from './reportSchedule.js';
import { emit } from './bus.js';
import { delivSettings, unengagedSql } from './delivhealth.js';
import { alertAllowed, bccSettings } from './prefs.js';
import { archiveSettings } from './archive.js';
import { recordSoft } from './softbounce.js';
import { processTexts } from './texts.js';
import { checkConditionals } from './conditions.js';
import { runWatch, watchOn } from './domainwatch.js';

const TICK_MS = 700, MAX_PER_TICK = 100;
const nextAt = new Map(); // client:account -> when that account may send its next email
let busy = false;

/** Public web address: what you saved in Settings, else what the hosting platform tells us, else localhost. */
export const envPublicUrl = () => {
  const e = process.env;
  const u = e.MAILPILOT_PUBLIC_URL || e.RENDER_EXTERNAL_URL || (e.FLY_APP_NAME ? `https://${e.FLY_APP_NAME}.fly.dev` : '') || (e.RAILWAY_PUBLIC_DOMAIN ? `https://${e.RAILWAY_PUBLIC_DOMAIN}` : '');
  return /^https?:\/\/\S+$/i.test(u || '') ? u.replace(/\/$/, '') : '';
};
export const baseUrl = () => getSetting('base_url') || envPublicUrl() || `http://localhost:${process.env.PORT || 3417}`;

export function resolveAudience(aud, columns = 'c.*') {   // ask for fewer columns when only who matters: much faster for a large list
  aud = typeof aud === 'string' ? safeJson(aud, {}) : aud || {};
  // a damaged exclusion must never be read as "exclude nobody"
  for (const k of ['lists', 'segments', 'excludeLists', 'excludeSegments', 'tags']) if (aud[k] != null && !Array.isArray(aud[k])) throw Object.assign(new Error('That audience is not in the expected format. Choose it again.'), { status: 400 });
  if (!aud.all && !aud.lists?.length && !aud.segments?.length) return [];
  const where = ["c.status='subscribed'", 'c.email NOT IN (SELECT email FROM suppressions)'];
  const params = [];
  if (!aud.all) {
    const ors = [];
    if (aud.lists?.length) { ors.push(`c.id IN (SELECT lm.contact_id FROM list_members lm WHERE lm.list_id IN (${aud.lists.map(() => '?').join(',')}) AND NOT EXISTS (SELECT 1 FROM list_optouts o WHERE o.contact_id=lm.contact_id AND o.list_id=lm.list_id))`); params.push(...aud.lists); }
    for (const id of aud.segments || []) {
      const seg = get('SELECT * FROM segments WHERE id=?', id);
      if (seg) { const w = segmentWhere(seg); ors.push(`(${w.sql})`); params.push(...w.params); }
    }
    where.push(ors.length ? `(${ors.join(' OR ')})` : '0');
  }
  if (aud.excludeLists?.length) {
    where.push(`c.id NOT IN (SELECT contact_id FROM list_members WHERE list_id IN (${aud.excludeLists.map(() => '?').join(',')}))`);
    params.push(...aud.excludeLists);
  }
  for (const id of aud.excludeSegments || []) {
    const seg = get('SELECT * FROM segments WHERE id=?', id);
    if (seg) { const w = segmentWhere(seg); where.push(`NOT (${w.sql})`); params.push(...w.params); }
  }
  const ds = delivSettings();
  if (ds.sunset_days) { const u = unengagedSql(ds.sunset_days, ds.sunset_min_sends); where.push(`NOT ${u.sql}`); params.push(...u.params); }
  let rows = all(`SELECT ${columns} FROM contacts c WHERE ${where.join(' AND ')} ORDER BY c.id`, ...params);
  if (aud.tags?.length) {
    const want = aud.tags.map((t) => t.toLowerCase());
    rows = rows.filter((r) => {
      const have = (r.tags || '').toLowerCase().split(',').map((x) => x.trim());
      return want.some((t) => have.includes(t));
    });
  }
  return rows;
}

/** Throws what stops this campaign from going out. Asked when Send is pressed, and again when a scheduled time arrives. */
function checkSendable(c) {
  const no = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
  if (!c.account_id || !get('SELECT 1 x FROM accounts WHERE id=?', c.account_id)) no('Choose a sending account first.');
  if (!c.subject.trim()) no('Add a subject line first.');
  if (!(c.mode === 'text' ? c.text : c.html).trim()) no('The email body is empty.');
  { const bad = [c.subject, c.subject_b, c.mode === 'text' ? c.text : c.html, c.text].flatMap((x) => checkConditionals(x))[0]; if (bad) no('Fix the conditional content first: ' + bad); }
  parseHeaders(c.headers);
  if (c.from_addr) checkFrom(get('SELECT * FROM accounts WHERE id=?', c.account_id), c.from_addr);
  if (!approvalOk(c)) throw Object.assign(new Error(NEEDS_APPROVAL), { status: 409 });
}

export function startCampaign(id, scheduledAt) {
  const c = get('SELECT * FROM campaigns WHERE id=?', id);
  if (!c) throw new Error('Campaign not found');
  checkSendable(c);
  if (scheduledAt && scheduledAt > now() + 5000) {
    run("UPDATE campaigns SET status='scheduled', scheduled_at=? WHERE id=?", scheduledAt, id);
  } else {
    run("UPDATE campaigns SET status='sending', scheduled_at=NULL WHERE id=?", id);
    materialize(id);
  }
}

// ---- send-time optimisation: learn each person's usual "open hour" from their history
function openHours() {
  const per = new Map(), global = new Array(24).fill(0);
  let total = 0;
  for (const r of all("SELECT contact_id, created_at FROM events WHERE type='open'")) {
    const h = new Date(r.created_at).getHours();
    if (!per.has(r.contact_id)) per.set(r.contact_id, new Array(24).fill(0));
    per.get(r.contact_id)[h]++; global[h]++; total++;
  }
  return { per, global, total };
}
const modeHour = (arr) => { const m = Math.max(...arr); return arr.indexOf(m); };
export function bestSendAt(contactId, oh) {
  const mine = oh.per.get(contactId);
  let hour = null;
  if (mine && mine.reduce((a, b) => a + b, 0) >= 2) hour = modeHour(mine);
  else if (oh.total >= 30) hour = modeHour(oh.global);
  if (hour === null) return now();
  const t = new Date();
  if (t.getHours() === hour) return now();
  t.setHours(hour, Math.floor(Math.random() * 60), 0, 0);
  return t.getTime() <= now() ? t.getTime() + 86400000 : t.getTime();
}
export function sendTimeInfo(audience) {
  const people = resolveAudience(audience), oh = openHours();
  const withHistory = people.filter((p) => (oh.per.get(p.id) || []).reduce((a, b) => a + b, 0) >= 2).length;
  return { total: people.length, withHistory, fallbackHour: oh.total >= 30 ? modeHour(oh.global) : null };
}

const QUEUE_BATCH = 1000;
const queuing = new Set(); // client:campaign whose emails are being queued right now

/** Queue a campaign's emails. A large audience goes in batches: the first at once, the rest in the background.
 *  campaigns.queuing stays 1 until all are in, so a half-queued campaign is never taken for finished and is
 *  completed after a restart. */
function materialize(id) {
  const c = get('SELECT * FROM campaigns WHERE id=?', id);
  const people = resolveAudience(c.audience, 'c.id, c.tags');
  const ab = !!(c.subject_b || '').trim();
  const auto = ab && c.ab_auto;
  const oh = c.send_optimized ? openHours() : null;
  // queuing already 1: a restart stopped the queuing halfway. What was queued stays as drawn, only the rest is added.
  const resume = !!c.queuing;
  let list = [], testN = 0, offset = 0;
  const insert = (from) => {
    for (let i = from; i < Math.min(list.length, from + QUEUE_BATCH); i++) {
      const p = list[i];
      const held = auto && i >= testN;
      const variant = auto ? (held ? 'A' : (offset + i) % 2 ? 'B' : 'A') : ab && (offset + i) % 2 ? 'B' : 'A';
      const at = held ? 0 : oh ? bestSendAt(p.id, oh) : now();
      run(`INSERT INTO messages(campaign_id,contact_id,account_id,status,variant,token,created_at,send_at)
           VALUES(?,?,?,?,?,?,?,?)`, id, p.id, c.account_id, held ? 'held' : 'queued', variant, newToken(), now(), at);
    }
  };
  tx(() => {
    if (!resume) run("DELETE FROM messages WHERE campaign_id=? AND status IN ('queued','held')", id);
    const rows = all('SELECT contact_id, status FROM messages WHERE campaign_id=?', id), have = new Set(rows.map((r) => r.contact_id));
    list = people.filter((p) => !have.has(p.id));
    if (auto) list = list.sort(() => Math.random() - 0.5); // random test group
    offset = resume ? rows.length : 0;
    // the test group is a share of everyone, so after a restart only what is still missing from it is drawn
    const total = offset + list.length, drawn = resume ? rows.filter((r) => r.status !== 'held').length : 0;
    testN = auto ? Math.min(list.length, Math.max(0, Math.max(2, Math.ceil(total * Math.min(50, Math.max(5, c.ab_pct || 20)) / 100)) - drawn)) : list.length;
    insert(0);
    run("UPDATE campaigns SET ab_winner='', ab_decide_at=NULL, queuing=1 WHERE id=?", id);
  });
  const finish = () => {
    run('UPDATE campaigns SET queuing=0 WHERE id=?', id);
    if (!get("SELECT 1 x FROM messages WHERE campaign_id=? AND status IN ('queued','held')", id)) {
      run("UPDATE campaigns SET status='sent', sent_at=? WHERE id=? AND status='sending'", now(), id);
    }
  };
  if (list.length <= QUEUE_BATCH) return finish();
  const key = currentWs() + ':' + id;
  queuing.add(key);
  (async () => {
    for (let from = QUEUE_BATCH; from < list.length; from += QUEUE_BATCH) {
      await breathe();
      if (maintenance.on) return;           // the worker picks it up again afterwards
      const status = get('SELECT status FROM campaigns WHERE id=?', id)?.status;
      if (status !== 'sending' && status !== 'paused') break;   // cancelled or deleted meanwhile
      tx(() => insert(from));
    }
    finish();
  })().catch((e) => console.error('[queue]', e.message)).finally(() => queuing.delete(key));
}

// ---- A/B auto-winner: after the test group is sent and the wait is over, send the better subject to everyone else
function decideWinners() {
  for (const c of all("SELECT * FROM campaigns WHERE status='sending' AND ab_auto=1 AND COALESCE(ab_winner,'')='' AND COALESCE(queuing,0)=0")) {
    if (!get("SELECT 1 x FROM messages WHERE campaign_id=? AND status='held'", c.id)) continue;
    if (get("SELECT 1 x FROM messages WHERE campaign_id=? AND status='queued'", c.id)) continue; // test group still sending
    if (!c.ab_decide_at) { run('UPDATE campaigns SET ab_decide_at=? WHERE id=?', now() + (c.ab_hours || 4) * 3600000, c.id); continue; }
    if (now() < c.ab_decide_at) continue;
    const rate = (v) => {
      const sent = get("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent' AND variant=?", c.id, v).n;
      const opened = get("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type='open' AND m.variant=?", c.id, v).n;
      return sent ? opened / sent : 0;
    };
    const winner = rate('B') > rate('A') ? 'B' : 'A'; // ties (or no tracking data) keep subject A
    const oh = c.send_optimized ? openHours() : null;
    tx(() => {
      run("UPDATE campaigns SET ab_winner=? WHERE id=?", winner, c.id);
      for (const m of all("SELECT id, contact_id FROM messages WHERE campaign_id=? AND status='held'", c.id))
        run("UPDATE messages SET status='queued', variant=?, send_at=? WHERE id=?", winner, oh ? bestSendAt(m.contact_id, oh) : now(), m.id);
    });
  }
}

export { enrollInAutomations, advanceAutomations };
export const delayMs = preDelay;

export function warmupDay(acc) { return acc.warmup ? Math.floor((now() - (acc.warmup_start || now())) / 86400000) + 1 : 0; }
export function warmupCap(acc) { return acc.warmup ? Math.round(20 * Math.pow(1.35, warmupDay(acc) - 1)) : null; }
export function effectiveCap(acc) {
  const w = warmupCap(acc), d = acc.daily_limit > 0 ? acc.daily_limit : null;
  return w && d ? Math.min(w, d) : w ?? d ?? 0; // 0 = unlimited
}
export function sentToday(accountId) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  return get("SELECT COUNT(*) n FROM messages WHERE account_id=? AND status='sent' AND sent_at>=?", accountId, d.getTime()).n;
}

export function nextReady() {   // exported for the tests
  run("UPDATE messages SET status='failed', error='Sending account was deleted' WHERE status='queued' AND (account_id IS NULL OR account_id NOT IN (SELECT id FROM accounts))");
  let best = null;
  // each account is looked at on its own, so one that has reached its limit does not hold back the others
  for (const acc of all('SELECT * FROM accounts')) {
    if (acc.auth_error) continue; // wrong login: do not hammer the server until it is fixed
    if (now() < (nextAt.get(currentWs() + ':' + acc.id) || 0)) continue;
    const cap = effectiveCap(acc);
    if (cap > 0 && sentToday(acc.id) >= cap) continue;
    const m = get(`SELECT m.*, c.status AS camp_status FROM messages m LEFT JOIN campaigns c ON c.id=m.campaign_id
                   WHERE m.status='queued' AND m.account_id=? AND m.send_at<=? AND (m.campaign_id IS NULL OR c.status='sending') ORDER BY m.id LIMIT 1`, acc.id, now());
    if (m && (!best || m.id < best.m.id)) best = { m, acc };
  }
  return best;
}

export async function deliver(m, acc) {
  const contact = get('SELECT * FROM contacts WHERE id=?', m.contact_id);
  if (!contact || contact.status !== 'subscribed' || get('SELECT 1 x FROM suppressions WHERE email=?', contact.email)) {
    run("UPDATE messages SET status='skipped', error='Contact unsubscribed, suppressed or removed' WHERE id=?", m.id);
    return;
  }
  let tpl, trackO = 1, trackC = 1, utm = null, files = [];
  const loadFiles = (rows) => rows.map((r) => ({ filename: r.name, contentType: r.type || 'application/octet-stream', content: Buffer.from(r.data) }));
  if (m.campaign_id) {
    const c = get('SELECT * FROM campaigns WHERE id=?', m.campaign_id);
    tpl = c; trackO = c.track_opens; trackC = c.track_clicks; utm = utmOf(c);
    files = loadFiles(all("SELECT name,type,data FROM attachments WHERE scope='campaign' AND owner_id=? ORDER BY id", m.campaign_id));
  } else {
    const a = get('SELECT * FROM automations WHERE id=?', m.automation_id);
    tpl = safeJson(a.steps, [])[m.step_index];
    if (!tpl || (tpl.type && tpl.type !== 'email')) { run("UPDATE messages SET status='skipped', error='That step is no longer an email' WHERE id=?", m.id); return; }
    tpl = { mode: 'html', ...tpl };
    const ids = (tpl.attach_ids || []).map(Number).filter(Boolean);
    if (ids.length) files = loadFiles(all(`SELECT name,type,data FROM attachments WHERE scope='automation' AND owner_id=? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, m.automation_id, ...ids));
  }
  const rp = replyOf(tpl, acc);
  const built = buildEmail(tpl, contact, {
    baseUrl: baseUrl(), token: m.token, variant: m.variant, trackOpens: !!trackO, trackClicks: !!trackC, utm, noReply: rp.noReply,
    address: getSetting('company_address'), viewLine: archiveSettings().view_link ? archiveSettings().view_text : '',
  });
  // a hidden copy for the client: every email, or just the first few of each campaign / automation step
  let bcc = [];
  const B = bccSettings();
  if (B.enabled && (m.campaign_id ? B.campaigns : B.automations)) {
    const sentSoFar = B.scope === 'all' ? 0 : (m.campaign_id ? get("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", m.campaign_id) : get("SELECT COUNT(*) n FROM messages WHERE automation_id=? AND step_index=? AND status='sent'", m.automation_id, m.step_index)).n;
    if (B.scope === 'all' || sentSoFar < B.sample) bcc = B.emails.filter((e) => e !== contact.email.toLowerCase());
  }
  const sender = senderFor(acc, tpl.from_addr);      // campaigns may use another of the account's From addresses
  let extra = {};
  try { extra = parseHeaders(tpl.headers); } catch { /* checked when saved; a bad line from elsewhere is left out */ }
  const unsubMail = sender.from_email ? `<mailto:${sender.from_email}?subject=unsubscribe>, ` : '';
  try {
    const params = {
      to: contact.email, subject: built.subject, html: built.html, text: built.text,
      meta: { token: m.token }, attachments: files, replyTo: rp.replyTo,
      headers: { ...extra, ...rp.headers, 'List-Unsubscribe': `${unsubMail}<${built.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    };
    try { await sendMail(sender, bcc.length ? { ...params, bcc } : params); }
    catch (e) {
      // a refused Bcc address must never be mistaken for a bad recipient: send again without the copy and say so
      if (!bcc.length || isAuthError(e) || !(e.responseCode >= 500 || e.command === 'RCPT TO')) throw e;
      await sendMail(sender, params);
      setSetting('bcc_last_error', JSON.stringify({ at: now(), message: friendlyError(e) }));
    }
    run("UPDATE messages SET status='sent', sent_at=?, error=NULL WHERE id=?", now(), m.id);
  } catch (e) {
    if (isAuthError(e)) {                       // wrong username/password: stop, alert, keep the email queued
      onAuthFailure(acc, friendlyError(e));
      run('UPDATE messages SET send_at=? WHERE id=?', now() + 300000, m.id);
      return;
    }
    if (isSenderProblem(e)) {                   // our setup is being refused, not this person: keep the email, stop the campaign, say why
      run('UPDATE messages SET send_at=?, error=? WHERE id=?', now() + 3600000, friendlyError(e), m.id);
      const why = `Paused: the mail server is refusing to send from “${acc.name}”. It said: ${friendlyError(e).slice(0, 200)}. No contact was marked as bounced. Fix the sending account, then press Resume.`;
      if (m.campaign_id && run("UPDATE campaigns SET status='paused', pause_reason=? WHERE id=? AND status='sending'", why, m.campaign_id).changes) notifyOwner('A campaign was paused', why, 'paused').catch(() => {});
      nextAt.set(currentWs() + ':' + acc.id, now() + 60000);
      return;
    }
    const permanent = e.responseCode >= 550 && e.responseCode <= 554 && e.command === 'RCPT TO' && !isPolicyRefusal(e);
    // the server was never reached, so nothing was sent and it is safe to keep trying for about a day
    const unreachable = ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS'].includes(e.code) && (!e.command || e.command === 'CONN') && !e.timedOut;
    const transient = ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EAUTH', 'EDNS'].includes(e.code) || (e.responseCode >= 400 && e.responseCode < 500);
    if (permanent) {
      // sent_at is when it was tried: reports only count bounces that have one
      run("UPDATE messages SET status='bounced', sent_at=?, error=? WHERE id=?", now(), friendlyError(e), m.id);
      run("UPDATE contacts SET status='bounced' WHERE id=?", m.contact_id);
      suppress(contact.email, 'bounce');
    } else if (unreachable && m.attempts < 30) {
      run('UPDATE messages SET attempts=attempts+1, send_at=?, error=? WHERE id=?', now() + 60000 * Math.min(60, m.attempts < 2 ? m.attempts + 1 : 2 ** m.attempts), friendlyError(e), m.id);
      nextAt.set(currentWs() + ':' + acc.id, now() + 30000);   // do not run through the whole queue against a server that is down
    } else if (transient && m.attempts < 2) {
      run('UPDATE messages SET attempts=attempts+1, send_at=?, error=? WHERE id=?', now() + 60000 * (m.attempts + 1), friendlyError(e), m.id);
    } else {
      run("UPDATE messages SET status='failed', error=? WHERE id=?", friendlyError(e), m.id);
      if (e.command === 'RCPT TO' && e.responseCode >= 400 && e.responseCode < 500) recordSoft(m.contact_id, { messageId: m.id, reason: friendlyError(e), source: 'sending' });   // the receiving server kept saying "not now"
    }
  }
}

export const LIMITS = { bounce: 0.02, bounceMin: 50, complaint: 0.001, complaintMin: 3 };
function guardCampaigns() {
  const ds = delivSettings();
  if (!ds.auto_pause) return;
  const L = { bounce: ds.bounce_pause / 100, bounceMin: LIMITS.bounceMin, complaint: ds.complaint_pause / 100, complaintMin: LIMITS.complaintMin };
  for (const c of all("SELECT id, name FROM campaigns WHERE status='sending' AND COALESCE(pause_reason,'')<>'override'")) {
    const n = (sql) => get(sql, c.id).n;
    const sent = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'");
    const bounced = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='bounced'");
    const complaints = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='complaint'");
    const processed = sent + bounced;
    let why = '';
    if (processed >= L.bounceMin && bounced / processed > L.bounce)
      why = `Auto-paused: ${bounced} of ${processed} emails bounced (${(bounced / processed * 100).toFixed(1)}%). Over ${ds.bounce_pause}% damages your sender reputation. Clean your list (Deliverability → Verify contacts) before resuming.`;
    else if (complaints >= L.complaintMin && complaints / Math.max(sent, 1) > L.complaint)
      why = `Auto-paused: ${complaints} spam complaints on ${sent} emails. Above ${ds.complaint_pause}% is risky. Review your audience and content before resuming.`;
    if (why) { run("UPDATE campaigns SET status='paused', pause_reason=? WHERE id=?", why, c.id); record({ who: 'MailPilot', role: 'system', ws: currentWs(), action: 'Paused a campaign automatically', detail: `“${c.name}”` }); notifyOwner(`Paused: “${c.name}”`, why + '\r\n\r\nOpen MailPilot, go to Campaigns and look at it before you resume.', 'paused').catch(() => {}); }
  }
}

// ---- account sign-in health: detect wrong username/password, stop sending, tell the user
export function onAuthFailure(acc, msg) {
  const fresh = get('SELECT auth_error FROM accounts WHERE id=?', acc.id);
  const had = fresh && fresh.auth_error;
  run('UPDATE accounts SET auth_error=?, auth_error_at=? WHERE id=?', msg, now(), acc.id);
  run("UPDATE campaigns SET status='paused', pause_reason=? WHERE account_id=? AND status='sending'",
    `Sign-in failed for account “${acc.name}”: wrong username or password. Fix it in Settings and this campaign resumes automatically.`, acc.id);
  if (!had) alertEmail(acc, msg).catch(() => {});
}
export function clearAuthError(accountId) {
  const a = get('SELECT auth_error FROM accounts WHERE id=?', accountId);
  if (!a || !a.auth_error) return;
  run("UPDATE accounts SET auth_error='', auth_error_at=NULL WHERE id=?", accountId);
  run("UPDATE campaigns SET status='sending', pause_reason='' WHERE account_id=? AND status='paused' AND pause_reason LIKE 'Sign-in failed%'", accountId);
}
export async function recheckAccount(id) {
  const acc = get('SELECT * FROM accounts WHERE id=?', id);
  if (!acc || acc.type === 'sink') return;
  const r = await verifyAccount(acc);
  if (r.ok) clearAuthError(id); else if (r.auth) onAuthFailure(acc, r.message);
}
async function healthCheck() {
  for (const a of all("SELECT id FROM accounts WHERE type<>'sink' AND COALESCE(auth_error,'')='' AND COALESCE(pass,'')<>''")) await recheckAccount(a.id).catch(() => {});
}
async function alertEmail(acc, msg) {
  const to = getSetting('alert_email');
  if (!to || !alertAllowed('login')) return;
  const other = get("SELECT * FROM accounts WHERE id<>? AND type<>'sink' AND COALESCE(auth_error,'')='' ORDER BY id LIMIT 1", acc.id);
  if (!other) return;
  await sendMail(other, { to, subject: `MailPilot: sign-in failed for “${acc.name}”`, text: `MailPilot could not sign in to the account “${acc.name}” (${acc.from_email}).\r\n\r\n${msg}\r\n\r\nSending from this account is paused. Open MailPilot → Settings, correct the username/password, and press Test. Paused campaigns resume automatically.` });
}

/** Email the owner (the "Email me when something needs attention" address) using any working account of this client. */
export async function notifyOwner(subject, text, kind = 'general') {
  const to = getSetting('alert_email');
  if (!to || !alertAllowed(kind)) return;
  const acc = get("SELECT * FROM accounts WHERE type<>'sink' AND COALESCE(auth_error,'')='' ORDER BY id LIMIT 1");
  if (!acc) return;
  await sendMail(acc, { to, subject, text });
}

function finishCampaigns() {
  for (const c of all("SELECT id FROM campaigns WHERE status='sending' AND COALESCE(queuing,0)=0")) {
    if (!get("SELECT 1 x FROM messages WHERE campaign_id=? AND status IN ('queued','held')", c.id)) {
      run("UPDATE campaigns SET status='sent', sent_at=? WHERE id=?", now(), c.id);
      const nm = get('SELECT name FROM campaigns WHERE id=?', c.id)?.name || '';
      emit('campaign_sent', { campaign_id: c.id, campaign: nm });
      const k = (st) => get('SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status=?', c.id, st).n;
      notifyOwner(`Finished: “${nm}”`, `“${nm}” has finished sending.\r\n\r\nSent: ${k('sent')}\r\nBounced: ${k('bounced')}\r\nFailed: ${k('failed')}\r\n\r\nOpen MailPilot and go to Campaigns for the results.`, 'finished').catch(() => {});
    }
  }
}

// Each account keeps its own pace. The worker only wakes every 700 ms, so an account that is due for several emails
// since the last wake sends them now; without that, no account could ever go faster than one email per wake.
// At most one wake's worth is caught up, so a quiet spell is never followed by a flood.
export function paced(acc, t = now()) {
  const k = currentWs() + ':' + acc.id, gap = 60000 / Math.max(1, acc.per_minute || 30);
  nextAt.set(k, Math.max(nextAt.get(k) || 0, t - TICK_MS) + gap);
  return nextAt.get(k);
}

async function tickOne(w) {
  try {
    for (const c of all("SELECT * FROM campaigns WHERE status='scheduled' AND scheduled_at<=?", now())) {
      // it may have been edited, or its account or list removed, since it was scheduled
      try { checkSendable(c); if (!resolveAudience(c.audience, 'c.id, c.tags').length) throw new Error('nobody in the audience can be emailed.'); }
      catch (e) {
        run("UPDATE campaigns SET status='draft', scheduled_at=NULL, pause_reason=? WHERE id=?", 'Not sent: ' + e.message, c.id);
        notifyOwner(`Not sent: “${c.name}”`, `The scheduled email “${c.name}” was not sent: ${e.message}\r\n\r\nOpen MailPilot, go to Campaigns, fix it and schedule it again.`, 'paused').catch(() => {});
        continue;
      }
      run("UPDATE campaigns SET status='sending' WHERE id=?", c.id);
      materialize(c.id);
    }
    for (const c of all("SELECT id FROM campaigns WHERE queuing=1 AND status IN ('sending','paused')")) if (!queuing.has(currentWs() + ':' + c.id)) materialize(c.id);   // interrupted by a restart
    try { runDateTriggers(); } catch (e) { console.error('[dates]', e.message); }
    if (now() - (schedCheck.get(currentWs()) || 0) > SCHED_EVERY) { schedCheck.set(currentWs(), now()); runReportSchedule(baseUrl()).catch((e) => console.error('[report email]', e.message)); }
    advanceAutomations();
    try { await processTexts({ baseUrl: baseUrl(), secret: getSetting('webhook_secret'), resolve: resolveAudience }); } catch (e) { console.error('[texts]', e.message); }
    decideWinners();
    // look at the numbers BEFORE sending anything more, so a client that is already over its limit never sends one extra
    guardCampaigns();
    const stopped = checkClient();
    if (stopped) notifyOwner(`Sending paused${w?.name ? ' for ' + w.name : ''}`, stopped + '\r\n\r\nNothing is lost: emails stay queued. Open MailPilot, look at the Deliverability page, and press Resume when you are happy.', 'paused').catch(() => {});
    for (let i = 0; i < MAX_PER_TICK; i++) {
      const r = isPaused() ? null : nextReady();                  // a client that was paused automatically sends nothing until the admin resumes
      if (!r) break;
      paced(r.acc);
      await deliver(r.m, r.acc);
    }
    finishCampaigns();
  } catch (e) {
    console.error('[worker]', e);
  }
}

export const workerIsBusy = () => busy;
const schedCheck = new Map(); // client -> time of the last report-schedule check
const SCHED_EVERY = Number(process.env.MAILPILOT_SCHED_CHECK_MS) || 600000;

async function tick() {
  if (busy || maintenance.on) return;
  busy = true;
  try { await forEachWorkspace(tickOne); } catch (e) { console.error('[worker]', e); } finally { busy = false; }
}

export function startWorker() {
  setInterval(tick, TICK_MS);
  setInterval(() => { if (!maintenance.on) forEachWorkspace(() => optimize(db)).catch(() => {}); }, 3600 * 1000).unref();
  const scanEveryone = () => maintenance.on ? Promise.resolve() : forEachWorkspace(() => scanAll().catch((e) => console.error('[bounces]', e.message)));
  setInterval(scanEveryone, 10 * 60 * 1000);
  setTimeout(() => scanEveryone().catch(() => {}), 30000);
  const checkEveryone = () => (maintenance.on ? Promise.resolve() : forEachWorkspace(() => healthCheck()));
  setInterval(() => checkEveryone().catch(() => {}), 30 * 60 * 1000);
  setTimeout(() => checkEveryone().catch(() => {}), 90000);
  const watchEveryone = () => (maintenance.on ? Promise.resolve() : forEachWorkspace(() => (watchOn() ? runWatch({ notify: (s, t) => notifyOwner(s, t, 'domainwatch') }).catch(() => {}) : null)));
  setInterval(() => watchEveryone().catch(() => {}), 24 * 3600 * 1000).unref?.();   // once a day, your email setup is checked again
  setTimeout(() => watchEveryone().catch(() => {}), 10 * 60 * 1000).unref?.();
}
