// View in browser, the public archive, and two-step sign-in. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-web2fa-'));
process.env.MAILPILOT_DATA = data;
const T = await import('../lib/twofactor.js');
const { buildEmail } = await import('../lib/render.js');
const db = await import('../lib/db.js');

// ---------------------------------------------------------------- two-step codes (RFC 6238 test values)
test('codes match the published test values, and a code works only once', () => {
  const secret = T.base32(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(T.codeAt(secret, Math.floor(59 / 30)), '287082');
  assert.equal(T.codeAt(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(T.checkCode(secret, '287 082', 0, 59000), 1);                       // spaces are fine
  assert.equal(T.checkCode(secret, '287082', 1, 59000), null);                       // that step was already used
  assert.equal(T.checkCode(secret, '287082', 0, 59000 + 30000), 1);                  // a clock half a minute out still works
  assert.equal(T.checkCode(secret, '287082', 0, 59000 + 120000), null);              // but not two minutes
  assert.equal(T.checkCode(secret, 'abcdef', 0, 59000), null);
  assert.deepEqual(T.unbase32(T.base32(Buffer.from('hello'))), Buffer.from('hello'));
  assert.match(T.otpauthUri('ABC', 'Admin'), /^otpauth:\/\/totp\/MailPilot:Admin\?secret=ABC&issuer=MailPilot/);
});

// ---------------------------------------------------------------- view in browser (merge tag and automatic line)
test('{{view_url}} points to the web version, and an automatic line can be added at the top', () => {
  const tpl = { mode: 'html', subject: 'Hi', html: '<p>Hello {{first_name}}</p><a href="{{view_url}}">web</a>', text: '' };
  const out = buildEmail(tpl, { email: 'a@b.com', first_name: 'Ann' }, { baseUrl: 'https://m.example.com', token: 'abc123', trackClicks: true, trackOpens: true });
  assert.match(out.html, /href="https:\/\/m\.example\.com\/v\/abc123"/, 'the link is not rerouted through click tracking');
  const auto = buildEmail({ ...tpl, html: '<p>Hello</p>' }, { email: 'a@b.com' }, { baseUrl: 'https://m.example.com', token: 'abc123', viewLine: 'View in your browser' });
  assert.match(auto.html, /View in your browser/); assert.match(auto.html, /https:\/\/m\.example\.com\/v\/abc123/);
  assert.ok(auto.html.indexOf('View in your browser') < auto.html.indexOf('Hello'), 'it sits at the top');
  const own = buildEmail(tpl, { email: 'a@b.com' }, { baseUrl: 'https://m.example.com', token: 'abc123', viewLine: 'View in your browser' });
  assert.ok(!own.html.includes('View in your browser'), 'an email with its own link does not get a second one');
  const one = buildEmail({ ...tpl, html: '<p>Hello</p>' }, { email: 'a@b.com' }, { baseUrl: 'https://m.example.com', token: 'abc123', viewLine: 'View in your browser', personal: true });
  assert.ok(!one.html.includes('View in your browser'), 'a one-to-one email is left alone');
});

// ---------------------------------------------------------------- seed one sent campaign, a draft, and one message
const t = Date.now() - 86400e3;
db.run("INSERT INTO campaigns(name,subject,preheader,html,status,created_at,sent_at,track_opens,track_clicks) VALUES('May news','Big May news','What is new this month','<p>Hello {{first_name|friend}}, read on: <a href=\"https://example.org/story\">story</a></p>','sent',?,?,1,1)", t, t);
db.run("INSERT INTO campaigns(name,subject,html,status,created_at) VALUES('Draft','Not yet','<p>soon</p>','draft',?)", t);
db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('jane@example.com','Jane',?)", t);
db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(1,1,'sent','ffee0011223344556677',?,?,?)", t, t, t);
db.closeAllDbs();

const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_OPERATOR_PASSWORD: 'operator-password-for-tests', MAILPILOT_PUBLIC_URL: base, MAILPILOT_LOGIN_LIMIT: '200' };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const post = (url, body, cookie = '') => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', cookie }, body: JSON.stringify(body) });
const cookieOf = (r) => (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const api = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
test('the server starts', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  admin = cookieOf(await post('/api/login', { password: 'admin-password-for-tests' }));
  assert.ok(admin);
});

// ---------------------------------------------------------------- the web version
test('the link in an email opens that person\'s own copy as a page, with safe headers and no tracking picture', async () => {
  const r = await fetch(`${base}/v/ffee0011223344556677`);
  assert.equal(r.status, 200);
  const html = await r.text();
  assert.match(html, /Hello Jane/); assert.match(html, /\/u\/ffee0011223344556677/, 'their own unsubscribe link still works');
  assert.ok(!html.includes('/t/o/'), 'viewing the web version is not counted as an open');
  assert.match(r.headers.get('content-security-policy'), /default-src 'none'/); assert.ok(!/script-src/.test(r.headers.get('content-security-policy')));
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await fetch(`${base}/v/ffee0011223344556677aa`)).status, 404);
});

test('the admin can set the automatic line and the archive title', async () => {
  const s = await (await api(admin, 'PUT', '/api/archive', { title: 'Newsroom', about: 'Everything we send.', view_link: true })).json();
  assert.deepEqual([s.title, s.view_link], ['Newsroom', true]);
  assert.equal((await (await api(admin, 'GET', '/api/archive')).json()).title, 'Newsroom');
});

// ---------------------------------------------------------------- the public archive
test('nothing is public until the admin publishes it', async () => {
  const idx = await (await fetch(`${base}/archive/w1x`)).text();
  assert.match(idx, /Nothing has been published yet/); assert.ok(!idx.includes('Big May news'));
  assert.equal((await fetch(`${base}/archive/w1x/1`)).status, 404);
});

test('only a campaign that has been sent can be published; then it shows to anyone, as an anonymous reader would see it', async () => {
  assert.equal((await api(admin, 'POST', '/api/campaigns/2/public', { on: true })).status, 400);               // a draft
  assert.equal((await api(admin, 'POST', '/api/campaigns/1/public', { on: true })).status, 200);
  const idx = await (await fetch(`${base}/archive/w1x`)).text();
  assert.match(idx, /Newsroom/); assert.match(idx, /Big May news/); assert.match(idx, /What is new this month/); assert.ok(!idx.includes('Not yet'));
  const page = await fetch(`${base}/archive/w1x/1`), html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, /Hello friend/); assert.ok(!html.includes('Jane') && !html.includes('jane@example.com'), 'no personal details');
  assert.ok(!html.includes('/t/o/') && !html.includes('/u/'), 'no tracking and no personal links');
  assert.equal((await fetch(`${base}/archive/w1x/2`)).status, 404);
});

test('the feed lists published campaigns with their address', async () => {
  const r = await fetch(`${base}/archive/w1x/feed.xml`), xml = await r.text();
  assert.match(r.headers.get('content-type'), /rss\+xml/);
  assert.match(xml, /<title>Newsroom<\/title>/); assert.match(xml, /<item><title>Big May news<\/title><link>[^<]*\/archive\/w1x\/1<\/link>/);
});

test('taking it off removes it everywhere at once', async () => {
  await api(admin, 'POST', '/api/campaigns/1/public', { on: false });
  assert.equal((await fetch(`${base}/archive/w1x/1`)).status, 404);
  assert.ok(!(await (await fetch(`${base}/archive/w1x/feed.xml`)).text()).includes('Big May news'));
  await api(admin, 'POST', '/api/campaigns/1/public', { on: true });
  await api(admin, 'POST', '/api/campaigns/1/archive', { archived: true });                                  // a campaign the admin archived is hidden too
  assert.equal((await fetch(`${base}/archive/w1x/1`)).status, 404);
});

test('operators can publish; the log records it', async () => {
  const op = cookieOf(await post('/api/login', { password: 'operator-password-for-tests' }));
  assert.equal((await api(op, 'POST', '/api/campaigns/1/public', { on: false })).status, 200);
  const log = (await (await api(admin, 'GET', '/api/activity')).json()).rows.map((x) => x.action);
  assert.ok(log.includes('Changed whether a campaign is on the public archive') && log.includes('Changed the web version and archive settings'));
});

// ---------------------------------------------------------------- two-step sign-in
let secret, recovery;
const stepNow = () => Math.floor(Date.now() / 1000 / 30);
test('two-step sign-in is off until it is set up, and needs the password first', async () => {
  assert.equal((await (await api(admin, 'GET', '/api/security')).json()).two_factor.on, false);
  const r = await (await api(admin, 'POST', '/api/security/2fa/start', {})).json();
  assert.match(r.secret, /^[A-Z2-7]{32}$/); assert.match(r.uri, /^otpauth:\/\/totp\//);
  secret = r.secret;
  assert.equal((await post('/api/security/2fa/enable', { code: '000000' }, admin)).status, 400);                  // a wrong code does not turn it on
  assert.equal((await (await api(admin, 'GET', '/api/security')).json()).two_factor.on, false);
});

test('a correct code turns it on and gives eight recovery codes once', async () => {
  const r = await post('/api/security/2fa/enable', { code: T.codeAt(secret, stepNow()) }, admin), j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.recovery.length, 8); assert.match(j.recovery[0], /^[0-9a-f]{5}-[0-9a-f]{5}$/);
  recovery = j.recovery;
  const st = (await (await api(admin, 'GET', '/api/security')).json()).two_factor;
  assert.deepEqual([st.on, st.recovery_left], [true, 8]);
  assert.ok(!JSON.stringify(await (await api(admin, 'GET', '/api/security')).json()).includes(secret), 'the secret is never shown again');
});

test('the password alone no longer opens anything', async () => {
  const r = await post('/api/login', { password: 'admin-password-for-tests' }), j = await r.json();
  assert.equal(j.needs_code, true); assert.ok(j.ticket); assert.ok(!cookieOf(r).includes('mp_session'), 'no session until the code is given');
  assert.equal((await fetch(base + '/api/campaigns', { headers: { cookie: cookieOf(r) } })).status, 401);
});

test('a wrong code is refused; the right code signs in; the same code cannot be used twice', async () => {
  const ticket = (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket;
  const bad = await post('/api/login/2fa', { ticket, code: '123456' }); assert.equal(bad.status, 401);
  const good = await post('/api/login/2fa', { ticket, code: T.codeAt(secret, stepNow() + 1) }), cookie = cookieOf(good);   // the next step: this one was used to turn it on
  assert.equal(good.status, 200); assert.equal((await fetch(base + '/api/campaigns', { headers: { cookie } })).status, 200);
  const again = (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket;
  assert.equal((await post('/api/login/2fa', { ticket: again, code: T.codeAt(secret, stepNow() + 1) })).status, 401, 'a code that was used is refused');
  assert.equal((await post('/api/login/2fa', { ticket, code: T.codeAt(secret, stepNow() + 1) })).status, 401, 'a finished sign-in cannot be reused');
});

test('too many wrong codes end that sign-in and ask for the password again', async () => {
  const ticket = (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket;
  let last;
  for (let i = 0; i < 6; i++) last = await post('/api/login/2fa', { ticket, code: '000000' });
  assert.equal((await last.json()).restart, true);
  assert.equal((await post('/api/login/2fa', { ticket, code: T.codeAt(secret, stepNow() - 1) })).status, 401);
});

test('a recovery code signs in once, and the operator password is not affected', async () => {
  const ticket = (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket;
  const r = await post('/api/login/2fa', { ticket, code: recovery[0].toUpperCase() }); assert.equal(r.status, 200);
  assert.equal((await r.json()).recovery_left, 7);
  const t2 = (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket;
  assert.equal((await post('/api/login/2fa', { ticket: t2, code: recovery[0] })).status, 401, 'used recovery codes are gone');
  assert.equal((await post('/api/login', { password: 'operator-password-for-tests' })).status, 200);
});

test('turning it off and making new recovery codes both need a current code', async () => {
  const cookie = cookieOf(await post('/api/login/2fa', { ticket: (await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ticket, code: recovery[1] }));
  assert.ok(cookie);
  const more = await post('/api/security/2fa/codes', { code: recovery[2] }, cookie), mj = await more.json();
  assert.equal(more.status, 200); assert.equal(mj.recovery.length, 8);
  assert.equal((await post('/api/security/2fa/disable', { code: recovery[3] }, cookie)).status, 400, 'old recovery codes stop working when new ones are made');
  assert.equal((await post('/api/security/2fa/disable', { code: mj.recovery[0] }, cookie)).status, 200);
  assert.equal((await (await api(cookie, 'GET', '/api/security')).json()).two_factor.on, false);
  assert.equal((await post('/api/login', { password: 'admin-password-for-tests' })).status, 200);
  assert.equal((await (await post('/api/login', { password: 'admin-password-for-tests' })).json()).ok, true);
});

test('the log shows two-step changes and sign-ins', async () => {
  const log = (await (await api(admin, 'GET', '/api/activity')).json()).rows.map((x) => x.action);
  for (const a of ['Turned on two-step sign-in', 'Turned off two-step sign-in', 'Signed in with a recovery code', 'Wrong two-step code']) assert.ok(log.includes(a), a);
});
