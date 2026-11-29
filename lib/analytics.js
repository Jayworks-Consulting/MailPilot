// Email analytics: one call returns everything the Analytics screen shows, for the CURRENT client.
// Definitions are the same as the rest of MailPilot (see report.js):
//   delivered = sent and not bounced; opens / clicks / unsubscribes = unique emails, counted for the emails SENT in the period
//   (so a rate can never go over 100%). Charts and the "when do people read" map use the time of the event itself.
import { all, get } from './db.js';
import { rangeFromQuery } from './report.js';
import { geoStatus } from './geo.js';

const HOUR = 3600000, DAY = 86400000;
const ratio = (a, b) => (b ? a / b : 0);
const num = (v) => Number(v) || 0;

/** Which emails are we looking at: everything, only campaigns, only automations, or one of them. */
function scopeOf(s) {
  s = String(s || 'all'); let m;
  if (s === 'campaigns') return { sql: 'm.campaign_id IS NOT NULL', p: [], label: 'Campaigns' };
  if (s === 'automations') return { sql: 'm.automation_id IS NOT NULL', p: [], label: 'Automations' };
  if ((m = /^c:(\d+)$/.exec(s))) return { sql: 'm.campaign_id=?', p: [+m[1]], label: 'One campaign' };
  if ((m = /^a:(\d+)$/.exec(s))) return { sql: 'm.automation_id=?', p: [+m[1]], label: 'One automation' };
  return { sql: '1=1', p: [], label: 'All email' };
}
const EV = (t) => `SUM(EXISTS(SELECT 1 FROM events e WHERE e.message_id=m.id AND e.type='${t}'))`;

function totals(from, to, sc) {
  const r = get(`SELECT COUNT(*) total, SUM(m.status='sent') delivered, SUM(m.status='bounced') bounced, ${EV('open')} opens, ${EV('click')} clicks, ${EV('unsub')} unsubs, ${EV('complaint')} complaints,
      COUNT(DISTINCT m.contact_id) people FROM messages m WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? AND ${sc.sql}`, from, to, ...sc.p);
  const delivered = num(r.delivered), bounced = num(r.bounced), opens = num(r.opens), clicks = num(r.clicks), unsubs = num(r.unsubs), complaints = num(r.complaints);
  return { sent: num(r.total), delivered, bounced, opens, clicks, unsubs, complaints, people: num(r.people),
    deliveryRate: ratio(delivered, delivered + bounced), openRate: ratio(opens, delivered), clickRate: ratio(clicks, delivered), clickToOpen: ratio(clicks, opens),
    bounceRate: ratio(bounced, delivered + bounced), unsubRate: ratio(unsubs, delivered), complaintRate: ratio(complaints, delivered) };
}

/** Counts per time bucket: sent, bounced, opens, clicks, unsubscribes. Opens and clicks are unique emails per bucket. */
function seriesOf(from, to, sc, tz, size, count) {
  const base = Math.floor((from + tz) / size) * size - tz;
  const n = count || Math.max(1, Math.ceil((to - base) / size));
  const out = Array.from({ length: n }, (_, i) => ({ t: base + i * size, sent: 0, bounced: 0, opens: 0, clicks: 0, unsubs: 0 }));
  const at = (t) => Math.floor((t - base) / size);
  for (const r of all(`SELECT m.sent_at t, m.status s FROM messages m WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? AND ${sc.sql}`, from, to, ...sc.p)) {
    const b = out[at(r.t)]; if (b) { b.sent++; if (r.s === 'bounced') b.bounced++; }
  }
  for (const [type, key] of [['open', 'opens'], ['click', 'clicks'], ['unsub', 'unsubs']]) {
    const seen = new Set();
    for (const r of all(`SELECT e.message_id id, e.created_at t FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type=? AND e.created_at BETWEEN ? AND ? AND ${sc.sql} ORDER BY e.created_at`, type, from, to, ...sc.p)) {
      const i = at(r.t), b = out[i]; if (!b) continue;
      const k = r.id + ':' + i; if (seen.has(k)) continue; seen.add(k); b[key]++;
    }
  }
  return out;
}

const tableRow = (r, extra = {}) => {
  const delivered = num(r.delivered), opens = num(r.opens), clicks = num(r.clicks);
  return { ...extra, sent: num(r.total), delivered, bounced: num(r.bounced), opens, clicks, unsubs: num(r.unsubs), complaints: num(r.complaints),
    openRate: ratio(opens, delivered), clickRate: ratio(clicks, delivered), clickToOpen: ratio(clicks, opens), unsubRate: ratio(num(r.unsubs), delivered), bounceRate: ratio(num(r.bounced), delivered + num(r.bounced)) };
};
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

export function buildAnalytics(q = {}) {
  const { from, to, label } = rangeFromQuery(q);
  const sc = scopeOf(q.scope);
  const tz = Math.max(-840, Math.min(840, parseInt(q.tz, 10) || 0)) * 60000;      // minutes east of UTC, so days and hours match the reader's clock
  const span = to - from + 1, pTo = from - 1, pFrom = from - span;
  const size = span <= 3 * DAY ? HOUR : span <= 120 * DAY ? DAY : 7 * DAY;
  const cur = totals(from, to, sc), prev = totals(pFrom, pTo, sc);

  const daily = seriesOf(from, to, sc, tz, size);
  const prevSeries = seriesOf(pFrom, pTo, sc, tz, size, daily.length);

  const campaigns = all(`SELECT c.id, c.name, c.subject, MIN(m.sent_at) first_sent, COUNT(*) total, SUM(m.status='sent') delivered, SUM(m.status='bounced') bounced, ${EV('open')} opens, ${EV('click')} clicks, ${EV('unsub')} unsubs, ${EV('complaint')} complaints
      FROM messages m JOIN campaigns c ON c.id=m.campaign_id WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? AND ${sc.sql} GROUP BY c.id ORDER BY first_sent DESC LIMIT 200`, from, to, ...sc.p)
    .map((r) => tableRow(r, { id: r.id, name: r.name, subject: r.subject || '', sent_at: r.first_sent, subjectLen: [...(r.subject || '')].length, hasQuestion: /\?/.test(r.subject || ''), hasEmoji: EMOJI.test(r.subject || ''), personal: /\{\{/.test(r.subject || '') }));
  const automations = all(`SELECT a.id, a.name, a.active, COUNT(*) total, SUM(m.status='sent') delivered, SUM(m.status='bounced') bounced, ${EV('open')} opens, ${EV('click')} clicks, ${EV('unsub')} unsubs, ${EV('complaint')} complaints
      FROM messages m JOIN automations a ON a.id=m.automation_id WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? AND ${sc.sql} GROUP BY a.id ORDER BY total DESC LIMIT 50`, from, to, ...sc.p)
    .map((r) => tableRow(r, { id: r.id, name: r.name, active: !!r.active, inProgress: num(get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status='active'", r.id).n) }));

  // when do people read? first open and first click of each email, by weekday and hour of the reader's day
  const heat = { open: Array.from({ length: 7 }, () => Array(24).fill(0)), click: Array.from({ length: 7 }, () => Array(24).fill(0)), opens: 0, clicks: 0 };
  for (const type of ['open', 'click']) {
    for (const r of all(`SELECT MIN(e.created_at) t FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type=? AND e.created_at BETWEEN ? AND ? AND ${sc.sql} GROUP BY e.message_id`, type, from, to, ...sc.p)) {
      const d = new Date(r.t + tz); heat[type][d.getUTCDay()][d.getUTCHours()]++; heat[type === 'open' ? 'opens' : 'clicks']++;
    }
  }

  // devices and mail programs (recorded from now on, so older opens show as unknown)
  const dev = { desktop: 0, mobile: 0, tablet: 0, unknown: 0 }, clients = {}; let machine = 0, total = 0;
  for (const r of all(`SELECT e.device, e.client, e.machine FROM events e JOIN (SELECT MIN(id) id FROM events WHERE type='open' AND created_at BETWEEN ? AND ? GROUP BY message_id) f ON f.id=e.id JOIN messages m ON m.id=e.message_id WHERE ${sc.sql}`, from, to, ...sc.p)) {
    total++; dev[r.device && dev[r.device] !== undefined ? r.device : 'unknown']++;
    if (r.client) clients[r.client] = (clients[r.client] || 0) + 1;
    if (r.machine) machine++;
  }
  const devices = { total, ...dev, clients: Object.entries(clients).map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n).slice(0, 8), machine };

  // where readers are (the first located open and click of each email; emails opened through a privacy proxy cannot be placed)
  const where = {};
  for (const type of ['open', 'click']) {
    const total = num(get(`SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type=? AND e.created_at BETWEEN ? AND ? AND ${sc.sql}`, type, from, to, ...sc.p).n);
    const rows = all(`SELECT e.country c, e.region r, e.city y, COUNT(*) n FROM events e JOIN (SELECT MIN(id) id FROM events WHERE type=? AND country<>'' AND created_at BETWEEN ? AND ? GROUP BY message_id) f ON f.id=e.id JOIN messages m ON m.id=e.message_id WHERE ${sc.sql} GROUP BY c, r, y`, type, from, to, ...sc.p);
    const byCountry = {}; let located = 0;
    for (const r of rows) { byCountry[r.c] = (byCountry[r.c] || 0) + r.n; located += r.n; }
    where[type] = { total, located, countries: Object.entries(byCountry).map(([code, n]) => ({ code, n })).sort((a, b) => b.n - a.n).slice(0, 20),
      cities: rows.filter((r) => r.y).map((r) => ({ country: r.c, region: r.r, city: r.y, n: r.n })).sort((a, b) => b.n - a.n).slice(0, 15) };
  }
  const geo = geoStatus();

  const links = all(`SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) people FROM events e JOIN links l ON l.id=e.link_id JOIN messages m ON m.id=e.message_id
      WHERE e.type='click' AND e.created_at BETWEEN ? AND ? AND ${sc.sql} GROUP BY l.id ORDER BY people DESC, clicks DESC LIMIT 15`, from, to, ...sc.p);
  const domains = all(`SELECT LOWER(SUBSTR(c.email, INSTR(c.email,'@')+1)) d, COUNT(*) total, SUM(m.status='sent') delivered, SUM(m.status='bounced') bounced, ${EV('open')} opens
      FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? AND ${sc.sql} GROUP BY d ORDER BY total DESC LIMIT 10`, from, to, ...sc.p)
    .map((r) => ({ domain: r.d, sent: num(r.total), delivered: num(r.delivered), bounced: num(r.bounced), openRate: ratio(num(r.opens), num(r.delivered)), bounceRate: ratio(num(r.bounced), num(r.total)) }));

  const bounces = all(`SELECT COALESCE(NULLIF(m.error,''),'(no detail)') reason, m.status s, COUNT(*) n FROM messages m WHERE m.status IN ('bounced','failed') AND COALESCE(m.sent_at, m.created_at) BETWEEN ? AND ? AND ${sc.sql} GROUP BY reason, s ORDER BY n DESC LIMIT 8`, from, to, ...sc.p)
    .map((r) => ({ reason: String(r.reason).slice(0, 140), status: r.s, n: r.n }));
  const suppressed = all('SELECT reason, COUNT(*) n FROM suppressions WHERE created_at BETWEEN ? AND ? GROUP BY reason ORDER BY n DESC', from, to);

  // the audience: who is engaged, how the list moved
  const eng = { active: 0, warm: 0, cooling: 0, cold: 0, fresh: 0, never: 0 }, now = Date.now();
  for (const c of all(`SELECT (SELECT MAX(e.created_at) FROM events e WHERE e.contact_id=c.id AND e.type IN ('open','click')) last, (SELECT COUNT(*) FROM messages m WHERE m.contact_id=c.id AND m.status='sent') got FROM contacts c WHERE c.status='subscribed'`)) {
    if (!c.got) eng.never++;
    else if (c.last && now - c.last <= 30 * DAY) eng.active++;
    else if (c.last && now - c.last <= 90 * DAY) eng.warm++;
    else if (c.last) eng.cooling++;
    else if (c.got >= 3) eng.cold++;
    else eng.fresh++;
  }
  const base = Math.floor((from + tz) / size) * size - tz;
  const growth = daily.map((b) => ({ t: b.t, joined: 0, left: 0 }));
  for (const r of all('SELECT created_at t FROM contacts WHERE created_at BETWEEN ? AND ?', from, to)) { const g = growth[Math.floor((r.t - base) / size)]; if (g) g.joined++; }
  for (const r of all("SELECT created_at t FROM events WHERE type='unsub' AND created_at BETWEEN ? AND ?", from, to)) { const g = growth[Math.floor((r.t - base) / size)]; if (g) g.left++; }
  const subscribers = get("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'").n;

  const out = { range: { from, to, label, days: Math.max(1, Math.round(span / DAY)), prevFrom: pFrom, prevTo: pTo, bucket: size }, scope: sc.label, current: cur, previous: prev,
    series: daily, prevSeries, campaigns, automations, heat, devices, locations: { enabled: geo.installed && geo.enabled, installed: geo.installed, cities: geo.cities, ...where }, links, domains, bounces, suppressed, audience: { subscribers, ...eng, growth }, generated: Date.now() };
  out.insights = insights(out);
  return out;
}

// ---------------------------------------------------------------- plain-language findings
const pct = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%';
const pts = (x) => Math.abs(x * 100).toFixed(1).replace(/\.0$/, '');
const WD = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const hr = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);

export function insights(r) {
  const c = r.current, p = r.previous, out = [], add = (kind, title, text, to) => out.push({ kind, title, text, ...(to ? { to } : {}) });
  if (!c.sent) return [{ kind: 'info', title: 'Nothing sent in this period', text: 'Pick a longer period, or send a campaign to see results here.' }];
  if (c.delivered >= 20 && p.delivered >= 20) {
    const d = c.openRate - p.openRate;
    if (Math.abs(d) >= 0.01) add(d > 0 ? 'good' : 'bad', `Opens are ${d > 0 ? 'up' : 'down'} ${pts(d)} points`, `${pct(c.openRate)} opened, against ${pct(p.openRate)} in the period before.`);
    const k = c.clickRate - p.clickRate;
    if (Math.abs(k) >= 0.005) add(k > 0 ? 'good' : 'bad', `Clicks are ${k > 0 ? 'up' : 'down'} ${pts(k)} points`, `${pct(c.clickRate)} clicked a link, against ${pct(p.clickRate)} before.`);
  }
  const ranked = r.campaigns.filter((x) => x.delivered >= 20);
  if (ranked.length >= 2) {
    const best = [...ranked].sort((a, b) => b.openRate - a.openRate)[0], worst = [...ranked].sort((a, b) => a.openRate - b.openRate)[0];
    add('good', 'Your best campaign', `“${best.name}” was opened by ${pct(best.openRate)} and clicked by ${pct(best.clickRate)}.`, `#/campaign/${best.id}`);
    if (worst.id !== best.id && best.openRate - worst.openRate >= 0.05) add('info', 'Lowest opens', `“${worst.name}” was opened by only ${pct(worst.openRate)}. A new subject line or send time may help.`, `#/campaign/${worst.id}`);
  }
  // what the subject lines say about opens
  const feat = [['hasQuestion', 'Subject lines with a question', 'without one'], ['personal', 'Subject lines with the person’s name', 'without it'], ['hasEmoji', 'Subject lines with an emoji', 'without one']];
  for (const [k, label, no] of feat) {
    const y = ranked.filter((x) => x[k]), n = ranked.filter((x) => !x[k]);
    if (y.length >= 2 && n.length >= 2) { const d = avg(y.map((x) => x.openRate)) - avg(n.map((x) => x.openRate)); if (Math.abs(d) >= 0.03) add(d > 0 ? 'good' : 'info', `${label} ${d > 0 ? 'get more' : 'get fewer'} opens`, `${pct(avg(y.map((x) => x.openRate)))} on average, against ${pct(avg(n.map((x) => x.openRate)))} ${no}.`); }
  }
  const shortL = ranked.filter((x) => x.subjectLen <= 40), longL = ranked.filter((x) => x.subjectLen > 40);
  if (shortL.length >= 2 && longL.length >= 2) { const d = avg(shortL.map((x) => x.openRate)) - avg(longL.map((x) => x.openRate)); if (Math.abs(d) >= 0.03) add('info', `${d > 0 ? 'Shorter' : 'Longer'} subject lines do better`, `Up to 40 characters: ${pct(avg(shortL.map((x) => x.openRate)))} opened. Longer: ${pct(avg(longL.map((x) => x.openRate)))}.`); }
  // when to send
  const both = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => r.heat.open[d][h] + r.heat.click[d][h]));
  const total = both.flat().reduce((s, x) => s + x, 0);
  if (total >= 30) {
    let bd = 0, bh = 0; both.forEach((row, d) => row.forEach((v, h) => { if (v > both[bd][bh]) { bd = d; bh = h; } }));
    add('tip', 'Best time to send', `People read most on ${WD[bd]} around ${hr(bh)}. Try sending a little before then.`);
  }
  if (r.links[0] && r.links[0].people >= 3) add('info', 'Most clicked link', `${r.links[0].url} was clicked by ${r.links[0].people} ${r.links[0].people === 1 ? 'person' : 'people'}.`);
  if (r.devices.total >= 20 && r.devices.mobile / r.devices.total >= 0.5) add('tip', 'Most people read on a phone', `${pct(r.devices.mobile / r.devices.total)} of opens came from phones. Keep emails to one column with large buttons.`);
  if (r.devices.total >= 20 && r.devices.machine / r.devices.total >= 0.25) add('info', 'Some opens are automatic', `About ${pct(r.devices.machine / r.devices.total)} of opens look like Apple Mail’s privacy feature, which opens emails for people. Trust clicks more than opens.`);
  const lo = r.locations.open;
  if (lo && lo.located >= 20 && lo.countries[0]) {
    let nm = lo.countries[0].code; try { nm = new Intl.DisplayNames(['en'], { type: 'region' }).of(nm) || nm; } catch {}
    add('info', 'Where your readers are', `${pct(lo.countries[0].n / lo.located)} of the readers we could place are in ${nm}${lo.cities[0] ? `, most of them around ${lo.cities[0].city}` : ''}.`);
  }
  if (c.bounceRate > 0.02 && c.sent >= 50) add('bad', 'Too many bounces', `${pct(c.bounceRate)} bounced, above the 2% safe limit. Clean your list on the Deliverability page.`, '#/deliverability');
  if (c.complaints) add('bad', 'Spam complaints', `${c.complaints} ${c.complaints === 1 ? 'person' : 'people'} marked an email as spam (${pct(c.complaintRate)}). Above 0.1% hurts delivery.`);
  if (c.unsubRate > 0.01 && c.delivered >= 50) add('bad', 'Unsubscribes are high', `${pct(c.unsubRate)} unsubscribed. Check that you are emailing people who expect it.`);
  const a = r.audience, quiet = a.cooling + a.cold;
  if (a.subscribers >= 20 && quiet / a.subscribers >= 0.25) add('tip', 'Many quiet subscribers', `${quiet.toLocaleString('en')} subscribers (${pct(quiet / a.subscribers)}) have not opened in months. A win-back automation can bring some back.`, '#/automations');
  return out.slice(0, 10);
}
