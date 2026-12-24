// Analytics: how your emails perform, how that compares with before, what is working, and when people read.
// One screen, one call to /api/analytics. Charts are drawn here as plain SVG and HTML (nothing to load).
import { createMenu } from './ui.js';

export function initAnalytics(h) {
  const { $, $$, esc, api, main, go, store, views, toast, nav, guard } = h;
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
  const nice = (max) => { if (max <= 4) return 4; const p = 10 ** Math.floor(Math.log10(max)), f = max / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p; };
  function spark(vals, color) {
    const w = 96, hgt = 28, max = Math.max(1, ...vals);
    if (vals.length < 2) return '';
    const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * w},${hgt - 3 - (v / max) * (hgt - 6)}`);
    return `<svg class="an-spark" viewBox="0 0 ${w} ${hgt}" aria-hidden="true"><polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  function delta(cur, prev, kind, good) { // kind 'rate' (points) or 'count' (percent)
    if (!prev && !cur) return '';
    if (!prev) return '<span class="an-d new">new</span>';
    const d = kind === 'rate' ? (cur - prev) * 100 : ((cur - prev) / prev) * 100;
    if (Math.abs(d) < (kind === 'rate' ? 0.05 : 0.5)) return '<span class="an-d flat">— no change</span>';
    const up = d > 0, ok = good === 'up' ? up : !up;
    return `<span class="an-d ${ok ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(kind === 'rate' ? 1 : 0)}${kind === 'rate' ? ' pts' : '%'}</span>`;
  }

  /** A line / area chart with a hover read-out. series: [{label, key, color}], rows: buckets, prev: previous period rows (dashed). */
  function lineChart(box, rows, prevRows, lines, size, showPrev) {
    const W = 860, H = 280, L = 44, R = 12, T = 12, B = 30, iw = W - L - R, ih = H - T - B;
    const all = rows.flatMap((r) => lines.map((l) => r[l.key])).concat(showPrev ? prevRows.flatMap((r) => lines.map((l) => r[l.key])) : []);
    const max = nice(Math.max(1, ...all)), x = (i) => L + (rows.length === 1 ? iw / 2 : (i / (rows.length - 1)) * iw), y = (v) => T + ih - (v / max) * ih;
    const grid = [0, 1, 2, 3, 4].map((i) => { const v = (max / 4) * i; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="an-grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="an-ax">${n0(Math.round(v))}</text>`; }).join('');
    const every = Math.max(1, Math.ceil(rows.length / 7));
    const xs = rows.map((r, i) => (i % every === 0 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="an-ax">${esc(bucketLabel(r.t, size))}</text>` : '')).join('');
    const path = (rr, key) => rr.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(r[key]).toFixed(1)}`).join(' ');
    const series = lines.map((l) => `${showPrev ? `<path d="${path(prevRows, l.key)}" fill="none" stroke="${l.color}" stroke-width="1.6" stroke-dasharray="4 4" opacity=".45"/>` : ''}
      <path d="${path(rows, l.key)} L${x(rows.length - 1)},${y(0)} L${x(0)},${y(0)} Z" fill="${l.color}" opacity=".09"/><path d="${path(rows, l.key)}" fill="none" stroke="${l.color}" stroke-width="2.4" stroke-linejoin="round"/>`).join('');
    box.innerHTML = `<div class="an-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Chart of ${lines.map((l) => l.label).join(', ')} over time">${grid}${xs}${series}<line class="an-cross" y1="${T}" y2="${T + ih}" x1="0" x2="0" hidden/><g class="an-dots"></g></svg><div class="an-tip" hidden></div></div>`;
    const svg = box.querySelector('svg'), tip = box.querySelector('.an-tip'), cross = box.querySelector('.an-cross'), dots = box.querySelector('.an-dots');
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(rows.length - 1, Math.round(((px - L) / iw) * (rows.length - 1))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.removeAttribute('hidden');
      dots.innerHTML = lines.map((l) => `<circle cx="${x(i)}" cy="${y(rows[i][l.key])}" r="4.5" fill="${l.color}" stroke="var(--panel)" stroke-width="2"/>`).join('');
      tip.innerHTML = `<b>${esc(bucketLabel(rows[i].t, size, true))}</b>${lines.map((l) => `<div><i style="background:${l.color}"></i>${l.label}: <b>${n0(rows[i][l.key])}</b>${showPrev && prevRows[i] ? ` <span class="hint">(before: ${n0(prevRows[i][l.key])})</span>` : ''}</div>`).join('')}`;
      tip.hidden = false; const tx = (x(i) / W) * r.width; tip.style.left = Math.min(r.width - 190, Math.max(0, tx + 12)) + 'px'; tip.style.top = '8px';
    });
    svg.addEventListener('pointerleave', () => { tip.hidden = true; cross.setAttribute('hidden', ''); dots.innerHTML = ''; });
  }

  // ------------------------------------------------------------ the screen
  views.analytics = async () => {
    const my = nav();
    const [camps, autos] = await Promise.all([api('/campaigns').catch(() => []), api('/automations').catch(() => [])]);
    if (my !== nav()) return;
    const S = { range: store.get('anRange', '30'), scope: store.get('anScope', 'all'), prev: store.get('anPrev', true), from: store.get('anFrom', ''), to: store.get('anTo', ''), metrics: store.get('anMetrics', ['sent', 'opens', 'clicks']), sort: { k: 'sent_at', dir: -1 }, q: '', heat: 'open', loc: 'open' };
    let D = null;

    main.innerHTML = `<div class="an">
      <div class="row between an-head"><div><h1>Analytics</h1><p class="sub">How your emails perform, how that compares with before, and what to do next.</p></div>
        <div class="row an-noprint"><a class="btn" href="#/reports" title="A clean report you can share with your client">📄 Client report</a><button id="an-exp">⬇ Export</button><button id="an-print">🖨 Print</button></div></div>
      <div class="card an-controls an-noprint"><div class="row" style="flex-wrap:wrap">
        <div class="field" style="margin:0"><label>Period</label><select id="an-range">${RANGES.map(([v, l]) => `<option value="${v}" ${S.range === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <span id="an-cust" class="row" ${S.range === 'custom' ? '' : 'hidden'}><input type="date" id="an-from" value="${S.from}"><span>to</span><input type="date" id="an-to" value="${S.to}"></span>
        <div class="field" style="margin:0"><label>Show</label><select id="an-scope"><option value="all">All email</option><option value="campaigns">Campaigns only</option><option value="automations">Automations only</option>
          ${camps.length ? `<optgroup label="One campaign">${camps.map((c) => `<option value="c:${c.id}">${esc(c.name)}</option>`).join('')}</optgroup>` : ''}${autos.length ? `<optgroup label="One automation">${autos.map((a) => `<option value="a:${a.id}">${esc(a.name)}</option>`).join('')}</optgroup>` : ''}</select></div>
        <label style="margin:18px 0 0"><input type="checkbox" id="an-prev" ${S.prev ? 'checked' : ''}> Compare with the period before</label></div></div>
      <div id="an-body"><p class="sub">Loading…</p></div></div>`;
    $('#an-scope').value = S.scope;

    async function load() {
      const body = $('#an-body');
      let qs = S.range === 'custom' ? `from=${S.from}&to=${S.to}` : 'range=' + S.range;
      if (S.range === 'custom' && (!S.from || !S.to)) { body.innerHTML = '<div class="card empty">Choose a start and an end date.</div>'; return; }
      try { D = await api(`/analytics?${qs}&scope=${encodeURIComponent(S.scope)}&tz=${tzMin()}`); } catch (e) { body.innerHTML = `<div class="card empty"><b style="color:var(--err)">${esc(e.message)}</b></div>`; return; }
      if (my !== nav()) return;
      paint();
    }

    // ----- everything below the controls
    function paint() {
      const c = D.current, p = D.previous, cmp = S.prev, S0 = D.series;
      const none = !c.sent;
      const K = [
        ['sent', 'Emails sent', n0(c.sent), delta(c.sent, p.sent, 'count', 'up'), spark(S0.map((r) => r.sent), 'var(--brand)'), `${n0(c.people)} people`],
        ['delivered', 'Delivered', pc(c.deliveryRate), delta(c.deliveryRate, p.deliveryRate, 'rate', 'up'), '', `${n0(c.delivered)} of ${n0(c.sent)}`],
        ['opens', 'Opened', pc(c.openRate), delta(c.openRate, p.openRate, 'rate', 'up'), spark(S0.map((r) => r.opens), '#16a34a'), `${n0(c.opens)} people`],
        ['clicks', 'Clicked', pc(c.clickRate), delta(c.clickRate, p.clickRate, 'rate', 'up'), spark(S0.map((r) => r.clicks), '#8b5cf6'), `${n0(c.clicks)} people`],
        ['cto', 'Clicked after opening', pc(c.clickToOpen), delta(c.clickToOpen, p.clickToOpen, 'rate', 'up'), '', 'of people who opened'],
        ['unsubs', 'Unsubscribed', pc(c.unsubRate, 2), delta(c.unsubRate, p.unsubRate, 'rate', 'down'), spark(S0.map((r) => r.unsubs), '#ea580c'), `${n0(c.unsubs)} people`],
        ['bounced', 'Bounced', pc(c.bounceRate, 2), delta(c.bounceRate, p.bounceRate, 'rate', 'down'), '', `${n0(c.bounced)} emails`],
        ['complaints', 'Spam complaints', pc(c.complaintRate, 2), delta(c.complaintRate, p.complaintRate, 'rate', 'down'), '', `${n0(c.complaints)} ${c.complaints === 1 ? 'person' : 'people'}`],
      ];
      const kpi = ([k, label, v, d, sp, sub]) => `<div class="an-kpi ${['bounced', 'complaints', 'unsubs'].includes(k) ? 'risk' : ''}" ${['sent', 'opens', 'clicks', 'unsubs'].includes(k) ? `data-metric="${k}" tabindex="0" title="Show on the chart"` : ''}><div class="an-kl">${label}</div><div class="an-kv">${v}</div>${cmp ? `<div>${d}</div>` : ''}<div class="an-ks">${sp}<span class="hint">${sub}</span></div></div>`;
      $('#an-body').innerHTML = `
        <div class="an-kpis">${K.map(kpi).join('')}</div>
        ${none ? '<div class="card empty"><h2 style="margin-top:0">Nothing sent in this period</h2><p>Pick a longer period, or send a campaign to see results here.</p></div>' : ''}
        ${D.insights.length && !none ? `<div class="card"><h2>What stands out</h2><div class="an-ins">${D.insights.map((i) => `<div class="an-i ${i.kind}"><span>${{ good: '👍', bad: '⚠️', tip: '💡', info: 'ℹ️' }[i.kind] || 'ℹ️'}</span><div><b>${esc(i.title)}</b><div>${esc(i.text)}</div>${i.to ? `<a href="${esc(i.to)}">Open →</a>` : ''}</div></div>`).join('')}</div></div>` : ''}
        <div class="card"><div class="row between" style="flex-wrap:wrap"><h2 style="margin:0">Over time</h2><div class="chips" id="an-mets">${[['sent', 'Sent', 'var(--brand)'], ['opens', 'Opened', '#16a34a'], ['clicks', 'Clicked', '#8b5cf6'], ['unsubs', 'Unsubscribed', '#ea580c']].map(([k, l, col]) => `<span class="chip ${S.metrics.includes(k) ? 'on' : ''}" data-m="${k}"><i style="background:${col}"></i>${l}</span>`).join('')}</div></div><div id="an-line"></div>
          <p class="hint" style="margin:6px 0 0">Each point counts emails sent that ${D.range.bucket < 86400000 ? 'hour' : D.range.bucket > 86400000 ? 'week' : 'day'}, and contacts who opened or clicked that ${D.range.bucket < 86400000 ? 'hour' : D.range.bucket > 86400000 ? 'week' : 'day'} (each person once).${cmp ? ' Dashed lines are the period before.' : ''}</p></div>
        <div class="card"><div class="row between" style="flex-wrap:wrap"><h2 style="margin:0">Campaigns compared</h2><input id="an-q" type="search" placeholder="Search…" style="max-width:220px" aria-label="Search campaigns"></div><div id="an-camps"></div></div>
        <div class="two an-two">
          <div class="card"><div class="row between"><h2 style="margin:0">When contacts read</h2><div class="seg" id="an-heatsw"><button data-h="open" class="${S.heat === 'open' ? 'on' : ''}">Opens</button><button data-h="click" class="${S.heat === 'click' ? 'on' : ''}">Clicks</button></div></div><div id="an-heat"></div></div>
          <div class="card"><h2>Phones, computers and mail programs</h2><div id="an-dev"></div></div>
        </div>
        <div class="two an-two">
          <div class="card"><h2>Most clicked links</h2><div id="an-links"></div></div>
          <div class="card"><h2>Email providers</h2><p class="hint" style="margin-top:-6px">The part after the @ in your readers’ addresses.</p><div id="an-doms"></div></div>
        </div>
        <div class="card"><div class="row between" style="flex-wrap:wrap"><h2 style="margin:0">Where in the world</h2><div class="seg" id="an-locsw"><button data-l="open" class="${S.loc === 'open' ? 'on' : ''}">Opens</button><button data-l="click" class="${S.loc === 'click' ? 'on' : ''}">Clicks</button></div></div><div id="an-loc"></div></div>
        <div class="card"><h2>Your audience</h2><div id="an-aud"></div></div>
        <div class="card"><h2>Delivery health</h2><div id="an-health"></div></div>
        ${D.automations.length ? `<div class="card"><h2>Automations</h2><div id="an-auto"></div></div>` : ''}
        <p class="hint an-foot">How it is counted: an email counts as opened or clicked once, however many times it is opened. Rates use emails delivered in the period, so they never pass 100%. Apple Mail can open emails for its users automatically, so clicks are the surer sign of interest. Phone, computer and mail program are a best guess from what the reader’s device reports, and are recorded from the day you installed this version.</p>`;
      lineDraw(); campsDraw(); heatDraw(); devDraw(); linksDraw(); domsDraw(); locDraw(); audDraw(); healthDraw(); autoDraw();
    }

    function lineDraw() {
      const ML = { sent: ['Sent', 'var(--brand)'], opens: ['Opened', '#16a34a'], clicks: ['Clicked', '#8b5cf6'], unsubs: ['Unsubscribed', '#ea580c'] };
      const lines = S.metrics.filter((k) => ML[k]).map((k) => ({ key: k, label: ML[k][0], color: ML[k][1] }));
      const box = $('#an-line'); if (!box) return;
      if (!lines.length) { box.innerHTML = '<p class="hint" style="padding:30px;text-align:center">Choose at least one thing to show.</p>'; return; }
      lineChart(box, D.series, D.prevSeries, lines, D.range.bucket, S.prev);
    }

    // ----- campaigns table
    const COLS = [['name', 'Campaign'], ['sent_at', 'Sent'], ['delivered', 'Delivered'], ['openRate', 'Opened'], ['clickRate', 'Clicked'], ['clickToOpen', 'Click after open'], ['unsubRate', 'Unsub.'], ['bounceRate', 'Bounced']];
    function campsDraw() {
      const box = $('#an-camps'); if (!box) return;
      let rows = D.campaigns.filter((x) => !S.q || (x.name + ' ' + x.subject).toLowerCase().includes(S.q.toLowerCase()));
      if (!D.campaigns.length) { box.innerHTML = '<p class="hint" style="padding:14px 0">No campaigns were sent in this period.</p>'; return; }
      const k = S.sort.k, dir = S.sort.dir;
      rows = [...rows].sort((a, b) => (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : (a[k] || 0) - (b[k] || 0)) * dir);
      const rated = D.campaigns.filter((x) => x.delivered >= 20), avgO = rated.length ? rated.reduce((s, x) => s + x.openRate, 0) / rated.length : 0, avgC = rated.length ? rated.reduce((s, x) => s + x.clickRate, 0) / rated.length : 0;
      const maxO = Math.max(0.01, ...D.campaigns.map((x) => x.openRate)), maxC = Math.max(0.005, ...D.campaigns.map((x) => x.clickRate));
      const bar = (v, max, avg, ok) => `<div class="an-bar"><i style="width:${Math.min(100, (v / max) * 100)}%;background:${ok ? 'var(--ok)' : 'var(--brand)'}"></i></div>`;
      const best = rated.length > 1 ? [...rated].sort((a, b) => b.openRate - a.openRate)[0]?.id : null;
      box.innerHTML = `<div class="tablewrap"><table class="an-tbl"><tr>${COLS.map(([key, l]) => `<th data-sort="${key}" class="${S.sort.k === key ? 'on' : ''}" tabindex="0">${l}${S.sort.k === key ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>
        ${rows.map((x) => `<tr class="click" data-go="#/campaign/${x.id}"><td><b>${esc(x.name)}</b>${x.id === best ? ' <span class="badge ok">best opens</span>' : ''}<div class="hint">${esc(x.subject)}</div></td><td class="hint">${new Date(x.sent_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</td>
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
      const known = d.desktop + d.mobile + d.tablet, parts = [['Phone', d.mobile, '#16a34a'], ['Computer', d.desktop, 'var(--brand)'], ['Tablet', d.tablet, '#8b5cf6']].filter((x) => x[1]);
      box.innerHTML = `<div class="an-stack">${parts.map(([l, v, col]) => `<i style="flex:${v};background:${col}" title="${l}: ${v}"></i>`).join('')}</div>
        <div class="an-leg">${parts.map(([l, v, col]) => `<span><i style="background:${col}"></i>${l} <b>${pc(v / Math.max(1, known))}</b></span>`).join('')}${d.unknown ? `<span class="hint">${d.unknown} unknown</span>` : ''}</div>
        <h4 class="mh">Mail programs</h4>${d.clients.map((c) => `<div class="an-row"><span>${esc(c.name)}</span><div class="an-bar"><i style="width:${(c.n / d.clients[0].n) * 100}%"></i></div><b>${pc(c.n / d.total)}</b></div>`).join('')}
        ${d.machine ? `<p class="hint">${pc(d.machine / d.total)} of opens look automatic (Apple Mail privacy), so real opens are probably lower.</p>` : ''}`;
    }
    function linksDraw() {
      const box = $('#an-links'); if (!box) return;
      if (!D.links.length) { box.innerHTML = '<p class="hint" style="padding:14px 0">No link clicks in this period. Click tracking works when your public address (Settings) can be reached from the internet.</p>'; return; }
      const max = D.links[0].people;
      box.innerHTML = D.links.slice(0, 10).map((l) => { let host = ''; try { host = new URL(l.url).host; } catch {} return `<div class="an-link"><div class="an-lt"><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.url.replace(/^https?:\/\//, '').slice(0, 70))}</a><span class="hint">${esc(host)}</span></div><div class="an-bar"><i style="width:${(l.people / max) * 100}%;background:#8b5cf6"></i></div><b>${n0(l.people)}</b><span class="hint">${n0(l.clicks)} click${l.clicks === 1 ? '' : 's'}</span></div>`; }).join('');
    }
    function domsDraw() {
      const box = $('#an-doms'); if (!box) return;
      if (!D.domains.length) { box.innerHTML = '<p class="hint">Nothing to show yet.</p>'; return; }
      box.innerHTML = `<table class="an-tbl"><tr><th>Provider</th><th>Sent</th><th>Opened</th><th>Bounced</th></tr>${D.domains.map((x) => `<tr><td>${esc(x.domain)}</td><td>${n0(x.sent)}</td><td>${pc(x.openRate)}</td><td class="${x.bounceRate > 0.05 ? 'an-bad' : ''}">${pc(x.bounceRate, 1)}</td></tr>`).join('')}</table>`;
    }

    // ----- where in the world
    const flag = (c) => (/^[A-Z]{2}$/.test(c) ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) : '🌐');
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
      const seg = [['Active', a.active, '#16a34a', 'opened or clicked in the last 30 days'], ['Warm', a.warm, '#65a30d', '31 to 90 days ago'], ['Cooling', a.cooling, '#ca8a04', 'more than 90 days ago'], ['Cold', a.cold, '#dc2626', 'got 3 or more emails, never opened'], ['New', a.fresh, '#3b82f6', 'got fewer than 3 emails'], ['Not emailed yet', a.never, '#94a3b8', 'no email sent to them']];
      const j = a.growth.reduce((s, x) => s + x.joined, 0), l = a.growth.reduce((s, x) => s + x.left, 0);
      box.innerHTML = `<div class="an-kpis small"><div class="an-kpi"><div class="an-kl">Subscribers</div><div class="an-kv">${n0(a.subscribers)}</div></div><div class="an-kpi"><div class="an-kl">Joined</div><div class="an-kv">${n0(j)}</div></div><div class="an-kpi"><div class="an-kl">Unsubscribed</div><div class="an-kv">${n0(l)}</div></div><div class="an-kpi"><div class="an-kl">Net change</div><div class="an-kv" style="color:${j - l >= 0 ? 'var(--ok)' : 'var(--err)'}">${j - l >= 0 ? '+' : ''}${n0(j - l)}</div></div></div>
        <h4 class="mh">How engaged are your subscribers?</h4><div class="an-stack">${seg.filter((s) => s[1]).map(([lab, v, col, why]) => `<i style="flex:${v};background:${col}" title="${lab}: ${v}"></i>`).join('')}</div>
        <div class="an-leg">${seg.map(([lab, v, col, why]) => `<span title="${why}"><i style="background:${col}"></i>${lab} <b>${n0(v)}</b> <span class="hint">${pc(v / tot)}</span></span>`).join('')}</div>
        ${(a.cooling + a.cold) / tot >= 0.2 ? `<p class="hint">A fifth or more of your list has gone quiet. A <a href="#/automations">win-back automation</a> can bring some back, and removing contacts who never open protects your delivery.</p>` : ''}
        <h4 class="mh">Joined and left, per ${D.range.bucket < 86400000 ? 'hour' : D.range.bucket > 86400000 ? 'week' : 'day'}</h4><div id="an-grow"></div>`;
      const g = a.growth, max = nice(Math.max(1, ...g.map((x) => Math.max(x.joined, x.left)))), bw = 100 / g.length;
      $('#an-grow').innerHTML = `<div class="an-bars" role="img" aria-label="Contacts joined and left over time">${g.map((x) => `<div class="an-bg" style="width:${bw}%" title="${esc(bucketLabel(x.t, D.range.bucket, true))}: ${x.joined} joined, ${x.left} left"><i class="j" style="height:${(x.joined / max) * 100}%"></i><i class="l" style="height:${(x.left / max) * 100}%"></i></div>`).join('')}</div><div class="an-leg"><span><i style="background:var(--ok)"></i>Joined</span><span><i style="background:var(--err)"></i>Unsubscribed</span></div>`;
    }

    // ----- delivery health
    function healthDraw() {
      const box = $('#an-health'); if (!box) return; const c = D.current;
      const gauge = (label, v, warn, bad, hint) => { const st = v >= bad ? 'bad' : v >= warn ? 'warn' : 'ok', max = bad * 2; return `<div class="an-g ${st}"><div class="row between"><b>${label}</b><span>${pc(v, 2)} <span class="hint">${st === 'ok' ? '✓ healthy' : st === 'warn' ? '⚠ watch it' : '✖ too high'}</span></span></div><div class="an-bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i><u style="left:${(warn / max) * 100}%"></u><u style="left:${(bad / max) * 100}%"></u></div><div class="hint">${hint}</div></div>`; };
      box.innerHTML = `${c.sent ? `${gauge('Bounces', c.bounceRate, 0.01, 0.02, 'Under 1% is healthy. MailPilot pauses a campaign above 2%.')}${gauge('Spam complaints', c.complaintRate, 0.0005, 0.001, 'Gmail and Yahoo want this under 0.1%.')}${gauge('Unsubscribes', c.unsubRate, 0.005, 0.01, 'Occasional unsubscribes are normal. Over 1% means the audience or content is off.')}` : '<p class="hint">Send something to see your delivery health.</p>'}
        ${D.bounces.length ? `<h4 class="mh">Why emails did not arrive</h4>${D.bounces.map((b) => `<div class="an-row"><span class="badge ${b.status === 'bounced' ? 'bounced' : 'failed'}">${b.status}</span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(b.reason)}">${esc(b.reason)}</span><b>${n0(b.n)}</b></div>`).join('')}` : ''}
        ${D.suppressed.length ? `<h4 class="mh">Added to your do-not-email list</h4><div class="an-leg">${D.suppressed.map((s) => `<span>${esc(s.reason || 'other')} <b>${n0(s.n)}</b></span>`).join('')}</div>` : ''}
        <p class="hint"><a href="#/deliverability">Open the Deliverability tools →</a></p>`;
    }
    function autoDraw() {
      const box = $('#an-auto'); if (!box) return;
      box.innerHTML = `<div class="tablewrap"><table class="an-tbl"><tr><th>Automation</th><th>Emails delivered</th><th>Opened</th><th>Clicked</th><th>In progress</th></tr>${D.automations.map((x) => `<tr class="click" data-go="#/automation/${x.id}"><td><b>${esc(x.name)}</b> ${x.active ? '' : '<span class="hint">(off)</span>'}</td><td>${n0(x.delivered)}</td><td>${pc(x.openRate)}</td><td>${pc(x.clickRate)}</td><td>👥 ${n0(x.inProgress)}</td></tr>`).join('')}</table></div>`;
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
    root.addEventListener('input', (e) => { if (e.target.id === 'an-q') { S.q = e.target.value.trim(); campsDraw(); } });
    root.addEventListener('click', (e) => {
      const t = e.target;
      const m = t.closest('[data-m]'); if (m) { const k = m.dataset.m; S.metrics = S.metrics.includes(k) ? S.metrics.filter((x) => x !== k) : [...S.metrics, k]; store.set('anMetrics', S.metrics); $$('#an-mets .chip').forEach((c) => c.classList.toggle('on', S.metrics.includes(c.dataset.m))); return lineDraw(); }
      const kp = t.closest('.an-kpi[data-metric]'); if (kp) { const k = kp.dataset.metric; if (!S.metrics.includes(k)) { S.metrics = [...S.metrics, k]; store.set('anMetrics', S.metrics); $$('#an-mets .chip').forEach((c) => c.classList.toggle('on', S.metrics.includes(c.dataset.m))); lineDraw(); } return $('#an-line')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      const so = t.closest('[data-sort]'); if (so) { const k = so.dataset.sort; S.sort = S.sort.k === k ? { k, dir: -S.sort.dir } : { k, dir: k === 'name' ? 1 : -1 }; return campsDraw(); }
      const ls = t.closest('[data-l]'); if (ls) { S.loc = ls.dataset.l; $$('#an-locsw button').forEach((b) => b.classList.toggle('on', b.dataset.l === S.loc)); return locDraw(); }
      const hs = t.closest('[data-h]'); if (hs) { S.heat = hs.dataset.h; $$('#an-heatsw button').forEach((b) => b.classList.toggle('on', b.dataset.h === S.heat)); return heatDraw(); }
      const row = t.closest('tr[data-go]'); if (row && !t.closest('a')) return go(row.dataset.go);
    });
    $('#an-print').onclick = () => print();
    $('#an-exp').onclick = (e) => {
      if (!D) return; const q = (x) => '"' + String(x ?? '').replace(/"/g, '""') + '"', day = (t) => new Date(t).toISOString().slice(0, 10);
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
