// Bad input, partial saves, scheduling, deletes that must not leave traces behind, CSV edge cases, restore. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort } from './port.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-logic-'));
const own = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-logic2-'));
process.env.MAILPILOT_DATA = own;                                   // the in-process tests at the end
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie = '';
const call = async (method, url, body, raw) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
  const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, json, text };
};
const api = async (method, url, body) => (await call(method, url, body)).json;
const wait = async (fn, ms = 15000) => { for (const end = Date.now() + ms; ;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise((r) => setTimeout(r, 200)); } };

test.before(async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_NO_BACKUP: '1' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
});
test.after(async () => {
  if (child?.exitCode === null) await new Promise((resolve) => { child.once('exit', resolve); child.kill(); });
  for (const d of [data, own]) try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* still in use */ }
});

let account, list;
const campaign = async (extra = {}) => (await api('POST', '/api/campaigns', { name: 'C', account_id: account, subject: 'S', html: '<p>h</p>', audience: { lists: [list] }, ...extra })).id;
const findContact = async (email) => (await api('GET', '/api/contacts?q=' + encodeURIComponent(email))).rows[0];

test('bad or missing input is refused with a 400 and a plain message, never a server error', async () => {
  account = (await api('POST', '/api/accounts', { name: 'Outbox', type: 'sink', from_email: 't@example.test' })).id;
  list = (await api('POST', '/api/lists', { name: 'Main' })).id;
  assert.equal((await call('POST', '/api/accounts', { name: 'No type given', from_email: 'n@example.test' })).status, 200);
  const cases = [
    ['POST', '/api/lists', undefined, '{oops'], ['POST', '/api/contacts', undefined, 'null'], ['POST', '/api/contacts', { email: 5 }],
    ['POST', '/api/contacts', { email: 'o@example.test', first_name: { a: 1 } }], ['POST', '/api/contacts/import', {}], ['PUT', '/api/settings', { base_url: 5 }],
    ['POST', '/api/accounts', { name: {}, type: 'sink' }], ['POST', '/api/contacts/bulk', { ids: 'abc', action: 'delete' }], ['POST', '/api/audience/count', { lists: 'x' }],
    ['POST', '/api/audience/count', { all: true, excludeLists: 'x' }], ['POST', '/api/automations', { name: 5 }], ['PUT', '/api/segments/999', { name: 'x', rules: [] }],
  ];
  for (const [m, u, body, raw] of cases) {
    const r = await call(m, u, body, raw);
    assert.equal(r.status, 400, `${m} ${u} ${raw || JSON.stringify(body)} -> ${r.status} ${r.text}`);
    assert.doesNotMatch(r.json.error, /is not a function|SQLite|constraint|Cannot read|JSON at position/);
  }
  assert.equal((await call('GET', '/api/contacts?page=1e99&limit=-1')).status, 200);
});

test('a contact is never half saved, and its lists are not lost when one of them is gone', async () => {
  const c = await api('POST', '/api/contacts', { email: 'keep@example.test', list_ids: [list] });
  assert.equal((await call('PUT', `/api/contacts/${c.id}`, { list_ids: [999] })).status, 400);
  assert.deepEqual((await findContact('keep@example.test')).list_ids, [list]);
  assert.equal((await call('POST', '/api/contacts', { email: 'partial@example.test', list_ids: [999] })).status, 400);
  assert.equal(await findContact('partial@example.test'), undefined);
  assert.equal((await call('PUT', `/api/contacts/${c.id}`, { status: 'banana' })).status, 400);
  assert.equal((await call('PUT', `/api/contacts/${c.id}`, { first_name: 'Changed', phone: '12' })).status, 400);
  assert.equal((await findContact('keep@example.test')).first_name, '');
});

test('moving people to the list they came from does not empty it', async () => {
  const id = (await findContact('keep@example.test')).id;
  await api('POST', '/api/contacts/bulk', { action: 'moveList', ids: [id], listId: list, fromList: list });
  assert.deepEqual((await findContact('keep@example.test')).list_ids, [list]);
});

test('a search for _ or % means those characters', async () => {
  await api('POST', '/api/contacts', { email: 'under_score@example.test' });
  assert.equal((await api('GET', '/api/contacts?q=_')).total, 1);
  assert.equal((await api('GET', '/api/contacts?q=%25')).total, 0);
});

test('a send time that cannot be read or has passed never sends at once', async () => {
  const id = await campaign();
  for (const scheduled_at of ['2030-01-01T10:00', Date.now() - 86400000]) assert.equal((await call('POST', `/api/campaigns/${id}/send`, { scheduled_at })).status, 400);
  assert.equal((await api('GET', `/api/campaigns/${id}`)).status, 'draft');
});

test('a scheduled email that was emptied afterwards is not sent, and says why', async () => {
  const id = await campaign();
  await api('POST', `/api/campaigns/${id}/send`, { scheduled_at: Date.now() + 6000 });
  await api('PUT', `/api/campaigns/${id}`, { subject: '' });
  const got = await wait(async () => { const c = await api('GET', `/api/campaigns/${id}`); return c.status !== 'scheduled' && c; });
  assert.equal(got.status, 'draft');
  assert.match(got.pause_reason, /subject/);
  assert.equal(got.stats.total, 0);
});

test('a deleted list leaves no campaign pointing at its number, and a list in use by a form is kept', async () => {
  const temp = (await api('POST', '/api/lists', { name: 'Temp' })).id;
  const draft = await campaign({ audience: { lists: [list, temp] } });
  assert.equal((await call('DELETE', `/api/lists/${temp}`)).status, 200);
  assert.deepEqual((await api('GET', `/api/campaigns/${draft}`)).audience.lists, [list]);
  const formList = (await api('POST', '/api/lists', { name: 'Form list' })).id;
  await api('POST', '/api/forms', { name: 'Join', list_id: formList, double_optin: false });
  const r = await call('DELETE', `/api/lists/${formList}`);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /form “Join”/);
});

test('a new contact never inherits the history or queued email of a deleted one', async () => {
  const solo = (await api('POST', '/api/lists', { name: 'Solo' })).id;
  const old = await api('POST', '/api/contacts', { email: 'gone@example.test', list_ids: [solo] });
  const id = await campaign({ audience: { lists: [solo] } });
  await api('POST', `/api/campaigns/${id}/send`, {});
  assert.ok(await wait(async () => (await api('GET', `/api/campaigns/${id}`)).status === 'sent'));
  await api('POST', '/api/contacts/bulk', { action: 'delete', ids: [old.id] });
  const next = await api('POST', '/api/contacts', { email: 'newperson@example.test' });
  const profile = await api('GET', `/api/contacts/${next.id}/profile`);
  assert.equal(profile.stats.sent, 0);
  assert.equal(profile.timeline.length, 1);
  assert.equal((await api('GET', `/api/campaigns/${id}`)).stats.sent, 1, 'the campaign still counts it');
});

test('a deleted sending account is not replaced by the next one added', async () => {
  const temp = (await api('POST', '/api/accounts', { name: 'Temp', type: 'sink', from_email: 'x@example.test' })).id;
  const id = await campaign({ account_id: temp });
  assert.equal((await call('DELETE', `/api/accounts/${temp}`)).status, 200);
  await api('POST', '/api/accounts', { name: 'Next', type: 'sink', from_email: 'y@example.test' });
  assert.equal((await api('GET', `/api/campaigns/${id}`)).account_id, null);
  assert.equal((await call('POST', `/api/campaigns/${id}/send`, {})).status, 400);
});

test('a quote in the middle of a value does not swallow the rest of a CSV', async () => {
  const r = await api('POST', '/api/contacts/import', { csv: 'email,first_name\nq1@example.test,5" pipe\nq2@example.test,"Bo ""B"""\nq3@example.test,Al', dryRun: true });
  assert.deepEqual([r.rows, r.added], [3, 3]);
});

test('people a file marks as unsubscribed or bounced are not subscribed by importing it', async () => {
  const r = await api('POST', '/api/contacts/import', { csv: 'email,status\nsaidno@example.test,unsubscribed\ndead@example.test,cleaned\nyes@example.test,subscribed', listId: list });
  assert.equal(r.skippedUnsubscribed, 2);
  assert.equal((await findContact('saidno@example.test')).status, 'unsubscribed');
  assert.equal((await findContact('dead@example.test')).status, 'bounced');
  assert.deepEqual((await findContact('saidno@example.test')).list_ids, []);
  assert.equal((await findContact('yes@example.test')).status, 'subscribed');
  const blocked = (await api('GET', '/api/suppressions')).rows.map((x) => x.email);
  assert.ok(blocked.includes('saidno@example.test') && blocked.includes('dead@example.test'));
});

test('an export has safe headers and can be imported again without adding its own columns as details', async () => {
  await api('POST', '/api/contacts/import', { csv: 'email,"=cmd, x"\nhdr@example.test,v' });
  const csv = (await call('GET', '/api/contacts/export')).text;
  const header = csv.split('\r\n')[0];
  assert.doesNotMatch(header, /(^|,)=/);
  await api('POST', '/api/contacts/import', { csv, mode: 'overwrite' });
  const c = await findContact('hdr@example.test');
  assert.equal(c.fields.status, undefined);
});

test('restoring a backup never sends what was waiting when it was made', async () => {
  await api('PUT', '/api/accounts/' + account, { per_minute: 1 });
  const many = (await api('POST', '/api/lists', { name: 'Many' })).id;
  await api('POST', '/api/contacts/import', { csv: 'email\nm1@example.test\nm2@example.test\nm3@example.test\nm4@example.test', listId: many });
  const id = await campaign({ audience: { lists: [many] } });
  await api('POST', `/api/campaigns/${id}/send`, {});
  const file = Buffer.from(await (await fetch(base + '/api/backup', { headers: { cookie } })).arrayBuffer());
  const r = await fetch(base + '/api/backup/restore', { method: 'POST', headers: { cookie }, body: file });
  assert.equal(r.status, 200);
  const got = await api('GET', `/api/campaigns/${id}`);
  assert.equal(got.status, 'paused');
  assert.match(got.pause_reason, /restored/);
  assert.equal((await call('GET', '/api/workspaces')).status, 200);
});

test('an address refused while sending counts as a bounce in reports', async () => {
  const smtp = net.createServer((s) => {
    s.write('220 fake\r\n');
    let inData = false;
    s.on('data', (d) => {
      for (const line of String(d).split('\r\n').filter(Boolean)) {
        if (inData) { if (line === '.') { inData = false; s.write('250 ok\r\n'); } continue; }
        if (/^RCPT/i.test(line)) s.write('550 5.1.1 no such user\r\n');
        else if (/^DATA/i.test(line)) { inData = true; s.write('354 go\r\n'); }
        else if (/^QUIT/i.test(line)) s.end('221 bye\r\n');
        else s.write('250 ok\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r));
  const db = await import('../lib/db.js');
  const W = await import('../lib/worker.js');
  const R = await import('../lib/report.js');
  const acc = Number(db.run("INSERT INTO accounts(name,type,host,port,secure,from_email,created_at) VALUES('s','smtp','127.0.0.1',?,0,'a@example.test',?)", smtp.address().port, Date.now()).lastInsertRowid);
  const cid = Number(db.run("INSERT INTO contacts(email,created_at) VALUES('nobody@example.test',?)", Date.now()).lastInsertRowid);
  const camp = Number(db.run("INSERT INTO campaigns(name,account_id,subject,html,status,created_at) VALUES('b',?,'S','<p>h</p>','sending',?)", acc, Date.now()).lastInsertRowid);
  const mid = Number(db.run("INSERT INTO messages(campaign_id,contact_id,account_id,status,token,created_at,send_at) VALUES(?,?,?,'queued','abc123',?,?)", camp, cid, acc, Date.now(), Date.now()).lastInsertRowid);
  await W.deliver(db.get('SELECT * FROM messages WHERE id=?', mid), db.get('SELECT * FROM accounts WHERE id=?', acc));
  smtp.close();
  assert.equal(db.get('SELECT status FROM messages WHERE id=?', mid).status, 'bounced');
  const range = R.rangeFromQuery({ range: '7' });
  assert.equal(R.buildReport(range.from, range.to).current.bounced, 1);
  db.closeAllDbs();
});
