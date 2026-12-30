// Text messages: SMS and WhatsApp, next to email.
//
// Rules that matter more than the code:
//   • Consent is per channel and separate from email. Someone who agreed to emails has NOT agreed to texts. Only people
//     marked as opted in to that channel (sms_status / wa_status = 'subscribed') are ever sent a campaign.
//   • Every marketing text ends with "Reply STOP to opt out". A STOP reply turns that channel off for that number.
//   • Marketing texts are only sent inside the allowed hours (default 8:00 to 21:00); a one-to-one transactional text is not held.
//   • Providers: Twilio (SMS and WhatsApp), Termii (SMS), and "test mode" which only records what would be sent.
import { unfilled } from '../public/copychecks.js';
import { all, get, run, tx, breathe, now, getSetting, setSetting, currentWs, maintenance } from './db.js';
import { seal, unseal } from './secrets.js';
import { mergeTags, contactData, safeJson } from './render.js';

export const CHANNELS = { sms: 'SMS', whatsapp: 'WhatsApp' };
const STATUS_COL = { sms: 'sms_status', whatsapp: 'wa_status' };
export const statusCol = (channel) => STATUS_COL[channel] || STATUS_COL.sms;
const bad = (m, status = 400) => Object.assign(new Error(m), { status });

// ---------------------------------------------------------------- phone numbers and message length
/** A number as +<country><digits>, or '' when it cannot be one. `cc` is the calling code used for numbers that start with a local 0. */
export function normalizePhone(raw, cc = '') {
  let s = String(raw ?? '').trim().replace(/^whatsapp:/i, '');
  if (!s) return '';
  const plus = s.startsWith('+');
  let d = s.replace(/\D/g, '');
  if (plus) { /* already international */ }
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && cc) d = String(cc).replace(/\D/g, '') + d.slice(1);
  else if (d.startsWith('0')) return '';
  else if (d.length < 10) return '';
  return /^[1-9]\d{7,14}$/.test(d) ? '+' + d : '';
}

const GSM = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'.split(''));
const GSM_EXT = new Set('^{}\\[~]|€'.split(''));
/** How many messages a text will be billed as: 160 characters (153 per part when long) in plain text, 70 (67) with emoji or accents the phone alphabet lacks. */
export function textParts(text) {
  const t = String(text ?? '');
  let units = 0, ucs = false;
  for (const ch of t) { if (GSM.has(ch)) units++; else if (GSM_EXT.has(ch)) units += 2; else { ucs = true; break; } }
  if (ucs) { const n = [...t].reduce((a, ch) => a + (ch.codePointAt(0) > 0xffff ? 2 : 1), 0); return { encoding: 'unicode', length: n, parts: n === 0 ? 0 : n <= 70 ? 1 : Math.ceil(n / 67) }; }
  return { encoding: 'gsm', length: units, parts: units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153) };
}

const PROVIDERS = ['test', 'twilio', 'termii', 'kudisms'];

// ---------------------------------------------------------------- settings (the keys are sealed like every other secret)
const DEFAULTS = { provider: 'test', per_minute: 60, quiet_start: 8, quiet_end: 21, country: '', twilio: { sid: '', token: '', sms_from: '', wa_from: '', service_sid: '' }, termii: { api_key: '', sender_id: '' }, kudisms: { api_key: '', sender_id: '' } };
export function textSettings() {
  const s = safeJson(getSetting('text_channel', '{}'), {}), t = s.twilio || {}, m = s.termii || {}, k = s.kudisms || {};
  return {
    provider: PROVIDERS.includes(s.provider) ? s.provider : 'test',
    per_minute: Math.max(5, Math.min(600, Math.round(Number(s.per_minute)) || DEFAULTS.per_minute)),
    quiet_start: Number.isInteger(s.quiet_start) && s.quiet_start >= 0 && s.quiet_start <= 23 ? s.quiet_start : DEFAULTS.quiet_start,
    quiet_end: Number.isInteger(s.quiet_end) && s.quiet_end >= 1 && s.quiet_end <= 24 ? s.quiet_end : DEFAULTS.quiet_end,
    country: String(s.country || '').replace(/\D/g, '').slice(0, 4),
    twilio: { sid: String(t.sid || ''), token: t.token ? unseal(t.token) || '' : '', sms_from: String(t.sms_from || ''), wa_from: String(t.wa_from || ''), service_sid: String(t.service_sid || '') },
    termii: { api_key: m.api_key ? unseal(m.api_key) || '' : '', sender_id: String(m.sender_id || '') },
    kudisms: { api_key: k.api_key ? unseal(k.api_key) || '' : '', sender_id: String(k.sender_id || '') },
  };
}
/** What the screen may see: the same settings with each key replaced by "is it set". */
export function textSettingsView() {
  const s = textSettings();
  return { ...s, twilio: { ...s.twilio, token: '', has_token: !!s.twilio.token }, termii: { ...s.termii, api_key: '', has_key: !!s.termii.api_key }, kudisms: { ...s.kudisms, api_key: '', has_key: !!s.kudisms.api_key } };
}
export function saveTextSettings(input = {}) {
  const cur = textSettings(), i = input || {};
  const next = {
    provider: PROVIDERS.includes(i.provider) ? i.provider : cur.provider,
    per_minute: i.per_minute !== undefined ? Math.max(5, Math.min(600, Math.round(Number(i.per_minute)) || cur.per_minute)) : cur.per_minute,
    quiet_start: i.quiet_start !== undefined ? Number(i.quiet_start) : cur.quiet_start,
    quiet_end: i.quiet_end !== undefined ? Number(i.quiet_end) : cur.quiet_end,
    country: i.country !== undefined ? String(i.country).replace(/\D/g, '').slice(0, 4) : cur.country,
    twilio: { ...cur.twilio }, termii: { ...cur.termii }, kudisms: { ...cur.kudisms },
  };
  if (!(next.quiet_start >= 0 && next.quiet_start <= 23 && next.quiet_end >= 1 && next.quiet_end <= 24 && next.quiet_start < next.quiet_end)) throw bad('The sending hours must start before they end, for example 8 to 21.');
  if (i.twilio) for (const k of ['sid', 'sms_from', 'wa_from', 'service_sid']) if (i.twilio[k] !== undefined) next.twilio[k] = String(i.twilio[k]).trim().slice(0, 80);
  if (i.twilio?.token) next.twilio.token = String(i.twilio.token).trim();
  if (i.termii?.sender_id !== undefined) next.termii.sender_id = String(i.termii.sender_id).trim().slice(0, 40);
  if (i.termii?.api_key) next.termii.api_key = String(i.termii.api_key).trim();
  if (i.kudisms?.sender_id !== undefined) next.kudisms.sender_id = String(i.kudisms.sender_id).trim().slice(0, 11);   // Kudi SMS allows 11 characters
  if (i.kudisms?.api_key) next.kudisms.api_key = String(i.kudisms.api_key).trim();
  if (next.provider === 'kudisms' && !(next.kudisms.api_key && next.kudisms.sender_id)) throw bad('Kudi SMS needs the API key and an approved sender ID.');
  if (next.provider === 'twilio' && !(next.twilio.sid && next.twilio.token && (next.twilio.sms_from || next.twilio.wa_from || next.twilio.service_sid))) throw bad('Twilio needs the Account SID, the Auth Token and at least one sending number (or a Messaging Service SID).');
  if (next.provider === 'termii' && !(next.termii.api_key && next.termii.sender_id)) throw bad('Termii needs the API key and a sender ID.');
  setSetting('text_channel', JSON.stringify({ ...next, twilio: { ...next.twilio, token: next.twilio.token ? seal(next.twilio.token) : '' }, termii: { ...next.termii, api_key: next.termii.api_key ? seal(next.termii.api_key) : '' }, kudisms: { ...next.kudisms, api_key: next.kudisms.api_key ? seal(next.kudisms.api_key) : '' } }));
  return textSettingsView();
}
/** Can this client send this kind of text with the provider that is set up? */
export function channelReady(channel, s = textSettings()) {
  if (s.provider === 'test') return true;
  if (s.provider === 'twilio') return channel === 'whatsapp' ? !!s.twilio.wa_from : !!(s.twilio.sms_from || s.twilio.service_sid);
  if (s.provider === 'termii' || s.provider === 'kudisms') return channel === 'sms';
  return false;
}

// ---------------------------------------------------------------- providers
const TWILIO = () => process.env.TWILIO_BASE_URL || 'https://api.twilio.com';
const TERMII = () => process.env.TERMII_BASE_URL || 'https://api.ng.termii.com';
const KUDISMS = () => process.env.KUDISMS_BASE_URL || 'https://my.kudisms.net';
const NAMES = { twilio: 'Twilio', termii: 'Termii', kudisms: 'Kudi SMS' };

/** Kudi SMS answers with a code in the body ("000" is success). https://www.kudisms.net/docs/errors */
async function deliverKudi(k, to, body) {
  let res, json;
  try {
    // gateway 2: numbers on Do-Not-Disturb are not delivered to, and are refunded
    res = await fetch(`${KUDISMS()}/api/sms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: k.api_key, senderID: k.sender_id, recipients: to.replace(/^\+/, ''), message: body, gateway: '2' }), signal: AbortSignal.timeout(20000) });
    json = await res.json().catch(() => ({}));
  } catch (e) { throw fail(`Could not reach Kudi SMS (${e.cause?.code || (e.name === 'TimeoutError' ? 'timed out' : e.message)}).`); }
  const code = String(json.error_code ?? '');
  if (res.ok && code === '000') return { id: String(json.data?.[0] ?? '').split('|')[1] || 'kudisms-' + now() };
  const msg = `Kudi SMS: ${String(json.msg || `answered ${res.status}`).slice(0, 250)}${code ? ` (code ${code})` : ''}`;
  if (code === '107') throw fail(msg, { permanent: true, suppress: 'invalid' });
  // wrong key, account, sender ID or message: trying again cannot help. No credit (109) and their own faults are tried again.
  const permanent = ['009', '100', '101', '103', '104', '105', '106', '108', '111', '114', '185', '188', '300'].includes(code) || (!code && res.status >= 400 && res.status < 500 && res.status !== 429);
  throw fail(msg, { permanent });
}
const fail = (message, { permanent = false, suppress = '' } = {}) => Object.assign(new Error(message), { permanent, suppress });

/** Hand one text to the provider. Resolves { id }; rejects with { permanent, suppress } so the queue knows whether to retry. */
export async function deliverText(s, { channel, to, body, content_sid = '', content_vars = '', callback = '' }) {
  if (s.provider === 'test') return { id: 'test-' + Math.random().toString(36).slice(2, 10) };
  if (!channelReady(channel, s)) throw fail(`${CHANNELS[channel]} is not set up for ${s.provider === 'twilio' ? 'Twilio (add a WhatsApp number)' : 'this provider'}.`, { permanent: true });
  if (s.provider === 'kudisms') return deliverKudi(s.kudisms, to, body);
  let res, json;
  try {
    if (s.provider === 'twilio') {
      const t = s.twilio, f = new URLSearchParams();
      f.set('To', (channel === 'whatsapp' ? 'whatsapp:' : '') + to);
      if (channel === 'whatsapp') f.set('From', 'whatsapp:' + t.wa_from.replace(/^whatsapp:/, ''));
      else if (t.sms_from) f.set('From', t.sms_from); else f.set('MessagingServiceSid', t.service_sid);
      if (channel === 'whatsapp' && content_sid) { f.set('ContentSid', content_sid); if (content_vars) f.set('ContentVariables', content_vars); } else f.set('Body', body);
      if (callback) f.set('StatusCallback', callback);
      res = await fetch(`${TWILIO()}/2010-04-01/Accounts/${encodeURIComponent(t.sid)}/Messages.json`, { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from(`${t.sid}:${t.token}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: f, signal: AbortSignal.timeout(20000) });
    } else {
      res = await fetch(`${TERMII()}/api/sms/send`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: to.replace(/^\+/, ''), from: s.termii.sender_id, sms: body, type: 'plain', channel: 'generic', api_key: s.termii.api_key }), signal: AbortSignal.timeout(20000) });
    }
    json = await res.json().catch(() => ({}));
  } catch (e) { throw fail(`Could not reach ${s.provider === 'twilio' ? 'Twilio' : 'Termii'} (${e.cause?.code || e.name === 'TimeoutError' ? 'timed out' : e.message}).`); }   // network trouble: try again later
  if (res.ok) {
    const id = s.provider === 'twilio' ? json.sid : json.message_id;
    if (!id) throw fail(json.message || 'The provider did not confirm the message.', { permanent: true });
    return { id: String(id) };
  }
  const msg = json.message || json.error || `The provider answered ${res.status}.`;
  if (s.provider === 'twilio') {
    if (json.code === 21610) throw fail('This number replied STOP to your Twilio number.', { permanent: true, suppress: 'stop' });
    if ([21211, 21214, 21217, 21614, 63015, 63016].includes(json.code)) throw fail(`Twilio says the number cannot receive this message (${json.code}). ${msg}`, { permanent: true, suppress: 'invalid' });
    if (res.status === 401 || res.status === 403) throw fail('Twilio did not accept the Account SID and Auth Token. Check them in the setup.', { permanent: true });
  } else if (res.status === 401 || res.status === 403 || /api.?key|invalid/i.test(String(msg)) && res.status < 500) throw fail('Termii did not accept the API key or sender ID. Check them in the setup.', { permanent: true });
  throw fail(String(msg).slice(0, 300), { permanent: res.status >= 400 && res.status < 500 && res.status !== 429 });
}

// ---------------------------------------------------------------- consent and suppression
export const isSuppressed = (phone, channel) => !!get('SELECT 1 x FROM phone_suppressions WHERE phone=? AND channel=?', phone, channel);
export const suppressionReason = (phone, channel) => get('SELECT reason FROM phone_suppressions WHERE phone=? AND channel=?', phone, channel)?.reason || '';
export function suppressPhone(phone, channel, reason) { run('INSERT OR REPLACE INTO phone_suppressions(phone,channel,reason,created_at) VALUES(?,?,?,?)', phone, channel, reason, now()); }

/** Record that someone agreed (or did not) to texts on a channel. `how` says where it came from, for the proof. */
export function setConsent(contactId, channel, on, how = 'admin') {
  const col = statusCol(channel), c = get('SELECT * FROM contacts WHERE id=?', contactId);
  if (!c) throw bad('Not found', 404);
  if (on) {
    if (!normalizePhone(c.phone, textSettings().country)) throw bad('Add a valid phone number (with the country code, like +2348012345678) before marking this person as opted in.');
    const phone = normalizePhone(c.phone, textSettings().country);
    if (isSuppressed(phone, channel)) throw bad('That number replied STOP. Only they can rejoin, by texting START to your number.', 409);
    run(`UPDATE contacts SET ${col}='subscribed', text_consent_at=COALESCE(text_consent_at, ?), text_consent_source=CASE WHEN text_consent_source='' OR text_consent_source IS NULL THEN ? ELSE text_consent_source END WHERE id=?`, now(), how, contactId);
  } else run(`UPDATE contacts SET ${col}='unsubscribed' WHERE id=?`, contactId);
}

/** A reply from a phone: STOP words switch that channel off, START words switch it back on for someone who had agreed before. Returns what it did. */
export function handleReply(fromRaw, body) {
  const channel = /^whatsapp:/i.test(String(fromRaw)) ? 'whatsapp' : 'sms', phone = normalizePhone(fromRaw, textSettings().country);
  const word = String(body || '').trim().toLowerCase().replace(/[^a-z ]/g, '').trim();
  if (!phone) return 'ignored';
  const col = statusCol(channel);
  if (['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit', 'optout', 'opt out'].includes(word)) {
    suppressPhone(phone, channel, 'stop');
    run(`UPDATE contacts SET ${col}='unsubscribed' WHERE phone=? OR phone=?`, phone, phone.replace(/^\+/, ''));
    return 'stopped';
  }
  if (['start', 'unstop', 'yes'].includes(word)) {
    const had = get(`SELECT id FROM contacts WHERE (phone=? OR phone=?) AND ${col}='unsubscribed'`, phone, phone.replace(/^\+/, ''));
    if (!had) return 'ignored';
    run('DELETE FROM phone_suppressions WHERE phone=? AND channel=? AND reason=?', phone, channel, 'stop');
    run(`UPDATE contacts SET ${col}='subscribed' WHERE id=?`, had.id);
    return 'started';
  }
  return 'ignored';
}

// ---------------------------------------------------------------- who gets a campaign
const STOP_LINE = { sms: '\nReply STOP to opt out', whatsapp: '\nReply STOP to unsubscribe' };
/** The text one person receives: merge tags filled, and the opt-out line added when it is missing. */
export function renderText(body, contact, channel, { marketing = true } = {}) {
  let t = mergeTags(String(body || ''), { ...contactData(contact), phone: contact.phone || '' }).trim();
  if (marketing && !/\bstop\b/i.test(t)) t += STOP_LINE[channel] || STOP_LINE.sms;
  return t;
}
/** Of the people an audience reaches by email rules, those who can be texted on this channel, and why the others cannot. */
export function eligible(rows, channel) {
  const cc = textSettings().country, col = statusCol(channel), out = [], why = { no_phone: 0, not_opted_in: 0, stopped: 0 };
  const seen = new Set();
  for (const c of rows) {
    const phone = normalizePhone(c.phone, cc);
    if (!phone) { why.no_phone++; continue; }
    if (c[col] !== 'subscribed') { why.not_opted_in++; continue; }
    if (isSuppressed(phone, channel)) { why.stopped++; continue; }
    if (seen.has(phone)) continue;                                          // two contacts, one phone: text it once
    seen.add(phone); out.push({ ...c, phone });
  }
  return { people: out, why };
}

// ---------------------------------------------------------------- campaigns
const CAMP_FIELDS = ['name', 'channel', 'body', 'content_sid', 'content_vars'];
export const campaignOut = (c) => ({ ...c, audience: safeJson(c.audience, {}), counts: Object.fromEntries(all('SELECT status, COUNT(*) n FROM text_messages WHERE campaign_id=? GROUP BY status', c.id).map((r) => [r.status, r.n])) });
export function saveCampaign(id, b) {
  const cur = id ? get('SELECT * FROM text_campaigns WHERE id=?', id) : null;
  if (id && !cur) throw bad('Not found', 404);
  if (cur && !['draft', 'scheduled'].includes(cur.status)) throw bad('Only drafts and scheduled campaigns can be changed.');
  const v = (k, d = '') => (b[k] !== undefined ? b[k] : cur ? cur[k] : d);
  const channel = v('channel', 'sms');
  if (!CHANNELS[channel]) throw bad('Choose SMS or WhatsApp.');
  const name = String(v('name')).trim().slice(0, 120);
  if (!name) throw bad('Give the campaign a name.');
  const body = String(v('body')).slice(0, 1600);
  const audience = JSON.stringify(b.audience ?? (cur ? safeJson(cur.audience, {}) : {}));
  const f = [name, channel, body, String(v('content_sid')).trim().slice(0, 60), String(v('content_vars')).slice(0, 2000)];
  if (cur) run(`UPDATE text_campaigns SET ${CAMP_FIELDS.map((k) => k + '=?').join(',')}, audience=? WHERE id=?`, ...f, audience, id);
  else id = Number(run(`INSERT INTO text_campaigns(${CAMP_FIELDS.join(',')},audience,status,created_at) VALUES(?,?,?,?,?,?,'draft',?)`, ...f, audience, now()).lastInsertRowid);
  return id;
}

/** Queue one message per eligible person and start sending (or wait for the scheduled time). */
export function startCampaign(id, resolve, { scheduleAt = null } = {}) {
  const c = get('SELECT * FROM text_campaigns WHERE id=?', id);
  if (!c) throw bad('Not found', 404);
  if (!['draft', 'scheduled'].includes(c.status)) throw bad('This campaign has already been sent.');
  if (!String(c.body).trim() && !(c.channel === 'whatsapp' && c.content_sid)) throw bad('Write the message first.');
  if (unfilled(c.body)) throw bad(`Replace ${unfilled(c.body)} with your own words first.`);
  const s = textSettings();
  if (!channelReady(c.channel, s)) throw bad(`${CHANNELS[c.channel]} is not set up yet. Open Setup and add your provider details.`);
  if (scheduleAt && scheduleAt > now() + 60000) { run("UPDATE text_campaigns SET status='scheduled', scheduled_at=? WHERE id=?", scheduleAt, id); return { scheduled: true }; }
  const { people, why } = eligible(resolve(safeJson(c.audience, {})), c.channel);
  if (!people.length) throw bad('Nobody in that audience can be texted: ' + whyText(why));
  const done = queueTexts(c, people);
  return { queued: people.length, ...(done ? { parts: get('SELECT parts FROM text_campaigns WHERE id=?', id).parts } : {}), skipped: why };
}

const QUEUE_BATCH = 1000;
const queuing = new Set(); // client:campaign whose texts are being queued right now

/** Put one text per person in the queue: the first batch at once, the rest in the background so other requests are still
 *  answered. text_campaigns.queuing stays 1 until all are in. Returns true when everything was queued straight away. */
function queueTexts(c, people) {
  const at = now();
  const insert = (from) => {
    for (const p of people.slice(from, from + QUEUE_BATCH)) {
      const text = renderText(c.body, p, c.channel);
      run("INSERT INTO text_messages(campaign_id,contact_id,phone,channel,body,parts,status,send_at,created_at) VALUES(?,?,?,?,?,?,'queued',?,?)", c.id, p.id, p.phone, c.channel, text, textParts(text).parts, at, at);
    }
  };
  const finish = () => run('UPDATE text_campaigns SET queuing=0, total=(SELECT COUNT(*) FROM text_messages WHERE campaign_id=?), parts=(SELECT COALESCE(SUM(parts),0) FROM text_messages WHERE campaign_id=?) WHERE id=?', c.id, c.id, c.id);
  tx(() => {
    run("UPDATE text_campaigns SET status='sending', queuing=1, total=?, parts=0, sent_at=NULL, scheduled_at=NULL WHERE id=?", people.length, c.id);
    insert(0);
  });
  if (people.length <= QUEUE_BATCH) { finish(); return true; }
  const key = currentWs() + ':' + c.id;
  queuing.add(key);
  (async () => {
    for (let from = QUEUE_BATCH; from < people.length; from += QUEUE_BATCH) {
      await breathe();
      if (maintenance.on) return;           // processTexts picks it up again afterwards
      if (get('SELECT status FROM text_campaigns WHERE id=?', c.id)?.status !== 'sending') break;   // cancelled meanwhile
      tx(() => insert(from));
    }
    finish();
  })().catch((e) => console.error('[texts queue]', e.message)).finally(() => queuing.delete(key));
  return false;
}

/** After a restart: queue whoever was still missing from a half-queued campaign. */
function resumeQueuing(resolve) {
  for (const c of all("SELECT * FROM text_campaigns WHERE queuing=1 AND status='sending'")) {
    if (queuing.has(currentWs() + ':' + c.id)) continue;
    const have = new Set(all('SELECT phone FROM text_messages WHERE campaign_id=?', c.id).map((r) => r.phone));
    const missing = eligible(resolve(safeJson(c.audience, {})), c.channel).people.filter((p) => !have.has(p.phone));
    queueTexts(c, missing);
  }
}
export const whyText = (w) => [w.no_phone && `${w.no_phone} have no usable phone number`, w.not_opted_in && `${w.not_opted_in} have not agreed to texts on this channel`, w.stopped && `${w.stopped} replied STOP`].filter(Boolean).join(', ') || 'the audience is empty';

// ---------------------------------------------------------------- the queue (called from the worker, one client at a time)
const inHours = (s, d = new Date()) => d.getHours() >= s.quiet_start && d.getHours() < s.quiet_end;
export async function processTexts({ baseUrl, secret, resolve, at = new Date() } = {}) {
  const s = textSettings();
  // scheduled campaigns that are due
  for (const c of all("SELECT id FROM text_campaigns WHERE status='scheduled' AND scheduled_at<=?", now())) { try { startCampaign(c.id, resolve); } catch (e) { run("UPDATE text_campaigns SET status='draft', scheduled_at=NULL WHERE id=?", c.id); } }
  if (resolve) resumeQueuing(resolve);
  const live = get("SELECT COUNT(*) n FROM text_messages WHERE status='queued' AND send_at<=?", now()).n;
  if (!live) { finishTexts(); return 0; }
  let done = 0;
  const sentLastMinute = () => get("SELECT COUNT(*) n FROM text_messages WHERE campaign_id IS NOT NULL AND sent_at>? AND status IN ('sent','delivered')", now() - 60000).n;
  const rows = all(`SELECT m.* FROM text_messages m LEFT JOIN text_campaigns c ON c.id=m.campaign_id WHERE m.status='queued' AND m.send_at<=? AND (m.campaign_id IS NULL OR c.status='sending') ORDER BY m.id LIMIT 20`, now());
  for (const m of rows) {
    const marketing = m.campaign_id !== null;
    if (marketing && (!inHours(s, at) || sentLastMinute() >= s.per_minute)) continue;      // outside the allowed hours or at the speed limit: wait
    const col = statusCol(m.channel), c = m.contact_id ? get('SELECT * FROM contacts WHERE id=?', m.contact_id) : null;
    if (marketing && (!c || c[col] !== 'subscribed' || isSuppressed(m.phone, m.channel))) { run("UPDATE text_messages SET status='skipped', error='No longer opted in' WHERE id=?", m.id); continue; }
    const camp = marketing ? get('SELECT * FROM text_campaigns WHERE id=?', m.campaign_id) : null;
    try {
      const vars = camp?.content_vars ? mergeTags(camp.content_vars, { ...contactData(c || {}), phone: m.phone }) : '';
      const r = await deliverText(s, { channel: m.channel, to: m.phone, body: m.body, content_sid: camp?.content_sid || '', content_vars: vars, callback: baseUrl && secret ? `${baseUrl.replace(/\/$/, '')}/webhook/${secret}/twilio` : '' });
      run("UPDATE text_messages SET status='sent', provider_id=?, sent_at=?, error=NULL WHERE id=?", r.id, now(), m.id); done++;
    } catch (e) {
      if (e.suppress) suppressPhone(m.phone, m.channel, e.suppress);
      if (!e.permanent && m.attempts < 2) run('UPDATE text_messages SET attempts=attempts+1, send_at=?, error=? WHERE id=?', now() + 60000 * (m.attempts + 1), e.message.slice(0, 300), m.id);
      else run("UPDATE text_messages SET status='failed', error=? WHERE id=?", e.message.slice(0, 300), m.id);
    }
  }
  finishTexts();
  return done;
}
function finishTexts() {
  for (const c of all("SELECT id FROM text_campaigns WHERE status='sending' AND COALESCE(queuing,0)=0")) {
    if (!get("SELECT 1 x FROM text_messages WHERE campaign_id=? AND status='queued'", c.id)) run("UPDATE text_campaigns SET status='sent', sent_at=? WHERE id=?", now(), c.id);
  }
}

/** One text to one number, now (a code, a reminder). Marketing rules do not apply, but a STOP is still respected. */
export async function sendSingle({ to, body, channel = 'sms', baseUrl, secret }) {
  const s = textSettings(), phone = normalizePhone(to, s.country);
  if (!phone) throw bad('“to” must be a phone number with the country code, like +2348012345678.');
  if (!CHANNELS[channel]) throw bad('“channel” must be sms or whatsapp.');
  const text = String(body || '').trim();
  if (!text) throw bad('Add the “body” of the message.');
  if (text.length > 1600) throw bad('That message is too long (1600 characters at most).');
  { const why = suppressionReason(phone, channel); if (why === 'stop') throw bad('That number asked not to receive texts (it replied STOP).', 409); if (why) throw bad('That number cannot receive texts (the provider said it is not valid).', 409); }
  if (!channelReady(channel, s)) throw bad(`${CHANNELS[channel]} is not set up for this client yet.`, 409);
  const parts = textParts(text).parts;
  const id = Number(run("INSERT INTO text_messages(campaign_id,contact_id,phone,channel,body,parts,status,send_at,created_at) VALUES(NULL,NULL,?,?,?,?,'queued',?,?)", phone, channel, text, parts, now(), now()).lastInsertRowid);
  try {
    const r = await deliverText(s, { channel, to: phone, body: text, callback: baseUrl && secret ? `${baseUrl.replace(/\/$/, '')}/webhook/${secret}/twilio` : '' });
    run("UPDATE text_messages SET status='sent', provider_id=?, sent_at=? WHERE id=?", r.id, now(), id);
    return { ok: true, id, to: phone, channel, parts };
  } catch (e) {
    run("UPDATE text_messages SET status='failed', error=? WHERE id=?", e.message.slice(0, 300), id);
    if (e.suppress) suppressPhone(phone, channel, e.suppress);
    throw bad('The text could not be sent: ' + e.message, 502);
  }
}

/** A delivery report from the provider: delivered, or failed with a reason. */
export function handleStatus(providerId, status, errorCode = '') {
  if (!providerId) return false;
  const m = get('SELECT id, status FROM text_messages WHERE provider_id=?', providerId);
  if (!m) return false;
  const st = String(status).toLowerCase();
  if (['delivered', 'read'].includes(st)) run("UPDATE text_messages SET status='delivered' WHERE id=?", m.id);
  else if (['failed', 'undelivered'].includes(st)) run("UPDATE text_messages SET status='failed', error=? WHERE id=?", `Not delivered${errorCode ? ` (provider error ${errorCode})` : ''}`, m.id);
  return true;
}

/** Ask Kudi SMS to post delivery reports to `url`. It holds one address per account. https://www.kudisms.net/docs/callback */
export async function registerKudiReports(url) {
  const k = textSettings().kudisms;
  if (!k.api_key) throw bad('Save your Kudi SMS API key first.');
  let res, json;
  try {
    res = await fetch(`${KUDISMS()}/api/callback`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: k.api_key, url }), signal: AbortSignal.timeout(20000) });
    json = await res.json().catch(() => ({}));
  } catch (e) { throw bad(`Could not reach Kudi SMS (${e.cause?.code || e.message}).`); }
  // the answer is not documented, so only a clear refusal counts as one
  if (!res.ok || json.status === 'error' || (json.error_code && String(json.error_code) !== '000')) throw bad(`Kudi SMS did not accept the address: ${String(json.msg || `it answered ${res.status}`).slice(0, 200)}`);
  return { ok: true };
}

/**
 * A Kudi SMS delivery report: { status, api_reference, data: { recipient, code, description } }.
 * Kudi SMS does not say that api_reference is the ID it gave when the text was sent, so fall back to
 * the newest text to that number (last three days) that has no result yet.
 */
export function handleKudiReport(report) {
  const d = report?.data || {}, st = String(report?.status || '').toUpperCase();
  if (!['DELIVRD', 'UNDELIVRD', 'EXPIRED', 'REJECTD'].includes(st)) return false;   // UNKNOWN tells us nothing
  const ref = String(report.api_reference || '').split('|').pop();
  let m = ref && get('SELECT id FROM text_messages WHERE provider_id=?', ref);
  const digits = String(d.recipient || '').replace(/\D/g, '');
  if (!m && digits) m = get("SELECT id FROM text_messages WHERE phone=? AND channel='sms' AND status='sent' AND sent_at>? ORDER BY id DESC", '+' + digits, now() - 3 * 86400000);
  if (!m) return false;
  if (st === 'DELIVRD') run("UPDATE text_messages SET status='delivered', error=NULL WHERE id=?", m.id);
  else run("UPDATE text_messages SET status='failed', error=? WHERE id=?", `Not delivered: ${String(d.description || st.toLowerCase()).slice(0, 150)}`, m.id);
  return true;
}

export const recentMessages = (campaignId, limit = 50) => all('SELECT id, phone, status, error, parts, sent_at FROM text_messages WHERE campaign_id=? ORDER BY id DESC LIMIT ?', campaignId, limit);
