// Security regressions found by the audit. Run with:  node --test test/security-qa.test.mjs
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchImage } from '../lib/imagecare.js';
import { codeAt, STEP } from '../lib/twofactor.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_PW = 'admin-password-for-tests', OP_PW = 'operator-password-for-tests';

test('the picture check never reaches this computer or reserved addresses', async () => {
  for (const u of ['http://0.0.0.0:9/x.png', 'http://[::]:9/x.png', 'http://[64:ff9b::7f00:1]:9/x.png', 'http://127.0.0.1:9/x.png'])
    await assert.rejects(fetchImage(u, { timeout: 1500 }), /not on the public internet/, u);
});

test('a picture that never stops is cut off, with or without a declared size', async () => {
  const real = globalThis.fetch;
  let pulled = 0;
  globalThis.fetch = async () => new Response(new ReadableStream({ pull(c) { if (++pulled > 200) return c.close(); c.enqueue(new Uint8Array(1024 * 1024)); } }), { status: 200 });
  try { await assert.rejects(fetchImage('http://8.8.8.8/x.png'), /very large/); } finally { globalThis.fetch = real; }
  assert.ok(pulled < 20, `read ${pulled} MB`);
});

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-secqa-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, op;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* the folder may still be in use */ } });

const raw = (cookie, method, url, body, extra = {}) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: cookie || '', ...extra }, body });
const call = (cookie, method, url, body, extra) => raw(cookie, method, url, body === undefined ? undefined : JSON.stringify(body), extra);
const login = async (password) => {
  const r = await call('', 'POST', '/api/login', { password });
  return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};

test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: ADMIN_PW, MAILPILOT_OPERATOR_PASSWORD: OP_PW, MAILPILOT_NO_BACKUP: '1' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 240 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up, 'MailPilot did not start');
  admin = await login(ADMIN_PW); op = await login(OP_PW);
  assert.ok(admin && op);
});

test('a new sending account never sends its password back, and needs no type', async () => {
  const r = await call(admin, 'POST', '/api/accounts', { name: 'A', from_email: 'a@example.com', host: 'mail.example.com', user: 'u', pass: 'hunter2-secret' });
  const text = await r.text();
  assert.equal(r.status, 200, text);
  assert.ok(!text.includes('hunter2-secret') && !text.includes('enc:'), text);
  assert.equal(JSON.parse(text).type, 'smtp');
  assert.equal((await call(admin, 'POST', '/api/accounts', { name: 'B', type: 'carrier-pigeon', from_email: 'a@example.com' })).status, 400);
});

test('an operator cannot add a hidden copy of every email', async () => {
  const r = await call(op, 'PUT', '/api/bcc', { enabled: true, emails: 'spy@example.net', scope: 'all', campaigns: true, automations: true });
  assert.equal(r.status, 403);
  assert.equal((await call(op, 'GET', '/api/bcc')).status, 200);
});

test('bad input gets a 400 or 404 and never internal details', async () => {
  const cases = [
    [admin, 'POST', '/api/campaigns', '{not json', 400],
    [admin, 'POST', '/api/campaigns', 'null', 400],
    [admin, 'PUT', '/api/settings', '{"base_url":5}', 400],
    [admin, 'GET', '/api/outbox/nope.eml', undefined, 404],
    ['', 'POST', '/api/login', 'null', 401],
    ['', 'POST', '/api/login/2fa', 'null', 401],
    [admin, 'POST', '/api/security/google/users', 'null', 200],
  ];
  for (const [who, method, url, body, want] of cases) {
    const r = await raw(who, method, url, body), text = await r.text();
    assert.equal(r.status, want, `${method} ${url} ${body} -> ${r.status} ${text}`);
    assert.doesNotMatch(text, /ENOENT|SQLITE|Cannot read|is not a function|Unexpected token|in JSON|mailpilot-secqa/i, `${method} ${url}`);
  }
  const form = await (await call(admin, 'POST', '/api/forms', { name: 'Join', new_list_name: 'Join', double_optin: false })).json();
  const list = await (await call(admin, 'GET', '/api/forms')).json();
  const ref = list.find((f) => f.id === form.id)?.ref;
  assert.ok(ref);
  const r = await raw('', 'POST', `/f/${ref}`, 'null');
  assert.ok(r.status < 500, `form -> ${r.status} ${await r.text()}`);
});

test('another website cannot sign you out', async () => {
  const s = await login(ADMIN_PW);
  assert.equal((await call(s, 'POST', '/api/logout', {}, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await call(s, 'GET', '/api/settings')).status, 200);
});

test('a signed-in session cannot guess two-step codes for ever', async () => {
  const secret = (await (await call(admin, 'POST', '/api/security/2fa/start', {})).json()).secret;
  assert.ok(secret);
  const on = await call(admin, 'POST', '/api/security/2fa/enable', { code: codeAt(secret, Math.floor(Date.now() / 1000 / STEP)) });
  assert.equal(on.status, 200, await on.text());
  let status = 0;
  for (let i = 0; i < 12 && status !== 429; i++) status = (await call(admin, 'POST', '/api/security/2fa/disable', { code: 'wrong' })).status;
  assert.equal(status, 429);
});
