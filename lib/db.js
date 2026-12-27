import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { seal, unseal, isSealed, setKeyDir } from './secrets.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.MAILPILOT_DATA || path.join(root, 'data');
setKeyDir(DATA_DIR);

// ---------- client workspaces ----------
// Every client gets a completely separate database (and outbox) so one client's contacts, accounts,
// campaigns and reports can never mix with another's. Workspace 1 is the original data folder.
// The "current" workspace follows the request / background job through AsyncLocalStorage.
const als = new AsyncLocalStorage();
const dirOf = (id) => (id === 1 ? DATA_DIR : path.join(DATA_DIR, 'workspaces', String(id)));
const dbs = new Map();

function migrate(d) {
  // 2 MB of cache (the default) means reading the disk again for every report once a list is large; 64 MB and mapped reads do not
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA cache_size = -65536; PRAGMA mmap_size = 268435456;');
  // one transaction for the whole upgrade: a new or old database is brought up to date in one write instead of a hundred, and never half way
  d.exec('BEGIN');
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
DROP INDEX IF EXISTS idx_ev_campaign;
CREATE INDEX IF NOT EXISTS idx_ev_camp_msg ON events(campaign_id, type, message_id);
`);
  d.exec(`
CREATE TABLE IF NOT EXISTS suppressions (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, reason TEXT, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS segments (id INTEGER PRIMARY KEY, name TEXT NOT NULL, match TEXT DEFAULT 'all', rules TEXT DEFAULT '[]', created_at INTEGER);
CREATE TABLE IF NOT EXISTS google_users (email TEXT PRIMARY KEY, name TEXT, picture TEXT, created_at INTEGER, last_login INTEGER, blocked INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS bounce_log (key TEXT PRIMARY KEY, created_at INTEGER);
CREATE TABLE IF NOT EXISTS tx_log (id INTEGER PRIMARY KEY, key_id INTEGER, to_email TEXT, subject TEXT, status TEXT, error TEXT, account_id INTEGER, template TEXT DEFAULT '', idem TEXT DEFAULT '', created_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_tx_idem ON tx_log(key_id, idem);
CREATE TABLE IF NOT EXISTS soft_bounces (id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, message_id INTEGER, at INTEGER, reason TEXT DEFAULT '', source TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS idx_soft_contact ON soft_bounces(contact_id, at);
CREATE TABLE IF NOT EXISTS text_campaigns (id INTEGER PRIMARY KEY, name TEXT NOT NULL, channel TEXT DEFAULT 'sms', body TEXT DEFAULT '', content_sid TEXT DEFAULT '', content_vars TEXT DEFAULT '', audience TEXT DEFAULT '{}', status TEXT DEFAULT 'draft', total INTEGER DEFAULT 0, parts INTEGER DEFAULT 0, scheduled_at INTEGER, created_at INTEGER, sent_at INTEGER);
CREATE TABLE IF NOT EXISTS text_messages (id INTEGER PRIMARY KEY, campaign_id INTEGER, contact_id INTEGER, phone TEXT NOT NULL, channel TEXT DEFAULT 'sms', body TEXT DEFAULT '', parts INTEGER DEFAULT 1, status TEXT DEFAULT 'queued', provider_id TEXT, error TEXT, attempts INTEGER DEFAULT 0, send_at INTEGER, sent_at INTEGER, created_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_textmsg_status ON text_messages(status, send_at);
CREATE INDEX IF NOT EXISTS idx_textmsg_campaign ON text_messages(campaign_id);
CREATE INDEX IF NOT EXISTS idx_textmsg_provider ON text_messages(provider_id);
CREATE TABLE IF NOT EXISTS phone_suppressions (phone TEXT NOT NULL, channel TEXT NOT NULL, reason TEXT DEFAULT '', created_at INTEGER, PRIMARY KEY (phone, channel));
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at INTEGER, ws INTEGER, who TEXT, role TEXT, action TEXT, detail TEXT);
CREATE INDEX IF NOT EXISTS idx_activity_at ON activity(at);
CREATE TABLE IF NOT EXISTS surveys (id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'csat', question TEXT, low_label TEXT DEFAULT '', high_label TEXT DEFAULT '', choices TEXT DEFAULT '[]', comment_prompt TEXT DEFAULT '', thanks TEXT DEFAULT '', status TEXT DEFAULT 'draft', created_at INTEGER, closed_at INTEGER);
CREATE TABLE IF NOT EXISTS survey_responses (id INTEGER PRIMARY KEY, survey_id INTEGER NOT NULL, contact_id INTEGER, message_id INTEGER, score INTEGER, choice TEXT, comment TEXT, created_at INTEGER, updated_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_sr_survey ON survey_responses(survey_id, contact_id);
CREATE TABLE IF NOT EXISTS survey_questions (id INTEGER PRIMARY KEY, survey_id INTEGER NOT NULL, pos INTEGER DEFAULT 0, type TEXT NOT NULL, text TEXT NOT NULL, required INTEGER DEFAULT 0, options TEXT DEFAULT '[]', low_label TEXT DEFAULT '', high_label TEXT DEFAULT '');
CREATE INDEX IF NOT EXISTS idx_sq_survey ON survey_questions(survey_id, pos);
CREATE TABLE IF NOT EXISTS list_optouts (contact_id INTEGER NOT NULL REFERENCES contacts(id) ON DELETE CASCADE, list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE, at INTEGER, PRIMARY KEY (contact_id, list_id));
CREATE TABLE IF NOT EXISTS survey_answers (id INTEGER PRIMARY KEY, response_id INTEGER NOT NULL, question_id INTEGER NOT NULL, num INTEGER, text TEXT);
CREATE INDEX IF NOT EXISTS idx_sa_resp ON survey_answers(response_id);
CREATE TABLE IF NOT EXISTS form_source_views (form_id INTEGER NOT NULL, source TEXT NOT NULL, views INTEGER DEFAULT 0, PRIMARY KEY (form_id, source));
`);
  const addCol = (table, col, def) => {
    if (!d.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  addCol('list_members', 'added_at', 'INTEGER');   // when someone joined the list (older rows are dated by when the contact was created)
  addCol('accounts', 'from_extra', "TEXT DEFAULT ''");   // more From addresses, one per line
  addCol('campaigns', 'from_addr', "TEXT DEFAULT ''");   // which of them this campaign uses ('' = the account's usual one)
  addCol('campaigns', 'headers', "TEXT DEFAULT ''");     // extra email headers, one "Name: value" per line
  addCol('text_campaigns', 'queuing', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'queuing', 'INTEGER DEFAULT 0');   // 1 while a large audience is still being put in the send queue
  d.exec("CREATE TRIGGER IF NOT EXISTS trg_lm_added AFTER INSERT ON list_members WHEN NEW.added_at IS NULL BEGIN UPDATE list_members SET added_at = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE list_id = NEW.list_id AND contact_id = NEW.contact_id; END");
  addCol('contacts', 'verify', "TEXT DEFAULT ''");
  addCol('surveys', 'intro', "TEXT DEFAULT ''");
  addCol('lists', 'public', 'INTEGER DEFAULT 0');                       // shown to people on their preference page
  addCol('lists', 'public_name', "TEXT DEFAULT ''");
  addCol('lists', 'public_about', "TEXT DEFAULT ''");
  for (const c of ['consent_at', 'confirmed_at']) addCol('contacts', c, 'INTEGER');   // proof of when someone agreed, and when they confirmed
  for (const c of ['consent_ip', 'confirmed_ip']) addCol('contacts', c, "TEXT DEFAULT ''");
  addCol('contacts', 'consent_form', 'INTEGER');
  addCol('contacts', 'phone', "TEXT DEFAULT ''");                     // for texts; agreeing to emails is NOT agreeing to texts
  addCol('contacts', 'sms_status', "TEXT DEFAULT 'none'");           // none | subscribed | unsubscribed, separately per channel
  addCol('contacts', 'wa_status', "TEXT DEFAULT 'none'");
  addCol('contacts', 'text_consent_at', 'INTEGER');
  addCol('contacts', 'text_consent_source', "TEXT DEFAULT ''");
  addCol('contacts', 'origin', "TEXT DEFAULT ''");   // the link or place a form signup came from, e.g. instagram or flyer
  addCol('surveys', 'theme', "TEXT DEFAULT '{}'");
  addCol('survey_responses', 'completed_at', 'INTEGER');
  addCol('contacts', 'verify_note', "TEXT DEFAULT ''");
  addCol('accounts', 'warmup', 'INTEGER DEFAULT 0');
  addCol('accounts', 'warmup_start', 'INTEGER');
  addCol('campaigns', 'pause_reason', "TEXT DEFAULT ''");
  addCol('campaigns', 'ab_auto', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'ab_pct', 'INTEGER DEFAULT 20');
  addCol('campaigns', 'ab_hours', 'INTEGER DEFAULT 4');
  addCol('campaigns', 'archived', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'public_archive', 'INTEGER DEFAULT 0');   // shown on the public archive page
  addCol('events', 'device', "TEXT DEFAULT ''");   // what opened or clicked: desktop / mobile / tablet
  addCol('events', 'client', "TEXT DEFAULT ''");   // which mail program, as far as we can tell
  addCol('events', 'machine', 'INTEGER DEFAULT 0'); // 1 when it looks like an automatic open (Apple Mail privacy)
  for (const col of ['country', 'region', 'city']) { addCol('events', col, "TEXT DEFAULT ''"); addCol('contacts', col, "TEXT DEFAULT ''"); } // where they read it (approximate; the IP address itself is never kept)
  d.exec('CREATE INDEX IF NOT EXISTS idx_contacts_country ON contacts(country)');
  d.exec('CREATE INDEX IF NOT EXISTS idx_ev_msg ON events(message_id, type); CREATE INDEX IF NOT EXISTS idx_ev_contact ON events(contact_id, type, created_at); CREATE INDEX IF NOT EXISTS idx_msg_contact ON messages(contact_id, status); CREATE INDEX IF NOT EXISTS idx_msg_sent ON messages(sent_at);');
  // found by scripts/loadtest.mjs: a contact's lists, "how many did this account send today" and the newest-first contacts page
  d.exec('CREATE INDEX IF NOT EXISTS idx_lm_contact ON list_members(contact_id); CREATE INDEX IF NOT EXISTS idx_msg_account ON messages(account_id, status, sent_at); CREATE INDEX IF NOT EXISTS idx_contacts_created ON contacts(created_at)');
  // the send queue in order, and counting one campaign by status: without these the sender slows down as a list grows
  d.exec("CREATE INDEX IF NOT EXISTS idx_msg_queue ON messages(id) WHERE status='queued'; CREATE INDEX IF NOT EXISTS idx_msg_acc_queue ON messages(account_id, id) WHERE status='queued'");
  // 4: an unsubscribe link in an email already sent must keep working after the campaign or the contact is deleted
  d.exec(`CREATE TABLE IF NOT EXISTS gone_tokens (token TEXT PRIMARY KEY, email TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS keep_unsub_msg BEFORE DELETE ON messages WHEN old.token IS NOT NULL AND old.sent_at IS NOT NULL
      BEGIN INSERT OR IGNORE INTO gone_tokens(token,email) SELECT old.token, email FROM contacts WHERE id=old.contact_id; END;
    CREATE TRIGGER IF NOT EXISTS keep_unsub_contact BEFORE DELETE ON contacts
      BEGIN INSERT OR IGNORE INTO gone_tokens(token,email) SELECT token, old.email FROM messages WHERE contact_id=old.id AND token IS NOT NULL AND sent_at IS NOT NULL; END`);
  addCol('campaigns', 'ab_winner', "TEXT DEFAULT ''");
  addCol('campaigns', 'ab_decide_at', 'INTEGER');
  addCol('campaigns', 'send_optimized', 'INTEGER DEFAULT 0');
  addCol('contacts', 'source', "TEXT DEFAULT ''");
  addCol('accounts', 'in_type', "TEXT DEFAULT 'imap'");
  addCol('accounts', 'auth_error', "TEXT DEFAULT ''");
  addCol('accounts', 'auth_error_at', 'INTEGER');
  addCol('accounts', 'in_error', "TEXT DEFAULT ''");
  addCol('campaigns', 'approval_token', "TEXT DEFAULT ''");
  addCol('automations', 'config', "TEXT DEFAULT '{}'");
  addCol('contacts', 'notes', "TEXT DEFAULT ''");
  addCol('campaigns', 'utm_on', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'reply_mode', "TEXT DEFAULT ''");
  addCol('campaigns', 'reply_to', "TEXT DEFAULT ''");
  addCol('campaigns', 'utm_source', "TEXT DEFAULT ''");
  addCol('campaigns', 'utm_medium', "TEXT DEFAULT ''");
  addCol('campaigns', 'utm_campaign', "TEXT DEFAULT ''");
  addCol('enrollments', 'enrolled_at', 'INTEGER');
  addCol('enrollments', 'ended_reason', "TEXT DEFAULT ''");
  addCol('campaigns', 'require_approval', 'INTEGER DEFAULT 0');
  addCol('campaigns', 'show_header', 'INTEGER');
  addCol('campaigns', 'show_footer', 'INTEGER');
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
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY, scope TEXT NOT NULL, owner_id INTEGER NOT NULL, name TEXT NOT NULL, type TEXT, size INTEGER, data BLOB, created_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_att_owner ON attachments(scope, owner_id);
CREATE TABLE IF NOT EXISTS inbox_snooze (
  id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, folder TEXT NOT NULL, uid INTEGER NOT NULL, until INTEGER NOT NULL, subject TEXT DEFAULT '', from_name TEXT DEFAULT '', created_at INTEGER
);
CREATE TABLE IF NOT EXISTS cal_notes (id INTEGER PRIMARY KEY, day TEXT NOT NULL, title TEXT NOT NULL, color TEXT DEFAULT '', created_at INTEGER);
CREATE TABLE IF NOT EXISTS images (
  id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, size INTEGER, width INTEGER, height INTEGER, data BLOB, created_at INTEGER
);
CREATE TABLE IF NOT EXISTS api_keys (id INTEGER PRIMARY KEY, name TEXT, prefix TEXT, hash TEXT UNIQUE, created_at INTEGER, last_used INTEGER);
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY, name TEXT DEFAULT '', url TEXT NOT NULL, events TEXT DEFAULT '[]', secret TEXT, active INTEGER DEFAULT 1, created_at INTEGER, last_status TEXT DEFAULT '', last_at INTEGER, failures INTEGER DEFAULT 0
);
`);
  addCol('confirmations', 'used_at', 'INTEGER');       // a confirmation link that was already used keeps saying "confirmed"
  addCol('templates', 'preheader', "TEXT DEFAULT ''");
  addCol('templates', 'category', "TEXT DEFAULT ''");
  addCol('templates', 'description', "TEXT DEFAULT ''");
  addCol('templates', 'starred', "INTEGER DEFAULT 0");
  addCol('templates', 'uses', "INTEGER DEFAULT 0");
  addCol('templates', 'last_used', "INTEGER");
  addCol('templates', 'updated_at', "INTEGER");
  addCol('forms', 'status', "TEXT DEFAULT 'on'");
  addCol('forms', 'title', "TEXT DEFAULT ''");
  addCol('forms', 'description', "TEXT DEFAULT ''");
  addCol('forms', 'fields', "TEXT DEFAULT '[]'");
  addCol('forms', 'consent_text', "TEXT DEFAULT ''");
  addCol('forms', 'tags', "TEXT DEFAULT ''");
  addCol('forms', 'style', "TEXT DEFAULT '{}'");
  addCol('forms', 'confirm_intro', "TEXT DEFAULT ''");
  addCol('forms', 'confirm_button', "TEXT DEFAULT ''");
  addCol('forms', 'confirmed_message', "TEXT DEFAULT ''");
  addCol('forms', 'confirmed_url', "TEXT DEFAULT ''");
  addCol('forms', 'views', "INTEGER DEFAULT 0");
  addCol('forms', 'notify', 'INTEGER DEFAULT 0');
  // looked up on every open, click and worker tick: without these they read the whole table each time
  d.exec(`CREATE INDEX IF NOT EXISTS idx_msg_automation ON messages(automation_id, step_index, status);
    CREATE INDEX IF NOT EXISTS idx_enr_contact ON enrollments(contact_id, status);
    CREATE INDEX IF NOT EXISTS idx_enr_due ON enrollments(status, next_run_at);
    CREATE INDEX IF NOT EXISTS idx_contacts_source ON contacts(source, status);
    CREATE INDEX IF NOT EXISTS idx_soft_message ON soft_bounces(message_id);
    CREATE INDEX IF NOT EXISTS idx_textmsg_contact ON text_messages(contact_id);
    CREATE INDEX IF NOT EXISTS idx_ev_type_time ON events(type, created_at, message_id);
    DROP INDEX IF EXISTS idx_ev_time;`);
  // two indexes that now also hold what the reports group by, so counting never has to visit the emails themselves
  const covering = (name, cols) => {
    if (d.prepare(`PRAGMA index_info(${name})`).all().map((c) => c.name).join() !== cols.join()) d.exec(`DROP INDEX IF EXISTS ${name}; CREATE INDEX ${name} ON messages(${cols.join()})`);
  };
  covering('idx_msg_status_sent', ['status', 'sent_at', 'contact_id', 'campaign_id', 'automation_id']);
  covering('idx_msg_camp_status', ['campaign_id', 'status', 'variant']);
  // SQLite gives a new row the number of the last one deleted. Whatever still points at a deleted number must let go of it,
  // or the next person, campaign or automation inherits the old one's history (and even its queued emails).
  d.exec(`CREATE TRIGGER IF NOT EXISTS detach_contact AFTER DELETE ON contacts BEGIN
      UPDATE messages SET status='skipped', error='Contact removed' WHERE contact_id=old.id AND status IN ('queued','held');
      UPDATE messages SET contact_id=-old.id WHERE contact_id=old.id;
      UPDATE events SET contact_id=-old.id WHERE contact_id=old.id;
      UPDATE survey_responses SET contact_id=NULL WHERE contact_id=old.id;
      UPDATE text_messages SET status='skipped', error='Contact removed' WHERE contact_id=old.id AND status='queued';
      UPDATE text_messages SET contact_id=NULL WHERE contact_id=old.id;
      DELETE FROM confirmations WHERE contact_id=old.id;
    END;
    CREATE TRIGGER IF NOT EXISTS detach_campaign AFTER DELETE ON campaigns BEGIN DELETE FROM approvals WHERE campaign_id=old.id; END;
    CREATE TRIGGER IF NOT EXISTS detach_automation AFTER DELETE ON automations BEGIN
      UPDATE messages SET automation_id=-old.id WHERE automation_id=old.id;
    END;`);
}

/** The list of clients lives in workspace 1 (also run after a restore, which can bring in an older copy). */
function ensureRegistry(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS workspaces (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, color TEXT DEFAULT '#2563eb', archived INTEGER DEFAULT 0, created_at INTEGER
);`);
  for (const [c, def] of [['contact_name', "TEXT DEFAULT ''"], ['contact_email', "TEXT DEFAULT ''"], ['website', "TEXT DEFAULT ''"], ['industry', "TEXT DEFAULT ''"], ['notes', "TEXT DEFAULT ''"], ['pinned', 'INTEGER DEFAULT 0']]) {
    if (!d.prepare('PRAGMA table_info(workspaces)').all().some((x) => x.name === c)) d.exec(`ALTER TABLE workspaces ADD COLUMN ${c} ${def}`);
  }
}

/** Refresh what SQLite knows about table sizes. Without it, reports on a large list pick plans that are up to 50 times slower. */
export function optimize(d) { try { d.exec('PRAGMA analysis_limit = 400; PRAGMA optimize = 0x10002;'); } catch (e) { console.error('[optimize]', e.message); } }

function open(id) {
  let d = dbs.get(id);
  if (!d) {
    const dir = dirOf(id);
    fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
    d = new DatabaseSync(path.join(dir, 'mailpilot.db'));
    try { migrate(d); if (id === 1) ensureRegistry(d); d.exec('COMMIT'); } catch (e) { d.close(); throw e; }
    optimize(d);
    dbs.set(id, d);
  }
  return d;
}

const rootHandle = () => open(1);
open(1);
if (!rootHandle().prepare('SELECT 1 x FROM workspaces WHERE id=1').get()) {
  rootHandle().prepare('INSERT INTO workspaces(id,name,color,archived,created_at) VALUES(1,?,?,0,?)').run('My first client', '#2563eb', Date.now());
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
  setAsideWorkspaceDir(id);                  // a folder left over under this number must never become the new client's data
  open(id);
  return id;
}
export function setAsideWorkspaceDir(id) {
  const dir = dirOf(Number(id));
  if (Number(id) === 1 || !fs.existsSync(dir)) return;
  const d = dbs.get(Number(id));
  try { d?.close(); } catch { /* already closed */ }
  dbs.delete(Number(id));
  fs.renameSync(dir, `${dir}-old-${Date.now()}`);
}
export const updateWorkspace = (id, name, color, archived) =>
  rootHandle().prepare('UPDATE workspaces SET name=?, color=?, archived=? WHERE id=?').run(name, color, archived ? 1 : 0, id);
/** Run fn once for every active client (used by the background sender). */
export async function forEachWorkspace(fn) {
  for (const w of activeWorkspaces()) await als.run(w.id, () => fn(w));
}
export const workspaceDb = (id) => open(Number(id));
/** Details about a client that you keep for yourself: who to contact, their website, notes, pinned. */
export function updateWorkspaceMeta(id, m) {
  rootHandle().prepare('UPDATE workspaces SET contact_name=?, contact_email=?, website=?, industry=?, notes=?, pinned=? WHERE id=?').run(m.contact_name, m.contact_email, m.website, m.industry, m.notes, m.pinned ? 1 : 0, Number(id));
}
/** Remove an archived client and everything in it for good. */
export function deleteWorkspace(id) {
  id = Number(id);
  if (id === 1) throw new Error('The first client cannot be deleted.');
  const d = dbs.get(id);
  try { d?.close(); } catch { /* already closed */ }
  dbs.delete(id);
  rootHandle().prepare('DELETE FROM workspaces WHERE id=?').run(id);
  fs.rmSync(dirOf(id), { recursive: true, force: true });
}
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
// Secrets are stored encrypted (see secrets.js) and opened here, so the rest of the code sees plain values.
const SECRET_COLS = ['pass', 'secret'];
const opened = (r) => { if (r) for (const k of SECRET_COLS) if (isSealed(r[k])) r[k] = unseal(r[k]) ?? ''; return r; };
// Building a new statement for every call leaves hundreds of thousands of them for the memory cleanup during a large
// import, which stalls the whole app for seconds. So each database keeps the ones it has built and uses them again.
const statements = new WeakMap(); // database -> Map(sql -> statement)
function prepared(sql) {
  const d = open(currentWs());
  let m = statements.get(d);
  if (!m) statements.set(d, m = new Map());
  let st = m.get(sql);
  if (!st) { if (m.size >= 500) m.clear(); m.set(sql, st = d.prepare(sql)); }
  return st;
}
// Only plain values may be bound. A list or object from a request would be read as named parameters and shift every value after it.
function plain(p) {
  for (const v of p) if (v !== null && typeof v === 'object' && !ArrayBuffer.isView(v)) throw Object.assign(new Error('Something in that request is not in the expected format.'), { status: 400 });
  return p;
}
export const all = (sql, ...p) => prepared(sql).all(...plain(p)).map(opened);
export const get = (sql, ...p) => opened(prepared(sql).get(...plain(p)));
export { seal as sealSecret };
export const run = (sql, ...p) => prepared(sql).run(...plain(p));
/** Let waiting requests (opens, clicks, unsubscribes) be answered between two batches of a long job.
 *  Never call it inside tx(): everything shares one database connection. */
export const breathe = () => new Promise((resolve) => setTimeout(resolve, 10));
const caches = new WeakMap(); // database -> Map(key -> { stamp, until, value })
/** Keep the result of a slow read for a short while, and only for as long as nothing at all has been written to the database.
 *  Each client's database has its own store, and a reopened database (after a restore) starts empty. Do not change the value. */
export function cached(key, ms, fn) {
  const d = open(currentWs());
  let m = caches.get(d);
  if (!m) caches.set(d, m = new Map());
  const stamp = () => prepared('SELECT total_changes() n').get().n + ':' + prepared('PRAGMA data_version').get().data_version;
  const was = stamp(), hit = m.get(key);
  if (hit && hit.stamp === was && Date.now() < hit.until) return hit.value;
  const value = fn();
  if (m.size >= 50) m.clear();
  m.set(key, { stamp: was, until: Date.now() + ms, value });
  return value;
}
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Settings that belong to the whole app (sign-in, public address) are shared by every client;
// everything else (company address, alert email, webhook secret...) is kept per client.
const GLOBAL_KEYS = new Set(['admin_password', 'google_client_id', 'google_client_secret', 'google_allowed', 'base_url', 'agency_name', 'agency_logo']);
const SEALED_SETTINGS = new Set(['google_client_secret']);
// the AI writing key (lib/ai.js, names starting "ai.") is the owner's, so every client shares it
const settingsDb = (key) => (GLOBAL_KEYS.has(key) || key.startsWith('ai.') ? rootHandle() : db);
export function getSetting(key, fallback = '') {
  const r = settingsDb(key).prepare('SELECT value FROM settings WHERE key=?').get(key);
  return r ? (SEALED_SETTINGS.has(key) ? unseal(r.value) ?? '' : r.value) : fallback;
}
export function setSetting(key, value) {
  settingsDb(key).prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, SEALED_SETTINGS.has(key) ? seal(String(value ?? '')) : String(value ?? ''));
}

/**
 * Encrypt any secret that is still stored as plain text (older versions), in one database.
 * A secret sealed with a different key (e.g. a backup restored on another server) cannot be opened:
 * the account is cleared and flagged so the password can simply be typed again.
 * When something was changed, the file is rewritten (VACUUM) so no old plain copy stays in free space.
 */
export function sealHandle(d, { clear = true } = {}) {
  const out = { sealed: 0, lost: 0 };
  const LOST = 'The password could not be unlocked on this server (it was saved with a different encryption key). Type the password again.';
  const has = (t) => !!d.prepare("SELECT 1 x FROM sqlite_master WHERE type='table' AND name=?").get(t);
  if (has('accounts')) for (const a of d.prepare("SELECT id, pass FROM accounts WHERE COALESCE(pass,'')<>''").all()) {
    if (!isSealed(a.pass)) { const s = seal(a.pass); if (isSealed(s)) { d.prepare('UPDATE accounts SET pass=? WHERE id=?').run(s, a.id); out.sealed++; } }
    else if (clear && unseal(a.pass) === null) { d.prepare("UPDATE accounts SET pass='', auth_error=?, auth_error_at=? WHERE id=?").run(LOST, Date.now(), a.id); out.lost++; }
  }
  if (has('webhooks')) for (const h of d.prepare("SELECT id, secret FROM webhooks WHERE COALESCE(secret,'')<>''").all()) {
    if (!isSealed(h.secret)) { const s = seal(h.secret); if (isSealed(s)) { d.prepare('UPDATE webhooks SET secret=? WHERE id=?').run(s, h.id); out.sealed++; } }
    else if (clear && unseal(h.secret) === null) { d.prepare('UPDATE webhooks SET secret=? WHERE id=?').run(seal('whsec_' + crypto.randomBytes(18).toString('hex')), h.id); out.lost++; }
  }
  if (has('settings')) {
    const g = d.prepare("SELECT value FROM settings WHERE key='google_client_secret'").get();
    if (g && g.value) {
      if (!isSealed(g.value)) { const s = seal(g.value); if (isSealed(s)) { d.prepare("UPDATE settings SET value=? WHERE key='google_client_secret'").run(s); out.sealed++; } }
      else if (clear && unseal(g.value) === null) { d.prepare("UPDATE settings SET value='' WHERE key='google_client_secret'").run(); out.lost++; }
    }
  }
  if (out.sealed || out.lost) { try { d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.exec('VACUUM'); } catch {} }
  return out;
}

/** Encrypt leftover plain-text secrets in every client's database. */
export function sealStoredSecrets() {
  const out = { sealed: 0, lost: 0 };
  for (const w of listWorkspaces()) { const r = sealHandle(open(w.id)); out.sealed += r.sealed; out.lost += r.lost; }
  return out;
}

/** The same for the copies in the backups folder (older daily backups may still hold plain passwords). */
export function sealBackupFiles(dirPath) {
  let n = 0;
  const walk = (dd) => { let ents = []; try { ents = fs.readdirSync(dd, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const f = path.join(dd, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.db')) { let d; try { d = new DatabaseSync(f); n += sealHandle(d, { clear: false }).sealed; } catch {} finally { try { d?.close(); } catch {} } }
    } };
  walk(dirPath);
  return n;
}
