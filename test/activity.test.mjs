// The activity log and the client-wide automatic pause. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-activity-'));
process.env.MAILPILOT_DATA = data;                    // the modules below must open THIS folder, never real data
const { describe, ACTIONS } = await import('../lib/activity.js');
const { judge, MIN_PROCESSED } = await import('../lib/clientguard.js');
const db = await import('../lib/db.js');

const ADMIN_PW = 'admin-password-for-tests', OP_PW = 'operator-password-for-tests';
const LIMITS = { bounce_pause: 2, complaint_pause: 0.1 };

test('only meaningful actions are worth recording, and drafts and reading are not', () => {
  assert.deepEqual(describe('POST', '/api/campaigns/12/send'), { action: 'Sent or scheduled a campaign', kind: 'campaigns', id: 12 });
  assert.equal(describe('DELETE', '/api/lists/3').action, 'Deleted a list');
  assert.equal(describe('GET', '/api/backup').action, 'Downloaded a backup of all clients');
  assert.equal(describe('POST', '/api/contacts/import').action, 'Imported contacts');
  for (const [m, p] of [['GET', '/api/campaigns'], ['PUT', '/api/campaigns/5'], ['POST', '/api/preview'], ['GET', '/api/contacts'], ['POST', '/api/campaigns/5/duplicate'], ['DELETE', '/api/lists/x']]) assert.equal(describe(m, p), null, `${m} ${p}`);
  assert.ok(ACTIONS.every(([, , label]) => label && label.length < 80));
});

test('a client is paused when many emails bounced or people marked spam, and not before there is enough to judge', () => {
  assert.equal(judge({ processed: MIN_PROCESSED - 1, sent: 60, bounced: 39, complaints: 0 }, LIMITS), '');        // too few emails to judge
  assert.equal(judge({ processed: 200, sent: 196, bounced: 4, complaints: 0 }, LIMITS), '');                       // 2.0%: not over
  assert.match(judge({ processed: 200, sent: 190, bounced: 10, complaints: 0 }, LIMITS), /10 of the last 200 emails bounced \(5\.0%\)/);
  assert.equal(judge({ processed: 1000, sent: 1000, bounced: 0, complaints: 2 }, LIMITS), '');                     // two complaints could be chance
  assert.match(judge({ processed: 1000, sent: 1000, bounced: 0, complaints: 3 }, LIMITS), /3 people marked 1000 recent emails as spam/);
  assert.equal(judge({ processed: 1000, sent: 1000, bounced: 60, complaints: 0 }, { bounce_pause: 10, complaint_pause: 0.1 }), '');   // the limit is the user's own setting
});

// ---- a real server, started with a client that is already over the limit
const base = `http://127.0.0.1:${await freePort()}`;
const port = Number(base.split(':').pop());
let child;
test.after(() => { child?.kill(); try { db.closeAllDbs(); fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

test('the server starts, and a client whose last emails mostly bounced pauses itself', async () => {
  // 150 sent and 25 bounced, all from automations (no campaign): the old per-campaign check cannot see these
  const t = Date.now() - 3600e3;
  db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('a@example.com','A',?)", t);
  for (let i = 0; i < 175; i++) db.run('INSERT INTO messages(contact_id,status,token,sent_at,send_at,created_at) VALUES(1,?,?,?,?,?)', i < 25 ? 'bounced' : 'sent', 'tok' + i, i < 25 ? null : t, t, t);
  db.run("INSERT INTO lists(name,created_at) VALUES('Old customers',?)", t);
  // one email waiting to go out through the safe test outbox: it must be held while paused, and sent after Resume
  db.run("INSERT INTO accounts(name,type,from_name,from_email,created_at) VALUES('Test outbox','sink','Tester','tester@example.com',?)", t);
  db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('waiting@example.com','W',?)", t);
  db.run("INSERT INTO campaigns(name,account_id,subject,mode,html,text,audience,status,created_at) VALUES('Held test',1,'Hello','html','<p>Hello</p>','Hello','{}','sending',?)", t);
  db.run("INSERT INTO messages(campaign_id,contact_id,account_id,status,token,send_at,created_at) VALUES(1,2,1,'queued','waiting-token',?,?)", t, t);
  db.closeAllDbs();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: ADMIN_PW, MAILPILOT_OPERATOR_PASSWORD: OP_PW };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up, 'MailPilot did not start');
});

const login = async (password) => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};
const call = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async (r) => r.json();
let admin, op;

test('the pause is shown to everyone as an alert, with the reason', async () => {
  admin = await login(ADMIN_PW); op = await login(OP_PW);
  let alerts = [];
  for (let i = 0; i < 30 && !alerts.some((a) => a.kind === 'sending_paused'); i++) { await new Promise((r) => setTimeout(r, 300)); alerts = await json(await call(admin, 'GET', '/api/alerts')); }
  const a = alerts.find((x) => x.kind === 'sending_paused');
  assert.ok(a, 'sending did not pause');
  assert.match(a.message, /25 of the last 175 emails bounced/);
  assert.equal((await json(await call(op, 'GET', '/api/alerts'))).some((x) => x.kind === 'sending_paused'), true);
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal((await json(await call(admin, 'GET', '/api/campaigns/1'))).stats.sent, 0);           // held: nothing goes out while paused
  assert.equal((await json(await call(admin, 'GET', '/api/campaigns/1'))).stats.queued, 1);
});

test('only the admin can resume, and it is not paused again by the same old numbers', async () => {
  const denied = await call(op, 'POST', '/api/sending/resume', {});
  assert.equal(denied.status, 403);
  assert.equal((await json(await call(admin, 'GET', '/api/sending'))).paused, true);
  assert.equal((await call(admin, 'POST', '/api/sending/resume', {})).status, 200);
  assert.equal((await call(admin, 'POST', '/api/sending/resume', {})).status, 400);                // already running
  await new Promise((r) => setTimeout(r, 2500));                                                   // several worker ticks
  assert.equal((await json(await call(admin, 'GET', '/api/sending'))).paused, false);
  let sent = 0;
  for (let i = 0; i < 20 && !sent; i++) { sent = (await json(await call(admin, 'GET', '/api/campaigns/1'))).stats.sent; if (!sent) await new Promise((r) => setTimeout(r, 300)); }
  assert.equal(sent, 1);                                                                           // and the held email goes out once resumed
});

test('the activity log records who did what, with names, and is for the admin only', async () => {
  const lists = await json(await call(admin, 'GET', '/api/lists'));
  const old = lists.find((l) => l.name === 'Old customers');
  assert.equal((await call(op, 'DELETE', '/api/lists/' + old.id)).status, 200);                   // an operator deletes a list
  await call(op, 'PUT', '/api/accounts/1', { name: 'x' });                                          // refused: must not appear as done
  await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'wrong' }) });

  const log = (await json(await call(admin, 'GET', '/api/activity'))).rows;
  const find = (action) => log.find((r) => r.action === action);
  assert.equal(find('Deleted a list').who, 'Operator');
  assert.equal(find('Deleted a list').role, 'operator');
  assert.equal(find('Deleted a list').detail, '“Old customers”');
  assert.equal(find('Deleted a list').client, 'My first client');
  assert.ok(find('Signed in'), 'sign-ins are recorded');
  assert.ok(find('Failed sign-in attempt'), 'failed sign-ins are recorded');
  assert.equal(find('Paused all sending automatically').who, 'MailPilot');
  assert.equal(find('Resumed sending after an automatic pause').who, 'Admin');
  assert.ok(!log.some((r) => /Changed a sending account/.test(r.action)), 'a refused action is not recorded as done');
  assert.ok(!JSON.stringify(log).includes(OP_PW) && !JSON.stringify(log).includes(ADMIN_PW), 'passwords are never logged');
  assert.deepEqual(log.map((r) => r.id), [...log.map((r) => r.id)].sort((a, b) => b - a));          // newest first

  assert.equal((await call(op, 'GET', '/api/activity')).status, 403);
  assert.equal((await call(op, 'GET', '/api/activity/export')).status, 403);
  const csv = await (await call(admin, 'GET', '/api/activity/export')).text();
  assert.match(csv, /^When,Client,Who,Role,What,Detail/);
  assert.match(csv, /Deleted a list/);
});
