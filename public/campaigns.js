// The Campaigns screen: find, rename, duplicate, archive and delete campaigns without opening them,
// see what each one needs from you, and act on several at once.
import { createMenu, createAsk, inlineEdit } from './ui.js';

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
  const APPR = { pending: '⏳ awaiting approval', approved: '✅ approved', changes: '✎ changes requested', stale: '⚠ edited since approval' };

  views.campaigns = async () => {
    const my = nav();
    let rows = [];
    main.innerHTML = `<div class="row between"><div><h1>Campaigns</h1><p class="sub">Bulk emails you send to your lists. Double-click a name to rename it.</p></div><button class="primary" id="c-new">＋ New campaign</button></div>
      <div class="row ct-tools"><input id="cm-q" type="search" placeholder="Search campaigns by name or subject…" aria-label="Search campaigns" value="${esc(S.q)}">
        <select id="cm-sort" aria-label="Sort" style="width:auto"><option value="new">Newest first</option><option value="old">Oldest first</option><option value="name">Name A–Z</option><option value="sent">Recently sent</option><option value="opens">Best open rate</option></select></div>
      <div class="tabs cm-tabs" id="cm-tabs" role="tablist"></div><div id="cm-bar" class="ct-bar" hidden></div><div id="cm-body" aria-live="polite"></div>`;
    $('#cm-sort').value = S.sort;

    const live = () => rows.filter((c) => !c.archived);
    const visible = () => {
      const q = S.q.toLowerCase();
      return rows.filter((c) => (S.tab === 'archived' ? c.archived : !c.archived && (S.tab === 'all' || c.status === S.tab)) && (!q || c.name.toLowerCase().includes(q) || (c.subject || '').toLowerCase().includes(q))).sort(SORTS[S.sort] || SORTS.new);
    };

    function paintTabs() {
      const n = (t) => (t === 'all' ? live().length : t === 'archived' ? rows.filter((c) => c.archived).length : live().filter((c) => c.status === t).length);
      if (S.tab !== 'all' && !n(S.tab) && S.tab !== 'archived') S.tab = 'all';
      $('#cm-tabs').innerHTML = TABS.filter(([t]) => t === 'all' || n(t) > 0 || t === S.tab).map(([t, l]) => `<button role="tab" aria-selected="${S.tab === t}" class="tab ${S.tab === t ? 'on' : ''}" data-t="${t}">${l} <span class="cm-n">${n(t)}</span></button>`).join('');
    }
    function paintBar() {
      const bar = $('#cm-bar'), ids = [...sel].filter((id) => rows.some((r) => r.id === id));
      bar.hidden = !ids.length; if (!ids.length) return;
      const arch = S.tab === 'archived';
      bar.innerHTML = `<b>${ids.length} selected</b><span class="ct-acts">${arch ? '<button class="small" data-b="unarchive">↩ Restore</button>' : '<button class="small" data-b="archive">🗄 Archive</button>'}<button class="small danger" data-b="delete">🗑 Delete</button><button class="small ghost" data-b="clear">✕ Clear</button></span>`;
    }
    function paintBody() {
      const list = visible(), body = $('#cm-body');
      if (!rows.length) { body.innerHTML = '<div class="card empty"><h2 style="margin-top:0">No campaigns yet</h2><p>A campaign is one email you send to a list. You can write it, preview it on desktop and phone, and send a test to yourself first.</p><button class="primary" id="e-new">＋ Write your first campaign</button></div>'; $('#e-new').onclick = () => go('#/campaign/new'); return; }
      if (!list.length) { body.innerHTML = `<div class="card empty">${S.q ? `No campaign matches “${esc(S.q)}”.` : S.tab === 'archived' ? 'Nothing is archived.' : 'Nothing here.'}</div>`; return; }
      const row = (c) => {
        const t = c.stats.total || 0, pctDone = t ? Math.min(100, Math.round((c.stats.sent / t) * 100)) : 0;
        const status = c.status === 'sending' ? `<span class="badge sending">sending</span><div class="progress cm-prog" title="${c.stats.sent} of ${t} sent"><i style="width:${pctDone}%"></i></div><div class="hint">${c.stats.sent} of ${t}</div>`
          : c.status === 'scheduled' ? `<span class="badge scheduled">scheduled</span><div class="hint">⏰ ${dt(c.scheduled_at)}</div>`
          : c.status === 'paused' ? `<span class="badge paused">paused</span>${c.pause_reason ? `<div class="hint" title="${esc(c.pause_reason)}">${esc(c.pause_reason.slice(0, 60))}${c.pause_reason.length > 60 ? '…' : ''}</div>` : ''}`
          : `<span class="badge ${esc(c.status)}">${esc(c.status)}</span>`;
        const primary = c.status === 'draft' ? ['edit', '✏ Continue', 'primary'] : c.status === 'scheduled' ? ['edit', '✏ Edit', ''] : c.status === 'paused' ? ['resume', '▶ Resume', 'primary'] : c.status === 'sending' ? ['results', '👁 Watch', ''] : ['results', '📈 Results', ''];
        return `<tr class="ct-row cm-row ${sel.has(c.id) ? 'sel' : ''}" data-id="${c.id}"><td class="ct-ck"><input type="checkbox" class="sel" value="${c.id}" ${sel.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(c.name)}"></td>
          <td><b class="cm-name" title="Double-click to rename">${esc(c.name)}</b>${c.approval && c.approval !== 'none' ? ` <span class="badge appr-${esc(c.approval)}">${APPR[c.approval] || ''}${c.approval_new ? ' · NEW' : ''}</span>` : ''}<div class="hint">${esc(c.subject || '(no subject yet)')}</div></td>
          <td>${status}</td>
          <td>${c.stats.sent ? `${c.stats.sent} sent<div class="hint">${pct(c.stats.opens, c.stats.sent)} opened · ${pct(c.stats.clicks, c.stats.sent)} clicked</div>` : '<span class="hint">–</span>'}</td>
          <td class="hint">${dt(c.sent_at || c.scheduled_at || c.created_at)}</td>
          <td style="white-space:nowrap"><button class="small ${primary[2]}" data-a="${primary[0]}">${primary[1]}</button> <button class="ct-more cm-more" data-a="more" aria-label="More actions for ${esc(c.name)}" title="Rename, duplicate, archive, delete…">⋯</button></td></tr>`;
      };
      body.innerHTML = `<div class="tablewrap"><table><tr><th class="ct-ck"><input type="checkbox" id="cm-all" aria-label="Select all shown"></th><th>Campaign</th><th>Status</th><th>Results</th><th>Date</th><th></th></tr>${list.map(row).join('')}</table></div><div class="hint" style="margin-top:8px">${list.length} campaign${list.length === 1 ? '' : 's'}</div>`;
      const all = $('#cm-all'); all.checked = list.every((c) => sel.has(c.id)); all.indeterminate = !all.checked && list.some((c) => sel.has(c.id));
    }
    const paint = () => { paintTabs(); paintBar(); paintBody(); };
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
      ['✏ Rename', () => rename(c.id)],
      ['⧉ Duplicate', () => guard(() => dupCampaign(c.id))()],
      ['💾 Save as template', () => guard(() => campToTemplate(c))()],
      editable(c) ? ['📝 Edit email', () => open(c, 'edit')] : ['🔒 View / rename (locked)', () => open(c, 'edit')],
      c.stats.sent || ['sending', 'sent', 'paused'].includes(c.status) ? ['📊 Analysis', () => go(`#/campaign/${c.id}/analysis`)] : null,
      c.status === 'sending' ? ['⏸ Pause sending', guard(async () => { await api(`/campaigns/${c.id}/pause`, 'POST'); toast('Paused'); load(); })] : null,
      ['sent', 'sending'].includes(c.status) ? [c.public_archive ? '🌐 Take off the public archive' : '🌐 Publish on the public archive', guard(async () => {
        await api(`/campaigns/${c.id}/public`, 'POST', { on: !c.public_archive });
        if (!c.public_archive) { const a = await api('/archive'); try { await navigator.clipboard.writeText(a.url + '/' + c.id); } catch {} toast('Published. The link is copied: anyone with it can read this email.'); } else toast('Taken off the public archive');
        load();
      })] : null,
      c.archived ? ['↩ Restore from archive', () => archive(c, false)] : (c.status !== 'sending' ? ['🗄 Archive', () => archive(c, true)] : null),
      c.status !== 'sending' ? ['🗑 Delete…', () => remove(c), true] : null,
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
