// Turns a campaign/template + a contact into the final email (merge tags, footer, tracking).
import crypto from 'node:crypto';
import { get, run, currentWs } from './db.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function contactData(c) {
  const fields = typeof c.fields === 'string' ? safeJson(c.fields, {}) : (c.fields || {});
  const first = c.first_name || '';
  const last = c.last_name || '';
  const d = { email: c.email || '', first_name: first, last_name: last, name: [first, last].filter(Boolean).join(' ') };
  for (const [k, v] of Object.entries(fields)) d[k.toLowerCase()] = v;
  return d;
}
export const SAMPLE_CONTACT = { email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe', fields: { company: 'Acme Inc' } };

export function safeJson(s, fb) { try { return JSON.parse(s); } catch { return fb; } }

const TAG_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*(?:\|\s*([^}]*?))?\s*\}\}/g;
export function mergeTags(str, data, escape = false) {
  return String(str ?? '').replace(TAG_RE, (m, key, fb) => {
    key = key.toLowerCase();
    const v = data[key];
    const out = v !== undefined && v !== null && String(v).trim() !== '' ? String(v) : (fb ?? '');
    return escape && !key.endsWith('_url') ? esc(out) : out;
  });
}

export function htmlToText(html) {
  let t = String(html || '')
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, inner) => {
      const label = inner.replace(/<[^>]+>/g, '').trim();
      if (!label || href.startsWith('#') || label === href) return label || href;
      return `${label} (${href})`;
    })
    .replace(/<img\b[^>]*?alt\s*=\s*["']([^"']*)["'][^>]*>/gi, (m, alt) => (alt ? `[${alt}]` : ''))
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table|blockquote)>/gi, '\n\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function linkify(escapedText) {
  return escapedText.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)"'])/g, '<a href="$1">$1</a>');
}

function wrapHtml(body, preheader) {
  const pre = preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${esc(preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>`
    : '';
  if (/<html[\s>]/i.test(body)) {
    return pre ? body.replace(/(<body\b[^>]*>)/i, `$1${pre}`) : body;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>` +
    `<body style="margin:0;padding:16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#222;">${pre}${body}</body></html>`;
}

const SPAMMY = ['free money', 'act now', 'click here', 'buy now', '100% free', 'winner', 'urgent', 'guarantee', 'no risk', 'cash bonus', 'viagra', 'limited time only'];

export function analyze({ mode, subject, html, text }) {
  const w = [];
  if (!String(subject || '').trim()) w.push({ level: 'error', msg: 'Add a subject line.' });
  if (subject && subject.length > 70) w.push({ level: 'warn', msg: 'Subject is long (' + subject.length + ' chars). Under 60 shows fully on phones.' });
  if (subject && subject.length > 6 && subject === subject.toUpperCase() && /[A-Z]/.test(subject)) w.push({ level: 'warn', msg: 'Subject is ALL CAPS — often flagged as spam.' });
  if (/!{2,}|\${2,}/.test(subject || '')) w.push({ level: 'warn', msg: 'Avoid repeated !!! or $$$ in the subject.' });
  const body = mode === 'text' ? text : html;
  if (!String(body || '').trim()) w.push({ level: 'error', msg: 'The email body is empty.' });
  const lower = (String(subject || '') + ' ' + String(body || '')).toLowerCase();
  const hits = SPAMMY.filter((s) => lower.includes(s));
  if (hits.length) w.push({ level: 'warn', msg: 'Spam-trigger phrases found: ' + hits.join(', ') + '.' });
  if (mode !== 'text') {
    const imgs = (html || '').match(/<img\b[^>]*>/gi) || [];
    const noAlt = imgs.filter((i) => !/\balt\s*=/i.test(i)).length;
    if (noAlt) w.push({ level: 'warn', msg: `${noAlt} image(s) have no alt text.` });
    if (/<script\b/i.test(html || '')) w.push({ level: 'warn', msg: 'Scripts do not run in email — they will be removed or blocked.' });
    if (/<(form|iframe|video)\b/i.test(html || '')) w.push({ level: 'warn', msg: 'Forms, iframes and video are not supported by most email apps.' });
    if (/src\s*=\s*["'](?!https?:|data:|cid:)/i.test(html || '')) w.push({ level: 'warn', msg: 'Images must use full https:// web addresses to show up for recipients.' });
    if (Buffer.byteLength(html || '') > 100000) w.push({ level: 'warn', msg: 'HTML is over 100 KB — Gmail will clip the message.' });
  }
  if (!w.length) w.push({ level: 'ok', msg: 'No problems found.' });
  return w;
}

/**
 * @param {object} tpl   {mode, subject, subject_b?, preheader, html, text}
 * @param {object} contact  DB contact row (or sample)
 * @param {object} ctx   {baseUrl, token, preview, trackOpens, trackClicks, variant, settings:{address}}
 */
export function buildEmail(tpl, contact, ctx = {}) {
  const data = contactData(contact);
  const base = (ctx.baseUrl || '').replace(/\/$/, '');
  const unsub = ctx.preview ? '#unsubscribe-link-preview' : `${base}/u/${ctx.token}`;
  data.unsubscribe_url = unsub;
  const address = ctx.address || '';
  const subjectSrc = ctx.variant === 'B' && tpl.subject_b ? tpl.subject_b : tpl.subject;
  const subject = mergeTags(subjectSrc, data).replace(/[\r\n]+/g, ' ').trim();
  const out = { subject, unsubscribe: unsub };

  if (tpl.mode === 'text') {
    let text = mergeTags(tpl.text || '', data);
    if (!/unsubscribe_url/.test(tpl.text || '')) {
      text += `\n\n--\nTo stop receiving these emails, unsubscribe here: ${unsub}` + (address ? `\n${address}` : '');
    }
    out.text = text.replace(/\r?\n/g, '\r\n');
    out.html = null;
    return out;
  }

  let src = (tpl.html || '').replace(/^\s*<!--mpb:[A-Za-z0-9+/=]+-->\s*/, ''); // visual-builder data is not sent
  if (!/unsubscribe_url/.test(src)) {
    const footer = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #ddd;font-size:12px;color:#777;text-align:center;">` +
      `You are receiving this email because you subscribed to our list.<br>` +
      `<a href="{{unsubscribe_url}}" style="color:#777;">Unsubscribe</a>` + (address ? `<br>${esc(address)}` : '') + `</div>`;
    src = /<\/body>/i.test(src) ? src.replace(/<\/body>/i, footer + '</body>') : src + footer;
  }
  let html = wrapHtml(mergeTags(src, data, true), mergeTags(tpl.preheader || '', data));

  if (!ctx.preview && ctx.token) {
    if (ctx.trackClicks) {
      html = html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (m, pre, q, href) => {
        const url = href.replace(/&amp;/g, '&').trim();
        if (!/^https?:\/\//i.test(url) || url === unsub) return m;
        const id = linkId(url);
        return `${pre}${q}${base}/t/c/${ctx.token}/${id}${q}`;
      });
    }
    if (ctx.trackOpens) {
      const pixel = `<img src="${base}/t/o/${ctx.token}.gif" width="1" height="1" alt="" style="display:none;border:0;">`;
      html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, pixel + '</body>') : html + pixel;
    }
  }
  out.html = html;
  const altSrc = tpl.text && tpl.text.trim() ? mergeTags(tpl.text, data) : htmlToText(mergeTags(src, data));
  out.text = altSrc.replace(/\r?\n/g, '\r\n');
  return out;
}

export function linkId(url) {
  const r = get('SELECT id FROM links WHERE url=?', url);
  if (r) return r.id;
  return Number(run('INSERT INTO links(url) VALUES(?)', url).lastInsertRowid);
}

export const newToken = () => { const w = currentWs(); return (w === 1 ? '' : 'w' + w + 'x') + crypto.randomBytes(12).toString('hex'); };
