// Clients: a dashboard of every client with their health at a glance, a profile page for each one (checklist, results, notes), and safe ways to add, archive and delete them.
import { createMenu, skeleton } from './ui.js';
import { icon } from './icons.js';

export function initClients(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, store, views, nav, switchClient, ws, applyClients, debounce, colors } = h;
  const menu = createMenu();
  const HEALTH = { good: ['ok', 'Healthy'], attention: ['error', 'Needs attention'], new: ['info', 'Getting started'], idle: ['', 'Quiet'], archived: ['', 'Archived'] };
  const ORDER = { attention: 0, new: 1, idle: 2, good: 3, archived: 4 };
  const prefs = () => ({ view: 'cards', filter: 'active', sort: 'pinned', ...store.get('clPrefs', {}) });
  const setPrefs = (p) => store.set('clPrefs', { ...prefs(), ...p });
  const pct = (v) => (v === null || v === undefined ? '—' : v + '%');
  const num = (n) => Number(n || 0).toLocaleString();
  const initials = (n) => String(n).replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase() || '?';
  const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const ago = (t) => { if (!t) return 'never'; const d = Math.floor((Date.now() - t) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 30 ? d + ' days ago' : day(t); };
  const soon = (t) => { const d = Math.floor((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000); return `${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : 'in ' + d + ' days'} at ${clock(t)}`; };
  const here = (c) => String(c.id) === String(ws());
  const goTo = (c, hash = '#/') => { if (here(c)) go(hash); else { try { sessionStorage.setItem('mp_goto', hash); } catch { /* the page still opens */ } switchClient(c.id); } };
  const swatches = (sel) => `<div class="swatches">${colors.map((c) => `<button type="button" class="sw ${c === sel ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>`;
  const bindSw = (el, onPick) => $$('.sw', el).forEach((b) => { b.onclick = () => { $$('.sw', el).forEach((x) => x.classList.toggle('on', x === b)); el.dataset.color = b.dataset.c; onPick?.(b.dataset.c); }; });
  const pill = (c) => `<span class="badge ${HEALTH[c.health][0]}">${HEALTH[c.health][1]}</span>`;
  const bar = (v) => `<div class="cl-bar" role="progressbar" aria-valuenow="${v}" aria-valuemin="0" aria-valuemax="100" aria-label="Setup progress"><i style="width:${v}%"></i></div>`;
  const reload = async () => { const r = await api('/workspaces'); applyClients(r); return r; };

  // ------------------------------------------------------------ adding a client
  function newClient() {
    const live = h.clients().filter((c) => !c.archived), col = colors[h.clients().length % colors.length];
    const m = modal(`<h2>New client</h2><p class="hint" style="margin-top:-6px">Each client gets their own contacts, sending accounts, campaigns and reports, completely separate.</p>
      <div class="field"><label>Client name</label><input id="nc-name" data-nodraft placeholder="e.g. Chams Access" maxlength="60"></div>
      <div class="field"><label>Colour <span class="hint">(shown across the app so you always know who you are working for)</span></label><div id="nc-col" data-color="${col}">${swatches(col)}</div></div>
      <div class="two"><div class="field"><label>Main contact <span class="hint">(optional)</span></label><input id="nc-cn" data-nodraft maxlength="80" placeholder="Name"></div><div class="field"><label>Their email <span class="hint">(optional)</span></label><input id="nc-ce" data-nodraft maxlength="120" placeholder="name@theirbusiness.com"></div></div>
      <div class="field"><label>Website <span class="hint">(optional)</span></label><input id="nc-web" data-nodraft maxlength="200" placeholder="https://theirbusiness.com"></div>
      ${live.length ? `<div class="field"><label>Reuse your templates from <span class="hint">(optional)</span></label><select id="nc-copy" data-nodraft><option value="">Start empty</option>${live.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><div class="hint">Copies that client’s saved templates. Contacts, sending accounts and passwords are never copied.</div></div>` : ''}
      <div class="row" style="margin-top:12px"><button class="primary" id="nc-go">Create client</button><button id="nc-x">Cancel</button></div>`);
    bindSw($('#nc-col', m.el)); setTimeout(() => $('#nc-name', m.el).focus(), 30);
    $('#nc-x', m.el).onclick = m.close;
    const create = guard(async () => {
      const r = await api('/workspaces', 'POST', { name: $('#nc-name', m.el).value, color: $('#nc-col', m.el).dataset.color, contact_name: $('#nc-cn', m.el).value, contact_email: $('#nc-ce', m.el).value, website: $('#nc-web', m.el).value, copy_from: $('#nc-copy', m.el)?.value || '' });
      m.close(); await reload(); toast(r.copied ? `Client created, with ${r.copied} templates copied.` : 'Client created. Follow the checklist to get them ready.'); go('#/client/' + r.id);
    });
    $('#nc-go', m.el).onclick = create; $('#nc-name', m.el).onkeydown = (e) => { if (e.key === 'Enter') create(); };
  }

  // ------------------------------------------------------------ safe ways to archive and delete
  const archive = (c, after) => guard(async () => {
    if (!c.archived && !confirm(`Archive “${c.name}”? Its campaigns stop sending until you restore it. Nothing is deleted.`)) return;
    await api('/workspaces/' + c.id, 'PUT', { archived: !c.archived });
    if (!c.archived && here(c)) { const next = h.clients().find((x) => !x.archived && x.id !== c.id); return switchClient(next ? next.id : 1); }
    await reload(); toast(c.archived ? 'Client restored' : 'Client archived. Sending is stopped.'); after();
  });
  function deleteModal(c) {
    const m = modal(`<h2>Delete “${esc(c.name)}” for good?</h2><div class="card state-error"><p style="margin:0">This permanently removes <b>${num(c.contacts)} contacts</b>, ${c.campaigns} campaign${c.campaigns === 1 ? '' : 's'}, templates, forms, sending accounts and reports for this client. <b>It cannot be undone.</b></p></div>
      <p class="hint">If you only want to stop sending, archive the client instead. You can restore it later.</p><div class="field"><label>Type the client’s name to confirm</label><input id="dl-n" data-nodraft autocomplete="off" placeholder="${esc(c.name)}"></div>
      <div class="row"><button class="danger" id="dl-go" disabled>Delete forever</button><button id="dl-x">Cancel</button></div>`);
    $('#dl-n', m.el).oninput = (e) => { $('#dl-go', m.el).disabled = e.target.value.trim().toLowerCase() !== c.name.toLowerCase(); };
    $('#dl-x', m.el).onclick = m.close;
    $('#dl-go', m.el).onclick = guard(async () => { await api('/workspaces/' + c.id, 'DELETE', { confirm: $('#dl-n', m.el).value }); m.close(); await reload(); toast('Client deleted'); go('#/clients'); });
  }

  // ------------------------------------------------------------ the dashboard of clients
  views.clients = async () => {
    const my = nav(), r = await reload(); if (my !== nav()) return;
    const all = r.workspaces, P = prefs(), q = { text: '' };
    if (!store.get('clPrefs', {}).view) P.view = 'table';
    const live = all.filter((c) => !c.archived);
    const counts = { active: live.length, attention: live.filter((c) => c.health === 'attention').length, new: live.filter((c) => c.health === 'new').length, archived: all.length - live.length, all: all.length };
    const inView = () => {
      let list = all.filter((c) => (P.filter === 'all' ? true : P.filter === 'archived' ? c.archived : P.filter === 'active' ? !c.archived : !c.archived && c.health === P.filter));
      if (q.text) list = list.filter((c) => `${c.name} ${c.contact_name} ${c.website} ${c.industry}`.toLowerCase().includes(q.text));
      const by = { pinned: (a, b) => (b.pinned - a.pinned) || a.name.localeCompare(b.name), name: (a, b) => a.name.localeCompare(b.name), contacts: (a, b) => b.contacts - a.contacts, sent: (a, b) => b.sent30 - a.sent30, health: (a, b) => ORDER[a.health] - ORDER[b.health] || a.name.localeCompare(b.name), recent: (a, b) => (b.last_sent_at || 0) - (a.last_sent_at || 0) }[P.sort];
      return list.sort(by);
    };
    const totals = () => {
      const sent = live.reduce((t, c) => t + c.sent30, 0), withRate = live.filter((c) => c.open_rate !== null && c.sent30);
      const open = withRate.length ? Math.round(withRate.reduce((t, c) => t + c.open_rate * c.sent30, 0) / withRate.reduce((t, c) => t + c.sent30, 0) * 10) / 10 : null;
      return [[live.length, 'Active clients'], [num(live.reduce((t, c) => t + c.contacts, 0)), 'Contacts'], [num(sent), 'Emails sent, 30 days'], [pct(open), 'Average open rate'], [live.reduce((t, c) => t + c.scheduled7, 0), 'Sends planned this week'], [counts.attention, 'Need attention']];
    };
    const issues = live.flatMap((c) => c.issues.map((i) => ({ c, i })));
    const dot = (color) => `<i class="ws-dot" style="background:${esc(color)}"></i>`;
    main.innerHTML = `<div class="cls" id="cls-root">
      <div class="page-head"><div><h1>Clients</h1><p class="sub">Who needs you today, what is going out, and how each is doing. Every client’s contacts, accounts and campaigns stay completely separate.</p></div>
        <div class="row">${window.__mpRole === 'operator' ? '' : `<button id="cl-sample" title="A made-up client with a test outbox, so you can practise without emailing anyone">${icon('play')} Practice client</button>`}<button class="primary adm" id="cl-new">${icon('plus')} New client</button></div></div>
      <div class="kpis">${totals().map(([v, l], i) => `<div class="kpi ${i === 5 && v ? 'bad' : ''}"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
      ${issues.length || r.upcoming.length ? `<div class="cls-two">
        ${issues.length ? `<section class="cls-panel"><h2>${icon('alert', 15)} Needs you today <span class="hint">${issues.length}</span></h2>${issues.slice(0, 8).map(({ c, i }, k) => `<div class="cls-line">${dot(c.color)}<b>${esc(c.name)}</b><span>${esc(i.text)}</span><button class="small" data-fix="${k}">${esc(i.action)}</button></div>`).join('')}${issues.length > 8 ? `<div class="hint cls-line">…and ${issues.length - 8} more. Open a client to see everything.</div>` : ''}</section>` : ''}
        ${r.upcoming.length ? `<section class="cls-panel"><h2>${icon('clock', 15)} Going out in the next 7 days <span class="hint">${r.upcoming.length}</span></h2>${r.upcoming.map((u) => `<div class="cls-line">${dot(u.color)}<b>${esc(u.client)}</b><span>${esc(u.name)}</span><small class="hint">${esc(soon(u.at))}</small></div>`).join('')}</section>` : ''}
      </div>` : ''}
      <div class="toolbar"><input id="cl-q" type="search" data-nodraft placeholder="Search clients…" aria-label="Search clients"><div class="seg cls-filter" id="cl-f" role="group" aria-label="Show">${[['active', 'Active'], ['attention', 'Needs attention'], ['new', 'Getting started'], ['archived', 'Archived'], ['all', 'All']].filter(([k]) => counts[k] || k === 'active').map(([k, l]) => `<button type="button" class="${P.filter === k ? 'on' : ''}" data-flt="${k}" aria-pressed="${P.filter === k}">${l} <small>${counts[k]}</small></button>`).join('')}</div><span class="grow"></span>
        <select id="cl-s" data-nodraft aria-label="Sort by">${[['pinned', 'Pinned, then A–Z'], ['name', 'Name'], ['health', 'Needs attention first'], ['contacts', 'Most contacts'], ['sent', 'Most sent'], ['recent', 'Last sent']].map(([k, l]) => `<option value="${k}" ${P.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="seg" id="cl-v" role="group" aria-label="Layout"><button type="button" data-v="table" class="${P.view === 'table' ? 'on' : ''}">${icon('list', 14)} Table</button><button type="button" data-v="cards" class="${P.view === 'cards' ? 'on' : ''}">${icon('templates', 14)} Cards</button></div></div>
      <div id="cl-body"></div><p class="hint cls-note">Archiving a client stops all of its sending and hides it from the switcher. Nothing is deleted, and you can restore it at any time.</p></div>`;
    const root = $('#cls-root');
    $('#cl-new').onclick = newClient;
    $('#cl-sample')?.addEventListener('click', guard(async () => {
      const r = await api('/workspaces/sample', 'POST', {});
      await reload(); toast(r.existed ? 'The practice client is already here.' : 'Practice client ready. Nothing you send from it leaves MailPilot.'); go('#/client/' + r.id);
    }));

    const moreBtn = (c) => `<button type="button" class="small icon ghost" data-more="${c.id}" aria-label="More for ${esc(c.name)}">${icon('more', 15)}</button>`;
    const marks = (c) => `${c.pinned ? icon('star', 13, 'Pinned') : ''}${here(c) ? ' <span class="badge info">current</span>' : ''}`;
    const av = (c, big = '') => `<span class="cls-av ${big}" style="background-color:${esc(c.color)}" aria-hidden="true">${esc(initials(c.name))}</span>`;
    const about = (c) => esc(c.contact_name || c.industry || (c.website || '').replace(/^https?:\/\//, '') || 'No details yet');
    function paint() {
      const list = inView(), body = $('#cl-body'), P2 = P;
      if (!list.length) { body.innerHTML = all.length <= 1 && !q.text ? `<div class="cls-panel empty">${icon('clients', 30)}<h2>Add your first client</h2><p>Each client you add gets a separate space with its own contacts, sending accounts, campaigns and reports.</p><button class="primary adm" id="cl-new2">${icon('plus')} New client</button></div>` : `<div class="cls-panel empty">${icon('search', 26)}<p>No clients match. Try another filter or search.</p></div>`; $('#cl-new2')?.addEventListener('click', newClient); return; }
      if (P2.view === 'table') {
        body.innerHTML = `<div class="table-wrap"><table class="cls-t"><thead><tr><th>Client</th><th>Status</th><th>Contacts</th><th>Sent 30d</th><th>Opened</th><th>Clicked</th><th>Last sent</th><th>Next send</th><th><span class="sr-only">Actions</span></th></tr></thead><tbody>${list.map((c) => `<tr class="click" data-id="${c.id}"><td><div class="cls-who">${av(c)}<div><a href="#/client/${c.id}">${esc(c.name)}</a> ${marks(c)}<small>${about(c)}</small></div></div></td><td>${pill(c)}${!c.archived && c.progress < 100 ? `<small class="cls-sub">${c.progress}% set up</small>` : ''}</td><td>${num(c.contacts)}</td><td>${num(c.sent30)}${c.sending ? `<small class="cls-sub ok">${c.sending} sending now</small>` : ''}</td><td>${pct(c.open_rate)}</td><td>${pct(c.click_rate)}</td><td>${esc(ago(c.last_sent_at))}</td><td>${c.next_send_at ? esc(soon(c.next_send_at)) : '—'}</td><td><div class="cls-acts">${c.archived ? '' : `<button class="small" data-open="${c.id}">Open</button>`}${moreBtn(c)}</div></td></tr>`).join('')}</tbody></table></div>`;
        return;
      }
      body.innerHTML = `<div class="cls-grid">${list.map((c) => `<article class="cls-card ${c.archived ? 'arch' : ''}">
        <div class="cls-who">${av(c)}<div><a href="#/client/${c.id}">${esc(c.name)}</a> ${marks(c)}<small>${about(c)}</small></div>${pill(c)}</div>
        <div class="cls-nums"><div><b>${num(c.contacts)}</b><small>Contacts${c.new_contacts30 ? ` +${c.new_contacts30}` : ''}</small></div><div><b>${num(c.sent30)}</b><small>Sent 30d</small></div><div><b>${pct(c.open_rate)}</b><small>Opened</small></div><div><b>${pct(c.click_rate)}</b><small>Clicked</small></div></div>
        ${c.issues.slice(0, 2).map((i, k) => `<div class="cls-issue">${icon('alert', 14)}<span>${esc(i.text)}</span><button class="small" data-iss="${c.id}:${k}">${esc(i.action)}</button></div>`).join('')}
        ${!c.archived && c.progress < 100 && c.next_step ? `<div><div class="row between"><small><b>${c.progress}%</b> set up</small><small class="hint">Next: ${esc(c.next_step.label)}</small></div>${bar(c.progress)}</div>` : ''}
        <div class="cls-foot"><span class="hint">${c.sending ? `<b class="ok">${c.sending} sending now</b> · ` : ''}Last sent ${esc(ago(c.last_sent_at))}${c.next_send_at ? ` · Next ${esc(soon(c.next_send_at))}` : ''}</span><span class="grow"></span>${c.archived ? '' : `<button class="small" data-open="${c.id}">${here(c) ? 'Go to dashboard' : 'Open'}</button>`}${moreBtn(c)}</div></article>`).join('')}</div>`;
    }
    paint();

    const byId = (id) => all.find((x) => String(x.id) === String(id));
    root.onclick = guard(async (e) => {
      const t = e.target;
      const f = t.closest('[data-flt]'); if (f) { P.filter = f.dataset.flt; setPrefs({ filter: P.filter }); $$('#cl-f button').forEach((x) => { x.classList.toggle('on', x === f); x.setAttribute('aria-pressed', x === f); }); return paint(); }
      const v = t.closest('[data-v]'); if (v) { P.view = v.dataset.v; setPrefs({ view: P.view }); $$('#cl-v button').forEach((x) => x.classList.toggle('on', x === v)); return paint(); }
      const fix = t.closest('[data-fix]'); if (fix) { const { c, i } = issues[+fix.dataset.fix]; return goTo(c, i.go); }
      const iss = t.closest('[data-iss]'); if (iss) { const [id, k] = iss.dataset.iss.split(':'); const c = byId(id); return goTo(c, c.issues[+k].go); }
      const op = t.closest('[data-open]'); if (op) { e.stopPropagation(); const c = byId(op.dataset.open); return here(c) ? go('#/') : goTo(c); }
      const mo = t.closest('[data-more]'); if (mo) {
        e.stopPropagation(); const c = byId(mo.dataset.more), it = (ic, l) => `${icon(ic, 14)} ${l}`;
        const owner = window.__mpRole !== 'operator';
        return menu(mo, [[it('user', 'Open profile'), () => go('#/client/' + c.id)], owner && [it('edit', 'Rename…'), guard(async () => { const n = prompt('New name for this client:', c.name); const name = (n || '').trim(); if (!name || name === c.name) return; await api('/workspaces/' + c.id, 'PUT', { name }); await reload(); toast('Renamed'); views.clients(); })], !c.archived && [it('reports', 'Open reports'), () => goTo(c, '#/reports')], owner && [it('star', c.pinned ? 'Unpin' : 'Pin to the top'), guard(async () => { await api('/workspaces/' + c.id, 'PUT', { pinned: !c.pinned }); await reload(); views.clients(); })], owner && [c.archived ? it('refresh', 'Restore') : it('archive', 'Archive…'), archive(c, () => views.clients())], owner && c.archived && c.id !== 1 && [it('trash', 'Delete forever…'), () => deleteModal(c), true]].filter(Boolean));
      }
      if (t.closest('a')) return;
      const row = t.closest('tr.click'); if (row) return go('#/client/' + row.dataset.id);
    });
    $('#cl-q').oninput = debounce((e) => { q.text = e.target.value.trim().toLowerCase(); paint(); }, 150);
    $('#cl-s').onchange = (e) => { P.sort = e.target.value; setPrefs({ sort: P.sort }); paint(); };
  };

  // ------------------------------------------------------------ one client
  views.client = async (id) => {
    const my = nav();
    main.innerHTML = skeleton(8);
    let c; try { c = await api(`/workspaces/${id}/summary`); } catch (e) { if (my === nav()) main.innerHTML = `<div class="card empty">${icon('clients', 28)}<h1>Client not found</h1><p><a href="#/clients">Back to your clients</a></p></div>`; return; }
    if (my !== nav()) return;
    await reload().catch(() => {});
    const max = Math.max(1, ...c.series.map((x) => x.n)), W = 600, H = 70, bw = W / c.series.length;
    const spark = `<svg viewBox="0 0 ${W} ${H + 16}" class="cl-spark" role="img" aria-label="Emails sent per day, last 30 days">${c.series.map((x, i) => `<rect x="${i * bw + 1}" y="${H - Math.max(x.n ? 3 : 1, x.n / max * H)}" width="${bw - 2}" height="${Math.max(x.n ? 3 : 1, x.n / max * H)}" rx="2" fill="${esc(c.color)}" opacity="${x.n ? 1 : .25}"><title>${esc(day(x.d))}: ${x.n}</title></rect>`).join('')}<text x="0" y="${H + 13}" font-size="11" fill="currentColor" opacity=".6">${esc(day(c.series[0].d))}</text><text x="${W}" y="${H + 13}" font-size="11" fill="currentColor" opacity=".6" text-anchor="end">today</text></svg>`;
    const stat = (v, l, sub = '') => `<div class="kpi"><span>${l}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
    main.innerHTML = `<div class="cls cp" style="--cc:${esc(c.color)}">
      <div class="page-head"><div class="cls-who"><span class="cls-av big" style="background-color:${esc(c.color)}" aria-hidden="true">${esc(initials(c.name))}</span><div><h1>${esc(c.name)}</h1><div class="row">${pill(c)}${here(c) ? '<span class="badge info">current</span>' : ''}<span class="hint">Client since ${esc(new Date(c.created_at).toLocaleDateString([], { month: 'long', year: 'numeric' }))}${c.website ? ` · <a href="${esc(c.website)}" target="_blank" rel="noopener noreferrer">${esc(c.website.replace(/^https?:\/\//, ''))}</a>` : ''}</span></div></div></div>
        <div class="row"><a class="btn ghost" href="#/clients">${icon('chevronLeft')} Clients</a>${c.archived ? '' : `<button id="cp-rep">${icon('reports')} Reports</button><button class="primary" id="cp-open">${here(c) ? 'Go to dashboard' : 'Open workspace'}</button>`}<button class="icon ghost adm" id="cp-more" aria-label="More">${icon('more')}</button></div></div>
      <div class="kpis">${stat(num(c.contacts), 'Contacts', c.new_contacts30 ? `+${c.new_contacts30} in 30 days` : '')}${stat(num(c.sent30), 'Sent in 30 days', c.scheduled7 ? `${c.scheduled7} planned this week` : '')}${stat(pct(c.open_rate), 'Opened')}${stat(pct(c.click_rate), 'Clicked')}${stat(pct(c.bounce_rate), 'Bounced', c.bounce_rate > 5 ? 'High, check your list' : '')}${stat(num(c.unsubs30), 'Unsubscribed')}</div>
      <div class="cp-body"><div class="cp-main">
        ${c.issues.length ? `<section class="cls-panel"><h2>${icon('alert', 15)} Needs you</h2>${c.issues.map((i, k) => `<div class="cls-line"><span>${esc(i.text)}</span><button class="small" data-iss="${k}">${esc(i.action)}</button></div>`).join('')}</section>` : ''}
        ${c.progress < 100 || !c.archived ? `<details class="cls-panel cp-ready" ${c.progress < 100 ? 'open' : ''}><summary><h2>Get ${esc(c.name)} ready</h2><span class="hint"><b>${c.progress}%</b> done</span></summary>${bar(c.progress)}<div>${c.steps.map((s, k) => `<div class="cls-line cp-step ${s.done ? 'done' : ''}"><span class="cp-tick">${s.done ? icon('check', 12, 'Done') : ''}</span><span>${esc(s.label)}${s.optional ? ' <small class="hint">(optional)</small>' : ''}</span>${s.done || c.archived ? '' : `<button class="small" data-step="${k}">${esc(s.action)}</button>`}</div>`).join('')}</div></details>` : ''}
        <section class="cls-panel"><h2>Emails sent, last 30 days</h2>${spark}</section>
        <section class="cls-panel"><div class="row between"><h2>Recent campaigns</h2>${c.archived ? '' : `<button class="small" id="cp-new">${icon('plus', 14)} New campaign</button>`}</div>${c.recent.length ? `<div class="table-wrap"><table><thead><tr><th>Campaign</th><th>Status</th><th>Date</th><th>Sent</th><th>Opened</th></tr></thead><tbody>${c.recent.map((r, k) => `<tr class="click" data-camp="${k}" tabindex="0"><td><b>${esc(r.name)}</b></td><td><span class="badge ${esc(r.status)}">${esc(r.status)}</span></td><td>${r.status === 'scheduled' ? esc(soon(r.at)) : esc(day(r.at))}</td><td>${r.sent ? num(r.sent) : '—'}</td><td>${r.sent ? pct(Math.round(r.opens / r.sent * 100)) : '—'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">No campaigns yet.</p>'}</section>
      </div>
      <div class="cp-side">
        <section class="cls-panel"><h2>Details <small class="hint" id="cp-st" role="status"></small></h2>
          <div class="field"><label for="cp-f-name">Client name</label><input id="cp-f-name" data-k="name" value="${esc(c.name)}" maxlength="60"><div class="hint">Shown in the client switcher, reports and the activity log. Change it any time${c.id === 1 ? ' (the first client starts with a placeholder name until you rename it)' : ''}.</div></div>
          <div class="field"><label>Colour</label><div id="cp-col" data-color="${esc(c.color)}">${swatches(c.color)}</div></div>
          <div class="field"><label for="cp-f-cn">Main contact</label><input id="cp-f-cn" data-k="contact_name" value="${esc(c.contact_name)}" maxlength="80" placeholder="Name"></div>
          <div class="field"><label for="cp-f-ce">Their email</label><input id="cp-f-ce" data-k="contact_email" value="${esc(c.contact_email)}" maxlength="120" placeholder="name@theirbusiness.com">${c.contact_email ? `<a class="hint" href="mailto:${esc(c.contact_email)}">Write to them</a>` : ''}</div>
          <div class="field"><label for="cp-f-web">Website</label><input id="cp-f-web" data-k="website" value="${esc(c.website)}" maxlength="200" placeholder="https://theirbusiness.com"></div>
          <div class="field"><label for="cp-f-ind">Industry</label><input id="cp-f-ind" data-k="industry" value="${esc(c.industry)}" maxlength="60" placeholder="e.g. Restaurants, SaaS, Retail"></div>
          <label class="mx-opt"><input type="checkbox" data-k="pinned" ${c.pinned ? 'checked' : ''}> Pin to the top of the list</label></section>
        <section class="cls-panel"><h2>Notes <small class="hint">only you see these</small></h2><textarea data-k="notes" rows="6" maxlength="4000" aria-label="Notes" placeholder="Brand voice, approval contacts, what they asked for, anything to remember…">${esc(c.notes)}</textarea></section>
        <section class="cls-panel"><h2>Sending accounts</h2>${c.accounts.length ? c.accounts.map((a) => `<div class="cls-line"><span><b>${esc(a.name)}</b><br><small class="hint">${esc(a.from_email || a.type)}</small></span>${a.auth_error ? `<span class="badge error" title="${esc(a.auth_error)}">Sign-in problem</span>` : a.type === 'sink' ? '<span class="badge">Test</span>' : '<span class="badge ok">Connected</span>'}</div>`).join('') : '<p class="hint">None yet. Connect one in this client’s Settings.</p>'}</section>
      </div></div></div>`;

    const act = (hash) => goTo(c, hash);
    $('#cp-open')?.addEventListener('click', () => (here(c) ? go('#/') : goTo(c)));
    $('#cp-rep')?.addEventListener('click', () => act('#/reports'));
    $('#cp-new')?.addEventListener('click', () => act('#/campaign/new'));
    $('#cp-more').onclick = (e) => { e.stopPropagation(); menu(e.currentTarget, [[c.archived ? `${icon('refresh', 14)} Restore this client` : `${icon('archive', 14)} Archive this client…`, archive(c, () => views.client(c.id))], c.archived && c.id !== 1 && [`${icon('trash', 14)} Delete forever…`, () => deleteModal(c), true]].filter(Boolean)); };
    main.querySelector('.cp-main').onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-camp]')) e.target.click(); };
    main.querySelector('.cp-main').onclick = (e) => {
      const i = e.target.closest('[data-iss]'); if (i) return act(c.issues[+i.dataset.iss].go);
      const s = e.target.closest('[data-step]'); if (s) return act(c.steps[+s.dataset.step].go);
      const r = e.target.closest('[data-camp]'); if (r) { const x = c.recent[+r.dataset.camp]; return act(['sent', 'sending', 'paused'].includes(x.status) ? '#/campaign/' + x.id : '#/campaign/edit/' + x.id); }
    };
    // only the owner may change a client, so an operator reads these and cannot type into fields that would not save
    if (window.__mpRole === 'operator') main.querySelectorAll('.cp-side [data-k]').forEach((f) => { f.disabled = true; });
    // details and notes save by themselves
    let dirty = false, saving = false; const g = { name: c.name, color: c.color, contact_name: c.contact_name, contact_email: c.contact_email, website: c.website, industry: c.industry, notes: c.notes, pinned: c.pinned };
    const state = (t, bad) => { const e = $('#cp-st'); if (e) { e.textContent = t; e.style.color = bad ? 'var(--err)' : ''; } };
    const save = async () => {
      if (saving) { dirty = true; return; } saving = true; dirty = false; state('Saving…');
      try { await api('/workspaces/' + c.id, 'PUT', g); state(dirty ? 'Saving…' : 'Saved'); if (String(c.id) === String(ws())) document.documentElement.style.setProperty('--client', g.color); } catch (e) { state('Not saved: ' + e.message, true); dirty = true; }
      saving = false; if (dirty && $('#cp-st')) later();
    };
    const later = debounce(save, 900);
    window.__autoFlush = () => (dirty ? save() : undefined);
    main.querySelector('.cp-side').addEventListener('input', (e) => { const k = e.target.dataset.k; if (!k) return; g[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value; dirty = true; state('Unsaved changes…'); later(); });
    bindSw($('#cp-col'), (col) => { g.color = col; dirty = true; state('Unsaved changes…'); later(); });
  };

  return { newClient };
}
