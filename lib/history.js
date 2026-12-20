// A person's text messages and survey answers, for their activity list, their data download and erasing them.
import { all } from './db.js';

// Their texts: campaign texts carry the contact; one-off texts (from the API) only carry the number.
export const TEXTS_OF = "contact_id=? OR (contact_id IS NULL AND ?<>'' AND phone=?)";
export const textParams = (c) => [c.id, c.phone || '', c.phone || ''];
export const textsOf = (c, limit = -1) => all(`SELECT m.*, (SELECT name FROM text_campaigns WHERE id=m.campaign_id) camp FROM text_messages m WHERE ${TEXTS_OF} ORDER BY m.id DESC LIMIT ?`, ...textParams(c), limit);

/** Their survey answers, newest first, each with the questions they answered. */
export function surveysOf(c, limit = -1) {
  return all('SELECT r.*, s.name survey, s.question FROM survey_responses r JOIN surveys s ON s.id=r.survey_id WHERE r.contact_id=? ORDER BY r.id DESC LIMIT ?', c.id, limit).map((r) => {
    const answers = [];
    if (r.score !== null) answers.push({ question: r.question || 'Score', answer: String(r.score) });
    if (r.choice) answers.push({ question: r.question || 'Choice', answer: r.choice });
    if (r.comment) answers.push({ question: 'Comment', answer: r.comment });
    for (const a of all('SELECT a.num, a.text, q.text question FROM survey_answers a JOIN survey_questions q ON q.id=a.question_id WHERE a.response_id=? ORDER BY q.pos, q.id', r.id))
      answers.push({ question: a.question, answer: String(a.text || (a.num ?? '')) });
    return { survey: r.survey, at: r.updated_at || r.created_at, answers };
  });
}

/** The lines these add to the activity list in the contact's window. */
export function historyItems(c) {
  const items = [];
  for (const m of textsOf(c, 80)) {
    const channel = m.channel === 'whatsapp' ? 'WhatsApp message' : 'text', what = m.camp ? `${channel} “${m.camp}”` : `a ${channel}`;
    const text = m.status === 'sent' ? `Sent ${what}` : m.status === 'delivered' ? `Received ${what}` : m.status === 'failed' ? `Could not deliver ${what}${m.error ? ' (' + String(m.error).slice(0, 80) + ')' : ''}`
      : m.status === 'queued' ? `Waiting to be sent ${what}` : `Skipped ${what}${m.error ? ' (' + String(m.error).slice(0, 80) + ')' : ''}`;
    items.push({ t: m.sent_at || m.created_at, kind: 'text', text });
  }
  for (const s of surveysOf(c, 40)) {
    const said = s.answers.slice(0, 4).map((a) => `${a.question.slice(0, 60)}: ${a.answer.slice(0, 120)}`).join(' · ');
    items.push({ t: s.at, kind: 'survey', text: `Answered the survey “${s.survey}”${said ? '. ' + said : ''}` });
  }
  if (c.phone) for (const p of all("SELECT channel, created_at FROM phone_suppressions WHERE phone=? AND reason='stop'", c.phone))
    items.push({ t: p.created_at, kind: 'unsub', text: `Replied STOP to ${p.channel === 'whatsapp' ? 'WhatsApp messages' : 'texts'}` });
  return items;
}
