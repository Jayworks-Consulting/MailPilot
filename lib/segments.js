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
};

const DAY = 86400000;
const lastN = (n) => `SELECT id FROM campaigns WHERE status='sent' AND id IN (SELECT DISTINCT campaign_id FROM messages WHERE status='sent') ORDER BY sent_at DESC LIMIT ${Math.max(1, Math.min(50, +n || 3))}`;

function compile(r, p) {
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
    case 'never_emailed': return "NOT EXISTS (SELECT 1 FROM messages m WHERE m.contact_id=c.id AND m.status='sent')";
    case 'field': {
      const key = String(r.key || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
      const col = key === 'first_name' || key === 'last_name' ? `c.${key}` : `json_extract(c.fields,'$.${key}')`;
      if (r.op === 'not_empty') return `(${col} IS NOT NULL AND ${col}<>'')`;
      if (r.op === 'contains') { p.push(`%${v}%`); return `${col} LIKE ?`; }
      if (r.op === 'not_equals') { p.push(String(v)); return `(${col} IS NULL OR ${col}<>?)`; }
      p.push(String(v)); return `${col} = ? COLLATE NOCASE`;
    }
    default: return '1=1';
  }
}

/** Returns {sql, params} that selects contact ids matching the segment (subscribed + not suppressed). */
export function segmentWhere(seg) {
  const rules = (typeof seg.rules === 'string' ? JSON.parse(seg.rules || '[]') : seg.rules) || [];
  const p = [];
  const parts = rules.map((r) => `(${compile(r, p)})`);
  const glue = seg.match === 'any' ? ' OR ' : ' AND ';
  return { sql: parts.length ? parts.join(glue) : '0', params: p };
}

export function segmentContacts(seg, limit) {
  const { sql, params } = segmentWhere(seg);
  return all(`SELECT c.* FROM contacts c WHERE c.status='subscribed' AND c.email NOT IN (SELECT email FROM suppressions) AND (${sql}) ORDER BY c.id ${limit ? 'LIMIT ' + (+limit) : ''}`, ...params);
}
