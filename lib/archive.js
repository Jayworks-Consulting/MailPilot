// "View in browser" and the public archive of past campaigns.
//
//  • /v/<token>             the exact email one person received, as a web page (their own tags filled in)
//  • /archive/w<ws>x        a public list of campaigns the admin chose to publish, /<id> for one, /feed.xml for RSS
//
// An archived campaign is shown as an anonymous reader would see it: personal tags are left empty, the unsubscribe
// link goes nowhere, and no tracking is added. Only campaigns the admin switched on are ever listed.
import { all, get, getSetting, setSetting } from './db.js';
import { buildEmail, esc } from './render.js';
import { safeJson } from './render.js';
import { t, emailLang, dirOf } from './i18n.js';
import { pageStyle, palette, brandHeader, FONTS } from './pagestyle.js';

const EN_VIEW = 'View this email in your browser';

export const archiveSettings = () => {
  const s = safeJson(getSetting('web_version', '{}'), {});
  return { title: String(s.title || '').slice(0, 80), about: String(s.about || '').slice(0, 300), view_link: s.view_link === true, view_text: (!s.view_text || s.view_text === EN_VIEW) ? t(emailLang(), 'view.text') : String(s.view_text).slice(0, 80) };
};
export function saveArchiveSettings(input = {}) {
  const cur = archiveSettings();
  const next = { ...cur };
  if (input.title !== undefined) next.title = String(input.title).trim().slice(0, 80);
  if (input.about !== undefined) next.about = String(input.about).trim().slice(0, 300);
  if (input.view_link !== undefined) next.view_link = !!input.view_link;
  if (input.view_text !== undefined) { const v = String(input.view_text).trim().slice(0, 80); next.view_text = !v || v === t(emailLang(), 'view.text') ? '' : v; }   // the standard words stay standard, so changing the language changes them too
  if (next.view_text === EN_VIEW || next.view_text === t(emailLang(), 'view.text')) next.view_text = '';   // never store the standard words: they follow the language
  setSetting('web_version', JSON.stringify(next));
  return next;
}

const blank = { email: '', first_name: '', last_name: '', fields: {} };

/** The email exactly as one recipient got it, rebuilt from the campaign (or automation step) behind their message. */
export function messageEmail(msg, base) {
  let tpl;
  if (msg.campaign_id) tpl = get('SELECT * FROM campaigns WHERE id=?', msg.campaign_id);
  else if (msg.automation_id) { const a = get('SELECT * FROM automations WHERE id=?', msg.automation_id); tpl = a && { mode: 'html', ...(safeJson(a.steps, [])[msg.step_index] || {}) }; }
  const contact = get('SELECT * FROM contacts WHERE id=?', msg.contact_id);
  if (!tpl || !contact) return null;
  return buildEmail(tpl, contact, { baseUrl: base, token: msg.token, variant: msg.variant, trackOpens: false, trackClicks: !!tpl.track_clicks, noReply: tpl.reply_mode === 'none', address: getSetting('company_address'), viewUrl: `${base}/v/${msg.token}` });
}

const rootOf = (base, ws) => `${base}/archive/w${ws}x`;
export const published = () => all("SELECT id, subject, preheader, sent_at, created_at FROM campaigns WHERE public_archive=1 AND archived=0 AND status IN ('sent','sending') ORDER BY COALESCE(sent_at, created_at) DESC LIMIT 500");

export function archivePage(id, base, ws) {
  const c = get("SELECT * FROM campaigns WHERE id=? AND public_archive=1 AND archived=0 AND status IN ('sent','sending')", id);
  if (!c) return null;
  const built = buildEmail(c, blank, { preview: true, address: getSetting('company_address'), viewUrl: `${rootOf(base, ws)}/${c.id}`, noReply: c.reply_mode === 'none' });
  return { c, html: built.html ? built.html.replace(/#unsubscribe-link-preview/g, '#') : `<pre style="font:16px/1.5 system-ui,sans-serif;white-space:pre-wrap;max-width:640px;margin:24px auto;padding:0 16px">${esc((built.text || '').replace(/#unsubscribe-link-preview/g, ''))}</pre>` };
}

const day = (ts, lang = 'en') => { try { return ts ? new Date(ts).toLocaleDateString(lang === 'en' ? 'en-GB' : lang, { day: 'numeric', month: 'long', year: 'numeric' }) : ''; } catch { return ''; } };
export function archiveIndex(base, ws, lang = 'en') {
  const s = archiveSettings(), rows = published(), root = rootOf(base, ws);
  const title = s.title || t(lang, 'archive.title'), ps = pageStyle(), pal = palette(ps);
  const items = rows.map((r) => `<li><a href="${root}/${r.id}">${esc(r.subject || t(lang, 'archive.nosubject'))}</a><span>${esc(day(r.sent_at || r.created_at, lang))}</span>${r.preheader ? `<p>${esc(r.preheader)}</p>` : ''}</li>`).join('');
  return `<!doctype html><html lang="${lang}" dir="${dirOf(lang)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,follow"><title>${esc(title)}</title>
<link rel="alternate" type="application/rss+xml" title="${esc(title)}" href="${root}/feed.xml">
<style>body{font-family:system-ui,Arial,sans-serif;max-width:640px;margin:0 auto;padding:40px 20px;color:#1c2230;background:#fff}h1{margin:0 0 6px}ul{list-style:none;padding:0;margin:26px 0}li{padding:14px 0;border-bottom:1px solid #e6e9f0}li a{font-size:18px;font-weight:600;color:#2563eb;text-decoration:none}li span{display:block;color:#6b7385;font-size:14px;margin-top:2px}li p{margin:6px 0 0;color:#444}.f{color:#6b7385;font-size:14px}</style>
<style>a{color:${pal.accent}}body{font-family:${FONTS[ps.font]}}.mp-brand{margin:0 0 18px}.mp-brand img{display:block}${ps.custom_css}</style>
<body>${brandHeader(ps)}<h1>${esc(title)}</h1>${s.about ? `<p>${esc(s.about)}</p>` : ''}${rows.length ? `<ul>${items}</ul>` : `<p>${esc(t(lang, 'archive.empty'))}</p>`}<p class="f"><a href="${root}/feed.xml">${esc(t(lang, 'archive.rss'))}</a></p></body></html>`;
}

const xml = (s) => String(s ?? '').replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
export function archiveFeed(base, ws, lang = 'en') {
  const s = archiveSettings(), rows = published(), root = rootOf(base, ws), title = s.title || t(lang, 'archive.title');
  const items = rows.slice(0, 50).map((r) => `<item><title>${xml(r.subject || t(lang, 'archive.nosubject'))}</title><link>${root}/${r.id}</link><guid isPermaLink="true">${root}/${r.id}</guid><pubDate>${new Date(r.sent_at || r.created_at || Date.now()).toUTCString()}</pubDate>${r.preheader ? `<description>${xml(r.preheader)}</description>` : ''}</item>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>${xml(title)}</title><link>${root}</link><description>${xml(s.about || title)}</description>${items}</channel></rss>`;
}

export function setPublic(id, on) {
  const c = get('SELECT status FROM campaigns WHERE id=?', id);
  if (!c) return null;
  if (on && !['sent', 'sending'].includes(c.status)) throw Object.assign(new Error('A campaign can be published once it has been sent.'), { status: 400 });
  return true;
}
