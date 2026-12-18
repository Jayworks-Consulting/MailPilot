// Soft bounces: "try again later" problems with one person's mailbox (full inbox, busy server, greylisting).
// One of these means nothing, so the person stays subscribed. But an address that keeps failing is dead in practice,
// and mailing it hurts your reputation. So MailPilot counts them: after N soft bounces inside a time window, with no
// open or click since the first of them, the address is treated as bounced and mail to it stops.
//
// Settings live with the other safety settings (deliverability): soft_limit (0 = never stop anyone) and soft_days.
import { all, get, run, now, suppress } from './db.js';
import { delivSettings } from './delivhealth.js';
import { emit } from './bus.js';

const DAY = 86400000;

/** Soft bounces that still count for a person: inside the window and after their last open or click (proof the address works). */
export function activeSoft(contactId, s = delivSettings()) {
  const since = now() - s.soft_days * DAY;
  const alive = get("SELECT MAX(created_at) t FROM events WHERE contact_id=? AND type IN ('open','click')", contactId)?.t || 0;
  return get('SELECT COUNT(*) n, MAX(at) last FROM soft_bounces WHERE contact_id=? AND at>?', contactId, Math.max(since, alive)) || { n: 0, last: null };
}

/**
 * Remember one soft bounce. Returns { count, stopped }. `messageId` makes the same email count only once, even if the
 * mailbox reports it twice (once by the sending server, once by a bounce message).
 */
export function recordSoft(contactId, { messageId = null, reason = '', source = 'auto' } = {}) {
  const c = get('SELECT * FROM contacts WHERE id=?', contactId);
  if (!c) return { count: 0, stopped: false };
  if (messageId && get('SELECT 1 x FROM soft_bounces WHERE message_id=?', messageId)) return { count: activeSoft(contactId).n, stopped: c.status === 'bounced' };
  run('INSERT INTO soft_bounces(contact_id,message_id,at,reason,source) VALUES(?,?,?,?,?)', contactId, messageId, now(), String(reason).slice(0, 200), source);
  const s = delivSettings(), { n } = activeSoft(contactId, s);
  if (s.soft_limit > 0 && n >= s.soft_limit && c.status === 'subscribed') {
    run("UPDATE contacts SET status='bounced' WHERE id=?", contactId);
    run("UPDATE enrollments SET status='stopped' WHERE contact_id=? AND status='active'", contactId);
    suppress(c.email, 'soft_bounce');
    emit('bounce', { contact_id: contactId, source: 'soft bounces' });
    return { count: n, stopped: true };
  }
  return { count: n, stopped: false };
}

/** People who have had soft bounces lately, most at risk first, for the Deliverability page. */
export function atRisk(limit = 50) {
  const s = delivSettings(), since = now() - s.soft_days * DAY;
  const rows = all(`SELECT c.id, c.email, c.status, COUNT(*) AS n, MAX(b.at) AS last, (SELECT reason FROM soft_bounces x WHERE x.contact_id=c.id ORDER BY x.at DESC LIMIT 1) AS reason
    FROM soft_bounces b JOIN contacts c ON c.id=b.contact_id WHERE b.at>? GROUP BY c.id ORDER BY n DESC, last DESC LIMIT ?`, since, limit);
  return rows.map((r) => { const a = activeSoft(r.id, s); return { ...r, n: r.status === 'subscribed' ? a.n : r.n, left: r.status === 'subscribed' && s.soft_limit ? Math.max(0, s.soft_limit - a.n) : null }; }).filter((r) => r.n > 0);
}
export const stoppedBySoft = () => get("SELECT COUNT(*) n FROM suppressions WHERE reason='soft_bounce'")?.n || 0;
