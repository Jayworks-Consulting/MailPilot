// Reports counted in a few passes (with a short cache) and three small bugs. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { freePort } from './port.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-perf-'));
process.env.MAILPILOT_DATA = data;
const lib = (f) => import(pathToFileURL(path.join(root, 'lib', f)).href);
const { run, all, get, tx, maintenance, closeAllDbs } = await lib('db.js');
const { startCampaign } = await lib('worker.js');

const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, ...(await r.json().then((j) => ({ body: j }))) };
};
const read = async (url) => (await api('GET', url)).body;
const start = async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 240; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};
const stop = () => new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
test.after(async () => { if (child && child.exitCode === null) await stop(); closeAllDbs(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

test('a restart while an A/B campaign is queuing keeps the test group that was drawn', async () => {
  run("INSERT INTO accounts(id,name,type,from_email,created_at) VALUES(1,'o','sink','a@example.test',1)");
  tx(() => { for (let i = 1; i <= 3000; i++) run('INSERT INTO contacts(id,email,created_at) VALUES(?,?,1)', i, `p${i}@example.test`); });
  run("INSERT INTO campaigns(id,name,account_id,subject,subject_b,html,audience,ab_auto,ab_pct,created_at) VALUES(1,'ab',1,'A','B','<p>x</p>','{\"all\":true}',1,50,1)");
  startCampaign(1);
  maintenance.on = true;                                   // the process stops after the first batch
  const rows = () => all('SELECT token, status, variant FROM messages WHERE campaign_id=1');
  const first = rows();
  assert.equal(first.length, 1000);
  await new Promise((r) => setTimeout(r, 200));
  maintenance.on = false;
  startCampaign(1);                                        // what the worker does for a half-queued campaign
  for (let i = 0; i < 100 && get('SELECT queuing q FROM campaigns WHERE id=1').q; i++) await new Promise((r) => setTimeout(r, 50));
  const after = rows(), kept = new Set(after.map((r) => r.token));
  assert.ok(first.every((r) => kept.has(r.token)), 'the first batch was drawn again');
  const group = after.filter((r) => r.status === 'queued');
  assert.deepEqual([after.length, group.length, group.filter((r) => r.variant === 'B').length], [3000, 1500, 750]);
  run("UPDATE campaigns SET status='paused' WHERE id=1");
  run("UPDATE messages SET status='skipped' WHERE campaign_id=1");
});

// ---- the numbers on Home, Reports and Campaigns, worked out by hand
const DAY = 86400000;
test('reports, home and the campaign list count each email once, in the right period and place', async () => {
  const t = Date.now();
  run("INSERT INTO campaigns(id,name,account_id,subject,status,created_at,sent_at,audience) VALUES(2,'two',1,'s','sent',?,?,'{}')", t, t);
  run("INSERT INTO campaigns(id,name,account_id,subject,subject_b,status,created_at,sent_at,audience) VALUES(3,'three',1,'s','other','sent',?,?,'{}')", t, t);
  run("INSERT INTO automations(id,name,account_id,active,steps,created_at) VALUES(1,'auto',1,0,'[]',?)", t);
  let n = 0;
  const msg = (cid, aid, status, variant, ago, events = []) => {
    const at = t - ago * DAY - 1000, id = 100000 + ++n;
    run('INSERT INTO messages(id,campaign_id,automation_id,contact_id,account_id,status,variant,token,created_at,send_at,sent_at) VALUES(?,?,?,?,1,?,?,?,?,?,?)', id, cid, aid, n, status, variant, 't' + id, at, at, at);
    for (const type of events) run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)', id, cid, n, type, at);
  };
  msg(2, null, 'sent', 'A', 0, ['open', 'open', 'click']);
  msg(2, null, 'sent', 'A', 0, ['open', 'unsub']);
  msg(2, null, 'bounced', 'A', 0);
  msg(3, null, 'sent', 'A', 0, ['open']);
  msg(3, null, 'sent', 'B', 0, ['open', 'click', 'complaint']);
  msg(3, null, 'sent', 'B', 0);
  msg(null, 1, 'sent', 'A', 0, ['open']);
  msg(2, null, 'sent', 'A', 40, ['open']);                  // the period before
  await start();

  const r = await read('/api/report?range=30');
  const pick = (x) => [x.delivered, x.bounced, x.opens, x.clicks, x.unsubs, x.complaints];
  assert.deepEqual(pick(r.current), [6, 1, 5, 2, 1, 1]);
  assert.deepEqual(pick(r.previous), [1, 0, 1, 0, 0, 0]);
  const of = (id) => r.campaigns.find((c) => c.id === id);
  assert.deepEqual([of(2).delivered, of(2).bounced, of(2).opens, of(2).clicks, of(2).unsubs], [2, 1, 2, 1, 1]);
  assert.deepEqual([of(3).delivered, of(3).opens, of(3).clicks], [3, 2, 1]);
  assert.deepEqual([r.automations[0].delivered, r.automations[0].opens], [1, 1]);
  assert.equal(r.daily.reduce((s, d) => s + d.sent, 0), 7);
  assert.equal(r.daily.reduce((s, d) => s + d.opens, 0), 5);

  const home = await read('/api/home');
  assert.deepEqual([home.kpis.sent, home.kpis.open_rate, home.kpis.prev.sent], [6, 5 / 6, 1]);
  assert.equal(home.series.reduce((s, d) => s + d.sent, 0), 6);

  const list = await read('/api/campaigns');
  const stats = (id) => list.find((c) => c.id === id).stats;
  assert.deepEqual(stats(2), { total: 4, queued: 0, held: 0, sent: 3, failed: 0, bounced: 1, opens: 3, clicks: 1, unsubs: 1, complaints: 0, variants: { A: { sent: 3, opens: 3 } } });
  assert.deepEqual(stats(3).variants, { A: { sent: 1, opens: 1 }, B: { sent: 2, opens: 1 } });
  assert.deepEqual((await read('/api/campaigns/3')).stats, stats(3));
});

test('a cached report is dropped as soon as something is written', async () => {
  const before = [await read('/api/report?range=30'), await read('/api/home'), await read('/api/campaigns')];
  run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(100006,3,6,'open',?)", Date.now());      // by another connection
  assert.equal((await read('/api/report?range=30')).current.opens, before[0].current.opens + 1);
  assert.equal((await read('/api/home')).kpis.open_rate, 1);
  assert.equal((await read('/api/campaigns')).find((c) => c.id === 3).stats.opens, 3);
  const size = (await read('/api/home')).totals.contacts;
  await api('POST', '/api/contacts', { email: 'new@example.test' });                                                          // by the server itself
  assert.equal((await read('/api/home')).totals.contacts, size + 1);
});

test('the dashboard open rate only counts emails sent in the same 30 days', async () => {
  const t = Date.now();
  // opened today, sent 40 days ago
  tx(() => { for (let i = 0; i < 20; i++) { const id = 200000 + i; run("INSERT INTO messages(id,campaign_id,contact_id,account_id,status,token,sent_at) VALUES(?,2,?,1,'sent',?,?)", id, 100 + i, 'o' + i, t - 40 * DAY); run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,2,?,'open',?)", id, 100 + i, t); } });
  const d = await read('/api/dashboard');
  assert.ok(d.openRate <= 1, `open rate ${d.openRate}`);
  assert.equal(d.openRate, 1);          // all 6 of this period's delivered emails have been opened
});

test('a signup form given the name of an existing list uses it, and a refused form leaves no list behind', async () => {
  const names = async () => (await read('/api/lists')).map((l) => l.name);
  const list = (await api('POST', '/api/lists', { name: 'News letter' })).body;
  const made = await api('POST', '/api/forms', { name: 'f', double_optin: false, new_list_name: '  news   LETTER ' });
  assert.equal(made.status, 200, made.body.error);
  assert.equal(get('SELECT list_id FROM forms WHERE id=?', made.body.id).list_id, list.id);
  assert.deepEqual(await names(), ['News letter']);
  const bad = await api('POST', '/api/forms', { name: 'f', double_optin: false, new_list_name: 'Other', redirect_url: 'not a link' });
  assert.equal(bad.status, 400);
  assert.deepEqual(await names(), ['News letter']);
});

test('an existing database gets the wider indexes', () => {
  closeAllDbs();
  const d = new DatabaseSync(path.join(data, 'mailpilot.db'));
  const cols = (n) => d.prepare(`PRAGMA index_info(${n})`).all().map((c) => c.name);
  assert.deepEqual(cols('idx_msg_camp_status'), ['campaign_id', 'status', 'variant']);
  assert.deepEqual(cols('idx_msg_status_sent').at(-1), 'automation_id');
  d.close();
});
