// The Contacts screen: a table with search, filters, saved views and a choice of columns, a side panel of lists,
// segments and tags, and doing things to selected people (also across pages) without leaving the page.
import { createMenu, createAsk } from './ui.js';
import { icon } from './icons.js';

/** Shared with the inbox, so a contact can be opened from a message. Filled in when the app starts. */
export const contactTools = {};

const hue = (s) => [...String(s || '?')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 7;
/** Round initials for a person, coloured from the data palette so the same person always looks the same. */
export function personAvatar(esc, name, email, cls = '') {
  const t = String(name || email || '?').replace(/[<>"'@.]/g, ' ').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
  return `<span class="crm-av t${hue(String(email || name).toLowerCase()) + 1} ${cls}" aria-hidden="true">${esc(t)}</span>`;
}

export function initContacts(h) {
  const { $, $$, esc, debounce, toast, guard, api, modal, main, cache, loadRefs, switchClient, editContact, importModal, segmentModal, views, store, ws, clients } = h;
  const SIZES = [25, 50, 100];
  const num = (n) => Number(n || 0).toLocaleString();
  const me = () => (clients().find((c) => String(c.id) === ws()) || {}).name || 'this client';
  const narrow = () => innerWidth <= 900;

  const ask = createAsk({ modal, esc, $ }), menu = createMenu();
  const memory = {};                        // where you were, per client, so saving a contact does not lose your filters

  // a window that slides in from the side, so the table stays in view behind it
  const asDrawer = () => $('#modal-root').lastElementChild?.classList.add('drawer');
  const openContact = (c) => { editContact(c); asDrawer(); };
  contactTools.open = openContact;

  // Choose whether people on a list can pick it on the page their unsubscribe link opens, so they can leave one list without leaving everything.
  function prefModal(l, done) {
    const m = modal(`<h2>Preference centre: ${esc(l.name)}</h2>
      <p class="hint">When this is on, people on the list see it on the page their unsubscribe link opens, and can <b>keep it or leave it</b> without leaving your other emails. That means fewer people unsubscribing from everything.</p>
      <label class="mx-opt"><input type="checkbox" id="pf-on" ${l.public ? 'checked' : ''}> <span>Let people choose to stay on this list or leave it</span></label>
      <div class="field"><label>The name they see <span class="hint">(leave empty to use “${esc(l.name)}”)</span></label><input id="pf-name" maxlength="80" value="${esc(l.public_name || '')}" placeholder="e.g. Our weekly newsletter"></div>
      <div class="field"><label>One line about it <span class="hint">(optional)</span></label><input id="pf-about" maxlength="300" value="${esc(l.public_about || '')}" placeholder="e.g. The best stories of the week, every Friday"></div>
      <p class="hint">${l.optouts ? `<b>${l.optouts}</b> ${l.optouts === 1 ? 'person has' : 'people have'} left this list through the preference centre. They stay in your contacts but are not emailed through this list.` : 'Nobody has left this list through the preference centre yet.'}</p>
      <div class="row"><button class="primary" id="pf-save">Save</button><button id="pf-x">Cancel</button></div>`);
    $('#pf-x', m.el).onclick = m.close;
    $('#pf-save', m.el).onclick = guard(async () => {
      await api('/lists/' + l.id, 'PUT', { public: $('#pf-on', m.el).checked, public_name: $('#pf-name', m.el).value, public_about: $('#pf-about', m.el).value });
      m.close(); toast('Saved'); await loadRefs(); await done();
    });
  }

  views.contacts = async () => {
    const wsId = ws(), saved = memory[wsId] || {};
    const st = { q: '', list: '', status: '', tag: '', country: '', page: 1, ...saved, sort: store.get('ctSort', ''), size: SIZES.includes(store.get('ctSize', 50)) ? store.get('ctSize', 50) : 50, all: false };
    const sel = new Set();
    let rows = [], total = 0, grand = 0, tags = [], allTags = false, busy = 0, countries = [], filtersOpen = false, pop = null;
    let railOpen = narrow() ? false : store.get('ctRail', true);
    const closed = store.get('ctClosed', {});
    const filt = () => ({ q: st.q, list: st.list, status: st.status, tag: st.tag, country: st.country });
    const filtering = () => !!(st.q || st.list || st.status || st.tag || st.country);
    const cname = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch { return code; } };
    const curList = () => cache.lists.find((l) => l.id == st.list);
    const picked = () => (st.all ? total : sel.size);
    const clearSel = () => { sel.clear(); st.all = false; };

    main.innerHTML = `<div class="crm">
      <div class="page-head"><div><h1>Contacts</h1><p class="sub">People <b>${esc(me())}</b> can email. Unsubscribes are handled automatically.</p></div>
        <div class="row"><a class="btn" id="c-exp" href="#" title="Download the contacts you are looking at, as a CSV file">${icon('download')} Export</a><button id="c-imp">${icon('upload')} Import</button><button class="primary" id="c-add">${icon('plus')} Add contact</button></div></div>
      <div class="crm-layout ${railOpen ? '' : 'norail'}" id="crm-layout">
        <aside class="crm-rail" id="ct-side" aria-label="Lists, segments and tags"></aside>
        <section class="crm-main">
          <div class="crm-views" id="c-views" role="tablist" aria-label="Views"></div>
          <div class="crm-tools">
            <button type="button" class="icon" id="c-rail" aria-controls="ct-side" aria-expanded="${railOpen}" aria-label="Show or hide lists, segments and tags" title="Lists, segments and tags">${icon('sidebar')}</button>
            <span class="crm-search">${icon('search')}<input id="c-q" type="search" placeholder="Search email, name or tag…" aria-label="Search contacts" value="${esc(st.q)}"></span>
            <button type="button" id="c-fbtn" aria-expanded="false" aria-controls="c-filters">${icon('filter')} Filter<span class="crm-count" id="c-fn" hidden></span></button>
            <span class="grow"></span>
            <select id="c-sort" aria-label="Sort by"><option value="">Newest first</option><option value="oldest">Oldest first</option><option value="email">Email A–Z</option><option value="name">Name A–Z</option><option value="score">Most engaged first</option></select>
            <button type="button" id="c-cols" aria-haspopup="true">${icon('list')} Columns</button>
          </div>
          <div class="crm-filters" id="c-filters" hidden>
            <label>Status<select id="c-st"><option value="">Any status</option><option>subscribed</option><option>unsubscribed</option><option>bounced</option></select></label>
            <label>List<select id="c-list"></select></label>
            <label>Tag<select id="c-tag"></select></label>
            <label id="c-cwrap" hidden>Country<select id="c-country"></select></label>
          </div>
          <div id="ct-head"></div>
          <div id="ct-bar" class="crm-bulk" hidden role="toolbar" aria-label="Selected contacts"></div>
          <div id="ct-body" aria-live="polite"><div class="crm-wrap crm-loading" aria-busy="true" aria-label="Loading contacts">${'<div class="crm-skel"><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton"></span></div>'.repeat(8)}</div></div>
        </section></div></div>`;
    $('#c-sort').value = st.sort;
    $('#c-st').value = st.status;

    // ---------- side panel: lists, segments, tags
    function paintSide() {
      const side = $('#ct-side'); if (!side) return;
      const item = (attrs, name, n, title, on, more = '') => `<div class="crm-item ${on ? 'on' : ''}" ${attrs}><button type="button" class="crm-pick" aria-pressed="${on}" title="${esc(title)}"><span class="crm-name">${esc(name)}</span><span class="crm-n">${num(n)}</span></button>${more}</div>`;
      const li = (l) => item(`data-id="${l.id}"`, l.name, l.subscribed, `${l.name}: ${num(l.subscribed)} subscribed of ${num(l.total)}. Double-click to rename.`, st.list == l.id,
        `<button type="button" class="crm-more" data-listmenu="${l.id}" aria-label="Options for ${esc(l.name)}" title="Rename, merge, export, delete">${icon('more', 14)}</button>`);
      const sec = (key, label, action, body) => `<div class="crm-sec"><div class="crm-h"><button type="button" class="crm-fold" data-sec="${key}" aria-expanded="${!closed[key]}">${icon(closed[key] ? 'chevronRight' : 'chevronDown', 13)} ${label}</button>${action}</div><div ${closed[key] ? 'hidden' : ''}>${body}</div></div>`;
      const shownTags = allTags ? tags : tags.slice(0, 8);
      side.innerHTML = item('data-all="1"', 'All contacts', grand, 'Everyone', !st.list && !st.tag)
        + sec('lists', 'Lists', `<button type="button" class="crm-add" id="ct-newlist" aria-label="Make a new list" title="Make a new list">${icon('plus', 14)}</button>`,
          cache.lists.map(li).join('') || '<p class="hint">No lists yet. Import contacts or make one.</p>')
        + sec('segments', 'Segments', `<button type="button" class="crm-add" id="c-newseg" aria-label="Make a new segment" title="Segments are groups that update themselves">${icon('plus', 14)}</button>`,
          cache.segments.map((g) => item(`data-seg="${g.id}"`, g.name, g.count, 'Open this segment', false)).join('') || '<p class="hint">None yet, e.g. “opened in the last 30 days”.</p>')
        + sec('tags', 'Tags', '',
          shownTags.map((t) => item(`data-tag="${esc(t.tag)}"`, t.tag, t.count, 'Show people with this tag', st.tag.toLowerCase() === t.tag.toLowerCase())).join('')
          + (tags.length > 8 ? `<button type="button" class="link" data-moretags="1">${allTags ? 'Show fewer' : `Show all ${tags.length} tags`}</button>` : '')
          || '<p class="hint">No tags yet. Tags group contacts, e.g. vip or customer.</p>');
    }

    // ---------- views: the built-in ones and your own, kept in this browser for this client
    const BUILT = [['All', {}], ['Subscribed', { status: 'subscribed' }], ['Unsubscribed', { status: 'unsubscribed' }], ['Bounced', { status: 'bounced' }]];
    const myViews = () => store.get('ctViews.' + wsId, []);
    const same = (v) => ['q', 'list', 'status', 'tag', 'country'].every((k) => String(v[k] || '') === String(st[k] || ''));
    function paintViews() {
      const own = myViews(), box = $('#c-views'); if (!box) return;
      const tab = (label, on, attrs) => `<button type="button" role="tab" class="tab ${on ? 'on' : ''}" aria-selected="${on}" ${attrs}>${esc(label)}</button>`;
      const isOwn = own.findIndex(same), isBuilt = BUILT.findIndex(([, f]) => same(f));
      box.innerHTML = BUILT.map(([l, f], i) => tab(l, isOwn < 0 && i === isBuilt, `data-built="${i}"`)).join('')
        + own.map((v, i) => `<span class="crm-view">${tab(v.name, i === isOwn, `data-own="${i}"`)}<button type="button" class="crm-more" data-viewmenu="${i}" aria-label="Options for the view ${esc(v.name)}">${icon('more', 14)}</button></span>`).join('')
        + (filtering() && isOwn < 0 && isBuilt < 0 ? `<button type="button" class="link crm-saveview" data-saveview="1">${icon('plus', 14)} Save view</button>` : '');
    }
    function applyFilters(f, sort) {
      Object.assign(st, { q: '', list: '', status: '', tag: '', country: '' }, f, { page: 1 });
      if (sort !== undefined) { st.sort = sort; store.set('ctSort', sort); $('#c-sort').value = sort; }
      $('#c-q').value = st.q; $('#c-st').value = st.status; clearSel(); return load();
    }
    const saveView = guard(async () => {
      const name = await ask({ title: 'Save this view', label: 'View name', ok: 'Save view', max: 40, help: 'Keeps the current search, filters, sort and columns for this client, on this device.' });
      if (!name) return;
      store.set('ctViews.' + wsId, [...myViews(), { name, ...filt(), sort: st.sort, cols: cols() }]);
      toast('View “' + name + '” saved'); paintViews();
    });

    // ---------- columns
    const BASE_COLS = [['lists', 'Lists'], ['tags', 'Tags'], ['location', 'Location'], ['phone', 'Mobile'], ['score', 'Score'], ['status', 'Status'], ['added', 'Added'], ['source', 'Signed up from']];
    const fieldNames = () => [...new Set(rows.flatMap((r) => Object.keys(r.fields || {})))].slice(0, 30);
    const allCols = () => [...BASE_COLS, ...fieldNames().map((f) => ['f:' + f, f.replace(/_/g, ' ')])];
    const cols = () => store.get('ctCols.' + wsId, null) || ['lists', 'tags', ...(rows.some((r) => r.country) ? ['location'] : []), 'score', 'status'];
    const closePop = () => { pop?.remove(); pop = null; };
    function columnsPop(anchor) {
      if (pop) return closePop();
      const on = new Set(cols());
      pop = document.createElement('div'); pop.className = 'pop crm-pop';
      pop.innerHTML = `<div class="pop-head">Show columns</div>${allCols().map(([k, l]) => `<label class="pop-item"><input type="checkbox" value="${esc(k)}" ${on.has(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}<button type="button" class="pop-item" data-reset="1">${icon('refresh', 14)} Back to the usual columns</button>`;
      document.body.append(pop);
      const r = anchor.getBoundingClientRect();
      pop.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - pop.offsetHeight - 8)) + 'px';
      pop.style.left = Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)) + 'px';
      pop.onclick = (e) => { e.stopPropagation(); if (e.target.closest('[data-reset]')) { store.set('ctCols.' + wsId, null); closePop(); paintBody(); } };
      pop.onchange = () => { const picks = new Set($$('input:checked', pop).map((x) => x.value)); store.set('ctCols.' + wsId, allCols().map((c) => c[0]).filter((k) => picks.has(k))); paintBody(); };
      pop.querySelector('input')?.focus();
    }

    // ---------- filters and the line above the table (which filters are on, and what you can do with the list)
    function paintFilters() {
      $('#c-list').innerHTML = '<option value="">Any list</option>' + cache.lists.map((l) => `<option value="${l.id}" ${l.id == st.list ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
      $('#c-tag').innerHTML = '<option value="">Any tag</option>' + tags.map((t) => `<option value="${esc(t.tag)}" ${t.tag.toLowerCase() === st.tag.toLowerCase() ? 'selected' : ''}>${esc(t.tag)} (${t.count})</option>`).join('');
      $('#c-cwrap').hidden = !countries.length && !st.country;
      $('#c-country').innerHTML = '<option value="">Any country</option>' + countries.map((x) => `<option value="${esc(x.country)}" ${x.country === st.country ? 'selected' : ''}>${esc(cname(x.country))} (${x.n})</option>`).join('');
      const n = [st.list, st.status, st.tag, st.country].filter(Boolean).length;
      $('#c-fn').hidden = !n; $('#c-fn').textContent = n;
    }
    function paintHead() {
      const l = curList(), chips = [];
      const chip = (key, label, value) => chips.push(`<button type="button" class="crm-chip" data-drop="${key}" title="Remove this filter">${label}: <b>${esc(value)}</b> ${icon('x', 12)}</button>`);
      if (st.list && l) chip('list', 'List', l.name);
      if (st.tag) chip('tag', 'Tag', st.tag);
      if (st.status) chip('status', 'Status', st.status);
      if (st.country) chip('country', 'Country', cname(st.country));
      if (st.q) chip('q', 'Search', st.q);
      $('#ct-head').innerHTML = chips.length
        ? `<div class="crm-active">${chips.join('')}<button type="button" class="link" id="c-clear">Show everyone</button><span class="grow"></span>${l ? `<button type="button" class="small" id="hd-rename">${icon('edit', 14)} Rename list</button><button type="button" class="small" id="hd-pref" title="Let people choose to stay on this list or leave it, without leaving everything">${icon('bell', 14)} Preference centre${l.public ? ' · on' : ''}</button><button type="button" class="small" id="hd-ins">${icon('analytics', 14)} Insights</button>` : ''}</div>` : '';
    }

    // ---------- selection bar
    function paintBar() {
      const n = picked(), bar = $('#ct-bar'); bar.hidden = !n;
      if (!n) return;
      const pageAll = rows.length && rows.every((r) => sel.has(r.id));
      const b = (id, ic, label, cls = '') => `<button type="button" class="small ${cls}" id="${id}">${ic ? icon(ic, 14) : ''} ${label}</button>`;
      bar.innerHTML = `<b>${num(n)} selected</b>${!st.all && pageAll && total > rows.length ? `<button type="button" class="link" id="b-all">Select all ${num(total)} that match</button>` : ''}${st.all ? '<span class="hint">Everyone that matches, on every page</span>' : ''}
        <span class="crm-acts">${b('b-list', 'plus', 'Add to list')}${st.list ? b('b-rmlist', 'x', 'Remove from this list') : ''}${b('b-tag', 'tag', 'Tags')}${b('b-unsub', 'pause', 'Unsubscribe')}${b('b-sub', 'check', 'Resubscribe')}${b('b-del', 'trash', 'Delete', 'danger')}${b('b-clear', '', 'Clear', 'ghost')}</span>`;
    }

    // ---------- the table
    const chipList = (items, max) => (items.length ? items.slice(0, max).map((t) => `<span class="crm-tag">${esc(t)}</span>`).join('') + (items.length > max ? `<span class="crm-tag more" title="${esc(items.slice(max).join(', '))}">+${items.length - max}</span>` : '') : '<span class="crm-none">–</span>');
    const none = '<span class="crm-none">–</span>';
    const day = (t) => (t ? new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : none);
    function cell(k, r) {
      if (k === 'lists') return chipList((r.list_ids || []).map((id) => cache.lists.find((l) => l.id == id)?.name).filter(Boolean), 2);
      if (k === 'tags') return chipList(String(r.tags || '').split(',').map((t) => t.trim()).filter(Boolean), 3);
      if (k === 'location') return r.country ? `<span title="Where they last opened an email">${esc([r.city, cname(r.country)].filter(Boolean).join(', '))}</span>` : none;
      if (k === 'phone') return r.phone ? esc(r.phone) : none;
      if (k === 'score') return `<span class="crm-score" title="Opens and clicks in the last 90 days (0 to 40)"><i aria-hidden="true"><b style="width:${Math.min(100, (r.score || 0) / 40 * 100)}%"></b></i>${r.score ?? 0}</span>`;
      if (k === 'status') return `<span class="badge ${esc(r.status)}">${esc(r.status)}</span>`;
      if (k === 'added') return day(r.created_at);
      if (k === 'source') return r.origin ? esc(r.origin) : none;
      const v = (r.fields || {})[k.slice(2)]; return v ? `<span class="crm-clip" title="${esc(v)}">${esc(v)}</span>` : none;
    }
    function paintBody() {
      const body = $('#ct-body'); if (!body) return;
      if (!rows.length) {
        const others = !filtering() ? clients().filter((c) => !c.archived && String(c.id) !== ws() && c.contacts > 0) : [];
        body.innerHTML = filtering()
          ? `<div class="crm-wrap empty">${icon('search', 28)}<h2>Nobody matches</h2><p>Try a different search, or remove a filter.</p><button type="button" id="e-clear">Show everyone</button></div>`
          : `<div class="crm-wrap empty">${icon('contacts', 28)}<h2>No contacts yet</h2><p>Import a list from a spreadsheet, or add contacts one at a time.</p><div class="row" style="justify-content:center"><button class="primary" id="e-imp">${icon('upload')} Import contacts</button><button id="e-add">${icon('plus')} Add a contact</button></div></div>`;
        if (others.length) body.insertAdjacentHTML('afterbegin', `<div class="crm-notice">${icon('info')}<span><b>No contacts under this client yet.</b> Contacts you import go to the client shown at the top left (“Working for”). Other clients already have contacts:</span> ${others.map((c) => `<button type="button" class="small" data-sw="${c.id}">${esc(c.name)} · ${num(c.contacts)}</button>`).join(' ')}</div>`);
        return;
      }
      const have = new Map(allCols()), shown = cols().filter((k) => have.has(k) || k.startsWith('f:'));
      const HEAD_SORT = { score: ['score', 'score'], added: ['', 'oldest'] };
      const th = (k, label, sorts) => {
        const on = sorts && sorts.includes(st.sort);
        return `<th class="c-${esc(k.startsWith('f:') ? 'field' : k)}" ${on ? `aria-sort="${st.sort === 'score' || st.sort === '' ? 'descending' : 'ascending'}"` : ''}>${sorts ? `<button type="button" class="crm-sort ${on ? 'on' : ''}" data-sort="${sorts.join('|')}">${esc(label)}${on ? icon('chevronDown', 12) : ''}</button>` : esc(label)}</th>`;
      };
      const tr = (r) => {
        const name = [r.first_name, r.last_name].filter(Boolean).join(' '), on = st.all || sel.has(r.id);
        return `<tr class="crm-row ${on ? 'sel' : ''}" data-id="${r.id}" tabindex="0"><td class="c-ck"><input type="checkbox" class="sel" value="${r.id}" ${on ? 'checked' : ''} aria-label="Select ${esc(r.email)}"></td>
          <td class="c-who">${personAvatar(esc, name, r.email)}<span class="crm-id"><a href="#" class="crm-open" data-edit="${r.id}">${esc(name || r.email)}</a>${name ? `<small>${esc(r.email)}</small>` : ''}</span></td>
          ${shown.map((k) => `<td class="c-${esc(k.startsWith('f:') ? 'field' : k)}">${cell(k, r)}</td>`).join('')}</tr>`;
      };
      const pages = Math.max(1, Math.ceil(total / st.size)), from = (st.page - 1) * st.size + 1;
      const pbtn = (id, ic, label, off) => `<button type="button" class="small icon" id="${id}" aria-label="${label}" title="${label}" ${off ? 'disabled' : ''}>${ic}</button>`;
      const scroll = $('.crm-wrap', body)?.scrollLeft || 0;
      body.innerHTML = `<div class="crm-wrap"><table class="crm-t"><thead><tr><th class="c-ck"><input type="checkbox" id="c-all" aria-label="Select everyone on this page"></th>${th('who', 'Contact', ['email', 'name'])}${shown.map((k) => th(k, have.get(k) || k.slice(2), HEAD_SORT[k])).join('')}</tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
        <div class="crm-foot"><span class="hint">${num(from)}–${num(from + rows.length - 1)} of ${num(total)} ${total === 1 ? 'contact' : 'contacts'}</span><span class="grow"></span>
          <select id="c-size" aria-label="People per page">${SIZES.map((s) => `<option value="${s}" ${s === st.size ? 'selected' : ''}>${s} per page</option>`).join('')}</select>
          ${pbtn('pv', icon('chevronLeft', 14), 'Previous page', st.page <= 1)}<span class="hint">Page ${st.page} of ${num(pages)}</span>${pbtn('nx', icon('chevronRight', 14), 'Next page', st.page >= pages)}</div>`;
      $('.crm-wrap', body).scrollLeft = scroll;
      paintAllBox();
    }
    function paintAllBox() {
      const all = $('#c-all'); if (!all) return;
      all.checked = rows.every((r) => st.all || sel.has(r.id)); all.indeterminate = !all.checked && rows.some((r) => sel.has(r.id));
    }

    async function load() {
      const mine = ++busy;
      memory[wsId] = { ...filt(), page: st.page };
      $('#ct-body')?.classList.add('crm-busy');
      const qs = new URLSearchParams({ ...filt(), sort: st.sort, page: st.page, limit: st.size });
      let res, g, t, cs;
      try {
        [res, g, t, cs] = await Promise.all([api('/contacts?' + qs), api('/contacts?limit=1'), api('/tags').catch(() => []), api('/contacts/countries').catch(() => []), loadRefs()]);
      } catch (e) {
        const body = $('#ct-body'); if (mine !== busy || !body) return;
        body.classList.remove('crm-busy');
        body.innerHTML = `<div class="crm-wrap empty state-error" role="alert">${icon('alert', 28)}<h2>Contacts did not load</h2><p>${esc(e.message)}</p><button type="button" id="e-retry">Try again</button></div>`;
        return;
      }
      if (mine !== busy || !$('#ct-body')) return; // a newer search is already on its way, or you moved to another screen
      rows = res.rows; total = res.total; grand = g.total; tags = t; countries = cs;
      if (st.list && !curList()) st.list = ''; // the list was removed or merged
      if (!rows.length && total && st.page > 1) { st.page = Math.ceil(total / st.size); return load(); }
      $('#ct-body').classList.remove('crm-busy');
      paintSide(); paintViews(); paintFilters(); paintHead(); paintBody(); paintBar();
    }
    const show = () => load().then(() => { if (narrow()) { setRail(false); $('#c-views')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
    function setRail(open) {
      railOpen = open; $('#crm-layout').classList.toggle('norail', !open); $('#c-rail').setAttribute('aria-expanded', open);
    }

    // ---------- list actions
    function rename(id) {
      if (!railOpen) setRail(true);
      if (closed.lists) { closed.lists = false; paintSide(); }
      const l = cache.lists.find((x) => x.id == id), row = $(`.crm-item[data-id="${id}"] .crm-pick`, $('#ct-side')); if (!l || !row) return;
      row.scrollIntoView({ block: 'nearest' });
      const inp = document.createElement('input'); inp.className = 'ct-edit'; inp.value = l.name; inp.maxLength = 80; inp.setAttribute('aria-label', 'List name');
      row.replaceWith(inp); inp.focus(); inp.select();
      let done = false;
      const finish = async (save) => {
        if (done) return; done = true; const v = inp.value.trim();
        if (save && v && v !== l.name) { try { await api('/lists/' + id, 'PUT', { name: v }); toast('List renamed to “' + v + '”'); } catch (e) { toast(e.message, true); } }
        await load();
      };
      inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
      inp.onblur = () => finish(true); inp.onclick = (e) => e.stopPropagation();
    }
    const newList = guard(async () => {
      const name = await ask({ title: 'New list', label: 'List name', ok: 'Create list', help: 'A list is a group of contacts you email together, e.g. “Customers” or “Newsletter”.' });
      if (!name) return;
      const r = await api('/lists', 'POST', { name }); toast('List “' + name + '” created'); st.list = String(r.id); st.page = 1; clearSel(); await load();
    });
    const mergeList = (id) => {
      const l = cache.lists.find((x) => x.id == id), others = cache.lists.filter((x) => x.id != id);
      if (!others.length) return toast('You need a second list to merge into.', true);
      const m = modal(`<h2>Merge “${esc(l.name)}” into another list</h2><p class="hint">Everyone in this list is added to the list you pick, nobody is duplicated, and then “${esc(l.name)}” is removed. Forms, automations and campaigns that used it will use the other list instead.</p>
        <div class="field"><label>Merge into</label><select id="mg-to" data-nodraft>${others.map((o) => `<option value="${o.id}">${esc(o.name)} · ${num(o.subscribed)}</option>`).join('')}</select></div>
        <div class="row"><button class="primary" id="mg-ok">Merge lists</button><button id="mg-x">Cancel</button></div>`);
      $('#mg-x', m.el).onclick = m.close;
      $('#mg-ok', m.el).onclick = guard(async () => {
        const r = await api('/lists/' + id + '/merge', 'POST', { into: +$('#mg-to', m.el).value });
        m.close(); toast(`Merged into “${r.into}”. ${num(r.moved)} ${r.moved === 1 ? 'contact was' : 'contacts were'} added.`); st.list = ''; clearSel(); await load();
      });
    };
    const insights = guard(async (id, days = 90) => {
      const d = await api('/lists/' + id + '/insights?days=' + days), p = (x) => (x == null ? '–' : (x * 100).toFixed(1) + '%');
      const top = Math.max(1, ...d.series.map((r) => Math.max(r.joined, r.left))), W = 560, H = 110, bw = W / d.series.length;
      const bars = d.series.map((r, i) => `<g><title>${esc(r.day)}: ${r.joined} joined, ${r.left} left</title><rect x="${(i * bw).toFixed(1)}" y="${(H / 2 - (r.joined / top) * (H / 2 - 4)).toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${((r.joined / top) * (H / 2 - 4)).toFixed(1)}" style="fill:var(--ok)"/><rect x="${(i * bw).toFixed(1)}" y="${H / 2}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${((r.left / top) * (H / 2 - 4)).toFixed(1)}" style="fill:var(--err)"/></g>`).join('');
      const e = d.engagement, tot = Math.max(1, e.active30 + e.active90 + e.quiet + e.neverSent);
      const bands = [[e.active30, 'var(--ok)', 'active this month', 'Opened or clicked in the last 30 days'], [e.active90, 'var(--info)', 'active in the last 3 months', 'Opened or clicked 30 to 90 days ago'], [e.quiet, 'var(--warn)', 'gone quiet', 'Received emails but nothing in 90 days'], [e.neverSent, 'var(--faint)', 'not emailed yet', 'Never emailed yet']];
      const tbl = (list, a, b) => (list.length ? `<table class="crm-mini">${list.map((r) => `<tr><td>${esc(r[a])}</td><td>${num(r[b])}</td></tr>`).join('')}</table>` : '<p class="hint">Nothing yet.</p>');
      const kpi = (v, l) => `<div class="kpi"><span>${l}</span><b>${num(v)}</b></div>`;
      const m = modal(`<h2>${esc(d.name)}</h2>
        <div class="kpis crm-kpis">${kpi(d.subscribed, 'Can be emailed')}${kpi(d.total, 'On the list')}${kpi(d.unsubscribed + d.optouts, 'Unsubscribed')}${kpi(d.bounced, 'Bounced')}</div>
        <div class="row between"><h3>Last ${d.days} days: ${d.net >= 0 ? '+' : ''}${num(d.net)} people</h3><select id="li-days" data-nodraft aria-label="Period" style="width:auto">${[30, 90, 180, 365].map((n) => `<option value="${n}" ${n === d.days ? 'selected' : ''}>${n} days</option>`).join('')}</select></div>
        <p class="hint crm-legend"><i style="background:var(--ok)"></i> ${num(d.joined)} joined <i style="background:var(--err)"></i> ${num(d.left)} left (unsubscribed or complained)</p>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img" aria-label="People joining and leaving by day">${bars}<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" style="stroke:var(--line-strong)"/></svg>
        <h3 class="crm-gap">How engaged are the ${num(d.subscribed)} people you can email?</h3>
        <div class="crm-band">${bands.map(([n, c, , t]) => (n ? `<div title="${t}: ${num(n)}" style="width:${(n / tot * 100).toFixed(1)}%;background:${c}"></div>` : '')).join('')}</div>
        <p class="hint crm-legend">${bands.map(([n, c, l]) => `<span><i style="background:${c}"></i> ${num(n)} ${l}</span>`).join('')}</p>
        <div class="two crm-gap"><div><h3>Where they came from</h3>${tbl(d.sources, 'source', 'people')}</div><div><h3>Biggest email providers</h3>${tbl(d.domains, 'domain', 'people')}</div></div>
        <h3 class="crm-gap">Recent campaigns to this list</h3>
        ${d.campaigns.length ? `<table class="crm-mini"><tr class="hint"><td>Campaign</td><td>Sent</td><td>Opened</td><td>Clicked</td><td>Unsubscribed</td></tr>${d.campaigns.map((c) => `<tr><td><a href="#/campaign/${c.id}/analysis">${esc(c.name)}</a></td><td>${num(c.sent)}</td><td>${p(c.openRate)}</td><td>${p(c.clickRate)}</td><td>${p(c.unsubRate)}</td></tr>`).join('')}<tr><td><b>Average</b></td><td></td><td><b>${p(d.averages.openRate)}</b></td><td><b>${p(d.averages.clickRate)}</b></td><td><b>${p(d.averages.unsubRate)}</b></td></tr></table>` : '<p class="hint">No campaign has been sent to this list yet.</p>'}
        <div class="row crm-gap"><button id="li-x">Close</button></div>`);
      asDrawer();
      $('#li-x', m.el).onclick = m.close;
      $('#li-days', m.el).onchange = (ev) => { m.close(); insights(id, +ev.target.value); };
      $$('a', m.el).forEach((a) => a.addEventListener('click', () => m.close()));
    });
    const deleteList = guard(async (id) => {
      const l = cache.lists.find((x) => x.id == id);
      if (!confirm(`Delete the list “${l.name}”?\n\nThe ${num(l.total)} ${l.total === 1 ? 'contact stays' : 'contacts stay'} in your contacts. They just won’t be in this list any more. Campaigns or automations using this list will need another list.`)) return;
      await api('/lists/' + id, 'DELETE'); toast('List deleted. Nobody was removed from your contacts.'); if (st.list == id) st.list = ''; clearSel(); await load();
    });
    const exportQs = (f) => '/api/contacts/export?' + new URLSearchParams({ ...f, ws: ws() });

    // ---------- doing things to the selected people
    const bulk = async (action, extra = {}) => {
      const body = st.all ? { all: true, filter: filt() } : { ids: [...sel] };
      const r = await api('/contacts/bulk', 'POST', { ...body, action, ...extra });
      clearSel(); await load(); return r;
    };
    const askList = () => {
      const cur = st.list ? curList() : null, n = picked();
      const m = modal(`<h2>Add ${num(n)} ${n === 1 ? 'person' : 'people'} to a list</h2>
        <div class="field"><label>Choose a list</label><select id="al-l" data-nodraft><option value="">— none (type a new list name below) —</option>${cache.lists.filter((l) => !cur || l.id != cur.id).map((l) => `<option value="${l.id}">${esc(l.name)} · ${num(l.subscribed)}</option>`).join('')}</select></div>
        <div class="field"><label>…or make a new list</label><input id="al-n" data-nodraft maxlength="80" placeholder="New list name"></div>
        ${cur ? `<label class="mx-opt"><input type="checkbox" id="al-mv" data-nodraft> <span>Move them: also take them out of “${esc(cur.name)}”</span></label>` : ''}
        <div class="row"><button class="primary" id="al-ok">Add to list</button><button id="al-x">Cancel</button></div>`);
      $('#al-x', m.el).onclick = m.close;
      $('#al-n', m.el).oninput = (e) => { if (e.target.value) $('#al-l', m.el).value = ''; };
      $('#al-l', m.el).onchange = (e) => { if (e.target.value) $('#al-n', m.el).value = ''; };
      $('#al-ok', m.el).onclick = guard(async () => {
        const listId = +$('#al-l', m.el).value, name = $('#al-n', m.el).value.trim(), move = !!$('#al-mv', m.el)?.checked;
        if (!listId && !name) return toast('Choose a list or type a name for a new one.', true);
        const r = await bulk(move ? 'moveList' : 'addList', { listId: listId || undefined, newListName: listId ? undefined : name, fromList: move ? cur.id : undefined });
        m.close(); toast(`${num(r.count)} ${r.count === 1 ? 'contact' : 'contacts'} ${move ? 'moved' : 'added'}${r.created ? ' to your new list “' + name + '”' : ''}.`);
      });
    };
    const askTags = () => {
      const n = picked();
      const m = modal(`<h2>Tags for ${num(n)} ${n === 1 ? 'person' : 'people'}</h2>
        <div class="row" style="margin-bottom:8px"><label><input type="radio" name="tg-a" value="addTag" checked data-nodraft> Add this tag</label><label><input type="radio" name="tg-a" value="removeTag" data-nodraft> Remove this tag</label></div>
        <div class="field"><input id="tg-v" data-nodraft list="tg-dl" maxlength="40" placeholder="e.g. vip" aria-label="Tag"><datalist id="tg-dl">${tags.map((t) => `<option value="${esc(t.tag)}">`).join('')}</datalist></div>
        <div class="row"><button class="primary" id="tg-ok">Apply</button><button id="tg-x">Cancel</button></div>`);
      $('#tg-x', m.el).onclick = m.close;
      $('#tg-ok', m.el).onclick = guard(async () => {
        const tag = $('#tg-v', m.el).value.trim(); if (!tag) return toast('Type the tag.', true);
        const act = $('input[name=tg-a]:checked', m.el).value, r = await bulk(act, { tag });
        m.close(); toast(`Tag “${tag}” ${act === 'addTag' ? 'added to' : 'removed from'} ${num(r.count)} ${r.count === 1 ? 'person' : 'people'}.`);
      });
    };

    // ---------- events
    // a changed filter must not silently change who "everyone that matches" means
    const refilter = (patch) => { if (st.all) clearSel(); Object.assign(st, patch, { page: 1 }); return load(); };
    $('#c-q').oninput = debounce((e) => { refilter({ q: e.target.value.trim() }); }, 250);
    $('#c-st').onchange = (e) => refilter({ status: e.target.value });
    $('#c-list').onchange = (e) => { clearSel(); refilter({ list: e.target.value }); };
    $('#c-tag').onchange = (e) => { clearSel(); refilter({ tag: e.target.value }); };
    $('#c-country').onchange = (e) => refilter({ country: e.target.value });
    $('#c-sort').onchange = (e) => { st.sort = e.target.value; store.set('ctSort', st.sort); st.page = 1; load(); };
    $('#c-fbtn').onclick = (e) => { filtersOpen = !filtersOpen; $('#c-filters').hidden = !filtersOpen; e.currentTarget.setAttribute('aria-expanded', filtersOpen); if (filtersOpen) $('#c-st').focus(); };
    $('#c-cols').onclick = (e) => { e.stopPropagation(); columnsPop(e.currentTarget); };
    $('#c-rail').onclick = () => { setRail(!railOpen); if (!narrow()) store.set('ctRail', railOpen); };
    $('#c-add').onclick = () => openContact(null);
    $('#c-imp').onclick = importModal;
    $('#c-exp').onclick = (e) => { e.preventDefault(); location.href = exportQs(filt()); };

    $('#c-views').addEventListener('click', (e) => {
      const b = e.target.closest('[data-built]'); if (b) return applyFilters(BUILT[+b.dataset.built][1]);
      const o = e.target.closest('[data-own]');
      if (o) { const { sort, cols: c, name, ...f } = myViews()[+o.dataset.own]; if (c) store.set('ctCols.' + wsId, c); return applyFilters(f, sort); }
      if (e.target.closest('[data-saveview]')) return saveView();
      const more = e.target.closest('[data-viewmenu]');
      if (more) {
        e.stopPropagation(); const i = +more.dataset.viewmenu;
        menu(more, [[`${icon('edit', 14)} Rename view`, guard(async () => { const all = myViews(), name = await ask({ title: 'Rename view', label: 'View name', value: all[i].name, max: 40 }); if (!name) return; all[i].name = name; store.set('ctViews.' + wsId, all); paintViews(); })],
          [`${icon('trash', 14)} Delete view`, () => { store.set('ctViews.' + wsId, myViews().filter((_, k) => k !== i)); toast('View deleted. No contacts were touched.'); paintViews(); }, true]]);
      }
    });

    $('#ct-head').addEventListener('click', (e) => {
      const d = e.target.closest('[data-drop]');
      if (d) { const k = d.dataset.drop; if (k === 'q') $('#c-q').value = ''; if (k === 'status') $('#c-st').value = ''; if (k === 'list') clearSel(); return refilter({ [k]: '' }); }
      if (e.target.closest('#c-clear')) return applyFilters({});
      if (e.target.closest('#hd-rename')) return rename(st.list);
      if (e.target.closest('#hd-pref')) return prefModal(curList(), load);
      if (e.target.closest('#hd-ins')) return insights(st.list);
    });

    $('#ct-side').addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('input.ct-edit')) return;
      if (t.closest('#ct-newlist')) return newList();
      if (t.closest('#c-newseg')) return segmentModal(null);
      const fold = t.closest('[data-sec]'); if (fold) { const k = fold.dataset.sec; closed[k] = !closed[k]; store.set('ctClosed', closed); paintSide(); return $(`[data-sec="${k}"]`, $('#ct-side')).focus(); }
      if (t.closest('[data-moretags]')) { allTags = !allTags; return paintSide(); }
      const more = t.closest('[data-listmenu]');
      if (more) {
        e.stopPropagation(); const id = more.dataset.listmenu;
        return menu(more, [[`${icon('analytics', 14)} List insights`, () => insights(id)], [`${icon('edit', 14)} Rename`, () => rename(id)], [`${icon('bell', 14)} Preference centre…`, () => prefModal(cache.lists.find((x) => x.id == id), load)], [`${icon('branch', 14)} Merge into another list…`, () => mergeList(id)], [`${icon('download', 14)} Export this list (CSV)`, () => { location.href = exportQs({ list: id }); }], [`${icon('trash', 14)} Delete list`, () => deleteList(id), true]]);
      }
      const item = t.closest('.crm-item'); if (!item) return;
      const d = item.dataset;
      if (d.tag !== undefined) { st.tag = st.tag.toLowerCase() === d.tag.toLowerCase() ? '' : d.tag; st.page = 1; clearSel(); return show(); }
      if (d.seg) return segmentModal(cache.segments.find((g) => g.id == d.seg));
      if (d.all) { st.list = ''; st.tag = ''; } else st.list = st.list == d.id ? '' : d.id;
      st.page = 1; clearSel(); show();
    });
    $('#ct-side').addEventListener('dblclick', (e) => { const it = e.target.closest('.crm-name')?.closest('[data-id]'); if (it) { e.preventDefault(); rename(it.dataset.id); } });
    $('#ct-side').addEventListener('keydown', (e) => { const it = e.key === 'F2' && e.target.closest('.crm-item[data-id]'); if (it) { e.preventDefault(); rename(it.dataset.id); } });

    const goPage = (d) => { st.page += d; return load().then(() => { const w = $('.crm-wrap'); if (w) w.scrollTop = 0; main.scrollIntoView(); }); };
    $('#ct-body').addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('#pv')) return goPage(-1);
      if (t.closest('#nx')) return goPage(1);
      if (t.closest('#e-imp')) return importModal();
      if (t.closest('#e-add')) return openContact(null);
      if (t.closest('#e-clear')) return applyFilters({});
      if (t.closest('#e-retry')) return load();
      const sw = t.closest('[data-sw]'); if (sw) return switchClient(sw.dataset.sw);
      const sort = t.closest('[data-sort]');
      if (sort) { const opts = sort.dataset.sort.split('|'); st.sort = opts[(opts.indexOf(st.sort) + 1) % opts.length]; store.set('ctSort', st.sort); $('#c-sort').value = st.sort; st.page = 1; return load(); }
      if (t.closest('.c-ck')) { if (t.tagName === 'TD') t.querySelector('input')?.click(); return; }
      const row = t.closest('.crm-row');
      if (row && !String(getSelection())) { e.preventDefault(); openContact(rows.find((r) => r.id == row.dataset.id)); }
    });
    $('#ct-body').addEventListener('keydown', (e) => {
      const row = e.target.closest?.('.crm-row'); if (!row || e.target !== row || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Enter') { e.preventDefault(); openContact(rows.find((r) => r.id == row.dataset.id)); }
      else if (e.key === 'x' || e.key === ' ') { e.preventDefault(); row.querySelector('input.sel').click(); }
      else if (e.key === 'j' || e.key === 'ArrowDown') { e.preventDefault(); row.nextElementSibling?.focus(); }
      else if (e.key === 'k' || e.key === 'ArrowUp') { e.preventDefault(); row.previousElementSibling?.focus(); }
    });
    $('#ct-body').addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'c-size') { st.size = +t.value; store.set('ctSize', st.size); st.page = 1; return load(); }
      if (t.id === 'c-all') { for (const r of rows) (t.checked ? sel.add(r.id) : sel.delete(r.id)); if (!t.checked) st.all = false; paintBody(); paintBar(); return $('#c-all')?.focus(); }
      if (t.classList.contains('sel')) { const id = +t.value; if (t.checked) sel.add(id); else { sel.delete(id); st.all = false; } t.closest('tr').classList.toggle('sel', t.checked); paintBar(); paintAllBox(); }
    });
    $('#ct-bar').addEventListener('click', guard(async (e) => {
      const id = e.target.closest('button')?.id; if (!id) return;
      if (id === 'b-all') { st.all = true; paintBody(); return paintBar(); }
      if (id === 'b-clear') { clearSel(); paintBody(); return paintBar(); }
      if (id === 'b-list') return askList();
      if (id === 'b-tag') return askTags();
      const n = picked(), who = `${num(n)} ${n === 1 ? 'person' : 'people'}`;
      if (id === 'b-rmlist') { const l = curList(); if (!confirm(`Take ${who} out of “${l.name}”?\n\nThey stay in your contacts.`)) return; await bulk('removeList', { listId: l.id }); return toast(`${who} removed from “${l.name}”.`); }
      if (id === 'b-unsub') { if (!confirm(`Mark ${who} as unsubscribed? They will not receive any more emails.`)) return; await bulk('unsubscribe'); return toast(`${who} unsubscribed.`); }
      if (id === 'b-sub') { if (!confirm(`Mark ${who} as subscribed again?\n\nOnly do this for contacts who have asked to hear from you again.`)) return; await bulk('resubscribe'); return toast(`${who} subscribed.`); }
      if (id === 'b-del') { if (!confirm(`Delete ${who} from your contacts?\n\nThis cannot be undone.`)) return; await bulk('delete'); return toast(`${who} deleted.`); }
    }));

    const outside = (e) => { if (pop && !pop.contains(e.target)) closePop(); };
    const onEsc = (e) => { if (e.key === 'Escape' && pop) { closePop(); $('#c-cols')?.focus(); } };
    document.addEventListener('click', outside); document.addEventListener('keydown', onEsc);
    window.__viewCleanup = () => { closePop(); document.removeEventListener('click', outside); document.removeEventListener('keydown', onEsc); };

    await load();
  };
}
