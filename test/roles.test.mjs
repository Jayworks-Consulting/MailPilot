// Roles and the practice client. Run with:  npm test
// Starts a real MailPilot on a spare port with a throwaway data folder and signs in as admin and as operator.
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { operatorDenied, emailInList, parseEmailList } from '../lib/roles.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN_PW = 'admin-password-for-tests', OP_PW = 'operator-password-for-tests';

test('which requests an operator may not make', () => {
  for (const [m, p] of [['GET', '/api/backup'], ['GET', '/api/encryption/key'], ['POST', '/api/backup/restore'], ['GET', '/api/hosting'], ['GET', '/api/keys'], ['POST', '/api/security/password'],
    ['GET', '/api/activity'], ['GET', '/api/activity/export'], ['POST', '/api/sending/resume'], ['POST', '/api/accounts'], ['PUT', '/api/accounts/3'], ['DELETE', '/api/accounts/3'], ['POST', '/api/workspaces'], ['DELETE', '/api/workspaces/2'], ['PUT', '/api/settings'], ['PUT', '/api/deliverability/settings'], ['GET', '/api/webhooks']]) assert.equal(operatorDenied(m, p), true, `${m} ${p}`);
  for (const [m, p] of [['GET', '/api/sending'], ['GET', '/api/alerts'], ['GET', '/api/accounts'], ['GET', '/api/campaigns'], ['POST', '/api/campaigns'], ['PUT', '/api/campaigns/1'], ['POST', '/api/send-test'], ['GET', '/api/contacts'], ['POST', '/api/contacts/import'],
    ['GET', '/api/templates'], ['GET', '/api/workspaces'], ['GET', '/api/settings'], ['GET', '/api/report'], ['GET', '/api/deliverability/health']]) assert.equal(operatorDenied(m, p), false, `${m} ${p}`);
});

test('email lists accept addresses and whole companies', () => {
  const list = parseEmailList('Ada@Gmail.com, @acme.com\n*@other.org');
  assert.deepEqual(list, ['ada@gmail.com', '@acme.com', '*@other.org']);
  assert.equal(emailInList('ada@gmail.com', list), true);
  assert.equal(emailInList('bob@acme.com', list), true);
  assert.equal(emailInList('bob@other.org', list), true);
  assert.equal(emailInList('bob@elsewhere.com', list), false);
  assert.equal(emailInList('', list), false);
});

// ---- a real server
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-roles-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* the folder may still be in use */ } });
test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: ADMIN_PW, MAILPILOT_OPERATOR_PASSWORD: '' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;                 // the test runner's own settings must not leak into the server
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up, 'MailPilot did not start');
});

const login = async (password) => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  return { status: r.status, cookie: (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ') };
};
const call = (cookie, method, url, body, extra = {}) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });

test('nobody gets in without signing in, and a wrong password is refused', async () => {
  assert.equal((await fetch(base + '/api/campaigns')).status, 401);
  assert.equal((await login('wrong')).status, 401);
  assert.equal((await login(OP_PW)).status, 401);                                  // no operator password exists yet
});

let admin, op;
test('the admin can set an operator password, and it must differ from the admin password', async () => {
  admin = await login(ADMIN_PW); assert.equal(admin.status, 200);
  assert.equal((await call(admin.cookie, 'POST', '/api/security/operators', { password: ADMIN_PW })).status, 400);
  assert.equal((await call(admin.cookie, 'POST', '/api/security/operators', { password: 'short' })).status, 400);
  assert.equal((await call(admin.cookie, 'POST', '/api/security/operators', { password: OP_PW })).status, 200);
  const sec = await (await call(admin.cookie, 'GET', '/api/security')).json();
  assert.equal(sec.role, 'admin'); assert.equal(sec.operators.password_set, true);
});

test('an operator can do day-to-day work but not reach secrets, security, backups or client setup', async () => {
  op = await login(OP_PW); assert.equal(op.status, 200);
  assert.equal((await call(op.cookie, 'GET', '/api/campaigns')).status, 200);
  assert.equal((await call(op.cookie, 'GET', '/api/lists')).status, 200);
  assert.equal((await call(op.cookie, 'GET', '/api/accounts')).status, 200);
  assert.equal((await call(op.cookie, 'POST', '/api/lists', { name: 'Operator list' })).status, 200);
  for (const [m, p, b] of [['GET', '/api/backup'], ['GET', '/api/encryption/key'], ['GET', '/api/hosting'], ['GET', '/api/keys'], ['POST', '/api/accounts', { name: 'x', type: 'sink' }],
    ['POST', '/api/workspaces', { name: 'New client' }], ['POST', '/api/security/password', { password: 'a-new-password-123' }], ['POST', '/api/security/operators', { password: 'another-password-123' }], ['PUT', '/api/settings', {}]]) {
    const r = await call(op.cookie, m, p, b); assert.equal(r.status, 403, `${m} ${p}`);
    assert.match((await r.json()).error, /admin-only/i);
  }
  const me = await (await call(op.cookie, 'GET', '/api/security')).json();
  assert.deepEqual(me, { signed_in: true, email: '', role: 'operator' });          // and nothing more: no keys, no people, no settings
});

test('the practice client is made once, uses only the test outbox, and holds made-up people', async () => {
  const a = await (await call(admin.cookie, 'POST', '/api/workspaces/sample')).json();
  assert.ok(a.id > 1);
  const again = await (await call(admin.cookie, 'POST', '/api/workspaces/sample')).json();
  assert.equal(again.id, a.id); assert.equal(again.existed, true);
  assert.equal((await call(op.cookie, 'POST', '/api/workspaces/sample')).status, 403);          // operators cannot add clients
  const ws = { 'x-workspace': String(a.id) };
  const accounts = await (await call(admin.cookie, 'GET', '/api/accounts', undefined, ws)).json();
  assert.deepEqual(accounts.map((x) => x.type), ['sink']);
  const contacts = await (await call(admin.cookie, 'GET', '/api/contacts', undefined, ws)).json();
  const rows = contacts.contacts || contacts.rows || contacts;
  assert.ok(rows.length >= 12 && rows.every((c) => c.email.endsWith('@example.com')));
  const camps = await (await call(admin.cookie, 'GET', '/api/campaigns', undefined, ws)).json();
  assert.equal(camps.length, 1); assert.equal(camps[0].status, 'draft');
});

test('removing the operator password signs operators out and shuts that door', async () => {
  assert.equal((await call(admin.cookie, 'POST', '/api/security/operators', { remove_password: true })).status, 200);
  assert.equal((await call(op.cookie, 'GET', '/api/campaigns')).status, 401);
  assert.equal((await login(OP_PW)).status, 401);
  assert.equal((await call(admin.cookie, 'GET', '/api/campaigns')).status, 200);               // the admin is not affected
});
