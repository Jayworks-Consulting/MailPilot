// Per-client preferences that several parts of the product read: which alerts to email, and what a new campaign starts with.
import { getSetting, setSetting } from './db.js';
import { safeJson } from './render.js';
import { cleanReply } from './reply.js';

export const NOTIFY_DEFAULT = { login: true, approval: true, paused: true, finished: false };
export function notifyKinds() {
  const x = safeJson(getSetting('notify_kinds', '{}'), {});
  return Object.fromEntries(Object.entries(NOTIFY_DEFAULT).map(([k, d]) => [k, x && typeof x[k] === 'boolean' ? x[k] : d]));
}
export function saveNotifyKinds(body) {
  const cur = notifyKinds(), next = { ...cur };
  for (const k of Object.keys(NOTIFY_DEFAULT)) if (typeof body?.[k] === 'boolean') next[k] = body[k];
  setSetting('notify_kinds', JSON.stringify(next));
  return next;
}
/** Is this kind of alert switched on? Kinds that are not in the list (a test, a form entry) are always allowed. */
export const alertAllowed = (kind) => !(kind in NOTIFY_DEFAULT) || notifyKinds()[kind];

/** A hidden copy (Bcc) of the emails MailPilot sends for this client, so the client can see what went out. */
export const BCC_DEFAULT = { enabled: false, emails: [], scope: 'all', sample: 3, campaigns: true, automations: true };
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export function cleanBcc(x) {
  x = x && typeof x === 'object' ? x : {};
  const raw = Array.isArray(x.emails) ? x.emails : String(x.emails ?? '').split(/[,;\s]+/);
  const emails = [...new Set(raw.map((e) => String(e).trim().toLowerCase()).filter((e) => e && e.length <= 200 && EMAIL_RE.test(e)))].slice(0, 5);
  return { enabled: !!x.enabled && emails.length > 0, emails, scope: x.scope === 'sample' ? 'sample' : 'all', sample: [1, 3, 5, 10].includes(Number(x.sample)) ? Number(x.sample) : 3, campaigns: x.campaigns !== false, automations: x.automations !== false };
}
export const bccSettings = () => cleanBcc({ ...BCC_DEFAULT, ...safeJson(getSetting('bcc_copy', '{}'), {}) });
export function saveBcc(body) { const b = cleanBcc({ ...bccSettings(), ...body }); setSetting('bcc_copy', JSON.stringify(b)); return b; }
export const bccInvalid = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[,;\s]+/)).map((e) => String(e).trim()).filter(Boolean).filter((e) => !EMAIL_RE.test(e));

export const DEFAULTS_BASE = { account_id: null, track_opens: true, track_clicks: true, utm_on: false, utm_source: '', utm_medium: '', reply_mode: '', reply_to: '' };
const tag = (v) => String(v ?? '').trim().replace(/[^\w .\-+]/g, '').slice(0, 40);
export function campaignDefaults() {
  const x = safeJson(getSetting('campaign_defaults', '{}'), {});
  return { ...DEFAULTS_BASE, ...(x && typeof x === 'object' ? x : {}) };
}
export function saveCampaignDefaults(body, accountOk) {
  const cur = campaignDefaults(), b = { ...cur, ...body };
  const reply = cleanReply({ reply_mode: b.reply_mode, reply_to: b.reply_mode === 'custom' || b.reply_mode === 'none' ? b.reply_to : '' });
  const acc = Number(b.account_id);
  const next = { account_id: acc && accountOk(acc) ? acc : null, track_opens: b.track_opens !== false, track_clicks: b.track_clicks !== false, utm_on: !!b.utm_on, utm_source: tag(b.utm_source), utm_medium: tag(b.utm_medium), reply_mode: reply.reply_mode, reply_to: reply.reply_to };
  setSetting('campaign_defaults', JSON.stringify(next));
  return next;
}
