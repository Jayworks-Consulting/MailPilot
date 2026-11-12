// Backups of every client's database.
//  - automatic: one consistent copy per day in <data>/backups/YYYY-MM-DD/ (the newest 7 days are kept)
//  - on demand: a single .tar.gz you can download from Settings
// Copies are made with SQLite's VACUUM INTO, which is safe while MailPilot is running.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA_DIR, listWorkspaces, workspaceDb } from './db.js';

export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const stamp = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const safe = (s) => String(s).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'client';
const fileFor = (w) => `workspace-${w.id}-${safe(w.name)}.db`;

export function copyDb(id, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.unlinkSync(file);
  workspaceDb(id).prepare('VACUUM INTO ?').run(file);
}

const dayFolders = () => (fs.existsSync(BACKUP_DIR) ? fs.readdirSync(BACKUP_DIR).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : []);

export function backupToDisk(keep = 7) {
  const dir = path.join(BACKUP_DIR, stamp());
  for (const w of listWorkspaces()) copyDb(w.id, path.join(dir, fileFor(w)));
  const days = dayFolders();
  for (const d of days.slice(0, Math.max(0, days.length - keep))) fs.rmSync(path.join(BACKUP_DIR, d), { recursive: true, force: true });
  return dir;
}

export function backupStatus() {
  const days = dayFolders();
  const last = days.length ? days[days.length - 1] : '';
  let at = 0;
  if (last) { try { at = fs.statSync(path.join(BACKUP_DIR, last)).mtimeMs; } catch {} }
  return { dir: BACKUP_DIR, days: days.length, last_day: last, last_at: at };
}

export function startBackups() {
  if (process.env.MAILPILOT_NO_BACKUP) return;
  const tick = () => {
    try { if (!fs.existsSync(path.join(BACKUP_DIR, stamp()))) backupToDisk(); } catch (e) { console.error('[backup]', e.message); }
  };
  setTimeout(tick, Number(process.env.MAILPILOT_BACKUP_DELAY_MS) || 120000);
  setInterval(tick, 6 * 3600 * 1000);
}

// ---- a tiny .tar writer (no dependencies)
function tarEntry(name, data, mtime) {
  const h = Buffer.alloc(512);
  h.write(name.slice(0, 99), 0, 'utf8');
  h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(data.length.toString(8).padStart(11, '0') + '\0', 124);
  h.write(Math.floor(mtime / 1000).toString(8).padStart(11, '0') + '\0', 136);
  h.write('        ', 148);
  h.write('0', 156); h.write('ustar\0', 257); h.write('00', 263);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512);
  return Buffer.concat([h, data, pad]);
}

const README = `MailPilot backup
================
This file contains a complete copy of every client's data (contacts, campaigns, reports,
approvals, settings) as SQLite database files, one per client:  workspace-<number>-<name>.db

KEEP IT PRIVATE. It also contains the passwords of your sending accounts.

To restore (on the computer or server that runs MailPilot):
  1. Stop MailPilot.
  2. Unpack this archive (Windows 10/11, Mac and Linux all have:  tar -xzf <file>).
  3. The file for client number 1 replaces  <data folder>/mailpilot.db  (delete the old mailpilot.db-wal and
     mailpilot.db-shm files next to it).
  4. The file for client number N (N = 2, 3...) replaces  <data folder>/workspaces/N/mailpilot.db  (same rule).
  5. Start MailPilot again.
`;

/** One .tar.gz holding a fresh, consistent copy of every client's database. */
export function backupArchive() {
  const tmp = path.join(BACKUP_DIR, '.download');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const root = `mailpilot-backup-${stamp()}`, t = Date.now(), parts = [tarEntry(`${root}/README.txt`, Buffer.from(README), t)];
  try {
    for (const w of listWorkspaces()) {
      const f = path.join(tmp, fileFor(w));
      copyDb(w.id, f);
      parts.push(tarEntry(`${root}/${fileFor(w)}`, fs.readFileSync(f), t));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  parts.push(Buffer.alloc(1024));
  return { name: `${root}.tar.gz`, data: zlib.gzipSync(Buffer.concat(parts)) };
}
