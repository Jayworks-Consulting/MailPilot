// Branded public pages, conditional email content and more bounce sources. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-pc-'));
process.env.MAILPILOT_DATA = data;
const db = await import('../lib/db.js');
const C = await import('../lib/conditions.js');
const { buildEmail, mergeTags, analyze } = await import('../lib/render.js');
const PS = await import('../lib/pagestyle.js');

// ---------------------------------------------------------------- conditional content
const ada = { email: 'ada@x.com', first_name: 'Ada', fields: JSON.stringify({ plan: 'Pro', seats: '12', city: 'Lagos' }), tags: 'vip,beta' };
db.run("INSERT INTO lists(name,created_at) VALUES('Weekly news',1),('Offers',1)");
db.run("INSERT INTO contacts(email,first_name,tags,created_at) VALUES('ada@x.com','Ada','vip,beta',1)");
db.run('INSERT INTO list_members(list_id,contact_id) VALUES(1,1)');
const adaRow = { ...ada, id: 1 };
const out = (src, c = adaRow) => mergeTags(src, require_data(c));
function require_data(c) { return contactDataOf(c); }
const { contactData: contactDataOf } = await import('../lib/render.js');

test('a block is shown only to the people it is for', () => {
  assert.equal(out('A{{#if tag = vip}}VIP{{#else}}no{{/if}}B'), 'AVIPB');
  assert.equal(out('{{#if tag = nope}}x{{#else}}other{{/if}}'), 'other');
  assert.equal(out('{{#if plan = pro}}P{{/if}}'), 'P', 'capitals do not matter');
  assert.equal(out('{{#if list = weekly news}}on{{/if}}|{{#if list = Offers}}off{{/if}}'), 'on|');
  assert.equal(out('{{#if city}}has city{{/if}}|{{#if company}}has company{{/if}}|{{#if company is empty}}no company{{/if}}'), 'has city||no company');
});
test('conditions: comparisons, numbers, and / or, else-if, nesting', () => {
  assert.equal(out('{{#if plan is not free}}paid{{/if}}'), 'paid');
  assert.equal(out('{{#if seats > 10}}big{{#else}}small{{/if}}'), 'big', 'numbers compare as numbers, so 12 beats 10');
  assert.equal(out('{{#if seats < 2}}tiny{{#elseif seats >= 12}}twelve{{#else}}mid{{/if}}'), 'twelve');
  assert.equal(out('{{#if city starts with la and tag = beta}}both{{/if}}'), 'both');
  assert.equal(out('{{#if tag = nope or city ends with os}}either{{/if}}'), 'either');
  assert.equal(out('{{#if tag = nope or tag = nada and city = Lagos}}x{{#else}}and binds tighter{{/if}}'), 'and binds tighter');
  assert.equal(out('{{#if plan = pro}}{{#if tag = beta}}nested{{#else}}no{{/if}}{{/if}}'), 'nested');
  assert.equal(out('{{#if city contains "ago"}}q{{/if}}{{#if city not contains xyz}}n{{/if}}'), 'qn');
  assert.equal(out('{{#if seats &gt; 5}}editor-encoded{{/if}}'), 'editor-encoded', 'an HTML editor writes > as &gt;');
  assert.equal(out('{{#if missing > 5}}x{{#else}}empty is never bigger{{/if}}'), 'empty is never bigger');
});
test('merge tags still work inside a block, and a missing person gets no blocks of the wrong kind', () => {
  assert.equal(out('{{#if tag = vip}}Hi {{first_name}}!{{/if}}'), 'Hi Ada!');
  assert.equal(out('{{#if tag = vip}}VIP{{#else}}std{{/if}}', { email: 'z@x.com', first_name: 'Zed', tags: '' }), 'std');
});
test('a template that cannot be read is explained in plain words and never half-shown', () => {
  assert.deepEqual(C.checkConditionals('{{#if tag = a}}x{{/if}}'), []);
  assert.match(C.checkConditionals('{{#if tag = a}}x')[0], /never closed/);
  assert.match(C.checkConditionals('x{{/if}}')[0], /no “if” before/);
  assert.match(C.checkConditionals('{{#if}}x{{/if}}')[0], /no condition/);
  assert.match(C.checkConditionals('{{#if ???}}x{{/if}}')[0], /Could not read the condition/);
  assert.match(C.checkConditionals('{{#if a = 1}}{{#else}}x{{#elseif b = 2}}{{/if}}')[0], /“else” must be last/);
  let deep = 'x'; for (let i = 0; i < 7; i++) deep = `{{#if a = 1}}${deep}{{/if}}`;
  assert.match(C.checkConditionals(deep)[0], /nested more than/);
  assert.equal(C.expandConditionals('keep {{#if a = 1}}broken', {}), 'keep broken', 'the preview still reads');
  const w = analyze({ mode: 'html', subject: 'Hi', html: '<p>{{#if a = 1}}never closed</p>', text: '' });
  assert.ok(w.some((x) => x.level === 'error' && /Conditional content/.test(x.msg)), 'the editor blocks sending');
  assert.ok(!analyze({ mode: 'html', subject: 'Hi', html: '<p>{{#if tag = vip}}ok{{/if}}</p>', text: '' }).some((x) => /Conditional/.test(x.msg)));
});
test('a whole email is built per person: subject, HTML and plain text', () => {
  const tpl = { mode: 'html', subject: '{{#if tag = vip}}VIP: {{/if}}News', html: '<p>{{#if tag = vip}}Thanks for being a VIP{{#else}}Join us{{/if}}</p>', text: '{{#if tag = vip}}VIP text{{#else}}std text{{/if}}' };
  const vip = buildEmail(tpl, adaRow, { baseUrl: 'http://x', token: 't1' }), std = buildEmail(tpl, { email: 'b@x.com', first_name: 'B', tags: '' }, { baseUrl: 'http://x', token: 't2' });
  assert.equal(vip.subject, 'VIP: News'); assert.match(vip.html, /Thanks for being a VIP/); assert.ok(!/Join us/.test(vip.html)); assert.match(vip.text, /VIP text/);
  assert.equal(std.subject, 'News'); assert.match(std.html, /Join us/); assert.ok(!/Thanks for being/.test(std.html)); assert.match(std.text, /std text/);
});

// ---------------------------------------------------------------- page style, in isolation
test('the page style is cleaned: fonts, colours, corners and a safe stylesheet', () => {
  const s = PS.cleanStyle({ font: 'comic', bg: 'red', radius: 99, footer: 'x'.repeat(300), custom_css: '</style><script>alert(1)</script>@import url(http://evil/x.css);.a{background:url(javascript:alert(1))}.ok{color:red}' });
  assert.equal(s.font, 'system'); assert.equal(s.bg, ''); assert.equal(s.radius, 28); assert.equal(s.footer.length, 200);
  assert.ok(!/<\/?(style|script)|@import|javascript:/i.test(s.custom_css)); assert.match(s.custom_css, /\.ok\{color:red\}/);
  assert.equal(PS.cleanStyle({}).brand, true);
});
test('a page wears the brand, and a light brand colour still gets readable button text', () => {
  const brand = { name: 'Acme', color: '#ffe066', logo_url: 'https://acme.test/logo.png', website: 'https://acme.test' };
  const html = PS.renderPage({ title: 'T', body: '<h2>Hi</h2>', lang: 'ar', style: PS.cleanStyle({}), brand });
  assert.match(html, /--accent:#ffe066;--ink:#111827/); assert.match(html, /<img src="https:\/\/acme\.test\/logo\.png" alt="Acme"/); assert.match(html, /dir="rtl"/); assert.match(html, /href="https:\/\/acme\.test"/);
  const off = PS.renderPage({ title: 'T', body: 'x', style: PS.cleanStyle({ brand: false }), brand });
  assert.match(off, /--accent:#2563eb/); assert.ok(!/logo\.png/.test(off));
  const dark = PS.renderPage({ title: 'T', body: 'x', style: PS.cleanStyle({}), brand: { ...brand, color: '#0b3d91' } });
  assert.match(dark, /--ink:#ffffff/);
  assert.ok(!PS.renderPage({ title: 'T', body: 'x', style: PS.cleanStyle({ show_logo: false }), brand }).includes('mp-brand"'), 'the logo can be hidden');
  assert.match(PS.renderPage({ title: '<b>', body: 'x', style: PS.cleanStyle({}), brand: { ...brand, name: '<i>x</i>', logo_url: '' } }), /&lt;b&gt;/, 'a title and name cannot inject markup');
});

// ---------------------------------------------------------------- the real server
db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(NULL,1,'sent','ab01cdcdcdcdcdcdcdcdcdcd',1,1,1)");
db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('bounce@x.com','Bo',1),('soft@x.com','So',1),('un@x.com','Un',1),('spam@x.com','Sp',1),('api@x.com','Ap',1)");
db.run("INSERT INTO accounts(name,type,host,port,from_name,from_email,created_at) VALUES('A','smtp','smtp.example.test',587,'A','a@example.test',1)");
db.run("INSERT INTO lists(name,created_at) VALUES('Sendable',1)"); db.run('INSERT INTO list_members(list_id,contact_id) VALUES(3,1)');
db.run("INSERT INTO campaigns(name,account_id,subject,mode,html,audience,status,created_at) VALUES('Broken',1,'Hi','html','<p>{{#if tag = vip}}oops</p>','{\"lists\":[3]}','draft',1)");
db.closeAllDbs();
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, key;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: admin }, body: body === undefined ? undefined : JSON.stringify(body) });
const J = (r) => r.json();
const U = '/u/ab01cdcdcdcdcdcdcdcdcdcd';
const status = async (email) => (await J(await api('GET', '/api/contacts?q=' + encodeURIComponent(email)))).rows[0]?.status;

test('the server starts', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  key = (await J(await api('POST', '/api/keys', { name: 'Bounces' }))).key;
});
test('the public pages wear the saved brand and style, and the preview shows an unsaved one', async () => {
  await api('PUT', '/api/brand', { name: 'Acme Studio', color: '#0b3d91', logo_url: 'https://acme.test/logo.png', website: 'https://acme.test', sender: 'Team' });
  let html = await (await fetch(base + U)).text();
  assert.match(html, /--accent:#0b3d91/); assert.match(html, /logo\.png/); assert.match(html, /class="mp-btn"/); assert.match(html, /mp-card/);
  const put = await J(await api('PUT', '/api/page-style', { font: 'serif', radius: 4, footer: 'Acme Studio, Lagos', custom_css: '.mp-card{border:2px solid #000}' }));
  assert.equal(put.style.font, 'serif'); assert.equal(put.fonts.length, 4);
  html = await (await fetch(base + U)).text();
  assert.match(html, /Georgia/); assert.match(html, /Acme Studio, Lagos/); assert.match(html, /border:2px solid #000/);
  assert.match(await (await fetch(base + '/u/ffffffffffffffffffffffff')).text(), /--accent:#0b3d91/, 'so does the not-found page');
  const pv = (await J(await api('POST', '/api/page-style/preview', { brand: false, font: 'mono' }))).html;
  assert.match(pv, /--accent:#2563eb/); assert.match(pv, /monospace/); assert.match(pv, /Save my choices/);
  assert.equal((await J(await api('GET', '/api/page-style'))).style.font, 'serif', 'a preview saves nothing');
  await api('PUT', '/api/page-style', { brand: false });
  assert.match(await (await fetch(base + U)).text(), /--accent:#2563eb/);
});
test('the archive wears the style too', async () => {
  await api('PUT', '/api/page-style', { brand: true, custom_css: '' });
  const html = await (await fetch(base + '/archive/w1x')).text();
  assert.match(html, /logo\.png/); assert.match(html, /a\{color:#0b3d91\}/);
});

// ---------------------------------------------------------------- bounce sources
const hook = async () => { const w = await J(await api('GET', '/api/webhooks')); return (p) => `/webhook/${w.secret}/${p}`; };
const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const bounced = async (email) => { const r = await status(email); return r; };

test('Postmark: a hard bounce and a spam complaint stop the address, a soft bounce does not', async () => {
  const h = await hook();
  assert.equal((await post(h('postmark'), { RecordType: 'Bounce', Type: 'HardBounce', Email: 'bounce@x.com' })).status, 200);
  assert.equal(await bounced('bounce@x.com'), 'bounced');
  await post(h('postmark'), { RecordType: 'Bounce', Type: 'SoftBounce', Email: 'soft@x.com' });
  assert.equal(await bounced('soft@x.com'), 'subscribed', 'one soft bounce is only counted');
  await post(h('postmark'), { RecordType: 'SpamComplaint', Email: 'spam@x.com' });
  assert.notEqual(await bounced('spam@x.com'), 'subscribed');
  await post(h('postmark'), { RecordType: 'SubscriptionChange', Recipient: 'un@x.com', SuppressSending: true, SuppressionReason: 'ManualSuppression' });
  assert.equal(await bounced('un@x.com'), 'unsubscribed');
});
test('Resend, Mailjet, MailerSend and the generic address each understand their own words', async () => {
  const h = await hook();
  for (const e of ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']) await api('POST', '/api/contacts', { email: `${e}@x.com` });
  await post(h('resend'), { type: 'email.bounced', data: { to: ['b1@x.com'], bounce: { type: 'Permanent' } } });
  assert.equal(await bounced('b1@x.com'), 'bounced');
  await post(h('resend'), { type: 'email.bounced', data: { to: ['b2@x.com'], bounce: { type: 'Transient' } } });
  assert.equal(await bounced('b2@x.com'), 'subscribed');
  await post(h('mailjet'), [{ event: 'bounce', email: 'b3@x.com', hard_bounce: true }, { event: 'spam', email: 'b4@x.com' }]);
  assert.equal(await bounced('b3@x.com'), 'bounced'); assert.notEqual(await bounced('b4@x.com'), 'subscribed');
  await post(h('mailersend'), { type: 'activity.hard_bounced', data: { email: { recipient: { email: 'b5@x.com' } } } });
  assert.equal(await bounced('b5@x.com'), 'bounced');
  await post(h('generic'), { events: [{ event: 'hard_bounce', email: 'b6@x.com' }, { event: 'what_is_this', email: 'soft@x.com' }] });
  assert.equal(await bounced('b6@x.com'), 'bounced'); assert.equal(await bounced('soft@x.com'), 'subscribed', 'a word it does not know is ignored');
  assert.equal((await post(h('postmark').replace(/[a-f0-9]{6}\//, 'abcdef/'), { RecordType: 'Bounce' })).status, 403, 'a wrong secret is refused');
});
test('your own system can report an address through the API key', async () => {
  const v1 = (body) => fetch(base + '/api/v1/bounces', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify(body) });
  assert.equal((await v1({ event: 'hard_bounce', email: 'api@x.com' })).status, 200);
  assert.equal(await bounced('api@x.com'), 'bounced');
  assert.equal((await v1({ event: 'weird', email: 'api@x.com' })).status, 400);
  assert.equal((await v1({ event: 'complaint', email: 'nope' })).status, 400);
  assert.equal((await fetch(base + '/api/v1/bounces', { method: 'POST', body: '{}' })).status, 401);
});
test('a campaign with a broken condition is refused at send time', async () => {
  const r = await api('POST', '/api/campaigns/1/send', {});
  assert.ok(r.status >= 400);
  assert.match(await r.text(), /Fix the conditional content first: An “if” is never closed/);
});
