// Signup forms: a list of forms with their results, and an editor with a live preview, questions, design, confirmation email and embed codes.
import { createMenu } from './ui.js';
import { icon } from './icons.js';
import { qrSvg } from './qr.js';
import { FORM_TEMPLATES, FORM_CATEGORIES } from './formtemplates.js';

export function initForms(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, store, views, nav, cache, debounce } = h;
  const menu = createMenu();

  // ------------------------------------------------------------ ready-made starting points
  const LIGHT = { bg: '#ffffff', text: '#1f2937', accent: '#2563eb', border: true };
  const PRESETS = {
    light: ['Light card', LIGHT], dark: ['Dark', { bg: '#111827', text: '#f3f4f6', accent: '#818cf8', border: true }], soft: ['Soft purple', { bg: '#f5f3ff', text: '#3b0764', accent: '#7c3aed', border: false }],
    warm: ['Warm', { bg: '#fff7ed', text: '#431407', accent: '#ea580c', border: false }], plain: ['No box', { bg: '', text: '#1f2937', accent: '#111827', border: false }],
  };
  const FIELD_KINDS = [
    ['last_name', 'Last name', { key: 'last_name', label: 'Last name', type: 'text' }], ['phone', 'Phone', { key: 'phone', label: 'Phone', type: 'tel' }], ['company', 'Company', { key: 'company', label: 'Company', type: 'text' }],
    ['text', 'Short answer', { label: 'Your question', type: 'text' }], ['textarea', 'Long answer', { label: 'Your message', type: 'textarea' }], ['select', 'Dropdown', { label: 'Choose one', type: 'select', options: ['Option 1', 'Option 2'] }],
    ['multi', 'Pick several', { label: 'Choose any that apply', type: 'multi', options: ['Option 1', 'Option 2', 'Option 3'] }], ['date', 'Date', { label: 'Date', type: 'date' }], ['checkbox', 'Tick box', { label: 'I agree', type: 'checkbox' }],
  ];
  const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
  const BODY_KEYS = ['name', 'list_id', 'double_optin', 'ask_name', 'account_id', 'button_text', 'success_message', 'redirect_url', 'confirm_subject', 'status', 'title', 'description', 'fields', 'consent_text', 'tags', 'style', 'confirm_intro', 'confirm_button', 'confirmed_message', 'confirmed_url', 'notify'];
  const listName = (id) => cache.lists.find((l) => l.id === id)?.name || '—';
  const localhost = (u) => /localhost|127\.0\.0\.1/.test(u || '');
  const copy = async (text, what = 'Copied') => { try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Select the text and press Ctrl+C to copy it.', true); } };
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago'; };

  // ------------------------------------------------------------ the list
  const filt = { show: 'all', q: '' };
  const rate = (v) => (v === null || v === undefined ? '—' : v + '%');
  const localWarn = (what) => `<div class="fm-warn" role="note">${icon('alert')}<span>Your public web address is still <code>localhost</code>, so ${what} only work${what.startsWith('this') ? 's' : ''} on this computer. Set your public address in <a href="#/settings">Settings</a> first.</span></div>`;
  views.forms = async () => {
    const my = nav(), [list, set] = await Promise.all([api('/forms'), api('/settings')]);
    if (my !== nav()) return;
    const total = list.reduce((t, f) => t + f.signups, 0), seen = list.reduce((t, f) => t + f.views, 0), waiting = list.reduce((t, f) => t + f.pending, 0), on = list.filter((f) => f.status !== 'off').length;
    const picked = new Set();
    main.innerHTML = `<div class="page-head"><div><h1>Signup forms</h1><p class="sub">Let visitors subscribe from your website, with an optional confirmation email so your list stays clean.</p></div><button class="primary" id="fm-new">${icon('plus')} New form</button></div>
      ${localhost(set.base_url) && list.length ? localWarn('form links') : ''}
      ${list.length ? `<div class="kpis au-kpis"><div class="kpi"><span>Views</span><b>${seen}</b><small>of your form pages</small></div><div class="kpi"><span>Signups</span><b>${total}</b><small>across ${list.length} form${list.length === 1 ? '' : 's'}</small></div><div class="kpi"><span>Forms on</span><b>${on}</b><small>of ${list.length}</small></div><div class="kpi"><span>To confirm</span><b>${waiting}</b><small>waiting on an email click</small></div></div>
        <div class="toolbar"><div class="seg" id="fm-show" role="group" aria-label="Show">${[['all', 'All', list.length], ['on', 'On', on], ['off', 'Off', list.length - on]].map(([k, l, n]) => `<button type="button" data-show="${k}" class="${filt.show === k ? 'on' : ''}" aria-pressed="${filt.show === k}">${l} <small>${n}</small></button>`).join('')}</div>
          <input type="search" id="fm-q" placeholder="Search forms" aria-label="Search forms" value="${esc(filt.q)}">
          <div class="au-bulk" id="fm-bulk" hidden><b id="fm-n"></b><button class="small" data-bulk="on">${icon('play', 14)} Turn on</button><button class="small" data-bulk="off">${icon('pause', 14)} Turn off</button><button class="small danger" data-bulk="del">${icon('trash', 14)} Delete</button></div></div>
        <div class="au-table fm-table" role="table" aria-label="Signup forms">
          <div class="au-tr au-th" role="row"><span role="columnheader"><input type="checkbox" id="fm-all" aria-label="Select all shown"></span><span role="columnheader">Form</span><span role="columnheader">Status</span><span role="columnheader" class="num">Views</span><span role="columnheader" class="num">Signups</span><span role="columnheader" class="num">Converted</span><span role="columnheader" class="num">To confirm</span><span role="columnheader"><span class="sr-only">Actions</span></span></div>
          <div id="fm-rows" role="rowgroup"></div></div>`
        : `<div class="card empty">${icon('forms', 32)}<h2>Collect subscribers from your website</h2><p>Pick a ready-made form, make it match your site, and paste one line of code. New subscribers are added to your list automatically.</p><button class="primary" id="fm-new2">${icon('plus')} Create your first form</button></div>`}`;
    const base = set.base_url;
    const open = (id, tab) => go('#/form/' + id + (tab ? '/' + tab : ''));
    $('#fm-new').onclick = () => newModal(); $('#fm-new2')?.addEventListener('click', () => newModal());
    if (!list.length) return;
    const visible = () => list.filter((f) => (filt.show === 'all' || (filt.show === 'on') === (f.status !== 'off')) && (!filt.q || f.name.toLowerCase().includes(filt.q.toLowerCase())));
    const bulkBar = () => { const v = visible(), n = v.filter((f) => picked.has(f.id)).length, all = $('#fm-all'); $('#fm-bulk').hidden = !picked.size; $('#fm-n').textContent = `${picked.size} selected`; all.checked = !!v.length && n === v.length; all.indeterminate = n > 0 && n < v.length; };
    const rows = () => {
      $('#fm-rows').innerHTML = visible().map((f) => `<div class="au-tr ${picked.has(f.id) ? 'sel' : ''}" role="row" data-id="${f.id}"><span role="cell"><input type="checkbox" data-pick="${f.id}" ${picked.has(f.id) ? 'checked' : ''} aria-label="Select ${esc(f.name)}"></span>
        <span role="cell" class="au-main fm-main"><span class="fm-thumb" aria-hidden="true"><iframe loading="lazy" tabindex="-1" src="/f/${esc(f.ref)}?preview=1&embed=1" title=""></iframe></span><span><a class="au-name" href="#/form/${f.id}">${esc(f.name)}</a><small>Adds people to <b>${esc(listName(f.list_id))}</b>${f.double_optin ? ' · confirmation email' : ' · instant'}</small></span></span>
        <span role="cell" class="au-state"><label class="au-sw"><input type="checkbox" role="switch" data-toggle="${f.id}" ${f.status === 'off' ? '' : 'checked'} aria-label="Turn ${esc(f.name)} on or off"><span></span></label><span class="badge ${f.status === 'off' ? '' : 'ok'}">${f.status === 'off' ? 'Off' : 'On'}</span></span>
        <span role="cell" class="num" data-l="views">${f.views}</span><span role="cell" class="num" data-l="signups"><b>${f.signups}</b></span><span role="cell" class="num" data-l="converted">${rate(f.conversion)}</span><span role="cell" class="num" data-l="to confirm">${f.pending}</span>
        <span role="cell" class="au-act fm-act"><button class="small" data-code="${f.id}">${icon('code', 14)} Get code</button><button class="small ghost icon" data-link="${esc(f.ref)}" aria-label="Copy link" title="Copy link">${icon('link')}</button><button class="small ghost icon" data-more="${f.id}" aria-label="More actions for ${esc(f.name)}" aria-haspopup="menu">${icon('more')}</button></span></div>`).join('') || '<div class="au-none">No form matches. Change the filter or the search.</div>';
      bulkBar();
    };
    rows();
    $('#fm-q').oninput = (e) => { filt.q = e.target.value; rows(); };
    $('#fm-show').onclick = (e) => { const b = e.target.closest('[data-show]'); if (!b) return; filt.show = b.dataset.show; $$('#fm-show button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); rows(); };
    $('#fm-all').onchange = (e) => { visible().forEach((f) => (e.target.checked ? picked.add(f.id) : picked.delete(f.id))); rows(); };
    $('#fm-rows').addEventListener('change', guard(async (e) => {
      const el = e.target;
      if (el.dataset.pick) { picked[el.checked ? 'add' : 'delete'](+el.dataset.pick); el.closest('.au-tr').classList.toggle('sel', el.checked); return bulkBar(); }
      if (el.dataset.toggle) {
        const f = list.find((x) => x.id == el.dataset.toggle); el.disabled = true;
        try { await api('/forms/' + f.id, 'PUT', { status: f.status === 'off' ? 'on' : 'off' }); } catch (err) { el.checked = !el.checked; el.disabled = false; throw err; }
        toast(f.status === 'off' ? 'Form is on' : 'Form turned off. Visitors see “Signups are closed”.'); return views.forms();
      }
    }));
    $('#fm-rows').addEventListener('click', guard(async (e) => {
      const code = e.target.closest('[data-code]'); if (code) return open(code.dataset.code, 'embed');
      const lk = e.target.closest('[data-link]'); if (lk) return copy(`${base}/f/${lk.dataset.link}`, 'Link copied');
      const mo = e.target.closest('[data-more]');
      if (mo) { e.stopPropagation(); const f = list.find((x) => x.id == mo.dataset.more); return menu(mo, [[`${icon('edit', 14)} Edit`, () => open(f.id)], [`${icon('copy', 14)} Duplicate`, guard(async () => { const r = await api(`/forms/${f.id}/duplicate`, 'POST', {}); open(r.id); })], [`${icon('trash', 14)} Delete…`, guard(async () => { if (confirm(`Delete “${f.name}”? Copies on your website will stop working. People who already signed up stay in your contacts.`)) { await api('/forms/' + f.id, 'DELETE'); toast('Deleted'); views.forms(); } }), true]]); }
      const r = e.target.closest('.au-tr[data-id]');
      if (r && !e.target.closest('a,input,label,button')) open(r.dataset.id);
    }));
    $('#fm-bulk').onclick = guard(async (e) => {
      const b = e.target.closest('[data-bulk]'); if (!b) return;
      const what = b.dataset.bulk, sel = list.filter((f) => picked.has(f.id));
      if (what === 'del' && !confirm(`Delete ${sel.length} form${sel.length === 1 ? '' : 's'}? Copies on your website will stop working. People who already signed up stay in your contacts.`)) return;
      b.disabled = true;
      try { for (const f of sel) { if (what === 'del') await api('/forms/' + f.id, 'DELETE'); else await api('/forms/' + f.id, 'PUT', { status: what }); } toast(what === 'del' ? 'Deleted' : what === 'on' ? 'Turned on' : 'Turned off'); }
      finally { views.forms(); }
    });
  };

  function newModal() {
    const lists = cache.lists, sendable = cache.accounts.filter((a) => a.type !== 'sink'), g = { tpl: 'news-name', aud: '', cat: '', q: '' };
    const m = modal(`<h2>New signup form</h2>
      <div class="two"><div class="field"><label>Form name <span class="hint">(only you see this)</span></label><input id="nf-n" data-nodraft placeholder="e.g. Website newsletter" maxlength="80"></div>
      <div class="field"><label>Add new subscribers to</label><select id="nf-l" data-nodraft>${lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}<option value="">A new list…</option></select></div></div>
      <div class="field" id="nf-nl" ${lists.length ? 'hidden' : ''}><label>New list name</label><input id="nf-nln" data-nodraft value="Website signups" maxlength="80"></div>
      <div class="tp-tools" style="margin-top:0"><input id="nf-q" type="search" data-nodraft placeholder="Search: demo, newsletter, birthday, webinar…" aria-label="Search forms"><div class="seg" id="nf-a"><button data-a="" class="on">All</button><button data-a="b2b">B2B</button><button data-a="b2c">B2C</button></div></div>
      <div class="chips tp-cats" id="nf-c"></div>
      <div class="fm-pick"><div class="fm-tpls" id="nf-t"></div><div class="fm-pv"><div class="hint" id="nf-d" style="margin-bottom:6px"></div><div class="fe-frame" id="nf-fr"><iframe id="nf-pv" title="Form preview" sandbox></iframe></div></div></div>
      <div class="row" style="margin-top:14px"><button class="primary" id="nf-go">Create and customise</button><button id="nf-x">Cancel</button><span class="hint" id="nf-n2"></span></div>`, { wide: true });
    const byId = (id) => FORM_TEMPLATES.find((t) => t[0] === id);
    const cfgOf = (t) => ({ ...t[6], name: t[4] });
    const list = () => FORM_TEMPLATES.filter((t) => (!g.aud || t[1] === g.aud || t[1] === 'both') && (!g.cat || t[2] === g.cat) && (!g.q || `${t[4]} ${t[5]} ${t[6].tags || ''}`.toLowerCase().includes(g.q)));
    const preview = debounce(async () => { const t = byId(g.tpl); if (!t) return; try { const r = await api('/forms/preview', 'POST', { id: 0, ...cfgOf(t), double_optin: false }); const f = $('#nf-pv', m.el); if (f) f.srcdoc = r.html; } catch { /* the form can still be created */ } $('#nf-d', m.el).innerHTML = t ? `<b>${esc(t[4])}</b> · ${esc(t[5])}${t[6].notify ? ' <span class="badge info">emails you on each new entry</span>' : ''}` : ''; }, 120);
    const paint = () => {
      const rows = list(); if (rows.length && !rows.some((t) => t[0] === g.tpl)) g.tpl = rows[0][0];
      $('#nf-c', m.el).innerHTML = `<button type="button" class="chip ${g.cat ? '' : 'on'}" data-c="">All <small>${FORM_TEMPLATES.length}</small></button>${FORM_CATEGORIES.map(([id, ic, nm]) => `<button type="button" class="chip ${g.cat === id ? 'on' : ''}" data-c="${id}">${icon(ic, 13)} ${esc(nm)} <small>${FORM_TEMPLATES.filter((t) => t[2] === id && (!g.aud || t[1] === g.aud || t[1] === 'both')).length}</small></button>`).join('')}`;
      $('#nf-t', m.el).innerHTML = rows.map((t) => `<button type="button" class="fm-tpl ${t[0] === g.tpl ? 'on' : ''}" data-t="${t[0]}"><span class="au-ric">${icon(t[3], 16)}</span><b>${esc(t[4])}</b><small>${esc(t[5])}</small><em>${t[1] === 'b2b' ? 'B2B' : t[1] === 'b2c' ? 'B2C' : 'Any audience'}</em></button>`).join('') || '<p class="hint">No form matches. Try fewer words.</p>';
      preview();
    };
    paint();
    const sync = () => { $('#nf-nl', m.el).hidden = $('#nf-l', m.el).value !== ''; };
    $('#nf-l', m.el).onchange = sync; sync();
    $('#nf-q', m.el).oninput = debounce((e) => { g.q = e.target.value.trim().toLowerCase(); paint(); }, 150);
    $('#nf-a', m.el).onclick = (e) => { const b = e.target.closest('[data-a]'); if (!b) return; g.aud = b.dataset.a; $$('#nf-a button', m.el).forEach((x) => x.classList.toggle('on', x === b)); paint(); };
    $('#nf-c', m.el).onclick = (e) => { const c = e.target.closest('[data-c]'); if (!c) return; g.cat = c.dataset.c; paint(); };
    $('#nf-t', m.el).onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; g.tpl = b.dataset.t; $$('.fm-tpl', m.el).forEach((x) => x.classList.toggle('on', x === b)); preview(); };
    $('#nf-x', m.el).onclick = m.close;
    $('#nf-go', m.el).onclick = guard(async () => {
      const t = byId(g.tpl), cfg = { ...t[6] }, lid = $('#nf-l', m.el).value, name = $('#nf-n', m.el).value.trim() || t[4];
      const optin = !!cfg.optin && sendable.length > 0; delete cfg.optin;
      const body = { ...cfg, name, double_optin: optin, account_id: sendable[0]?.id || null, list_id: lid ? +lid : null, new_list_name: lid ? '' : $('#nf-nln', m.el).value };
      const r = await api('/forms', 'POST', body); m.close(); await h.loadRefs?.(); go('#/form/' + r.id);
      if (cfg.optin !== false && t[6].optin && !sendable.length) toast('No sending account yet, so subscribers will be added instantly. Add one in Settings to use confirmation emails.');
    });
  }

  // ------------------------------------------------------------ the editor
  views.form = async (id, tab0) => {
    const my = nav();
    const [all, set] = await Promise.all([api('/forms'), api('/settings')]);
    if (my !== nav()) return;
    const F = all.find((x) => String(x.id) === String(id));
    if (!F) { main.innerHTML = `<div class="card empty">${icon('forms', 32)}<h2>Form not found</h2><p>It may have been deleted.</p><a class="btn" href="#/forms">Back to your forms</a></div>`; return; }
    let tab = ['fields', 'design', 'after', 'email', 'share', 'embed'].includes(tab0) ? tab0 : 'fields', dirty = false, saving = false, device = 'desktop', lastBg = F.style.bg || '#ffffff', embedKind = 'inline', popupDelay = 30, popupTrig = 'delay', popupScroll = 50, shareSrc = 'instagram', shareCustom = '';
    const base = set.base_url, sendable = cache.accounts.filter((a) => a.type !== 'sink'), accounts = sendable.length ? sendable : cache.accounts;

    main.innerHTML = `<div class="fe"><h1 class="sr-only" id="fe-h1">${esc(F.name)}</h1><div class="fe-top"><a href="#/forms" class="btn small ghost icon" aria-label="All forms" title="All forms">${icon('chevronLeft')}</a><input id="fe-name" class="fe-title" value="${esc(F.name)}" maxlength="80" aria-label="Form name">
        <span class="hint" id="fe-state" aria-live="polite">All changes saved</span><span class="grow"></span>
        <button class="small" id="fe-on" title="When off, the form tells visitors signups are closed"></button><a class="btn small" id="fe-open" href="/f/${esc(F.ref)}?preview=1" target="_blank" rel="noopener">${icon('external', 14)} Open page</a></div>
      <div class="fe-body"><div class="fe-left"><div class="tabs" id="fe-tabs" role="tablist">${[['fields', 'edit', 'Fields'], ['design', 'image', 'Design'], ['after', 'check', 'After signup'], ['email', 'mail', 'Confirmation'], ['share', 'link', 'Share and QR'], ['embed', 'code', 'Add to website']].map(([k, ic, l]) => `<button role="tab" class="tab ${k === tab ? 'on' : ''}" aria-selected="${k === tab}" data-tab="${k}">${icon(ic, 14)} ${l}</button>`).join('')}</div><div id="fe-pane"></div></div>
      <div class="fe-right"><div class="row" style="gap:6px;margin-bottom:8px"><b>Preview</b><span class="grow"></span><div class="seg" id="fe-dev"><button data-d="desktop" class="on">Desktop</button><button data-d="phone">Phone</button></div></div>
        <div class="fe-frame ${device}" id="fe-fr"><iframe id="fe-pv" title="Form preview" sandbox="allow-same-origin"></iframe></div>
        <div class="card fe-stats" id="fe-stats"></div></div></div></div>`;

    // ----- saving
    const body = () => Object.fromEntries(BODY_KEYS.map((k) => [k, F[k]]));
    const state = (t, bad) => { const e = $('#fe-state'); if (e) { e.textContent = t; e.style.color = bad ? 'var(--err)' : ''; } };
    async function save() {
      if (saving) { dirty = true; return; } saving = true; dirty = false; state('Saving…');
      try { await api('/forms/' + F.id, 'PUT', body()); state(dirty ? 'Saving…' : 'Saved'); } catch (e) { state('Not saved: ' + e.message, true); dirty = true; }
      saving = false; if (dirty && !document.hidden && $('#fe-name')) saveSoon();
    }
    const saveSoon = debounce(save, 900);
    const refreshPreview = debounce(async () => {
      try { const r = await api('/forms/preview', 'POST', { id: F.id, ...body() }); const pv = $('#fe-pv'); if (pv) pv.srcdoc = r.html; } catch { /* the form may be half-typed; keep the last good preview */ }
    }, 250);
    const changed = (structural) => { dirty = true; state('Unsaved changes…'); saveSoon(); refreshPreview(); if (structural) draw(); else paintBits(); };
    window.__autoFlush = () => { if (dirty) { saveSoon.cancel?.(); return save(); } };

    // ----- small things that follow the data
    const paintBits = () => {
      const on = $('#fe-on'); on.innerHTML = F.status === 'off' ? `${icon('pause', 14)} Form is off` : `${icon('check', 14)} Form is on`; on.classList.toggle('fe-live', F.status !== 'off'); on.setAttribute('aria-pressed', F.status !== 'off');
      const e = $('#fe-code'); if (e) e.value = embedCode();
    };
    async function paintStats() {
      const st = $('#fe-stats'); if (!st) return;
      const [rec, fresh] = await Promise.all([api(`/forms/${F.id}/recent`).catch(() => []), api('/forms').catch(() => all)]);
      const f = fresh.find((x) => x.id === F.id) || F; if (!$('#fe-stats')) return;
      st.innerHTML = `<div class="fm-stats"><div><b>${f.views}</b><small>views</small></div><div><b>${f.signups}</b><small>signups</small></div><div><b>${f.conversion === null ? '—' : f.conversion + '%'}</b><small>converted</small></div><div><b>${f.pending}</b><small>to confirm</small></div></div>
        <h3 class="fe-h">Latest signups</h3>${rec.length ? rec.map((c) => `<div class="fe-rec"><span>${esc(c.email)}</span><small class="hint">${c.status === 'pending' ? 'waiting to confirm · ' : ''}${esc(ago(c.created_at))}</small></div>`).join('') : '<p class="hint" style="margin:0">Nobody yet. Once the form is on your site, signups show here.</p>'}`;
    }

    // ----- the tabs
    const row = (label, inner, hint) => `<div class="field"><label>${label}</label>${inner}${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    const tx = (k, v, o = {}) => `<input data-f="${k}" value="${esc(v ?? '')}" maxlength="${o.max || 200}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''}>`;
    const chk = (attr, on, label) => `<label class="mx-opt"><input type="checkbox" ${attr} ${on ? 'checked' : ''}> <span>${label}</span></label>`;
    const T = {
      fields() {
        const q = F.fields.map((x, i) => `<div class="fe-q" data-i="${i}"><div class="fe-qh"><span class="fe-grip" aria-hidden="true">${i + 1}</span><input data-q="label" value="${esc(x.label)}" maxlength="60" aria-label="Question"><select data-q="type" aria-label="Type"><option value="text" ${x.type === 'text' ? 'selected' : ''}>Short answer</option><option value="tel" ${x.type === 'tel' ? 'selected' : ''}>Phone</option><option value="textarea" ${x.type === 'textarea' ? 'selected' : ''}>Long answer</option><option value="select" ${x.type === 'select' ? 'selected' : ''}>Dropdown</option><option value="multi" ${x.type === 'multi' ? 'selected' : ''}>Pick several</option><option value="date" ${x.type === 'date' ? 'selected' : ''}>Date</option><option value="checkbox" ${x.type === 'checkbox' ? 'selected' : ''}>Tick box</option></select>
          <button class="small ghost" data-mv="-1" ${i ? '' : 'disabled'} aria-label="Move up">${icon('chevronDown', 14)}</button><button class="small ghost" data-mv="1" ${i < F.fields.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('chevronDown', 14)}</button><button class="small ghost" data-rm aria-label="Remove">${icon('x', 14)}</button></div>
          <div class="fe-qb"><label class="mx-opt" style="margin:0"><input type="checkbox" data-q="required" ${x.required ? 'checked' : ''}> Required</label>${x.type === 'select' || x.type === 'multi' ? `<textarea data-q="options" rows="3" placeholder="One choice per line" aria-label="Choices">${esc((x.options || []).join('\n'))}</textarea>` : ''}<small class="hint">Saved on the contact as <code>${esc(x.key || slug(x.label))}</code>. Use <code>{{${esc(x.key || slug(x.label))}}}</code> in emails.</small></div></div>`).join('');
        return `<div class="field"><label>Add subscribers to</label><select data-f="list_id">${cache.lists.map((l) => `<option value="${l.id}" ${l.id === F.list_id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
          <div class="fe-sec"><h3>Words</h3>${row('Title', tx('title', F.title, { ph: 'e.g. Join our newsletter', max: 120 }))}${row('Short description', `<textarea data-f="description" rows="2" maxlength="400" placeholder="Why should they sign up?">${esc(F.description)}</textarea>`)}${row('Button text', tx('button_text', F.button_text, { max: 40 }))}</div>
          <div class="fe-sec"><h3>What you ask for</h3><div class="fe-q fixed"><div class="fe-qh"><span class="fe-grip">${icon('key', 14)}</span><b>Email address</b><span class="hint">always asked</span></div></div>
          ${chk('data-f="ask_name"', F.ask_name, 'Ask for their <b>first name</b>')}${q}
          <div class="chips" style="margin-top:8px"><span class="hint" style="align-self:center">Add:</span>${FIELD_KINDS.filter((k) => !F.fields.some((x) => x.key === k[0])).map(([id, l]) => `<button type="button" class="chip" data-add="${id}">${icon('plus', 12)} ${l}</button>`).join('')}</div>${F.fields.length >= 8 ? '<div class="hint">That is the most a form can have. Fewer questions means more signups.</div>' : ''}</div>
          <div class="fe-sec"><h3>Permission and tags</h3>${chk('data-consent', !!F.consent_text, 'Ask them to <b>agree</b> with a tick box <span class="hint">(needed in many countries)</span>')}${F.consent_text !== '' ? `<div class="field"><input data-f="consent_text" value="${esc(F.consent_text)}" maxlength="300" aria-label="Agreement wording"></div>` : ''}
          ${row('Tag everyone who signs up with', tx('tags', F.tags, { ph: 'e.g. website, lead', max: 300 }), 'Tags help you group contacts later, and can start an automation (such as a welcome series).')}</div>
          <div class="fe-sec"><h3>Alerts</h3>${chk('data-f="notify"', F.notify, '<b>Email me</b> every time someone fills this in <span class="hint">(best for demo, quote and contact forms)</span>')}${F.notify ? (set.alert_email ? `<div class="hint">Sent to ${esc(set.alert_email)} from your first working sending account.</div>` : '<div class="hint" style="color:var(--warn)">Add your email under <b>Settings → General → Notifications</b> first, or nothing can be sent.</div>') : ''}</div>
          <div class="fe-sec"><h3>Confirmation</h3>${chk('data-f="double_optin"', F.double_optin, '<b>Send a confirmation email first</b> (double opt-in). Recommended: it stops fake and mistyped addresses and protects your sending reputation.')}${F.double_optin ? '<div class="hint">Edit that email in the <a href="#" data-goto="email">Confirmation</a> tab.</div>' : '<div class="hint">People are added to your list straight away.</div>'}</div>`;
      },
      design() {
        const s = F.style;
        return `<div class="fe-sec"><h3>Start from a look</h3><div class="fe-pre">${Object.entries(PRESETS).map(([k, [n, v]]) => `<button type="button" class="fe-sw" data-pre="${k}" title="${esc(n)}"><span style="background:${v.bg || '#fff'};color:${v.text};border:1px solid #cbd5e1"><i style="background:${v.accent}"></i>Aa</span><small>${esc(n)}</small></button>`).join('')}</div></div>
          <div class="fe-sec"><h3>Colours</h3><div class="fe-cols"><label>Button and focus<input type="color" data-s="accent" value="${esc(s.accent)}"></label><label>Text<input type="color" data-s="text" value="${esc(s.text)}"></label><label>Background<input type="color" data-s="bg" value="${esc(s.bg || lastBg)}" ${s.bg ? '' : 'disabled'}></label></div>
          ${chk('data-transparent', !s.bg, 'No box: let the page behind the form show through')}${chk('data-s="border"', s.border, 'Soft shadow around the box')}</div>
          <div class="fe-sec"><h3>Shape</h3><div class="two">${row('Corners', `<input type="range" min="0" max="30" data-s="radius" value="${s.radius}" aria-label="Corner roundness">`)}${row('Width', `<input type="range" min="280" max="720" step="10" data-s="width" value="${s.width}" aria-label="Width"><div class="hint" id="fe-wv">${s.width}px at most</div>`)}</div>
          <div class="two">${row('Font', `<select data-s="font">${[['system', 'Clean (your device’s font)'], ['serif', 'Classic serif'], ['rounded', 'Friendly rounded'], ['mono', 'Typewriter']].map(([v, l]) => `<option value="${v}" ${s.font === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}${row('Text alignment', `<select data-s="align"><option value="left" ${s.align === 'left' ? 'selected' : ''}>Left</option><option value="center" ${s.align === 'center' ? 'selected' : ''}>Centre</option></select>`)}</div>
          ${row('Layout', `<select data-s="layout"><option value="stacked" ${s.layout === 'stacked' ? 'selected' : ''}>One under the other</option><option value="inline" ${s.layout === 'inline' ? 'selected' : ''}>Email and button side by side</option></select>`, s.layout === 'inline' && (F.ask_name || F.fields.length || F.consent_text) ? 'Side by side only works when the form asks for the email alone. Yours has more questions, so it stays stacked.' : '')}
          ${chk('data-s="labels"', s.labels, 'Show a small label above each box (otherwise the hint sits inside the box)')}</div>`;
      },
      after() {
        return `<div class="fe-sec"><h3>When they sign up</h3>${row('Thank-you message', `<textarea data-f="success_message" rows="2" maxlength="300">${esc(F.success_message)}</textarea>`, F.double_optin ? 'Tell them to check their inbox for the confirmation email.' : '')}
          ${row('Or send them to a page <span class="hint">(optional)</span>', tx('redirect_url', F.redirect_url, { ph: 'https://yoursite.com/thanks', max: 500 }), 'If you set a page, it is used instead of the message.')}</div>
          ${F.double_optin ? `<div class="fe-sec"><h3>When they click the confirmation link</h3>${row('Message on the confirmed page', `<input data-f="confirmed_message" value="${esc(F.confirmed_message)}" maxlength="300">`)}${row('Or send them to a page <span class="hint">(optional)</span>', tx('confirmed_url', F.confirmed_url, { ph: 'https://yoursite.com/welcome', max: 500 }))}</div>` : ''}
          <div class="fe-sec"><h3>Welcome email</h3><p class="hint" style="margin:0">Want a welcome email or a short series sent to new subscribers? Create an <a href="#/automations">automation</a> that starts when someone joins <b>${esc(listName(F.list_id))}</b>${F.tags ? ' or gets the tag <b>' + esc(F.tags.split(',')[0]) + '</b>' : ''}.</p></div>`;
      },
      email() {
        if (!F.double_optin) return `<div class="card"><p style="margin:0">The confirmation email is off, so new subscribers are added to your list straight away.</p><p><button id="fe-turn">Turn on confirmation emails</button></p></div>`;
        const ac = F.style.accent;
        return `${row('Send it from', `<select data-f="account_id"><option value="">Choose an account…</option>${accounts.map((a) => `<option value="${a.id}" ${a.id == F.account_id ? 'selected' : ''}>${esc(a.name)} — ${esc(a.from_email || '')}</option>`).join('')}</select>`, F.account_id ? '' : '<span style="color:var(--err)">Choose an account, or the confirmation cannot be sent.</span>')}
          ${row('Subject', tx('confirm_subject', F.confirm_subject, { max: 150 }))}${row('Message', `<textarea data-f="confirm_intro" rows="3" maxlength="600">${esc(F.confirm_intro)}</textarea>`)}${row('Button text', tx('confirm_button', F.confirm_button, { max: 40 }))}
          <label>How it looks</label><div class="fe-mail"><div class="hint">Subject: ${esc(F.confirm_subject)}</div><p>Hi Sam,</p><p>${esc(F.confirm_intro).replace(/\n/g, '<br>')}</p><p style="text-align:center"><span class="fe-mb" style="background:${esc(ac)}">${esc(F.confirm_button)}</span></p><p class="hint">If you didn’t ask for this, just ignore this email — you won’t be subscribed.</p></div>
          <p class="hint">The button colour follows your form’s button colour. The links expire after 7 days.</p>`;
      },
      share() {
        return `${localhost(base) ? localWarn('this link and QR code') : ''}
          ${F.status === 'off' ? `<div class="fm-warn" role="note">${icon('alert')}<span>The form is <b>off</b>, so visitors see “Signups are closed”. Turn it on at the top of this page.</span></div>` : ''}
          <p class="hint" style="margin-top:0">Make a link and a QR code for each place you will share this form. When someone signs up, MailPilot remembers where they came from, so you can see which place brings the most people.</p>
          <label>Where will you share it?</label><div class="chips" id="sh-ch">${CHANNELS.map(([k, l]) => `<button type="button" class="chip ${shareSrc === k ? 'on' : ''}" aria-pressed="${shareSrc === k}" data-src="${k}">${l}</button>`).join('')}</div>
          ${shareSrc === 'custom' ? row('Name this place', `<input id="sh-custom" maxlength="40" value="${esc(shareCustom)}" placeholder="e.g. lekki-market-stand">`, 'Letters, numbers and dashes. This is the name your results will show.') : ''}
          <div class="field" style="margin-top:12px"><label>Your link</label><div class="row" style="gap:6px"><input id="sh-link" readonly style="flex:1"><button class="primary" id="sh-copy">Copy</button><a class="btn" id="sh-open" target="_blank" rel="noopener">Open</a></div></div>
          <div class="card" style="text-align:center"><div id="sh-qr" style="display:inline-block;width:240px;max-width:100%;background:#fff;border-radius:6px"></div><div class="hint" style="margin:6px 0">Point a phone camera at it to open the form.</div>
            <div class="row" style="gap:6px;justify-content:center;flex-wrap:wrap"><button id="sh-png">Picture (PNG)</button><button id="sh-svg">Sharp file (SVG, for printing)</button><button id="sh-print">Print a sign</button></div>
            <div class="hint" style="margin-top:8px">Make a different QR code for each place, so the results stay separate. Test it with your own phone before printing.</div></div>
          <h3 class="fe-h">Where your signups come from</h3><div id="sh-src" class="hint">Loading…</div>`;
      },
      embed() {
        const kinds = [['inline', 'On a page', 'The form appears right where you paste the code, and grows to fit.'], ['popup', 'Pop-up', 'Shows over the page when you choose. Anyone who closes it is not asked again for 2 weeks.'], ['link', 'Link', 'A page of its own to share anywhere: social bio, email signature, QR code.'], ['html', 'Plain HTML', 'Your own design: paste a basic form and style it yourself.']];
        return `${localhost(base) ? localWarn('these') : ''}
          ${F.status === 'off' ? `<div class="fm-warn" role="note">${icon('alert')}<span>The form is <b>off</b>, so visitors see “Signups are closed”. Turn it on at the top of this page.</span></div>` : ''}
          <div class="fm-tpls" id="fe-kinds">${kinds.map(([k, l, d]) => `<button type="button" class="fm-tpl ${k === embedKind ? 'on' : ''}" data-kind="${k}"><b>${l}</b><small>${d}</small></button>`).join('')}</div>
          ${embedKind === 'popup' ? row('Show it', `<select id="fe-trig" aria-label="When the pop-up shows">${[['delay', 'After a wait'], ['scroll', 'Part-way down the page'], ['exit', 'When they are about to leave'], ['click', 'When they click a button']].map(([v, l]) => `<option value="${v}" ${v === popupTrig ? 'selected' : ''}>${l}</option>`).join('')}</select>`) + (popupTrig === 'delay' ? row('Wait', `<input type="number" min="0" max="120" id="fe-delay" value="${popupDelay}" style="width:90px" aria-label="Seconds to wait"> seconds <span class="hint">30 or more lets people read first</span>`) : popupTrig === 'scroll' ? row('Scrolled', `<input type="number" min="5" max="95" id="fe-scroll" value="${popupScroll}" style="width:90px" aria-label="Percent of the page scrolled"> % of the page`) : popupTrig === 'exit' ? '<p class="hint">Phones cannot tell when someone is leaving, so there it shows half-way down the page.</p>' : '<p class="hint">A “Sign up” button appears where you paste the code.</p>') : ''}
          <div class="field"><label>${embedKind === 'link' ? 'Your link' : 'Paste this on your website'}</label><textarea id="fe-code" readonly rows="${embedKind === 'html' ? 10 : 3}"></textarea><div class="row" style="margin-top:6px"><button class="primary" id="fe-copy">Copy</button>${embedKind === 'link' ? `<a class="btn" href="${esc(base)}/f/${esc(F.ref)}" target="_blank" rel="noopener">Open</a>` : ''}</div></div>
          <div class="hint">${{ inline: 'Works on any site that lets you paste HTML: WordPress (Custom HTML block), Wix (Embed), Squarespace (Code block), Shopify, Webflow, or plain HTML.', popup: 'Paste it once, near the end of the page, or in your site’s footer to cover every page.', link: 'Anyone with the link can sign up. Turn the form off to stop signups.', html: 'This sends visitors to your thank-you message or page after signup. Spam protection still applies on our side.' }[embedKind]}</div>`;
      },
    };
    const embedCode = () => {
      const u = `${base}/f/${F.ref}`;
      if (embedKind === 'link') return u;
      if (embedKind === 'popup') return `<script src="${base}/f/embed.js" data-form="${F.ref}" data-mode="popup"${popupTrig === 'delay' ? ` data-delay="${popupDelay}"` : popupTrig === 'scroll' ? ` data-trigger="scroll" data-scroll="${popupScroll}"` : ` data-trigger="${popupTrig}"`}></script>`;
      if (embedKind === 'inline') return `<script src="${base}/f/embed.js" data-form="${F.ref}"></script>`;
      const inputs = [F.ask_name && '  <input type="text" name="first_name" placeholder="First name">', ...F.fields.map((x) => (x.type === 'textarea' ? `  <textarea name="${x.key}" rows="4" placeholder="${esc(x.label)}"${x.required ? ' required' : ''}></textarea>` : x.type === 'date' ? `  <label>${esc(x.label)} <input type="date" name="${x.key}"${x.required ? ' required' : ''}></label>` : x.type === 'multi' ? (x.options || []).map((o) => `  <label><input type="checkbox" name="${x.key}" value="${esc(o)}"> ${esc(o)}</label>`).join('\n') : x.type === 'select' ? `  <select name="${x.key}"${x.required ? ' required' : ''}><option value="">${esc(x.label)}</option>${(x.options || []).map((o) => `<option>${esc(o)}</option>`).join('')}</select>` : x.type === 'checkbox' ? `  <label><input type="checkbox" name="${x.key}" value="Yes"${x.required ? ' required' : ''}> ${esc(x.label)}</label>` : `  <input type="${x.type === 'tel' ? 'tel' : 'text'}" name="${x.key}" placeholder="${esc(x.label)}"${x.required ? ' required' : ''}>`)), '  <input type="email" name="email" placeholder="Your email" required>', F.consent_text && `  <label><input type="checkbox" name="consent" value="1" required> ${esc(F.consent_text)}</label>`].filter(Boolean);
      return `<form action="${u}" method="post">\n${inputs.join('\n')}\n  <button type="submit">${esc(F.button_text)}</button>\n</form>`;
    };

    // ----- share links and QR codes: one tagged link per place, so the results show which place works
    const CHANNELS = [['website', 'Website'], ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['whatsapp', 'WhatsApp'], ['x', 'X (Twitter)'], ['linkedin', 'LinkedIn'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['email-signature', 'Email signature'], ['newsletter', 'Newsletter'], ['flyer', 'Flyer or poster'], ['event', 'Event'], ['sms', 'SMS'], ['custom', 'Something else…']];
    const tidy = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40);   // the same tidying the server does
    const shareTag = () => (shareSrc === 'custom' ? tidy(shareCustom) : shareSrc);
    const shareLink = () => `${base}/f/${F.ref}${shareTag() ? '?src=' + shareTag() : ''}`;
    const fileOf = () => `${slug(F.name) || 'signup-form'}-${shareTag() || 'link'}-qr`;
    const save1 = (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
    async function paintShare() {
      const el = $('#sh-link'); if (!el) return;
      const link = shareLink(); el.value = link; $('#sh-open').href = link + (link.includes('?') ? '&' : '?') + 'preview=1';          // opening it from here is not counted as a visit
      try { $('#sh-qr').innerHTML = qrSvg(link, { size: 240, label: `QR code to sign up: ${F.name}` }); } catch (e) { $('#sh-qr').innerHTML = `<p class="hint" style="padding:12px">${esc(e.message)}</p>`; }
      const fresh = await api('/forms').catch(() => all), f = fresh.find((x) => x.id === F.id) || F, box = $('#sh-src'); if (!box) return;
      const name = (s) => (s ? esc((CHANNELS.find(([k]) => k === s) || [0, s])[1]) : 'The plain link, or a form pasted on a website');
      box.innerHTML = f.by_source?.length
        ? `<table style="width:100%"><tr><th style="text-align:left">Place</th><th>Visits</th><th>Signups</th><th>Signed up</th></tr>${f.by_source.map((r) => `<tr><td>${name(r.source)}</td><td style="text-align:center">${r.views}</td><td style="text-align:center"><b>${r.signups}</b></td><td style="text-align:center">${r.conversion == null ? '—' : r.conversion + '%'}</td></tr>`).join('')}</table><p class="hint" style="margin:6px 0 0">A visit is counted when the form page opens. “Signed up” is the share of visits that ended in a signup.</p>`
        : 'Nothing yet. Share a link above, and the numbers appear here.';
    }
    const printSign = () => {
      const link = shareLink(), w = window.open('', '_blank');
      if (!w) return toast('Your browser blocked the new window. Allow pop-ups for this page, then try again.');
      w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(F.name)}: sign</title><style>body{font-family:system-ui,Arial,sans-serif;text-align:center;margin:0;padding:40px;color:#111}h1{font-size:40px;margin:0 0 6px}p{font-size:22px;margin:6px 0}.u{font-size:15px;color:#555;word-break:break-all}svg{width:min(520px,80vw);height:auto;margin:18px auto;display:block}</style><h1>${esc(F.title || F.name)}</h1><p>Scan with your phone to sign up</p>${qrSvg(link, { size: 520, label: 'QR code' })}<p class="u">${esc(link)}</p>`);
      w.document.close(); setTimeout(() => w.print(), 400);
    };

    function draw() {
      const pane = $('#fe-pane'); if (!pane) return;
      pane.innerHTML = T[tab]();
      $$('#fe-tabs .tab').forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', b.dataset.tab === tab); });
      paintBits();
      $$('.field', pane).forEach((w) => { const l = w.querySelector(':scope > label'), c = w.querySelector('input,select,textarea'); if (l && c && !l.contains(c) && !c.getAttribute('aria-label')) c.setAttribute('aria-label', l.textContent.trim()); });
      if (tab === 'share') paintShare();
    }

    // ----- one place for every edit
    const pane = $('#fe-pane');
    const val = (el) => (el.type === 'checkbox' ? el.checked : el.type === 'range' || el.type === 'number' ? Number(el.value) : el.value);
    pane.addEventListener('input', (e) => {
      const el = e.target;
      if (el.id === 'sh-custom') { shareCustom = el.value; return paintShare(); }
      if (el.dataset.f) { const k = el.dataset.f; F[k] = k === 'list_id' || k === 'account_id' ? (el.value ? +el.value : null) : val(el); if (['ask_name', 'double_optin', 'list_id', 'account_id'].includes(k) && el.type !== 'range') return changed(true); return changed(); }
      if (el.dataset.s) { const k = el.dataset.s; F.style[k] = val(el); if (k === 'bg') lastBg = el.value; if (k === 'width') { const w = $('#fe-wv'); if (w) w.textContent = el.value + 'px at most'; } return changed(k === 'layout'); }
      if (el.id === 'fe-trig') { popupTrig = el.value; return draw(); }
      if (el.id === 'fe-scroll') { popupScroll = Math.max(5, Math.min(95, +el.value || 50)); return paintBits(); }
      if (el.id === 'fe-delay') { popupDelay = Math.max(0, Math.min(120, +el.value || 0)); return paintBits(); }
      const qd = el.closest('[data-i]'); if (qd && el.dataset.q) {
        const x = F.fields[+qd.dataset.i], k = el.dataset.q;
        const prev = x.label;
        if (k === 'options') x.options = el.value.split('\n').map((o) => o.trim()).filter(Boolean); else if (k === 'required') x.required = el.checked; else x[k] = el.value;
        if (k === 'label' && x.key === slug(prev) && !['last_name', 'phone', 'company'].includes(x.key)) x.key = slug(el.value) || x.key;
        if (k === 'type') { if ((el.value === 'select' || el.value === 'multi') && !(x.options || []).length) x.options = ['Option 1', 'Option 2']; return changed(true); }
        return changed();
      }
    });
    pane.addEventListener('change', (e) => { const el = e.target; if (el.dataset.consent !== undefined) { F.consent_text = el.checked ? 'I agree to receive emails and understand I can unsubscribe at any time.' : ''; changed(true); } else if (el.dataset.transparent !== undefined) { F.style.bg = el.checked ? '' : lastBg || '#ffffff'; changed(true); } else if (el.type === 'color' || el.tagName === 'SELECT' || el.type === 'range') { } });
    pane.addEventListener('click', guard(async (e) => {
      const t = e.target;
      const add = t.closest('[data-add]'); if (add) { const kind = FIELD_KINDS.find((k) => k[0] === add.dataset.add); const x = { required: false, ...structuredClone(kind[2]) }; if (!x.key) x.key = slug(x.label); let n = 2; const base0 = x.key; while (F.fields.some((y) => y.key === x.key)) x.key = base0 + '_' + n++; if (F.fields.length >= 8) return toast('A form can have up to 8 extra questions.', true); F.fields.push(x); return changed(true); }
      const rm = t.closest('[data-rm]'); if (rm) { F.fields.splice(+rm.closest('[data-i]').dataset.i, 1); return changed(true); }
      const mv = t.closest('[data-mv]'); if (mv) { const i = +mv.closest('[data-i]').dataset.i, j = i + +mv.dataset.mv; [F.fields[i], F.fields[j]] = [F.fields[j], F.fields[i]]; return changed(true); }
      const pre = t.closest('[data-pre]'); if (pre) { const v = PRESETS[pre.dataset.pre][1]; Object.assign(F.style, { bg: v.bg, text: v.text, accent: v.accent, border: v.border }); if (v.bg) lastBg = v.bg; return changed(true); }
      const gt = t.closest('[data-goto]'); if (gt) { e.preventDefault(); tab = gt.dataset.goto; return draw(); }
      if (t.id === 'fe-turn') { F.double_optin = true; if (!F.account_id) F.account_id = sendable[0]?.id || null; return changed(true); }
      const sc = t.closest('[data-src]'); if (sc) { shareSrc = sc.dataset.src; return draw(); }
      if (t.id === 'sh-copy') return copy($('#sh-link').value, 'Link copied. Paste it where you want people to sign up.');
      if (t.id === 'sh-svg') return save1(fileOf() + '.svg', new Blob([qrSvg(shareLink(), { size: 1024, label: `QR code to sign up: ${F.name}` })], { type: 'image/svg+xml' }));
      if (t.id === 'sh-png') {
        const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'); x.fillStyle = '#ffffff'; x.fillRect(0, 0, 1024, 1024); x.drawImage(img, 0, 0, 1024, 1024); c.toBlob((b) => b && save1(fileOf() + '.png', b), 'image/png'); };
        img.onerror = () => toast('Could not make the picture. Download the SVG instead.');
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvg(shareLink(), { size: 1024 })); return;
      }
      if (t.id === 'sh-print') return printSign();
      const kd = t.closest('[data-kind]'); if (kd) { embedKind = kd.dataset.kind; return draw(); }
      if (t.id === 'fe-copy') return copy($('#fe-code').value, 'Copied. Now paste it into your website.');
    }));
    $('#fe-code', pane)?.addEventListener('focus', (e) => e.target.select());
    pane.addEventListener('focusin', (e) => { if (e.target.id === 'fe-code') e.target.select(); });
    $('#fe-tabs').onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; history.replaceState(null, '', `#/form/${F.id}/${tab}`); draw(); };
    $('#fe-name').addEventListener('input', (e) => { F.name = e.target.value; $('#fe-h1').textContent = F.name; changed(); });
    $('#fe-on').onclick = () => { F.status = F.status === 'off' ? 'on' : 'off'; changed(); toast(F.status === 'off' ? 'Form turned off. Visitors will see “Signups are closed”.' : 'Form is on.'); if (tab === 'embed') draw(); };
    $('#fe-dev').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; device = b.dataset.d; $$('#fe-dev button').forEach((x) => x.classList.toggle('on', x === b)); $('#fe-fr').className = 'fe-frame ' + device; };

    draw(); refreshPreview(); paintStats();
  };
}
