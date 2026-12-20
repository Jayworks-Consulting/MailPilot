// The email coach: subject line guidance, ideas, learning from this client's history, and advice before sending.
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-coach-'));
process.env.MAILPILOT_DATA = data;
const C = await import('../lib/coach.js');
const db = await import('../lib/db.js');
const has = (r, re) => r.checks.some((c) => re.test(c.text));
const level = (r, re) => r.checks.find((c) => re.test(c.text))?.level;

test('a clear subject of a good length, with a number and good preview text, scores as strong', () => {
  const r = C.scoreSubject('Your April receipts: 3 changes to know about', { preheader: 'What changed on your account, and the one thing you need to do before Friday.', body: 'Here are the 3 changes. Friday is the deadline.' });
  assert.ok(r.score >= 80, r.score); assert.equal(r.grade, 'strong');
  assert.ok(has(r, /good length/) && has(r, /specific number/) && has(r, /Good preview text/));
});

test('shouting, spam words and punctuation pull the score down and say why', () => {
  const r = C.scoreSubject('FREE!!! BUY NOW', { body: 'x' });
  assert.ok(r.score < 45 && r.grade === 'weak', r.score);
  assert.equal(level(r, /ALL CAPS/), 'warn'); assert.equal(level(r, /exclamation/), 'warn'); assert.ok(has(r, /spam filters watch for/));
  assert.ok(C.scoreSubject('RE: your order').checks.some((c) => /RE: or FW:/.test(c.text)));
});

test('a name tag with no fallback is flagged, because it shows blank when the name is missing', () => {
  const bare = C.scoreSubject('{{first_name}}, your receipt is ready');
  assert.equal(level(bare, /will show blank/), 'warn'); assert.match(bare.checks.find((c) => /will show blank/.test(c.text)).fix, /\{\{first_name\|there\}\}/);
  const fine = C.scoreSubject('{{first_name|there}}, your receipt is ready');
  assert.ok(!has(fine, /will show blank/) && has(fine, /with a fallback/));
  assert.ok(fine.score > bare.score);
  assert.equal(fine.stats.chars, 'Jane, your receipt is ready'.length);                  // measured as it will really look
});

test('the subject is checked against the email: numbers it promises must appear, urgency needs a real date', () => {
  assert.ok(has(C.scoreSubject('50% off everything', { body: 'Come and see what is new this season.' }), /says “50%”, but the email never does/));
  assert.ok(!has(C.scoreSubject('50% off everything', { body: 'Take 50% off any item.' }), /never does/));
  assert.ok(!has(C.scoreSubject('50% off everything', { body: '' }), /never does/));       // no body to compare with: say nothing
  assert.equal(level(C.scoreSubject('Last chance to save', { body: 'Hurry and order now.' }), /creates urgency/), 'tip');
  assert.ok(!has(C.scoreSubject('Last chance to save', { body: 'The offer ends on Friday at 5pm.' }), /creates urgency/));
});

test('length advice and the phone preview', () => {
  const long = 'A very long subject line that goes on and on about everything we have to say today';
  const r = C.scoreSubject(long);
  assert.equal(level(r, /Very long|Long/), 'warn'); assert.equal(r.preview.phoneCut, true); assert.ok(r.preview.phone.endsWith('…') && r.preview.phone.length <= 39);
  assert.equal(C.scoreSubject('Short and clear today').preview.phoneCut, false);
  assert.equal(C.scoreSubject('').grade, 'empty');
});

test('the preview text: missing, repeating the subject, and good', () => {
  assert.equal(C.coachPreheader('', 'Hello').level, 'tip');
  assert.equal(C.coachPreheader('Hello there everyone and welcome', 'Hello there everyone and welcome').level, 'warn');
  assert.equal(C.coachPreheader('A short detail that adds a clear reason to open this email today.', 'Hello').level, 'good');
  assert.equal(C.coachPreheader('x'.repeat(130), 'Hi').level, 'tip');
});

test('[brackets] left over from an idea are flagged', () => {
  const r = C.scoreSubject('[Number]% off [product], this week only');
  assert.equal(level(r, /brackets/), 'warn');
});

test('ideas fit the goal, carry the brand name, and the goal is guessed from the words', () => {
  assert.equal(C.detectGoal('50% off all shoes', ''), 'promotion'); assert.equal(C.detectGoal('Join us for our webinar', ''), 'event');
  assert.equal(C.detectGoal('We miss you', ''), 'reengage'); assert.equal(C.detectGoal('How did we do?', '{{survey_3}}'), 'survey'); assert.equal(C.detectGoal('Something new', ''), 'announcement');
  const n = C.ideasFor('newsletter', 'Chams Access');
  assert.equal(n.goal, 'newsletter'); assert.ok(n.ideas.some((i) => i.text.startsWith('Chams Access: what’s new')) && n.ideas.every((i) => i.text && i.why));
  assert.equal(C.ideasFor('nonsense').goal, 'announcement'); assert.ok(Object.keys(n.goals).length >= 7);
});

test('learning from past emails: a feature is reported only when the gap and the evidence are big enough', () => {
  const q = (n, rate) => Array.from({ length: n }, (_, i) => ({ subject: `Did you see what is new ${i}?`, sent: 100, opens: rate }));
  const p = (n, rate) => Array.from({ length: n }, (_, i) => ({ subject: `Here is what is new ${i}`, sent: 100, opens: rate }));
  const r = C.learn([...q(4, 30), ...p(4, 20)]);
  assert.equal(r.enough, true); const f = r.findings.find((x) => x.feature === 'question');
  assert.deepEqual([f.withRate, f.withoutRate, f.gap, f.withCount, f.withoutCount], [30, 20, 10, 4, 4]);
  assert.deepEqual(r.best.map((b) => b.rate), [30, 30, 30]);
  assert.equal(C.learn([...q(4, 22), ...p(4, 20)]).findings.length, 0);                    // a 2 point gap is noise
  assert.equal(C.learn([...q(2, 40), ...p(4, 20)]).findings.some((x) => x.feature === 'question'), false);   // only 2 emails with a question: too few
  const few = C.learn([...q(2, 30), ...p(2, 20)]); assert.equal(few.enough, false); assert.deepEqual(few.findings, []);
  assert.equal(C.learn([{ subject: 'Tiny send?', sent: 10, opens: 9 }, ...p(6, 20)]).emails, 6);            // small sends are ignored
});

// ---- this client's history and audience, seeded before the server starts
const T0 = Date.now(), HOUR = 3600e3, D = 24 * HOUR;
for (let i = 1; i <= 200; i++) db.run("INSERT INTO contacts(email,first_name,created_at) VALUES(?,?,?)", `p${i}@example.com`, 'P' + i, T0 - 200 * D);
let tk = 0;
const send = (campaign, contact, ageMs, variant = 'A', open = false) => {
  const id = Number(db.run("INSERT INTO messages(campaign_id,contact_id,status,token,variant,send_at,sent_at,created_at) VALUES(?,?,?,?,?,?,?,?)", campaign, contact, 'sent', 'tok' + (++tk), variant, T0 - ageMs, T0 - ageMs, T0 - ageMs).lastInsertRowid);
  if (open) db.run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)", id, campaign, contact, 'open', T0 - ageMs + 1000);
  return id;
};
const camp = (subject, rate, subjectB = '') => {
  const id = Number(db.run("INSERT INTO campaigns(name,subject,subject_b,status,audience,mode,html,created_at,sent_at) VALUES(?,?,?,?,?,?,?,?,?)", 'c' + subject.slice(0, 6), subject, subjectB, 'sent', '{"all":true}', 'html', '<p>x</p>', T0 - 100 * D, T0 - 100 * D).lastInsertRowid);
  for (let i = 1; i <= 40; i++) send(id, i, 150 * D, 'A', i <= rate);                      // sent long ago: outside the recent windows below
  return id;
};
for (let i = 0; i < 4; i++) camp(`Did you see what is new ${i}?`, 12);                          // 30% opened
for (let i = 0; i < 4; i++) camp(`Here is what is new ${i}`, 8);                                // 20% opened
const abId = Number(db.run("INSERT INTO campaigns(name,subject,subject_b,status,audience,mode,html,created_at,sent_at) VALUES('ab','Plain one','Why plain?','sent','{\"all\":true}','html','<p>x</p>',?,?)", T0 - 90 * D, T0 - 90 * D).lastInsertRowid);
for (let i = 1; i <= 20; i++) { send(abId, i, 90 * D, 'A', i <= 4); send(abId, i + 20, 90 * D, 'B', i <= 12); }
for (let c = 1; c <= 50; c++) send(null, c, HOUR);                                              // contacts 1-50 were emailed an hour ago
for (let c = 51; c <= 70; c++) for (let k = 0; k < 5; k++) send(null, c, (20 + k) * D);        // contacts 51-70 got 5 emails recently and never opened one

test('past subject lines are read back with their results, and an A/B test counts as two subject lines', () => {
  const rows = C.subjectHistory();
  assert.equal(rows.length, 8 + 2);
  assert.deepEqual(rows.filter((r) => /Plain one|Why plain/.test(r.subject)).map((r) => [r.subject, r.sent, r.opens]).sort(), [['Plain one', 20, 4], ['Why plain?', 20, 12]]);
  const ins = C.clientInsights();
  assert.equal(ins.emails, 8); assert.equal(ins.findings[0].feature, 'question'); assert.equal(ins.findings[0].gap, 10); assert.match(ins.note, /approximate/);
});

test('before sending: recently emailed, cold, ignoring and no A/B test are each noticed, with the numbers', () => {
  const all = db.all('SELECT id FROM contacts ORDER BY id');
  const tips = Object.fromEntries(C.sendCoach(all, { hasAb: false }).map((t) => [t.id, t]));
  assert.match(tips.recent.text, /50 of these 200 people \(25%\)/); assert.equal(tips.recent.level, 'warn');
  assert.match(tips.cold.text, /^\d+% of this audience/); assert.equal(tips.cold.level, 'warn');
  assert.match(tips.ignoring.text, /20 people \(10%\)/); assert.ok(tips.ab);
  assert.equal(C.sendCoach(all, { hasAb: true }).some((t) => t.id === 'ab'), false);
  const engaged = db.all('SELECT id FROM contacts WHERE id BETWEEN 100 AND 120');
  assert.ok(C.sendCoach(engaged, {}).every((t) => t.id === 'cold'));                              // nobody here was emailed lately: only the cold-list note applies
  assert.deepEqual(C.sendCoach([], {}), []);
});
db.closeAllDbs();

// ---- the screens' endpoints
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
});
const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: admin }, body: body === undefined ? undefined : JSON.stringify(body) });

test('the subject coach answers with a score, tips, a phone preview and ideas that fit the email', async () => {
  await api('PUT', '/api/brand', { name: 'Chams Access', color: '#0f766e', logo_url: '', website: '', sender: 'Team' });
  const r = await (await api('POST', '/api/coach/subject', { subject: '50% off all shoes', preheader: '', mode: 'html', html: '<p>Our biggest sale of the year.</p>' })).json();
  assert.equal(r.goal, 'promotion'); assert.ok(r.ideas.length >= 5 && r.score > 0 && r.preview.phone);
  assert.ok(r.checks.some((c) => /says “50%”/.test(c.text)));                                       // the email never mentions 50%
  const n = await (await api('POST', '/api/coach/subject', { subject: 'Monthly roundup', goal: 'newsletter', mode: 'text', text: 'hi' })).json();
  assert.equal(n.goal, 'newsletter'); assert.ok(n.ideas.some((i) => i.text.startsWith('Chams Access:')));        // the brand name is filled in
  assert.equal((await api('POST', '/api/coach/subject', {})).status, 200);                         // an empty request is answered, not a crash
});

test('history and the audience advice are available from the server', async () => {
  const h = await (await api('GET', '/api/coach/history')).json();
  assert.equal(h.emails, 8); assert.ok(h.findings.length >= 1);
  const c = await (await api('POST', '/api/campaigns', { name: 'Coach me', subject: 'x', mode: 'html', html: '<p>x</p>', audience: { all: true } })).json();
  const t = await (await api('GET', `/api/campaigns/${c.id}/coach`)).json();
  assert.ok(t.tips.some((x) => x.id === 'recent') && t.tips.some((x) => x.id === 'ignoring'));
  assert.equal((await api('GET', '/api/campaigns/999/coach')).status, 400);
});

test('the send check also warns about [brackets] left in a subject', async () => {
  const r = await (await api('POST', '/api/preview', { mode: 'html', subject: '[Number] ways to save', html: '<p>Hello</p>', preheader: '' })).json();
  assert.ok(r.warnings.some((w) => /brackets/.test(w.msg)));
});
