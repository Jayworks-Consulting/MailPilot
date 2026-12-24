// Faults found in the security review, checked against a running server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './port.mjs';
import { cleanCss } from '../lib/pagestyle.js';
import { isPrivate, isNonPublic } from '../lib/netutil.js';
import { mergeTags } from '../lib/render.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-sec-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

test('custom CSS cannot close its style tag, however it is nested', () => {
  assert.ok(!cleanCss('</sty</style>le><img src=x onerror=alert(1)>').includes('<'));
});

test('private addresses are recognised in every spelling', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '10.1.2.3', 'fd00::1']) assert.ok(isPrivate(a) && isNonPublic(a), a);
  for (const a of ['8.8.8.8', '2606:4700::1111', '::ffff:808:808']) assert.ok(!isPrivate(a) && !isNonPublic(a), a);
});

test('a link typed by a visitor cannot add markup or script to an email', () => {
  assert.equal(mergeTags('<a href="{{site_url}}">x</a>', { site_url: 'javascript:alert(1)' }, true), '<a href="">x</a>');
  assert.ok(!mergeTags('{{site_url}}', { site_url: 'https://a.test/"><img>' }, true).includes('"'));
  assert.equal(mergeTags('{{view_url}}', { view_url: 'https://a.test/?a=1&b=2' }, true), 'https://a.test/?a=1&b=2');
});

test('the server: parallel password guesses, a broken address, surveys in a browser, spreadsheets', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const json = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const login = await json('', 'POST', '/api/login', { password: 'admin-password-for-tests' });
  const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  await json(cookie, 'POST', '/api/contacts', { email: 'f@example.test', first_name: '=1+1' });
  assert.match(await (await json(cookie, 'GET', '/api/contacts/export')).text(), /'=1\+1/);

  const raw = await new Promise((res) => { const s = net.connect(port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); s.on('data', (d) => { res(String(d)); s.destroy(); }); setTimeout(() => res('no answer'), 3000); });
  assert.match(raw, /^HTTP\/1\.1 400/);

  // a survey form posted by a browser that hides where it came from must get a page, never a server error
  const sv = await (await json(cookie, 'POST', '/api/surveys', { name: 'S', template: 'csat' })).json();
  const post = await fetch(`${base}/s/anon/${sv.id}`, { method: 'POST', headers: { Origin: 'null', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'x=1' });
  assert.ok(post.status < 500, String(post.status));

  const api = async (method, url, body) => { const r = await json(cookie, method, url, body); return { status: r.status, ...(await r.json()) }; };
  const a = await api('POST', '/api/lists', { name: 'A' }), b = await api('POST', '/api/lists', { name: 'B' });
  const person = await api('POST', '/api/contacts', { email: 'out@example.test', list_ids: [a.id] });
  const camp = await api('POST', '/api/campaigns', { name: 'Keep', subject: 's', mode: 'html', html: '<p>x</p>', audience: { lists: [b.id], excludeLists: [a.id] } });
  assert.equal((await api('DELETE', `/api/lists/${a.id}`)).status, 400, 'a list a draft leaves out cannot be deleted');
  assert.equal((await api('POST', `/api/lists/${a.id}/merge`, { into: b.id })).status, 200);
  assert.deepEqual((await api('GET', `/api/campaigns/${camp.id}`)).audience.excludeLists, [b.id], 'the exclusion follows the merge');

  const seg = await api('POST', '/api/segments', { name: 'vip', match: 'all', rules: [{ type: 'in_list', id: b.id }] });
  await api('POST', '/api/campaigns', { name: 'Seg', subject: 's', mode: 'html', html: 'x', audience: { all: true, excludeSegments: [seg.id] } });
  assert.equal((await api('DELETE', `/api/segments/${seg.id}`)).status, 400);
  assert.ok(person.id);

  const guesses = await Promise.all(Array.from({ length: 30 }, () => json('', 'POST', '/api/login', { password: 'wrong-guess' }).then((r) => r.status)));
  assert.ok(guesses.includes(429), 'guesses sent together are limited too');
});
