// Drag-and-drop visual email builder. Produces email-safe inline-styled HTML.
// The block data is stored in a leading HTML comment (<!--mpb:...-->) so the email can be reopened in the builder.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const MARK = /^\s*<!--mpb:([A-Za-z0-9+/=]+)-->/;

const LABELS = { heading: ['🔠', 'Heading'], text: ['📝', 'Text'], image: ['🖼', 'Image'], button: ['🔘', 'Button'], columns: ['▥', '2 columns'], divider: ['➖', 'Divider'], spacer: ['↕', 'Space'] };
const DEFAULTS = {
  heading: { text: 'Your heading', size: 26, align: 'left', color: '#111827' },
  text: { text: 'Write your message here. Use {{first_name|there}} to personalise it.', align: 'left' },
  image: { src: '', alt: '', link: '', width: 100 },
  button: { label: 'Click me', url: 'https://example.com', color: '#2563eb', align: 'center' },
  columns: { left: 'Left column text', right: 'Right column text' },
  divider: {},
  spacer: { h: 24 },
};
export const newDoc = () => ({
  settings: { bg: '#f3f4f6', card: '#ffffff', accent: '#2563eb', font: 'Arial, Helvetica, sans-serif' },
  blocks: [{ id: uid(), type: 'heading', ...DEFAULTS.heading, text: 'Hello {{first_name|there}}!' }, { id: uid(), type: 'text', ...DEFAULTS.text }, { id: uid(), type: 'button', ...DEFAULTS.button }],
});

export function parseDoc(html) {
  const m = MARK.exec(html || '');
  if (!m) return null;
  try { return JSON.parse(decodeURIComponent(escape(atob(m[1])))); } catch { return null; }
}
export const hasDoc = (html) => !!parseDoc(html);

const para = (t) => esc(t).split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px;">${p.replace(/\n/g, '<br>')}</p>`).join('');

function blockHtml(b, s) {
  switch (b.type) {
    case 'heading': return `<h2 style="margin:0;font-size:${+b.size || 26}px;line-height:1.25;color:${esc(b.color)};text-align:${b.align};">${esc(b.text)}</h2>`;
    case 'text': return `<div style="text-align:${b.align};font-size:16px;">${para(b.text)}</div>`;
    case 'image': {
      if (!b.src) return `<div style="background:#e5e7eb;color:#6b7280;text-align:center;padding:50px 10px;border-radius:6px;">Image goes here — paste an image web address</div>`;
      const img = `<img src="${esc(b.src)}" alt="${esc(b.alt)}" style="display:block;margin:0 auto;width:${+b.width || 100}%;max-width:100%;height:auto;border:0;border-radius:6px;">`;
      return b.link ? `<a href="${esc(b.link)}">${img}</a>` : img;
    }
    case 'button': return `<p style="text-align:${b.align};margin:6px 0;"><a href="${esc(b.url)}" style="background:${esc(b.color)};color:#ffffff;text-decoration:none;padding:13px 28px;border-radius:6px;font-weight:bold;display:inline-block;">${esc(b.label)}</a></p>`;
    case 'columns': return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr><td valign="top" width="50%" style="padding-right:10px;">${para(b.left)}</td><td valign="top" width="50%" style="padding-left:10px;">${para(b.right)}</td></tr></table>`;
    case 'divider': return `<hr style="border:0;border-top:1px solid #e5e7eb;margin:8px 0;">`;
    case 'spacer': return `<div style="height:${+b.h || 24}px;line-height:${+b.h || 24}px;">&nbsp;</div>`;
    default: return '';
  }
}

export function docToHtml(doc) {
  const s = doc.settings;
  const json = btoa(unescape(encodeURIComponent(JSON.stringify(doc))));
  return `<!--mpb:${json}-->
<div style="background:${esc(s.bg)};padding:24px 12px;">
<div style="max-width:600px;margin:0 auto;background:${esc(s.card)};border-radius:8px;font-family:${esc(s.font)};color:#222;line-height:1.6;">
${doc.blocks.map((b) => `<div style="padding:12px 28px;">${blockHtml(b, s)}</div>`).join('\n')}
</div></div>`;
}

const field = (label, input) => `<div class="field" style="margin-bottom:8px"><label>${label}</label>${input}</div>`;
const alignSel = (v) => `<select data-p="align">${['left', 'center', 'right'].map((a) => `<option ${a === v ? 'selected' : ''}>${a}</option>`).join('')}</select>`;

function form(b) {
  switch (b.type) {
    case 'heading': return field('Text', `<input data-p="text" value="${esc(b.text)}">`) + `<div class="two">${field('Size (px)', `<input data-p="size" type="number" min="14" max="60" value="${b.size}">`)}${field('Align', alignSel(b.align))}</div>` + field('Colour', `<input data-p="color" type="color" value="${esc(b.color)}" style="height:36px;padding:2px">`);
    case 'text': return field('Text <span class="hint">(blank line = new paragraph)</span>', `<textarea data-p="text" rows="5">${esc(b.text)}</textarea>`) + field('Align', alignSel(b.align));
    case 'image': return field('Image web address (https://…)', `<input data-p="src" value="${esc(b.src)}" placeholder="https://example.com/photo.jpg">`) + `<div class="two">${field('Description (alt text)', `<input data-p="alt" value="${esc(b.alt)}">`)}${field('Width %', `<input data-p="width" type="number" min="10" max="100" value="${b.width}">`)}</div>` + field('Link when clicked (optional)', `<input data-p="link" value="${esc(b.link)}">`) + '<div class="hint">Images must already be online. Upload to your website or an image host, then paste the address.</div>';
    case 'button': return `<div class="two">${field('Label', `<input data-p="label" value="${esc(b.label)}">`)}${field('Link', `<input data-p="url" value="${esc(b.url)}">`)}</div><div class="two">${field('Colour', `<input data-p="color" type="color" value="${esc(b.color)}" style="height:36px;padding:2px">`)}${field('Align', alignSel(b.align))}</div>`;
    case 'columns': return `<div class="two">${field('Left', `<textarea data-p="left" rows="4">${esc(b.left)}</textarea>`)}${field('Right', `<textarea data-p="right" rows="4">${esc(b.right)}</textarea>`)}</div>`;
    case 'spacer': return field('Height (px)', `<input data-p="h" type="number" min="4" max="120" value="${b.h}">`);
    default: return '<div class="hint">Nothing to set for this block.</div>';
  }
}
const summary = (b) => ({ heading: b.text, text: b.text, image: b.src || 'No image yet', button: b.label, columns: (b.left || '').slice(0, 40), divider: 'Line', spacer: (b.h || 24) + 'px space' }[b.type] || '');

export function createBuilder(host, doc, onChange) {
  let open = doc.blocks[0]?.id;
  const emit = () => onChange(docToHtml(doc));

  function draw() {
    host.innerHTML = `<div style="padding:10px">
      <div class="hint" style="margin-bottom:6px">Click or drag a block to add it, drag cards to reorder.</div>
      <div class="chips" id="pal">${Object.entries(LABELS).map(([t, [ic, l]]) => `<span class="chip" draggable="true" data-add="${t}">${ic} ${l}</span>`).join('')}</div>
      <details style="margin:10px 0"><summary><b>Colours & font</b></summary><div class="two" style="margin-top:8px">
        ${field('Page background', `<input data-s="bg" type="color" value="${esc(doc.settings.bg)}" style="height:36px;padding:2px">`)}${field('Email background', `<input data-s="card" type="color" value="${esc(doc.settings.card)}" style="height:36px;padding:2px">`)}
        ${field('Font', `<select data-s="font">${[['Arial, Helvetica, sans-serif', 'Arial'], ['Georgia, serif', 'Georgia'], ['Verdana, sans-serif', 'Verdana'], ['"Trebuchet MS", sans-serif', 'Trebuchet'], ['"Courier New", monospace', 'Courier']].map(([v, l]) => `<option value="${esc(v)}" ${v === doc.settings.font ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}</div></details>
      <div id="blocks">${doc.blocks.map((b, i) => `
        <div class="card" style="padding:10px;margin-bottom:8px" draggable="true" data-i="${i}">
          <div class="row between" style="cursor:grab"><span class="row" style="gap:8px;min-width:0"><span title="Drag to move">⠿</span><b>${LABELS[b.type][0]} ${LABELS[b.type][1]}</b><span class="hint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:220px">${esc(summary(b))}</span></span>
            <span class="row" style="gap:4px"><button class="small ghost" data-act="up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="small ghost" data-act="down" ${i === doc.blocks.length - 1 ? 'disabled' : ''}>↓</button><button class="small ghost" data-act="dup">⧉</button><button class="small ghost danger" data-act="del">✕</button><button class="small ghost" data-act="open">${open === b.id ? '▲' : '▼'}</button></span></div>
          ${open === b.id ? `<div style="margin-top:10px" data-form>${form(b)}</div>` : ''}
        </div>`).join('') || '<div class="empty">Empty. Add a block above.</div>'}<div id="end" style="height:24px"></div></div></div>`;
  }

  const add = (type, at = doc.blocks.length) => { const b = { id: uid(), type, ...DEFAULTS[type] }; doc.blocks.splice(at, 0, b); open = b.id; draw(); emit(); };

  host.addEventListener('click', (e) => {
    const t = e.target.closest('[data-add]'); if (t) return add(t.dataset.add);
    const a = e.target.closest('[data-act]'); if (!a) return;
    const i = +a.closest('[data-i]').dataset.i, b = doc.blocks[i];
    if (a.dataset.act === 'open') open = open === b.id ? null : b.id;
    if (a.dataset.act === 'del') doc.blocks.splice(i, 1);
    if (a.dataset.act === 'dup') doc.blocks.splice(i + 1, 0, { ...b, id: uid() });
    if (a.dataset.act === 'up') [doc.blocks[i - 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i - 1]];
    if (a.dataset.act === 'down') [doc.blocks[i + 1], doc.blocks[i]] = [doc.blocks[i], doc.blocks[i + 1]];
    draw(); emit();
  });
  host.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.s) { doc.settings[el.dataset.s] = el.value; emit(); return; }
    if (!el.dataset.p) return;
    const i = +el.closest('[data-i]').dataset.i;
    doc.blocks[i][el.dataset.p] = el.type === 'number' ? Number(el.value) : el.value;
    const sm = el.closest('[data-i]').querySelector('.hint'); if (sm) sm.textContent = summary(doc.blocks[i]);
    emit();
  });

  // drag & drop
  let drag = null;
  host.addEventListener('dragstart', (e) => {
    const p = e.target.closest?.('[data-add]'), c = e.target.closest?.('[data-i]');
    if (e.target.matches?.('input,textarea,select')) { e.preventDefault(); return; }
    drag = p ? { add: p.dataset.add } : c ? { from: +c.dataset.i } : null;
    if (drag) e.dataTransfer.setData('text/plain', 'mp');
    e.dataTransfer.effectAllowed = 'move';
  });
  host.addEventListener('dragover', (e) => { if (drag) e.preventDefault(); });
  host.addEventListener('drop', (e) => {
    if (!drag) return; e.preventDefault();
    const card = e.target.closest('[data-i]');
    let at = doc.blocks.length;
    if (card) { const r = card.getBoundingClientRect(); at = +card.dataset.i + (e.clientY > r.top + r.height / 2 ? 1 : 0); }
    if (drag.add) add(drag.add, at);
    else {
      const [b] = doc.blocks.splice(drag.from, 1);
      doc.blocks.splice(at > drag.from ? at - 1 : at, 0, b);
      draw(); emit();
    }
    drag = null;
  });
  host.addEventListener('dragend', () => { drag = null; });

  draw(); emit();
}
