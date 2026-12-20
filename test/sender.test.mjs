// Extra From addresses and custom headers. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './port.mjs';
import { parseAddresses, parseHeaders, senderFor } from '../lib/sender.js';

test('addresses are read with or without a name, and nonsense is refused', () => {
  assert.deepEqual(parseAddresses('Acme Support <Support@acme.com>\n\nnews@acme.com\nnews@acme.com'), [{ name: 'Acme Support', email: 'support@acme.com' }, { name: '', email: 'news@acme.com' }]);
  assert.throws(() => parseAddresses('not an address'), /is not an address/);
  const acc = { from_email: 'jane@acme.com', from_name: 'Jane', from_extra: 'news@acme.com' };
  assert.equal(senderFor(acc, 'news@acme.com').from_email, 'news@acme.com');
  assert.equal(senderFor(acc, 'stranger@evil.com').from_email, 'jane@acme.com', 'an address that is not listed is never used');
});
test('headers that could change who the email is from, or break it, are refused', () => {
  assert.deepEqual(parseHeaders('X-Group: spring\nPrecedence:bulk'), { 'X-Group': 'spring', Precedence: 'bulk' });
  for (const bad of ['From: a@b.com', 'bcc: a@b.com', 'List-Unsubscribe: <x>', 'Content-Type: text/plain', 'X-A: one\nx-a: two', 'no colon here', 'X-A: café'])
    assert.throws(() => parseHeaders(bad), undefined, bad);
});

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-sender-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie = '';
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const emails = () => fs.readdirSync(path.join(data, 'outbox')).map((f) => fs.readFileSync(path.join(data, 'outbox', f), 'utf8'));
const waitFor = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 200)); } throw new Error('timed out'); };

test('a campaign and its test send use the chosen address and headers', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (login.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');

  const list = await call('POST', '/api/lists', { name: 'L' });
  await call('POST', '/api/contacts/import', { csv: 'email\nada@example.test', listId: list.id });
  const acc = await call('POST', '/api/accounts', { name: 'Outbox', type: 'sink', from_name: 'Jane', from_email: 'jane@acme.test', from_extra: 'Acme Support <support@acme.test>', per_minute: 600 });
  const draft = { name: 'C', account_id: acc.id, subject: 'Hello', mode: 'html', html: '<p>Hi</p>', audience: { lists: [list.id] } };

  assert.equal((await call('POST', '/api/campaigns', { ...draft, from_addr: 'boss@acme.test' })).status, 400);
  assert.equal((await call('POST', '/api/campaigns', { ...draft, headers: 'Subject: other' })).status, 400);
  assert.equal((await call('PUT', `/api/accounts/${acc.id}`, { from_extra: 'nonsense' })).status, 400);

  const c = await call('POST', '/api/campaigns', { ...draft, from_addr: 'support@acme.test', headers: 'X-Campaign-Group: spring' });
  assert.equal((await call('POST', '/api/send-test', { account_id: acc.id, to: 'me@example.test', mode: 'html', subject: 'T', html: '<p>x</p>', from_addr: 'support@acme.test', headers: 'X-Campaign-Group: spring' })).status, 200);
  assert.equal((await call('POST', `/api/campaigns/${c.id}/send`, {})).status, 200);
  const all = await waitFor(() => { const e = emails(); return e.length >= 2 && e; });
  for (const eml of all) {
    assert.match(eml, /^From: Acme Support <support@acme\.test>/m);
    assert.match(eml, /^X-Campaign-Group: spring/m);
  }
  assert.ok(all.some((e) => /List-Unsubscribe: <mailto:support@acme\.test/.test(e)), 'the unsubscribe address follows the sender');
  const copy = await call('POST', `/api/campaigns/${c.id}/duplicate`, {});
  const got = await call('GET', `/api/campaigns/${copy.id}`);
  assert.deepEqual([got.from_addr, got.headers], ['support@acme.test', 'X-Campaign-Group: spring']);
});
