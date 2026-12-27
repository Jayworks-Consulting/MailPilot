// Client report: everything a client wants to know about a period, computed for the CURRENT workspace.
// Same definitions as the rest of MailPilot: "delivered" = sent and not bounced; opens/clicks = unique emails.
import { all, get, cached } from './db.js';

const DAY = 86400000;
const ratio = (a, b) => (b ? a / b : 0);
const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const endOfDay = (t) => { const d = new Date(t); d.setHours(23, 59, 59, 999); return d.getTime(); };

/** Turn ?range=30 | 7 | 90 | month | lastmonth, or ?from=YYYY-MM-DD&to=YYYY-MM-DD into {from,to} (ms). */
export function rangeFromQuery(q = {}, nowMs = Date.now()) {
  const today = new Date(nowMs);
  const r = String(q.range || '');
  if (r === 'month') return { from: new Date(today.getFullYear(), today.getMonth(), 1).getTime(), to: endOfDay(nowMs), label: 'This month' };
  if (r === 'lastmonth') return { from: new Date(today.getFullYear(), today.getMonth() - 1, 1).getTime(), to: endOfDay(new Date(today.getFullYear(), today.getMonth(), 0).getTime()), label: 'Last month' };
  if (r === 'quarter' || r === 'lastquarter') {
    const q = Math.floor(today.getMonth() / 3) - (r === 'lastquarter' ? 1 : 0), y = today.getFullYear() + Math.floor(q / 4), qq = ((q % 4) + 4) % 4;
    const from = new Date(y, qq * 3, 1).getTime(), end = r === 'quarter' ? endOfDay(nowMs) : endOfDay(new Date(y, qq * 3 + 3, 0).getTime());
    return { from, to: end, label: r === 'quarter' ? 'This quarter' : 'Last quarter' };
  }
  if (r === 'year') return { from: new Date(today.getFullYear(), 0, 1).getTime(), to: endOfDay(nowMs), label: 'This year so far' };
  if (/^\d+$/.test(r) && [7, 14, 30, 60, 90, 180, 365].includes(Number(r))) return { from: startOfDay(nowMs - (Number(r) - 1) * DAY), to: endOfDay(nowMs), label: `Last ${r} days` };
  const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : NaN; };
  const f = day(q.from), t = day(q.to);
  if (!Number.isNaN(f) && !Number.isNaN(t) && t >= f) {
    if (t - f > 400 * DAY) { const e = new Error('Choose a period of 13 months or less.'); e.status = 400; throw e; }
    return { from: startOfDay(f), to: endOfDay(t), label: 'Custom period' };
  }
  return { from: startOfDay(nowMs - 29 * DAY), to: endOfDay(nowMs), label: 'Last 30 days' };
}

/** Unique opens, clicks, unsubscribes and complaints of the emails sent from a to b, counted in one pass for the whole
 *  period, each campaign and each automation: returns count(type, row => ...which rows to add up). */
export function eventCounts(a, b) {
  const rows = all(`SELECT m.campaign_id cid, m.automation_id aid, e.type type, COUNT(DISTINCT e.message_id) n
     FROM messages m CROSS JOIN events e ON e.message_id=m.id WHERE m.status IN ('sent','bounced') AND m.sent_at BETWEEN ? AND ? GROUP BY 1, 2, 3`, a, b);
  const by = new Map(), add = (k, n) => by.set(k, (by.get(k) || 0) + n);
  for (const r of rows) {
    add(r.type, r.n);
    if (r.cid !== null) add(`${r.type}:c${r.cid}`, r.n);
    if (r.aid !== null) add(`${r.type}:a${r.aid}`, r.n);
  }
  return (type, of = '') => by.get(of ? `${type}:${of}` : type) || 0;
}

function totals(a, b, ev) {
  const n = (sql, ...p) => get(sql, ...p).n;
  const inRange = 'm.sent_at BETWEEN ? AND ?';
  const delivered = n(`SELECT COUNT(*) n FROM messages m WHERE m.status='sent' AND ${inRange}`, a, b);
  const bounced = n(`SELECT COUNT(*) n FROM messages m WHERE m.status='bounced' AND ${inRange}`, a, b);
  const opens = ev('open'), clicks = ev('click'), unsubs = ev('unsub'), complaints = ev('complaint');
  return {
    sent: delivered + bounced, delivered, bounced, opens, clicks, unsubs, complaints,
    people: n(`SELECT COUNT(DISTINCT m.contact_id) n FROM messages m WHERE m.status IN ('sent','bounced') AND ${inRange}`, a, b),
    openRate: ratio(opens, delivered), clickRate: ratio(clicks, delivered), clickToOpen: ratio(clicks, opens),
    bounceRate: ratio(bounced, delivered + bounced), unsubRate: ratio(unsubs, delivered),
  };
}

// kept for a minute at most, and dropped the moment anything is written (see cached)
export const buildReport = (from, to) => cached(`report:${from}:${to}`, 60000, () => compute(from, to));

function compute(from, to) {
  const span = to - from, pTo = from - 1, pFrom = from - span - 1;
  const counts = eventCounts(from, to);
  const cur = totals(from, to, counts), prev = totals(pFrom, pTo, eventCounts(pFrom, pTo));
  const n = (sql, ...p) => get(sql, ...p).n;
  const inRange = 'm.sent_at BETWEEN ? AND ?';

  const campaigns = all(
    `SELECT c.id, c.name, c.subject, MIN(m.sent_at) first_sent,
        SUM(CASE WHEN m.status='sent' THEN 1 ELSE 0 END) delivered, SUM(CASE WHEN m.status='bounced' THEN 1 ELSE 0 END) bounced
     FROM messages m JOIN campaigns c ON c.id=m.campaign_id
     WHERE m.status IN ('sent','bounced') AND ${inRange} GROUP BY c.id ORDER BY first_sent DESC LIMIT 60`, from, to).map((c) => {
    const ev = (t) => counts(t, 'c' + c.id);
    const opens = ev('open'), clicks = ev('click'), unsubs = ev('unsub');
    return { id: c.id, name: c.name, subject: c.subject, sent_at: c.first_sent, delivered: c.delivered, bounced: c.bounced, opens, clicks, unsubs,
      openRate: ratio(opens, c.delivered), clickRate: ratio(clicks, c.delivered) };
  });

  const automations = all(
    `SELECT a.id, a.name, SUM(CASE WHEN m.status='sent' THEN 1 ELSE 0 END) delivered
     FROM messages m JOIN automations a ON a.id=m.automation_id
     WHERE m.status IN ('sent','bounced') AND ${inRange} GROUP BY a.id ORDER BY delivered DESC LIMIT 20`, from, to).map((a) => {
    const opens = counts('open', 'a' + a.id), clicks = counts('click', 'a' + a.id);
    return { id: a.id, name: a.name, delivered: a.delivered, opens, clicks, openRate: ratio(opens, a.delivered), clickRate: ratio(clicks, a.delivered) };
  });

  // activity over time (bucketed by day, or by week for long periods)
  const days = Math.max(1, Math.round((to - from) / DAY));
  const bucket = days > 92 ? 7 : 1;
  const idx = (t) => Math.floor((startOfDay(t) - from) / DAY / bucket);
  const size = Math.ceil(days / bucket);
  const daily = Array.from({ length: size }, (_, i) => ({ t: from + i * bucket * DAY, sent: 0, opens: 0, clicks: 0 }));
  // counted per quarter of an hour first: every time zone's midnight falls on one, so the days come out the same
  for (const r of all(`SELECT m.sent_at / 900000 q, COUNT(*) n FROM messages m WHERE m.status IN ('sent','bounced') AND ${inRange} GROUP BY q`, from, to)) { const i = idx(r.q * 900000); if (daily[i]) daily[i].sent += r.n; }
  for (const type of ['open', 'click']) {
    const seen = new Set();
    for (const r of all('SELECT message_id id, created_at t FROM events WHERE type=? AND created_at BETWEEN ? AND ? ORDER BY created_at', type, from, to)) {
      const i = idx(r.t); if (!daily[i]) continue;
      const k = r.id + ':' + i; if (seen.has(k)) continue; seen.add(k);
      daily[i][type === 'open' ? 'opens' : 'clicks']++;
    }
  }

  const topLinks = all(
    `SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) people FROM events e
       JOIN links l ON l.id=e.link_id JOIN messages m ON m.id=e.message_id
     WHERE e.type='click' AND ${inRange} GROUP BY l.id ORDER BY people DESC, clicks DESC LIMIT 8`, from, to);

  // when do people read?
  const hours = Array(24).fill(0), weekdays = Array(7).fill(0);
  let openEvents = 0;
  for (const r of all("SELECT created_at t FROM events WHERE type='open' AND created_at BETWEEN ? AND ?", from, to)) {
    const d = new Date(r.t); hours[d.getHours()]++; weekdays[d.getDay()]++; openEvents++;
  }

  const list = {
    size: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"),
    newContacts: n('SELECT COUNT(*) n FROM contacts WHERE created_at BETWEEN ? AND ?', from, to),
    unsubscribed: n("SELECT COUNT(DISTINCT contact_id) n FROM events WHERE type='unsub' AND created_at BETWEEN ? AND ?", from, to),
  };

  const out = { range: { from, to, days, prevFrom: pFrom, prevTo: pTo, bucket }, current: cur, previous: prev, campaigns, automations, daily, topLinks,
    bestTimes: { hours, weekdays, enough: openEvents >= 20 }, list, generated: Date.now() };
  out.highlights = highlights(out);
  return out;
}

const pct = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%';
const WD = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const hr = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

function highlights(r) {
  const c = r.current, p = r.previous, out = [];
  if (!c.sent) return ['No emails were sent in this period.'];
  out.push(`${c.sent.toLocaleString('en')} emails went out to ${c.people.toLocaleString('en')} people, and ${c.delivered.toLocaleString('en')} were delivered.`);
  if (c.delivered >= 20) out.push(`${pct(c.openRate)} opened and ${pct(c.clickRate)} clicked a link${c.clickToOpen ? ` (${pct(c.clickToOpen)} of openers clicked)` : ''}.`);
  if (p.delivered >= 20 && c.delivered >= 20) {
    const d = (c.openRate - p.openRate) * 100;
    if (Math.abs(d) >= 1) out.push(`Open rate is ${d > 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(1)} points compared with the previous period (${pct(p.openRate)}).`);
    else out.push(`Open rate is steady compared with the previous period (${pct(p.openRate)}).`);
  }
  const best = r.campaigns.filter((x) => x.delivered >= 20).sort((a, b) => b.openRate - a.openRate)[0];
  if (best && r.campaigns.length > 1) out.push(`Best performer: “${best.name}” — ${pct(best.openRate)} opened, ${pct(best.clickRate)} clicked.`);
  if (r.topLinks[0]) out.push(`Most clicked link: ${r.topLinks[0].url} (${r.topLinks[0].people} ${r.topLinks[0].people === 1 ? 'person' : 'people'}).`);
  if (r.bestTimes.enough) {
    const h = r.bestTimes.hours.indexOf(Math.max(...r.bestTimes.hours)), w = r.bestTimes.weekdays.indexOf(Math.max(...r.bestTimes.weekdays));
    out.push(`People read most on ${WD[w]}, around ${hr(h)}.`);
  }
  if (r.list.newContacts) out.push(`${r.list.newContacts.toLocaleString('en')} new contact${r.list.newContacts === 1 ? '' : 's'} joined; the list now has ${r.list.size.toLocaleString('en')} subscribers.`);
  if (c.bounceRate > 0.02 && c.sent >= 50) out.push(`Bounce rate was ${pct(c.bounceRate)}, above the 2% safe limit — the list needs cleaning.`);
  if (c.complaints) out.push(`${c.complaints} spam complaint${c.complaints === 1 ? '' : 's'} received.`);
  return out;
}
