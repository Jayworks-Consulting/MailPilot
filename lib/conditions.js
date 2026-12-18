// Conditional content: show a block only to some people.
//
//   {{#if tag = vip}} Thanks for being a VIP. {{#elseif plan = pro}} Try Pro. {{#else}} Join us. {{/if}}
//
// A condition is one or more tests joined by "and" / "or" ("and" binds tighter; no brackets). A test is:
//   field                         the field is filled in            (first_name, company, plan ...)
//   field = value   is   is not   !=   contains   not contains   starts with   ends with   >  >=  <  <=
//   field is empty   |   field is set
// Special fields: "tag" (is one of their tags), "list" (is on a list with that name), "email", "first_name", "last_name".
// Words are compared without caring about capitals. Numbers compare as numbers when both sides are numbers, else as text.
// This is a fixed set of comparisons, not a programming language: nothing a template says can run code or reach other data.
import { all } from './db.js';

const TAG_RE = /\{\{\s*(#if|#elseif|#else|\/if)\b([^}]*)\}\}/gi;
const MAX_DEPTH = 5, MAX_BLOCKS = 40;

// an HTML editor writes > as &gt; and a space as &nbsp;; a condition should still read
const plain = (x) => String(x).replace(/&nbsp;|\u00a0/g, ' ').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

/** Split a template into a tree. Returns { nodes } or { error }. */
function parse(src) {
  const root = { kind: 'root', branches: [{ cond: null, nodes: [] }] }, stack = [root];
  let last = 0, blocks = 0, m;
  TAG_RE.lastIndex = 0;
  const push = (n) => { const top = stack[stack.length - 1]; top.branches[top.branches.length - 1].nodes.push(n); };
  while ((m = TAG_RE.exec(src))) {
    if (m.index > last) push({ kind: 'text', text: src.slice(last, m.index) });
    last = TAG_RE.lastIndex;
    const tag = m[1].toLowerCase(), arg = plain(m[2]).trim(), top = stack[stack.length - 1];
    if (tag === '#if') {
      if (!arg) return { error: 'An “if” has no condition.' };
      if (++blocks > MAX_BLOCKS) return { error: `There are more than ${MAX_BLOCKS} “if” blocks in one email.` };
      if (stack.length > MAX_DEPTH) return { error: `“if” blocks are nested more than ${MAX_DEPTH} deep.` };
      const node = { kind: 'if', branches: [{ cond: arg, nodes: [] }] };
      push(node); stack.push(node);
    } else if (tag === '#elseif' || tag === '#else') {
      if (top === root) return { error: `A “${tag.slice(1)}” has no “if” before it.` };
      if (top.branches[top.branches.length - 1].cond === 'else') return { error: 'Something comes after “else”. “else” must be last.' };
      if (tag === '#elseif' && !arg) return { error: 'An “elseif” has no condition.' };
      top.branches.push({ cond: tag === '#else' ? 'else' : arg, nodes: [] });
    } else {
      if (top === root) return { error: 'A “/if” has no “if” before it.' };
      stack.pop();
    }
  }
  if (last < src.length) push({ kind: 'text', text: src.slice(last) });
  if (stack.length > 1) return { error: 'An “if” is never closed. Add {{/if}} after it.' };
  return { nodes: root.branches[0].nodes };
}

/** Plain-words problems with the conditions in a piece of text (empty list when it is fine). */
export function checkConditionals(src) {
  const s = String(src ?? '');
  if (!/\{\{\s*#if\b|\{\{\s*\/if\b|\{\{\s*#else/i.test(s)) return [];
  const p = parse(s);
  if (p.error) return [p.error];
  const out = [];
  const walk = (nodes) => { for (const n of nodes) if (n.kind === 'if') for (const b of n.branches) { if (b.cond !== 'else') { const e = conditionError(b.cond); if (e) out.push(e); } walk(b.nodes); } };
  walk(p.nodes);
  return [...new Set(out)];
}

const OPS = [
  ['is not empty', 'set'], ['is not set', 'empty'], ['is not', 'ne'], ['does not contain', 'ncontains'], ['not contains', 'ncontains'], ['starts with', 'starts'], ['ends with', 'ends'],
  ['is empty', 'empty'], ['is set', 'set'], ['contains', 'contains'], ['!=', 'ne'], ['>=', 'gte'], ['<=', 'lte'], ['=', 'eq'], ['>', 'gt'], ['<', 'lt'], ['is', 'eq'],
];
const unquote = (v) => { v = v.trim(); return /^(["“”']).*\1$|^[“"].*[”"]$/.test(v) && v.length >= 2 ? v.slice(1, -1).trim() : v; };

/** One test, like `plan = pro`, as { key, op, value }. */
function parseTest(text) {
  const t = text.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  let best = null;
  for (const [word, op] of OPS) {
    const symbolic = !/^[a-z]/.test(word);
    const re = symbolic ? new RegExp(`\\s*${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*`) : new RegExp(`\\s${word.replace(/ /g, '\\s+')}(?:\\s|$)`);
    const m = re.exec(lower);
    if (m && (!best || m.index < best.index || (m.index === best.index && m[0].length > best.len))) best = { index: m.index, len: m[0].length, op };
  }
  if (!best) return /^[a-zA-Z0-9_]+$/.test(t) ? { key: t.toLowerCase(), op: 'set', value: '' } : null;
  const key = t.slice(0, best.index).trim().toLowerCase(), value = unquote(t.slice(best.index + best.len));
  if (!/^[a-z0-9_]+$/.test(key)) return null;
  if (!['empty', 'set'].includes(best.op) && value === '') return null;
  return { key, op: best.op, value };
}
/** `a = 1 and b = 2 or c = 3` as [[test, test], [test]] (an "or" of "and"s). */
function parseCondition(cond) {
  const groups = String(cond).split(/\s+or\s+/i).map((g) => g.split(/\s+and\s+/i).map(parseTest));
  return groups.some((g) => g.some((t) => !t)) ? null : groups;
}
function conditionError(cond) {
  return parseCondition(cond) ? '' : `Could not read the condition “${String(cond).trim().slice(0, 60)}”. Write it like: plan = pro, or tag = vip, or city is not Lagos.`;
}

const num = (v) => (String(v).trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
function check(test, data) {
  const { key, op, value } = test;
  const lc = (x) => String(x ?? '').trim().toLowerCase();
  if (key === 'tag' || key === 'tags') {
    const have = lc(data.tags).split(',').map((x) => x.trim()).filter(Boolean), want = lc(value);
    if (op === 'set') return have.length > 0; if (op === 'empty') return have.length === 0;
    const has = have.includes(want);
    return op === 'eq' || op === 'contains' ? has : op === 'ne' || op === 'ncontains' ? !has : false;
  }
  if (key === 'list' || key === 'lists') {
    const have = lc(data.lists).split('\n').map((x) => x.trim()).filter(Boolean), want = lc(value);
    if (op === 'set') return have.length > 0; if (op === 'empty') return have.length === 0;
    const has = have.includes(want);
    return op === 'eq' || op === 'contains' ? has : op === 'ne' || op === 'ncontains' ? !has : false;
  }
  const v = lc(data[key]), w = lc(value);
  switch (op) {
    case 'set': return v !== '';
    case 'empty': return v === '';
    case 'eq': return v === w;
    case 'ne': return v !== w;
    case 'contains': return v.includes(w);
    case 'ncontains': return !v.includes(w);
    case 'starts': return v.startsWith(w);
    case 'ends': return v.endsWith(w);
    default: {
      const a = num(v), b = num(w);
      const c = a !== null && b !== null ? a - b : v < w ? -1 : v > w ? 1 : 0;
      if (a === null && v === '') return false;                                  // "seats > 5" is false when seats is empty
      return op === 'gt' ? c > 0 : op === 'gte' ? c >= 0 : op === 'lt' ? c < 0 : c <= 0;
    }
  }
}
export function conditionHolds(cond, data) {
  const groups = parseCondition(cond);
  return !!groups && groups.some((g) => g.every((t) => check(t, data)));
}

/** The contact's list names, one per line, found only when a condition asks. */
export function listNamesOf(contactId) {
  if (!contactId) return '';
  return all('SELECT l.name FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=? ORDER BY l.name', contactId).map((r) => r.name).join('\n');
}

/**
 * Keep the branch that applies to this person and drop the rest. `data` is what the merge tags use, with `tags` and `lists`.
 * A template that cannot be read has its condition tags removed (so a preview still shows something) and is refused at send time
 * by checkConditionals, so nobody outside the team ever receives both versions.
 */
export function expandConditionals(src, data) {
  const s = String(src ?? '');
  if (!/\{\{\s*#if\b|\{\{\s*\/if\b|\{\{\s*#else/i.test(s)) return s;
  const p = parse(s);
  const render = (nodes) => nodes.map((n) => {
    if (n.kind === 'text') return n.text;
    for (const b of n.branches) if (b.cond === 'else' || conditionHolds(b.cond, data)) return render(b.nodes);
    return '';
  }).join('');
  if (p.error) return s.replace(/\{\{\s*(?:#if|#elseif|#else|\/if)\b[^}]*\}\}/gi, '');
  return render(p.nodes);
}
