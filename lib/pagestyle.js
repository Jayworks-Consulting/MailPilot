// How the pages a subscriber sees look: unsubscribe, preferences, delete-my-data, thank-you and "not found" pages.
// They wear the client's brand (logo, name, colour) unless the team turns that off, in their own font and background,
// and an optional stylesheet of their own. The wording is handled by lib/i18n.js.
import { getSetting, setSetting, listWorkspaces, currentWs } from './db.js';
import { esc, safeJson } from './render.js';
import { dirOf } from './i18n.js';

export const FONTS = {
  system: 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif',
  serif: 'Georgia,"Times New Roman",serif',
  rounded: 'ui-rounded,"Trebuchet MS","Segoe UI",sans-serif',
  mono: 'ui-monospace,Menlo,Consolas,monospace',
};
export const DEFAULTS = { brand: true, show_logo: true, font: 'system', bg: '', radius: 12, footer: '', custom_css: '' };
const hex = (v) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : '');

/** A stylesheet from the team is theirs to write, but it must not be able to close the style tag or pull in other files. */
export function cleanCss(css) {
  return String(css ?? '').slice(0, 6000).replace(/<\/?\s*style[^>]*>/gi, '').replace(/<\/?\s*script[^>]*>/gi, '').replace(/<!--|-->/g, '').replace(/@import[^;]*;?/gi, '').replace(/expression\s*\(|javascript\s*:|behavior\s*:|-moz-binding/gi, '');
}
export function cleanStyle(x) {
  x = x && typeof x === 'object' ? x : {};
  const font = Object.prototype.hasOwnProperty.call(FONTS, x.font) ? x.font : DEFAULTS.font;
  const radius = Math.max(0, Math.min(28, Math.round(Number(x.radius ?? DEFAULTS.radius)) || 0));
  return { brand: x.brand !== false, show_logo: x.show_logo !== false, font, bg: hex(x.bg), radius, footer: String(x.footer ?? '').trim().slice(0, 200), custom_css: cleanCss(x.custom_css) };
}
export const pageStyle = () => cleanStyle(safeJson(getSetting('page_style', '{}'), {}));
export function savePageStyle(input) { const s = cleanStyle({ ...pageStyle(), ...(input || {}) }); setSetting('page_style', JSON.stringify(s)); return s; }

/** The client's brand as saved on the Templates page, falling back to the client's own name and colour. */
export function brandNow() {
  const w = listWorkspaces().find((x) => x.id === currentWs()), saved = safeJson(getSetting('brand_kit', '{}'), {});
  return { name: saved.name || (w && w.id !== 1 ? w.name : ''), color: hex(saved.color) || hex(w?.color) || '#2563eb', logo_url: /^https?:\/\//i.test(saved.logo_url || '') ? saved.logo_url : '', website: /^https?:\/\//i.test(saved.website || '') ? saved.website : '' };
}
const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
/** A very light wash of the accent, so the page background feels like the brand without hurting readability. */
const wash = (h) => { const n = parseInt(h.slice(1), 16), mix = (c) => Math.round(c * 0.06 + 255 * 0.94).toString(16).padStart(2, '0'); return '#' + mix(n >> 16) + mix((n >> 8) & 255) + mix(n & 255); };

/** The colours a page uses. `accent` is for buttons and links, `ink` the text on a button. */
export function palette(style = pageStyle(), brand = brandNow()) {
  const accent = style.brand ? brand.color : '#2563eb';
  return { accent, ink: lum(accent) > 0.6 ? '#111827' : '#ffffff', bg: style.bg || (style.brand ? wash(accent) : '#ffffff') };
}

/** The little block at the top of a page: the logo, or the name when there is none. */
export function brandHeader(style = pageStyle(), brand = brandNow()) {
  if (!style.brand || !style.show_logo) return '';
  const mark = brand.logo_url ? `<img src="${esc(brand.logo_url)}" alt="${esc(brand.name)}" style="max-height:56px;max-width:220px">` : brand.name ? `<b style="font-size:20px">${esc(brand.name)}</b>` : '';
  if (!mark) return '';
  return `<div class="mp-brand">${brand.website ? `<a href="${esc(brand.website)}" style="text-decoration:none;color:inherit">${mark}</a>` : mark}</div>`;
}

/** A whole page. Body markup may use class "mp-btn" for the main button and "mp-link" for links; plain links and h2 are styled too. */
export function renderPage({ title, body, lang = 'en', style = pageStyle(), brand = brandNow() }) {
  const p = palette(style, brand), font = FONTS[style.font], r = style.radius;
  return `<!doctype html><html lang="${esc(lang)}" dir="${dirOf(lang)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>:root{--accent:${p.accent};--ink:${p.ink}}
*{box-sizing:border-box}html{background:${p.bg}}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 16px;font-family:${font};color:#1f2937;line-height:1.5;text-align:center;background:${p.bg}}
.mp-card{width:100%;max-width:480px;background:#fff;border-radius:${r}px;padding:28px 24px;box-shadow:0 1px 3px rgba(0,0,0,.1),0 8px 24px rgba(0,0,0,.05)}
.mp-brand{margin:0 0 18px}.mp-brand img{display:inline-block}
h2{margin:0 0 10px;font-size:22px;line-height:1.3}p{margin:10px 0}
a{color:var(--accent)}
.mp-btn,button.mp-btn{font:inherit;font-size:16px;padding:10px 22px;border:0;border-radius:${Math.min(r, 14)}px;background:var(--accent);color:var(--ink);cursor:pointer}
.mp-foot{max-width:480px;margin:14px 0 0;font-size:12px;color:#6b7280}
label.mp-opt{display:block;margin:10px 0;padding:10px 12px;border:1px solid #d5d9e2;border-radius:${Math.min(r, 10)}px;cursor:pointer;text-align:start}
${style.custom_css}</style>
<body><main class="mp-card">${brandHeader(style, brand)}${body}</main>${style.footer ? `<p class="mp-foot">${esc(style.footer)}</p>` : ''}</body></html>`;
}

/** A sample page for the settings screen: what a preference page looks like with this style, before it is saved. */
export function samplePage(styleInput, lang = 'en') {
  const style = cleanStyle(styleInput ?? pageStyle());
  const body = `<h2>Your email preferences</h2><p style="color:#555">Choose what you would like to keep receiving.</p>
<label class="mp-opt"><input type="checkbox" checked> <b>Weekly news</b><div style="font-size:13px;color:#666">Our best stories, once a week</div></label>
<label class="mp-opt"><input type="checkbox"> <b>Special offers</b></label>
<p><button class="mp-btn" type="button">Save my choices</button></p><p><a href="#">Unsubscribe me from everything</a></p>`;
  return renderPage({ title: 'Preview', body, lang, style });
}
