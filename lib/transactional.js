// Transactional email over the API: one email to one person, triggered by your own software (a receipt, a password
// reset, a booking confirmation), as opposed to a campaign sent to a list.
//
//   POST /api/v1/send   { "to": "ada@example.com", "template": "Order receipt", "data": { "order_number": "1042" } }
//
// Differences from marketing mail, on purpose:
//   • no unsubscribe footer, no header/footer frame, no open or click tracking (a receipt is not a promotion)
//   • people who unsubscribed from marketing still get it; people whose address bounced, complained or was erased do not
//   • nobody is added to your contacts, and the send is recorded in a log you can read in Settings
//   • your own values (`data`) fill {{tags}}; they are escaped in HTML, and tags ending in _url must be real web addresses
import { senderFor, checkFrom, parseHeaders } from './sender.js';
import { all, get, run, now, suppress } from './db.js';
import { buildEmail } from './render.js';
import { replyOf } from './reply.js';
import { sendMail, friendlyError, isPolicyRefusal } from './mail.js';

const isEmail = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(s);
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const NEVER = ['bounce', 'complaint', 'soft_bounce', 'erased'];       // reasons that stop even transactional mail: the address does not work or asked to be forgotten

/** Your values, tidied: at most 60, snake_case names, text only, and a *_url must be a plain web address. */
export function cleanData(d) {
  if (d === undefined || d === null) return {};
  if (typeof d !== 'object' || Array.isArray(d)) throw bad('“data” must be an object, for example {"order_number": "1042"}.');
  const out = {};
  for (const [k0, v] of Object.entries(d).slice(0, 60)) {
    const k = String(k0).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    if (!k) continue;
    if (v !== null && typeof v === 'object') throw bad(`“data.${k0}” must be text or a number, not a list or object.`);
    const s = String(v ?? '').slice(0, 5000);
    if (k.endsWith('_url') && s && !/^https?:\/\/[^\s"'<>]+$/i.test(s)) throw bad(`“data.${k0}” must be a full web address starting with http:// or https://.`);
    out[k] = s;
  }
  return out;
}

function pickAccount(ref) {
  if (ref !== undefined && ref !== null && ref !== '') {
    const a = /^\d+$/.test(String(ref)) ? get('SELECT * FROM accounts WHERE id=?', Number(ref)) : get('SELECT * FROM accounts WHERE LOWER(name)=?', String(ref).toLowerCase());
    if (!a) throw bad('No sending account matches “account”. Use its name or number from Settings → Sending accounts.', 404);
    return a;
  }
  const a = get("SELECT * FROM accounts WHERE COALESCE(auth_error,'')='' ORDER BY id LIMIT 1");
  if (!a) throw bad('This client has no working sending account yet. Add one in Settings → Sending accounts.', 409);
  return a;
}

function pickTemplate(ref) {
  const t = /^\d+$/.test(String(ref)) ? get('SELECT * FROM templates WHERE id=?', Number(ref)) : get('SELECT * FROM templates WHERE LOWER(name)=?', String(ref).toLowerCase());
  if (!t) throw bad('No template matches “template”. Use its name or number from the Templates page.', 404);
  return t;
}

function headerLines(h) {
  if (h === undefined || h === null || h === '') return '';
  if (typeof h !== 'object' || Array.isArray(h)) throw bad('“headers” must be an object, like { "X-Order": "1042" }.');
  return Object.entries(h).map(([k, v]) => {
    if (/[\r\n]/.test(k + v)) throw bad('A header cannot contain a line break.');
    return `${k}: ${v}`;
  }).join('\n');
}

export async function sendTransactional(b, key) {
  const to = String(b.to || '').trim().toLowerCase();
  if (!isEmail(to)) throw bad('“to” must be one email address.');
  const data = cleanData(b.data);
  const idem = b.idempotency_key ? String(b.idempotency_key).slice(0, 100) : '';
  if (idem) {
    const prev = get('SELECT * FROM tx_log WHERE key_id=? AND idem=? AND created_at>?', key.id, idem, now() - 86400000);
    if (prev) return [200, { ok: prev.status === 'sent', id: prev.id, duplicate: true, status: prev.status }];
  }
  const sup = get('SELECT reason FROM suppressions WHERE email=?', to);
  if (sup && NEVER.includes(sup.reason)) throw bad(`That address cannot receive email (${sup.reason === 'erased' ? 'the person asked for their data to be deleted' : 'it bounced or complained earlier'}).`, 409);

  let tpl;
  if (b.template !== undefined && b.template !== null && b.template !== '') { const t = pickTemplate(b.template); tpl = { mode: t.mode || 'html', subject: t.subject || '', html: t.html || '', text: t.text || '' }; }
  else tpl = { mode: b.html ? 'html' : 'text', subject: '', html: String(b.html || ''), text: String(b.text || '') };
  if (b.subject) tpl.subject = String(b.subject);
  if (b.html && tpl.mode !== 'html') tpl = { ...tpl, mode: 'html', html: String(b.html) };
  if (b.text && !tpl.text) tpl.text = String(b.text);
  if (!String(tpl.subject).trim()) throw bad('Add a “subject”, or use a template that has one.');
  if (!String(tpl.html).trim() && !String(tpl.text).trim()) throw bad('Add a “template”, or the “html” or “text” of the email.');
  if (String(tpl.html).length + String(tpl.text).length > 500000) throw bad('That email is too large.', 413);

  const acc = pickAccount(b.account), contact = get('SELECT * FROM contacts WHERE email=?', to);
  const person = { email: to, first_name: contact?.first_name || '', last_name: contact?.last_name || '', fields: { ...(contact ? (() => { try { return JSON.parse(contact.fields || '{}'); } catch { return {}; } })() : {}), ...data } };
  if (data.first_name !== undefined) person.first_name = data.first_name;
  if (data.last_name !== undefined) person.last_name = data.last_name;
  // "from" must be the account's address or one of its listed extras; "headers" is { "Name": "value" }
  checkFrom(acc, b.from);
  const sender = senderFor(acc, b.from), extra = parseHeaders(headerLines(b.headers));
  const rp = replyOf({ reply_mode: b.reply_to ? 'custom' : '', reply_to: b.reply_to || '' }, acc);
  const built = buildEmail(tpl, person, { preview: true, personal: true, address: '', noReply: rp.noReply });
  run('DELETE FROM tx_log WHERE created_at<?', now() - 90 * 86400000);   // the log keeps 90 days
  const id = Number(run('INSERT INTO tx_log(key_id,to_email,subject,status,account_id,template,idem,created_at) VALUES(?,?,?,?,?,?,?,?)', key.id, to, built.subject.slice(0, 200), 'queued', acc.id, String(b.template ?? '').slice(0, 80), idem, now()).lastInsertRowid);
  try {
    await sendMail(sender, { to, subject: built.subject, html: built.html || undefined, text: built.text, replyTo: rp.replyTo, headers: { ...extra, ...rp.headers, 'Auto-Submitted': 'auto-generated' }, meta: { transactional: id } });
    run("UPDATE tx_log SET status='sent' WHERE id=?", id);
    return [200, { ok: true, id, to, subject: built.subject, account: acc.name }];
  } catch (e) {
    const msg = friendlyError(e);
    run("UPDATE tx_log SET status='failed', error=? WHERE id=?", msg.slice(0, 300), id);
    if (e.command === 'RCPT TO' && e.responseCode >= 550 && e.responseCode <= 554 && !isPolicyRefusal(e)) suppress(to, 'bounce');          // the address does not exist: stop trying it
    throw bad(`The email could not be sent: ${msg}`, 502);
  }
}

export const recentTransactional = (limit = 50) => ({
  last24h: get("SELECT COUNT(*) n, SUM(status='failed') failed FROM tx_log WHERE created_at>?", now() - 86400000),
  rows: all('SELECT id, to_email, subject, status, error, template, created_at FROM tx_log ORDER BY id DESC LIMIT ?', limit),
});
