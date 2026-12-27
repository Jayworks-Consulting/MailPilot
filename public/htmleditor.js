// The HTML email editor: a proper code editor (colours, line numbers, auto-closing tags, tag suggestions, find, folding)
// plus the tools people need when they write or paste their own email HTML:
// upload a .html file, tidy the code, move <style> rules into the tags ("inline CSS"), wrap a fragment in a ready email
// template, insert tested snippets, and a checker that points at the things email programs break on.
import { createMenu, readText } from './ui.js';
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- loading the editor library on first use
let loading;
export function loadCM() {
  if (window.CodeMirror) return Promise.resolve(window.CodeMirror);
  return (loading ||= new Promise((resolve, reject) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/vendor/codemirror.css'; document.head.append(l);
    const s = document.createElement('script'); s.src = '/vendor/codemirror.js';
    s.onload = () => resolve(window.CodeMirror); s.onerror = () => { loading = null; reject(new Error('The code editor could not be loaded.')); };
    document.head.append(s);
  }));
}

// ---------------------------------------------------------------- a clean starting point
export const BOILERPLATE = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Your email</title>
  <style>
    /* Phones: let the two-column parts stack */
    @media only screen and (max-width: 640px) {
      .col { display: block !important; width: 100% !important; max-width: 100% !important; }
    }
  </style>
</head>
<body style="margin:0; padding:0; background:#f3f4f6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f4f6;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%; max-width:600px; background:#ffffff; border-radius:8px; font-family:Arial, Helvetica, sans-serif; font-size:16px; line-height:1.6; color:#222222;">
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 14px; font-size:26px; line-height:1.25; color:#111827;">Hello {{first_name|there}}!</h1>
              <p style="margin:0 0 14px;">Write your message here. Everything is plain HTML, so you can paste or type anything you like.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="border-radius:6px; background:#2563eb;">
                    <a href="https://example.com" style="display:inline-block; padding:13px 28px; font-weight:bold; color:#ffffff; text-decoration:none;">Click me</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px; background:#f9fafb; border-radius:0 0 8px 8px; font-size:12px; line-height:1.5; color:#6b7280; text-align:center;">
              Your company name · Your street address, City<br>
              <a href="{{unsubscribe_url}}" style="color:#6b7280;">Unsubscribe</a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
`;

/** Make a loose piece of HTML into a complete email document. */
export function wrapEmail(fragment) {
  const body = String(fragment || '').trim() || '<p style="margin:0;">Your message</p>';
  return BOILERPLATE.replace(/(<td style="padding:28px;">)[\s\S]*?(<\/td>\s*<\/tr>\s*<tr>\s*<td style="padding:16px 28px;)/, (m, a, b) => `${a}\n${body}\n${b}`);
}

export const SNIPPETS = [
  ['Button', `<table role="presentation" cellpadding="0" cellspacing="0" border="0">
  <tr>
    <td style="border-radius:6px; background:#2563eb;">
      <a href="https://example.com" style="display:inline-block; padding:13px 28px; font-family:Arial, Helvetica, sans-serif; font-size:16px; font-weight:bold; color:#ffffff; text-decoration:none;">Click me</a>
    </td>
  </tr>
</table>
`],
  ['Image', '<img src="https://example.com/picture.jpg" alt="Describe the picture" width="552" style="display:block; width:100%; max-width:100%; height:auto; border:0;">\n'],
  ['Two columns (stack on phones)', `<!--[if mso]><table role="presentation" width="100%"><tr><td width="50%" valign="top"><![endif]-->
<div class="col" style="display:inline-block; width:100%; max-width:276px; vertical-align:top;">
  <p style="margin:0 0 14px;">Left column</p>
</div>
<!--[if mso]></td><td width="50%" valign="top"><![endif]-->
<div class="col" style="display:inline-block; width:100%; max-width:276px; vertical-align:top;">
  <p style="margin:0 0 14px;">Right column</p>
</div>
<!--[if mso]></td></tr></table><![endif]-->
`],
  ['Divider', '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid #e5e7eb; font-size:0; line-height:0;">&nbsp;</td></tr></table>\n'],
  ['Space', '<div style="height:24px; line-height:24px; font-size:1px;">&nbsp;</div>\n'],
  ['Hidden preview text', '<div style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent;">The short line shown after the subject in inboxes.</div>\n'],
  ['Social links', '<p style="margin:0; text-align:center; font-size:14px;"><a href="https://facebook.com/" style="color:#2563eb; text-decoration:none; margin:0 8px;">Facebook</a> <a href="https://instagram.com/" style="color:#2563eb; text-decoration:none; margin:0 8px;">Instagram</a> <a href="https://linkedin.com/" style="color:#2563eb; text-decoration:none; margin:0 8px;">LinkedIn</a></p>\n'],
  ['Footer with unsubscribe', '<p style="margin:0; font-size:12px; line-height:1.5; color:#6b7280; text-align:center;">Your company name · Your street address, City<br><a href="{{unsubscribe_url}}" style="color:#6b7280;">Unsubscribe</a></p>\n'],
  ['Greeting with first name', '{{first_name|there}}'],
];

// ---------------------------------------------------------------- tidy the code
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
const INLINE = new Set('a abbr b bdo big cite code em font i kbd label q s small span strike strong sub sup u'.split(' '));
export function beautify(src) {
  const toks = String(src || '').replace(/\r\n?/g, '\n').split(/(<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:script|style|pre|textarea)\b[\s\S]*?<\/(?:script|style|pre|textarea)>|<[^>]+>)/i).filter((t) => t !== '' && t !== undefined);
  const info = (t) => { const m = /^<(\/)?([a-z][\w:-]*)/i.exec(t); return m ? { tag: m[2].toLowerCase(), closing: !!m[1], self: /\/>$/.test(t) || VOID.has(m[2].toLowerCase()) } : null; };
  const isInline = (t) => { const k = info(t); return !k || INLINE.has(k.tag) || k.tag === 'img' || k.tag === 'br'; };
  let depth = 0, line = ''; const out = [];
  const pad = () => '  '.repeat(depth);
  const flush = () => { if (line.trim()) out.push(pad() + line.trim()); line = ''; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/^<!/.test(t)) { flush(); out.push(pad() + t.trim()); continue; }
    if (/^<(script|style|pre|textarea)\b/i.test(t)) { flush(); out.push(pad() + t); continue; }
    const k = info(t);
    if (!k) { line += t.replace(/\s+/g, ' '); continue; }
    if (INLINE.has(k.tag) || k.tag === 'img' || k.tag === 'br') { line += t; if (k.tag === 'br') flush(); continue; }
    flush();
    if (k.closing) { depth = Math.max(0, depth - 1); out.push(pad() + t); continue; }
    if (!k.self) { // a block that holds only text and inline tags stays on one line
      let d = 1, j = i + 1, simple = true;
      for (; j < toks.length && d > 0; j++) { const x = info(toks[j]); if (x && x.tag === k.tag && !x.self) d += x.closing ? -1 : 1; else if (!isInline(toks[j]) || /^<!/.test(toks[j])) { simple = false; break; } }
      if (simple && d === 0) {
        const inner = toks.slice(i + 1, j - 1).join('').replace(/\s+/g, ' ').trim();
        if (inner.length < 110) { out.push(pad() + t + inner + toks[j - 1]); i = j - 1; continue; }
      }
    }
    out.push(pad() + t); if (!k.self) depth++;
  }
  flush();
  return out.join('\n') + '\n';
}

// ---------------------------------------------------------------- move <style> rules into the tags (many email programs drop <style>)
const specificity = (sel) => {
  const s = sel.replace(/\[[^\]]*\]/g, '.a').replace(/:not\(([^)]*)\)/g, '$1');
  const ids = (s.match(/#[\w-]+/g) || []).length, cls = (s.match(/\.[\w-]+|:[\w-]+/g) || []).length, el = (s.replace(/#[\w-]+|\.[\w-]+|:[\w-]+/g, ' ').match(/(^|[\s>+~])[a-z][\w-]*/gi) || []).length;
  return ids * 10000 + cls * 100 + el;
};
/** "a: b; c: url(x;y)" into [[a, b], [c, url(x;y)]], keeping brackets and quotes together. */
function declarations(text) {
  const out = []; let cur = '', depth = 0, q = '';
  for (const ch of String(text || '')) {
    if (q) { cur += ch; if (ch === q) q = ''; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(') depth++; else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ';' && !depth) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map((d) => { const i = d.indexOf(':'); return i > 0 ? [d.slice(0, i).trim(), d.slice(i + 1).trim()] : null; }).filter((x) => x && x[0] && x[1]);
}
export function inlineCss(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const styles = [...doc.querySelectorAll('style')];
  if (!styles.length) return { html, count: 0, kept: 0 };
  const entries = []; let order = 0, kept = 0;
  for (const st of styles) {
    const sheet = new CSSStyleSheet();
    try { sheet.replaceSync(st.textContent); } catch { continue; }
    const left = [];
    for (const r of sheet.cssRules) {
      if (r.type !== 1 || /::|:(hover|active|focus|visited|link|before|after|first-|last-|nth-|checked|disabled)/i.test(r.selectorText)) { left.push(r.cssText); kept++; continue; }
      const decls = declarations(r.style.cssText);
      for (const sel of r.selectorText.split(',').map((x) => x.trim()).filter(Boolean)) entries.push({ sel, decls, spec: specificity(sel), order: order++ });
    }
    if (left.length) st.textContent = left.join('\n'); else st.remove();
  }
  entries.sort((a, b) => a.spec - b.spec || a.order - b.order);
  const per = new Map();
  for (const e of entries) {
    let els; try { els = doc.querySelectorAll(e.sel); } catch { continue; }
    for (const el of els) {
      const m = per.get(el) || new Map();
      for (const [p, v] of e.decls) m.set(p, v);
      per.set(el, m);
    }
  }
  for (const [el, m] of per) {
    const own = (el.getAttribute('style') || '').trim().replace(/;$/, '');
    el.setAttribute('style', [...m].map(([k, v]) => `${k}:${v}`).join('; ') + (own ? '; ' + own : '') + ';');
  }
  const full = /<html[\s>]/i.test(html);
  const out = full ? (/<!doctype/i.test(html) ? '<!doctype html>\n' : '') + doc.documentElement.outerHTML : [...doc.head.querySelectorAll('style')].map((s) => s.outerHTML).join('\n') + doc.body.innerHTML;
  return { html: out, count: per.size, kept };
}

// ---------------------------------------------------------------- the checker
export function lintHtml(code) {
  const out = [], src = String(code || '');
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  const add = (lvl, msg, i) => out.push({ lvl, msg, line: i == null ? 0 : lineOf(i) });
  const rx = (re, fn) => { re.lastIndex = 0; let m; while ((m = re.exec(src))) fn(m); };
  const kb = Math.round(new Blob([src]).size / 1024);
  if (kb > 102) add('error', `This email is ${kb} KB. Gmail cuts off anything over 102 KB and hides the rest behind “View entire message”, including the unsubscribe link. Remove unused code or inline images.`);
  else if (kb > 80) add('warn', `This email is ${kb} KB. Gmail cuts off emails over 102 KB, so keep some room.`);
  rx(/<script\b/gi, (m) => add('error', '<script> is removed by every email program. Take it out.', m.index));
  rx(/href\s*=\s*["']\s*javascript:/gi, (m) => add('error', 'Links that run JavaScript do not work in email.', m.index));
  rx(/<(form|input|select|textarea)\b/gi, (m) => add('warn', `<${m[1].toLowerCase()}> forms do not work in most email programs. Link to a web page instead.`, m.index));
  rx(/<(iframe|object|embed|video|audio|canvas|svg)\b/gi, (m) => add('warn', `<${m[1].toLowerCase()}> is blocked or ignored by Gmail and Outlook. Use a picture that links to it.`, m.index));
  rx(/<link\b[^>]*rel\s*=\s*["']?stylesheet/gi, (m) => add('warn', 'Linked stylesheets are ignored. Put the CSS in the tags (use “Inline CSS”).', m.index));
  rx(/@import\b/gi, (m) => add('warn', '@import is ignored by most email programs.', m.index));
  rx(/display\s*:\s*(inline-)?(flex|grid)/gi, (m) => add('warn', 'Flexbox and grid are ignored by Outlook and some older apps. Use tables for layout.', m.index));
  rx(/position\s*:\s*(absolute|fixed|sticky)/gi, (m) => add('warn', 'Positioned elements are not supported in many email programs.', m.index));
  rx(/background(-image)?\s*:[^;"'}]*url\(/gi, (m) => add('info', 'Outlook does not show background pictures. Add a background colour as a fallback.', m.index));
  rx(/<img\b[^>]*>/gi, (m) => {
    const t = m[0];
    if (!/\balt\s*=/i.test(t)) add('warn', 'Picture without alt text. It looks empty when images are blocked.', m.index);
    if (!/\bwidth\s*=|width\s*:/i.test(t)) add('info', 'Picture without a width. Outlook may show it too large.', m.index);
    if (/src\s*=\s*["']http:\/\//i.test(t)) add('warn', 'Picture loaded over http://. Use https:// so it is not blocked.', m.index);
    if (/src\s*=\s*["']data:/i.test(t)) add('warn', 'Pictures embedded as data: are blocked by Gmail. Upload the picture and link to it.', m.index);
  });
  rx(/<a\b[^>]*href\s*=\s*["'](#?)["']/gi, (m) => add('warn', 'A link with an empty address.', m.index));
  if (!/<!doctype/i.test(src)) add('info', 'No <!doctype html> at the top. Use the “Email template” button to add the basics.');
  if (!/name\s*=\s*["']viewport["']/i.test(src)) add('info', 'No viewport tag, so phones may show the email zoomed out.');
  if (!/unsubscribe/i.test(src)) add('info', 'No unsubscribe link in your code. MailPilot adds one at the bottom for you.');
  const open = (src.match(/\{\{/g) || []).length, close = (src.match(/\}\}/g) || []).length;
  if (open !== close) add('warn', 'The {{ }} personalisation tags are not all closed.');
  const bare = src.replace(/<!--[\s\S]*?-->/g, (m) => ' '.repeat(m.length)).replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, (m) => ' '.repeat(m.length));
  for (const tag of ['table', 'tr', 'td', 'div', 'p', 'a', 'span', 'ul', 'li', 'b', 'strong', 'h1', 'h2', 'h3']) {
    const o = (bare.match(new RegExp(`<${tag}[\\s>]`, 'gi')) || []).length, c = (bare.match(new RegExp(`</${tag}>`, 'gi')) || []).length;
    if (o !== c) add('warn', `${o} <${tag}> opened but ${c} closed. A tag may be missing or extra.`);
  }
  const rank = { error: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.lvl] - rank[b.lvl] || a.line - b.line);
}

// ---------------------------------------------------------------- the editor
export async function createCodeEditor(host, o = {}) {
  const { value = '', onChange = () => {}, toast = () => {}, onUpload } = o;
  const menu = createMenu();
  host.innerHTML = `<div class="hc-bar" role="toolbar" aria-label="HTML tools">
      <button class="small" data-a="upload" title="Open an .html file from your computer. You can also drop one onto the editor.">${icon('upload', 14)} Upload HTML</button>
      <button class="small" data-a="format" title="Tidy the indentation (Shift+Alt+F)">${icon('sparkle', 14)} Format</button>
      <button class="small" data-a="inline" title="Many email programs ignore <style>. This moves the rules into each tag.">${icon('code', 14)} Inline CSS</button>
      <button class="small" data-a="wrap" title="Put loose HTML inside a full, responsive email page">${icon('templates', 14)} Email template</button>
      <button class="small" data-a="snip">${icon('plus', 14)} Snippet ${icon('chevronDown', 14)}</button>
      <button class="small" data-a="find" title="Find and replace (Ctrl+F)">${icon('search', 14)} Find</button>
      <button class="small" data-a="wraplines" title="Wrap long lines">Wrap</button>
      <button class="small" data-a="download" title="Save this email as a .html file">${icon('download', 14)} Download</button>
      <span class="grow"></span><button class="small" data-a="issues" id="hc-count" title="Show what email programs may break on"></button></div>
    <div class="hc-wrap"><div class="hc-drop" hidden>${icon('upload', 20)} Drop your .html file to load it</div><textarea class="hc-ta"></textarea></div>
    <div class="hc-issues" id="hc-issues" hidden></div><input type="file" class="hc-file" accept=".html,.htm,.txt,text/html,text/plain" hidden>`;
  const $ = (q) => host.querySelector(q);
  const CM = await loadCM();
  const ed = CM.fromTextArea($('.hc-ta'), {
    mode: 'htmlmixed', lineNumbers: true, tabSize: 2, indentUnit: 2, indentWithTabs: false, lineWrapping: false, autoCloseTags: true,
    matchTags: { bothTags: true }, matchBrackets: true, styleActiveLine: true, foldGutter: true, gutters: ['CodeMirror-linenumbers', 'CodeMirror-foldgutter'],
    placeholder: 'Type or paste your HTML here, or press “Upload HTML”.',
    extraKeys: {
      Tab: (c) => (c.somethingSelected() ? c.indentSelection('add') : c.replaceSelection('  ', 'end')), 'Shift-Tab': (c) => c.indentSelection('subtract'),
      'Ctrl-Space': (c) => CM.showHint(c, { hint: CM.hint.html, completeSingle: false }), 'Ctrl-/': 'toggleComment', 'Shift-Alt-F': () => run('format'),
    },
  });
  ed.setValue(value);
  // Tab indents inside the code, so keyboard users need a way out: Esc, then Tab, moves on to the next control
  ed.getInputField().setAttribute('aria-label', 'Email HTML code. Press Escape, then Tab, to leave the editor.');
  const leave = { name: 'leave', Tab: false, 'Shift-Tab': false };
  ed.on('keydown', (c, e) => { if (e.key === 'Escape') c.addKeyMap(leave); else if (!['Tab', 'Shift'].includes(e.key)) c.removeKeyMap('leave'); });
  ed.on('blur', (c) => c.removeKeyMap('leave'));
  ed.on('inputRead', (c, ch) => { if (ch.text[0] === '<') CM.showHint(c, { hint: CM.hint.html, completeSingle: false }); });

  let timer = 0, silent = false;
  const showIssues = (open) => { const box = $('#hc-issues'); box.hidden = !open; $('#hc-count').classList.toggle('on', open); };
  let issuesOpen = false;
  function check() {
    const list = lintHtml(ed.getValue());
    const e = list.filter((x) => x.lvl === 'error').length, w = list.filter((x) => x.lvl === 'warn').length;
    const btn = $('#hc-count');
    btn.innerHTML = icon(!list.length ? 'check' : e ? 'x' : w ? 'alert' : 'info', 14) + ' ' + (!list.length ? 'No problems found' : e ? `${e} problem${e > 1 ? 's' : ''}${w ? ` · ${w} warning${w > 1 ? 's' : ''}` : ''}` : w ? `${w} warning${w > 1 ? 's' : ''}` : `${list.length} tip${list.length > 1 ? 's' : ''}`);
    btn.dataset.lvl = e ? 'error' : w ? 'warn' : 'ok';
    $('#hc-issues').innerHTML = list.length ? list.map((x) => `<div class="hc-i ${x.lvl}" ${x.line ? `data-line="${x.line}"` : ''}><span>${icon({ error: 'x', warn: 'alert', info: 'info' }[x.lvl], 14, { error: 'Problem', warn: 'Warning', info: 'Tip' }[x.lvl])}</span><div>${esc(x.msg)}</div>${x.line ? `<button class="small ghost" data-line="${x.line}">Line ${x.line}</button>` : ''}</div>`).join('') : '<p class="hint" style="padding:10px">Nothing to fix. Always send a test to yourself to see it in a real inbox.</p>';
  }
  ed.on('change', () => { if (!silent) onChange(ed.getValue()); clearTimeout(timer); timer = setTimeout(check, 500); });
  check();

  const set = (v) => { if (ed.getValue() === v) return; silent = true; ed.setValue(v); silent = false; clearTimeout(timer); check(); };
  const replaceAll = (v) => { ed.setValue(v); ed.focus(); };                 // a change the user can undo
  const loadText = async (file) => {
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) return toast('That file is over 1.5 MB. Email HTML should be far smaller (Gmail cuts off emails over 102 KB).', true);
    if (/\.(zip|docx?|pdf|png|jpe?g|gif)$/i.test(file.name)) return toast('Please choose an .html file. For a .zip, open it and upload the .html inside, then upload its pictures in the builder.', true);
    const text = await readText(file);
    if (/\u0000/.test(text.slice(0, 2000))) return toast('That does not look like a text/HTML file.', true);
    if (ed.getValue().trim() && ed.getValue() !== BOILERPLATE && !confirm('Replace what is in the editor with “' + file.name + '”? You can undo with Ctrl+Z.')) return;
    replaceAll(text); toast(`Loaded ${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`); onUpload?.(file);
  };

  // actions
  const run = (a, anchor) => {
    if (a === 'upload') return $('.hc-file').click();
    if (a === 'format') { const v = ed.getValue(); if (!v.trim()) return; replaceAll(beautify(v)); return toast('Code tidied. Undo with Ctrl+Z.'); }
    if (a === 'inline') {
      const v = ed.getValue(); if (!/<style[\s>]/i.test(v)) return toast('There is no <style> block to move into the tags.', true);
      try { const r = inlineCss(v); replaceAll(r.html); toast(`Moved the CSS into ${r.count} tag${r.count === 1 ? '' : 's'}.${r.kept ? ` ${r.kept} rule${r.kept === 1 ? '' : 's'} (phone layout, hover) stay in <style>, as they must.` : ''}`); }
      catch (e) { toast('Could not inline the CSS: ' + e.message, true); }
      return;
    }
    if (a === 'wrap') { const v = ed.getValue(); if (/<html[\s>]/i.test(v)) return toast('This is already a full page. Use “Format” to tidy it.', true); replaceAll(wrapEmail(v)); return toast('Wrapped in a responsive email page.'); }
    if (a === 'snip') return menu(anchor, SNIPPETS.map(([l, code]) => [esc(l), () => { ed.replaceSelection(code, 'end'); ed.focus(); }]));
    if (a === 'find') { ed.focus(); return ed.execCommand('findPersistent' in CM.commands ? 'findPersistent' : 'find'); }
    if (a === 'wraplines') { const on = !ed.getOption('lineWrapping'); ed.setOption('lineWrapping', on); anchor?.classList.toggle('on', on); return; }
    if (a === 'download') {
      const b = new Blob([ed.getValue()], { type: 'text/html' }), url = URL.createObjectURL(b), l = document.createElement('a');
      l.href = url; l.download = 'email.html'; document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000); return;
    }
    if (a === 'issues') { issuesOpen = !issuesOpen; showIssues(issuesOpen); }
  };
  host.querySelector('.hc-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) { e.stopPropagation(); run(b.dataset.a, b); } });
  $('.hc-file').addEventListener('change', (e) => { loadText(e.target.files[0]); e.target.value = ''; });
  $('#hc-issues').addEventListener('click', (e) => { const l = e.target.closest('[data-line]'); if (!l) return; const n = +l.dataset.line - 1; ed.focus(); ed.setCursor({ line: n, ch: 0 }); ed.scrollIntoView({ line: n, ch: 0 }, 120); });

  // drop a file onto the editor
  const wrap = $('.hc-wrap'), drop = $('.hc-drop');
  let depth = 0;
  wrap.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { depth++; drop.hidden = false; } });
  wrap.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
  wrap.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
  wrap.addEventListener('drop', (e) => { const f = e.dataTransfer?.files?.[0]; depth = 0; drop.hidden = true; if (f) { e.preventDefault(); e.stopPropagation(); loadText(f); } });

  return {
    get: () => ed.getValue(), set,
    insert: (s) => { ed.replaceSelection(s, 'end'); ed.focus(); },
    selection: () => ed.getSelection(),
    focus: () => ed.focus(), refresh: () => ed.refresh(), loadFile: loadText,
  };
}
