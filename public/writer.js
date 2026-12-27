// The plain-text / minimalist email writer.
//   - one calm page to type on, no toolbars, no template (focus mode hides everything else)
//   - Markdown-style shortcuts: **bold**, _italic_, # heading, - list, > quote, [link](https://…)
//   - type @ to drop in a name or detail as a personalisation tag
//   - send it as true plain text, or with light formatting (bold, links, lists) and still no template
// What you write is kept as the "source". The plain-text and the light-formatting versions are made from it.
import { icon } from './icons.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- keeping the source with the email
export const MARK = /^\s*<!--mpm:([A-Za-z0-9+/=]*)-->\s*/;
const enc = (s) => btoa(unescape(encodeURIComponent(s)));
export const readSource = (html) => { const m = MARK.exec(html || ''); if (!m) return null; try { return decodeURIComponent(escape(atob(m[1]))); } catch { return null; } };
export const stripMarker = (html) => String(html || '').replace(MARK, '');
export const isWriterHtml = (html) => MARK.test(html || '');
/** The pieces to store for a piece of writing. `rich` adds the light-formatting HTML version. */
export const compose = (source, rich) => ({ html: `<!--mpm:${enc(source)}-->` + (rich ? '\n' + mdToHtml(source) : ''), text: toPlain(source), mode: rich ? 'html' : 'text' });

// ---------------------------------------------------------------- Markdown to plain text
export function toPlain(src) {
  let t = String(src || '').replace(/\r\n?/g, '\n');
  t = t.replace(/^#{1,6}[ \t]+(.+?)[ \t]*#*$/gm, '$1');                                        // # Heading
  t = t.replace(/^(-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '----------');
  t = t.replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g, (m, a, u) => (a ? `${a}: ${u}` : u));            // pictures
  t = t.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, a, u) => (a.trim() === u ? u : `${a} (${u})`)); // [text](url)
  t = t.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, (m, a, b) => a || b);                      // bold
  t = t.replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s.,;:!?)]|$)/gm, '$1$2');                 // italic
  t = t.replace(/(^|[\s(])_([^_\s][^_\n]*?)_(?=[\s.,;:!?)]|$)/gm, '$1$2');
  t = t.replace(/`([^`\n]+)`/g, '$1');
  t = t.replace(/^[ \t]*[*•][ \t]+/gm, '- ');                                                  // bullets all look alike
  t = t.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

// ---------------------------------------------------------------- Markdown to a small, template-free piece of HTML
const safeUrl = (u) => (/^(https?:\/\/|mailto:|tel:|\{\{)/i.test(u) ? u : '#');
function inline(text) {
  const keep = [];
  let s = esc(text);
  s = s.replace(/`([^`\n]+)`/g, (m, a) => { keep.push(`<code style="background:#f3f4f6;padding:1px 5px;border-radius:3px;font-size:.92em;">${a}</code>`); return `\u0001${keep.length - 1}\u0001`; });
  s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (m, a, u) => { keep.push(`<a href="${safeUrl(u.replace(/&amp;/g, '&')).replace(/&/g, '&amp;')}" style="color:#2563eb;">${a}</a>`); return `\u0001${keep.length - 1}\u0001`; });
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<.,;:!?)])/g, (m, pre, u) => { keep.push(`<a href="${u}" style="color:#2563eb;">${u}</a>`); return `${pre}\u0001${keep.length - 1}\u0001`; });
  s = s.replace(/\*\*([^*\n]+)\*\*|__([^_\n]+)__/g, (m, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>').replace(/(^|[\s(])_([^_\s][^_\n]*?)_(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>');
  return s.replace(/\u0001(\d+)\u0001/g, (m, i) => keep[+i]);
}
export function mdToHtml(src, { footer = true } = {}) {
  const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
  const out = []; let i = 0;
  const startsBlock = (l) => /^#{1,3}\s/.test(l) || /^\s*([-*•])\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l) || /^>\s?/.test(l) || /^(-{3,}|\*{3,}|_{3,})\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,3})\s+(.*?)\s*#*$/.exec(l))) { const n = m[1].length, px = [24, 20, 17][n - 1]; out.push(`<h${n + 1} style="margin:0 0 .6em;font-size:${px}px;line-height:1.3;">${inline(m[2])}</h${n + 1}>`); i++; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { out.push('<hr style="border:0;border-top:1px solid #ddd;margin:1.4em 0;">'); i++; continue; }
    if (/^>\s?/.test(l)) { const q = []; while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, '')); out.push(`<blockquote style="margin:0 0 1em;padding:0 0 0 14px;border-left:3px solid #ddd;color:#555;">${q.map(inline).join('<br>')}</blockquote>`); continue; }
    if (/^\s*([-*•])\s+/.test(l)) { const it = []; while (i < lines.length && /^\s*([-*•])\s+/.test(lines[i])) it.push(lines[i++].replace(/^\s*([-*•])\s+/, '')); out.push(`<ul style="margin:0 0 1em;padding-left:1.3em;">${it.map((x) => `<li style="margin:0 0 .3em;">${inline(x)}</li>`).join('')}</ul>`); continue; }
    if (/^\s*\d+[.)]\s+/.test(l)) { const it = []; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) it.push(lines[i++].replace(/^\s*\d+[.)]\s+/, '')); out.push(`<ol style="margin:0 0 1em;padding-left:1.4em;">${it.map((x) => `<li style="margin:0 0 .3em;">${inline(x)}</li>`).join('')}</ol>`); continue; }
    const p = []; while (i < lines.length && lines[i].trim() && !(p.length && startsBlock(lines[i]))) p.push(lines[i++]);
    out.push(`<p style="margin:0 0 1em;">${p.map(inline).join('<br>')}</p>`);
  }
  const unsub = footer && !/\{\{\s*unsubscribe_url/.test(src || '') ? '<p style="margin:2em 0 0;font-size:13px;color:#777;">If you would rather not get these, <a href="{{unsubscribe_url}}" style="color:#777;">unsubscribe</a>.</p>' : '';
  return `<div style="max-width:600px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6;color:#111;">${out.join('\n')}${unsub}</div>`;
}

// ---------------------------------------------------------------- where the caret is, so the @ menu can sit next to it
function caretXY(ta, pos) {
  const cs = getComputedStyle(ta), d = document.createElement('div');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textTransform', 'wordSpacing', 'textIndent', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'boxSizing', 'tabSize']) d.style[p] = cs[p];
  Object.assign(d.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', wordWrap: 'break-word', overflow: 'hidden', width: ta.clientWidth + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth) + 'px', top: '0', left: '-9999px' });
  d.textContent = ta.value.slice(0, pos); const sp = document.createElement('span'); sp.textContent = '​'; d.append(sp);
  document.body.append(d);
  const r = { x: sp.offsetLeft, y: sp.offsetTop, h: parseFloat(cs.lineHeight) || 24 };
  d.remove(); return r;
}

// ---------------------------------------------------------------- what @ can insert
const PEOPLE = [
  ['First name', 'first_name', 'there', 'The first name, or “there” if we do not have it'],
  ['Last name', 'last_name', '', 'The last name'],
  ['Full name', 'name', 'there', 'First and last name'],
  ['Email address', 'email', '', 'Their email address'],
];
const niceKey = (k) => k.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

// ---------------------------------------------------------------- the writer
export function createWriter(host, o = {}) {
  const { onChange = () => {}, onRich = () => {}, onFocusMode = () => {}, toast = () => {}, ask, fields } = o;
  let rich = !!o.rich, zen = false, menuOpen = false, sel = 0, items = [], from = 0, custom = [];
  host.innerHTML = `<div class="wr">
    <div class="wr-top">
      <div class="seg" id="wr-del" role="group" aria-label="How it is sent"><button data-r="0" title="Sent as simple text. Bold and links become plain words.">Plain text only</button><button data-r="1" title="Looks like a note typed in an email app: bold, links and lists work.">With light formatting</button></div>
      <button class="small" id="wr-at" title="Insert a name or detail. You can also type @ while writing.">${icon('user', 14)} Personalise</button>
      <button class="small" id="wr-sig" title="Add your signature"></button>
      <button class="small ghost" id="wr-help" aria-expanded="false">${icon('help', 14)} Shortcuts</button>
      <span class="grow"></span>
      <button class="small" id="wr-zen" title="Hide everything except the page (Esc to leave)">${icon('eye', 14)} Focus mode</button></div>
    <p class="hint wr-mode" id="wr-mode"></p>
    <div class="wr-help" id="wr-helpbox" hidden><div><code>**bold**</code> <b>bold</b></div><div><code>_italic_</code> <i>italic</i></div><div><code># Heading</code> a title</div><div><code>- item</code> a list</div><div><code>1. item</code> a numbered list</div><div><code>&gt; quote</code> a quote</div><div><code>[words](https://…)</code> a link</div><div><code>---</code> a line</div><div><code>@</code> a name or detail</div><div><kbd>Ctrl</kbd>+<kbd>B</kbd> bold · <kbd>Ctrl</kbd>+<kbd>I</kbd> italic · <kbd>Ctrl</kbd>+<kbd>K</kbd> link</div></div>
    <div class="wr-paper"><textarea id="wr-ta" spellcheck="true" aria-label="Write your email" placeholder="Start writing…&#10;&#10;Type @ to add their name. Press Ctrl+B for bold, or write **like this**."></textarea><div class="wr-menu" id="wr-menu" role="listbox" hidden></div></div>
    <div class="wr-foot"><span id="wr-count"></span></div></div>`;
  const $ = (q) => host.querySelector(q), ta = $('#wr-ta'), menu = $('#wr-menu');

  // ----- sending style
  const paintMode = () => {
    host.querySelectorAll('#wr-del button').forEach((b) => b.classList.toggle('on', (b.dataset.r === '1') === rich));
    $('#wr-mode').textContent = rich ? 'Looks like a note from a person: bold, links and lists work. No logo, no template.' : 'Sent as simple text, like a message typed in an email app. Bold and links turn into plain words.';
  };
  $('#wr-del').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; rich = b.dataset.r === '1'; paintMode(); onRich(rich); };

  // ----- counts
  const count = () => {
    const w = (ta.value.trim().match(/\S+/g) || []).length;
    $('#wr-count').textContent = w ? `${w} word${w === 1 ? '' : 's'} · about ${Math.max(1, Math.round(w / 200))} min to read` : 'Nothing yet';
  };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight + 6, 320) + 'px'; };
  const changed = () => { count(); if (!zen) grow(); onChange(ta.value); };

  // ----- the @ menu
  const all = () => [...PEOPLE.map(([label, key, fb, hint]) => ({ label, key, fb, hint })), ...custom.map((k) => ({ label: niceKey(k), key: k, fb: '', hint: 'A detail you imported for each person' })), { label: 'Unsubscribe link', key: 'unsubscribe_url', fb: null, hint: 'A link so they can opt out' }];
  const tagOf = (it) => (it.fb === null ? `{{${it.key}}}` : `{{${it.key}${it.fb ? '|' + it.fb : ''}}}`);
  const close = () => { menuOpen = false; menu.hidden = true; };
  function open(query) {
    const q = query.toLowerCase();
    items = all().filter((it) => !q || it.label.toLowerCase().includes(q) || it.key.includes(q));
    if (!items.length) return close();
    sel = Math.min(sel, items.length - 1); menuOpen = true;
    menu.innerHTML = `<div class="wr-mh">Insert a detail about the person</div>` + items.map((it, i) => `<div class="wr-mi ${i === sel ? 'on' : ''}" role="option" data-i="${i}"><b>${esc(it.label)}</b><small>${esc(it.hint)}</small><code>${esc(tagOf(it))}</code></div>`).join('');
    menu.hidden = false;
    const p = caretXY(ta, ta.selectionStart);
    menu.style.left = Math.max(0, Math.min(p.x + ta.offsetLeft, host.clientWidth - 330)) + 'px';
    menu.style.top = (p.y + ta.offsetTop - ta.scrollTop + p.h + 4) + 'px';
    menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function choose(i) {
    const it = items[i]; if (!it) return;
    const caret = ta.selectionStart, tag = tagOf(it);
    ta.setRangeText(tag, from, caret, 'end'); close();
    if (it.fb) { const s = from + tag.indexOf('|') + 1; ta.setSelectionRange(s, s + it.fb.length); }  // type to change the fallback word
    ta.focus(); changed();
  }
  const detect = () => {
    const before = ta.value.slice(0, ta.selectionStart), m = /(^|[\s(])@([\w ]{0,20})$/.exec(before);
    if (!m || /^\s/.test(m[2]) || (m[2].includes(' ') && !all().some((it) => it.label.toLowerCase().startsWith(m[2].toLowerCase())))) return close();
    from = ta.selectionStart - m[2].length - 1; if (!menuOpen) sel = 0; open(m[2]);
  };
  menu.addEventListener('mousedown', (e) => { const r = e.target.closest('[data-i]'); if (r) { e.preventDefault(); choose(+r.dataset.i); } });
  $('#wr-at').onclick = () => { ta.focus(); const a = ta.selectionStart; ta.setRangeText((a && !/\s$/.test(ta.value.slice(0, a)) ? ' ' : '') + '@', a, ta.selectionEnd, 'end'); detect(); changed(); };

  // ----- typing helpers
  const wrap = (a, b, ph) => {
    const s = ta.selectionStart, e = ta.selectionEnd, t = ta.value.slice(s, e) || ph;
    ta.setRangeText(a + t + b, s, e, 'end'); ta.setSelectionRange(s + a.length, s + a.length + t.length); changed();
  };
  const link = () => {
    const s = ta.selectionStart, e = ta.selectionEnd, t = ta.value.slice(s, e), label = t || 'link text';
    ta.setRangeText(`[${label}](https://)`, s, e, 'end');
    const u = s + label.length + 3; ta.setSelectionRange(u, u + 8); changed();
  };
  ta.addEventListener('keydown', (e) => {
    if (menuOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; return open(ta.value.slice(from + 1, ta.selectionStart)); }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); return choose(sel); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === 'b') { e.preventDefault(); return wrap('**', '**', 'bold text'); }
      if (k === 'i') { e.preventDefault(); return wrap('_', '_', 'italic text'); }
      if (k === 'k') { e.preventDefault(); return link(); }
    }
    if (e.key === 'Enter' && !e.shiftKey && ta.selectionStart === ta.selectionEnd) {   // keep a list going, or end it on an empty item
      const a = ta.selectionStart, ls = ta.value.lastIndexOf('\n', a - 1) + 1, line = ta.value.slice(ls, a);
      const m = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (m) {
        e.preventDefault();
        if (!m[3].trim()) { ta.setRangeText('', ls, a, 'end'); } else {
          const n = /^\d/.test(m[2]) ? parseInt(m[2], 10) + 1 + m[2].slice(-1) : m[2];
          ta.setRangeText('\n' + m[1] + n + ' ', a, a, 'end');
        }
        changed();
      }
    }
  });
  ta.addEventListener('input', () => { changed(); detect(); });
  ta.addEventListener('click', () => detect());
  ta.addEventListener('blur', () => setTimeout(close, 120));
  ta.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) detect(); });

  // ----- signature
  const SIG = 'mp.signature';
  const getSig = () => { try { return localStorage.getItem(SIG) || ''; } catch { return ''; } };
  const paintSig = () => { $('#wr-sig').innerHTML = icon('plus', 14) + (getSig() ? ' Signature' : ' Add a signature'); };
  $('#wr-sig').onclick = async (e) => {
    let sig = getSig();
    if (!sig || e.shiftKey) {
      const v = ask ? await ask({ title: 'Your signature', label: 'How you sign off', value: sig.replace(/\n/g, ' / '), ok: 'Save signature', max: 200, help: 'Use “ / ” where a new line should start, e.g. <b>Jane Cole / Acme Inc / acme.com</b>. Shift-click the button later to change it.' }) : null;
      if (v == null) return; sig = v.split(/\s+\/\s+/).join('\n'); try { localStorage.setItem(SIG, sig); } catch {}
      paintSig();
    }
    const a = ta.value.length; ta.focus(); ta.setRangeText((ta.value && !ta.value.endsWith('\n\n') ? (ta.value.endsWith('\n') ? '\n' : '\n\n') : '') + sig, a, a, 'end'); changed();
  };

  // ----- shortcuts help and focus mode
  $('#wr-help').onclick = (e) => { const b = $('#wr-helpbox'); b.hidden = !b.hidden; e.currentTarget.setAttribute('aria-expanded', String(!b.hidden)); };
  const setZen = (on) => { zen = on; $('#wr-zen').innerHTML = icon(on ? 'x' : 'eye', 14) + (on ? ' Leave focus mode' : ' Focus mode'); onFocusMode(on); if (on) { ta.style.height = ''; ta.focus(); } else grow(); };
  $('#wr-zen').onclick = () => setZen(!zen);
  host.addEventListener('keydown', (e) => { if (e.key === 'Escape' && zen && !menuOpen) { e.preventDefault(); setZen(false); } });

  // ----- details your contacts actually have (company, city, …)
  Promise.resolve(fields?.()).then((k) => { custom = (k || []).filter((x) => x && !PEOPLE.some((p) => p[1] === x)).slice(0, 20); }).catch(() => {});

  paintMode(); paintSig(); ta.value = o.source || ''; count(); setTimeout(grow, 0);
  return {
    set(source, r) { if (r !== undefined && r !== rich) { rich = !!r; paintMode(); } if (ta.value !== source) { ta.value = source; count(); grow(); } },
    focus: () => ta.focus(), refresh: grow, get: () => ta.value, isZen: () => zen, leaveZen: () => zen && setZen(false),
  };
}
