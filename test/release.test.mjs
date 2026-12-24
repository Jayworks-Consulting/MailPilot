// Faults found in the pre-release review: refusals, outages, caps, paused automations, deleted things and unsubscribe links.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-release-'));
process.env.MAILPILOT_DATA = data;
const db = await import('../lib/db.js');
const { deliver, nextReady } = await import('../lib/worker.js');
const { advanceAutomations } = await import('../lib/automations.js');
const { isSenderProblem, isPolicyRefusal } = await import('../lib/mail.js');
test.after(() => { db.closeAllDbs(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

/** A pretend mail server that answers every recipient with one line. */
const smtp = (rcpt) => new Promise((res) => {
  const s = net.createServer((c) => {
    c.write('220 hi\r\n');
    c.on('data', (d) => {
      const t = String(d);
      c.write(/^(EHLO|HELO)/i.test(t) ? '250 ok\r\n' : /^RCPT/i.test(t) ? rcpt + '\r\n' : /^QUIT/i.test(t) ? '221 bye\r\n' : '250 ok\r\n');
    });
    c.on('error', () => {});
  });
  s.listen(0, '127.0.0.1', () => res(s));
});

async function send(port) {
  const n = Math.random().toString(36).slice(2, 8);
  const acc = Number(db.run("INSERT INTO accounts(name,type,host,port,secure,from_email,created_at) VALUES(?,'smtp','127.0.0.1',?,0,'me@acme.test',?)", n, port, db.now()).lastInsertRowid);
  const who = Number(db.run("INSERT INTO contacts(email,status,created_at) VALUES(?,'subscribed',?)", `${n}@example.test`, db.now()).lastInsertRowid);
  const camp = Number(db.run("INSERT INTO campaigns(name,account_id,subject,mode,html,status,created_at) VALUES(?,?,'Hi','html','<p>x</p>','sending',?)", n, acc, db.now()).lastInsertRowid);
  const id = Number(db.run("INSERT INTO messages(campaign_id,contact_id,account_id,status,send_at,token) VALUES(?,?,?,'queued',0,?)", camp, who, acc, 'ab' + Math.random().toString(16).slice(2)).lastInsertRowid);
  await deliver(db.get('SELECT * FROM messages WHERE id=?', id), db.get('SELECT * FROM accounts WHERE id=?', acc));
  return { m: db.get('SELECT * FROM messages WHERE id=?', id), c: db.get('SELECT * FROM contacts WHERE id=?', who), camp: db.get('SELECT * FROM campaigns WHERE id=?', camp) };
}

test('a relay refusal pauses the campaign and bounces nobody', async () => {
  const s = await smtp('554 5.7.1 Relay access denied');
  const r = await send(s.address().port); s.close();
  assert.deepEqual([r.m.status, r.c.status, r.camp.status], ['queued', 'subscribed', 'paused']);
  assert.equal(db.get('SELECT COUNT(*) n FROM suppressions').n, 0);
});

test('an unknown address still bounces; a spam-filter refusal does not', async () => {
  let s = await smtp('550 5.1.1 User unknown');
  let r = await send(s.address().port); s.close();
  assert.deepEqual([r.m.status, r.c.status], ['bounced', 'bounced']);
  s = await smtp('550 5.7.1 Message rejected as spam');
  r = await send(s.address().port); s.close();
  assert.deepEqual([r.m.status, r.c.status, r.camp.status], ['failed', 'subscribed', 'sending']);
  assert.ok(isPolicyRefusal({ response: '554 5.7.1 blocked' }) && !isSenderProblem({ response: '550 5.1.1 User unknown' }));
});

test('a server that cannot be reached keeps the email waiting', async () => {
  const s = await smtp('250 ok'); const port = s.address().port; s.close();
  const r = await send(port);
  assert.deepEqual([r.m.status, r.m.attempts], ['queued', 1]);
});

test('an unsubscribe link outlives the contact it was sent to', () => {
  const who = Number(db.run("INSERT INTO contacts(email,status,created_at) VALUES('gone@example.test','subscribed',1)").lastInsertRowid);
  db.run("INSERT INTO messages(contact_id,status,sent_at,token) VALUES(?,'sent',1,'feed01')", who);
  db.run('DELETE FROM messages WHERE contact_id=?', who);
  db.run('DELETE FROM contacts WHERE id=?', who);
  assert.equal(db.get("SELECT email FROM gone_tokens WHERE token='feed01'").email, 'gone@example.test');
});

test('a new client never inherits a folder left behind under its number', () => {
  const id = (db.listWorkspaces().reduce((m, w) => Math.max(m, w.id), 1)) + 1;
  const dir = db.workspaceDir(id);
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'left-over.txt'), 'x');
  assert.equal(db.createWorkspace('New', '#000000'), id);
  assert.ok(!fs.existsSync(path.join(dir, 'left-over.txt')));
});

const contact = (email) => Number(db.run("INSERT INTO contacts(email,status,created_at) VALUES(?,'subscribed',1)", email).lastInsertRowid);
const account = (name, limit) => Number(db.run("INSERT INTO accounts(name,type,daily_limit,from_email,created_at) VALUES(?,'sink',?,'me@acme.test',1)", name, limit).lastInsertRowid);

test('an account that has reached its limit does not hold back the others', () => {
  db.run("UPDATE messages SET status='skipped' WHERE status='queued'");
  const full = account('full', 1), free = account('free', 0), who = contact('cap@example.test');
  db.run("INSERT INTO messages(contact_id,account_id,status,sent_at,send_at,token) VALUES(?,?,'sent',?,0,'c0')", who, full, db.now());
  for (let i = 0; i < 400; i++) db.run("INSERT INTO messages(contact_id,account_id,status,send_at,token) VALUES(?,?,'queued',0,?)", who, full, 'cf' + i);
  db.run("INSERT INTO messages(contact_id,account_id,status,send_at,token) VALUES(?,?,'queued',0,'cfree')", who, free);
  assert.equal(nextReady().m.token, 'cfree');
  db.run("UPDATE messages SET status='skipped' WHERE status='queued'");
});

test('a paused automation with many people waiting does not stop the others', () => {
  const add = (active) => Number(db.run("INSERT INTO automations(name,active,steps,config,created_at) VALUES('a',?,?,'{}',1)", active, JSON.stringify([{ type: 'end' }])).lastInsertRowid);
  const paused = add(0), live = add(1);
  const enrol = (a, i) => db.run("INSERT INTO enrollments(automation_id,contact_id,step_index,status,next_run_at) VALUES(?,?,0,'active',0)", a, contact(`e${a}-${i}@example.test`));
  for (let i = 0; i < 250; i++) enrol(paused, i);
  enrol(live, 0);
  advanceAutomations();
  assert.equal(db.get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status='active'", live).n, 0);
});
