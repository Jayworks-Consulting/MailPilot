import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.MAILPILOT_DATA || path.join(root, 'data');

// ---------- client workspaces ----------
// Every client gets a completely separate database (and outbox) so one client's contacts, accounts,
// campaigns and reports can never mix with another's. Workspace 1 is the original data folder.
// The "current" workspace follows the request / background job through AsyncLocalStorage.
const als = new AsyncLocalStorage();
const dirOf = (id) => (id === 1 ? DATA_DIR : path.join(DATA_DIR, 'workspaces', String(id)));
const dbs = new Map();

function migrate(d) {
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  d.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'smtp',
  host TEXT, port INTEGER, secure INTEGER DEFAULT 0, user TEXT, pass TEXT,
  from_name TEXT, from_email TEXT, reply_to TEXT,
  imap_host TEXT, imap_port INTEGER DEFAULT 993, imap_secure INTEGER DEFAULT 1,
  per_minute INTEGER DEFAULT 30, daily_limit INTEGER DEFAULT 0, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS lists (id INTEGER PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER);
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  first_name TEXT DEFAULT '', last_name TEXT DEFAULT '', fields TEXT DEFAULT '{}',
  tags TEXT DEFAULT '', status TEXT DEFAULT 'subscribed', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS list_members (
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  PRIMARY KEY (list_id, contact_id)
);
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, mode TEXT DEFAULT 'html',
  subject TEXT DEFAULT '', html TEXT DEFAULT '', text TEXT DEFAULT '', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, account_id INTEGER, subject TEXT DEFAULT '',
  subject_b TEXT DEFAULT '', preheader TEXT DEFAULT '', mode TEXT DEFAULT 'html',
  html TEXT DEFAULT '', text TEXT DEFAULT '', audience TEXT DEFAULT '{}',
  status TEXT DEFAULT 'draft', scheduled_at INTEGER, created_at INTEGER, sent_at INTEGER,
  track_opens INTEGER DEFAULT 1, track_clicks INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS automations (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, account_id INTEGER, trigger_list_id INTEGER,
  active INTEGER DEFAULT 0, steps TEXT DEFAULT '[]', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY, automation_id INTEGER NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
  contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  step_index INTEGER DEFAULT 0, next_run_at INTEGER, status TEXT DEFAULT 'active',
  UNIQUE (automation_id, contact_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, campaign_id INTEGER, automation_id INTEGER, step_index INTEGER,
  contact_id INTEGER NOT NULL, account_id INTEGER, status TEXT DEFAULT 'queued',
  variant TEXT DEFAULT 'A', error TEXT, token TEXT UNIQUE, attempts INTEGER DEFAULT 0,
  created_at INTEGER, send_at INTEGER, sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_msg_status ON messages(status, send_at);
CREATE INDEX IF NOT EXISTS idx_msg_campaign ON messages(campaign_id);
CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY, url TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, message_id INTEGER, campaign_id INTEGER, contact_id INTEGER,
  type TEXT, link_id INTEGER, created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ev_campaign ON events(campaign_id, type);
`);
  d.exec(`
CREATE TABLE IF NOT EXISTS suppressions (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, reason TEXT, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS segments (id INTEGER PRIMARY KEY, name TEXT NOT NULL, match TEXT DEFAULT 'all', rules TEXT DEFAULT '[]', created_at INTEGER);
CREATE TABLE IF NOT EXISTS google_users (email TEXT PRIMARY KEY, name TEXT, picture TEXT, created_at INTEGER, last_login INTEGER, blocked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS bounce_log (key TEXT PRIMARY KEY, created_at INTEGER);
`);
  const addCol = (table, col, def) => {
    if (!d.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addCol('contacts', 'verify', "TEXT DEFAULT ''");
  addCol('contacts', 'verify_note', "TEXT DEFAULT ''");
  addCol('accounts', 'warmup', 'INTEGER DEFAULT 0');
  addCol('accounts', 'warmup_start', 'INTEGER');
  addCol('campaigns', 'pause_reason', "TEXT DEFAULT ''");
  addCol('campaigns', 'ab_auto', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'ab_pct', 'INTEGER DEFAULT 20');
  addCol('campaigns', 'ab_hours', 'INTEGER DEFAULT 4');
  addCol('campaigns', 'ab_winner', "TEXT DEFAULT ''");
  addCol('campaigns', 'ab_decide_at', 'INTEGER');
  addCol('campaigns', 'send_optimized', 'INTEGER DEFAULT 0');
  addCol('contacts', 'source', "TEXT DEFAULT ''");
  addCol('accounts', 'in_type', "TEXT DEFAULT 'imap'");
  addCol('accounts', 'auth_error', "TEXT DEFAULT ''");
  addCol('accounts', 'auth_error_at', 'INTEGER');
  addCol('accounts', 'in_error', "TEXT DEFAULT ''");
  addCol('campaigns', 'approval_token', "TEXT DEFAULT ''");
  addCol('campaigns', 'require_approval', 'INTEGER DEFAULT 0');
  d.exec(`
CREATE TABLE IF NOT EXISTS forms (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, list_id INTEGER, double_optin INTEGER DEFAULT 1, ask_name INTEGER DEFAULT 1,
  account_id INTEGER, button_text TEXT DEFAULT 'Subscribe', success_message TEXT DEFAULT 'Thanks! Please check your inbox to confirm your subscription.',
  redirect_url TEXT DEFAULT '', confirm_subject TEXT DEFAULT 'Please confirm your subscription', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS confirmations (token TEXT PRIMARY KEY, contact_id INTEGER NOT NULL, form_id INTEGER NOT NULL, created_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_ev_contact ON events(contact_id, type);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL, round INTEGER NOT NULL, hash TEXT NOT NULL, status TEXT DEFAULT 'pending',
  requested_at INTEGER, decided_at INTEGER, reviewer TEXT DEFAULT '', comment TEXT DEFAULT '', by_client INTEGER DEFAULT 1, seen INTEGER DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_appr_campaign ON approvals(campaign_id);
`);
}

function open(id) {
  let d = dbs.get(id);
  if (!d) {
    const dir = dirOf(id);
    fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
    d = new DatabaseSync(path.join(dir, 'mailpilot.db'));
    migrate(d);
    dbs.set(id, d);
  }
  return d;
}

const rootHandle = () => open(1);
open(1);
// The registry of clients lives in the original database (workspace 1).
rootHandle().exec(`CREATE TABLE IF NOT EXISTS workspaces (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT DEFAULT '#2563eb', archived INTEGER DEFAULT 0, created_at INTEGER
);`);
if (!rootHandle().prepare('SELECT 1 x FROM workspaces WHERE id=1').get()) {
  rootHandle().prepare('INSERT INTO workspaces(id,name,color,archived,created_at) VALUES(1,?,?,0,?)').run('Main workspace', '#2563eb', Date.now());
}

/** id of the client workspace the current request / job is working in (1 when none is set). */
export const currentWs = () => als.getStore() ?? 1;
/** Run fn inside a client workspace. */
export const inWorkspace = (id, fn) => als.run(Number(id) || 1, fn);
/** Run fn outside any client workspace (sign-in settings, the client list itself). */
export const inRoot = (fn) => als.run(1, fn);
export const outboxDir = () => path.join(dirOf(currentWs()), 'outbox');
export const workspaceExists = (id) => !!rootHandle().prepare('SELECT 1 x FROM workspaces WHERE id=?').get(Number(id));
export const listWorkspaces = () => rootHandle().prepare('SELECT * FROM workspaces ORDER BY id').all();
export const activeWorkspaces = () => rootHandle().prepare('SELECT * FROM workspaces WHERE archived=0 ORDER BY id').all();
export function createWorkspace(name, color) {
  const id = (rootHandle().prepare('SELECT MAX(id) m FROM workspaces').get().m || 1) + 1;
  rootHandle().prepare('INSERT INTO workspaces(id,name,color,archived,created_at) VALUES(?,?,?,0,?)').run(id, name, color, Date.now());
  open(id);
  return id;
}
export const updateWorkspace = (id, name, color, archived) =>
  rootHandle().prepare('UPDATE workspaces SET name=?, color=?, archived=? WHERE id=?').run(name, color, archived ? 1 : 0, id);
/** Run fn once for every active client (used by the background sender). */
export async function forEachWorkspace(fn) {
  for (const w of activeWorkspaces()) await als.run(w.id, () => fn(w));
}
export const workspaceDb = (id) => open(Number(id));
export const workspaceDir = (id) => dirOf(Number(id));
/** While a backup is being restored, the sender and the web server stand still. */
export const maintenance = { on: false };
export function closeAllDbs() {
  for (const d of dbs.values()) { try { d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); } catch {} }
  dbs.clear();
}

/** The database of the current workspace (a transparent stand-in so existing code needs no changes). */
export const db = new Proxy({}, {
  get(_, k) { const d = open(currentWs()); const v = d[k]; return typeof v === 'function' ? v.bind(d) : v; },
});

export const now = () => Date.now();
export function suppress(email, reason) {
  db.prepare('INSERT OR IGNORE INTO suppressions(email,reason,created_at) VALUES(?,?,?)').run(String(email).trim().toLowerCase(), reason, Date.now());
}
export const unsuppress = (email) => db.prepare('DELETE FROM suppressions WHERE email=?').run(String(email).trim().toLowerCase());
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Settings that belong to the whole app (sign-in, public address) are shared by every client;
// everything else (company address, alert email, webhook secret...) is kept per client.
const GLOBAL_KEYS = new Set(['admin_password', 'google_client_id', 'google_client_secret', 'google_allowed', 'base_url', 'agency_name', 'agency_logo']);
const settingsDb = (key) => (GLOBAL_KEYS.has(key) ? rootHandle() : db);
export function getSetting(key, fallback = '') {
  const r = settingsDb(key).prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? r.value : fallback;
}
export function setSetting(key, value) {
  settingsDb(key).prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value ?? ''));
}
