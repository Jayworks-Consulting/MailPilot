// Drag-and-drop visual email builder.
//   - rows with 1 to 4 columns, and content blocks you drag into any column
//   - what you see is what you send: the canvas shows the real email, text is edited right on it
//   - writes email-safe HTML (tables, inline styles, stacks on phones, Outlook-friendly)
// The design is stored in a leading HTML comment (<!--mpb2:...-->), so the email can be reopened in the builder.
// Emails made with the first, simpler builder (<!--mpb:...-->) open here too.
import { icon } from './icons.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const clamp = (v, a, b, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d; };
const MARK2 = /^\s*<!--mpb2:([A-Za-z0-9+/=]+)-->/, MARK1 = /^\s*<!--mpb:([A-Za-z0-9+/=]+)-->/;
const color = (v, d = '') => (/^#[0-9a-f]{3,8}$/i.test(String(v || '')) ? v : d);
const url = (v) => { v = String(v || '').trim(); return /^(https?:\/\/|mailto:|tel:|#|\{\{)/i.test(v) ? v : (v && !/^[a-z]+:/i.test(v) ? 'https://' + v : ''); };

export const FONTS = [['Arial, Helvetica, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'], ['Verdana, Geneva, sans-serif', 'Verdana'], ['"Trebuchet MS", Helvetica, sans-serif', 'Trebuchet'], ['Tahoma, Geneva, sans-serif', 'Tahoma'], ['"Times New Roman", Times, serif', 'Times'], ['"Courier New", monospace', 'Courier']];
const NETWORKS = { Facebook: '#1877f2', X: '#111111', Instagram: '#e1306c', LinkedIn: '#0a66c2', YouTube: '#ff0000', TikTok: '#111111', WhatsApp: '#25d366', Website: '#374151', Email: '#6b7280' };
const LAYOUTS = { '1': [100], '2': [50, 50], '3': [33.33, 33.33, 33.34], '4': [25, 25, 25, 25], '30/70': [30, 70], '70/30': [70, 30] };

// ---------------------------------------------------------------- what can be added
const LABELS = {
  heading: ['edit', 'Heading'], text: ['list', 'Text'], image: ['image', 'Image'], button: ['external', 'Button'], divider: ['more', 'Divider'], spacer: ['grip', 'Space'],
  social: ['link', 'Social links'], video: ['play', 'Video'], menu: ['menu', 'Menu'], html: ['code', 'Custom HTML'], footer: ['reports', 'Footer'],
};
const DEF = {
  heading: { text: 'Your heading', level: 2, size: 28, align: 'left', color: '', weight: 'bold' },
  text: { html: '<p>Write your message here. Use {{first_name|there}} to greet each person by name.</p>', align: 'left', size: 0, color: '', lh: 1.6 },
  image: { src: '', path: '', alt: '', link: '', width: 100, align: 'center', radius: 0 },
  button: { label: 'Click me', url: 'https://example.com', bg: '', color: '#ffffff', radius: 6, size: 'm', full: false, align: 'center', weight: 'bold' },
  divider: { color: '#e5e7eb', thick: 1, style: 'solid', width: 100 },
  spacer: { h: 24 },
  social: { items: [{ n: 'Facebook', u: 'https://facebook.com/' }, { n: 'Instagram', u: 'https://instagram.com/' }, { n: 'LinkedIn', u: 'https://linkedin.com/' }], align: 'center', style: 'color' },
  video: { url: '', thumb: '', alt: 'Watch the video', radius: 6 },
  menu: { items: [{ n: 'Home', u: 'https://example.com' }, { n: 'Shop', u: 'https://example.com/shop' }, { n: 'Contact', u: 'https://example.com/contact' }], align: 'center', sep: '|' },
  html: { code: '<p style="margin:0;">Your own HTML goes here.</p>' },
  footer: { html: '<p>Your company name · Your street address, City</p><p><a href="{{unsubscribe_url}}">Unsubscribe</a></p>', align: 'center', size: 12, color: '#6b7280' },
};
const newBlock = (type, over = {}) => ({ id: uid(), type, py: type === 'spacer' || type === 'divider' ? 0 : 8, bgc: '', ...JSON.parse(JSON.stringify(DEF[type])), ...over });
const newRow = (layout = '1', blocks = [], over = {}) => {
  const ws = LAYOUTS[layout] || LAYOUTS['1'];
  return { id: uid(), layout: ws, bg: '', py: 12, px: 24, gap: 16, cols: ws.map((_, i) => ({ blocks: i === 0 ? blocks : [] })), ...over };
};
const rowOf = (...cols) => { const r = newRow(String(cols.length)); r.cols = cols.map((b) => ({ blocks: b })); return r; };

// ready-made sections
const SECTIONS = [
  ['Header with logo', 'image', () => [newRow('1', [newBlock('image', { width: 30, align: 'left', alt: 'Logo' })], { py: 16 })]],
  ['Big headline + button', 'campaigns', () => [newRow('1', [newBlock('heading', { text: 'Big news from us', size: 34, align: 'center' }), newBlock('text', { html: '<p>One or two sentences that make people want to read on.</p>', align: 'center' }), newBlock('button', { label: 'Read more' })], { py: 28 })]],
  ['Image + text side by side', 'templates', () => [rowOf([newBlock('image', { alt: 'Picture' })], [newBlock('heading', { text: 'A short title', size: 22 }), newBlock('text', { html: '<p>Tell people about it in a few friendly words.</p>' }), newBlock('button', { label: 'Learn more', align: 'left' })])]],
  ['Three features', 'grip', () => [rowOf(...[1, 2, 3].map((i) => [newBlock('heading', { text: 'Feature ' + i, size: 18, align: 'center' }), newBlock('text', { html: '<p>A line or two about this.</p>', align: 'center', size: 14 })]))]],
  ['Call to action banner', 'external', () => [newRow('1', [newBlock('heading', { text: 'Ready to get started?', size: 26, align: 'center', color: '#ffffff' }), newBlock('button', { label: 'Get started', bg: '#ffffff', color: '#111827' })], { bg: '#2563eb', py: 28 })]],
  ['Testimonial', 'texts', () => [newRow('1', [newBlock('text', { html: '<p><em>“A short quote from a happy customer goes here.”</em></p>', align: 'center', size: 18 }), newBlock('text', { html: '<p><strong>Customer name</strong>, Company</p>', align: 'center', size: 14, color: '#6b7280' })], { bg: '#f9fafb', py: 24 })]],
  ['Footer', 'reports', () => [newRow('1', [newBlock('social'), newBlock('footer')], { py: 16, bg: '#f9fafb' })]],
];

export const newDoc = () => ({
  v: 2,
  settings: { bg: '#f3f4f6', card: '#ffffff', accent: '#2563eb', font: FONTS[0][0], color: '#222222', hcolor: '#111827', link: '#2563eb', size: 16, width: 600, radius: 8 },
  rows: [
    newRow('1', [newBlock('heading', { text: 'Hello {{first_name|there}}!' }), newBlock('text')], { py: 20 }),
    newRow('1', [newBlock('button', { label: 'Click me' })], { py: 8 }),
    newRow('1', [newBlock('footer')], { py: 16, bg: '#f9fafb' }),
  ],
});

// ---------------------------------------------------------------- reading older and newer designs
function migrate(d) {
  if (d && d.v === 2) return d;
  const base = newDoc();
  Object.assign(base.settings, d?.settings || {}, { hcolor: '#111827', link: d?.settings?.accent || '#2563eb' });
  base.rows = (d?.blocks || []).map((b) => {
    if (b.type === 'columns') return rowOf([newBlock('text', { html: toHtml(b.left) })], [newBlock('text', { html: toHtml(b.right) })]);
    if (b.type === 'text') return newRow('1', [newBlock('text', { html: toHtml(b.text), align: b.align || 'left' })]);
    if (b.type === 'heading') return newRow('1', [newBlock('heading', { text: b.text, size: b.size || 26, align: b.align || 'left', color: b.color || '' })]);
    if (b.type === 'image') return newRow('1', [newBlock('image', { src: b.src || '', alt: b.alt || '', link: b.link || '', width: b.width || 100 })]);
    if (b.type === 'button') return newRow('1', [newBlock('button', { label: b.label, url: b.url, bg: b.color || '', align: b.align || 'center' })]);
    if (b.type === 'divider') return newRow('1', [newBlock('divider')]);
    if (b.type === 'spacer') return newRow('1', [newBlock('spacer', { h: b.h || 24 })], { py: 0 });
    return null;
  }).filter(Boolean);
  return base;
}
const toHtml = (t) => String(t || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const dec = (b64) => JSON.parse(decodeURIComponent(escape(atob(b64))));
const enc = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o))));
export function parseDoc(html) {
  const m = MARK2.exec(html || '') || MARK1.exec(html || '');
  if (!m) return null;
  try { const d = migrate(dec(m[1])); return d.rows ? d : null; } catch { return null; }
}
export const hasDoc = (html) => !!parseDoc(html);

// ---------------------------------------------------------------- the text we allow inside a text block
const OK_TAG = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'A', 'BR', 'P', 'UL', 'OL', 'LI', 'SPAN']);
export function cleanHtml(html) {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const walk = (node) => {
    let out = '';
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { out += esc(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName, inner = walk(n);
      if (tag === 'DIV') { out += inner ? `<p>${inner}</p>` : ''; continue; }
      if (!OK_TAG.has(tag)) { out += inner; continue; }
      if (tag === 'BR') { out += '<br>'; continue; }
      if (tag === 'A') { const h = url(n.getAttribute('href')); out += h ? `<a href="${esc(h)}">${inner}</a>` : inner; continue; }
      if (tag === 'SPAN') { const c = color(n.style?.color ? rgb(n.style.color) : ''); out += c ? `<span style="color:${c}">${inner}</span>` : inner; continue; }
      const k = tag.toLowerCase(); out += `<${k}>${inner}</${k}>`;
    }
    return out;
  };
  let h = walk(t.content);
  if (h && !/<(p|ul|ol)[ >]/.test(h)) h = `<p>${h}</p>`;                       // loose text becomes a paragraph
  return h.replace(/<p><\/p>/g, '');
}
const rgb = (c) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || ''); return m ? '#' + [m[1], m[2], m[3]].map((x) => (+x).toString(16).padStart(2, '0')).join('') : c; };
const emailText = (html, s, o = {}) => cleanHtml(html)
  .replace(/<p>/g, '<p style="margin:0 0 14px;">').replace(/<ul>/g, '<ul style="margin:0 0 14px;padding-left:22px;">').replace(/<ol>/g, '<ol style="margin:0 0 14px;padding-left:22px;">').replace(/<li>/g, '<li style="margin:0 0 4px;">')
  .replace(/<a href=/g, `<a style="color:${o.link || s.link};text-decoration:underline;" href=`);

// ---------------------------------------------------------------- making the email HTML
const youtubeThumb = (u) => { const m = /(?:youtu\.be\/|v=|embed\/)([\w-]{11})/.exec(u || ''); return m ? `https://img.youtube.com/vi/${m[1]}/hqdefault.jpg` : ''; };
function blockHtml(b, c) {
  const { s, edit, colW } = c;
  const ed = (f, extra = '') => (edit ? ` contenteditable="true" spellcheck="true" data-f="${f}" ${extra}` : '');
  const src = (x) => (c.base && x.path ? c.base + x.path : x.src || x.path || '');
  switch (b.type) {
    case 'heading': { const L = clamp(b.level, 1, 3, 2); return `<h${L} style="margin:0;font-family:inherit;font-size:${clamp(b.size, 12, 72, 28)}px;line-height:1.25;font-weight:${b.weight === 'normal' ? 400 : 700};color:${color(b.color, s.hcolor)};text-align:${b.align};"${ed('text')}>${esc(b.text)}</h${L}>`; }
    case 'text': return `<div style="font-size:${b.size ? clamp(b.size, 10, 40, s.size) : s.size}px;line-height:${clamp(b.lh, 1, 2.4, 1.6)};color:${color(b.color, s.color)};text-align:${b.align};"${ed('html')}>${emailText(b.html, s)}</div>`;
    case 'image': {
      const sr = src(b);
      if (!sr) return edit ? `<div class="mpb-imgph" data-ph="image">${icon('image', 24)}<br><b>Add a picture</b><br><small>Click here, then upload one or paste its address</small></div>` : '';
      const px = Math.max(40, Math.round((colW || 552) * clamp(b.width, 10, 100, 100) / 100));
      const img = `<img src="${esc(sr)}" alt="${esc(b.alt)}" width="${px}" style="display:block;width:${clamp(b.width, 10, 100, 100)}%;max-width:100%;height:auto;border:0;border-radius:${clamp(b.radius, 0, 60, 0)}px;">`;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${b.align}">${b.link && !edit ? `<a href="${esc(url(b.link))}">${img}</a>` : img}</td></tr></table>`;
    }
    case 'button': {
      const sz = { s: ['9px 18px', 14], m: ['13px 28px', 16], l: ['16px 38px', 18] }[b.size] || ['13px 28px', 16], bg = color(b.bg, s.accent);
      const a = `<a href="${edit ? '#' : esc(url(b.url))}" style="display:${b.full ? 'block' : 'inline-block'};padding:${sz[0]};font-family:inherit;font-size:${sz[1]}px;font-weight:${b.weight === 'normal' ? 400 : 700};line-height:1.2;color:${color(b.color, '#ffffff')};background:${bg};text-decoration:none;text-align:center;border-radius:${clamp(b.radius, 0, 40, 6)}px;"${ed('label')}>${esc(b.label)}</a>`;
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="${b.full ? 'center' : b.align}" style="border-radius:${clamp(b.radius, 0, 40, 6)}px;">${a}</td></tr></table>`;
    }
    case 'divider': return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center"><table role="presentation" width="${clamp(b.width, 10, 100, 100)}%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:${clamp(b.thick, 1, 8, 1)}px ${['solid', 'dashed', 'dotted'].includes(b.style) ? b.style : 'solid'} ${color(b.color, '#e5e7eb')};font-size:0;line-height:0;">&nbsp;</td></tr></table></td></tr></table>`;
    case 'spacer': { const h = clamp(b.h, 4, 160, 24); return `<div style="height:${h}px;line-height:${h}px;font-size:1px;">&nbsp;</div>`; }
    case 'social': {
      const items = (b.items || []).filter((i) => i.n);
      const links = items.map((i) => b.style === 'text'
        ? `<a href="${edit ? '#' : esc(url(i.u))}" style="color:${s.link};text-decoration:none;font-size:14px;margin:0 8px;display:inline-block;">${esc(i.n)}</a>`
        : `<a href="${edit ? '#' : esc(url(i.u))}" style="display:inline-block;margin:3px;padding:8px 14px;border-radius:20px;background:${NETWORKS[i.n] || '#374151'};color:#ffffff;font-size:13px;font-weight:700;text-decoration:none;">${esc(i.n)}</a>`).join('');
      return `<div style="text-align:${b.align};">${links || (edit ? '<span class="mpb-hint">Add your social links →</span>' : '')}</div>`;
    }
    case 'video': {
      const th = b.thumb || youtubeThumb(b.url);
      if (!th) return edit ? `<div class="mpb-imgph" data-ph="video">${icon('play', 24)}<br><b>Add a video</b><br><small>Paste a YouTube link, or a picture and a link</small></div>` : '';
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center"><a href="${edit ? '#' : esc(url(b.url))}"><img src="${esc(th)}" alt="${esc(b.alt)}" width="${colW || 552}" style="display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:${clamp(b.radius, 0, 40, 6)}px;"></a></td></tr><tr><td align="center" style="padding-top:8px;"><a href="${edit ? '#' : esc(url(b.url))}" style="color:${s.link};font-size:14px;font-weight:700;text-decoration:none;">▶ ${esc(b.alt || 'Watch the video')}</a></td></tr></table>`;
    }
    case 'menu': {
      const items = (b.items || []).filter((i) => i.n), sep = b.sep ? `<span style="color:#9ca3af;margin:0 6px;">${esc(b.sep)}</span>` : '';
      return `<div style="text-align:${b.align};font-size:14px;">${items.map((i) => `<a href="${edit ? '#' : esc(url(i.u))}" style="color:${s.link};text-decoration:none;margin:0 6px;">${esc(i.n)}</a>`).join(sep)}</div>`;
    }
    case 'html': return edit ? `<div class="mpb-code">${b.code || ''}</div>` : (b.code || '');
    case 'footer': return `<div style="font-size:${clamp(b.size, 10, 18, 12)}px;line-height:1.5;color:${color(b.color, '#6b7280')};text-align:${b.align};"${ed('html')}>${emailText(b.html, s, { link: color(b.color, '#6b7280') })}</div>`;
    default: return '';
  }
}

function rowHtml(r, c) {
  const { s, edit } = c, W = clamp(s.width, 400, 720, 600), n = r.cols.length;
  const inner = W - 2 * r.px, gap = n > 1 ? r.gap : 0;
  const colHtml = (col, i) => {
    const pct = r.layout[i] || 100 / n, w = Math.floor((inner - (n - 1) * 0) * pct / 100), cw = Math.max(60, w - gap);
    const blocks = col.blocks.map((b) => {
      const body = blockHtml(b, { ...c, colW: cw });
      if (!body && !edit) return '';
      const wrap = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:${clamp(b.py, 0, 80, 8)}px 0;${color(b.bgc) ? `background:${b.bgc};` : ''}">${body}</td></tr></table>`;
      return edit ? `<div class="mpb-b" data-b="${b.id}" tabindex="0">${wrap}</div>` : wrap;
    }).join('');
    const empty = edit && !col.blocks.length ? '<div class="mpb-empty">Drop content here</div>' : '';
    return { blocks: blocks + empty, w };
  };
  const cols = r.cols.map(colHtml);
  if (n === 1) {
    const body = cols[0].blocks;
    if (edit) return `<div class="mpb-r" data-r="${r.id}" style="background:${color(r.bg, 'transparent')};padding:${r.py}px ${r.px}px;"><div class="mpb-col" data-col="${r.id}:0">${body}</div></div>`;
    return `<tr><td style="padding:${r.py}px ${r.px}px;${color(r.bg) ? `background:${r.bg};` : ''}text-align:left;">${body}</td></tr>`;
  }
  const cells = r.cols.map((_, i) => {
    const w = cols[i].w, inner2 = `<div class="mp-col${edit ? ' mpb-col' : ''}"${edit ? ` data-col="${r.id}:${i}"` : ''} style="display:inline-block;width:100%;max-width:${w}px;vertical-align:top;text-align:left;font-size:${s.size}px;"><div style="padding:0 ${Math.round(gap / 2)}px;">${cols[i].blocks}</div></div>`;
    return `<!--[if mso]><td width="${w}" valign="top"><![endif]-->${inner2}<!--[if mso]></td><![endif]-->`;
  }).join('');
  const pad = `${r.py}px ${Math.max(0, r.px - Math.round(gap / 2))}px`;
  const body = `<!--[if mso]><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><![endif]-->${cells}<!--[if mso]></tr></table><![endif]-->`;
  if (edit) return `<div class="mpb-r" data-r="${r.id}" style="background:${color(r.bg, 'transparent')};padding:${pad};font-size:0;text-align:left;">${body}</div>`;
  return `<tr><td style="padding:${pad};${color(r.bg) ? `background:${r.bg};` : ''}font-size:0;text-align:left;">${body}</td></tr>`;
}

export function docToHtml(doc, opt = {}) {
  const s = doc.settings, W = clamp(s.width, 400, 720, 600), c = { s, edit: !!opt.edit, base: opt.base || '' };
  const rows = doc.rows.map((r) => rowHtml(r, c)).join('\n');
  if (opt.edit) return rows;
  return `<!--mpb2:${enc(doc)}-->
<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<style>@media only screen and (max-width:${W + 40}px){.mp-col{display:block!important;width:100%!important;max-width:100%!important}.mp-wrap{width:100%!important}}</style></head>
<body style="margin:0;padding:0;background:${esc(s.bg)};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${esc(s.bg)};"><tr><td align="center" style="padding:24px 12px;">
<!--[if mso]><table role="presentation" width="${W}" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" class="mp-wrap" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:${W}px;margin:0 auto;background:${esc(s.card)};border-radius:${clamp(s.radius, 0, 30, 8)}px;font-family:${esc(s.font)};font-size:${clamp(s.size, 12, 22, 16)}px;line-height:1.6;color:${esc(s.color)};">
${rows}
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

// ---------------------------------------------------------------- the settings shown for each thing you can select
const C = (k, label, extra = {}) => ({ k, label, t: 'color', ...extra });
const N = (k, label, min, max, extra = {}) => ({ k, label, t: 'range', min, max, ...extra });
const S = (k, label, opts, extra = {}) => ({ k, label, t: 'select', opts, ...extra });
const ALIGN = S('align', 'Align', [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]);
const FORMS = {
  heading: [S('level', 'Level', [[1, 'Big (H1)'], [2, 'Medium (H2)'], [3, 'Small (H3)']]), N('size', 'Size', 14, 64), ALIGN, C('color', 'Colour', { auto: 'hcolor' }), S('weight', 'Weight', [['bold', 'Bold'], ['normal', 'Normal']])],
  text: [N('size', 'Text size (0 = default)', 0, 32), N('lh', 'Line spacing', 1, 2.2, { step: 0.1 }), ALIGN, C('color', 'Colour', { auto: 'color' })],
  image: [{ k: 'src', t: 'image' }, { k: 'alt', label: 'Description (for people who cannot see the picture)', t: 'text' }, { k: 'link', label: 'Link when clicked (optional)', t: 'text', ph: 'https://…' }, N('width', 'Width %', 10, 100), ALIGN, N('radius', 'Rounded corners', 0, 40)],
  button: [{ k: 'label', label: 'Button text', t: 'text' }, { k: 'url', label: 'Where it goes', t: 'text', ph: 'https://…' }, C('bg', 'Button colour', { auto: 'accent' }), C('color', 'Text colour'), S('size', 'Size', [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]), N('radius', 'Rounded corners', 0, 30), ALIGN, { k: 'full', label: 'Stretch across the whole width', t: 'check' }, S('weight', 'Weight', [['bold', 'Bold'], ['normal', 'Normal']])],
  divider: [C('color', 'Colour'), N('thick', 'Thickness', 1, 8), S('style', 'Style', [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted']]), N('width', 'Width %', 10, 100)],
  spacer: [N('h', 'Height', 4, 120)],
  social: [{ k: 'items', t: 'list', label: 'Links', names: Object.keys(NETWORKS) }, S('style', 'Look', [['color', 'Coloured buttons'], ['text', 'Plain links']]), ALIGN],
  video: [{ k: 'url', label: 'Video link (YouTube or other)', t: 'text', ph: 'https://youtube.com/…' }, { k: 'thumb', label: 'Cover picture address (automatic for YouTube)', t: 'text' }, { k: 'alt', label: 'Caption under the picture', t: 'text' }, N('radius', 'Rounded corners', 0, 30)],
  menu: [{ k: 'items', t: 'list', label: 'Menu links' }, { k: 'sep', label: 'Between links', t: 'text', ph: '|' }, ALIGN],
  html: [{ k: 'code', label: 'Your HTML', t: 'area' }, { k: '_', t: 'note', text: 'Use inline styles only, and keep it simple: email programs ignore scripts and most modern layout.' }],
  footer: [N('size', 'Text size', 10, 18), ALIGN, C('color', 'Text colour'), { k: '_', t: 'note', text: 'Keep the unsubscribe link here. MailPilot also adds one automatically if it is missing.' }],
};
const SPACING = [N('py', 'Space above and below', 0, 60)];
const DESIGN = [C('bg', 'Page background'), C('card', 'Email background'), N('width', 'Email width', 480, 700, { step: 20 }), S('font', 'Font', FONTS), N('size', 'Text size', 13, 20), C('color', 'Text colour'), C('hcolor', 'Heading colour'), C('accent', 'Button colour'), C('link', 'Link colour'), N('radius', 'Rounded corners', 0, 24)];

// ---------------------------------------------------------------- the builder itself
export function createBuilder(host, doc, onChange, env = {}) {
  const api = env.api, toast = env.toast || (() => {}), ask = env.ask, base = () => (env.base?.() || '').replace(/\/$/, '');
  let sel = null, device = 'desktop', ptab = 'content', hist = [], hi = -1, drag = null, savedRange = null, lib = null;
  const saved = () => { try { return JSON.parse(localStorage.getItem('mp.savedRows') || '[]'); } catch { return []; } };
  const setSaved = (a) => { try { localStorage.setItem('mp.savedRows', JSON.stringify(a.slice(0, 40))); } catch {} };

  host.innerHTML = `<div class="mpb">
    <div class="mpb-top"><button class="small" id="mpb-undo" title="Undo (Ctrl+Z)">Undo</button><button class="small" id="mpb-redo" title="Redo (Ctrl+Y)">Redo</button>
      <span class="grow"></span><div class="seg" id="mpb-dev"><button data-d="desktop">Desktop</button><button data-d="mobile">Phone</button></div></div>
    <div class="mpb-fmt" id="mpb-fmt"><span class="hint">Click any text to type. Select words to format them.</span></div>
    <div class="mpb-grid">
      <aside class="mpb-pal" id="mpb-pal"></aside>
      <div class="mpb-stage"><div class="mpb-canvas" id="mpb-canvas"></div><div id="mpb-line" class="mpb-line" hidden></div></div>
      <aside class="mpb-props" id="mpb-props"></aside>
    </div></div>`;
  const $ = (q, el = host) => el.querySelector(q), $$ = (q, el = host) => [...el.querySelectorAll(q)];
  const canvas = $('#mpb-canvas'), props = $('#mpb-props'), pal = $('#mpb-pal'), line = $('#mpb-line');

  // ----- finding things
  const findRow = (id) => doc.rows.find((r) => r.id === id);
  const findBlock = (id) => { for (const r of doc.rows) for (const [ci, c] of r.cols.entries()) { const i = c.blocks.findIndex((b) => b.id === id); if (i >= 0) return { r, ci, c, i, b: c.blocks[i] }; } return null; };

  // ----- output, history
  let tOut = 0;
  const out = () => { clearTimeout(tOut); tOut = setTimeout(() => onChange(docToHtml(doc, { base: base() })), 120); };
  const snap = () => { const j = JSON.stringify(doc); if (hist[hi] === j) return; hist = hist.slice(0, hi + 1); hist.push(j); if (hist.length > 80) hist.shift(); hi = hist.length - 1; buttons(); };
  const buttons = () => { $('#mpb-undo').disabled = hi <= 0; $('#mpb-redo').disabled = hi >= hist.length - 1; };
  const go = (to) => { if (to < 0 || to >= hist.length) return; hi = to; Object.assign(doc, JSON.parse(hist[hi])); sel = sel && (findBlock(sel.id) || findRow(sel.id)) ? sel : null; draw(); drawProps(); out(); buttons(); };
  let tSnap = 0; const snapSoon = () => { clearTimeout(tSnap); tSnap = setTimeout(snap, 600); };
  const changed = (structural = true) => { out(); if (structural) { snap(); draw(); } else snapSoon(); };

  // ----- the canvas
  function draw() {
    const keep = document.activeElement?.closest?.('[data-f]') ? null : null;
    canvas.className = 'mpb-canvas' + (device === 'mobile' ? ' mob' : '');
    const W = device === 'mobile' ? 375 : clamp(doc.settings.width, 400, 720, 600);
    canvas.style.cssText = `background:${doc.settings.bg};`;
    canvas.innerHTML = `<div class="mpb-card" style="width:${W}px;max-width:100%;margin:0 auto;background:${esc(doc.settings.card)};border-radius:${clamp(doc.settings.radius, 0, 30, 8)}px;font-family:${esc(doc.settings.font)};font-size:${clamp(doc.settings.size, 12, 22, 16)}px;line-height:1.6;color:${esc(doc.settings.color)};">${docToHtml(doc, { edit: true })}${doc.rows.length ? '' : '<div class="mpb-empty big">Drag a layout or a block here to start</div>'}</div>`;
    $$('[data-r]', canvas).forEach((el) => { el.insertAdjacentHTML('afterbegin', `<div class="mpb-tools mpb-rt"><span draggable="true" data-dragr title="Drag to move this row">${icon('grip', 14)} Row</span><button data-ra="up" class="mpb-up" title="Move up">${icon('chevronDown', 14, 'Move up')}</button><button data-ra="down" title="Move down">${icon('chevronDown', 14, 'Move down')}</button><button data-ra="dup" title="Duplicate">${icon('copy', 14, 'Duplicate')}</button><button data-ra="save" title="Save as a reusable section">${icon('star', 14, 'Save as a section')}</button><button data-ra="del" title="Delete row">${icon('trash', 14, 'Delete row')}</button></div>`); });
    $$('.mpb-b', canvas).forEach((el) => { el.insertAdjacentHTML('afterbegin', `<div class="mpb-tools mpb-bt"><span draggable="true" data-dragb title="Drag to move">${icon('grip', 14)}</span><button data-ba="up" class="mpb-up" title="Move up">${icon('chevronDown', 14, 'Move up')}</button><button data-ba="down" title="Move down">${icon('chevronDown', 14, 'Move down')}</button><button data-ba="dup" title="Duplicate">${icon('copy', 14, 'Duplicate')}</button><button data-ba="del" title="Delete">${icon('trash', 14, 'Delete')}</button></div>`); });
    mark();
  }
  const mark = () => { $$('.sel', canvas).forEach((e) => e.classList.remove('sel')); if (sel) $(`[data-${sel.type === 'block' ? 'b' : 'r'}="${sel.id}"]`, canvas)?.classList.add('sel'); };

  // ----- the palette on the left
  function drawPal() {
    const tab = (k, l) => `<button data-pt="${k}" class="${ptab === k ? 'on' : ''}">${l}</button>`;
    let body = '';
    if (ptab === 'content') body = `<div class="mpb-tiles">${Object.entries(LABELS).map(([t, [ic, l]]) => `<div class="mpb-tile" draggable="true" data-add="${t}" title="Drag onto the email, or click to add"><span>${icon(ic, 18)}</span>${l}</div>`).join('')}</div>`;
    else if (ptab === 'layouts') body = `<p class="hint">Rows hold your content. Drag one in, then drop blocks into its columns.</p><div class="mpb-lays">${Object.entries(LAYOUTS).map(([k, ws]) => `<div class="mpb-lay" draggable="true" data-layout="${k}" title="Drag onto the email, or click to add"><div>${ws.map((w) => `<i style="flex:${w}"></i>`).join('')}</div><small>${ws.map((w) => Math.round(w)).join(' / ')}</small></div>`).join('')}</div>`;
    else body = `<p class="hint">Ready-made sections. Drag one in and change the words.</p><div class="mpb-secs">${SECTIONS.map(([n, ic], i) => `<div class="mpb-sec" draggable="true" data-section="${i}"><span>${icon(ic, 16)}</span>${esc(n)}</div>`).join('')}</div>
      <h4 class="mh">Your saved sections</h4>${saved().map((r, i) => `<div class="mpb-sec" draggable="true" data-mine="${i}"><span>${icon('star', 16)}</span>${esc(r.name)}<button class="small ghost" data-rmmine="${i}" title="Remove" aria-label="Remove">${icon('x', 14)}</button></div>`).join('') || '<p class="hint">Use the star on a row to keep it here for next time.</p>'}`;
    pal.innerHTML = `<div class="mpb-ptabs">${tab('content', 'Content')}${tab('layouts', 'Layouts')}${tab('sections', 'Sections')}</div>${body}`;
  }

  // ----- the settings on the right
  const val = (o, k, auto) => (o[k] === '' || o[k] === undefined || o[k] === null ? (auto ? doc.settings[auto] : '') : o[k]);
  function control(o, spec, scope) {
    const id = `${scope}-${spec.k}`, v = val(o, spec.k, spec.auto);
    const d = `data-k="${spec.k}" data-scope="${scope}"`;
    switch (spec.t) {
      case 'color': return `<div class="field"><label>${spec.label}</label><div class="row" style="gap:6px"><input type="color" ${d} value="${color(v, '#000000').slice(0, 7)}" style="width:44px;height:34px;padding:2px">${spec.auto ? `<button class="small ghost" data-reset="${spec.k}" data-scope="${scope}" title="Use the email's colour">Auto</button>` : ''}</div></div>`;
      case 'range': return `<div class="field"><label>${spec.label} <b class="hint" data-out="${id}">${v}</b></label><input type="range" ${d} min="${spec.min}" max="${spec.max}" step="${spec.step || 1}" value="${v}"></div>`;
      case 'select': return `<div class="field"><label>${spec.label}</label><select ${d}>${spec.opts.map(([a, b]) => `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select></div>`;
      case 'check': return `<label class="field" style="display:flex;gap:8px;align-items:center"><input type="checkbox" ${d} ${v ? 'checked' : ''}> ${spec.label}</label>`;
      case 'area': return `<div class="field"><label>${spec.label}</label><textarea ${d} rows="7" spellcheck="false" style="font-family:monospace;font-size:12px">${esc(v)}</textarea></div>`;
      case 'note': return `<p class="hint">${spec.text}</p>`;
      case 'list': return `<div class="field"><label>${spec.label}</label>${(o[spec.k] || []).map((it, i) => `<div class="mpb-li" data-i="${i}">${spec.names ? `<select data-li="n" data-i="${i}">${spec.names.map((n) => `<option ${n === it.n ? 'selected' : ''}>${n}</option>`).join('')}</select>` : `<input data-li="n" data-i="${i}" value="${esc(it.n)}" placeholder="Label">`}<input data-li="u" data-i="${i}" value="${esc(it.u)}" placeholder="https://…"><button class="small ghost" data-lirm="${i}" title="Remove" aria-label="Remove">${icon('x', 14)}</button></div>`).join('')}<button class="small" data-liadd="${spec.k}">${icon('plus', 14)} Add</button></div>`;
      case 'image': return `<div class="field"><label>Picture</label>${val(o, 'path') || o.src ? `<img class="mpb-thumb" src="${esc(o.path || o.src)}" alt="">` : ''}
        <div class="row" style="gap:6px;flex-wrap:wrap"><button class="small primary" data-up="1">${icon('upload', 14)} Upload</button><button class="small" data-lib="1">${icon('image', 14)} My pictures</button>${o.src || o.path ? '<button class="small ghost" data-noimg="1">Remove</button>' : ''}</div>
        <input type="file" id="mpb-file" accept="image/png,image/jpeg,image/gif,image/webp" hidden><input ${d} value="${esc(o.path ? '' : o.src)}" placeholder="…or paste a picture address (https://…)" style="margin-top:6px">
        ${/localhost|127\.0\.0\.1/.test(base()) && o.path ? `<p class="hint" style="color:var(--warn)">${icon('alert', 14)} Uploaded pictures only show for your readers once MailPilot is online at a public address (Settings).</p>` : ''}<div id="mpb-lib"></div></div>`;
      default: return `<div class="field"><label>${spec.label}</label><input ${d} value="${esc(v)}" ${spec.ph ? `placeholder="${esc(spec.ph)}"` : ''}></div>`;
    }
  }
  function drawProps() {
    const b = sel?.type === 'block' ? findBlock(sel.id)?.b : null, r = sel?.type === 'row' ? findRow(sel.id) : null;
    if (b) props.innerHTML = `<h3>${icon(LABELS[b.type][0], 16)} ${LABELS[b.type][1]}</h3>${FORMS[b.type].map((sp) => control(b, sp, 'b')).join('')}<hr>${SPACING.map((sp) => control(b, sp, 'b')).join('')}${control(b, C('bgc', 'Background behind this block'), 'b').replace('data-reset', 'data-reset')}<button class="small ghost" data-bgc="1">No background</button><div class="row" style="margin-top:14px"><button class="small" data-pa="dup">${icon('copy', 14)} Duplicate</button><button class="small danger" data-pa="del">${icon('trash', 14)} Delete</button></div>`;
    else if (r) props.innerHTML = `<h3>${icon('templates', 16)} Row</h3><div class="field"><label>Columns</label><div class="mpb-lays small">${Object.entries(LAYOUTS).map(([k, ws]) => `<div class="mpb-lay ${JSON.stringify(ws) === JSON.stringify(r.layout) ? 'on' : ''}" data-setlay="${k}"><div>${ws.map((w) => `<i style="flex:${w}"></i>`).join('')}</div></div>`).join('')}</div></div>
      ${control(r, C('bg', 'Row background'), 'r')}<button class="small ghost" data-bgr="1">No background</button>${control(r, N('py', 'Space above and below', 0, 80), 'r')}${control(r, N('px', 'Space at the sides (0 = edge to edge)', 0, 60), 'r')}${r.cols.length > 1 ? control(r, N('gap', 'Space between columns', 0, 48), 'r') : ''}
      <div class="row" style="margin-top:14px"><button class="small" data-pa="rdup">${icon('copy', 14)} Duplicate</button><button class="small danger" data-pa="rdel">${icon('trash', 14)} Delete row</button></div>`;
    else props.innerHTML = `<h3>${icon('settings', 16)} Email design</h3><p class="hint">Click something in the email to change it. These settings apply to the whole email.</p>${DESIGN.map((sp) => control(doc.settings, sp, 's')).join('')}`;
  }
  const select = (type, id) => { sel = type ? { type, id } : null; mark(); drawProps(); };

  // ----- changing settings
  const target = (scope) => (scope === 's' ? doc.settings : scope === 'r' ? findRow(sel?.id) : findBlock(sel?.id)?.b);
  props.addEventListener('input', (e) => {
    const el = e.target, k = el.dataset.k; if (!k && !el.dataset.li) return;
    const o = target(el.dataset.scope || 'b'); if (!o && !el.dataset.li) return;
    if (el.dataset.li) { const b = findBlock(sel.id)?.b, spec = FORMS[b.type].find((x) => x.t === 'list'); b[spec.k][+el.dataset.i][el.dataset.li] = el.value; return changed(el.tagName === 'SELECT'); }
    let v = el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? Number(el.value) : el.value;
    if (el.dataset.k === 'level') v = +v;
    if (k === 'src') { o.src = String(v).trim(); o.path = ''; }
    else if (k === 'url' && o.type === 'video') { o.url = v; }
    else o[k] = v;
    const outEl = $(`[data-out="${el.dataset.scope}-${k}"]`, props); if (outEl) outEl.textContent = v;
    if (k === 'width' && el.dataset.scope === 's') o.width = Number(v);
    changed(el.type === 'range' || el.type === 'color' ? false : true);
    if (el.type === 'range' || el.type === 'color') draw(), mark();
    if (el.dataset.scope === 'b' && /^(src|url|thumb)$/.test(k) && el.tagName === 'INPUT' && el.type === 'text') { /* keep typing */ }
  });
  props.addEventListener('change', (e) => { if (e.target.type === 'file') return uploadFile(e.target.files[0]); if (e.target.type === 'range' || e.target.type === 'color') snap(); });
  props.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const b = sel?.type === 'block' ? findBlock(sel.id)?.b : null, r = sel?.type === 'row' ? findRow(sel.id) : null;
    if (t.dataset.reset) { const o = target(t.dataset.scope); if (o) { o[t.dataset.reset] = ''; changed(); drawProps(); } return; }
    if (t.dataset.bgc && b) { b.bgc = ''; changed(); drawProps(); return; }
    if (t.dataset.bgr && r) { r.bg = ''; changed(); drawProps(); return; }
    if (t.dataset.liadd && b) { b[t.dataset.liadd].push({ n: b.type === 'social' ? 'Website' : 'Link', u: 'https://' }); changed(); drawProps(); return; }
    if (t.dataset.lirm !== undefined && b) { const spec = FORMS[b.type].find((x) => x.t === 'list'); b[spec.k].splice(+t.dataset.lirm, 1); changed(); drawProps(); return; }
    if (t.dataset.up) return $('#mpb-file', props).click();
    if (t.dataset.noimg && b) { b.src = ''; b.path = ''; changed(); drawProps(); return; }
    if (t.dataset.lib) return openLib();
    if (t.dataset.setlay && r) { setLayout(r, t.dataset.setlay); return; }
    const pa = t.dataset.pa; if (pa) return act(pa);
  });
  props.addEventListener('click', (e) => { const l = e.target.closest('[data-setlay]'); if (l && sel?.type === 'row') setLayout(findRow(sel.id), l.dataset.setlay); });
  function setLayout(r, k) {
    const ws = LAYOUTS[k]; if (!ws) return;
    const cols = ws.map((_, i) => ({ blocks: r.cols[i]?.blocks || [] }));
    for (let i = ws.length; i < r.cols.length; i++) cols[cols.length - 1].blocks.push(...r.cols[i].blocks);       // nothing is lost when there are fewer columns
    r.layout = ws; r.cols = cols; changed(); drawProps();
  }

  // ----- pictures
  async function uploadFile(f) {
    if (!f || !sel || sel.type !== 'block') return;
    if (!api) return toast('Uploads are not available here.', true);
    try {
      const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(f); });
      const im = await api('/images', 'POST', { name: f.name, type: f.type, data });
      const b = findBlock(sel.id)?.b; if (!b) return;
      b.path = im.path; b.src = ''; if (!b.alt) b.alt = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      changed(); drawProps(); toast('Picture added');
    } catch (e) { toast(e.message || 'Could not upload that picture.', true); }
  }
  async function openLib() {
    const box = $('#mpb-lib', props); if (!box) return;
    box.innerHTML = '<p class="hint">Loading…</p>';
    try { lib = await api('/images'); } catch { lib = []; }
    box.innerHTML = lib.length ? `<div class="mpb-libgrid">${lib.map((i) => `<div class="mpb-libi"><img src="${esc(i.path)}" alt="${esc(i.name)}" data-pick="${i.id}" title="${esc(i.name)}"><button class="small ghost" data-del="${i.id}" title="Delete this picture" aria-label="Delete this picture">${icon('x', 14)}</button></div>`).join('')}</div>` : '<p class="hint">No pictures yet. Upload one first.</p>';
    box.onclick = async (e) => {
      const pick = e.target.closest('[data-pick]'), del = e.target.closest('[data-del]');
      if (pick) { const im = lib.find((x) => x.id == pick.dataset.pick), b = findBlock(sel.id)?.b; if (b && im) { b.path = im.path; b.src = ''; changed(); drawProps(); } }
      if (del && confirm('Delete this picture? Emails already sent that use it will stop showing it.')) { await api('/images/' + del.dataset.del, 'DELETE'); openLib(); }
    };
  }

  // ----- doing things to rows and blocks
  const place = (b) => { // where a block added by clicking should go
    const cur = sel?.type === 'block' ? findBlock(sel.id) : null;
    if (cur) { cur.c.blocks.splice(cur.i + 1, 0, b); return; }
    const row = sel?.type === 'row' ? findRow(sel.id) : doc.rows[doc.rows.length - 1];
    if (!row) { doc.rows.push(newRow('1', [b])); return; }
    row.cols[0].blocks.push(b);
  };
  function act(a) {
    if (a === 'del' || a === 'dup') {
      const f = sel?.type === 'block' ? findBlock(sel.id) : null; if (!f) return;
      if (a === 'del') { f.c.blocks.splice(f.i, 1); sel = null; } else { const cp = JSON.parse(JSON.stringify(f.b)); cp.id = uid(); f.c.blocks.splice(f.i + 1, 0, cp); sel = { type: 'block', id: cp.id }; }
    } else if (a === 'rdel' || a === 'rdup') {
      const i = doc.rows.findIndex((r) => r.id === sel?.id); if (i < 0) return;
      if (a === 'rdel') { doc.rows.splice(i, 1); sel = null; } else { const cp = JSON.parse(JSON.stringify(doc.rows[i])); cp.id = uid(); cp.cols.forEach((c) => c.blocks.forEach((b) => { b.id = uid(); })); doc.rows.splice(i + 1, 0, cp); sel = { type: 'row', id: cp.id }; }
    }
    changed(); drawProps(); mark();
  }
  const move = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; };

  canvas.addEventListener('click', async (e) => {
    const a = e.target.closest('a'); if (a) e.preventDefault();
    const ba = e.target.closest('[data-ba]'), ra = e.target.closest('[data-ra]');
    if (ba) { const blk = ba.closest('.mpb-b'), f = findBlock(blk.dataset.b); if (!f) return; sel = { type: 'block', id: f.b.id }; const x = ba.dataset.ba; if (x === 'up') move(f.c.blocks, f.i, -1); else if (x === 'down') move(f.c.blocks, f.i, 1); else return act(x); changed(); drawProps(); mark(); return; }
    if (ra) {
      const row = findRow(ra.closest('[data-r]').dataset.r), i = doc.rows.indexOf(row), x = ra.dataset.ra; sel = { type: 'row', id: row.id };
      if (x === 'up') move(doc.rows, i, -1); else if (x === 'down') move(doc.rows, i, 1); else if (x === 'dup') return act('rdup'); else if (x === 'del') return act('rdel');
      else if (x === 'save') { const name = ask ? await ask({ title: 'Save this section', label: 'Name', value: 'My section', ok: 'Save', max: 40, help: 'It will appear under Sections, ready to drag into any email.' }) : 'My section'; if (name) { setSaved([{ name, row: JSON.parse(JSON.stringify(row)) }, ...saved()]); toast('Saved. Find it under Sections.'); ptab = 'sections'; drawPal(); } return; }
      changed(); drawProps(); mark(); return;
    }
    const ph = e.target.closest('.mpb-imgph'); const blk = e.target.closest('.mpb-b');
    if (blk) {
      if (!(sel?.type === 'block' && sel.id === blk.dataset.b)) select('block', blk.dataset.b);
      if (ph?.dataset.ph === 'image') $('#mpb-file', props)?.click();            // clicking the empty picture opens the file chooser
      return;
    }
    const row = e.target.closest('.mpb-r'); if (row) return select('row', row.dataset.r);
    select(null);
  });
  canvas.addEventListener('focusin', (e) => { const blk = e.target.closest?.('.mpb-b'); if (blk && !(sel?.type === 'block' && sel.id === blk.dataset.b)) select('block', blk.dataset.b); fmtBar(!!e.target.closest?.('[data-f=html]')); });
  canvas.addEventListener('focusout', (e) => { if (!e.relatedTarget?.closest?.('#mpb-fmt')) setTimeout(() => { if (!document.activeElement?.closest?.('[data-f=html]') && !document.activeElement?.closest?.('#mpb-fmt')) fmtBar(false); }, 100); });
  canvas.addEventListener('input', (e) => {
    const el = e.target.closest('[data-f]'); if (!el) return;
    const f = findBlock(el.closest('.mpb-b')?.dataset.b)?.b; if (!f) return;
    const k = el.dataset.f; f[k] = k === 'html' ? cleanHtml(el.innerHTML) : el.textContent.replace(/\s+/g, ' ');
    changed(false);
  });
  canvas.addEventListener('keydown', (e) => {
    const f = e.target.closest?.('[data-f]');
    if (f && (f.dataset.f === 'text' || f.dataset.f === 'label') && e.key === 'Enter') { e.preventDefault(); f.blur(); }
    if (!f && (e.key === 'Delete' || e.key === 'Backspace') && sel?.type === 'block') { e.preventDefault(); act('del'); }
  });
  canvas.addEventListener('paste', (e) => { const f = e.target.closest?.('[data-f]'); if (!f) return; e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text/plain'); document.execCommand('insertText', false, t); });
  canvas.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  canvas.addEventListener('drop', async (e) => { const f = e.dataTransfer?.files?.[0]; if (!f || !/^image\//.test(f.type)) return; e.preventDefault(); const blk = e.target.closest('.mpb-b'); if (blk) { select('block', blk.dataset.b); const b = findBlock(blk.dataset.b)?.b; if (b?.type === 'image') uploadFile(f); } });

  // ----- text formatting bar
  function fmtBar(on) {
    const bar = $('#mpb-fmt');
    if (!on) { bar.innerHTML = '<span class="hint">Click any text to type. Select words to format them.</span>'; return; }
    bar.innerHTML = `<button data-c="bold" title="Bold (Ctrl+B)"><b>B</b></button><button data-c="italic" title="Italic"><i>I</i></button><button data-c="underline" title="Underline"><u>U</u></button><button data-c="insertUnorderedList" title="Bullet list">• List</button><button data-c="insertOrderedList" title="Numbered list">1. List</button><button data-c="link" title="Link">${icon('link', 14)} Link</button><button data-c="unlink" title="Remove link">Unlink</button><input type="color" id="mpb-tc" value="#222222" title="Text colour" style="width:34px;height:28px;padding:1px"><select id="mpb-mg"><option value="">Merge tags…</option><option value="{{first_name|there}}">First name</option><option value="{{last_name}}">Last name</option><option value="{{name}}">Full name</option><option value="{{email}}">Email</option><option value="{{unsubscribe_url}}">Unsubscribe link</option></select>`;
  }
  const bar = $('#mpb-fmt');
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) { e.preventDefault(); const s = getSelection(); savedRange = s.rangeCount ? s.getRangeAt(0).cloneRange() : null; } });
  const restore = () => { if (savedRange) { const s = getSelection(); s.removeAllRanges(); s.addRange(savedRange); } };
  const inputSoon = () => { const f = document.activeElement?.closest?.('[data-f]') || savedRange?.commonAncestorContainer?.parentElement?.closest?.('[data-f]'); f?.dispatchEvent(new Event('input', { bubbles: true })); };
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const c = b.dataset.c;
    if (c === 'link') {
      const hasSel = savedRange && !savedRange.collapsed;
      if (!hasSel) return toast('Select the words you want to turn into a link first.', true);
      bar.insertAdjacentHTML('beforeend', '<span id="mpb-lk" class="row" style="gap:4px"><input id="mpb-lkv" placeholder="https://…" style="width:200px"><button class="small primary" id="mpb-lkok">Add</button></span>'); $('#mpb-lkv').focus();
      $('#mpb-lkok').onclick = () => { const u = url($('#mpb-lkv').value); $('#mpb-lk').remove(); if (!u) return; restore(); document.execCommand('createLink', false, u); inputSoon(); };
      $('#mpb-lkv').onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#mpb-lkok').click(); } };
      return;
    }
    restore(); document.execCommand(c, false, null); inputSoon();
  });
  bar.addEventListener('change', (e) => {
    if (e.target.id === 'mpb-mg') { const v = e.target.value; e.target.value = ''; if (v) { restore(); document.execCommand('insertText', false, v); inputSoon(); } }
    if (e.target.id === 'mpb-tc') { restore(); document.execCommand('foreColor', false, e.target.value); inputSoon(); }
  });
  bar.addEventListener('mousedown', (e) => { if (e.target.id === 'mpb-mg' || e.target.id === 'mpb-tc') { const s = getSelection(); savedRange = s.rangeCount ? s.getRangeAt(0).cloneRange() : savedRange; } });

  // ----- adding things: click or drag
  pal.addEventListener('click', (e) => {
    const t = e.target.closest('button[data-pt]'); if (t) { ptab = t.dataset.pt; return drawPal(); }
    const rm = e.target.closest('[data-rmmine]'); if (rm) { const a = saved(); a.splice(+rm.dataset.rmmine, 1); setSaved(a); return drawPal(); }
    const add = e.target.closest('[data-add]'), lay = e.target.closest('[data-layout]'), sec = e.target.closest('[data-section]'), mine = e.target.closest('[data-mine]');
    if (add) { const b = newBlock(add.dataset.add); place(b); sel = { type: 'block', id: b.id }; }
    else if (lay) { const r = newRow(lay.dataset.layout); doc.rows.push(r); sel = { type: 'row', id: r.id }; }
    else if (sec) { const rs = SECTIONS[+sec.dataset.section][2](); doc.rows.push(...rs); sel = { type: 'row', id: rs[0].id }; }
    else if (mine) { const rs = [fresh(saved()[+mine.dataset.mine].row)]; doc.rows.push(...rs); sel = { type: 'row', id: rs[0].id }; }
    else return;
    changed(); drawProps(); mark();
    const el = $(`[data-${sel.type === 'block' ? 'b' : 'r'}="${sel.id}"]`, canvas); el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  const fresh = (r) => { const cp = JSON.parse(JSON.stringify(r)); cp.id = uid(); cp.cols.forEach((c) => c.blocks.forEach((b) => { b.id = uid(); })); return cp; };

  // ----- drag and drop
  host.addEventListener('dragstart', (e) => {
    const t = e.target;
    if (t.closest?.('[data-add]')) drag = { k: 'newb', type: t.closest('[data-add]').dataset.add };
    else if (t.closest?.('[data-layout]')) drag = { k: 'newr', layout: t.closest('[data-layout]').dataset.layout };
    else if (t.closest?.('[data-section]')) drag = { k: 'sec', i: +t.closest('[data-section]').dataset.section };
    else if (t.closest?.('[data-mine]')) drag = { k: 'mine', i: +t.closest('[data-mine]').dataset.mine };
    else if (t.closest?.('[data-dragb]')) { const el = t.closest('.mpb-b'); drag = { k: 'moveb', id: el.dataset.b }; try { e.dataTransfer.setDragImage(el, 10, 10); } catch {} }
    else if (t.closest?.('[data-dragr]')) { const el = t.closest('.mpb-r'); drag = { k: 'mover', id: el.dataset.r }; try { e.dataTransfer.setDragImage(el, 10, 10); } catch {} }
    else return;
    e.dataTransfer.setData('text/plain', 'mailpilot'); e.dataTransfer.effectAllowed = 'copyMove';
    canvas.classList.add('dragging');
  });
  const isBlockDrag = () => drag && ['newb', 'moveb'].includes(drag.k);
  function hit(e) { // where would a drop land?
    const sr = $('.mpb-stage', host).getBoundingClientRect();
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const rel = (r) => ({ left: r.left - sr.left, top: r.top - sr.top, width: r.width, height: r.height });
    if (!el || !canvas.contains(el)) { return doc.rows.length ? null : { at: 'end', rect: rel(canvas.getBoundingClientRect()) }; }
    const row = el.closest('.mpb-r');
    if (isBlockDrag()) {
      const blk = el.closest('.mpb-b');
      if (blk && drag.k === 'moveb' && blk.dataset.b === drag.id) return null;   // let go on itself: it stays where it is
      if (blk) { const r = blk.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2; return { at: 'block', id: blk.dataset.b, after, rect: rel({ left: r.left, width: r.width, top: after ? r.bottom - 1 : r.top - 1, height: 3 }) }; }
      let col = el.closest('.mpb-col');
      if (!col && row) { const cols = $$('.mpb-col', row); col = cols.find((c) => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; }) || cols[0]; }
      if (col) { const r = col.getBoundingClientRect(); return { at: 'col', col: col.dataset.col, rect: rel({ left: r.left, width: r.width, top: r.bottom - 3, height: 3 }) }; }
      return { at: 'end', rect: rel({ left: sr.left + 12, width: sr.width - 24, top: canvas.getBoundingClientRect().bottom - 3, height: 3 }) };
    }
    if (row) { const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2; if (drag.k === 'mover' && row.dataset.r === drag.id) return null; return { at: 'row', id: row.dataset.r, after, rect: rel({ left: r.left, width: r.width, top: after ? r.bottom - 1 : r.top - 1, height: 3 }) }; }
    const cb = canvas.getBoundingClientRect(); return { at: 'end', rect: rel({ left: cb.left + 12, width: cb.width - 24, top: cb.bottom - 3, height: 3 }) };
  }
  host.addEventListener('dragover', (e) => {
    if (!drag || !$('.mpb-stage', host).contains(e.target)) return;
    e.preventDefault(); e.dataTransfer.dropEffect = drag.k.startsWith('move') ? 'move' : 'copy';
    const h = hit(e); drag.h = h;
    if (!h) { line.hidden = true; return; }
    Object.assign(line.style, { left: h.rect.left + 'px', top: h.rect.top + 'px', width: h.rect.width + 'px', height: Math.max(3, h.rect.height) + 'px' }); line.hidden = false;
  });
  host.addEventListener('drop', (e) => {
    if (!drag) return;
    const h = drag.h; e.preventDefault(); const d = drag; end();
    if (!h) return;
    let created = null;
    const insertRows = (rs) => { // before/after a row, or at the end
      let i = doc.rows.length;
      if (h.at === 'row') i = doc.rows.findIndex((r) => r.id === h.id) + (h.after ? 1 : 0);
      else if (h.at === 'block') { const f = findBlock(h.id); i = doc.rows.indexOf(f.r) + 1; }
      else if (h.at === 'col') i = doc.rows.indexOf(findRow(h.col.split(':')[0])) + 1;
      doc.rows.splice(i, 0, ...rs);
    };
    if (d.k === 'newr') { const r = newRow(d.layout); insertRows([r]); created = { type: 'row', id: r.id }; }
    else if (d.k === 'sec') { const rs = SECTIONS[d.i][2](); insertRows(rs); created = { type: 'row', id: rs[0].id }; }
    else if (d.k === 'mine') { const r = fresh(saved()[d.i].row); insertRows([r]); created = { type: 'row', id: r.id }; }
    else if (d.k === 'mover') { const i = doc.rows.findIndex((r) => r.id === d.id), [row] = doc.rows.splice(i, 1); let j = doc.rows.length; if (h.at === 'row') j = doc.rows.findIndex((r) => r.id === h.id) + (h.after ? 1 : 0); doc.rows.splice(j, 0, row); created = { type: 'row', id: row.id }; }
    else { // a block: new from the palette, or moved
      let b;
      if (d.k === 'newb') b = newBlock(d.type); else { const f = findBlock(d.id); if (!f) return; b = f.b; f.c.blocks.splice(f.i, 1); }
      if (h.at === 'block') { const f = findBlock(h.id); f.c.blocks.splice(f.i + (h.after ? 1 : 0), 0, b); }
      else if (h.at === 'col') { const [rid, ci] = h.col.split(':'); findRow(rid).cols[+ci].blocks.push(b); }
      else doc.rows.push(newRow('1', [b]));
      created = { type: 'block', id: b.id };
    }
    sel = created; changed(); drawProps(); mark();
  });
  const end = () => { drag = null; line.hidden = true; canvas.classList.remove('dragging'); };
  host.addEventListener('dragend', end);
  host.addEventListener('dragleave', (e) => { if (!host.contains(e.relatedTarget)) line.hidden = true; });

  // ----- top bar and keys
  $('#mpb-undo').onclick = () => go(hi - 1); $('#mpb-redo').onclick = () => go(hi + 1);
  $('#mpb-dev').onclick = (e) => { const d = e.target.closest('[data-d]')?.dataset.d; if (d) { device = d; $$('#mpb-dev button').forEach((b) => b.classList.toggle('on', b.dataset.d === d)); draw(); mark(); } };
  $$('#mpb-dev button').forEach((b) => b.classList.toggle('on', b.dataset.d === device));
  host.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('[contenteditable],input,textarea,select');
    if ((e.ctrlKey || e.metaKey) && !typing) {
      if (e.key.toLowerCase() === 'z') { e.preventDefault(); go(e.shiftKey ? hi + 1 : hi - 1); }
      else if (e.key.toLowerCase() === 'y') { e.preventDefault(); go(hi + 1); }
      else if (e.key.toLowerCase() === 'd' && sel?.type === 'block') { e.preventDefault(); act('dup'); }
    }
    if (e.key === 'Escape' && sel) { select(null); }
  });

  draw(); drawPal(); drawProps(); snap(); buttons(); out();
}
