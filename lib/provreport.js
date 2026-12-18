// How your email does at each big inbox provider. A problem that hits only Gmail (or only Outlook) is invisible in
// the overall numbers but shows up here, with a plain-words hint about what it usually means.
import { all } from './db.js';

const GROUPS = [
  ['gmail', 'Gmail', /^(gmail|googlemail)\.com$/],
  ['yahoo', 'Yahoo and AOL', /^(yahoo\.|ymail\.com|rocketmail\.com|aol\.)/],
  ['outlook', 'Outlook, Hotmail and Live', /^(outlook\.|hotmail\.|live\.|msn\.com|passport\.com)/],
  ['icloud', 'Apple (iCloud)', /^(icloud\.com|me\.com|mac\.com)$/],
  ['proton', 'Proton', /^(proton\.me|protonmail\.com|pm\.me)$/],
];
export const providerOf = (domain) => { const d = String(domain || '').toLowerCase(); for (const [id, name, re] of GROUPS) if (re.test(d)) return { id, name }; return { id: 'other', name: 'Company and other addresses' }; };

export function providerReport(days = 30) {
  days = Math.max(7, Math.min(365, Math.round(days) || 30));
  const since = Date.now() - days * 86400000, by = new Map();
  const get_ = (domain) => { const p = providerOf(domain); if (!by.has(p.id)) by.set(p.id, { id: p.id, name: p.name, sent: 0, bounced: 0, opens: 0, clicks: 0, complaints: 0, unsubs: 0 }); return by.get(p.id); };
  for (const r of all("SELECT lower(substr(c.email, instr(c.email,'@')+1)) d, SUM(m.status='sent') sent, SUM(m.status='bounced') bounced FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.sent_at>=? AND m.status IN ('sent','bounced') GROUP BY d", since)) { const g = get_(r.d); g.sent += r.sent || 0; g.bounced += r.bounced || 0; }
  for (const r of all("SELECT lower(substr(c.email, instr(c.email,'@')+1)) d, e.type t, COUNT(DISTINCT e.message_id) n FROM events e JOIN contacts c ON c.id=e.contact_id WHERE e.created_at>=? AND e.type IN ('open','click','complaint','unsub') GROUP BY d, t", since)) { const g = get_(r.d); g[{ open: 'opens', click: 'clicks', complaint: 'complaints', unsub: 'unsubs' }[r.t]] += r.n; }
  const rows = [...by.values()].map((g) => { const att = g.sent + g.bounced; return { ...g, attempted: att, bounceRate: att ? g.bounced / att : 0, openRate: g.sent ? g.opens / g.sent : 0, clickRate: g.sent ? g.clicks / g.sent : 0, complaintRate: g.sent ? g.complaints / g.sent : 0, unsubRate: g.sent ? g.unsubs / g.sent : 0 }; }).filter((g) => g.attempted > 0).sort((a, b) => b.attempted - a.attempted);
  const tot = rows.reduce((a, g) => ({ sent: a.sent + g.sent, bounced: a.bounced + g.bounced, opens: a.opens + g.opens, complaints: a.complaints + g.complaints }), { sent: 0, bounced: 0, opens: 0, complaints: 0 });
  const overall = { attempted: tot.sent + tot.bounced, bounceRate: tot.sent + tot.bounced ? tot.bounced / (tot.sent + tot.bounced) : 0, openRate: tot.sent ? tot.opens / tot.sent : 0, complaintRate: tot.sent ? tot.complaints / tot.sent : 0 };
  const hints = [];
  for (const g of rows) {
    if (g.attempted < 30) { g.enough = false; continue; }
    g.enough = true;
    if (g.bounceRate >= 0.02 && g.bounceRate > overall.bounceRate * 1.5) hints.push({ provider: g.id, level: 'high', text: `${g.name} bounces ${(g.bounceRate * 100).toFixed(1)}% of your email (all providers together: ${(overall.bounceRate * 100).toFixed(1)}%). That usually means ${g.name} is rejecting your messages. Check the Authentication tab and send smaller batches there.` });
    if (g.complaintRate > 0.001) hints.push({ provider: g.id, level: 'high', text: `${g.name} readers marked ${(g.complaintRate * 100).toFixed(2)}% of your email as spam. Above 0.1% hurts delivery to them, and 0.3% can get you blocked.` });
    if (overall.openRate > 0.05 && g.sent >= 50 && g.openRate < overall.openRate * 0.5) hints.push({ provider: g.id, level: 'med', text: `${g.name} readers open ${(g.openRate * 100).toFixed(0)}% of your email, against ${(overall.openRate * 100).toFixed(0)}% overall. Your email may be landing in their spam or promotions folder. Ask a ${g.name} subscriber to check, and send them a short plain message.` });
  }
  return { days, overall, providers: rows, hints };
}
