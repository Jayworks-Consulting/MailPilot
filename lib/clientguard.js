// A client-wide safety stop for sending.
//
// worker.js already pauses ONE campaign when its own bounce or complaint rate is too high. That cannot see a client
// who sends many small campaigns, or an automation. This guard looks at everything a client has sent recently and,
// when the rate is too high, stops ALL sending for that client until the admin has looked and pressed Resume.
//
// It uses the same limits as the campaign guard (Deliverability → Automatic safety stop), so there is one setting.
// Emails stay queued while paused; nothing is deleted. After a resume, only emails sent from that moment on are counted,
// so the same bad numbers cannot pause it again straight away.
import { all, get, run, now, getSetting, setSetting, currentWs } from './db.js';
import { delivSettings } from './delivhealth.js';
import { record } from './activity.js';

export const WINDOW_DAYS = 7;          // look at the last week...
export const MIN_PROCESSED = 100;      // ...but only judge a bounce rate once at least this many emails have gone out
export const MIN_COMPLAINTS = 3;       // ...and a complaint rate once at least this many people marked spam
const DAY = 86400000;

const read = () => { try { return JSON.parse(getSetting('sending_pause') || 'null'); } catch { return null; } };

/** { paused, reason, at } for the current client. */
export const sendingState = () => { const p = read(); return p ? { paused: true, reason: p.reason, at: p.at, stats: p.stats || null } : { paused: false }; };
export const isPaused = () => !!read();

/** What this client has sent since `since`, counting campaigns and automations together. */
export function recentStats(since = now() - WINDOW_DAYS * DAY) {
  const resumed = Number(getSetting('sending_resumed_at') || 0);
  const from = Math.max(since, resumed);
  const n = (sql, ...p) => get(sql, ...p).n;
  const sent = n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND COALESCE(sent_at, send_at) >= ?", from);
  const bounced = n("SELECT COUNT(*) n FROM messages WHERE status='bounced' AND COALESCE(sent_at, send_at) >= ?", from);
  const complaints = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='complaint' AND created_at >= ?", from);
  return { since: from, sent, bounced, processed: sent + bounced, complaints };
}

/** Pure: should sending stop, and why? Thresholds are percentages, as in the Deliverability settings. */
export function judge(stats, { bounce_pause, complaint_pause }) {
  if (stats.processed >= MIN_PROCESSED && stats.bounced / stats.processed > bounce_pause / 100)
    return `Sending was paused automatically: ${stats.bounced} of the last ${stats.processed} emails bounced (${(stats.bounced / stats.processed * 100).toFixed(1)}%), above your limit of ${bounce_pause}%. Clean the list (Deliverability → Verify contacts) before resuming.`;
  if (stats.complaints >= MIN_COMPLAINTS && stats.complaints / Math.max(stats.sent, 1) > complaint_pause / 100)
    return `Sending was paused automatically: ${stats.complaints} people marked ${stats.sent} recent emails as spam (${(stats.complaints / Math.max(stats.sent, 1) * 100).toFixed(2)}%), above your limit of ${complaint_pause}%. Look at who you are emailing and what you send before resuming.`;
  return '';
}

export function pauseSending(reason, stats = null) {
  setSetting('sending_pause', JSON.stringify({ reason, at: now(), stats }));
  record({ who: 'MailPilot', role: 'system', ws: currentWs(), action: 'Paused all sending automatically', detail: reason });
}

export function resumeSending(actor = { who: 'Admin', role: 'admin' }) {
  setSetting('sending_pause', '');
  setSetting('sending_resumed_at', String(now()));
  record({ who: actor.who, role: actor.role, ws: currentWs(), action: 'Resumed sending after an automatic pause' });
}

const lastLook = new Map();            // client -> when it was last checked (once a minute is plenty)
/** Look at the current client. Returns the reason if it just paused, otherwise ''. */
export function checkClient({ force = false } = {}) {
  const ws = currentWs(), t = now();
  if (!force && t - (lastLook.get(ws) || 0) < 60000) return '';
  lastLook.set(ws, t);
  const ds = delivSettings();
  if (!ds.auto_pause || isPaused()) return '';
  const stats = recentStats(), why = judge(stats, ds);
  if (why) pauseSending(why, stats);
  return why;
}
