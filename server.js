import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { db, all, get, run, tx, now, getSetting, setSetting, suppress, unsuppress, outboxDir, closeAllDbs, maintenance, DATA_DIR, currentWs, inWorkspace, workspaceExists, listWorkspaces, createWorkspace, updateWorkspace, workspaceDb } from './lib/db.js';
import { checkDomain, verifyMany } from './lib/deliverability.js';
import { scanAll, applyBounce } from './lib/bounces.js';
import { checkTargets } from './lib/blocklist.js';
import { discover } from './lib/autoconfig.js';
import { popList, popGet, popTest } from './lib/pop3.js';
import { segmentContacts } from './lib/segments.js';
import { spamScore } from './lib/spam.js';
import { buildReport, rangeFromQuery } from './lib/report.js';
import { contentHash, approvalState, approvalRounds, requestApproval, manualApprove, markSeen, hasUnseen, decide } from './lib/approvals.js';
import { approvalPage } from './lib/approvalPage.js';
import net from 'node:net';
import { backupArchive, backupStatus, startBackups } from './lib/backup.js';
import { restoreArchive } from './lib/restore.js';
import { buildEmail, analyze, newToken, SAMPLE_CONTACT, safeJson, esc } from './lib/render.js';
import { sendMail, verifyAccount, dropTransport, friendlyError } from './lib/mail.js';
import { sendTimeInfo, onAuthFailure, clearAuthError, recheckAccount, startWorker, startCampaign, notifyOwner, resolveAudience, enrollInAutomations, baseUrl, delayMs, warmupDay, warmupCap, effectiveCap, sentToday } from './lib/worker.js';

const PORT = Number(process.env.PORT) || 3417;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MASK = '••••••••';

// ---------- helpers ----------
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type + (type.startsWith('text') || type === 'application/json' ? '; charset=utf-8' : ''), 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > 30e6) { reject(new Error('Body too large')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});
const readBinary = (req, max) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('That file is too large to restore here.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});
const isEmail = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(s);
const cleanAccount = (a) => ({ ...a, pass: a.pass ? MASK : '', warmup_day: warmupDay(a), warmup_cap: warmupCap(a), effective_cap: effectiveCap(a), sent_today: sentToday(a.id) });

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}
const csvCell = (v) => { v = String(v ?? ''); return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const snake = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function importContacts({ csv, listId, newListName, tags }) {
  const rows = parseCSV(csv);
  if (!rows.length) throw new Error('No rows found. Paste a list of emails or a CSV with an "email" column.');
  let header = null;
  if (!rows[0].some((c) => c.includes('@'))) header = rows.shift().map(snake);
  const col = (names) => header ? header.findIndex((h) => names.includes(h)) : -1;
  let ie = header ? col(['email', 'e_mail', 'email_address', 'emailaddress', 'mail']) : -1;
  if (header && ie < 0) throw new Error('Could not find an "email" column in the header row.');
  const ifn = col(['first_name', 'firstname', 'fname', 'first', 'given_name']);
  const iln = col(['last_name', 'lastname', 'lname', 'last', 'surname', 'family_name']);
  const iname = col(['name', 'full_name', 'fullname']);
  const itags = col(['tags', 'tag']);
  const used = new Set([ie, ifn, iln, iname, itags]);
  const res = { added: 0, updated: 0, invalid: 0, duplicates: 0, skippedUnsubscribed: 0, suppressed: 0, invalidSamples: [] };
  const sup = new Set(all('SELECT email FROM suppressions').map((r) => r.email.toLowerCase()));
  const seen = new Set();
  const touched = [];
  let lid = listId ? Number(listId) : null;
  tx(() => {
    if (!lid && newListName) lid = Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', newListName.trim(), now()).lastInsertRowid);
    for (const r of rows) {
      let email = (header ? r[ie] : r.find((c) => c.includes('@')) ?? r[0] ?? '').trim().toLowerCase();
      const m = email.match(/<([^>]+)>/); if (m) email = m[1];
      if (!isEmail(email)) { res.invalid++; if (res.invalidSamples.length < 5) res.invalidSamples.push(email || '(blank)'); continue; }
      if (sup.has(email)) { res.suppressed++; continue; }
      if (seen.has(email)) { res.duplicates++; continue; }
      seen.add(email);
      let fn = ifn >= 0 ? (r[ifn] || '').trim() : '', ln = iln >= 0 ? (r[iln] || '').trim() : '';
      if (iname >= 0 && !fn && !ln) { const parts = (r[iname] || '').trim().split(/\s+/); fn = parts.shift() || ''; ln = parts.join(' '); }
      const fields = {};
      if (header) header.forEach((h, i) => { if (!used.has(i) && h && (r[i] || '').trim()) fields[h] = r[i].trim(); });
      const rowTags = [tags, itags >= 0 ? r[itags] : ''].filter(Boolean).join(',').split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
      const ex = get('SELECT * FROM contacts WHERE email=?', email);
      let cid;
      if (ex) {
        cid = ex.id;
        const mf = { ...safeJson(ex.fields, {}), ...fields };
        const mt = [...new Set([...(ex.tags || '').split(',').map((t) => t.trim()).filter(Boolean), ...rowTags])].join(',');
        run('UPDATE contacts SET first_name=?, last_name=?, fields=?, tags=? WHERE id=?', fn || ex.first_name, ln || ex.last_name, JSON.stringify(mf), mt, cid);
        res.updated++;
        if (ex.status !== 'subscribed') { res.skippedUnsubscribed++; continue; }
      } else {
        cid = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,tags,created_at) VALUES(?,?,?,?,?,?)',
          email, fn, ln, JSON.stringify(fields), [...new Set(rowTags)].join(','), now()).lastInsertRowid);
        res.added++;
      }
      if (lid) { run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', lid, cid); touched.push(cid); }
    }
  });
  if (lid && touched.length) enrollInAutomations(lid, touched);
  res.listId = lid;
  return res;
}

function campaignStats(id) {
  const q = (sql, ...p) => get(sql, ...p).n;
  const sent = q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", id);
  const stats = {
    total: q('SELECT COUNT(*) n FROM messages WHERE campaign_id=?', id),
    queued: q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('queued','held')", id),
    held: q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='held'", id),
    sent,
    failed: q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('failed')", id),
    bounced: q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='bounced'", id),
    opens: q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='open'", id),
    clicks: q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='click'", id),
    unsubs: q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='unsub'", id),
    complaints: q("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='complaint'", id),
  };
  const variants = {};
  for (const v of ['A', 'B']) {
    const s = q("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent' AND variant=?", id, v);
    if (!s) continue;
    variants[v] = { sent: s, opens: q("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type='open' AND m.variant=?", id, v) };
  }
  stats.variants = variants;
  return stats;
}

// ---------- IMAP inbox ----------
async function withImap(acc, fn) {
  if (!acc.imap_host) throw new Error('This account has no incoming (IMAP) server set. Add one in Settings.');
  const client = new ImapFlow({
    host: acc.imap_host, port: acc.imap_port || 993, secure: !!acc.imap_secure,
    auth: { user: acc.user, pass: acc.pass }, logger: false,
  });
  client.on('error', () => {});
  await client.connect();
  try { return await fn(client); } finally { await client.logout().catch(() => {}); }
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });
const need = (v, msg) => { if (!v) { const e = new Error(msg); e.status = 400; throw e; } return v; };

// settings
route('GET', '/api/settings', () => ({
  base_url: baseUrl(), company_address: getSetting('company_address'), alert_email: getSetting('alert_email'), data_dir: DATA_DIR, port: PORT,
}));
route('PUT', '/api/settings', ({ body }) => {
  if (body.base_url !== undefined) setSetting('base_url', body.base_url.trim().replace(/\/$/, ''));
  if (body.company_address !== undefined) setSetting('company_address', body.company_address.trim());
  if (body.alert_email !== undefined) setSetting('alert_email', body.alert_email.trim());
  return { ok: true };
});

// accounts
route('GET', '/api/alerts', () => all("SELECT id, name, auth_error, auth_error_at, in_error FROM accounts WHERE COALESCE(auth_error,'')<>'' OR COALESCE(in_error,'')<>''")
  .flatMap((a) => [a.auth_error && { account_id: a.id, name: a.name, level: 'error', message: a.auth_error, at: a.auth_error_at }, a.in_error && { account_id: a.id, name: a.name, level: 'warn', message: 'Incoming mail: ' + a.in_error }]).filter(Boolean));
route('GET', '/api/accounts', () => all('SELECT * FROM accounts ORDER BY id').map(cleanAccount));
const accFields = ['name', 'type', 'host', 'port', 'secure', 'user', 'pass', 'from_name', 'from_email', 'reply_to', 'imap_host', 'imap_port', 'imap_secure', 'per_minute', 'daily_limit', 'warmup', 'in_type'];
route('POST', '/api/accounts', ({ body }) => {
  need(body.name, 'Give the account a name.');
  if (body.type !== 'sink') need(isEmail(body.from_email || ''), 'Enter a valid "From" email address.');
  const vals = accFields.map((f) => (body[f] === undefined ? null : typeof body[f] === 'boolean' ? +body[f] : body[f]));
  const r = run(`INSERT INTO accounts(${accFields.join(',')},created_at) VALUES(${accFields.map(() => '?').join(',')},?)`, ...vals, now());
  if (body.warmup) run('UPDATE accounts SET warmup_start=? WHERE id=?', now(), r.lastInsertRowid);
  return get('SELECT * FROM accounts WHERE id=?', r.lastInsertRowid);
});
route('PUT', '/api/accounts/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM accounts WHERE id=?', params.id), 'Not found');
  if (body.pass === MASK || body.pass === undefined) body.pass = cur.pass;
  const vals = accFields.map((f) => (body[f] === undefined ? cur[f] : typeof body[f] === 'boolean' ? +body[f] : body[f]));
  run(`UPDATE accounts SET ${accFields.map((f) => f + '=?').join(',')} WHERE id=?`, ...vals, params.id);
  if (body.warmup && !cur.warmup) run('UPDATE accounts SET warmup_start=? WHERE id=?', now(), params.id);
  dropTransport(Number(params.id));
  if (['host', 'port', 'user', 'pass', 'secure'].some((k) => body[k] !== undefined && String(body[k]) !== String(cur[k]))) recheckAccount(Number(params.id)).catch(() => {});
  return { ok: true };
});
route('DELETE', '/api/accounts/:id', ({ params }) => { run('DELETE FROM accounts WHERE id=?', params.id); dropTransport(Number(params.id)); return { ok: true }; });
route('POST', '/api/accounts/discover', async ({ body }) => discover(body.email));
route('POST', '/api/accounts/:id/test', async ({ params }) => {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', params.id), 'Not found');
  const out = await verifyAccount(acc);
  if (acc.type === 'sink') return out;
  if (out.ok) clearAuthError(acc.id); else if (out.auth) onAuthFailure(acc, out.message);
  if (out.ok && acc.type === 'smtp' && acc.imap_host) {
    const kind = acc.in_type === 'pop3' ? 'POP3' : 'IMAP';
    try {
      if (acc.in_type === 'pop3') await popTest(acc); else await withImap(acc, async () => {});
      run("UPDATE accounts SET in_error='' WHERE id=?", acc.id);
      out.message += ` Incoming mail (${kind}) also works.`;
    } catch (e) {
      const msg = friendlyError(e);
      run('UPDATE accounts SET in_error=? WHERE id=?', msg, acc.id);
      out.ok = false; out.incoming_failed = true; out.message = `Sending works, but incoming mail (${kind}) failed: ${msg}`;
    }
  }
  return out;
});

// lists
route('GET', '/api/lists', () => all(`SELECT l.*, (SELECT COUNT(*) FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=l.id AND c.status='subscribed') AS subscribed,
  (SELECT COUNT(*) FROM list_members lm WHERE lm.list_id=l.id) AS total FROM lists l ORDER BY l.name`));
route('POST', '/api/lists', ({ body }) => ({ id: Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', need(body.name?.trim(), 'Name required'), now()).lastInsertRowid) }));
route('PUT', '/api/lists/:id', ({ params, body }) => { run('UPDATE lists SET name=? WHERE id=?', need(body.name?.trim(), 'Name required'), params.id); return { ok: true }; });
route('DELETE', '/api/lists/:id', ({ params }) => { run('DELETE FROM lists WHERE id=?', params.id); return { ok: true }; });

// contacts
function contactWhere(q) {
  const where = ['1=1'], p = [];
  if (q.q) { where.push('(c.email LIKE ? OR c.first_name LIKE ? OR c.last_name LIKE ? OR c.tags LIKE ?)'); const s = `%${q.q}%`; p.push(s, s, s, s); }
  if (q.list) { where.push('c.id IN (SELECT contact_id FROM list_members WHERE list_id=?)'); p.push(q.list); }
  if (q.status) { where.push('c.status=?'); p.push(q.status); }
  return { where: where.join(' AND '), p };
}
route('GET', '/api/contacts', ({ query }) => {
  const { where, p } = contactWhere(query);
  const limit = Math.min(Number(query.limit) || 50, 500), offset = (Math.max(Number(query.page) || 1, 1) - 1) * limit;
  const total = get(`SELECT COUNT(*) n FROM contacts c WHERE ${where}`, ...p).n;
  const rows = all(`SELECT c.*, (SELECT group_concat(list_id) FROM list_members WHERE contact_id=c.id) AS list_ids FROM contacts c WHERE ${where} ORDER BY c.id DESC LIMIT ? OFFSET ?`, ...p, limit, offset);
  return { total, rows: rows.map((r) => ({ ...r, fields: safeJson(r.fields, {}), list_ids: r.list_ids ? r.list_ids.split(',').map(Number) : [] })) };
});
route('POST', '/api/contacts', ({ body }) => {
  const email = (body.email || '').trim().toLowerCase();
  need(isEmail(email), 'That email address does not look valid.');
  if (get('SELECT 1 x FROM contacts WHERE email=?', email)) { const e = new Error('That contact already exists.'); e.status = 409; throw e; }
  const id = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,tags,created_at) VALUES(?,?,?,?,?,?)',
    email, body.first_name || '', body.last_name || '', JSON.stringify(body.fields || {}), body.tags || '', now()).lastInsertRowid);
  for (const l of body.list_ids || []) run('INSERT OR IGNORE INTO list_members VALUES(?,?)', l, id);
  for (const l of body.list_ids || []) enrollInAutomations(l, [id]);
  return { id };
});
route('PUT', '/api/contacts/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM contacts WHERE id=?', params.id), 'Not found');
  run('UPDATE contacts SET first_name=?, last_name=?, fields=?, tags=?, status=? WHERE id=?',
    body.first_name ?? cur.first_name, body.last_name ?? cur.last_name, JSON.stringify(body.fields ?? safeJson(cur.fields, {})), body.tags ?? cur.tags, body.status ?? cur.status, params.id);
  if (body.status && body.status !== cur.status) { if (body.status === 'subscribed') unsuppress(cur.email); else suppress(cur.email, body.status === 'bounced' ? 'bounce' : 'unsubscribe'); }
  if (body.list_ids) {
    const before = new Set(all('SELECT list_id FROM list_members WHERE contact_id=?', params.id).map((r) => r.list_id));
    run('DELETE FROM list_members WHERE contact_id=?', params.id);
    for (const l of body.list_ids) { run('INSERT OR IGNORE INTO list_members VALUES(?,?)', l, params.id); if (!before.has(l)) enrollInAutomations(l, [Number(params.id)]); }
  }
  return { ok: true };
});
route('POST', '/api/contacts/import', ({ body }) => importContacts(body));
route('POST', '/api/contacts/bulk', ({ body }) => {
  const ids = need(body.ids?.length ? body.ids : null, 'Select at least one contact.');
  const ph = ids.map(() => '?').join(',');
  switch (body.action) {
    case 'delete': run(`DELETE FROM contacts WHERE id IN (${ph})`, ...ids); break;
    case 'unsubscribe': run(`UPDATE contacts SET status='unsubscribed' WHERE id IN (${ph})`, ...ids); all(`SELECT email FROM contacts WHERE id IN (${ph})`, ...ids).forEach((r) => suppress(r.email, 'unsubscribe')); break;
    case 'resubscribe': run(`UPDATE contacts SET status='subscribed' WHERE id IN (${ph})`, ...ids); all(`SELECT email FROM contacts WHERE id IN (${ph})`, ...ids).forEach((r) => unsuppress(r.email)); break;
    case 'addList': for (const i of ids) run('INSERT OR IGNORE INTO list_members VALUES(?,?)', body.listId, i); enrollInAutomations(Number(body.listId), ids); break;
    case 'removeList': run(`DELETE FROM list_members WHERE list_id=? AND contact_id IN (${ph})`, body.listId, ...ids); break;
    default: need(false, 'Unknown action');
  }
  return { ok: true };
});
route('GET', '/api/contacts/export', ({ query }) => {
  const { where, p } = contactWhere(query);
  const rows = all(`SELECT c.* FROM contacts c WHERE ${where} ORDER BY c.id`, ...p);
  const keys = [...new Set(rows.flatMap((r) => Object.keys(safeJson(r.fields, {}))))];
  const lines = [['email', 'first_name', 'last_name', 'status', 'tags', ...keys].join(',')];
  for (const r of rows) { const f = safeJson(r.fields, {}); lines.push([r.email, r.first_name, r.last_name, r.status, r.tags, ...keys.map((k) => f[k])].map(csvCell).join(',')); }
  return { __raw: lines.join('\r\n'), type: 'text/csv', filename: 'contacts.csv' };
});

// templates
route('GET', '/api/templates', () => all('SELECT * FROM templates ORDER BY id DESC'));
route('POST', '/api/templates', ({ body }) => ({ id: Number(run('INSERT INTO templates(name,mode,subject,html,text,created_at) VALUES(?,?,?,?,?,?)', need(body.name?.trim(), 'Name required'), body.mode || 'html', body.subject || '', body.html || '', body.text || '', now()).lastInsertRowid) }));
route('PUT', '/api/templates/:id', ({ params, body }) => { run('UPDATE templates SET name=?, mode=?, subject=?, html=?, text=? WHERE id=?', body.name, body.mode || 'html', body.subject || '', body.html || '', body.text || '', params.id); return { ok: true }; });
route('DELETE', '/api/templates/:id', ({ params }) => { run('DELETE FROM templates WHERE id=?', params.id); return { ok: true }; });

// preview + analysis
route('POST', '/api/preview', ({ body }) => {
  let contact = SAMPLE_CONTACT;
  if (body.contact_id) contact = get('SELECT * FROM contacts WHERE id=?', body.contact_id) || SAMPLE_CONTACT;
  const tpl = { mode: body.mode, subject: body.subject || '', subject_b: body.subject_b || '', preheader: body.preheader || '', html: body.html || '', text: body.text || '' };
  const built = buildEmail(tpl, contact, { preview: true, address: getSetting('company_address') });
  const acc = body.account_id ? get('SELECT from_email FROM accounts WHERE id=?', body.account_id) : null;
  const spam = spamScore({ mode: tpl.mode, subject: built.subject, html: tpl.html, text: tpl.text, fromEmail: acc?.from_email || '', address: getSetting('company_address') });
  return { subject: built.subject, html: built.html, text: built.text, warnings: analyze(tpl), spam, bytes: Buffer.byteLength(built.html || built.text || '') };
});

// campaigns
const campFields = ['name', 'account_id', 'subject', 'subject_b', 'preheader', 'mode', 'html', 'text', 'track_opens', 'track_clicks', 'ab_auto', 'ab_pct', 'ab_hours', 'send_optimized'];
const CAMP_DEF = { track_opens: 1, track_clicks: 1, mode: 'html', account_id: null, ab_auto: 0, ab_pct: 20, ab_hours: 4, send_optimized: 0 };
route('GET', '/api/campaigns', () => all('SELECT id,name,subject,mode,status,scheduled_at,created_at,sent_at,require_approval FROM campaigns ORDER BY id DESC').map(({ require_approval, ...c }) => ({
  ...c, stats: campaignStats(c.id),
  approval: require_approval ? approvalState(get('SELECT * FROM campaigns WHERE id=?', c.id)) : 'none', approval_new: !!require_approval && hasUnseen(c.id),
})));
route('POST', '/api/campaigns', ({ body }) => {
  const vals = campFields.map((f) => (body[f] === undefined ? (f in CAMP_DEF ? CAMP_DEF[f] : '') : typeof body[f] === 'boolean' ? +body[f] : body[f]));
  const r = run(`INSERT INTO campaigns(${campFields.join(',')},audience,created_at) VALUES(${campFields.map(() => '?').join(',')},?,?)`, ...vals, JSON.stringify(body.audience || {}), now());
  return { id: Number(r.lastInsertRowid) };
});
route('GET', '/api/campaigns/:id', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  return { ...c, audience: safeJson(c.audience, {}), stats: campaignStats(c.id), approval: approvalState(c) };
});
route('PUT', '/api/campaigns/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  if (!['draft', 'scheduled'].includes(cur.status)) need(false, 'Only drafts and scheduled campaigns can be edited. Duplicate it to make changes.');
  const vals = campFields.map((f) => (body[f] === undefined ? cur[f] : typeof body[f] === 'boolean' ? +body[f] : body[f]));
  run(`UPDATE campaigns SET ${campFields.map((f) => f + '=?').join(',')}, audience=? WHERE id=?`, ...vals, JSON.stringify(body.audience ?? safeJson(cur.audience, {})), params.id);
  return { ok: true };
});
route('DELETE', '/api/campaigns/:id', ({ params }) => { run('DELETE FROM events WHERE campaign_id=?', params.id); run('DELETE FROM messages WHERE campaign_id=?', params.id); run('DELETE FROM campaigns WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/campaigns/:id/duplicate', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const r = run(`INSERT INTO campaigns(name,account_id,subject,subject_b,preheader,mode,html,text,audience,track_opens,track_clicks,ab_auto,ab_pct,ab_hours,send_optimized,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    c.name + ' (copy)', c.account_id, c.subject, c.subject_b, c.preheader, c.mode, c.html, c.text, c.audience, c.track_opens, c.track_clicks, c.ab_auto, c.ab_pct, c.ab_hours, c.send_optimized, now());
  return { id: Number(r.lastInsertRowid) };
});
route('POST', '/api/campaigns/:id/send', ({ params, body }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  if (!['draft', 'scheduled'].includes(c.status)) need(false, 'This campaign was already sent or is sending.');
  const n = resolveAudience(c.audience).length;
  need(n > 0, 'Your audience has no subscribed contacts. Pick a list with contacts.');
  startCampaign(c.id, body.scheduled_at ? Number(body.scheduled_at) : null);
  return { ok: true, recipients: n };
});
route('POST', '/api/campaigns/:id/pause', ({ params }) => { run("UPDATE campaigns SET status='paused' WHERE id=? AND status='sending'", params.id); return { ok: true }; });
route('POST', '/api/campaigns/:id/resume', ({ params }) => { run("UPDATE campaigns SET status='sending', pause_reason=CASE WHEN COALESCE(pause_reason,'')='' THEN '' ELSE 'override' END WHERE id=? AND status='paused'", params.id); return { ok: true }; });
route('POST', '/api/campaigns/:id/cancel', ({ params }) => {
  run("UPDATE messages SET status='skipped', error='Campaign cancelled' WHERE campaign_id=? AND status IN ('queued','held')", params.id);
  run("UPDATE campaigns SET status=CASE WHEN status='scheduled' THEN 'draft' ELSE 'sent' END, sent_at=? WHERE id=? AND status IN ('sending','paused','scheduled')", now(), params.id);
  return { ok: true };
});
route('GET', '/api/campaigns/:id/report', ({ params }) => {
  const id = params.id;
  const links = all(`SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) unique_clicks FROM events e JOIN links l ON l.id=e.link_id WHERE e.campaign_id=? AND e.type='click' GROUP BY l.id ORDER BY clicks DESC`, id);
  const messages = all(`SELECT m.id, m.status, m.error, m.variant, m.sent_at, c.email,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='open') opens,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='click') clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.campaign_id=? ORDER BY m.id DESC LIMIT 500`, id);
  return { links, messages };
});
route('POST', '/api/audience/besttimes', ({ body }) => sendTimeInfo(body));
route('POST', '/api/audience/count', ({ body }) => ({ count: resolveAudience(body).length }));

// one-off sends (test + quick email)
async function sendOne(accId, to, tpl) {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', accId), 'Choose a sending account first.');
  const recipients = String(to).split(/[,;\s]+/).filter(Boolean);
  need(recipients.length && recipients.every(isEmail), 'Enter a valid email address to send to.');
  const contact = get('SELECT * FROM contacts WHERE email=?', recipients[0]) || { ...SAMPLE_CONTACT, email: recipients[0] };
  for (const r of recipients) {
    const built = buildEmail(tpl, { ...contact, email: r }, { preview: true, address: getSetting('company_address') });
    await sendMail(acc, { to: r, subject: (tpl.test ? '[TEST] ' : '') + built.subject, html: built.html, text: built.text });
  }
  return { ok: true, sent: recipients.length };
}
route('POST', '/api/send-test', async ({ body }) => {
  try { return await sendOne(body.account_id, body.to, { ...body, test: true }); } catch (e) { if (!e.status) e.message = friendlyError(e); throw e; }
});
route('POST', '/api/send-single', async ({ body }) => {
  try { return await sendOne(body.account_id, body.to, { ...body, test: false, preheader: '' }); } catch (e) { if (!e.status) e.message = friendlyError(e); throw e; }
});

// automations
const autoOut = (a) => ({ ...a, steps: safeJson(a.steps, []), active: !!a.active, enrolled: get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=?", a.id).n, completed: get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status='completed'", a.id).n, sent: get("SELECT COUNT(*) n FROM messages WHERE automation_id=? AND status='sent'", a.id).n });
route('GET', '/api/automations', () => all('SELECT * FROM automations ORDER BY id DESC').map(autoOut));
route('POST', '/api/automations', ({ body }) => ({ id: Number(run('INSERT INTO automations(name,account_id,trigger_list_id,active,steps,created_at) VALUES(?,?,?,?,?,?)', need(body.name?.trim(), 'Name required'), body.account_id || null, body.trigger_list_id || null, 0, JSON.stringify(body.steps || []), now()).lastInsertRowid) }));
route('PUT', '/api/automations/:id', ({ params, body }) => {
  run('UPDATE automations SET name=?, account_id=?, trigger_list_id=?, active=?, steps=? WHERE id=?', body.name, body.account_id || null, body.trigger_list_id || null, body.active ? 1 : 0, JSON.stringify(body.steps || []), params.id);
  return { ok: true };
});
route('DELETE', '/api/automations/:id', ({ params }) => { run('DELETE FROM messages WHERE automation_id=? AND status=\'queued\'', params.id); run('DELETE FROM automations WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/automations/:id/enroll-existing', ({ params }) => {
  const a = need(get('SELECT * FROM automations WHERE id=?', params.id), 'Not found');
  need(a.trigger_list_id, 'Choose a trigger list first.');
  const steps = safeJson(a.steps, []);
  need(steps.length, 'Add at least one email step first.');
  let n = 0;
  for (const m of all("SELECT c.id FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=? AND c.status='subscribed'", a.trigger_list_id)) {
    n += Number(run('INSERT OR IGNORE INTO enrollments(automation_id,contact_id,step_index,next_run_at,status) VALUES(?,?,0,?,\'active\')', a.id, m.id, now() + delayMs(steps[0])).changes);
  }
  return { enrolled: n };
});

// dashboard
route('GET', '/api/dashboard', () => {
  const d30 = now() - 30 * 86400000;
  const sent = get("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>=?", d30).n;
  const opened = get("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='open' AND created_at>=?", d30).n;
  const clicked = get("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='click' AND created_at>=?", d30).n;
  return {
    contacts: get("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'").n,
    unsubscribed: get("SELECT COUNT(*) n FROM contacts WHERE status='unsubscribed'").n,
    lists: get('SELECT COUNT(*) n FROM lists').n, accounts: get('SELECT COUNT(*) n FROM accounts').n,
    campaigns: get('SELECT COUNT(*) n FROM campaigns').n, queued: get("SELECT COUNT(*) n FROM messages WHERE status='queued'").n,
    sent30: sent, openRate: sent ? opened / sent : 0, clickRate: sent ? clicked / sent : 0,
  };
});

// inbox (IMAP) + test outbox
route('GET', '/api/inbox', async ({ query }) => {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', query.account_id), 'Choose an account.');
  if (acc.in_type === 'pop3') { try { return await popList(acc); } catch (e) { e.message = friendlyError(e); throw e; } }
  try {
    return await withImap(acc, async (c) => {
      const folder = query.folder || 'INBOX';
      const lock = await c.getMailboxLock(folder);
      try {
        const total = c.mailbox.exists;
        if (!total) return { total: 0, messages: [] };
        const start = Math.max(1, total - 49);
        const messages = [];
        for await (const m of c.fetch(`${start}:*`, { envelope: true, flags: true, uid: true })) {
          messages.push({ uid: m.uid, subject: m.envelope.subject || '(no subject)', from: (m.envelope.from?.[0]?.name || m.envelope.from?.[0]?.address || ''), from_email: m.envelope.from?.[0]?.address || '', date: m.envelope.date, seen: m.flags.has('\\Seen') });
        }
        return { total, messages: messages.reverse() };
      } finally { lock.release(); }
    });
  } catch (e) { e.message = friendlyError(e); throw e; }
});
route('GET', '/api/inbox/message', async ({ query }) => {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', query.account_id), 'Choose an account.');
  if (acc.in_type === 'pop3') return popGet(acc, query.uid);
  return withImap(acc, async (c) => {
    const lock = await c.getMailboxLock(query.folder || 'INBOX');
    try {
      const { content } = await c.download(query.uid, undefined, { uid: true });
      const chunks = []; for await (const ch of content) chunks.push(ch);
      const p = await simpleParser(Buffer.concat(chunks));
      await c.messageFlagsAdd(query.uid, ['\\Seen'], { uid: true }).catch(() => {});
      return { subject: p.subject, from: p.from?.text, to: p.to?.text, date: p.date, html: p.html || null, text: p.text || '', reply_to: p.replyTo?.value?.[0]?.address || p.from?.value?.[0]?.address || '' };
    } finally { lock.release(); }
  });
});
route('GET', '/api/outbox', () => fs.readdirSync(outboxDir()).filter((f) => f.endsWith('.eml')).sort().reverse().slice(0, 200).map((f) => {
  const raw = fs.readFileSync(path.join(outboxDir(), f), 'utf8').slice(0, 4000);
  const h = (n) => (raw.match(new RegExp('^' + n + ':\\s*(.*)$', 'mi')) || [])[1] || '';
  return { file: f, subject: h('Subject'), to: h('To'), from: h('From'), date: h('Date') };
}));
route('GET', '/api/outbox/:file', async ({ params }) => {
  const f = path.basename(params.file);
  const p = await simpleParser(fs.readFileSync(path.join(outboxDir(), f)));
  return { subject: p.subject, from: p.from?.text, to: p.to?.text, date: p.date, html: p.html || null, text: p.text || '' };
});
route('DELETE', '/api/outbox', () => { for (const f of fs.readdirSync(outboxDir())) fs.unlinkSync(path.join(outboxDir(), f)); return { ok: true }; });

// ---------- deliverability ----------
route('GET', '/api/deliverability/overview', () => {
  const v = (s) => get("SELECT COUNT(*) n FROM contacts WHERE status='subscribed' AND " + s).n;
  let last = null; try { last = JSON.parse(getSetting('bounce_last') || 'null'); } catch {}
  return {
    accounts: all('SELECT * FROM accounts ORDER BY id').map(cleanAccount),
    suppressed: get('SELECT COUNT(*) n FROM suppressions').n,
    verify: { ok: v("verify='ok'"), risky: v("verify='risky'"), invalid: v("verify='invalid'"), unchecked: v("COALESCE(verify,'')=''") },
    bounce_last: last,
  };
});
route('POST', '/api/deliverability/domain', ({ body }) => checkDomain(body.domain, body.selector));
route('POST', '/api/bounces/scan', async () => {
  if (!get("SELECT 1 x FROM accounts WHERE imap_host IS NOT NULL AND imap_host<>''")) need(false, 'Add an incoming (IMAP) server to a sending account in Settings first, so MailPilot can read bounce messages.');
  return { results: await scanAll() };
});

let verifyJob = null;
route('POST', '/api/verify/start', ({ body }) => {
  if (verifyJob && !verifyJob.done) return { already: true };
  const rows = body.listId
    ? all("SELECT c.id, c.email FROM contacts c JOIN list_members lm ON lm.contact_id=c.id WHERE lm.list_id=? AND c.status='subscribed'", body.listId)
    : all("SELECT id, email FROM contacts WHERE status='subscribed'");
  need(rows.length, 'No subscribed contacts to check.');
  verifyJob = { done: false, total: rows.length, progress: 0, problems: [] };
  const job = verifyJob;
  verifyMany(rows, (d) => { job.progress = d; }).then((res) => {
    tx(() => res.forEach((r, i) => {
      run('UPDATE contacts SET verify=?, verify_note=? WHERE id=?', r.status, r.reasons.join('; ') + (r.suggestion ? ` → did you mean ${r.suggestion}?` : ''), rows[i].id);
      if (r.status !== 'ok') job.problems.push({ id: rows[i].id, email: rows[i].email, status: r.status, note: r.reasons.join('; '), suggestion: r.suggestion });
    }));
    job.counts = { ok: res.filter((r) => r.status === 'ok').length, risky: job.problems.filter((p) => p.status === 'risky').length, invalid: job.problems.filter((p) => p.status === 'invalid').length };
    job.done = true;
  }).catch((e) => { job.done = true; job.error = e.message; });
  return { started: true, total: rows.length };
});
route('GET', '/api/verify/status', () => (verifyJob ? { ...verifyJob, problems: verifyJob.problems.slice(0, 200) } : { none: true }));
route('POST', '/api/verify/apply', ({ body }) => {
  const levels = body.includeRisky ? ['invalid', 'risky'] : ['invalid'];
  const rows = all(`SELECT id, email FROM contacts WHERE status='subscribed' AND verify IN (${levels.map(() => '?').join(',')})`, ...levels);
  tx(() => rows.forEach((r) => { run("UPDATE contacts SET status='bounced' WHERE id=?", r.id); suppress(r.email, 'invalid address'); }));
  return { suppressed: rows.length };
});

route('GET', '/api/suppressions', ({ query }) => {
  const q = `%${query.q || ''}%`;
  return { total: get('SELECT COUNT(*) n FROM suppressions').n, rows: all('SELECT * FROM suppressions WHERE email LIKE ? ORDER BY id DESC LIMIT 300', q) };
});
route('POST', '/api/suppressions', ({ body }) => {
  const emails = String(body.emails || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(isEmail);
  need(emails.length, 'Enter at least one valid email address.');
  tx(() => emails.forEach((e) => { suppress(e, body.reason || 'manual'); run("UPDATE contacts SET status='unsubscribed' WHERE email=? AND status='subscribed'", e); }));
  return { added: emails.length };
});
route('DELETE', '/api/suppressions/:id', ({ params }) => { run('DELETE FROM suppressions WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/suppressions/export', () => ({ __raw: ['email,reason,date', ...all('SELECT * FROM suppressions ORDER BY id').map((r) => [r.email, r.reason, new Date(r.created_at).toISOString()].map(csvCell).join(','))].join('\r\n'), type: 'text/csv', filename: 'suppression-list.csv' }));

// ---------- segments ----------
route('GET', '/api/segments', () => all('SELECT * FROM segments ORDER BY name').map((s) => ({ ...s, rules: safeJson(s.rules, []), count: segmentContacts(s).length })));
route('POST', '/api/segments', ({ body }) => ({ id: Number(run('INSERT INTO segments(name,match,rules,created_at) VALUES(?,?,?,?)', need(body.name?.trim(), 'Give the segment a name.'), body.match === 'any' ? 'any' : 'all', JSON.stringify(body.rules || []), now()).lastInsertRowid) }));
route('PUT', '/api/segments/:id', ({ params, body }) => { run('UPDATE segments SET name=?, match=?, rules=? WHERE id=?', need(body.name?.trim(), 'Give the segment a name.'), body.match === 'any' ? 'any' : 'all', JSON.stringify(body.rules || []), params.id); return { ok: true }; });
route('DELETE', '/api/segments/:id', ({ params }) => { run('DELETE FROM segments WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/segments/preview', ({ body }) => {
  try {
    const rows = segmentContacts({ match: body.match, rules: body.rules || [] });
    return { count: rows.length, sample: rows.slice(0, 8).map((r) => r.email) };
  } catch (e) { e.status = 400; e.message = 'That rule could not be applied: ' + e.message; throw e; }
});

// ---------- blocklists ----------
route('POST', '/api/deliverability/blocklist', async ({ body }) => {
  let targets = body.targets;
  if (!targets?.length) {
    targets = [];
    for (const a of all('SELECT * FROM accounts')) {
      const dom = (a.from_email || '').split('@')[1];
      if (dom && !dom.endsWith('.local')) targets.push({ value: dom, kind: 'domain' });
      if (a.type === 'smtp' && a.host) targets.push({ value: a.host, kind: 'host' });
    }
    targets = targets.filter((t, i, arr) => arr.findIndex((x) => x.value === t.value && x.kind === t.kind) === i);
  }
  need(targets.length, 'Nothing to check yet. Add a sending account, or type a domain or IP.');
  return { results: await checkTargets(targets) };
});
route('POST', '/api/campaigns/:id/check-links', async ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const hosts = new Set();
  for (const m of (c.html + ' ' + c.text).matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase().replace(/^www\./, ''));
  const list = [...hosts].filter((h) => !['example.com', 'localhost'].includes(h)).slice(0, 15);
  return { results: await checkTargets(list.map((value) => ({ value, kind: 'domain' }))) };
});


// ---------- clients (workspaces) ----------
const WS_COLORS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626'];
route('GET', '/api/workspaces', ({ ws }) => ({
  current: ws,
  workspaces: listWorkspaces().map((w) => {
    const d = workspaceDb(w.id), n = (sql, ...p) => d.prepare(sql).get(...p).n;
    return { id: w.id, name: w.name, color: w.color, archived: !!w.archived,
      contacts: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"),
      campaigns: n('SELECT COUNT(*) n FROM campaigns'),
      sending: n("SELECT COUNT(*) n FROM campaigns WHERE status='sending'"),
      sent30: n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>?", Date.now() - 30 * 86400000),
      problems: n("SELECT COUNT(*) n FROM accounts WHERE COALESCE(auth_error,'')<>''"),
      replies: n("SELECT COUNT(*) n FROM approvals WHERE by_client=1 AND seen=0 AND status IN ('approved','changes')") };
  }),
}));
route('POST', '/api/workspaces', ({ body }) => {
  const name = String(body.name || '').trim().slice(0, 60);
  need(name, 'Type the client’s name.');
  need(!listWorkspaces().some((w) => w.name.toLowerCase() === name.toLowerCase()), 'You already have a client with that name.');
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : WS_COLORS[listWorkspaces().length % WS_COLORS.length];
  return { id: createWorkspace(name, color) };
});
route('PUT', '/api/workspaces/:id', ({ params, body }) => {
  const id = Number(params.id), w = need(listWorkspaces().find((x) => x.id === id), 'Client not found');
  const name = String(body.name ?? w.name).trim().slice(0, 60);
  need(name, 'The name cannot be empty.');
  need(!listWorkspaces().some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase()), 'You already have a client with that name.');
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : w.color;
  const archived = body.archived === undefined ? !!w.archived : !!body.archived;
  need(!(archived && id === 1) || listWorkspaces().filter((x) => x.id !== 1 && !x.archived).length > 0, 'Keep at least one active client.');
  updateWorkspace(id, name, color, archived);
  return { ok: true };
});




// ---------- hosting: status, backups, port test ----------
route('GET', '/api/hosting', () => {
  const url = baseUrl(), e = process.env;
  return {
    url, public_ok: !/localhost|127\.0\.0\.1|\[::1\]/i.test(url), https: /^https:/i.test(url),
    own_domain: !/localhost|127\.0\.0\.1|\[::1\]/i.test(url) && !/(\.onrender\.com|\.fly\.dev|\.railway\.app|\.up\.railway\.app|\.trycloudflare\.com|\.ngrok(-free)?\.(app|io|dev)|\.herokuapp\.com|\.vercel\.app|\.loca\.lt)$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })()),
    protected: !!(adminHash() || googleOn()), password_env: !!envHash,
    platform: e.RENDER ? 'Render' : e.FLY_APP_NAME ? 'Fly.io' : e.RAILWAY_ENVIRONMENT ? 'Railway' : '',
    data_dir: DATA_DIR, backup: backupStatus(), node: process.version, host: HOST,
  };
});
route('GET', '/api/backup', () => { const b = backupArchive(); return { __raw: b.data, type: 'application/gzip', binary: true, filename: b.name }; });
route('POST', '/api/hosting/ports', async () => {
  const probe = (label, host, port) => new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 4500 });
    const done = (ok, note = '') => { s.destroy(); resolve({ label, host, port, ok, note }); };
    s.once('connect', () => done(true)); s.once('timeout', () => done(false, 'timed out')); s.once('error', (er) => done(false, er.code || er.message));
  });
  const web = (async () => { try { await fetch('https://api.sendgrid.com/', { method: 'HEAD', signal: AbortSignal.timeout(6000) }); return { label: 'Web (HTTPS) services', host: 'api.sendgrid.com', port: 443, ok: true, note: '' }; } catch (er) { return { label: 'Web (HTTPS) services', host: 'api.sendgrid.com', port: 443, ok: false, note: er.name === 'TimeoutError' ? 'timed out' : 'failed' }; } })();
  const results = await Promise.all([
    probe('Sending via SMTP (587)', 'smtp.gmail.com', 587), probe('Sending via SMTP (465)', 'smtp.gmail.com', 465),
    probe('Port 25 (usually blocked, MailPilot does not need it)', 'gmail-smtp-in.l.google.com', 25), probe('Reading mail (IMAP 993)', 'imap.gmail.com', 993), web,
  ]);
  const by = (p) => results.find((r) => r.port === p)?.ok;
  const smtpOk = by(587) || by(465), httpsOk = results.find((r) => r.port === 443).ok;
  const advice = smtpOk ? 'Normal email sending (Gmail, Outlook, your own mail server) can work from here.'
    : httpsOk ? 'This server blocks normal email ports. Send through SendGrid, Mailgun or Amazon SES instead: they work over the web and are not blocked. Add one in Settings → Add account.'
    : 'This server could not reach the internet for email at all. Check the hosting plan’s network settings.';
  return { results, advice };
});

// ---------- client approval of campaigns ----------
const apprLink = (c) => (c.approval_token ? `${baseUrl().replace(/\/$/, '')}/a/${c.approval_token}` : '');
const apprInfo = (c) => ({ required: !!c.require_approval, state: approvalState(c), link: apprLink(c), rounds: approvalRounds(c.id), client: reportBrand().client });
const campaignOf = (id) => need(get('SELECT * FROM campaigns WHERE id=?', id), 'Not found');
route('GET', '/api/campaigns/:id/approval', ({ params }) => apprInfo(campaignOf(params.id)));
route('POST', '/api/campaigns/:id/approval', ({ params, body }) => {
  const c = campaignOf(params.id), a = body.action;
  const editable = () => need(['draft', 'scheduled'].includes(c.status), 'Only drafts and scheduled campaigns can be sent for approval.');
  const complete = () => {
    need(c.subject.trim(), 'Add a subject line first.');
    need((c.mode === 'text' ? c.text : c.html).trim(), 'The email body is empty.');
    need(c.account_id, 'Choose a sending account first.');
  };
  if (a === 'request') {
    editable(); complete();
    need(approvalState(c) !== 'approved', 'This email is already approved. Nothing has changed since.');
    requestApproval(c);
  } else if (a === 'manual') { editable(); complete(); manualApprove(c, body.note); }
  else if (a === 'renew') { need(c.require_approval, 'Approval is not turned on for this campaign.'); run('UPDATE campaigns SET approval_token=? WHERE id=?', newToken(), c.id); }
  else if (a === 'off') run("UPDATE campaigns SET require_approval=0, approval_token='' WHERE id=?", c.id);
  else need(false, 'Unknown action.');
  return apprInfo(campaignOf(c.id));
});
route('POST', '/api/campaigns/:id/approval/seen', ({ params }) => { markSeen(Number(params.id)); return { ok: true }; });

// What the client sees. The link is a long random secret; nothing here exposes any contact's details.
function approvalPublic(c) {
  const aud = safeJson(c.audience, {}), names = [];
  if (aud.all) names.push('All subscribed contacts');
  for (const id of aud.lists || []) { const l = get('SELECT name FROM lists WHERE id=?', id); if (l) names.push(l.name); }
  for (const id of aud.segments || []) { const g = get('SELECT name FROM segments WHERE id=?', id); if (g) names.push(g.name); }
  const acc = get('SELECT from_name, from_email FROM accounts WHERE id=?', c.account_id);
  const b = reportBrand();
  return {
    client: b.client, agency: b.agency, logo: b.logo, hash: contentHash(c), state: approvalState(c),
    campaign: { name: c.name, subject: c.subject, subject_b: c.subject_b, preheader: c.preheader, audience: names, recipients: resolveAudience(c.audience).length, scheduled_at: c.scheduled_at || null,
      from: acc ? (acc.from_name ? `${acc.from_name} <${acc.from_email}>` : acc.from_email) : 'Not chosen yet' },
    rounds: approvalRounds(c.id).map((r) => ({ round: r.round, status: r.status, reviewer: r.reviewer, comment: r.comment, requested_at: r.requested_at, decided_at: r.decided_at })),
  };
}
const reviewHits = new Map(); // ip -> recent review attempts (limit: 40 per hour)
function tooManyReviews(ip) {
  const t = Date.now(), arr = (reviewHits.get(ip) || []).filter((x) => t - x < 3600000);
  arr.push(t); reviewHits.set(ip, arr);
  if (reviewHits.size > 5000) reviewHits.clear();
  return arr.length > 40;
}
async function handleApproval(req, res, url) {
  const m = url.pathname.match(/^\/a\/((?:w\d+x)?[a-f0-9]{24})(?:\/(data|preview|decide))?$/);
  if (!m) return false;
  const c = get("SELECT * FROM campaigns WHERE approval_token=? AND approval_token<>''", m[1]);
  const hdr = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };
  const html = (code, body, { frame, ...extra } = {}) => { res.writeHead(code, { ...hdr, ...(frame ? {} : { 'X-Frame-Options': 'DENY' }), 'Content-Type': 'text/html; charset=utf-8', ...extra }); res.end(body); return true; };
  const json = (code, o) => { res.writeHead(code, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); return true; };
  if (!c) return html(404, pageShell('Link not available', '<h2>This review link is not active.</h2><p>Ask the person who sent it for a new link.</p>'));
  if (!m[2] && req.method === 'GET') return html(200, approvalPage(m[1]));
  if (m[2] === 'data' && req.method === 'GET') return json(200, approvalPublic(c));
  if (m[2] === 'preview' && req.method === 'GET') {
    const built = buildEmail({ mode: c.mode, subject: c.subject, subject_b: '', preheader: c.preheader, html: c.html, text: c.text }, SAMPLE_CONTACT, { preview: true, address: getSetting('company_address') });
    const doc = c.mode === 'text'
      ? `<!doctype html><meta charset="utf-8"><body style="font:15px/1.6 ui-monospace,Menlo,Consolas,monospace;padding:20px;white-space:pre-wrap;color:#222;word-break:break-word">${esc(built.text)}</body>`
      : (/<head[^>]*>/i.test(built.html) ? built.html.replace(/<head[^>]*>/i, (h) => h + '<base target="_blank">') : '<base target="_blank">' + built.html);
    return html(200, doc, { frame: true, 'Content-Security-Policy': "default-src 'none'; img-src * data:; style-src * 'unsafe-inline'; font-src *; frame-ancestors 'self'" });
  }
  if (m[2] === 'decide' && req.method === 'POST') {
    const o = req.headers.origin;
    if (o && new URL(o).host !== req.headers.host) return json(403, { error: 'Cross-origin request blocked' });
    if (tooManyReviews(clientIp(req))) return json(429, { error: 'Too many attempts. Please try again later.' });
    const raw = await readBody(req);
    if (raw.length > 8000) return json(413, { error: 'Too large' });
    const b = safeJson(raw, {});
    try {
      decide(c, { decision: b.decision, name: b.name, comment: b.comment, seenHash: b.hash });
    } catch (e) { return json(e.status || 400, { error: e.message }); }
    const client = reportBrand().client || 'Your client', who = String(b.name || '').trim().slice(0, 80);
    const verb = b.decision === 'approve' ? 'approved' : 'asked for changes to';
    notifyOwner(`${client}: ${who} ${verb} “${c.name}”`, `${who} ${verb} the email “${c.name}” (subject: ${c.subject}) for ${client}.\r\n\r\n${b.comment ? 'Their comment:\r\n' + String(b.comment).slice(0, 1500) + '\r\n\r\n' : ''}Open MailPilot, switch to ${client} and go to Campaigns.`).catch(() => {});
    return json(200, approvalPublic(get('SELECT * FROM campaigns WHERE id=?', c.id)));
  }
  return html(405, pageShell('Not allowed', '<h2>Not allowed</h2>'));
}

// ---------- client reports ----------
const reportBrand = () => ({
  agency: getSetting('agency_name'), logo: getSetting('agency_logo'), note: getSetting('report_note'),
  client: (listWorkspaces().find((w) => w.id === currentWs()) || {}).name || '',
});
const reportData = (q) => { const r = rangeFromQuery(q); return { ...buildReport(r.from, r.to), label: r.label, brand: reportBrand() }; };
const reportLink = () => { const t = getSetting('report_token'); return { enabled: !!t, url: t ? `${baseUrl().replace(/\/$/, '')}/r/${t}` : '' }; };
route('GET', '/api/report', ({ query }) => reportData(query));
route('GET', '/api/report/settings', () => ({ ...reportBrand(), link: reportLink() }));
route('PUT', '/api/report/settings', ({ body }) => {
  const logo = String(body.logo || '').trim();
  need(!logo || /^https:\/\/[^\s"'<>]+$/i.test(logo), 'The logo address must start with https://');
  setSetting('agency_name', String(body.agency || '').trim().slice(0, 80));
  setSetting('agency_logo', logo);
  setSetting('report_note', String(body.note || '').slice(0, 2000));
  return { ok: true };
});
route('POST', '/api/report/link', ({ body }) => {
  if (body.action === 'revoke') setSetting('report_token', '');
  else if (body.action === 'renew' || !getSetting('report_token')) setSetting('report_token', newToken());
  return reportLink();
});

// Public, read-only report page for the client. The link is a long random secret; it shows totals only, never contact emails.
async function handleShared(req, res, url) {
  const m = url.pathname.match(/^\/r\/((?:w\d+x)?[a-f0-9]{24})(?:\/(data|report\.js|report\.css))?$/);
  if (!m) return false;
  const want = getSetting('report_token');
  const ok = !!want && m[1].length === want.length && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(want));
  const hdr = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY' };
  if (!ok || req.method !== 'GET') {
    res.writeHead(404, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pageShell('Report not available', '<h2>This report link is not active.</h2><p>Ask the person who sent it for a new link.</p>'));
    return true;
  }
  const tok = m[1];
  if (m[2] === 'data') {
    try { res.writeHead(200, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(reportData(Object.fromEntries(url.searchParams)))); }
    catch (e) { res.writeHead(400, { ...hdr, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
    return true;
  }
  if (m[2]) {
    res.writeHead(200, { ...hdr, 'Content-Type': m[2] === 'report.js' ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
    res.end(fs.readFileSync(path.join(PUBLIC, m[2])));
    return true;
  }
  res.writeHead(200, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Email marketing report</title>
<link rel="stylesheet" href="/r/${tok}/report.css">
<body class="rp-public"><div class="rp-bar"><label>Period <select id="rp-range"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option><option value="month">This month</option><option value="lastmonth">Last month</option></select></label><button id="rp-print" type="button">Print / Save as PDF</button></div>
<div id="rp" class="rp">Loading…</div>
<script type="module">
import { renderReport } from '/r/${tok}/report.js';
const box = document.getElementById('rp'), sel = document.getElementById('rp-range');
async function load() {
  box.textContent = 'Loading…';
  try {
    const r = await fetch('/r/${tok}/data?range=' + encodeURIComponent(sel.value));
    if (!r.ok) throw new Error('This report link is no longer active.');
    const d = await r.json(); box.innerHTML = renderReport(d); document.title = (d.brand.client ? d.brand.client + ' — ' : '') + 'Email marketing report';
  } catch (e) { box.textContent = e.message; }
}
sel.onchange = load; document.getElementById('rp-print').onclick = () => print(); load();
</script>`);
  return true;
}

// ---------- provider webhooks (bounces / complaints from SendGrid, Mailgun, Amazon SES) ----------
const webhookSecret = () => { let s = getSetting('webhook_secret'); if (!s) { s = newToken(); setSetting('webhook_secret', s); } return s; };
route('GET', '/api/webhooks', () => ({ base: baseUrl(), secret: webhookSecret() }));

function unsubscribeEmail(email, reason) {
  run("UPDATE contacts SET status='unsubscribed' WHERE email=? AND status='subscribed'", email);
  suppress(email, reason);
}
function handleProviderEvent(kind, email, token, hard = true) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return;
  if (kind === 'unsub') return unsubscribeEmail(email, 'unsubscribe');
  applyBounce({ kind, hard, recipient: email, token: token || null }, 'provider webhook');
  if (!get('SELECT 1 x FROM contacts WHERE email=?', email)) suppress(email, kind === 'complaint' ? 'complaint' : 'bounce');
}

async function handleWebhook(req, res, url) {
  const m = url.pathname.match(/^\/webhook\/((?:w\d+x)?[a-f0-9]+)\/(sendgrid|mailgun|ses)$/);
  if (!m) return false;
  if (m[1] !== webhookSecret() || req.method !== 'POST') { send(res, 403, { error: 'Forbidden' }); return true; }
  let payload;
  try { payload = JSON.parse(await readBody(req)); } catch { send(res, 400, { error: 'Bad JSON' }); return true; }
  try {
    if (m[2] === 'sendgrid') {
      for (const e of Array.isArray(payload) ? payload : [payload]) {
        if (e.event === 'bounce' || (e.event === 'dropped' && /bounced|invalid/i.test(e.reason || ''))) handleProviderEvent('bounce', e.email, e.token, true);
        else if (e.event === 'spamreport') handleProviderEvent('complaint', e.email, e.token);
        else if (e.event === 'unsubscribe' || e.event === 'group_unsubscribe') handleProviderEvent('unsub', e.email);
      }
    } else if (m[2] === 'mailgun') {
      const d = payload['event-data'] || {};
      const tok = d['user-variables']?.token;
      if (d.event === 'failed' && d.severity === 'permanent') handleProviderEvent('bounce', d.recipient, tok, true);
      else if (d.event === 'complained') handleProviderEvent('complaint', d.recipient, tok);
      else if (d.event === 'unsubscribed') handleProviderEvent('unsub', d.recipient);
    } else {
      // Amazon SES via SNS
      if (payload.Type === 'SubscriptionConfirmation' && /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\//i.test(payload.SubscribeURL || '')) await fetch(payload.SubscribeURL).catch(() => {});
      else if (payload.Type === 'Notification') {
        const n = safeJson(payload.Message, {});
        const tok = (n.mail?.tags?.token || [])[0];
        if (n.notificationType === 'Bounce' && n.bounce?.bounceType === 'Permanent') for (const r of n.bounce.bouncedRecipients || []) handleProviderEvent('bounce', r.emailAddress, tok, true);
        else if (n.notificationType === 'Complaint') for (const r of n.complaint?.complainedRecipients || []) handleProviderEvent('complaint', r.emailAddress, tok);
      }
    }
  } catch (e) { console.error('[webhook]', e.message); }
  send(res, 200, { ok: true });
  return true;
}

// ---------- signup forms (public pages + admin API) ----------
const formRef = (id) => (currentWs() === 1 ? String(id) : `w${currentWs()}-${id}`);
const formOut = (f) => ({
  ...f, ref: formRef(f.id), double_optin: !!f.double_optin, ask_name: !!f.ask_name,
  subscribed: get("SELECT COUNT(*) n FROM contacts WHERE source=? AND status='subscribed'", 'form:' + f.id).n,
  pending: get("SELECT COUNT(*) n FROM contacts WHERE source=? AND status='pending'", 'form:' + f.id).n,
});
const formFields = ['name', 'list_id', 'double_optin', 'ask_name', 'account_id', 'button_text', 'success_message', 'redirect_url', 'confirm_subject'];
route('GET', '/api/forms', () => all('SELECT * FROM forms ORDER BY id DESC').map(formOut));
function formVals(body, cur = {}) {
  need(String(body.name ?? cur.name ?? '').trim(), 'Give the form a name.');
  const FDEF = { button_text: 'Subscribe', success_message: 'Thanks! Please check your inbox to confirm your subscription.', redirect_url: '', confirm_subject: 'Please confirm your subscription' };
  const v = formFields.map((f) => { let x = body[f] === undefined ? cur[f] : body[f]; if ((x === undefined || x === null || x === '') && f in FDEF && f !== 'redirect_url') x = FDEF[f]; return typeof x === 'boolean' ? +x : x ?? (f in FDEF ? FDEF[f] : null); });
  if (/^\s*$/.test(v[0])) need(false, 'Give the form a name.');
  const red = String(v[7] || '').trim();
  need(!red || /^https?:\/\//i.test(red), 'The redirect address must start with https://');
  if (v[2] !== 0 && v[4] == null) need(false, 'Choose a sending account — it is needed to send the confirmation email.');
  return v;
}
route('POST', '/api/forms', ({ body }) => {
  let listId = body.list_id;
  if (!listId && body.new_list_name?.trim()) listId = Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', body.new_list_name.trim(), now()).lastInsertRowid);
  need(listId, 'Choose a list for new subscribers.');
  const v = formVals({ double_optin: true, ask_name: true, ...body, list_id: listId });
  const r = run(`INSERT INTO forms(${formFields.join(',')},created_at) VALUES(${formFields.map(() => '?').join(',')},?)`, ...v, now());
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/forms/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM forms WHERE id=?', params.id), 'Not found');
  const v = formVals(body, cur);
  run(`UPDATE forms SET ${formFields.map((f) => f + '=?').join(',')} WHERE id=?`, ...v, params.id);
  return { ok: true };
});
route('DELETE', '/api/forms/:id', ({ params }) => { run('DELETE FROM confirmations WHERE form_id=?', params.id); run('DELETE FROM forms WHERE id=?', params.id); return { ok: true }; });

const hits = new Map(); // ip -> recent signup timestamps (simple abuse limiter)
function tooMany(ip) {
  const t = Date.now(), arr = (hits.get(ip) || []).filter((x) => t - x < 3600000);
  arr.push(t); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 8;
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const formPage = (title, body) => pageShell(title, body);

function renderForm(f, note = '') {
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(f.name)}</title>
<body style="font-family:system-ui,Arial,sans-serif;margin:0;padding:18px;color:#222;background:transparent">
<form method="post" action="/f/${formRef(f.id)}" style="max-width:420px;margin:0 auto">
${note ? `<p style="color:#b91c1c">${esc(note)}</p>` : ''}
${f.ask_name ? '<input name="first_name" placeholder="First name" autocomplete="given-name" style="width:100%;box-sizing:border-box;padding:11px;margin-bottom:10px;border:1px solid #ccd;border-radius:6px;font-size:16px">' : ''}
<input type="email" name="email" required placeholder="Your email address" autocomplete="email" style="width:100%;box-sizing:border-box;padding:11px;margin-bottom:10px;border:1px solid #ccd;border-radius:6px;font-size:16px">
<input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
<input type="hidden" name="t" value="${Date.now()}">
<button style="width:100%;padding:12px;border:0;border-radius:6px;background:#2563eb;color:#fff;font-size:16px;font-weight:600;cursor:pointer">${esc(f.button_text || 'Subscribe')}</button>
<p style="font-size:12px;color:#777;text-align:center">${f.double_optin ? 'You will get an email to confirm. ' : ''}Unsubscribe any time.</p>
</form></body>`;
}

async function sendConfirmation(f, contact) {
  const acc = get('SELECT * FROM accounts WHERE id=?', f.account_id);
  if (!acc) return;
  const token = newToken();
  run('INSERT INTO confirmations(token,contact_id,form_id,created_at) VALUES(?,?,?,?)', token, contact.id, f.id, now());
  const link = `${baseUrl()}/confirm/${token}`;
  const addr = getSetting('company_address');
  const name = contact.first_name ? `Hi ${contact.first_name},` : 'Hi,';
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#222;line-height:1.6"><p>${esc(name)}</p><p>Please confirm that you want to receive emails from us.</p><p style="text-align:center;margin:28px 0"><a href="${esc(link)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:13px 28px;border-radius:6px;font-weight:bold;display:inline-block">Yes, subscribe me</a></p><p style="font-size:13px;color:#777">If you didn't ask for this, just ignore this email — you won't be subscribed.${addr ? '<br>' + esc(addr) : ''}</p></div>`;
  const text = `${name}\n\nPlease confirm that you want to receive emails from us:\n${link}\n\nIf you didn't ask for this, ignore this email.${addr ? '\n' + addr : ''}`;
  await sendMail(acc, { to: contact.email, subject: f.confirm_subject || 'Please confirm your subscription', html, text });
}

function activate(contactId, listId) {
  run("UPDATE contacts SET status='subscribed' WHERE id=?", contactId);
  run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', listId, contactId);
  enrollInAutomations(listId, [contactId]);
}

async function handlePublic(req, res, url) {
  let m = url.pathname.match(/^\/f\/(?:w\d+-)?(\d+)$/);
  if (m) {
    const f = get('SELECT * FROM forms WHERE id=?', m[1]);
    if (!f) { send(res, 404, formPage('Not found', '<h2>Form not found</h2>'), 'text/html'); return true; }
    if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(renderForm(f)); return true; }
    if (req.method !== 'POST') { send(res, 405, 'Method not allowed', 'text/plain'); return true; }
    const raw = await readBody(req);
    if (raw.length > 20000) { send(res, 413, 'Too large', 'text/plain'); return true; }
    const ct = String(req.headers['content-type'] || '');
    const data = ct.includes('json') ? safeJson(raw, {}) : Object.fromEntries(new URLSearchParams(raw));
    const done = () => {
      const r = String(f.redirect_url || '');
      if (/^https?:\/\//i.test(r)) { res.writeHead(303, { Location: r }); res.end(); }
      else { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(formPage('Thank you', `<h2>${esc(f.success_message)}</h2>`)); }
      return true;
    };
    const email = String(data.email || '').trim().toLowerCase();
    const elapsed = Date.now() - Number(data.t || 0);
    if (data.website || (data.t && elapsed < 1500)) return done();               // bot traps: pretend success
    if (tooMany(clientIp(req))) { send(res, 429, formPage('Slow down', '<h2>Too many sign-ups from your network. Please try again later.</h2>'), 'text/html'); return true; }
    if (!isEmail(email)) { res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(renderForm(f, 'That email address does not look right. Please check it.')); return true; }
    const first = String(data.first_name || '').trim().slice(0, 80);
    const sup = get('SELECT reason FROM suppressions WHERE email=?', email);
    let c = get('SELECT * FROM contacts WHERE email=?', email);
    // never re-contact bounces/complaints; previously unsubscribed people may only return through double opt-in
    if (sup && ['bounce', 'complaint', 'invalid address'].includes(sup.reason)) return done();
    if (c && ['unsubscribed', 'bounced'].includes(c.status) && !f.double_optin) return done();
    if (!c) {
      const id = Number(run('INSERT INTO contacts(email,first_name,created_at,status,source) VALUES(?,?,?,?,?)', email, first, now(), f.double_optin ? 'pending' : 'subscribed', 'form:' + f.id).lastInsertRowid);
      c = get('SELECT * FROM contacts WHERE id=?', id);
      if (!f.double_optin) activate(id, f.list_id);
    } else if (c.status === 'subscribed') {
      run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', f.list_id, c.id);
      enrollInAutomations(f.list_id, [c.id]);
      return done();                                                              // same answer whether or not they existed
    } else if (!c.first_name && first) run('UPDATE contacts SET first_name=? WHERE id=?', first, c.id);
    if (f.double_optin && !get('SELECT 1 x FROM confirmations WHERE contact_id=? AND form_id=? AND created_at>?', c.id, f.id, now() - 60000)) {
      sendConfirmation(f, c).catch((e) => console.error('[confirm email]', e.message));
    }
    return done();
  }
  m = url.pathname.match(/^\/confirm\/((?:w\d+x)?[a-f0-9]+)$/);
  if (m) {
    const cf = get('SELECT * FROM confirmations WHERE token=?', m[1]);
    const f = cf && get('SELECT * FROM forms WHERE id=?', cf.form_id);
    if (!cf || !f || now() - cf.created_at > 7 * 86400000) { send(res, 410, formPage('Link expired', '<h2>This confirmation link has expired.</h2><p>Please sign up again.</p>'), 'text/html'); return true; }
    const c = get('SELECT * FROM contacts WHERE id=?', cf.contact_id);
    if (c) {
      const sup = get('SELECT reason FROM suppressions WHERE email=?', c.email);
      if (!sup || sup.reason === 'unsubscribe') { unsuppress(c.email); activate(c.id, f.list_id); }
    }
    run('DELETE FROM confirmations WHERE token=?', m[1]);
    if (/^https?:\/\//i.test(f.redirect_url || '')) { res.writeHead(303, { Location: f.redirect_url }); res.end(); }
    else send(res, 200, formPage('Confirmed', '<h2>You\'re subscribed 🎉</h2><p>Thanks for confirming your email address.</p>'), 'text/html');
    return true;
  }
  return false;
}

// ---------- admin lock + login ----------
// Rules: public endpoints (tracking, unsubscribe, signup forms, webhooks) are always open.
// Everything else (the admin app and /api) is open ONLY from this computer (Host = localhost) when no password is set,
// and requires the admin password from anywhere once one is set. Tunnels/hosts therefore never expose the admin by accident.
const isLocalHost = (h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(h || ''));
const hashPw = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); };
const checkPw = (pw, stored) => {
  try { const [salt, h] = String(stored).split(':'); const a = crypto.scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch { return false; }
};
const envHash = process.env.MAILPILOT_ADMIN_PASSWORD ? hashPw(process.env.MAILPILOT_ADMIN_PASSWORD) : '';
const adminHash = () => envHash || getSetting('admin_password') || '';
const sessions = new Map(); // token -> { exp, email }
const SESSION_MS = 30 * 86400000;
const cookieGet = (req, name) => (String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([A-Za-z0-9_.-]+)')) || [])[1];
const cookieOf = (req) => cookieGet(req, 'mp_session');
const sessionOf = (req) => { const t = cookieOf(req); const s = t && sessions.get(t); if (s && s.exp > Date.now()) return s; if (t) sessions.delete(t); return null; };

// ---- Sign in with Google (OpenID Connect authorization-code flow with PKCE)
const GOOGLE_AUTH = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const GOOGLE_CERTS = process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
const googleCfg = () => ({
  id: process.env.MAILPILOT_GOOGLE_CLIENT_ID || getSetting('google_client_id'),
  secret: process.env.MAILPILOT_GOOGLE_CLIENT_SECRET || getSetting('google_client_secret'),
  allowed: (process.env.MAILPILOT_GOOGLE_ALLOWED || getSetting('google_allowed') || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean),
});
const googleOn = () => { const c = googleCfg(); return !!(c.id && c.secret); };
const googleRedirect = () => baseUrl().replace(/\/$/, '') + '/auth/google/callback';
const oauthStates = new Map(); // state -> { nonce, verifier, exp }
const emailAllowed = (email, list) => { const e = email.toLowerCase(), dom = '@' + e.split('@')[1]; return list.some((x) => x === e || x === dom || x === '*' + dom); };
const revokeSessions = (email) => { for (const [t, s] of sessions) if (s.email === email) sessions.delete(t); };
const b64j = (x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'));

async function verifyIdToken(idToken, clientId, nonce) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Google returned an unreadable sign-in token.');
  const header = b64j(parts[0]), payload = b64j(parts[1]);
  if (header.alg !== 'RS256') throw new Error('Unexpected token signature type.');
  const certs = await (await fetch(GOOGLE_CERTS, { signal: AbortSignal.timeout(8000) })).json();
  const jwk = (certs.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Could not verify the token (unknown signing key).');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('The sign-in token signature is not valid.');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss) && !process.env.GOOGLE_AUTH_URL) throw new Error('The token was not issued by Google.');
  if (payload.aud !== clientId) throw new Error('The token was issued for a different app.');
  if (!payload.exp || payload.exp * 1000 < Date.now()) throw new Error('The sign-in token has expired.');
  if (payload.nonce !== nonce) throw new Error('Sign-in could not be matched to your request. Please try again.');
  if (!payload.email || payload.email_verified !== true) throw new Error('Your Google email address is not verified.');
  return payload;
}

function addCookie(res, c) { const cur = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', cur ? [].concat(cur, c) : c); }
const isHttps = (req) => /https/i.test(String(req.headers['x-forwarded-proto'] || ''));
function startSession(req, res, email = '') {
  const t = crypto.randomBytes(24).toString('hex');
  sessions.set(t, { exp: Date.now() + SESSION_MS, email });
  addCookie(res, `mp_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${isHttps(req) ? '; Secure' : ''}`);
}
function authorized(req) {
  if (adminHash()) return !!sessionOf(req);
  if (googleOn()) return isLocalHost(req.headers.host) || !!sessionOf(req);
  return isLocalHost(req.headers.host);
}
const fails = new Map(); let globalFails = [];
function loginBlocked(ip) {
  const t = Date.now(), arr = (fails.get(ip) || []).filter((x) => t - x < 900000);
  globalFails = globalFails.filter((x) => t - x < 900000);
  fails.set(ip, arr);
  return arr.length >= 8 || globalFails.length >= 60;
}
const noteFail = (ip) => { fails.get(ip)?.push(Date.now()); globalFails.push(Date.now()); if (fails.size > 5000) fails.clear(); };

const GOOGLE_BTN = `<a href="/auth/google" style="display:flex;align-items:center;justify-content:center;gap:10px;padding:11px;border:1px solid #d5d9e2;border-radius:8px;background:#fff;color:#1c2230;font-size:16px;font-weight:600;text-decoration:none"><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.500 42.600 14.600 48 24 48z"/></svg>Continue with Google</a>`;
const pageShell2 = (title, inner) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<body style="font-family:system-ui,Arial,sans-serif;background:#f5f6f8;margin:0;display:grid;place-items:center;min-height:100vh;color:#1c2230"><div style="background:#fff;padding:28px;border-radius:12px;width:min(92vw,360px);box-shadow:0 6px 30px rgba(0,0,0,.12)">${inner}</div></body>`;
const loginPage = (msg = '') => {
  const pw = !!adminHash(), g = googleOn();
  return pageShell2('MailPilot — sign in', `<h2 style="margin:0 0 4px">✉ MailPilot</h2><p style="margin:0 0 16px;color:#6b7385">${pw && g ? 'Sign in to continue.' : pw ? 'Enter the admin password.' : 'Sign in with your Google account.'}</p>
${g ? GOOGLE_BTN : ''}${pw && g ? '<p style="text-align:center;color:#9aa3b5;margin:14px 0">or</p>' : ''}
${pw ? `<form id="f"><input id="p" type="password" autofocus autocomplete="current-password" placeholder="Password" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #d5d9e2;border-radius:8px;font-size:16px"><p id="e" style="color:#b91c1c;min-height:20px;margin:8px 0">${esc(msg)}</p>
<button style="width:100%;padding:11px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-size:16px;font-weight:600;cursor:pointer">Sign in</button></form>
<script>document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const r=await fetch('/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:document.getElementById('p').value})});const j=await r.json().catch(()=>({}));if(r.ok)location.href='/';else document.getElementById('e').textContent=j.error||'Sign-in failed';};</script>` : `<p style="color:#b91c1c;min-height:20px;margin:12px 0 0">${esc(msg)}</p>`}`);
};
const authMessage = (title, msg) => pageShell2(title, `<h2 style="margin:0 0 8px">${esc(title)}</h2><p style="color:#444">${esc(msg)}</p><p><a href="/login" style="color:#2563eb">← Back to sign in</a></p>`);

const lockedPage = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MailPilot is locked</title>
<body style="font-family:system-ui,Arial,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;color:#222"><h2>🔒 The admin area is locked here</h2>
<p>For safety, MailPilot's admin screens only open on the computer it runs on (<code>http://localhost:${PORT}</code>) until you set an admin password or turn on Google sign-in.</p>
<p>To use it from this address, set the <code>MAILPILOT_ADMIN_PASSWORD</code> environment variable on the server and restart, or set up a password / Google sign-in in <b>Settings → Security</b> on the host computer.</p>
<p style="color:#666;font-size:14px">Tracking, unsubscribe links and signup forms still work for your recipients.</p></body>`;

async function handleAuth(req, res, url) {
  const p = url.pathname;
  const crossSite = () => { const o = req.headers.origin; return o && new URL(o).host !== req.headers.host; };
  const html = (code, body) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' }); res.end(body); return true; };
  const redirect = (loc) => { res.writeHead(302, { Location: loc, 'Cache-Control': 'no-store' }); res.end(); return true; };

  if (p === '/login' && req.method === 'GET') {
    if (!adminHash() && !googleOn()) return redirect('/');
    if (authorized(req)) return redirect('/');
    return html(200, loginPage());
  }

  // ---- Google: step 1 (send the user to Google)
  if (p === '/auth/google' && req.method === 'GET') {
    if (!googleOn()) return html(400, authMessage('Google sign-in is not set up', 'Ask the MailPilot owner to turn it on in Settings → Security.'));
    const base = new URL(baseUrl());
    if (req.headers.host !== base.host) return redirect(base.origin + '/auth/google'); // cookies must live on the same address Google returns to
    const state = crypto.randomBytes(16).toString('hex'), nonce = crypto.randomBytes(16).toString('hex'), verifier = crypto.randomBytes(32).toString('base64url');
    for (const [k, v] of oauthStates) if (v.exp < Date.now()) oauthStates.delete(k);
    oauthStates.set(state, { nonce, verifier, exp: Date.now() + 600000 });
    addCookie(res, `mp_oauth=${state}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600${isHttps(req) ? '; Secure' : ''}`);
    const q = new URLSearchParams({ client_id: googleCfg().id, redirect_uri: googleRedirect(), response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
    return redirect(`${GOOGLE_AUTH}?${q}`);
  }
  // ---- Google: step 2 (Google sends the user back with a code)
  if (p === '/auth/google/callback' && req.method === 'GET') {
    const state = url.searchParams.get('state') || '';
    const st = oauthStates.get(state); oauthStates.delete(state);
    addCookie(res, 'mp_oauth=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0');
    if (url.searchParams.get('error')) return html(400, authMessage('Sign-in cancelled', 'Google sign-in was cancelled or refused.'));
    if (!googleOn() || !st || st.exp < Date.now() || cookieGet(req, 'mp_oauth') !== state) return html(400, authMessage('Sign-in expired', 'That sign-in attempt is no longer valid. Please start again.'));
    const ip = clientIp(req);
    if (loginBlocked(ip)) return html(429, authMessage('Too many attempts', 'Please wait 15 minutes and try again.'));
    try {
      const cfg = googleCfg();
      const tok = await fetch(GOOGLE_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: cfg.id, client_secret: cfg.secret, redirect_uri: googleRedirect(), grant_type: 'authorization_code', code_verifier: st.verifier }) });
      const tj = await tok.json().catch(() => ({}));
      if (!tok.ok || !tj.id_token) throw new Error('Google did not accept the sign-in (' + (tj.error_description || tj.error || tok.status) + '). Check the Client ID, secret and redirect address in Settings.');
      const claims = await verifyIdToken(tj.id_token, cfg.id, st.nonce);
      const email = String(claims.email).toLowerCase();
      const row = get('SELECT * FROM google_users WHERE email=?', email);
      if (row && row.blocked) { noteFail(ip); return html(403, authMessage('Access removed', `${email} no longer has access to MailPilot.`)); }
      if (!emailAllowed(email, cfg.allowed)) { noteFail(ip); return html(403, authMessage('Not on the access list', `${email} is not allowed to use this MailPilot. Ask the owner to add your email address in Settings → Security.`)); }
      if (row) run('UPDATE google_users SET name=?, picture=?, last_login=? WHERE email=?', claims.name || '', claims.picture || '', now(), email);
      else run('INSERT INTO google_users(email,name,picture,created_at,last_login) VALUES(?,?,?,?,?)', email, claims.name || '', claims.picture || '', now(), now()); // first sign-in = sign-up
      startSession(req, res, email);
      return redirect('/');
    } catch (e) { noteFail(ip); return html(400, authMessage('Google sign-in failed', e.message)); }
  }

  if (p === '/api/login' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const ip = clientIp(req);
    if (loginBlocked(ip)) { send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
    const body = safeJson(await readBody(req), {});
    if (!adminHash()) { if (googleOn()) send(res, 400, { error: 'Password sign-in is not turned on. Use “Continue with Google”.' }); else send(res, 200, { ok: true }); return true; }
    if (!checkPw(body.password || '', adminHash())) { noteFail(ip); send(res, 401, { error: 'Wrong password' }); return true; }
    startSession(req, res); send(res, 200, { ok: true }); return true;
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const t = cookieOf(req); if (t) sessions.delete(t);
    res.setHeader('Set-Cookie', 'mp_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    send(res, 200, { ok: true }); return true;
  }
  // ---- gate: everything below is admin-only
  if (!authorized(req)) {
    if (adminHash() || googleOn()) {
      if (p.startsWith('/api/')) send(res, 401, { error: 'Please sign in.', login: true });
      else redirect('/login');
    } else if (p.startsWith('/api/')) send(res, 403, { error: 'Admin is locked on this address. Open MailPilot on the host computer, or set an admin password.' });
    else html(403, lockedPage);
    return true;
  }
  if (p === '/api/security' && req.method === 'GET') {
    const c = googleCfg(), s = sessionOf(req);
    send(res, 200, {
      password_set: !!adminHash(), managed_by_env: !!envHash, local: isLocalHost(req.headers.host), signed_in: !!s, email: s?.email || '',
      google: { enabled: googleOn(), client_id: c.id || '', has_secret: !!c.secret, allowed: c.allowed.join('\n'), redirect_uri: googleRedirect(), env: !!process.env.MAILPILOT_GOOGLE_CLIENT_ID,
        users: all('SELECT email, name, picture, created_at, last_login, blocked FROM google_users ORDER BY last_login DESC') },
    }); return true;
  }
  if (p === '/api/security/google' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const body = safeJson(await readBody(req), {});
    const bad = (m) => { send(res, 400, { error: m }); return true; };
    if (process.env.MAILPILOT_GOOGLE_CLIENT_ID) return bad('Google sign-in is configured by environment variables on the server. Change it there.');
    if (body.disable) { setSetting('google_client_id', ''); setSetting('google_client_secret', ''); sessions.forEach((s, t) => { if (s.email) sessions.delete(t); }); send(res, 200, { ok: true }); return true; }
    const id = String(body.client_id || '').trim();
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) && !process.env.GOOGLE_AUTH_URL) return bad('The Client ID should end in “.apps.googleusercontent.com”. Copy it from Google Cloud Console.');
    const secret = String(body.client_secret || '').trim() || getSetting('google_client_secret');
    if (!secret) return bad('Paste the Client secret from Google Cloud Console.');
    const list = String(body.allowed || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(x) || /^\*?@[^\s@]+\.[a-z]{2,}$/.test(x));
    if (!list.length) return bad('Add at least one allowed Google email address (or a whole domain like @yourcompany.com). Otherwise nobody could sign in.');
    setSetting('google_client_id', id); setSetting('google_client_secret', secret); setSetting('google_allowed', [...new Set(list)].join('\n'));
    send(res, 200, { ok: true }); return true;
  }
  if (p === '/api/security/google/users' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const b = safeJson(await readBody(req), {}); const email = String(b.email || '').toLowerCase();
    if (b.action === 'block') { run('UPDATE google_users SET blocked=1 WHERE email=?', email); revokeSessions(email); }
    else if (b.action === 'unblock') run('UPDATE google_users SET blocked=0 WHERE email=?', email);
    else if (b.action === 'delete') { run('DELETE FROM google_users WHERE email=?', email); revokeSessions(email); }
    send(res, 200, { ok: true }); return true;
  }
  if (p === '/api/security/password' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const body = safeJson(await readBody(req), {});
    const bad = (m) => { send(res, 400, { error: m }); return true; };
    if (envHash) return bad('The password is set by the MAILPILOT_ADMIN_PASSWORD environment variable on the server. Change it there.');
    const stored = getSetting('admin_password');
    if (stored && !checkPw(body.current || '', stored)) return bad('Your current password is not correct.');
    if (!body.password) { // remove
      if (!stored) return bad('No password is set.');
      setSetting('admin_password', ''); sessions.clear(); send(res, 200, { ok: true, password_set: false }); return true;
    }
    if (String(body.password).length < 10) return bad('Use at least 10 characters.');
    setSetting('admin_password', hashPw(String(body.password)));
    sessions.clear(); startSession(req, res);
    send(res, 200, { ok: true, password_set: true }); return true;
  }
  return false;
}

// ---------- per-campaign tools: rename, analytics, export, follow-ups ----------
route('POST', '/api/campaigns/:id/rename', ({ params, body }) => {
  need(get('SELECT 1 x FROM campaigns WHERE id=?', params.id), 'Not found');
  run('UPDATE campaigns SET name=? WHERE id=?', need(String(body.name || '').trim(), 'Type a name.'), params.id);
  return { ok: true };
});

route('GET', '/api/campaigns/:id/export', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const rows = all(`SELECT c.email, m.status, m.variant, m.sent_at, m.error,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='open') opens,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='click') clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.campaign_id=? ORDER BY m.id`, params.id);
  const lines = ['email,status,variant,sent_at,opens,clicks,note', ...rows.map((r) => [r.email, r.status, r.variant, r.sent_at ? new Date(r.sent_at).toISOString() : '', r.opens, r.clicks, r.error || ''].map(csvCell).join(','))];
  return { __raw: lines.join('\r\n'), type: 'text/csv', filename: c.name.replace(/[^\w.-]+/g, '_').slice(0, 40) + '-recipients.csv' };
});

route('POST', '/api/campaigns/:id/follow-up', ({ params, body }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const id = Number(c.id);
  const kinds = {
    'non-openers': ['Did not open', [{ type: 'not_opened_campaign', id }]],
    'non-clickers': ['Did not click', [{ type: 'not_clicked_campaign', id }]],
    'openers-no-click': ['Opened but did not click', [{ type: 'opened_campaign', id }, { type: 'not_clicked_campaign', id }]],
  };
  const k = need(kinds[body.kind], 'Unknown follow-up type.');
  const rules = JSON.stringify(k[1]), name = `${k[0]}: ${c.name}`.slice(0, 80);
  const segRow = get('SELECT id FROM segments WHERE name=?', name);
  let segId;
  if (segRow) { segId = segRow.id; run('UPDATE segments SET rules=?, match=? WHERE id=?', rules, 'all', segId); }
  else segId = Number(run('INSERT INTO segments(name,match,rules,created_at) VALUES(?,?,?,?)', name, 'all', rules, now()).lastInsertRowid);
  const count = segmentContacts({ match: 'all', rules: k[1] }).length;
  need(count > 0, 'Nobody matches — there is no one left to follow up with.');
  const r = run(`INSERT INTO campaigns(name,account_id,subject,subject_b,preheader,mode,html,text,audience,track_opens,track_clicks,ab_auto,ab_pct,ab_hours,send_optimized,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, `Follow-up: ${c.name}`.slice(0, 80), c.account_id, c.subject, '', c.preheader, c.mode, c.html, c.text, JSON.stringify({ segments: [segId] }), c.track_opens, c.track_clicks, 0, 20, 4, c.send_optimized, now());
  return { id: Number(r.lastInsertRowid), count };
});

route('GET', '/api/campaigns/:id/analytics', ({ params }) => {
  const id = Number(params.id);
  const c = need(get('SELECT * FROM campaigns WHERE id=?', id), 'Not found');
  const st = campaignStats(id);
  // first open / first click per message
  const firstOf = (type) => all(`SELECT e.message_id, MIN(e.created_at) ts, m.sent_at, m.variant FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type=? GROUP BY e.message_id`, id, type);
  const opens = firstOf('open'), clicks = firstOf('click');
  const all_ = [...opens, ...clicks].map((x) => x.ts);
  let minTs = Infinity, maxTs = -Infinity;
  for (const x of all_) { if (x < minTs) minTs = x; if (x > maxTs) maxTs = x; }
  const firstSent = get("SELECT MIN(sent_at) s FROM messages WHERE campaign_id=? AND status='sent'", id)?.s;
  const t0 = all_.length ? Math.min(minTs, firstSent ?? Infinity) : 0;
  const span = all_.length ? maxTs - t0 : 0;
  const bucketMs = span > 72 * 3600000 ? 86400000 : 3600000;
  const timeline = [];
  if (all_.length) {
    const b0 = Math.floor(t0 / bucketMs) * bucketMs, b1 = Math.floor(maxTs / bucketMs) * bucketMs;
    const n = Math.min(Math.round((b1 - b0) / bucketMs) + 1, 120);
    for (let i = 0; i < n; i++) timeline.push({ t: b0 + i * bucketMs, opens: 0, clicks: 0 });
    for (const o of opens) { const i = Math.floor((o.ts - b0) / bucketMs); if (timeline[i]) timeline[i].opens++; }
    for (const o of clicks) { const i = Math.floor((o.ts - b0) / bucketMs); if (timeline[i]) timeline[i].clicks++; }
  }
  const hours = new Array(24).fill(0);
  for (const o of opens) hours[new Date(o.ts).getHours()]++;
  const ttf = opens.filter((o) => o.sent_at && o.ts >= o.sent_at).map((o) => (o.ts - o.sent_at) / 60000).sort((a, b) => a - b);
  const medianMin = ttf.length ? ttf[Math.floor(ttf.length / 2)] : null;
  const domains = all(`SELECT lower(substr(c.email, instr(c.email,'@')+1)) AS domain,
      SUM(m.status='sent') sent, SUM(m.status='bounced') bounced,
      COUNT(DISTINCT CASE WHEN e.type='open' THEN m.id END) opened,
      COUNT(DISTINCT CASE WHEN e.type='click' THEN m.id END) clicked
    FROM messages m JOIN contacts c ON c.id=m.contact_id LEFT JOIN events e ON e.message_id=m.id
    WHERE m.campaign_id=? AND m.status IN ('sent','bounced') GROUP BY domain ORDER BY sent DESC LIMIT 10`, id);
  const engaged = all(`SELECT c.email, COUNT(CASE WHEN e.type='open' THEN 1 END) opens, COUNT(CASE WHEN e.type='click' THEN 1 END) clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id JOIN events e ON e.message_id=m.id
    WHERE m.campaign_id=? AND e.type IN ('open','click') GROUP BY m.id ORDER BY clicks DESC, opens DESC LIMIT 10`, id);
  const problems = all(`SELECT status, COALESCE(NULLIF(error,''),'(no detail)') reason, COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('failed','bounced','skipped') GROUP BY status, reason ORDER BY n DESC LIMIT 8`, id);
  const links = all(`SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) unique_clicks FROM events e JOIN links l ON l.id=e.link_id WHERE e.campaign_id=? AND e.type='click' GROUP BY l.id ORDER BY clicks DESC LIMIT 10`, id);

  const pct = (a, b) => (b ? a / b : 0);
  const sent = st.sent, rate = { open: pct(st.opens, sent), click: pct(st.clicks, sent), ctor: pct(st.clicks, st.opens), unsub: pct(st.unsubs, sent), bounce: pct(st.bounced, sent + st.bounced) };
  // plain-language insights
  const insights = [];
  if (!sent) insights.push('Nothing has been delivered yet, so there is nothing to analyse.');
  else {
    if (!st.opens && !st.clicks) insights.push('No opens or clicks recorded. If you sent as plain text, or your public web address is still “localhost”, tracking cannot work (see Settings).');
    const bh = hours.indexOf(Math.max(...hours));
    if (Math.max(...hours) >= 3) insights.push(`Most people opened it around ${String(bh).padStart(2, '0')}:00 (your computer's time) — a good hour to schedule future sends.`);
    if (medianMin !== null) insights.push(`Half of the openers opened within ${medianMin < 60 ? Math.max(1, Math.round(medianMin)) + ' minutes' : (medianMin / 60).toFixed(1) + ' hours'} of delivery.`);
    if (st.opens >= 5) insights.push(`${(rate.ctor * 100).toFixed(0)}% of openers clicked a link${rate.ctor < 0.05 ? ' — try a clearer button or call to action.' : rate.ctor > 0.2 ? ' — strong engagement.' : '.'}`);
    if (links[0]) insights.push(`Top link: ${links[0].url} (${links[0].unique_clicks} people).`);
    const best = domains.filter((d) => d.sent >= 5).map((d) => ({ ...d, r: pct(d.opened, d.sent) })).sort((a, b) => b.r - a.r)[0];
    if (best && best.r > rate.open + 0.1) insights.push(`${best.domain} readers opened most (${(best.r * 100).toFixed(0)}% vs ${(rate.open * 100).toFixed(0)}% overall).`);
    if (rate.bounce > 0.02) insights.push(`Bounce rate is ${(rate.bounce * 100).toFixed(1)}% — above the 2% safe limit. Run “Verify contacts” on the Deliverability page.`);
    if (rate.unsub > 0.01) insights.push(`${(rate.unsub * 100).toFixed(1)}% unsubscribed — higher than usual; check that the content matches what people signed up for.`);
    if (Object.keys(st.variants).length > 1) { const a = st.variants.A, b = st.variants.B; insights.push(`A/B test: subject ${pct(b.opens, b.sent) > pct(a.opens, a.sent) ? 'B' : 'A'} had the higher open rate (${(pct(a.opens, a.sent) * 100).toFixed(0)}% vs ${(pct(b.opens, b.sent) * 100).toFixed(0)}%).`); }
    if (st.opens && sent - st.opens > 0) insights.push(`${sent - st.opens} delivered contacts did not open it. Use “Follow up” to resend to them.`);
  }
  return { stats: st, rate, timeline, bucket: bucketMs === 86400000 ? 'day' : 'hour', hours, medianMin, domains, engaged, problems, links, insights };
});

// ---------- public tracking endpoints ----------
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const pageShell = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><body style="font-family:system-ui,Arial;max-width:480px;margin:12vh auto;padding:0 20px;color:#222;text-align:center">${body}</body>`;

function unsubscribe(m) {
  run("UPDATE contacts SET status='unsubscribed' WHERE id=?", m.contact_id);
  const ce = get('SELECT email FROM contacts WHERE id=?', m.contact_id); if (ce) suppress(ce.email, 'unsubscribe');
  if (!get("SELECT 1 x FROM events WHERE message_id=? AND type='unsub'", m.id)) run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)', m.id, m.campaign_id, m.contact_id, 'unsub', now());
  run("UPDATE enrollments SET status='stopped' WHERE contact_id=? AND status='active'", m.contact_id);
}

async function handleTracking(req, res, url) {
  let m;
  if ((m = url.pathname.match(/^\/t\/o\/((?:w\d+x)?[a-f0-9]+)\.gif$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    if (msg) run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)', msg.id, msg.campaign_id, msg.contact_id, 'open', now());
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' }); res.end(GIF); return true;
  }
  if ((m = url.pathname.match(/^\/t\/c\/((?:w\d+x)?[a-f0-9]+)\/(\d+)$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    const link = get('SELECT * FROM links WHERE id=?', m[2]);
    if (!link) { send(res, 404, 'Link not found', 'text/plain'); return true; }
    if (msg) run('INSERT INTO events(message_id,campaign_id,contact_id,type,link_id,created_at) VALUES(?,?,?,?,?,?)', msg.id, msg.campaign_id, msg.contact_id, 'click', link.id, now());
    res.writeHead(302, { Location: link.url }); res.end(); return true;
  }
  if ((m = url.pathname.match(/^\/u\/((?:w\d+x)?[a-f0-9]+)$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    if (!msg) { send(res, 404, pageShell('Not found', '<h2>Link not recognised</h2>'), 'text/html'); return true; }
    if (req.method === 'POST') { unsubscribe(msg); send(res, 200, pageShell('Unsubscribed', '<h2>You have been unsubscribed.</h2><p>You will not receive any more emails from us.</p>'), 'text/html'); return true; }
    send(res, 200, pageShell('Unsubscribe', `<h2>Unsubscribe from our emails?</h2><form method="post"><button style="font-size:16px;padding:10px 22px;border:0;border-radius:6px;background:#2563eb;color:#fff;cursor:pointer">Yes, unsubscribe me</button></form>`), 'text/html'); return true;
  }
  return false;
}

// ---------- server ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };


// Which client is this request about?  Public links carry it in the token; the admin app sends it with every call.
const requestedWs = (req, url) => {
  const given = req.headers['x-workspace'] || url.searchParams.get('ws');
  if (given) {
    const id = Number(given);
    if (!workspaceExists(id)) throw Object.assign(new Error('That client no longer exists. Reload the page.'), { status: 400 });
    return id;
  }
  const ck = /(?:^|;\s*)mp_ws=(\d+)/.exec(req.headers.cookie || '');
  return ck && workspaceExists(Number(ck[1])) ? Number(ck[1]) : 1;
};
function pickWorkspace(req, url) {
  const p = url.pathname;
  const m = p.match(/^\/(?:t\/o|t\/c|u|confirm|webhook|r|a)\/w(\d+)x/) || p.match(/^\/f\/w(\d+)-/);
  if (m) { if (!workspaceExists(Number(m[1]))) throw Object.assign(new Error('Not found'), { status: 404 }); return Number(m[1]); }
  if (!p.startsWith('/api/') || /^\/api\/(security|login|logout|workspaces)(\/|$)/.test(p)) return 1;
  return requestedWs(req, url);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  if (maintenance.on && url.pathname !== '/healthz') {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '15', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'MailPilot is restoring a backup. Please try again in a minute.' }));
    return;
  }
  if (url.pathname === '/healthz') {
    try { get('SELECT 1 x'); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"ok":true}'); }
    catch { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); }
    return;
  }
  let ws;
  try { ws = pickWorkspace(req, url); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
  inWorkspace(ws, () => handle(req, res, url));
});

async function handle(req, res, url) {
  try {
    if (await handleTracking(req, res, url)) return;
    if (await handleWebhook(req, res, url)) return;
    if (await handlePublic(req, res, url)) return;
    if (await handleShared(req, res, url)) return;
    if (await handleApproval(req, res, url)) return;
    if (await handleAuth(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) {
      // Block cross-site requests from other web pages in the user's browser.
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return send(res, 403, { error: 'Cross-origin request blocked' });
      if (url.pathname === '/api/backup/restore' && req.method === 'POST') return send(res, 200, await restoreArchive(await readBinary(req, 250e6)));
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const raw = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : '';
        const body = raw ? JSON.parse(raw) : {};
        const out = await r.handler({ params: m.groups || {}, query: Object.fromEntries(url.searchParams), body, ws: requestedWs(req, url) });
        if (out?.__raw !== undefined) {
          res.writeHead(200, { 'Content-Type': out.binary ? out.type : out.type + '; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${out.filename}"` });
          return res.end(out.__raw);
        }
        return send(res, 200, out ?? { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }
    let file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
    res.setHeader('X-Frame-Options', 'DENY');
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.message || 'Server error' });
  }
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log(`\n  ${sig} received - saving and shutting down...`); server.close(); closeAllDbs(); setTimeout(() => process.exit(0), 300); });
process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`
  Port ${PORT} is already in use - MailPilot is probably already running at http://localhost:${PORT}
`); process.exit(1); }
  throw e;
});
server.listen(PORT, HOST, () => {
  startWorker(); // only the instance that owns the port sends mail (prevents double sending)
  startBackups();
  console.log(`\n  MailPilot is running  →  http://localhost:${PORT}\n  Data folder: ${DATA_DIR}\n  (Press Ctrl+C to stop. Scheduled emails only send while this window is open.)\n`);
});
