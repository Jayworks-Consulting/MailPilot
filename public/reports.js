// Reports: a client report you can tailor (sections, goals, colours), share, download and email, plus an overview of every client side by side.
import { createMenu, skeleton } from './ui.js';
import { icon } from './icons.js';

export function initReports(h) {
  const { $, $$, esc, toast, guard, api, modal, main, store, views, nav, cache, dt, switchClient, route, ws, debounce } = h;
  const menu = createMenu();
  const SECTION_PRESETS = {
    full: ['Full report', ['summary', 'kpis', 'highlights', 'tips', 'chart', 'campaigns', 'automations', 'links', 'list', 'times']],
    exec: ['Executive summary', ['summary', 'kpis', 'highlights', 'tips', 'chart']],
    campaigns: ['Campaign focus', ['summary', 'kpis', 'campaigns', 'automations', 'links']],
    audience: ['Audience focus', ['summary', 'kpis', 'chart', 'list', 'times']],
  };
  const SW = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#16a34a', '#0d9488', '#111827'];
  const pct = (x) => (x ? (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%' : '0%');
  const num = (n) => Number(n || 0).toLocaleString('en');
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const months = () => Array.from({ length: 12 }, (_, i) => { const d = new Date(new Date().getFullYear(), new Date().getMonth() - i, 1); return [`m:${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, d.toLocaleDateString([], { month: 'long', year: 'numeric' })]; });
  const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['quarter', 'This quarter'], ['lastquarter', 'Last quarter'], ['year', 'This year so far']];
  const csvDownload = (name, rows) => {
    const q = (x) => { const v = String(x ?? ''); return '"' + (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().%-]+$/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  const slug = (s) => String(s || 'report').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();

  views.reports = async () => {
    const my = nav();
    if (!$('link[href="/report.css"]')) document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/report.css">');
    const [{ renderReport }, rs] = await Promise.all([import('/report.js'), api('/report/settings')]);
    if (my !== nav()) return;
    const S = { scope: store.get('reportScope', 'client'), range: store.get('reportRange', '30'), compare: store.get('reportCompare', null), sort: { key: 'sent_at', dir: -1 }, data: null, ov: null, ovSort: { key: 'sent', dir: -1 }, draft: null };
    if (S.range.startsWith('m:') && !months().some((m) => m[0] === S.range)) S.range = '30';
    const style = () => S.draft || rs.style;
    const compareOn = () => (S.compare === null ? style().compare !== false : S.compare);

    main.innerHTML = `<div class="rp-noprint"><div class="page-head"><div><h1>Reports</h1><p class="sub" id="rp-sub"></p></div>
        <div class="row"><button id="rp-cust-btn">${icon('settings')} Customise</button><button id="rp-share-btn" aria-haspopup="menu">${icon('link')} Share ${icon('chevronDown', 12)}</button><button class="primary" id="rp-dl-btn" aria-haspopup="menu">${icon('download')} Download ${icon('chevronDown', 12)}</button></div></div>
      <div class="toolbar rp-toolbar"><div class="seg" id="rp-scope" role="group" aria-label="What to show"><button data-s="client">This client</button><button data-s="all">All clients</button></div>
        <select id="rp-range" aria-label="Period">${PERIODS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}<optgroup label="A specific month">${months().map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</optgroup><option value="custom">Custom dates…</option></select>
        <span id="rp-cust" class="row" hidden><input type="date" id="rp-from" aria-label="From"><span>to</span><input type="date" id="rp-to" aria-label="To"></span>
        <span id="rp-cmpw"><select id="rp-cmp" aria-label="Comparison"><option value="1">Compare with previous period</option><option value="0">No comparison</option></select></span></div></div>
      <div id="rp" class="rp">${skeleton(6)}</div>`;
    $('#rp-range').value = S.range; $('#rp-cmp').value = compareOn() ? '1' : '0';
    $('#rp-from').value = store.get('reportFrom', ''); $('#rp-to').value = store.get('reportTo', '');
    const paintScope = () => { $$('#rp-scope button').forEach((b) => { b.classList.toggle('on', b.dataset.s === S.scope); b.setAttribute('aria-pressed', b.dataset.s === S.scope); }); $('#rp-sub').innerHTML = S.scope === 'all' ? 'Every active client side by side, for the same period.' : `A clear summary of results for <b>${esc(rs.client)}</b>, ready to share with them or save as a PDF.`; $('#rp-cmpw').hidden = S.scope === 'all'; $('#rp-cust-btn').hidden = S.scope === 'all'; };

    // ------------------------------------------------------------ which period
    const qs = () => {
      const v = $('#rp-range').value; $('#rp-cust').hidden = v !== 'custom';
      if (v.startsWith('m:')) { const [y, m] = v.slice(2).split('-').map(Number); return `from=${ymd(new Date(y, m - 1, 1))}&to=${ymd(new Date(y, m, 0))}`; }
      if (v === 'custom') { const f = $('#rp-from').value, t = $('#rp-to').value; store.set('reportFrom', f); store.set('reportTo', t); return f && t ? `from=${f}&to=${t}` : null; }
      return 'range=' + v;
    };

    // ------------------------------------------------------------ one client's report
    const draw = () => {
      if (!S.data) return;
      $('#rp').innerHTML = renderReport({ ...S.data, brand: { ...S.data.brand, ...(S.draft ? { agency: S.draft._agency, logo: S.draft._logo, note: S.draft._note } : {}), style: style() } }, { compare: compareOn(), sort: S.sort, sortable: true });
    };
    // ------------------------------------------------------------ every client side by side
    const drawAll = () => {
      const o = S.ov; if (!o) return;
      const t = o.totals, k = S.ovSort, arrow = (key) => (k.key === key ? (k.dir > 0 ? ' ▲' : ' ▼') : '');
      const val = (c) => ({ name: c.name.toLowerCase(), sent: c.current.sent, openRate: c.current.openRate, clickRate: c.current.clickRate, unsubRate: c.current.unsubRate, bounceRate: c.current.bounceRate, newContacts: c.list.newContacts, size: c.list.size });
      const rows = [...o.clients].sort((a, b) => { const x = val(a)[k.key], y = val(b)[k.key]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * k.dir; });
      const dl = (c, key, goodUp) => { const a = c.current[key], b = c.previous[key]; if (!c.previous.sent || Math.abs(a - b) < 0.0005) return ''; const up = a > b; return `<small class="rp-delta ${up === goodUp ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${(Math.abs(a - b) * 100).toFixed(1)}</small>`; };
      const goalDot = (c) => { const g = c.goals || {}, bad = [g.open_rate && c.current.openRate * 100 < g.open_rate, g.click_rate && c.current.clickRate * 100 < g.click_rate, g.max_unsub && c.current.unsubRate * 100 > g.max_unsub, g.max_bounce && c.current.bounceRate * 100 > g.max_bounce].filter(Boolean).length, any = Object.values(g).some(Boolean); return !any ? '<span class="rp-muted">no goals set</span>' : bad ? `<span class="rp-goal miss">${bad} goal${bad > 1 ? 's' : ''} missed</span>` : '<span class="rp-goal ok">on target</span>'; };
      $('#rp').innerHTML = `<div class="rp-in"><header class="rp-head"><div><div class="rp-eyebrow">All clients</div><h1>Agency overview</h1><div class="rp-period">${new Date(o.range.from).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} – ${new Date(o.range.to).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })} <span>· ${esc(o.label)}</span></div></div></header>
        <section class="rp-kpis"><div class="rp-kpi"><span>Emails sent</span><b>${num(t.sent)}</b><small>${o.clients.length} clients</small></div><div class="rp-kpi"><span>Open rate</span><b>${pct(t.openRate)}</b><small>${num(t.opens)} opened</small></div><div class="rp-kpi"><span>Click rate</span><b>${pct(t.clickRate)}</b><small>${num(t.clicks)} clicked</small></div><div class="rp-kpi"><span>Subscribers</span><b>${num(t.subscribers)}</b><small>+${num(t.newContacts)} new</small></div><div class="rp-kpi"><span>Unsubscribes</span><b>${num(t.unsubs)}</b><small>${pct(t.unsubRate)}</small></div><div class="rp-kpi"><span>Bounce rate</span><b>${pct(t.bounceRate)}</b><small>${num(t.bounced)} bounced</small></div></section>
        <section class="rp-card"><h2>By client</h2><div class="rp-scroll"><table class="rp-table"><thead><tr><th class="sortable" tabindex="0" data-os="name">Client${arrow('name')}</th><th class="n sortable" tabindex="0" data-os="sent">Sent${arrow('sent')}</th><th class="n sortable" tabindex="0" data-os="openRate">Opened${arrow('openRate')}</th><th class="n sortable" tabindex="0" data-os="clickRate">Clicked${arrow('clickRate')}</th><th class="n sortable" tabindex="0" data-os="unsubRate">Unsubscribed${arrow('unsubRate')}</th><th class="n sortable" tabindex="0" data-os="bounceRate">Bounced${arrow('bounceRate')}</th><th class="n sortable" tabindex="0" data-os="size">Subscribers${arrow('size')}</th><th>Goals</th><th></th></tr></thead><tbody>
        ${rows.map((c) => `<tr><td><i class="ws-dot" style="background:${esc(c.color)}"></i> <b>${esc(c.name)}</b>${String(c.id) === String(ws()) ? ' <small>(current)</small>' : ''}</td><td class="n">${num(c.current.sent)}</td><td class="n"><b>${c.current.sent ? pct(c.current.openRate) : '—'}</b> ${dl(c, 'openRate', true)}</td><td class="n"><b>${c.current.sent ? pct(c.current.clickRate) : '—'}</b> ${dl(c, 'clickRate', true)}</td><td class="n">${c.current.sent ? pct(c.current.unsubRate) : '—'}</td><td class="n">${c.current.sent ? pct(c.current.bounceRate) : '—'}</td><td class="n">${num(c.list.size)} <small>+${num(c.list.newContacts)}</small></td><td>${c.current.sent ? goalDot(c) : ''}</td><td class="rp-noprint"><button class="small" data-open="${c.id}">Open report</button></td></tr>`).join('')}</tbody></table></div></section>
        <footer class="rp-foot">Each client's numbers are separate: this page only lines up their totals. Goals are the ones set in each client's report settings. Rates are based on emails sent in the period.</footer></div>`;
    };

    const load = guard(async () => {
      S.range = $('#rp-range').value; store.set('reportRange', S.range);
      const q = qs(); if (!q) { $('#rp').innerHTML = `<div class="empty">${icon('calendar', 28)}<p>Choose a start and end date.</p></div>`; return; }
      $('#rp').innerHTML = skeleton(6);
      try {
        if (S.scope === 'all') { const d = await api('/report/overview?' + q); if (my !== nav()) return; S.ov = d; drawAll(); return; }
        const d = await api('/report?' + q); if (my !== nav()) return;
        S.data = d; draw();
      } catch (e) {
        if (my !== nav()) return;
        $('#rp').innerHTML = `<div class="card state-error" role="alert"><h2>${icon('alert')} This report could not load</h2><p>${esc(e.message)}</p><button id="rp-retry">${icon('refresh')} Try again</button></div>`; $('#rp-retry').onclick = load;
      }
    });
    paintScope();
    $('#rp-scope').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; S.scope = b.dataset.s; store.set('reportScope', S.scope); paintScope(); load(); };
    $('#rp-range').onchange = load; $('#rp-from').onchange = load; $('#rp-to').onchange = load;
    $('#rp-cmp').onchange = (e) => { S.compare = e.target.value === '1'; store.set('reportCompare', S.compare); draw(); };
    $('#rp').addEventListener('click', (e) => {
      const th = e.target.closest('th[data-sort]'); if (th) { const k = th.dataset.sort; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : (k === 'name' ? 1 : -1) }; return draw(); }
      const os = e.target.closest('th[data-os]'); if (os) { const k = os.dataset.os; S.ovSort = { key: k, dir: S.ovSort.key === k ? -S.ovSort.dir : (k === 'name' ? 1 : -1) }; return drawAll(); }
      const op = e.target.closest('[data-open]'); if (op) { if (String(op.dataset.open) === String(ws())) { S.scope = 'client'; store.set('reportScope', 'client'); paintScope(); return load(); } try { sessionStorage.setItem('mp_goto', '#/reports'); store.set('reportScope', 'client'); } catch { /* it still opens */ } switchClient(op.dataset.open); }
    });
    $('#rp').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('th[data-sort], th[data-os]')) { e.preventDefault(); e.target.click(); } });

    // ------------------------------------------------------------ download
    const kpiRows = () => { const c = S.data.current, p = S.data.previous; return [['Metric', 'This period', 'Previous period'], ['Emails sent', c.sent, p.sent], ['Delivered', c.delivered, p.delivered], ['Opened', c.opens, p.opens], ['Open rate %', (c.openRate * 100).toFixed(1), (p.openRate * 100).toFixed(1)], ['Clicked', c.clicks, p.clicks], ['Click rate %', (c.clickRate * 100).toFixed(1), (p.clickRate * 100).toFixed(1)], ['Unsubscribed', c.unsubs, p.unsubs], ['Bounced', c.bounced, p.bounced], ['Subscribers now', S.data.list.size, ''], ['New contacts', S.data.list.newContacts, '']]; };
    $('#rp-dl-btn').onclick = (e) => {
      e.stopPropagation();
      if (S.scope === 'all') return menu(e.currentTarget, [['Print or save as PDF', () => print()], ['Overview (CSV)', () => { const o = S.ov; if (!o) return; csvDownload(`all-clients-${ymd(new Date(o.range.from))}.csv`, [['Client', 'Sent', 'Delivered', 'Opened', 'Open rate %', 'Clicked', 'Click rate %', 'Unsubscribed', 'Bounced', 'Subscribers', 'New contacts'], ...o.clients.map((c) => [c.name, c.current.sent, c.current.delivered, c.current.opens, (c.current.openRate * 100).toFixed(1), c.current.clicks, (c.current.clickRate * 100).toFixed(1), c.current.unsubs, c.current.bounced, c.list.size, c.list.newContacts])]); }]]);
      menu(e.currentTarget, [['Print or save as PDF', () => print()], ['Campaigns (CSV)', () => { const d = S.data; if (!d) return; csvDownload(`${slug(rs.client)}-campaigns-${ymd(new Date(d.range.from))}.csv`, [['Campaign', 'Subject', 'Sent', 'Delivered', 'Bounced', 'Opened', 'Clicked', 'Unsubscribed', 'Open rate %', 'Click rate %'], ...d.campaigns.map((c) => [c.name, c.subject, ymd(new Date(c.sent_at)), c.delivered, c.bounced, c.opens, c.clicks, c.unsubs, (c.openRate * 100).toFixed(1), (c.clickRate * 100).toFixed(1)])]); }], ['Key numbers (CSV)', () => { if (S.data) csvDownload(`${slug(rs.client)}-summary-${ymd(new Date(S.data.range.from))}.csv`, kpiRows()); }]]);
    };

    // ------------------------------------------------------------ share and deliver
    $('#rp-share-btn').onclick = (e) => { e.stopPropagation(); menu(e.currentTarget, [[`${icon('link')} Private report link…`, () => linkModal()], [`${icon('external')} Client portal…`, () => portalModal()], [`${icon('mail')} Email the report automatically…`, () => emailModal()]]); };
    const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Link copied'); } catch { toast('Select the link and press Ctrl+C.', true); } };
    const local = (u) => /localhost|127\.0\.0\.1/.test(u);
    function linkModal() {
      const m = modal(''), draw = (l) => {
        const left = l.expires_at ? Math.ceil((l.expires_at - Date.now()) / 86400000) : null;
        m.el.innerHTML = `<h2>Private report link for ${esc(rs.client)}</h2><p>A page with this report that ${esc(rs.client)} can open without a password. It shows totals only (never anyone’s email address) and they cannot change anything. Switch it off any time.</p>
          ${l.enabled ? `<div class="field"><label>Link</label><div class="row"><input id="sh-url" readonly value="${esc(l.url)}" style="flex:1;min-width:220px"><button class="primary" id="sh-copy">Copy</button><a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">Open</a></div></div>
            ${l.expired ? '<p style="color:var(--err)"><b>This link has expired.</b> Choose a new expiry below to turn it back on.</p>' : ''}
            ${local(l.url) ? `<p class="hint" style="color:var(--warn)">${icon('alert', 14)} This link only works on this computer for now. Set your public web address in Settings so your client can open it.</p>` : ''}
            <div class="field"><label>Link stops working</label><select id="sh-exp">${[[0, 'Never'], [7, 'In 7 days'], [30, 'In 30 days'], [90, 'In 90 days'], [365, 'In a year']].map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><div class="hint">${l.expires_at ? (l.expired ? 'Expired on ' : 'Stops working on ') + esc(new Date(l.expires_at).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })) + (left > 0 ? ` (${left} day${left === 1 ? '' : 's'} left)` : '') : 'It stays active until you turn it off.'}</div></div>
            <div class="rp-views"><b>${l.views}</b> time${l.views === 1 ? '' : 's'} opened${l.last_view ? ` · last opened ${esc(dt(l.last_view))}` : ' · not opened yet'}</div>
            <div class="row" style="margin-top:12px"><button id="sh-renew">Make a new link</button><button class="danger" id="sh-off">Turn off</button><button id="sh-x">Close</button></div><p class="hint">“Make a new link” stops the old one and resets the count. What the client sees (sections, period options) is set in <b>Customise</b>.</p>`
          : '<div class="row"><button class="primary" id="sh-on">Create private link</button><button id="sh-x">Close</button></div>'}`;
        $('#sh-x', m.el).onclick = m.close; $('#sh-copy', m.el)?.addEventListener('click', () => copy(l.url));
        $('#sh-on', m.el)?.addEventListener('click', guard(async () => draw(await api('/report/link', 'POST', { action: 'create' }))));
        $('#sh-renew', m.el)?.addEventListener('click', guard(async () => { if (confirm('The old link will stop working. Continue?')) draw(await api('/report/link', 'POST', { action: 'renew', days: +$('#sh-exp', m.el).value })); }));
        $('#sh-off', m.el)?.addEventListener('click', guard(async () => { if (confirm('Turn off the link? Anyone using it loses access.')) draw(await api('/report/link', 'POST', { action: 'revoke' })); }));
        $('#sh-exp', m.el)?.addEventListener('change', guard(async (ev) => draw(await api('/report/link', 'POST', { action: 'update', days: +ev.target.value }))));
      };
      api('/report/settings').then((r) => draw(r.link));
    }
    function portalModal() {
      const m = modal(''), draw = (link) => {
        m.el.innerHTML = `<h2>Client portal for ${esc(rs.client)}</h2><p>One private page where ${esc(rs.client)} can see <b>what is waiting for their approval</b>, <b>what is coming up</b>, <b>what was sent recently</b> and the headline results. They need no password. It shows totals only, never anyone’s email address, and it is read-only.</p>
          ${link.enabled ? `<div class="field"><label>Private portal link</label><div class="row"><input id="po-url" readonly value="${esc(link.url)}" style="flex:1;min-width:220px"><button class="primary" id="po-copy">Copy</button><a class="btn" href="${esc(link.url)}" target="_blank" rel="noopener">Open</a></div></div>
            ${local(link.url) ? `<p class="hint" style="color:var(--warn)">${icon('alert', 14)} This link only works on this computer for now.</p>` : ''}<div class="row"><button id="po-renew">Make a new link</button><button class="danger" id="po-off">Turn off</button><button id="po-x">Close</button></div>` : '<div class="row"><button class="primary" id="po-on">Create private link</button><button id="po-x">Close</button></div>'}`;
        $('#po-x', m.el).onclick = m.close; $('#po-copy', m.el)?.addEventListener('click', () => copy(link.url));
        $('#po-on', m.el)?.addEventListener('click', guard(async () => draw(await api('/portal', 'POST', { action: 'create' }))));
        $('#po-renew', m.el)?.addEventListener('click', guard(async () => { if (confirm('The old link will stop working. Continue?')) draw(await api('/portal', 'POST', { action: 'renew' })); }));
        $('#po-off', m.el)?.addEventListener('click', guard(async () => { if (confirm('Turn off the portal link?')) draw(await api('/portal', 'POST', { action: 'revoke' })); }));
      };
      api('/portal').then(draw);
    }
    function emailModal() {
      const WD = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], real = cache.accounts.filter((a) => a.type !== 'sink');
      const m = modal(`<h2>Email this report automatically</h2><p class="hint" style="margin-top:-6px">${esc(rs.client)}'s contacts get their own copy, with a button that opens the full report online.</p>
        <label class="mx-opt"><input type="checkbox" id="sc-on"> <b>Send it automatically</b></label>
        <div class="row" style="margin:10px 0"><select id="sc-freq" aria-label="How often" style="width:auto"><option value="monthly">Every month</option><option value="weekly">Every week</option></select><select id="sc-day" aria-label="Which day" style="width:auto"></select><span class="hint" id="sc-what"></span></div>
        <div class="field"><label>Send to <span class="hint">(up to 10 addresses, separated by commas)</span></label><input id="sc-to" data-nodraft placeholder="owner@client.com, finance@client.com"></div>
        <div class="field"><label>Send from</label><select id="sc-acc" data-nodraft>${real.length ? '' : '<option value="">— add a real sending account in Settings —</option>'}${real.map((a) => `<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></div>
        <label class="mx-opt"><input type="checkbox" id="sc-link" checked> Include a button that opens the full report online</label>
        <div class="row" style="margin-top:12px"><button class="primary" id="sc-save">Save</button><button id="sc-test">Send me a test…</button><button id="sc-now">Send to the client now</button><button id="sc-x">Close</button></div><div class="hint" id="sc-info" style="margin-top:8px"></div>`);
      const days = () => { const w = $('#sc-freq', m.el).value === 'weekly', cur = +$('#sc-day', m.el).value || 1; $('#sc-day', m.el).innerHTML = w ? WD.map((n, i) => `<option value="${i + 1}" ${cur === i + 1 ? 'selected' : ''}>on ${n}s</option>`).join('') : Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}" ${cur === i + 1 ? 'selected' : ''}>on day ${i + 1}</option>`).join(''); $('#sc-what', m.el).textContent = w ? 'sends the last 7 days' : 'sends the report for the month that just ended'; };
      const fill = (c) => { $('#sc-on', m.el).checked = c.enabled; $('#sc-freq', m.el).value = c.freq; $('#sc-day', m.el).value = c.day; days(); $('#sc-day', m.el).value = c.day; $('#sc-to', m.el).value = (c.recipients || []).join(', '); if (c.account_id) $('#sc-acc', m.el).value = c.account_id; $('#sc-link', m.el).checked = c.include_link !== false; $('#sc-info', m.el).innerHTML = `${c.enabled ? `Next report: <b>${esc(dt(c.next))}</b>. ` : 'Off. '}${c.last_sent_at ? `Last sent ${esc(dt(c.last_sent_at))}. ` : ''}${c.last_error ? `<b style="color:var(--err)">Last attempt failed: ${esc(c.last_error)}</b>` : ''}`; };
      const read = () => ({ enabled: $('#sc-on', m.el).checked, freq: $('#sc-freq', m.el).value, day: +$('#sc-day', m.el).value, recipients: $('#sc-to', m.el).value, account_id: +$('#sc-acc', m.el).value || null, include_link: $('#sc-link', m.el).checked });
      api('/report/schedule').then(fill).catch(() => {});
      $('#sc-freq', m.el).onchange = () => { $('#sc-day', m.el).value = 1; days(); };
      $('#sc-x', m.el).onclick = m.close;
      $('#sc-save', m.el).onclick = guard(async () => { fill(await api('/report/schedule', 'PUT', read())); toast('Saved'); });
      $('#sc-test', m.el).onclick = guard(async () => { const to = prompt('Send a test copy to which email address?', store.get('testTo', '')); if (!to) return; store.set('testTo', to); await api('/report/schedule', 'PUT', read()); await api('/report/schedule/send', 'POST', { to, range: $('#sc-freq', m.el).value === 'weekly' ? '7' : 'lastmonth' }); toast(`Test sent to ${to}`); });
      $('#sc-now', m.el).onclick = guard(async () => { if (!confirm('Send the report to the client’s addresses right now?')) return; await api('/report/schedule', 'PUT', read()); const r = await api('/report/schedule/send', 'POST', { range: $('#sc-freq', m.el).value === 'weekly' ? '7' : 'lastmonth', test: false }); toast(`Sent to ${r.sent} ${r.sent === 1 ? 'address' : 'addresses'}`); });
    }

    // ------------------------------------------------------------ customise: a side panel with a live preview
    const SECTION_NAMES = { summary: 'Your summary note', kpis: 'Key numbers', highlights: 'Highlights', tips: 'Suggested next steps', chart: 'Activity chart', campaigns: 'Campaigns table', automations: 'Automated emails', links: 'Most clicked links', list: 'List health', times: 'When contacts read' };
    function drawer() {
      if ($('.rp-drawer')) return;
      S.draft = JSON.parse(JSON.stringify(rs.style)); S.draft._agency = rs.agency; S.draft._logo = rs.logo; S.draft._note = rs.note;
      const D = S.draft, el = document.createElement('aside'); el.className = 'rp-drawer rp-noprint'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Customise the report');
      let tab = 'look';
      const sw = () => `<div class="chips">${SW.map((c) => `<span class="cx-sw ${D.accent === c ? 'on' : ''}" data-sw="${c}" style="background:${c}" role="button" tabindex="0" aria-label="Colour ${c}"></span>`).join('')}<span class="chip ${D.accent ? '' : 'on'}" data-sw="" role="button" tabindex="0">Default</span></div>`;
      const panes = {
        look: () => `<div class="field"><label>Report title</label><input data-d="title" maxlength="60" value="${esc(D.title)}" placeholder="Email marketing report"></div>
          <div class="field"><label>Accent colour</label>${sw()}<input type="color" data-d="accent" value="${esc(D.accent || '#2563eb')}" style="width:56px;height:34px;padding:2px;margin-top:6px" aria-label="Pick any colour"></div>
          <div class="field"><label>Your name or agency <span class="hint">(shown as “Prepared by”, on every client)</span></label><input data-d="_agency" maxlength="80" value="${esc(D._agency)}" placeholder="e.g. Jay Digital"></div>
          <div class="field"><label>Your logo address <span class="hint">(https://…)</span></label><input data-d="_logo" value="${esc(D._logo)}" placeholder="https://yoursite.com/logo.png"></div>
          <div class="field"><label>Footer text <span class="hint">(optional)</span></label><textarea data-d="footer" rows="2" maxlength="300" placeholder="e.g. Questions? Reply to jane@agency.com">${esc(D.footer)}</textarea></div>`,
        sections: () => `<div class="field"><label>Start from</label><div class="chips">${Object.entries(SECTION_PRESETS).map(([k, [n]]) => `<span class="chip" data-pre="${k}" role="button" tabindex="0">${n}</span>`).join('')}</div></div>
          ${Object.entries(SECTION_NAMES).map(([k, n]) => `<label class="mx-opt"><input type="checkbox" data-sec="${k}" ${D.sections[k] !== false ? 'checked' : ''}> ${n}</label>`).join('')}<p class="hint">Switch off anything this client does not need. Sections you hide are hidden from their private link and the printed report too.</p>`,
        goals: () => `<p class="hint" style="margin-top:0">Set targets for ${esc(rs.client)}. The report shows whether each one was met, and the overview marks the clients that missed.</p>
          ${[['open_rate', 'Open rate at least', 'Typical: 20–30%'], ['click_rate', 'Click rate at least', 'Typical: 2–5%'], ['max_unsub', 'Unsubscribes no more than', 'Typical: under 0.5%'], ['max_bounce', 'Bounces no more than', 'Typical: under 2%']].map(([k, l, h]) => `<div class="field"><label>${l}</label><div class="row" style="gap:6px"><input type="number" min="0" max="100" step="0.1" data-g="${k}" value="${D.goals[k] ?? ''}" style="width:100px" placeholder="none"><span>%</span><span class="hint">${h}</span></div></div>`).join('')}`,
        note: () => `<div class="field"><label>Note to ${esc(rs.client)} <span class="hint">(a few sentences in your own words, shown at the top)</span></label><textarea data-d="_note" rows="7" maxlength="2000" placeholder="e.g. A strong month: the October newsletter was our best yet. Next month we’ll test a new subject-line style.">${esc(D._note)}</textarea></div>
          <p class="hint">Keep it short: what went well, what you will try next.</p>`,
        options: () => `<label class="mx-opt"><input type="checkbox" data-o="compare" ${D.compare !== false ? 'checked' : ''}> Compare with the previous period by default</label>
          <label class="mx-opt"><input type="checkbox" data-o="allow_period" ${D.allow_period !== false ? 'checked' : ''}> Let ${esc(rs.client)} choose the period on their private link</label>
          <div class="field"><label>Period shown on the private link ${D.allow_period !== false ? '(to start with)' : ''}</label><select data-d="default_range">${[['30', 'Last 30 days'], ['7', 'Last 7 days'], ['90', 'Last 90 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['quarter', 'This quarter'], ['lastquarter', 'Last quarter'], ['year', 'This year so far']].map(([v, t]) => `<option value="${v}" ${D.default_range === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>`,
      };
      const paint = () => { el.innerHTML = `<div class="rp-dh"><b>Customise this report</b><button class="small ghost icon" id="dr-x">${icon('x', 16, 'Close')}</button></div><div class="tabs" id="dr-tabs">${[['look', 'Look'], ['sections', 'Sections'], ['goals', 'Goals'], ['note', 'Note'], ['options', 'Options']].map(([k, l]) => `<button class="tab ${k === tab ? 'on' : ''}" data-t="${k}">${l}</button>`).join('')}</div><div class="rp-db">${panes[tab]()}</div><div class="rp-df"><button class="primary" id="dr-save">Save</button><button id="dr-cancel">Cancel</button><span class="hint">Changes show in the report as you make them.</span></div>`; };
      const close = () => { el.remove(); S.draft = null; document.removeEventListener('keydown', onKey, true); draw(); $('#rp-cust-btn')?.focus(); };
      const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('#modal-root .modal')) { e.preventDefault(); close(); } };
      document.addEventListener('keydown', onKey, true);
      el.addEventListener('click', guard(async (e) => {
        const t = e.target;
        if (t.closest('#dr-x, #dr-cancel')) return close();
        const tb = t.closest('[data-t]'); if (tb) { tab = tb.dataset.t; return paint(); }
        const sc = t.closest('[data-sw]'); if (sc) { D.accent = sc.dataset.sw; paint(); return draw(); }
        const pr = t.closest('[data-pre]'); if (pr) { const on = SECTION_PRESETS[pr.dataset.pre][1]; for (const k of Object.keys(SECTION_NAMES)) D.sections[k] = on.includes(k); paint(); return draw(); }
        if (t.closest('#dr-save')) {
          await api('/report/settings', 'PUT', { agency: D._agency, logo: D._logo, note: D._note, style: { title: D.title, accent: D.accent, footer: D.footer, sections: D.sections, goals: D.goals, compare: D.compare, allow_period: D.allow_period, default_range: D.default_range } });
          const fresh = await api('/report/settings'); Object.assign(rs, fresh); S.compare = null; store.set('reportCompare', null); $('#rp-cmp').value = compareOn() ? '1' : '0'; el.remove(); S.draft = null; document.removeEventListener('keydown', onKey, true); toast('Report settings saved'); await load();
        }
      }));
      el.addEventListener('input', (e) => {
        const t = e.target;
        if (t.dataset.d) { D[t.dataset.d] = t.value; if (t.dataset.d === 'accent') paintSw(); }
        else if (t.dataset.sec) D.sections[t.dataset.sec] = t.checked;
        else if (t.dataset.g) D.goals[t.dataset.g] = t.value === '' ? null : Number(t.value);
        else if (t.dataset.o) { D[t.dataset.o] = t.checked; if (t.dataset.o === 'allow_period') paint(); }
        draw();
      });
      const paintSw = () => { $$('[data-sw]', el).forEach((s) => s.classList.toggle('on', (s.dataset.sw || '') === (D.accent || ''))); };
      document.body.append(el); paint(); $('#dr-x', el)?.focus();
      // leaving the page takes the panel with it
      window.__viewCleanup = () => { el.remove(); S.draft = null; document.removeEventListener('keydown', onKey, true); };
    }
    $('#rp-cust-btn').onclick = drawer;
    await load();
    window.__autoFlush = null; void route; void debounce;
  };
}
