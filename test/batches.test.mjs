// A large import and a large campaign start run in batches, so the app keeps answering. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './port.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-batch-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return r.json();
};
const start = async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};
const stop = () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
test.after(async () => { if (child?.exitCode === null) await stop(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

const N = 8000;
const emails = Array.from({ length: N }, (_, i) => `p${i}@example.test`);
let list, campaign;

test('a large import answers other requests while it runs, and counts every row once', async () => {
  await start();
  list = await api('POST', '/api/lists', { name: 'Big' });
  let done = false, answered = 0;
  const job = api('POST', '/api/contacts/import', { csv: 'email\n' + [...emails, emails[0], 'nonsense'].join('\n'), listId: list.id }).then((r) => { done = true; return r; });
  while (!done) { if ((await fetch(base + '/healthz')).ok && !done) answered++; }
  const res = await job;
  assert.deepEqual([res.added, res.duplicates, res.invalid], [N, 1, 1]);
  assert.ok(answered > 3, `only ${answered} requests were answered during the import`);
});

test('a check-first import of the same size changes nothing', async () => {
  const res = await api('POST', '/api/contacts/import', { csv: 'email\n' + Array.from({ length: 700 }, (_, i) => `new${i}@example.test`).join('\n'), listId: list.id, dryRun: true });
  assert.equal(res.added, 700);
  assert.equal((await api('GET', '/api/contacts?limit=1')).total, N);
});

test('a large campaign queues everyone once, even if the server restarts halfway', async () => {
  const account = await api('POST', '/api/accounts', { name: 'Outbox', type: 'sink', from_name: 'T', from_email: 't@example.test', per_minute: 1 });
  campaign = await api('POST', '/api/campaigns', { name: 'Big', account_id: account.id, subject: 'Hi', mode: 'html', html: '<p>Hi</p>', audience: { lists: [list.id] } });
  const sent = await api('POST', `/api/campaigns/${campaign.id}/send`, {});
  assert.equal(sent.recipients, N);
  await stop();        // killed while the batches are still going in
  await start();
  let stats;
  for (let i = 0; i < 100; i++) {
    stats = (await api('GET', `/api/campaigns/${campaign.id}`)).stats;
    if (stats.total === N) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.equal(stats.total, N);
  assert.equal((await api('GET', `/api/campaigns/${campaign.id}`)).status, 'sending');
});

test('cancelling while a campaign is still queuing stops it', async () => {
  const c = await api('GET', `/api/campaigns/${campaign.id}`);
  const other = await api('POST', '/api/campaigns', { name: 'Second', account_id: c.account_id, subject: 'Hi', mode: 'html', html: '<p>Hi</p>', audience: { lists: [list.id] } });
  await api('POST', `/api/campaigns/${other.id}/send`, {});
  await api('POST', `/api/campaigns/${other.id}/cancel`, {});
  await new Promise((r) => setTimeout(r, 1500));
  const got = await api('GET', `/api/campaigns/${other.id}`);
  assert.ok(got.stats.total < N, `all ${got.stats.total} were queued`);
  assert.equal(got.stats.queued, 0);
});
