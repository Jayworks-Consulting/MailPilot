// The email coach: practical guidance for the person writing and sending, based on good practice and on THIS client's own results.
//
//   scoreSubject / coachPreheader   what to fix in a subject line and the preview text, and how it will look on a phone
//   ideasFor                        starting points for a subject line, by goal (promotion, newsletter, event, ...)
//   learn / subjectHistory          what this client's own past subject lines tell us (open rate with and without a feature)
//   sendCoach                       advice about WHO is about to receive an email and WHEN, before it goes out
//
// Honesty rules: this is guidance, not a prediction. Nobody can promise an open rate, so a score says "a guide" and
// every number learned from history says how many emails it rests on. Open rates are approximate (some mail apps open
// emails automatically). No text leaves this computer: there is no AI service behind this, only rules and your own data.
import { all, get, now, getSetting } from './db.js';
import { mergeTags, contactData, SAMPLE_CONTACT } from './render.js';
import { spamHits } from './spam.js';

const DAY = 86400000;
const J = (s, fb) => { try { return JSON.parse(s) ?? fb; } catch { return fb; } };
const EMOJI = /\p{Extended_Pictographic}/gu;
const sample = (s) => mergeTags(String(s ?? ''), contactData(SAMPLE_CONTACT));        // what the subject looks like for a sample person
const words = (s) => String(s).trim().split(/\s+/).filter(Boolean);

// ---------------------------------------------------------------- subject line
const GENERIC = /^(hello|hi|hey|news|newsletter|update|updates|monthly newsletter|weekly newsletter|our newsletter|announcement|important|info|information|notice)\W*$/i;
const URGENT = /\b(last chance|ends? (today|tonight|tomorrow|soon)|final (hours|call|day)|expires?|hurry|only \d+ (left|spots?)|today only|24 hours|48 hours)\b/i;
const HAS_DATE = /\b(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\b|\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\b\d{1,2}[/.-]\d{1,2}\b|\btoday|tonight|tomorrow|midnight\b/i;

/** Check a subject line. Returns { score 0-100, grade, checks: [{level, text, fix}], stats, preview }. `body` is the email's text, for the consistency checks. */
export function scoreSubject(subjectRaw, { preheader = '', body = '' } = {}) {
  const raw = String(subjectRaw ?? ''), subject = sample(raw).trim(), checks = [];
  let score = 70;
  const add = (level, points, text, fix = '') => { score += points; checks.push({ level, text, fix }); };
  const letters = subject.replace(/[^A-Za-z]/g, ''), chars = [...subject].length, wordList = words(subject);
  const stats = { chars, words: wordList.length, emoji: (subject.match(EMOJI) || []).length, question: /\?/.test(subject), number: /\d/.test(subject.replace(/\{\{.*?\}\}/g, '')), personal: /\{\{\s*(first_name|last_name|name)\b/i.test(raw) };

  if (!subject) return { score: 0, grade: 'empty', checks: [{ level: 'warn', text: 'There is no subject line yet.', fix: 'Write one, or pick an idea below.' }], stats, preview: previews('') };

  // length: what shows up before the phone or inbox cuts it off
  if (chars >= 25 && chars <= 50) add('good', 8, `A good length (${chars} characters): it shows in full on most phones.`);
  else if (chars < 15) add('tip', -6, `Very short (${chars} characters). It may be too vague to earn an open.`, 'Say what the email gives the reader.');
  else if (chars < 25) add('tip', 0, `Short (${chars} characters). Fine if it is clear.`);
  else if (chars <= 60) add('tip', 0, `A little long (${chars} characters). Phones may cut the end.`, 'Put the key words in the first 40 characters.');
  else if (chars <= 80) add('warn', -6, `Long (${chars} characters). Most phones will cut it off.`, 'Aim for 50 or fewer, with the key words first.');
  else add('warn', -12, `Very long (${chars} characters). Much of it will not be seen.`, 'Shorten it to 50 characters or fewer.');

  // names: the most common silent mistake is a name tag with nothing to show when the name is unknown
  const bare = [...raw.matchAll(/\{\{\s*(first_name|last_name|name)\s*\}\}/gi)];
  if (bare.length) add('warn', -10, `“${bare[0][0]}” will show blank when someone has no name on file.`, `Add a fallback: ${bare[0][0].replace(/\s*\}\}$/, '|there}}')}`);
  else if (stats.personal) add('good', 4, 'Uses the reader’s name, with a fallback for when it is missing.');
  if (/\[[^\]]+\]/.test(raw)) add('warn', -12, 'The subject has [brackets]. If they are placeholders from an idea, they still need your own words.', 'Replace each [bracketed word] before sending.');

  // spam signals
  if (letters.length > 5 && subject === subject.toUpperCase()) add('warn', -15, 'ALL CAPS reads like shouting and is often filtered.', 'Use normal sentence case.');
  else if ((subject.match(/\b[A-Z]{3,}\b/g) || []).length >= 2) add('warn', -4, 'Several words in capitals can look like spam.', 'Keep capitals for one word at most.');
  if ((subject.match(/!/g) || []).length >= 2) add('warn', -8, 'Several exclamation marks look like spam.', 'Use one at most.');
  if (/^\s*(re|fw|fwd):/i.test(subject)) add('warn', -12, 'Starting with RE: or FW: looks deceptive in bulk mail and can break trust.', 'Remove the prefix.');
  if (/[$€£]{2,}|\${1}\d+\s*(off|now)/i.test(subject)) add('tip', -3, 'Money symbols in the subject can trigger filters.', 'Say the benefit in words.');
  const bad = spamHits(subject);
  if (bad.length) add('warn', -Math.min(14, bad.length * 5), `Words that spam filters watch for: ${bad.join(', ')}.`, 'Say it more plainly, or be specific about the offer.');
  if (stats.emoji > 2) add('warn', -5, 'Lots of emoji can look like spam.', 'Use one, or none.');
  else if (stats.emoji === 1) add('tip', 0, 'One emoji can stand out in a crowded inbox. Check it shows properly in the apps your readers use.');

  // clarity
  if (GENERIC.test(subject) || (wordList.length <= 2 && /^(newsletter|update|news|hello|hi)/i.test(subject))) add('warn', -8, 'This is generic: it does not say why to open.', 'Name the one most interesting thing inside.');
  if (stats.number) add('good', 3, 'A specific number makes the promise concrete.');
  else if (chars >= 15) add('tip', 0, 'No number. A specific figure (“3 ways”, “20% off”) often makes a subject more concrete.');
  if (stats.question) add('tip', 0, 'A question can draw attention. Make sure the email answers it.');
  if (wordList.length >= 4 && wordList.every((w) => /^[A-Z0-9]/.test(w))) add('tip', -2, 'Every word starts with a capital. Sentence case usually feels more personal.', 'Capitalise only the first word and names.');

  // does the email keep the promise the subject makes?
  const text = String(body || ''), nums = [...new Set((raw.replace(/\{\{.*?\}\}/g, '').match(/\d+(?:[.,]\d+)?\s?%?/g) || []).map((x) => x.replace(/\s/g, '')))];
  const missing = text.trim() ? nums.filter((n) => !text.replace(/\s/g, '').includes(n)) : [];
  if (missing.length) add('warn', -6, `The subject says “${missing.join('”, “')}”, but the email never does.`, 'Make sure the number in the subject appears in the email, or readers feel misled.');
  if (URGENT.test(subject) && text.trim() && !HAS_DATE.test(text)) add('tip', -3, 'The subject creates urgency, but the email gives no date or time.', 'State the real deadline in the email. Only use urgency when it is true.');

  // the preview text that follows the subject
  const { points, ...ph } = coachPreheader(preheader, subject);
  checks.push(ph); score += points || 0;

  score = Math.max(0, Math.min(100, Math.round(score)));
  const grade = score >= 80 ? 'strong' : score >= 65 ? 'good' : score >= 45 ? 'needs work' : 'weak';
  const order = { warn: 0, tip: 1, good: 2 };
  checks.sort((a, b) => order[a.level] - order[b.level]);
  return { score, grade, checks, stats, preview: previews(subject, preheader) };
}

/** The preview text. Returns a check; `points` is taken off the subject score by the caller. */
export function coachPreheader(pre, subject = '') {
  const p = sample(pre).trim(), n = [...p].length;
  if (!p) return { level: 'tip', points: -2, text: 'No preview text. Inboxes will show the first words of the email instead, often “View in browser”.', fix: 'Add a short line that adds to the subject (40 to 100 characters).' };
  if (p.toLowerCase() === String(subject).trim().toLowerCase() || (subject && p.toLowerCase().startsWith(String(subject).trim().toLowerCase().slice(0, 30)))) return { level: 'warn', points: -4, text: 'The preview text repeats the subject.', fix: 'Use it to add something new: a benefit, a detail or a reason to open.' };
  if (n < 30) return { level: 'tip', points: 0, text: `The preview text is short (${n} characters). There is room for more.`, fix: 'Add a benefit or a detail, up to about 100 characters.' };
  if (n > 120) return { level: 'tip', points: 0, text: `The preview text is long (${n} characters). The end will be cut off.`, fix: 'Keep the important part in the first 90 characters.' };
  return { level: 'good', points: 3, text: `Good preview text (${n} characters) that adds to the subject.` };
}

/** What a reader sees before they open it. Rough cut points: apps differ, so these are a guide. */
export function previews(subject, pre = '') {
  const cut = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…');
  const s = String(subject), p = sample(pre).trim();
  return { phone: cut(s, 38), desktop: cut(s, 70), phonePre: cut(p, 45), desktopPre: cut(p, 90), phoneCut: [...s].length > 38, desktopCut: [...s].length > 70 };
}

// ---------------------------------------------------------------- ideas to start from
const GOALS = {
  promotion: 'A sale or offer', newsletter: 'A newsletter', event: 'An event or webinar', welcome: 'A welcome email', reengage: 'Win back quiet readers', survey: 'Ask for feedback', announcement: 'News or a new product',
};
const IDEAS = {
  promotion: [['{{first_name|there}}, [offer] ends [day]', 'Personal, with a real deadline.'], ['[Number]% off [product], this week only', 'A specific benefit and a limit.'], ['A little something for you, {{first_name|there}}', 'Warm and short, no spam words.'], ['[Product]: now [price], until [date]', 'Clear price and date.'], ['Your [offer] is ready to use', 'Focuses on what they get.'], ['Still thinking about [product]?', 'A gentle nudge for people who looked but did not buy.']],
  newsletter: [['[Number] things worth knowing this [week/month]', 'Promises a quick, specific read.'], ['{brand}: what’s new in [month]', 'Familiar and clear.'], ['[Main story], plus [second story]', 'Names two reasons to open.'], ['The one thing to try this [week/month]', 'One clear takeaway.'], ['{{first_name|there}}, here’s your [month] roundup', 'Personal and expected.'], ['How [customer or topic] [result], and what it means for you', 'A story with a benefit.']],
  event: [['You’re invited: [event] on [date]', 'Says what, and when.'], ['{{first_name|there}}, save your seat for [event]', 'Personal, action-led.'], ['[Event]: [number] spots left', 'Only if it is true.'], ['Tomorrow at [time]: [event]', 'A reminder with the time.'], ['What you’ll learn at [event]', 'Leads with the benefit.'], ['Missed [event]? Watch the recording', 'A useful follow-up.']],
  welcome: [['Welcome to {brand}, {{first_name|there}}', 'Warm and expected.'], ['You’re in! Here’s what happens next', 'Sets expectations.'], ['Thanks for joining {brand}: your [gift or first step]', 'Gives something straight away.'], ['A quick hello from {brand}', 'Friendly and short.'], ['Getting started with {brand} in [number] steps', 'Clear and practical.']],
  reengage: [['{{first_name|there}}, we miss you', 'Personal and honest.'], ['Still want to hear from {brand}?', 'Lets them choose, which protects your reputation.'], ['It’s been a while. Here’s what’s new', 'Gives a reason to come back.'], ['A quick question, {{first_name|there}}', 'Short and curious.'], ['Last email unless you’d like more', 'Honest about what happens next.']],
  survey: [['{{first_name|there}}, 30 seconds to help us improve?', 'States the time it takes.'], ['How did we do, {{first_name|there}}?', 'Short and personal.'], ['Your opinion shapes what we do next', 'Shows the reason.'], ['One question about your [order/visit]', 'Specific and light.'], ['Tell us what you think of [product]', 'Direct.']],
  announcement: [['Introducing [product]', 'Plain and clear.'], ['New: [product], built for [customer type]', 'Says who it is for.'], ['{{first_name|there}}, see what’s new at {brand}', 'Personal and open.'], ['[Product] is here: [main benefit]', 'Benefit first.'], ['Big news from {brand}', 'Curious, but only use it when the news is big.'], ['What’s changing at {brand}, and why', 'Honest and informative.']],
};

/** Guess the goal of an email from its words, so the ideas fit. */
export function detectGoal(subject = '', body = '') {
  const t = `${subject} ${body}`.toLowerCase();
  if (/\{\{\s*survey_|survey|feedback|how did we do|rate your/.test(t)) return 'survey';
  if (/% off|discount|sale\b|offer|coupon|promo|deal\b|save \$|save £|save €/.test(t)) return 'promotion';
  if (/webinar|register|rsvp|join us|workshop|event\b|conference|you’re invited|you're invited/.test(t)) return 'event';
  if (/welcome|thanks for (joining|signing)|getting started/.test(t)) return 'welcome';
  if (/we miss you|haven.t (heard|seen)|still want to hear|been a while/.test(t)) return 'reengage';
  if (/newsletter|roundup|this week|this month|monthly|weekly|digest/.test(t)) return 'newsletter';
  return 'announcement';
}

export function ideasFor(goal, brand = '') {
  const g = IDEAS[goal] ? goal : 'announcement', name = String(brand || '').trim() || 'us';
  return { goal: g, goals: GOALS, ideas: IDEAS[g].map(([text, why]) => ({ text: text.replace(/\{brand\}/g, name), why })) };
}

// ---------------------------------------------------------------- learning from this client's own subject lines
const featuresOf = (subject) => {
  const s = sample(subject), n = [...s].length;
  return { question: /\?/.test(s), number: /\d/.test(String(subject).replace(/\{\{.*?\}\}/g, '')), emoji: (s.match(EMOJI) || []).length > 0, personal: /\{\{\s*(first_name|last_name|name)\b/i.test(String(subject)), short: n <= 40, exclaim: /!/.test(s), caps: /\b[A-Z]{3,}\b/.test(s) };
};
const FEATURE_TEXT = {
  question: ['a question mark', 'no question'], number: ['a number', 'no number'], emoji: ['an emoji', 'no emoji'], personal: ['the reader’s name', 'no name'],
  short: ['40 characters or fewer', 'more than 40 characters'], exclaim: ['an exclamation mark', 'no exclamation mark'], caps: ['a word in capitals', 'no capitals'],
};
const MIN_SENT = 30, MIN_PER_SIDE = 3, MIN_GAP = 3;

/** Pure. rows: [{ subject, sent, opens }]. Finds which features go with higher or lower open rates, only when the evidence is worth showing. */
export function learn(rows) {
  const ok = rows.filter((r) => r.subject && r.sent >= MIN_SENT).map((r) => ({ ...r, rate: r.opens / r.sent, f: featuresOf(r.subject) }));
  const rate = (list) => { const s = list.reduce((a, r) => a + r.sent, 0); return s ? list.reduce((a, r) => a + r.opens, 0) / s : null; };
  const out = { emails: ok.length, average: rate(ok) == null ? null : Math.round(rate(ok) * 1000) / 10, findings: [], best: [], enough: ok.length >= MIN_PER_SIDE * 2 };
  out.best = [...ok].sort((a, b) => b.rate - a.rate).slice(0, 3).map((r) => ({ subject: r.subject, rate: Math.round(r.rate * 1000) / 10, sent: r.sent }));
  if (!out.enough) return out;
  for (const k of Object.keys(FEATURE_TEXT)) {
    const yes = ok.filter((r) => r.f[k]), no = ok.filter((r) => !r.f[k]);
    if (yes.length < MIN_PER_SIDE || no.length < MIN_PER_SIDE) continue;
    const a = rate(yes) * 100, b = rate(no) * 100, gap = a - b;
    if (Math.abs(gap) < MIN_GAP) continue;
    out.findings.push({ feature: k, with: FEATURE_TEXT[k][0], without: FEATURE_TEXT[k][1], withRate: Math.round(a * 10) / 10, withoutRate: Math.round(b * 10) / 10, gap: Math.round(gap * 10) / 10, withCount: yes.length, withoutCount: no.length });
  }
  out.findings.sort((x, y) => Math.abs(y.gap) - Math.abs(x.gap));
  return out;
}

/** This client's sent emails as subject lines with their results. A/B tests count as two subject lines. */
export function subjectHistory(limit = 80) {
  const camps = all("SELECT id, subject, subject_b FROM campaigns WHERE status IN ('sent','sending') AND COALESCE(subject,'')<>'' ORDER BY COALESCE(sent_at, created_at) DESC LIMIT ?", limit);
  const rows = [];
  for (const c of camps) {
    const by = all("SELECT COALESCE(variant,'A') v, COUNT(*) sent FROM messages WHERE campaign_id=? AND status='sent' GROUP BY v", c.id), opens = all("SELECT COALESCE(m.variant,'A') v, COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type='open' GROUP BY v", c.id);
    const o = Object.fromEntries(opens.map((x) => [x.v, x.n]));
    for (const b of by) rows.push({ subject: b.v === 'B' && c.subject_b ? c.subject_b : c.subject, sent: b.sent, opens: o[b.v] || 0 });
  }
  return rows;
}
export const clientInsights = () => ({ ...learn(subjectHistory()), note: 'Open rates are approximate (some mail apps open emails automatically), and a handful of emails is a small sample. Treat this as a hint to try, not a rule.' });

export const brandName = () => J(getSetting('brand_kit', '{}'), {}).name || '';

// ---------------------------------------------------------------- before it goes out: who gets it, and when
/** Advice about an audience. `contacts` are the people about to receive the email; `opts.hasAb` is whether a second subject is set. Pure apart from the queries it is given. */
export function sendCoach(contacts, { hasAb = false } = {}) {
  const tips = [], n = contacts.length;
  if (!n) return tips;
  const ids = contacts.map((c) => c.id), mark = ids.map(() => '?').join(',');
  const q = (sql, ...p) => get(sql, ...p).n;
  const recent = q(`SELECT COUNT(DISTINCT contact_id) n FROM messages WHERE status='sent' AND sent_at>=? AND contact_id IN (${mark})`, now() - 2 * DAY, ...ids);
  const everRecent = q(`SELECT COUNT(DISTINCT contact_id) n FROM messages WHERE status='sent' AND sent_at>=? AND contact_id IN (${mark})`, now() - 90 * DAY, ...ids);
  const ignoring = q(`SELECT COUNT(*) n FROM (SELECT m.contact_id FROM messages m WHERE m.status='sent' AND m.sent_at>=? AND m.contact_id IN (${mark}) GROUP BY m.contact_id HAVING COUNT(*)>=5 AND NOT EXISTS (SELECT 1 FROM events e WHERE e.contact_id=m.contact_id AND e.type IN ('open','click') AND e.created_at>=?))`, now() - 120 * DAY, ...ids, now() - 120 * DAY);
  const pct = (x) => Math.round(x / n * 100);
  if (recent / n >= 0.2 && recent >= 3) tips.push({ level: 'warn', id: 'recent', text: `${recent.toLocaleString()} of these ${n.toLocaleString()} people (${pct(recent)}%) already got an email from you in the last 2 days.`, fix: 'Spacing emails out a few days apart means fewer unsubscribes and spam complaints. Consider scheduling this for later.' });
  const cold = n - everRecent;
  if (n >= 20 && cold / n >= 0.5) tips.push({ level: 'warn', id: 'cold', text: `${pct(cold)}% of this audience (${cold.toLocaleString()} people) have not been emailed in the last 90 days, or ever.`, fix: 'Cold lists bounce and complain more, which can hurt your sender reputation. Send to a smaller group first and check the results before the rest.' });
  if (ignoring >= 5 && ignoring / n >= 0.1) tips.push({ level: 'tip', id: 'ignoring', text: `${ignoring.toLocaleString()} people (${pct(ignoring)}%) have received 5 or more emails in four months and never opened or clicked.`, fix: 'Leaving them out usually raises your open rate and protects your reputation. Deliverability → List health lists them, so you can tag or pause them.' });
  if (!hasAb && n >= 200) tips.push({ level: 'tip', id: 'ab', text: 'With an audience this size, an A/B subject test will tell you which wording works for your readers.', fix: 'Add a second subject on the “Write” step. MailPilot can send the winner to everyone else.' });
  return tips;
}
