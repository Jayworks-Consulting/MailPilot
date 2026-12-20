// Client approval of a campaign before it is sent. Works inside the current client workspace.
//
// One private link per campaign. Each time the sender asks for a review it becomes a new "round".
// A client's approval is tied to a fingerprint of the exact email (subject, body, sender, audience):
// if anything changes afterwards, the approval no longer counts and sending is blocked until they approve again.
import crypto from 'node:crypto';
import { all, get, run, now } from './db.js';
import { newToken, safeJson } from './render.js';

const stable = (v) => {
  if (Array.isArray(v)) { const a = v.map(stable); return a.every((x) => typeof x === 'number') ? a.sort((x, y) => x - y) : a; }
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
  return v;
};

/** Fingerprint of everything the client is approving. */
export function contentHash(c) {
  const aud = typeof c.audience === 'string' ? safeJson(c.audience, {}) : c.audience || {};
  return crypto.createHash('sha256')
    .update(JSON.stringify([c.subject || '', c.subject_b || '', c.preheader || '', c.mode || 'html', c.html || '', c.text || '', Number(c.account_id) || 0, stable(aud), c.reply_mode || '', c.reply_to || '',
      // only when set, so approvals given before these existed stay valid
      ...(c.from_addr || c.headers ? [c.from_addr || '', c.headers || ''] : [])]))
    .digest('hex').slice(0, 32);
}

export const latestRound = (campaignId) => get('SELECT * FROM approvals WHERE campaign_id=? ORDER BY round DESC LIMIT 1', campaignId);
export const approvalRounds = (campaignId) => all('SELECT round,status,reviewer,comment,requested_at,decided_at,by_client,seen FROM approvals WHERE campaign_id=? ORDER BY round DESC', campaignId);

/** 'none' | 'pending' | 'approved' | 'changes' | 'stale' (approved, but the email was edited afterwards) */
export function approvalState(c) {
  if (!c.require_approval) return 'none';
  const r = latestRound(c.id);
  if (!r) return 'none';
  if (r.status === 'approved') return r.hash === contentHash(c) ? 'approved' : 'stale';
  return r.status === 'changes' ? 'changes' : 'pending';
}

/** May this campaign be sent? (true when no approval is required, or the latest version is approved) */
export const approvalOk = (c) => !c.require_approval || approvalState(c) === 'approved';
export const NEEDS_APPROVAL = 'This email needs your client’s approval before it can be sent. Open step 3 → Client approval.';

export function requestApproval(c) {
  const last = latestRound(c.id);
  if (last && last.status === 'pending') run("UPDATE approvals SET hash=?, requested_at=? WHERE id=?", contentHash(c), now(), last.id); // still waiting: just refresh
  else run("INSERT INTO approvals(campaign_id,round,hash,status,requested_at,by_client,seen) VALUES(?,?,?,'pending',?,1,1)", c.id, (last?.round || 0) + 1, contentHash(c), now());
  const token = c.approval_token || newToken();
  run('UPDATE campaigns SET require_approval=1, approval_token=? WHERE id=?', token, c.id);
  return token;
}

/** The sender records an approval that happened outside MailPilot (an email, a phone call...). */
export function manualApprove(c, note) {
  const last = latestRound(c.id);
  const text = String(note || '').slice(0, 1500);
  if (last && last.status === 'pending') run("UPDATE approvals SET status='approved', hash=?, reviewer='the sender (outside MailPilot)', comment=?, decided_at=?, by_client=0, seen=1 WHERE id=?", contentHash(c), text, now(), last.id);
  else run("INSERT INTO approvals(campaign_id,round,hash,status,requested_at,decided_at,reviewer,comment,by_client,seen) VALUES(?,?,?,'approved',?,?,'the sender (outside MailPilot)',?,0,1)", c.id, (last?.round || 0) + 1, contentHash(c), now(), now(), text);
  run('UPDATE campaigns SET require_approval=1 WHERE id=?', c.id);
}

export function markSeen(campaignId) { run('UPDATE approvals SET seen=1 WHERE campaign_id=? AND seen=0', campaignId); }
export const unseenDecisions = () => get("SELECT COUNT(*) n FROM approvals WHERE by_client=1 AND seen=0 AND status IN ('approved','changes')").n;
export const hasUnseen = (campaignId) => !!get("SELECT 1 x FROM approvals WHERE campaign_id=? AND by_client=1 AND seen=0 AND status IN ('approved','changes')", campaignId);

/** The client's decision. `seenHash` is the fingerprint of the email they were looking at. */
export function decide(c, { decision, name, comment, seenHash }) {
  const fail = (m, status = 400) => { const e = new Error(m); e.status = status; throw e; };
  const last = latestRound(c.id);
  if (!c.require_approval || !last) fail('This email is not waiting for review.', 409);
  if (last.status !== 'pending') fail(last.status === 'approved' ? 'This email has already been approved.' : 'You have already asked for changes. The sender will send a new version for review.', 409);
  if (!['approve', 'changes'].includes(decision)) fail('Choose Approve or Request changes.');
  name = String(name || '').trim().slice(0, 80);
  comment = String(comment || '').trim().slice(0, 1500);
  if (!name) fail('Please type your name.');
  if (decision === 'changes' && !comment) fail('Please tell us what to change.');
  const h = contentHash(c);
  if (seenHash !== h) fail('The email was updated while you were looking at it. Please reload the page and review the latest version.', 409);
  run('UPDATE approvals SET status=?, reviewer=?, comment=?, decided_at=?, hash=?, by_client=1, seen=0 WHERE id=?', decision === 'approve' ? 'approved' : 'changes', name, comment, now(), h, last.id);
  return approvalState(get('SELECT * FROM campaigns WHERE id=?', c.id));
}
