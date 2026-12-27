// Restore a MailPilot backup (.tar.gz made by "Download a backup"). Used to move to another host or recover data.
//
// Safety rules:
//  1. Everything in the file is checked first (real MailPilot databases, complete client list). Nothing is touched if it fails.
//  2. A snapshot of the CURRENT data is saved to backups/before-restore-<time>/ before anything is replaced.
//  3. If replacing fails half-way, the snapshot is put back.
//  4. Sign-in settings and the public web address stay as they are on THIS server (the old server's would break it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { sealStoredSecrets, all, run, getSetting, setSetting, listWorkspaces, closeAllDbs, workspaceDir, maintenance, inRoot, inWorkspace } from './db.js';
import { BACKUP_DIR, copyDb } from './backup.js';
import { workerIsBusy } from './worker.js';

const KEEP_SETTINGS = ['admin_password', 'google_client_id', 'google_client_secret', 'google_allowed', 'base_url',
  'operator_password', 'operator_access', 'google_operators', 'two_factor'];   // an old backup must not undo today's protection
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Minimal .tar reader: returns [{name, data}] for regular files. */
function readTar(buf) {
  const out = [];
  let off = 0, pendingPath = null;
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, n) => { const s = h.subarray(a, a + n); const z = s.indexOf(0); return s.subarray(0, z < 0 ? n : z).toString('utf8'); };
    let name = str(0, 100);
    const prefix = str(345, 155);
    if (prefix) name = prefix + '/' + name;
    const size = parseInt(str(124, 12).trim() || '0', 8);
    const type = String.fromCharCode(h[156]);
    if (!Number.isFinite(size) || size < 0) throw bad('The backup file is damaged.');
    const start = off + 512, end = start + size;
    if (end > buf.length) throw bad('The backup file is damaged (it looks cut short).');
    const data = buf.subarray(start, end);
    off = start + Math.ceil(size / 512) * 512;
    if (type === 'x') { const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8')); pendingPath = m ? m[1] : null; continue; }
    if (type === 'g') continue;
    if (type === '0' || type === '\0') out.push({ name: pendingPath || name, data });
    pendingPath = null;
  }
  return out;
}

/** Open a candidate database read-only and make sure it is a healthy MailPilot database. */
function inspect(file) {
  let d;
  try { d = new DatabaseSync(file, { readOnly: true }); } catch { throw bad('One of the files in this backup is not a valid MailPilot database.'); }
  try {
    let ok;
    try { ok = d.prepare('PRAGMA integrity_check').get().integrity_check === 'ok'; } catch { ok = false; }
    if (!ok) throw bad('One of the databases in this backup is damaged, so nothing was restored.');
    const tables = new Set(d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const t of ['settings', 'accounts', 'contacts', 'campaigns', 'messages']) {
      if (!tables.has(t)) throw bad('This does not look like a MailPilot backup (a database is missing its ' + t + ' table).');
    }
    return { clients: tables.has('workspaces') ? d.prepare('SELECT id,name FROM workspaces ORDER BY id').all() : null };
  } finally { d.close(); }
}

function place(files) {
  for (const [id, src] of files) {
    const dir = workspaceDir(id);
    fs.mkdirSync(path.join(dir, 'outbox'), { recursive: true });
    const target = path.join(dir, 'mailpilot.db');
    for (const ext of ['', '-wal', '-shm']) fs.rmSync(target + ext, { force: true });
    fs.copyFileSync(src, target);
  }
}

const reapply = (keep, users) => inRoot(() => {
  for (const [k, v] of Object.entries(keep)) setSetting(k, v);
  run('DELETE FROM google_users');
  for (const u of users) run('INSERT INTO google_users(email,name,picture,created_at,last_login,blocked) VALUES(?,?,?,?,?,?)', u.email, u.name, u.picture, u.created_at, u.last_login, u.blocked);
});

/** A backup is older than today: what it still had waiting may have gone out since. Nothing is sent again until a person says so. */
function holdSending() {
  for (const w of listWorkspaces()) inWorkspace(w.id, () => {
    const why = 'Paused after a backup was restored. Some of these emails may already have been sent since that backup was made. Check, then press Resume.';
    run("UPDATE campaigns SET status='paused', pause_reason=? WHERE status='sending'", why);
    run("UPDATE campaigns SET status='draft', scheduled_at=NULL, pause_reason=? WHERE status='scheduled' AND scheduled_at<=?", 'Not sent: its time had passed when a backup was restored.', Date.now());
    run("UPDATE messages SET status='skipped', error='Waiting when a backup was restored' WHERE campaign_id IS NULL AND status='queued'");
    run("UPDATE text_messages SET status='skipped', error='Waiting when a backup was restored' WHERE status='queued'");
    run("UPDATE text_campaigns SET status='cancelled', queuing=0 WHERE status='sending'");
    run("UPDATE text_campaigns SET status='draft', scheduled_at=NULL WHERE status='scheduled' AND scheduled_at<=?", Date.now());
  });
}

function pruneSnapshots(keep = 3) {
  if (!fs.existsSync(BACKUP_DIR)) return;
  const dirs = fs.readdirSync(BACKUP_DIR).filter((d) => d.startsWith('before-restore-')).sort();
  for (const d of dirs.slice(0, Math.max(0, dirs.length - keep))) fs.rmSync(path.join(BACKUP_DIR, d), { recursive: true, force: true });
}

export async function restoreArchive(buf) {
  if (!buf || buf.length < 200) throw bad('That file is empty or too small to be a MailPilot backup.');
  let tar;
  try { tar = zlib.gunzipSync(buf, { maxOutputLength: 600e6 }); } catch { throw bad('This is not a MailPilot backup file. Choose the .tar.gz file made by “Download a backup”.'); }
  const entries = readTar(tar);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-restore-'));
  try {
    // 1) check everything before touching anything
    const files = new Map();
    for (const e of entries) {
      const m = /(?:^|\/)workspace-(\d+)-[^/\\]*\.db$/.exec(e.name);
      if (!m) continue; // README and anything else is ignored; names are never used as paths
      const id = Number(m[1]);
      if (!id || id > 9999) throw bad('The backup contains an unexpected file.');
      if (files.has(id)) throw bad('The backup lists the same client twice.');
      const f = path.join(tmp, `ws-${id}.db`);
      fs.writeFileSync(f, e.data);
      files.set(id, f);
    }
    if (!files.has(1)) throw bad('This backup is incomplete: the first client’s data is missing.');
    const info = new Map([...files].map(([id, f]) => [id, inspect(f)]));
    const clients = info.get(1).clients;
    if (!clients || !clients.some((c) => c.id === 1)) throw bad('This backup has no client list. It may come from a very old version of MailPilot.');
    for (const c of clients) if (!files.has(c.id)) throw bad(`The backup is incomplete: the data for “${c.name}” is missing.`);

    // 2) pause MailPilot, snapshot what is here now, swap, resume
    maintenance.on = true;
    try {
      for (let i = 0; i < 100 && workerIsBusy(); i++) await sleep(300);
      if (workerIsBusy()) throw bad('MailPilot is in the middle of sending. Please try again in a minute.', 409);
      const keep = Object.fromEntries(KEEP_SETTINGS.map((k) => [k, getSetting(k)]));
      const users = inRoot(() => all('SELECT * FROM google_users'));
      const snap = path.join(BACKUP_DIR, 'before-restore-' + new Date().toISOString().replace(/[:.]/g, '-'));
      const snapFiles = new Map();
      for (const w of listWorkspaces()) { const f = path.join(snap, `workspace-${w.id}.db`); copyDb(w.id, f); snapFiles.set(w.id, f); }
      closeAllDbs();
      try {
        place(files);
        reapply(keep, users);
        sealStoredSecrets();
        holdSending();
      } catch (e) {
        let back = true;
        try { closeAllDbs(); place(snapFiles); reapply(keep, users); } catch { back = false; }
        throw bad('The restore could not finish (' + String(e.message).slice(0, 120) + '). ' + (back ? 'Your previous data was put back.' : `Your previous data is safe in the backups folder (${path.basename(snap)}).`) + ' If another program is using the data files, close it and try again.', 500);
      }
      pruneSnapshots();
      return { ok: true, clients: listWorkspaces().map((w) => w.name), snapshot: path.basename(snap) };
    } finally { maintenance.on = false; }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
