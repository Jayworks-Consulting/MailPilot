// Analytics: how your emails perform, how that compares with before, what is working, and when people read.
// One screen, one call to /api/analytics. Charts are drawn here as plain SVG and HTML (nothing to load).
import { createMenu, skeleton } from './ui.js';
import { icon } from './icons.js';

const escT = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// the top of the scale: four equal steps of whole numbers
const niceMax = (max) => { if (max <= 4) return 4; const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)); return 4 * p * [1, 2, 2.5, 5, 10].find((f) => f * p >= raw && Number.isInteger(f * p)); };

/**
 * The one chart of the app: lines (or bars) over time, with a read-out on hover, touch and the arrow keys.
 * o: { rows:[{t,…}], prev (dashed, lines only), series:[{key,label,color}], label(t,long), height, bars, onPick(i) }
 * Drawn at the width of its box, so the text stays readable on a phone.
 */
export function trendChart(box, o) {
  const draw = () => {
    const { rows, series, label, prev, bars, onPick } = o, n = rows.length; if (!n) { box.innerHTML = ''; return; }
    const W = Math.max(260, Math.round(box.clientWidth || 720)), H = o.height || 240, L = 36, R = 8, T = 10, B = 24, iw = W - L - R, ih = H - T - B;
    const max = niceMax(Math.max(1, ...rows.flatMap((r) => series.map((l) => r[l.key] || 0)), ...(prev || []).flatMap((r) => series.map((l) => r[l.key] || 0))));
    const step = iw / n, x = (i) => (bars ? L + step * i + step / 2 : L + (n === 1 ? iw / 2 : (i / (n - 1)) * iw)), y = (v) => T + ih - (v / max) * ih;
    const grid = [0, 1, 2, 3, 4].map((i) => { const v = (max / 4) * i; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="an-grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="an-ax">${Math.round(v).toLocaleString('en')}</text>`; }).join('');
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 72))));
    const xs = rows.map((r, i) => (i % every === 0 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${!bars && i === 0 ? 'start' : !bars && i === n - 1 ? 'end' : 'middle'}" class="an-ax">${escT(label(r.t))}</text>` : '')).join('');
    const path = (rr, key) => rr.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[key] || 0).toFixed(1)}`).join(' ');
    let marks = '';
    if (bars) {
      const bw = Math.max(2, Math.min(28, step * 0.6));
      marks = rows.map((r, i) => { let at = 0; return series.map((l) => { const v = r[l.key] || 0; if (!v) return ''; const top = y(at + v), h = y(at) - top; at += v; return `<rect x="${x(i) - bw / 2}" y="${top}" width="${bw}" height="${h}" rx="2" style="fill:${l.color}"/>`; }).join(''); }).join('');
    } else {
      marks = series.map((l) => `${prev ? `<path d="${path(prev, l.key)}" fill="none" style="stroke:${l.color}" stroke-width="1.4" stroke-dasharray="4 4" opacity=".5"/>` : ''}<path d="${path(rows, l.key)} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z" style="fill:${l.color}" opacity=".07"/><path d="${path(rows, l.key)}" fill="none" style="stroke:${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('');
    }
    box.innerHTML = `<div class="an-chart"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="Chart of ${series.map((l) => l.label).join(', ')} over time. Use the left and right arrow keys to read each point${onPick ? ', Enter for details' : ''}.">${grid}${xs}${marks}<line class="an-cross" y1="${T}" y2="${T + ih}" x1="0" x2="0" visibility="hidden"/><g class="an-dots"></g></svg><div class="an-tip" hidden></div></div><div class="an-leg">${series.map((l) => `<span><i style="background:${l.color}"></i>${l.label}</span>`).join('')}${prev ? '<span class="an-prevkey"><i></i>Previous period</span>' : ''}<span class="sr-only" aria-live="polite"></span></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.an-tip'), cross = box.querySelector('.an-cross'), dots = box.querySelector('.an-dots'), live = box.querySelector('[aria-live]');
    let cur = -1;
    const at = (i) => {
      cur = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute('x1', x(cur)); cross.setAttribute('x2', x(cur)); cross.setAttribute('visibility', 'visible');
      dots.innerHTML = bars ? '' : series.map((l) => `<circle cx="${x(cur)}" cy="${y(rows[cur][l.key] || 0)}" r="4" style="fill:${l.color};stroke:var(--panel)" stroke-width="2"/>`).join('');
      tip.innerHTML = `<b>${escT(label(rows[cur].t, true))}</b>${series.map((l) => `<div><i style="background:${l.color}"></i>${l.label}<b>${(rows[cur][l.key] || 0).toLocaleString('en')}</b></div>${prev?.[cur] ? `<small>previous: ${(prev[cur][l.key] || 0).toLocaleString('en')}</small>` : ''}`).join('')}${onPick ? '<small>Click for details</small>' : ''}`;
      tip.hidden = false; tip.style.left = Math.max(0, x(cur) + 190 > W ? x(cur) - 184 : x(cur) + 12) + 'px';
    };
    const off = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dots.innerHTML = ''; };
    const nearest = (e) => { const px = e.clientX - svg.getBoundingClientRect().left; return bars ? Math.floor((px - L) / step) : Math.round(((px - L) / iw) * (n - 1)); };
    svg.addEventListener('pointermove', (e) => at(nearest(e)));
    svg.addEventListener('pointerleave', off);
    svg.addEventListener('blur', off);
    svg.addEventListener('focus', () => at(cur < 0 ? n - 1 : cur));
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); at(cur + (e.key === 'ArrowLeft' ? -1 : 1)); live.textContent = `${label(rows[cur].t, true)}: ${series.map((l) => `${l.label} ${rows[cur][l.key] || 0}`).join(', ')}`; }
      else if (e.key === 'Enter' && onPick) { e.preventDefault(); if (cur < 0) at(n - 1); onPick(cur); }
    });
    if (onPick) { svg.style.cursor = 'pointer'; svg.addEventListener('click', (e) => { at(nearest(e)); onPick(cur); }); }
    box.__w = box.clientWidth;
  };
  draw();
  box.__ro?.disconnect();
  box.__ro = new ResizeObserver(() => { if (!box.isConnected) return box.__ro.disconnect(); if (box.clientWidth && Math.abs(box.clientWidth - box.__w) > 8) draw(); });
  box.__ro.observe(box);
}

export function initAnalytics(h) {
  const { $, $$, esc, api, main, go, store, views, toast, nav, guard } = h;
  // a side panel that keeps the page where it is (this screen is not handed the app's window helper)
  const modal = (html) => {
    const root = document.getElementById('modal-root'), back = document.createElement('div'), opener = document.activeElement;
    back.className = 'back drawer';
    back.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Details">${html}</div>`;
    const close = () => { document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); back.remove(); try { opener?.focus(); } catch { /* gone */ } };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); return close(); }
      if (e.key !== 'Tab') return;
      const f = [...back.querySelectorAll('button, a[href]')]; if (!f.length) return;
      const i = f.indexOf(document.activeElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    };
    document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
    root.append(back); back.querySelector('button')?.focus();
    return { el: back.firstElementChild, close };
  };
  const menu = createMenu();
  const n0 = (v) => Number(v || 0).toLocaleString('en');
  const pc = (x, d) => (x * 100).toFixed(d ?? (x > 0 && x < 0.1 ? 1 : 0)).replace(/\.0$/, '') + '%';
  const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], ORDER = [1, 2, 3, 4, 5, 6, 0];
  const hr = (x) => `${x % 12 || 12}${x < 12 ? 'am' : 'pm'}`;
  const RANGES = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['180', 'Last 6 months'], ['365', 'Last 12 months'], ['month', 'This month'], ['lastmonth', 'Last month'], ['custom', 'Choose dates…']];
  const tzMin = () => -new Date().getTimezoneOffset();

  // ------------------------------------------------------------ small drawing helpers
  const bucketLabel = (t, size, long) => {
    const d = new Date(t);
    if (size < 86400000) return d.toLocaleString([], { weekday: long ? 'short' : undefined, hour: 'numeric' }) + (long ? '' : '');
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}) });
  };
  function spark(vals, color) {
    const w = 96, hgt = 24, max = Math.max(1, ...vals);
    if (vals.length < 2) return '';
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${hgt - 2 - (v / max) * (hgt - 4)}`);
    return `<svg class="an-spark" viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" style="stroke:${color}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function delta(cur, prev, kind, good) { // kind 'rate' (points) or 'count' (percent)
    if (!prev && !cur) return '';
    if (!prev) return '<span class="delta">new</span>';
    const d = kind === 'rate' ? (cur - prev) * 100 : ((cur - prev) / prev) * 100;
    if (Math.abs(d) < (kind === 'rate' ? 0.05 : 0.5)) return '<span class="delta">no change</span>';
    const up = d > 0, ok = good === 'up' ? up : !up;
    return `<span class="delta ${ok ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(kind === 'rate' ? 1 : 0)}${kind === 'rate' ? ' pts' : '%'}</span>`;
  }

  // ------------------------------------------------------------ the screen
  views.analytics = async () => {
    const my = nav();
    const [camps, autos] = await Promise.all([api('/campaigns').catch(() => []), api('/automations').catch(() => [])]);
    if (my !== nav()) return;
    const S = { range: store.get('anRange', '30'), scope: store.get('anScope', 'all'), prev: store.get('anPrev', true), from: store.get('anFrom', ''), to: store.get('anTo', ''), metrics: store.get('anMetrics', ['sent', 'opens', 'clicks']), sort: { k: 'sent_at', dir: -1 }, q: '', heat: 'open', loc: 'open' };
    let D = null;

    const TABS = [['engage', 'Engagement'], ['readers', 'Readers'], ['audience', 'Audience'], ['health', 'Delivery health'], ['autos', 'Automations']];
    S.tab = store.get('anTab', 'engage'); if (!TABS.some((t) => t[0] === S.tab)) S.tab = 'engage';
    main.innerHTML = `<div class="an">
      <div class="page-head"><div><h1>Analytics</h1><p class="sub">How your emails perform, how that compares with before, and what to do next.</p></div>
        <div class="row an-noprint"><a class="btn" href="#/reports" title="A clean report you can share with your client">${icon('reports')} Client report</a><button id="an-exp">${icon('download')} Export</button><button id="an-print">Print</button></div></div>
      <div class="toolbar an-noprint">
        <select id="an-range" aria-label="Period">${RANGES.map(([v, l]) => `<option value="${v}" ${S.range === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <span id="an-cust" class="row" ${S.range === 'custom' ? '' : 'hidden'}><input type="date" id="an-from" aria-label="From" value="${esc(S.from)}"><span>to</span><input type="date" id="an-to" aria-label="To" value="${esc(S.to)}"></span>
        <select id="an-scope" aria-label="Which email"><option value="all">All email</option><option value="campaigns">Campaigns only</option><option value="automations">Automations only</option>
          ${camps.length ? `<optgroup label="One campaign">${camps.map((c) => `<option value="c:${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>` : ''}${autos.length ? `<optgroup label="One automation">${autos.map((a) => `<option value="a:${a.id}">${esc(a.name)}</option>`).join('')}</optgroup>` : ''}</select>
        <label class="an-cmp"><input type="checkbox" id="an-prev" ${S.prev ? 'checked' : ''}> Compare with previous period</label><span class="hint" id="an-when"></span></div>
      <div id="an-body">${skeleton(6)}</div></div>`;
    $('#an-scope').value = S.scope;

    async function load() {
      const body = $('#an-body');
      let qs = S.range === 'custom' ? `from=${S.from}&to=${S.to}` : 'range=' + S.range;
      if (S.range === 'custom' && (!S.from || !S.to)) { body.innerHTML = `<div class="empty">${icon('calendar', 28)}<p>Choose a start and an end date.</p></div>`; return; }
      body.setAttribute('aria-busy', 'true');
      try { D = await api(`/analytics?${qs}&scope=${encodeURIComponent(S.scope)}&tz=${tzMin()}`); } catch (e) { body.removeAttribute('aria-busy'); body.innerHTML = `<div class="card state-error" role="alert"><h2>${icon('alert')} These results could not load</h2><p>${esc(e.message)}</p><button id="an-retry">${icon('refresh')} Try again</button></div>`; $('#an-retry').onclick = load; return; }
      body.removeAttribute('aria-busy');
      if (my !== nav()) return;
      paint();
    }

    // ----- everything below the controls
    function paint() {
      const c = D.current, p = D.previous, cmp = S.prev, S0 = D.series;
      const none = !c.sent;
      const day = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
      $('#an-when').textContent = `${day(D.range.from)} – ${day(D.range.to)}${cmp ? ` vs ${day(D.range.prevFrom)} – ${day(D.range.prevTo)}` : ''}`;
      const K = [
        ['sent', 'Emails sent', n0(c.sent), delta(c.sent, p.sent, 'count', 'up'), spark(S0.map((r) => r.sent), 'var(--brand)'), `${n0(c.people)} people`],
        ['delivered', 'Delivery rate', pc(c.deliveryRate), delta(c.deliveryRate, p.deliveryRate, 'rate', 'up'), '', `${n0(c.delivered)} of ${n0(c.sent)}`],
        ['opens', 'Open rate', pc(c.openRate), delta(c.openRate, p.openRate, 'rate', 'up'), spark(S0.map((r) => r.opens), 'var(--ok)'), `${n0(c.opens)} opened`],
        ['clicks', 'Click rate', pc(c.clickRate), delta(c.clickRate, p.clickRate, 'rate', 'up'), spark(S0.map((r) => r.clicks), 'var(--warn)'), `${n0(c.clicks)} clicked`],
        ['cto', 'Click-to-open rate', pc(c.clickToOpen), delta(c.clickToOpen, p.clickToOpen, 'rate', 'up'), '', 'of those who opened'],
        ['unsubs', 'Unsubscribe rate', pc(c.unsubRate, 2), delta(c.unsubRate, p.unsubRate, 'rate', 'down'), spark(S0.map((r) => r.unsubs), 'var(--err)'), `${n0(c.unsubs)} left`],
        ['bounced', 'Bounce rate', pc(c.bounceRate, 2), delta(c.bounceRate, p.bounceRate, 'rate', 'down'), '', `${n0(c.bounced)} bounced`],
        ['complaints', 'Complaint rate', pc(c.complaintRate, 2), delta(c.complaintRate, p.complaintRate, 'rate', 'down'), '', `${n0(c.complaints)} ${c.complaints === 1 ? 'report' : 'reports'}`],
      ];
      const PICK = ['sent', 'opens', 'clicks', 'unsubs'];
      const kpi = ([k, label, v, d, sp, sub]) => { const tag = PICK.includes(k) ? 'button' : 'div'; return `<${tag} class="kpi" ${tag === 'button' ? `type="button" data-metric="${k}" title="Show on the chart"` : ''}><span>${label}</span><b>${v}</b><small>${cmp ? d : ''} ${sub}</small>${sp}</${tag}>`; };
      const pane = (id, html) => `<div class="an-pane ${S.tab === id ? 'on' : ''}" id="an-p-${id}" role="tabpanel">${html}</div>`;
      const sec = (title, body, side = '') => `<section class="dx-sec"><header><h2>${title}</h2>${side}</header>${body}</section>`;
      const seg = (id, attr, cur) => `<div class="seg" id="${id}">${[['open', 'Opens'], ['click', 'Clicks']].map(([v, l]) => `<button data-${attr}="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${l}</button>`).join('')}</div>`;
      $('#an-body').innerHTML = `
        <div class="kpis an-kpis">${K.map(kpi).join('')}</div>
        ${none ? `<div class="empty">${icon('analytics', 28)}<h2>Nothing sent in this period</h2><p>Pick a longer period, or send a campaign to see results here.</p></div>` : ''}
        ${sec('Over time', `<div id="an-line"></div><p class="hint">Each point counts emails sent that ${D.range.bucket < 86400000 ? 'hour' : D.range.bucket > 86400000 ? 'week' : 'day'}, and contacts who opened or clicked (each person once). Click a point to see what went out.</p>`, `<div class="chips" id="an-mets">${[['sent', 'Sent', 'var(--brand)'], ['opens', 'Opened', 'var(--ok)'], ['clicks', 'Clicked', 'var(--warn)'], ['unsubs', 'Unsubscribed', 'var(--err)']].map(([k, l, col]) => `<button type="button" class="chip ${S.metrics.includes(k) ? 'on' : ''}" data-m="${k}" aria-pressed="${S.metrics.includes(k)}"><i style="background:${col}"></i>${l}</button>`).join('')}</div>`)}
        ${D.insights.length && !none ? sec('What stands out', `<ul class="an-ins">${D.insights.map((i) => `<li class="${esc(i.kind)}">${icon({ good: 'check', bad: 'alert', tip: 'sparkle', info: 'info' }[i.kind] || 'info')}<div><b>${esc(i.title)}</b><span>${esc(i.text)}</span>${i.to ? ` <a href="${esc(i.to)}">Open</a>` : ''}</div></li>`).join('')}</ul>`) : ''}
        ${sec('Campaigns compared', '<div id="an-camps"></div>', '<input id="an-q" type="search" placeholder="Search campaigns" aria-label="Search campaigns">')}
        <div class="tabs an-noprint" role="tablist">${TABS.filter((t) => t[0] !== 'autos' || D.automations.length).map(([k, l]) => `<button role="tab" class="tab ${S.tab === k ? 'on' : ''}" data-tab="${k}" aria-selected="${S.tab === k}">${l}</button>`).join('')}</div>
        ${pane('engage', `<div class="an-two">${sec('When contacts read', '<div id="an-heat"></div>', seg('an-heatsw', 'h', S.heat))}${sec('Most clicked links', '<div id="an-links"></div>')}</div>`)}
        ${pane('readers', `<div class="an-two">${sec('Phones, computers and mail programs', '<div id="an-dev"></div>')}${sec('Email providers', '<p class="hint">The part after the @ in your readers’ addresses.</p><div id="an-doms"></div>')}</div>${sec('Where in the world', '<div id="an-loc"></div>', seg('an-locsw', 'l', S.loc))}`)}
        ${pane('audience', sec('Your audience', '<div id="an-aud"></div>'))}
        ${pane('health', sec('Delivery health', '<div id="an-health"></div>'))}
        ${D.automations.length ? pane('autos', sec('Automations', '<div id="an-auto"></div>')) : ''}
        <p class="hint an-foot">How it is counted: an email counts as opened or clicked once, however many times it is opened. Rates use emails delivered in the period, so they never pass 100%. Apple Mail can open emails for its users automatically, so clicks are the surer sign of interest. Phone, computer and mail program are a best guess from what the reader’s device reports, and are recorded from the day you installed this version.</p>`;
      if (!$('.an-pane.on')) { S.tab = 'engage'; $('#an-p-engage').classList.add('on'); $('[data-tab="engage"]').classList.add('on'); }
      lineDraw(); campsDraw(); heatDraw(); devDraw(); linksDraw(); domsDraw(); locDraw(); audDraw(); healthDraw(); autoDraw();
    }

    function lineDraw() {
      const ML = { sent: ['Sent', 'var(--brand)'], opens: ['Opened', 'var(--ok)'], clicks: ['Clicked', 'var(--warn)'], unsubs: ['Unsubscribed', 'var(--err)'] };
      const lines = S.metrics.filter((k) => ML[k]).map((k) => ({ key: k, label: ML[k][0], color: ML[k][1] }));
      const box = $('#an-line'); if (!box) return;
      if (!lines.length) { box.__ro?.disconnect(); box.innerHTML = '<p class="hint">Choose at least one thing to show.</p>'; return; }
      trendChart(box, { rows: D.series, prev: S.prev ? D.prevSeries : null, series: lines, height: 260, label: (t, long) => bucketLabel(t, D.range.bucket, long), onPick: drill });
    }
    // ----- one point of the chart, opened up: its numbers and the campaigns first sent in it
    function drill(i) {
      const r = D.series[i], q = D.prevSeries[i], size = D.range.bucket;
      const sent = D.campaigns.filter((x) => x.sent_at >= r.t && x.sent_at < r.t + size);
      const row = (l, k) => `<tr><td>${l}</td><td class="n"><b>${n0(r[k])}</b></td>${S.prev ? `<td class="n hint">${n0(q?.[k])}</td>` : ''}</tr>`;
      const m = modal(`<div class="dx-drawhead"><h2>${esc(bucketLabel(r.t, size, true))}</h2><button class="ghost icon small" id="dr-x">${icon('x', 16, 'Close')}</button></div>
        <table><thead><tr><th>Measure</th><th class="n">This point</th>${S.prev ? '<th class="n">Previous</th>' : ''}</tr></thead><tbody>${row('Emails sent', 'sent')}${row('Opened', 'opens')}${row('Clicked', 'clicks')}${row('Unsubscribed', 'unsubs')}${row('Bounced', 'bounced')}</tbody></table>
        <h3 class="mh">Campaigns first sent then</h3>${sent.length ? `<ul class="dx-list">${sent.map((x) => `<li><div><a href="#/campaign/${x.id}"><b>${esc(x.name)}</b></a><small>${pc(x.openRate)} open rate · ${pc(x.clickRate)} click rate</small></div></li>`).join('')}</ul>` : '<p class="hint">No campaign started at this point. The numbers come from earlier campaigns or automations.</p>'}`);
      $('#dr-x', m.el).onclick = m.close;
      m.el.addEventListener('click', (e) => { if (e.target.closest('a')) m.close(); });
    }

    // ----- campaigns table
    const COLS = [['name', 'Campaign'], ['sent_at', 'Sent on'], ['delivered', 'Delivered'], ['openRate', 'Open rate'], ['clickRate', 'Click rate'], ['clickToOpen', 'Click-to-open'], ['unsubRate', 'Unsub. rate'], ['bounceRate', 'Bounce rate']];
    function campsDraw() {
      const box = $('#an-camps'); if (!box) return;
      let rows = D.campaigns.filter((x) => !S.q || (x.name + ' ' + x.subject).toLowerCase().includes(S.q.toLowerCase()));
      if (!D.campaigns.length) { box.innerHTML = '<p class="hint">No campaigns were sent in this period.</p>'; return; }
      const k = S.sort.k, dir = S.sort.dir;
      rows = [...rows].sort((a, b) => (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : (a[k] || 0) - (b[k] || 0)) * dir);
      const rated = D.campaigns.filter((x) => x.delivered >= 20), avgO = rated.length ? rated.reduce((s, x) => s + x.openRate, 0) / rated.length : 0, avgC = rated.length ? rated.reduce((s, x) => s + x.clickRate, 0) / rated.length : 0;
      const maxO = Math.max(0.01, ...D.campaigns.map((x) => x.openRate)), maxC = Math.max(0.005, ...D.campaigns.map((x) => x.clickRate));
      const bar = (v, max, avg, ok) => `<div class="an-bar"><i style="width:${Math.min(100, (v / max) * 100)}%;background:${ok ? 'var(--ok)' : 'var(--brand)'}"></i></div>`;
      const best = rated.length > 1 ? [...rated].sort((a, b) => b.openRate - a.openRate)[0]?.id : null;
      box.innerHTML = `<div class="table-wrap"><table class="an-tbl"><tr>${COLS.map(([key, l]) => `<th data-sort="${key}" class="${S.sort.k === key ? 'on' : ''}" tabindex="0" aria-sort="${S.sort.k === key ? (S.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}">${l}${S.sort.k === key ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>
        ${rows.map((x) => `<tr class="click" data-go="#/campaign/${x.id}" tabindex="0"><td><b>${esc(x.name)}</b>${x.id === best ? ' <span class="badge ok">best opens</span>' : ''}<div class="hint">${esc(x.subject)}</div></td><td class="hint">${new Date(x.sent_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</td>
          <td>${n0(x.delivered)}<div class="hint">of ${n0(x.sent)}</div></td><td><b>${pc(x.openRate)}</b>${bar(x.openRate, maxO, avgO, x.delivered >= 20 && x.openRate >= avgO * 1.1)}</td><td><b>${pc(x.clickRate)}</b>${bar(x.clickRate, maxC, avgC, x.delivered >= 20 && x.clickRate >= avgC * 1.1)}</td>
          <td>${pc(x.clickToOpen)}</td><td class="${x.unsubRate > 0.01 ? 'an-bad' : ''}">${pc(x.unsubRate, 2)}</td><td class="${x.bounceRate > 0.02 ? 'an-bad' : ''}">${pc(x.bounceRate, 2)}</td></tr>`).join('') || '<tr><td colspan="8" class="hint">No campaign matches.</td></tr>'}</table></div>
        ${rated.length > 1 ? `<p class="hint">Green bars beat your average of ${pc(avgO)} opened and ${pc(avgC)} clicked by 10% or more. Campaigns with fewer than 20 delivered emails are not compared.</p>` : ''}`;
    }

    // ----- when people read
    function heatDraw() {
      const box = $('#an-heat'); if (!box) return; const g = D.heat[S.heat], total = D.heat[S.heat === 'open' ? 'opens' : 'clicks'];
      if (total < 15) { box.innerHTML = `<p class="hint" style="padding:20px 0">Not enough ${S.heat === 'open' ? 'opens' : 'clicks'} yet to see a pattern (${total} so far). Send a few more emails.</p>`; return; }
      const max = Math.max(...g.flat()), slots = g.flatMap((row, d) => row.map((v, hh) => ({ d, h: hh, v }))).sort((a, b) => b.v - a.v).slice(0, 3);
      box.innerHTML = `<div class="an-hm"><div></div>${Array.from({ length: 24 }, (_, i) => `<div class="an-hl">${i % 3 === 0 ? hr(i).replace('am', 'a').replace('pm', 'p') : ''}</div>`).join('')}
        ${ORDER.map((d) => `<div class="an-dl">${WD[d]}</div>${g[d].map((v, i) => `<div class="an-c" style="--v:${max ? Math.round((v / max) * 100) : 0}" title="${WD[d]} ${hr(i)}: ${v} ${S.heat === 'open' ? 'opened' : 'clicked'}"></div>`).join('')}`).join('')}</div>
        <p class="an-best"><b>Best times:</b> ${slots.map((s) => `${WD[s.d]} ${hr(s.h)}`).join(' · ')}</p><p class="hint">Darker means more contacts. Based on the first ${S.heat === 'open' ? 'open' : 'click'} of each email, in your local time.</p>`;
    }
    function devDraw() {
      const box = $('#an-dev'); if (!box) return; const d = D.devices;
      if (d.total < 10) { box.innerHTML = '<p class="hint" style="padding:20px 0">Phone and computer details are collected from now on. They will appear here after a few emails have been opened.</p>'; return; }
      const known = d.desktop + d.mobile + d.tablet, parts = [['Phone', d.mobile, 'var(--ok)'], ['Computer', d.desktop, 'var(--brand)'], ['Tablet', d.tablet, 'var(--warn)']].filter((x) => x[1]);
      box.innerHTML = `<div class="an-stack">${parts.map(([l, v, col]) => `<i style="flex:${v};background:${col}" title="${l}: ${v}"></i>`).join('')}</div>
        <div class="an-leg">${parts.map(([l, v, col]) => `<span><i style="background:${col}"></i>${l} <b>${pc(v / Math.max(1, known))}</b></span>`).join('')}${d.unknown ? `<span class="hint">${d.unknown} unknown</span>` : ''}</div>
        <h4 class="mh">Mail programs</h4>${d.clients.map((c) => `<div class="an-row"><span>${esc(c.name)}</span><div class="an-bar"><i style="width:${(c.n / d.clients[0].n) * 100}%"></i></div><b>${pc(c.n / d.total)}</b></div>`).join('')}
        ${d.machine ? `<p class="hint">${pc(d.machine / d.total)} of opens look automatic (Apple Mail privacy), so real opens are probably lower.</p>` : ''}`;
    }
    function linksDraw() {
      const box = $('#an-links'); if (!box) return;
      if (!D.links.length) { box.innerHTML = '<p class="hint" style="padding:14px 0">No link clicks in this period. Click tracking works when your public address (Settings) can be reached from the internet.</p>'; return; }
      const max = D.links[0].people;
      box.innerHTML = D.links.slice(0, 10).map((l) => { let host = ''; try { host = new URL(l.url).host; } catch {} return `<div class="an-link"><div class="an-lt"><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.url.replace(/^https?:\/\//, '').slice(0, 70))}</a><span class="hint">${esc(host)}</span></div><div class="an-bar"><i style="width:${(l.people / max) * 100}%;background:var(--warn)"></i></div><b>${n0(l.people)}</b><span class="hint">${n0(l.clicks)} click${l.clicks === 1 ? '' : 's'}</span></div>`; }).join('');
    }
    function domsDraw() {
      const box = $('#an-doms'); if (!box) return;
      if (!D.domains.length) { box.innerHTML = '<p class="hint">Nothing to show yet.</p>'; return; }
      box.innerHTML = `<table class="an-tbl"><tr><th>Provider</th><th>Sent</th><th>Opened</th><th>Bounced</th></tr>${D.domains.map((x) => `<tr><td>${esc(x.domain)}</td><td>${n0(x.sent)}</td><td>${pc(x.openRate)}</td><td class="${x.bounceRate > 0.05 ? 'an-bad' : ''}">${pc(x.bounceRate, 1)}</td></tr>`).join('')}</table>`;
    }

    // ----- where in the world
    const flag = (c) => (/^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) : '');
    const cname = (c) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(c) || c; } catch { return c; } };
    function locDraw() {
      const box = $('#an-loc'); if (!box) return; const L = D.locations, d = L[S.loc], noun = S.loc === 'open' ? 'opens' : 'clicks';
      if (!L.installed) { box.innerHTML = `<div class="empty"><p>See which countries and cities your readers are in.</p><a class="btn primary" href="#/settings">Turn on locations in Settings</a><p class="hint">It uses a free database that stays on this computer. No IP addresses are saved.</p></div>`; return; }
      if (!L.enabled) { box.innerHTML = '<p class="hint" style="padding:16px 0">Locations are switched off. Turn them on under Settings → Data & privacy → Locations.</p>'; return; }
      if (d.located < 5) { box.innerHTML = `<p class="hint" style="padding:16px 0">Not enough ${noun} placed yet (${d.located} so far). Places are recorded from now on, every time someone opens or clicks.</p>`; return; }
      const hidden = Math.max(0, d.total - d.located), max = d.countries[0].n;
      box.innerHTML = `<div class="two an-two"><div><h4 class="mh" style="margin-top:6px">Countries</h4>${d.countries.slice(0, 10).map((c) => `<div class="an-row"><span style="width:150px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${flag(c.code)} ${esc(cname(c.code))}</span><div class="an-bar"><i style="width:${(c.n / max) * 100}%"></i></div><b>${pc(c.n / d.located)}</b><span class="hint" style="min-width:28px;text-align:right">${n0(c.n)}</span></div>`).join('')}</div>
        <div><h4 class="mh" style="margin-top:6px">${L.cities ? 'Cities' : 'Cities'}</h4>${d.cities.length ? d.cities.slice(0, 10).map((c) => `<div class="an-row"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${flag(c.country)} <b>${esc(c.city)}</b> <span class="hint">${esc(c.region && c.region !== c.city ? c.region + ', ' : '')}${esc(cname(c.country))}</span></span><b>${n0(c.n)}</b></div>`).join('') : `<p class="hint">${L.cities ? 'No cities yet.' : 'City names need the city database (Settings → Locations).'}</p>`}</div></div>
        <p class="hint">${n0(d.located)} of ${n0(d.total)} ${noun} were placed${hidden ? `. The other ${n0(hidden)} came through a privacy feature (Gmail, Yahoo, Apple Mail), or from an address with no known place` : ''}. A place is approximate. <span class="an-attr">IP geolocation by <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">DB-IP.com</a></span></p>`;
    }

    // ----- audience
    function audDraw() {
      const box = $('#an-aud'); if (!box) return; const a = D.audience, tot = Math.max(1, a.active + a.warm + a.cooling + a.cold + a.fresh + a.never);
      const seg = [['Active', a.active, 'var(--ok)', 'opened or clicked in the last 30 days'], ['Warm', a.warm, 'color-mix(in srgb,var(--ok) 55%,var(--panel))', '31 to 90 days ago'], ['Cooling', a.cooling, 'var(--warn)', 'more than 90 days ago'], ['Cold', a.cold, 'var(--err)', 'got 3 or more emails, never opened'], ['New', a.fresh, 'var(--brand)', 'got fewer than 3 emails'], ['Not emailed yet', a.never, 'var(--faint)', 'no email sent to them']];
      const j = a.growth.reduce((s, x) => s + x.joined, 0), l = a.growth.reduce((s, x) => s + x.left, 0);
      box.innerHTML = `<div class="kpis">${[['Subscribers', n0(a.subscribers)], ['Joined', n0(j)], ['Unsubscribed', n0(l)], ['Net change', (j - l >= 0 ? '+' : '') + n0(j - l)]].map(([t, v]) => `<div class="kpi"><span>${t}</span><b>${v}</b></div>`).join('')}</div>
        <h4 class="mh">How engaged are your subscribers?</h4><div class="an-stack">${seg.filter((s) => s[1]).map(([lab, v, col, why]) => `<i style="flex:${v};background:${col}" title="${lab}: ${v}"></i>`).join('')}</div>
        <div class="an-leg">${seg.map(([lab, v, col, why]) => `<span title="${why}"><i style="background:${col}"></i>${lab} <b>${n0(v)}</b> <span class="hint">${pc(v / tot)}</span></span>`).join('')}</div>
        ${(a.cooling + a.cold) / tot >= 0.2 ? `<p class="hint">A fifth or more of your list has gone quiet. A <a href="#/automations">win-back automation</a> can bring some back, and removing contacts who never open protects your delivery.</p>` : ''}
        <h4 class="mh">Joined and left, per ${D.range.bucket < 86400000 ? 'hour' : D.range.bucket > 86400000 ? 'week' : 'day'}</h4><div id="an-grow"></div>`;
      const g = a.growth, max = niceMax(Math.max(1, ...g.map((x) => Math.max(x.joined, x.left)))), bw = 100 / g.length;
      $('#an-grow').innerHTML = `<div class="an-bars" role="img" aria-label="Contacts joined and left over time">${g.map((x) => `<div class="an-bg" style="width:${bw}%" title="${esc(bucketLabel(x.t, D.range.bucket, true))}: ${x.joined} joined, ${x.left} left"><i class="j" style="height:${(x.joined / max) * 100}%"></i><i class="l" style="height:${(x.left / max) * 100}%"></i></div>`).join('')}</div><div class="an-leg"><span><i style="background:var(--ok)"></i>Joined</span><span><i style="background:var(--err)"></i>Unsubscribed</span></div>`;
    }

    // ----- delivery health
    function healthDraw() {
      const box = $('#an-health'); if (!box) return; const c = D.current;
      const gauge = (label, v, warn, bad, hint) => { const st = v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok', max = bad * 2; return `<div class="an-g ${st}"><div class="row between"><b>${label}</b><span>${pc(v, 2)} <span class="hint">${st === 'ok' ? 'healthy' : st === 'warn' ? 'watch it' : 'too high'}</span></span></div><div class="an-bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i><u style="left:${(warn / max) * 100}%"></u><u style="left:${(bad / max) * 100}%"></u></div><div class="hint">${hint}</div></div>`; };
      box.innerHTML = `${c.sent ? `${gauge('Bounces', c.bounceRate, 0.01, 0.02, 'Under 1% is healthy. MailPilot pauses a campaign above 2%.')}${gauge('Spam complaints', c.complaintRate, 0.0005, 0.001, 'Gmail and Yahoo want this under 0.1%.')}${gauge('Unsubscribes', c.unsubRate, 0.005, 0.01, 'Occasional unsubscribes are normal. Over 1% means the audience or content is off.')}` : '<p class="hint">Send something to see your delivery health.</p>'}
        ${D.bounces.length ? `<h4 class="mh">Why emails did not arrive</h4>${D.bounces.map((b) => `<div class="an-row"><span class="badge ${b.status === 'bounced' ? 'bounced' : 'failed'}">${b.status}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(b.reason)}">${esc(b.reason)}</span><b>${n0(b.n)}</b></div>`).join('')}` : ''}
        ${D.suppressed.length ? `<h4 class="mh">Added to your do-not-email list</h4><div class="an-leg">${D.suppressed.map((s) => `<span>${esc(s.reason || 'other')} <b>${n0(s.n)}</b></span>`).join('')}</div>` : ''}
        <p class="hint"><a href="#/deliverability">Open the Deliverability tools</a></p>`;
    }
    function autoDraw() {
      const box = $('#an-auto'); if (!box) return;
      box.innerHTML = `<div class="table-wrap"><table class="an-tbl"><tr><th>Automation</th><th>Emails delivered</th><th>Opened</th><th>Clicked</th><th>In progress</th></tr>${D.automations.map((x) => `<tr class="click" data-go="#/automation/${x.id}"><td><b>${esc(x.name)}</b> ${x.active ? '' : '<span class="hint">(off)</span>'}</td><td>${n0(x.delivered)}</td><td>${pc(x.openRate)}</td><td>${pc(x.clickRate)}</td><td>${n0(x.inProgress)}</td></tr>`).join('')}</table></div>`;
    }

    // ----- events
    const root = $('.an');
    root.addEventListener('change', (e) => {
      const el = e.target;
      if (el.id === 'an-range') { S.range = el.value; store.set('anRange', S.range); $('#an-cust').hidden = S.range !== 'custom'; return load(); }
      if (el.id === 'an-from' || el.id === 'an-to') { S[el.id === 'an-from' ? 'from' : 'to'] = el.value; store.set(el.id === 'an-from' ? 'anFrom' : 'anTo', el.value); return load(); }
      if (el.id === 'an-scope') { S.scope = el.value; store.set('anScope', S.scope); return load(); }
      if (el.id === 'an-prev') { S.prev = el.checked; store.set('anPrev', S.prev); return D && paint(); }
    });
    root.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('th[data-sort], tr[data-go]')) { e.preventDefault(); const k = e.target.dataset.sort; e.target.click(); if (k) $(`th[data-sort="${k}"]`)?.focus(); } });
    root.addEventListener('input', (e) => { if (e.target.id === 'an-q') { S.q = e.target.value.trim(); campsDraw(); } });
    root.addEventListener('click', (e) => {
      const t = e.target;
      const m = t.closest('[data-m]'); if (m) { const k = m.dataset.m; S.metrics = S.metrics.includes(k) ? S.metrics.filter((x) => x !== k) : [...S.metrics, k]; store.set('anMetrics', S.metrics); $$('#an-mets .chip').forEach((c) => c.classList.toggle('on', S.metrics.includes(c.dataset.m))); return lineDraw(); }
      const kp = t.closest('.kpi[data-metric]');
      const tb = t.closest('[data-tab]'); if (tb) { S.tab = tb.dataset.tab; store.set('anTab', S.tab); $$('.an [data-tab]').forEach((b) => { b.classList.toggle('on', b === tb); b.setAttribute('aria-selected', b === tb); }); return $$('.an-pane').forEach((p) => p.classList.toggle('on', p.id === 'an-p-' + S.tab)); } if (kp) { const k = kp.dataset.metric; if (!S.metrics.includes(k)) { S.metrics = [...S.metrics, k]; store.set('anMetrics', S.metrics); $$('#an-mets .chip').forEach((c) => c.classList.toggle('on', S.metrics.includes(c.dataset.m))); lineDraw(); } return $('#an-line')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      const so = t.closest('[data-sort]'); if (so) { const k = so.dataset.sort; S.sort = S.sort.k === k ? { k, dir: -S.sort.dir } : { k, dir: k === 'name' ? 1 : -1 }; return campsDraw(); }
      const ls = t.closest('[data-l]'); if (ls) { S.loc = ls.dataset.l; $$('#an-locsw button').forEach((b) => b.classList.toggle('on', b.dataset.l === S.loc)); return locDraw(); }
      const hs = t.closest('[data-h]'); if (hs) { S.heat = hs.dataset.h; $$('#an-heatsw button').forEach((b) => b.classList.toggle('on', b.dataset.h === S.heat)); return heatDraw(); }
      const row = t.closest('tr[data-go]'); if (row && !t.closest('a')) return go(row.dataset.go);
    });
    $('#an-print').onclick = () => print();
    $('#an-exp').onclick = (e) => {
      if (!D) return; const q = (x) => { const v = String(x ?? ''); return '"' + (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().%-]+$/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; }, day = (t) => new Date(t).toISOString().slice(0, 10);
      const file = (name, rows) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = `${name}-${day(D.range.from)}-to-${day(D.range.to)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
      menu(e.currentTarget, [
        ['Campaigns (CSV)', () => file('campaigns', [['Campaign', 'Subject', 'Sent on', 'Emails', 'Delivered', 'Bounced', 'Opened', 'Clicked', 'Unsubscribed', 'Open rate %', 'Click rate %', 'Click after open %'], ...D.campaigns.map((x) => [x.name, x.subject, day(x.sent_at), x.sent, x.delivered, x.bounced, x.opens, x.clicks, x.unsubs, (x.openRate * 100).toFixed(1), (x.clickRate * 100).toFixed(1), (x.clickToOpen * 100).toFixed(1)])])],
        ['Day by day (CSV)', () => file('over-time', [['Time', 'Sent', 'Bounced', 'Opened', 'Clicked', 'Unsubscribed'], ...D.series.map((r) => [new Date(r.t).toISOString().slice(0, 16).replace('T', ' '), r.sent, r.bounced, r.opens, r.clicks, r.unsubs])])],
        ['Top links (CSV)', () => file('top-links', [['Link', 'People', 'Clicks'], ...D.links.map((l) => [l.url, l.people, l.clicks])])],
        ['Recipient providers (CSV)', () => file('providers', [['Provider', 'Sent', 'Delivered', 'Bounced', 'Open rate %'], ...D.domains.map((x) => [x.domain, x.sent, x.delivered, x.bounced, (x.openRate * 100).toFixed(1)])])],
      ]);
      e.stopPropagation();
    };
    await load();
  };
}
