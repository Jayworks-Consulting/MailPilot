// Automations: start when something happens to a contact, then walk through steps.
//
// Triggers (any number per automation):
//   {type:'list_join', list_id}             someone joins a list
//   {type:'tag_added', tag}                 someone gets a tag
//   {type:'link_click', campaign_id?, url_contains?}   someone clicks a link
//   {type:'email_open', campaign_id?}       someone opens an email
//   {type:'date', field, offset_days, repeat:'yearly'|'once'}   a date on their profile (birthday, renewal...) arrives
// Steps (in order):
//   email      {mode, subject, html, text, delay_days, delay_hours}   wait, then send
//   wait       {delay_days, delay_hours}
//   condition  {rule, then:{do}, else:{do}}      do = 'continue' | 'end' | 'goto' (+ step, forward only)
//   tag        {add:[], remove:[]}
//   list       {add:listId, remove:listId}
//   end
//   jump       {to}     skip ahead (made by the visual builder so both branches of an if/else can meet again)
// Stop-early goals: {type:'tag', tag} | {type:'list', list_id} | {type:'click'}
import { all, get, run, now, getSetting, setSetting } from './db.js';
import { safeJson, newToken } from './render.js';
import { emit } from './bus.js';
import { cleanReply } from './reply.js';
import { parseHeaders } from './sender.js';

export const DAY = 86400000;
export const TYPES = ['email', 'wait', 'condition', 'tag', 'list', 'end', 'jump'];
export const FLOW_TYPES = ['email', 'wait', 'condition', 'tag', 'list', 'end'];
export const RULE_KINDS = ['opened_previous', 'clicked_previous', 'opened_any', 'clicked_any', 'has_tag', 'in_list', 'field_equals', 'opened_days'];
export const stepType = (s) => (s && s.type) || 'email';
export const preDelay = (s) => ((stepType(s) === 'email' || stepType(s) === 'wait') ? (Number(s.delay_days) || 0) * DAY + (Number(s.delay_hours) || 0) * 3600000 : 0);
const bad = (m) => Object.assign(new Error(m), { status: 400 });

export function configOf(a) {
  const c = safeJson(a.config, {});
  return { triggers: Array.isArray(c.triggers) ? c.triggers : [], goals: Array.isArray(c.goals) ? c.goals : [], reenroll: !!c.reenroll, flow: Array.isArray(c.flow) ? c.flow : null };
}
/** Triggers of an automation (older automations only have "someone joins list X"). */
export function triggersOf(a) {
  const c = configOf(a);
  if (c.triggers.length) return c.triggers;
  return a.trigger_list_id ? [{ type: 'list_join', list_id: Number(a.trigger_list_id) }] : [];
}

// ---------- tags
export const tagList = (s) => String(s || '').split(',').map((t) => t.trim()).filter(Boolean);
export function addTags(contactId, tags) {
  const c = get('SELECT tags FROM contacts WHERE id=?', contactId);
  if (!c) return [];
  const have = tagList(c.tags), low = new Set(have.map((t) => t.toLowerCase())), added = [];
  for (const t of tags.map((x) => String(x).trim()).filter(Boolean)) if (!low.has(t.toLowerCase())) { have.push(t); low.add(t.toLowerCase()); added.push(t); }
  if (added.length) {
    run('UPDATE contacts SET tags=? WHERE id=?', have.join(','), contactId);
    for (const t of added) { emit('tag_added', { contact_id: contactId, tag: t }); fireTrigger('tag_added', contactId, { tag: t }); }
  }
  return added;
}
export function removeTags(contactId, tags) {
  const c = get('SELECT tags FROM contacts WHERE id=?', contactId);
  if (!c) return [];
  const drop = new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  const keep = tagList(c.tags).filter((t) => !drop.has(t.toLowerCase()));
  run('UPDATE contacts SET tags=? WHERE id=?', keep.join(','), contactId);
}

// ---------- enrolling
function matches(t, type, info) {
  if (t.type !== type) return false;
  switch (type) {
    case 'list_join': return Number(t.list_id) === Number(info.list_id);
    case 'tag_added': return String(t.tag || '').trim().toLowerCase() === String(info.tag || '').trim().toLowerCase();
    case 'link_click': return (!t.campaign_id || Number(t.campaign_id) === Number(info.campaign_id)) && (!t.url_contains || String(info.url || '').toLowerCase().includes(String(t.url_contains).toLowerCase()));
    case 'email_open': return !t.campaign_id || Number(t.campaign_id) === Number(info.campaign_id);
    case 'survey_answered': return Number(t.survey_id) === Number(info.survey_id) && (t.min_score == null || info.score >= t.min_score) && (t.max_score == null || info.score <= t.max_score);
    default: return false;
  }
}

/** Put a contact into an automation. Returns true when newly enrolled. */
export function enroll(a, contactId, { again = false } = {}) {
  const steps = safeJson(a.steps, []);
  if (!steps.length) return false;
  const c = get('SELECT status,email FROM contacts WHERE id=?', contactId);
  if (!c || c.status !== 'subscribed' || get('SELECT 1 x FROM suppressions WHERE email=?', c.email)) return false;
  const ex = get('SELECT * FROM enrollments WHERE automation_id=? AND contact_id=?', a.id, contactId);
  if (ex) {
    if (ex.status === 'active') return false;
    if (!(again || configOf(a).reenroll)) return false;
    if (again && ex.enrolled_at && now() - ex.enrolled_at < 20 * DAY) return false; // yearly dates: not twice within 20 days
    run('DELETE FROM enrollments WHERE id=?', ex.id);
  }
  run("INSERT INTO enrollments(automation_id,contact_id,step_index,next_run_at,status,enrolled_at) VALUES(?,?,0,?,'active',?)", a.id, contactId, now() + preDelay(steps[0]), now());
  return true;
}

/** Something happened to a contact: start every active automation that listens for it. */
export function fireTrigger(type, contactId, info = {}) {
  for (const a of all('SELECT * FROM automations WHERE active=1')) {
    if (triggersOf(a).some((t) => matches(t, type, info))) enroll(a, contactId);
  }
  stopOnGoals(contactId);
}
export function enrollInAutomations(listId, contactIds) {
  for (const cid of contactIds) { emit('list_join', { contact_id: cid, list_id: Number(listId) }); fireTrigger('list_join', cid, { list_id: Number(listId) }); }
}

// ---------- goals ("stop early when…")
function goalMet(g, a, contactId) {
  if (g.type === 'tag') return tagList(get('SELECT tags FROM contacts WHERE id=?', contactId)?.tags).some((t) => t.toLowerCase() === String(g.tag || '').trim().toLowerCase());
  if (g.type === 'list') return !!get('SELECT 1 x FROM list_members WHERE list_id=? AND contact_id=?', Number(g.list_id), contactId);
  if (g.type === 'click') return !!get("SELECT 1 x FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type='click' AND m.automation_id=? AND e.contact_id=?", a.id, contactId);
  return false;
}
export function stopOnGoals(contactId) {
  for (const e of all("SELECT e.id, e.automation_id FROM enrollments e WHERE e.contact_id=? AND e.status='active'", contactId)) {
    const a = get('SELECT * FROM automations WHERE id=?', e.automation_id);
    if (a && configOf(a).goals.some((g) => goalMet(g, a, contactId))) run("UPDATE enrollments SET status='completed', ended_reason='goal' WHERE id=?", e.id);
  }
}

// ---------- conditions
function lastEmailIndexBefore(steps, idx) { for (let i = idx - 1; i >= 0; i--) if (stepType(steps[i]) === 'email') return i; return -1; }
function evalRule(rule, a, steps, idx, contactId) {
  const has = (type, sql = '', ...p) => !!get(`SELECT 1 x FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type=? AND e.contact_id=? ${sql}`, type, contactId, ...p);
  switch (rule?.kind) {
    case 'opened_previous': case 'clicked_previous': {
      const p = lastEmailIndexBefore(steps, idx);
      return p >= 0 && has(rule.kind === 'opened_previous' ? 'open' : 'click', 'AND m.automation_id=? AND m.step_index=?', a.id, p);
    }
    case 'opened_any': return has('open', 'AND m.automation_id=?', a.id);
    case 'clicked_any': return has('click', 'AND m.automation_id=?', a.id);
    case 'has_tag': return tagList(get('SELECT tags FROM contacts WHERE id=?', contactId)?.tags).some((t) => t.toLowerCase() === String(rule.tag || '').trim().toLowerCase());
    case 'in_list': return !!get('SELECT 1 x FROM list_members WHERE list_id=? AND contact_id=?', Number(rule.list_id), contactId);
    case 'field_equals': {
      const c = get('SELECT * FROM contacts WHERE id=?', contactId), f = safeJson(c.fields, {});
      const key = String(rule.field || '').trim().toLowerCase().replace(/\s+/g, '');
      const val = key === 'first_name' ? c.first_name : key === 'last_name' ? c.last_name : Object.entries(f).find(([k]) => k.toLowerCase().replace(/\s+/g, '') === key)?.[1];
      return String(val ?? '').trim().toLowerCase() === String(rule.value ?? '').trim().toLowerCase();
    }
    case 'opened_days': return !!get("SELECT 1 x FROM events WHERE type='open' AND contact_id=? AND created_at>=?", contactId, now() - (Number(rule.days) || 7) * DAY);
    default: return false;
  }
}

// ---------- running
function finish(e, idx, reason) { run("UPDATE enrollments SET step_index=?, status='completed', ended_reason=? WHERE id=?", idx, reason, e.id); }
function moveTo(e, steps, idx) {
  if (idx < 0 || idx >= steps.length) return finish(e, steps.length, 'done');
  run('UPDATE enrollments SET step_index=?, next_run_at=? WHERE id=?', idx, now() + preDelay(steps[idx]), e.id);
}

function runStep(e) {
  const steps = safeJson(e.steps, []), s = steps[e.step_index];
  const contact = get('SELECT status FROM contacts WHERE id=?', e.contact_id);
  if (!s || !contact || contact.status !== 'subscribed') {
    run("UPDATE enrollments SET status='stopped', ended_reason=? WHERE id=?", contact && contact.status !== 'subscribed' ? 'unsubscribed' : 'done', e.id);
    return;
  }
  const a = { id: e.automation_id, config: e.config, steps: e.steps };
  if (configOf(a).goals.some((g) => goalMet(g, a, e.contact_id))) return finish(e, e.step_index, 'goal');
  const next = e.step_index + 1;
  switch (stepType(s)) {
    case 'email':
      run(`INSERT INTO messages(automation_id,step_index,contact_id,account_id,status,variant,token,created_at,send_at)
           VALUES(?,?,?,?,'queued','A',?,?,?)`, e.automation_id, e.step_index, e.contact_id, e.account_id, newToken(), now(), now());
      return moveTo(e, steps, next);
    case 'wait': return moveTo(e, steps, next);
    case 'tag':
      if (s.add?.length) addTags(e.contact_id, s.add);
      if (s.remove?.length) removeTags(e.contact_id, s.remove);
      return moveTo(e, steps, next);
    case 'list':
      if (s.add) { const had = get('SELECT 1 x FROM list_members WHERE list_id=? AND contact_id=?', Number(s.add), e.contact_id); run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', Number(s.add), e.contact_id); if (!had) enrollInAutomations(Number(s.add), [e.contact_id]); }
      if (s.remove) run('DELETE FROM list_members WHERE list_id=? AND contact_id=?', Number(s.remove), e.contact_id);
      return moveTo(e, steps, next);
    case 'condition': {
      const act = (evalRule(s.rule, a, steps, e.step_index, e.contact_id) ? s.then : s.else) || { do: 'continue' };
      if (act.do === 'end') return finish(e, e.step_index, 'ended');
      if (act.do === 'goto' && Number(act.step) > e.step_index && Number(act.step) <= steps.length) return moveTo(e, steps, Number(act.step));
      return moveTo(e, steps, next);
    }
    case 'end': return finish(e, e.step_index, 'ended');
    case 'jump': return moveTo(e, steps, Number(s.to) > e.step_index ? Number(s.to) : next);
    default: return moveTo(e, steps, next);
  }
}

export function advanceAutomations() {
  const due = all(`SELECT e.*, a.steps, a.account_id, a.active, a.config FROM enrollments e JOIN automations a ON a.id=e.automation_id
                   WHERE e.status='active' AND a.active=1 AND e.next_run_at<=? LIMIT 200`, now());
  for (const e of due) {
    try { runStep(e); } catch (err) { console.error('[automation]', err.message); }
  }
}

// ---------- date triggers (birthdays, renewals...), checked once a day
function parseDay(v) {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (m) return { y: +m[1], m: +m[2], d: +m[3] };
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);      // 31/12/1990 (day first)
  if (m) return +m[2] > 12 ? { y: +m[3], m: +m[1], d: +m[2] } : { y: +m[3], m: +m[2], d: +m[1] };   // 12/31/1990 can only be month first
  m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s);                   // 31-12 (no year)
  if (m && +m[1] > 12) return { y: 0, m: +m[2], d: +m[1] };
  if (m) return { y: 0, m: +m[1], d: +m[2] };
  return null;
}
const fieldOf = (fields, name) => {
  const key = String(name || '').toLowerCase().replace(/\s+/g, '');
  return Object.entries(fields).find(([k]) => k.toLowerCase().replace(/\s+/g, '') === key)?.[1];
};
const stampOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function runDateTriggers(force = false) {
  const today = new Date();
  if (!force && getSetting('auto_dates_last') === stampOf(today)) return 0;
  setSetting('auto_dates_last', stampOf(today));
  let n = 0;
  const autos = all('SELECT * FROM automations WHERE active=1').filter((a) => triggersOf(a).some((t) => t.type === 'date'));
  if (!autos.length) return 0;
  const contacts = all("SELECT id, fields FROM contacts WHERE status='subscribed'").map((c) => ({ id: c.id, f: safeJson(c.fields, {}) }));
  for (const a of autos) {
    for (const t of triggersOf(a).filter((x) => x.type === 'date')) {
      const target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + (Number(t.offset_days) || 0));
      for (const c of contacts) {
        const d = parseDay(fieldOf(c.f, t.field));
        if (!d) continue;
        // 29 February birthdays are kept on the 28th in other years
        const leapDay = d.m === 2 && d.d === 29 && new Date(target.getFullYear(), 1, 29).getDate() !== 29;
        const sameDay = d.m === target.getMonth() + 1 && (leapDay ? 28 : d.d) === target.getDate();
        const ok = t.repeat === 'once' && d.y ? sameDay && d.y === target.getFullYear() : sameDay;
        if (ok && enroll(a, c.id, { again: true })) n++;
      }
    }
  }
  return n;
}

// ---------- enrolling people who already match (when an automation is set up after the fact)
export function enrollExisting(a) {
  let n = 0;
  for (const t of triggersOf(a)) {
    let ids = [];
    if (t.type === 'list_join') ids = all("SELECT c.id FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? AND c.status='subscribed'", Number(t.list_id)).map((r) => r.id);
    else if (t.type === 'tag_added') ids = all("SELECT id, tags FROM contacts WHERE status='subscribed' AND tags LIKE ?", `%${t.tag}%`).filter((r) => tagList(r.tags).some((x) => x.toLowerCase() === String(t.tag).trim().toLowerCase())).map((r) => r.id);
    else if (t.type === 'email_open') ids = all(`SELECT DISTINCT e.contact_id id FROM events e WHERE e.type='open' ${t.campaign_id ? 'AND e.campaign_id=' + Number(t.campaign_id) : ''}`).map((r) => r.id);
    else if (t.type === 'link_click') ids = all(`SELECT DISTINCT e.contact_id id FROM events e JOIN links l ON l.id=e.link_id WHERE e.type='click' ${t.campaign_id ? 'AND e.campaign_id=' + Number(t.campaign_id) : ''} ${t.url_contains ? "AND lower(l.url) LIKE '%' || lower(?) || '%'" : ''}`, ...(t.url_contains ? [t.url_contains] : [])).map((r) => r.id);
    for (const id of ids) if (enroll(a, id)) n++;
  }
  return n;
}

// ---------- statistics
export function automationStats(a) {
  const steps = safeJson(a.steps, []);
  const n = (sql, ...p) => get(sql, ...p).n;
  const status = (s) => n('SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status=?', a.id, s);
  const out = {
    enrolled: n('SELECT COUNT(*) n FROM enrollments WHERE automation_id=?', a.id), active: status('active'), completed: status('completed'), stopped: status('stopped'),
    ended: Object.fromEntries(all("SELECT COALESCE(ended_reason,'') r, COUNT(*) n FROM enrollments WHERE automation_id=? AND status<>'active' GROUP BY r", a.id).map((r) => [r.r || 'done', r.n])),
    steps: steps.map((s, i) => {
      const ev = (t) => n('SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE m.automation_id=? AND m.step_index=? AND e.type=?', a.id, i, t);
      return { index: i, type: stepType(s), waiting: n("SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status='active' AND step_index=?", a.id, i),
        sent: stepType(s) === 'email' ? n("SELECT COUNT(*) n FROM messages WHERE automation_id=? AND step_index=? AND status='sent'", a.id, i) : 0,
        opens: stepType(s) === 'email' ? ev('open') : 0, clicks: stepType(s) === 'email' ? ev('click') : 0 };
    }),
  };
  const flow = configOf(a).flow;
  if (flow) { try { const { map } = compileFlow(flow); out.nodes = Object.fromEntries(Object.entries(map).map(([id, idx]) => [id, out.steps[idx]])); } catch {} }   // the same numbers, per box in the builder
  return out;
}

// ---------- checking what the editor sends
export function cleanSteps(steps) {
  if (!Array.isArray(steps)) throw bad('The steps must be a list.');
  if (steps.length > 60) throw bad('An automation can have up to 60 steps.');
  const num = (v) => Math.max(0, Math.min(3650, Number(v) || 0));
  const act = (x, i, n) => {
    if (!x || x.do === 'continue' || !x.do) return { do: 'continue' };
    if (x.do === 'end') return { do: 'end' };
    if (x.do === 'goto') { const t = Number(x.step); if (!(t > i && t <= n)) throw bad(`Step ${i + 1}: “go to” must point to a later step.`); return { do: 'goto', step: t }; }
    throw bad(`Step ${i + 1} has an unknown action.`);
  };
  return steps.map((s, i) => {
    const t = stepType(s);
    if (!TYPES.includes(t)) throw bad(`Step ${i + 1} has an unknown type.`);
    if (t === 'email') return { type: 'email', mode: s.mode === 'text' ? 'text' : 'html', subject: String(s.subject || ''), preheader: String(s.preheader || ''), html: String(s.html || ''), text: String(s.text || ''), delay_days: num(s.delay_days), delay_hours: num(s.delay_hours), attach_ids: (Array.isArray(s.attach_ids) ? s.attach_ids : []).map(Number).filter((n) => n > 0).slice(0, 5), ...cleanReply(s), ...cleanSender(s) };
    if (t === 'wait') return { type: 'wait', delay_days: num(s.delay_days), delay_hours: num(s.delay_hours) };
    if (t === 'tag') return { type: 'tag', add: (s.add || []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 20), remove: (s.remove || []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 20) };
    if (t === 'list') return { type: 'list', add: Number(s.add) || null, remove: Number(s.remove) || null };
    if (t === 'end') return { type: 'end' };
    if (t === 'jump') { const to = Number(s.to); if (!(to > i && to <= steps.length)) throw bad(`Step ${i + 1}: a jump must point to a later step.`); return { type: 'jump', to }; }
    const r = s.rule || {};
    if (!RULE_KINDS.includes(r.kind)) throw bad(`Step ${i + 1}: choose what to check.`);
    return { type: 'condition', rule: { kind: r.kind, tag: String(r.tag || '').slice(0, 60), list_id: Number(r.list_id) || null, field: String(r.field || '').slice(0, 60), value: String(r.value || '').slice(0, 120), days: Number(r.days) || 7 }, then: act(s.then, i, steps.length), else: act(s.else, i, steps.length) };
  });
}
/** An email step's own From address and headers, kept only when set. The address is checked against the account on save. */
function cleanSender(s) {
  const from_addr = String(s.from_addr || '').trim().toLowerCase().slice(0, 200), headers = String(s.headers || '').trim();
  parseHeaders(headers);
  return { ...(from_addr ? { from_addr } : {}), ...(headers ? { headers } : {}) };
}
export function cleanConfig(c = {}) {
  const trig = (Array.isArray(c.triggers) ? c.triggers : []).slice(0, 10).map((t) => {
    switch (t.type) {
      case 'list_join': return { type: 'list_join', list_id: Number(t.list_id) || null };
      case 'tag_added': return { type: 'tag_added', tag: String(t.tag || '').trim().slice(0, 60) };
      case 'link_click': return { type: 'link_click', campaign_id: Number(t.campaign_id) || null, url_contains: String(t.url_contains || '').trim().slice(0, 200) };
      case 'email_open': return { type: 'email_open', campaign_id: Number(t.campaign_id) || null };
      case 'survey_answered': return { type: 'survey_answered', survey_id: Number(t.survey_id) || null, min_score: t.min_score === '' || t.min_score == null ? null : Number(t.min_score), max_score: t.max_score === '' || t.max_score == null ? null : Number(t.max_score) };
      case 'date': return { type: 'date', field: String(t.field || '').trim().slice(0, 60), offset_days: Math.max(-365, Math.min(365, Number(t.offset_days) || 0)), repeat: t.repeat === 'once' ? 'once' : 'yearly' };
      default: throw bad('Unknown trigger type.');
    }
  }).filter((t) => (t.type !== 'list_join' || t.list_id) && (t.type !== 'tag_added' || t.tag) && (t.type !== 'survey_answered' || t.survey_id) && (t.type !== 'date' || t.field));
  const goals = (Array.isArray(c.goals) ? c.goals : []).slice(0, 10).map((g) => (g.type === 'tag' ? { type: 'tag', tag: String(g.tag || '').trim().slice(0, 60) } : g.type === 'list' ? { type: 'list', list_id: Number(g.list_id) || null } : g.type === 'click' ? { type: 'click' } : null))
    .filter((g) => g && (g.type !== 'tag' || g.tag) && (g.type !== 'list' || g.list_id));
  return { triggers: trig, goals, reenroll: !!c.reenroll };   // the visual flow is added by the caller (see cleanFlow)
}


// ---------- the visual builder: a tree of steps (if/else branches that meet again) that is turned into the engine's list of steps
/** Check a flow sent by the editor. Every node has an id; a condition has a "yes" and a "no" list. */
export function cleanFlow(flow, state = { n: 0, ids: new Set() }, depth = 0) {
  if (!Array.isArray(flow)) throw bad('The flow must be a list of steps.');
  if (depth > 6) throw bad('Branches can go up to 6 levels deep.');
  return flow.map((n) => {
    if (!n || typeof n !== 'object') throw bad('A step is damaged.');
    if (++state.n > 60) throw bad('An automation can have up to 60 steps.');
    const t = stepType(n);
    if (!FLOW_TYPES.includes(t)) throw bad('A step has an unknown type.');
    let id = String(n.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
    if (!id || state.ids.has(id)) id = Math.random().toString(36).slice(2, 10);
    state.ids.add(id);
    if (t === 'condition') {
      const [c] = cleanSteps([{ type: 'condition', rule: n.rule }]);
      return { id, type: 'condition', rule: c.rule, yes: cleanFlow(n.yes || [], state, depth + 1), no: cleanFlow(n.no || [], state, depth + 1) };
    }
    const [c] = cleanSteps([n]);
    return { id, ...c };
  });
}

/**
 * Turn the tree into steps. map: node id -> index of its step. owner: step index -> node id (to keep people in the right place when the flow is edited).
 * A condition becomes: [if] [yes steps] [jump over the no steps] [no steps]. A branch with nothing in it is simply skipped.
 */
export function compileFlow(flow) {
  const steps = [], owner = [], map = {};
  const put = (step, id) => { steps.push(step); owner.push(id); return steps.length - 1; };
  const seq = (list) => {
    for (const n of list) {
      if (n.type !== 'condition') { const { id, ...rest } = n; map[id] = put(rest, id); continue; }
      const ci = put({ type: 'condition', rule: n.rule, then: { do: 'continue' }, else: { do: 'continue' } }, n.id);
      map[n.id] = ci;
      seq(n.yes);
      let ji = -1;
      if (n.yes.length && n.no.length) ji = put({ type: 'jump', to: 0 }, n.id);
      const noStart = steps.length;
      seq(n.no);
      const after = steps.length;
      if (n.yes.length && n.no.length) { steps[ci].else = { do: 'goto', step: noStart }; steps[ji].to = after; }
      else if (n.yes.length) steps[ci].else = { do: 'goto', step: after };      // nothing for "no": skip the yes steps
      else if (n.no.length) steps[ci].then = { do: 'goto', step: after };       // nothing for "yes": skip the no steps
    }
  };
  seq(flow);
  return { steps, owner, map };
}

/** Read steps made before the visual builder (or through the API) as a tree. Returns null when they use jumps that a tree cannot show. */
export function decompileSteps(steps) {
  const owner = new Array(steps.length).fill(null);
  const range = (lo, hi) => {
    const out = []; let i = lo;
    while (i < hi) {
      const s = steps[i], t = stepType(s), id = 's' + i; // stable ids, so the same steps always give the same boxes
      if (t === 'jump') return null;
      if (t !== 'condition') { owner[i] = id; out.push({ id, ...s }); i++; continue; }
      owner[i] = id;
      const th = s.then || { do: 'continue' }, el = s.else || { do: 'continue' }, mk = (yes, no) => ({ id, type: 'condition', rule: s.rule, yes, no });
      const endNode = (side) => ({ id: 'e' + i + side, type: 'end' });
      if (th.do === 'continue' && el.do === 'continue') { out.push(mk([], [])); i++; }
      else if (th.do === 'continue' && el.do === 'goto') { const x = Number(el.step); if (!(x > i && x <= hi)) return null; const sub = range(i + 1, x); if (!sub) return null; out.push(mk(sub, [])); i = x; }
      else if (th.do === 'goto' && el.do === 'continue') { const x = Number(th.step); if (!(x > i && x <= hi)) return null; const sub = range(i + 1, x); if (!sub) return null; out.push(mk([], sub)); i = x; }
      else if (th.do === 'end' && el.do === 'continue') { out.push(mk([endNode('y')], [])); i++; }
      else if (th.do === 'continue' && el.do === 'end') { out.push(mk([], [endNode('n')])); i++; }
      else if (th.do === 'end' && el.do === 'end') { out.push(mk([endNode('y')], [endNode('n')])); i++; }
      else return null;
    }
    return out;
  };
  const flow = range(0, steps.length);
  return flow ? { flow, owner } : null;
}

/** Emails already waiting to go out follow their step to its new place, or are dropped if it was removed. */
export function remapMessages(automationId, oldOwner, newMap) {
  for (const m of all('SELECT id, step_index, status FROM messages WHERE automation_id=?', automationId)) {
    const to = newMap[oldOwner[m.step_index]], waiting = m.status === 'queued' || m.status === 'held';
    if (to === undefined) { if (waiting) run("UPDATE messages SET status='skipped', error='That step was removed' WHERE id=?", m.id); }
    else if (to !== m.step_index) run('UPDATE messages SET step_index=? WHERE id=?', to, m.id);
  }
}

/** After the steps were rearranged, move people who are part-way through to the same step as before. */
export function remapEnrollments(automationId, oldOwner, newMap) {
  for (const e of all("SELECT id, step_index FROM enrollments WHERE automation_id=? AND status='active'", automationId)) {
    let j = e.step_index, to;
    for (; j < oldOwner.length; j++) { const idx = newMap[oldOwner[j]]; if (idx !== undefined) { to = idx; break; } }     // a removed step: carry on from the next one that is still there
    if (to === undefined) run("UPDATE enrollments SET status='completed', ended_reason='done' WHERE id=?", e.id);
    else if (to !== e.step_index) run('UPDATE enrollments SET step_index=? WHERE id=?', to, e.id);
  }
}
