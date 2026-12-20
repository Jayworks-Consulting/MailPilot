// Text messages (SMS and WhatsApp): numbers, consent, STOP, quiet hours, providers and the web/API surface. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-texts-'));
const data2 = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-texts2-'));

// ---------------------------------------------------------------- a pretend Twilio and Termii
const seen = [];
let counter = 0;
const fake = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const form = req.url.includes('Messages.json') ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw || '{}');
    seen.push({ url: req.url, auth: req.headers.authorization, form });
    const to = String(form.To || form.to || '');
    if (req.url === '/api/callback') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(form.token === 'kudi-key' ? { status: 'success' } : { status: 'error', error_code: '100', msg: 'Token provided is invalid.' })); }
    if (req.url === '/api/sms') {   // Kudi SMS answers 200 and puts the outcome in the body
      const err = { '0002': '107', '0003': '109', '0004': '100' }[String(form.recipients).slice(-4)];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(err ? { status: 'error', error_code: err, msg: 'refused' } : { status: 'success', error_code: '000', data: [form.recipients + '|K' + ++counter] }));
    }
    const out = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (to.endsWith('0001')) return out(400, { code: 21610, message: 'Attempt to send to unsubscribed recipient' });
    if (to.endsWith('0002')) return out(400, { code: 21211, message: 'Invalid To number' });
    if (to.endsWith('0003')) return out(503, { message: 'try again' });
    if (req.url.includes('Messages.json')) return out(201, { sid: 'SM' + ++counter });
    return out(200, { message_id: 'T' + ++counter });
  });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const fakeUrl = `http://127.0.0.1:${fake.address().port}`;
process.env.TWILIO_BASE_URL = fakeUrl; process.env.TERMII_BASE_URL = fakeUrl; process.env.KUDISMS_BASE_URL = fakeUrl;
process.env.MAILPILOT_DATA = data;
const db = await import('../lib/db.js');
const T = await import('../lib/texts.js');
const { operatorDenied } = await import('../lib/roles.js');

// ---------------------------------------------------------------- numbers and length
test('phone numbers are cleaned to +country digits, or refused', () => {
  assert.equal(T.normalizePhone('+234 801 234 5678'), '+2348012345678');
  assert.equal(T.normalizePhone('0801 234 5678', '234'), '+2348012345678', 'a leading 0 takes the client country code');
  assert.equal(T.normalizePhone('0801 234 5678'), '', 'but not when we do not know the country');
  assert.equal(T.normalizePhone('00234 801 234 5678'), '+2348012345678');
  assert.equal(T.normalizePhone('whatsapp:+15551234567'), '+15551234567');
  assert.equal(T.normalizePhone('12345'), '');
  assert.equal(T.normalizePhone('call me'), '');
  assert.equal(T.normalizePhone(''), '');
});
test('a text is counted the way the phone company bills it', () => {
  assert.deepEqual(T.textParts('Hello'), { encoding: 'gsm', length: 5, parts: 1 });
  assert.equal(T.textParts('a'.repeat(160)).parts, 1);
  assert.equal(T.textParts('a'.repeat(161)).parts, 2);
  assert.equal(T.textParts('a'.repeat(306)).parts, 2);
  assert.equal(T.textParts('a'.repeat(307)).parts, 3);
  assert.equal(T.textParts('Sale 🎉').encoding, 'unicode');
  assert.equal(T.textParts('x'.repeat(71) + 'é€'.slice(0, 0) + '🎉').parts, 2, 'an emoji drops the limit to 70');
  assert.equal(T.textParts('€'.repeat(81)).parts, 2, 'some symbols count twice');
  assert.equal(T.textParts('').parts, 0);
});

// ---------------------------------------------------------------- settings
test('provider keys are sealed on disk and never shown again', () => {
  assert.throws(() => T.saveTextSettings({ provider: 'twilio', twilio: { sid: 'ACx' } }), /Auth Token/);
  assert.throws(() => T.saveTextSettings({ provider: 'termii', termii: { sender_id: 'X' } }), /API key/);
  assert.throws(() => T.saveTextSettings({ quiet_start: 22, quiet_end: 8 }), /start before they end/);
  const v = T.saveTextSettings({ provider: 'twilio', country: '+234', per_minute: 3, quiet_start: 8, quiet_end: 21, twilio: { sid: 'ACtest', token: 'secret-token-123', sms_from: '+15550001111', wa_from: '+15550002222' } });
  assert.equal(v.twilio.token, ''); assert.equal(v.twilio.has_token, true); assert.equal(v.country, '234'); assert.equal(v.per_minute, 5, 'the speed has a floor');
  assert.equal(T.textSettings().twilio.token, 'secret-token-123');
  assert.ok(!db.getSetting('text_channel').includes('secret-token-123'), 'the token is not stored as plain text');
  assert.equal(operatorDenied('PUT', '/api/texts/settings'), true); assert.equal(operatorDenied('GET', '/api/texts/settings'), false); assert.equal(operatorDenied('POST', '/api/texts/campaigns'), false);
});

// ---------------------------------------------------------------- people, consent and STOP
const person = (email, phone, o = {}) => Number(db.run('INSERT INTO contacts(email,first_name,phone,sms_status,wa_status,created_at) VALUES(?,?,?,?,?,?)', email, o.name || email.split('@')[0], phone, o.sms || 'none', o.wa || 'none', Date.now()).lastInsertRowid);
const everyone = () => db.all('SELECT * FROM contacts ORDER BY id');
const ada = person('ada@x.com', '+2348012340010', { name: 'Ada', sms: 'subscribed' });
const bob = person('bob@x.com', '+2348012340011', { name: 'Bob' });                                   // has a number, never agreed
const cy = person('cy@x.com', '+2348012340012', { name: 'Cy', sms: 'subscribed', wa: 'subscribed' });   // local format
const dee = person('dee@x.com', '', { name: 'Dee', sms: 'subscribed' });                              // agreed but no number
const eli = person('eli@x.com', '+2348012340010', { name: 'Eli', sms: 'subscribed' });                // the same phone as Ada
const stopper = person('stop@x.com', '+2348012340001', { name: 'Sam', sms: 'subscribed' });           // the fake provider says this one replied STOP
const badnum = person('bad@x.com', '+2348012340002', { name: 'Bad', sms: 'subscribed' });
const flaky = person('flaky@x.com', '+2348012340003', { name: 'Flo', sms: 'subscribed' });

test('only people who agreed to that channel, with a usable number, are texted, and a shared number once', () => {
  const sms = T.eligible(everyone(), 'sms');
  assert.deepEqual(sms.people.map((p) => p.email), ['ada@x.com', 'cy@x.com', 'stop@x.com', 'bad@x.com', 'flaky@x.com']);
  assert.deepEqual(sms.why, { no_phone: 1, not_opted_in: 1, stopped: 0 });
  assert.equal(T.eligible([{ id: 99, email: 'l@x.com', phone: '0801 234 0099', sms_status: 'subscribed' }], 'sms').people[0].phone, '+2348012340099', 'a local-format number is cleaned when used');
  assert.deepEqual(T.eligible(everyone(), 'whatsapp').people.map((p) => p.email), ['cy@x.com'], 'a yes to SMS is not a yes to WhatsApp');
});
test('marking someone as opted in needs a real number, and the proof is kept', () => {
  assert.throws(() => T.setConsent(dee, 'sms', true), /valid phone number/);
  T.setConsent(bob, 'sms', true, 'told us at the shop');
  const b = db.get('SELECT * FROM contacts WHERE id=?', bob);
  assert.equal(b.sms_status, 'subscribed'); assert.equal(b.text_consent_source, 'told us at the shop'); assert.ok(b.text_consent_at);
  T.setConsent(bob, 'sms', false);
  assert.equal(db.get('SELECT sms_status s FROM contacts WHERE id=?', bob).s, 'unsubscribed');
});
test('STOP switches a number off, only they can switch it on, and chatter is ignored', () => {
  assert.equal(T.handleReply('+2348012340012', 'Stop.'), 'stopped');
  assert.equal(db.get('SELECT sms_status s FROM contacts WHERE id=?', cy).s, 'unsubscribed');
  assert.equal(db.get('SELECT wa_status s FROM contacts WHERE id=?', cy).s, 'subscribed', 'an SMS STOP does not touch WhatsApp');
  assert.equal(T.isSuppressed('+2348012340012', 'sms'), true);
  assert.throws(() => T.setConsent(cy, 'sms', true), /replied STOP/, 'the team cannot override it');
  assert.equal(T.handleReply('+2348012340012', 'thanks for the sale'), 'ignored');
  assert.equal(T.handleReply('+2348012340012', 'START'), 'started');
  assert.equal(db.get('SELECT sms_status s FROM contacts WHERE id=?', cy).s, 'subscribed');
  assert.equal(T.isSuppressed('+2348012340012', 'sms'), false);
  assert.equal(T.handleReply('+2348019999999', 'START'), 'ignored', 'START from someone who never agreed does nothing');
  assert.equal(T.handleReply('whatsapp:+2348012340012', 'STOP'), 'stopped');
  assert.equal(db.get('SELECT wa_status s FROM contacts WHERE id=?', cy).s, 'unsubscribed');
  T.handleReply('whatsapp:+2348012340012', 'START');
});
test('the text is merged and always carries the opt-out line, once', () => {
  assert.equal(T.renderText('Hi {{first_name}}, sale on', { first_name: 'Ada', email: 'a@x.com', phone: '+1' }, 'sms'), 'Hi Ada, sale on\nReply STOP to opt out');
  assert.equal(T.renderText('Sale. Text STOP to quit', { first_name: 'A', email: 'a@x.com' }, 'sms'), 'Sale. Text STOP to quit');
  assert.equal(T.renderText('Your code is 1234', { email: 'a@x.com' }, 'sms', { marketing: false }), 'Your code is 1234', 'a one-to-one text gets no opt-out line');
});

// ---------------------------------------------------------------- a campaign, end to end through the queue
const resolve = () => everyone();
test('a campaign queues one text per eligible person and respects the allowed hours and the speed limit', async () => {
  const id = T.saveCampaign(null, { name: 'Friday sale', channel: 'sms', body: 'Hi {{first_name}}, sale on Friday!', audience: { all: true } });
  assert.throws(() => T.startCampaign(T.saveCampaign(null, { name: 'Empty', body: '' }), resolve), /Write the message/);
  const r = T.startCampaign(id, resolve);
  assert.equal(r.queued, 5); assert.deepEqual(r.skipped, { no_phone: 1, not_opted_in: 1, stopped: 0 });
  assert.throws(() => T.startCampaign(id, resolve), /already been sent/);
  const night = new Date(2026, 0, 5, 3, 0), noon = new Date(2026, 0, 5, 12, 0);
  seen.length = 0;
  assert.equal(await T.processTexts({ resolve, at: night }), 0, 'nothing goes out at 3am');
  assert.equal(seen.length, 0); assert.equal(db.get("SELECT COUNT(*) n FROM text_messages WHERE status='queued'").n, 5);
  const sent = await T.processTexts({ resolve, at: noon });
  assert.equal(sent, 2, 'Ada and Cy are delivered to the provider');
  const st = (email) => db.get('SELECT m.* FROM text_messages m JOIN contacts c ON c.id=m.contact_id WHERE c.email=? AND m.campaign_id=?', email, id);
  assert.equal(st('ada@x.com').status, 'sent'); assert.match(st('ada@x.com').provider_id, /^SM/);
  const first = seen.find((x) => x.form.To === '+2348012340010');
  assert.equal(first.auth, 'Basic ' + Buffer.from('ACtest:secret-token-123').toString('base64')); assert.equal(first.form.From, '+15550001111');
  assert.equal(first.form.Body, 'Hi Ada, sale on Friday!\nReply STOP to opt out');
  assert.equal(st('stop@x.com').status, 'failed', 'a number that already said STOP to Twilio is not retried');
  assert.equal(T.isSuppressed('+2348012340001', 'sms'), true, '...and is remembered');
  assert.equal(st('bad@x.com').status, 'failed'); assert.match(st('bad@x.com').error, /cannot receive/);
  assert.equal(st('flaky@x.com').status, 'queued', 'a provider hiccup is retried later'); assert.equal(st('flaky@x.com').attempts, 1);
  assert.equal(T.campaignOut(db.get('SELECT * FROM text_campaigns WHERE id=?', id)).status, 'sending');
  for (let i = 0; i < 3; i++) { db.run("UPDATE text_messages SET send_at=? WHERE status='queued'", Date.now() - 1); await T.processTexts({ resolve, at: noon }); }
  assert.equal(st('flaky@x.com').status, 'failed', 'after three tries it gives up');
  assert.equal(db.get('SELECT status FROM text_campaigns WHERE id=?', id).status, 'sent', 'the campaign finishes when nothing is waiting');
  assert.deepEqual(T.handleStatus('SM1', 'delivered'), true); assert.equal(db.get('SELECT status s FROM text_messages WHERE provider_id=?', 'SM1').s, 'delivered');
  assert.equal(T.handleStatus('SMnope', 'delivered'), false);
});
test('someone who says STOP after the campaign was queued is not texted', async () => {
  const id = T.saveCampaign(null, { name: 'Second', channel: 'sms', body: 'Another one', audience: { all: true } });
  db.run("UPDATE contacts SET sms_status='subscribed' WHERE id IN (?,?)", ada, cy);
  db.run('DELETE FROM phone_suppressions'); db.run("UPDATE contacts SET phone='+2348012340010' WHERE id=?", ada);
  T.startCampaign(id, () => db.all('SELECT * FROM contacts WHERE id IN (?,?)', ada, cy));
  T.handleReply('+2348012340010', 'STOP');
  seen.length = 0;
  await T.processTexts({ resolve, at: new Date(2026, 0, 5, 12, 0) });
  assert.deepEqual(seen.map((x) => x.form.To), ['+2348012340012'], 'only Cy is texted');
  assert.equal(db.get("SELECT status s FROM text_messages WHERE campaign_id=? AND contact_id=?", id, ada).s, 'skipped');
});
test('WhatsApp uses its own number, the whatsapp: prefix and an approved template', async () => {
  const id = T.saveCampaign(null, { name: 'WA', channel: 'whatsapp', body: '', content_sid: 'HX123', content_vars: '{"1":"{{first_name}}"}', audience: { all: true } });
  T.setConsent(cy, 'whatsapp', true);
  T.startCampaign(id, () => db.all('SELECT * FROM contacts WHERE id=?', cy));
  seen.length = 0;
  await T.processTexts({ resolve, at: new Date(2026, 0, 5, 12, 0) });
  assert.equal(seen[0].form.To, 'whatsapp:+2348012340012'); assert.equal(seen[0].form.From, 'whatsapp:+15550002222');
  assert.equal(seen[0].form.ContentSid, 'HX123'); assert.equal(seen[0].form.ContentVariables, '{"1":"Cy"}'); assert.ok(!('Body' in seen[0].form));
});
test('one text to one number: no opt-out line, STOP still respected, Termii works too', async () => {
  seen.length = 0;
  const r = await T.sendSingle({ to: '0801 234 0099', body: 'Your code is 4821' });
  assert.equal(r.to, '+2348012340099'); assert.equal(seen[0].form.Body, 'Your code is 4821');
  T.suppressPhone('+2348012340098', 'sms', 'stop');
  await assert.rejects(T.sendSingle({ to: '+2348012340098', body: 'hi' }), (e) => e.status === 409);
  await assert.rejects(T.sendSingle({ to: 'nope', body: 'hi' }), /phone number/);
  await assert.rejects(T.sendSingle({ to: '+2348012340097', body: '' }), /body/);
  await assert.rejects(T.sendSingle({ to: '+2348012340002', body: 'hi' }), (e) => e.status === 502 && /could not be sent/.test(e.message));
  await assert.rejects(T.sendSingle({ to: '+2348012340002', body: 'hi' }), (e) => e.status === 409 && /not valid/.test(e.message), 'a number the provider rejected is not tried again');
  await assert.rejects(T.sendSingle({ to: '+2348012340003', body: 'hi' }), /could not be sent/);
  T.saveTextSettings({ provider: 'termii', termii: { api_key: 'termii-key', sender_id: 'MailPilot' } });
  seen.length = 0;
  await T.sendSingle({ to: '+2348012340077', body: 'via termii' });
  assert.deepEqual([seen[0].form.to, seen[0].form.from, seen[0].form.api_key, seen[0].form.sms], ['2348012340077', 'MailPilot', 'termii-key', 'via termii']);
  await assert.rejects(T.sendSingle({ to: '+2348012340077', body: 'x', channel: 'whatsapp' }), (e) => e.status === 409, 'Termii cannot do WhatsApp');
  T.saveTextSettings({ provider: 'test' });
  assert.match((await T.sendSingle({ to: '+2348012340077', body: 'test mode' })).ok ? 'ok' : '', /ok/);
});

// ---------------------------------------------------------------- the web app and the public API
db.closeAllDbs();
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, key;
test.after(() => { child?.kill(); fake.close(); for (const d of [data, data2]) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data2, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (method, url, body, cookie = admin) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const v1 = (method, url, body) => fetch(base + '/api/v1' + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: body === undefined ? undefined : JSON.stringify(body) });
const J = async (r) => r.json();

test('the server starts and the text setup is saved without ever returning the key', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  key = (await J(await api('POST', '/api/keys', { name: 'Texts' }))).key;
  let s = await J(await api('GET', '/api/texts/settings'));
  assert.equal(s.provider, 'test'); assert.equal(s.ready.sms, true); assert.match(s.webhook, /\/webhook\/[a-f0-9]+\/twilio$/);
  assert.equal((await api('PUT', '/api/texts/settings', { provider: 'twilio', twilio: { sid: 'ACx' } })).status, 400);
  const put = await api('PUT', '/api/texts/settings', { provider: 'twilio', country: '234', quiet_start: 0, quiet_end: 24, twilio: { sid: 'ACweb', token: 'web-token-999', sms_from: '+15550003333' } });
  s = await J(put); assert.equal(put.status, 200); assert.ok(!JSON.stringify(s).includes('web-token-999')); assert.equal(s.twilio.has_token, true);
  assert.equal((await J(await api('GET', '/api/texts/settings'))).ready.whatsapp, false, 'no WhatsApp number yet');
});
test('contacts keep a clean number, consent needs one, and the team can record it', async () => {
  assert.equal((await api('POST', '/api/contacts', { email: 'bad@x.com', phone: 'abc' })).status, 400);
  const id = (await J(await api('POST', '/api/contacts', { email: 'web@x.com', first_name: 'Web', phone: '0801 234 1111' }))).id;
  let list = await J(await api('GET', '/api/contacts?q=web@x.com')); assert.equal(list.rows[0].phone, '+2348012341111');
  assert.equal((await api('POST', `/api/contacts/${id}/text-consent`, { channel: 'sms', on: true })).status, 200);
  list = await J(await api('GET', '/api/contacts?q=web@x.com')); assert.equal(list.rows[0].sms_status, 'subscribed');
  const noPhone = (await J(await api('POST', '/api/contacts', { email: 'nophone@x.com' }))).id;
  assert.equal((await api('POST', `/api/contacts/${noPhone}/text-consent`, { channel: 'sms', on: true })).status, 400);
  assert.equal((await api('PUT', '/api/contacts/' + id, { phone: '' })).status, 200);
  list = await J(await api('GET', '/api/contacts?q=web@x.com')); assert.deepEqual([list.rows[0].phone, list.rows[0].sms_status], ['', 'none'], 'removing the number removes the consent that went with it');
  await api('PUT', '/api/contacts/' + id, { phone: '+2348012341111' }); await api('POST', `/api/contacts/${id}/text-consent`, { channel: 'sms', on: true });
});
test('the public API adds a number with consent, sends one text, and refuses nonsense', async () => {
  let r = await v1('POST', '/contacts', { email: 'api@x.com', phone: '+2348012342222', sms_consent: true, consent_source: 'checkout page' });
  assert.equal(r.status, 201); const c = (await J(r)).contact;
  assert.deepEqual([c.phone, c.sms_status, c.whatsapp_status], ['+2348012342222', 'subscribed', 'none']);
  assert.equal((await v1('POST', '/contacts', { email: 'api2@x.com', sms_consent: true })).status, 400, 'consent without a number');
  assert.equal((await v1('POST', '/contacts', { email: 'api3@x.com', phone: 'xx' })).status, 400);
  seen.length = 0;
  r = await v1('POST', '/texts', { to: '+2348012342222', body: 'Your order has shipped' });
  assert.equal(r.status, 200); assert.equal((await J(r)).to, '+2348012342222');
  assert.equal(seen[0].form.Body, 'Your order has shipped'); assert.equal(seen[0].auth, 'Basic ' + Buffer.from('ACweb:web-token-999').toString('base64'));
  assert.equal((await v1('POST', '/texts', { to: 'nope', body: 'x' })).status, 400);
  assert.equal((await v1('POST', '/texts', { to: '+2348012342222', body: 'x', channel: 'whatsapp' })).status, 409, 'no WhatsApp number set up');
});
test('a campaign through the app: audience count explains who is left out, it sends, and Twilio can report STOP and delivery', async () => {
  const lid = (await J(await api('POST', '/api/lists', { name: 'Shoppers' }))).id;
  const ids = {};
  for (const [email, phone, yes] of [['p1@x.com', '+2348012343001', true], ['p2@x.com', '+2348012343002', true], ['p3@x.com', '+2348012343003', false], ['p4@x.com', '', false]]) {
    ids[email] = (await J(await api('POST', '/api/contacts', { email, first_name: email.slice(0, 2), phone, list_ids: [lid] }))).id;
    if (yes) await api('POST', `/api/contacts/${ids[email]}/text-consent`, { channel: 'sms', on: true });
  }
  const a = await J(await api('POST', '/api/texts/audience', { audience: { lists: [lid] }, channel: 'sms' }));
  assert.equal(a.count, 2); assert.equal(a.of, 4); assert.deepEqual(a.why, { no_phone: 1, not_opted_in: 1, stopped: 0 });
  const pv = await J(await api('POST', '/api/texts/preview', { body: 'Hello {{first_name}} ' + 'x'.repeat(150), channel: 'sms' }));
  assert.equal(pv.parts, 2); assert.match(pv.text, /Reply STOP/);
  const id = (await J(await api('POST', '/api/texts/campaigns', { name: 'Web campaign', channel: 'sms', body: 'Hi {{first_name}}, new arrivals!', audience: { lists: [lid] } }))).id;
  assert.equal((await api('POST', `/api/texts/campaigns/${id}/send`, { schedule_at: Date.now() + 3600e3 })).status, 200);
  assert.equal((await J(await api('GET', '/api/texts/campaigns/' + id))).status, 'scheduled');
  assert.equal((await api('PUT', '/api/texts/campaigns/' + id, { name: 'Renamed' })).status, 200, 'a scheduled one can still be edited');
  assert.equal((await api('POST', `/api/texts/campaigns/${id}/cancel`)).status, 200);
  const id2 = (await J(await api('POST', '/api/texts/campaigns', { name: 'Go', channel: 'sms', body: 'Go now', audience: { lists: [lid] } }))).id;
  seen.length = 0;
  assert.equal((await J(await api('POST', `/api/texts/campaigns/${id2}/send`, {}))).queued, 2);
  let c;
  for (let i = 0; i < 40; i++) { c = await J(await api('GET', '/api/texts/campaigns/' + id2)); if (c.status === 'sent') break; await new Promise((r) => setTimeout(r, 500)); }
  assert.equal(c.status, 'sent'); assert.equal(c.counts.sent, 2); assert.equal(seen.length, 2);
  const hook = (await J(await api('GET', '/api/texts/settings'))).webhook.replace(base, '');
  const form = (o) => fetch(base + hook, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
  assert.equal((await fetch(base + hook.replace(/[a-f0-9]{6}\//, 'abcdef/'), { method: 'POST', body: '' })).status, 403, 'a wrong secret is refused');
  const msg = await J(await api('GET', '/api/texts/campaigns/' + id2));
  assert.ok(msg.recent.every((m) => m.status === 'sent'));
  assert.equal((await form({ From: '+2348012343001', Body: 'STOP', SmsStatus: 'received' })).status, 200);
  let list = await J(await api('GET', '/api/contacts?q=p1@x.com')); assert.equal(list.rows[0].sms_status, 'unsubscribed');
  const again = await J(await api('POST', '/api/texts/audience', { audience: { lists: [lid] }, channel: 'sms' })); assert.equal(again.count, 1);
  assert.equal((await v1('POST', '/texts', { to: '+2348012343001', body: 'hello' })).status, 409, 'the API respects STOP too');
});
test('their data export shows the text consent, and erasing removes the texts', async () => {
  const list = await J(await api('GET', '/api/contacts?q=p2@x.com')); const id = list.rows[0].id;
  const ex = await J(await api('GET', `/api/contacts/${id}/export`));
  assert.equal(ex.texts.phone, '+2348012343002'); assert.equal(ex.texts.sms, 'subscribed'); assert.equal(ex.texts.received.length, 1); assert.match(ex.texts.received[0].message, /Go now/);
  assert.equal((await api('POST', `/api/contacts/${id}/erase`, { keep_block: true })).status, 200);
  const sent = (await J(await api('GET', '/api/texts/campaigns'))).find((c) => c.name === 'Go');
  assert.equal((await J(await api('GET', '/api/texts/campaigns/' + sent.id))).recent.length, 1, 'their message is gone, the other person’s stays');
});

test('a large text campaign is queued in batches, is not finished early, and completes after an interruption', async () => {
  const { people } = { people: Array.from({ length: 2500 }, (_, i) => ({ id: 100000 + i, email: `b${i}@x.com`, phone: '+234803' + String(1000000 + i), sms_status: 'subscribed' })) };
  const id = T.saveCampaign(null, { name: 'Big', channel: 'sms', body: 'Sale', audience: { all: true } });
  const r = T.startCampaign(id, () => people);
  assert.equal(r.queued, 2500);
  const count = () => db.get('SELECT COUNT(*) n FROM text_messages WHERE campaign_id=?', id).n;
  const row = () => db.get('SELECT * FROM text_campaigns WHERE id=?', id);
  assert.equal(count(), 1000, 'only the first batch holds up the request');
  assert.equal(row().queuing, 1);
  for (let i = 0; i < 100 && row().queuing; i++) await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual([count(), row().total, row().queuing], [2500, 2500, 0]);
  // as if the server had stopped halfway
  db.run('DELETE FROM text_messages WHERE campaign_id=? AND id > (SELECT MIN(id) + 999 FROM text_messages WHERE campaign_id=?)', id, id);
  db.run('UPDATE text_campaigns SET queuing=1 WHERE id=?', id);
  await T.processTexts({ resolve: () => people, at: new Date(2026, 0, 5, 3, 0) });   // at night: queues, sends nothing
  for (let i = 0; i < 100 && row().queuing; i++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(count(), 2500, 'everyone once');
  assert.equal(row().status, 'sending');
});

test('Kudi SMS: sends in its format, reads its error codes, and cannot do WhatsApp', async () => {
  assert.throws(() => T.saveTextSettings({ provider: 'kudisms', kudisms: { sender_id: 'X' } }), /API key/);
  const view = T.saveTextSettings({ provider: 'kudisms', kudisms: { api_key: 'kudi-key', sender_id: 'MailPilotSender' } });
  assert.deepEqual([view.kudisms.api_key, view.kudisms.has_key, view.kudisms.sender_id], ['', true, 'MailPilotSe']);
  assert.ok(!db.getSetting('text_channel').includes('kudi-key'), 'the key is stored sealed');
  seen.length = 0;
  await T.sendSingle({ to: '+2348012340077', body: 'via kudi' });
  assert.equal(seen[0].url, '/api/sms');
  assert.deepEqual(seen[0].form, { token: 'kudi-key', senderID: 'MailPilotSe', recipients: '2348012340077', message: 'via kudi', gateway: '2' });
  assert.match(db.get('SELECT provider_id p FROM text_messages ORDER BY id DESC').p, /^K\d+$/);
  const s = T.textSettings(), send = (to) => T.deliverText(s, { channel: 'sms', to, body: 'x' });
  await assert.rejects(send('+2348012340002'), (e) => e.permanent && e.suppress === 'invalid');
  await assert.rejects(send('+2348012340003'), (e) => !e.permanent && /code 109/.test(e.message), 'no credit is tried again');
  await assert.rejects(send('+2348012340004'), (e) => e.permanent && !e.suppress, 'a wrong key is not the number’s fault');
  await assert.rejects(T.sendSingle({ to: '+2348012340077', body: 'x', channel: 'whatsapp' }), (e) => e.status === 409);
});

test('Kudi SMS delivery reports: registered, and matched by ID or by number', async () => {
  T.saveTextSettings({ provider: 'kudisms', kudisms: { api_key: 'kudi-key', sender_id: 'MailPilot' } });
  seen.length = 0;
  await T.registerKudiReports('https://mail.example.test/webhook/abc/kudisms');
  assert.deepEqual(seen[0].form, { token: 'kudi-key', url: 'https://mail.example.test/webhook/abc/kudisms' });
  const sent = async () => { await T.sendSingle({ to: '+2348012340088', body: 'report me' }); return db.get('SELECT id, provider_id p FROM text_messages ORDER BY id DESC'); };
  const state = (id) => db.get('SELECT status s, error e FROM text_messages WHERE id=?', id);
  const first = await sent(), second = await sent();
  assert.equal(T.handleKudiReport({ status: 'DELIVRD', api_reference: first.p, data: { recipient: '2348012340088' } }), true);
  assert.deepEqual([state(first.id).s, state(second.id).s], ['delivered', 'sent'], 'the ID wins over the number');
  assert.equal(T.handleKudiReport({ status: 'UNKNOWN', data: { recipient: '2348012340088' } }), false);
  assert.equal(T.handleKudiReport({ status: 'UNDELIVRD', api_reference: 'SOMETHING_ELSE', data: { recipient: '2348012340088', description: 'Recipient is on DND' } }), true);
  assert.deepEqual([state(second.id).s, state(second.id).e], ['failed', 'Not delivered: Recipient is on DND']);
  assert.equal(T.handleKudiReport({ status: 'DELIVRD', data: { recipient: '2349999999999' } }), false, 'a number we never texted');
});
