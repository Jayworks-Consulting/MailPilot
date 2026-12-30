// Turns a campaign/template + a contact into the final email (merge tags, footer, tracking).
import { unfilled, stockPhrases } from '../public/copychecks.js';
import crypto from 'node:crypto';
import { get, run, currentWs, getSetting } from './db.js';
import { t as tr, emailLang } from './i18n.js';
import { expandConditionals, checkConditionals, listNamesOf } from './conditions.js';
import { expandSurveyTags } from './surveys.js';

/** The unsubscribe footer added to every marketing email that does not already contain {{unsubscribe_url}}. */
export const FOOTER_DEFAULT = { intro: '', link_text: 'Unsubscribe', show_address: true, align: 'center', size: 12, color: '#777777' };
export function cleanFooter(x) {
  x = x && typeof x === 'object' ? x : {};
  const clip = (v, n) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
  const size = Math.round(Number(x.size));
  return {
    intro: clip(x.intro, 200), link_text: clip(x.link_text, 40) || FOOTER_DEFAULT.link_text, show_address: x.show_address !== false,
    align: x.align === 'left' ? 'left' : 'center', size: Number.isFinite(size) && size >= 10 && size <= 16 ? size : FOOTER_DEFAULT.size,
    color: /^#[0-9a-f]{6}$/i.test(String(x.color || '')) ? String(x.color).toLowerCase() : FOOTER_DEFAULT.color,
  };
}
/** The header (top of the email) and the extra footer details (message, social links, legal line). Both can be switched off per campaign. */
export const SOCIALS = [['website', 'Website'], ['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['whatsapp', 'WhatsApp']];
export const FRAME_DEFAULT = {
  header: { mode: 'built', html: '', image_path: '', image_url: '', image_alt: '', image_link: '', image_width: 600, enabled: true, show_logo: true, logo_url: '', show_name: true, tagline: '', align: 'center', bg: '', color: '#1f2937', divider: true },
  footer: { mode: 'built', html: '', image_path: '', image_url: '', image_alt: '', image_link: '', image_width: 600, enabled: true, bg: '', message: '', social: Object.fromEntries(SOCIALS.map(([k]) => [k, ''])), legal: '', privacy_url: '', terms_url: '' },
};
/** Your own HTML for the header or footer: scripts, event handlers and javascript: links are removed. */
export const cleanCustomHtml = (v) => String(v ?? '').slice(0, 20000).replace(/<script\b[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript\s*:/gi, '').trim();
const WIDTHS = [150, 200, 250, 300, 400, 500, 600];
const asset = (x, clip, url) => ({
  mode: ['built', 'html', 'image'].includes(x.mode) ? x.mode : 'built', html: cleanCustomHtml(x.html),
  image_path: /^\/i\/[A-Za-z0-9]{8,80}$/.test(String(x.image_path || '')) ? String(x.image_path) : '', image_url: url(x.image_url), image_alt: clip(x.image_alt, 120), image_link: url(x.image_link),
  image_width: WIDTHS.includes(Number(x.image_width)) ? Number(x.image_width) : 600,
});
export function cleanFrame(x) {
  x = x && typeof x === 'object' ? x : {};
  const h = x.header && typeof x.header === 'object' ? x.header : {}, f = x.footer && typeof x.footer === 'object' ? x.footer : {};
  const clip = (v, n) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, n), url = (v) => { const u = clip(v, 300); return /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : ''; };
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
  const d = FRAME_DEFAULT;
  return {
    header: { ...asset(h, clip, url), enabled: h.enabled !== false, show_logo: h.show_logo !== false, logo_url: url(h.logo_url), show_name: h.show_name !== false, tagline: clip(h.tagline, 120), align: h.align === 'left' ? 'left' : 'center', bg: h.bg === '' || h.bg == null ? '' : hex(h.bg, ''), color: hex(h.color, d.header.color), divider: h.divider !== false },
    footer: { ...asset(f, clip, url), enabled: f.enabled !== false, bg: f.bg === '' || f.bg == null ? '' : hex(f.bg, ''), message: clip(f.message, 240), social: Object.fromEntries(SOCIALS.map(([k]) => [k, url(f.social?.[k])])), legal: clip(f.legal, 200), privacy_url: url(f.privacy_url), terms_url: url(f.terms_url) },
  };
}
export function frameSettings() { let x = {}; try { x = JSON.parse(getSetting('email_frame', '{}')) || {}; } catch { /* use the defaults */ } return cleanFrame(x); }
const brandOf = () => { try { return JSON.parse(getSetting('brand_kit', '{}')) || {}; } catch { return {}; } };

/** A picture (a banner or logo you uploaded) shown at the width you chose; linked if you gave an address. */
function imageBlock(x, base, style = '') {
  const src = x.image_path && base ? base + x.image_path : x.image_url;
  if (!src) return '';
  const img = `<img src="${esc(src)}" alt="${esc(x.image_alt)}" width="${x.image_width}" style="display:block;margin:0 auto;max-width:100%;width:${x.image_width}px;height:auto;border:0;">`;
  return `<div style="text-align:center;${style}">${x.image_link ? `<a href="${esc(x.image_link)}" style="text-decoration:none;">${img}</a>` : img}</div>`;
}
function headerHtml(h, base) {
  if (h.mode === 'image') return imageBlock(h, base, 'margin:0 0 20px;');
  if (h.mode === 'html') return h.html ? `<div style="margin:0 0 20px;">${h.html}</div>` : '';
  const brand = brandOf(), logo = h.show_logo ? h.logo_url || brand.logo_url || '' : '', name = h.show_name ? brand.name || '' : '';
  if (!logo && !name && !h.tagline) return '';
  const mark = logo ? `<img src="${esc(logo)}" alt="${esc(name || 'Logo')}" style="max-height:52px;max-width:240px;border:0;">` : name ? `<span style="font-size:22px;font-weight:700;color:${h.color};">${esc(name)}</span>` : '';
  return `<div style="text-align:${h.align};padding:20px 16px;margin:0 0 20px;${h.bg ? `background:${h.bg};` : ''}${h.divider ? 'border-bottom:1px solid #e5e7eb;' : ''}">${mark}${h.tagline ? `<div style="font-size:13px;color:${h.color};opacity:.8;margin-top:${mark ? 6 : 0}px;">${esc(h.tagline)}</div>` : ''}</div>`;
}
const socialLinks = (f) => SOCIALS.filter(([k]) => f.social[k]).map(([k, label]) => ({ label, url: f.social[k] }));
const customFooter = (f, base) => (f.mode === 'image' ? imageBlock(f, base) : f.mode === 'html' ? f.html : '');
const hasExtras = (f) => f.mode !== 'built' ? !!customFooter(f, '') : !!(f.message || f.legal || f.privacy_url || f.terms_url || socialLinks(f).length);
function extrasHtml(f, fs, { top = true, bottom = true } = {}) {
  const a = `style="color:${fs.color};"`, links = socialLinks(f), legalLinks = [f.privacy_url && ['Privacy policy', f.privacy_url], f.terms_url && ['Terms', f.terms_url]].filter(Boolean);
  return {
    top: top ? `${f.message ? `<div style="margin:0 0 12px;">${esc(f.message)}</div>` : ''}${links.length ? `<div style="margin:0 0 16px;">${links.map((l) => `<a href="${esc(l.url)}" ${a}>${l.label}</a>`).join('<span style="padding:0 8px;opacity:.5;">&middot;</span>')}</div>` : ''}` : '',
    bottom: bottom ? `${f.legal ? `<div style="margin:12px 0 0;">${esc(f.legal)}</div>` : ''}${legalLinks.length ? `<div style="margin:6px 0 0;">${legalLinks.map(([t, u]) => `<a href="${esc(u)}" ${a}>${t}</a>`).join('<span style="padding:0 8px;opacity:.5;">&middot;</span>')}</div>` : ''}` : '',
  };
}
function extrasText(f) {
  if (f.mode === 'image') return [f.image_alt, f.image_link].filter(Boolean).join('\n');
  if (f.mode === 'html') return htmlToText(f.html);
  const lines = [f.message, ...socialLinks(f).map((l) => `${l.label}: ${l.url}`), f.legal, ...[f.privacy_url && `Privacy policy: ${f.privacy_url}`, f.terms_url && `Terms: ${f.terms_url}`].filter(Boolean)].filter(Boolean);
  return lines.join('\n');
}

/** The unsubscribe link's words: what the team wrote, or the standard words in the client's language. */
const linkWords = (fs) => (fs.link_text === FOOTER_DEFAULT.link_text ? tr(emailLang(), 'footer.link') : fs.link_text);
export function footerSettings() { let x = {}; try { x = JSON.parse(getSetting('footer_style', '{}')) || {}; } catch { /* use the defaults */ } return cleanFooter(x); }

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function contactData(c) {
  const fields = typeof c.fields === 'string' ? safeJson(c.fields, {}) : (c.fields || {});
  const first = c.first_name || '';
  const last = c.last_name || '';
  const d = { email: c.email || '', first_name: first, last_name: last, name: [first, last].filter(Boolean).join(' ') };
  for (const [k, v] of Object.entries(fields)) d[k.toLowerCase()] = v;
  d.tags = c.tags || '';                                                                 // for {{#if tag = vip}}
  Object.defineProperty(d, 'lists', { get: () => listNamesOf(c.id), enumerable: false });   // for {{#if list = Weekly news}}, looked up only when a condition asks
  return d;
}
export const SAMPLE_CONTACT = { email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe', fields: { company: 'Acme Inc' } };

export function safeJson(s, fb) { try { return JSON.parse(s); } catch { return fb; } }

const TAG_RE = /\{\{\s*([a-zA-Z0-9_]+)\s*(?:\|\s*([^}]*?))?\s*\}\}/g;
export function mergeTags(str, data, escape = false) {
  return expandConditionals(String(str ?? ''), data).replace(TAG_RE, (m, key, fb) => {
    key = key.toLowerCase();
    const v = data[key];
    const out = v !== undefined && v !== null && String(v).trim() !== '' ? String(v) : (fb ?? '');
    if (!key.endsWith('_url')) return escape ? esc(out) : out;
    // links can come from what a visitor typed into a form: web and mail addresses only, and nothing that ends the attribute
    if (/^\s*[a-z][a-z0-9+.-]*:/i.test(out) && !/^\s*(https?|mailto|tel):/i.test(out)) return '';
    return escape ? out.replace(/[<>"'`]/g, (c) => '%' + c.charCodeAt(0).toString(16)) : out;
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

export function analyze({ mode, subject, preheader, html, text }) {
  const w = [];
  const gap = unfilled(subject, preheader, mode === 'text' ? text : html);
  if (gap) w.push({ level: 'error', msg: `Replace ${gap} with your own words before sending.` });
  if (!String(subject || '').trim()) w.push({ level: 'error', msg: 'Add a subject line.' });
  for (const msg of [...new Set([subject, html, text].flatMap((x) => checkConditionals(x)))]) w.push({ level: 'error', msg: 'Conditional content: ' + msg });
  if (/\[[^\]]{1,60}\]/.test(subject || '')) w.push({ level: 'warn', msg: 'The subject has [brackets]. If they are placeholders, replace them with your own words.' });
  if (subject && subject.length > 70) w.push({ level: 'warn', msg: 'Subject is long (' + subject.length + ' chars). Under 60 shows fully on phones.' });
  if (subject && subject.length > 6 && subject === subject.toUpperCase() && /[A-Z]/.test(subject)) w.push({ level: 'warn', msg: 'Subject is ALL CAPS — often flagged as spam.' });
  if (/!{2,}|\${2,}/.test(subject || '')) w.push({ level: 'warn', msg: 'Avoid repeated !!! or $$$ in the subject.' });
  const body = mode === 'text' ? text : html;
  if (!String(body || '').trim()) w.push({ level: 'error', msg: 'The email body is empty.' });
  const lower = (String(subject || '') + ' ' + String(body || '')).toLowerCase();
  const hits = SPAMMY.filter((s) => lower.includes(s));
  if (hits.length) w.push({ level: 'warn', msg: 'Spam-trigger phrases found: ' + hits.join(', ') + '.' });
  const stock = stockPhrases(body);
  if (stock.length) w.push({ level: 'warn', msg: `Stock phrases readers skim past: “${stock.join('”, “')}”. Open with the reason you are writing.` });
  if (/https?:\/\/(www\.)?example\.(com|org)\b/i.test(body || '')) w.push({ level: 'warn', msg: 'A link still points to example.com. Put your own address there.' });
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
  data.view_url = ctx.viewUrl || (ctx.preview || !ctx.token ? '#view-in-browser-preview' : `${base}/v/${ctx.token}`);   // the same email as a web page
  data.preferences_url = unsub;                                      // the same page: it offers the choice of lists as well as leaving
  const address = ctx.address || '';
  const subjectSrc = ctx.variant === 'B' && tpl.subject_b ? tpl.subject_b : tpl.subject;
  const subject = mergeTags(subjectSrc, data).replace(/[\r\n]+/g, ' ').trim();
  const out = { subject, unsubscribe: unsub };

  if (tpl.mode === 'text') {
    let text = mergeTags(expandSurveyTags(tpl.text || '', { base, token: ctx.token, preview: ctx.preview || !ctx.token, plain: true }), data);
    if (ctx.viewLine && !ctx.personal && !/view_url/.test(tpl.text || '')) text = `${ctx.viewLine}: ${data.view_url}\n\n` + text;
    const frame = ctx.frame?.frame || frameSettings(), showFooter = !ctx.personal && (tpl.show_footer == null ? frame.footer.enabled : !!tpl.show_footer);
    if (showFooter && hasExtras(frame.footer)) text += `\n\n${extrasText(frame.footer)}`;
    if (!ctx.personal && !/unsubscribe_url/.test(tpl.text || '')) {
      const fs = ctx.frame?.footer || footerSettings();
      text += `\n\n--\n` + (ctx.noReply ? tr(emailLang(), 'footer.noreply') + '\n' : '') + (fs.intro ? `${fs.intro}\n${linkWords(fs)}: ${unsub}` : `${tr(emailLang(), 'footer.stop')} ${unsub}`) + (address && fs.show_address ? `\n${address}` : '');
    }
    if (ctx.utm) text = utmText(text, ctx.utm, unsub);
    out.text = text.replace(/\r?\n/g, '\r\n');
    out.html = null;
    return out;
  }

  let src = (tpl.html || '').replace(/^\s*<!--mp(?:b2?|m):[A-Za-z0-9+/=]*-->\s*/, ''); // visual-builder data is not sent
  src = expandSurveyTags(src, { base, token: ctx.token, preview: ctx.preview || !ctx.token });   // {{survey_12}} becomes this reader's answer buttons
  if (ctx.viewLine && !ctx.personal && !/view_url/.test(src)) {            // an automatic "view in browser" line at the very top, unless the email already has its own link
    const bar = `<div style="text-align:center;font-size:12px;color:#6b7385;padding:8px 0;"><a href="{{view_url}}" style="color:#6b7385;">${esc(ctx.viewLine)}</a></div>`;
    src = /<body\b[^>]*>/i.test(src) ? src.replace(/<body\b[^>]*>/i, (m) => m + bar) : bar + src;
  }
  const frame = ctx.frame?.frame || frameSettings();
  const showHeader = !ctx.personal && (tpl.show_header == null ? frame.header.enabled : !!tpl.show_header), showFooter = !ctx.personal && (tpl.show_footer == null ? frame.footer.enabled : !!tpl.show_footer);
  if (showHeader) {                                                  // the header goes at the very top of the email
    const hh = headerHtml(frame.header, base);
    if (hh) src = /<body\b[^>]*>/i.test(src) ? src.replace(/<body\b[^>]*>/i, (m) => m + hh) : hh + src;
  }
  const fs = ctx.frame?.footer || footerSettings(), built = frame.footer.mode === 'built', bgs = frame.footer.bg ? `background:${frame.footer.bg};padding:16px;` : '', ex = showFooter && built ? extrasHtml(frame.footer, fs) : { top: '', bottom: '' };
  if (showFooter && !built) {                                          // your own footer (HTML or a picture) goes above the unsubscribe lines, or replaces them if it holds {{unsubscribe_url}}
    const cf = customFooter(frame.footer, base);
    if (cf) { const blk = `<div style="margin-top:28px;${bgs}">${cf}</div>`; src = /<\/body>/i.test(src) ? src.replace(/<\/body>/i, blk + '</body>') : src + blk; }
  }
  if (!ctx.personal && !/unsubscribe_url/.test(src)) {
    const footer = `<div style="margin-top:32px;${bgs ? bgs : 'padding-top:16px;'}border-top:1px solid #ddd;font-size:${fs.size}px;line-height:1.65;letter-spacing:.01em;color:${fs.color};text-align:${fs.align};">` + ex.top +
      `<div style="margin:0 0 6px;">${esc(fs.intro || tr(emailLang(), 'footer.intro'))}</div>` + (ctx.noReply ? `<div style="margin:0 0 6px;">${esc(tr(emailLang(), 'footer.noreply'))}</div>` : '') +
      `<div><a href="{{unsubscribe_url}}" style="color:${fs.color};">${esc(linkWords(fs))}</a></div>` + (address && fs.show_address ? `<div style="margin:6px 0 0;">${esc(address)}</div>` : '') + ex.bottom + `</div>`;
    src = /<\/body>/i.test(src) ? src.replace(/<\/body>/i, footer + '</body>') : src + footer;
  } else if (showFooter && built && hasExtras(frame.footer)) {       // the email has its own unsubscribe link: still add the details you chose
    const extra = `<div style="${frame.footer.bg ? `background:${frame.footer.bg};` : ''}padding:12px 16px;font-size:${fs.size}px;line-height:1.65;letter-spacing:.01em;color:${fs.color};text-align:${fs.align};">${ex.top}${ex.bottom}</div>`;
    src = /<\/body>/i.test(src) ? src.replace(/<\/body>/i, extra + '</body>') : src + extra;
  }
  let html = wrapHtml(mergeTags(src, data, true), mergeTags(tpl.preheader || '', data));
  if (ctx.utm) html = utmHtml(html, ctx.utm, unsub);

  if (!ctx.preview && ctx.token) {
    if (ctx.trackClicks) {
      html = html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (m, pre, q, href) => {
        const url = href.replace(/&amp;/g, '&').trim();
        if (!/^https?:\/\//i.test(url) || url === unsub || url === data.view_url || isSurveyLink(url)) return m;       // survey answers and the web-version link are never rerouted through click tracking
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
  let altSrc = tpl.text && tpl.text.trim() ? mergeTags(expandSurveyTags(tpl.text, { base, token: ctx.token, preview: ctx.preview || !ctx.token, plain: true }), data) : htmlToText(mergeTags(src, data));
  if (ctx.utm) altSrc = utmText(altSrc, ctx.utm, unsub);
  out.text = altSrc.replace(/\r?\n/g, '\r\n');
  return out;
}

export function linkId(url) {
  const r = get('SELECT id FROM links WHERE url=?', url);
  if (r) return r.id;
  return Number(run('INSERT INTO links(url) VALUES(?)', url).lastInsertRowid);
}

const slug = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
/** UTM settings of a campaign, or null when switched off. */
export const utmOf = (c) => (c && Number(c.utm_on) ? { source: slug(c.utm_source) || 'newsletter', medium: slug(c.utm_medium) || 'email', campaign: slug(c.utm_campaign) || slug(c.name) } : null);
function addUtm(url, utm) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol) || u.searchParams.has('utm_source')) return url;
    u.searchParams.set('utm_source', utm.source); u.searchParams.set('utm_medium', utm.medium);
    if (utm.campaign) u.searchParams.set('utm_campaign', utm.campaign);
    return u.toString();
  } catch { return url; }
}
const utmHtml = (html, utm, unsub) => html.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (m, pre, q, href) => {
  const url = href.replace(/&amp;/g, '&').trim();
  if (!/^https?:\/\//i.test(url) || url === unsub || isSurveyLink(url)) return m; // never tag the unsubscribe link or a survey answer
  return `${pre}${q}${addUtm(url, utm).replace(/&/g, '&amp;')}${q}`;
});
const utmText = (text, utm, unsub) => text.replace(/https?:\/\/[^\s<>"')\]]+/g, (u) => (u === unsub || isSurveyLink(u) ? u : addUtm(u, utm)));
const isSurveyLink = (u) => /\/s\/(?:w\d+x)?(?:[a-f0-9]+|anon)\/\d+(?:\/\d+)?$/.test(u);
export const newToken = () => { const w = currentWs(); return (w === 1 ? '' : 'w' + w + 'x') + crypto.randomBytes(12).toString('hex'); };
