// Operators limited to some clients. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessFor, cleanAccess } from '../lib/roles.js';

test('who may open which clients: the admin sees all, an operator only what was given, and nothing changes until someone is limited', () => {
  const cfg = { password: [2], people: { 'ada@gmail.com': [3], '@agency.com': [2, 3], 'zoe@agency.com': [4] } };
  assert.equal(accessFor(cfg, { role: 'admin' }), null);
  assert.deepEqual(accessFor(cfg, { role: 'operator', email: '' }), [2]);                         // the shared operator password
  assert.deepEqual(accessFor(cfg, { role: 'operator', email: 'ADA@gmail.com' }), [3]);            // exact address, any capitals
  assert.deepEqual(accessFor(cfg, { role: 'operator', email: 'bo@agency.com' }), [2, 3]);         // a whole company
  assert.deepEqual(accessFor(cfg, { role: 'operator', email: 'zoe@agency.com' }), [4]);           // the exact address beats the company
  assert.equal(accessFor(cfg, { role: 'operator', email: 'new@elsewhere.com' }), null);           // nobody said anything about them: all clients, as before
  assert.equal(accessFor({}, { role: 'operator', email: '' }), null);
  assert.equal(accessFor({ password: 'oops' }, { role: 'operator', email: '' }), null);
});

test('what the admin sends is cleaned: only real clients, only listed operators', () => {
  const r = cleanAccess({ password: [2, 99, '3', 'x'], people: { 'Ada@Gmail.com': [3, 3], 'ghost@x.com': [1], '@a.com': null } }, [1, 2, 3], ['ada@gmail.com', '@a.com']);
  assert.deepEqual(r, { password: [2, 3], people: { 'ada@gmail.com': [3], '@a.com': null } });
  assert.deepEqual(cleanAccess({}, [1], []), { password: null, people: {} });
});

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-access-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin, op;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const login = async (password) => { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }); return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; '); };
const api = (cookie, method, url, body, ws) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie, ...(ws ? { 'x-workspace': String(ws) } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
let B, C;

test('the server starts with three clients, and a campaign in each', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_OPERATOR_PASSWORD: 'operator-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  admin = await login('admin-password-for-tests'); op = await login('operator-password-for-tests');
  B = (await (await api(admin, 'POST', '/api/workspaces', { name: 'Client B' })).json()).id; C = (await (await api(admin, 'POST', '/api/workspaces', { name: 'Client C' })).json()).id;
  for (const [id, name] of [[1, 'Main campaign'], [B, 'B campaign'], [C, 'C campaign']]) await api(admin, 'POST', '/api/campaigns', { name, subject: 'x', mode: 'html', html: '<p>x</p>', audience: {} }, id);
});

test('until the admin limits an operator, they see every client, as before', async () => {
  const list = await (await api(op, 'GET', '/api/workspaces')).json();
  assert.deepEqual(list.workspaces.map((w) => w.id).sort(), [1, B, C].sort());
});

test('the admin limits the shared operator password to one client; an operator with no clients is refused', async () => {
  assert.equal((await api(admin, 'POST', '/api/security/operators', { access: { password: [] } })).status, 400);
  assert.equal((await api(admin, 'POST', '/api/security/operators', { access: { password: [B] } })).status, 200);
  const sec = await (await api(admin, 'GET', '/api/security')).json();
  assert.deepEqual(sec.operators.access.password, [B]); assert.ok(sec.clients.length >= 3);
  op = await login('operator-password-for-tests');                                               // saving signs operators out, so sign in again
});

test('the operator sees only that client everywhere, and cannot reach the others by asking', async () => {
  const list = await (await api(op, 'GET', '/api/workspaces')).json();
  assert.deepEqual(list.workspaces.map((w) => w.id), [B]); assert.equal(list.current, B);       // even though "current" would have been the main client
  const mine = await (await api(op, 'GET', '/api/campaigns')).json();
  assert.deepEqual(mine.map((c) => c.name), ['B campaign']);                                     // no client chosen: they land on their own
  for (const other of [1, C]) {
    const r = await api(op, 'GET', '/api/campaigns', undefined, other);
    assert.equal(r.status, 403, 'client ' + other); assert.match((await r.json()).error, /do not have access/);
    assert.equal((await api(op, 'GET', `/api/workspaces/${other}/summary`)).status, 403);
  }
  assert.equal((await api(op, 'GET', `/api/workspaces/${B}/summary`)).status, 200);
  const overview = await (await api(op, 'GET', '/api/report/overview')).json();
  assert.deepEqual(overview.clients.map((c) => c.id), [B]);
  assert.equal((await (await api(op, 'GET', '/api/campaigns?ws=' + C)).json()).error?.length > 0, true);
});

test('the admin is not affected, and can give an operator two clients', async () => {
  assert.equal((await (await api(admin, 'GET', '/api/workspaces')).json()).workspaces.length, 3);
  assert.equal((await api(admin, 'POST', '/api/security/operators', { access: { password: [B, C] } })).status, 200);
  op = await login('operator-password-for-tests');
  assert.deepEqual((await (await api(op, 'GET', '/api/workspaces')).json()).workspaces.map((w) => w.id).sort(), [B, C].sort());
  assert.equal((await api(op, 'GET', '/api/campaigns', undefined, 1)).status, 403);
  assert.equal((await api(admin, 'POST', '/api/security/operators', { access: { password: null } })).status, 200);   // back to all clients
  op = await login('operator-password-for-tests');
  assert.equal((await (await api(op, 'GET', '/api/workspaces')).json()).workspaces.length, 3);
});
