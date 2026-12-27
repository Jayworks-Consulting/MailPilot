// Surveys: CSAT, NPS, pick-one, and longer questionnaires.
//
// A survey has a FIRST question that can be answered with one click from an email, and any number of FOLLOW-UP questions:
//   CSAT   "How satisfied were you?"             1 to 5   -> average, and % satisfied (4 or 5)
//   NPS    "How likely are you to recommend us?"  0 to 10  -> promoters (9-10), passives (7-8), detractors (0-6)
//   choice a pick-one first question               -> how many picked each
//   form   no first question: just a list of questions (a feedback form)
// Follow-ups can be: rating 1-5, rating 0-10, pick one, pick several, yes/no, short text, long text; each can be required.
// The first question's answer is also kept in survey_responses.score, because segments, automations and the NPS/CSAT
// numbers are built on it. Every other answer lives in survey_answers.
//
// Put {{survey_12}} in an email: readers get their own answer buttons (or a "Take the survey" button for a form). A button
// is a link carrying the reader's private email token, so we know who answered. A link opened by a mail scanner records
// nothing: an answer counts only after the person presses "Send my answer" on the page.
// Answers live in the client's own database; no query ever spans two clients.
import { all, get, run, tx, now, currentWs, getSetting } from './db.js';

const DAY = 86400000;
export const MAX_TEXT = { short: 300, long: 2000 };

export const KINDS = {
  csat: { label: 'Customer satisfaction (CSAT)', min: 1, max: 5 },
  nps: { label: 'Net Promoter Score (NPS)', min: 0, max: 10 },
  choice: { label: 'Pick one answer', min: 0, max: 7 },
  form: { label: 'Feedback form (several questions)' },
};

export const QTYPES = {
  rating5: { label: 'Rating, 1 to 5', min: 1, max: 5 },
  rating10: { label: 'Rating, 0 to 10', min: 0, max: 10 },
  choice: { label: 'Pick one', options: true },
  multi: { label: 'Pick several', options: true },
  yesno: { label: 'Yes or no' },
  short: { label: 'Short answer' },
  long: { label: 'Long answer' },
};

const REASON = { type: 'long', text: 'What is the main reason for your score?', required: false, options: [], low_label: '', high_label: '' };
// Ready-made starting points. Plain wording on purpose: the questions are the thing a client will want to edit.
export const TEMPLATES = [
  { key: 'csat', name: 'Customer satisfaction (CSAT)', kind: 'csat', about: 'Right after a purchase, a delivery or a support chat. Average score and the share of happy customers.',
    question: 'How satisfied were you with your experience?', low_label: 'Very unhappy', high_label: 'Very happy', choices: [], questions: [REASON], thanks: 'Thank you! Your feedback helps us improve.' },
  { key: 'nps', name: 'Net Promoter Score (NPS)', kind: 'nps', about: 'Every few months, to the whole customer list. Shows how many would recommend you, and how that changes.',
    question: 'How likely are you to recommend us to a friend or colleague?', low_label: 'Not at all likely', high_label: 'Extremely likely', choices: [], questions: [REASON], thanks: 'Thank you! We read every reply.' },
  { key: 'feedback', name: 'Customer feedback form', kind: 'form', about: 'A short questionnaire: overall rating, what they liked, how they found you, and anything else.',
    question: '', choices: [], thanks: 'Thank you for your time. We read every reply.', intro: 'We would love your honest opinion. It takes about two minutes.',
    questions: [
      { type: 'rating5', text: 'Overall, how would you rate us?', required: true, options: [], low_label: 'Poor', high_label: 'Excellent' },
      { type: 'multi', text: 'What did you like most?', required: false, options: ['Quality', 'Price', 'Speed', 'Customer service', 'Ease of use'], low_label: '', high_label: '' },
      { type: 'choice', text: 'How did you hear about us?', required: false, options: ['A friend or colleague', 'Search engine', 'Social media', 'An email', 'Other'], low_label: '', high_label: '' },
      { type: 'yesno', text: 'Would you buy from us again?', required: true, options: [], low_label: '', high_label: '' },
      { type: 'long', text: 'Is there anything we could do better?', required: false, options: [], low_label: '', high_label: '' },
    ] },
  { key: 'event', name: 'Event feedback', kind: 'form', about: 'Right after a webinar, workshop or launch event.',
    question: '', choices: [], thanks: 'Thank you! Your feedback shapes our next event.', intro: 'Thanks for joining us. How was it?',
    questions: [
      { type: 'rating5', text: 'How would you rate the event overall?', required: true, options: [], low_label: 'Poor', high_label: 'Excellent' },
      { type: 'rating5', text: 'How useful was the content?', required: false, options: [], low_label: 'Not useful', high_label: 'Very useful' },
      { type: 'yesno', text: 'Would you attend another event from us?', required: true, options: [], low_label: '', high_label: '' },
      { type: 'short', text: 'Which topic would you like us to cover next?', required: false, options: [], low_label: '', high_label: '' },
    ] },
];

const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const bad = (m) => Object.assign(new Error(m), { status: 400 });
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const J = (s, fb) => { try { return JSON.parse(s) ?? fb; } catch { return fb; } };

// ---------------------------------------------------------------- look
export const FONTS = { system: 'system-ui, "Segoe UI", Arial, sans-serif', serif: 'Georgia, "Times New Roman", serif', rounded: 'ui-rounded, "Nunito", "Segoe UI", Arial, sans-serif' };
const HEX = /^#[0-9a-f]{6}$/i;
export function cleanTheme(t = {}) {
  return {
    accent: HEX.test(t.accent || '') ? t.accent.toLowerCase() : '',          // empty: use the client's brand colour
    bg: HEX.test(t.bg || '') ? t.bg.toLowerCase() : '',
    font: FONTS[t.font] ? t.font : 'system',
    logo: t.logo !== false,
    submit_text: clip(t.submit_text, 40) || 'Send my answer',
  };
}
/** Black or white text, whichever reads better on this colour. */
export function readableOn(hex) {
  const n = parseInt(String(hex).slice(1), 16), [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? '#111827' : '#ffffff';
}
const brandColor = () => { const c = J(getSetting('brand_kit', '{}'), {}).color; return HEX.test(c || '') ? c : '#2563eb'; };
export const accentOf = (s) => (s?.theme?.accent) || brandColor();

// ---------------------------------------------------------------- questions
export function cleanQuestion(q = {}) {
  const type = q.type;
  if (!QTYPES[type]) throw bad('Choose a type for every question.');
  const text = clip(q.text, 300);
  if (!text) throw bad('Every question needs its wording.');
  let options = [];
  if (QTYPES[type].options) {
    const raw = Array.isArray(q.options) ? q.options : String(q.options || '').split('\n');
    options = raw.map((x) => clip(x, 80)).filter(Boolean).slice(0, 10);
    if (options.length < 2) throw bad(`“${text}” needs at least two answers to choose from.`);
  }
  const rating = type === 'rating5' || type === 'rating10';
  return { id: Number(q.id) || 0, type, text, required: !!q.required, options, low_label: rating ? clip(q.low_label, 60) : '', high_label: rating ? clip(q.high_label, 60) : '' };
}

/** Check and tidy everything the editor sends. Throws a friendly error when something is missing. */
export function cleanSurvey(b = {}, cur = null) {
  const kind = b.kind ?? cur?.kind ?? 'csat';
  if (!KINDS[kind]) throw bad('Choose a survey type.');
  const out = {
    name: clip(b.name ?? cur?.name, 100), kind, question: clip(b.question ?? cur?.question, 300),
    low_label: clip(b.low_label ?? cur?.low_label, 60), high_label: clip(b.high_label ?? cur?.high_label, 60),
    intro: clip(b.intro ?? cur?.intro, 600), thanks: clip(b.thanks ?? cur?.thanks, 400) || 'Thank you for your answer.',
    theme: cleanTheme({ ...(cur?.theme || {}), ...(b.theme || {}) }), choices: [], questions: [],
  };
  if (!out.name) throw bad('Give the survey a name.');
  if (kind === 'form') { out.question = ''; out.low_label = out.high_label = ''; }
  else if (!out.question) throw bad('Write the first question people will answer.');
  if (kind === 'choice') {
    const raw = b.choices ?? cur?.choices ?? [];
    out.choices = (Array.isArray(raw) ? raw : String(raw).split('\n')).map((x) => clip(x, 80)).filter(Boolean).slice(0, 8);
    if (out.choices.length < 2) throw bad('Give at least two answers to choose from.');
    out.low_label = out.high_label = '';
  }
  const qs = b.questions ?? cur?.questions ?? [];
  if (!Array.isArray(qs)) throw bad('The questions must be a list.');
  if (qs.length > 30) throw bad('A survey can have up to 30 questions.');
  out.questions = qs.map(cleanQuestion);
  if (kind === 'form' && !out.questions.length) throw bad('Add at least one question.');
  return out;
}

const parse = (s) => (s ? {
  ...s, choices: J(s.choices, []), theme: cleanTheme(J(s.theme, {})), intro: s.intro || '',
  questions: all('SELECT * FROM survey_questions WHERE survey_id=? ORDER BY pos, id', s.id).map((q) => ({ ...q, required: !!q.required, options: J(q.options, []) })),
} : null);
export const getSurvey = (id) => parse(get('SELECT * FROM surveys WHERE id=?', Number(id)));
export const responseCount = (id) => get('SELECT COUNT(*) n FROM survey_responses WHERE survey_id=?', Number(id)).n;
const answerCount = (qid) => get('SELECT COUNT(*) n FROM survey_answers WHERE question_id=?', Number(qid)).n;

const insertQuestions = (surveyId, qs, from = 0) => qs.forEach((q, i) => run('INSERT INTO survey_questions(survey_id,pos,type,text,required,options,low_label,high_label) VALUES(?,?,?,?,?,?,?,?)', surveyId, from + i, q.type, q.text, q.required ? 1 : 0, JSON.stringify(q.options), q.low_label, q.high_label));

export function createSurvey(body) {
  const s = cleanSurvey(body);
  return tx(() => {
    const id = Number(run('INSERT INTO surveys(name,kind,question,low_label,high_label,choices,comment_prompt,thanks,intro,theme,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      s.name, s.kind, s.question, s.low_label, s.high_label, JSON.stringify(s.choices), '', s.thanks, s.intro, JSON.stringify(s.theme), 'draft', now()).lastInsertRowid);
    insertQuestions(id, s.questions);
    return id;
  });
}

export function updateSurvey(id, body) {
  const cur = getSurvey(id); if (!cur) throw bad('That survey no longer exists.');
  const answered = responseCount(id) > 0;
  if (body.kind && body.kind !== cur.kind && answered) throw bad('This survey already has answers, so its type cannot be changed. Make a new survey instead.');
  const s = cleanSurvey(body, cur);
  if (answered && cur.kind === 'choice' && s.choices.length !== cur.choices.length) throw bad('This survey already has answers, so the number of choices in the first question cannot change. You can still reword them.');
  const have = new Map(cur.questions.map((q) => [q.id, q]));
  for (const q of s.questions) {
    const old = q.id && have.get(q.id);
    if (!old) continue;
    if (old.type !== q.type && answerCount(old.id)) throw bad(`“${old.text}” already has answers, so its type cannot change.`);
    if (QTYPES[q.type].options && old.options.length !== q.options.length && answerCount(old.id)) throw bad(`“${old.text}” already has answers, so the number of answers to choose from cannot change. You can still reword them.`);
  }
  tx(() => {
    run('UPDATE surveys SET name=?,kind=?,question=?,low_label=?,high_label=?,choices=?,intro=?,thanks=?,theme=? WHERE id=?', s.name, s.kind, s.question, s.low_label, s.high_label, JSON.stringify(s.choices), s.intro, s.thanks, JSON.stringify(s.theme), Number(id));
    const keep = new Set();
    s.questions.forEach((q, i) => {
      if (q.id && have.has(q.id)) { keep.add(q.id); run('UPDATE survey_questions SET pos=?,type=?,text=?,required=?,options=?,low_label=?,high_label=? WHERE id=? AND survey_id=?', i, q.type, q.text, q.required ? 1 : 0, JSON.stringify(q.options), q.low_label, q.high_label, q.id, Number(id)); }
      else { const r = run('INSERT INTO survey_questions(survey_id,pos,type,text,required,options,low_label,high_label) VALUES(?,?,?,?,?,?,?,?)', Number(id), i, q.type, q.text, q.required ? 1 : 0, JSON.stringify(q.options), q.low_label, q.high_label); keep.add(Number(r.lastInsertRowid)); }
    });
    for (const q of cur.questions) if (!keep.has(q.id)) { run('DELETE FROM survey_answers WHERE question_id=?', q.id); run('DELETE FROM survey_questions WHERE id=?', q.id); }
  });
}

export function setSurveyStatus(id, status) {
  if (!['draft', 'open', 'closed'].includes(status)) throw bad('Unknown status.');
  if (!getSurvey(id)) throw bad('That survey no longer exists.');
  run('UPDATE surveys SET status=?, closed_at=? WHERE id=?', status, status === 'closed' ? now() : null, Number(id));
}

export function deleteSurvey(id) {
  tx(() => {
    run('DELETE FROM survey_answers WHERE response_id IN (SELECT id FROM survey_responses WHERE survey_id=?)', Number(id));
    run('DELETE FROM survey_responses WHERE survey_id=?', Number(id));
    run('DELETE FROM survey_questions WHERE survey_id=?', Number(id));
    run('DELETE FROM surveys WHERE id=?', Number(id));
  });
}

/** The answers the FIRST question offers, in order: [{ value, label }]. A form has none. */
export function scaleOf(s) {
  if (s.kind === 'form') return [];
  if (s.kind === 'choice') return s.choices.map((c, i) => ({ value: i, label: c }));
  const k = KINDS[s.kind], out = [];
  for (let v = k.min; v <= k.max; v++) out.push({ value: v, label: String(v) });
  return out;
}
export const isValidAnswer = (s, v) => Number.isInteger(v) && scaleOf(s).some((x) => x.value === v);
export const hasFirstQuestion = (s) => s.kind !== 'form';

// ---------------------------------------------------------------- recording answers
const rateHits = new Map();                                           // ip -> recent anonymous answers
export function tooManyAnonymous(ip) {
  const t = Date.now(), arr = (rateHits.get(ip) || []).filter((x) => t - x < 3600e3);
  arr.push(t); rateHits.set(ip, arr); if (rateHits.size > 5000) rateHits.clear();
  return arr.length > 20;
}

const asInt = (v) => { const t = String(v ?? '').trim(); return /^-?\d+$/.test(t) ? Number(t) : NaN; };

/** Check what a person sent. `form` is URLSearchParams. Returns { value, answers, errors } and never throws.
 *  scope: 'all' (first question and follow-ups), 'first' (just the first question) or 'followups'. */
export function validateSubmission(s, form, scope = 'all') {
  const errors = [], answers = [];
  let value = null;
  if (hasFirstQuestion(s) && scope !== 'followups') {
    value = asInt(form.get('value'));
    if (!isValidAnswer(s, value)) { errors.push('Please choose an answer to the first question.'); value = null; }
  }
  if (scope !== 'first') {
    for (const q of s.questions) {
      const key = `q${q.id}`, name = `“${q.text}”`;
      const need = () => { if (q.required) errors.push(`Please answer ${name}.`); };
      if (q.type === 'short' || q.type === 'long') {
        const t = String(form.get(key) ?? '').trim().slice(0, MAX_TEXT[q.type]);
        if (!t) need(); else answers.push({ question_id: q.id, num: null, text: t });
      } else if (q.type === 'multi') {
        const picks = [...new Set(form.getAll(key).map(asInt))].filter((n) => n >= 0 && n < q.options.length).sort((a, b) => a - b);
        if (!picks.length) need(); else answers.push({ question_id: q.id, num: null, text: JSON.stringify(picks) });
      } else {
        const raw = form.get(key), n = asInt(raw);
        const ok = q.type === 'rating5' ? n >= 1 && n <= 5 : q.type === 'rating10' ? n >= 0 && n <= 10 : q.type === 'yesno' ? n === 0 || n === 1 : n >= 0 && n < q.options.length;
        if (raw === null || String(raw).trim() === '') need(); else if (!ok) errors.push(`That is not one of the answers to ${name}.`); else answers.push({ question_id: q.id, num: n, text: null });
      }
    }
  }
  return { value, answers, errors };
}

/** Save an answer. A known person has one response per survey: answering again replaces their answers. */
export function saveSubmission(s, { contactId = null, messageId = null, value = null, answers = [], complete = true }) {
  return tx(() => {
    const choice = value != null && s.kind === 'choice' ? s.choices[value] : null;
    const r = contactId ? get('SELECT id FROM survey_responses WHERE survey_id=? AND contact_id=?', s.id, contactId) : null;
    let id, changed = false;
    if (r) { id = r.id; changed = true; run('UPDATE survey_responses SET message_id=COALESCE(?, message_id), updated_at=? WHERE id=?', messageId, now(), id); }
    else id = Number(run('INSERT INTO survey_responses(survey_id,contact_id,message_id,created_at,updated_at) VALUES(?,?,?,?,?)', s.id, contactId, messageId, now(), now()).lastInsertRowid);
    if (value != null) run('UPDATE survey_responses SET score=?, choice=? WHERE id=?', value, choice, id);
    for (const a of answers) {
      const old = get('SELECT id FROM survey_answers WHERE response_id=? AND question_id=?', id, a.question_id);
      if (old) run('UPDATE survey_answers SET num=?, text=? WHERE id=?', a.num, a.text, old.id);
      else run('INSERT INTO survey_answers(response_id,question_id,num,text) VALUES(?,?,?,?)', id, a.question_id, a.num, a.text);
    }
    if (complete) run('UPDATE survey_responses SET completed_at=COALESCE(completed_at, ?) WHERE id=?', now(), id);
    return { id, changed };
  });
}

/** What this known person has already answered, so a page can show it again. */
export function myAnswers(s, contactId) {
  const r = contactId ? get('SELECT * FROM survey_responses WHERE survey_id=? AND contact_id=?', s.id, contactId) : null;
  if (!r) return null;
  const byQ = new Map(all('SELECT * FROM survey_answers WHERE response_id=?', r.id).map((a) => [a.question_id, a]));
  return { response: r, score: r.score, byQ };
}

// ---------------------------------------------------------------- results
/** Pure: turn a list of scores into the numbers a client wants to read. Scores are the answer values. */
export function summarise(kind, scores, choices = []) {
  const n = scores.length, out = { count: n };
  if (kind === 'choice') { out.counts = choices.map((label, i) => ({ value: i, label, count: scores.filter((x) => x === i).length })); return out; }
  if (kind === 'form') return out;
  const { min, max } = KINDS[kind];
  out.distribution = Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, count: scores.filter((x) => x === min + i).length }));
  out.average = n ? Math.round((scores.reduce((a, b) => a + b, 0) / n) * 100) / 100 : null;
  if (kind === 'csat') { const happy = scores.filter((x) => x >= 4).length; out.csat = n ? Math.round(happy / n * 100) : null; }
  if (kind === 'nps') {
    const promoters = scores.filter((x) => x >= 9).length, detractors = scores.filter((x) => x <= 6).length;
    Object.assign(out, { promoters, passives: n - promoters - detractors, detractors, nps: n ? Math.round((promoters - detractors) / n * 100) : null });
  }
  return out;
}

/** Pure: summarise one follow-up question from its answers [{num, text}]. */
export function summariseQuestion(q, answers) {
  const n = answers.length, out = { id: q.id, type: q.type, text: q.text, required: q.required, count: n };
  if (q.type === 'rating5' || q.type === 'rating10') {
    const { min, max } = QTYPES[q.type], nums = answers.map((a) => a.num);
    out.distribution = Array.from({ length: max - min + 1 }, (_, i) => ({ value: min + i, count: nums.filter((x) => x === min + i).length }));
    out.average = n ? Math.round((nums.reduce((a, b) => a + b, 0) / n) * 100) / 100 : null;
  } else if (q.type === 'yesno') {
    out.counts = [{ label: 'Yes', count: answers.filter((a) => a.num === 1).length }, { label: 'No', count: answers.filter((a) => a.num === 0).length }];
  } else if (q.type === 'choice') {
    out.counts = q.options.map((label, i) => ({ label, count: answers.filter((a) => a.num === i).length }));
  } else if (q.type === 'multi') {
    const picks = answers.map((a) => J(a.text, []));
    out.counts = q.options.map((label, i) => ({ label, count: picks.filter((p) => p.includes(i)).length }));
  }
  return out;
}

/** How many different people were sent this survey: campaigns and automations that contain {{survey_ID}}. */
export function sentCount(id) {
  const like = `%{{survey_${Number(id)}}}%`;
  const a = get("SELECT COUNT(DISTINCT m.contact_id) n FROM messages m JOIN campaigns c ON c.id=m.campaign_id WHERE m.status='sent' AND (c.html LIKE ? OR c.text LIKE ?)", like, like).n;
  const b = get("SELECT COUNT(DISTINCT m.contact_id) n FROM messages m JOIN automations x ON x.id=m.automation_id WHERE m.status='sent' AND x.steps LIKE ?", like).n;
  return a + b;                                                                       // a person in both is counted twice: a cautious (lower) response rate
}

export const GROUPS = {
  nps: { promoters: [9, 10], passives: [7, 8], detractors: [0, 6] },
  csat: { satisfied: [4, 5], neutral: [3, 3], unsatisfied: [1, 2] },
};

/** Results for one survey. Filters: days (0 = all time) and group (by the first question's score, see GROUPS). */
export function results(id, { days = 0, group = '' } = {}) {
  const s = getSurvey(id); if (!s) return null;
  const since = days > 0 ? now() - days * DAY : 0, range = GROUPS[s.kind]?.[group];
  let rows = all('SELECT r.*, c.email, c.first_name, c.last_name FROM survey_responses r LEFT JOIN contacts c ON c.id=r.contact_id WHERE r.survey_id=? AND r.created_at>=? ORDER BY r.updated_at DESC', s.id, since);
  const total = rows.length;
  if (range) rows = rows.filter((r) => r.score != null && r.score >= range[0] && r.score <= range[1]);
  const ids = rows.map((r) => r.id), byResp = new Map();
  if (ids.length) for (const a of all(`SELECT * FROM survey_answers WHERE response_id IN (${ids.map(() => '?').join(',')})`, ...ids)) { (byResp.get(a.response_id) || byResp.set(a.response_id, []).get(a.response_id)).push(a); }
  const who = (r) => ({ name: [r.first_name, r.last_name].filter(Boolean).join(' '), email: r.email || '', contact_id: r.contact_id });
  const known = rows.filter((r) => r.contact_id).length, sent = sentCount(s.id), week = now() - 7 * DAY;
  const summary = hasFirstQuestion(s) ? summarise(s.kind, rows.filter((r) => r.score != null).map((r) => r.score), s.choices) : { count: rows.length };
  const questions = s.questions.map((q) => {
    const ans = rows.map((r) => ({ r, a: (byResp.get(r.id) || []).find((x) => x.question_id === q.id) })).filter((x) => x.a);
    const sum = summariseQuestion(q, ans.map((x) => x.a));
    if (q.type === 'short' || q.type === 'long') sum.texts = ans.slice(0, 100).map(({ r, a }) => ({ text: a.text, at: r.updated_at, score: r.score, ...who(r) }));
    return sum;
  });
  return {
    survey: s, ...summary, count: rows.length, total, filtered: !!(range || days), answered_known: known, anonymous: rows.length - known, sent,
    completed: rows.filter((r) => r.completed_at).length, response_rate: sent ? Math.min(100, Math.round(known / sent * 100)) : null, last7: rows.filter((r) => r.created_at >= week).length,
    questions, filters: { days, group }, groups: Object.keys(GROUPS[s.kind] || {}),
    note: 'Scores are what people chose; a low response rate means the result may not represent everyone you asked.',
  };
}

/** A spreadsheet of every answer, one column per question. Cells that start with = + - @ are neutralised so a spreadsheet never runs them. */
export function exportCsv(id) {
  const s = getSurvey(id); if (!s) return null;
  const cell = (v) => { const t = String(v ?? '').replace(/"/g, '""'); return `"${/^[=+\-@\t\r]/.test(t) ? "'" + t : t}"`; };
  const rows = all('SELECT r.*, c.email, c.first_name, c.last_name FROM survey_responses r LEFT JOIN contacts c ON c.id=r.contact_id WHERE r.survey_id=? ORDER BY r.id', s.id);
  const ans = new Map();
  for (const a of all('SELECT a.* FROM survey_answers a JOIN survey_responses r ON r.id=a.response_id WHERE r.survey_id=?', s.id)) ans.set(`${a.response_id}:${a.question_id}`, a);
  const show = (q, a) => {
    if (!a) return '';
    if (q.type === 'yesno') return a.num === 1 ? 'Yes' : 'No';
    if (q.type === 'choice') return q.options[a.num] ?? '';
    if (q.type === 'multi') return J(a.text, []).map((i) => q.options[i]).filter(Boolean).join('; ');
    return a.num != null ? a.num : a.text || '';
  };
  const head = ['Answered', 'Email', 'Name', ...(hasFirstQuestion(s) ? [s.question || 'Score'] : []), ...s.questions.map((q) => q.text)];
  const lines = rows.map((r) => [new Date(r.created_at).toISOString(), r.email || '(anonymous)', [r.first_name, r.last_name].filter(Boolean).join(' '),
    ...(hasFirstQuestion(s) ? [s.kind === 'choice' ? r.choice || '' : r.score ?? ''] : []), ...s.questions.map((q) => show(q, ans.get(`${r.id}:${q.id}`)))].map(cell).join(','));
  return [head.map(cell).join(','), ...lines].join('\r\n');
}

// ---------------------------------------------------------------- the buttons in an email
export const anonToken = () => (currentWs() === 1 ? 'anon' : `w${currentWs()}xanon`);
export const publicLink = (base, id) => `${String(base).replace(/\/$/, '')}/s/${anonToken()}/${id}`;
const NL = '<span style="display:none;max-height:0;overflow:hidden;font-size:0;mso-hide:all;">' + String.fromCharCode(10) + '</span>';   // invisible, but gives the plain-text version of the email a line break

const takeText = (s) => (s.theme.submit_text === 'Send my answer' ? 'Take the survey' : s.theme.submit_text);
function htmlBlock(s, base, token, preview) {
  const accent = accentOf(s), ink = readableOn(accent);
  const href = (v) => (preview ? '#' : `${base}/s/${token}/${s.id}${v === '' ? '' : '/' + v}`);
  if (s.kind === 'form') {
    return `<div style="margin:20px 0;text-align:center;">${s.intro ? `<p style="margin:0 0 12px;font-size:16px;">${esc(s.intro)}</p>` : ''}<a href="${href('')}" style="display:inline-block;padding:13px 26px;background:${accent};color:${ink};font-weight:bold;font-size:16px;text-decoration:none;border-radius:8px;">${esc(takeText(s))}</a>${NL}</div>`;
  }
  const q = `<p style="margin:0 0 12px;font-size:16px;font-weight:bold;">${esc(s.question)}</p>`;
  if (s.kind === 'choice') {
    return `<div style="margin:20px 0;">${q}${scaleOf(s).map((o) => `<a href="${href(o.value)}" style="display:block;margin:0 0 8px;padding:12px 14px;border:2px solid ${accent};border-radius:8px;color:${accent};font-weight:bold;text-decoration:none;text-align:center;">${esc(o.label)}</a>${NL}`).join('')}</div>`;
  }
  const btn = (o) => `<a href="${href(o.value)}" style="display:inline-block;min-width:34px;margin:2px;padding:10px 4px;background:${accent};color:${ink};font-weight:bold;font-size:15px;text-align:center;text-decoration:none;border-radius:6px;">${o.label}</a>${NL}`;
  const ends = s.low_label || s.high_label ? `<table role="presentation" width="100%" style="margin-top:4px;font-size:12px;color:#6b7280;background:transparent;border:0;"><tr><td align="left" style="background:transparent;border:0;padding:0;">${esc(s.low_label)}${NL}</td><td align="right" style="background:transparent;border:0;padding:0;">${esc(s.high_label)}</td></tr></table>` : '';
  return `<div style="margin:20px 0;text-align:center;">${q}<div>${scaleOf(s).map(btn).join('')}</div>${ends}</div>`;
}
function textBlock(s, base, token, preview) {
  const href = (v) => (preview ? '(link)' : `${base}/s/${token}/${s.id}${v === '' ? '' : '/' + v}`);
  if (s.kind === 'form') return `\n${s.intro ? s.intro + '\n' : ''}${takeText(s)}: ${href('')}\n`;
  return `\n${s.question}\n` + (s.low_label || s.high_label ? `(${s.low_label || ''} ... ${s.high_label || ''})\n` : '') + scaleOf(s).map((o) => `${o.label}: ${href(o.value)}`).join('\n') + '\n';
}

/** The answer buttons as they will look in an email, for the editor's preview (links go nowhere). */
export const previewBlock = (s, base = '') => htmlBlock(s, String(base).replace(/\/$/, ''), '', true);

const TAG = /\{\{\s*survey_(\d+)\s*\}\}/gi;
export const surveyIdsIn = (str) => [...new Set([...String(str ?? '').matchAll(TAG)].map((m) => Number(m[1])))];

/** Replace {{survey_12}} with the reader's answer buttons. A survey that is not open gives nothing, so no dead buttons go out. */
export function expandSurveyTags(str, { base = '', token = '', preview = false, plain = false } = {}) {
  if (!/\{\{\s*survey_\d+/i.test(str || '')) return str;
  const b = String(base).replace(/\/$/, '');
  return String(str).replace(TAG, (m, id) => {
    const s = getSurvey(id);
    if (!s || (!preview && s.status !== 'open')) return '';
    return plain ? textBlock(s, b, token, preview) : htmlBlock(s, b, token, preview);
  });
}

/** Surveys named in some text that are not open yet: sending should stop and say so. */
export const notOpen = (str) => surveyIdsIn(str).map(getSurvey).filter((s) => !s || s.status !== 'open');
