// Behavioural segments: saved rule sets compiled to SQL over contacts.
import { all } from './db.js';

export const RULE_TYPES = {
  opened_last_n: 'Opened at least one of my last N campaigns',
  not_opened_last_n: 'Opened none of my last N campaigns',
  opened_days: 'Opened any email in the last N days',
  not_opened_days: 'Has not opened any email in the last N days',
  clicked_days: 'Clicked any link in the last N days',
  not_clicked_days: 'Has not clicked in the last N days',
  clicked_url: 'Clicked a link containing…',
  opened_campaign: 'Opened campaign',
  not_opened_campaign: 'Received but did not open campaign',
  not_clicked_campaign: 'Received but did not click campaign',
  clicked_campaign: 'Clicked in campaign',
  received_campaign: 'Received campaign',
  tag: 'Has tag',
  no_tag: 'Does not have tag',
  in_list: 'Is in list',
  not_in_list: 'Is not in list',
  field: 'Field matches',
  added_days: 'Added in the last N days',
  never_emailed: 'Has never been emailed',
  score_min: 'Engagement score is at least N (opens + 3 × clicks, last 90 days)',
  signup_source: 'Signed up through (a link or QR code tagged with…)',
  survey_answered: 'Answered survey',
  survey_not_answered: 'Did not answer survey',
  survey_min: 'Gave a score of at least N in survey',
  survey_max: 'Gave a score of N or lower in survey',
  email_domain: 'Email address is at the domain…',
  country: 'Last opened from the country…',
  city: 'Last opened from the city…',
  received_min: 'Has been sent at least N emails',
  received_max: 'Has been sent at most N emails',
  added_before: 'Was added before the date…',
  added_after: 'Was added on or after the date…',
  consent_form: 'Signed up through form',
  soft_bounced: 'Had a soft bounce in the last N days',
  group: 'A group of rules (with its own ALL / ANY)',
};

export const MAX_DEPTH = 4, MAX_RULES = 60;
/** Check a rule tree before it is saved: nesting depth, size and the shape of a group. Throws a plain-words error. */
export function validateRules(rules, depth = 1, seen = { n: 0 }) {
  if (!Array.isArray(rules)) throw new Error('The rules must be a list.');
  if (depth > MAX_DEPTH) throw new Error(`Groups can be nested ${MAX_DEPTH} levels deep at most.`);
  for (const r of rules) {
    if (!r || typeof r !== 'object') throw new Error('One of the rules is empty.');
    if (++seen.n > MAX_RULES) throw new Error(`A segment can have ${MAX_RULES} rules at most.`);
    if (!(r.type in RULE_TYPES)) throw new Error('One of the rules has an unknown type.');
    if (r.type === 'group') validateRules(r.rules || [], depth + 1, seen);
  }
  return true;
}

const DAY = 86400000;
const lastN = (n) => `SELECT id FROM campaigns WHERE status='sent' AND id IN (SELECT DISTINCT campaign_id FROM messages WHERE status='sent') ORDER BY sent_at DESC LIMIT ${Math.max(1, Math.min(50, +n || 3))}`;

const dayStart = (s) => { const t = Date.parse(String(s).slice(0, 10) + 'T00:00:00'); return Number.isFinite(t) ? t : 0; };

/** One rule or group to SQL; `not` turns any of them upside down. */
function compile(r, p) {
  if (r.not) return `NOT (${compileRule({ ...r, not: false }, p)})`;
  return compileRule(r, p);
}
function compileRule(r, p) {
  const n = Math.max(0, +r.n || +r.days || 0), v = r.value ?? '';
  const ev = (type, extra = '') => `EXISTS (SELECT 1 FROM events e WHERE e.contact_id=c.id AND e.type='${type}' ${extra})`;
  switch (r.type) {
    case 'opened_last_n': return ev('open', `AND e.campaign_id IN (${lastN(n)})`);
    case 'not_opened_last_n': return `NOT ${ev('open', `AND e.campaign_id IN (${lastN(n)})`)} AND EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.campaign_id IN (${lastN(n)}))`;
    case 'opened_days': p.push(Date.now() - n * DAY); return ev('open', 'AND e.created_at>=?');
    case 'not_opened_days': p.push(Date.now() - n * DAY); return `NOT ${ev('open', 'AND e.created_at>=?')}`;
    case 'clicked_days': p.push(Date.now() - n * DAY); return ev('click', 'AND e.created_at>=?');
    case 'not_clicked_days': p.push(Date.now() - n * DAY); return `NOT ${ev('click', 'AND e.created_at>=?')}`;
    case 'clicked_url': p.push(`%${v}%`); return ev('click', 'AND e.link_id IN (SELECT id FROM links WHERE url LIKE ?)');
    case 'opened_campaign': p.push(+r.id); return ev('open', 'AND e.campaign_id=?');
    case 'clicked_campaign': p.push(+r.id); return ev('click', 'AND e.campaign_id=?');
    case 'received_campaign': p.push(+r.id); return "EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.campaign_id=?)";
    case 'not_clicked_campaign': p.push(+r.id, +r.id); return `EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.campaign_id=?) AND NOT ${ev('click', 'AND e.campaign_id=?')}`;
    case 'not_opened_campaign': p.push(+r.id, +r.id); return `EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent' AND m.campaign_id=?) AND NOT ${ev('open', 'AND e.campaign_id=?')}`;
    case 'tag': p.push(String(v).toLowerCase()); return "(',' || REPLACE(LOWER(c.tags),' ','') || ',') LIKE '%,' || REPLACE(?,' ','') || ',%'";
    case 'no_tag': p.push(String(v).toLowerCase()); return "(',' || REPLACE(LOWER(c.tags),' ','') || ',') NOT LIKE '%,' || REPLACE(?,' ','') || ',%'";
    case 'in_list': p.push(+r.id); return 'c.id IN (SELECT contact_id FROM list_members WHERE list_id=?)';
    case 'not_in_list': p.push(+r.id); return 'c.id NOT IN (SELECT contact_id FROM list_members WHERE list_id=?)';
    case 'added_days': p.push(Date.now() - n * DAY); return 'c.created_at>=?';
    case 'score_min': { const since = Date.now() - 90 * DAY; p.push(since, since, n); return "(MIN(10,(SELECT COUNT(DISTINCT message_id) FROM events WHERE contact_id=c.id AND type='open' AND created_at>=?)) + 3*MIN(10,(SELECT COUNT(DISTINCT message_id) FROM events WHERE contact_id=c.id AND type='click' AND created_at>=?))) >= ?"; }
    case 'signup_source': p.push(String(v).trim().toLowerCase()); return 'LOWER(c.origin) = ?';
    case 'survey_answered': p.push(+r.id); return 'EXISTS (SELECT 1 FROM survey_responses s WHERE s.contact_id=c.id AND s.survey_id=?)';
    case 'survey_not_answered': p.push(+r.id); return 'NOT EXISTS (SELECT 1 FROM survey_responses s WHERE s.contact_id=c.id AND s.survey_id=?)';
    case 'survey_min': p.push(+r.id, n); return 'EXISTS (SELECT 1 FROM survey_responses s WHERE s.contact_id=c.id AND s.survey_id=? AND s.score>=?)';
    case 'survey_max': p.push(+r.id, n); return 'EXISTS (SELECT 1 FROM survey_responses s WHERE s.contact_id=c.id AND s.survey_id=? AND s.score<=?)';
    case 'group': {
      const kids = (r.rules || []).map((k) => `(${compile(k, p)})`);
      return kids.length ? kids.join(r.match === 'any' ? ' OR ' : ' AND ') : '1=1';          // an empty group does not change the result
    }
    case 'email_domain': { const d = String(v).trim().toLowerCase().replace(/^@/, ''); p.push('%@' + d, '%@%.' + d); return '(LOWER(c.email) LIKE ? OR LOWER(c.email) LIKE ?)'; }
    case 'country': p.push(String(v).trim().toLowerCase()); return 'LOWER(c.country) = ?';
    case 'city': p.push(String(v).trim().toLowerCase()); return 'LOWER(c.city) = ?';
    case 'received_min': p.push(n); return "(SELECT COUNT(*) FROM messages m WHERE m.contact_id=c.id AND m.status='sent') >= ?";
    case 'received_max': p.push(n); return "(SELECT COUNT(*) FROM messages m WHERE m.contact_id=c.id AND m.status='sent') <= ?";
    case 'added_before': p.push(dayStart(v)); return 'c.created_at < ?';
    case 'added_after': p.push(dayStart(v)); return 'c.created_at >= ?';
    case 'consent_form': p.push(+r.id); return 'c.consent_form = ?';
    case 'soft_bounced': p.push(Date.now() - n * DAY); return 'EXISTS (SELECT 1 FROM soft_bounces sb WHERE sb.contact_id=c.id AND sb.at>=?)';
    case 'never_emailed': return "NOT EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent')";
    case 'field': {
      const key = String(r.key || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!key) return '1=1';                                              // no field name typed yet: the rule does not narrow anything
      const col = key === 'first_name' || key === 'last_name' ? `c.${key}` : `json_extract(c.fields,'$.${key}')`;
      const like = (x) => String(x).replace(/[\\%_]/g, (ch) => '\\' + ch);
      const num = `CAST(${col} AS REAL)`, isNum = `(CAST(${col} AS TEXT) GLOB '*[0-9]*' AND CAST(${col} AS TEXT) NOT GLOB '*[^0-9.+-]*')`;
      if (r.op === 'not_empty') return `(${col} IS NOT NULL AND ${col}<>'')`;
      if (r.op === 'is_empty') return `(${col} IS NULL OR ${col}='')`;
      if (r.op === 'starts_with') { p.push(like(v) + '%'); return `${col} LIKE ? ESCAPE '\\'`; }
      if (r.op === 'ends_with') { p.push('%' + like(v)); return `${col} LIKE ? ESCAPE '\\'`; }
      if (r.op === 'not_contains') { p.push(`%${like(v)}%`); return `(${col} IS NULL OR ${col} NOT LIKE ? ESCAPE '\\')`; }
      if (r.op === 'one_of') { const xs = String(v).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).slice(0, 50); if (!xs.length) return '0'; p.push(...xs); return `LOWER(${col}) IN (${xs.map(() => '?').join(',')})`; }
      if (['gt', 'gte', 'lt', 'lte'].includes(r.op)) { p.push(Number(v) || 0); return `(${isNum} AND ${num} ${{ gt: '>', gte: '>=', lt: '<', lte: '<=' }[r.op]} ?)`; }
      if (r.op === 'before' || r.op === 'after') { p.push(String(v).slice(0, 10)); return `(${col} IS NOT NULL AND substr(${col},1,10) ${r.op === 'before' ? '<' : '>='} ?)`; }   // dates are written YYYY-MM-DD
      if (r.op === 'contains') { p.push(`%${like(v)}%`); return `${col} LIKE ? ESCAPE '\\'`; }
      if (r.op === 'not_equals') { p.push(String(v)); return `(${col} IS NULL OR ${col}<>?)`; }
      p.push(String(v)); return `${col} = ? COLLATE NOCASE`;
    }
    default: return '1=1';
  }
}

/** Returns {sql, params} that selects contact ids matching the segment (subscribed + not suppressed). */
export function segmentWhere(seg) {
  const rules = (typeof seg.rules === 'string' ? JSON.parse(seg.rules || '[]') : seg.rules) || [];
  validateRules(rules);
  const p = [];
  const parts = rules.map((r) => `(${compile(r, p)})`);
  const glue = seg.match === 'any' ? ' OR ' : ' AND ';
  return { sql: parts.length ? parts.join(glue) : '0', params: p };
}

/** How many people a rule set reaches right now, with a few example addresses. Used by the app, the API and the MCP server. */
export function previewSegment(seg) {
  const rows = segmentContacts(seg);
  return { count: rows.length, sample: rows.slice(0, 8).map((r) => r.email) };
}

/** How many people a segment reaches, without loading them. */
export function segmentCount(seg) {
  const { sql, params } = segmentWhere(seg);
  return all(`SELECT COUNT(*) n FROM contacts c WHERE c.status='subscribed' AND c.email NOT IN (SELECT email FROM suppressions) AND (${sql})`, ...params)[0].n;
}

export function segmentContacts(seg, limit) {
  const { sql, params } = segmentWhere(seg);
  return all(`SELECT c.* FROM contacts c WHERE c.status='subscribed' AND c.email NOT IN (SELECT email FROM suppressions) AND (${sql}) ORDER BY c.id ${limit ? 'LIMIT ' + (+limit) : ''}`, ...params);
}
