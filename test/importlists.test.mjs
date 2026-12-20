// Import modes, the check-first report, and the list insights screen. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-il-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, cookie;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const J = (r) => r.json();
const imp = (body) => api('POST', '/api/contacts/import', body).then(J);
const person = async (email) => (await J(await api('GET', '/api/contacts?q=' + encodeURIComponent(email)))).rows[0];
let L, M;

test('the server starts', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  L = (await J(await api('POST', '/api/lists', { name: 'News' }))).id;
  M = (await J(await api('POST', '/api/lists', { name: 'Other' }))).id;
});

test('add (the default): new people are added, existing ones are updated, and every problem row is reported', async () => {
  const r = await imp({ csv: 'email,first_name,plan\nann@a.com,Ann,pro\nbob@b.com,Bob,free\nnot-an-email,X,\nann@a.com,Ann,pro\n', listId: L });
  assert.equal(r.mode, 'add'); assert.equal(r.added, 2); assert.equal(r.invalid, 1); assert.equal(r.duplicates, 1);
  assert.deepEqual(r.problems.map((p) => [p.row, p.reason]), [[4, 'Not a valid email address'], [5, 'Appears more than once in the file']], 'row numbers match the file, header included');
  const r2 = await imp({ csv: 'email,first_name\nann@a.com,Annie\n', listId: L });
  assert.equal(r2.updated, 1); assert.equal((await person('ann@a.com')).first_name, 'Annie');
  assert.equal((await person('ann@a.com')).fields.plan, 'pro', 'details not in the file are kept');
});
test('check first changes nothing, not even a new list', async () => {
  const before = (await J(await api('GET', '/api/contacts?limit=1'))).total, lists = (await J(await api('GET', '/api/lists'))).length;
  const r = await imp({ csv: 'new1@a.com\nnew2@a.com\nann@a.com', newListName: 'Brand new', dryRun: true });
  assert.equal(r.dryRun, true); assert.equal(r.added, 2); assert.equal(r.updated, 1);
  assert.equal((await J(await api('GET', '/api/contacts?limit=1'))).total, before); assert.equal((await J(await api('GET', '/api/lists'))).length, lists);
  assert.equal(await person('new1@a.com'), undefined);
});
test('new only leaves existing people untouched', async () => {
  const r = await imp({ csv: 'email,first_name\nann@a.com,Changed\ncarl@c.com,Carl\n', listId: M, mode: 'new' });
  assert.equal(r.added, 1); assert.equal(r.skippedExisting, 1); assert.equal(r.updated, 0);
  assert.equal((await person('ann@a.com')).first_name, 'Annie');
  assert.ok(r.problems.some((p) => /left untouched/.test(p.reason)));
});
test('overwrite makes the file the truth for existing people', async () => {
  await imp({ csv: 'email,first_name,plan,city\nbob@b.com,Bob,free,Lagos\n', tags: 'old', mode: 'add' });
  const r = await imp({ csv: 'email,first_name,city\nbob@b.com,Robert,Abuja\n', mode: 'overwrite' });
  assert.equal(r.updated, 1);
  const b = await person('bob@b.com'); assert.equal(b.first_name, 'Robert'); assert.deepEqual(b.fields, { city: 'Abuja' }, 'plan is gone'); assert.equal(b.tags, '', 'tags replaced');
});
test('remove takes people off one list only', async () => {
  assert.equal((await api('POST', '/api/contacts/import', { csv: 'ann@a.com', mode: 'remove' })).status, 400, 'it needs a list');
  const r = await imp({ csv: 'ann@a.com\nnobody@x.com\ncarl@c.com', mode: 'remove', listId: L });
  assert.equal(r.removed, 1); assert.equal(r.notFound, 2);
  const lists = await J(await api('GET', '/api/lists')); assert.equal(lists.find((l) => l.id === L).total, 1);
  assert.equal((await person('ann@a.com')).status, 'subscribed');
});
test('unsubscribe: from one list only, or from everything', async () => {
  await imp({ csv: 'dee@d.com\neve@e.com', listId: L });
  const one = await imp({ csv: 'dee@d.com', mode: 'unsubscribe', listId: L });
  assert.equal(one.unsubscribed, 1); assert.equal((await person('dee@d.com')).status, 'subscribed', 'still subscribed to you');
  assert.equal((await J(await api('GET', '/api/lists'))).find((l) => l.id === L).optouts, 1);
  const all = await imp({ csv: 'eve@e.com\nstranger@x.com', mode: 'unsubscribe' });
  assert.equal(all.unsubscribed, 1); assert.equal(all.notFound, 1); assert.equal((await person('eve@e.com')).status, 'unsubscribed');
  assert.equal((await imp({ csv: 'eve@e.com', mode: 'add', listId: L })).suppressed, 1, 'and she can not be added back by a later import');
});
test('block list: even strangers are blocked, and an import cannot add them later', async () => {
  const r = await imp({ csv: 'ann@a.com\nspam@evil.com\nspam@evil.com', mode: 'blocklist' });
  assert.equal(r.blocklisted, 2); assert.equal(r.duplicates, 1); assert.equal((await person('ann@a.com')).status, 'unsubscribed');
  assert.equal(await person('spam@evil.com'), undefined, 'a blocked stranger is not created as a contact');
  const again = await imp({ csv: 'spam@evil.com', mode: 'add' });
  assert.equal(again.suppressed, 1); assert.equal(again.added, 0);
  assert.equal((await imp({ csv: 'spam@evil.com', mode: 'blocklist' })).problems[0].reason, 'Already blocked');
  assert.equal((await imp({ csv: 'x@x.com', mode: 'bogus' })).mode, 'add', 'an unknown mode falls back to the safe one');
});

test('list insights: sizes, growth, engagement, sources, domains and campaigns', async () => {
  const lid = (await J(await api('POST', '/api/lists', { name: 'Insights' }))).id;
  await imp({ csv: 'a@gmail.com\nb@gmail.com\nc@yahoo.com\nd@work.org', listId: lid });
  const i = await J(await api('GET', `/api/lists/${lid}/insights?days=30`));
  assert.equal(i.name, 'Insights'); assert.equal(i.total, 4); assert.equal(i.subscribed, 4); assert.equal(i.days, 30);
  assert.equal(i.series.length >= 30, true); assert.equal(i.joined, 4, 'people who joined today are counted'); assert.equal(i.net, 4);
  assert.equal(i.series.at(-1).joined, 4);
  assert.deepEqual(i.domains[0], { domain: 'gmail.com', people: 2 });
  assert.deepEqual(i.sources, [{ source: 'Added by hand or import', people: 4 }]);
  assert.equal(i.engagement.neverSent, 4); assert.equal(i.engagement.active30, 0);
  assert.deepEqual(i.campaigns, []); assert.equal(i.averages.openRate, null);
  await imp({ csv: 'a@gmail.com', mode: 'unsubscribe', listId: lid });
  const j = await J(await api('GET', `/api/lists/${lid}/insights`));
  assert.equal(j.subscribed, 3); assert.equal(j.optouts, 1); assert.equal(j.left, 1); assert.equal(j.days, 90);
  assert.equal((await api('GET', '/api/lists/99999/insights')).status, 400);
});
