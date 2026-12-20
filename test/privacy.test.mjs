// Preference centre, people's own data, signup protection, the robot check and the record of consent. Run with:  npm test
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
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-privacy-'));
process.env.MAILPILOT_DATA = data;
const P = await import('../lib/privacy.js');
const db = await import('../lib/db.js');

// ---- pure rules
test('who may sign up: disposable services, blocked domains and an approved-only list, including sub-domains', () => {
  const s = { ...P.DEFAULTS, domain_block: ['spam.example'], domain_allow: [] };
  assert.equal(P.checkEmail('a@gmail.com', s).ok, true);
  assert.deepEqual([P.checkEmail('a@mailinator.com', s).ok, P.checkEmail('a@mailinator.com', s).reason], [false, 'disposable']);
  assert.equal(P.checkEmail('a@MAIL.Spam.Example', s).reason, 'blocked');
  assert.equal(P.checkEmail('a@notspam.example', s).ok, true);                                    // only the real domain and its sub-domains
  assert.equal(P.checkEmail('a@mailinator.com', { ...s, block_disposable: false }).ok, true);
  const only = { ...s, domain_allow: ['acme.com'] };
  assert.equal(P.checkEmail('x@acme.com', only).ok, true); assert.equal(P.checkEmail('x@eu.acme.com', only).ok, true);
  assert.equal(P.checkEmail('x@gmail.com', only).reason, 'not_allowed'); assert.equal(P.checkEmail('x@acme.com.evil.io', only).reason, 'not_allowed');
  assert.deepEqual(P.cleanDomains('@Acme.com, bad domain\nacme.com;x.org'), ['acme.com', 'x.org']);
});

// ---- people and lists, made before the server starts
const run = db.run, T = Date.now() - 86400e3;
run("INSERT INTO lists(name,created_at,public,public_name,public_about) VALUES('Newsletter',?,1,'Weekly newsletter','Our best stories, once a week'),('Offers',?,1,'Special offers','Discounts, now and then'),('Staff',?,0,'','')", T, T, T);   // lists 1, 2, 3
const mk = (email, name, lists) => { const id = Number(run('INSERT INTO contacts(email,first_name,created_at,consent_at,consent_ip) VALUES(?,?,?,?,?)', email, name, T, T, '203.0.113.9').lastInsertRowid); for (const l of lists) run('INSERT INTO list_members(list_id,contact_id) VALUES(?,?)', l, id); run("INSERT INTO messages(contact_id,status,token,send_at,sent_at,created_at) VALUES(?,'sent',?,?,?,?)", id, 'ab' + String(id).padStart(2, '0') + 'cd'.repeat(10), T, T, T); return id; };
const ann = mk('ann@example.com', 'Ann', [1, 2, 3]), bob = mk('bob@example.com', 'Bob', [1]), cy = mk('cy@example.com', 'Cy', [2]), dee = mk('dee@example.com', 'Dee', [3]), eli = mk('eli@example.com', 'Eli', [1, 2]);
const tok = (id) => 'ab' + String(id).padStart(2, '0') + 'cd'.repeat(10);
run("INSERT INTO surveys(name,kind,question,status,created_at) VALUES('NPS','nps','Recommend us?','open',?)", T);
run("INSERT INTO survey_responses(survey_id,contact_id,score,created_at,updated_at) VALUES(1,?,9,?,?)", ann, T, T);
run("INSERT INTO forms(name,list_id,double_optin,created_at) VALUES('Confirm me',1,1,?)", T);                    // form 1
run("INSERT INTO contacts(email,first_name,status,created_at) VALUES('pending@example.com','Pat','pending',?)", T);
const pending = Number(db.get("SELECT id FROM contacts WHERE email='pending@example.com'").id);
run("INSERT INTO confirmations(token,contact_id,form_id,created_at) VALUES('feedface0123456789ab',?,1,?)", pending, Date.now());
db.closeAllDbs();

// ---- a stand-in for the robot-check service
const seen = [];
const checker = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  const p = new URLSearchParams(b); seen.push(Object.fromEntries(p));
  if (p.get('response') === 'explode') return req.socket.destroy();
  res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ success: p.get('response') === 'good' && p.get('secret') === 'topsecret' }));
});
await new Promise((r) => checker.listen(0, '127.0.0.1', r));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, op;
test.after(() => { child?.kill(); checker.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_OPERATOR_PASSWORD: 'operator-password-for-tests', MAILPILOT_SIGNUP_LIMIT: '1000', CAPTCHA_VERIFY_URL: `http://127.0.0.1:${checker.address().port}/verify` };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const login = async (pw) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) }); return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; '); };
  admin = await login('admin-password-for-tests'); op = await login('operator-password-for-tests');
});
const api = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) for (const x of [].concat(v)) p.append(k, x); return p; };   // several values for one name, as a form with ticked boxes sends
const page = (method, url, form) => fetch(base + url, { method, redirect: 'manual', headers: form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}, body: form ? params(form) : undefined });
const count = async (aud) => (await (await api(admin, 'POST', '/api/audience/count', aud)).json()).count;
const contacts = async () => { const l = await (await api(admin, 'GET', '/api/contacts')).json(); return l.contacts || l.rows || l; };

// ---------------------------------------------------------------- the preference centre
test('a person on a public list sees their choices, not the lists that are private', async () => {
  const html = await (await page('GET', `/u/${tok(ann)}`)).text();
  assert.match(html, /Your email preferences/); assert.match(html, /Weekly newsletter/); assert.match(html, /Special offers/); assert.match(html, /Our best stories/);
  assert.ok(!html.includes('Staff'), 'a private list is never shown');
  assert.match(html, /name="keep" value="1" checked/); assert.match(html, /Unsubscribe me from everything/);
  assert.match(html, /download a copy/); assert.match(html, /delete it/);
});

test('someone who is only on private lists gets the plain unsubscribe page', async () => {
  const html = await (await page('GET', `/u/${tok(dee)}`)).text();
  assert.match(html, /Yes, unsubscribe me/); assert.ok(!html.includes('Your email preferences'));
});

test('leaving one list stops mail through that list only, and the counts agree', async () => {
  const r = await page('POST', `/u/${tok(ann)}`, { action: 'save', keep: '1' });                  // keep the newsletter, leave the offers
  assert.equal(r.status, 200); assert.match(await r.text(), /choices are saved/);
  assert.equal(await count({ lists: [2] }), 2);                                                    // Cy and Eli stay, Ann is gone from the offers
  assert.equal(await count({ lists: [1] }), 3);                                                    // Ann, Bob and Eli still get the newsletter
  assert.equal(await count({ lists: [1, 2] }), 4);                                                 // everyone once, Ann through the newsletter
  const lists = await (await api(admin, 'GET', '/api/lists')).json();
  assert.deepEqual([lists.find((l) => l.id === 2).subscribed, lists.find((l) => l.id === 2).optouts], [2, 1]);
  assert.equal((await contacts()).find((c) => c.email === 'ann@example.com').status, 'subscribed');   // she has not left altogether
  const html = await (await page('GET', `/u/${tok(ann)}`)).text();
  assert.match(html, /name="keep" value="2" >/);                                               // the offers box now shows unticked
});

test('choosing to keep a list again puts them back', async () => {
  await page('POST', `/u/${tok(ann)}`, { action: 'save', keep: ['1', '2'] });
  assert.equal(await count({ lists: [2] }), 3);
});

test('leaving every list they are on means leaving all mail, so a send to "everyone" cannot reach them', async () => {
  const r = await page('POST', `/u/${tok(bob)}`, { action: 'save' });                              // Bob is only on the newsletter
  assert.match(await r.text(), /unsubscribed/i);
  assert.equal((await contacts()).find((c) => c.email === 'bob@example.com').status, 'unsubscribed');
  assert.equal(await count({ all: true }), 4);                                                     // Bob is out; Ann, Cy, Dee and Eli remain
  const stillStaff = await page('POST', `/u/${tok(ann)}`, { action: 'save' });                      // Ann leaves both public lists but is on the private Staff list
  assert.match(await stillStaff.text(), /choices are saved/);
  assert.equal((await contacts()).find((c) => c.email === 'ann@example.com').status, 'subscribed');
  await page('POST', `/u/${tok(ann)}`, { action: 'save', keep: ['1', '2'] });
});

test('"unsubscribe from everything", and the one-click request a mail app sends, still leave completely', async () => {
  await page('POST', `/u/${tok(cy)}`, { action: 'all' });
  assert.equal((await contacts()).find((c) => c.email === 'cy@example.com').status, 'unsubscribed');
  const one = await fetch(`${base}/u/${tok(dee)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(one.status, 200);
  assert.equal((await contacts()).find((c) => c.email === 'dee@example.com').status, 'unsubscribed');
});

test('the admin chooses which lists appear, and renames them for readers', async () => {
  assert.equal((await api(op, 'PUT', '/api/lists/3', { public: 1 })).status, 200);               // operators run lists too
  assert.equal((await api(admin, 'PUT', '/api/lists/3', { public: 0, public_name: '  Team updates  ', public_about: 'x'.repeat(500) })).status, 200);
  const l = (await (await api(admin, 'GET', '/api/lists')).json()).find((x) => x.id === 3);
  assert.deepEqual([l.public, l.public_name, l.public_about.length, l.name], [0, 'Team updates', 300, 'Staff']);
});

// ---------------------------------------------------------------- their own data
test('a person can download what is held about them, without the agency\'s private notes', async () => {
  const r = await page('GET', `/u/${tok(ann)}/data`);
  assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /attachment; filename="my-data\.json"/);
  const d = await r.json();
  assert.equal(d.you.email, 'ann@example.com'); assert.equal(d.consent.agreed_from_address, '203.0.113.9');
  assert.deepEqual(d.lists.map((l) => l.list).sort(), ['Special offers', 'Team updates', 'Weekly newsletter']);
  assert.equal(d.survey_answers[0].survey, 'NPS'); assert.equal(d.survey_answers[0].score, 9);
  assert.ok(!JSON.stringify(d).includes('notes'));
});

test('the admin can switch the download and the delete off, and the links vanish', async () => {
  assert.equal((await api(op, 'PUT', '/api/privacy', { pref_export: false })).status, 403);         // an operator may read but not change it
  assert.equal((await api(admin, 'PUT', '/api/privacy', { pref_export: false, pref_erase: false })).status, 200);
  assert.equal((await page('GET', `/u/${tok(ann)}/data`)).status, 404); assert.equal((await page('GET', `/u/${tok(ann)}/erase`)).status, 404);
  const html = await (await page('GET', `/u/${tok(ann)}`)).text();
  assert.ok(!html.includes('download a copy') && !html.includes('delete it'));
  await api(admin, 'PUT', '/api/privacy', { pref_export: true, pref_erase: true });
});

test('deleting asks first, then removes the person and everything about them, and blocks the address from being added again', async () => {
  const ask = await (await page('GET', `/u/${tok(eli)}/erase`)).text();
  assert.match(ask, /Delete everything we hold about you/);
  const no = await page('POST', `/u/${tok(eli)}/erase`, { confirm: 'no' }); assert.equal(no.status, 303);
  assert.ok((await contacts()).some((c) => c.email === 'eli@example.com'), 'nothing was deleted without a yes');
  const yes = await page('POST', `/u/${tok(ann)}/erase`, { confirm: 'yes' }); assert.match(await yes.text(), /Your data has been deleted/);
  assert.ok(!(await contacts()).some((c) => c.email === 'ann@example.com'));
  const sup = await (await api(admin, 'GET', '/api/suppressions')).json();
  assert.ok((sup.rows || sup).some((s) => s.email === 'ann@example.com' && s.reason === 'erased'));
  assert.equal((await page('GET', `/u/${tok(ann)}`)).status, 404);                                  // the link no longer leads anywhere
  const log = (await (await api(admin, 'GET', '/api/activity')).json()).rows.map((r) => r.action);
  assert.ok(log.includes('A contact downloaded their own data') && log.includes('A contact deleted their own data'));
  assert.ok(!JSON.stringify((await (await api(admin, 'GET', '/api/activity')).json()).rows).includes('ann@example.com'), 'the log never names the person who asked to be forgotten');
});

// ---------------------------------------------------------------- signup protection
let form, ref;
test('a signup form refuses throw-away addresses and blocked domains, in plain words', async () => {
  form = (await (await api(admin, 'POST', '/api/forms', { name: 'Newsletter signup', new_list_name: 'Signups', double_optin: false })).json()).id;
  const join = (email, extra = {}) => fetch(`${base}/f/${form}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email, ...extra }) }).then((r) => r.json());
  assert.equal((await join('ok@gmail.com')).ok, true);
  const d = await join('x@mailinator.com'); assert.equal(d.ok, false); assert.match(d.error, /permanent email address/);
  assert.equal((await api(admin, 'PUT', '/api/privacy', { domain_block: 'spam.example\nbad.example' })).status, 200);
  assert.match((await join('x@mail.spam.example')).error, /cannot sign up addresses from that email provider/);
  assert.equal((await api(admin, 'PUT', '/api/privacy', { domain_allow: 'acme.com' })).status, 200);
  assert.match((await join('x@gmail.com')).error, /approved organisations/); assert.equal((await join('y@acme.com')).ok, true);
  await api(admin, 'PUT', '/api/privacy', { domain_allow: '', domain_block: '' });
  assert.equal((await join('x@mailinator.com')).ok, false);                                         // disposable stays blocked until switched off
  await api(admin, 'PUT', '/api/privacy', { block_disposable: false }); assert.equal((await join('z@mailinator.com')).ok, true); await api(admin, 'PUT', '/api/privacy', { block_disposable: true });
});

test('an import skips addresses the rules refuse, and says how many', async () => {
  const r = await (await api(admin, 'POST', '/api/contacts/import', { csv: 'email\nnew1@example.com\nthrow@mailinator.com\nnew2@example.com\n', newListName: 'Imported' })).json();
  assert.equal(r.added, 2); assert.equal(r.blocked, 1); assert.deepEqual(r.blockedSamples, ['throw@mailinator.com']);
});

test('each signup keeps the proof that they agreed: when, from where, and through which form', async () => {
  const c = (await contacts()).find((x) => x.email === 'ok@gmail.com');
  assert.ok(c.consent_at > Date.now() - 60000); assert.equal(c.consent_form, form);
  assert.equal(c.consent_ip || '', '', 'by default the network address is NOT kept');
  await api(admin, 'PUT', '/api/privacy', { record_ip: true });
  await fetch(`${base}/f/${form}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email: 'withip@gmail.com' }) });
  assert.match((await contacts()).find((x) => x.email === 'withip@gmail.com').consent_ip, /127\.0\.0\.1|::1/);   // kept once the admin switches it on
  await api(admin, 'PUT', '/api/privacy', { record_ip: false });
  await fetch(`${base}/f/${form}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email: 'noip@gmail.com' }) });
  const n = (await contacts()).find((x) => x.email === 'noip@gmail.com');
  assert.ok(n.consent_at); assert.equal(n.consent_ip || '', '');                                    // the time is kept, the address is not
  const csv = await (await api(admin, 'GET', '/api/contacts/export')).text();
  assert.match(csv.split('\r\n')[0], /agreed_at,agreed_from_address/);
});

test('confirming by email records when they confirmed', async () => {
  const r = await page('GET', '/confirm/feedface0123456789ab'); assert.equal(r.status, 200);
  const c = (await contacts()).find((x) => x.email === 'pending@example.com');
  assert.ok(c.confirmed_at > Date.now() - 60000); assert.equal(c.status, 'subscribed');
});

// ---------------------------------------------------------------- the robot check
test('the robot check needs both keys, and the secret is never shown again', async () => {
  const bad = await api(admin, 'PUT', '/api/privacy', { captcha: { provider: 'turnstile', site_key: 'abc' } });
  assert.equal(bad.status, 400); assert.match((await bad.json()).error, /both the site key and the secret key/);
  const ok = await (await api(admin, 'PUT', '/api/privacy', { captcha: { provider: 'turnstile', site_key: 'site-123', secret: 'topsecret' } })).json();
  assert.deepEqual(ok.captcha, { provider: 'turnstile', site_key: 'site-123', has_secret: true });
  const view = await api(op, 'GET', '/api/privacy'); assert.equal(view.status, 200);
  assert.ok(!JSON.stringify(await view.json()).includes('topsecret'), 'an operator cannot read the secret');
  const kept = await (await api(admin, 'PUT', '/api/privacy', { block_disposable: true })).json();     // saving something else keeps the keys
  assert.equal(kept.captcha.has_secret, true);
});

test('the form shows the check, refuses a missing or wrong answer, and accepts a real one', async () => {
  const html = await (await fetch(`${base}/f/${form}`)).text();
  assert.match(html, /class="cf-turnstile" data-sitekey="site-123"/); assert.match(html, /challenges\.cloudflare\.com\/turnstile/);
  const post = (extra) => fetch(`${base}/f/${form}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email: `r${Math.random().toString(36).slice(2)}@gmail.com`, ...extra }) }).then((r) => r.json());
  const none = await post({}); assert.equal(none.ok, false); assert.match(none.error, /not a robot/);
  assert.equal((await post({ 'cf-turnstile-response': 'wrong' })).ok, false);
  assert.equal((await post({ 'cf-turnstile-response': 'good' })).ok, true);
  assert.equal(seen.at(-1).secret, 'topsecret'); assert.equal(seen.at(-1).response, 'good');           // the secret goes to the provider only
  assert.equal((await post({ 'cf-turnstile-response': 'explode' })).ok, false);                       // a provider that cannot be reached lets nobody through
});

test('turning the check off removes it from the form', async () => {
  await api(admin, 'PUT', '/api/privacy', { captcha: { provider: '' } });
  assert.ok(!(await (await fetch(`${base}/f/${form}`)).text()).includes('cf-turnstile'));
});

test('the preference page link is available in emails as {{preferences_url}}', async () => {
  const { buildEmail } = await import('../lib/render.js');
  const out = buildEmail({ mode: 'html', subject: 'x', html: '<p><a href="{{preferences_url}}">Choose</a></p>', text: '' }, { email: 'a@b.com' }, { baseUrl: 'https://m.example.com', token: 'abcdef', personal: true });
  assert.match(out.html, /href="https:\/\/m\.example\.com\/u\/abcdef"/);
});
