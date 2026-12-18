// The Contacts screen: lists (rename, merge, delete), search and sorting, selecting people (also across pages)
// and doing things to them (add to a list, tag, unsubscribe, delete) without leaving the page.
import { createMenu, createAsk } from './ui.js';

export function initContacts(h) {
  const { $, $$, esc, debounce, toast, guard, api, modal, main, cache, loadRefs, switchClient, editContact, importModal, segmentModal, views, store, ws, clients } = h;
  const SIZES = [25, 50, 100];
  const num = (n) => Number(n || 0).toLocaleString();
  const me = () => (clients().find((c) => String(c.id) === ws()) || {}).name || 'this client';

  const ask = createAsk({ modal, esc, $ }), menu = createMenu();

  // Choose whether people on a list can pick it on the page their unsubscribe link opens, so they can leave one list without leaving everything.
  function prefModal(l) {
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
      m.close(); toast('Saved'); await loadRefs(); await load();
    });
  }

  views.contacts = async () => {
    const st = { q: '', list: '', status: '', tag: '', country: '', sort: store.get('ctSort', ''), page: 1, size: SIZES.includes(store.get('ctSize', 50)) ? store.get('ctSize', 50) : 50, all: false };
    const sel = new Set();
    let rows = [], total = 0, grand = 0, tags = [], allTags = false, busy = 0;
    const filt = () => ({ q: st.q, list: st.list, status: st.status, tag: st.tag, country: st.country });
    const cname = (code) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code; } catch { return code; } };
    let countries = [];
    const curList = () => cache.lists.find((l) => l.id == st.list);
    const picked = () => (st.all ? total : sel.size);

    main.innerHTML = `<div class="row between"><div><h1>Contacts</h1><p class="sub">People <b>${esc(me())}</b> can email. Unsubscribes are handled automatically.</p></div>
      <div class="row"><button id="c-add">＋ Add contact</button><button class="primary" id="c-imp">⬆ Import</button><a class="btn" id="c-exp" href="#">⬇ Export</a></div></div>
      <div class="ct-layout">
        <aside class="ct-side" id="ct-side" aria-label="Lists, segments and tags"></aside>
        <section class="ct-main">
          <div class="row ct-tools"><input id="c-q" type="search" placeholder="Search email, name or tag…" aria-label="Search contacts">
            <select id="c-st" aria-label="Status" style="width:auto"><option value="">All statuses</option><option>subscribed</option><option>unsubscribed</option><option>bounced</option></select><select id="c-country" aria-label="Country" style="width:auto" hidden><option value="">Everywhere</option></select>
            <select id="c-sort" aria-label="Sort" style="width:auto"><option value="">Newest first</option><option value="oldest">Oldest first</option><option value="email">Email A–Z</option><option value="name">Name A–Z</option><option value="score">Most engaged first</option></select></div>
          <div id="ct-head"></div><div id="ct-bar" class="ct-bar" hidden></div><div id="ct-body" aria-live="polite"></div>
        </section></div>`;
    $('#c-sort').value = st.sort;

    // ---------- left panel: lists, segments, tags
    function paintSide() {
      const side = $('#ct-side'); if (!side) return;
      const li = (l) => `<div class="ct-item ${st.list == l.id ? 'on' : ''}" data-id="${l.id}" tabindex="0" role="button" aria-pressed="${st.list == l.id}"><span class="ct-name" title="${esc(l.name)} (double-click to rename)">${esc(l.name)}</span><span class="ct-n" title="${num(l.subscribed)} subscribed of ${num(l.total)}">${num(l.subscribed)}</span><button type="button" class="ct-more" data-more="${l.id}" aria-label="Options for ${esc(l.name)}" title="Rename, merge, export, delete">⋯</button></div>`;
      const shownTags = allTags ? tags : tags.slice(0, 12);
      side.innerHTML = `<div class="ct-h"><span>Lists</span><button type="button" class="small" id="ct-newlist" title="Make a new list">＋ New</button></div>
        <div class="ct-item ${!st.list ? 'on' : ''}" data-all="1" tabindex="0" role="button"><span class="ct-name">All contacts</span><span class="ct-n">${num(grand)}</span></div>
        ${cache.lists.map(li).join('') || '<p class="hint" style="padding:6px 10px">No lists yet. Import contacts or make one.</p>'}
        <div class="ct-h"><span>Segments</span><button type="button" class="small" id="ct-newseg" title="Groups that update themselves">＋ New</button></div>
        ${cache.segments.map((g) => `<div class="ct-item" data-seg="${g.id}" tabindex="0" role="button" title="Open this segment"><span class="ct-name">⚡ ${esc(g.name)}</span><span class="ct-n">${num(g.count)}</span></div>`).join('') || '<p class="hint" style="padding:6px 10px">None yet. e.g. “opened in the last 30 days”.</p>'}
        <div class="ct-h"><span>Tags</span></div>
        <div class="chips" style="padding:0 6px">${shownTags.map((t) => `<span class="chip ${st.tag && st.tag.toLowerCase() === t.tag.toLowerCase() ? 'on' : ''}" data-tag="${esc(t.tag)}">🏷 ${esc(t.tag)} · ${t.count}</span>`).join('') || '<span class="hint">No tags yet. Tags group contacts, e.g. vip or customer.</span>'}
        ${tags.length > 12 ? `<span class="chip" data-moretags="1">${allTags ? 'Show fewer' : `+${tags.length - 12} more`}</span>` : ''}</div>`;
    }

    // ---------- header above the table (which list, and what you can do with it)
    function paintHead() {
      const l = curList(), parts = [];
      if (st.list && l) parts.push(`the list <b>${esc(l.name)}</b>`);
      if (st.tag) parts.push(`the tag <b>${esc(st.tag)}</b>`);
      if (st.q) parts.push(`matching “<b>${esc(st.q)}</b>”`);
      if (st.status) parts.push(`<b>${esc(st.status)}</b> only`);
      if (st.country) parts.push(`the country <b>${esc(cname(st.country))}</b>`);
      $('#ct-head').innerHTML = parts.length
        ? `<div class="att-row"><div>Showing <b>${num(total)}</b> ${total === 1 ? 'contact' : 'contacts'} in ${parts.join(', ')}.</div><div class="row">${l ? `<button class="small" id="hd-rename">✏ Rename list</button><button class="small" id="hd-pref" title="Let people choose to stay on this list or leave it, without leaving everything">🔔 Preference centre${l.public ? ' · on' : ''}</button>` : ''}<button class="small" id="c-clear">Show everyone</button></div></div>` : '';
      $('#hd-rename')?.addEventListener('click', () => rename(l.id));
      $('#hd-pref')?.addEventListener('click', () => prefModal(l));
      $('#c-clear')?.addEventListener('click', () => { Object.assign(st, { list: '', tag: '', q: '', status: '', country: '', page: 1 }); $('#c-q').value = ''; $('#c-st').value = ''; $('#c-country').value = ''; clearSel(); load(); });
    }

    // ---------- selection bar
    function paintBar() {
      const n = picked(), bar = $('#ct-bar'); bar.hidden = !n;
      if (!n) return;
      const pageAll = rows.length && rows.every((r) => sel.has(r.id));
      bar.innerHTML = `<b>${num(n)} selected</b>${!st.all && pageAll && total > rows.length ? ` <button class="link" id="b-all">Select all ${num(total)} that match</button>` : ''}${st.all ? ' <span class="hint">(everyone that matches, on every page)</span>' : ''}
        <span class="ct-acts"><button class="small" id="b-list">＋ Add to list…</button>${st.list ? '<button class="small" id="b-rmlist">− Remove from this list</button>' : ''}<button class="small" id="b-tag">🏷 Tags…</button><button class="small" id="b-unsub">Unsubscribe</button><button class="small" id="b-sub">Resubscribe</button><button class="small danger" id="b-del">🗑 Delete</button><button class="small ghost" id="b-clear">✕ Clear</button></span>`;
    }
    const clearSel = () => { sel.clear(); st.all = false; };

    // ---------- the table
    function paintBody() {
      const body = $('#ct-body');
      const others = !rows.length && !st.q && !st.list && !st.status && !st.tag && !st.country ? clients().filter((c) => !c.archived && String(c.id) !== ws() && c.contacts > 0) : [];
      if (!rows.length) {
        body.innerHTML = (st.q || st.list || st.status || st.tag || st.country) ? '<div class="card empty">Nobody matches. Try a different search or <b>Show everyone</b>.</div>'
          : `<div class="card empty"><h2 style="margin-top:0">No contacts yet</h2><p>Import a list from a spreadsheet, or add contacts one at a time.</p><div class="row" style="justify-content:center"><button class="primary" id="e-imp">⬆ Import contacts</button><button id="e-add">＋ Add a contact</button></div></div>`;
        if (others.length) body.insertAdjacentHTML('afterbegin', `<div class="card att-card"><b>No contacts under this client yet.</b> Contacts you import go to the client shown at the top left (“Working for”). Other clients already have contacts: ${others.map((c) => `<button class="small" data-sw="${c.id}">${esc(c.name)} · ${num(c.contacts)}</button>`).join(' ')}</div>`);
        $('#e-imp')?.addEventListener('click', importModal); $('#e-add')?.addEventListener('click', () => editContact(null));
        $$('[data-sw]', body).forEach((x) => x.onclick = () => switchClient(x.dataset.sw));
        return;
      }
      const chip = (t) => `<span class="mini">${esc(t)}</span>`;
      const tr = (r) => {
        const name = [r.first_name, r.last_name].filter(Boolean).join(' '), ls = (r.list_ids || []).map((id) => cache.lists.find((l) => l.id == id)).filter(Boolean);
        const tg = String(r.tags || '').split(',').map((t) => t.trim()).filter(Boolean), on = st.all || sel.has(r.id);
        return `<tr class="ct-row ${on ? 'sel' : ''}" data-id="${r.id}"><td class="ct-ck"><input type="checkbox" class="sel" value="${r.id}" ${on ? 'checked' : ''} aria-label="Select ${esc(r.email)}"></td>
          <td><a href="#" class="ct-open" data-edit="${r.id}"><b>${esc(r.email)}</b></a>${name ? `<div class="hint">${esc(name)}</div>` : ''}${r.country ? `<div class="hint" title="Where they last opened an email">📍 ${esc([r.city, cname(r.country)].filter(Boolean).join(', '))}</div>` : ''}</td>
          <td>${ls.slice(0, 2).map((l) => chip(l.name)).join('')}${ls.length > 2 ? `<span class="mini more" title="${esc(ls.slice(2).map((l) => l.name).join(', '))}">+${ls.length - 2}</span>` : ''}${ls.length ? '' : '<span class="hint">–</span>'}</td>
          <td>${tg.slice(0, 3).map(chip).join('')}${tg.length > 3 ? `<span class="mini more" title="${esc(tg.slice(3).join(', '))}">+${tg.length - 3}</span>` : ''}${tg.length ? '' : '<span class="hint">–</span>'}</td>
          <td title="Opens and clicks in the last 90 days (0 to 40)">${r.score ?? 0}</td><td><span class="badge ${esc(r.status)}">${esc(r.status)}</span></td></tr>`;
      };
      const pages = Math.max(1, Math.ceil(total / st.size));
      body.innerHTML = `<div class="tablewrap"><table><tr><th class="ct-ck"><input type="checkbox" id="c-all" aria-label="Select everyone on this page"></th><th>Contact</th><th>Lists</th><th>Tags</th><th>Score</th><th>Status</th></tr>${rows.map(tr).join('')}</table></div>
        <div class="row between" style="margin-top:10px"><span class="hint">${num(total)} contact(s)</span>
        <span class="row"><select id="c-size" aria-label="People per page" style="width:auto">${SIZES.map((s) => `<option value="${s}" ${s === st.size ? 'selected' : ''}>${s} per page</option>`).join('')}</select>
        <button class="small" id="pv" ${st.page <= 1 ? 'disabled' : ''}>← Prev</button><span class="hint">Page ${st.page} of ${pages}</span><button class="small" id="nx" ${st.page >= pages ? 'disabled' : ''}>Next →</button></span></div>`;
      const all = $('#c-all'); all.checked = rows.every((r) => st.all || sel.has(r.id)); all.indeterminate = !all.checked && rows.some((r) => sel.has(r.id));
    }

    async function load(keepScroll) {
      const mine = ++busy;
      const qs = new URLSearchParams({ ...filt(), sort: st.sort, page: st.page, limit: st.size });
      const [res, g, t] = await Promise.all([api('/contacts?' + qs), api('/contacts?limit=1'), api('/tags').catch(() => []), loadRefs()]).then((a) => [a[0], a[1], a[2]]);
      if (mine !== busy) return; // a newer search is already on its way
      rows = res.rows; total = res.total; grand = g.total; tags = t;
      api('/contacts/countries').then((cs) => { const sel = $('#c-country'); if (!sel) return; countries = cs; sel.hidden = !cs.length; sel.innerHTML = '<option value="">Everywhere</option>' + cs.map((x) => `<option value="${esc(x.country)}" ${x.country === st.country ? 'selected' : ''}>${esc(cname(x.country))} · ${x.n}</option>`).join(''); }).catch(() => {});
      if (st.list && !curList()) st.list = ''; // the list was removed or merged
      paintSide(); paintHead(); paintBody(); paintBar();
    }
    const show = () => load().then(() => $('#ct-head').scrollIntoView({ behavior: 'smooth', block: 'start' })); // jump to the people, they can be below the filters on small screens

    // ---------- list actions
    function rename(id) {
      const l = cache.lists.find((x) => x.id == id), row = $(`.ct-item[data-id="${id}"] .ct-name`, $('#ct-side')); if (!l || !row) return;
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
      const bars = d.series.map((r, i) => `<g><title>${esc(r.day)}: ${r.joined} joined, ${r.left} left</title><rect x="${(i * bw).toFixed(1)}" y="${(H / 2 - (r.joined / top) * (H / 2 - 4)).toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${((r.joined / top) * (H / 2 - 4)).toFixed(1)}" fill="#22a06b"/><rect x="${(i * bw).toFixed(1)}" y="${H / 2}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${((r.left / top) * (H / 2 - 4)).toFixed(1)}" fill="#e5484d"/></g>`).join('');
      const e = d.engagement, tot = Math.max(1, e.active30 + e.active90 + e.quiet + e.neverSent), seg = (n, c, l) => n ? `<div title="${l}: ${num(n)}" style="width:${(n / tot * 100).toFixed(1)}%;background:${c}"></div>` : '';
      const tbl = (rows, a, b) => rows.length ? `<table style="width:100%;font-size:13px">${rows.map((r) => `<tr><td>${esc(r[a])}</td><td style="text-align:right">${num(r[b])}</td></tr>`).join('')}</table>` : '<p class="hint">Nothing yet.</p>';
      const m = modal(`<h2>📊 ${esc(d.name)}</h2>
        <div class="row" style="gap:18px;flex-wrap:wrap;margin:6px 0 12px"><div><b style="font-size:24px">${num(d.subscribed)}</b><div class="hint">can be emailed</div></div><div><b style="font-size:24px">${num(d.total)}</b><div class="hint">on the list</div></div><div><b style="font-size:24px">${num(d.unsubscribed + d.optouts)}</b><div class="hint">unsubscribed</div></div><div><b style="font-size:24px">${num(d.bounced)}</b><div class="hint">bounced</div></div></div>
        <div class="row" style="justify-content:space-between"><b>Last ${d.days} days: ${d.net >= 0 ? '+' : ''}${num(d.net)} people</b><select id="li-days" data-nodraft style="width:auto">${[30, 90, 180, 365].map((n) => `<option value="${n}" ${n === d.days ? 'selected' : ''}>${n} days</option>`).join('')}</select></div>
        <p class="hint" style="margin:2px 0 6px"><span style="color:#22a06b">■</span> ${num(d.joined)} joined &nbsp; <span style="color:#e5484d">■</span> ${num(d.left)} left (unsubscribed or complained)</p>
        <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;background:var(--panel2,transparent);border-radius:8px" role="img" aria-label="People joining and leaving by day">${bars}<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#8884"/></svg>
        <h3 style="margin:16px 0 6px">How engaged are the ${num(d.subscribed)} people you can email?</h3>
        <div style="display:flex;height:14px;border-radius:7px;overflow:hidden;background:#8883">${seg(e.active30, '#22a06b', 'Opened or clicked in the last 30 days')}${seg(e.active90, '#8bc34a', 'Opened or clicked 30 to 90 days ago')}${seg(e.quiet, '#f0b429', 'Received emails but nothing in 90 days')}${seg(e.neverSent, '#8a93a6', 'Never emailed yet')}</div>
        <p class="hint" style="margin:6px 0 0">🟢 ${num(e.active30)} active this month · 🟩 ${num(e.active90)} active in the last 3 months · 🟨 ${num(e.quiet)} gone quiet · ⬜ ${num(e.neverSent)} not emailed yet</p>
        <div class="two" style="margin-top:14px"><div><h3 style="margin:0 0 6px">Where they came from</h3>${tbl(d.sources, 'source', 'people')}</div><div><h3 style="margin:0 0 6px">Biggest email providers</h3>${tbl(d.domains, 'domain', 'people')}</div></div>
        <h3 style="margin:14px 0 6px">Recent campaigns to this list</h3>
        ${d.campaigns.length ? `<table style="width:100%;font-size:13px"><tr class="hint"><td>Campaign</td><td style="text-align:right">Sent</td><td style="text-align:right">Opened</td><td style="text-align:right">Clicked</td><td style="text-align:right">Unsubscribed</td></tr>${d.campaigns.map((c) => `<tr><td><a href="#/campaign/${c.id}/analysis">${esc(c.name)}</a></td><td style="text-align:right">${num(c.sent)}</td><td style="text-align:right">${p(c.openRate)}</td><td style="text-align:right">${p(c.clickRate)}</td><td style="text-align:right">${p(c.unsubRate)}</td></tr>`).join('')}<tr><td><b>Average</b></td><td></td><td style="text-align:right"><b>${p(d.averages.openRate)}</b></td><td style="text-align:right"><b>${p(d.averages.clickRate)}</b></td><td style="text-align:right"><b>${p(d.averages.unsubRate)}</b></td></tr></table>` : '<p class="hint">No campaign has been sent to this list yet.</p>'}
        <div class="row" style="margin-top:14px"><button id="li-x">Close</button></div>`);
      $('#li-x', m.el).onclick = m.close;
      $('#li-days', m.el).onchange = (ev) => { m.close(); insights(id, +ev.target.value); };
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
        ${cur ? `<label><input type="checkbox" id="al-mv" data-nodraft> Move them: also take them out of “${esc(cur.name)}”</label>` : ''}
        <div class="row" style="margin-top:12px"><button class="primary" id="al-ok">Add to list</button><button id="al-x">Cancel</button></div>`);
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
        <div class="field"><input id="tg-v" data-nodraft list="tg-dl" maxlength="40" placeholder="e.g. vip"><datalist id="tg-dl">${tags.map((t) => `<option value="${esc(t.tag)}">`).join('')}</datalist></div>
        <div class="row"><button class="primary" id="tg-ok">Apply</button><button id="tg-x">Cancel</button></div>`);
      $('#tg-x', m.el).onclick = m.close;
      $('#tg-ok', m.el).onclick = guard(async () => {
        const tag = $('#tg-v', m.el).value.trim(); if (!tag) return toast('Type the tag.', true);
        const act = $('input[name=tg-a]:checked', m.el).value, r = await bulk(act, { tag });
        m.close(); toast(`Tag “${tag}” ${act === 'addTag' ? 'added to' : 'removed from'} ${num(r.count)} ${r.count === 1 ? 'person' : 'people'}.`);
      });
    };

    // ---------- events
    $('#c-q').oninput = debounce((e) => { st.q = e.target.value.trim(); st.page = 1; load(); }, 250);
    $('#c-st').onchange = (e) => { st.status = e.target.value; st.page = 1; load(); };
    $('#c-country').onchange = (e) => { st.country = e.target.value; st.page = 1; load(); };
    $('#c-sort').onchange = (e) => { st.sort = e.target.value; store.set('ctSort', st.sort); st.page = 1; load(); };
    $('#c-add').onclick = () => editContact(null);
    $('#c-imp').onclick = importModal;
    $('#c-exp').onclick = (e) => { e.preventDefault(); location.href = exportQs(filt()); };

    $('#ct-side').addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('input.ct-edit')) return;
      if (t.closest('#ct-newlist')) return newList();
      if (t.closest('#ct-newseg')) return segmentModal(null);
      if (t.closest('[data-moretags]')) { allTags = !allTags; return paintSide(); }
      const more = t.closest('[data-more]');
      if (more) {
        e.stopPropagation(); const id = more.dataset.more, l = cache.lists.find((x) => x.id == id);
        return menu(more, [['📊 List insights', () => insights(id)], ['✏ Rename', () => rename(id)], ['🔀 Merge into another list…', () => mergeList(id)], ['⬇ Export this list (CSV)', () => { location.href = exportQs({ list: id }); }], [`🗑 Delete list${l ? '' : ''}`, () => deleteList(id), true]]);
      }
      const tag = t.closest('[data-tag]'); if (tag) { const v = tag.dataset.tag; st.tag = st.tag.toLowerCase() === v.toLowerCase() ? '' : v; st.page = 1; clearSel(); return show(); }
      const seg = t.closest('[data-seg]'); if (seg) return segmentModal(cache.segments.find((g) => g.id == seg.dataset.seg));
      const item = t.closest('.ct-item');
      if (item) { st.list = item.dataset.all ? '' : (st.list == item.dataset.id ? '' : item.dataset.id); st.page = 1; clearSel(); show(); }
    });
    $('#ct-side').addEventListener('dblclick', (e) => { const n = e.target.closest('.ct-name'); const it = n?.closest('[data-id]'); if (it) { e.preventDefault(); rename(it.dataset.id); } });
    $('#ct-side').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.ct-item')) { e.preventDefault(); e.target.click(); } else if (e.key === 'F2' && e.target.matches('.ct-item[data-id]')) { e.preventDefault(); rename(e.target.dataset.id); } });

    $('#ct-body').addEventListener('click', (e) => {
      const edit = e.target.closest('[data-edit]');
      if (edit) { e.preventDefault(); return editContact(rows.find((r) => r.id == edit.dataset.edit)); }
      if (e.target.id === 'pv') { st.page--; return load().then(() => main.scrollIntoView()); }
      if (e.target.id === 'nx') { st.page++; return load().then(() => main.scrollIntoView()); }
    });
    $('#ct-body').addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'c-size') { st.size = +t.value; store.set('ctSize', st.size); st.page = 1; return load(); }
      if (t.id === 'c-all') { for (const r of rows) (t.checked ? sel.add(r.id) : sel.delete(r.id)); if (!t.checked) st.all = false; paintBody(); return paintBar(); }
      if (t.classList.contains('sel')) { const id = +t.value; if (t.checked) sel.add(id); else { sel.delete(id); st.all = false; } t.closest('tr').classList.toggle('sel', t.checked); paintBar(); const all = $('#c-all'); if (all) { all.checked = rows.every((r) => sel.has(r.id)); all.indeterminate = !all.checked && rows.some((r) => sel.has(r.id)); } }
    });
    $('#ct-bar').addEventListener('click', guard(async (e) => {
      const id = e.target.id; if (!id) return;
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

    await load();
  };
}
