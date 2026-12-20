// Surveys: CSAT, NPS, feedback forms, branded pages. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-surveys-'));
process.env.MAILPILOT_DATA = data;
const S = await import('../lib/surveys.js');
const { buildEmail } = await import('../lib/render.js');
const db = await import('../lib/db.js');

const params = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) for (const x of [].concat(v)) p.append(k, x); return p; };

test('NPS: promoters, passives and detractors give a score from -100 to +100', () => {
  const r = S.summarise('nps', [10, 9, 9, 8, 7, 6, 3, 0]);
  assert.deepEqual([r.promoters, r.passives, r.detractors, r.nps, r.count], [3, 2, 3, 0, 8]);
  assert.equal(S.summarise('nps', [10, 10, 9]).nps, 100);
  assert.equal(S.summarise('nps', [0, 5, 6]).nps, -100);
  assert.equal(S.summarise('nps', []).nps, null);                                   // no answers: no score, never a made-up zero
});

test('CSAT: the average and the share who were satisfied (4 or 5)', () => {
  const r = S.summarise('csat', [5, 5, 4, 3, 1]);
  assert.equal(r.average, 3.6); assert.equal(r.csat, 60); assert.equal(S.summarise('csat', []).csat, null);
});

test('every question type is summarised from its answers', () => {
  const q = (type, extra = {}) => ({ id: 1, type, text: 'Q', required: false, options: ['A', 'B', 'C'], ...extra });
  assert.equal(S.summariseQuestion(q('rating5'), [{ num: 5 }, { num: 3 }]).average, 4);
  assert.deepEqual(S.summariseQuestion(q('yesno'), [{ num: 1 }, { num: 1 }, { num: 0 }]).counts, [{ label: 'Yes', count: 2 }, { label: 'No', count: 1 }]);
  assert.deepEqual(S.summariseQuestion(q('choice'), [{ num: 0 }, { num: 2 }, { num: 2 }]).counts.map((c) => c.count), [1, 0, 2]);
  assert.deepEqual(S.summariseQuestion(q('multi'), [{ text: '[0,1]' }, { text: '[1]' }]).counts.map((c) => c.count), [1, 2, 0]);
  assert.equal(S.summariseQuestion(q('rating10'), []).average, null);
});

test('a survey needs a name, a first question (unless it is a form) and sensible questions', () => {
  assert.throws(() => S.cleanSurvey({ kind: 'csat', question: 'x' }), /name/);
  assert.throws(() => S.cleanSurvey({ kind: 'csat', name: 'x' }), /first question/);
  assert.throws(() => S.cleanSurvey({ kind: 'weird', name: 'x', question: 'y' }), /type/);
  assert.throws(() => S.cleanSurvey({ kind: 'choice', name: 'x', question: 'y', choices: ['Only one'] }), /two answers/);
  assert.throws(() => S.cleanSurvey({ kind: 'form', name: 'x' }), /at least one question/);
  assert.throws(() => S.cleanSurvey({ kind: 'form', name: 'x', questions: [{ type: 'choice', text: 'Pick', options: ['A'] }] }), /two answers/);
  assert.throws(() => S.cleanSurvey({ kind: 'form', name: 'x', questions: [{ type: 'nonsense', text: 'Pick' }] }), /type/);
  assert.throws(() => S.cleanSurvey({ kind: 'form', name: 'x', questions: [{ type: 'short', text: ' ' }] }), /wording/);
  const f = S.cleanSurvey({ kind: 'form', name: 'x', question: 'ignored', questions: [{ type: 'short', text: 'Why?', required: 1 }] });
  assert.equal(f.question, ''); assert.equal(f.questions[0].required, true);
});

test('the look: only real colours are kept, and text is black or white whichever reads better', () => {
  const t = S.cleanTheme({ accent: '#0F766E', bg: 'red', font: 'comic', logo: false, submit_text: '  ' });
  assert.deepEqual(t, { accent: '#0f766e', bg: '', font: 'system', logo: false, submit_text: 'Send my answer' });
  assert.equal(S.readableOn('#ffffff'), '#111827'); assert.equal(S.readableOn('#000000'), '#ffffff'); assert.equal(S.readableOn('#2563eb'), '#ffffff');
});

// ---- two surveys, made in this process before the server starts
const nps = S.createSurvey({ ...S.TEMPLATES.find((t) => t.key === 'nps') });             // survey 1, its follow-up is question 1
const form = S.createSurvey({ ...S.TEMPLATES.find((t) => t.key === 'feedback') });       // survey 2, questions 2 to 6: rating, multi, choice, yes/no, long
db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('ann@example.com','Ann',1),('bob@example.com','Bob',1),('cy@example.com','Cy',1),('dee@example.com','Dee',1),('eli@example.com','Eli',1)");
const tok = (n) => 'a'.repeat(23) + n;
for (const n of [1, 2, 3, 4, 5]) db.run("INSERT INTO messages(contact_id,status,token,send_at,sent_at,created_at) VALUES(?,'sent',?,1,1,1)", n, tok(n));

test('what a person sends is checked: required answers, options in range, text trimmed', () => {
  const s = S.getSurvey(form);
  assert.equal(s.questions.length, 5); assert.deepEqual(s.questions.map((q) => q.id), [2, 3, 4, 5, 6]);
  const none = S.validateSubmission(s, params({}));
  assert.equal(none.errors.length, 2); assert.match(none.errors.join(' '), /Overall, how would you rate us/); assert.match(none.errors.join(' '), /buy from us again/);
  const odd = S.validateSubmission(s, params({ q2: '9', q5: '1', q3: ['0', '7', '1', '1'], q4: '99' }));
  assert.ok(odd.errors.some((e) => /not one of the answers/.test(e)));                           // 9 is not on a 1-5 scale; 99 is not an option
  const ok = S.validateSubmission(s, params({ q2: '4', q3: ['1', '0', '1', '9'], q4: '2', q5: '0', q6: '  Great service  ' }));
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(ok.answers.find((a) => a.question_id === 3), { question_id: 3, num: null, text: '[0,1]' });   // duplicates and unknown options are dropped
  assert.equal(ok.answers.find((a) => a.question_id === 6).text, 'Great service');
  assert.equal(ok.value, null);                                                                  // a form has no first question
  const first = S.validateSubmission(S.getSurvey(nps), params({ value: '' }), 'first');
  assert.match(first.errors[0], /first question/);                                               // nothing chosen is never a 0
  assert.equal(S.validateSubmission(S.getSurvey(nps), params({ value: '0' }), 'first').value, 0);
});

test('{{survey_1}} becomes this reader\'s own answer buttons in the brand colour, only once the survey is open, and is never tracked or rewritten', () => {
  const tpl = { mode: 'html', subject: 'Hi', html: '<p>Hello {{first_name}}</p>{{survey_1}}', text: '' };
  const ctx = { baseUrl: 'https://mail.example.com', token: tok(1), trackClicks: true, trackOpens: true, utm: { source: 'newsletter', medium: 'email', campaign: 'x' } };
  const contact = { email: 'ann@example.com', first_name: 'Ann' };
  assert.ok(!buildEmail(tpl, contact, ctx).html.includes('/s/'), 'a draft survey puts no dead buttons in an email');
  S.setSurveyStatus(nps, 'open');
  const out = buildEmail(tpl, contact, ctx);
  for (let v = 0; v <= 10; v++) assert.ok(out.html.includes(`href="https://mail.example.com/s/${tok(1)}/1/${v}"`), 'button ' + v);
  assert.ok(!/\/t\/c\/[^"]*"/.test(out.html.match(/href="[^"]*\/s\/[^"]*"/g).join('')), 'survey links are not click-tracked');
  assert.ok(!/\/s\/[^"]*utm_/.test(out.html), 'survey links get no campaign tags');
  assert.ok(out.text.includes(`10 (https://mail.example.com/s/${tok(1)}/1/10)`));
  assert.ok(out.text.includes('/1/0)' + String.fromCharCode(13, 10) + '1 ('), 'the plain-text version lists one answer per line');
  S.updateSurvey(nps, { theme: { accent: '#ff0000' } });
  assert.match(buildEmail(tpl, contact, ctx).html, /background:#ff0000;color:#ffffff/);          // the buttons follow the survey's colour
  S.updateSurvey(nps, { theme: { accent: '' } });
  assert.match(buildEmail(tpl, contact, ctx).html, /background:#2563eb/);                        // and fall back to the brand colour
  const prev = buildEmail(tpl, { email: 'x@example.com' }, { baseUrl: 'https://mail.example.com', preview: true });
  assert.ok(prev.html.includes('href="#"') && !prev.html.includes('/s/'), 'a preview never carries a real token');
  S.setSurveyStatus(nps, 'draft');
  // a form is one button, not a row of answers
  S.setSurveyStatus(form, 'open');
  const f = buildEmail({ mode: 'html', subject: 'Hi', html: '{{survey_2}}', text: '' }, contact, ctx);
  assert.ok(f.html.includes(`href="https://mail.example.com/s/${tok(1)}/2"`) && /Take the survey/.test(f.html) && !/\/s\/[^"]*\/2\/\d/.test(f.html));
  S.setSurveyStatus(form, 'draft');
});
db.closeAllDbs();

// ---- a real server
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_OPERATOR_PASSWORD: 'operator-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
});

const login = async (password) => {
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  return (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};
const api = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
const page = (method, url, f) => fetch(base + url, { method, redirect: 'manual', headers: f ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}, body: f ? params(f) : undefined });
let admin, op;

test('all four templates are offered, with the question types and the client\'s brand', async () => {
  admin = await login('admin-password-for-tests'); op = await login('operator-password-for-tests');
  const t = await (await api(admin, 'GET', '/api/surveys/templates')).json();
  assert.deepEqual(t.templates.map((x) => x.key), ['csat', 'nps', 'feedback', 'event']);
  assert.ok(t.types.multi.options && t.types.long.label && !t.types.yesno.options);
  assert.ok(/^#[0-9a-f]{6}$/i.test(t.brand.color));
});

test('a new survey is a draft nobody can answer yet, and operators may make them', async () => {
  const made = await (await api(op, 'POST', '/api/surveys', { template: 'csat' })).json();
  assert.ok(made.id > 2);
  assert.match(await (await page('GET', `/s/${tok(1)}/${made.id}`)).text(), /not open yet/);
  assert.equal((await (await api(admin, 'GET', `/api/surveys/${made.id}/results`)).json()).count, 0);
  assert.equal((await api(admin, 'POST', `/api/surveys/${made.id}/status`, { status: 'open' })).status, 200);
});

test('opening an email button records nothing; pressing "Send my answer" does, then the follow-up question is asked', async () => {
  assert.equal((await api(admin, 'POST', '/api/surveys/1/status', { status: 'open' })).status, 200);
  const view = await page('GET', `/s/${tok(1)}/1/9`);
  assert.equal(view.status, 200); const html = await view.text();
  assert.match(html, /Send my answer/); assert.match(html, /Your answer: <b>9<\/b>/);
  assert.equal((await (await api(admin, 'GET', '/api/surveys/1/results')).json()).count, 0);      // a scanner "clicked": still nothing
  const sent = await page('POST', `/s/${tok(1)}/1/9`, {});
  assert.equal(sent.status, 303); assert.match(sent.headers.get('location'), /\/more$/);          // there is a follow-up question
  assert.equal((await (await api(admin, 'GET', '/api/surveys/1/results')).json()).count, 1);
  const more = await (await page('GET', `/s/${tok(1)}/1/more`)).text();
  assert.match(more, /What is the main reason for your score/); assert.match(more, /name="q1"/);
});

test('NPS is worked out from real answers, one response per person, and a new answer replaces the old one', async () => {
  await page('POST', `/s/${tok(2)}/1/3`, {});                                                      // Bob: detractor
  await page('POST', `/s/${tok(3)}/1/8`, {});                                                      // Cy: passive
  await page('POST', `/s/${tok(1)}/1/10`, {});                                                     // Ann changes 9 to 10
  const r = await (await api(admin, 'GET', '/api/surveys/1/results')).json();
  assert.equal(r.count, 3);
  assert.deepEqual([r.promoters, r.passives, r.detractors, r.nps], [1, 1, 1, 0]);
  assert.equal(r.response_rate, null);                                                             // nothing was sent through a campaign: no rate is invented
});

test('follow-up answers are saved against the person, shown to the admin, and escaped in a spreadsheet', async () => {
  const empty = await page('POST', `/s/${tok(2)}/1/more`, { q1: '' });
  assert.equal(empty.status, 200);                                                                 // the reason is optional: an empty box is fine
  const c = await page('POST', `/s/${tok(2)}/1/more`, { q1: '=HYPERLINK("http://evil") <b>late</b>' });
  assert.equal(c.status, 200); assert.match(await c.text(), /Thank you/);
  const r = await (await api(admin, 'GET', '/api/surveys/1/results')).json();
  const mine = r.questions[0].texts.find((x) => x.email === 'bob@example.com');
  assert.equal(mine.score, 3); assert.match(mine.text, /late/);
  assert.equal(r.completed, 1);                                                                    // only Bob finished the follow-up; the others gave a score
  const csv = await (await api(admin, 'GET', '/api/surveys/1/export')).text();
  assert.match(csv, /^"Answered","Email","Name","How likely are you to recommend us to a friend or colleague\?","What is the main reason for your score\?"/);
  assert.ok(csv.includes(`"'=HYPERLINK`), 'a spreadsheet must not run an answer as a formula');
});

test('anyone can answer from a shared link; wrong tokens and answers are refused', async () => {
  assert.equal((await page('POST', '/s/anon/1', { value: '10', q1: 'Great' })).status, 200);
  const none = await page('POST', '/s/anon/1', {});
  assert.equal(none.status, 400); assert.match(await none.text(), /choose an answer to the first question/);
  assert.equal((await page('POST', '/s/anon/1', { value: '11' })).status, 400);
  assert.equal((await page('GET', `/s/${'b'.repeat(24)}/1/5`)).status, 404);                       // a token nobody owns
  assert.equal((await page('GET', `/s/${tok(1)}/999/5`)).status, 404);                              // no such survey
  const r = await (await api(admin, 'GET', '/api/surveys/1/results')).json();
  assert.equal(r.count, 4); assert.equal(r.anonymous, 1);
});

test('results can be filtered to the people who gave a score in one group, or to recent days', async () => {
  const get = async (q) => (await api(admin, 'GET', '/api/surveys/1/results' + q)).json();
  const pro = await get('?group=promoters');
  assert.equal(pro.count, 2); assert.equal(pro.total, 4); assert.equal(pro.filtered, true);       // Ann (10) and the anonymous 10
  assert.equal((await get('?group=detractors')).count, 1);
  assert.equal((await get('?days=7')).count, 4);
  assert.equal((await get('?group=nonsense')).count, 4);                                           // an unknown group is ignored, not an error
  assert.deepEqual((await get('')).groups, ['promoters', 'passives', 'detractors']);
});

test('a feedback form shows every question, keeps what was typed when something is missing, and saves each answer', async () => {
  assert.equal((await api(admin, 'POST', '/api/surveys/2/status', { status: 'open' })).status, 200);
  const view = await (await page('GET', `/s/${tok(4)}/2`)).text();
  for (const t of ['Overall, how would you rate us?', 'What did you like most?', 'How did you hear about us?', 'Would you buy from us again?', 'Is there anything we could do better?']) assert.ok(view.includes(t), t);
  assert.match(view, /type="checkbox"/); assert.match(view, /<textarea/); assert.match(view, /We would love your honest opinion/);
  const miss = await page('POST', `/s/${tok(4)}/2`, { q2: '5', q6: 'Keep going' });                 // the "buy again" question is required
  assert.equal(miss.status, 400);
  const mhtml = await miss.text();
  assert.match(mhtml, /Please answer “Would you buy from us again\?”/); assert.match(mhtml, /Keep going/);   // what they typed is still there
  assert.match(mhtml, /name="q2" value="5" checked/);
  const ok = await page('POST', `/s/${tok(4)}/2`, { q2: '5', q3: ['0', '2'], q4: '1', q5: '1', q6: 'Keep going' });
  assert.equal(ok.status, 200); assert.match(await ok.text(), /Thank you for your time/);
  await page('POST', `/s/${tok(5)}/2`, { q2: '3', q3: '0', q4: '0', q5: '0' });
  await page('POST', '/s/anon/2', { q2: '4', q5: '1' });
  const r = await (await api(admin, 'GET', '/api/surveys/2/results')).json();
  assert.equal(r.count, 3); assert.equal(r.completed, 3); assert.equal(r.nps, undefined);
  const by = Object.fromEntries(r.questions.map((q) => [q.type, q]));
  assert.equal(by.rating5.average, 4); assert.deepEqual(by.multi.counts.map((c) => c.count), [2, 0, 1, 0, 0]);
  assert.deepEqual(by.yesno.counts, [{ label: 'Yes', count: 2 }, { label: 'No', count: 1 }]);
  assert.equal(by.long.texts[0].text, 'Keep going'); assert.equal(by.long.texts[0].email, 'dee@example.com');
  const csv = await (await api(admin, 'GET', '/api/surveys/2/export')).text();
  assert.match(csv.split('\r\n')[0], /"Overall, how would you rate us\?","What did you like most\?"/);
  assert.ok(csv.includes('"Quality; Speed"'));                                          // several picks in one cell
});

test('the page wears the client\'s brand, and the survey\'s own colour wins when it has one', async () => {
  const before = await (await page('GET', '/s/anon/2')).text();
  assert.match(before, /--a:#2563eb/); assert.ok(!before.includes('<img'));                        // no brand yet: the default blue, no logo
  assert.equal((await api(admin, 'PUT', '/api/brand', { name: 'Chams Access', color: '#0f766e', logo_url: 'https://example.com/logo.png', website: '', sender: 'Team' })).status, 200);
  const branded = await (await page('GET', '/s/anon/2')).text();
  assert.match(branded, /--a:#0f766e/); assert.match(branded, /<img src="https:\/\/example.com\/logo.png" alt="Chams Access">/);
  assert.match(branded, /--i:#ffffff/);                                                            // white text on the dark teal
  const own = await api(admin, 'PUT', '/api/surveys/2', { theme: { accent: '#fde047', bg: '#111827', font: 'serif', logo: false, submit_text: 'Send feedback' } });
  assert.equal(own.status, 200);
  const custom = await (await page('GET', '/s/anon/2')).text();
  assert.match(custom, /--a:#fde047/); assert.match(custom, /--i:#111827/);                        // dark text on bright yellow
  assert.match(custom, /background:#111827/); assert.match(custom, /Georgia/); assert.ok(!custom.includes('<img')); assert.match(custom, />Send feedback</);
  const inj = await api(admin, 'PUT', '/api/surveys/2', { theme: { accent: 'red;}</style><script>alert(1)</script>', bg: 'url(x)' } });
  assert.equal(inj.status, 200);
  const safe = await (await page('GET', '/s/anon/2')).text();
  assert.ok(!safe.includes('<script>alert') && !safe.includes('url(x)'));                          // a hand-made colour can never inject anything
});

test('the live preview is drawn from what is on screen and saved nowhere', async () => {
  const body = { id: 2, survey: { name: 'Draft', kind: 'form', intro: 'Hello there', thanks: 'Thanks', theme: { accent: '#7c3aed' }, questions: [{ type: 'short', text: 'Your favourite colour?', required: true }, { type: 'multi', text: 'Pick some', options: ['A', 'B'] }] } };
  const r = await (await api(admin, 'POST', '/api/surveys/preview', body)).json();
  assert.match(r.page, /Your favourite colour\?/); assert.match(r.page, /--a:#7c3aed/); assert.match(r.page, /Hello there/); assert.match(r.email, /href="#"/);
  const bad = await api(admin, 'POST', '/api/surveys/preview', { survey: { name: 'x', kind: 'form', questions: [{ type: 'choice', text: 'One option', options: ['A'] }] } });
  assert.equal(bad.status, 400);                                                                   // half-written questions explain themselves instead of drawing garbage
  assert.equal((await (await api(admin, 'GET', '/api/surveys/2')).json()).name, 'Customer feedback form');   // the saved survey is untouched
});

test('editing keeps answers safe: rewording is fine, but a question with answers cannot change type, and removing one removes its answers', async () => {
  const s = await (await api(admin, 'GET', '/api/surveys/2')).json();
  const qs = s.questions.map((q) => ({ id: q.id, type: q.type, text: q.text, required: q.required, options: q.options, low_label: q.low_label, high_label: q.high_label }));
  const reword = qs.map((q) => (q.type === 'long' ? { ...q, text: 'Anything else we should know?' } : q));
  assert.equal((await api(admin, 'PUT', '/api/surveys/2', { questions: reword })).status, 200);
  const retype = qs.map((q) => (q.type === 'long' ? { ...q, type: 'short' } : q));
  const refused = await api(admin, 'PUT', '/api/surveys/2', { questions: retype });
  assert.equal(refused.status, 400); assert.match((await refused.json()).error, /already has answers, so its type cannot change/);
  const fewer = qs.map((q) => (q.type === 'multi' ? { ...q, options: ['Only', 'Two'] } : q));
  assert.equal((await api(admin, 'PUT', '/api/surveys/2', { questions: fewer })).status, 400);       // number of options is fixed once answered
  const added = [...qs, { type: 'rating10', text: 'How likely are you to return?', required: false }];
  assert.equal((await api(admin, 'PUT', '/api/surveys/2', { questions: added })).status, 200);
  assert.equal((await (await api(admin, 'GET', '/api/surveys/2')).json()).questions.length, 6);
  const dropped = qs.filter((q) => q.type !== 'long');
  assert.equal((await api(admin, 'PUT', '/api/surveys/2', { questions: dropped })).status, 200);
  const r = await (await api(admin, 'GET', '/api/surveys/2/results')).json();
  assert.equal(r.questions.length, 4); assert.ok(!r.questions.some((q) => q.type === 'long'));
  assert.equal((await api(admin, 'PUT', '/api/surveys/2', { kind: 'csat', question: 'x' })).status, 400);   // the type of a survey with answers is fixed
});

test('who answered what becomes a segment', async () => {
  const q = (rule) => api(admin, 'POST', '/api/segments/preview', { match: 'all', rules: [rule] }).then((r) => r.json());
  assert.equal((await q({ type: 'survey_min', id: 1, n: 9 })).count, 1);                           // Ann (10)
  assert.equal((await q({ type: 'survey_max', id: 1, n: 6 })).count, 1);                           // Bob (3)
  assert.equal((await q({ type: 'survey_answered', id: 1 })).count, 3);
  assert.equal((await q({ type: 'survey_not_answered', id: 1 })).count, 2);                        // Dee and Eli have not answered yet
  assert.equal((await q({ type: 'survey_answered', id: 2 })).count, 2);                            // Dee and Eli answered the form
});

test('an answer can start an automation, only when it matches the score range', async () => {
  const cfg = { triggers: [{ type: 'survey_answered', survey_id: 1, min_score: 9 }], goals: [] };
  const made = await (await api(admin, 'POST', '/api/automations', { name: 'Thank promoters', config: cfg, steps: [{ type: 'tag', add: ['promoter'] }] })).json();
  assert.equal((await api(admin, 'PUT', '/api/automations/' + made.id, { name: 'Thank promoters', active: true, config: cfg, steps: [{ type: 'tag', add: ['promoter'] }] })).status, 200);
  await page('POST', `/s/${tok(4)}/1/3`, {});                                                      // Dee: unhappy, must not start it
  assert.equal((await (await api(admin, 'GET', `/api/automations/${made.id}/stats`)).json()).enrolled, 0);
  await page('POST', `/s/${tok(5)}/1/10`, {});                                                     // Eli: promoter
  assert.equal((await (await api(admin, 'GET', `/api/automations/${made.id}/stats`)).json()).enrolled, 1);
});

test('an email that contains a survey which is not open cannot be sent', async () => {
  await api(admin, 'POST', '/api/surveys/1/status', { status: 'draft' });
  const camp = await (await api(admin, 'POST', '/api/campaigns', { name: 'With survey', subject: 'Hi', mode: 'html', html: '<p>Hi</p>{{survey_1}}', audience: { all: true } })).json();
  const sent = await api(admin, 'POST', `/api/campaigns/${camp.id}/send`, {});
  assert.equal(sent.status, 400); assert.match((await sent.json()).error, /survey that is not open/);
  await api(admin, 'POST', '/api/surveys/1/status', { status: 'open' });
});

test('closing stops answers, and deleting removes the survey with its questions and answers; the activity log records both', async () => {
  await api(admin, 'POST', '/api/surveys/1/status', { status: 'closed' });
  assert.match(await (await page('GET', `/s/${tok(1)}/1`)).text(), /closed/);
  assert.equal((await api(admin, 'DELETE', '/api/surveys/1')).status, 200);
  assert.equal((await api(admin, 'GET', '/api/surveys/1/results')).status, 400);
  const log = (await (await api(admin, 'GET', '/api/activity')).json()).rows.map((r) => r.action);
  assert.ok(log.includes('Created a survey') && log.includes('Deleted a survey and its answers'));
});
