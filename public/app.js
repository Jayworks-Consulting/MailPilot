import { abVerdict, abDetectable } from './copychecks.js';
import { BLOCKS } from './starters.js';
import { createBuilder, newDoc, parseDoc } from './builder.js';
import { initContacts } from './contacts.js';
import { initCampaigns } from './campaigns.js';
import { createAsk, createMenu, skeleton, readText } from './ui.js';
import { icon } from './icons.js';
import { initTransactional } from './transactional.js';
import { qrSvg } from './qr.js';
import { initAutomations } from './automation.js';
import { initAnalytics } from './analytics.js';
import { initInbox } from './inbox.js';
import { initCalendar } from './calendar.js';
import { initForms } from './forms.js';
import { initSurveys } from './surveys.js';
import { initTexts } from './texts.js';
import { initTemplates } from './templates.js';
import { initClients } from './clients.js';
import { initReports } from './reports.js';
import { initDeliverability } from './deliverability.js';
import { initSettings } from './settings.js';
import { initHome } from './home.js';
import { renderGeoCard } from './geo.js';
import { createCodeEditor, BOILERPLATE } from './htmleditor.js';
import { senderFields, extraFroms } from './sender.js';
import { createWriter, compose, readSource, stripMarker, isWriterHtml } from './writer.js';

// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 + '%' : '–');
const dt = (ms) => (ms ? new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '–');
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('mp.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('mp.' + k, JSON.stringify(v)); } catch {} } };

// The client (workspace) this tab is working for. Kept per tab so two tabs can never cross over.
let WS = '1';
try { WS = sessionStorage.getItem('mp_ws') || localStorage.getItem('mp_ws') || '1'; } catch {}
const setWs = (id) => { WS = String(id); try { sessionStorage.setItem('mp_ws', WS); localStorage.setItem('mp_ws', WS); } catch {} document.cookie = `mp_ws=${WS}; path=/; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`; };
setWs(WS);

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'X-Workspace': WS, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 400 && /no longer exists/.test(j.error || '')) { setWs(1); history.replaceState(null, '', '#/'); location.reload(); throw new Error(j.error); }
  if (r.status === 403 && /do not have access to that client/.test(j.error || '')) {         // the client this tab remembered is no longer theirs: move to one they can open (once, so it cannot loop)
    let tried = 0; try { tried = Number(sessionStorage.getItem('mp_recover') || 0); } catch {}
    if (Date.now() - tried > 15000) {
      try { sessionStorage.setItem('mp_recover', String(Date.now())); const l = await (await fetch('/api/workspaces')).json(); if (l.current) setWs(l.current); } catch {}
      history.replaceState(null, '', '#/'); location.reload(); throw new Error(j.error);
    }
  }
  if (r.status === 401 && j.login) { location.href = '/login'; throw new Error('Please sign in.'); }
  if (r.status === 404 && j.error === 'Not found' && path.split('/').length > 1) throw new Error('MailPilot is still running an older version. Restart it (run stop-mailpilot.bat, then start.bat) and try again.');
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
// Many forms put a <label> next to its field without tying them together, which leaves the field unnamed for screen readers.
// Tie them up as they appear (never by giving fields new ids: saved drafts are keyed by id).
let labelSeq = 0;
function nameFields() {
  for (const label of document.querySelectorAll('label:not([for])')) {
    if (label.control) continue;
    const next = label.nextElementSibling;
    const field = next?.matches('input, select, textarea') ? next : next?.querySelector('input:not([type=hidden]), select, textarea') || label.parentElement.querySelector(':scope > input:not([type=hidden]), :scope > select, :scope > textarea');
    if (!field || field.labels.length || field.hasAttribute('aria-label') || field.hasAttribute('aria-labelledby')) continue;
    if (field.id) label.htmlFor = field.id;
    else { label.id ||= `lbl-${++labelSeq}`; field.setAttribute('aria-labelledby', label.id); }
  }
}
new MutationObserver(nameFields).observe(document.body, { childList: true, subtree: true });
// click a read-only box (embed code, link, key) to select all of it
document.addEventListener('click', (e) => { const t = e.target; if (t && t.matches && t.matches('input[readonly], textarea[readonly]')) t.select(); });
const replyBox = (sel, addr, id) => `<div class="reply-opts"><label><input type="radio" name="${id}" value="" ${!sel ? 'checked' : ''}> <b>Replies come to me</b> <span class="hint">(the sending account’s address)</span></label>
      <label><input type="radio" name="${id}" value="custom" ${sel === 'custom' ? 'checked' : ''}> <b>Replies go to another address</b> <span class="hint">(for example the client’s support inbox)</span></label>
      <label><input type="radio" name="${id}" value="none" ${sel === 'none' ? 'checked' : ''}> <b>No-reply</b> <span class="hint">(replies are not wanted)</span></label>
      <input id="${id}-to" value="${esc(addr)}" placeholder="${sel === 'none' ? 'noreply@yourdomain.com (optional)' : 'name@example.com'}" style="margin:6px 0 0 24px;width:calc(100% - 24px);${sel ? '' : 'display:none'}">
      <div class="hint" style="margin-left:24px" id="${id}-hint">${sel === 'none' ? 'People’s “Reply” will go to the no-reply address, the email is marked as automated so out-of-office replies stay away, and the footer says replies are not monitored. <b>Heads up:</b> inbox providers like emails people can answer, so for marketing emails “Replies come to me” usually delivers better.' : ''}</div></div>`;
const fileKb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
const readFile = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Could not read ' + f.name)); r.readAsDataURL(f); });
function toast(msg, err) {
  const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err';
  $('#toast').append(d); setTimeout(() => d.remove(), err ? 6000 : 2800);
}
// A second click on a button whose action is still running is ignored, so a double-click cannot save, create or send twice.
const inFlight = new WeakSet();
const guard = (fn) => async (...a) => {
  const t = a[0]?.type === 'click' ? a[0].target.closest?.('button') : null;
  if (t && inFlight.has(t)) return;
  if (t) inFlight.add(t);
  try { return await fn(...a); } catch (e) { toast(e.message, true); } finally { if (t) inFlight.delete(t); }
};

function modal(html, { wide } = {}) {
  const root = $('#modal-root');
  const back = document.createElement('div'); back.className = 'back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  root.append(back);
  const opener = document.activeElement;
  const onKey = (e) => {
    if (back !== root.lastElementChild) return; // only the top-most dialog reacts
    if (e.key === 'Escape') { e.preventDefault(); dismiss(); }
    else if (e.key === 'Tab') { // keep keyboard focus inside the dialog
      const f = $$('input:not([type=hidden]):not([disabled]), select, textarea, button:not([disabled]), a[href], [tabindex="0"]', back).filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  const box = $('.modal', back); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');

  // ---- drafts: what you typed is kept if the window closes by accident (click outside, Esc),
  // and is put back the next time the same window opens in the same state. Saving or Cancel clears it.
  const title = ($('h1, h2, h3', box)?.textContent || '').trim().slice(0, 60);
  const fieldsOf = () => $$('input, textarea, select', box).filter((x) => !/^(password|file|hidden|submit|button)$/.test(x.type) && !x.readOnly && !x.disabled && !x.hasAttribute('data-nodraft'));
  const fid = (x, i) => x.id || x.dataset.f || x.name || 'f' + i;
  const read = () => Object.fromEntries(fieldsOf().map((x, i) => [fid(x, i), x.type === 'checkbox' || x.type === 'radio' ? (x.checked ? 1 : 0) : x.value]));
  const DK = 'draft.' + title, initial = title ? read() : {}, sig = JSON.stringify(initial);
  const saveDraft = () => { if (!title) return; try { const v = read(); store.set(DK, JSON.stringify(v) === sig ? null : { sig, t: Date.now(), vals: v }); } catch {} };
  const apply = (vals) => fieldsOf().forEach((x, i) => {
    const v = vals[fid(x, i)]; if (v === undefined) return;
    if (x.type === 'checkbox' || x.type === 'radio') x.checked = !!v; else x.value = v;
    x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true }));
  });
  if (title && fieldsOf().length) {
    const d = store.get(DK, null);
    if (d && d.sig === sig && Date.now() - d.t < 7 * 86400000) {
      apply(d.vals);
      const note = document.createElement('div'); note.className = 'draft-note';
      note.innerHTML = '<span>Your earlier, unsaved changes were put back.</span><button type="button" class="small ghost">Start fresh</button>';
      box.prepend(note);
      $('button', note).onclick = () => { store.set(DK, null); apply(initial); note.remove(); };
    }
    const keep = debounce(saveDraft, 400);
    box.addEventListener('input', keep); box.addEventListener('change', keep);
  }

  const handle = { el: box, close: null, onGone: null };
  const gone = () => { document.removeEventListener('keydown', onKey, true); back.remove(); try { opener?.focus?.(); } catch {} handle.onGone?.(); };
  const dismiss = () => { saveDraft(); gone(); };               // closed by accident (click outside, Esc): keep what was typed
  const close = () => { if (title) store.set(DK, null); gone(); }; // closed by the app after saving, or by Cancel: forget it
  document.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) dismiss(); });
  setTimeout(() => { const t = $('input:not([type=hidden]):not([readonly]), textarea, select', box); (t || $('button', box))?.focus?.(); }, 30);
  handle.close = close;
  return handle;
}

const ask = createAsk({ modal, esc, $ });
let BASE_URL = '';
api('/settings').then((s) => { BASE_URL = s.base_url || ''; }).catch(() => {});
let timers = [];
const every = (fn, ms) => timers.push(setInterval(fn, ms));
const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

const cache = { accounts: [], lists: [] };
async function loadRefs() { [cache.accounts, cache.lists, cache.segments] = await Promise.all([api('/accounts'), api('/lists'), api('/segments')]); }

// ---------- editor (HTML / plain text + live preview) ----------
function createEditor(host, st, opts = {}) {
  st.mode ||= 'html'; st.html ??= ''; st.text ??= ''; st.subject ??= ''; st.preheader ??= '';
  let coachSoon = null;                                // the subject coach asks again a moment after the writing changes
  let view = store.get('editorView', 'split'); // write | preview | split
  let device = 'desktop', pane = 'email', contactId = '';
  let contacts = [];
  host.innerHTML = `
  ${opts.noSubject ? '' : `<section class="ed-head"><div class="two">
    <div class="field"><label>Subject line <span class="hint" id="ed-count"></span></label><div class="row" style="gap:6px;flex-wrap:nowrap"><input id="ed-subject" style="flex:1;min-width:0" placeholder="e.g. Hi {{first_name|there}}, we have news"><select id="ed-submerge" style="width:auto" title="Put the person’s name in the subject" aria-label="Insert a merge tag in the subject"><option value="">+ Name</option><option value="{{first_name|there}}">First name</option><option value="{{name}}">Full name</option></select></div></div>
    <div class="field" id="ed-prewrap"><label>Preview text (preheader) <span class="hint">(grey text after the subject in inboxes)</span></label><input id="ed-pre" placeholder="Optional"></div>
  </div>
  <div id="sc" class="sc-box"></div>
  <div class="ed-extras"><button type="button" class="small" id="ed-ai">${icon('sparkle', 14)} Write with AI</button>
  ${opts.ab ? `<details class="ab-box" ${st.subject_b ? 'open' : ''}><summary>Test two subject lines (A/B)</summary><div class="field"><label>Subject B <span class="hint">(half your audience gets this one, and the report shows which wins)</span></label><input id="ed-subb" placeholder="Leave empty for no A/B test"></div></details>` : ''}</div></section>`}
  ${opts.frame ? '<div class="ed-frame" id="ed-frame"></div>' : ''}
  <div id="ed-choose" class="ed-choose" style="display:none"><h2>How would you like to write this email?</h2><div class="choose-grid">
    <button type="button" data-f="builder"><span>${icon('templates', 22)}</span><b>Design it</b><small>Drag and drop text, images and buttons. No code needed.</small></button>
    <button type="button" data-f="code"><span>${icon('code', 22)}</span><b>Write HTML</b><small>Type or paste your own HTML for full control.</small></button>
    <button type="button" data-f="text"><span>${icon('edit', 22)}</span><b>Plain text</b><small>A calm page to write on, like a personal email. Type @ to add their name. Bold and links are optional.</small></button>
    <button type="button" data-f="upload"><span>${icon('upload', 22)}</span><b>Upload HTML</b><small>Already have an email as an .html file? Open it here to edit and send.</small></button></div><input type="file" id="ed-upfile" accept=".html,.htm,.txt,text/html" hidden>
    <p class="hint">Or use <b>Start from a template</b> above. You can change the format later and your words come with you.</p></div>
  <div class="editor">
    <div class="ed-bar">
      <div class="seg" id="ed-fmt" role="group" aria-label="Email format"><button type="button" data-f="builder" title="Design with blocks, no code">${icon('templates', 14)} Builder</button><button type="button" data-f="code" title="Write or paste HTML">${icon('code', 14)} HTML code</button><button type="button" data-f="text" title="No design, just words">${icon('edit', 14)} Plain text</button></div>
      <select id="ed-merge" aria-label="Insert personalisation"><option value="">Insert personalisation…</option>
        <option value="{{first_name|there}}">First name (fallback “there”)</option><option value="{{last_name}}">Last name</option>
        <option value="{{name}}">Full name</option><option value="{{email}}">Email address</option>
        <option value="{{unsubscribe_url}}">Unsubscribe link</option>
        <option value="{{#if tag = vip}}Text only people with the tag vip see.{{#else}}Text everyone else sees.{{/if}}">Show to people with a tag…</option>
        <option value="{{#if plan = pro}}Text for people whose plan is pro.{{#else}}Text for everyone else.{{/if}}">Show depending on a detail…</option></select>
      <span id="ed-blocks" class="row" style="gap:6px">
        <button class="small" data-b="heading">Heading</button><button class="small" data-b="paragraph">Paragraph</button>
        <button class="small" data-b="bold">Bold</button><button class="small" data-b="link">Link</button>
        <button class="small" data-b="button">Button</button><button class="small" data-b="image">Image</button><button class="small" data-b="divider">Divider</button>
      </span>
      <span class="grow"></span>
      <div class="seg" id="ed-view" role="group" aria-label="View"><button type="button" data-v="write">Write</button><button type="button" data-v="split">Side by side</button><button type="button" data-v="preview">Preview</button></div>
    </div>
    <div class="hint ed-tipline" id="ed-tip" style="display:none">Tip: type <code>{{first_name|there}}</code> in any text block to greet each person by name.</div>
    <div class="ed-body" id="ed-body">
      <div class="ed-write" id="ed-write"><textarea id="ed-ta" aria-label="Email content" spellcheck="false"></textarea><div id="ed-code" style="display:none"></div><div id="ed-writer" style="display:none"></div><div id="ed-builder" style="display:none"></div></div>
      <div class="ed-prev" id="ed-prev">
        <div class="prev-head">
          <div class="seg" id="ed-pane"><button type="button" data-p="email">Email</button><button type="button" data-p="text">Plain-text version</button></div>
          <div class="seg" id="ed-dev"><button type="button" data-d="desktop">Desktop</button><button type="button" data-d="mobile">Phone</button></div>
          <select id="ed-who" title="Preview as" aria-label="Preview as"><option value="">Sample contact (Jane Doe)</option></select>
          <span class="hint" id="ed-size"></span>
        </div>
        <div class="envelope" id="ed-env"></div>
        <div class="prev-stage" id="ed-stage"></div>
        <div class="checks" id="ed-checks"></div>
      </div>
    </div>
  </div>`;
  const ta = $('#ed-ta', host), body = $('#ed-body', host);

  let src = st.mode === 'html' && parseDoc(st.html) ? 'builder' : 'code';
  const mountBuilder = () => {
    const box = $('#ed-builder', host); box.innerHTML = '';
    const inner = document.createElement('div'); box.append(inner);
    const doc = parseDoc(st.html) || newDoc();
    createBuilder(inner, doc, (html) => { st.html = html; ta.value = html; changed(); }, { api, toast, ask, base: () => BASE_URL });
  };
  let chosen = false, code = null, cmFailed = false, codeP = null;
  const ensureCode = () => (codeP ||= createCodeEditor($('#ed-code', host), { value: st.html, toast, onChange: (v) => { st.html = v; ta.value = v; changed(); } })
    .then((c) => { code = c; return c; }).catch((e) => { cmFailed = true; toast(e.message, true); sync(); throw e; }));
  // plain-text writing: the words are kept as "source" inside the email, and the plain and light-formatting versions are made from it
  const isWriter = () => st.mode === 'text' || isWriterHtml(st.html);
  const wSource = () => readSource(st.html) ?? (st.text || '');
  const wRich = () => st.mode === 'html' && isWriterHtml(st.html);
  let writer = null, fieldCache = null;
  const fieldKeys = () => (fieldCache ||= api('/contacts?limit=100').then((r) => [...new Set(r.rows.flatMap((c) => Object.keys(c.fields || {})))]).catch(() => []));
  const ensureWriter = () => (writer ||= createWriter($('#ed-writer', host), {
    source: wSource(), rich: wRich(), toast, ask, fields: fieldKeys,
    onChange: (v) => { Object.assign(st, compose(v, wRich())); changed(); },
    onRich: (r) => { Object.assign(st, compose(writer.get(), r)); sync(); changed(); renderPreview(); },
    onFocusMode: (on) => host.classList.toggle('zen', on),
  }));
  const fmt = () => (isWriter() ? 'text' : src === 'builder' ? 'builder' : 'code');
  const blank = () => !!opts.chooser && !chosen && !stripMarker(st.html || '').trim() && !(st.text || '').trim();
  const sync = () => {
    if (st.mode !== 'html') src = 'code';
    const f = fmt(), isBlank = blank();
    $('#ed-choose', host).style.display = isBlank ? '' : 'none';
    $('.editor', host).style.display = isBlank ? 'none' : '';
    $$('#ed-fmt button', host).forEach((b) => b.classList.toggle('on', b.dataset.f === f));
    const vw = (f === 'builder' || f === 'text') && view === 'split' ? 'write' : view; // the builder and the writing page are already what you see
    if (f !== 'text') host.classList.remove('zen');
    $$('#ed-view button', host).forEach((b) => b.classList.toggle('on', b.dataset.v === vw));
    $$('#ed-dev button', host).forEach((b) => b.classList.toggle('on', b.dataset.d === device));
    $$('#ed-pane button', host).forEach((b) => b.classList.toggle('on', b.dataset.p === pane));
    // only the tools that belong to the chosen format are shown
    const useCm = f === 'code' && !cmFailed;
    ta.style.display = f === 'builder' || f === 'text' || useCm ? 'none' : '';
    $('#ed-writer', host).style.display = f === 'text' ? '' : 'none';
    $('#ed-code', host).style.display = useCm ? '' : 'none';
    $('#ed-builder', host).style.display = f === 'builder' ? '' : 'none';
    $('#ed-blocks', host).style.display = 'none'; // the old block buttons are replaced by the snippet menu in the HTML editor
    $('#ed-merge', host).style.display = f === 'builder' || f === 'text' ? 'none' : ''; // the writing page has its own @ menu
    $('#ed-tip', host).style.display = f === 'builder' ? '' : 'none';
    $('#ed-dev', host).style.display = st.mode === 'html' && pane === 'email' ? '' : 'none';
    $('#ed-pane', host).style.display = st.mode === 'html' ? '' : 'none';
    const pw = $('#ed-prewrap', host); if (pw) pw.style.display = st.mode === 'html' && f !== 'text' ? '' : 'none'; // preview text only exists in HTML emails
    $('#ed-write', host).style.display = vw === 'preview' ? 'none' : '';
    $('#ed-prev', host).style.display = vw === 'write' ? 'none' : '';
    body.classList.toggle('split', vw === 'split');
    body.classList.toggle('bld', f === 'builder');
    body.classList.toggle('wrt', f === 'text');
    ta.className = '';
    ta.placeholder = 'Paste or type your HTML here. Pick a starter layout from “Start from a template”, or use the buttons above to add blocks.';
    if (f !== 'text') ta.value = st.html;
    if (f === 'text' && !isBlank) { ensureWriter().set(wSource(), wRich()); setTimeout(() => writer.refresh(), 0); }
    if (useCm && !isBlank) ensureCode().then((c) => { c.set(st.html); c.refresh(); }).catch(() => {});
  };
  sync();
  if (!opts.noSubject) {
    $('#ed-subject', host).value = st.subject; $('#ed-pre', host).value = st.preheader;
    const count = () => { const n = [...st.subject].length; $('#ed-count', host).textContent = n ? `${n} characters${n > 60 ? ' · long, may be cut off on phones' : ''}` : ''; };
    $('#ed-subject', host).oninput = (e) => { st.subject = e.target.value; count(); changed(); };
    $('#ed-submerge', host).onchange = (e) => { const v = e.target.value; e.target.value = ''; if (!v) return; const inp = $('#ed-subject', host), a = inp.selectionStart ?? inp.value.length, b = inp.selectionEnd ?? a; inp.setRangeText(v, a, b, 'end'); inp.focus(); inp.dispatchEvent(new Event('input')); };
    count();
    $('#ed-pre', host).oninput = (e) => { st.preheader = e.target.value; changed(); };
    if (opts.ab) { $('#ed-subb', host).value = st.subject_b || ''; $('#ed-subb', host).oninput = (e) => { st.subject_b = e.target.value; changed(); }; }

    // ----- the subject coach: a score, tips, a phone preview, ideas to start from, and what this client's own history shows
    {
      const box = $('#sc', host); let open = false, last = null, seq = 0, hist = null, goal = '';
      const ICON = Object.fromEntries([['warn', 'alert'], ['tip', 'info'], ['good', 'check']].map(([k, n]) => [k, `<span class="cw-mark ${k === 'good' ? 'ok' : k}">${icon(n, 12, k === 'good' ? 'Good' : k === 'tip' ? 'Tip' : 'Warning')}</span>`]));
      const ask = async () => {
        const mine = ++seq;
        try { const r = await api('/coach/subject', 'POST', { subject: st.subject, preheader: st.preheader, mode: st.mode, html: st.html, text: st.text, goal }); if (mine === seq) { last = r; paint(); } }
        catch { /* the coach only helps: it stays quiet if it cannot answer */ }
      };
      coachSoon = debounce(ask, 500);
      const use = (text, asB) => {
        if (asB) { st.subject_b = text; const b = $('#ed-subb', host); if (b) { b.value = text; const d = b.closest('details'); if (d) d.open = true; } toast('Added as the second subject (B). Check it, then carry on.'); }
        else { st.subject = text; $('#ed-subject', host).value = text; count(); }
        changed(); ask();
      };
      function paint() {
        const r = last; if (!r) return;
        const has = !!(st.subject || '').trim(), top = r.checks.filter((c) => c.level === 'warn').slice(0, 2);
        const bar = has
          ? `<span class="sc-pill ${r.grade.replace(' ', '-')}" title="A guide to good practice, not a prediction of how many will open">${r.score}</span><b>${esc(r.grade[0].toUpperCase() + r.grade.slice(1))}</b><span class="hint" style="flex:1;min-width:140px">${top.length ? esc(top[0].text) : 'Nothing to fix. Open the tips for ideas.'}</span>`
          : `<span>${icon('sparkle', 14)} <b>Subject coach</b></span><span class="hint" style="flex:1;min-width:160px">Ideas and tips for your subject line</span>`;
        let body = '';
        if (open) {
          const ph = r.preview;
          body = `<div class="sc-body">
            ${has ? `<div class="hint" style="margin:0 0 4px">How it looks on a phone${ph.phoneCut ? ' (the end is cut off)' : ''}</div><div class="sc-ph"><b>${esc(ph.phone)}</b><span>${esc(ph.phonePre || 'No preview text yet')}</span></div>` : ''}
            ${has ? `<ul class="sc-list">${r.checks.map((c) => `<li>${ICON[c.level]} ${esc(c.text)}${c.fix ? `<div class="hint">${esc(c.fix)}</div>` : ''}</li>`).join('')}</ul>` : ''}
            <div class="row" style="gap:8px;align-items:center;margin:10px 0 4px"><b>Ideas to start from</b><select data-sc="goal" style="width:auto">${Object.entries(r.goals).map(([k, l]) => `<option value="${k}" ${k === r.goal ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
            <ul class="sc-ideas">${r.ideas.map((i, n) => `<li><span>${esc(i.text).replace(/\[([^\]]+)\]/g, '<mark>[$1]</mark>')}<div class="hint">${esc(i.why)}</div></span><span class="row" style="gap:4px"><button type="button" class="small" data-use="${n}">Use</button>${opts.ab ? `<button type="button" class="small" data-useb="${n}" title="Test this one against your subject">Use as B</button>` : ''}</span></li>`).join('')}</ul>
            <div class="hint">Replace anything in <mark>[brackets]</mark> with your own words. These are starting points, not promises.</div>
            <div id="sc-hist" style="margin-top:10px"></div></div>`;
        }
        box.innerHTML = `<div class="sc-bar"><button type="button" class="small ${open ? '' : 'ghost'}" data-sc="toggle" aria-expanded="${open}">${icon(open ? 'chevronDown' : 'chevronRight', 14)} ${open ? 'Hide tips' : 'Tips and ideas'}</button>${bar}</div>${body}`;
        if (open) history();
      }
      async function history() {
        const el = $('#sc-hist', box); if (!el) return;
        if (!hist) { try { hist = await api('/coach/history'); } catch { return; } }
        const h = hist, rows = h.findings.map((f) => `<li>Subjects with <b>${esc(f.with)}</b> opened <b>${f.withRate}%</b> on average, against <b>${f.withoutRate}%</b> with ${esc(f.without)} <span class="hint">(${f.withCount} and ${f.withoutCount} emails)</span></li>`).join('');
        el.innerHTML = `<b>What your own emails show</b>${h.emails ? ` <span class="hint">from ${h.emails} sent emails, average open rate ${h.average}%</span>` : ''}
          ${h.findings.length ? `<ul class="sc-list">${rows}</ul>` : `<p class="hint" style="margin:4px 0">${h.enough ? 'No clear pattern yet in your subject lines.' : 'Send a few more emails (at least 30 people each) and MailPilot will show which wording works for your readers.'}</p>`}
          ${h.best.length ? `<div class="hint" style="margin-top:4px">Your best so far: ${h.best.map((b) => `“${esc(b.subject)}” (${b.rate}%)`).join(' · ')}</div>` : ''}
          <div class="hint">${esc(h.note)}</div>`;
      }
      box.addEventListener('click', (e) => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.dataset.sc === 'toggle') { open = !open; paint(); }
        else if (t.dataset.use !== undefined) use(last.ideas[+t.dataset.use].text, false);
        else if (t.dataset.useb !== undefined) use(last.ideas[+t.dataset.useb].text, true);
      });
      box.addEventListener('change', (e) => { if (e.target.dataset.sc === 'goal') { goal = e.target.value; ask(); } });
      ask();
      $('#ed-ai', host).onclick = guard(() => aiHelp((text) => use(text, false)));
    }
  }

  // ----- writing help from the AI service set up in Settings: suggestions only, nothing changes until "Use"
  async function aiHelp(useSubject) {
    const A = await api('/ai');
    if (!A.ready) return toast('Add an AI key first: Settings → Integrations → AI writing help.', true);
    const m = modal(`<h2>Write with AI</h2><p class="hint">Using ${esc(A.label)} (${esc(A.model)}). Your words are sent to them, never your contacts. Check every fact before sending.</p>
      <div class="field"><label>What would you like?</label><select id="ai-t" data-nodraft><option value="subjects">Subject line ideas</option><option value="draft">Write the email for me</option><option value="improve">Improve my email</option></select></div>
      <div class="field"><label>Tell it what you need <span class="hint">(what the email is about, who it is for, the facts to include)</span></label><textarea id="ai-q" data-nodraft rows="4" maxlength="4000"></textarea></div>
      <div class="row"><button class="primary" id="ai-go">Write</button><button id="ai-close">Close</button></div><div id="ai-out" style="margin-top:12px" aria-live="polite"></div>`);
    $('#ai-close', m.el).onclick = () => m.close();
    $('#ai-go', m.el).onclick = async () => {
      const go = $('#ai-go', m.el), out = $('#ai-out', m.el);
      go.disabled = true; out.innerHTML = '<p class="hint">Writing…</p>';
      try {
        const r = await api('/ai/write', 'POST', { task: $('#ai-t', m.el).value, brief: $('#ai-q', m.el).value, subject: st.subject, mode: st.mode, html: stripMarker(st.html), text: isWriter() ? wSource() : st.text });
        if (r.subjects) {
          out.innerHTML = `<ul class="sc-ideas">${r.subjects.map((s, i) => `<li><span>${esc(s)}</span><button type="button" class="small" data-i="${i}">Use</button></li>`).join('')}</ul>`;
          out.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) { useSubject(r.subjects[+b.dataset.i]); m.close(); toast('Subject added'); } };
        } else {
          out.onclick = null;
          out.innerHTML = `<textarea id="ai-r" data-nodraft rows="12" style="width:100%">${esc(r.text)}</textarea><div class="row" style="margin-top:8px"><button type="button" class="primary" id="ai-use">Put this in my email</button></div>`;
          $('#ai-use', out).onclick = () => {
            const designed = !isWriter() && stripMarker(st.html || '').trim();
            if ((designed || (isWriter() && wSource().trim())) && !confirm(designed ? 'This replaces your designed email with plain text. Carry on?' : 'This replaces what you have written. Carry on?')) return;
            Object.assign(st, compose($('#ai-r', out).value, wRich())); chosen = true; sync(); changed(); m.close();
          };
        }
      } catch (e) { out.innerHTML = `<p class="hint">${esc(e.message)}</p>`; }
      finally { go.disabled = false; }
    };
  }

  const renderPreview = guard(async () => {
    const p = await api('/preview', 'POST', { mode: st.mode, subject: st.subject, subject_b: st.subject_b, preheader: st.preheader, html: st.html, text: st.text, show_header: st.show_header ?? undefined, show_footer: st.show_footer ?? undefined, contact_id: contactId || undefined, account_id: opts.getAccountId?.() || undefined });
    const stage = $('#ed-stage', host);
    $('#ed-env', host).innerHTML = `<b>${esc(p.subject) || '<i>(no subject)</i>'}</b>${st.preheader ? `<div class="hint">${esc(st.preheader)}</div>` : ''}`;
    $('#ed-size', host).textContent = (p.bytes / 1024).toFixed(1) + ' KB';
    if (st.mode === 'html' && pane === 'email') {
      stage.innerHTML = `<iframe sandbox="" class="${device}" title="Email preview"></iframe>`;
      $('iframe', stage).srcdoc = (p.html || '').replace(/<head>/i, '<head><base target="_blank">');
    } else {
      const t = esc(p.text).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)"'])/g, '<a href="$1" target="_blank" style="color:#2563eb">$1</a>');
      stage.innerHTML = `<div class="prev-text">${t || '<i>Nothing to preview yet.</i>'}</div>`;
    }
    $('#ed-checks', host).innerHTML = spamBox(p.spam) + p.warnings.map((w) => `<div class="ed-check ${w.level}">${icon(w.level === 'ok' ? 'check' : w.level === 'error' ? 'x' : 'alert', 14, w.level === 'ok' ? 'Passed' : w.level === 'error' ? 'Problem' : 'Warning')} <span>${esc(w.msg)}</span></div>`).join('');
  });
  const livePreview = debounce(renderPreview, 250);
  const changed = () => { opts.onChange?.(st); if (view !== 'write') livePreview(); coachSoon?.(); };
  // ---- header and footer switches (campaigns): what Settings → Email header & footer holds can be shown or hidden for this one email
  if (opts.frame) {
    const bar = $('#ed-frame', host);
    api('/email-frame').then((fr) => {
      if (!$('#ed-frame', host)) return;
      const hv = fr.frame.header, ft = fr.frame.footer, brand = fr.brand;
      const headerSet = !!((hv.show_logo && (hv.logo_url || brand.logo_url)) || (hv.show_name && brand.name) || hv.tagline);
      const footerSet = !!(ft.message || ft.legal || ft.privacy_url || ft.terms_url || Object.values(ft.social).some(Boolean));
      const on = (k, d) => (st[k] == null ? d : !!st[k]);
      bar.innerHTML = `<b>Header &amp; footer</b>
        <label title="${headerSet ? 'Your logo or name and tagline at the very top' : 'Nothing is set up for the header yet'}"><input type="checkbox" id="fr-h" ${on('show_header', hv.enabled) ? 'checked' : ''} ${st.mode === 'text' ? 'disabled' : ''}> Header <small class="hint">${headerSet ? '(logo / name, tagline)' : '(not set up yet)'}</small></label>
        <label title="${footerSet ? 'Your message, social links and legal lines at the bottom' : 'Nothing is set up for the footer details yet'}"><input type="checkbox" id="fr-f" ${on('show_footer', ft.enabled) ? 'checked' : ''}> Footer details <small class="hint">${footerSet ? '(message, social links, legal)' : '(not set up yet)'}</small></label>
        <span class="hint">The unsubscribe link${fr.address ? ' and your address are' : ' is'} always included.</span> <a href="#/settings/general" class="hint">Edit in Settings</a>`;
      const set = (k) => (e) => { st[k] = +e.target.checked; changed(); if (view === 'write') renderPreview(); };
      $('#fr-h', host).onchange = set('show_header'); $('#fr-f', host).onchange = set('show_footer');
    }).catch(() => { bar.hidden = true; });
  }

  ta.oninput = () => { if (fmt() === 'code') { st.html = ta.value; changed(); } };
  ta.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); insert('  '); } };
  function insert(s) {
    if (code && fmt() === 'code') return code.insert(s);
    const a = ta.selectionStart, b = ta.selectionEnd;
    ta.setRangeText(s, a, b, 'end'); ta.focus(); ta.dispatchEvent(new Event('input'));
  }
  const setFormat = (f) => {
    const was = isWriter();
    if (f === 'builder' && !was && !(st.mode === 'html' && src === 'builder') && (st.html || '').trim() && !parseDoc(st.html) && !confirm('This email was written as HTML code. The builder will start a fresh layout (your code is not deleted until you edit in the builder). Continue?')) return;
    if (f === 'text' && !was && stripMarker(st.html || '').trim() && !confirm('Plain text keeps your subject but replaces the HTML design with plain words. Continue?')) return;
    chosen = true;
    if (f === 'text') { if (!was) Object.assign(st, compose(st.text || '', false)); src = 'code'; }
    else {
      if (was) { st.html = wRich() ? stripMarker(st.html) : ''; }                  // the light-formatting HTML becomes ordinary HTML you can keep editing
      st.mode = 'html'; src = f === 'builder' ? 'builder' : 'code';
    }
    if (f === 'code' && !(st.html || '').trim()) st.html = BOILERPLATE; // never start from an empty box
    sync(); if (src === 'builder') mountBuilder(); changed(); renderPreview();
    if (f === 'text') setTimeout(() => writer?.focus(), 50);
  };
  $('#ed-fmt', host).onclick = (e) => { const f = e.target.closest('[data-f]')?.dataset.f; if (f && f !== fmt()) setFormat(f); };
  $('#ed-choose', host).onclick = (e) => { const f = e.target.closest('[data-f]')?.dataset.f; if (f === 'upload') return $('#ed-upfile', host).click(); if (f) setFormat(f); };
  $('#ed-upfile', host).onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 1.5 * 1024 * 1024) return toast('That file is over 1.5 MB. Email HTML should be far smaller.', true);
    if (/\.(zip|docx?|pdf|png|jpe?g|gif)$/i.test(f.name)) return toast('Please choose an .html file.', true);
    st.html = await readText(f); setFormat('code'); toast('Loaded ' + f.name);
  };
  $('#ed-view', host).onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { view = v; store.set('editorView', v); sync(); if (v !== 'write') renderPreview(); } };
  $('#ed-dev', host).onclick = (e) => { const d = e.target.dataset.d; if (d) { device = d; sync(); renderPreview(); } };
  $('#ed-pane', host).onclick = (e) => { const p = e.target.dataset.p; if (p) { pane = p; sync(); renderPreview(); } };
  $('#ed-who', host).onchange = (e) => { contactId = e.target.value; renderPreview(); };
  $('#ed-merge', host).onchange = (e) => { if (e.target.value) insert(e.target.value); e.target.value = ''; };
  $('#ed-blocks', host).onclick = (e) => {
    const b = e.target.dataset.b; if (!b) return;
    if (b === 'bold' || b === 'link') {
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      insert(b === 'bold' ? `<strong>${sel || 'bold text'}</strong>` : `<a href="https://example.com">${sel || 'link text'}</a>`);
    } else insert(BLOCKS[b]);
  };
  api('/contacts?limit=15').then((r) => { $('#ed-who', host).insertAdjacentHTML('beforeend', r.rows.map((c) => `<option value="${c.id}">${esc(c.email)}</option>`).join('')); }).catch(() => {});

  const api_ = {
    refresh() { src = st.mode === 'html' && parseDoc(st.html) ? 'builder' : 'code'; sync(); if (src === 'builder') mountBuilder(); if (!opts.noSubject) { $('#ed-subject', host).value = st.subject; $('#ed-pre', host).value = st.preheader; if (opts.ab) $('#ed-subb', host).value = st.subject_b || ''; } renderPreview(); },
  };
  if (src === 'builder') mountBuilder();
  if (view !== 'write') renderPreview();
  return api_;
}

function spamBox(sp) {
  if (!sp) return '';
  const tone = { good: 'ok', review: 'warn', poor: 'err' }[sp.label];
  const word = { good: 'Low', review: 'Medium', poor: 'High' }[sp.label];
  return `<details class="ed-spam"><summary><span class="badge ${tone}">Spam score: ${word}</span> <span class="hint">(${sp.score} points, under 2.5 is good${sp.rules.length ? ', click for details' : ''})</span></summary>${sp.rules.map((r) => `<div class="warn" style="margin:4px 0 4px 16px">+${r.points} ${esc(r.why)} <span class="hint">${esc(r.fix)}</span></div>`).join('')}<div class="hint" style="margin-left:16px">An estimate of how spam filters may see this email, not a guarantee.</div></details>`;
}

let tplApi = null;
function templatePicker(st, editor, afterLoad) { return tplApi.picker(st, editor, afterLoad); }

// ---------- views ----------
const views = {};
const NAV = [['dashboard', '', 'Home'], ['campaigns', '', 'Campaigns'], ['contacts', '', 'Contacts'], ['forms', '', 'Signup forms'], ['templates', '', 'Templates'], ['automations', '', 'Automations'], ['deliverability', '', 'Deliverability'], ['inbox', '', 'Inbox'], ['settings', '', 'Settings']];
const main = $('#main');
NAV.splice(1, 0, ['clients', '', 'Clients']);
NAV.splice(3, 0, ['reports', '', 'Reports']);
NAV.splice(4, 0, ['calendar', '', 'Calendar']);
NAV.push(['analytics', '', 'Analytics']);
NAV.push(['surveys', '', 'Surveys']);
NAV.push(['texts', '', 'Texts']);
const NAV_GROUPS = [['', ['dashboard']], ['Engage', ['campaigns', 'texts', 'automations', 'calendar', 'inbox']], ['Audience', ['contacts', 'forms', 'surveys', 'templates']], ['Insights', ['analytics', 'reports', 'deliverability', 'transactional']], ['Workspace', ['clients']]];
NAV.push(['transactional', '', 'Transactional']);
const NAV_BY_ID = Object.fromEntries(NAV.map((n) => [n[0], n]));
{
  const link = ([id, , label]) => `<a data-id="${id}" href="#/${id}" title="${label}">${icon(id === 'dashboard' ? 'home' : id)}<span>${label}</span></a>`;
  const shut = store.get('navShut', []);
  $('#nav').innerHTML = NAV_GROUPS.map(([group, ids]) => (group ? `<button type="button" class="nav-label" data-group="${group}" aria-expanded="${!shut.includes(group)}">${group}${icon('chevronDown', 12)}</button>` : '')
    + ids.map((id) => NAV_BY_ID[id]).filter(Boolean).map(link).join('')).join('') + '<div class="nav-spacer"></div>' + (NAV_BY_ID.settings ? link(NAV_BY_ID.settings) : '');
  // a group can be folded away; the page you are on always stays in sight
  const paint = () => NAV_GROUPS.forEach(([group, ids]) => {
    if (!group) return;
    const open = $(`#nav [data-group="${group}"]`).getAttribute('aria-expanded') === 'true';
    ids.forEach((id) => { const a = $(`#nav a[data-id="${id}"]`); if (a) a.hidden = !open && !a.classList.contains('on'); });
  });
  window.__paintNav = paint;
  $('#nav').addEventListener('click', (e) => {
    const b = e.target.closest('[data-group]'); if (!b) return;
    b.setAttribute('aria-expanded', String(b.getAttribute('aria-expanded') !== 'true'));
    store.set('navShut', $$('#nav [data-group][aria-expanded="false"]').map((x) => x.dataset.group));
    paint();
  });
  paint();
}

// ---------- clients (workspaces): switcher, banner, manage page ----------
const CLIENT_COLORS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626'];
let CLIENTS = [];
const swatches = (sel) => `<div class="swatches">${CLIENT_COLORS.map((c) => `<button type="button" class="sw ${c === sel ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>`;
function bindSwatches(el) { $$('.sw', el).forEach((b) => b.onclick = () => { $$('.sw', el).forEach((x) => x.classList.toggle('on', x === b)); el.dataset.color = b.dataset.c; }); }
function switchClient(id) { setWs(id); history.replaceState(null, '', '#/'); location.reload(); }

// the Menu button of a narrow window: opens the full menu as a list, closes again after you choose something
{
  const mb = $('#menu-btn'), set = (on) => { document.body.classList.toggle('nav-open', on); mb.setAttribute('aria-expanded', String(on)); mb.innerHTML = icon(on ? 'x' : 'menu') + (on ? 'Close' : 'Menu'); };
  set(false);
  mb.onclick = () => set(!document.body.classList.contains('nav-open'));
  $('#nav').addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  window.addEventListener('hashchange', () => set(false));
  // the sidebar can shrink to icons
  const rb = $('#rail-btn'), rail = (on) => { document.body.classList.toggle('rail', on); store.set('rail', on); rb.innerHTML = icon('sidebar') + (on ? '' : 'Collapse'); rb.title = on ? 'Expand the menu' : 'Collapse the menu'; rb.setAttribute('aria-label', rb.title); };
  rb.onclick = () => rail(!document.body.classList.contains('rail'));
  rail(store.get('rail', false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
}

function applyClients(r) {
  CLIENTS = r.workspaces; if (String(r.current) !== WS) setWs(r.current);
  const cur = CLIENTS.find((c) => String(c.id) === WS) || CLIENTS[0];
  document.documentElement.style.setProperty('--client', cur.color);
  document.title = cur.name + ' · MailPilot';
  const live = CLIENTS.filter((c) => !c.archived).sort((x, y) => (y.pinned ? 1 : 0) - (x.pinned ? 1 : 0)), warn = live.some((c) => c.id !== cur.id && c.problems), reply = live.some((c) => c.id !== cur.id && c.replies);
  let box = $('#ws-switch');
  if (!box) { box = document.createElement('div'); box.id = 'ws-switch'; $('.brand').after(box); }
  box.innerHTML = `<button type="button" class="ws-btn" aria-haspopup="true"><i class="ws-dot"></i><span class="ws-name"><small>Working for</small><b>${esc(cur.name)}</b></span>${warn ? '<span class="ws-warn" title="Another client has a sign-in problem">!</span>' : reply ? '<span class="ws-warn info" title="A client replied to an approval request" aria-label="A client replied">' + icon('mail', 11) + '</span>' : ''}<span class="ws-caret">▾</span></button>
    <div class="ws-menu" hidden>${live.length > 6 ? '<input class="ws-find" type="search" placeholder="Find a client…" aria-label="Find a client" autocomplete="off">' : ''}<div class="ws-list">${live.map((c) => `<button type="button" data-ws="${c.id}" data-n="${esc(c.name.toLowerCase())}" class="${c.id === cur.id ? 'on' : ''}"><i class="ws-dot" style="background:${esc(c.color)}"></i><span>${c.pinned ? `${icon('star', 12)} ` : ''}${esc(c.name)}</span>${c.problems ? `<em class="ws-bad">${icon('alert', 12)} sign-in problem</em>` : c.replies ? `<em class="ws-rep">${icon('mail', 12)} ${c.replies} ${c.replies > 1 ? 'replies' : 'reply'}</em>` : `<em>${c.contacts} contacts</em>`}</button>`).join('')}</div><hr>
    <button type="button" class="adm" data-act="rename">${icon('edit')} Rename “${esc(cur.name)}”…</button><button type="button" class="adm" data-act="new">${icon('plus')} New client</button><button type="button" data-act="manage">${icon('settings')} Manage clients</button></div>`;
  const menu = $('.ws-menu', box), find = $('.ws-find', box);
  $('.ws-btn', box).onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; if (!menu.hidden && find) { find.value = ''; $$('[data-ws]', menu).forEach((x) => { x.hidden = false; }); setTimeout(() => find.focus(), 20); } };
  if (find) { find.onclick = (e) => e.stopPropagation(); find.oninput = () => { const q = find.value.trim().toLowerCase(); $$('[data-ws]', menu).forEach((x) => { x.hidden = !!q && !x.dataset.n.includes(q); }); }; find.onkeydown = (e) => { if (e.key === 'Enter') { const f = $$('[data-ws]', menu).find((x) => !x.hidden); if (f) f.click(); } }; }
  menu.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    menu.hidden = true;
    if (b.dataset.ws) { if (b.dataset.ws !== WS) switchClient(b.dataset.ws); }
    else if (b.dataset.act === 'rename') {
      const n = prompt('New name for this client:', cur.name), name = (n || '').trim();
      if (name && name !== cur.name) api('/workspaces/' + cur.id, 'PUT', { name }).then(() => { toast('Renamed'); return loadClients(); }).catch((x) => toast(x.message));
    }
    else if (b.dataset.act === 'new') newClientModal();
    else if (b.dataset.act === 'manage') location.hash = '#/clients';
  };
}
async function loadClients() {
  try { applyClients(await api('/workspaces')); } catch { /* the switcher keeps its last state */ }
}
document.addEventListener('click', (e) => { const m = $('.ws-menu'); if (m && !m.hidden && !e.target.closest('#ws-switch')) m.hidden = true; });
document.addEventListener('keydown', (e) => { const m = $('.ws-menu'); if (e.key === 'Escape' && m && !m.hidden) { m.hidden = true; $('.ws-btn')?.focus(); } });
// things that act as buttons without being one must answer Enter and Space too
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || (e.key !== 'Enter' && e.key !== ' ') || !e.target.matches?.('[role="button"]:not(button):not(a)')) return;
  e.preventDefault(); e.target.click();
});

let clApi = null;
let settingsApi = null;
function newClientModal() { if (ownerOnly()) return; return clApi.newClient(); }
loadClients();

// ---------- theme (auto / light / dark) ----------
const THEMES = ['auto', 'light', 'dark'];
const getTheme = () => { try { return localStorage.getItem('mp_theme') || 'auto'; } catch { return 'auto'; } };
function applyTheme(t) {
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
  try { localStorage.setItem('mp_theme', t); } catch {}
  const b = $('#theme-btn'); if (b) { b.innerHTML = icon({ auto: 'auto', light: 'sun', dark: 'moon' }[t]); b.dataset.tip = 'Theme: ' + t; b.setAttribute('aria-label', `Theme: ${t}. Change theme`); }
}
const cycleTheme = () => applyTheme(THEMES[(THEMES.indexOf(getTheme()) + 1) % THEMES.length]);
applyTheme(getTheme());
{
  const bar = $('#topbar'), menu = createMenu();
  const make = (id, cls, html, label, fn) => { const b = document.createElement('button'); b.id = id; b.type = 'button'; b.className = cls; b.innerHTML = html; if (label) b.setAttribute('aria-label', label); b.onclick = fn; bar.append(b); return b; };
  make('qs-btn', 'qs', `${icon('search')}<span>Search or jump to…</span><span class="kbd">Ctrl K</span>`, 'Search', () => openPalette());
  make('new-btn', 'primary', `${icon('plus')}<span>Create</span>`, 'Create', (e) => {
    e.stopPropagation();
    menu(e.currentTarget, [
      [`${icon('campaigns')} Email campaign`, () => go('#/campaign/new')], [`${icon('mail')} One quick email`, () => composeModal()],
      [`${icon('texts')} Text message`, () => go('#/texts')], [`${icon('automations')} Automation`, () => go('#/automations')],
      [`${icon('upload')} Import contacts`, () => importModal()], [`${icon('forms')} Signup form`, () => go('#/forms')],
      [`${icon('clients')} Client`, () => newClientModal()],
    ]);
  });
  const wrap = document.createElement('span'); wrap.className = 'bell-wrap'; bar.append(wrap);
  const bell = make('bell-btn', 'ghost icon', icon('bell'), 'Notifications', (e) => { e.stopPropagation(); notifications(e.currentTarget); }); wrap.append(bell);
  make('theme-btn', 'ghost icon', '', 'Theme', cycleTheme);
  applyTheme(getTheme());
}
// ---- notifications: the same alerts as the banner, one click away from anywhere
let alertList = [];
function notifications(anchor) {
  const open = $('#notif'); if (open) return open.remove();
  const el = document.createElement('div'); el.id = 'notif'; el.className = 'pop'; el.style.cssText = 'width:320px;max-width:92vw';
  el.innerHTML = '<div class="pop-head">Notifications</div>' + (alertList.length ? alertList.map((a) => `<a class="pop-item" style="height:auto;padding:8px;align-items:flex-start" href="#/${a.kind === 'sending_paused' ? 'deliverability' : 'settings'}">${icon('alert')}<span><b>${esc(a.name)}</b><br><span class="hint">${esc(a.message || (a.level === 'error' ? 'Sign-in failed. Sending is paused.' : ''))}</span></span></a>`).join('') : '<p class="hint" style="padding:4px 8px 8px">Nothing needs you right now.</p>');
  document.body.append(el);
  const r = anchor.getBoundingClientRect(); el.style.top = r.bottom + 6 + 'px'; el.style.right = Math.max(8, innerWidth - r.right) + 'px';
  const off = (e) => { if (e.type === 'keydown' ? e.key !== 'Escape' : (el.contains(e.target) && !e.target.closest('a'))) return; el.remove(); document.removeEventListener('click', off); document.removeEventListener('keydown', off); };
  document.addEventListener('click', off); document.addEventListener('keydown', off);
}
// ---- breadcrumbs: group, section and (on a detail page) the thing itself, read from its heading
const PARENT = { campaign: 'campaigns', automation: 'automations', form: 'forms', survey: 'surveys', text: 'texts', client: 'clients' };
function crumbs() {
  const [, name = 'dashboard', ...rest] = location.hash.slice(1).split('/');
  const id = PARENT[name] || (NAV_BY_ID[name] ? name : 'dashboard'), item = NAV_BY_ID[id], group = NAV_GROUPS.find((g) => g[1].includes(id))?.[0];
  const sep = icon('chevronRight', 12);
  let detail = PARENT[name] || (rest.length && id !== 'settings') ? ($('#cs-title', main)?.value || $('h1', main)?.textContent || '').trim().slice(0, 60) : '';
  if (detail === item?.[2]) detail = '';
  $('#crumbs').innerHTML = (group ? `<span>${group}</span>${sep}` : '') + (detail ? `<a href="#/${id}">${item[2]}</a>${sep}<b>${esc(detail)}</b>` : `<b>${item ? item[2] : 'Home'}</b>`);
}
let crumbTimer;
new MutationObserver(() => { clearTimeout(crumbTimer); crumbTimer = setTimeout(crumbs, 60); }).observe(main, { childList: true, subtree: true });
$('#toast').setAttribute('aria-live', 'polite');

// ---------- quick search / jump (Ctrl+K or /) ----------
async function openPalette() {
  if ($('#pal')) return;
  const back = document.createElement('div'); back.id = 'pal'; back.className = 'back pal-back';
  back.innerHTML = `<div class="modal pal" role="dialog" aria-modal="true" aria-label="Quick search"><input id="pal-q" placeholder="Jump to a page, campaign, contact or client…" autocomplete="off" aria-label="Search"><div id="pal-r" role="listbox"></div><div class="hint" style="padding:8px 12px">↑↓ to choose · Enter to open · Esc to close</div></div>`;
  document.body.append(back);
  const opener = document.activeElement, input = $('#pal-q', back), list = $('#pal-r', back);
  const close = () => { document.removeEventListener('keydown', onKey, true); back.remove(); try { opener?.focus?.(); } catch {} };
  let camps = [], contacts = [], idx = 0, shown = [];
  api('/campaigns').then((r) => { camps = r; draw(); }).catch(() => {});
  const ACTIONS = [
    ['New campaign', () => go('#/campaign/new'), 'plus'], ['Send one quick email', () => composeModal(), 'mail'], ['Import contacts', () => importModal(), 'upload'],
    ['New client', () => newClientModal(), 'clients'], ['Change theme', () => cycleTheme(), 'sun'], ['Take the tour', () => window.startMailPilotTour?.(), 'help'],
  ];
  const norm = (x) => String(x || '').toLowerCase();
  const score = (txt, q) => { const t = norm(txt); if (!q) return 1; if (t.startsWith(q)) return 3; if (t.includes(' ' + q)) return 2.5; if (t.includes(q)) return 2; return 0; };
  function items(q) {
    q = norm(q).trim();
    const out = [];
    const add = (group, ic, label, sub, fn) => out.push({ group, ic, label, sub, fn });
    for (const [id, , label] of NAV) if (score(label, q)) add('Go to', icon(id === 'dashboard' ? 'home' : id), label, '', () => go('#/' + id));
    for (const [label, fn, ic] of ACTIONS) if (score(label, q)) add('Do', icon(ic), label, '', fn);
    for (const c of CLIENTS.filter((x) => !x.archived)) if (score(c.name, q) && String(c.id) !== WS) add('Switch client', icon('clients'), c.name, c.replies || c.problems ? 'needs you' : '', () => switchClient(c.id));
    if (q) {
      for (const c of camps.filter((x) => score(x.name, q) || score(x.subject, q)).slice(0, 6)) add('Campaigns', icon('campaigns'), c.name, `${c.status} · ${c.subject || ''}`, () => go((['draft', 'scheduled'].includes(c.status) ? '#/campaign/edit/' : '#/campaign/') + c.id));
      for (const c of contacts.slice(0, 6)) add('Contacts', icon('user'), c.email, `${c.first_name || ''} ${c.last_name || ''}`.trim(), () => editContact(c));
    }
    return out.sort((x, y) => 0).slice(0, 24);
  }
  function draw() {
    shown = items(input.value); idx = Math.min(idx, Math.max(0, shown.length - 1));
    let last = '';
    list.innerHTML = shown.map((it, i) => `${it.group !== last ? `<div class="pal-g">${(last = it.group)}</div>` : ''}<div class="pal-i ${i === idx ? 'on' : ''}" role="option" data-i="${i}"><span>${it.ic || '•'}</span><div><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</div></div>`).join('') || '<div class="hint" style="padding:14px">Nothing found.</div>';
    $('.pal-i.on', list)?.scrollIntoView({ block: 'nearest' });
  }
  const run = (i) => { const it = shown[i]; if (!it) return; close(); setTimeout(it.fn, 20); };
  const find = debounce(async () => { const q = input.value.trim(); if (q.length < 2) { contacts = []; draw(); return; } try { contacts = (await api('/contacts?limit=6&q=' + encodeURIComponent(q))).rows; } catch { contacts = []; } draw(); }, 200);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') e.preventDefault();   // the search box is the only stop: the arrows choose
    else if (e.key === 'ArrowDown') { e.preventDefault(); idx = Math.min(shown.length - 1, idx + 1); draw(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); idx = Math.max(0, idx - 1); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(idx); }
  };
  document.addEventListener('keydown', onKey, true);
  input.oninput = () => { idx = 0; draw(); find(); };
  list.onclick = (e) => { const el = e.target.closest('[data-i]'); if (el) run(+el.dataset.i); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  draw(); input.focus();
}
document.addEventListener('keydown', (e) => {
  const typing = /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) { e.preventDefault(); openPalette(); }
});

// ---------- keep campaign drafts safe: autosave ----------
window.__campDirty = null; window.__campFlush = null;
for (const ev of ['input', 'change']) main.addEventListener(ev, (e) => { if (window.__campDirty && !e.target.matches('#test-to, input[type=file], #ap-url, #ex-file')) window.__campDirty(); }, true);
window.addEventListener('beforeunload', (e) => { if (window.__campPending) { e.preventDefault(); e.returnValue = ''; } });

let navToken = 0; // bumps on every navigation so late/background work can tell the user has moved on
async function route() {
  try { window.__campFlush?.(); } catch {}
  try { window.__autoFlush?.(); } catch {}
  window.__autoFlush = null;
  window.__campDirty = null; window.__campFlush = null; window.__campPending = false;
  clearTimers();
  try { window.__viewCleanup?.(); } catch {}
  window.__viewCleanup = null;
  const my = ++navToken;
  const [, name = 'dashboard', ...rest] = location.hash.slice(1).split('/');
  setTimeout(() => { window.__paintNav?.(); crumbs(); }, 0);
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.id === (name === 'campaign' ? 'campaigns' : name === 'automation' ? 'automations' : name === 'form' ? 'forms' : name === 'survey' ? 'surveys' : name === 'text' ? 'texts' : name === 'client' ? 'clients' : name)));
  const v = views[name] || views.dashboard;
  main.innerHTML = skeleton(); main.classList.remove('view-in');
  try { await loadRefs(); if (my !== navToken) return; await v(...rest); } catch (e) { if (my === navToken) { main.innerHTML = `<div class="card state-error" role="alert"><h2>${icon('alert')} This page could not load</h2><p>${esc(e.message)}</p><button type="button" id="retry">${icon('refresh')} Try again</button></div>`; $('#retry').onclick = route; } }
  if (my === navToken) main.classList.add('view-in');
  if (my === navToken) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const go = (h) => { location.hash = h; };

// Dashboard
// Campaigns list
initTransactional({ $, $$, esc, toast, guard, api, modal, main, go, dt, views, nav: () => navToken, store, debounce });
initCampaigns({ $, $$, esc, toast, guard, api, modal, main, go, dt, pct, every, nav: () => navToken, debounce, dupCampaign, campToTemplate, lockedEditModal, views, store });

// Campaign editor (3 steps)
views.campaign = async (a, b) => {
  if (a && a !== 'new' && a !== 'edit') {
    if (b === 'analysis') {
      const an = await analysisView(a);
      if (['sending', 'scheduled', 'paused'].includes(an)) every(() => analysisView(a, true).catch(() => {}), 6000);
      return;
    }
    const st = await reportView(a);
    if (['sending', 'scheduled', 'paused'].includes(st)) every(() => reportView(a, true).catch(() => {}), 4000); // one timer, cleared on navigation
    return;
  }
  const id = a === 'edit' ? b : null;
  const df = id ? null : await api('/defaults').catch(() => ({}));
  let c = id ? await api('/campaigns/' + id) : { name: '', account_id: (df.account_id && cache.accounts.some((x) => x.id === df.account_id) ? df.account_id : cache.accounts[0]?.id) || '', subject: '', subject_b: '', preheader: '', mode: 'html', html: '', text: '', audience: { lists: [] }, track_opens: df.track_opens ?? 1, track_clicks: df.track_clicks ?? 1, utm_on: df.utm_on ? 1 : 0, utm_source: df.utm_source || '', utm_medium: df.utm_medium || '', reply_mode: df.reply_mode || '', reply_to: df.reply_to || '' };
  // a campaign that has been sent, or is sending, has nothing to edit: show its report
  if (id && !['draft', 'scheduled'].includes(c.status)) { history.replaceState(null, '', '#/campaign/' + id); return views.campaign(id); }
  c.audience ||= { lists: [] }; c.audience.lists ||= [];
  // the chosen account's extra From addresses (Settings → the account → More From addresses)
  const extraFroms = () => String(cache.accounts.find((a) => a.id == c.account_id)?.from_extra || '').split('\n').map((l) => l.trim()).filter(Boolean)
    .map((line) => ({ line, email: (line.match(/<([^<>]*)>$/)?.[1] ?? line).trim().toLowerCase() }));
  let step = 1, cid = id, editor = null, count_ = null;
  const menu = createMenu();
  const save = async () => {
    if (!c.name.trim()) c.name = c.subject || 'Untitled campaign';
    if (cid) await api('/campaigns/' + cid, 'PUT', c); else { cid = (await api('/campaigns', 'POST', c)).id; if (/#\/campaign\/new/.test(location.hash)) history.replaceState(null, '', '#/campaign/edit/' + cid); }
  };
  // ---- autosave: changes are kept a couple of seconds after you stop typing, and when you leave the page
  let dirty = false, statusText = '';
  const status = (t, bad) => { statusText = t; const el = $('#cs-status'); if (el) { el.textContent = t; el.classList.toggle('bad', !!bad); } };
  const worthSaving = () => !!(cid || (c.subject || '').trim() || (c.html || '').trim() || (c.text || '').trim() || (c.name || '').trim());
  const doSave = async () => {
    if (!dirty || !worthSaving()) return;
    dirty = false; window.__campPending = false; status('Saving…');
    try { await save(); status('Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); }
    catch (e) { dirty = true; window.__campPending = true; status('Not saved yet: ' + e.message, true); }
  };
  const autosave = debounce(doSave, 2000);
  window.__campDirty = () => { dirty = true; window.__campPending = true; status('Unsaved changes…'); autosave(); };
  window.__campFlush = () => { if (dirty) doSave(); };
  const num = (n) => Number(n || 0).toLocaleString();
  const audienceNames = () => c.audience.all ? ['All subscribed contacts'] : [
    ...cache.lists.filter((l) => c.audience.lists.includes(l.id)).map((l) => l.name),
    ...cache.segments.filter((g) => (c.audience.segments || []).includes(g.id)).map((g) => g.name)];
  const written = () => !!(c.subject && (stripMarker(c.html || '').trim() || (c.text || '').trim()));
  // the three steps, each with a tick when it is done and a line saying what is in it
  const paintSteps = () => {
    const box = $('.cw-steps'); if (!box) return;
    const who = audienceNames();
    const info = [
      ['Audience', who.length ? who.join(', ') : 'Choose who gets it', !!(c.account_id && who.length)],
      ['Content', c.subject || 'Write the email', written()],
      ['Review and send', c.status === 'scheduled' && c.scheduled_at ? 'Scheduled for ' + dt(c.scheduled_at) : 'Check, test, schedule', false],
    ];
    $$('button', box).forEach((b, i) => {
      const [label, sub, done] = info[i];
      b.classList.toggle('done', done); b.classList.toggle('on', step === i + 1);
      if (step === i + 1) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
      b.innerHTML = `<span class="cw-n">${done && step !== i + 1 ? icon('check', 14, 'Done') : i + 1}</span><span class="cw-t"><b>${label}</b><small>${esc(sub)}</small></span>`;
    });
  };
  const goStep = guard(async (n) => { if (n === step) return; await save().catch(() => {}); step = n; render(); window.scrollTo(0, 0); });
  const render = () => {
    main.innerHTML = `<div class="page-head cw-head"><div class="cw-title"><input id="cs-title" class="h1-edit" maxlength="120" value="${esc(c.name)}" placeholder="${cid ? 'Untitled campaign' : 'Name your campaign'}" aria-label="Campaign name (click to rename)" title="Click to rename"><div class="cw-meta"><span class="badge ${esc(c.status || 'draft')}">${esc(c.status || 'draft')}</span><span id="cs-status" aria-live="polite">${esc(statusText)}</span></div></div><div class="row">${cid ? `<button type="button" id="cs-more" class="icon" aria-haspopup="menu" aria-label="More actions" title="Duplicate, save as template, delete">${icon('more')}</button>` : ''}<button type="button" id="cs-save">Save draft</button></div></div>
    <div class="steps cw-steps" role="group" aria-label="Campaign steps">${[1, 2, 3].map((n) => `<button type="button" data-s="${n}"></button>`).join('')}</div><div id="step"></div>`;
    $('#cs-title').oninput = (e) => { c.name = e.target.value; const n = $('#f-title'); if (n) n.value = c.name; window.__campDirty?.(); };
    $('#cs-title').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } };
    $('#cs-save').onclick = guard(async () => { await save(); toast('Draft saved'); });
    $('#cs-more')?.addEventListener('click', (e) => {
      e.stopPropagation();
      menu(e.currentTarget, [
        [`${icon('copy')} Duplicate`, guard(async () => { await save(); await dupCampaign(cid); })],
        [`${icon('templates')} Save as template`, guard(async () => { await save(); await campToTemplate({ ...c, id: cid }); })],
        [`${icon('trash')} Delete…`, guard(() => delCampaign(cid, c.name || 'this campaign', () => go('#/campaigns'))), true],
      ]);
    });
    $$('.cw-steps button').forEach((b) => b.onclick = () => goStep(+b.dataset.s));
    paintSteps();
    [stepSetup, stepWrite, stepSend][step - 1]($('#step'));
  };
  function stepSetup(el) {
    if (!cache.accounts.some((x) => x.id == c.account_id) && cache.accounts.length) c.account_id = cache.accounts[0].id; // the box shows the first account, so use it
    const pick = (kind, x, on, n, key = '') => `<button type="button" class="cw-pick ${on ? 'on' : ''}" aria-pressed="${on}" data-id="${x.id}"${key ? ` data-k="${key}"` : ''}><span class="cw-box">${icon('check', 12)}</span><span class="cw-pn">${kind}${esc(x.name)}</span>${n == null ? '' : `<span class="cw-pc">${num(n)}</span>`}</button>`;
    const exOpen = (c.audience.excludeLists || []).length || (c.audience.excludeSegments || []).length;
    el.innerHTML = `<div class="cw-cols"><div class="cw-main">
    <section class="cw-panel" id="f-name"><h2>Details</h2><div class="two"><div class="field"><label for="f-title">Campaign name</label><input id="f-title" maxlength="120" value="${esc(c.name)}" placeholder="e.g. Spring newsletter"><div class="hint">Only you see this.</div></div>
      <div class="field"><label for="f-acc">Send from</label><select id="f-acc">${cache.accounts.length ? cache.accounts.map((a) => `<option value="${a.id}" ${a.id == c.account_id ? 'selected' : ''}>${esc(a.name)} (${esc(a.from_email || 'test sink')})</option>`).join('') : '<option value="">No accounts yet</option>'}</select>
      ${cache.accounts.length ? '' : '<div class="hint"><a href="#/settings">Add a sending account in Settings first.</a></div>'}</div></div><div class="field" id="f-from-box"></div></section>
    <section class="cw-panel"><h2>Who should receive it?</h2>
      <label class="cw-all"><input type="checkbox" id="f-all" ${c.audience.all ? 'checked' : ''}> <span>Send to <b>all</b> subscribed contacts</span></label>
      <div class="cw-choose ${c.audience.all ? 'off' : ''}">
      ${cache.lists.length ? `<h3>Lists</h3><div class="cw-picks" id="f-lists">${cache.lists.map((l) => pick('', l, c.audience.lists.includes(l.id), l.subscribed)).join('')}</div>` : `<p class="hint">You have no lists yet. <a href="#/contacts">Import contacts</a> first.</p>`}
      ${cache.segments.length ? `<h3>Segments <span class="hint">contacts matching rules, e.g. “opened recently”</span></h3><div class="cw-picks" id="f-segs">${cache.segments.map((g) => pick('', g, (c.audience.segments || []).includes(g.id), g.count)).join('')}</div>` : ''}</div>
      ${cache.lists.length || cache.segments.length ? `<details class="cw-more" ${exOpen ? 'open' : ''}><summary>Exclude some contacts</summary><div class="cw-picks" id="f-ex">${cache.lists.map((l) => pick('Not in ', l, (c.audience.excludeLists || []).includes(l.id), null, 'excludeLists')).join('')}${cache.segments.map((g) => pick('Not ', g, (c.audience.excludeSegments || []).includes(g.id), null, 'excludeSegments')).join('')}</div></details>` : ''}
      <div class="field cw-tags"><label for="f-tags">Only contacts with these tags <span class="hint">(optional, comma-separated)</span></label><input id="f-tags" value="${esc((c.audience.tags || []).join(', '))}"></div></section></div>
    <aside class="cw-side"><div class="cw-panel cw-count"><span class="cw-label">Estimated recipients</span><div id="f-count" aria-live="polite"><b>…</b></div>
      <div id="f-chosen"></div><p class="hint">Unsubscribed and bounced contacts are always skipped.</p>
      <button type="button" class="primary" id="next">Next: write the email ${icon('chevronRight', 14)}</button></div></aside></div>`;
    const chosen = () => { const who = audienceNames(); $('#f-chosen', el).innerHTML = who.length ? `<ul>${who.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : '<p class="hint">Nothing chosen yet. Tick a list or segment.</p>'; };
    let seq = 0;
    const count = debounce(guard(async () => { const mine = ++seq; const r = await api('/audience/count', 'POST', c.audience); if (mine !== seq) return; count_ = r.count; $('#f-count', el).innerHTML = `<b>${num(r.count)}</b><span>subscribed contact${r.count === 1 ? '' : 's'}</span>`; }), 200);
    const changed = () => { $('#f-count', el).classList.add('busy'); count(); setTimeout(() => $('#f-count', el)?.classList.remove('busy'), 450); chosen(); paintSteps(); };
    count(); chosen();
    const drawFrom = () => {
      const acc = cache.accounts.find((a) => a.id == c.account_id), more = extraFroms();
      if (c.from_addr && !more.some((f) => f.email === c.from_addr)) c.from_addr = '';
      const box = $('#f-from-box', el); box.hidden = !more.length;
      box.innerHTML = more.length ? `<label for="f-from">From address</label><select id="f-from"><option value="">${esc(acc.from_email)} (usual)</option>${more.map((f) => `<option value="${esc(f.email)}" ${f.email === c.from_addr ? 'selected' : ''}>${esc(f.line)}</option>`).join('')}</select>` : '';
      $('#f-from', el)?.addEventListener('change', (e) => { c.from_addr = e.target.value; });
    };
    drawFrom();
    $('#f-title', el).oninput = (e) => { c.name = e.target.value; $('#cs-title').value = c.name; };
    $('#f-acc', el).onchange = (e) => { c.account_id = +e.target.value; drawFrom(); paintSteps(); };
    const toggleIn = (key) => (e) => {
      const b = e.target.closest('.cw-pick'); if (!b) return;
      const n = +b.dataset.id, k = b.dataset.k || key, s = new Set(c.audience[k] || []);
      s.has(n) ? s.delete(n) : s.add(n); c.audience[k] = [...s];
      b.classList.toggle('on', s.has(n)); b.setAttribute('aria-pressed', s.has(n));
      window.__campDirty?.(); changed();
    };
    $('#f-lists', el)?.addEventListener('click', toggleIn('lists'));
    $('#f-segs', el)?.addEventListener('click', toggleIn('segments'));
    $('#f-ex', el)?.addEventListener('click', toggleIn());
    $('#f-all', el).onchange = (e) => { c.audience.all = e.target.checked; $('.cw-choose', el).classList.toggle('off', e.target.checked); changed(); };
    $('#f-tags', el).oninput = (e) => { c.audience.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); changed(); };
    $('#next', el).onclick = guard(async () => { if (!c.account_id) throw new Error('Choose a sending account.'); await save(); step = 2; render(); });
  }
  function stepWrite(el) {
    el.innerHTML = `<div class="cw-toolbar"><button type="button" id="tpl">${icon('templates')} Start from a template</button><button type="button" id="stpl" class="ghost">${icon('download')} Save as template</button></div><div id="ed"></div>
    <div class="cw-foot"><button type="button" id="back">${icon('chevronLeft', 14)} Back</button><button type="button" class="primary" id="next">Next: review and send ${icon('chevronRight', 14)}</button></div>`;
    editor = createEditor($('#ed', el), c, { chooser: true, ab: true, frame: true, getAccountId: () => c.account_id, onChange: () => { window.__campDirty?.(); paintSteps(); } });
    $('#tpl', el).onclick = templatePicker(c, editor, paintSteps);
    $('#stpl', el).onclick = guard(async () => { await save(); await campToTemplate({ ...c, id: cid }); });
    $('#back', el).onclick = () => { step = 1; render(); };
    $('#next', el).onclick = guard(async () => { await save(); step = 3; render(); window.scrollTo(0, 0); });
  }
  async function stepSend(el) {
    if (!el.firstChild) el.innerHTML = skeleton(5);
    const nAtt = cid ? (await api(`/attachments?scope=campaign&owner_id=${cid}`).catch(() => [])).length : 0;
    const prev = await api('/preview', 'POST', { mode: c.mode, subject: c.subject, subject_b: c.subject_b, preheader: c.preheader, html: c.html, text: c.text, show_header: c.show_header ?? undefined, show_footer: c.show_footer ?? undefined, account_id: c.account_id, attachments: nAtt, name: c.name, utm_on: c.utm_on, utm_source: c.utm_source, utm_medium: c.utm_medium, utm_campaign: c.utm_campaign });
    const cnt = (await api('/audience/count', 'POST', c.audience)).count;
    count_ = cnt;
    const acc = cache.accounts.find((a) => a.id == c.account_id);
    const ap0 = cid ? await api(`/campaigns/${cid}/approval`) : null;
    const needAppr = !!ap0?.required && ap0.state !== 'approved';
    const blocking = prev.warnings.some((w) => w.level === 'error') || !cnt || !acc || needAppr;
    const nine = (d) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(9, 0, 0, 0); return x; };
    const monday = (() => { const x = new Date(); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); x.setHours(9, 0, 0, 0); return x; })();
    const localIso = (x) => new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const picks = [['In 1 hour', new Date(Date.now() + 3600000)], ['Tomorrow 9:00', nine(1)], ['Monday 9:00', monday]];
    const reqAppr = !!ap0?.required;
    const mark = (lvl) => `<span class="cw-mark ${lvl}">${icon(lvl === 'ok' ? 'check' : lvl === 'err' ? 'x' : 'alert', 14, lvl === 'ok' ? 'Passed' : lvl === 'err' ? 'Problem' : 'Warning')}</span>`;
    const check = (lvl, html) => `<li>${mark(lvl)}<div>${html}</div></li>`;
    const row = (k, v, to, label) => `<div class="cw-row"><dt>${k}</dt><dd>${v}</dd><button type="button" class="small ghost" data-goto="${to}">${label}</button></div>`;
    const bad = (t) => `<span class="cw-bad">${t}</span>`;
    el.innerHTML = `<div class="cw-cols"><div class="cw-main">${reqAppr ? '<section class="cw-panel" id="appr"></section>' : ''}
      <section class="cw-panel"><h2>Summary</h2><dl class="cw-sum">
        ${row('To', `${cnt ? `<b>${num(cnt)} ${cnt === 1 ? 'recipient' : 'recipients'}</b>` : bad('Nobody yet')}<span class="hint">${esc(audienceNames().join(', '))}</span>`, 1, 'Change')}
        ${row('From', `<b>${esc(acc?.name || 'No account chosen')}</b>${acc?.from_email ? `<span class="hint">${esc(c.from_addr || acc.from_email)}</span>` : ''}`, 1, 'Change')}
        ${row('Subject', `<b>${c.subject ? esc(c.subject) : bad('None yet')}</b>${c.preheader ? `<span class="hint">${esc(c.preheader)}</span>` : ''}`, 2, 'Edit')}
        ${row('Format', `<b>${c.mode === 'text' ? 'Plain text' : 'HTML email'}</b>${c.subject_b ? '<span class="hint">A/B subject test</span>' : ''}`, 2, 'Edit')}</dl></section>
      <div id="smart"></div>
      <section class="cw-panel"><h2>Checklist</h2><ul class="cw-checks">
        ${check(acc ? 'ok' : 'err', `Sending from <b>${esc(acc?.name || 'nobody')}</b>`)}
        ${check(cnt ? 'ok' : 'err', `<b>${num(cnt)}</b> recipient${cnt === 1 ? '' : 's'}`)}
        ${prev.warnings.map((w) => check(w.level === 'ok' ? 'ok' : w.level === 'error' ? 'err' : 'warn', esc(w.msg))).join('')}
        ${check('ok', `Unsubscribe link ${/unsubscribe_url/.test(c.html + c.text) ? 'included' : 'added automatically'}`)}
        ${check({ good: 'ok', review: 'warn', poor: 'err' }[prev.spam.label], `Spam score: <b>${{ good: 'Low', review: 'Medium', poor: 'High' }[prev.spam.label]}</b> (${prev.spam.score} points)${prev.spam.rules.map((r) => `<div class="hint">+${r.points} ${esc(r.why)} ${esc(r.fix)}</div>`).join('')}`)}</ul>
        <div class="row"><button type="button" class="small" id="lk">${icon('link', 14)} Check links against blocklists</button>${c.mode === 'html' ? `<button type="button" class="small" id="im">${icon('image', 14)} Check pictures</button>` : ''}</div><div id="im-res" class="cw-res hint" aria-live="polite"></div><div id="lk-res" class="cw-res hint" aria-live="polite"></div></section>
      <section class="cw-panel"><h2>Send a test first</h2><div class="cw-inline"><input id="test-to" placeholder="you@example.com" aria-label="Send the test to" value="${esc(store.get('testTo', ''))}"><button type="button" id="test">${icon('send', 14)} Send test email</button></div><div class="hint">Separate several addresses with commas.</div></section>
      <details class="cw-panel cw-options" id="more"><summary><b>More options</b> <span class="hint">smart sending · tracking · attachments · replies${reqAppr ? '' : ' · client approval'}</span></summary><div class="cw-opt-body">
        <h3 class="mh">Smart sending</h3>${c.subject_b ? `<label class="cw-opt"><input type="checkbox" id="ab-auto" ${c.ab_auto ? 'checked' : ''}> <span><b>Auto-pick the winning subject.</b> Send A and B to a small test group, then send the better one to everyone else.</span></label>
        <p class="hint" id="ab-hint" style="${c.ab_auto ? '' : 'display:none'}"></p><div class="row" id="ab-opts" style="${c.ab_auto ? '' : 'display:none'}">Test group <select id="ab-pct" aria-label="Test group size">${[10, 20, 30, 50].map((v) => `<option ${v == (c.ab_pct || 20) ? 'selected' : ''} value="${v}">${v}%</option>`).join('')}</select> decide after <select id="ab-hrs" aria-label="Decide after">${[1, 2, 4, 8, 24].map((v) => `<option ${v == (c.ab_hours || 4) ? 'selected' : ''} value="${v}">${v} hour${v > 1 ? 's' : ''}</option>`).join('')}</select><span class="hint">Needs open tracking to be reachable; if no data, subject A wins.</span></div>` : '<div class="hint">Tip: add a “Subject B” in the editor to unlock automatic A/B testing.</div>'}
        <label class="cw-opt"><input type="checkbox" id="opt" ${c.send_optimized ? 'checked' : ''}> <span><b>Send time optimization.</b> Each contact gets the email at the hour they usually open, within the next 24 hours.</span></label>
        <div class="hint" id="opt-info"></div>
        <h3 class="mh">Tracking</h3><label class="cw-opt" ${c.mode === 'text' ? 'hidden' : ''}><input type="checkbox" id="t-o" ${c.track_opens ? 'checked' : ''}> <span>Track opens</span></label>
        <label class="cw-opt"><input type="checkbox" id="t-c" ${c.track_clicks ? 'checked' : ''}> <span>Track link clicks</span></label>
        <div class="hint">Tracking only works for recipients if your <a href="#/settings">public address</a> is reachable from the internet.</div>
        <hr><div id="extras"></div><hr><div id="replies"></div><hr><h2>Email headers</h2><p class="hint">Optional. Extra headers your provider or mail filters look for, one per line. Most campaigns need none.</p><textarea id="f-headers" rows="3" placeholder="X-Campaign-Group: spring" aria-label="Extra email headers">${esc(c.headers || '')}</textarea>${reqAppr ? '' : '<hr><div id="appr"></div>'}</div></details></div>
      <aside class="cw-side"><section class="cw-panel send-when"><h2>When should it go?</h2>
        <label class="cw-radio"><input type="radio" name="when" value="now" checked> <span><b>Send now</b></span></label><label class="cw-radio"><input type="radio" name="when" value="later"> <span><b>Schedule for later</b></span></label>
        <div class="chips" id="when-pick">${picks.map(([l], i) => `<button type="button" class="chip" data-p="${i}">${l}</button>`).join('')}</div>
        <input type="datetime-local" id="when-at" aria-label="Date and time to send" disabled><div class="hint">Your local time (${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)})</div>
        <button type="button" class="primary cw-go" id="go" ${blocking ? 'disabled' : ''}>${icon('send')} <span id="go-l">${needAppr ? 'Waiting for client approval' : `Send to ${num(cnt)} ${cnt === 1 ? 'recipient' : 'recipients'}`}</span></button>
        ${blocking && !needAppr ? '<div class="hint cw-bad">Fix the problems in the checklist first.</div>' : ''}
        <div class="hint">${acc ? `Pace: ${acc.per_minute || 30}/minute${acc.effective_cap ? `, max ${acc.effective_cap}/day today${acc.warmup ? ' (warm-up)' : ''}` : ''}${acc.effective_cap && cnt > acc.effective_cap ? '. <b>This will take several days</b>. It continues automatically while MailPilot is open.' : '.'} (Change in Settings.) ` : ''}Keep MailPilot open until the campaign finishes.</div>
        <button type="button" class="ghost small" id="back">${icon('chevronLeft', 14)} Back to the email</button></section></aside></div>`;
    $$('[data-goto]', el).forEach((a) => a.onclick = () => goStep(+a.dataset.goto));
    const whenLabel = () => { if (!needAppr) $('#go-l', el).textContent = $('[name=when]:checked', el).value === 'later' ? `Schedule for ${num(cnt)} ${cnt === 1 ? 'recipient' : 'recipients'}` : `Send to ${num(cnt)} ${cnt === 1 ? 'recipient' : 'recipients'}`; };
    $('#when-pick', el).onclick = (e) => { const d = picks[+e.target.closest('[data-p]')?.dataset.p]?.[1]; if (!d) return; $('[name=when][value=later]', el).checked = true; $('#when-at', el).disabled = false; $('#when-at', el).value = localIso(d); $$('#when-pick .chip', el).forEach((x) => x.classList.toggle('on', x === e.target.closest('[data-p]'))); whenLabel(); };
    const drawApproval = (info) => {
      const box = $('#appr', el);
      const st = info.state, last = info.rounds[0], who = esc(info.client || 'your client');
      const local = /localhost|127\.0\.0\.1/.test(info.link);
      const chips = { pending: ['wait', 'clock', `Waiting for ${who} to review`], approved: ['good', 'check', `Approved by ${esc(last?.reviewer)} · ${dt(last?.decided_at)}`], changes: ['warn', 'edit', `Changes requested by ${esc(last?.reviewer)} · ${dt(last?.decided_at)}`], stale: ['warn', 'alert', 'Edited after approval. It needs approval again'] };
      const chip = chips[st] || chips.pending;
      const mail = info.link ? `mailto:?subject=${encodeURIComponent('Please review: ' + (c.subject || c.name))}&body=${encodeURIComponent('Hi,\n\nPlease review this email and approve it, or tell me what you would like changed:\n' + info.link + '\n\nNothing is sent until you approve.\n\nThanks')}` : '';
      if (!info.required) {
        box.innerHTML = `<h2>Client approval <span class="badge">optional</span></h2><p>Want ${who} to sign off first? Send them a private link to see this exact email. <b>It cannot be sent until they approve</b>, and if you change anything afterwards they will need to approve again.</p>
          <div class="row"><button type="button" class="primary" id="ap-req">Send for ${who}’s approval</button></div>`;
      } else {
        box.innerHTML = `<h2>Client approval</h2><div class="ap-chip ${chip[0]}">${icon(chip[1], 14)} ${chip[2]}</div>
          ${last?.comment ? `<blockquote class="ap-q">“${esc(last.comment)}”</blockquote>` : ''}
          ${st === 'changes' ? '<p class="hint">Make the changes in step 2, then send it for approval again.</p>' : ''}
          ${st === 'stale' ? '<p class="hint">Send it for approval again, or put your change back to restore the approval.</p>' : ''}
          ${st === 'approved' ? '<p class="hint">If you edit the email, the subject, the audience or the sender after this, the approval is withdrawn and they will need to approve again.</p>' : ''}
          <div class="field"><label>Private review link <span class="hint">(send this to ${who})</span></label><div class="row"><input id="ap-url" readonly value="${esc(info.link)}" style="flex:1;min-width:220px"><button type="button" class="primary" id="ap-copy">Copy</button><a class="btn" href="${esc(info.link)}" target="_blank" rel="noopener">${icon('external', 14)} Open as client</a><a class="btn" href="${esc(mail)}">${icon('mail', 14)} Email it</a></div></div>
          ${local ? '<p class="hint cw-warn">This link only works on this computer for now. Once MailPilot is online at a public address (Settings → General → Compliance & tracking → Public web address), your client can open it.</p>' : ''}
          <div class="row">${['changes', 'stale'].includes(st) ? '<button type="button" class="primary" id="ap-req">Send for approval again</button>' : ''}${st !== 'approved' ? '<button type="button" id="ap-manual">Mark as approved (outside MailPilot)</button>' : ''}<button type="button" id="ap-renew">New link</button><button type="button" class="danger" id="ap-off">Stop requiring approval</button></div>
          ${info.rounds.length > 1 ? `<details style="margin-top:12px"><summary class="hint">History (${info.rounds.length} rounds)</summary><ul class="ap-hist">${info.rounds.map((r) => `<li><b>Round ${r.round}</b> · ${r.status === 'approved' ? 'approved' : r.status === 'changes' ? 'changes requested' : 'waiting'}${r.decided_at ? ` by ${esc(r.reviewer)} · ${dt(r.decided_at)}` : ` · sent ${dt(r.requested_at)}`}${r.comment ? `<div class="hint">${esc(r.comment)}</div>` : ''}</li>`).join('')}</ul></details>` : ''}`;
      }
      const again = () => stepSend(el);
      $('#ap-req', box)?.addEventListener('click', guard(async () => { await save(); await api(`/campaigns/${cid}/approval`, 'POST', { action: 'request' }); toast('Ready. Copy the link and send it to your client'); again(); }));
      $('#ap-copy', box)?.addEventListener('click', () => { navigator.clipboard?.writeText(info.link); toast('Link copied'); });
      $('#ap-manual', box)?.addEventListener('click', guard(async () => { const n = prompt('Optional note for your records, e.g. “Approved by phone on 12 Nov”:', ''); if (n === null) return; await save(); await api(`/campaigns/${cid}/approval`, 'POST', { action: 'manual', note: n }); again(); }));
      $('#ap-renew', box)?.addEventListener('click', guard(async () => { if (confirm('The old link will stop working. Make a new one?')) { await api(`/campaigns/${cid}/approval`, 'POST', { action: 'renew' }); again(); } }));
      $('#ap-off', box)?.addEventListener('click', guard(async () => { if (confirm('Stop requiring approval? The client link will stop working and you will be able to send without it.')) { await api(`/campaigns/${cid}/approval`, 'POST', { action: 'off' }); again(); } }));
      if (info.rounds.some((r) => r.by_client && !r.seen)) api(`/campaigns/${cid}/approval/seen`, 'POST').then(() => loadClients()).catch(() => {});
    };
    const drawExtras = async () => {
      const box = $('#extras', el), files = cid ? await api(`/attachments?scope=campaign&owner_id=${cid}`).catch(() => []) : [];
      const slug = (v) => String(v || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      box.innerHTML = `<h2>Attachments</h2>
        ${files.map((f) => `<div class="row between attrow"><span>${esc(f.name)} <span class="hint">${fileKb(f.size)}</span></span><span><a class="btn small ghost icon" href="/api/attachments/${f.id}/download?ws=${WS}" title="Download" aria-label="Download ${esc(f.name)}">${icon('download', 14)}</a> <button type="button" class="small ghost icon danger" data-fdel="${f.id}" title="Remove" aria-label="Remove ${esc(f.name)}">${icon('x', 14)}</button></span></div>`).join('') || '<p class="hint">No files attached. You can attach a PDF, a price list…</p>'}
        <input type="file" id="ex-file" multiple aria-label="Attach files"><div class="hint" id="ex-msg">Up to 10 MB per file, 20 MB in total. Programs (.exe, .js…) cannot be attached.${files.length ? ' <b>Heads up:</b> emails with attachments are filtered more often, so for a big list it is better to link to the file.' : ''}</div>
        <hr><h2>Tag my links for website analytics</h2><label class="cw-opt"><input type="checkbox" id="ut-on" ${c.utm_on ? 'checked' : ''}> <span><b>Add UTM tags to every link</b></span></label>
          <div id="ut-f" style="${c.utm_on ? '' : 'display:none'}"><div class="three"><div class="field"><label>Source</label><input id="ut-s" value="${esc(c.utm_source)}" placeholder="newsletter"></div><div class="field"><label>Medium</label><input id="ut-m" value="${esc(c.utm_medium)}" placeholder="email"></div><div class="field"><label>Campaign</label><input id="ut-c" value="${esc(c.utm_campaign)}" placeholder="${esc(slug(c.name) || 'campaign-name')}"></div></div></div>
          <div class="hint">Your client’s Google Analytics then shows which visitors came from this email. Links that already have tags are left alone, and the unsubscribe link is never changed.</div>`;
      $$('[data-fdel]', box).forEach((b) => b.onclick = guard(async () => { await api('/attachments/' + b.dataset.fdel, 'DELETE'); stepSend(el); }));
      $('#ex-file', box).onchange = guard(async (e) => {
        const msg = $('#ex-msg', box); msg.textContent = 'Uploading…';
        await save();
        try { for (const f of [...e.target.files]) await api('/attachments', 'POST', { scope: 'campaign', owner_id: cid, name: f.name, type: f.type, data: await readFile(f) }); stepSend(el); }
        catch (err) { msg.innerHTML = `<b class="cw-bad">${esc(err.message)}</b>`; e.target.value = ''; }
      });
      $('#ut-on', box).onchange = (e) => { c.utm_on = +e.target.checked; $('#ut-f', box).style.display = e.target.checked ? '' : 'none'; };
      for (const [id, k] of [['ut-s', 'utm_source'], ['ut-m', 'utm_medium'], ['ut-c', 'utm_campaign']]) $('#' + id, box).oninput = (e) => { c[k] = e.target.value; };
    };
    const drawReplies = () => {
      const box = $('#replies', el);
      const paint = () => { box.innerHTML = `<h2>Replies</h2><p class="hint">When someone presses “Reply” on this email…</p>${replyBox(c.reply_mode, c.reply_to, 'rp')}`; wire(); };
      const wire = () => {
        $$('input[name="rp"]', box).forEach((r) => r.onchange = () => { c.reply_mode = r.value; c.reply_to = ''; paint(); });
        $('#rp-to', box).oninput = (e) => { c.reply_to = e.target.value; };
      };
      paint();
    };
    drawReplies();
    $('#f-headers', el).oninput = (e) => { c.headers = e.target.value; window.__campDirty?.(); };
    drawExtras();
    if (ap0) drawApproval(ap0); else $('#appr', el).innerHTML = '<h2>Client approval</h2><p class="hint">Save the campaign first (press <b>Next</b> on the previous step).</p>';
    const imgCheck = async () => {
      const box = $('#im-res', el); if (!box) return;
      box.textContent = 'Checking your pictures…';
      const r = await api('/images/check', 'POST', { html: c.html });
      if (!r.count) { box.innerHTML = 'No pictures in this email.'; return; }
      const lv = (l) => mark(l === 'error' ? 'err' : l === 'warn' ? 'warn' : 'ok');
      const line = (l, m, extra = '') => `<div class="cw-line">${lv(l)}<div>${extra}${esc(m)}</div></div>`;
      const bad_ = r.items.filter((i) => i.level !== 'ok');
      box.innerHTML = `<div class="cw-line">${lv(r.ok ? (r.warn ? 'warn' : 'ok') : 'error')}<b>${r.count} picture${r.count === 1 ? '' : 's'}: ${r.ok ? (r.warn ? 'will show, with tips below' : 'all should show for your readers') : r.bad + ' will probably show as broken'}</b></div>`
        + r.global.map((g) => line(g.level, g.msg)).join('') + bad_.map((i) => line(i.level, i.msg, `<code>${esc(i.src)}</code><br>`)).join('')
        + (r.fixable ? `<div class="row"><button type="button" class="small primary" id="im-fix">Fix automatically (${r.fixable})</button><span class="hint">Copies the pictures onto your server so they load the same everywhere.</span></div>` : '')
        + '<div class="hint">Some mail apps hide pictures until the reader taps “show images”. That is the reader’s setting, which no sender can change. Alt text and a clear first line cover that case.</div>';
      $('#im-fix', box)?.addEventListener('click', guard(async () => {
        const f = await api('/images/fix', 'POST', { html: c.html }); c.html = f.html; await save();
        toast(`${f.fixed} picture${f.fixed === 1 ? '' : 's'} fixed` + (f.failed.length ? `, ${f.failed.length} could not be` : '')); await imgCheck();
      }));
    };
    $('#im', el)?.addEventListener('click', guard(imgCheck));
    if (c.mode === 'html' && /<img/i.test(c.html || '')) imgCheck().catch(() => { $('#im-res', el).textContent = ''; });
    $('#lk', el).onclick = guard(async () => {
      await save(); $('#lk-res', el).textContent = 'Checking…';
      const r = await api(`/campaigns/${cid}/check-links`, 'POST');
      $('#lk-res', el).innerHTML = r.results.length ? r.results.map((x) => { const bad_ = x.results.filter((y) => y.status === 'listed'); return `<div class="cw-line">${mark(bad_.length ? 'err' : 'ok')}<div><b>${esc(x.value)}</b> ${bad_.length ? 'is listed on ' + bad_.map((y) => esc(y.list)).join(', ') + '. Remove or replace this link' : 'is not listed'}</div></div>`; }).join('') : 'No external links to check.';
    });
    const abHint = () => { const h = $('#ab-hint', el); if (!h) return; const each = Math.floor(cnt * (c.ab_pct || 20) / 200), gap = abDetectable(each); h.style.display = c.ab_auto ? '' : 'none'; h.textContent = each < 1 ? '' : each < 30 ? `Only about ${num(each)} ${each === 1 ? 'person gets' : 'people get'} each subject. That is too few to tell the two apart, so treat the winner as a coin toss.` : `About ${num(each)} people get each subject. A test this size can only tell apart a gap of roughly ${gap} points in open rate or more.${gap > 10 ? ' A smaller difference will be down to chance.' : ''}`; };
    abHint();
    $('#ab-auto', el)?.addEventListener('change', (e) => { c.ab_auto = +e.target.checked; $('#ab-opts', el).style.display = e.target.checked ? '' : 'none'; abHint(); });
    $('#ab-pct', el)?.addEventListener('change', (e) => { c.ab_pct = +e.target.value; abHint(); });
    $('#ab-hrs', el)?.addEventListener('change', (e) => c.ab_hours = +e.target.value);
    $('#opt', el).onchange = guard(async (e) => {
      c.send_optimized = +e.target.checked;
      if (e.target.checked) { const i = await api('/audience/besttimes', 'POST', c.audience); $('#opt-info', el).textContent = `${i.withHistory} of ${i.total} contacts have enough open history${i.fallbackHour !== null ? `; others get your list's busiest hour (${i.fallbackHour}:00)` : '; the rest are sent immediately'}. Opens are measured in this computer's time zone. Apple Mail's privacy feature can blur this data a little.`; } else $('#opt-info', el).textContent = '';
    });
    if (c.send_optimized) $('#opt', el).onchange({ target: $('#opt', el) });
    $('#t-o', el).onchange = (e) => c.track_opens = +e.target.checked;
    $('#t-c', el).onchange = (e) => c.track_clicks = +e.target.checked;
    $$('[name=when]', el).forEach((r) => r.onchange = () => { $('#when-at', el).disabled = r.value !== 'later' || !r.checked; whenLabel(); });
    $('#back', el).onclick = () => { step = 2; render(); };
    if (cid) api(`/campaigns/${cid}/coach`).then((r) => {
      const box = $('#smart', el); if (!box || !r.tips.length) return;
      box.innerHTML = `<section class="cw-panel"><h2>Before you send</h2><ul class="cw-checks">${r.tips.map((x) => `<li><span class="cw-mark ${x.level === 'warn' ? 'warn' : 'tip'}">${icon(x.level === 'warn' ? 'alert' : 'info', 14)}</span><div>${esc(x.text)}<div class="hint">${esc(x.fix)}</div></div></li>`).join('')}</ul><div class="hint">Advice from your own sending history. You decide: none of this stops you from sending.</div></section>`;
    }).catch(() => {});
    $('#test', el).onclick = guard(async () => { store.set('testTo', $('#test-to', el).value); await save(); const r = await api('/send-test', 'POST', { campaign_id: cid, account_id: c.account_id, to: $('#test-to', el).value, show_header: c.show_header ?? undefined, show_footer: c.show_footer ?? undefined, mode: c.mode, subject: c.subject, subject_b: c.subject_b, preheader: c.preheader, html: c.html, text: c.text, from_addr: c.from_addr, headers: c.headers }); toast(`Test sent to ${r.sent} address(es)`); });
    $('#go', el).onclick = guard(async () => {
      await save();
      const later = $('[name=when]:checked', el).value === 'later';
      const at = later ? new Date($('#when-at', el).value).getTime() : null;
      if (later && !(at > Date.now())) throw new Error('Pick a date and time in the future.');
      if (!confirm(later ? `Schedule this email to ${cnt} recipients for ${dt(at)}?` : `Send this email to ${cnt} recipients now? This can't be undone.`)) return;
      await api(`/campaigns/${cid}/send`, 'POST', { scheduled_at: at });
      toast(later ? 'Scheduled' : 'Sending started'); go('#/campaign/' + cid);
    });
  }
  render();
};

// ---- per-campaign actions shared by the list, the report and the editor
async function dupCampaign(id) {
  const r = await api(`/campaigns/${id}/duplicate`, 'POST');
  toast('Copy created. It is a draft you can edit'); go('#/campaign/edit/' + r.id);
}
async function campToTemplate(c) {
  const name = await ask({ title: 'Save as template', label: 'Template name', value: c.name || c.subject || '', ok: 'Save template', max: 80, help: 'Keeps the subject, preview text and the whole email, ready to reuse for any client. Find it under Templates › My templates.' });
  if (!name) return;
  const r = await api(`/campaigns/${c.id}/to-template`, 'POST', { name });
  toast(`Saved “${r.name}” to Templates`);
}
async function delCampaign(id, name, after) {
  if (!confirm(`Delete “${name}” and its report? This cannot be undone.`)) return;
  await api('/campaigns/' + id, 'DELETE'); toast('Campaign deleted'); after ? after() : route();
}
function lockedEditModal(c) {
  const m = modal(`<h2>${esc(c.name)}</h2><p>This campaign has already been ${['sending', 'paused'].includes(c.status) ? 'started' : 'sent'}, so its content is locked. Changing it afterwards would make the report misleading.</p>
    <div class="field"><label>Rename it</label><div class="row"><input id="rn" value="${esc(c.name)}" style="flex:1"><button class="primary" id="rn-go">Save name</button></div></div>
    <p class="hint">Want to change the email? Make an editable copy and send that instead.</p>
    <div class="row"><button id="ed-copy">${icon('copy')} Make an editable copy</button><button id="ed-x">Close</button></div>`);
  $('#ed-x', m.el).onclick = m.close;
  $('#rn-go', m.el).onclick = guard(async () => { await api(`/campaigns/${c.id}/rename`, 'POST', { name: $('#rn', m.el).value }); m.close(); toast('Renamed'); route(); });
  $('#ed-copy', m.el).onclick = guard(async () => { m.close(); await dupCampaign(c.id); });
}

function campaignHeader(c, tab) {
  const live = ['sending', 'paused', 'scheduled'].includes(c.status);
  return `<div class="page-head cr-head"><div class="cr-title"><h1>${esc(c.name)}</h1><p class="sub"><span class="badge ${esc(c.status)}">${esc(c.status)}</span> <span>${esc(c.subject)}</span>${c.scheduled_at && c.status === 'scheduled' ? ` <span>for ${dt(c.scheduled_at)}</span>` : ''}${c.sent_at ? ` <span>${dt(c.sent_at)}</span>` : ''}</p></div>
    <div class="row">${c.status === 'sending' ? `<button type="button" id="r-pause">${icon('pause', 14)} Pause</button>` : ''}${c.status === 'paused' ? `<button type="button" class="primary" id="r-resume">${icon('play', 14)} Resume</button>` : ''}${live ? '<button type="button" class="danger" id="r-cancel">Cancel sending</button>' : ''}
      <button type="button" id="r-edit">${icon('edit', 14)} Edit</button><button type="button" id="r-dup">${icon('copy', 14)} Duplicate</button>
      <button type="button" id="r-more" class="icon" aria-haspopup="menu" aria-label="More actions" title="More actions">${icon('more')}</button></div></div>
    <div class="tabs" role="tablist"><button type="button" role="tab" class="tab ${tab === 'overview' ? 'on' : ''}" aria-selected="${tab === 'overview'}" data-tab="overview">Overview</button><button type="button" role="tab" class="tab ${tab === 'analysis' ? 'on' : ''}" aria-selected="${tab === 'analysis'}" data-tab="analysis">Analysis</button></div>`;
}
const campaignMenu = createMenu();
function bindCampaignActions(c) {
  const id = c.id;
  const post = (path) => guard(async () => { await api(`/campaigns/${id}/${path}`, 'POST'); route(); });
  $('#r-pause')?.addEventListener('click', post('pause'));
  $('#r-resume')?.addEventListener('click', post('resume'));
  $('#r-cancel')?.addEventListener('click', guard(async () => { if (confirm('Cancel? Emails not yet sent will be skipped.')) { await api(`/campaigns/${id}/cancel`, 'POST'); route(); } }));
  $('#r-edit').onclick = () => (['draft', 'scheduled'].includes(c.status) ? go('#/campaign/edit/' + id) : lockedEditModal(c));
  $('#r-dup').onclick = guard(() => dupCampaign(id));
  $$('#main [data-tab]').forEach((b) => b.onclick = () => go(b.dataset.tab === 'analysis' ? `#/campaign/${id}/analysis` : `#/campaign/${id}`));
  const follow = (kind) => guard(async () => { const r = await api(`/campaigns/${id}/follow-up`, 'POST', { kind }); toast(`Draft created for ${r.count} contacts`); go('#/campaign/edit/' + r.id); });
  $('#r-more').onclick = (e) => {
    e.stopPropagation();
    campaignMenu(e.currentTarget, [
      [`${icon('templates')} Save as template`, guard(() => campToTemplate(c))],
      [`${icon('download')} Export recipients (CSV)`, () => { location.href = `/api/campaigns/${id}/export?ws=${WS}`; }],
      [`${icon('send')} Resend to non-openers`, follow('non-openers')],
      [`${icon('send')} Resend to non-clickers`, follow('non-clickers')],
      [`${icon('send')} Resend to openers who did not click`, follow('openers-no-click')],
      [`${icon('trash')} Delete…`, guard(() => delCampaign(id, c.name, () => go('#/campaigns'))), true],
    ]);
  };
}

// ---- Analysis tab
const fmtPct = (v) => (v * 100).toFixed(v > 0 && v < 0.1 ? 1 : 0) + '%';
function barsSvg(items, { color = 'var(--brand)', label, labelEvery = 1, h = 130 }) {
  const w = 640, pad = 28, max = Math.max(1, ...items.map((i) => i.v)), bw = (w - pad) / items.length;
  return `<svg viewBox="0 0 ${w} ${h + 24}" width="100%" role="img" aria-label="${esc(label)}">
    <line x1="${pad}" x2="${w}" y1="${h}" y2="${h}" stroke="var(--line)"/><text x="0" y="10" font-size="10" fill="var(--muted)">${max}</text>
    ${items.map((i, k) => { const bh = Math.round((i.v / max) * h); return `<g><title>${esc(i.tip)}</title><rect x="${pad + k * bw + 1}" y="${h - bh}" width="${Math.max(1, bw - 2)}" height="${bh}" fill="${color}" rx="2"/>${k % labelEvery === 0 ? `<text x="${pad + k * bw + bw / 2}" y="${h + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(i.label)}</text>` : ''}</g>`; }).join('')}</svg>`;
}
function timelineSvg(tl, bucket) {
  const w = 640, h = 140, pad = 28, max = Math.max(1, ...tl.map((b) => Math.max(b.opens, b.clicks))), bw = (w - pad) / tl.length;
  const lab = (t) => new Date(t).toLocaleString([], bucket === 'day' ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', hour: 'numeric' });
  const every = Math.max(1, Math.ceil(tl.length / 6));
  return `<svg viewBox="0 0 ${w} ${h + 26}" width="100%" role="img" aria-label="Opens and clicks over time">
    <line x1="${pad}" x2="${w}" y1="${h}" y2="${h}" stroke="var(--line)"/><text x="0" y="10" font-size="10" fill="var(--muted)">${max}</text>
    ${tl.map((b, k) => { const x = pad + k * bw, o = Math.round((b.opens / max) * h), c = Math.round((b.clicks / max) * h), half = Math.max(1, (bw - 2) / 2);
      return `<g><title>${esc(lab(b.t))}: ${b.opens} opened, ${b.clicks} clicked</title><rect x="${x + 1}" y="${h - o}" width="${half}" height="${o}" fill="var(--brand)" rx="1"/><rect x="${x + 1 + half}" y="${h - c}" width="${half}" height="${c}" fill="var(--ok)" rx="1"/>${k % every === 0 ? `<text x="${x + bw / 2}" y="${h + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(lab(b.t))}</text>` : ''}</g>`; }).join('')}</svg>
    <div class="cr-legend"><span><i style="background:var(--brand)"></i>People who opened</span><span><i style="background:var(--ok)"></i>People who clicked</span><span class="hint">First open and first click per person, per ${bucket}</span></div>`;
}

async function analysisView(id, quiet) {
  const my = navToken, y = window.scrollY;
  const [c, a] = await Promise.all([api('/campaigns/' + id), api(`/campaigns/${id}/analytics`)]);
  if (my !== navToken || location.hash !== `#/campaign/${id}/analysis`) return null;
  const s = a.stats, r = a.rate;
  const kpi = (label, v, small) => `<div class="kpi"><span>${label}</span><b>${v}</b><small>${small}</small></div>`;
  const bar = (label, v, base, color) => `<div class="cr-funnel"><span>${label}</span><div class="progress"><i style="width:${base ? Math.min(100, (v / base) * 100) : 0}%;background:${color}"></i></div><b>${v}</b><span class="hint">${base ? fmtPct(v / base) : ''}</span></div>`;
  const hourItems = a.hours.map((v, h) => ({ v, label: String(h), tip: `${String(h).padStart(2, '0')}:00, ${v} first opens` }));
  const table = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  main.innerHTML = `${campaignHeader(c, 'analysis')}
    <div class="kpis">${kpi('Delivered', s.sent, 'emails')}${kpi('Open rate', fmtPct(r.open), `${s.opens} opened`)}${kpi('Click rate', fmtPct(r.click), `${s.clicks} clicked`)}${kpi('Click-to-open', fmtPct(r.ctor), 'of those who opened')}${kpi('Unsubscribed', fmtPct(r.unsub), `${s.unsubs} people`)}${kpi('Bounced', fmtPct(r.bounce), `${s.bounced} emails`)}</div>
    <div class="cr-two"><section class="card"><h2>What this tells you</h2><ul class="cr-insights">${a.insights.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      ${s.sent && s.opens < s.sent ? `<button type="button" class="small" id="an-fu">${icon('send', 14)} Resend to the ${s.sent - s.opens} non-openers</button>` : ''}</section>
    <section class="card"><h2>Funnel</h2>${bar('Delivered', s.sent, s.sent, 'var(--faint)')}${bar('Opened', s.opens, s.sent, 'var(--brand)')}${bar('Clicked', s.clicks, s.sent, 'var(--ok)')}${bar('Unsubscribed', s.unsubs, s.sent, 'var(--err)')}</section></div>
    ${a.timeline.length ? `<div class="cr-two"><section class="card"><h2>Opens and clicks over time</h2>${timelineSvg(a.timeline, a.bucket)}</section>
    <section class="card"><h2>When people open (time of day)</h2>${barsSvg(hourItems, { label: 'First opens by hour of day', labelEvery: 3 })}<div class="hint">Your computer's time zone.${a.medianMin !== null ? ` Median time to first open: ${a.medianMin < 60 ? Math.max(1, Math.round(a.medianMin)) + ' min' : (a.medianMin / 60).toFixed(1) + ' h'}.` : ''} Apple Mail can pre-load images, which makes some opens look instant.</div></section></div>` : `<div class="card empty">${icon('analytics', 28)}<p>No opens or clicks recorded yet.</p></div>`}
    ${a.domains.length ? `<h2 class="cr-h">By email provider</h2>${table('<th>Domain</th><th>Delivered</th><th>Open rate</th><th>Click rate</th><th>Bounced</th>', a.domains.map((d) => `<tr><td>${esc(d.domain)}</td><td>${d.sent}</td><td>${fmtPct(d.sent ? d.opened / d.sent : 0)}</td><td>${fmtPct(d.sent ? d.clicked / d.sent : 0)}</td><td>${d.bounced}</td></tr>`).join(''))}` : ''}
    <div class="cr-two">${a.links.length ? `<div><h2 class="cr-h">Top links</h2>${table('<th>Link</th><th>People</th>', a.links.map((l) => `<tr><td class="cr-url">${esc(l.url)}</td><td>${l.unique_clicks}</td></tr>`).join(''))}</div>` : ''}
    ${a.engaged.length ? `<div><h2 class="cr-h">Most engaged</h2>${table('<th>Email</th><th>Opens</th><th>Clicks</th>', a.engaged.map((e) => `<tr><td class="cr-url">${esc(e.email)}</td><td>${e.opens}</td><td>${e.clicks}</td></tr>`).join(''))}</div>` : ''}</div>
    ${a.problems.length ? `<h2 class="cr-h">Delivery problems</h2>${table('<th>Type</th><th>Reason</th><th>Count</th>', a.problems.map((p) => `<tr><td><span class="badge ${esc(p.status)}">${esc(p.status)}</span></td><td class="hint">${esc(p.reason)}</td><td>${p.n}</td></tr>`).join(''))}` : ''}`;
  bindCampaignActions(c);
  $('#an-fu')?.addEventListener('click', guard(async () => { const r = await api(`/campaigns/${id}/follow-up`, 'POST', { kind: 'non-openers' }); toast(`Draft created for ${r.count} contacts`); go('#/campaign/edit/' + r.id); }));
  if (quiet) window.scrollTo(0, y);
  return c.status;
}

// Campaign report
const RECIPIENTS = [['all', 'All', () => true], ['delivered', 'Delivered', (m) => m.status === 'sent'], ['opened', 'Opened', (m) => m.opens > 0], ['unopened', 'Not opened', (m) => m.status === 'sent' && !m.opens],
  ['clicked', 'Clicked', (m) => m.clicks > 0], ['problems', 'Failed or bounced', (m) => ['failed', 'bounced', 'complaint'].includes(m.status)], ['waiting', 'Waiting', (m) => ['queued', 'held'].includes(m.status)]];
let reportState = { id: null, filter: 'all', q: '', limit: 100 };   // what you were looking at is kept while the numbers refresh
async function reportView(id, quiet) {
  const my = navToken, y = window.scrollY;
  const c = await api('/campaigns/' + id);
  const { links, messages } = await api(`/campaigns/${id}/report`);
  if (my !== navToken || location.hash !== '#/campaign/' + id) return null; // user moved to another page: do not draw over it
  if (quiet && document.activeElement?.id === 'r-q') return c.status;        // never redraw under someone's typing
  if (reportState.id !== id) reportState = { id, filter: 'all', q: '', limit: 100 };
  const RS = reportState;
  const s = c.stats, done = s.total - s.queued;
  const kpi = (label, v, small, f) => (f ? `<button type="button" class="kpi cr-kpi" data-f="${f}" title="Show these people below">` : '<div class="kpi">') + `<span>${label}</span><b>${v}</b><small>${small}</small>` + (f ? '</button>' : '</div>');
  const table = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
  main.innerHTML = `${campaignHeader(c, 'overview')}
    ${c.pause_reason && c.pause_reason !== 'override' ? `<div class="card state-error" role="alert">${icon('alert')} <b>${esc(c.pause_reason)}</b></div>` : ''}
    ${c.ab_auto && c.subject_b ? `<div class="card"><b>A/B test:</b> ${c.ab_winner ? `Subject <b>${esc(c.ab_winner)}</b> won and was sent to everyone else (“${esc(c.ab_winner === 'B' ? c.subject_b : c.subject)}”).` : s.held ? `Testing on a small group. ${s.held} contacts are waiting for the winner${c.ab_decide_at ? `, decision at ${dt(c.ab_decide_at)}` : ' (the clock starts once the test group has been sent)'}.` : 'Test finished.'}</div>` : ''}
    ${['sending', 'paused'].includes(c.status) ? `<div class="card"><div class="row between"><b>${done} of ${s.total} processed</b><span class="hint">${s.queued} waiting</span></div><div class="progress"><i style="width:${s.total ? (done / s.total) * 100 : 0}%"></i></div></div>` : ''}
    <div class="kpis">${kpi('Delivered to server', s.sent, `of ${s.total}`, 'delivered')}${kpi('Opened', pct(s.opens, s.sent), `${s.opens} people`, 'opened')}${kpi('Clicked', pct(s.clicks, s.sent), `${s.clicks} people`, 'clicked')}${kpi('Unsubscribed', s.unsubs, pct(s.unsubs, s.sent) + (s.sent >= 100 && s.unsubs / s.sent > 0.005 ? ' · high, above 0.5%' : ' of delivered'))}${kpi('Failed or bounced', s.failed + s.bounced, s.complaints ? `${s.complaints} spam complaint(s)` : 'emails', 'problems')}</div>
    <div class="cr-two">${Object.keys(s.variants).length > 1 ? `<div><h2 class="cr-h">A/B subject test</h2>${table('<th>Subject</th><th>Sent</th><th>Open rate</th>', ['A', 'B'].map((v) => `<tr><td><b>${v}</b> · ${esc(v === 'A' ? c.subject : c.subject_b)}</td><td>${s.variants[v]?.sent || 0}</td><td>${pct(s.variants[v]?.opens, s.variants[v]?.sent)}</td></tr>`).join(''))}<p class="hint">${esc(abVerdict(s.variants.A?.opens || 0, s.variants.A?.sent || 0, s.variants.B?.opens || 0, s.variants.B?.sent || 0).text)}</p></div>` : ''}
    ${links.length ? `<div><h2 class="cr-h">Link clicks</h2>${table('<th>Link</th><th>Clicks</th><th>Unique</th>', links.map((l) => `<tr><td class="cr-url">${esc(l.url)}</td><td>${l.clicks}</td><td>${l.unique_clicks}</td></tr>`).join(''))}</div>` : ''}</div>
    <div class="cr-rhead" id="r-list"><h2>Recipients</h2><span class="cm-search">${icon('search')}<input type="search" id="r-q" data-nodraft placeholder="Search email" aria-label="Search recipients" value="${esc(RS.q)}"></span></div>
    <div class="chips cr-filters" id="r-f" role="group" aria-label="Filter recipients"></div><div id="r-t"></div>`;
  const paint = () => {
    const q = RS.q.trim().toLowerCase();
    const found = messages.filter((m) => !q || m.email.toLowerCase().includes(q));
    const rows = found.filter(RECIPIENTS.find((f) => f[0] === RS.filter)[2]);
    $('#r-f').innerHTML = RECIPIENTS.map(([k, l, fn]) => { const n = found.filter(fn).length; return k === 'all' || n || k === RS.filter ? `<button type="button" class="chip ${RS.filter === k ? 'on' : ''}" aria-pressed="${RS.filter === k}" data-f="${k}">${l} <small>${n}</small></button>` : ''; }).join('');
    $('#r-t').innerHTML = rows.length ? table('<th>Email</th><th>Status</th><th>Opens</th><th>Clicks</th><th>Note</th>', rows.slice(0, RS.limit).map((m) => `<tr><td class="cr-url">${esc(m.email)}</td><td><span class="badge ${esc(m.status)}">${esc(m.status)}</span></td><td>${m.opens}</td><td>${m.clicks}</td><td class="hint">${esc(m.error || '')}</td></tr>`).join(''))
      + `<div class="row between cr-foot"><span class="hint">Showing ${Math.min(RS.limit, rows.length)} of ${rows.length}${messages.length >= 500 ? ' (latest 500 recipients; export for everyone)' : ''}</span>${rows.length > RS.limit ? '<button type="button" class="small" id="r-next">Show more</button>' : ''}</div>`
      : `<div class="card empty">${icon('search', 24)}<p>${messages.length ? 'Nobody matches this filter.' : 'No recipients yet.'}</p></div>`;
    $('#r-next')?.addEventListener('click', () => { RS.limit += 200; paint(); });
  };
  paint();
  $('#r-q').oninput = (e) => { RS.q = e.target.value; RS.limit = 100; paint(); };
  $('#r-f').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; RS.filter = b.dataset.f; RS.limit = 100; paint(); };
  $$('.cr-kpi').forEach((b) => b.onclick = () => { RS.filter = b.dataset.f; RS.limit = 100; RS.q = ''; $('#r-q').value = ''; paint(); $('#r-list').scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  bindCampaignActions(c);
  if (quiet) window.scrollTo(0, y);
  return c.status;
}

// Contacts
initContacts({ $, $$, esc, debounce, toast, guard, api, modal, main, cache, loadRefs, switchClient, editContact, importModal, segmentModal, views, store, ws: () => WS, clients: () => CLIENTS });


const RULES = {
  opened_last_n: ['Opened at least one of my last N campaigns', 'n'], not_opened_last_n: ['Opened none of my last N campaigns', 'n'],
  opened_days: ['Opened any email in the last N days', 'days'], not_opened_days: ['Has NOT opened any email in the last N days', 'days'],
  clicked_days: ['Clicked a link in the last N days', 'days'], not_clicked_days: ['Has NOT clicked in the last N days', 'days'],
  clicked_url: ['Clicked a link containing…', 'text'], opened_campaign: ['Opened campaign…', 'campaign'], not_opened_campaign: ['Received but did NOT open campaign…', 'campaign'],
  clicked_campaign: ['Clicked in campaign…', 'campaign'], not_clicked_campaign: ['Received but did NOT click campaign…', 'campaign'], received_campaign: ['Received campaign…', 'campaign'],
  tag: ['Has tag…', 'text'], no_tag: ['Does not have tag…', 'text'], in_list: ['Is in list…', 'list'], not_in_list: ['Is NOT in list…', 'list'],
  survey_answered: ['Answered survey…', 'survey'], survey_not_answered: ['Did NOT answer survey…', 'survey'], survey_min: ['Gave a score of at least… in survey', 'survey_n'], survey_max: ['Gave a score of … or lower in survey', 'survey_n'],
  signup_source: ['Signed up through… (a tagged link or QR code)', 'text'],
  email_domain: ['Email address is at the domain… (e.g. acme.com)', 'text'], country: ['Last opened from the country…', 'text'], city: ['Last opened from the city…', 'text'],
  received_min: ['Has been sent at least N emails', 'count'], received_max: ['Has been sent at most N emails', 'count'],
  added_before: ['Was added before the date…', 'date'], added_after: ['Was added on or after the date…', 'date'],
  consent_form: ['Signed up through the form…', 'form'], soft_bounced: ['Had a soft bounce in the last N days', 'days'],
  field: ['A field…', 'field'], added_days: ['Was added in the last N days', 'days'], never_emailed: ['Has never been emailed', 'none'], score_min: ['Engagement score is at least N (0 to 40)', 'n'],
};
const FIELD_OPS = [['equals', 'equals'], ['not_equals', 'does not equal'], ['contains', 'contains'], ['not_contains', 'does not contain'], ['starts_with', 'starts with'], ['ends_with', 'ends with'], ['one_of', 'is one of (a, b, c)'],
  ['is_empty', 'is empty'], ['not_empty', 'is filled in'], ['gt', 'is more than'], ['gte', 'is at least'], ['lt', 'is less than'], ['lte', 'is at most'], ['before', 'is a date before (YYYY-MM-DD)'], ['after', 'is a date on or after (YYYY-MM-DD)']];
// Segment editor: rules can be inverted (NOT) and grouped, each group with its own ALL / ANY, up to 4 levels deep.
async function segmentModal(seg) {
  const campaigns = (await api('/campaigns')).filter((c) => c.stats.sent > 0), surveys = await api('/surveys').catch(() => []), forms = await api('/forms').catch(() => []);
  const g = seg ? JSON.parse(JSON.stringify(seg)) : { name: '', match: 'all', rules: [{ type: 'opened_days', days: 30 }] };
  const m = modal('', { wide: false });
  const MAXD = 4, opt = (rows, sel, label) => rows.map((x) => `<option value="${x.id}" ${x.id == sel ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
  const defaults = (type) => { const k = RULES[type][1]; return k === 'campaign' ? { id: campaigns[0]?.id } : k === 'list' ? { id: cache.lists[0]?.id } : k === 'survey' ? { id: surveys[0]?.id } : k === 'form' ? { id: forms[0]?.id } : k === 'survey_n' ? { id: surveys[0]?.id, n: type === 'survey_min' ? 9 : 6 } : k === 'count' ? { n: 1 } : {}; };
  const kidsAt = (path) => { if (path === '') return g.rules; const ix = path.split('.').map(Number); let list = g.rules; for (let k = 0; k < ix.length - 1; k++) list = list[ix[k]].rules; return list[ix[ix.length - 1]].rules; };
  const itemAt = (path) => { const ix = path.split('.').map(Number); let list = g.rules; for (let k = 0; k < ix.length - 1; k++) list = list[ix[k]].rules; return { list, i: ix[ix.length - 1] }; };
  const notBox = (r) => `<label class="hint" title="Turn this rule upside down" style="white-space:nowrap"><input type="checkbox" data-k="not" ${r.not ? 'checked' : ''}> NOT</label>`;
  const ruleHtml = (r, path) => {
    const kind = RULES[r.type]?.[1] || 'none';
    const input = { n: `<input type="number" min="1" max="50" data-k="n" value="${r.n ?? 3}" style="width:80px">`, days: `<input type="number" min="1" data-k="days" value="${r.days ?? 30}" style="width:90px"> days`, count: `<input type="number" min="0" data-k="n" value="${r.n ?? 1}" style="width:90px">`,
      text: `<input data-k="value" value="${esc(r.value)}" placeholder="text" style="width:170px">`, date: `<input type="date" data-k="value" value="${esc(r.value)}">`,
      campaign: `<select data-k="id" style="width:auto">${opt(campaigns, r.id, (c) => c.name) || '<option value="">(no sent campaigns yet)</option>'}</select>`,
      survey: `<select data-k="id" style="width:auto">${opt(surveys, r.id, (x) => x.name) || '<option value="">(no surveys yet)</option>'}</select>`,
      form: `<select data-k="id" style="width:auto">${opt(forms, r.id, (x) => x.name) || '<option value="">(no forms yet)</option>'}</select>`,
      survey_n: `<select data-k="id">${opt(surveys, r.id, (x) => x.name) || '<option value="">(no surveys yet)</option>'}</select> score <input type="number" min="0" max="10" data-k="n" value="${r.n ?? 9}" style="width:70px">`,
      list: `<select data-k="id" style="width:auto">${opt(cache.lists, r.id, (l) => l.name)}</select>`,
      field: `<input data-k="key" value="${esc(r.key)}" placeholder="field e.g. plan" style="width:120px"> <select data-k="op" style="width:auto">${FIELD_OPS.map(([v, l]) => `<option value="${v}" ${v === (r.op || 'equals') ? 'selected' : ''}>${l}</option>`).join('')}</select> ${['is_empty', 'not_empty'].includes(r.op) ? '' : `<input data-k="value" value="${esc(r.value)}" placeholder="value" style="width:130px">`}`, none: '' }[kind];
    return `<div class="row" data-p="${path}" style="margin-bottom:8px;flex-wrap:wrap">${notBox(r)}<select data-k="type" style="width:auto;max-width:280px">${Object.entries(RULES).map(([k, v]) => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>${input}<button class="small ghost danger" data-x="${path}" title="Remove this rule" aria-label="Remove this rule">${icon('x', 14)}</button></div>`;
  };
  const groupHtml = (r, path, depth) => `<div class="card" data-p="${path}" style="margin:0 0 8px;padding:10px 12px;border-left:3px solid var(--brand)">
      <div class="row" style="margin-bottom:6px;flex-wrap:wrap">${notBox(r)}<b>Group:</b><select data-k="match" style="width:auto"><option value="all" ${r.match !== 'any' ? 'selected' : ''}>ALL of these are true</option><option value="any" ${r.match === 'any' ? 'selected' : ''}>ANY of these is true</option></select><button class="small ghost danger" data-x="${path}" title="Remove this group and its rules" aria-label="Remove this group and its rules">${icon('x', 14)}</button></div>
      <div>${(r.rules || []).map((k, j) => rowHtml(k, path + '.' + j, depth + 1)).join('') || '<div class="hint" style="margin:0 0 6px">Empty: it does not change who is included.</div>'}</div>
      <button class="small" data-add="${path}">${icon('plus', 14)} Rule</button> ${depth < MAXD ? `<button class="small" data-addg="${path}">${icon('plus', 14)} Group</button>` : ''}</div>`;
  const rowHtml = (r, path, depth) => (r.type === 'group' ? groupHtml(r, path, depth) : ruleHtml(r, path));
  const draw = () => {
    m.el.innerHTML = `<h2>${seg ? 'Edit' : 'New'} segment</h2><div class="field"><label>Name</label><input id="sg-name" value="${esc(g.name)}" placeholder="e.g. Engaged this month"></div>
      <div class="field"><label>Include a contact when</label><select id="sg-match" style="width:auto"><option value="all" ${g.match === 'all' ? 'selected' : ''}>ALL of these are true</option><option value="any" ${g.match === 'any' ? 'selected' : ''}>ANY of these is true</option></select></div>
      <div id="sg-rules">${g.rules.map((r, i) => rowHtml(r, String(i), 1)).join('')}</div><button class="small" data-add="">${icon('plus', 14)} Add rule</button> <button class="small" data-addg="">${icon('plus', 14)} Add group</button>
      <p class="hint" style="margin-top:8px">Use a <b>group</b> to mix ALL and ANY, for example “in Lagos AND (clicked in the last 30 days OR has the tag vip)”. Tick <b>NOT</b> to turn a rule or group upside down.</p>
      <div class="card" style="margin-top:14px" id="sg-count">…</div>
      <div class="row"><button class="primary" id="sg-save">Save segment</button>${seg ? '<button class="danger" id="sg-del">Delete</button>' : ''}<button id="sg-x">Cancel</button></div>`;
    const NAMES = { type: 'Rule', match: 'Match', id: 'Which one', n: 'Number', days: 'Days', value: 'Value', key: 'Profile detail', op: 'Comparison' };
    $$('#sg-rules [data-k]:not([type=checkbox])', m.el).forEach((x) => x.setAttribute('aria-label', NAMES[x.dataset.k] || x.dataset.k));
    $('#sg-x', m.el).onclick = m.close;
    $('#sg-name', m.el).oninput = (e) => g.name = e.target.value;
    $('#sg-match', m.el).onchange = (e) => { g.match = e.target.value; count(); };
    $('#sg-save', m.el).onclick = guard(async () => { const body = { name: g.name, match: g.match, rules: g.rules }; if (seg) await api('/segments/' + seg.id, 'PUT', body); else await api('/segments', 'POST', body); m.close(); route(); });
    $('#sg-del', m.el)?.addEventListener('click', guard(async () => { if (confirm('Delete this segment?')) { await api('/segments/' + seg.id, 'DELETE'); m.close(); route(); } }));
    count();
  };
  // one set of handlers for the whole tree: the nearest [data-p] is the rule or group the control belongs to
  m.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-add],[data-addg],[data-x]'); if (!b) return;
    if (b.dataset.add !== undefined) kidsAt(b.dataset.add).push({ type: 'opened_days', days: 30 });
    else if (b.dataset.addg !== undefined) kidsAt(b.dataset.addg).push({ type: 'group', match: 'all', rules: [{ type: 'opened_days', days: 30 }] });
    else { const { list, i } = itemAt(b.dataset.x); list.splice(i, 1); }
    draw();
  });
  const edit = (e, live) => {
    const row = e.target.closest('[data-p]'), k = e.target.dataset.k; if (!row || !k) return;
    const { list, i } = itemAt(row.dataset.p), r = list[i];
    if (k === 'type') { list[i] = { type: e.target.value, ...(r.not ? { not: true } : {}), ...defaults(e.target.value) }; return draw(); }
    r[k] = k === 'not' ? e.target.checked : (e.target.type === 'number' || k === 'id') ? Number(e.target.value) : e.target.value;
    if (k === 'not' && !r.not) delete r.not;
    if (!live && (k === 'op' || k === 'match')) return draw();
    count();
  };
  m.el.addEventListener('change', (e) => { if (e.target.closest('#sg-rules')) edit(e, false); });
  m.el.addEventListener('input', debounce((e) => { if (e.target.closest('#sg-rules') && e.target.matches('input:not([type=checkbox]):not([type=date])')) edit(e, true); }, 300));
  const count = debounce(async () => { try { const r = await api('/segments/preview', 'POST', { match: g.match, rules: g.rules }); const el = $('#sg-count', m.el); if (el) el.innerHTML = `<b>${r.count}</b> subscribed contact(s) match right now${r.sample.length ? `<div class="hint">e.g. ${r.sample.map(esc).join(', ')}</div>` : ''}`; } catch (e) { const el = $('#sg-count', m.el); if (el) el.textContent = e.message; } }, 150);
  draw();
}

function editContact(c) {
  const fact = (ic, html) => `<div>${icon(ic, 14)}<span>${html}</span></div>`;
  const name = c ? [c.first_name, c.last_name].filter(Boolean).join(' ') : '';
  const facts = c ? [
    c.country ? fact('info', `${esc([c.city, c.region, c.country].filter(Boolean).join(', '))} <span class="hint">(where they last opened an email)</span>`) : '',
    c.origin ? fact('link', `Signed up from <b>${esc(c.origin)}</b>`) : '',
    c.consent_at ? fact('check', `Agreed ${esc(new Date(c.consent_at).toLocaleString())}${c.consent_ip ? ' from ' + esc(c.consent_ip) : ''}${c.confirmed_at ? ' · confirmed ' + esc(new Date(c.confirmed_at).toLocaleString()) : ''}`) : '',
  ].join('') : '';
  const m = modal(`<h2>${c ? esc(c.email) : 'Add contact'}</h2>
    ${c ? `<div class="ck-head"><span class="ck-av" aria-hidden="true">${esc((name || c.email).trim().charAt(0).toUpperCase())}</span><div>${name ? `<b>${esc(name)}</b>` : ''}<span class="badge ${esc(c.status)}">${esc(c.status)}</span></div><button type="button" class="ghost icon" id="k-close" aria-label="Close">${icon('x')}</button></div>
    <div id="k-prof" class="ck-stats">${skeleton(1)}</div>
    <div class="tabs" role="tablist" id="k-tabs"><button type="button" role="tab" class="tab on" aria-selected="true" data-kt="details">Details</button><button type="button" role="tab" class="tab" aria-selected="false" data-kt="activity">Activity</button></div>
    <div id="k-p-activity" role="tabpanel" hidden>${facts ? `<div class="ck-facts">${facts}</div>` : ''}<div id="k-act">${skeleton(4)}</div></div>` : ''}
    <div id="k-p-details"><div class="two"><div class="field"><label for="k-fn">First name</label><input id="k-fn" value="${esc(c?.first_name)}"></div><div class="field"><label for="k-ln">Last name</label><input id="k-ln" value="${esc(c?.last_name)}"></div></div>
    <div class="field"><label for="k-em">Email</label><input id="k-em" value="${esc(c?.email)}" ${c ? 'disabled' : ''}></div><div class="field"><label for="k-tg">Tags <span class="hint">(comma-separated)</span></label><input id="k-tg" value="${esc(c?.tags)}"></div>
    <div class="field"><label>Lists</label><div class="chips" id="k-ls">${cache.lists.map((l) => `<button type="button" class="chip ${c?.list_ids?.includes(l.id) ? 'on' : ''}" aria-pressed="${!!c?.list_ids?.includes(l.id)}" data-id="${l.id}">${esc(l.name)}</button>`).join('') || '<span class="hint">No lists</span>'}</div></div>
    ${c ? `<div class="field"><label for="k-st">Status</label><select id="k-st">${['subscribed', 'unsubscribed', 'bounced'].map((s) => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}
    <div class="field"><label for="k-ph">Mobile number <span class="hint">(for texts, with the country code, like +2348012345678)</span></label><input id="k-ph" value="${esc(c?.phone)}" placeholder="+2348012345678">
      ${c ? `<div class="row ck-consent"><label><input type="checkbox" id="k-sms" ${c.sms_status === 'subscribed' ? 'checked' : ''}> Agreed to SMS</label><label><input type="checkbox" id="k-wa" ${c.wa_status === 'subscribed' ? 'checked' : ''}> Agreed to WhatsApp</label></div><div class="hint">Only tick these when this person told you they want texts. Agreeing to emails does not count.${c.text_consent_at ? ` Recorded ${esc(dt(c.text_consent_at))}${c.text_consent_source ? ' (' + esc(c.text_consent_source) + ')' : ''}.` : ''}</div>` : ''}</div>
    <div class="field"><label for="k-fl">Extra fields <span class="hint">(one per line as <code>company=Acme</code>, then use {{company}})</span></label><textarea id="k-fl" rows="3">${esc(Object.entries(c?.fields || {}).map(([k, v]) => `${k}=${v}`).join('\n'))}</textarea></div>
    ${c ? `<div class="field"><label for="k-nt">Notes <span class="hint">(only you see these)</span></label><textarea id="k-nt" rows="3" placeholder="Anything worth remembering about this person…">${esc(c.notes)}</textarea></div>
      <div class="row ck-data"><a class="btn small" id="k-exp" href="#">${icon('download', 14)} Their data</a><span class="grow"></span><button type="button" class="small danger" id="k-del">${icon('trash', 14)} Delete</button><button type="button" class="small danger" id="k-erase">Erase…</button></div>` : ''}</div>
    <div class="ck-foot"><button type="button" class="primary" id="k-save">Save</button><button type="button" id="k-x">Cancel</button></div>`);
  m.el.parentElement.classList.add('drawer');
  m.el.classList.add('ck');
  $('#k-ls', m.el).onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) b.setAttribute('aria-pressed', b.classList.toggle('on')); };
  if (c) {
    $('#k-close', m.el).onclick = m.close;
    $('#k-tabs', m.el).onclick = (e) => {
      const t = e.target.closest('[data-kt]'); if (!t) return;
      $$('#k-tabs .tab', m.el).forEach((x) => { x.classList.toggle('on', x === t); x.setAttribute('aria-selected', x === t); });
      for (const k of ['details', 'activity']) $('#k-p-' + k, m.el).hidden = k !== t.dataset.kt;
    };
  }
  $('#k-x', m.el).onclick = m.close;
  $('#k-save', m.el).onclick = guard(async () => {
    const fields = Object.fromEntries($('#k-fl', m.el).value.split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)).filter(([k, v]) => k?.trim() && v !== undefined).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, '_'), v.trim()]));
    const body = { first_name: $('#k-fn', m.el).value, last_name: $('#k-ln', m.el).value, email: $('#k-em', m.el).value, tags: $('#k-tg', m.el).value, fields, list_ids: $$('#k-ls .on', m.el).map((e) => +e.dataset.id) };
    body.phone = $('#k-ph', m.el).value;
    if (c) body.notes = $('#k-nt', m.el).value;
    if (c) {
      body.status = $('#k-st', m.el).value; await api('/contacts/' + c.id, 'PUT', body);
      for (const [id, channel, was] of [['#k-sms', 'sms', c.sms_status], ['#k-wa', 'whatsapp', c.wa_status]]) { const on = $(id, m.el).checked; if (on !== (was === 'subscribed')) await api(`/contacts/${c.id}/text-consent`, 'POST', { channel, on }); }
    } else await api('/contacts', 'POST', body);
    m.close(); route();
  });
  if (c) {
    api(`/contacts/${c.id}/profile`).then((p) => {
      const when = (t) => (t ? dt(t) : '–'), ico = { sent: ['send', ''], open: ['eye', 'ok'], click: ['link', 'ok'], unsub: ['x', 'warn'], complaint: ['alert', 'err'], bounced: ['reply', 'err'], failed: ['alert', 'err'], joined: ['plus', ''], queued: ['clock', ''], text: ['texts', ''], survey: ['surveys', ''] };
      const stat = (v, l) => `<div class="kpi"><span>${l}</span><b>${v}</b></div>`;
      $('#k-prof', m.el).innerHTML = `<div class="kpis">${stat(`${p.stats.score}<small>/40</small>`, 'Engagement')}${stat(p.stats.sent, 'Received')}${stat(p.stats.opens, 'Opened')}${stat(p.stats.clicks, 'Clicked')}</div><div class="hint">Opens and clicks cover the last 90 days. Last opened ${when(p.stats.last_open)}.</div>`;
      $('#k-act', m.el).innerHTML = `${p.automations.length ? `<h3>In automations</h3>${p.automations.map((a) => `<div class="hint">${esc(a.name)}: ${a.status === 'active' ? 'in progress (step ' + (a.step_index + 1) + ')' : esc(a.ended_reason || a.status)}</div>`).join('')}` : ''}
        <h3>Timeline</h3>${p.timeline.length ? `<ol class="ck-tl">${p.timeline.map((x) => { const [g, tone] = ico[x.kind] || ['info', '']; return `<li><span class="ck-dot ${tone}">${icon(g, 12)}</span><div>${esc(x.text)}<div class="hint">${when(x.t)}</div></div></li>`; }).join('')}</ol>` : '<p class="hint">Nothing yet.</p>'}`;
    }).catch(() => { $('#k-prof', m.el).textContent = ''; $('#k-act', m.el).innerHTML = '<p class="hint">The activity could not be loaded.</p>'; });
    $('#k-exp', m.el).onclick = (e) => { e.preventDefault(); location.href = `/api/contacts/${c.id}/export?ws=${WS}`; };
    $('#k-erase', m.el).onclick = guard(async () => {
      if (!confirm(`Erase ${c.email} permanently?\n\nThis removes the contact and ALL their history (emails received, opens, clicks). It cannot be undone.\n\nTheir address stays on your do-not-email list so they cannot be added back by accident.`)) return;
      const r = await api(`/contacts/${c.id}/erase`, 'POST', { keep_block: true }); m.close(); toast(`Erased (${r.removed.emails} emails and ${r.removed.events} activity records removed)`); route();
    });
  }
  if (c) $('#k-del', m.el).onclick = guard(async () => { if (confirm('Delete this contact?')) { await api('/contacts/bulk', 'POST', { ids: [c.id], action: 'delete' }); m.close(); route(); } });
}

const IMPORT_HELP = {
  add: 'New people are added. People already here keep their details and get any new ones from the file.',
  new: 'Only people who are not in your contacts yet are added. Existing people are left exactly as they are.',
  overwrite: 'New people are added. For people already here, their name, details and tags become what the file says.',
  unsubscribe: 'Everyone in the file is unsubscribed: from the list you pick, or from everything if you pick “everywhere”. Nobody new is added.',
  blocklist: 'Everyone in the file is blocked, even if they are not in your contacts, so they can never be emailed or added again.',
  remove: 'Everyone in the file is taken off the list you pick. They stay in your contacts and keep their other lists.',
};
function importModal() {
  const m = modal(`<h2>Import contacts</h2><p class="sub">Paste emails (one per line) or a CSV with columns like <code>email, first_name, last_name, company</code> — extra columns become {{merge fields}}.</p>
    <div class="field"><textarea id="i-csv" aria-label="Email addresses or CSV to import" rows="7" placeholder="jane@example.com&#10;or&#10;email,first_name,company&#10;jane@example.com,Jane,Acme"></textarea></div>
    <div class="field"><input type="file" id="i-file" aria-label="Or choose a CSV file" accept=".csv,.txt,text/csv,text/plain"></div>
    <div class="field"><label>What should this import do?</label><select id="i-mode">
      <option value="add">Add and update people</option><option value="new">Add new people only</option><option value="overwrite">Add, and replace existing details</option>
      <option value="unsubscribe">Unsubscribe these people</option><option value="blocklist">Block these people</option><option value="remove">Remove these people from a list</option></select>
      <p class="hint" id="i-help" style="margin:6px 0 0"></p></div>
    <div class="two"><div class="field"><label id="i-list-l">Add to list</label><select id="i-list"></select></div>
    <div class="field" id="i-new-f"><label>New list name</label><input id="i-new" value="Imported ${new Date().toLocaleDateString()}"></div></div>
    <div class="field" id="i-tags-f"><label>Tags for these contacts <span class="hint">(optional)</span></label><input id="i-tags"></div>
    <p class="hint" id="i-warn">Only import people who agreed to hear from you. Contacts who previously unsubscribed are never re-subscribed.</p>
    <div class="row"><button class="primary" id="i-go">Import</button><button id="i-check" title="Shows what would happen without changing anything">Check first</button><button id="i-x">Cancel</button></div><div id="i-res"></div>`);
  const el = (id) => $(id, m.el), listOpts = (first) => `<option value="">${first}</option>` + cache.lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('');
  let last = null;
  const sync = () => {
    const mode = el('#i-mode').value, adds = ['add', 'new', 'overwrite'].includes(mode), keep = el('#i-list').value;
    el('#i-help').textContent = IMPORT_HELP[mode];
    el('#i-list-l').textContent = adds ? 'Add to list' : mode === 'remove' ? 'Remove from list' : 'Which list';
    el('#i-list').innerHTML = listOpts(adds ? '— new list —' : mode === 'remove' ? '— pick a list —' : mode === 'unsubscribe' ? '— everywhere (all emails) —' : '— everywhere —'); el('#i-list').value = keep;
    if (mode === 'blocklist') { el('#i-list').value = ''; el('#i-list').disabled = true; } else el('#i-list').disabled = false;
    el('#i-new-f').style.display = adds && !el('#i-list').value ? '' : 'none'; el('#i-tags-f').style.display = adds ? '' : 'none';
    el('#i-warn').style.display = adds ? '' : 'none';
  };
  el('#i-mode').onchange = sync; el('#i-list').onchange = sync; sync();
  el('#i-x').onclick = m.close;
  el('#i-file').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = await readText(f);
    if (text.startsWith('PK')) { e.target.value = ''; return toast('That is an Excel or zip file. In your spreadsheet choose “Save as” → CSV, then pick that file.', true); }
    el('#i-csv').value = text;
  };
  const body = (dryRun) => ({ csv: el('#i-csv').value, listId: el('#i-list').value || null, newListName: el('#i-new').value, tags: el('#i-tags').value, mode: el('#i-mode').value, dryRun });
  const show = (r) => {
    const n = (v, w) => (v ? `<li><b>${v}</b> ${w}</li>` : '');
    const items = [n(r.added, r.dryRun ? 'would be added' : `added to <b>${esc((CLIENTS.find((c) => String(c.id) === WS) || {}).name || 'this client')}</b>`), n(r.updated, r.dryRun ? 'would be updated' : 'updated'), n(r.skippedExisting, 'already here, left untouched'), n(r.unsubscribed, r.dryRun ? 'would be unsubscribed' : 'unsubscribed'), n(r.blocklisted, r.dryRun ? 'would be blocked' : 'blocked'), n(r.removed, r.dryRun ? 'would be removed from the list' : 'removed from the list'), n(r.notFound, 'not found'), n(r.duplicates, 'repeated in the file'), n(r.invalid, `not valid email addresses${r.invalidSamples.length ? ` (${r.invalidSamples.map(esc).join(', ')})` : ''}`), n(r.skippedUnsubscribed, 'unsubscribed earlier (kept unsubscribed)'), n(r.suppressed, 'on your block list (skipped)'), n(r.blocked, `skipped by your signup rules${r.blockedSamples?.length ? ': ' + r.blockedSamples.map(esc).join(', ') : ''}`)].join('');
    el('#i-res').innerHTML = `<div class="card" style="margin-top:14px"><b>${r.dryRun ? 'Check only: nothing was changed' : 'Done'}</b> · ${r.rows} ${r.rows === 1 ? 'row' : 'rows'} read<ul style="margin:8px 0 0 18px;padding:0">${items || '<li>Nothing to do.</li>'}</ul>${r.problems.length ? `<p style="margin:10px 0 0"><button class="small" id="i-rep">${icon('download', 14)} Download the ${r.problems.length} rows that need a look (CSV)</button></p>` : ''}</div>`;
    const rep = el('#i-rep'); if (rep) rep.onclick = () => {
      const q = (v) => { const t = String(v ?? ''); return '"' + (/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replace(/"/g, '""') + '"'; }, csv = 'row,email,what happened\n' + r.problems.map((p) => [p.row, q(p.email), q(p.reason)].join(',')).join('\n');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'import-report.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    };
  };
  el('#i-check').onclick = guard(async () => { last = await api('/contacts/import', 'POST', body(true)); show(last); });
  el('#i-go').onclick = guard(async () => {
    const mode = el('#i-mode').value;
    if (['unsubscribe', 'blocklist', 'remove'].includes(mode) && !confirm(`${IMPORT_HELP[mode]}\n\nDo this now? Use “Check first” if you want to see the numbers before anything changes.`)) return;
    const r = await api('/contacts/import', 'POST', body(false)); show(r);
    el('#i-go').textContent = 'Import more'; setTimeout(() => route(), 50);
  });
}

// Automations
// ---------- Automations ----------
const TRIGGER_NAMES = { list_join: 'Someone joins a list', tag_added: 'Someone gets a tag', link_click: 'Someone clicks a link', email_open: 'Someone opens a campaign email', date: 'A date on their profile arrives (birthday, renewal…)' };
const STEP_INFO = { email: ['mail', 'Send an email', 'brand'], wait: ['clock', 'Wait', 'muted'], condition: ['branch', 'If / else', 'warn'], tag: ['tag', 'Add or remove tags', 'ok'], list: ['list', 'Add or remove from a list', 'ok'], end: ['pause', 'Stop here', 'err'] };
const RULE_NAMES = { opened_previous: 'opened the previous email', clicked_previous: 'clicked a link in the previous email', opened_any: 'opened any email in this automation', clicked_any: 'clicked any link in this automation', has_tag: 'has the tag…', in_list: 'is on the list…', field_equals: 'has a profile detail equal to…', opened_days: 'opened any email in the last … days' };
const OFFSETS = [[0, 'on the day'], [1, '1 day before'], [3, '3 days before'], [7, '7 days before'], [14, '2 weeks before'], [30, '30 days before'], [-1, '1 day after'], [-7, '7 days after']];
const trigSummary = (t, camps, lists) => ({
  list_join: () => `joins “${lists.find((l) => l.id === t.list_id)?.name || '?'}”`, tag_added: () => `gets the tag “${t.tag}”`,
  link_click: () => `clicks ${t.url_contains ? `a link containing “${t.url_contains}”` : 'a link'}${t.campaign_id ? ` in “${camps.find((c) => c.id === t.campaign_id)?.name || '?'}”` : ''}`,
  email_open: () => `opens ${t.campaign_id ? `“${camps.find((c) => c.id === t.campaign_id)?.name || '?'}”` : 'a campaign email'}`,
  date: () => `${t.field || 'date'} ${OFFSETS.find((o) => o[0] === t.offset_days)?.[1] || 'arrives'}`,
}[t.type]?.() || '');

const classicAutomation = async (id) => {
  const [all_, camps, stats] = await Promise.all([api('/automations'), api('/campaigns'), api(`/automations/${id}/stats`).catch(() => null)]);
  const a = all_.find((x) => x.id == id);
  if (!a) return go('#/automations');
  a.config.triggers ||= []; a.config.goals ||= [];
  let st = stats;
  const lists = cache.lists;
  const listOpts = (sel, blank) => `${blank ? `<option value="">${blank}</option>` : ''}${lists.map((l) => `<option value="${l.id}" ${l.id == sel ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}`;
  const campOpts = (sel) => `<option value="">Any campaign</option>${camps.map((c) => `<option value="${c.id}" ${c.id == sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
  const num = (v, key, i, ph) => `<input type="number" min="0" step="1" class="mini" data-k="${key}" data-i="${i}" value="${v ?? 0}" title="${ph}" aria-label="Wait, ${ph}">`;
  const isEnd = (s) => s.type === 'end';

  // "go to" jumps must point forward; keep them valid when steps move or are removed
  function remap(fn) {
    a.steps.forEach((s) => { if (s.type === 'condition') for (const k of ['then', 'else']) if (s[k]?.do === 'goto') { const n = fn(Number(s[k].step)); if (n == null) s[k] = { do: 'continue' }; else s[k].step = n; } });
  }
  function fixJumps() {
    let fixed = 0;
    a.steps.forEach((s, i) => { if (s.type === 'condition') for (const k of ['then', 'else']) if (s[k]?.do === 'goto' && !(Number(s[k].step) > i && Number(s[k].step) < a.steps.length)) { s[k] = { do: 'continue' }; fixed++; } });
    if (fixed) toast(`${fixed} “go to” jump pointed backwards, so it was changed to “continue”.`);
  }

  const actionSelect = (s, k, i) => {
    const x = s[k] || { do: 'continue' };
    const later = a.steps.map((t, j) => [j, t]).filter(([j]) => j > i);
    return `<select data-act="${k}" data-i="${i}" class="auto" aria-label="If ${k === 'then' ? 'yes' : 'no'}"><option value="continue" ${x.do === 'continue' ? 'selected' : ''}>carry on with the next step</option><option value="end" ${x.do === 'end' ? 'selected' : ''}>stop here</option>${later.map(([j, t]) => `<option value="goto:${j}" ${x.do === 'goto' && Number(x.step) === j ? 'selected' : ''}>jump to step ${j + 1} (${STEP_INFO[t.type || 'email'][1].toLowerCase()})</option>`).join('')}</select>`;
  };
  const ruleParams = (s, i) => {
    const r = s.rule || {};
    if (r.kind === 'has_tag') return `<input class="auto" data-r="tag" data-i="${i}" aria-label="Tag" placeholder="tag" value="${esc(r.tag)}">`;
    if (r.kind === 'in_list') return `<select class="auto" data-r="list_id" data-i="${i}" aria-label="List">${listOpts(r.list_id, 'choose a list')}</select>`;
    if (r.kind === 'field_equals') return `<input class="auto" data-r="field" data-i="${i}" aria-label="Profile detail" placeholder="detail, e.g. City" value="${esc(r.field)}"> = <input class="auto" data-r="value" data-i="${i}" aria-label="Value" placeholder="value" value="${esc(r.value)}">`;
    if (r.kind === 'opened_days') return `<input type="number" min="1" class="mini" data-r="days" data-i="${i}" value="${r.days || 7}" aria-label="Number of days"> days`;
    return '';
  };

  const stepCard = (s, i) => {
    const t = s.type || 'email', [ic, label, col] = STEP_INFO[t], sx = st?.steps?.[i];
    let body = '';
    if (t === 'email') body = `<div class="row">Wait ${num(s.delay_days, 'delay_days', i, 'days')} days ${num(s.delay_hours, 'delay_hours', i, 'hours')} hours, then send: <b>${esc(s.subject || '(no subject yet)')}</b> <span class="badge">${s.mode === 'text' ? 'plain text' : 'HTML'}</span> <button class="small" data-edit="${i}">${icon('edit', 14)} Write the email</button></div>
      ${sx && (sx.sent || sx.waiting) ? `<div class="hint">${sx.sent} sent · ${pct(sx.opens, sx.sent)} opened · ${pct(sx.clicks, sx.sent)} clicked${sx.waiting ? ` · ${sx.waiting} waiting here` : ''}</div>` : ''}`;
    else if (t === 'wait') body = `<div class="row">Wait ${num(s.delay_days, 'delay_days', i, 'days')} days ${num(s.delay_hours, 'delay_hours', i, 'hours')} hours before the next step.${sx?.waiting ? ` <span class="hint">${sx.waiting} waiting here</span>` : ''}</div><div class="hint">Tip: put a wait before an if/else, so contacts have time to open or click.</div>`;
    else if (t === 'condition') body = `<div class="row">If the person <select class="auto" data-rule="${i}" aria-label="Condition">${Object.entries(RULE_NAMES).map(([k, n]) => `<option value="${k}" ${s.rule?.kind === k ? 'selected' : ''}>${n}</option>`).join('')}</select> ${ruleParams(s, i)}</div>
      <div class="row" style="margin-top:8px"><b>Yes →</b> ${actionSelect(s, 'then', i)}</div><div class="row" style="margin-top:6px"><b>No →</b> ${actionSelect(s, 'else', i)}</div>`;
    else if (t === 'tag') body = `<div class="row">Add tags <input class="auto" data-tags="add" data-i="${i}" aria-label="Tags to add" placeholder="vip, customer" value="${esc((s.add || []).join(', '))}"> remove tags <input class="auto" data-tags="remove" data-i="${i}" aria-label="Tags to remove" placeholder="lead" value="${esc((s.remove || []).join(', '))}"></div>`;
    else if (t === 'list') body = `<div class="row">Add to <select class="auto" data-list="add" data-i="${i}" aria-label="Add to list">${listOpts(s.add, '— no change —')}</select> remove from <select class="auto" data-list="remove" data-i="${i}" aria-label="Remove from list">${listOpts(s.remove, '— no change —')}</select></div>`;
    else body = '<div class="hint">The automation ends here for this person. Use it at the end of a branch.</div>';
    return `<div class="stepcard c-${col}"><div class="row between"><div class="row"><span class="step-num">${i + 1}</span><b>${icon(ic, 14)} ${label}</b></div>
      <div class="row"><button class="small ghost" data-up="${i}" ${i === 0 ? 'disabled' : ''} title="Move up" aria-label="Move step ${i + 1} up">↑</button><button class="small ghost" data-down="${i}" ${i === a.steps.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move step ${i + 1} down">↓</button><button class="small ghost danger" data-del="${i}" title="Remove" aria-label="Remove step ${i + 1}">${icon('x', 14)}</button></div></div>${body}</div>`;
  };

  const trigRow = (t, i) => `<div class="trigrow"><b>${TRIGGER_NAMES[t.type]}</b>
      ${t.type === 'list_join' ? `<select class="auto" data-t="list_id" data-i="${i}" aria-label="Trigger list">${listOpts(t.list_id, '— choose a list —')}</select>` : ''}
      ${t.type === 'tag_added' ? `<input class="auto" data-t="tag" data-i="${i}" aria-label="Trigger tag" placeholder="the tag, e.g. vip" value="${esc(t.tag)}">` : ''}
      ${t.type === 'link_click' ? `<select class="auto" data-t="campaign_id" data-i="${i}" aria-label="Campaign">${campOpts(t.campaign_id)}</select> <input class="auto" data-t="url_contains" data-i="${i}" aria-label="Link contains" placeholder="link contains… (optional, e.g. pricing)" value="${esc(t.url_contains)}">` : ''}
      ${t.type === 'email_open' ? `<select class="auto" data-t="campaign_id" data-i="${i}" aria-label="Campaign">${campOpts(t.campaign_id)}</select>` : ''}
      ${t.type === 'date' ? `<input class="auto" data-t="field" data-i="${i}" aria-label="Date field" placeholder="profile detail, e.g. Birthday" value="${esc(t.field)}"> <select class="auto" data-t="offset_days" data-i="${i}" aria-label="When, relative to the date">${OFFSETS.map(([v, n]) => `<option value="${v}" ${v === t.offset_days ? 'selected' : ''}>${n}</option>`).join('')}</select> <select class="auto" data-t="repeat" data-i="${i}" aria-label="Repeat"><option value="yearly" ${t.repeat !== 'once' ? 'selected' : ''}>every year</option><option value="once" ${t.repeat === 'once' ? 'selected' : ''}>only that date</option></select>` : ''}
      <button class="small ghost danger" data-tdel="${i}" title="Remove this trigger" aria-label="Remove">${icon('x', 14)}</button></div>`;
  const goalRow = (g, i) => `<div class="trigrow">${g.type === 'tag' ? `…they get the tag <input class="auto" data-g="tag" data-i="${i}" aria-label="Stop when they get the tag" value="${esc(g.tag)}" placeholder="e.g. bought">` : g.type === 'list' ? `…they join <select class="auto" data-g="list_id" data-i="${i}" aria-label="Stop when they join the list">${listOpts(g.list_id, '— choose a list —')}</select>` : '…they click a link in this automation’s emails'} <button class="small ghost danger" data-gdel="${i}" title="Remove" aria-label="Remove">${icon('x', 14)}</button></div>`;

  const summary = () => st && st.enrolled ? `${st.enrolled} ${st.enrolled === 1 ? 'contact has' : 'contacts have'} entered · ${st.active} in progress · ${st.completed + st.stopped} finished${st.ended?.goal ? ` (${st.ended.goal} reached the goal)` : ''}${st.ended?.unsubscribed ? ` · ${st.ended.unsubscribed} unsubscribed` : ''}` : 'Nobody has entered yet.';

  const render = () => {
    const y = window.scrollY;
    main.innerHTML = `<div class="row between"><div><h1>${esc(a.name)}</h1><p class="sub" id="a-sum">${summary()}</p></div>
      <div class="row"><label style="margin:0"><input type="checkbox" id="a-act" ${a.active ? 'checked' : ''}> Active</label><button class="primary" id="a-save">Save</button><button class="danger" id="a-del">Delete</button></div></div>
    <div class="card"><div class="two"><div class="field"><label>Name</label><input id="a-name" value="${esc(a.name)}"></div><div class="field"><label>Send from</label><select id="a-acc">${cache.accounts.map((x) => `<option value="${x.id}" ${x.id === a.account_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div></div></div>
    <div class="card"><h2>1 · Starts when…</h2>${a.config.triggers.map(trigRow).join('') || '<p class="hint">Choose what makes someone enter this automation.</p>'}
      <div class="row" style="margin-top:8px"><select id="t-add" class="auto" aria-label="Add a trigger"><option value="">Add a trigger…</option>${Object.entries(TRIGGER_NAMES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select><button class="small" id="a-enr">Also add contacts who already match</button></div>
      <label style="margin-top:10px"><input type="checkbox" id="a-re" ${a.config.reenroll ? 'checked' : ''}> Let the same person go through it again if it triggers again <span class="hint">(birthdays use this automatically)</span></label></div>
    <div class="card"><h2>2 · What happens next</h2><div class="flow">${a.steps.map(stepCard).join('') || '<p class="hint">No steps yet. Add the first one below.</p>'}</div>
      <div class="row" style="margin-top:12px">${Object.entries(STEP_INFO).map(([k, [ic, l]]) => `<button class="small" data-add="${k}">${icon(ic, 14)} ${l}</button>`).join('')}</div></div>
    <div class="card"><h2>3 · Stop early when… <span class="hint">(optional)</span></h2>${a.config.goals.map(goalRow).join('') || '<p class="hint">For example: stop the follow-ups once they buy. People who unsubscribe always stop.</p>'}
      <div class="row" style="margin-top:8px"><select id="g-add" class="auto" aria-label="Add a stop condition"><option value="">Add a stop condition…</option><option value="tag">They get a tag</option><option value="list">They join a list</option><option value="click">They click a link in this automation</option></select></div></div>`;
    window.scrollTo(0, y);
    bind();
  };

  const pull = () => { a.name = $('#a-name').value; a.account_id = +$('#a-acc').value;
    { const have = extraFroms(cache.accounts.find((x) => x.id === a.account_id)).map((f) => f.email); for (const s of a.steps) if (s.from_addr && !have.includes(s.from_addr)) s.from_addr = ''; } a.active = $('#a-act').checked; a.config.reenroll = $('#a-re').checked; };
  function bind() {
    $$('input.mini').forEach((el) => el.oninput = () => { if (el.dataset.k) a.steps[el.dataset.i][el.dataset.k] = +el.value; else if (el.dataset.r) a.steps[el.dataset.i].rule[el.dataset.r] = +el.value; });
    $$('[data-rule]').forEach((el) => el.onchange = () => { pull(); const s = a.steps[el.dataset.rule]; s.rule = { kind: el.value }; render(); });
    $$('[data-r]:not(.mini)').forEach((el) => el.oninput = el.onchange = () => { const k = el.dataset.r; a.steps[el.dataset.i].rule[k] = k === 'list_id' ? +el.value || null : el.value; });
    $$('[data-act]').forEach((el) => el.onchange = () => { const [d, n] = el.value.split(':'); a.steps[el.dataset.i][el.dataset.act] = d === 'goto' ? { do: 'goto', step: +n } : { do: d }; });
    $$('[data-tags]').forEach((el) => el.oninput = () => { a.steps[el.dataset.i][el.dataset.tags] = el.value.split(',').map((x) => x.trim()).filter(Boolean); });
    $$('[data-list]').forEach((el) => el.onchange = () => { a.steps[el.dataset.i][el.dataset.list] = +el.value || null; });
    $$('[data-t]').forEach((el) => el.oninput = el.onchange = () => { const k = el.dataset.t; a.config.triggers[el.dataset.i][k] = ['list_id', 'campaign_id', 'offset_days'].includes(k) ? (el.value === '' ? null : +el.value) : el.value; });
    $$('[data-g]').forEach((el) => el.oninput = el.onchange = () => { const k = el.dataset.g; a.config.goals[el.dataset.i][k] = k === 'list_id' ? +el.value || null : el.value; });
    $$('[data-tdel]').forEach((b) => b.onclick = () => { pull(); a.config.triggers.splice(+b.dataset.tdel, 1); render(); });
    $$('[data-gdel]').forEach((b) => b.onclick = () => { pull(); a.config.goals.splice(+b.dataset.gdel, 1); render(); });
    $('#t-add').onchange = (e) => { pull(); const t = e.target.value; if (!t) return; a.config.triggers.push({ list_join: { type: t, list_id: null }, tag_added: { type: t, tag: '' }, link_click: { type: t, campaign_id: null, url_contains: '' }, email_open: { type: t, campaign_id: null }, date: { type: t, field: 'Birthday', offset_days: 0, repeat: 'yearly' } }[t]); render(); };
    $('#g-add').onchange = (e) => { pull(); const t = e.target.value; if (!t) return; a.config.goals.push(t === 'tag' ? { type: 'tag', tag: '' } : t === 'list' ? { type: 'list', list_id: null } : { type: 'click' }); render(); };
    $$('[data-add]').forEach((b) => b.onclick = () => {
      pull(); const t = b.dataset.add;
      a.steps.push({ email: { type: 'email', mode: 'html', subject: '', html: '', text: '', delay_days: a.steps.some((s) => (s.type || 'email') === 'email') ? 2 : 0, delay_hours: 0 }, wait: { type: 'wait', delay_days: 2, delay_hours: 0 }, condition: { type: 'condition', rule: { kind: 'opened_previous' }, then: { do: 'continue' }, else: { do: 'end' } }, tag: { type: 'tag', add: [], remove: [] }, list: { type: 'list', add: null, remove: null }, end: { type: 'end' } }[t]);
      if (t === 'email') stepModal(a.steps.length - 1); else render();
    });
    $$('[data-edit]').forEach((b) => b.onclick = () => { pull(); stepModal(+b.dataset.edit); });
    $$('[data-del]').forEach((b) => b.onclick = () => { pull(); const r = +b.dataset.del; a.steps.splice(r, 1); remap((o) => (o === r ? null : o > r ? o - 1 : o)); render(); });
    const move = (i, j) => { pull(); [a.steps[i], a.steps[j]] = [a.steps[j], a.steps[i]]; remap((o) => (o === i ? j : o === j ? i : o)); fixJumps(); render(); };
    $$('[data-up]').forEach((b) => b.onclick = () => move(+b.dataset.up, +b.dataset.up - 1));
    $$('[data-down]').forEach((b) => b.onclick = () => move(+b.dataset.down, +b.dataset.down + 1));
    const persist = async () => {
      pull(); fixJumps();
      if (a.active && !a.config.triggers.length) throw new Error('Choose what starts this automation before turning it on.');
      if (a.active && !a.steps.length) throw new Error('Add at least one step before turning it on.');
      await api('/automations/' + a.id, 'PUT', { name: a.name, account_id: a.account_id, steps: a.steps, config: a.config, active: a.active });
      st = await api(`/automations/${a.id}/stats`).catch(() => st);
    };
    $('#a-save').onclick = guard(async () => { await persist(); toast('Saved'); render(); });
    $('#a-del').onclick = guard(async () => { if (confirm('Delete this automation? People currently in it will stop.')) { await api('/automations/' + a.id, 'DELETE'); go('#/automations'); } });
    $('#a-enr').onclick = guard(async () => { await persist(); const r = await api(`/automations/${a.id}/enroll-existing`, 'POST'); toast(`${r.enrolled} ${r.enrolled === 1 ? 'contact' : 'contacts'} added`); st = await api(`/automations/${a.id}/stats`); render(); });
  }

  function stepModal(i) {
    const s = a.steps[i];
    const m = modal(`<h2>Email (step ${i + 1})</h2><div id="ed"></div><div class="field" style="margin-top:12px"><label>Replies</label><div id="s-rp"></div></div><div id="s-from" style="margin-top:12px"></div><div class="field" style="margin-top:12px"><label>Attachments</label><div id="s-att"></div><input type="file" id="s-file" multiple><div class="hint" id="s-msg">Sent with this email to everyone who reaches it. Up to 10 MB per file.</div></div><div class="row" style="margin-top:14px"><button class="primary" id="sk">Done</button><button id="sl">${icon('templates', 14)} Load starter</button></div>`, { wide: true });
    const ed = createEditor($('#ed', m.el), s);
    const drawAtt = async () => {
      const all = await api(`/attachments?scope=automation&owner_id=${a.id}`).catch(() => []), mine = all.filter((f) => (s.attach_ids || []).includes(f.id));
      $('#s-att', m.el).innerHTML = mine.map((f) => `<div class="row between attrow"><span>${esc(f.name)} <span class="hint">${fileKb(f.size)}</span></span><button class="small ghost danger" data-sdel="${f.id}" title="Remove" aria-label="Remove">${icon('x', 14)}</button></div>`).join('') || '<span class="hint">No files attached to this email.</span>';
      $$('[data-sdel]', m.el).forEach((b) => b.onclick = guard(async () => { await api('/attachments/' + b.dataset.sdel, 'DELETE'); s.attach_ids = (s.attach_ids || []).filter((x) => x !== +b.dataset.sdel); drawAtt(); }));
    };
    const paintRp = () => { $('#s-rp', m.el).innerHTML = replyBox(s.reply_mode, s.reply_to, 'srp'); $$('input[name="srp"]', m.el).forEach((r) => r.onchange = () => { s.reply_mode = r.value; s.reply_to = ''; paintRp(); }); $('#srp-to', m.el).oninput = (e) => { s.reply_to = e.target.value; }; };
    paintRp();
    senderFields($('#s-from', m.el), cache.accounts.find((x) => x.id === a.account_id), s);
    drawAtt();
    $('#s-file', m.el).onchange = guard(async (e) => {
      const msg = $('#s-msg', m.el); msg.textContent = 'Uploading…';
      try { for (const f of [...e.target.files]) { const r = await api('/attachments', 'POST', { scope: 'automation', owner_id: a.id, name: f.name, type: f.type, data: await readFile(f) }); s.attach_ids = [...(s.attach_ids || []), r.id]; } e.target.value = ''; msg.textContent = 'Added. Press Save on the automation to keep the changes.'; drawAtt(); }
      catch (err) { msg.innerHTML = `<b style="color:var(--err)">${esc(err.message)}</b>`; e.target.value = ''; }
    });
    $('#sl', m.el).onclick = templatePicker(s, ed); $('#sk', m.el).onclick = () => { m.close(); render(); };
  }
  render();
};

initAnalytics({ $, $$, esc, api, main, go, store, views, toast, guard, nav: () => navToken });
initInbox({ $, $$, esc, toast, guard, api, modal, main, every, nav: () => navToken, store, cache, views, ws: () => WS, loadRefs, readFile, fileKb, debounce });
initCalendar({ $, $$, esc, toast, guard, api, modal, main, go, store, views, nav: () => navToken, switchClient, ws: () => WS, debounce });
initForms({ $, $$, esc, toast, guard, api, modal, main, go, store, views, nav: () => navToken, cache, debounce, loadRefs });
initSurveys({ $, $$, esc, toast, guard, api, modal, main, go, views, nav: () => navToken });
initTexts({ $, $$, esc, toast, guard, api, modal, main, go, views, nav: () => navToken, cache, every });
tplApi = initTemplates({ $, $$, esc, toast, guard, api, modal, main, go, views, nav: () => navToken, cache, createEditor, debounce, route });
clApi = initClients({ $, $$, esc, toast, guard, api, modal, main, go, store, views, nav: () => navToken, switchClient, ws: () => WS, applyClients, debounce, colors: CLIENT_COLORS, clients: () => CLIENTS });
initReports({ $, $$, esc, toast, guard, api, modal, main, store, views, nav: () => navToken, cache, dt, switchClient, route, ws: () => WS, debounce });
initDeliverability({ $, $$, esc, toast, guard, api, modal, main, store, views, nav: () => navToken, cache, dt, route, ws: () => WS, debounce, go });
settingsApi = initSettings({ $, $$, esc, toast, guard, api, main, store, cache, dt, route, go, applyTheme, getTheme, debounce });
initHome({ $, $$, esc, toast, guard, api, modal, main, go, store, views, nav: () => navToken, cache, dt, switchClient, composeModal, importModal, openPalette });
initAutomations({ $, $$, esc, toast, guard, api, modal, main, go, dt, pct, every, nav: () => navToken, store, cache, views, createEditor, templatePicker, replyBox, fileKb, readFile, ask, loadRefs, loadClassic: (id) => classicAutomation(id) });

// Quick compose + inbox
function composeModal(prefill = {}) {
  const st = { mode: 'html', subject: prefill.subject || '', html: '', text: prefill.text || '', preheader: '' };
  const m = modal(`<h2>Send an email</h2><div class="two"><div class="field"><label>From</label><select id="q-acc">${cache.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div><div class="field"><label>To</label><input id="q-to" value="${esc(prefill.to || '')}" placeholder="name@example.com"></div></div><div id="ed"></div>
    <div class="field" style="margin-top:10px"><label>Replies</label><div id="q-rp"></div></div>
    <div id="q-from" style="margin-top:10px"></div>
    <div class="field" style="margin-top:10px"><label>Attachments <span class="hint">(optional, up to 5 files)</span></label><input type="file" id="q-files" multiple></div>
    <div class="row" style="margin-top:14px"><button class="primary" id="q-send">Send</button><button id="q-x">Cancel</button></div>`, { wide: true });
  if (prefill.text) st.mode = 'text';
  createEditor($('#ed', m.el), st, { onChange: () => {} });
  const paintQ = () => { $('#q-rp', m.el).innerHTML = replyBox(st.reply_mode, st.reply_to, 'qrp'); $$('input[name="qrp"]', m.el).forEach((r) => r.onchange = () => { st.reply_mode = r.value; st.reply_to = ''; paintQ(); }); $('#qrp-to', m.el).oninput = (e) => { st.reply_to = e.target.value; }; };
  paintQ();
  const drawFrom = () => senderFields($('#q-from', m.el), cache.accounts.find((a) => a.id === +$('#q-acc', m.el).value), st);
  drawFrom(); $('#q-acc', m.el).onchange = drawFrom;
  $('#q-x', m.el).onclick = m.close;
  $('#q-send', m.el).onclick = guard(async () => { const attachments = []; for (const f of [...$('#q-files', m.el).files]) attachments.push({ name: f.name, type: f.type, data: await readFile(f) }); const r = await api('/send-single', 'POST', { account_id: +$('#q-acc', m.el).value, to: $('#q-to', m.el).value, ...st, attachments, in_reply_to: prefill.in_reply_to }); toast(`Sent to ${r.sent} address(es)`); m.close(); });
}
// Settings
const PRESETS = {
  gmail: { name: 'Gmail', host: 'smtp.gmail.com', port: 465, secure: 1, imap_host: 'imap.gmail.com', hint: 'Use an App Password (Google Account → Security → 2-Step Verification → App passwords). Gmail limits ~500 emails/day.', daily_limit: 450 },
  outlook: { name: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: 0, imap_host: 'outlook.office365.com', hint: 'Your SMTP login is your full email address. Some tenants need SMTP AUTH enabled by an admin.', daily_limit: 300 },
  yahoo: { name: 'Yahoo Mail', host: 'smtp.mail.yahoo.com', port: 465, secure: 1, imap_host: 'imap.mail.yahoo.com', hint: 'Create an App Password in Yahoo Account Security.', daily_limit: 400 },
  zoho: { name: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, secure: 1, imap_host: 'imap.zoho.com', hint: 'Use an app-specific password.', daily_limit: 0 },
  zeptomail: { name: 'ZeptoMail (Zoho) — transactional only', type: 'zeptomail', host: 'com', hint: 'For automatic, one-to-one emails only (welcome messages, confirmations, receipts). Zoho does not allow newsletters or promotional campaigns on ZeptoMail, so use Amazon SES, SendGrid or Mailgun for those. Paste the “Send Mail token” from ZeptoMail (Mail Agent → SMTP/API) and pick the region of your account. Verify your sending domain in ZeptoMail first. Set up the bounce webhook in Settings.', per_minute: 60 },
  ses: { name: 'Amazon SES', type: 'ses', host: 'us-east-1', hint: 'Best for large lists. In AWS: verify your domain in SES, request production access, then create an IAM user with SES send permission and paste its access key. Set up the bounce webhook in Settings.', per_minute: 100 },
  brevo: { name: 'Brevo (Sendinblue)', type: 'brevo', hint: 'Create an API key in Brevo (your name → SMTP & API → API Keys, a “v3” key) and paste it here. Verify your sender address or domain in Brevo first (Senders, Domains & Dedicated IPs). If you use Brevo’s “Authorized IPs” security setting, allow this computer’s IP or turn it off. The free plan sends up to 300 emails a day. Set up the bounce webhook in Settings.', per_minute: 100, daily_limit: 300 },
  sendgrid: { name: 'SendGrid', type: 'sendgrid', hint: 'Paste a SendGrid API key with “Mail Send” permission, and authenticate your domain in SendGrid first.', per_minute: 100 },
  mailgun: { name: 'Mailgun', type: 'mailgun', user: 'us', hint: 'Use your Mailgun sending domain and a Mailgun API key. Choose EU if your account is in the EU region.', per_minute: 100 },
  custom: { name: 'Other SMTP server', host: '', port: 587, secure: 0, imap_host: '', hint: 'Works with Brevo, ZeptoMail, Mailgun, SendGrid, Amazon SES, your web host — use their SMTP details. These are best for big lists.', daily_limit: 0 },
  sink: { name: 'Test mode (sandbox)', type: 'sink', hint: 'Nothing is really sent. Emails are saved to the Test Outbox in Inbox so you can see exactly what recipients would get.' },
};
views.settings = async (op, id) => {
  const s = await api('/settings');
  setTimeout(() => { if (op === 'edit') { const a = cache.accounts.find((x) => x.id == id); if (a) accountModal(a); history.replaceState(null, '', '#/settings'); } }, 0);
  main.innerHTML = `<h1>Settings</h1><p class="sub">Connect your email accounts and set sender details.</p>
  <div class="card"><div class="row between"><h2 style="margin:0">Sending accounts</h2><button class="primary adm" id="s-add">${icon('plus', 14)} Add account</button></div>
  ${cache.accounts.length ? `<table style="margin-top:12px"><tr><th>Name</th><th>From</th><th>Server</th><th>Pace</th><th></th></tr>${cache.accounts.map((a) => `<tr><td><b>${esc(a.name)}</b>${a.auth_error ? '<div><span class="badge failed" title="' + esc(a.auth_error) + '">Wrong username/password</span></div>' : a.in_error ? '<div><span class="badge warn" title="' + esc(a.in_error) + '">Incoming mail login failed</span></div>' : ''}</td><td>${esc(a.from_email || '—')}</td><td>${a.type === 'sink' ? 'Test mode' : ['ses', 'sendgrid', 'mailgun', 'zeptomail', 'brevo'].includes(a.type) ? a.type.toUpperCase() + ' API' : esc(a.host) + ':' + a.port}</td><td>${a.per_minute || 30}/min${a.effective_cap ? ` · ${a.effective_cap}/day` : ''}${a.warmup ? ' · warm-up' : ''}</td><td class="row"><button class="small adm" data-t="${a.id}">Test</button><button class="small adm" data-e="${a.id}">Edit</button></td></tr>`).join('')}</table>` : '<p class="hint" style="margin-top:12px">No accounts yet. Add one (or a Test mode to practise).</p>'}</div>
  <div class="card"><h2>Compliance & tracking</h2><div class="field"><label>Your business name &amp; postal address <span class="hint">(added to every email footer — required by anti-spam laws like CAN-SPAM)</span></label><input id="s-addr" value="${esc(s.company_address)}" placeholder="Acme Inc, 123 Main St, City, Country"></div>
  
  <div class="field"><label>Public web address of this app <span class="hint">(used in open-tracking, click-tracking and unsubscribe links)</span></label><input id="s-base" value="${esc(s.base_url)}"><div class="hint">Recipients' devices must be able to reach this address. On your own computer it's <code>http://localhost:${s.port}</code>, which only works for you. To make unsubscribe &amp; tracking work for everyone, expose MailPilot with a free tunnel (e.g. Cloudflare Tunnel or ngrok) and paste its https address here.</div></div>
  <button class="primary adm" id="s-save">Save</button><p class="hint">Data is stored in: <code>${esc(s.data_dir)}</code> — back up this folder to back up everything.</p></div>`;
  ownerGet('/webhooks').then((w) => {
    const u = (n) => `${w.base}/webhook/${w.secret}/${n}`;
    $('#main').insertAdjacentHTML('beforeend', `<div class="card"><h2>Bounce & complaint webhooks</h2><p class="hint" style="margin-top:-6px">If you send through Brevo, SendGrid, Mailgun, Postmark, Resend, Mailjet, MailerSend, ZeptoMail or Amazon SES, tell the provider to report bounces and spam complaints to these addresses so MailPilot can suppress those contacts automatically. They need your <b>public web address</b> above to be reachable from the internet. Keep these links private.</p>
      <div class="field"><label>SendGrid → Settings → Mail Settings → Event Webhook (tick Bounced, Dropped, Spam Reports)</label><input readonly value="${esc(u('sendgrid'))}"></div>
      <div class="field"><label>Mailgun → Sending → Webhooks (add “Permanent failure” and “Spam complaints”)</label><input readonly value="${esc(u('mailgun'))}"></div>
      <div class="field"><label>Brevo → Transactional → Settings → Webhooks (tick Hard bounce, Blocked, Invalid email, Spam, Unsubscribed)</label><input readonly value="${esc(u('brevo'))}"></div>
      <div class="field"><label>ZeptoMail → Mail Agent → Webhooks (tick Hard bounce)</label><input readonly value="${esc(u('zeptomail'))}"></div>
      <div class="field"><label>Postmark → your server → Webhooks (tick Bounce, Spam complaint, Subscription change)</label><input readonly value="${esc(u('postmark'))}"></div>
      <div class="field"><label>Resend → Webhooks (tick email.bounced and email.complained)</label><input readonly value="${esc(u('resend'))}"></div>
      <div class="field"><label>Mailjet → Account → Event notifications (bounce, blocked, spam, unsub; use one address for all)</label><input readonly value="${esc(u('mailjet'))}"></div>
      <div class="field"><label>MailerSend → Domains → Webhooks (hard bounced, soft bounced, spam complaint, unsubscribed)</label><input readonly value="${esc(u('mailersend'))}"></div>
      <div class="field"><label>Anything else: send <code>{"event":"hard_bounce","email":"person@example.com"}</code> here (events: hard_bounce, soft_bounce, complaint, unsubscribe; a list works too)</label><input readonly value="${esc(u('generic'))}"></div>
      <div class="field"><label>Amazon SES → create an SNS topic for bounces and complaints, subscribe this HTTPS endpoint (it confirms itself)</label><input readonly value="${esc(u('ses'))}"></div></div>`);
  }).catch(() => {});

  api('/security').then((sec) => {
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Security</h2>
      <p>${sec.password_set ? '<b>Admin password is ON.</b> Anyone opening MailPilot from any address must sign in.' : '<b>No admin password.</b> The admin screens open only on this computer (<code>localhost</code>). Any other address — a tunnel, a server, your network — is locked out. Set a password to use MailPilot from anywhere.'}</p>
      ${sec.managed_by_env ? '<p class="hint">The password is set by the <code>MAILPILOT_ADMIN_PASSWORD</code> environment variable on the server. Change it there.</p>' : `
      ${sec.password_set ? '<div class="field"><label>Current password</label><input type="password" id="sec-cur" autocomplete="current-password"></div>' : ''}
      <div class="two"><div class="field"><label>${sec.password_set ? 'New password' : 'Choose a password'} <span class="hint">(10+ characters)</span></label><input type="password" id="sec-new" autocomplete="new-password"></div><div class="field"><label>Repeat it</label><input type="password" id="sec-rep" autocomplete="new-password"></div></div>
      <div class="row"><button class="primary" id="sec-save">${sec.password_set ? 'Change password' : 'Turn on password'}</button>${sec.password_set ? '<button class="danger" id="sec-off">Remove password</button>' : ''}</div>`}
      <p class="hint">Recipient-facing pages (tracking, unsubscribe, signup forms, provider webhooks) always stay open — they contain no admin access.</p>`;
    $('#main').append(el); addPasswordToggles(el);
    const post = guard(async (pw) => {
      if (pw && pw !== $('#sec-rep', el).value) throw new Error('The two passwords do not match.');
      await api('/security/password', 'POST', { current: $('#sec-cur', el)?.value || '', password: pw });
      toast(pw ? 'Password saved' : 'Password removed'); setTimeout(() => location.reload(), 600);
    });
    $('#sec-save', el)?.addEventListener('click', () => post($('#sec-new', el).value));
    $('#sec-off', el)?.addEventListener('click', () => { if (confirm('Remove the password? MailPilot will then open only on this computer.')) post(''); });
  }).catch(() => {});

  api('/security').then((sec) => {
    const g = sec.google, el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Sign in with Google</h2>
      <p>${g.enabled ? '<b>Google sign-in is ON.</b> People on the list below can sign in (and sign up on their first visit) from any address.' : 'Let you and your team sign in with a Google account — no password to remember. Only Google accounts you list below can get in.'}</p>
      ${g.env ? '<p class="hint">Configured by environment variables on the server.</p>' : `
      <details ${g.enabled ? '' : 'open'}><summary><b>How to set it up (5 minutes, free)</b></summary><ol class="hint" style="line-height:1.7">
        <li>Open <b>console.cloud.google.com</b> → create a project → <b>APIs &amp; Services → OAuth consent screen</b> (choose External, add your app name and email).</li>
        <li><b>Credentials → Create credentials → OAuth client ID → Web application</b>.</li>
        <li>Under <b>Authorized redirect URIs</b> add exactly: <code id="g-uri">${esc(g.redirect_uri)}</code> <button class="small" id="g-copy" type="button">Copy</button></li>
        <li>Copy the <b>Client ID</b> and <b>Client secret</b> into the boxes below.</li>
        <li>For anything other than <code>http://localhost</code>, Google requires an <b>https</b> address — set your public web address above first (see the tunnel notes).</li></ol></details>
      <div class="field"><label>Client ID</label><input id="g-id" value="${esc(g.client_id)}" placeholder="1234-abc.apps.googleusercontent.com"></div>
      <div class="field"><label>Client secret ${g.has_secret ? '<span class="hint">(saved — leave blank to keep it)</span>' : ''}</label><input id="g-secret" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Who may sign in <span class="hint">(one per line: <code>you@gmail.com</code>, or a whole company <code>@yourcompany.com</code>)</span></label><textarea id="g-allowed" rows="3" placeholder="you@gmail.com&#10;@yourcompany.com">${esc(g.allowed)}</textarea></div>
      <div class="row"><button class="primary" id="g-save">${g.enabled ? 'Save changes' : 'Turn on Google sign-in'}</button>${g.enabled ? '<button class="danger" id="g-off">Turn off</button>' : ''}</div>`}
      ${g.users.length ? `<h3 style="margin:18px 0 8px;font-size:15px">People who have signed in</h3><table><tr><th>Person</th><th>Joined</th><th>Last sign-in</th><th></th></tr>${g.users.map((u) => `<tr><td>${u.picture ? `<img src="${esc(u.picture)}" alt="" width="22" height="22" style="border-radius:50%;vertical-align:middle;margin-right:6px" referrerpolicy="no-referrer">` : ''}<b>${esc(u.name || u.email)}</b>${u.role === 'operator' ? ' <span class="badge">operator</span>' : ''}<div class="hint">${esc(u.email)}</div></td><td>${dt(u.created_at)}</td><td>${dt(u.last_login)}</td><td>${u.blocked ? `<span class="badge failed">blocked</span> <button class="small" data-gu="unblock" data-e="${esc(u.email)}">Allow again</button>` : `<button class="small danger" data-gu="block" data-e="${esc(u.email)}">Remove access</button>`}</td></tr>`).join('')}</table>` : ''}
      <p class="hint">Passwords and Google can be used together. Signing in on this computer (<code>localhost</code>) never requires either unless you've set a password.</p>`;
    $('#main').append(el); addPasswordToggles(el);
    $('#g-copy', el)?.addEventListener('click', () => { navigator.clipboard?.writeText(g.redirect_uri); toast('Copied'); });
    $('#g-save', el)?.addEventListener('click', guard(async () => { await api('/security/google', 'POST', { client_id: $('#g-id', el).value, client_secret: $('#g-secret', el).value, allowed: $('#g-allowed', el).value }); toast('Saved'); route(); }));
    $('#g-off', el)?.addEventListener('click', guard(async () => { if (confirm('Turn off Google sign-in? People who signed in with Google will be signed out.')) { await api('/security/google', 'POST', { disable: true }); route(); } }));
    $$('[data-gu]', el).forEach((b) => b.onclick = guard(async () => { await api('/security/google/users', 'POST', { email: b.dataset.e, action: b.dataset.gu }); route(); }));
  }).catch(() => {});

  api('/security').then((sec) => {
    if (!sec.operators) return;
    const o = sec.operators, g = sec.google, el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Operators (limited access)</h2>
      <p>Let a colleague run campaigns without seeing sending-account passwords or changing security, hosting, backups or clients. Operators can work with contacts, templates, campaigns, reports, the inbox and deliverability.</p>
      ${!o.password_possible && !g.enabled ? '<p class="hint">Turn on the admin password or Google sign-in above first.</p>' : ''}
      ${o.password_possible ? (o.password_env ? '<p class="hint">The operator password is set by <code>MAILPILOT_OPERATOR_PASSWORD</code> on the server. Change it there.</p>' : `<div class="field"><label>Operator password ${o.password_set ? '<span class="hint">(on: type a new one to change it)</span>' : '<span class="hint">(10+ characters, different from your admin password)</span>'}</label><input type="password" id="op-pw" autocomplete="new-password"></div>
        <div class="row"><button class="primary" id="op-save">${o.password_set ? 'Change operator password' : 'Turn on operator password'}</button>${o.password_set ? '<button class="danger" id="op-off">Turn off</button>' : ''}</div>`) : ''}
      ${g.enabled ? `<div class="field"><label>Google operators <span class="hint">(people from the sign-in list above who get limited access: one email, or <code>@company.com</code>, per line)</span></label><textarea id="op-g" rows="3" ${o.google_env ? 'readonly' : ''}>${esc(o.google)}</textarea></div>${o.google_env ? '<p class="hint">Set by <code>MAILPILOT_GOOGLE_OPERATORS</code> on the server.</p>' : '<div class="row"><button id="op-gsave">Save operators</button></div>'}` : ''}
      ${(o.password_set || o.google) && sec.clients.length > 1 ? `<h3 style="margin:16px 0 4px;font-size:15px">Which clients can each operator open?</h3>
        <p class="hint" style="margin:0 0 8px">Tick the clients each one may work on. They will not see the others anywhere: not in the client list, reports or calendar.</p>
        <div id="op-acc">${[...(o.password_set ? [['', 'The shared operator password', o.access.password]] : []), ...String(o.google || '').split('\n').map((x) => x.trim()).filter(Boolean).map((p) => [p.toLowerCase(), p, (o.access.people || {})[p.toLowerCase()]])].map(([key, label, ids], n) => `<div class="card" style="margin:6px 0" data-acc="${esc(key)}"><div class="row between"><b>${esc(label)}</b><label style="margin:0"><input type="checkbox" data-all ${Array.isArray(ids) ? '' : 'checked'}> All clients</label></div>
          <div class="chips" style="margin-top:6px">${sec.clients.map((c) => `<label class="chip ${Array.isArray(ids) && ids.includes(c.id) ? 'on' : ''}" style="${Array.isArray(ids) ? '' : 'opacity:.45'}"><input type="checkbox" data-cl="${c.id}" ${Array.isArray(ids) && ids.includes(c.id) ? 'checked' : ''} ${Array.isArray(ids) ? '' : 'disabled'} style="margin-right:4px"> ${esc(c.name)}</label>`).join('')}</div></div>`).join('')}</div>
        <div class="row"><button id="op-asave">Save client access</button></div>` : ''}
      <p class="hint">Share the operator password only with people you trust with your clients' contact lists. Anyone changed here is signed out and signs in again with their new access.</p>`;
    $('#main').append(el); addPasswordToggles(el);
    const save = guard(async (payload) => { await api('/security/operators', 'POST', payload); toast('Saved'); route(); });
    $('#op-save', el)?.addEventListener('click', () => { const pw = $('#op-pw', el).value; if (!pw) return toast('Type the operator password first.'); save({ password: pw }); });
    $('#op-off', el)?.addEventListener('click', () => { if (confirm('Turn off the operator password? Operators using it will be signed out.')) save({ remove_password: true }); });
    $('#op-gsave', el)?.addEventListener('click', () => save({ google: $('#op-g', el).value }));
    $('#op-acc', el)?.addEventListener('change', (e) => {                                   // "All clients" greys the ticks out; ticking a client switches it on
      const card = e.target.closest('[data-acc]'); if (!card) return;
      const all = $('[data-all]', card).checked;
      $$('[data-cl]', card).forEach((b) => { b.disabled = all; b.closest('label').style.opacity = all ? '.45' : ''; b.closest('label').classList.toggle('on', !all && b.checked); });
    });
    $('#op-asave', el)?.addEventListener('click', () => {
      const pick = (card) => ($('[data-all]', card).checked ? null : $$('[data-cl]', card).filter((b) => b.checked).map((b) => Number(b.dataset.cl)));
      const access = { password: null, people: {} };
      $$('[data-acc]', el).forEach((card) => { if (card.dataset.acc === '') access.password = pick(card); else access.people[card.dataset.acc] = pick(card); });
      save({ access });
    });
  }).catch(() => {});

  ownerGet('/activity').then((first) => {
    const el = document.createElement('div'); el.className = 'card';
    let rows = first.rows, lastBatch = first.rows.length;
    el.innerHTML = `<h2>Activity log</h2>
      <p>Who did what, and when. Only the admin can see this. It records actions (sent, deleted, imported, changed access), never message text, contact details or passwords, and is kept for about 13 months.</p>
      <div class="row" style="gap:10px;align-items:center;margin-bottom:8px"><label style="margin:0">Client <select id="ac-c" data-nodraft style="width:auto"><option value="0">All clients</option>${first.clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label><a class="btn" href="/api/activity/export">${icon('download', 14)} Download as spreadsheet (CSV)</a></div>
      <div id="ac-t"></div>`;
    $('#main').append(el);
    const draw = () => {
      $('#ac-t', el).innerHTML = rows.length ? `<table><tr><th>When</th><th>Who</th><th>Client</th><th>What</th></tr>${rows.map((r) => `<tr><td>${dt(r.at)}</td><td>${esc(r.who === 'MailPilot' ? 'MailPilot (automatic)' : r.who)}${r.role === 'operator' ? ' <span class="badge">operator</span>' : ''}</td><td><a href="#/client/${Number(r.ws)}" title="Open this client (you can rename it there)">${esc(r.client)}</a></td><td>${esc(r.action)}${r.detail ? `<div class="hint">${esc(r.detail)}</div>` : ''}</td></tr>`).join('')}</table>${lastBatch >= 200 ? '<p><button id="ac-more" class="small">Show older</button></p>' : ''}` : '<p class="hint">Nothing recorded yet. Actions appear here as they happen.</p>';
      $('#ac-more', el)?.addEventListener('click', guard(async () => { const r = await api(`/activity?client=${$('#ac-c', el).value}&before=${rows[rows.length - 1].id}`); rows = rows.concat(r.rows); lastBatch = r.rows.length; draw(); }));
    };
    $('#ac-c', el).onchange = guard(async () => { const r = await api(`/activity?client=${$('#ac-c', el).value}`); rows = r.rows; lastBatch = r.rows.length; draw(); });
    draw();
  }).catch(() => {});

  api('/security').then((sec) => {                                                          // signup protection and privacy: the admin's, so operators do not see it
    if (sec.role === 'operator') return;
    return api('/privacy').then((p) => {
      const el = document.createElement('div'); el.className = 'card';
      const c = p.captcha, chk = (id, on, label, hint = '') => `<label class="mx-opt"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> <span>${label}${hint ? ` <span class="hint">${hint}</span>` : ''}</span></label>`;
      el.innerHTML = `<h2>Signup protection and privacy</h2>
        <p>Keep your lists clean, keep a record that people agreed, and let them look after their own data. These rules apply to this client's signup forms, imports and API.</p>
        <h3 style="margin:14px 0 6px;font-size:15px">Who can sign up</h3>
        ${chk('pv-disp', p.block_disposable, 'Refuse throw-away email addresses', '(services like Mailinator or Guerrilla Mail, which people use to avoid giving a real address)')}
        <div class="two"><div class="field"><label>Never accept these email domains <span class="hint">(one per line)</span></label><textarea id="pv-block" rows="3" placeholder="competitor.com">${esc(p.domain_block.join('\n'))}</textarea></div>
        <div class="field"><label>Only accept these email domains <span class="hint">(one per line; leave empty to accept anyone)</span></label><textarea id="pv-allow" rows="3" placeholder="yourcompany.com">${esc(p.domain_allow.join('\n'))}</textarea></div></div>
        <h3 style="margin:14px 0 6px;font-size:15px">“I am not a robot” check <span class="hint" style="font-weight:400">(optional)</span></h3>
        <div class="row" style="gap:8px;flex-wrap:wrap"><select id="pv-cap" aria-label="Robot check provider" style="width:auto"><option value="">Off</option><option value="turnstile" ${c.provider === 'turnstile' ? 'selected' : ''}>Cloudflare Turnstile</option><option value="hcaptcha" ${c.provider === 'hcaptcha' ? 'selected' : ''}>hCaptcha</option></select>
          <input id="pv-site" aria-label="Site key" placeholder="Site key" value="${esc(c.site_key)}" style="flex:1;min-width:160px"><input id="pv-secret" aria-label="Secret key" type="password" autocomplete="new-password" placeholder="${c.has_secret ? 'Secret key (saved: leave empty to keep it)' : 'Secret key'}" style="flex:1;min-width:160px"></div>
        <p class="hint">Create a free account with the provider to get the two keys. Visitors' browsers talk to that provider to prove they are real, so mention it in your privacy notice.</p>
        <h3 style="margin:14px 0 6px;font-size:15px">Proof of consent</h3>
        ${chk('pv-ip', p.record_ip, 'Keep the network (IP) address of each signup', '(with the date, as proof that the person agreed)')}
        <h3 style="margin:14px 0 6px;font-size:15px">People's own data</h3>
        ${chk('pv-exp', p.pref_export, 'Let people download a copy of their data', '(from the page their unsubscribe link opens)')}
        ${chk('pv-era', p.pref_erase, 'Let people delete their own data', '(their address is then blocked, so they are not added again by mistake)')}
        <div class="row" style="margin-top:10px"><button class="primary" id="pv-save">Save</button></div>`;
      $('#main').append(el);
      $('#pv-save', el).onclick = guard(async () => {
        await api('/privacy', 'PUT', { block_disposable: $('#pv-disp', el).checked, domain_block: $('#pv-block', el).value, domain_allow: $('#pv-allow', el).value, record_ip: $('#pv-ip', el).checked, pref_export: $('#pv-exp', el).checked, pref_erase: $('#pv-era', el).checked,
          captcha: { provider: $('#pv-cap', el).value, site_key: $('#pv-site', el).value, secret: $('#pv-secret', el).value } });
        toast('Saved'); route();
      });
    });
  }).catch(() => {});

  // ---- web version and public archive (operators may run these too)
  api('/archive').then((a) => {
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Web version and public archive</h2>
      <p>People can read any email you sent as a web page. Put <code>{{view_url}}</code> in an email to link to it, or let MailPilot add a small line at the top of every campaign.</p>
      <label class="mx-opt"><input type="checkbox" id="wv-line" ${a.view_link ? 'checked' : ''}> <span>Add a “view in browser” line to the top of every campaign</span></label>
      <div class="field"><label>Words for that line</label><input id="wv-text" maxlength="80" value="${esc(a.view_text)}"></div>
      <h3 style="margin:14px 0 6px;font-size:15px">Public archive</h3>
      <p class="hint">A page anyone can open that lists the campaigns you choose to publish, with an RSS feed. Publish a sent campaign from its “⋯” menu on the Campaigns page. It is shown without any personal details.</p>
      <div class="field"><label>Page title</label><input id="wv-title" maxlength="80" value="${esc(a.title)}" placeholder="Email archive"></div>
      <div class="field"><label>One line about it <span class="hint">(optional)</span></label><input id="wv-about" maxlength="300" value="${esc(a.about)}"></div>
      <p class="hint">Archive page: <a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.url)}</a> · <a href="${esc(a.url)}/feed.xml" target="_blank" rel="noopener">RSS feed</a> · <b>${a.campaigns.length}</b> published</p>
      <p class="hint">A web address that people outside your computer can reach is needed first: see “Public web address of this app” above.</p>
      <div class="row"><button class="primary" id="wv-save">Save</button></div>`;
    $('#main').append(el);
    $('#wv-save', el).onclick = guard(async () => { await api('/archive', 'PUT', { view_link: $('#wv-line', el).checked, view_text: $('#wv-text', el).value, title: $('#wv-title', el).value, about: $('#wv-about', el).value }); toast('Saved'); });
  }).catch(() => {});

  // ---- the language people see on unsubscribe pages, signup forms and the archive
  api('/language').then((g) => {
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Language of public pages</h2>
      <p>The unsubscribe and preference pages, signup forms, the public archive, “not found” pages and the standard words in an email footer. Anything you write yourself (subjects, emails, form titles) stays as you wrote it, and MailPilot itself stays in English.</p>
      <div class="field"><label>Language</label><select id="lg-sel"><option value="auto" ${g.value === 'auto' ? 'selected' : ''}>Match each visitor’s browser (English if unsure)</option>${g.languages.map((l) => `<option value="${l.code}" ${g.value === l.code ? 'selected' : ''}>${esc(l.name)}${l.draft ? ' (draft)' : ''}</option>`).join('')}</select></div>
      <p class="hint">Emails cannot know the reader’s browser, so with “match each visitor” the email footer stays in English. Languages marked draft were written without a native reviewer: please have a speaker check them before you rely on them.</p>
      <div class="row"><button class="primary" id="lg-save">Save</button></div>`;
    $('#main').append(el);
    $('#lg-save', el).onclick = guard(async () => { await api('/language', 'PUT', { value: $('#lg-sel', el).value }); toast('Saved'); });
  }).catch(() => {});

  // ---- how the pages subscribers see look: brand, font, background, own stylesheet
  api('/page-style').then((g) => {
    const s = g.style, el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Look of public pages</h2>
      <p>The unsubscribe, preference, delete-my-data, thank-you and “not found” pages, and the public archive. They wear this client’s brand (logo, name and colour from the Templates page) so subscribers see a page that looks like you.</p>
      <div><div><label class="mx-opt"><input type="checkbox" id="ps-brand" ${s.brand ? 'checked' : ''}> <span>Use the brand colour and logo</span></label>
        <label class="mx-opt"><input type="checkbox" id="ps-logo" ${s.show_logo ? 'checked' : ''}> <span>Show the logo (or name) at the top</span></label>
        <div class="field"><label>Font</label><select id="ps-font">${g.fonts.map((f) => `<option value="${f}" ${s.font === f ? 'selected' : ''}>${{ system: 'Modern (system)', serif: 'Classic (serif)', rounded: 'Friendly (rounded)', mono: 'Typewriter (mono)' }[f] || f}</option>`).join('')}</select></div>
        <div class="field"><label>Background colour <span class="hint">(empty = a soft wash of your brand colour)</span></label><div class="row"><input type="color" id="ps-bg" value="${s.bg || '#f4f5f8'}"><button type="button" id="ps-bg-clear">Use the brand wash</button></div></div>
        <div class="field"><label>Corners <span class="hint" id="ps-r-val">${s.radius}px</span></label><input type="range" min="0" max="28" id="ps-r" value="${s.radius}"></div>
        <div class="field"><label>Small line at the bottom <span class="hint">(optional, for example your address or a thank-you)</span></label><input id="ps-foot" maxlength="200" value="${esc(s.footer)}"></div>
        <div class="field"><label>Your own CSS <span class="hint">(optional, for designers)</span></label><textarea id="ps-css" rows="4" maxlength="6000" placeholder=".mp-card { border: 2px solid #111 }">${esc(s.custom_css)}</textarea></div></div>
        <div style="margin-top:12px"><label>Preview</label><iframe id="ps-frame" style="width:100%;height:430px;border:1px solid var(--line);border-radius:10px;background:#fff" sandbox></iframe></div></div>
      <div class="row"><button class="primary" id="ps-save">Save</button></div>`;
    $('#main').append(el);
    let bgSet = !!s.bg;
    const read = () => ({ brand: $('#ps-brand', el).checked, show_logo: $('#ps-logo', el).checked, font: $('#ps-font', el).value, bg: bgSet ? $('#ps-bg', el).value : '', radius: +$('#ps-r', el).value, footer: $('#ps-foot', el).value, custom_css: $('#ps-css', el).value });
    let t; const draw = () => { clearTimeout(t); t = setTimeout(guard(async () => { $('#ps-r-val', el).textContent = $('#ps-r', el).value + 'px'; $('#ps-frame', el).srcdoc = (await api('/page-style/preview', 'POST', read())).html; }), 250); };
    el.addEventListener('input', draw); el.addEventListener('change', draw);
    $('#ps-bg', el).addEventListener('input', () => { bgSet = true; });
    $('#ps-bg-clear', el).onclick = () => { bgSet = false; draw(); };
    $('#ps-save', el).onclick = guard(async () => { await api('/page-style', 'PUT', read()); toast('Saved'); });
    draw();
  }).catch(() => {});

  // ---- two-step sign-in (the admin's own: operators never see it)
  api('/security').then((sec) => {
    if (sec.role === 'operator') return;
    const tf = sec.two_factor, el = document.createElement('div'); el.className = 'card';
    const done = (msg) => { toast(msg); route(); };
    const showCodes = (codes, title) => {
      const m = modal(`<h2>${esc(title)}</h2><p>Save these recovery codes somewhere safe, like a password manager. <b>They are shown only now.</b> Each one signs you in once if you lose your phone.</p>
        <pre id="tf-codes" style="font-size:17px;line-height:1.8;background:var(--bg2,#1b2130);padding:12px 16px;border-radius:8px;user-select:all">${codes.map(esc).join('\n')}</pre>
        <div class="row"><button class="primary" id="tf-copy">Copy</button><button id="tf-done">I have saved them</button></div>`);
      $('#tf-copy', m.el).onclick = async () => { try { await navigator.clipboard.writeText(codes.join('\n')); toast('Copied'); } catch { toast('Select the codes and copy them', true); } };
      $('#tf-done', m.el).onclick = () => { m.close(); route(); };
    };
    const askCode = (title, text, action, path, then) => {
      const m = modal(`<h2>${esc(title)}</h2><p>${text}</p><div class="field"><label>Code from your app, or a recovery code</label><input id="tf-c" autocomplete="one-time-code" inputmode="numeric" maxlength="12"></div><div class="row"><button class="primary" id="tf-go">${esc(action)}</button><button id="tf-x">Cancel</button></div>`);
      $('#tf-x', m.el).onclick = m.close;
      $('#tf-go', m.el).onclick = guard(async () => { const r = await api(path, 'POST', { code: $('#tf-c', m.el).value }); m.close(); then(r); });
    };
    el.innerHTML = `<h2>Two-step sign-in ${tf.on ? '<span class="badge ok">On</span>' : ''}</h2>
      <p>Adds a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password) to the admin password sign-in. A stolen or guessed password is then not enough.</p>
      ${tf.env_off ? '<p class="hint" style="color:#f59e0b">Two-step sign-in is switched off on the server (<code>MAILPILOT_DISABLE_2FA</code>). Remove that setting to use it again.</p>' : ''}
      ${!sec.password_set ? '<p class="hint">Set an admin password first (in the Security card above); two-step sign-in adds to it.</p>'
        : tf.on ? `<p class="hint">You have <b>${tf.recovery_left}</b> recovery code${tf.recovery_left === 1 ? '' : 's'} left. Google sign-in and the operator password are not affected: Google has its own two-step check.</p><div class="row"><button id="tf-new">New recovery codes</button><button id="tf-off" class="danger">Turn off</button></div>`
        : '<div class="row"><button class="primary" id="tf-on">Set up two-step sign-in</button></div>'}`;
    $('#main').append(el);
    $('#tf-on', el)?.addEventListener('click', guard(async () => {
      const s = await api('/security/2fa/start', 'POST', {});
      const m = modal(`<h2>Set up two-step sign-in</h2><p><b>1.</b> In your authenticator app choose “add account” and scan this picture.</p>
        <div style="background:#fff;padding:10px;border-radius:8px;width:fit-content;margin:8px auto">${qrSvg(s.uri, { size: 200, margin: 2 })}</div>
        <p class="hint" style="text-align:center">Cannot scan? Type this key in the app instead:<br><code style="user-select:all;font-size:15px">${esc(s.secret.replace(/(.{4})/g, '$1 ').trim())}</code></p>
        <p><b>2.</b> Type the 6-digit code the app now shows.</p><div class="field"><input id="tf-c" autocomplete="one-time-code" inputmode="numeric" maxlength="7" placeholder="123456"></div>
        <div class="row"><button class="primary" id="tf-go">Turn on</button><button id="tf-x">Cancel</button></div>`);
      $('#tf-x', m.el).onclick = m.close;
      $('#tf-go', m.el).onclick = guard(async () => { const r = await api('/security/2fa/enable', 'POST', { code: $('#tf-c', m.el).value }); m.close(); showCodes(r.recovery, 'Two-step sign-in is on'); });
    }));
    $('#tf-off', el)?.addEventListener('click', () => askCode('Turn off two-step sign-in', 'Type a current code to confirm it is you.', 'Turn off', '/security/2fa/disable', () => done('Two-step sign-in is off')));
    $('#tf-new', el)?.addEventListener('click', () => askCode('New recovery codes', 'The old codes stop working. Type a current code to confirm it is you.', 'Make new codes', '/security/2fa/codes', (r) => showCodes(r.recovery, 'Your new recovery codes')));
  }).catch(() => {});

  renderGeoCard({ $, esc, api, toast, guard, main, every });
  ownerGet('/hosting').then((h) => {
    const el = document.createElement('div'); el.className = 'card';
    const when = (ms) => (ms ? dt(ms) : 'none yet');
    const rows = [
      [h.public_ok && h.https, h.public_ok ? (h.https ? `Public address is <b>${esc(h.url)}</b> (secure)` : `Public address <b>${esc(h.url)}</b> is not https — clients’ browsers will warn them`) : 'Public address is still <b>localhost</b>: report, approval, unsubscribe and signup links only work on this computer'],
      ...(h.public_ok ? [[h.own_domain, h.own_domain ? 'Using <b>your own domain</b> — you can move to another host later without breaking links already sent' : 'Using the host’s own address. <b>If you ever move to another host, links in emails you already sent (opens, unsubscribe, reports) would stop working.</b> Add your own domain, e.g. <code>mail.yourdomain.com</code> (see HOSTING.md)']] : []),
      [h.protected, h.protected ? 'Admin screens are protected (password or Google sign-in)' : 'No admin password yet. Online, nobody could reach the admin screens at all — set <code>MAILPILOT_ADMIN_PASSWORD</code> on the server, or a password in Security above'],
      [h.encryption?.on, h.encryption?.on ? `Stored passwords are <b>encrypted</b> (key ${h.encryption.source === 'env' ? 'set by <code>MAILPILOT_SECRET_KEY</code> on this server' : 'kept in a file next to your data, not inside the databases or backups'})` : 'Stored passwords are not encrypted (no encryption key could be created on this server)'],
      [h.backup.days > 0, h.backup.days ? `Automatic daily backup is working (last: ${esc(h.backup.last_day)}, ${h.backup.days} day${h.backup.days > 1 ? 's' : ''} kept)` : 'No automatic backup yet (the first one is made shortly after MailPilot starts)'],
    ];
    el.innerHTML = `<h2>Go online (hosting)</h2><p>${h.platform ? `Running on <b>${esc(h.platform)}</b>.` : 'Running on this computer.'} Put MailPilot on an always-on server so clients can open report and approval links at any time. Step-by-step guide: <b>HOSTING.md</b> in the MailPilot folder.</p>
      <ul class="check-list" style="list-style:none;padding:0">${rows.map(([ok, t]) => `<li>${icon(ok ? 'check' : 'alert', 14, ok ? 'Fine' : 'Warning')} ${t}</li>`).join('')}
      <li>${icon('info', 14)} Data folder: <code>${esc(h.data_dir)}</code> <span class="hint">— on a server this must be on a <b>persistent disk</b>, or everything is lost when it restarts.</span></li></ul>
      <div class="row"><button id="h-ports">Test email ports from this server</button><a class="btn" href="/api/backup">${icon('download', 14)} Download a backup of all clients</a>${h.encryption?.source === 'file' ? `<a class="btn" href="/api/encryption/key">${icon('key', 14)} Download the encryption key</a>` : ''}</div>
      <div id="h-res" class="hint" style="margin-top:10px"></div>
      <p class="hint">Backups hold your sending-account passwords in encrypted form. The key is <b>not</b> in the backup, so a stolen backup file is not enough to read them. To restore on another server and keep the passwords, download the key and set it there as <code>MAILPILOT_SECRET_KEY</code>; otherwise you just type each password again. Keep the key private and separate from backups.</p>
      <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
      <h3 style="margin:0 0 6px;font-size:15px">Moving to another host, or recovering data?</h3>
      <p class="hint">You can switch hosting at any time: <b>1)</b> download a backup here, <b>2)</b> set MailPilot up on the new host (HOSTING.md), <b>3)</b> open it, go to this card and restore the backup. Your clients, contacts, campaigns, reports and approval history come with it. The new server keeps its own sign-in settings and public address.</p>
      <div class="row"><input type="file" id="h-file" aria-label="Backup file to restore" accept=".gz,.tgz,application/gzip,application/x-gzip" style="max-width:340px"><button class="danger" id="h-restore">Restore from this backup…</button></div>
      <div id="h-rres" class="hint" style="margin-top:10px"></div>`;
    $('#main').append(el);
    $('#h-restore', el).onclick = guard(async () => {
      const f = $('#h-file', el).files[0], out = $('#h-rres', el);
      if (!f) return toast('Choose the backup file (.tar.gz) first.', true);
      if (!confirm(`Restore “${f.name}”?\n\nThis REPLACES all clients’ data on this server with the contents of the backup. A safety copy of what is here now is saved first.\nSign-in settings and the public web address on this server stay as they are.`)) return;
      out.textContent = 'Restoring… please keep this page open.';
      const r = await fetch('/api/backup/restore', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Workspace': WS }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { out.innerHTML = `<b style="color:var(--err)">${esc(j.error || 'The restore failed.')}</b> Nothing was changed.`; return; }
      out.innerHTML = `Restored ${j.clients.length} client${j.clients.length > 1 ? 's' : ''}: ${j.clients.map(esc).join(', ')}. Reloading…`;
      setWs(1); history.replaceState(null, '', '#/'); setTimeout(() => location.reload(), 1500);
    });
    $('#h-ports', el).onclick = guard(async () => {
      const out = $('#h-res', el); out.textContent = 'Testing… (up to 10 seconds)';
      const r = await api('/hosting/ports', 'POST');
      out.innerHTML = r.results.map((x) => `${icon(x.ok ? 'check' : 'x', 14, x.ok ? 'Open' : 'Blocked')} ${esc(x.label)} <span class="hint">${x.ok ? 'open' : esc(x.note)}</span>`).join('<br>') + `<p><b>${esc(r.advice)}</b></p>`;
    });
  }).catch(() => {});

  Promise.all([ownerGet('/keys'), ownerGet('/outhooks'), api('/settings'), api('/workspaces')]).then(([keys, hk, set, ws]) => {
    const el = document.createElement('div'); el.className = 'card';
    const base = (set.base_url || location.origin).replace(/\/$/, '');
    const client = (ws.workspaces.find((w) => String(w.id) === String(ws.current)) || {}).name || 'this client';
    const NAMES = { subscribed: 'Someone subscribes', unsub: 'Someone unsubscribes', tag_added: 'A tag is added to someone', list_join: 'Someone joins a list', open: 'An email is opened', click: 'A link is clicked', bounce: 'An email bounces', complaint: 'Someone reports spam', approval: 'Your client approves or asks for changes', campaign_sent: 'A campaign finishes sending', erased: 'A contact is erased' };
    const DEF = ['subscribed', 'unsub', 'tag_added', 'bounce', 'complaint', 'approval', 'campaign_sent'];
    const draw = (keys, hk) => {
      el.innerHTML = `<h2>Connect other tools</h2><p>Let a website form, Zapier or Make add contacts to MailPilot, and be told when something happens. Everything here belongs to <b>${esc(client)}</b> only.</p>
        <h3 style="font-size:15px;margin:14px 0 6px">API keys</h3>
        ${keys.length ? `<table><tr><th>Name</th><th>Key starts with</th><th>Last used</th><th></th></tr>${keys.map((k) => `<tr><td><b>${esc(k.name)}</b></td><td><code>${esc(k.prefix)}…</code></td><td>${k.last_used ? dt(k.last_used) : '<span class="hint">never</span>'}</td><td><button class="small danger" data-kdel="${k.id}">Revoke</button></td></tr>`).join('')}</table>` : '<p class="hint">No keys yet.</p>'}
        <div class="row" style="margin:8px 0"><input id="k-name" aria-label="Name of the new API key" placeholder="Name, e.g. Website signup form" style="max-width:300px"><button class="primary" id="k-new">Create key</button></div>
        <details><summary class="hint"><b>How to use the API</b></summary><div class="hint" style="margin-top:8px;line-height:1.6">
          Send a request with your key. For example, to add (or update) a person from a website form:
          <pre class="code">curl -X POST ${esc(base)}/api/v1/contacts \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"email":"jane@example.com","first_name":"Jane","tags":["website"],"lists":["Website signups"],"create_lists":true}'</pre>
          <b>Available:</b> <code>POST /api/v1/contacts</code> (add or update: email, first_name, last_name, phone, sms_consent, whatsapp_consent, tags, fields, lists, create_lists) · <code>POST /api/v1/texts</code> (one SMS or WhatsApp: to, body, channel) · <code>GET /api/v1/contacts?email=…</code> · <code>POST /api/v1/contacts/tags</code> (add, remove) · <code>POST /api/v1/unsubscribe</code> · <code>GET /api/v1/lists</code> · <code>GET /api/v1/ping</code> · <code>POST /api/v1/send</code> (one email to one person, see below).<br>
          People who unsubscribed, bounced or were erased cannot be added back. Up to 120 requests a minute per key. Adding a tag or a list can start an automation. In Zapier or Make, use a “Webhooks → POST” step with the same address, header and JSON.<br><br><b>Zapier, Make and n8n, more directly:</b> <code>GET /api/v1/contacts</code> (the newest people), <code>GET /api/v1/contacts/find?email=…</code> (an empty list when nobody matches), <code>POST /api/v1/contacts/lists</code> (add, remove), <code>POST /api/v1/bounces</code>, and “tell me when…” subscriptions: <code>POST /api/v1/hooks</code> (url, event), <code>GET /api/v1/hooks</code>, <code>DELETE /api/v1/hooks/ID</code>, <code>GET /api/v1/samples/EVENT</code>. The project folder <code>integrations/zapier</code> holds a ready-made Zapier app with nine instant triggers, seven actions and a search. The README next to it shows how to publish it to your own Zapier account in a few minutes.</div></details>
        <h3 style="font-size:15px;margin:18px 0 6px">Transactional email <span class="hint">— one email to one person, sent by your own software</span></h3>
        <p class="hint" style="margin-top:-2px">For receipts, password resets and booking confirmations. It has no unsubscribe footer and no tracking, it reaches people who unsubscribed from your newsletters, and it is not added to your contacts. It does not reach addresses that bounced or complained.</p>
        <pre class="code">curl -X POST ${esc(base)}/api/v1/send \\
  -H "Authorization: Bearer YOUR_KEY" -H "Content-Type: application/json" \\
  -d '{"to":"ada@example.com","template":"Order receipt","data":{"order_number":"1042","total":"£59.00","receipt_url":"https://shop.example/r/1042"}}'</pre>
        <p class="hint">Make the email on the <b>Templates</b> page and put <code>{{order_number}}</code>, <code>{{total}}</code>… where your values go. Add <code>"from"</code> (one of the account’s From addresses) or <code>"headers": {"X-Order": "1042"}</code> if you need them. Instead of a template you can send <code>subject</code> with <code>html</code> or <code>text</code>. Optional: <code>account</code> (name or number), <code>reply_to</code>, and <code>idempotency_key</code> so a retry never sends twice. Values are made safe for HTML; names ending in <code>_url</code> must be full web addresses.</p>
        <div id="tx-log" class="hint">Loading recent sends…</div>
        <h3 style="font-size:15px;margin:18px 0 6px">Use with Claude and other AI assistants <span class="hint">— MCP</span></h3>
        <p class="hint" style="margin-top:-2px">Lets an assistant look up contacts, add or tag them, read campaign results, count how many people a set of rules reaches and send a single email, using one of the keys above. It sees only this client and <b>cannot send a campaign to a list</b>. Add this to the assistant's MCP settings (for Claude Desktop: <i>claude_desktop_config.json</i>), replacing <code>YOUR_KEY</code>:</p>
        <pre class="code" id="mcp-conf" style="user-select:all">Loading…</pre><div class="row"><button class="small" id="mcp-copy">Copy</button></div>
        <h3 style="font-size:15px;margin:18px 0 6px">Webhooks <span class="hint">— MailPilot tells your tool when something happens</span></h3>
        ${hk.hooks.length ? `<table><tr><th>Name</th><th>Sends to</th><th>When</th><th>Last delivery</th><th></th></tr>${hk.hooks.map((h) => `<tr><td><b>${esc(h.name || 'Webhook')}</b>${h.active ? '' : ' <span class="badge draft">paused</span>'}</td><td><code style="word-break:break-all">${esc(h.url)}</code></td><td class="hint">${h.events.map((e) => esc(NAMES[e] || e)).join(', ')}</td><td class="hint">${h.last_status ? icon(/^OK/.test(h.last_status) ? 'check' : 'alert', 14) + ' ' + esc(h.last_status) + (h.last_at ? '<br>' + dt(h.last_at) : '') : 'nothing yet'}</td><td><button class="small" data-htest="${h.id}">Test</button> <button class="small" data-hpause="${h.id}">${h.active ? 'Pause' : 'Resume'}</button> <button class="small ghost" data-hsec="${h.id}">Secret</button> <button class="small danger" data-hdel="${h.id}">Delete</button></td></tr>`).join('')}</table>` : '<p class="hint">No webhooks yet.</p>'}
        <div class="field" style="margin-top:10px"><label>Add a webhook</label><div class="row"><input id="h-name" placeholder="Name (optional)" style="max-width:200px"><input id="h-url" aria-label="Web address to send events to" placeholder="https://hooks.example.com/…" style="flex:1;min-width:240px"></div>
          <div class="chips" id="h-ev" style="margin-top:8px">${hk.events.map((e) => `<span class="chip ${DEF.includes(e) ? 'on' : ''}" data-e="${e}">${esc(NAMES[e] || e)}</span>`).join('')}</div>
          <div class="hint">Opens and clicks can be very frequent, so they are off unless you pick them. Every delivery is signed so your tool can check it came from MailPilot.</div><div class="row" style="margin-top:8px"><button class="primary" id="h-add">Add webhook</button></div></div>
        <details><summary class="hint">Checking the signature</summary><div class="hint" style="margin-top:6px">Each request has the header <code>X-MailPilot-Signature: sha256=…</code>, an HMAC-SHA256 of the raw request body using the webhook’s secret. <code>X-MailPilot-Delivery</code> is the same on retries, so you can ignore repeats. If your tool does not answer with a 2xx code, MailPilot tries again up to three more times.</div></details>`;
      $$('[data-kdel]', el).forEach((b) => b.onclick = guard(async () => { if (confirm('Revoke this key? Anything using it will stop working immediately.')) { await api('/keys/' + b.dataset.kdel, 'DELETE'); draw(await api('/keys'), hk); } }));
      api('/mcp').then((c) => { const box = $('#mcp-conf', el); if (!box) return; const conf = JSON.stringify({ mcpServers: { mailpilot: { command: 'node', args: [c.script], env: { MAILPILOT_URL: c.url, MAILPILOT_API_KEY: 'YOUR_KEY' } } } }, null, 2); box.textContent = conf; $('#mcp-copy', el).onclick = async () => { try { await navigator.clipboard.writeText(conf); toast('Copied'); } catch { toast('Select the text and press Ctrl+C.', true); } }; }).catch(() => {});
      api('/transactional').then((t) => { const b = $('#tx-log', el); if (!b) return; b.innerHTML = t.rows.length ? `<b>Last 24 hours:</b> ${t.last24h.n || 0} sent${t.last24h.failed ? `, <span style="color:var(--err)">${t.last24h.failed} failed</span>` : ''}<table style="margin-top:6px"><tr><th>When</th><th>To</th><th>Subject</th><th>Result</th></tr>${t.rows.slice(0, 10).map((r) => `<tr><td>${dt(r.created_at)}</td><td>${esc(r.to_email)}</td><td>${esc(r.subject)}</td><td>${r.status === 'sent' ? '<span class="badge ok">sent</span>' : `<span class="badge failed" title="${esc(r.error || '')}">${esc(r.status)}</span>`}</td></tr>`).join('')}</table>` : 'Nothing has been sent through <code>/api/v1/send</code> yet.'; }).catch(() => {});
      $('#k-new', el).onclick = guard(async () => {
        const r = await api('/keys', 'POST', { name: $('#k-name', el).value });
        const m = modal(`<h2>Your new key</h2><p>Copy it now. <b>For your safety it is shown only this once</b> — if you lose it, revoke it and make another.</p><div class="row"><input id="nk" readonly value="${esc(r.key)}" style="flex:1;min-width:260px;font-family:monospace"><button class="primary" id="nk-c">Copy</button></div><div class="row" style="margin-top:12px"><button id="nk-x">Done</button></div>`);
        $('#nk-c', m.el).onclick = () => { navigator.clipboard?.writeText(r.key); toast('Key copied'); }; $('#nk-x', m.el).onclick = m.close;
        draw(await api('/keys'), hk);
      });
      $('#h-ev', el).onclick = (e) => e.target.dataset.e && e.target.classList.toggle('on');
      $('#h-add', el).onclick = guard(async () => { await api('/outhooks', 'POST', { name: $('#h-name', el).value, url: $('#h-url', el).value, events: $$('#h-ev .on', el).map((c) => c.dataset.e) }); toast('Webhook added'); draw(keys, await api('/outhooks')); });
      $$('[data-hdel]', el).forEach((b) => b.onclick = guard(async () => { if (confirm('Delete this webhook?')) { await api('/outhooks/' + b.dataset.hdel, 'DELETE'); draw(keys, await api('/outhooks')); } }));
      $$('[data-hpause]', el).forEach((b) => b.onclick = guard(async () => { const h = hk.hooks.find((x) => x.id == b.dataset.hpause); await api('/outhooks/' + h.id, 'PUT', { url: h.url, events: h.events, name: h.name, active: !h.active }); draw(keys, await api('/outhooks')); }));
      $$('[data-htest]', el).forEach((b) => b.onclick = guard(async () => { const r = await api(`/outhooks/${b.dataset.htest}/test`, 'POST'); toast(r.ok ? 'Test delivered' : 'Test failed: ' + (r.message || 'the receiver answered ' + r.status), !r.ok); draw(keys, await api('/outhooks')); }));
      $$('[data-hsec]', el).forEach((b) => b.onclick = () => { const h = hk.hooks.find((x) => x.id == b.dataset.hsec); const m = modal(`<h2>Signing secret</h2><p class="hint">Use this to check the signature of each delivery. Keep it private.</p><div class="row"><input readonly value="${esc(h.secret)}" style="flex:1;min-width:260px;font-family:monospace"><button class="primary" id="sc-c">Copy</button></div><div class="row" style="margin-top:12px"><button id="sc-x">Close</button></div>`); $('#sc-c', m.el).onclick = () => { navigator.clipboard?.writeText(h.secret); toast('Copied'); }; $('#sc-x', m.el).onclick = m.close; });
    };
    draw(keys, hk);
    $('#main').append(el);
  }).catch(() => {});
  $('#main').insertAdjacentHTML('beforeend', `<div class="card"><h2>Run in the background (Windows)</h2><p class="hint" style="margin-top:-6px">Scheduled campaigns and automations only send while MailPilot is running. In the MailPilot folder:</p>
    <ul><li><code>install-background.bat</code> — starts MailPilot hidden every time you sign in to Windows (no window to keep open). Open it from the browser at <code>http://localhost:${s.port}</code>.</li>
    <li><code>stop-mailpilot.bat</code> — stops it. <code>remove-background.bat</code> — stops it and removes the auto-start.</li></ul>
    <p class="hint">Your computer must be on (and not asleep) for emails to send. Anything that came due while it was off sends when it next starts. Logs: <code>data\server.log</code>.</p></div>`);
  $('#s-save').onclick = guard(async () => { await api('/settings', 'PUT', { company_address: $('#s-addr').value, base_url: $('#s-base').value }); toast('Saved'); });
  settingsApi.mount(op);
  $('#s-add').onclick = () => accountModal();
  $$('[data-e]').forEach((b) => b.onclick = () => accountModal(cache.accounts.find((a) => a.id == b.dataset.e)));
  $$('[data-t]').forEach((b) => b.onclick = guard(async () => { b.textContent = '…'; const r = await api(`/accounts/${b.dataset.t}/test`, 'POST'); b.textContent = 'Test'; toast(r.message, !r.ok); }));
};

function addPasswordToggles(root) {
  $$('input[type=password]', root).forEach((inp) => {
    if (inp.dataset.toggled) return;
    inp.dataset.toggled = '1';
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:relative';
    inp.replaceWith(wrap); wrap.append(inp);
    inp.style.paddingRight = '84px';
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'small ghost'; b.innerHTML = icon('eye', 14) + ' Show'; b.title = 'Show or hide what you type';
    b.style.cssText = 'position:absolute;right:4px;top:50%;transform:translateY(-50%)';
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.innerHTML = icon('eye', 14) + (show ? ' Hide' : ' Show'); inp.focus(); };
    wrap.append(b);
  });
}

function connFields(a) {
  if (a.type === 'sink') return '';
  const imap = `<details style="margin:12px 0"><summary><b>Incoming mail (IMAP) — to read mail in Inbox and catch bounces</b></summary><div class="two" style="margin-top:8px"><div class="field"><label>IMAP server</label><input data-f="imap_host" value="${esc(a.imap_host)}" placeholder="imap.example.com"></div><div class="field"><label>IMAP port</label><input data-f="imap_port" type="number" value="${a.imap_port || 993}"></div></div><div class="two"><div class="field"><label>IMAP username</label><input data-f="user" value="${esc(a.user)}"></div><div class="field"><label>IMAP password</label><input data-f="pass" type="password" value="${esc(a.pass)}"></div></div></details>`;
  const key = (label, hint) => `<div class="field"><label>${label}</label><input data-f="pass" type="password" value="${esc(a.pass)}" autocomplete="new-password">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  if (a.type === 'brevo') return key('Brevo API key (v3)') + '<div class="hint">Inbox / bounce reading by IMAP is not available for this provider; use the webhook in Settings.</div>';
  if (a.type === 'sendgrid') return key('SendGrid API key') + '<div class="hint">Inbox / bounce reading by IMAP is not available for this provider; use the webhook in Settings.</div>';
  if (a.type === 'zeptomail') return `<div class="two"><div class="field"><label>Account region</label><select data-f="host">${[['com', 'Global (.com)'], ['eu', 'Europe (.eu)'], ['in', 'India (.in)'], ['com.au', 'Australia (.com.au)'], ['jp', 'Japan (.jp)'], ['ca', 'Canada (.ca)'], ['sa', 'Saudi Arabia (.sa)']].map(([v, l]) => `<option value="${v}" ${(a.host || 'com') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>` + key('Send Mail token', 'Transactional emails only. Zoho does not allow newsletters or promotions on ZeptoMail.') + '<div class="hint">Inbox / bounce reading by IMAP is not available for this provider; use the webhook in Settings.</div>';
  if (a.type === 'mailgun') return `<div class="two"><div class="field"><label>Sending domain</label><input data-f="host" value="${esc(a.host)}" placeholder="mg.yourdomain.com"></div><div class="field"><label>Region</label><select data-f="user"><option value="us" ${a.user !== 'eu' ? 'selected' : ''}>US</option><option value="eu" ${a.user === 'eu' ? 'selected' : ''}>EU</option></select></div></div>` + key('Mailgun API key');
  if (a.type === 'ses') return `<div class="two"><div class="field"><label>AWS region</label><input data-f="host" value="${esc(a.host)}" placeholder="us-east-1"></div><div class="field"><label>Access key ID</label><input data-f="user" value="${esc(a.user)}"></div></div>` + key('Secret access key');
  return `<div class="two"><div class="field"><label>SMTP server</label><input data-f="host" value="${esc(a.host)}" placeholder="smtp.example.com"></div><div class="field"><label>Port</label><input data-f="port" type="number" value="${a.port || ''}"></div></div>
    <div class="two"><div class="field"><label>Username</label><input data-f="user" value="${esc(a.user)}"></div><div class="field"><label>Password / app password</label><input data-f="pass" type="password" value="${esc(a.pass)}" autocomplete="new-password"></div></div>
    <label><input type="checkbox" data-f="secure" ${a.secure ? 'checked' : ''}> Use SSL (port 465). Leave off for port 587 — STARTTLS is used automatically.</label>
    <details style="margin:12px 0" ${a.imap_host ? 'open' : ''}><summary><b>Incoming mail — to read mail in Inbox and catch bounces</b></summary>
      <div class="two" style="margin-top:8px"><div class="field"><label>Protocol</label><select data-f="in_type"><option value="imap" ${a.in_type !== 'pop3' ? 'selected' : ''}>IMAP (recommended — also catches bounces)</option><option value="pop3" ${a.in_type === 'pop3' ? 'selected' : ''}>POP3 (reads the inbox only)</option></select></div><div class="field"><label>Incoming server</label><input data-f="imap_host" value="${esc(a.imap_host)}" placeholder="imap.example.com"></div></div>
      <div class="two"><div class="field"><label>Port</label><input data-f="imap_port" type="number" value="${a.imap_port || (a.in_type === 'pop3' ? 995 : 993)}"></div><div class="field"><label>&nbsp;</label><label><input type="checkbox" data-f="imap_secure" ${a.imap_secure === 0 || a.imap_secure === false ? '' : 'checked'}> Use SSL/TLS</label></div></div>
      <div class="hint">Uses the same username and password as sending.</div></details>`;
}

// Operators are refused these by the server (lib/roles.js): say so plainly instead of opening a form that cannot be saved.
const ownerOnly = () => { if (window.__mpRole !== 'operator') return false; toast('This is for the MailPilot owner. Ask them to do it.'); return true; };
const ownerGet = (path) => api('/security').then((s) => (s.role === 'operator' ? Promise.reject(new Error('owner only')) : api(path)));
function accountModal(acc) {
  if (ownerOnly()) return;
  const a = acc ? { ...acc } : { type: 'smtp', port: 587, secure: 0, per_minute: 30, daily_limit: 0, imap_port: 993, imap_secure: 1 };
  const m = modal('');
  const draw = () => {
    m.el.innerHTML = `<h2>${acc ? 'Edit' : 'Add'} sending account</h2>
    ${acc ? '' : `<div class="field"><label>Provider</label><div class="chips" id="a-pre">${Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="chip ${a._p === k ? 'on' : ''}" aria-pressed="${a._p === k}" data-k="${k}">${esc(p.name)}</button>`).join('')}</div></div>`}
    ${a.type === 'smtp' ? `<div class="card" style="padding:12px;background:var(--soft)"><label>${icon('sparkle', 14)} Find my settings automatically</label><div class="row"><input id="a-det" style="flex:1;min-width:200px" placeholder="Type your email address, e.g. you@yourcompany.com" value="${esc(a._det || a.from_email || '')}"><button type="button" id="a-det-go" class="primary">${icon('search', 14)} Find</button></div>
      <div id="a-detect-res" class="hint" style="margin-top:6px">${a._found || 'We check a list of known providers, the Mozilla Thunderbird settings database, your domain’s own settings and its mail records — then fill in the server details for you.'}</div>
      ${a._alt && a._alt.imap && a._alt.pop3 ? `<button type="button" class="small" id="a-swap" style="margin-top:6px">Use ${a.in_type === 'pop3' ? 'IMAP' : 'POP3'} for incoming mail instead</button>` : ''}</div>` : ''}
    ${a._test ? `<div class="card" style="border-color:var(--err)"><b>${icon('alert', 14)} ${esc(a._test.msg)}</b><div class="hint">${a._test.incoming ? 'Your account was saved and can send. Fix the incoming settings if you want to read mail or catch bounces.' : 'Your account was saved, but it cannot send until the username and password are right. Correct them and press Save again.'}</div></div>` : ''}
    ${a._hint ? `<p class="hint">${esc(a._hint)}</p>` : ''}
    <div class="two"><div class="field"><label>Account name</label><input data-f="name" value="${esc(a.name)}"></div><div class="field"><label>From name</label><input data-f="from_name" value="${esc(a.from_name)}" placeholder="Jane at Acme"></div></div>
    <div class="two"><div class="field"><label>From email</label><input data-f="from_email" value="${esc(a.from_email)}" placeholder="you@yourdomain.com"></div><div class="field"><label>Reply-to <span class="hint">(optional)</span></label><input data-f="reply_to" value="${esc(a.reply_to)}"></div></div>
    <div class="field"><label>More From addresses <span class="hint">(optional, one per line; each must be verified with your email provider)</span></label><textarea data-f="from_extra" rows="3" placeholder="Acme Support <support@acme.com>">${esc(a.from_extra)}</textarea></div>
    ${connFields(a)}
    <label><input type="checkbox" data-f="warmup" ${a.warmup ? 'checked' : ''}> <b>Warm-up mode</b> — start at ~20 emails/day and grow about 35% a day. Strongly recommended for a new domain or account.</label>
    <div class="two" style="margin-top:10px"><div class="field"><label>Emails per minute</label><input data-f="per_minute" type="number" min="1" value="${a.per_minute || 30}"><div class="hint">Slower is safer. 20–60 is typical.</div></div><div class="field"><label>Daily limit <span class="hint">(0 = none)</span></label><input data-f="daily_limit" type="number" min="0" value="${a.daily_limit || 0}"></div></div>
    <div class="row"><button class="primary" id="a-ok">Save</button>${acc ? '<button class="danger" id="a-rm">Delete</button>' : ''}<button id="a-x">Cancel</button></div>`;
    $('#a-x', m.el).onclick = m.close;
    addPasswordToggles(m.el);
    $('#a-det-go', m.el)?.addEventListener('click', () => detect($('#a-det', m.el).value));
    $('#a-det', m.el)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); detect(e.target.value); } });
    $('#a-swap', m.el)?.addEventListener('click', () => { collect(); const t = a.in_type === 'pop3' ? 'imap' : 'pop3'; const x = a._alt[t]; Object.assign(a, { in_type: t, imap_host: x.host, imap_port: x.port, imap_secure: +x.secure }); draw(); });
    $('[data-f=from_email]', m.el)?.addEventListener('blur', (e) => {   // auto-detect as soon as a From address is typed
      const v = e.target.value.trim();
      if (a.type === 'smtp' && !a.host && /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) detect(v, true);
    });
    $('#a-pre', m.el)?.addEventListener('click', (e) => {
      const k = e.target.dataset.k; if (!k) return; collect();
      const p = PRESETS[k]; Object.assign(a, { type: p.type || 'smtp', _p: k, _hint: p.hint }, ...[p].map(({ hint, type, ...r }) => r));
      if (!a.name || a.name === 'Test mode (sandbox)') a.name = p.name; draw();
    });
    $('#a-ok', m.el).onclick = guard(async () => {
      collect(); if (a.type === 'sink') { a.from_email ||= 'test@mailpilot.local'; a.from_name ||= 'MailPilot Test'; }
      const body = { ...a }; delete body._test; delete body._p; delete body._hint; delete body._found; delete body._alt; delete body._det; delete body._restored; delete body.id; delete body.created_at;
      let saved = acc;
      if (acc) await api('/accounts/' + acc.id, 'PUT', body); else saved = await api('/accounts', 'POST', body);
      if (body.type === 'sink') { m.close(); route(); return; }
      const okBtn = $('#a-ok', m.el); okBtn.disabled = true; okBtn.textContent = 'Checking your login…';
      let t;
      try { t = await api('/accounts/' + saved.id + '/test', 'POST'); } catch (e) { t = { ok: false, message: e.message }; }
      window.__loadAlerts?.();
      if (t.ok) { toast('Saved. ' + t.message); m.close(); route(); }
      else { acc = saved; a._test = { msg: t.message, incoming: !!t.incoming_failed }; draw(); }
    });
    $('#a-rm', m.el)?.addEventListener('click', guard(async () => { if (confirm('Delete this account?')) { await api('/accounts/' + acc.id, 'DELETE'); m.close(); route(); } }));
  };
  const SRC = { known: 'our list of known providers', thunderbird: 'the Mozilla Thunderbird settings database', autoconfig: 'your domain’s own mail settings', mx: 'your domain’s mail records', srv: 'your domain’s service records', guess: 'common server names (a guess)' };
  const detect = async (email, silent) => {
    email = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return toast('Type your full email address first, like you@example.com', true);
    const out = $('#a-detect-res', m.el); if (out) out.textContent = 'Looking up your provider… (can take a few seconds)';
    let r;
    try { r = await api('/accounts/discover', 'POST', { email }); } catch (e) { a._found = esc(e.message); return draw(); }
    collect(); a._det = email;
    if (!r.ok) { a._found = esc(r.message); return draw(); }
    const inc = r.incoming, dom = email.split('@')[1];
    Object.assign(a, { type: 'smtp', _p: 'detected', _hint: r.note || '', host: r.smtp.host, port: r.smtp.port, secure: +r.smtp.secure, user: r.username === 'local' ? email.split('@')[0] : email,
      from_email: a.from_email || email, imap_host: inc.host, imap_port: inc.port, imap_secure: +inc.secure, in_type: inc.type, _alt: r.alternatives });
    if (!a.name || Object.values(PRESETS).some((x) => x.name === a.name)) a.name = r.provider || dom;
    a._found = `<b>Found</b> via ${SRC[r.source]}${r.provider ? ' — ' + esc(r.provider) : ''}.<br>Sending: <code>${esc(r.smtp.host)}:${r.smtp.port}</code> ${r.smtp.secure ? 'SSL' : 'STARTTLS'} · Incoming (${inc.type.toUpperCase()}): <code>${esc(inc.host)}:${inc.port}</code>${inc.secure ? ' SSL' : ''}<br>Now enter your password below${r.note ? ' (see the note)' : ''}, then Save and press <b>Test</b>.`;
    draw();
  };
  const collect = () => $$('[data-f]', m.el).forEach((i) => { const k = i.dataset.f; a[k] = i.type === 'checkbox' ? +i.checked : i.type === 'number' ? Number(i.value) : i.value; });
  // ---- draft: what you typed is kept if the window closes by accident. The password is never stored.
  const DK = 'draft.account.' + (acc ? acc.id : 'new');
  const saveDraft = () => { try { collect(); const { pass, _test, _found, _alt, _hint, ...rest } = a; store.set(DK, { t: Date.now(), a: rest, hint: _hint || '' }); } catch {} };
  const d = store.get(DK, null);
  if (d && Date.now() - d.t < 7 * 86400000) { Object.assign(a, d.a); if (d.hint) a._hint = d.hint; a._restored = true; }
  const realClose = m.close; m.close = () => { store.set(DK, null); realClose(); };
  const keep = debounce(saveDraft, 400);
  m.el.addEventListener('input', keep); m.el.addEventListener('change', keep);
  draw();
  if (a._restored) {
    const note = document.createElement('div'); note.className = 'draft-note';
    note.innerHTML = '<span>Your earlier, unsaved changes were put back. Type the password again.</span><button type="button" class="small ghost">Start fresh</button>';
    m.el.prepend(note);
    $('button', note).onclick = () => { store.set(DK, null); m.close(); accountModal(acc); };
  }
}

try { const g = sessionStorage.getItem('mp_goto'); if (g) { sessionStorage.removeItem('mp_goto'); location.hash = g; } } catch {}
route();
api('/security').then((sec) => {
  if (!sec.signed_in) return;
  window.__mpRole = sec.role || 'admin';
  document.body.classList.toggle('is-operator', window.__mpRole === 'operator');   // hides what only the owner may do (.adm, in ds.css)
  if (window.__mpRole === 'operator') { const n = document.createElement('div'); n.className = 'hint'; n.style.cssText = 'margin:0 0 8px 6px'; n.textContent = 'Signed in as an operator. The admin manages sending accounts, security, hosting, backups and clients.'; $('.side-foot').before(n); }
  const b = document.createElement('button'); b.id = 'signout-btn'; b.className = 'small ghost'; b.innerHTML = icon('logout') + esc('Sign out' + (sec.email ? ' (' + sec.email + ')' : '')); b.style.cssText = 'margin:0 0 8px 6px;text-align:left;white-space:normal';
  b.onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login'; };
  $('.side-foot').before(b);
}).catch(() => {});

// ---- login-problem alerts (banner on every page + optional desktop notification)
const seenAlerts = new Set();
const pausedBar = (a) => `<div class="alert error"><span>${icon('pause', 14)} <b>${esc(a.name)}</b> for this client. ${esc(a.message)}</span><span class="row" style="gap:8px"><a href="#/deliverability">Deliverability</a>${window.__mpRole === 'operator' ? '<span class="hint">Ask the admin to review and resume.</span>' : '<button data-resume>Resume sending</button>'}</span></div>`;
async function loadAlerts() {
  let list;
  try { list = await api('/alerts'); } catch { return; }
  alertList = list;
  $('.bell-dot')?.remove(); if (list.length) $('.bell-wrap').insertAdjacentHTML('beforeend', `<span class="bell-dot">${list.length}</span>`);
  const bar = $('#alert-bar');
  const canAsk = 'Notification' in window && Notification.permission === 'default';
  bar.innerHTML = list.map((a) => a.kind === 'sending_paused' ? pausedBar(a) : `<div class="alert ${a.level}"><span>${icon(a.level === 'error' ? 'alert' : 'info', 14)} <b>${esc(a.name)}</b> — ${a.level === 'error' ? 'wrong username or password. Sending from this account is paused.' : esc(a.message)}</span><span class="row" style="gap:8px"><a href="#/settings/edit/${a.account_id}">Fix now</a>${canAsk && a.level === 'error' ? `<button data-notif>${icon('bell', 14)} Desktop alerts</button>` : ''}</span></div>`).join('');
  $('[data-notif]', bar)?.addEventListener('click', async () => { await Notification.requestPermission(); loadAlerts(); });
  $('[data-resume]', bar)?.addEventListener('click', async () => {
    if (!confirm('Resume sending for this client?\n\nCheck the Deliverability page first. If the list is still bad, sending will pause again.')) return;
    try { await api('/sending/resume', 'POST', {}); toast('Sending resumed'); loadAlerts(); } catch (e) { toast(e.message); }
  });
  for (const a of list) {
    const key = a.account_id + a.level + (a.at || '');
    if (a.level === 'error' && a.kind !== 'sending_paused' && !seenAlerts.has(key)) {
      seenAlerts.add(key);
      toast(`Wrong username or password for “${a.name}”`, true);
      if ('Notification' in window && Notification.permission === 'granted') new Notification('MailPilot: sign-in failed', { body: `Wrong username or password for “${a.name}”. Sending is paused until you fix it.` });
    }
  }
}
window.__loadAlerts = loadAlerts;
loadAlerts(); setInterval(loadAlerts, 20000);
