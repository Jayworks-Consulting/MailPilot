// Texts and survey answers in a person's activity, their data download and erasing them. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MAILPILOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-history-'));
const db = await import('../lib/db.js');
const { historyItems, textsOf, surveysOf } = await import('../lib/history.js');
const { eraseContact } = await import('../lib/privacy.js');
test.after(() => { db.closeAllDbs(); try { fs.rmSync(process.env.MAILPILOT_DATA, { recursive: true, force: true }); } catch { /* still in use */ } });

const add = (sql, ...p) => Number(db.run(sql, ...p).lastInsertRowid);
const ada = add("INSERT INTO contacts(email,phone,created_at) VALUES('ada@x.test','+2348012340001',1)");
const bob = add("INSERT INTO contacts(email,phone,created_at) VALUES('bob@x.test','',1)");
const camp = add("INSERT INTO text_campaigns(name,created_at) VALUES('Friday sale',1)");
const sms = "INSERT INTO text_messages(campaign_id,contact_id,phone,channel,body,status,send_at,sent_at,created_at) VALUES(?,?,?,?,?,?,1,?,1)";
add(sms, camp, ada, '+2348012340001', 'sms', 'Sale!', 'delivered', 100);
add(sms, null, null, '+2348012340001', 'whatsapp', 'Your code is 1', 'sent', 200);   // a one-off: only the number
add(sms, null, null, '+2348099999999', 'sms', 'Someone else', 'sent', 300);
const survey = add("INSERT INTO surveys(name,question,created_at) VALUES('After your visit','How was it?',1)");
const q = add("INSERT INTO survey_questions(survey_id,type,text) VALUES(?,'long','What should we change?')", survey);
const resp = add('INSERT INTO survey_responses(survey_id,contact_id,score,created_at,updated_at) VALUES(?,?,0,400,400)', survey, ada);
add("INSERT INTO survey_answers(response_id,question_id,text) VALUES(?,?,'Open earlier')", resp, q);
db.run("INSERT INTO phone_suppressions(phone,channel,reason,created_at) VALUES('+2348012340001','sms','stop',500)");
const person = () => db.get('SELECT * FROM contacts WHERE id=?', ada);

test('activity shows their texts, survey answers and STOP, and nobody else’s', () => {
  const text = historyItems(person()).map((i) => i.text).join('\n');
  assert.match(text, /Received text “Friday sale”/);
  assert.match(text, /Sent a WhatsApp message/);
  assert.match(text, /Answered the survey “After your visit”\. How was it\?: 0 · What should we change\?: Open earlier/);
  assert.match(text, /Replied STOP to texts/);
  assert.equal(textsOf(person()).length, 2);
  assert.equal(textsOf(db.get('SELECT * FROM contacts WHERE id=?', bob)).length, 0, 'no number, no one-off texts');
  assert.equal(surveysOf(person()).length, 1);
});
test('erasing someone removes their one-off texts too', () => {
  eraseContact(ada);
  assert.deepEqual(db.all('SELECT body FROM text_messages').map((r) => r.body), ['Someone else']);
});
