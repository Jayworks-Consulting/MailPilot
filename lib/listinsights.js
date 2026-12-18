// How one list is doing: its size and who is on it, how it grew, how engaged it is, where people came from,
// and how the campaigns sent to it performed. Everything is read from what MailPilot already records.
import { all, get } from './db.js';
import { safeJson } from './render.js';

const DAY = 86400000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

export function listInsights(id, days = 90) {
  days = Math.max(7, Math.min(365, Math.round(days) || 90));
  const list = get('SELECT * FROM lists WHERE id=?', id);
  const since = Date.now() - days * DAY, in30 = Date.now() - 30 * DAY, in90 = Date.now() - 90 * DAY;
  const q = (sql, ...p) => get(sql, ...p).n;

  // who is on it
  const byStatus = Object.fromEntries(all('SELECT c.status s, COUNT(*) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? GROUP BY c.status', id).map((r) => [r.s || 'subscribed', r.n]));
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
  const optouts = q("SELECT COUNT(*) n FROM list_optouts o JOIN contacts c ON c.id=o.contact_id WHERE o.list_id=? AND c.status='subscribed' AND EXISTS (SELECT 1 FROM list_members lm WHERE lm.list_id=o.list_id AND lm.contact_id=o.contact_id)", id);   // still subscribed to you, but left this one list
  const subscribed = Math.max(0, (byStatus.subscribed || 0) - optouts);

  // growth: who joined and who left, day by day
  const ts = 'COALESCE(lm.added_at, c.created_at)';
  const joins = new Map(all(`SELECT date(${ts}/1000,'unixepoch') d, COUNT(*) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? AND ${ts}>=? GROUP BY d`, id, since).map((r) => [r.d, r.n]));
  const leaves = new Map();
  for (const r of all("SELECT date(e.created_at/1000,'unixepoch') d, COUNT(DISTINCT e.contact_id) n FROM events e WHERE e.type IN ('unsub','complaint') AND e.created_at>=? AND e.contact_id IN (SELECT contact_id FROM list_members WHERE list_id=?) GROUP BY d", since, id)) leaves.set(r.d, (leaves.get(r.d) || 0) + r.n);
  for (const r of all("SELECT date(at/1000,'unixepoch') d, COUNT(*) n FROM list_optouts WHERE list_id=? AND at>=? GROUP BY d", id, since)) leaves.set(r.d, (leaves.get(r.d) || 0) + r.n);
  const series = [];
  for (let t = since; t <= Date.now(); t += DAY) { const d = day(t); series.push({ day: d, joined: joins.get(d) || 0, left: leaves.get(d) || 0 }); }
  const joined = series.reduce((a, r) => a + r.joined, 0), left = series.reduce((a, r) => a + r.left, 0);

  // engagement of the people who can still be emailed
  const active = (since2) => q(`SELECT COUNT(DISTINCT c.id) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? AND c.status='subscribed' AND EXISTS (SELECT 1 FROM events e WHERE e.contact_id=c.id AND e.type IN ('open','click') AND e.created_at>=?)`, id, since2);
  const neverSent = q("SELECT COUNT(*) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? AND c.status='subscribed' AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent')", id);
  const a30 = active(in30), a90 = active(in90);
  const engagement = { active30: a30, active90: Math.max(0, a90 - a30), quiet: Math.max(0, subscribed - a90 - neverSent), neverSent: Math.min(neverSent, subscribed) };

  // where people came from, and what addresses they use
  const sources = all("SELECT COALESCE(NULLIF(c.origin,''),'') o, COUNT(*) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? GROUP BY o ORDER BY n DESC LIMIT 6", id).map((r) => ({ source: r.o || 'Added by hand or import', people: r.n }));
  const domains = all("SELECT lower(substr(c.email, instr(c.email,'@')+1)) d, COUNT(*) n FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? GROUP BY d ORDER BY n DESC LIMIT 8", id).map((r) => ({ domain: r.d, people: r.n }));

  // campaigns that went to this list
  const campaigns = [];
  for (const c of all("SELECT id, name, sent_at, created_at, audience FROM campaigns WHERE status IN ('sent','sending') ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 200")) {
    const aud = safeJson(c.audience, {});
    if (!Array.isArray(aud.lists) || !aud.lists.includes(id)) continue;
    const sent = q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", c.id);
    if (!sent) continue;
    const opens = q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='open'", c.id), clicks = q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='click'", c.id), unsubs = q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='unsub'", c.id);
    campaigns.push({ id: c.id, name: c.name, at: c.sent_at || c.created_at, sent, openRate: opens / sent, clickRate: clicks / sent, unsubRate: unsubs / sent });
    if (campaigns.length >= 8) break;
  }
  const avg = (k) => (campaigns.length ? campaigns.reduce((a, c) => a + c[k], 0) / campaigns.length : null);

  return { id, name: list.name, days, total, subscribed, unsubscribed: byStatus.unsubscribed || 0, bounced: byStatus.bounced || 0, other: Math.max(0, total - subscribed - (byStatus.unsubscribed || 0) - (byStatus.bounced || 0) - optouts), optouts, joined, left, net: joined - left, series, engagement, sources, domains, campaigns, averages: { openRate: avg('openRate'), clickRate: avg('clickRate'), unsubRate: avg('unsubRate') } };
}
