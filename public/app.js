import { STARTERS, BLOCKS } from './starters.js';
import { createBuilder, newDoc, parseDoc } from './builder.js';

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
const setWs = (id) => { WS = String(id); try { sessionStorage.setItem('mp_ws', WS); localStorage.setItem('mp_ws', WS); } catch {} document.cookie = `mp_ws=${WS}; path=/; SameSite=Strict`; };
setWs(WS);

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'X-Workspace': WS, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 400 && /no longer exists/.test(j.error || '')) { setWs(1); history.replaceState(null, '', '#/'); location.reload(); throw new Error(j.error); }
  if (r.status === 401 && j.login) { location.href = '/login'; throw new Error('Please sign in.'); }
  if (r.status === 404 && j.error === 'Not found' && path.split('/').length > 1) throw new Error('MailPilot is still running an older version. Restart it (run stop-mailpilot.bat, then start.bat) and try again.');
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
function toast(msg, err) {
  const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err';
  $('#toast').append(d); setTimeout(() => d.remove(), err ? 6000 : 2800);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

function modal(html, { wide } = {}) {
  const root = $('#modal-root');
  const back = document.createElement('div'); back.className = 'back';
  back.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  root.append(back);
  const close = () => back.remove();
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  return { el: $('.modal', back), close };
}

let timers = [];
const every = (fn, ms) => timers.push(setInterval(fn, ms));
const clearTimers = () => { timers.forEach(clearInterval); timers = []; };

const cache = { accounts: [], lists: [] };
async function loadRefs() { [cache.accounts, cache.lists, cache.segments] = await Promise.all([api('/accounts'), api('/lists'), api('/segments')]); }

// ---------- editor (HTML / plain text + live preview) ----------
function createEditor(host, st, opts = {}) {
  st.mode ||= 'html'; st.html ??= ''; st.text ??= ''; st.subject ??= ''; st.preheader ??= '';
  let view = store.get('editorView', 'split'); // write | preview | split
  let device = 'desktop', pane = 'email', contactId = '';
  let contacts = [];
  host.innerHTML = `
  ${opts.noSubject ? '' : `<div class="two">
    <div class="field"><label>Subject line</label><input id="ed-subject" placeholder="e.g. Hi {{first_name|there}}, we have news"></div>
    <div class="field"><label>Preview text <span class="hint">(grey text shown after the subject in inboxes)</span></label><input id="ed-pre" placeholder="Optional"></div>
  </div>
  ${opts.ab ? `<div class="field"><label>Subject B for A/B test <span class="hint">(optional — half your audience gets this one, and the report shows which wins)</span></label><input id="ed-subb" placeholder="Leave empty for no A/B test"></div>` : ''}`}
  <div class="editor">
    <div class="ed-bar">
      <div class="seg" id="ed-mode"><button data-m="html">HTML email</button><button data-m="text">Plain-text email</button></div>
      <div class="seg" id="ed-src"><button data-s="code">&lt;/&gt; Code</button><button data-s="builder">🧱 Drag &amp; drop builder</button></div>
      <select id="ed-merge"><option value="">＋ Insert personalisation…</option>
        <option value="{{first_name|there}}">First name (fallback “there”)</option><option value="{{last_name}}">Last name</option>
        <option value="{{name}}">Full name</option><option value="{{email}}">Email address</option>
        <option value="{{unsubscribe_url}}">Unsubscribe link</option></select>
      <span id="ed-blocks" class="row" style="gap:6px">
        <button class="small" data-b="heading">Heading</button><button class="small" data-b="paragraph">Paragraph</button>
        <button class="small" data-b="bold">Bold</button><button class="small" data-b="link">Link</button>
        <button class="small" data-b="button">Button</button><button class="small" data-b="image">Image</button><button class="small" data-b="divider">Divider</button>
      </span>
      <span class="grow"></span>
      <div class="seg" id="ed-view"><button data-v="write">Write</button><button data-v="split">Side by side</button><button data-v="preview">Preview</button></div>
    </div>
    <div class="ed-body" id="ed-body">
      <div class="ed-write" id="ed-write"><textarea id="ed-ta" spellcheck="false"></textarea><div id="ed-builder" style="display:none;max-height:640px;overflow:auto"></div></div>
      <div class="ed-prev" id="ed-prev">
        <div class="prev-head">
          <div class="seg" id="ed-pane"><button data-p="email">Email</button><button data-p="text">Plain-text version</button></div>
          <div class="seg" id="ed-dev"><button data-d="desktop">🖥 Desktop</button><button data-d="mobile">📱 Phone</button></div>
          <select id="ed-who" title="Preview as"><option value="">Sample contact (Jane Doe)</option></select>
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
    createBuilder(inner, doc, (html) => { st.html = html; ta.value = html; changed(); });
  };
  const sync = () => {
    if (st.mode !== 'html') src = 'code';
    $$('#ed-src button', host).forEach((b) => b.classList.toggle('on', b.dataset.s === src));
    $('#ed-src', host).style.display = st.mode === 'html' ? '' : 'none';
    ta.style.display = src === 'builder' ? 'none' : '';
    $('#ed-builder', host).style.display = src === 'builder' ? '' : 'none';
    $$('#ed-mode button', host).forEach((b) => b.classList.toggle('on', b.dataset.m === st.mode));
    $$('#ed-view button', host).forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    $$('#ed-dev button', host).forEach((b) => b.classList.toggle('on', b.dataset.d === device));
    $$('#ed-pane button', host).forEach((b) => b.classList.toggle('on', b.dataset.p === pane));
    $('#ed-blocks', host).style.display = st.mode === 'html' && src === 'code' ? '' : 'none';
    $('#ed-dev', host).style.display = st.mode === 'html' && pane === 'email' ? '' : 'none';
    $('#ed-pane', host).style.display = st.mode === 'html' ? '' : 'none';
    $('#ed-write', host).style.display = view === 'preview' ? 'none' : '';
    $('#ed-prev', host).style.display = view === 'write' ? 'none' : '';
    body.classList.toggle('split', view === 'split');
    ta.className = st.mode === 'text' ? 'plain' : '';
    ta.placeholder = st.mode === 'text' ? 'Type your email here, just like writing a normal message…' : 'Paste or type your HTML here. Pick a starter layout from “Start from a template”, or use the buttons above to add blocks.';
    ta.value = st.mode === 'text' ? st.text : st.html;
  };
  sync();
  if (!opts.noSubject) {
    $('#ed-subject', host).value = st.subject; $('#ed-pre', host).value = st.preheader;
    $('#ed-subject', host).oninput = (e) => { st.subject = e.target.value; changed(); };
    $('#ed-pre', host).oninput = (e) => { st.preheader = e.target.value; changed(); };
    if (opts.ab) { $('#ed-subb', host).value = st.subject_b || ''; $('#ed-subb', host).oninput = (e) => { st.subject_b = e.target.value; changed(); }; }
  }

  const renderPreview = guard(async () => {
    const p = await api('/preview', 'POST', { mode: st.mode, subject: st.subject, subject_b: st.subject_b, preheader: st.preheader, html: st.html, text: st.text, contact_id: contactId || undefined, account_id: opts.getAccountId?.() || undefined });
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
    $('#ed-checks', host).innerHTML = spamBox(p.spam) + p.warnings.map((w) => `<div class="${w.level}">${w.level === 'ok' ? '✔' : w.level === 'error' ? '✖' : '⚠'} ${esc(w.msg)}</div>`).join('');
  });
  const livePreview = debounce(renderPreview, 250);
  const changed = () => { opts.onChange?.(st); if (view !== 'write') livePreview(); };

  ta.oninput = () => { st[st.mode === 'text' ? 'text' : 'html'] = ta.value; changed(); };
  ta.onkeydown = (e) => { if (e.key === 'Tab') { e.preventDefault(); insert('  '); } };
  function insert(s) {
    const a = ta.selectionStart, b = ta.selectionEnd;
    ta.setRangeText(s, a, b, 'end'); ta.focus(); ta.dispatchEvent(new Event('input'));
  }
  $('#ed-mode', host).onclick = (e) => { const m = e.target.dataset.m; if (m && m !== st.mode) { st.mode = m; sync(); changed(); renderPreview(); } };
  $('#ed-src', host).onclick = (e) => {
    const s = e.target.dataset.s; if (!s || s === src) return;
    if (s === 'builder') {
      if (st.html.trim() && !parseDoc(st.html) && !confirm('This email was written as HTML code. Switching to the builder will replace it with a fresh builder layout. Continue?')) return;
      src = 'builder'; sync(); mountBuilder();
    } else { src = 'code'; sync(); }
    renderPreview();
  };
  $('#ed-view', host).onclick = (e) => { const v = e.target.dataset.v; if (v) { view = v; store.set('editorView', v); sync(); if (v !== 'write') renderPreview(); } };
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
  const ic = sp.label === 'good' ? '🟢' : sp.label === 'review' ? '🟡' : '🔴';
  const word = { good: 'Low', review: 'Medium', poor: 'High' }[sp.label];
  return `<details style="margin-bottom:6px"><summary><b>${ic} Spam risk: ${word}</b> <span class="hint">(${sp.score} points — under 2.5 is good${sp.rules.length ? ', click for details' : ''})</span></summary>${sp.rules.map((r) => `<div class="warn" style="margin:4px 0 4px 16px">+${r.points} ${esc(r.why)} <span class="hint">${esc(r.fix)}</span></div>`).join('')}<div class="hint" style="margin-left:16px">An estimate of how spam filters may see this email, not a guarantee.</div></details>`;
}

function templatePicker(st, editor, afterLoad) {
  return guard(async () => {
    const saved = await api('/templates');
    const items = [...STARTERS.map((s, i) => ({ ...s, key: 's' + i, starter: true })), ...saved.map((s) => ({ ...s, key: 't' + s.id }))];
    const m = modal(`<h2>Start from a template</h2><p class="sub">Loading a template replaces what you've written in the editor.</p>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr))">${items.map((t) => `<div class="stat click" style="cursor:pointer" data-k="${t.key}"><b style="font-size:16px">${esc(t.name)}</b><span>${t.mode === 'text' ? 'Plain text' : 'HTML'}${t.starter ? ' · starter' : ' · yours'}</span></div>`).join('')}</div>`);
    m.el.onclick = (e) => {
      const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return;
      const t = items.find((x) => x.key === k);
      Object.assign(st, { mode: t.mode, html: t.html || '', text: t.text || '' });
      if (t.subject && !st.subject) st.subject = t.subject;
      m.close(); editor.refresh(); afterLoad?.();
    };
  });
}

// ---------- views ----------
const views = {};
const NAV = [['dashboard', '🏠', 'Home'], ['campaigns', '📣', 'Campaigns'], ['contacts', '👥', 'Contacts'], ['forms', '📝', 'Forms'], ['templates', '🧩', 'Templates'], ['automations', '⚡', 'Automations'], ['deliverability', '🛡', 'Deliverability'], ['inbox', '📥', 'Inbox'], ['settings', '⚙️', 'Settings']];
const main = $('#main');
NAV.splice(1, 0, ['clients', '🏢', 'Clients']);
NAV.splice(3, 0, ['reports', '📊', 'Reports']);
$('#nav').innerHTML = NAV.map(([id, ic, label]) => `<a data-id="${id}" href="#/${id}">${ic} ${label}</a>`).join('');

// ---------- clients (workspaces): switcher, banner, manage page ----------
const CLIENT_COLORS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626'];
let CLIENTS = [];
const swatches = (sel) => `<div class="swatches">${CLIENT_COLORS.map((c) => `<button type="button" class="sw ${c === sel ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>`;
function bindSwatches(el) { $$('.sw', el).forEach((b) => b.onclick = () => { $$('.sw', el).forEach((x) => x.classList.toggle('on', x === b)); el.dataset.color = b.dataset.c; }); }
function switchClient(id) { setWs(id); history.replaceState(null, '', '#/'); location.reload(); }

async function loadClients() {
  try { const r = await api('/workspaces'); CLIENTS = r.workspaces; if (String(r.current) !== WS) setWs(r.current); } catch { return; }
  const cur = CLIENTS.find((c) => String(c.id) === WS) || CLIENTS[0];
  document.documentElement.style.setProperty('--client', cur.color);
  document.title = cur.name + ' · MailPilot';
  const live = CLIENTS.filter((c) => !c.archived), warn = live.some((c) => c.id !== cur.id && c.problems), reply = live.some((c) => c.id !== cur.id && c.replies);
  let box = $('#ws-switch');
  if (!box) { box = document.createElement('div'); box.id = 'ws-switch'; $('.brand').after(box); }
  box.innerHTML = `<button type="button" class="ws-btn" aria-haspopup="true"><i class="ws-dot"></i><span class="ws-name"><small>Working for</small><b>${esc(cur.name)}</b></span>${warn ? '<span class="ws-warn" title="Another client has a sign-in problem">!</span>' : reply ? '<span class="ws-warn info" title="A client replied to an approval request">💬</span>' : ''}<span class="ws-caret">▾</span></button>
    <div class="ws-menu" hidden>${live.map((c) => `<button type="button" data-ws="${c.id}" class="${c.id === cur.id ? 'on' : ''}"><i class="ws-dot" style="background:${esc(c.color)}"></i><span>${esc(c.name)}</span>${c.problems ? '<em class="ws-bad">⚠ sign-in problem</em>' : c.replies ? `<em class="ws-rep">💬 ${c.replies} ${c.replies > 1 ? 'replies' : 'reply'}</em>` : `<em>${c.contacts} contacts</em>`}</button>`).join('')}<hr>
    <button type="button" data-act="new">＋ New client</button><button type="button" data-act="manage">⚙ Manage clients</button></div>`;
  const menu = $('.ws-menu', box);
  $('.ws-btn', box).onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  menu.onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    menu.hidden = true;
    if (b.dataset.ws) { if (b.dataset.ws !== WS) switchClient(b.dataset.ws); }
    else if (b.dataset.act === 'new') newClientModal();
    else if (b.dataset.act === 'manage') location.hash = '#/clients';
  };
}
document.addEventListener('click', (e) => { const m = $('.ws-menu'); if (m && !m.hidden && !e.target.closest('#ws-switch')) m.hidden = true; });

function newClientModal() {
  const m = modal(`<h2>New client</h2><p class="hint">Each client gets their own contacts, sending accounts, campaigns and reports.</p>
    <div class="field"><label>Client name</label><input id="nc-name" placeholder="e.g. Chams Access" maxlength="60"></div>
    <div class="field"><label>Colour <span class="hint">(shown across the app so you always know who you are working for)</span></label><div id="nc-col" data-color="${CLIENT_COLORS[CLIENTS.length % CLIENT_COLORS.length]}">${swatches(CLIENT_COLORS[CLIENTS.length % CLIENT_COLORS.length])}</div></div>
    <div class="row"><button class="primary" id="nc-go">Create client</button><button id="nc-x">Cancel</button></div>`);
  bindSwatches($('#nc-col', m.el)); setTimeout(() => $('#nc-name', m.el).focus(), 30);
  $('#nc-x', m.el).onclick = m.close;
  $('#nc-go', m.el).onclick = guard(async () => { const r = await api('/workspaces', 'POST', { name: $('#nc-name', m.el).value, color: $('#nc-col', m.el).dataset.color }); m.close(); switchClient(r.id); });
  $('#nc-name', m.el).onkeydown = (e) => { if (e.key === 'Enter') $('#nc-go', m.el).click(); };
}

views.clients = async () => {
  await loadClients();
  main.innerHTML = `<h1>Clients</h1><p class="sub">Each client has their own contacts, sending accounts, campaigns, forms and reports — completely separate, so nothing can ever mix.</p>
    <div class="row" style="margin-bottom:16px"><button class="primary" id="cl-new">＋ New client</button></div>
    <div class="grid cl-grid">${CLIENTS.map((c) => `<div class="card cl ${c.archived ? 'arch' : ''}" style="border-top:4px solid ${esc(c.color)}" data-id="${c.id}">
      <h2>${esc(c.name)} ${String(c.id) === WS ? '<span class="badge">current</span>' : ''}${c.archived ? '<span class="badge">archived</span>' : ''}</h2>
      <div class="cl-stats"><span><b>${c.contacts}</b> contacts</span><span><b>${c.campaigns}</b> campaigns</span><span><b>${c.sent30}</b> sent (30 days)</span></div>
      ${c.replies ? `<p class="cl-rep">💬 ${c.replies} client ${c.replies > 1 ? 'replies' : 'reply'} to review in Campaigns</p>` : ''}
      ${c.problems ? '<p class="cl-bad">⚠ A sending account has a wrong username or password. Open this client → Settings.</p>' : ''}
      ${c.sending ? `<p class="hint">${c.sending} campaign${c.sending > 1 ? 's' : ''} sending now</p>` : ''}
      <div class="row">${c.archived ? '' : `<button class="primary small" data-a="open">${String(c.id) === WS ? 'Go to dashboard' : 'Open'}</button>`}<button class="small" data-a="edit">Rename / colour</button><button class="small" data-a="arch">${c.archived ? 'Restore' : 'Archive'}</button></div></div>`).join('')}</div>
    <p class="hint" style="margin-top:14px">Archiving a client stops all of its sending and hides it from the switcher. Nothing is deleted — you can restore it at any time.</p>`;
  $('#cl-new').onclick = newClientModal;
  $$('.cl', main).forEach((card) => {
    const c = CLIENTS.find((x) => String(x.id) === card.dataset.id);
    $('[data-a="open"]', card)?.addEventListener('click', () => (String(c.id) === WS ? go('#/') : switchClient(c.id)));
    $('[data-a="edit"]', card).onclick = () => {
      const m = modal(`<h2>Rename client</h2><div class="field"><label>Name</label><input id="ec-name" value="${esc(c.name)}" maxlength="60"></div>
        <div class="field"><label>Colour</label><div id="ec-col" data-color="${esc(c.color)}">${swatches(c.color)}</div></div>
        <div class="row"><button class="primary" id="ec-go">Save</button><button id="ec-x">Cancel</button></div>`);
      bindSwatches($('#ec-col', m.el)); $('#ec-x', m.el).onclick = m.close;
      $('#ec-go', m.el).onclick = guard(async () => { await api('/workspaces/' + c.id, 'PUT', { name: $('#ec-name', m.el).value, color: $('#ec-col', m.el).dataset.color }); m.close(); await loadClients(); route(); });
    };
    $('[data-a="arch"]', card).onclick = guard(async () => {
      if (!c.archived && !confirm(`Archive “${c.name}”? Its campaigns stop sending until you restore it. Nothing is deleted.`)) return;
      await api('/workspaces/' + c.id, 'PUT', { archived: !c.archived });
      if (!c.archived && String(c.id) === WS) { const next = CLIENTS.find((x) => !x.archived && x.id !== c.id); return switchClient(next ? next.id : 1); }
      await loadClients(); route();
    });
  });
};
loadClients();

// ---------- client reports ----------
views.reports = async () => {
  const my = navToken;
  if (!$('link[href="/report.css"]')) document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/report.css">');
  const [{ renderReport }, rs] = await Promise.all([import('/report.js'), api('/report/settings')]);
  if (my !== navToken) return;
  const range = store.get('reportRange', '30');
  main.innerHTML = `<div class="rp-noprint"><h1>Reports</h1><p class="sub">A clear summary of results for <b>${esc(rs.client)}</b> — ready to share with them or save as a PDF.</p>
    <div class="card"><div class="row">
      <div class="field" style="margin:0"><label>Period</label><select id="rp-range">${[['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Custom dates…']].map(([v, t]) => `<option value="${v}" ${v === range ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <span id="rp-cust" class="row" ${range === 'custom' ? '' : 'hidden'}><input type="date" id="rp-from" value="${store.get('reportFrom', '')}"><span>to</span><input type="date" id="rp-to" value="${store.get('reportTo', '')}"></span>
      <span class="grow"></span>
      <button class="primary" id="rp-share">🔗 Share with client</button><button id="rp-print">🖨 Print / Save as PDF</button><button id="rp-csv">⬇ Campaigns (CSV)</button><button id="rp-set">✎ Notes &amp; branding</button>
    </div></div></div><div id="rp" class="rp">Loading…</div>`;
  let data = null;
  const load = guard(async () => {
    const v = $('#rp-range').value; store.set('reportRange', v);
    $('#rp-cust').hidden = v !== 'custom';
    let qs = 'range=' + v;
    if (v === 'custom') {
      const f = $('#rp-from').value, t = $('#rp-to').value; store.set('reportFrom', f); store.set('reportTo', t);
      if (!f || !t) { $('#rp').innerHTML = '<p class="rp-muted">Choose a start and end date.</p>'; return; }
      qs = `from=${f}&to=${t}`;
    }
    const d = await api('/report?' + qs);
    if (my !== navToken) return;
    data = d; $('#rp').innerHTML = renderReport(d);
  });
  $('#rp-range').onchange = load; $('#rp-from').onchange = load; $('#rp-to').onchange = load;
  $('#rp-print').onclick = () => print();
  $('#rp-csv').onclick = () => {
    if (!data) return;
    const q = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
    const rows = [['Campaign', 'Subject', 'Sent', 'Delivered', 'Bounced', 'Opened', 'Clicked', 'Unsubscribed', 'Open rate %', 'Click rate %'],
      ...data.campaigns.map((c) => [c.name, c.subject, new Date(c.sent_at).toISOString().slice(0, 10), c.delivered, c.bounced, c.opens, c.clicks, c.unsubs, (c.openRate * 100).toFixed(1), (c.clickRate * 100).toFixed(1)])];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
    a.download = `${(rs.client || 'report').replace(/[^a-z0-9]+/gi, '-')}-campaigns-${new Date(data.range.from).toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $('#rp-set').onclick = () => {
    const m = modal(`<h2>Notes &amp; branding</h2>
      <div class="field"><label>Your name or agency <span class="hint">(shown as “Prepared by” on every client’s report)</span></label><input id="rs-agency" value="${esc(rs.agency)}" maxlength="80" placeholder="e.g. Jay Digital"></div>
      <div class="field"><label>Your logo address <span class="hint">(optional, must start with https://)</span></label><input id="rs-logo" value="${esc(rs.logo)}" placeholder="https://yoursite.com/logo.png"></div>
      <div class="field"><label>Note to ${esc(rs.client)} <span class="hint">(optional — a few sentences in your own words, shown at the top of their report)</span></label><textarea id="rs-note" rows="5" maxlength="2000" placeholder="e.g. A strong month: the October newsletter was our best yet. Next month we’ll test a new subject-line style.">${esc(rs.note)}</textarea></div>
      <div class="row"><button class="primary" id="rs-go">Save</button><button id="rs-x">Cancel</button></div>`);
    $('#rs-x', m.el).onclick = m.close;
    $('#rs-go', m.el).onclick = guard(async () => { await api('/report/settings', 'PUT', { agency: $('#rs-agency', m.el).value, logo: $('#rs-logo', m.el).value, note: $('#rs-note', m.el).value }); m.close(); toast('Saved'); route(); });
  };
  $('#rp-share').onclick = guard(async () => {
    const cur = await api('/report/settings');
    const draw = (link) => {
      const local = /localhost|127\.0\.0\.1/.test(link.url);
      m.el.innerHTML = `<h2>Share with ${esc(rs.client)}</h2>
        <p>Give your client a private link to this report. They don’t need a password, they can only <b>view</b> totals (never their contacts’ email addresses), and they can pick the period themselves. You can switch the link off at any time.</p>
        ${link.enabled ? `<div class="field"><label>Private report link</label><div class="row"><input id="sh-url" readonly value="${esc(link.url)}" style="flex:1;min-width:220px"><button class="primary" id="sh-copy">Copy</button><a class="btn" href="${esc(link.url)}" target="_blank" rel="noopener">Open</a></div></div>
          ${local ? '<p class="hint" style="color:var(--warn)">⚠ This link only works on this computer for now. Once MailPilot is online at a public address, set it in Settings → Public web address, and the link will work for your client.</p>' : ''}
          <div class="row"><button id="sh-renew">Make a new link</button><button class="danger" id="sh-off">Turn off link</button><button id="sh-x">Close</button></div><p class="hint">“Make a new link” stops the old one working.</p>`
        : '<div class="row"><button class="primary" id="sh-on">Create private link</button><button id="sh-x">Close</button></div>'}`;
      $('#sh-x', m.el).onclick = m.close;
      $('#sh-copy', m.el)?.addEventListener('click', () => { navigator.clipboard?.writeText(link.url); toast('Link copied'); });
      $('#sh-on', m.el)?.addEventListener('click', guard(async () => draw(await api('/report/link', 'POST', { action: 'create' }))));
      $('#sh-renew', m.el)?.addEventListener('click', guard(async () => { if (confirm('The old link will stop working. Continue?')) draw(await api('/report/link', 'POST', { action: 'renew' })); }));
      $('#sh-off', m.el)?.addEventListener('click', guard(async () => { if (confirm('Turn off the link? Anyone using it will lose access.')) draw(await api('/report/link', 'POST', { action: 'revoke' })); }));
    };
    const m = modal(''); draw(cur.link);
  });
  await load();
};

let navToken = 0; // bumps on every navigation so late/background work can tell the user has moved on
async function route() {
  clearTimers();
  const my = ++navToken;
  const [, name = 'dashboard', ...rest] = location.hash.slice(1).split('/');
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.id === (name === 'campaign' ? 'campaigns' : name === 'automation' ? 'automations' : name)));
  const v = views[name] || views.dashboard;
  main.innerHTML = '<p class="sub">Loading…</p>';
  try { await loadRefs(); if (my !== navToken) return; await v(...rest); } catch (e) { if (my === navToken) main.innerHTML = `<div class="card"><h2>Something went wrong</h2><p>${esc(e.message)}</p></div>`; }
  if (my === navToken) window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);
const go = (h) => { location.hash = h; };

// Dashboard
views.dashboard = async () => {
  const d = await api('/dashboard');
  const steps = [
    [d.accounts > 0, 'Connect a sending account', '#/settings', 'Use your Gmail/Outlook/any SMTP — or create a free “Test sink” to practise without sending anything real.'],
    [d.contacts > 0, 'Add your contacts', '#/contacts', 'Paste emails or import a CSV file.'],
    [d.campaigns > 0, 'Write your first campaign', '#/campaigns', 'HTML or plain text, with a live preview as you type.'],
  ];
  main.innerHTML = `<h1>Welcome to MailPilot</h1><p class="sub">Free bulk email — campaigns, automations and a built-in inbox. Everything runs on your computer.</p>
  <div class="grid" style="margin-bottom:18px">
    <div class="stat"><b>${d.contacts}</b><span>Subscribed contacts</span></div>
    <div class="stat"><b>${d.sent30}</b><span>Emails sent (30 days)</span></div>
    <div class="stat"><b>${pct(d.openRate * d.sent30, d.sent30)}</b><span>Open rate</span></div>
    <div class="stat"><b>${pct(d.clickRate * d.sent30, d.sent30)}</b><span>Click rate</span></div>
    <div class="stat"><b>${d.queued}</b><span>Waiting to send</span></div>
  </div>
  ${steps.every((s) => s[0]) ? '' : `<div class="card"><h2>Get started in 3 steps</h2><ul class="check-list" style="list-style:none;padding:0">${steps.map(([ok, t, href, why]) => `<li>${ok ? '✅' : '⬜'} <a href="${href}"><b>${t}</b></a><div class="hint" style="margin-left:26px">${why}</div></li>`).join('')}</ul></div>`}
  <div class="row"><button class="primary" id="d-new">＋ New campaign</button><button id="d-quick">✉ Send one quick email</button></div>`;
  $('#d-new').onclick = () => go('#/campaign/new');
  $('#d-quick').onclick = () => composeModal();
};

// Campaigns list
views.campaigns = async (quiet) => {
  const my = navToken, y = window.scrollY;
  const rows = await api('/campaigns');
  if (my !== navToken || location.hash !== '#/campaigns') return; // user already went elsewhere
  main.innerHTML = `<div class="row between"><div><h1>Campaigns</h1><p class="sub">Bulk emails you send to a list of contacts.</p></div><button class="primary" id="c-new">＋ New campaign</button></div>
  ${rows.length ? `<table><tr><th>Name</th><th>Status</th><th>Sent</th><th>Opens</th><th>Clicks</th><th>When</th><th>Actions</th></tr>${rows.map((c) => `<tr class="click" data-id="${c.id}" data-st="${c.status}"><td><b>${esc(c.name)}</b>${c.approval && c.approval !== 'none' ? ` <span class="badge appr-${c.approval}">${{ pending: '⏳ awaiting approval', approved: '✅ approved', changes: '✎ changes requested', stale: '⚠ edited since approval' }[c.approval]}${c.approval_new ? ' · NEW' : ''}</span>` : ''}<div class="hint">${esc(c.subject)}</div></td><td><span class="badge ${c.status}">${c.status}</span></td><td>${c.stats.sent}/${c.stats.total || '–'}</td><td>${pct(c.stats.opens, c.stats.sent)}</td><td>${pct(c.stats.clicks, c.stats.sent)}</td><td>${dt(c.sent_at || c.scheduled_at || c.created_at)}</td><td style="white-space:nowrap"><button class="small" data-a="analyze" title="Analyze">📊</button> <button class="small" data-a="edit" title="Edit">✏️</button> <button class="small" data-a="dup" title="Duplicate">⧉</button> <button class="small danger" data-a="del" title="Delete">🗑</button></td></tr>`).join('')}</table>` : '<div class="card empty">No campaigns yet. Create your first one!</div>'}`;
  $('#c-new').onclick = () => go('#/campaign/new');
  $$('tr.click').forEach((tr) => tr.onclick = () => go(['draft', 'scheduled'].includes(tr.dataset.st) ? `#/campaign/edit/${tr.dataset.id}` : `#/campaign/${tr.dataset.id}`));
  $$('[data-a]').forEach((b) => b.onclick = guard(async (e) => {
    e.stopPropagation();
    const id = +b.closest('tr').dataset.id, row = rows.find((r) => r.id === id), act = b.dataset.a;
    if (act === 'analyze') go(`#/campaign/${id}/analysis`);
    else if (act === 'edit') { if (['draft', 'scheduled'].includes(row.status)) go('#/campaign/edit/' + id); else lockedEditModal(await api('/campaigns/' + id)); }
    else if (act === 'dup') await dupCampaign(id);
    else if (act === 'del') await delCampaign(id, row.name);
  }));
  if (quiet === true) window.scrollTo(0, y);
  else if (rows.some((r) => r.status === 'sending')) every(() => views.campaigns(true).catch(() => {}), 5000);
};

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
  let c = id ? await api('/campaigns/' + id) : { name: '', account_id: cache.accounts[0]?.id || '', subject: '', subject_b: '', preheader: '', mode: 'html', html: '', text: '', audience: { lists: [] }, track_opens: 1, track_clicks: 1 };
  c.audience ||= { lists: [] }; c.audience.lists ||= [];
  let step = 1, cid = id, editor = null;
  const save = async () => {
    if (!c.name.trim()) c.name = c.subject || 'Untitled campaign';
    if (cid) await api('/campaigns/' + cid, 'PUT', c); else cid = (await api('/campaigns', 'POST', c)).id;
  };
  const render = () => {
    main.innerHTML = `<div class="row between"><div><h1>${cid ? 'Edit campaign' : 'New campaign'}</h1></div><div class="row">${cid ? '<button id="cs-dup">⧉ Duplicate</button><button class="danger" id="cs-del">🗑 Delete</button>' : ''}<button id="cs-save">Save draft</button></div></div>
    <div class="steps">${['1 · Who & from', '2 · Write & preview', '3 · Review & send'].map((t, i) => `<button data-s="${i + 1}" class="${step === i + 1 ? 'on' : ''}">${t}</button>`).join('')}</div><div id="step"></div>`;
    $('#cs-save').onclick = guard(async () => { await save(); toast('Draft saved'); });
    $('#cs-dup')?.addEventListener('click', guard(async () => { await save(); await dupCampaign(cid); }));
    $('#cs-del')?.addEventListener('click', guard(() => delCampaign(cid, c.name || 'this campaign', () => go('#/campaigns'))));
    $$('.steps button').forEach((b) => b.onclick = guard(async () => { if (b.dataset.s != step) { await save().catch(() => {}); step = +b.dataset.s; render(); } }));
    [stepSetup, stepWrite, stepSend][step - 1]($('#step'));
  };
  function stepSetup(el) {
    el.innerHTML = `<div class="card"><div class="two"><div class="field"><label>Campaign name <span class="hint">(only you see this)</span></label><input id="f-name" value="${esc(c.name)}" placeholder="e.g. November newsletter"></div>
      <div class="field"><label>Send from</label><select id="f-acc">${cache.accounts.length ? cache.accounts.map((a) => `<option value="${a.id}" ${a.id == c.account_id ? 'selected' : ''}>${esc(a.name)} — ${esc(a.from_email || 'test sink')}</option>`).join('') : '<option value="">No accounts yet</option>'}</select>
      ${cache.accounts.length ? '' : '<div class="hint"><a href="#/settings">Add a sending account in Settings first.</a></div>'}</div></div></div>
    <div class="card"><h2>Who should receive it?</h2>
      ${cache.lists.length ? `<div class="chips" id="f-lists">${cache.lists.map((l) => `<span class="chip ${c.audience.lists.includes(l.id) ? 'on' : ''}" data-id="${l.id}">${esc(l.name)} (${l.subscribed})</span>`).join('')}</div>` : '<p>You have no lists yet. <a href="#/contacts">Import contacts</a> first.</p>'}
      ${cache.segments.length ? `<div class="hint" style="margin-top:12px">Or smart segments (people matching rules, e.g. “opened recently”):</div><div class="chips" id="f-segs">${cache.segments.map((g) => `<span class="chip ${(c.audience.segments || []).includes(g.id) ? 'on' : ''}" data-id="${g.id}">${esc(g.name)} (${g.count})</span>`).join('')}</div>` : ''}
      ${cache.lists.length || cache.segments.length ? `<details style="margin-top:12px" ${(c.audience.excludeLists || []).length || (c.audience.excludeSegments || []).length ? 'open' : ''}><summary class="hint">Exclude people…</summary><div class="chips" id="f-ex" style="margin-top:6px">${cache.lists.map((l) => `<span class="chip ${(c.audience.excludeLists || []).includes(l.id) ? 'on' : ''}" data-k="excludeLists" data-id="${l.id}">not in ${esc(l.name)}</span>`).join('')}${cache.segments.map((g) => `<span class="chip ${(c.audience.excludeSegments || []).includes(g.id) ? 'on' : ''}" data-k="excludeSegments" data-id="${g.id}">not ${esc(g.name)}</span>`).join('')}</div></details>` : ''}
      <label style="margin-top:14px"><input type="checkbox" id="f-all" ${c.audience.all ? 'checked' : ''}> Or send to <b>all</b> subscribed contacts</label>
      <div class="field" style="margin-top:12px"><label>Only contacts with these tags <span class="hint">(optional, comma-separated)</span></label><input id="f-tags" value="${esc((c.audience.tags || []).join(', '))}"></div>
      <div id="f-count" class="hint"></div></div>
    <button class="primary" id="next">Next: write the email →</button>`;
    const count = debounce(guard(async () => { const r = await api('/audience/count', 'POST', c.audience); $('#f-count', el).innerHTML = `<b>${r.count}</b> subscribed contact(s) will receive this. Unsubscribed and bounced contacts are always skipped.`; }), 200);
    count();
    $('#f-name', el).oninput = (e) => c.name = e.target.value;
    $('#f-acc', el).onchange = (e) => c.account_id = +e.target.value;
    $('#f-lists', el)?.addEventListener('click', (e) => { const id = +e.target.dataset.id; if (!id) return; const s = new Set(c.audience.lists); s.has(id) ? s.delete(id) : s.add(id); c.audience.lists = [...s]; e.target.classList.toggle('on'); count(); });
    const toggleIn = (key) => (e) => { const id = +e.target.dataset.id; if (!id) return; const k = e.target.dataset.k || key; const s = new Set(c.audience[k] || []); s.has(id) ? s.delete(id) : s.add(id); c.audience[k] = [...s]; e.target.classList.toggle('on'); count(); };
    $('#f-segs', el)?.addEventListener('click', toggleIn('segments'));
    $('#f-ex', el)?.addEventListener('click', toggleIn());
    $('#f-all', el).onchange = (e) => { c.audience.all = e.target.checked; count(); };
    $('#f-tags', el).oninput = (e) => { c.audience.tags = e.target.value.split(',').map((t) => t.trim()).filter(Boolean); count(); };
    $('#next', el).onclick = guard(async () => { if (!c.account_id) throw new Error('Choose a sending account.'); await save(); step = 2; render(); });
  }
  function stepWrite(el) {
    el.innerHTML = `<div class="row" style="margin-bottom:12px"><button id="tpl">🧩 Start from a template</button><button id="stpl">💾 Save as template</button></div><div id="ed"></div>
    <div class="row" style="margin-top:16px"><button id="back">← Back</button><button class="primary" id="next">Next: review & send →</button></div>`;
    editor = createEditor($('#ed', el), c, { ab: true, getAccountId: () => c.account_id });
    $('#tpl', el).onclick = templatePicker(c, editor);
    $('#stpl', el).onclick = guard(async () => { const name = prompt('Template name?', c.name || c.subject); if (name) { await api('/templates', 'POST', { name, mode: c.mode, subject: c.subject, html: c.html, text: c.text }); toast('Saved to Templates'); } });
    $('#back', el).onclick = () => { step = 1; render(); };
    $('#next', el).onclick = guard(async () => { await save(); step = 3; render(); });
  }
  async function stepSend(el) {
    const prev = await api('/preview', 'POST', { mode: c.mode, subject: c.subject, subject_b: c.subject_b, preheader: c.preheader, html: c.html, text: c.text, account_id: c.account_id });
    const cnt = (await api('/audience/count', 'POST', c.audience)).count;
    const acc = cache.accounts.find((a) => a.id == c.account_id);
    const ap0 = cid ? await api(`/campaigns/${cid}/approval`) : null;
    const needAppr = !!ap0?.required && ap0.state !== 'approved';
    const blocking = prev.warnings.some((w) => w.level === 'error') || !cnt || !acc || needAppr;
    el.innerHTML = `<div class="card" id="appr"></div><div class="two"><div class="card"><h2>Checklist</h2><ul class="check-list" style="list-style:none;padding:0">
        <li>${acc ? '✅' : '✖'} Sending from <b>${esc(acc?.name || 'nobody')}</b></li>
        <li>${cnt ? '✅' : '✖'} <b>${cnt}</b> recipient(s)</li>
        <li>✅ Format: <b>${c.mode === 'text' ? 'Plain text' : 'HTML'}</b>${c.subject_b ? ' · A/B subject test on' : ''}</li>
        ${prev.warnings.map((w) => `<li>${w.level === 'ok' ? '✅' : w.level === 'error' ? '✖' : '⚠️'} ${esc(w.msg)}</li>`).join('')}
        <li>✅ Unsubscribe link ${/unsubscribe_url/.test(c.html + c.text) ? 'included' : 'added automatically'}</li>
        <li>${{ good: '✅', review: '⚠️', poor: '❌' }[prev.spam.label]} Spam risk: <b>${{ good: 'Low', review: 'Medium', poor: 'High' }[prev.spam.label]}</b> (${prev.spam.score} points)${prev.spam.rules.map((r) => `<div class="hint" style="margin-left:22px">+${r.points} ${esc(r.why)} ${esc(r.fix)}</div>`).join('')}</li></ul>
        <div class="row" style="margin:6px 0 10px"><button class="small" id="lk">🔎 Check my links against blocklists</button></div><div id="lk-res" class="hint"></div>
        <label><input type="checkbox" id="t-o" ${c.track_opens ? 'checked' : ''}> Track opens</label>
        <label><input type="checkbox" id="t-c" ${c.track_clicks ? 'checked' : ''}> Track link clicks</label>
        <div class="hint">Tracking only works for recipients if your <a href="#/settings">public address</a> is reachable from the internet.</div></div>
      <div class="card"><h2>Send a test first</h2><div class="field"><input id="test-to" placeholder="you@example.com" value="${esc(store.get('testTo', ''))}"><div class="hint">Separate several addresses with commas.</div></div><button id="test">Send test email</button>
        <hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><h2>Smart sending</h2>
        ${c.subject_b ? `<label><input type="checkbox" id="ab-auto" ${c.ab_auto ? 'checked' : ''}> <b>Auto-pick the winning subject.</b> Send A and B to a small test group, then send the better one to everyone else.</label>
        <div class="row" id="ab-opts" style="margin:6px 0 10px 24px;${c.ab_auto ? '' : 'display:none'}">Test group <select id="ab-pct" style="width:auto">${[10, 20, 30, 50].map((v) => `<option ${v == (c.ab_pct || 20) ? 'selected' : ''} value="${v}">${v}%</option>`).join('')}</select> · decide after <select id="ab-hrs" style="width:auto">${[1, 2, 4, 8, 24].map((v) => `<option ${v == (c.ab_hours || 4) ? 'selected' : ''} value="${v}">${v} hour${v > 1 ? 's' : ''}</option>`).join('')}</select><span class="hint">Needs open tracking to be reachable; if no data, subject A wins.</span></div>` : '<div class="hint">Tip: add a “Subject B” in the editor to unlock automatic A/B testing.</div>'}
        <label style="margin-top:8px"><input type="checkbox" id="opt" ${c.send_optimized ? 'checked' : ''}> <b>Send at each person's best time.</b> Emails go out at the hour each person usually opens, within the next 24 hours.</label>
        <div class="hint" id="opt-info" style="margin-left:24px"></div>
        <hr style="border:0;border-top:1px solid var(--line);margin:18px 0"><h2>When?</h2>
        <label><input type="radio" name="when" value="now" checked> Send now</label><label><input type="radio" name="when" value="later"> Schedule for later</label>
        <input type="datetime-local" id="when-at" style="margin:6px 0 14px" disabled>
        <div class="row"><button id="back">← Back</button><button class="primary" id="go" ${blocking ? 'disabled' : ''}>${needAppr ? 'Waiting for client approval' : `Send to ${cnt} ${cnt === 1 ? 'person' : 'people'}`}</button></div>
        <div class="hint">Pace: ${acc ? `${acc.per_minute}/minute${acc.effective_cap ? `, max ${acc.effective_cap}/day today${acc.warmup ? ' (warm-up)' : ''}` : ''}` : ''}${acc?.effective_cap && cnt > acc.effective_cap ? `. <b>This will take several days</b> — it continues automatically while MailPilot is open.` : ''} (change in Settings). Keep MailPilot open until the campaign finishes.</div></div></div>`;
    const drawApproval = (info) => {
      const box = $('#appr', el);
      const st = info.state, last = info.rounds[0], who = esc(info.client || 'your client');
      const local = /localhost|127\.0\.0\.1/.test(info.link);
      const chips = { pending: ['wait', `⏳ Waiting for ${who} to review`], approved: ['good', `✅ Approved by ${esc(last?.reviewer)} · ${dt(last?.decided_at)}`], changes: ['warn', `✎ Changes requested by ${esc(last?.reviewer)} · ${dt(last?.decided_at)}`], stale: ['warn', '⚠ Edited after approval — it needs approval again'] };
      const chip = chips[st] || chips.pending;
      const mail = info.link ? `mailto:?subject=${encodeURIComponent('Please review: ' + (c.subject || c.name))}&body=${encodeURIComponent('Hi,\n\nPlease review this email and approve it, or tell me what you would like changed:\n' + info.link + '\n\nNothing is sent until you approve.\n\nThanks')}` : '';
      if (!info.required) {
        box.innerHTML = `<h2>Client approval <span class="badge">optional</span></h2><p>Want ${who} to sign off first? Send them a private link to see this exact email. <b>It cannot be sent until they approve</b>, and if you change anything afterwards they will need to approve again.</p>
          <div class="row"><button class="primary" id="ap-req">Send for ${who}’s approval</button></div>`;
      } else {
        box.innerHTML = `<h2>Client approval</h2><div class="ap-chip ${chip[0]}">${chip[1]}</div>
          ${last?.comment ? `<blockquote class="ap-q">“${esc(last.comment)}”</blockquote>` : ''}
          ${st === 'changes' ? '<p class="hint">Make the changes in step 2, then send it for approval again.</p>' : ''}
          ${st === 'stale' ? '<p class="hint">Send it for approval again, or put your change back to restore the approval.</p>' : ''}
          ${st === 'approved' ? '<p class="hint">If you edit the email, the subject, the audience or the sender after this, the approval is withdrawn and they will need to approve again.</p>' : ''}
          <div class="field"><label>Private review link <span class="hint">(send this to ${who})</span></label><div class="row"><input id="ap-url" readonly value="${esc(info.link)}" style="flex:1;min-width:220px"><button class="primary" id="ap-copy">Copy</button><a class="btn" href="${esc(info.link)}" target="_blank" rel="noopener">Open as client</a><a class="btn" href="${esc(mail)}">✉ Email it</a></div></div>
          ${local ? '<p class="hint" style="color:var(--warn)">⚠ This link only works on this computer for now. Once MailPilot is online at a public address (Settings → Public web address), your client can open it.</p>' : ''}
          <div class="row">${['changes', 'stale'].includes(st) ? '<button class="primary" id="ap-req">Send for approval again</button>' : ''}${st !== 'approved' ? '<button id="ap-manual">Mark as approved (outside MailPilot)</button>' : ''}<button id="ap-renew">New link</button><button class="danger" id="ap-off">Stop requiring approval</button></div>
          ${info.rounds.length > 1 ? `<details style="margin-top:12px"><summary class="hint">History (${info.rounds.length} rounds)</summary><ul class="ap-hist">${info.rounds.map((r) => `<li><b>Round ${r.round}</b> · ${r.status === 'approved' ? '✅ approved' : r.status === 'changes' ? '✎ changes requested' : '⏳ waiting'}${r.decided_at ? ` by ${esc(r.reviewer)} · ${dt(r.decided_at)}` : ` · sent ${dt(r.requested_at)}`}${r.comment ? `<div class="hint">${esc(r.comment)}</div>` : ''}</li>`).join('')}</ul></details>` : ''}`;
      }
      const again = () => stepSend(el);
      $('#ap-req', box)?.addEventListener('click', guard(async () => { await save(); await api(`/campaigns/${cid}/approval`, 'POST', { action: 'request' }); toast('Ready — copy the link and send it to your client'); again(); }));
      $('#ap-copy', box)?.addEventListener('click', () => { navigator.clipboard?.writeText(info.link); toast('Link copied'); });
      $('#ap-manual', box)?.addEventListener('click', guard(async () => { const n = prompt('Optional note for your records, e.g. “Approved by phone on 12 Nov”:', ''); if (n === null) return; await save(); await api(`/campaigns/${cid}/approval`, 'POST', { action: 'manual', note: n }); again(); }));
      $('#ap-renew', box)?.addEventListener('click', guard(async () => { if (confirm('The old link will stop working. Make a new one?')) { await api(`/campaigns/${cid}/approval`, 'POST', { action: 'renew' }); again(); } }));
      $('#ap-off', box)?.addEventListener('click', guard(async () => { if (confirm('Stop requiring approval? The client link will stop working and you will be able to send without it.')) { await api(`/campaigns/${cid}/approval`, 'POST', { action: 'off' }); again(); } }));
      if (info.rounds.some((r) => r.by_client && !r.seen)) api(`/campaigns/${cid}/approval/seen`, 'POST').then(() => loadClients()).catch(() => {});
    };
    if (ap0) drawApproval(ap0); else $('#appr', el).innerHTML = '<h2>Client approval</h2><p class="hint">Save the campaign first (press <b>Next</b> on the previous step).</p>';
    $('#lk', el).onclick = guard(async () => {
      await save(); $('#lk-res', el).textContent = 'Checking…';
      const r = await api(`/campaigns/${cid}/check-links`, 'POST');
      $('#lk-res', el).innerHTML = r.results.length ? r.results.map((x) => { const bad = x.results.filter((y) => y.status === 'listed'); return `${bad.length ? '❌' : '✅'} <b>${esc(x.value)}</b> ${bad.length ? 'is listed on ' + bad.map((y) => esc(y.list)).join(', ') + ' — remove or replace this link' : 'is not listed'}`; }).join('<br>') : 'No external links to check.';
    });
    $('#ab-auto', el)?.addEventListener('change', (e) => { c.ab_auto = +e.target.checked; $('#ab-opts', el).style.display = e.target.checked ? '' : 'none'; });
    $('#ab-pct', el)?.addEventListener('change', (e) => c.ab_pct = +e.target.value);
    $('#ab-hrs', el)?.addEventListener('change', (e) => c.ab_hours = +e.target.value);
    $('#opt', el).onchange = guard(async (e) => {
      c.send_optimized = +e.target.checked;
      if (e.target.checked) { const i = await api('/audience/besttimes', 'POST', c.audience); $('#opt-info', el).textContent = `${i.withHistory} of ${i.total} contacts have enough open history${i.fallbackHour !== null ? `; others get your list's busiest hour (${i.fallbackHour}:00)` : '; the rest are sent immediately'}. Opens are measured in this computer's time zone. Apple Mail's privacy feature can blur this data a little.`; } else $('#opt-info', el).textContent = '';
    });
    if (c.send_optimized) $('#opt', el).onchange({ target: $('#opt', el) });
    $('#t-o', el).onchange = (e) => c.track_opens = +e.target.checked;
    $('#t-c', el).onchange = (e) => c.track_clicks = +e.target.checked;
    $$('[name=when]', el).forEach((r) => r.onchange = () => { $('#when-at', el).disabled = r.value !== 'later' || !r.checked; });
    $('#back', el).onclick = () => { step = 2; render(); };
    $('#test', el).onclick = guard(async () => { store.set('testTo', $('#test-to', el).value); await save(); const r = await api('/send-test', 'POST', { account_id: c.account_id, to: $('#test-to', el).value, mode: c.mode, subject: c.subject, subject_b: c.subject_b, preheader: c.preheader, html: c.html, text: c.text }); toast(`Test sent to ${r.sent} address(es)`); });
    $('#go', el).onclick = guard(async () => {
      await save();
      const later = $('[name=when]:checked', el).value === 'later';
      const at = later ? new Date($('#when-at', el).value).getTime() : null;
      if (later && !(at > Date.now())) throw new Error('Pick a date and time in the future.');
      if (!confirm(later ? `Schedule this email to ${cnt} people for ${dt(at)}?` : `Send this email to ${cnt} people now? This can't be undone.`)) return;
      await api(`/campaigns/${cid}/send`, 'POST', { scheduled_at: at });
      toast(later ? 'Scheduled' : 'Sending started'); go('#/campaign/' + cid);
    });
  }
  render();
};

// ---- per-campaign actions shared by the list, the report and the editor
async function dupCampaign(id) {
  const r = await api(`/campaigns/${id}/duplicate`, 'POST');
  toast('Copy created — it is a draft you can edit'); go('#/campaign/edit/' + r.id);
}
async function delCampaign(id, name, after) {
  if (!confirm(`Delete “${name}” and its report? This cannot be undone.`)) return;
  await api('/campaigns/' + id, 'DELETE'); toast('Campaign deleted'); after ? after() : route();
}
function lockedEditModal(c) {
  const m = modal(`<h2>${esc(c.name)}</h2><p>This campaign has already been ${['sending', 'paused'].includes(c.status) ? 'started' : 'sent'}, so its content is locked — changing it afterwards would make the report misleading.</p>
    <div class="field"><label>Rename it</label><div class="row"><input id="rn" value="${esc(c.name)}" style="flex:1"><button class="primary" id="rn-go">Save name</button></div></div>
    <p class="hint">Want to change the email? Make an editable copy and send that instead.</p>
    <div class="row"><button id="ed-copy">⧉ Make an editable copy</button><button id="ed-x">Close</button></div>`);
  $('#ed-x', m.el).onclick = m.close;
  $('#rn-go', m.el).onclick = guard(async () => { await api(`/campaigns/${c.id}/rename`, 'POST', { name: $('#rn', m.el).value }); m.close(); toast('Renamed'); route(); });
  $('#ed-copy', m.el).onclick = guard(async () => { m.close(); await dupCampaign(c.id); });
}

function campaignHeader(c, tab) {
  const live = ['sending', 'paused', 'scheduled'].includes(c.status);
  return `<div class="row between"><div><h1>${esc(c.name)}</h1><p class="sub">${esc(c.subject)} · <span class="badge ${c.status}">${c.status}</span> ${c.scheduled_at && c.status === 'scheduled' ? 'for ' + dt(c.scheduled_at) : ''}</p></div>
    <div class="row">${c.status === 'sending' ? '<button id="r-pause">⏸ Pause</button>' : ''}${c.status === 'paused' ? '<button class="primary" id="r-resume">▶ Resume</button>' : ''}${live ? '<button class="danger" id="r-cancel">Cancel</button>' : ''}
      <button id="r-edit">✏️ Edit</button><button id="r-dup">⧉ Duplicate</button>
      <select id="r-more" style="width:auto"><option value="">More actions…</option><option value="template">💾 Copy content to a template</option><option value="export">⬇ Export recipients (CSV)</option><option value="fu:non-openers">📤 Follow up: people who did not open</option><option value="fu:non-clickers">📤 Follow up: people who did not click</option><option value="fu:openers-no-click">📤 Follow up: opened but did not click</option></select>
      <button class="danger" id="r-del">🗑 Delete</button></div></div>
    <div class="steps"><button data-tab="overview" class="${tab === 'overview' ? 'on' : ''}">Overview</button><button data-tab="analysis" class="${tab === 'analysis' ? 'on' : ''}">📊 Analysis</button></div>`;
}
function bindCampaignActions(c) {
  const id = c.id;
  const post = (path) => guard(async () => { await api(`/campaigns/${id}/${path}`, 'POST'); route(); });
  $('#r-pause')?.addEventListener('click', post('pause'));
  $('#r-resume')?.addEventListener('click', post('resume'));
  $('#r-cancel')?.addEventListener('click', guard(async () => { if (confirm('Cancel? Emails not yet sent will be skipped.')) { await api(`/campaigns/${id}/cancel`, 'POST'); route(); } }));
  $('#r-edit').onclick = () => (['draft', 'scheduled'].includes(c.status) ? go('#/campaign/edit/' + id) : lockedEditModal(c));
  $('#r-dup').onclick = guard(() => dupCampaign(id));
  $('#r-del').onclick = guard(() => delCampaign(id, c.name, () => go('#/campaigns')));
  $$('.steps [data-tab]').forEach((b) => b.onclick = () => go(b.dataset.tab === 'analysis' ? `#/campaign/${id}/analysis` : `#/campaign/${id}`));
  $('#r-more').onchange = guard(async (e) => {
    const v = e.target.value; e.target.value = '';
    if (v === 'export') location.href = `/api/campaigns/${id}/export?ws=${WS}`;
    else if (v === 'template') { const name = prompt('Template name?', c.name); if (name) { await api('/templates', 'POST', { name, mode: c.mode, subject: c.subject, html: c.html, text: c.text }); toast('Saved to Templates'); } }
    else if (v.startsWith('fu:')) { const r = await api(`/campaigns/${id}/follow-up`, 'POST', { kind: v.slice(3) }); toast(`Draft created for ${r.count} people`); go('#/campaign/edit/' + r.id); }
  });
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
    <div class="hint"><span style="color:var(--brand)">■</span> People who opened &nbsp; <span style="color:var(--ok)">■</span> People who clicked &nbsp;(first open / first click per person, per ${bucket})</div>`;
}

async function analysisView(id, quiet) {
  const my = navToken, y = window.scrollY;
  const [c, a] = await Promise.all([api('/campaigns/' + id), api(`/campaigns/${id}/analytics`)]);
  if (my !== navToken || location.hash !== `#/campaign/${id}/analysis`) return null;
  const s = a.stats, r = a.rate;
  const bar = (label, v, base, color) => `<div style="margin:8px 0"><div class="row between"><span>${label}</span><b>${v}${base ? ` <span class="hint">(${fmtPct(base ? v / base : 0)})</span>` : ''}</b></div><div class="progress"><i style="width:${base ? Math.min(100, (v / base) * 100) : 0}%;background:${color}"></i></div></div>`;
  const hourItems = a.hours.map((v, h) => ({ v, label: String(h), tip: `${String(h).padStart(2, '0')}:00 — ${v} first opens` }));
  main.innerHTML = `${campaignHeader(c, 'analysis')}
    <div class="grid" style="margin-bottom:16px">
      <div class="stat"><b>${s.sent}</b><span>Delivered</span></div><div class="stat"><b>${fmtPct(r.open)}</b><span>Open rate (${s.opens})</span></div>
      <div class="stat"><b>${fmtPct(r.click)}</b><span>Click rate (${s.clicks})</span></div><div class="stat"><b>${fmtPct(r.ctor)}</b><span>Click-to-open rate</span></div>
      <div class="stat"><b>${fmtPct(r.unsub)}</b><span>Unsubscribed (${s.unsubs})</span></div><div class="stat"><b>${fmtPct(r.bounce)}</b><span>Bounced (${s.bounced})</span></div></div>
    <div class="card"><h2>What this tells you</h2><ul style="margin:0;padding-left:20px">${a.insights.map((t) => `<li style="margin:4px 0">${esc(t)}</li>`).join('')}</ul>
      ${s.sent && s.opens < s.sent ? `<p style="margin:12px 0 0"><button class="small" id="an-fu">📤 Follow up with the ${s.sent - s.opens} who haven't opened</button></p>` : ''}</div>
    <div class="card"><h2>Funnel</h2>${bar('Delivered', s.sent, s.sent, 'var(--muted)')}${bar('Opened', s.opens, s.sent, 'var(--brand)')}${bar('Clicked', s.clicks, s.sent, 'var(--ok)')}${bar('Unsubscribed', s.unsubs, s.sent, 'var(--err)')}</div>
    ${a.timeline.length ? `<div class="card"><h2>Opens and clicks over time</h2>${timelineSvg(a.timeline, a.bucket)}</div>
    <div class="card"><h2>When people open (time of day)</h2>${barsSvg(hourItems, { label: 'First opens by hour of day', labelEvery: 3 })}<div class="hint">Your computer's time zone.${a.medianMin !== null ? ` Median time to first open: ${a.medianMin < 60 ? Math.max(1, Math.round(a.medianMin)) + ' min' : (a.medianMin / 60).toFixed(1) + ' h'}.` : ''} Apple Mail can pre-load images, which makes some opens look instant.</div></div>` : '<div class="card empty">No opens or clicks recorded yet.</div>'}
    ${a.domains.length ? `<div class="card"><h2>By email provider</h2><table><tr><th>Domain</th><th>Delivered</th><th>Open rate</th><th>Click rate</th><th>Bounced</th></tr>${a.domains.map((d) => `<tr><td>${esc(d.domain)}</td><td>${d.sent}</td><td>${fmtPct(d.sent ? d.opened / d.sent : 0)}</td><td>${fmtPct(d.sent ? d.clicked / d.sent : 0)}</td><td>${d.bounced}</td></tr>`).join('')}</table></div>` : ''}
    <div class="two">${a.links.length ? `<div class="card"><h2>Top links</h2><table><tr><th>Link</th><th>People</th></tr>${a.links.map((l) => `<tr><td style="word-break:break-all">${esc(l.url)}</td><td>${l.unique_clicks}</td></tr>`).join('')}</table></div>` : '<div></div>'}
    ${a.engaged.length ? `<div class="card"><h2>Most engaged</h2><table><tr><th>Email</th><th>Opens</th><th>Clicks</th></tr>${a.engaged.map((e) => `<tr><td>${esc(e.email)}</td><td>${e.opens}</td><td>${e.clicks}</td></tr>`).join('')}</table></div>` : '<div></div>'}</div>
    ${a.problems.length ? `<div class="card"><h2>Delivery problems</h2><table><tr><th>Type</th><th>Reason</th><th>Count</th></tr>${a.problems.map((p) => `<tr><td><span class="badge ${p.status}">${p.status}</span></td><td class="hint">${esc(p.reason)}</td><td>${p.n}</td></tr>`).join('')}</table></div>` : ''}`;
  bindCampaignActions(c);
  $('#an-fu')?.addEventListener('click', guard(async () => { const r = await api(`/campaigns/${id}/follow-up`, 'POST', { kind: 'non-openers' }); toast(`Draft created for ${r.count} people`); go('#/campaign/edit/' + r.id); }));
  if (quiet) window.scrollTo(0, y);
  return c.status;
}

// Campaign report
async function reportView(id, quiet) {
  const my = navToken, y = window.scrollY;
  const c = await api('/campaigns/' + id);
  const { links, messages } = await api(`/campaigns/${id}/report`);
  if (my !== navToken || location.hash !== '#/campaign/' + id) return null; // user moved to another page: do not draw over it
  const s = c.stats, done = s.total - s.queued;
  main.innerHTML = `${campaignHeader(c, 'overview')}
    ${c.ab_auto && c.subject_b ? `<div class="card">🧪 <b>A/B test:</b> ${c.ab_winner ? `Subject <b>${c.ab_winner}</b> won and was sent to everyone else (“${esc(c.ab_winner === 'B' ? c.subject_b : c.subject)}”).` : s.held ? `Testing on a small group. ${s.held} people are waiting for the winner${c.ab_decide_at ? ` — decision at ${dt(c.ab_decide_at)}` : ' (the clock starts once the test group has been sent)'}.` : 'Test finished.'}</div>` : ''}
    ${c.pause_reason && c.pause_reason !== 'override' ? `<div class="card" style="border-color:var(--err)"><b>⚠ ${esc(c.pause_reason)}</b></div>` : ''}
    ${['sending', 'paused'].includes(c.status) ? `<div class="card"><div class="row between"><b>${done} of ${s.total} processed</b><span class="hint">${s.queued} waiting</span></div><div class="progress"><i style="width:${s.total ? (done / s.total) * 100 : 0}%"></i></div></div>` : ''}
    <div class="grid" style="margin-bottom:16px"><div class="stat"><b>${s.sent}</b><span>Delivered to server</span></div><div class="stat"><b>${pct(s.opens, s.sent)}</b><span>Opened (${s.opens})</span></div><div class="stat"><b>${pct(s.clicks, s.sent)}</b><span>Clicked (${s.clicks})</span></div><div class="stat"><b>${s.unsubs}</b><span>Unsubscribed</span></div><div class="stat"><b>${s.failed + s.bounced}</b><span>Failed / bounced${s.complaints ? ` · ${s.complaints} spam complaint(s)` : ''}</span></div></div>
    ${Object.keys(s.variants).length > 1 ? `<div class="card"><h2>A/B subject test</h2><table><tr><th>Subject</th><th>Sent</th><th>Open rate</th></tr>${['A', 'B'].map((v) => `<tr><td><b>${v}</b> · ${esc(v === 'A' ? c.subject : c.subject_b)}</td><td>${s.variants[v]?.sent || 0}</td><td>${pct(s.variants[v]?.opens, s.variants[v]?.sent)}</td></tr>`).join('')}</table></div>` : ''}
    ${links.length ? `<div class="card"><h2>Link clicks</h2><table><tr><th>Link</th><th>Clicks</th><th>Unique</th></tr>${links.map((l) => `<tr><td style="word-break:break-all">${esc(l.url)}</td><td>${l.clicks}</td><td>${l.unique_clicks}</td></tr>`).join('')}</table></div>` : ''}
    <h2>Recipients</h2><table><tr><th>Email</th><th>Status</th><th>Opens</th><th>Clicks</th><th>Note</th></tr>${messages.map((m) => `<tr><td>${esc(m.email)}</td><td><span class="badge ${m.status}">${m.status}</span></td><td>${m.opens}</td><td>${m.clicks}</td><td class="hint">${esc(m.error || '')}</td></tr>`).join('')}</table>`;
  bindCampaignActions(c);
  if (quiet) window.scrollTo(0, y);
  return c.status;
}

// Contacts
views.contacts = async () => {
  const f = { q: '', list: '', status: '', page: 1 };
  const draw = async () => {
    const qs = new URLSearchParams({ ...f, limit: 50 });
    const [{ total, rows }] = [await api('/contacts?' + qs)];
    await loadRefs();
    $('#c-body').innerHTML = rows.length ? `<table><tr><th><input type="checkbox" id="c-all"></th><th>Email</th><th>Name</th><th>Lists</th><th>Tags</th><th>Status</th><th></th></tr>${rows.map((r) => `<tr><td><input type="checkbox" class="sel" value="${r.id}"></td><td>${esc(r.email)}</td><td>${esc(r.first_name + ' ' + r.last_name)}</td><td>${r.list_ids.map((i) => esc(cache.lists.find((l) => l.id === i)?.name || '')).join(', ')}</td><td>${esc(r.tags)}</td><td><span class="badge ${r.status}">${r.status}</span>${r.verify && r.verify !== 'ok' ? ` <span class="badge ${r.verify === 'invalid' ? 'failed' : 'warn'}" title="${esc(r.verify_note)}">${r.verify}</span>` : ''}</td><td><button class="small ghost" data-edit="${r.id}">Edit</button></td></tr>`).join('')}</table>
      <div class="row between" style="margin-top:10px"><span class="hint">${total} contact(s)</span><span class="row"><button class="small" id="pv" ${f.page <= 1 ? 'disabled' : ''}>← Prev</button><span class="hint">Page ${f.page}</span><button class="small" id="nx" ${f.page * 50 >= total ? 'disabled' : ''}>Next →</button></span></div>` : '<div class="card empty">No contacts found.</div>';
    $('#c-all')?.addEventListener('change', (e) => $$('.sel').forEach((c) => c.checked = e.target.checked));
    $('#pv')?.addEventListener('click', () => { f.page--; draw(); }); $('#nx')?.addEventListener('click', () => { f.page++; draw(); });
    $$('[data-edit]').forEach((b) => b.onclick = () => editContact(rows.find((r) => r.id == b.dataset.edit)));
    $('#c-lists').innerHTML = cache.lists.map((l) => `<span class="chip ${f.list == l.id ? 'on' : ''}" data-id="${l.id}">${esc(l.name)} · ${l.subscribed}</span>`).join('') || '<span class="hint">No lists yet — import contacts to create one.</span>';
  };
  main.innerHTML = `<div class="row between"><div><h1>Contacts</h1><p class="sub">People you can email. Unsubscribes are handled automatically.</p></div>
    <div class="row"><button id="c-add">＋ Add contact</button><button class="primary" id="c-imp">⬆ Import</button><a class="btn" id="c-exp" href="/api/contacts/export?ws=${WS}">⬇ Export</a></div></div>
    <div class="card"><div class="row between"><div class="chips" id="c-lists"></div><button class="small" id="c-newlist">＋ New list</button></div></div>
    <div class="card"><div class="row between"><div><b>Smart segments</b> <span class="hint">— groups that update themselves from what people do</span><div class="chips" id="c-segs" style="margin-top:6px">${cache.segments.map((g) => `<span class="chip" data-id="${g.id}">${esc(g.name)} · ${g.count}</span>`).join('') || '<span class="hint">None yet — e.g. “opened in the last 30 days”, “never clicked”.</span>'}</div></div><button class="small" id="c-newseg">＋ New segment</button></div></div>
    <div class="row" style="margin-bottom:12px"><input id="c-q" placeholder="Search email, name or tag…" style="max-width:320px"><select id="c-st" style="width:auto"><option value="">All statuses</option><option>subscribed</option><option>unsubscribed</option><option>bounced</option></select><span class="grow"></span>
      <select id="c-bulk" style="width:auto"><option value="">With selected…</option><option value="addList">Add to list…</option><option value="removeList">Remove from list…</option><option value="unsubscribe">Mark unsubscribed</option><option value="resubscribe">Mark subscribed</option><option value="delete">Delete</option></select></div>
    <div id="c-body"></div>`;
  $('#c-q').oninput = debounce((e) => { f.q = e.target.value; f.page = 1; draw(); }, 250);
  $('#c-st').onchange = (e) => { f.status = e.target.value; f.page = 1; draw(); };
  $('#c-lists').onclick = (e) => { const id = e.target.dataset.id; if (id) { f.list = f.list == id ? '' : id; f.page = 1; draw(); } };
  $('#c-add').onclick = () => editContact(null);
  $('#c-newseg').onclick = () => segmentModal(null);
  $('#c-segs').onclick = (e) => { const id = +e.target.dataset.id; if (id) segmentModal(cache.segments.find((g) => g.id === id)); };
  $('#c-imp').onclick = importModal;
  $('#c-exp').onclick = (e) => { e.preventDefault(); location.href = '/api/contacts/export?' + new URLSearchParams({ q: f.q, list: f.list, status: f.status, ws: WS }); };
  $('#c-newlist').onclick = guard(async () => { const name = prompt('List name?'); if (name) { await api('/lists', 'POST', { name }); draw(); } });
  $('#c-bulk').onchange = guard(async (e) => {
    const action = e.target.value; e.target.value = ''; if (!action) return;
    const ids = $$('.sel:checked').map((c) => +c.value); if (!ids.length) return toast('Tick some contacts first', true);
    let listId;
    if (action === 'addList' || action === 'removeList') {
      listId = +(prompt('Type the list number:\n' + cache.lists.map((l) => `${l.id} = ${l.name}`).join('\n')) || 0); if (!listId) return;
    }
    if (action === 'delete' && !confirm(`Delete ${ids.length} contact(s)? This cannot be undone.`)) return;
    await api('/contacts/bulk', 'POST', { ids, action, listId }); toast('Done'); draw();
  });
  draw();
};


const RULES = {
  opened_last_n: ['Opened at least one of my last N campaigns', 'n'], not_opened_last_n: ['Opened none of my last N campaigns', 'n'],
  opened_days: ['Opened any email in the last N days', 'days'], not_opened_days: ['Has NOT opened any email in the last N days', 'days'],
  clicked_days: ['Clicked a link in the last N days', 'days'], not_clicked_days: ['Has NOT clicked in the last N days', 'days'],
  clicked_url: ['Clicked a link containing…', 'text'], opened_campaign: ['Opened campaign…', 'campaign'], not_opened_campaign: ['Received but did NOT open campaign…', 'campaign'],
  clicked_campaign: ['Clicked in campaign…', 'campaign'], not_clicked_campaign: ['Received but did NOT click campaign…', 'campaign'], received_campaign: ['Received campaign…', 'campaign'],
  tag: ['Has tag…', 'text'], no_tag: ['Does not have tag…', 'text'], in_list: ['Is in list…', 'list'], not_in_list: ['Is NOT in list…', 'list'],
  field: ['A field…', 'field'], added_days: ['Was added in the last N days', 'days'], never_emailed: ['Has never been emailed', 'none'],
};
async function segmentModal(seg) {
  const campaigns = (await api('/campaigns')).filter((c) => c.stats.sent > 0);
  const g = seg ? { ...seg, rules: seg.rules.map((r) => ({ ...r })) } : { name: '', match: 'all', rules: [{ type: 'opened_days', days: 30 }] };
  const m = modal('', { wide: false });
  const ruleRow = (r, i) => {
    const kind = RULES[r.type][1];
    const input = { n: `<input type="number" min="1" max="50" data-k="n" value="${r.n ?? 3}" style="width:80px">`, days: `<input type="number" min="1" data-k="days" value="${r.days ?? 30}" style="width:90px"> days`, text: `<input data-k="value" value="${esc(r.value)}" placeholder="text">`,
      campaign: `<select data-k="id">${campaigns.map((c) => `<option value="${c.id}" ${c.id == r.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('') || '<option value="">(no sent campaigns yet)</option>'}</select>`,
      list: `<select data-k="id">${cache.lists.map((l) => `<option value="${l.id}" ${l.id == r.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>`,
      field: `<input data-k="key" value="${esc(r.key)}" placeholder="field e.g. plan" style="width:130px"> <select data-k="op">${[['equals', 'equals'], ['not_equals', 'does not equal'], ['contains', 'contains'], ['not_empty', 'is filled in']].map(([v, l]) => `<option value="${v}" ${v === (r.op || 'equals') ? 'selected' : ''}>${l}</option>`).join('')}</select> <input data-k="value" value="${esc(r.value)}" placeholder="value" style="width:130px">`, none: '' }[kind];
    return `<div class="row" data-i="${i}" style="margin-bottom:8px"><select data-k="type" style="max-width:300px">${Object.entries(RULES).map(([k, v]) => `<option value="${k}" ${k === r.type ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>${input}<button class="small ghost danger" data-x="${i}">✕</button></div>`;
  };
  const draw = () => {
    m.el.innerHTML = `<h2>${seg ? 'Edit' : 'New'} segment</h2><div class="field"><label>Name</label><input id="sg-name" value="${esc(g.name)}" placeholder="e.g. Engaged this month"></div>
      <div class="field"><label>Include a contact when</label><select id="sg-match" style="width:auto"><option value="all" ${g.match === 'all' ? 'selected' : ''}>ALL of these are true</option><option value="any" ${g.match === 'any' ? 'selected' : ''}>ANY of these is true</option></select></div>
      <div id="sg-rules">${g.rules.map(ruleRow).join('')}</div><button class="small" id="sg-add">＋ Add rule</button>
      <div class="card" style="margin-top:14px" id="sg-count">…</div>
      <div class="row"><button class="primary" id="sg-save">Save segment</button>${seg ? '<button class="danger" id="sg-del">Delete</button>' : ''}<button id="sg-x">Cancel</button></div>`;
    $('#sg-x', m.el).onclick = m.close;
    $('#sg-name', m.el).oninput = (e) => g.name = e.target.value;
    $('#sg-match', m.el).onchange = (e) => { g.match = e.target.value; count(); };
    $('#sg-add', m.el).onclick = () => { g.rules.push({ type: 'opened_days', days: 30 }); draw(); };
    $('#sg-rules', m.el).onchange = (e) => {
      const row = e.target.closest('[data-i]'); const r = g.rules[+row.dataset.i]; const k = e.target.dataset.k; if (!k) return;
      if (k === 'type') { g.rules[+row.dataset.i] = { type: e.target.value, ...(RULES[e.target.value][1] === 'campaign' ? { id: campaigns[0]?.id } : RULES[e.target.value][1] === 'list' ? { id: cache.lists[0]?.id } : {}) }; draw(); return; }
      r[k] = e.target.type === 'number' || k === 'id' ? Number(e.target.value) : e.target.value; count();
    };
    $('#sg-rules', m.el).oninput = debounce((e) => { const row = e.target.closest('[data-i]'); const k = e.target.dataset.k; if (row && k && k !== 'type') { g.rules[+row.dataset.i][k] = e.target.type === 'number' ? Number(e.target.value) : e.target.value; count(); } }, 300);
    $('#sg-rules', m.el).onclick = (e) => { const i = e.target.dataset.x; if (i !== undefined) { g.rules.splice(+i, 1); draw(); } };
    $('#sg-save', m.el).onclick = guard(async () => { const body = { name: g.name, match: g.match, rules: g.rules }; if (seg) await api('/segments/' + seg.id, 'PUT', body); else await api('/segments', 'POST', body); m.close(); route(); });
    $('#sg-del', m.el)?.addEventListener('click', guard(async () => { if (confirm('Delete this segment?')) { await api('/segments/' + seg.id, 'DELETE'); m.close(); route(); } }));
    count();
  };
  const count = debounce(async () => { try { const r = await api('/segments/preview', 'POST', { match: g.match, rules: g.rules }); const el = $('#sg-count', m.el); if (el) el.innerHTML = `<b>${r.count}</b> subscribed contact(s) match right now${r.sample.length ? `<div class="hint">e.g. ${r.sample.map(esc).join(', ')}</div>` : ''}`; } catch (e) { const el = $('#sg-count', m.el); if (el) el.textContent = e.message; } }, 150);
  draw();
}

function editContact(c) {
  const m = modal(`<h2>${c ? 'Edit contact' : 'Add contact'}</h2><div class="two"><div class="field"><label>First name</label><input id="k-fn" value="${esc(c?.first_name)}"></div><div class="field"><label>Last name</label><input id="k-ln" value="${esc(c?.last_name)}"></div></div>
    <div class="field"><label>Email</label><input id="k-em" value="${esc(c?.email)}" ${c ? 'disabled' : ''}></div><div class="field"><label>Tags <span class="hint">(comma-separated)</span></label><input id="k-tg" value="${esc(c?.tags)}"></div>
    <div class="field"><label>Extra fields <span class="hint">(one per line as <code>company=Acme</code> — use as {{company}})</span></label><textarea id="k-fl" rows="3">${esc(Object.entries(c?.fields || {}).map(([k, v]) => `${k}=${v}`).join('\n'))}</textarea></div>
    <div class="field"><label>Lists</label><div class="chips" id="k-ls">${cache.lists.map((l) => `<span class="chip ${c?.list_ids?.includes(l.id) ? 'on' : ''}" data-id="${l.id}">${esc(l.name)}</span>`).join('') || '<span class="hint">No lists</span>'}</div></div>
    ${c ? `<div class="field"><label>Status</label><select id="k-st">${['subscribed', 'unsubscribed', 'bounced'].map((s) => `<option ${c.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>` : ''}
    <div class="row"><button class="primary" id="k-save">Save</button>${c ? '<button class="danger" id="k-del">Delete</button>' : ''}<button id="k-x">Cancel</button></div>`);
  $('#k-ls', m.el).onclick = (e) => e.target.dataset.id && e.target.classList.toggle('on');
  $('#k-x', m.el).onclick = m.close;
  $('#k-save', m.el).onclick = guard(async () => {
    const fields = Object.fromEntries($('#k-fl', m.el).value.split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)).filter(([k, v]) => k?.trim() && v !== undefined).map(([k, v]) => [k.trim().toLowerCase().replace(/\s+/g, '_'), v.trim()]));
    const body = { first_name: $('#k-fn', m.el).value, last_name: $('#k-ln', m.el).value, email: $('#k-em', m.el).value, tags: $('#k-tg', m.el).value, fields, list_ids: $$('#k-ls .on', m.el).map((e) => +e.dataset.id) };
    if (c) { body.status = $('#k-st', m.el).value; await api('/contacts/' + c.id, 'PUT', body); } else await api('/contacts', 'POST', body);
    m.close(); route();
  });
  if (c) $('#k-del', m.el).onclick = guard(async () => { if (confirm('Delete this contact?')) { await api('/contacts/bulk', 'POST', { ids: [c.id], action: 'delete' }); m.close(); route(); } });
}

function importModal() {
  const m = modal(`<h2>Import contacts</h2><p class="sub">Paste emails (one per line) or a CSV with columns like <code>email, first_name, last_name, company</code> — extra columns become {{merge fields}}.</p>
    <div class="field"><textarea id="i-csv" rows="8" placeholder="jane@example.com&#10;or&#10;email,first_name,company&#10;jane@example.com,Jane,Acme"></textarea></div>
    <div class="field"><input type="file" id="i-file" accept=".csv,.txt,text/csv,text/plain"></div>
    <div class="two"><div class="field"><label>Add to list</label><select id="i-list"><option value="">— new list —</option>${cache.lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
    <div class="field"><label>New list name</label><input id="i-new" value="Imported ${new Date().toLocaleDateString()}"></div></div>
    <div class="field"><label>Tags for these contacts <span class="hint">(optional)</span></label><input id="i-tags"></div>
    <p class="hint">Only import people who agreed to hear from you. Contacts who previously unsubscribed are never re-subscribed.</p>
    <div class="row"><button class="primary" id="i-go">Import</button><button id="i-x">Cancel</button></div><div id="i-res"></div>`);
  $('#i-x', m.el).onclick = m.close;
  $('#i-file', m.el).onchange = async (e) => { const f = e.target.files[0]; if (f) $('#i-csv', m.el).value = await f.text(); };
  $('#i-go', m.el).onclick = guard(async () => {
    const r = await api('/contacts/import', 'POST', { csv: $('#i-csv', m.el).value, listId: $('#i-list', m.el).value || null, newListName: $('#i-new', m.el).value, tags: $('#i-tags', m.el).value });
    $('#i-res', m.el).innerHTML = `<div class="card" style="margin-top:14px">✅ <b>${r.added}</b> added · <b>${r.updated}</b> updated · ${r.duplicates} duplicates in file · <b>${r.invalid}</b> invalid${r.invalidSamples.length ? ` (${r.invalidSamples.map(esc).join(', ')})` : ''}${r.skippedUnsubscribed ? ` · ${r.skippedUnsubscribed} previously unsubscribed (kept unsubscribed)` : ''}${r.suppressed ? ` · ${r.suppressed} on your suppression list (skipped)` : ''}</div>`;
    $('#i-go', m.el).textContent = 'Import more'; setTimeout(() => route(), 50);
  });
}

// Templates
views.templates = async () => {
  const list = await api('/templates');
  main.innerHTML = `<div class="row between"><div><h1>Templates</h1><p class="sub">Reusable emails. Load them inside any campaign.</p></div><button class="primary" id="t-new">＋ New template</button></div>
    ${list.length ? `<div class="grid">${list.map((t) => `<div class="stat"><b style="font-size:16px">${esc(t.name)}</b><span>${t.mode === 'text' ? 'Plain text' : 'HTML'} · ${esc(t.subject)}</span><div class="row" style="margin-top:10px"><button class="small" data-e="${t.id}">Edit</button><button class="small danger" data-d="${t.id}">Delete</button></div></div>`).join('')}</div>` : '<div class="card empty">You have no saved templates yet. Five starter layouts are available when you write a campaign.</div>'}`;
  $('#t-new').onclick = () => templateModal({ name: '', mode: 'html', subject: '', html: '', text: '' });
  $$('[data-e]').forEach((b) => b.onclick = () => templateModal(list.find((t) => t.id == b.dataset.e)));
  $$('[data-d]').forEach((b) => b.onclick = guard(async () => { if (confirm('Delete template?')) { await api('/templates/' + b.dataset.d, 'DELETE'); route(); } }));
};
function templateModal(t) {
  const m = modal(`<div class="field"><label>Template name</label><input id="tn" value="${esc(t.name)}"></div><div id="ed"></div><div class="row" style="margin-top:14px"><button class="primary" id="ts">Save template</button><button id="tl">🧩 Load starter</button><button id="tx">Cancel</button></div>`, { wide: true });
  const ed = createEditor($('#ed', m.el), t);
  $('#tx', m.el).onclick = m.close; $('#tl', m.el).onclick = templatePicker(t, ed);
  $('#ts', m.el).onclick = guard(async () => { t.name = $('#tn', m.el).value; if (t.id) await api('/templates/' + t.id, 'PUT', t); else await api('/templates', 'POST', t); m.close(); route(); });
}

// Automations
views.automations = async () => {
  const list = await api('/automations');
  main.innerHTML = `<div class="row between"><div><h1>Automations</h1><p class="sub">Drip emails that send themselves — e.g. a welcome series for everyone who joins a list.</p></div><button class="primary" id="a-new">＋ New automation</button></div>
  ${list.length ? `<table><tr><th>Name</th><th>Trigger</th><th>Emails</th><th>People</th><th>Sent</th><th>Status</th></tr>${list.map((a) => `<tr class="click" data-id="${a.id}"><td><b>${esc(a.name)}</b></td><td>Joins “${esc(cache.lists.find((l) => l.id === a.trigger_list_id)?.name || '—')}”</td><td>${a.steps.length}</td><td>${a.enrolled}</td><td>${a.sent}</td><td><span class="badge ${a.active ? 'sending' : 'paused'}">${a.active ? 'active' : 'paused'}</span></td></tr>`).join('')}</table>` : '<div class="card empty">No automations yet.</div>'}`;
  $('#a-new').onclick = guard(async () => { const r = await api('/automations', 'POST', { name: 'New welcome series', account_id: cache.accounts[0]?.id, steps: [] }); go('#/automation/' + r.id); });
  $$('tr.click').forEach((tr) => tr.onclick = () => go('#/automation/' + tr.dataset.id));
};
views.automation = async (id) => {
  const a = (await api('/automations')).find((x) => x.id == id);
  if (!a) return go('#/automations');
  const render = () => {
    main.innerHTML = `<div class="row between"><div><h1>${esc(a.name)}</h1></div><div class="row"><label style="margin:0"><input type="checkbox" id="a-act" ${a.active ? 'checked' : ''}> Active</label><button class="primary" id="a-save">Save</button><button class="danger" id="a-del">Delete</button></div></div>
    <div class="card"><div class="two"><div class="field"><label>Name</label><input id="a-name" value="${esc(a.name)}"></div><div class="field"><label>Send from</label><select id="a-acc">${cache.accounts.map((x) => `<option value="${x.id}" ${x.id == a.account_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div></div>
      <div class="field"><label>Starts when a contact joins this list</label><select id="a-list"><option value="">— choose a list —</option>${cache.lists.map((l) => `<option value="${l.id}" ${l.id == a.trigger_list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
      <div class="hint">New contacts added or imported to this list are enrolled automatically while the automation is active. <a href="#" id="a-enr">Enroll people already on the list</a></div></div></div>
    <h2>Emails in the sequence</h2>${a.steps.map((s, i) => `<div class="card"><div class="row between"><div><b>Email ${i + 1}:</b> ${esc(s.subject || '(no subject)')} <span class="badge">${s.mode === 'text' ? 'plain text' : 'HTML'}</span><div class="hint">Wait <input type="number" min="0" value="${s.delay_days || 0}" data-d="${i}" style="width:70px;display:inline-block;padding:3px 6px"> days <input type="number" min="0" max="23" value="${s.delay_hours || 0}" data-h="${i}" style="width:70px;display:inline-block;padding:3px 6px"> hours ${i === 0 ? 'after joining' : 'after the previous email'}</div></div><div class="row"><button class="small" data-e="${i}">Write / preview</button><button class="small danger" data-x="${i}">Remove</button></div></div></div>`).join('') || '<div class="card empty">No emails yet.</div>'}
    <button id="a-add">＋ Add an email</button>`;
    const pull = () => { a.name = $('#a-name').value; a.account_id = +$('#a-acc').value; a.trigger_list_id = +$('#a-list').value || null; a.active = $('#a-act').checked; };
    $$('[data-d]').forEach((i) => i.oninput = () => a.steps[i.dataset.d].delay_days = +i.value);
    $$('[data-h]').forEach((i) => i.oninput = () => a.steps[i.dataset.h].delay_hours = +i.value);
    $('#a-add').onclick = () => { pull(); a.steps.push({ mode: 'html', subject: '', html: '', text: '', delay_days: a.steps.length ? 2 : 0, delay_hours: 0 }); stepModal(a.steps.length - 1); };
    $$('[data-e]').forEach((b) => b.onclick = () => { pull(); stepModal(+b.dataset.e); });
    $$('[data-x]').forEach((b) => b.onclick = () => { pull(); a.steps.splice(+b.dataset.x, 1); render(); });
    const persist = async () => { pull(); await api('/automations/' + a.id, 'PUT', a); };
    $('#a-save').onclick = guard(async () => { await persist(); toast('Saved'); });
    $('#a-del').onclick = guard(async () => { if (confirm('Delete this automation?')) { await api('/automations/' + a.id, 'DELETE'); go('#/automations'); } });
    $('#a-enr').onclick = guard(async (e) => { e.preventDefault(); await persist(); const r = await api(`/automations/${a.id}/enroll-existing`, 'POST'); toast(`${r.enrolled} people enrolled`); });
  };
  function stepModal(i) {
    const s = a.steps[i];
    const m = modal(`<h2>Email ${i + 1}</h2><div id="ed"></div><div class="row" style="margin-top:14px"><button class="primary" id="sk">Done</button><button id="sl">🧩 Load starter</button></div>`, { wide: true });
    const ed = createEditor($('#ed', m.el), s);
    $('#sl', m.el).onclick = templatePicker(s, ed); $('#sk', m.el).onclick = () => { m.close(); render(); };
  }
  render();
};

// Deliverability
views.deliverability = async () => {
  const o = await api('/deliverability/overview');
  const domains = [...new Set(cache.accounts.map((a) => (a.from_email || '').split('@')[1]).filter((d) => d && !d.endsWith('.local')))];
  const icon = { ok: '✅', warn: '⚠️', fail: '❌' };
  main.innerHTML = `<h1>Deliverability</h1><p class="sub">Tools that keep your emails out of spam. Do these in order before your first big send.</p>
  <div class="card"><h2>1 · Check your domain setup</h2><p class="hint" style="margin-top:-6px">SPF, DKIM and DMARC prove your emails are really from you. Gmail and Yahoo now reject bulk email without them.</p>
    <div class="row"><input id="dm" style="max-width:260px" placeholder="yourcompany.com" value="${esc(domains[0] || '')}" list="dml"><datalist id="dml">${domains.map((d) => `<option value="${esc(d)}">`).join('')}</datalist><input id="dk" style="max-width:220px" placeholder="DKIM selector (optional)"><button class="primary" id="dm-go">Check domain</button></div><div id="dm-res" style="margin-top:12px"></div></div>

  <div class="card"><h2>2 · Verify your contacts</h2><p class="hint" style="margin-top:-6px">Finds fake domains, typos (gmial.com), throwaway addresses and shared inboxes before they bounce and hurt your reputation.</p>
    <div class="row"><select id="vf-list" style="width:auto"><option value="">All subscribed contacts</option>${cache.lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select><button class="primary" id="vf-go">Verify</button>
    <span class="hint">Last results: ✅ ${o.verify.ok} good · ⚠️ ${o.verify.risky} risky · ❌ ${o.verify.invalid} invalid · ${o.verify.unchecked} not checked</span></div>
    <div id="vf-res" style="margin-top:12px"></div></div>

  <div class="card"><h2>3 · Warm-up & sending limits</h2><p class="hint" style="margin-top:-6px">New accounts must build trust slowly. Turn on warm-up for each account in Settings. MailPilot raises the daily limit automatically.</p>
    ${o.accounts.length ? `<table><tr><th>Account</th><th>Warm-up</th><th>Today's limit</th><th>Sent today</th></tr>${o.accounts.map((a) => `<tr><td>${esc(a.name)}</td><td>${a.warmup ? `🔥 Day ${a.warmup_day}` : '<span class="hint">off</span>'}</td><td>${a.effective_cap || 'unlimited'}</td><td>${a.sent_today}</td></tr>`).join('')}</table>` : '<p class="hint">No accounts yet.</p>'}
    <p class="hint">Safety net: any campaign is <b>auto-paused</b> if more than 2% of emails bounce or spam complaints exceed 0.1%.</p></div>

  <div class="card"><h2>3b · Blocklist check</h2><p class="hint" style="margin-top:-6px">Checks your sending domains and mail servers against public spam blocklists (Spamhaus, SpamCop, SURBL…). Being listed is a major cause of junk-folder delivery.</p>
    <div class="row"><button class="primary" id="bl-go">Check my accounts</button><input id="bl-in" placeholder="…or a domain / IP address" style="max-width:260px"><button id="bl-one">Check</button></div><div id="bl-res" style="margin-top:12px"></div></div>

  <div class="card"><h2>4 · Bounces & complaints</h2><p class="hint" style="margin-top:-6px">MailPilot reads “undeliverable” and spam-complaint reports from your inbox (every 10 minutes) and automatically stops emailing those people. Needs an incoming (IMAP) server on your account in Settings.</p>
    <div class="row"><button id="bn-go">Scan inbox now</button><span class="hint" id="bn-res">${o.bounce_last ? `Last scan ${dt(o.bounce_last.at)}: ${o.bounce_last.results.map((r) => esc(r.account) + ' — ' + (r.error ? 'error: ' + esc(r.error) : `${r.bounces} bounces, ${r.complaints} complaints`)).join('; ') || 'no accounts with IMAP'}` : 'Not scanned yet.'}</span></div></div>

  <div class="card"><div class="row between"><h2 style="margin:0">5 · Suppression list <span class="badge">${o.suppressed}</span></h2><a class="btn" href="/api/suppressions/export?ws=${WS}">⬇ Export</a></div>
    <p class="hint">Addresses that must never be emailed again: unsubscribes, bounces, complaints and invalid addresses are added automatically. Imports and campaigns always skip them.</p>
    <div class="row"><textarea id="sp-in" rows="2" placeholder="Add addresses to never email (one per line or comma-separated)" style="flex:1;min-width:240px"></textarea><button id="sp-add">Add</button></div>
    <div class="row" style="margin:12px 0"><input id="sp-q" placeholder="Search…" style="max-width:260px"></div><div id="sp-list"></div></div>`;

  $('#dm-go').onclick = guard(async () => {
    const b = $('#dm-go'); b.disabled = true; b.textContent = 'Checking…';
    try {
      const r = await api('/deliverability/domain', 'POST', { domain: $('#dm').value, selector: $('#dk').value });
      $('#dm-res').innerHTML = `<div><b>${icon[r.summary]} ${esc(r.domain)} — ${r.summary === 'ok' ? 'looks good' : r.summary === 'warn' ? 'needs attention' : 'problems found'}</b></div>` +
        r.items.map((i) => `<div style="margin:10px 0"><b>${icon[i.status]} ${esc(i.title)}</b><div class="hint" style="word-break:break-all">${esc(i.detail)}</div>${i.fix ? `<div style="margin-top:2px">🔧 ${esc(i.fix)}</div>` : ''}</div>`).join('');
    } finally { b.disabled = false; b.textContent = 'Check domain'; }
  });

  const showVerify = (j) => {
    const el = $('#vf-res'); if (!el || j.none) return;
    if (!j.done) { el.innerHTML = `<div class="progress"><i style="width:${(j.progress / j.total) * 100}%"></i></div><div class="hint">Checked ${j.progress} of ${j.total}…</div>`; return; }
    if (j.error) { el.innerHTML = `<div class="badge failed">${esc(j.error)}</div>`; return; }
    el.innerHTML = `<div>✅ <b>${j.counts.ok}</b> good · ⚠️ <b>${j.counts.risky}</b> risky · ❌ <b>${j.counts.invalid}</b> invalid</div>
      ${j.problems.length ? `<div class="row" style="margin:10px 0"><button class="danger" id="vf-inv">Suppress invalid (${j.counts.invalid})</button><button id="vf-all">Suppress invalid + risky</button></div>
      <table><tr><th>Email</th><th>Result</th><th>Why</th></tr>${j.problems.map((p) => `<tr><td>${esc(p.email)}</td><td><span class="badge ${p.status === 'invalid' ? 'failed' : 'warn'}">${p.status}</span></td><td class="hint">${esc(p.note)}${p.suggestion ? ` — try <b>${esc(p.suggestion)}</b>` : ''}</td></tr>`).join('')}</table>` : '<p>🎉 Your list looks clean.</p>'}`;
    const apply = (includeRisky) => guard(async () => { if (!confirm('Stop emailing these contacts and add them to the suppression list?')) return; const r = await api('/verify/apply', 'POST', { includeRisky }); toast(`${r.suppressed} contacts suppressed`); route(); });
    $('#vf-inv')?.addEventListener('click', apply(false)); $('#vf-all')?.addEventListener('click', apply(true));
  };
  const poll = guard(async () => { const j = await api('/verify/status'); showVerify(j); if (!j.none && !j.done) setTimeout(poll, 700); });
  $('#vf-go').onclick = guard(async () => { await api('/verify/start', 'POST', { listId: $('#vf-list').value || null }); poll(); });
  api('/verify/status').then((j) => { if (!j.none) showVerify(j); if (!j.none && !j.done) poll(); });

  const showBl = (rs) => { $('#bl-res').innerHTML = rs.map((t) => `<div style="margin:10px 0"><b>${t.results.some((x) => x.status === 'listed') ? '❌' : '✅'} ${esc(t.value)}</b> <span class="hint">${esc(t.kind)}${t.ip ? ' · ' + esc(t.ip) : ''}</span>${t.error ? `<div class="hint">${esc(t.error)}</div>` : ''}<div class="chips" style="margin-top:4px">${t.results.map((x) => `<span class="badge ${x.status === 'listed' ? 'failed' : x.status === 'clean' ? 'ok' : 'warn'}" title="${esc(x.detail || '')}">${esc(x.list)}: ${x.status}</span>`).join('')}</div>${t.note ? `<div class="hint">${esc(t.note)}</div>` : ''}</div>`).join('') + '<p class="hint">“unavailable” means that list refuses lookups from your DNS resolver (Spamhaus and URIBL do this for many ISP and public DNS servers) — it does not mean you are listed.</p>'; };
  $('#bl-go').onclick = guard(async () => { $('#bl-res').textContent = 'Checking…'; showBl((await api('/deliverability/blocklist', 'POST', {})).results); });
  $('#bl-one').onclick = guard(async () => { const v = $('#bl-in').value.trim(); if (!v) return; $('#bl-res').textContent = 'Checking…'; showBl((await api('/deliverability/blocklist', 'POST', { targets: [{ value: v, kind: /^[\d.]+$/.test(v) ? 'ip' : 'domain' }] })).results); });
  $('#bn-go').onclick = guard(async () => { $('#bn-res').textContent = 'Scanning…'; const r = await api('/bounces/scan', 'POST'); $('#bn-res').textContent = r.results.map((x) => `${x.account}: ` + (x.error ? 'error — ' + x.error : `${x.scanned} message(s) checked, ${x.bounces} bounces, ${x.complaints} complaints`)).join(' | '); });

  const drawSup = guard(async () => {
    const r = await api('/suppressions?q=' + encodeURIComponent($('#sp-q').value));
    $('#sp-list').innerHTML = r.rows.length ? `<table><tr><th>Email</th><th>Reason</th><th>Added</th><th></th></tr>${r.rows.map((s) => `<tr><td>${esc(s.email)}</td><td><span class="badge">${esc(s.reason)}</span></td><td>${dt(s.created_at)}</td><td><button class="small ghost danger" data-r="${s.id}">Remove</button></td></tr>`).join('')}</table>${r.total > r.rows.length ? `<p class="hint">Showing latest ${r.rows.length} of ${r.total}. Use search or export.</p>` : ''}` : '<p class="hint">Nothing here yet.</p>';
    $$('[data-r]').forEach((b) => b.onclick = guard(async () => { if (confirm('Remove from the suppression list? Only do this if the person has asked to hear from you again.')) { await api('/suppressions/' + b.dataset.r, 'DELETE'); drawSup(); } }));
  });
  $('#sp-q').oninput = debounce(drawSup, 250);
  $('#sp-add').onclick = guard(async () => { const r = await api('/suppressions', 'POST', { emails: $('#sp-in').value }); toast(`${r.added} added`); $('#sp-in').value = ''; drawSup(); });
  drawSup();
};


// Signup forms
views.forms = async () => {
  const list = await api('/forms');
  main.innerHTML = `<div class="row between"><div><h1>Signup forms</h1><p class="sub">Let people subscribe themselves from your website — with a confirmation email (double opt-in) so your list stays clean.</p></div><button class="primary" id="fm-new">＋ New form</button></div>
    ${list.length ? `<table><tr><th>Form</th><th>List</th><th>Confirmation</th><th>Subscribed</th><th>Waiting to confirm</th></tr>${list.map((f) => `<tr class="click" data-id="${f.id}"><td><b>${esc(f.name)}</b></td><td>${esc(cache.lists.find((l) => l.id === f.list_id)?.name || '—')}</td><td>${f.double_optin ? 'Double opt-in ✓' : 'Instant'}</td><td>${f.subscribed}</td><td>${f.pending}</td></tr>`).join('')}</table>` : '<div class="card empty">No forms yet. Create one, then paste its code into your website.</div>'}`;
  $('#fm-new').onclick = () => formModal(null);
  $$('tr.click').forEach((tr) => tr.onclick = () => formModal(list.find((f) => f.id == tr.dataset.id)));
};
async function formModal(f) {
  const set = await api('/settings');
  const g = f ? { ...f } : { name: '', list_id: cache.lists[0]?.id || '', double_optin: true, ask_name: true, account_id: cache.accounts.find((a) => a.type !== 'sink')?.id || cache.accounts[0]?.id || '', button_text: 'Subscribe', success_message: 'Thanks! Please check your inbox to confirm your subscription.', redirect_url: '', confirm_subject: 'Please confirm your subscription', new_list_name: '' };
  const m = modal('', { wide: true });
  const draw = () => {
    const url = `${set.base_url}/f/${f?.ref}`;
    const html = `<form action="${url}" method="post">\n${g.ask_name ? '  <input name="first_name" placeholder="First name">\n' : ''}  <input type="email" name="email" placeholder="Your email" required>\n  <button type="submit">${esc(g.button_text)}</button>\n</form>`;
    const iframe = `<iframe src="${url}" style="border:0;width:100%;max-width:440px;height:${g.ask_name ? 250 : 200}px" title="${esc(g.name)}"></iframe>`;
    m.el.innerHTML = `<h2>${f ? 'Edit' : 'New'} signup form</h2><div class="two"><div>
      <div class="field"><label>Form name</label><input data-f="name" value="${esc(g.name)}" placeholder="e.g. Website newsletter"></div>
      ${f ? `<div class="field"><label>Adds people to</label><select data-f="list_id">${cache.lists.map((l) => `<option value="${l.id}" ${l.id == g.list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>`
        : `<div class="field"><label>Adds people to</label><select data-f="list_id"><option value="">— new list —</option>${cache.lists.map((l) => `<option value="${l.id}" ${l.id == g.list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>${g.list_id ? '' : `<div class="field"><label>New list name</label><input data-f="new_list_name" value="${esc(g.new_list_name || 'Website signups')}"></div>`}`}
      <label><input type="checkbox" data-f="double_optin" ${g.double_optin ? 'checked' : ''}> <b>Double opt-in</b> — send a confirmation email first (recommended: stops fake and mistyped addresses, protects your reputation)</label>
      <label style="margin-top:6px"><input type="checkbox" data-f="ask_name" ${g.ask_name ? 'checked' : ''}> Ask for first name</label>
      ${g.double_optin ? `<div class="field" style="margin-top:10px"><label>Send confirmation from</label><select data-f="account_id">${cache.accounts.map((a) => `<option value="${a.id}" ${a.id == g.account_id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div><div class="field"><label>Confirmation email subject</label><input data-f="confirm_subject" value="${esc(g.confirm_subject)}"></div>` : ''}
      <div class="two"><div class="field"><label>Button text</label><input data-f="button_text" value="${esc(g.button_text)}"></div><div class="field"><label>Redirect after signup <span class="hint">(optional)</span></label><input data-f="redirect_url" value="${esc(g.redirect_url)}" placeholder="https://yoursite.com/thanks"></div></div>
      <div class="field"><label>Thank-you message</label><input data-f="success_message" value="${esc(g.success_message)}"></div>
      <div class="row"><button class="primary" id="fm-save">${f ? 'Save' : 'Create form'}</button>${f ? '<button class="danger" id="fm-del">Delete</button>' : ''}<button id="fm-x">Close</button></div></div>
      <div>${f ? `${/localhost|127\.0\.0\.1/.test(set.base_url) ? '<div class="card" style="border-color:var(--warn)">⚠ Your public web address is still <code>localhost</code>, so these codes only work on this computer. Set your public address in <a href="#/settings" id="fm-set">Settings</a> first (see the README on tunnels).</div>' : ''}
        <div class="field"><label>Link to share</label><input readonly value="${esc(url)}" onclick="this.select()"></div>
        <div class="field"><label>Embed on your website (iframe)</label><textarea readonly rows="3" onclick="this.select()">${esc(iframe)}</textarea></div>
        <div class="field"><label>Or paste this plain HTML form (style it however you like)</label><textarea readonly rows="6" onclick="this.select()">${esc(html)}</textarea></div>
        <label>Preview</label><iframe src="/f/${f.ref}" style="border:1px solid var(--line);border-radius:8px;width:100%;height:240px;background:#fff"></iframe>`
        : '<div class="card"><b>After you create the form</b>, you will get a share link, an iframe and plain HTML to put on your website.</div>'}</div></div>`;
    $$('[data-f]', m.el).forEach((i) => i.onchange = () => {
      const k = i.dataset.f; g[k] = i.type === 'checkbox' ? i.checked : i.value;
      if (['double_optin', 'list_id', 'ask_name'].includes(k)) { pull(); draw(); }
    });
    $('#fm-x', m.el).onclick = m.close;
    $('#fm-set', m.el)?.addEventListener('click', m.close);
    $('#fm-save', m.el).onclick = guard(async () => {
      pull(); const body = { ...g }; delete body.subscribed; delete body.pending; delete body.created_at; delete body.id;
      body.list_id = g.list_id ? +g.list_id : null; body.account_id = g.account_id ? +g.account_id : null;
      if (f) { await api('/forms/' + f.id, 'PUT', body); m.close(); route(); } else { const r = await api('/forms', 'POST', body); m.close(); await route(); toast('Form created'); formModal((await api('/forms')).find((x) => x.id === r.id)); }
    });
    $('#fm-del', m.el)?.addEventListener('click', guard(async () => { if (confirm('Delete this form? Embedded copies will stop working.')) { await api('/forms/' + f.id, 'DELETE'); m.close(); route(); } }));
  };
  const pull = () => $$('[data-f]', m.el).forEach((i) => { g[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value; });
  draw();
}

// Quick compose + inbox
function composeModal(prefill = {}) {
  const st = { mode: 'html', subject: prefill.subject || '', html: '', text: prefill.text || '', preheader: '' };
  const m = modal(`<h2>Send an email</h2><div class="two"><div class="field"><label>From</label><select id="q-acc">${cache.accounts.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div><div class="field"><label>To</label><input id="q-to" value="${esc(prefill.to || '')}" placeholder="name@example.com"></div></div><div id="ed"></div>
    <div class="row" style="margin-top:14px"><button class="primary" id="q-send">Send</button><button id="q-x">Cancel</button></div>`, { wide: true });
  if (prefill.text) st.mode = 'text';
  createEditor($('#ed', m.el), st, { onChange: () => {} });
  $('#q-x', m.el).onclick = m.close;
  $('#q-send', m.el).onclick = guard(async () => { const r = await api('/send-single', 'POST', { account_id: +$('#q-acc', m.el).value, to: $('#q-to', m.el).value, ...st }); toast(`Sent to ${r.sent} address(es)`); m.close(); });
}
views.inbox = async () => {
  const imapAccs = cache.accounts.filter((a) => a.imap_host), sinks = cache.accounts.filter((a) => a.type === 'sink');
  let sel = store.get('inboxAcc', imapAccs[0] ? 'a' + imapAccs[0].id : sinks[0] ? 'sink' : '');
  main.innerHTML = `<div class="row between"><div><h1>Inbox</h1><p class="sub">Read and reply to your mail — plus the Test Outbox for dry runs.</p></div><div class="row"><select id="i-acc" style="width:auto">${imapAccs.map((a) => `<option value="a${a.id}">${esc(a.name)} — Inbox</option>`).join('')}<option value="sink">Test Outbox (nothing really sent)</option></select><button class="primary" id="i-new">✉ New email</button></div></div>
    <div class="inbox"><div class="list" id="i-list"></div><div class="read" id="i-read"><div class="empty">Select a message</div></div></div>
    ${imapAccs.length ? '' : '<p class="hint">To read real mail, add an incoming (IMAP) server to an account in <a href="#/settings">Settings</a>.</p>'}`;
  $('#i-acc').value = sel; if ($('#i-acc').value !== sel) $('#i-acc').value = 'sink';
  $('#i-new').onclick = () => composeModal();
  const showMsg = (msg, replyTo) => {
    $('#i-read').innerHTML = `<h2>${esc(msg.subject)}</h2><div class="hint">From ${esc(msg.from)} → ${esc(msg.to)} · ${msg.date ? dt(new Date(msg.date).getTime()) : ''}</div>${replyTo ? '<p><button class="small" id="i-reply">↩ Reply</button></p>' : ''}${msg.html ? '<iframe sandbox="" id="i-frame"></iframe>' : `<pre style="white-space:pre-wrap;font:inherit">${esc(msg.text)}</pre>`}`;
    if (msg.html) $('#i-frame').srcdoc = msg.html.replace(/<head>/i, '<head><base target="_blank">');
    $('#i-reply')?.addEventListener('click', () => composeModal({ to: replyTo, subject: 'Re: ' + msg.subject, text: `\n\n--- On ${msg.date ? new Date(msg.date).toLocaleString() : ''}, ${msg.from} wrote:\n` + String(msg.text || '').split('\n').map((l) => '> ' + l).join('\n') }));
  };
  const load = guard(async () => {
    sel = $('#i-acc').value; store.set('inboxAcc', sel);
    const L = $('#i-list'); L.innerHTML = '<div class="empty">Loading…</div>';
    if (sel === 'sink') {
      const items = await api('/outbox');
      L.innerHTML = (items.length ? `<div style="padding:8px"><button class="small danger" id="i-clr">Clear all</button></div>` : '') + (items.map((m) => `<div class="item" data-f="${esc(m.file)}"><b>${esc(m.subject)}</b><small>To: ${esc(m.to)}</small></div>`).join('') || '<div class="empty">Nothing here. Campaigns sent through a “Test sink” account appear here.</div>');
      $('#i-clr')?.addEventListener('click', guard(async () => { await api('/outbox', 'DELETE'); load(); }));
      L.onclick = guard(async (e) => { const it = e.target.closest('.item'); if (!it) return; $$('.item', L).forEach((x) => x.classList.toggle('on', x === it)); showMsg(await api('/outbox/' + encodeURIComponent(it.dataset.f))); });
    } else {
      const aid = sel.slice(1);
      try {
        const r = await api('/inbox?account_id=' + aid);
        L.innerHTML = r.messages.map((m) => `<div class="item ${m.seen ? '' : 'unseen'}" data-u="${m.uid}" data-from="${esc(m.from_email)}"><b>${esc(m.from)}</b><div>${esc(m.subject)}</div><small>${dt(m.date && new Date(m.date).getTime())}</small></div>`).join('') || '<div class="empty">Inbox is empty.</div>';
      } catch (e) { L.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
      L.onclick = guard(async (e) => { const it = e.target.closest('.item'); if (!it) return; $$('.item', L).forEach((x) => x.classList.toggle('on', x === it)); it.classList.remove('unseen'); const msg = await api(`/inbox/message?account_id=${aid}&uid=${it.dataset.u}`); showMsg(msg, msg.reply_to); });
    }
  });
  $('#i-acc').onchange = load; load();
};

// Settings
const PRESETS = {
  gmail: { name: 'Gmail', host: 'smtp.gmail.com', port: 465, secure: 1, imap_host: 'imap.gmail.com', hint: 'Use an App Password (Google Account → Security → 2-Step Verification → App passwords). Gmail limits ~500 emails/day.', daily_limit: 450 },
  outlook: { name: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: 0, imap_host: 'outlook.office365.com', hint: 'Your SMTP login is your full email address. Some tenants need SMTP AUTH enabled by an admin.', daily_limit: 300 },
  yahoo: { name: 'Yahoo Mail', host: 'smtp.mail.yahoo.com', port: 465, secure: 1, imap_host: 'imap.mail.yahoo.com', hint: 'Create an App Password in Yahoo Account Security.', daily_limit: 400 },
  zoho: { name: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, secure: 1, imap_host: 'imap.zoho.com', hint: 'Use an app-specific password.', daily_limit: 0 },
  ses: { name: 'Amazon SES', type: 'ses', host: 'us-east-1', hint: 'Best for large lists. In AWS: verify your domain in SES, request production access, then create an IAM user with SES send permission and paste its access key. Set up the bounce webhook in Settings.', per_minute: 100 },
  sendgrid: { name: 'SendGrid', type: 'sendgrid', hint: 'Paste a SendGrid API key with “Mail Send” permission, and authenticate your domain in SendGrid first.', per_minute: 100 },
  mailgun: { name: 'Mailgun', type: 'mailgun', user: 'us', hint: 'Use your Mailgun sending domain and a Mailgun API key. Choose EU if your account is in the EU region.', per_minute: 100 },
  custom: { name: 'Other SMTP server', host: '', port: 587, secure: 0, imap_host: '', hint: 'Works with Brevo, Mailgun, SendGrid, Amazon SES, your web host — use their SMTP details. These are best for big lists.', daily_limit: 0 },
  sink: { name: 'Test sink (practice mode)', type: 'sink', hint: 'Nothing is really sent. Emails are saved to the Test Outbox in Inbox so you can see exactly what recipients would get.' },
};
views.settings = async (op, id) => {
  const s = await api('/settings');
  setTimeout(() => { if (op === 'edit') { const a = cache.accounts.find((x) => x.id == id); if (a) accountModal(a); history.replaceState(null, '', '#/settings'); } }, 0);
  main.innerHTML = `<h1>Settings</h1><p class="sub">Connect your email accounts and set sender details.</p>
  <div class="card"><div class="row between"><h2 style="margin:0">Sending accounts</h2><button class="primary" id="s-add">＋ Add account</button></div>
  ${cache.accounts.length ? `<table style="margin-top:12px"><tr><th>Name</th><th>From</th><th>Server</th><th>Pace</th><th></th></tr>${cache.accounts.map((a) => `<tr><td><b>${esc(a.name)}</b>${a.auth_error ? '<div><span class="badge failed" title="' + esc(a.auth_error) + '">⚠ Wrong username/password</span></div>' : a.in_error ? '<div><span class="badge warn" title="' + esc(a.in_error) + '">⚠ Incoming mail login failed</span></div>' : ''}</td><td>${esc(a.from_email || '—')}</td><td>${a.type === 'sink' ? 'Test sink' : ['ses', 'sendgrid', 'mailgun'].includes(a.type) ? a.type.toUpperCase() + ' API' : esc(a.host) + ':' + a.port}</td><td>${a.per_minute}/min${a.effective_cap ? ` · ${a.effective_cap}/day` : ''}${a.warmup ? ' 🔥 warm-up' : ''}</td><td class="row"><button class="small" data-t="${a.id}">Test</button><button class="small" data-e="${a.id}">Edit</button></td></tr>`).join('')}</table>` : '<p class="hint" style="margin-top:12px">No accounts yet. Add one (or a Test sink to practise).</p>'}</div>
  <div class="card"><h2>Compliance & tracking</h2><div class="field"><label>Your business name &amp; postal address <span class="hint">(added to every email footer — required by anti-spam laws like CAN-SPAM)</span></label><input id="s-addr" value="${esc(s.company_address)}" placeholder="Acme Inc, 123 Main St, City, Country"></div>
  <div class="field"><label>Email me when something needs attention <span class="hint">(optional — login problems and client approval replies; sent from one of this client’s working accounts)</span></label><input id="s-alert" value="${esc(s.alert_email)}" placeholder="you@example.com"></div>
  <div class="field"><label>Public web address of this app <span class="hint">(used in open-tracking, click-tracking and unsubscribe links)</span></label><input id="s-base" value="${esc(s.base_url)}"><div class="hint">Recipients' devices must be able to reach this address. On your own computer it's <code>http://localhost:${s.port}</code>, which only works for you. To make unsubscribe &amp; tracking work for everyone, expose MailPilot with a free tunnel (e.g. Cloudflare Tunnel or ngrok) and paste its https address here.</div></div>
  <button class="primary" id="s-save">Save</button><p class="hint">Data is stored in: <code>${esc(s.data_dir)}</code> — back up this folder to back up everything.</p></div>`;
  api('/webhooks').then((w) => {
    const u = (n) => `${w.base}/webhook/${w.secret}/${n}`;
    $('#main').insertAdjacentHTML('beforeend', `<div class="card"><h2>Bounce & complaint webhooks</h2><p class="hint" style="margin-top:-6px">If you send through SendGrid, Mailgun or Amazon SES, tell the provider to report bounces and spam complaints to these addresses so MailPilot can suppress those contacts automatically. They need your <b>public web address</b> above to be reachable from the internet. Keep these links private.</p>
      <div class="field"><label>SendGrid → Settings → Mail Settings → Event Webhook (tick Bounced, Dropped, Spam Reports)</label><input readonly value="${esc(u('sendgrid'))}" onclick="this.select()"></div>
      <div class="field"><label>Mailgun → Sending → Webhooks (add “Permanent failure” and “Spam complaints”)</label><input readonly value="${esc(u('mailgun'))}" onclick="this.select()"></div>
      <div class="field"><label>Amazon SES → create an SNS topic for bounces and complaints, subscribe this HTTPS endpoint (it confirms itself)</label><input readonly value="${esc(u('ses'))}" onclick="this.select()"></div></div>`);
  }).catch(() => {});

  api('/security').then((sec) => {
    const el = document.createElement('div'); el.className = 'card';
    el.innerHTML = `<h2>Security</h2>
      <p>${sec.password_set ? '🔒 <b>Admin password is ON.</b> Anyone opening MailPilot from any address must sign in.' : '🔓 <b>No admin password.</b> The admin screens open only on this computer (<code>localhost</code>). Any other address — a tunnel, a server, your network — is locked out. Set a password to use MailPilot from anywhere.'}</p>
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
      <p>${g.enabled ? '✅ <b>Google sign-in is ON.</b> People on the list below can sign in (and sign up on their first visit) from any address.' : 'Let you and your team sign in with a Google account — no password to remember. Only Google accounts you list below can get in.'}</p>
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
      ${g.users.length ? `<h3 style="margin:18px 0 8px;font-size:15px">People who have signed in</h3><table><tr><th>Person</th><th>Joined</th><th>Last sign-in</th><th></th></tr>${g.users.map((u) => `<tr><td>${u.picture ? `<img src="${esc(u.picture)}" alt="" width="22" height="22" style="border-radius:50%;vertical-align:middle;margin-right:6px" referrerpolicy="no-referrer">` : ''}<b>${esc(u.name || u.email)}</b><div class="hint">${esc(u.email)}</div></td><td>${dt(u.created_at)}</td><td>${dt(u.last_login)}</td><td>${u.blocked ? `<span class="badge failed">blocked</span> <button class="small" data-gu="unblock" data-e="${esc(u.email)}">Allow again</button>` : `<button class="small danger" data-gu="block" data-e="${esc(u.email)}">Remove access</button>`}</td></tr>`).join('')}</table>` : ''}
      <p class="hint">Passwords and Google can be used together. Signing in on this computer (<code>localhost</code>) never requires either unless you've set a password.</p>`;
    $('#main').append(el); addPasswordToggles(el);
    $('#g-copy', el)?.addEventListener('click', () => { navigator.clipboard?.writeText(g.redirect_uri); toast('Copied'); });
    $('#g-save', el)?.addEventListener('click', guard(async () => { await api('/security/google', 'POST', { client_id: $('#g-id', el).value, client_secret: $('#g-secret', el).value, allowed: $('#g-allowed', el).value }); toast('Saved'); route(); }));
    $('#g-off', el)?.addEventListener('click', guard(async () => { if (confirm('Turn off Google sign-in? People who signed in with Google will be signed out.')) { await api('/security/google', 'POST', { disable: true }); route(); } }));
    $$('[data-gu]', el).forEach((b) => b.onclick = guard(async () => { await api('/security/google/users', 'POST', { email: b.dataset.e, action: b.dataset.gu }); route(); }));
  }).catch(() => {});

  api('/hosting').then((h) => {
    const el = document.createElement('div'); el.className = 'card';
    const when = (ms) => (ms ? dt(ms) : 'none yet');
    const rows = [
      [h.public_ok && h.https, h.public_ok ? (h.https ? `Public address is <b>${esc(h.url)}</b> (secure)` : `Public address <b>${esc(h.url)}</b> is not https — clients’ browsers will warn them`) : 'Public address is still <b>localhost</b>: report, approval, unsubscribe and signup links only work on this computer'],
      ...(h.public_ok ? [[h.own_domain, h.own_domain ? 'Using <b>your own domain</b> — you can move to another host later without breaking links already sent' : 'Using the host’s own address. <b>If you ever move to another host, links in emails you already sent (opens, unsubscribe, reports) would stop working.</b> Add your own domain, e.g. <code>mail.yourdomain.com</code> (see HOSTING.md)']] : []),
      [h.protected, h.protected ? 'Admin screens are protected (password or Google sign-in)' : 'No admin password yet. Online, nobody could reach the admin screens at all — set <code>MAILPILOT_ADMIN_PASSWORD</code> on the server, or a password in Security above'],
      [h.backup.days > 0, h.backup.days ? `Automatic daily backup is working (last: ${esc(h.backup.last_day)}, ${h.backup.days} day${h.backup.days > 1 ? 's' : ''} kept)` : 'No automatic backup yet (the first one is made shortly after MailPilot starts)'],
    ];
    el.innerHTML = `<h2>Go online (hosting)</h2><p>${h.platform ? `Running on <b>${esc(h.platform)}</b>.` : 'Running on this computer.'} Put MailPilot on an always-on server so clients can open report and approval links at any time. Step-by-step guide: <b>HOSTING.md</b> in the MailPilot folder.</p>
      <ul class="check-list" style="list-style:none;padding:0">${rows.map(([ok, t]) => `<li>${ok ? '✅' : '⚠️'} ${t}</li>`).join('')}
      <li>ℹ️ Data folder: <code>${esc(h.data_dir)}</code> <span class="hint">— on a server this must be on a <b>persistent disk</b>, or everything is lost when it restarts.</span></li></ul>
      <div class="row"><button id="h-ports">Test email ports from this server</button><a class="btn" href="/api/backup">⬇ Download a backup of all clients</a></div>
      <div id="h-res" class="hint" style="margin-top:10px"></div>
      <p class="hint">Backups contain your sending-account passwords — keep the file private.</p>
      <hr style="border:0;border-top:1px solid var(--line);margin:16px 0">
      <h3 style="margin:0 0 6px;font-size:15px">Moving to another host, or recovering data?</h3>
      <p class="hint">You can switch hosting at any time: <b>1)</b> download a backup here, <b>2)</b> set MailPilot up on the new host (HOSTING.md), <b>3)</b> open it, go to this card and restore the backup. Your clients, contacts, campaigns, reports and approval history come with it. The new server keeps its own sign-in settings and public address.</p>
      <div class="row"><input type="file" id="h-file" accept=".gz,.tgz,application/gzip,application/x-gzip" style="max-width:340px"><button class="danger" id="h-restore">Restore from this backup…</button></div>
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
      out.innerHTML = `✅ Restored ${j.clients.length} client${j.clients.length > 1 ? 's' : ''}: ${j.clients.map(esc).join(', ')}. Reloading…`;
      setWs(1); history.replaceState(null, '', '#/'); setTimeout(() => location.reload(), 1500);
    });
    $('#h-ports', el).onclick = guard(async () => {
      const out = $('#h-res', el); out.textContent = 'Testing… (up to 10 seconds)';
      const r = await api('/hosting/ports', 'POST');
      out.innerHTML = r.results.map((x) => `${x.ok ? '✅' : '❌'} ${esc(x.label)} <span class="hint">${x.ok ? 'open' : esc(x.note)}</span>`).join('<br>') + `<p><b>${esc(r.advice)}</b></p>`;
    });
  }).catch(() => {});
  $('#main').insertAdjacentHTML('beforeend', `<div class="card"><h2>Run in the background (Windows)</h2><p class="hint" style="margin-top:-6px">Scheduled campaigns and automations only send while MailPilot is running. In the MailPilot folder:</p>
    <ul><li><code>install-background.bat</code> — starts MailPilot hidden every time you sign in to Windows (no window to keep open). Open it from the browser at <code>http://localhost:${s.port}</code>.</li>
    <li><code>stop-mailpilot.bat</code> — stops it. <code>remove-background.bat</code> — stops it and removes the auto-start.</li></ul>
    <p class="hint">Your computer must be on (and not asleep) for emails to send. Anything that came due while it was off sends when it next starts. Logs: <code>data\server.log</code>.</p></div>`);
  $('#s-save').onclick = guard(async () => { await api('/settings', 'PUT', { company_address: $('#s-addr').value, base_url: $('#s-base').value, alert_email: $('#s-alert').value }); toast('Saved'); });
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
    b.type = 'button'; b.className = 'small ghost'; b.textContent = '👁 Show'; b.title = 'Show or hide what you type';
    b.style.cssText = 'position:absolute;right:4px;top:50%;transform:translateY(-50%)';
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.textContent = show ? '🙈 Hide' : '👁 Show'; inp.focus(); };
    wrap.append(b);
  });
}

function connFields(a) {
  if (a.type === 'sink') return '';
  const imap = `<details style="margin:12px 0"><summary><b>Incoming mail (IMAP) — to read mail in Inbox and catch bounces</b></summary><div class="two" style="margin-top:8px"><div class="field"><label>IMAP server</label><input data-f="imap_host" value="${esc(a.imap_host)}" placeholder="imap.example.com"></div><div class="field"><label>IMAP port</label><input data-f="imap_port" type="number" value="${a.imap_port || 993}"></div></div><div class="two"><div class="field"><label>IMAP username</label><input data-f="user" value="${esc(a.user)}"></div><div class="field"><label>IMAP password</label><input data-f="pass" type="password" value="${esc(a.pass)}"></div></div></details>`;
  const key = (label, hint) => `<div class="field"><label>${label}</label><input data-f="pass" type="password" value="${esc(a.pass)}" autocomplete="new-password">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  if (a.type === 'sendgrid') return key('SendGrid API key') + '<div class="hint">Inbox / bounce reading by IMAP is not available for this provider; use the webhook in Settings.</div>';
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

function accountModal(acc) {
  const a = acc ? { ...acc } : { type: 'smtp', port: 587, secure: 0, per_minute: 30, daily_limit: 0, imap_port: 993, imap_secure: 1 };
  const m = modal('');
  const draw = () => {
    m.el.innerHTML = `<h2>${acc ? 'Edit' : 'Add'} sending account</h2>
    ${acc ? '' : `<div class="field"><label>Provider</label><div class="chips" id="a-pre">${Object.entries(PRESETS).map(([k, p]) => `<span class="chip ${a._p === k ? 'on' : ''}" data-k="${k}">${esc(p.name)}</span>`).join('')}</div></div>`}
    ${a.type === 'smtp' ? `<div class="card" style="padding:12px;background:var(--soft)"><label>✨ Find my settings automatically</label><div class="row"><input id="a-det" style="flex:1;min-width:200px" placeholder="Type your email address, e.g. you@yourcompany.com" value="${esc(a._det || a.from_email || '')}"><button type="button" id="a-det-go" class="primary">🔍 Find</button></div>
      <div id="a-detect-res" class="hint" style="margin-top:6px">${a._found || 'We check a list of known providers, the Mozilla Thunderbird settings database, your domain’s own settings and its mail records — then fill in the server details for you.'}</div>
      ${a._alt && a._alt.imap && a._alt.pop3 ? `<button type="button" class="small" id="a-swap" style="margin-top:6px">Use ${a.in_type === 'pop3' ? 'IMAP' : 'POP3'} for incoming mail instead</button>` : ''}</div>` : ''}
    ${a._test ? `<div class="card" style="border-color:var(--err)"><b>❌ ${esc(a._test.msg)}</b><div class="hint">${a._test.incoming ? 'Your account was saved and can send. Fix the incoming settings if you want to read mail or catch bounces.' : 'Your account was saved, but it cannot send until the username and password are right. Correct them and press Save again.'}</div></div>` : ''}
    ${a._hint ? `<p class="hint">${esc(a._hint)}</p>` : ''}
    <div class="two"><div class="field"><label>Account name</label><input data-f="name" value="${esc(a.name)}"></div><div class="field"><label>From name</label><input data-f="from_name" value="${esc(a.from_name)}" placeholder="Jane at Acme"></div></div>
    <div class="two"><div class="field"><label>From email</label><input data-f="from_email" value="${esc(a.from_email)}" placeholder="you@yourdomain.com"></div><div class="field"><label>Reply-to <span class="hint">(optional)</span></label><input data-f="reply_to" value="${esc(a.reply_to)}"></div></div>
    ${connFields(a)}
    <label><input type="checkbox" data-f="warmup" ${a.warmup ? 'checked' : ''}> <b>Warm-up mode</b> — start at ~20 emails/day and grow about 35% a day. Strongly recommended for a new domain or account.</label>
    <div class="two" style="margin-top:10px"><div class="field"><label>Emails per minute</label><input data-f="per_minute" type="number" min="1" value="${a.per_minute}"><div class="hint">Slower is safer. 20–60 is typical.</div></div><div class="field"><label>Daily limit <span class="hint">(0 = none)</span></label><input data-f="daily_limit" type="number" min="0" value="${a.daily_limit}"></div></div>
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
      if (!a.name || a.name === 'Test sink (practice mode)') a.name = p.name; draw();
    });
    $('#a-ok', m.el).onclick = guard(async () => {
      collect(); if (a.type === 'sink') { a.from_email ||= 'test@mailpilot.local'; a.from_name ||= 'MailPilot Test'; }
      const body = { ...a }; delete body._test; delete body._p; delete body._hint; delete body._found; delete body._alt; delete body._det; delete body.id; delete body.created_at;
      let saved = acc;
      if (acc) await api('/accounts/' + acc.id, 'PUT', body); else saved = await api('/accounts', 'POST', body);
      if (body.type === 'sink') { m.close(); route(); return; }
      const okBtn = $('#a-ok', m.el); okBtn.disabled = true; okBtn.textContent = 'Checking your login…';
      let t;
      try { t = await api('/accounts/' + saved.id + '/test', 'POST'); } catch (e) { t = { ok: false, message: e.message }; }
      window.__loadAlerts?.();
      if (t.ok) { toast('✅ Saved — ' + t.message); m.close(); route(); }
      else { acc = saved; a._test = { msg: t.message, incoming: !!t.incoming_failed }; draw(); }
    });
    $('#a-rm', m.el)?.addEventListener('click', guard(async () => { if (confirm('Delete this account?')) { await api('/accounts/' + acc.id, 'DELETE'); m.close(); route(); } }));
  };
  const SRC = { known: 'our list of known providers', thunderbird: 'the Mozilla Thunderbird settings database', autoconfig: 'your domain’s own mail settings', mx: 'your domain’s mail records', srv: 'your domain’s service records', guess: 'common server names (a guess)' };
  const detect = async (email, silent) => {
    email = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return toast('Type your full email address first, like you@example.com', true);
    const out = $('#a-detect-res', m.el); if (out) out.textContent = '🔍 Looking up your provider… (can take a few seconds)';
    let r;
    try { r = await api('/accounts/discover', 'POST', { email }); } catch (e) { a._found = '⚠ ' + esc(e.message); return draw(); }
    collect(); a._det = email;
    if (!r.ok) { a._found = '⚠ ' + esc(r.message); return draw(); }
    const inc = r.incoming, dom = email.split('@')[1];
    Object.assign(a, { type: 'smtp', _p: 'detected', _hint: r.note || '', host: r.smtp.host, port: r.smtp.port, secure: +r.smtp.secure, user: r.username === 'local' ? email.split('@')[0] : email,
      from_email: a.from_email || email, imap_host: inc.host, imap_port: inc.port, imap_secure: +inc.secure, in_type: inc.type, _alt: r.alternatives });
    if (!a.name || Object.values(PRESETS).some((x) => x.name === a.name)) a.name = r.provider || dom;
    a._found = `✅ <b>Found</b> via ${SRC[r.source]}${r.provider ? ' — ' + esc(r.provider) : ''}.<br>Sending: <code>${esc(r.smtp.host)}:${r.smtp.port}</code> ${r.smtp.secure ? 'SSL' : 'STARTTLS'} · Incoming (${inc.type.toUpperCase()}): <code>${esc(inc.host)}:${inc.port}</code>${inc.secure ? ' SSL' : ''}<br>Now enter your password below${r.note ? ' (see the note)' : ''}, then Save and press <b>Test</b>.`;
    draw();
  };
  const collect = () => $$('[data-f]', m.el).forEach((i) => { const k = i.dataset.f; a[k] = i.type === 'checkbox' ? +i.checked : i.type === 'number' ? Number(i.value) : i.value; });
  draw();
}

route();
api('/security').then((sec) => {
  if (!sec.signed_in) return;
  const b = document.createElement('button'); b.className = 'small ghost'; b.textContent = '⎋ Sign out' + (sec.email ? ' (' + sec.email + ')' : ''); b.style.cssText = 'margin:0 0 8px 6px;text-align:left;white-space:normal';
  b.onclick = async () => { await fetch('/api/logout', { method: 'POST' }); location.href = '/login'; };
  $('.side-foot').before(b);
}).catch(() => {});

// ---- login-problem alerts (banner on every page + optional desktop notification)
const seenAlerts = new Set();
async function loadAlerts() {
  let list;
  try { list = await api('/alerts'); } catch { return; }
  const bar = $('#alert-bar');
  const canAsk = 'Notification' in window && Notification.permission === 'default';
  bar.innerHTML = list.map((a) => `<div class="alert ${a.level}"><span>${a.level === 'error' ? '⚠' : 'ℹ'} <b>${esc(a.name)}</b> — ${a.level === 'error' ? 'wrong username or password. Sending from this account is paused.' : esc(a.message)}</span><span class="row" style="gap:8px"><a href="#/settings/edit/${a.account_id}">Fix now</a>${canAsk && a.level === 'error' ? '<button data-notif>🔔 Desktop alerts</button>' : ''}</span></div>`).join('');
  $('[data-notif]', bar)?.addEventListener('click', async () => { await Notification.requestPermission(); loadAlerts(); });
  for (const a of list) {
    const key = a.account_id + a.level + (a.at || '');
    if (a.level === 'error' && !seenAlerts.has(key)) {
      seenAlerts.add(key);
      toast(`⚠ Wrong username or password for “${a.name}”`, true);
      if ('Notification' in window && Notification.permission === 'granted') new Notification('MailPilot: sign-in failed', { body: `Wrong username or password for “${a.name}”. Sending is paused until you fix it.` });
    }
  }
}
window.__loadAlerts = loadAlerts;
loadAlerts(); setInterval(loadAlerts, 20000);
