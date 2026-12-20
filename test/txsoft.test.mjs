// Transactional email over the API, and soft-bounce counting. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-txsoft-'));
process.env.MAILPILOT_DATA = data;
const { cleanData } = await import('../lib/transactional.js');
const { parseBounce } = await import('../lib/bounces.js');
const db = await import('../lib/db.js');

// ---------------------------------------------------------------- pure
test('your values are tidied, and a *_url must be a real web address', () => {
  assert.deepEqual(cleanData({ 'Order Number': 1042, total: '£59' }), { order_number: '1042', total: '£59' });
  assert.throws(() => cleanData({ items: ['a'] }), /must be text or a number/);
  assert.throws(() => cleanData({ reset_url: 'javascript:alert(1)' }), /full web address/);
  assert.throws(() => cleanData({ reset_url: 'https://a.example/x" onclick="y' }), /full web address/);
  assert.throws(() => cleanData([1]), /must be an object/);
  assert.equal(cleanData({ reset_url: 'https://a.example/x?y=1' }).reset_url, 'https://a.example/x?y=1');
  assert.deepEqual(cleanData(undefined), {});
});

test('a "mailbox full" report is soft, an "unknown user" report is hard', () => {
  const dsn = (status, action) => `Content-Type: multipart/report; report-type=delivery-status\r\n\r\nFinal-Recipient: rfc822; a@b.com\r\nAction: ${action}\r\nStatus: ${status}\r\nhttp://x/u/ffee0011223344556677aabb\r\n`;
  assert.equal(parseBounce(dsn('4.2.2', 'delayed'), 'Delivery failure', 'mailer-daemon@x').hard, false);
  assert.equal(parseBounce(dsn('5.1.1', 'failed'), 'Delivery failure', 'mailer-daemon@x').hard, true);
});

// ---------------------------------------------------------------- seed: a test-mode account, a template, contacts, sent messages
const T = Date.now() - 86400e3;
db.run("INSERT INTO accounts(name,type,from_email,from_name,created_at) VALUES('Test mode','sink','shop@example.com','Shop',?)", T);
db.run("INSERT INTO templates(name,mode,subject,html,text,created_at) VALUES('Order receipt','html','Receipt for order {{order_number}}','<p>Hi {{first_name|there}}, total {{total}}. <a href=\"{{receipt_url}}\">View</a> {{note}}</p>','',?)", T);
for (const e of ['soft@example.com', 'gone@example.com', 'ann@example.com', 'bob@example.com', 'unsub@example.com', 'carl@example.com']) db.run("INSERT INTO contacts(email,first_name,status,created_at) VALUES(?,?,?,?)", e, e.split('@')[0], e === 'unsub@example.com' ? 'unsubscribed' : 'subscribed', T);
db.run("INSERT INTO suppressions(email,reason,created_at) VALUES('unsub@example.com','unsubscribe',?),('gone@example.com','bounce',?)", T, T);
db.run("INSERT INTO campaigns(name,subject,html,status,created_at,sent_at) VALUES('News','News','<p>x</p>','sent',?,?)", T, T);
for (let i = 1; i <= 8; i++) db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(1,?,'sent',?,?,?,?)", ((i - 1) % 4) + 1, 'ab00' + String(i).padStart(2, '0') + 'cd'.repeat(9), T, T, T);
// soft@ = contact 1 (messages 1,5), ann = contact 3 (messages 3,7)
db.closeAllDbs();

const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, key;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const v1 = (method, url, body, k = key) => fetch(base + '/api/v1' + url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k }, body: body === undefined ? undefined : JSON.stringify(body) });
test('the server starts and a key is made', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const k = await (await api(admin, 'POST', '/api/keys', { name: 'Shop' })).json();
  key = k.key; assert.match(key, /^mp_1_/);
});
const outbox = async () => { const r = await (await api(admin, 'GET', '/api/outbox')).json(); return r.rows || r.messages || r; };

// ---------------------------------------------------------------- transactional
test('a template plus your values becomes one email, with no footer and no tracking', async () => {
  const r = await v1('POST', '/send', { to: 'Ada@Example.com', template: 'Order receipt', data: { order_number: '1042', total: '£59.00', receipt_url: 'https://shop.example/r/1042', note: '<b>hi</b>' } });
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, true); assert.equal(j.subject, 'Receipt for order 1042'); assert.equal(j.to, 'ada@example.com');
  const box = await outbox(), m = box.find((x) => /ada@example\.com/.test(JSON.stringify(x)));
  assert.ok(m, 'it reached the test outbox');
  const full = await (await api(admin, 'GET', '/api/outbox/' + m.file)).json(), body = JSON.stringify(full);
  assert.match(body, /total £59\.00/); assert.match(body, /https:\/\/shop\.example\/r\/1042/);
  assert.ok(!/&lt;b&gt;|<b>hi/.test(body) || /&lt;b&gt;hi/.test(body), 'a value is never turned into markup');
  assert.ok(!/unsubscribe/i.test(body), 'no unsubscribe footer'); assert.ok(!/\/t\/o\//.test(body), 'no tracking picture');
});

test('your own html or text works without a template, and a contact\'s name fills in', async () => {
  const r = await v1('POST', '/send', { to: 'ann@example.com', subject: 'Hi {{first_name}}', html: '<p>Your code is {{code}}</p>', data: { code: '4821' } });
  assert.equal(r.status, 200); assert.equal((await r.json()).subject, 'Hi ann');
  const t = await v1('POST', '/send', { to: 'bob@example.com', subject: 'Plain', text: 'Code {{code}}', data: { code: '7' } });
  assert.equal(t.status, 200);
});

test('it is clear when something is missing or wrong', async () => {
  const e = async (body) => { const r = await v1('POST', '/send', body); return [r.status, (await r.json()).error]; };
  assert.deepEqual((await e({ to: 'nope' }))[0], 400);
  assert.match((await e({ to: 'a@b.com', html: '<p>x</p>' }))[1], /subject/);
  assert.match((await e({ to: 'a@b.com', subject: 'x' }))[1], /template|html|text/);
  assert.equal((await e({ to: 'a@b.com', template: 'Missing' }))[0], 404);
  assert.equal((await e({ to: 'a@b.com', template: 'Order receipt', data: { receipt_url: 'javascript:alert(1)' } }))[0], 400);
  assert.equal((await e({ to: 'a@b.com', template: 'Order receipt', account: 'Nobody' }))[0], 404);
  assert.equal((await v1('POST', '/send', { to: 'a@b.com' }, 'mp_1_' + 'a'.repeat(32))).status, 401);
});

test('people who unsubscribed from marketing still get a receipt; bounced addresses do not; nobody is added to contacts', async () => {
  assert.equal((await v1('POST', '/send', { to: 'unsub@example.com', subject: 'Receipt', text: 'thanks' })).status, 200);
  const g = await v1('POST', '/send', { to: 'gone@example.com', subject: 'Receipt', text: 'thanks' });
  assert.equal(g.status, 409); assert.match((await g.json()).error, /cannot receive email/);
  const before = (await (await api(admin, 'GET', '/api/contacts')).json()), list = before.contacts || before.rows || before;
  assert.ok(!list.some((c) => c.email === 'ada@example.com'), 'the receipt did not create a contact');
});

test('a retry with the same idempotency key does not send twice, and the log shows what happened', async () => {
  const send = () => v1('POST', '/send', { to: 'bob@example.com', subject: 'Once', text: 'x', idempotency_key: 'order-9' }).then((r) => r.json());
  const a = await send(), b = await send();
  assert.equal(a.duplicate, undefined); assert.equal(b.duplicate, true); assert.equal(b.id, a.id);
  const log = await (await api(admin, 'GET', '/api/transactional')).json();
  assert.ok(log.rows.length >= 4); assert.equal(log.rows.filter((r) => r.subject === 'Once').length, 1);
  assert.equal(log.last24h.failed || 0, 0);
});

// ---------------------------------------------------------------- soft bounces
const contact = async (email) => { const l = await (await api(admin, 'GET', '/api/contacts')).json(); return (l.contacts || l.rows || l).find((c) => c.email === email); };
const soft = (token, to) => `Content-Type: multipart/report; report-type=delivery-status\r\n\r\nFinal-Recipient: rfc822; ${to}\r\nAction: delayed\r\nStatus: 4.2.2\r\nhttp://x/u/${token}\r\n`;

test('the default is three soft bounces in 30 days', async () => {
  const s = await (await api(admin, 'GET', '/api/deliverability/soft')).json();
  assert.deepEqual([s.settings.soft_limit, s.settings.soft_days, s.people.length, s.stopped], [3, 30, 0, 0]);
});

test('a provider\'s "soft bounce" report is counted, shown in the list, and does not stop the address on its own', async () => {
  const wh = await (await api(admin, 'GET', '/api/webhooks')).json();
  const brevo = (ev, token) => fetch(`${base}/webhook/${wh.secret}/brevo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ event: ev, email: 'bob@example.com', tags: ['mp-' + token] }) });
  assert.equal((await brevo('soft_bounce', 'ab0004' + 'cd'.repeat(9))).status, 200);
  const s = await (await api(admin, 'GET', '/api/deliverability/soft')).json();
  assert.deepEqual(s.people.map((p) => [p.email, p.n, p.left]), [['bob@example.com', 1, 2]]);
  assert.equal((await contact('bob@example.com')).status, 'subscribed');
  assert.equal((await brevo('hard_bounce', 'ab0008' + 'cd'.repeat(9))).status, 200);                  // a hard one still stops at once
  assert.equal((await contact('bob@example.com')).status, 'bounced');
});

test('the Kudi SMS report address takes JSON or form fields, and needs the secret', async () => {
  const wh = await (await api(admin, 'GET', '/api/webhooks')).json();
  const post = (secret, body, type) => fetch(`${base}/webhook/${secret}/kudisms`, { method: 'POST', headers: { 'Content-Type': type }, body });
  assert.equal((await post(wh.secret, JSON.stringify({ status: 'DELIVRD', data: { recipient: '2348000000000' } }), 'application/json')).status, 200);
  assert.equal((await post(wh.secret, 'status=DELIVRD&data%5Brecipient%5D=2348000000000', 'application/x-www-form-urlencoded')).status, 200);
  assert.equal((await post('deadbeef', '{}', 'application/json')).status, 403);
  assert.equal((await api(admin, 'POST', '/api/texts/delivery-reports', {})).status, 400, 'refused without a public https address');
});

test('the library: one soft bounce is only counted; the limit stops the address; an open in between resets the count', async () => {
  child.kill(); await new Promise((r) => setTimeout(r, 600));
  const d = await import('../lib/db.js');
  const S = await import('../lib/softbounce.js');
  const { applyBounce } = await import('../lib/bounces.js');
  const ctx = (fn) => d.inWorkspace(1, fn);
  ctx(() => {
    const m = (i) => d.get('SELECT * FROM messages WHERE id=?', i);
    // soft@ (contact 1): messages 1 and 5
    assert.equal(applyBounce({ kind: 'bounce', hard: false, token: m(1).token }, 'test'), true);
    assert.deepEqual([d.get('SELECT status FROM contacts WHERE id=1').status, S.activeSoft(1).n], ['subscribed', 1]);
    applyBounce({ kind: 'bounce', hard: false, token: m(1).token }, 'test');                           // the same email reported twice counts once
    assert.equal(S.activeSoft(1).n, 1);
    applyBounce({ kind: 'bounce', hard: false, token: m(5).token }, 'test');
    assert.equal(S.activeSoft(1).n, 2);
    assert.deepEqual(S.atRisk().filter((p) => p.email === 'soft@example.com').map((p) => [p.n, p.left]), [[2, 1]]);
    const r = S.recordSoft(1, { messageId: 99, reason: 'full' });                                    // the third one
    assert.deepEqual([r.count, r.stopped], [3, true]);
    assert.equal(d.get('SELECT status FROM contacts WHERE id=1').status, 'bounced');
    assert.equal(d.get("SELECT reason FROM suppressions WHERE email='soft@example.com'").reason, 'soft_bounce');
    assert.equal(S.stoppedBySoft(), 1);
    // ann (contact 3): two soft bounces, then she opens an email, so the count starts again
    S.recordSoft(3, { messageId: 3 }); S.recordSoft(3, { messageId: 7 });
    assert.equal(S.activeSoft(3).n, 2);
    d.run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(7,1,3,'open',?)", Date.now() + 1000);
    assert.equal(S.activeSoft(3).n, 0);
    assert.equal(S.recordSoft(3, { messageId: 11 }).stopped, false);
    // old soft bounces fall out of the window
    d.run('INSERT INTO soft_bounces(contact_id,message_id,at) VALUES(6,100,?)', Date.now() - 40 * 86400000);
    assert.equal(S.activeSoft(6).n, 0);
    // limit 0 means count but never stop
    d.setSetting('deliv_settings', JSON.stringify({ soft_limit: 0 }));
    for (let i = 0; i < 6; i++) S.recordSoft(6, { messageId: 200 + i });
    assert.equal(d.get('SELECT status FROM contacts WHERE id=6').status, 'subscribed');
  });
  d.closeAllDbs();
});
