// Delivery tooling (link test, provider report, Gmail and Yahoo rules, daily watch) and the Zapier app. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-dl-'));
process.env.MAILPILOT_DATA = data; process.env.MAILPILOT_ALLOW_PRIVATE_WEBHOOKS = '1';
const db = await import('../lib/db.js');
const LC = await import('../lib/linkcheck.js');
const PR = await import('../lib/provreport.js');
const BR = await import('../lib/bulkrules.js');
const DW = await import('../lib/domainwatch.js');
const DH = await import('../lib/delivhealth.js');
const require = createRequire(import.meta.url);

// ---------------------------------------------------------------- a small website to test links against
const site = http.createServer((req, res) => {
  if (req.url === '/ok') { res.writeHead(200); return res.end('hi'); }
  if (req.url === '/hop') { res.writeHead(301, { Location: '/ok' }); return res.end(); }
  if (req.url === '/head-refused') { if (req.method === 'HEAD') { res.writeHead(405); return res.end(); } res.writeHead(200); return res.end('fine'); }
  if (req.url === '/guarded') { res.writeHead(403); return res.end(); }
  res.writeHead(404); res.end('no');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const S = `http://127.0.0.1:${site.address().port}`;

test('links are found with the words readers see, and personal ones are noticed', () => {
  const l = LC.extractLinks({ mode: 'html', html: `<p><a href="${S}/ok">Read more</a> <a href='https://bit.ly/x'>Our site: www.example.com</a> <a href="mailto:a@b.c">mail</a> <a href="{{unsubscribe_url}}">Unsubscribe</a> <a href="${S}/ok">again</a></p>` });
  assert.deepEqual(l.map((x) => x.url), [`${S}/ok`, 'https://bit.ly/x', '{{unsubscribe_url}}']);
  assert.equal(l[0].label, 'Read more');
  assert.equal(LC.extractLinks({ mode: 'text', text: 'Visit https://example.com/a, then (https://example.org/b).' }).length, 2);
});
test('what looks wrong with a link without opening it', () => {
  const j = (url, label = '') => LC.judgeLink({ url, label }).notes.join(' | ');
  assert.match(j('http://example.com/x'), /http:\/\//);
  assert.match(j('https://bit.ly/abc'), /shortener/);
  assert.match(j('https://93.184.216.34/x'), /IP address/);
  assert.match(j('https://paypal.example.net/login', 'www.paypal.com'), /say “paypal.com” but the link goes to paypal.example.net/);
  assert.equal(j('https://shop.example.com/x', 'shop.example.com'), '');
  assert.equal(j('https://www.example.com/x', 'example.com'), '', 'www and subdomains are the same site');
  assert.ok(LC.judgeLink({ url: '{{unsubscribe_url}}', label: '' }).personal);
  assert.match(j('https://user:pw@example.com/x'), /username/);
});
test('every link is opened: working, moved, refusing a checker, missing, not found', async () => {
  const r = await LC.checkLinks({ mode: 'html', html: [`${S}/ok`, `${S}/hop`, `${S}/head-refused`, `${S}/guarded`, `${S}/gone`, 'https://no-such-host.invalid/x', '{{unsubscribe_url}}'].map((u) => `<a href="${u}">x</a>`).join('') });
  const by = Object.fromEntries(r.links.map((l) => [l.url.replace(S, ''), l]));
  assert.equal(by['/ok'].status, 'ok'); assert.equal(by['/hop'].status, 'ok'); assert.equal(by['/hop'].finalUrl, `${S}/ok`);
  assert.equal(by['/head-refused'].status, 'ok', 'a site that refuses HEAD is asked again with GET');
  assert.equal(by['/guarded'].status, 'ok'); assert.ok(by['/guarded'].notes.some((n) => /probably fine/.test(n)));
  assert.equal(by['/gone'].status, 'broken'); assert.ok(by['/gone'].notes.some((n) => /404/.test(n)));
  assert.equal(by['https://no-such-host.invalid/x'].status, 'broken');
  assert.equal(by['{{unsubscribe_url}}'].status, 'personal');
  assert.equal(r.verdict, 'fail'); assert.equal(r.broken, 2); assert.equal(r.total, 7);
});

// ---------------------------------------------------------------- provider report
test('addresses are grouped by inbox provider', () => {
  for (const [d, id] of [['gmail.com', 'gmail'], ['googlemail.com', 'gmail'], ['yahoo.co.uk', 'yahoo'], ['aol.com', 'yahoo'], ['hotmail.fr', 'outlook'], ['outlook.com', 'outlook'], ['icloud.com', 'icloud'], ['proton.me', 'proton'], ['acme.com', 'other'], ['notgmail.com', 'other']]) assert.equal(PR.providerOf(d).id, id, d);
});
const T = Date.now() - 3600e3;
function seedMail(domain, n, { bounced = 0, opened = 0, complained = 0 }) {
  for (let i = 0; i < n; i++) {
    const email = `p${i}-${domain.replace(/\./g, '')}@${domain}`;
    const cid = Number(db.run("INSERT INTO contacts(email,created_at) VALUES(?,?)", email, T).lastInsertRowid);
    const status = i < bounced ? 'bounced' : 'sent';
    const mid = Number(db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(1,?,?,?,?,?,?)", cid, status, `t${cid}x`, T, T, T).lastInsertRowid);
    if (status === 'sent' && i - bounced < opened) db.run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,1,?,'open',?)", mid, cid, T);
    if (status === 'sent' && i - bounced < complained) db.run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,1,?,'complaint',?)", mid, cid, T);
  }
}
test('a problem at one provider shows up with a hint, while the others stay quiet', () => {
  seedMail('gmail.com', 100, { bounced: 6, opened: 5 });
  seedMail('yahoo.com', 60, { opened: 30 });
  seedMail('acme.com', 80, { opened: 40, complained: 1 });
  seedMail('icloud.com', 5, {});
  const r = PR.providerReport(30), g = (id) => r.providers.find((p) => p.id === id);
  assert.equal(g('gmail').attempted, 100); assert.ok(Math.abs(g('gmail').bounceRate - 0.06) < 1e-9);
  assert.equal(g('icloud').enough, false, 'five emails say nothing');
  assert.ok(r.hints.some((h) => h.provider === 'gmail' && /bounces 6.0%/.test(h.text)), 'bounces flagged');
  assert.ok(r.hints.some((h) => h.provider === 'gmail' && /spam or promotions/.test(h.text)), 'low opens flagged');
  assert.ok(!r.hints.some((h) => h.provider === 'yahoo'));
  assert.equal(r.overall.attempted, 245);
});

// ---------------------------------------------------------------- the rules Gmail and Yahoo apply, and the daily watch
const rule = (r, id) => r.rules.find((x) => x.id === id);
test('the rules show what is unknown, what passes and what fails', () => {
  let r = BR.bulkSenderRules();
  assert.equal(rule(r, 'spf').status, 'unknown'); assert.equal(rule(r, 'oneclick').status, 'ok'); assert.equal(rule(r, 'address').status, 'warn');
  db.run("INSERT INTO accounts(name,type,host,port,from_name,from_email,created_at) VALUES('A','smtp','smtp.example.test',587,'A','hi@acme.test',1)");
  r = BR.bulkSenderRules(); assert.equal(rule(r, 'spf').status, 'unknown'); assert.match(rule(r, 'spf').detail, /acme.test/);
  DH.rememberDomain({ domain: 'acme.test', summary: 'warn', items: [{ id: 'spf', title: 'SPF', status: 'ok' }, { id: 'dkim', title: 'DKIM', status: 'fail' }, { id: 'dmarc', title: 'DMARC', status: 'warn' }, { id: 'mx', title: 'MX', status: 'ok' }] });
  r = BR.bulkSenderRules();
  assert.equal(rule(r, 'spf').status, 'ok'); assert.equal(rule(r, 'dkim').status, 'fail'); assert.equal(rule(r, 'dmarc').status, 'warn'); assert.equal(r.verdict, 'fail');
  assert.equal(rule(r, 'from').status, 'ok');
  db.run("INSERT INTO accounts(name,type,host,port,from_name,from_email,created_at) VALUES('B','smtp','smtp.example.test',587,'B','me@gmail.com',1)");
  assert.equal(rule(BR.bulkSenderRules(), 'from').status, 'fail', 'a free mailbox as the From address');
  assert.equal(rule(BR.bulkSenderRules(), 'spamrate').status, 'fail', '1 complaint in 240 sent is 0.4%, above the 0.3% Gmail allows');
});
test('the daily watch tells you when something got worse, and only then', async () => {
  const sent = []; const notify = async (s, t) => sent.push([s, t]);
  const same = async (d) => ({ domain: d, summary: 'warn', items: [{ id: 'spf', title: 'SPF', status: 'ok' }, { id: 'dkim', title: 'DKIM', status: 'fail' }, { id: 'dmarc', title: 'DMARC', status: 'warn' }, { id: 'mx', title: 'MX', status: 'ok' }] });
  let r = await DW.runWatch({ check: same, notify }); assert.equal(r.changes.length, 0); assert.equal(sent.length, 0);
  const worse = async (d) => ({ domain: d, summary: 'fail', items: [{ id: 'spf', title: 'SPF', status: 'fail', detail: 'No SPF record.' }, { id: 'dkim', title: 'DKIM', status: 'fail' }, { id: 'dmarc', title: 'DMARC', status: 'ok' }, { id: 'mx', title: 'MX', status: 'ok' }] });
  r = await DW.runWatch({ check: worse, notify });
  assert.deepEqual(r.changes.filter((c) => c.domain === 'acme.test').map((c) => [c.id, c.from, c.to]), [['spf', 'ok', 'fail']], 'DMARC getting better is not news');
  assert.equal(sent.length, 1); assert.match(sent[0][1], /acme.test: SPF went from “ok” to “fail”/);
  assert.equal(DW.watchState().log[0].id, 'spf'); assert.ok(DW.watchState().last);
  DW.setWatch(false); assert.equal(DW.watchState().on, false); DW.setWatch(true);
  assert.equal((await DW.runWatch({ check: async () => { throw new Error('dns down'); }, notify })).changes.length, 0, 'a failed lookup is not a change');
});

// ---------------------------------------------------------------- the server, and the Zapier app
db.closeAllDbs();
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie, KEY, got = [], receiver;
test.after(() => { child?.kill(); site.close(); receiver?.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base, MAILPILOT_ALLOW_PRIVATE_WEBHOOKS: '1' };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const J = (r) => r.json();

test('the server starts and the delivery screens answer', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const lk = await J(await api('POST', '/api/deliverability/links', { mode: 'html', html: `<a href="${S}/ok">a</a><a href="${S}/gone">b</a>` }));
  assert.equal(lk.verdict, 'fail'); assert.equal((await api('POST', '/api/deliverability/links', { html: '', text: '' })).status, 400);
  assert.equal((await J(await api('GET', '/api/deliverability/providers?days=30'))).providers.length >= 3, true);
  assert.equal((await J(await api('GET', '/api/deliverability/rules'))).rules.length, 7);
  assert.equal((await J(await api('PUT', '/api/deliverability/watch', { on: false }))).on, false);
  assert.equal((await J(await api('PUT', '/api/deliverability/watch', { on: true }))).on, true);
  const run = await J(await api('POST', '/api/deliverability/watch/run'));
  assert.ok(Array.isArray(run.changes));
});

test('the Zapier app: sign-in test, instant trigger, actions and search against a real MailPilot', async () => {
  KEY = (await J(await api('POST', '/api/keys', { name: 'Zapier' }))).key;
  receiver = http.createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { got.push(JSON.parse(b)); res.writeHead(200); res.end('ok'); }); });
  await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
  const app = require('../integrations/zapier/index.js');
  const z = { request: async (o) => { const url = new URL(o.url); for (const [k, v] of Object.entries(o.params || {})) url.searchParams.set(k, v); const r = await fetch(url, { method: o.method, headers: o.headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) }); const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = undefined; } return { status: r.status, data: json, json }; } };
  const b = (inputData = {}, extra = {}) => ({ authData: { base_url: base + '/', api_key: KEY }, inputData, ...extra });

  assert.equal((await app.authentication.test(z, b())).ok, true);
  const trig = app.triggers.new_subscriber.operation, un = app.triggers.unsubscribed.operation;
  const sample = await trig.performList(z, b());
  assert.equal(sample[0].email, 'jane@example.com'); assert.equal(sample[0].event, 'subscribed');
  const sub = await trig.performSubscribe(z, b({}, { targetUrl: `http://127.0.0.1:${receiver.address().port}/hook` }));
  assert.ok(sub.id);
  assert.equal((await J(await fetch(base + '/api/v1/hooks', { headers: { Authorization: 'Bearer ' + KEY } }))).hooks.length, 1);
  const again = await trig.performSubscribe(z, b({}, { targetUrl: `http://127.0.0.1:${receiver.address().port}/hook` }));
  assert.equal(again.id, sub.id, 'subscribing twice to the same thing is one subscription');

  const add = app.creates.add_or_update_contact.operation;
  const made = await add.perform(z, b({ email: 'zed@example.com', first_name: 'Zed', lists: 'Zapier list', tags: 'zap,new', create_lists: true, fields: { plan: 'pro' } }));
  assert.equal(made.created, true); assert.equal(made.tags, 'zap, new'); assert.equal(made.lists, 'Zapier list');
  for (let i = 0; i < 40 && !got.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(got[0].type, 'subscribed');
  const row = trig.perform(z, b({}, { cleanedRequest: got[0] }))[0];
  assert.equal(row.email, 'zed@example.com'); assert.equal(row.event, 'subscribed'); assert.equal(row.first_name, 'Zed');

  assert.equal((await app.creates.change_tags.operation.perform(z, b({ email: 'zed@example.com', add: 'vip', remove: 'new' }))).tags, 'zap, vip');
  assert.equal((await app.creates.change_lists.operation.perform(z, b({ email: 'zed@example.com', add: ['Second'], remove: 'Zapier list', create_lists: true }))).lists, '', 'second does not exist and is ignored');
  const f = await app.searches.find_contact.operation.perform(z, b({ email: 'zed@example.com' })); assert.equal(f.length, 1); assert.equal(f[0].first_name, 'Zed');
  assert.deepEqual(await app.searches.find_contact.operation.perform(z, b({ email: 'nobody@example.com' })), [], 'nothing found is an empty list');
  const recent = await J(await fetch(base + '/api/v1/contacts?limit=5', { headers: { Authorization: 'Bearer ' + KEY } })); assert.equal(recent.contacts[0].email, 'zed@example.com');

  assert.equal((await app.creates.report_bounce.operation.perform(z, b({ email: 'zed@example.com', event: 'hard_bounce' }))).ok, true);
  await assert.rejects(app.creates.unsubscribe.operation.perform(z, b({ email: 'not-an-email' })), /valid/);
  assert.equal((await J(await api('GET', '/api/contacts?q=zed@example.com'))).rows[0].status, 'bounced');

  await un.performUnsubscribe(z, b({}, { subscribeData: sub }));
  assert.equal((await J(await fetch(base + '/api/v1/hooks', { headers: { Authorization: 'Bearer ' + KEY } }))).hooks.length, 0);
  await assert.rejects(un.performUnsubscribe(z, b({}, { subscribeData: sub })), /No such hook/);
  const bad = await fetch(base + '/api/v1/hooks', { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://example.com/h', event: 'nonsense' }) });
  assert.equal(bad.status, 400);
});
