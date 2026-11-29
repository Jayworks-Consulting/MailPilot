// Helpers for the inbox: search words like  from:anna is:unread  , conversation subjects, previews, unsubscribe links,
// pictures embedded in an email, and building a copy of a sent email to keep in the Sent folder.
import { simpleParser } from 'mailparser';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import { getSetting, setSetting } from './db.js';

const bad = (m) => Object.assign(new Error(m), { status: 400 });

/** "Re: Fwd: Hello" and "Hello" belong to the same conversation. */
export const normSubject = (s) => String(s || '').replace(/^\s*((re|fwd?|aw|sv|vs|wg)\s*(\[\d+\])?\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim().toLowerCase();

// ---------------------------------------------------------------- search
/** Split on spaces but keep "quoted words" and from:"Jane Doe" together. */
function words(q) {
  const out = []; const re = /(?:[a-z]+:)?"[^"]*"|\S+/gi; let m;
  while ((m = re.exec(q))) out.push(m[0]);
  return out;
}
const day = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return null; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return Number.isNaN(d.getTime()) ? null : d; };

/**
 * Turn what someone types into an IMAP search.
 *   from:  to:  subject:  is:unread  is:read  is:starred  has:attachment  before:2026-11-01  after:2026-10-01   and any other words
 * Returns { search, attachments, text, notes } — search is null when there is nothing to look for on the server.
 */
export function buildSearch(q, filter) {
  const s = {}, text = [], notes = []; let attachments = false;
  const set = (k, v) => { s[k] = v; };
  for (const w of words(String(q || '').slice(0, 300))) {
    const m = /^([a-z]+):(.*)$/i.exec(w);
    const val = m ? m[2].replace(/^"|"$/g, '').trim() : '';
    if (!m || !val) { text.push(w.replace(/^"|"$/g, '')); continue; }
    const k = m[1].toLowerCase();
    if (k === 'from' || k === 'to' || k === 'subject') set(k, val);
    else if (k === 'is' && /^unread$/i.test(val)) set('seen', false);
    else if (k === 'is' && /^read$/i.test(val)) set('seen', true);
    else if (k === 'is' && /^(starred|flagged)$/i.test(val)) set('flagged', true);
    else if (k === 'has' && /^attachments?$/i.test(val)) attachments = true;
    else if (k === 'before' || k === 'after') { const d = day(val); if (d) set(k === 'before' ? 'sentBefore' : 'sentSince', d); else notes.push(`“${w}” needs a date like ${k}:2026-11-01`); }
    else text.push(w);
  }
  if (filter === 'unread') set('seen', false);
  else if (filter === 'starred') set('flagged', true);
  else if (filter === 'attachments') attachments = true;
  const free = text.join(' ').trim();
  if (free) s.or = [{ subject: free }, { from: free }, { body: free }];
  return { search: Object.keys(s).length ? s : null, attachments, text: free, notes };
}

// ---------------------------------------------------------------- previews and details
const squash = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const fromHtml = (h) => squash(String(h || '').replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"'));
/** The first line or two of an email, from the start of its source. */
export async function snippetOf(buf) {
  if (!buf || !buf.length) return '';
  try {
    const p = await simpleParser(buf);
    let t = squash(p.text) || fromHtml(p.html);
    t = t.replace(/^(?:>\s*)+/, '').replace(/\bhttps?:\/\/\S+/g, '🔗');
    return t.slice(0, 160);
  } catch { return ''; }
}
export const hasAttachmentIn = (n) => !!n && ((n.disposition && /attachment/i.test(n.disposition)) || (n.childNodes || []).some(hasAttachmentIn));

/** List-Unsubscribe header → the address to open or the mail to send. Takes a parsed email. */
export function unsubscribeOf(p) {
  const lines = p?.headerLines || [];
  const raw = (k) => lines.filter((h) => h.key === k).map((h) => String(h.line || '').replace(/^[^:]*:\s*/, '').replace(/\s+/g, ' ')).join(',');
  const v = raw('list-unsubscribe');
  if (!v) return null;
  const urls = [...v.matchAll(/<([^>]+)>/g)].map((m) => m[1].trim());
  const url = urls.find((u) => /^https?:\/\//i.test(u)) || '', mailto = urls.find((u) => /^mailto:/i.test(u)) || '';
  return url || mailto ? { url, mailto, oneClick: /one-click/i.test(raw('list-unsubscribe-post')) } : null;
}

/** Pictures that are part of the email (cid:…) are put into the page so they show up. */
export function inlineImages(html, attachments) {
  if (!html) return html;
  let out = html, used = 0;
  for (const a of attachments || []) {
    const cid = String(a.cid || a.contentId || '').replace(/^<|>$/g, '');
    if (!cid || !/^image\//i.test(a.contentType || '') || !a.content || a.size > 2.5 * 1024 * 1024 || used > 8 * 1024 * 1024) continue;
    const uri = `data:${a.contentType};base64,${Buffer.from(a.content).toString('base64')}`; used += a.size || 0;
    out = out.split('cid:' + cid).join(uri);
  }
  return out;
}
export const addrList = (a) => (a?.value || []).map((x) => ({ name: x.name || '', address: x.address || '' })).filter((x) => x.address);

// ---------------------------------------------------------------- keeping a copy of what you sent
/** Build the raw email, to save in the Sent folder. */
export async function rawMessage(msg) {
  return new Promise((resolve, reject) => new MailComposer(msg).compile().build((e, b) => (e ? reject(e) : resolve(b))));
}
const AUTO_SAVES = /(^|\.)(gmail\.com|googlemail\.com|office365\.com|outlook\.com|hotmail\.com|live\.com|yahoo\.com|zoho\.(com|eu)|icloud\.com|me\.com)$/i;
export function prefsOf(accountId) {
  let all = {}; try { all = JSON.parse(getSetting('inbox_prefs', '{}')) || {}; } catch {}
  const p = all[String(accountId)] || {};
  return { signature: String(p.signature || ''), save_sent: ['auto', 'yes', 'no'].includes(p.save_sent) ? p.save_sent : 'auto' };
}
export function setPrefs(accountId, body) {
  let all = {}; try { all = JSON.parse(getSetting('inbox_prefs', '{}')) || {}; } catch {}
  const sig = String(body.signature ?? '').slice(0, 1500);
  if (body.save_sent !== undefined && !['auto', 'yes', 'no'].includes(body.save_sent)) throw bad('Choose Automatic, Yes or No.');
  all[String(accountId)] = { signature: sig, save_sent: body.save_sent || 'auto' };
  setSetting('inbox_prefs', JSON.stringify(all));
  return prefsOf(accountId);
}
/** Should we put a copy of a sent email in the Sent folder? (Gmail, Outlook and similar do it themselves.) */
export function wantsSentCopy(acc) {
  if (!acc.imap_host || acc.type !== 'smtp') return false;
  const p = prefsOf(acc.id).save_sent;
  return p === 'yes' || (p === 'auto' && !AUTO_SAVES.test(String(acc.host || '')));
}
