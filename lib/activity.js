// The activity log: who did what, and when. For the admin, and for answering "who changed that?".
//
// It records ACTIONS, not content. An entry says "Dami deleted the list “Old customers”", never the contacts in it,
// never a password or a message body. Nothing is logged for reading screens or for autosaving drafts.
//
// One place decides what is worth recording (the ACTIONS table below) and one place records it (server.js calls
// `describe` and `record` around every API request). Entries live in the main database, so the admin sees every
// client in one list, and they are included in backups. They are kept for KEEP_DAYS.
import { all, get, run, now, inRoot, listWorkspaces } from './db.js';

export const KEEP_DAYS = 400;
const DAY = 86400000;

// [method, path, plain-language label, table to look the name up in]. `*` matches any method.
// Only meaningful changes: sending, deleting, importing, access, settings, backups. Not edits of a draft.
export const ACTIONS = [
  ['POST', /^\/api\/campaigns\/(\d+)\/send$/, 'Sent or scheduled a campaign', 'campaigns'],
  ['POST', /^\/api\/campaigns\/(\d+)\/pause$/, 'Paused a campaign', 'campaigns'],
  ['POST', /^\/api\/campaigns\/(\d+)\/resume$/, 'Resumed a campaign', 'campaigns'],
  ['POST', /^\/api\/campaigns\/(\d+)\/cancel$/, 'Cancelled a campaign', 'campaigns'],
  ['POST', /^\/api\/campaigns\/(\d+)\/archive$/, 'Archived a campaign', 'campaigns'],
  ['DELETE', /^\/api\/campaigns\/(\d+)$/, 'Deleted a campaign', 'campaigns'],
  ['POST', /^\/api\/campaigns\/bulk$/, 'Changed several campaigns at once', ''],
  ['POST', /^\/api\/campaigns\/(\d+)\/follow-up$/, 'Created a follow-up campaign', 'campaigns'],
  ['POST', /^\/api\/send-single$/, 'Sent a single email', ''],
  ['POST', /^\/api\/surveys$/, 'Created a survey', ''],
  ['POST', /^\/api\/surveys\/(\d+)\/status$/, 'Opened, closed or reopened a survey', 'surveys'],
  ['DELETE', /^\/api\/surveys\/(\d+)$/, 'Deleted a survey and its answers', 'surveys'],
  ['POST', /^\/api\/contacts\/import$/, 'Imported contacts', ''],
  ['POST', /^\/api\/contacts\/bulk$/, 'Changed several contacts at once', ''],
  ['POST', /^\/api\/contacts\/(\d+)\/erase$/, 'Erased a contact', ''],
  ['POST', /^\/api\/tags\/delete$/, 'Deleted a tag', ''],
  ['DELETE', /^\/api\/lists\/(\d+)$/, 'Deleted a list', 'lists'],
  ['POST', /^\/api\/lists\/(\d+)\/merge$/, 'Merged two lists', 'lists'],
  ['DELETE', /^\/api\/templates\/(\d+)$/, 'Deleted a template', 'templates'],
  ['DELETE', /^\/api\/segments\/(\d+)$/, 'Deleted a segment', 'segments'],
  ['DELETE', /^\/api\/forms\/(\d+)$/, 'Deleted a signup form', 'forms'],
  ['POST', /^\/api\/suppressions$/, 'Added an address to the do-not-email list', ''],
  ['DELETE', /^\/api\/suppressions\/(\d+)$/, 'Removed an address from the do-not-email list', ''],
  ['POST', /^\/api\/automations$/, 'Created an automation', ''],
  ['PUT', /^\/api\/automations\/(\d+)$/, 'Changed an automation', 'automations'],
  ['DELETE', /^\/api\/automations\/(\d+)$/, 'Deleted an automation', 'automations'],
  ['POST', /^\/api\/automations\/(\d+)\/enroll-existing$/, 'Added existing contacts to an automation', 'automations'],
  ['POST', /^\/api\/accounts$/, 'Added a sending account', ''],
  ['PUT', /^\/api\/accounts\/(\d+)$/, 'Changed a sending account', 'accounts'],
  ['DELETE', /^\/api\/accounts\/(\d+)$/, 'Removed a sending account', 'accounts'],
  ['POST', /^\/api\/workspaces$/, 'Added a client', ''],
  ['POST', /^\/api\/workspaces\/sample$/, 'Created the practice client', ''],
  ['PUT', /^\/api\/workspaces\/(\d+)$/, 'Changed a client (name, colour or archived)', 'workspaces'],
  ['DELETE', /^\/api\/workspaces\/(\d+)$/, 'Deleted a client for good', 'workspaces'],
  ['PUT', /^\/api\/deliverability\/settings$/, 'Changed the automatic safety stop', ''],
  ['PUT', /^\/api\/bcc$/, 'Changed the Bcc copy settings', ''],
  ['PUT', /^\/api\/privacy$/, 'Changed signup protection and privacy settings', ''],
  ['PUT', /^\/api\/archive$/, 'Changed the web version and archive settings', ''],
  ['POST', /^\/api\/campaigns\/(\d+)\/public$/, 'Changed whether a campaign is on the public archive', 'campaigns'],
  ['PUT', /^\/api\/settings$/, 'Changed settings', ''],
  ['PUT', /^\/api\/notifications$/, 'Changed alert settings', ''],
  ['PUT', /^\/api\/footer$/, 'Changed the email footer', ''],
  ['PUT', /^\/api\/email-frame$/, 'Changed the email header and footer design', ''],
  ['PUT', /^\/api\/report\/schedule$/, 'Changed the scheduled report', ''],
  ['POST', /^\/api\/keys$/, 'Created an API key', ''],
  ['DELETE', /^\/api\/keys\/(\d+)$/, 'Deleted an API key', ''],
  ['POST', /^\/api\/outhooks$/, 'Added an outgoing webhook', ''],
  ['DELETE', /^\/api\/outhooks\/(\d+)$/, 'Removed an outgoing webhook', ''],
  ['GET', /^\/api\/backup$/, 'Downloaded a backup of all clients', ''],
  ['GET', /^\/api\/encryption\/key$/, 'Downloaded the encryption key', ''],
  ['POST', /^\/api\/backup\/restore$/, 'Restored a backup', ''],
];

/** What, if anything, is worth recording for this request? Pure, so it can be tested on its own. */
export function describe(method, pathname) {
  const m = String(method || '').toUpperCase();
  for (const [when, re, action, kind] of ACTIONS) {
    if (when !== m) continue;
    const hit = re.exec(pathname);
    if (hit) return { action, kind, id: hit[1] ? Number(hit[1]) : 0 };
  }
  return null;
}

/** The name of the thing being acted on, looked up BEFORE the action (a deleted thing is gone afterwards). */
export function targetName(kind, id) {
  if (!kind || !id) return '';
  try {
    if (kind === 'workspaces') return listWorkspaces().find((w) => w.id === id)?.name || '';
    return get(`SELECT name FROM ${kind} WHERE id=?`, id)?.name || '';
  } catch { return ''; }
}

const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Add one entry. Never throws: a logging problem must not stop real work. */
export function record({ who = 'Unknown', role = '', ws = 1, action, detail = '' }) {
  try {
    inRoot(() => run('INSERT INTO activity(at,ws,who,role,action,detail) VALUES(?,?,?,?,?,?)', now(), Number(ws) || 1, clip(who, 120), clip(role, 20), clip(action, 160), clip(detail, 300)));
  } catch (e) { console.error('[activity]', e.message); }
}

/** Newest first. `ws` = 0 for every client. `before` is an entry id, for "show older". */
export function recent({ ws = 0, limit = 200, before = 0 } = {}) {
  return inRoot(() => {
    const names = new Map(listWorkspaces().map((w) => [w.id, w.name]));
    const rows = all('SELECT * FROM activity WHERE (?=0 OR ws=?) AND (?=0 OR id<?) ORDER BY id DESC LIMIT ?', Number(ws) || 0, Number(ws) || 0, Number(before) || 0, Number(before) || 0, Math.min(Math.max(Number(limit) || 200, 1), 1000));
    return rows.map((r) => ({ ...r, client: names.get(r.ws) || `Client ${r.ws}` }));
  });
}

export const prune = () => { try { inRoot(() => run('DELETE FROM activity WHERE at < ?', now() - KEEP_DAYS * DAY)); } catch { /* try again tomorrow */ } };
