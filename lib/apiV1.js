// The public API (/api/v1): lets a client's website, Zapier, Make, a form tool... add contacts and tags in MailPilot.
// Authenticated with an API key (Authorization: Bearer mp_...). A key belongs to ONE client and only sees that client.
import crypto from 'node:crypto';
import { all, get, run, now, suppress, tx, listWorkspaces, currentWs } from './db.js';
import { checkEmail } from './privacy.js';
import { addTags, removeTags, tagList, enrollInAutomations } from './automations.js';
import { emit } from './bus.js';
import { safeJson } from './render.js';
import { sendTransactional } from './transactional.js';
import { previewSegment } from './segments.js';
import { normalizePhone, textSettings, setConsent, sendSingle } from './texts.js';

/** Set by server.js: things the API can ask the server to do without importing it. */
export const handlers = {};

const isEmail = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(s);
export const hashKey = (k) => crypto.createHash('sha256').update(k).digest('hex');
export const newKey = (ws) => `mp_${ws}_${crypto.randomBytes(16).toString('hex')}`;
export const keyWs = (header) => { const m = /^Bearer mp_(\d+)_[a-f0-9]{32}$/.exec(header || ''); return m ? Number(m[1]) : 0; };
const bad = (m, status = 400) => Object.assign(new Error(m), { status });

const hits = new Map(); // key id -> recent request times (120 per minute)
function limited(id) {
  const t = Date.now(), arr = (hits.get(id) || []).filter((x) => t - x < 60000);
  arr.push(t); hits.set(id, arr);
  if (hits.size > 2000) hits.clear();
  return arr.length > 120;
}

const rate = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
function campaignOut(c) {
  const n = (sql, ...p) => get(sql, ...p).n;
  const sent = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", c.id), opened = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='open'", c.id);
  const clicked = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='click'", c.id), bounced = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='bounced'", c.id), complaints = n("SELECT COUNT(*) n FROM events WHERE campaign_id=? AND type='complaint'", c.id);
  return { id: c.id, name: c.name, subject: c.subject, status: c.status, sent_at: c.sent_at ? new Date(c.sent_at).toISOString() : null, stats: { sent, opened, clicked, bounced, complaints, open_rate: rate(opened, sent), click_rate: rate(clicked, sent), bounce_rate: rate(bounced, sent + bounced) } };
}

const asList = (v) => (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '' && x != null);
const contactOut = (c) => ({
  id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, status: c.status, tags: tagList(c.tags), fields: safeJson(c.fields, {}),
  phone: c.phone || '', sms_status: c.sms_status || 'none', whatsapp_status: c.wa_status || 'none',
  lists: all('SELECT l.id, l.name FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=?', c.id), created_at: new Date(c.created_at).toISOString(),
});
const cleanFields = (f) => Object.fromEntries(Object.entries(f && typeof f === 'object' && !Array.isArray(f) ? f : {}).slice(0, 40).map(([k, v]) => [String(k).trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40), String(v ?? '').slice(0, 500)]).filter(([k]) => k));

function resolveLists(items, create) {
  const ids = [], ignored = [];
  for (const it of items) {
    let l = typeof it === 'number' || /^\d+$/.test(String(it)) ? get('SELECT id FROM lists WHERE id=?', Number(it)) : get('SELECT id FROM lists WHERE LOWER(name)=?', String(it).toLowerCase());
    if (!l && create && typeof it === 'string' && !/^\d+$/.test(it)) l = { id: Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', it.slice(0, 80), now()).lastInsertRowid) };
    if (l) ids.push(l.id); else ignored.push(it);
  }
  return { ids, ignored };
}

function upsertContact(b) {
  const email = String(b.email || '').trim().toLowerCase();
  if (!isEmail(email)) throw bad('“email” is missing or does not look valid.');
  { const rule = checkEmail(email); if (!rule.ok) throw bad('This client does not accept that address: ' + rule.message, 422); }
  if (get('SELECT 1 x FROM suppressions WHERE email=?', email)) throw bad('That address is on the do-not-email list (unsubscribed, bounced or erased), so it cannot be added.', 409);
  const fields = cleanFields(b.fields), tags = asList(b.tags).map(String);
  let c = get('SELECT * FROM contacts WHERE email=?', email), created = false;
  if (c) {
    const merged = { ...safeJson(c.fields, {}), ...fields };
    run('UPDATE contacts SET first_name=?, last_name=?, fields=? WHERE id=?', String(b.first_name ?? c.first_name).slice(0, 80), String(b.last_name ?? c.last_name).slice(0, 80), JSON.stringify(merged), c.id);
  } else {
    const id = Number(run("INSERT INTO contacts(email,first_name,last_name,fields,tags,status,source,created_at) VALUES(?,?,?,?,'','subscribed','api',?)", email, String(b.first_name || '').slice(0, 80), String(b.last_name || '').slice(0, 80), JSON.stringify(fields), now()).lastInsertRowid);
    c = get('SELECT * FROM contacts WHERE id=?', id); created = true;
    emit('subscribed', { contact_id: id, source: 'api' });
  }
  if (b.phone !== undefined && String(b.phone).trim()) {
    const p = normalizePhone(b.phone, textSettings().country);
    if (!p) throw bad('“phone” does not look like a phone number. Include the country code, like +2348012345678.');
    run('UPDATE contacts SET phone=? WHERE id=?', p, c.id);
    // agreeing to texts is its own yes, and only the caller can say the person gave it
    for (const [flag, channel] of [['sms_consent', 'sms'], ['whatsapp_consent', 'whatsapp']]) if (b[flag] === true) { try { setConsent(c.id, channel, true, String(b.consent_source || 'api').slice(0, 80)); } catch (e) { throw bad(e.message, e.status || 400); } }
  } else if (b.sms_consent === true || b.whatsapp_consent === true) throw bad('Add the “phone” number that goes with the text consent.');
  const { ids, ignored } = resolveLists(asList(b.lists), !!b.create_lists);
  if (c.status === 'subscribed') {
    for (const lid of ids) { const had = get('SELECT 1 x FROM list_members WHERE list_id=? AND contact_id=?', lid, c.id); run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', lid, c.id); if (!had) enrollInAutomations(lid, [c.id]); }
    if (tags.length) addTags(c.id, tags);
  }
  return { created, contact: contactOut(get('SELECT * FROM contacts WHERE id=?', c.id)), ignored_lists: ignored };
}

/** Handle a /api/v1 request. `key` is the authenticated key row. Returns [status, body]. */
export function route(method, path, query, body, key) {
  if (limited(key.id)) throw bad('Too many requests. The limit is 120 per minute.', 429);
  run('UPDATE api_keys SET last_used=? WHERE id=?', now(), key.id);
  if (method === 'GET' && path === '/ping') return [200, { ok: true, client: listWorkspaces().find((w) => w.id === currentWs())?.name || '' }];
  if (method === 'GET' && path === '/lists') return [200, { lists: all("SELECT l.id, l.name, (SELECT COUNT(*) FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=l.id AND c.status='subscribed') AS subscribers FROM lists l ORDER BY l.id") }];
  if (method === 'GET' && path === '/campaigns') {                                              // read-only results, newest first
    const lim = Math.max(1, Math.min(50, Number(query.limit) || 10));
    return [200, { campaigns: all('SELECT * FROM campaigns WHERE archived=0 ORDER BY COALESCE(sent_at, created_at) DESC LIMIT ?', lim).map(campaignOut) }];
  }
  { const m = method === 'GET' && /^\/campaigns\/(\d+)$/.exec(path); if (m) { const c = get('SELECT * FROM campaigns WHERE id=?', Number(m[1])); if (!c) throw bad('No campaign with that number.', 404); return [200, { campaign: campaignOut(c) }]; } }
  if (method === 'GET' && path === '/segments') return [200, { segments: all('SELECT id, name, match, rules FROM segments ORDER BY name').map((s) => ({ id: s.id, name: s.name, ...previewSegment(s) })) }];
  if (method === 'POST' && path === '/segments/count') {                                         // "how many people would this reach?" for any rules, nothing is saved
    try { return [200, previewSegment({ match: body.match === 'any' ? 'any' : 'all', rules: body.rules || [] })]; }
    catch (e) { throw bad('Those rules could not be used: ' + e.message); }
  }
  if (method === 'GET' && path === '/contacts') {
    const email = String(query.email || '').trim().toLowerCase();
    if (!email) throw bad('Add ?email=person@example.com');
    const c = get('SELECT * FROM contacts WHERE email=?', email);
    if (!c) throw bad('No contact with that address.', 404);
    return [200, { contact: contactOut(c) }];
  }
  if (method === 'POST' && path === '/texts') return sendSingle({ to: body.to, body: body.body, channel: body.channel === 'whatsapp' ? 'whatsapp' : 'sms' }).then((r) => [200, r], (e) => { throw bad(e.message, e.status || 400); });
  if (method === 'POST' && path === '/bounces') {                                              // your own system reports what happened to an address
    const email = String(body.email || '').trim().toLowerCase();
    if (!isEmail(email)) throw bad('“email” is missing or does not look valid.');
    if (!handlers.reportBounce?.(body.event || body.type, email, body.token)) throw bad('“event” must be hard_bounce, soft_bounce, complaint or unsubscribe.');
    return [200, { ok: true }];
  }
  if (method === 'POST' && path === '/send') return sendTransactional(body, key);              // async: the server waits for it
  if (method === 'POST' && path === '/contacts') { const r = upsertContact(body); return [r.created ? 201 : 200, r]; }
  if (method === 'POST' && path === '/contacts/tags') {
    const email = String(body.email || '').trim().toLowerCase(), c = get('SELECT * FROM contacts WHERE email=?', email);
    if (!c) throw bad('No contact with that address.', 404);
    if (c.status !== 'subscribed') throw bad('That contact is not subscribed.', 409);
    if (asList(body.add).length) addTags(c.id, asList(body.add).map(String));
    if (asList(body.remove).length) removeTags(c.id, asList(body.remove).map(String));
    return [200, { contact: contactOut(get('SELECT * FROM contacts WHERE id=?', c.id)) }];
  }
  if (method === 'POST' && path === '/unsubscribe') {
    const email = String(body.email || '').trim().toLowerCase();
    if (!isEmail(email)) throw bad('“email” is missing or does not look valid.');
    const c = get('SELECT * FROM contacts WHERE email=?', email);
    tx(() => { if (c) { run("UPDATE contacts SET status='unsubscribed' WHERE id=?", c.id); run("UPDATE enrollments SET status='stopped', ended_reason='unsubscribed' WHERE contact_id=? AND status='active'", c.id); } suppress(email, 'unsubscribe'); });
    emit('unsub', { ...(c ? { contact_id: c.id } : { email }), source: 'api' });
    return [200, { ok: true, email }];
  }
  throw bad('Unknown API address. See Settings → Connect other tools for what is available.', 404);
}
