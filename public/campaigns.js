// The Campaigns screen: find, rename, duplicate, archive and delete campaigns without opening them,
// see what each one needs from you, and act on several at once.
import { createMenu, inlineEdit, skeleton } from './ui.js';
import { icon } from './icons.js';

export function initCampaigns(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, dt, pct, every, nav, debounce, dupCampaign, campToTemplate, lockedEditModal, views, store } = h;
  const menu = createMenu();
  const TABS = [['all', 'All'], ['draft', 'Drafts'], ['scheduled', 'Scheduled'], ['sending', 'Sending'], ['paused', 'Paused'], ['sent', 'Sent'], ['archived', 'Archived']];
  const S = { q: '', tab: store.get('cmTab', 'all') === 'archived' ? 'all' : store.get('cmTab', 'all'), sort: store.get('cmSort', 'new') };
  const sel = new Set();
  const editable = (c) => ['draft', 'scheduled'].includes(c.status);
  const rate = (c) => (c.stats.sent ? c.stats.opens / c.stats.sent : -1);
  const SORTS = {
    new: (a, b) => b.id - a.id, old: (a, b) => a.id - b.id,
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    sent: (a, b) => (b.sent_at || 0) - (a.sent_at || 0), opens: (a, b) => rate(b) - rate(a),
  };
  const APPR = { pending: ['warn', 'Awaiting approval'], approved: ['ok', 'Approved'], changes: ['warn', 'Changes requested'], stale: ['warn', 'Edited since approval'] };
  const item = (ic, label) => `${icon(ic)} <span>${label}</span>`;
  const num = (n) => Number(n || 0).toLocaleString();
  const day = (ms) => (ms ? new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

  views.campaigns = async () => {
    const my = nav();
    let rows = [];
    main.innerHTML = `<div class="page-head"><div><h1>Campaigns</h1><p class="sub">Emails you send to your lists. Double-click a name to rename it.</p></div><button class="primary" id="c-new">${icon('plus')} New campaign</button></div>
      <div id="cm-kpis"></div>
      <div class="cm-head"><div class="tabs cm-tabs" id="cm-tabs" role="tablist" aria-label="Filter by status"></div>
        <div class="cm-tools"><span class="cm-search">${icon('search')}<input id="cm-q" type="search" placeholder="Search name or subject" aria-label="Search campaigns" value="${esc(S.q)}"></span>
          <select id="cm-sort" aria-label="Sort"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="name">Name A to Z</option><option value="sent">Recently sent</option><option value="opens">Best open rate</option></select></div></div>
      <div id="cm-bar" class="cm-bar" hidden></div><div id="cm-body" aria-live="polite">${skeleton(4)}</div>`;
    $('#cm-sort').value = S.sort;

    // the key numbers of everything that has gone out, worked out from the list itself
    function paintKpis() {
      const out = live().filter((c) => c.stats.sent), sum = (k) => out.reduce((n, c) => n + (c.stats[k] || 0), 0);
      const sent = sum('sent'), queued = live().filter((c) => c.status === 'scheduled').length, drafts = live().filter((c) => c.status === 'draft').length;
      const k = (label, v, small) => `<div class="kpi"><span>${label}</span><b>${v}</b><small>${small}</small></div>`;
      $('#cm-kpis').innerHTML = rows.length ? `<div class="kpis">${k('Emails delivered', num(sent), `${out.length} campaign${out.length === 1 ? '' : 's'}`)}${k('Open rate', pct(sum('opens'), sent), `${num(sum('opens'))} opened`)}${k('Click rate', pct(sum('clicks'), sent), `${num(sum('clicks'))} clicked`)}${k('Unsubscribed', num(sum('unsubs')), pct(sum('unsubs'), sent) + ' of delivered')}${k('Coming up', num(queued), `${drafts} draft${drafts === 1 ? '' : 's'} to finish`)}</div>` : '';
    }

    const live = () => rows.filter((c) => !c.archived);
    const visible = () => {
      const q = S.q.toLowerCase();
      return rows.filter((c) => (S.tab === 'archived' ? c.archived : !c.archived && (S.tab === 'all' || c.status === S.tab)) && (!q || c.name.toLowerCase().includes(q) || (c.subject || '').toLowerCase().includes(q))).sort(SORTS[S.sort] || SORTS.new);
    };

    function paintTabs() {
      const n = (t) => (t === 'all' ? live().length : t === 'archived' ? rows.filter((c) => c.archived).length : live().filter((c) => c.status === t).length);
      if (S.tab !== 'all' && !n(S.tab) && S.tab !== 'archived') S.tab = 'all';
      $('#cm-tabs').innerHTML = TABS.filter(([t]) => t === 'all' || n(t) > 0 || t === S.tab).map(([t, l]) => `<button type="button" role="tab" aria-selected="${S.tab === t}" class="tab ${S.tab === t ? 'on' : ''}" data-t="${t}">${l} <span class="cm-n">${n(t)}</span></button>`).join('');
    }
    function paintBar() {
      const bar = $('#cm-bar'), ids = [...sel].filter((id) => rows.some((r) => r.id === id));
      bar.hidden = !ids.length; if (!ids.length) return;
      const arch = S.tab === 'archived';
      bar.innerHTML = `<b>${ids.length} selected</b>${arch ? `<button type="button" class="small" data-b="unarchive">${item('refresh', 'Restore')}</button>` : `<button type="button" class="small" data-b="archive">${item('archive', 'Archive')}</button>`}<button type="button" class="small danger" data-b="delete">${item('trash', 'Delete')}</button><span class="grow"></span><button type="button" class="small ghost" data-b="clear">${item('x', 'Clear selection')}</button>`;
    }
    function paintBody() {
      const list = visible(), body = $('#cm-body');
      if (!rows.length) { body.innerHTML = `<div class="card empty">${icon('campaigns', 32)}<h2>No campaigns yet</h2><p>A campaign is one email you send to a list. You can write it, preview it on desktop and phone, and send a test to yourself first.</p><button type="button" class="primary" id="e-new">${icon('plus')} Write your first campaign</button></div>`; $('#e-new').onclick = () => go('#/campaign/new'); return; }
      if (!list.length) { body.innerHTML = `<div class="card empty">${icon(S.q ? 'search' : 'archive', 28)}<p>${S.q ? `No campaign matches “${esc(S.q)}”.` : S.tab === 'archived' ? 'Nothing is archived.' : 'Nothing here yet.'}</p>${S.q ? '<button type="button" id="cm-clear">Clear search</button>' : ''}</div>`; $('#cm-clear')?.addEventListener('click', () => { S.q = ''; $('#cm-q').value = ''; paint(); }); return; }
      const meter = (v, base) => (base ? `<b>${pct(v, base)}</b><span class="cm-meter" aria-hidden="true"><i style="width:${Math.min(100, (v / base) * 100)}%"></i></span><div class="hint">${num(v)}</div>` : '<span class="hint">–</span>');
      const row = (c) => {
        const t = c.stats.total || 0, pctDone = t ? Math.min(100, Math.round((c.stats.sent / t) * 100)) : 0;
        const status = c.status === 'sending' ? `<span class="badge sending">sending</span><div class="progress cm-prog" title="${c.stats.sent} of ${t} sent"><i style="width:${pctDone}%"></i></div><div class="hint">${c.stats.sent} of ${t}</div>`
          : c.status === 'scheduled' ? `<span class="badge scheduled">scheduled</span><div class="hint">${dt(c.scheduled_at)}</div>`
          : c.status === 'paused' ? `<span class="badge paused">paused</span>${c.pause_reason ? `<div class="hint" title="${esc(c.pause_reason)}">${esc(c.pause_reason.slice(0, 60))}${c.pause_reason.length > 60 ? '…' : ''}</div>` : ''}`
          : `<span class="badge ${esc(c.status)}">${esc(c.status)}</span>`;
        const primary = c.status === 'draft' ? ['edit', 'edit', 'Continue'] : c.status === 'scheduled' ? ['edit', 'edit', 'Edit'] : c.status === 'paused' ? ['resume', 'play', 'Resume'] : c.status === 'sending' ? ['results', 'eye', 'Watch'] : ['results', 'analytics', 'Results'];
        const appr = c.approval && c.approval !== 'none' && APPR[c.approval];
        return `<tr class="ct-row cm-row ${sel.has(c.id) ? 'sel' : ''}" data-id="${c.id}"><td class="cm-ck"><input type="checkbox" class="sel" value="${c.id}" ${sel.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(c.name)}"></td>
          <td class="cm-main"><a class="cm-name" href="#/${editable(c) ? 'campaign/edit' : 'campaign'}/${c.id}" title="Double-click to rename">${esc(c.name)}</a>${appr ? ` <span class="badge ${appr[0]}">${appr[1]}${c.approval_new ? ' · new' : ''}</span>` : ''}<div class="cm-subject">${esc(c.subject || '(no subject yet)')}</div></td>
          <td class="cm-status">${status}</td>
          <td class="cm-num" data-l="Delivered">${c.stats.sent ? `<b>${num(c.stats.sent)}</b>` : '<span class="hint">–</span>'}</td>
          <td class="cm-num" data-l="Opened">${meter(c.stats.opens, c.stats.sent)}</td>
          <td class="cm-num" data-l="Clicked">${meter(c.stats.clicks, c.stats.sent)}</td>
          <td class="cm-date" data-l="Date">${day(c.sent_at || c.scheduled_at || c.created_at)}</td>
          <td class="cm-acts"><button type="button" class="small ${c.status === 'paused' ? 'primary' : ''}" data-a="${primary[0]}">${item(primary[1], primary[2])}</button><button type="button" class="small ghost icon cm-more" data-a="more" aria-haspopup="menu" aria-label="More actions for ${esc(c.name)}" title="Rename, duplicate, archive, delete">${icon('more')}</button></td></tr>`;
      };
      body.innerHTML = `<div class="table-wrap cm-table"><table><thead><tr><th class="cm-ck"><input type="checkbox" id="cm-all" aria-label="Select all shown"></th><th>Campaign</th><th>Status</th><th class="cm-num">Delivered</th><th class="cm-num">Opened</th><th class="cm-num">Clicked</th><th>Date</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${list.map(row).join('')}</tbody></table></div><div class="hint cm-count">${list.length} campaign${list.length === 1 ? '' : 's'}</div>`;
      const all = $('#cm-all'); all.checked = list.every((c) => sel.has(c.id)); all.indeterminate = !all.checked && list.some((c) => sel.has(c.id));
    }
    const paint = () => { paintKpis(); paintTabs(); paintBar(); paintBody(); };
    async function load() { const r = await api('/campaigns'); if (my !== nav()) return; rows = r; paint(); }

    // ----- actions
    const find = (id) => rows.find((r) => r.id === id);
    const rename = (id) => {
      const el = $(`.cm-row[data-id="${id}"] .cm-name`), c = find(id); if (!el || !c) return;
      inlineEdit(el, { value: c.name, max: 120, label: 'Campaign name', onSave: async (v) => { try { await api(`/campaigns/${id}/rename`, 'POST', { name: v }); toast('Renamed to “' + v + '”'); } catch (e) { toast(e.message, true); } }, onDone: () => load() });
    };
    const open = guard(async (c, how) => {
      if (how === 'edit') return editable(c) ? go('#/campaign/edit/' + c.id) : lockedEditModal(await api('/campaigns/' + c.id));
      if (how === 'results') return go('#/campaign/' + c.id);
      if (how === 'resume') { await api(`/campaigns/${c.id}/resume`, 'POST'); toast('Sending resumed'); return load(); }
    });
    const archive = guard(async (c, on) => { await api(`/campaigns/${c.id}/archive`, 'POST', { archived: on }); toast(on ? `“${c.name}” archived. Find it under Archived.` : `“${c.name}” restored.`); sel.delete(c.id); await load(); });
    const remove = guard(async (c) => {
      if (c.status === 'sending') return toast('This campaign is sending right now. Pause it first.', true);
      if (!confirm(`Delete “${c.name}”?\n\nIts report and send history are deleted too. This cannot be undone.${c.status === 'sent' ? '\n\nTip: Archive hides it without losing the results.' : ''}`)) return;
      await api('/campaigns/' + c.id, 'DELETE'); toast('Campaign deleted'); sel.delete(c.id); await load();
    });
    const more = (c, anchor) => menu(anchor, [
      [item('edit', 'Rename'), () => rename(c.id)],
      [item('copy', 'Duplicate'), () => guard(() => dupCampaign(c.id))()],
      [item('templates', 'Save as template'), () => guard(() => campToTemplate(c))()],
      editable(c) ? [item('mail', 'Edit email'), () => open(c, 'edit')] : [item('eye', 'View / rename (locked)'), () => open(c, 'edit')],
      c.stats.sent || ['sending', 'sent', 'paused'].includes(c.status) ? [item('analytics', 'Analysis'), () => go(`#/campaign/${c.id}/analysis`)] : null,
      c.status === 'sending' ? [item('pause', 'Pause sending'), guard(async () => { await api(`/campaigns/${c.id}/pause`, 'POST'); toast('Paused'); load(); })] : null,
      ['sent', 'sending'].includes(c.status) ? [item('external', c.public_archive ? 'Take off the public archive' : 'Publish on the public archive'), guard(async () => {
        await api(`/campaigns/${c.id}/public`, 'POST', { on: !c.public_archive });
        if (!c.public_archive) { const a = await api('/archive'); try { await navigator.clipboard.writeText(a.url + '/' + c.id); } catch {} toast('Published. The link is copied: anyone with it can read this email.'); } else toast('Taken off the public archive');
        load();
      })] : null,
      c.archived ? [item('refresh', 'Restore from archive'), () => archive(c, false)] : (c.status !== 'sending' ? [item('archive', 'Archive'), () => archive(c, true)] : null),
      c.status !== 'sending' ? [item('trash', 'Delete…'), () => remove(c), true] : null,
    ]);

    // ----- events
    $('#c-new').onclick = () => go('#/campaign/new');
    $('#cm-q').oninput = debounce((e) => { S.q = e.target.value.trim(); paint(); }, 150);
    $('#cm-sort').onchange = (e) => { S.sort = e.target.value; store.set('cmSort', S.sort); paintBody(); };
    $('#cm-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (!b) return; S.tab = b.dataset.t; store.set('cmTab', S.tab === 'archived' ? 'all' : S.tab); sel.clear(); paint(); };
    $('#cm-bar').onclick = guard(async (e) => {
      const act = e.target.closest('[data-b]')?.dataset.b; if (!act) return;
      if (act === 'clear') { sel.clear(); return paint(); }
      const ids = [...sel];
      if (act === 'delete' && !confirm(`Delete ${ids.length} campaign${ids.length === 1 ? '' : 's'} and their reports?\n\nThis cannot be undone. Archive them instead if you may want the results later.`)) return;
      const r = await api('/campaigns/bulk', 'POST', { ids, action: act });
      toast(`${r.done} ${act === 'delete' ? 'deleted' : act === 'archive' ? 'archived' : 'restored'}${r.skipped ? `. ${r.skipped} skipped (still sending).` : '.'}`);
      sel.clear(); await load();
    });
    const bodyEl = $('#cm-body');
    bodyEl.addEventListener('click', (e) => {
      const tr = e.target.closest('.cm-row'); if (!tr || e.target.closest('input')) return;
      const c = find(+tr.dataset.id); if (!c) return;
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'more') { e.stopPropagation(); return more(c, e.target.closest('[data-a]')); }
      if (a) return open(c, a);
      if (e.target.closest('a')) e.preventDefault();
      if (e.target.closest('.cm-ck')) return;
      const go1 = () => open(c, editable(c) ? 'edit' : 'results');
      if (e.target.closest('.cm-name')) { clearTimeout(nameTimer); nameTimer = setTimeout(go1, 260); return; } // a double-click renames instead of opening
      go1();
    });
    let nameTimer = 0;
    bodyEl.addEventListener('dblclick', (e) => { const n = e.target.closest('.cm-name'); if (n) { e.preventDefault(); clearTimeout(nameTimer); rename(+n.closest('.cm-row').dataset.id); } });
    bodyEl.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'cm-all') { for (const c of visible()) (t.checked ? sel.add(c.id) : sel.delete(c.id)); return paint(); }
      if (t.classList.contains('sel')) { const id = +t.value; t.checked ? sel.add(id) : sel.delete(id); t.closest('tr').classList.toggle('sel', t.checked); paintBar(); }
    });

    await load();
    // keep progress fresh while something is sending, but never while you are typing or a menu is open
    every(() => { if (rows.some((r) => r.status === 'sending') && !$('input.ct-edit') && !$('.ct-menu')) load().catch(() => {}); }, 5000);
  };
}
