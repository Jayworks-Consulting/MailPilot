// Reads bounce (DSN) and spam-complaint (ARF) emails from a mailbox via IMAP and suppresses the affected contacts.
import { ImapFlow } from './lazy.js';
import { all, get, run, now, suppress, setSetting } from './db.js';
import { emit } from './bus.js';
import { friendlyError, isAuthError } from './mail.js';
import { recordSoft } from './softbounce.js';

export function parseBounce(rawIn, subject = '', from = '') {
  const raw = String(rawIn).replace(/=\r?\n/g, '');
  const isArf = /report-type=["']?feedback-report/i.test(raw) || /^feedback-type:\s*abuse/im.test(raw);
  const isDsn = /report-type=["']?delivery-status/i.test(raw) || /content-type:\s*message\/delivery-status/i.test(raw);
  const looksBounce = /mailer-daemon|postmaster|mail delivery/i.test(from) || /undeliver|delivery (status|failure)|returned mail|failure notice|bounce/i.test(subject);
  if (!isArf && !isDsn && !looksBounce) return null;
  const token = (raw.match(/\/u\/((?:w\d+x)?[a-f0-9]{24})\b/) || [])[1] || null;
  const rcpt = (raw.match(/^(?:Final-Recipient|Original-Rcpt-To):\s*(?:rfc822;)?\s*<?([^\s<>;]+@[^\s<>;]+)>?/im) || [])[1] || null;
  if (isArf) return { kind: 'complaint', token, recipient: rcpt, hard: true };
  const status = (raw.match(/^Status:\s*(\d\.\d+\.\d+)/im) || [])[1];
  const action = (raw.match(/^Action:\s*(\w+)/im) || [])[1]?.toLowerCase();
  let hard;
  if (status) hard = status.startsWith('5');
  else if (action) hard = action === 'failed';
  else hard = /\b55\d\b|user unknown|no such user|mailbox (unavailable|not found)|does not exist|address rejected|invalid recipient/i.test(raw);
  if (!token && !rcpt) return null;
  return { kind: 'bounce', token, recipient: rcpt, hard };
}

export function applyBounce(b, source = 'auto') {
  let msg = b.token ? get('SELECT * FROM messages WHERE token=?', b.token) : null;
  let contact = msg ? get('SELECT * FROM contacts WHERE id=?', msg.contact_id) : null;
  if (!contact && b.recipient) contact = get('SELECT * FROM contacts WHERE email=?', b.recipient);
  if (!contact) return false;
  if (b.kind === 'bounce') {
    if (!b.hard) {                                  // a temporary problem (mailbox full and the like): counted, and the person is stopped only if it keeps happening
      if (msg) run("UPDATE messages SET error=? WHERE id=? AND status='sent'", 'Temporary delivery problem (' + source + ')', msg.id);
      recordSoft(contact.id, { messageId: msg?.id || null, reason: 'Temporary delivery problem', source });
      return true;
    }
    run("UPDATE contacts SET status='bounced' WHERE id=?", contact.id);
    if (msg) run("UPDATE messages SET status='bounced', error=? WHERE id=? AND status IN ('sent','queued')", 'Bounced after sending (' + source + ')', msg.id);
    suppress(contact.email, 'bounce');
  } else {
    run("UPDATE contacts SET status='unsubscribed' WHERE id=?", contact.id);
    if (msg) run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)', msg.id, msg.campaign_id, contact.id, 'complaint', now());
    suppress(contact.email, 'complaint');
  }
  run("UPDATE enrollments SET status='stopped' WHERE contact_id=? AND status='active'", contact.id);
  emit(b.kind === 'bounce' ? 'bounce' : 'complaint', { contact_id: contact.id, source });
  return true;
}

export async function scanBounces(acc, days = 14) {
  const res = { scanned: 0, bounces: 0, complaints: 0, account: acc.name };
  const client = new (ImapFlow())({ host: acc.imap_host, port: acc.imap_port || 993, secure: !!acc.imap_secure, auth: { user: acc.user, pass: acc.pass }, logger: false });
  client.on('error', () => {});
  await client.connect();
  try {
    const lock = await client.getMailboxLock('INBOX');
    try {
      const uids = (await client.search({ since: new Date(Date.now() - days * 86400000) }, { uid: true })) || [];
      const cands = [];
      for await (const m of client.fetch(uids.slice(-400), { envelope: true, uid: true }, { uid: true })) {
        const from = m.envelope.from?.[0]?.address || '', subject = m.envelope.subject || '';
        if (!/mailer-daemon|postmaster|mail.?delivery|noreply|no-reply|abuse|feedback|complaint|fbl/i.test(from) && !/undeliver|delivery|returned|failure|bounce|abuse|complaint|feedback/i.test(subject)) continue;
        const key = `${acc.id}:${m.envelope.messageId || m.uid}`;
        if (get('SELECT 1 x FROM bounce_log WHERE key=?', key)) continue;
        cands.push({ uid: m.uid, key, from, subject });
      }
      for (const c of cands) {
        res.scanned++;
        const { content } = await client.download(c.uid, undefined, { uid: true });
        const chunks = []; let size = 0;
        for await (const ch of content) { size += ch.length; if (size < 400000) chunks.push(ch); }
        const b = parseBounce(Buffer.concat(chunks).toString('utf8'), c.subject, c.from);
        run('INSERT OR IGNORE INTO bounce_log(key,created_at) VALUES(?,?)', c.key, now());
        if (b && applyBounce(b, 'inbox scan')) { if (b.kind === 'complaint') res.complaints++; else res.bounces++; }
      }
    } finally { lock.release(); }
  } finally { await client.logout().catch(() => {}); }
  return res;
}

export async function scanAll() {
  const out = [];
  for (const acc of all("SELECT * FROM accounts WHERE type='smtp' AND imap_host IS NOT NULL AND imap_host<>'' AND COALESCE(in_type,'imap')='imap'")) {
    try { out.push(await scanBounces(acc)); run("UPDATE accounts SET in_error='' WHERE id=?", acc.id); }
    catch (e) { out.push({ account: acc.name, error: e.message }); if (isAuthError(e)) run('UPDATE accounts SET in_error=? WHERE id=?', friendlyError(e), acc.id); }
  }
  setSetting('bounce_last', JSON.stringify({ at: now(), results: out }));
  return out;
}
