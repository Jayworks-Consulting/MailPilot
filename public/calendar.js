// The calendar: month, week and list views, drag to reschedule, notes on any day, filters, settings, and export to Google/Apple/Outlook calendar.
import { createMenu, skeleton } from './ui.js';
import { icon } from './icons.js';

export function initCalendar(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, store, views, nav, switchClient, ws, debounce } = h;
  const menu = createMenu();

  // ------------------------------------------------------------ preferences (this browser)
  const DEF = { view: 'month', weekStart: 1, weekends: true, time: 'auto', colorBy: 'client', density: 'comfortable', startHour: 7, endHour: 20, sendTime: '09:00', drafts: true, notes: true, show: { sent: true, scheduled: true, sending: true } };
  const prefs = () => { const p = store.get('calPrefs', {}); return { ...DEF, ...p, show: { ...DEF.show, ...(p.show || {}) } }; };
  const setPrefs = (x) => store.set('calPrefs', { ...prefs(), ...x });

  // ------------------------------------------------------------ dates
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const sod = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const weekStartOf = (d, ws0) => addDays(sod(d), -((d.getDay() - ws0 + 7) % 7));
  const hour12 = () => { const t = prefs().time; return t === '12' ? true : t === '24' ? false : undefined; };
  const fmtTime = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: hour12() });
  const fmtHour = (hr) => new Date(2000, 0, 1, hr).toLocaleTimeString([], { hour: 'numeric', hour12: hour12() });
  const longDay = (d) => d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const STATUS = { sent: 'var(--ok)', scheduled: 'var(--info)', sending: 'var(--warn)', paused: 'var(--faint)', draft: 'var(--muted)' };
  const LABEL = { sent: 'Sent', scheduled: 'Scheduled', sending: 'Sending now', paused: 'Paused', draft: 'Draft' };
  const ICON = { sent: 'check', sending: 'send', scheduled: 'clock', draft: 'edit', paused: 'pause' };
  const mark = (name, label) => (name ? icon(name, 11, label) : '');
  const NOTE_COLORS = ['#8b5cf6', '#ec4899', '#ef4444', '#f59e0b', '#10b981', '#0ea5e9', '#64748b'];

  views.calendar = async () => {
    const my = nav();
    let P = prefs(), anchor = sod(store.get('calDate', '') ? parse(store.get('calDate', '')) : new Date()), allClients = store.get('calAll', false), D = { items: [], drafts: [], notes: [] }, loading = false, loaded = false, failed = '', view = (window.innerWidth < 700 && P.view === 'month') ? 'agenda' : P.view;
    let drag = null;
    const today = () => sod(new Date());
    const here = (i) => String(i.ws) === String(ws());

    // ----- what range does the current view need?
    const range = () => {
      if (view === 'week') { const a = weekStartOf(anchor, P.weekStart); return [a, addDays(a, 7)]; }
      if (view === 'agenda') { const a = sod(anchor); return [a, addDays(a, 60)]; }
      const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1), days = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate(), a = weekStartOf(first, P.weekStart), weeks = Math.ceil(((first.getDay() - P.weekStart + 7) % 7 + days) / 7);
      return [a, addDays(a, weeks * 7)];
    };
    const title = () => {
      if (view === 'month') return anchor.toLocaleDateString([], { month: 'long', year: 'numeric' });
      const [a, b] = range(), z = addDays(b, -1);
      if (view === 'agenda') return 'Next 60 days';
      return a.getMonth() === z.getMonth() ? `${a.getDate()}–${z.getDate()} ${z.toLocaleDateString([], { month: 'long', year: 'numeric' })}` : `${a.toLocaleDateString([], { day: 'numeric', month: 'short' })} – ${z.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
    };
    const colorOf = (i) => (P.colorBy === 'status' ? STATUS[i.status] || 'var(--muted)' : i.color || 'var(--brand)');
    const shown = (i) => (i.status === 'paused' ? P.show.sending : P.show[i.status] !== false);

    async function load(quiet) {
      const [a, b] = range(); loading = true; if (!quiet) paintBody();
      try { D = await api(`/calendar?from=${a.getTime()}&to=${b.getTime()}&all=${allClients ? 1 : 0}`); loaded = true; failed = ''; } catch (e) { failed = e.message; toast(e.message, true); }
      loading = false; if (my !== nav()) return;
      store.set('calDate', ymd(anchor)); store.set('calAll', allClients); paintAll();
    }

    // ----- items on a day
    const itemsOn = (d) => { const a = sod(d).getTime(), b = addDays(sod(d), 1).getTime(); return D.items.filter((i) => i.at >= a && i.at < b && shown(i)); };
    const notesOn = (d) => (P.notes ? D.notes.filter((n) => n.day === ymd(d)) : []);

    // ----- chips
    const pct = (i) => (i.recipients ? Math.round((i.opens || 0) / i.recipients * 100) : 0);
    const tip = (i) => `${i.client} · ${i.name}\n${LABEL[i.status] || i.status} ${fmtTime(i.at)}${i.recipients ? ` · ${i.recipients} ${i.status === 'scheduled' ? 'will receive' : 'sent'}` : ''}${i.status === 'sent' && i.recipients ? ` · ${pct(i)}% opened` : ''}${i.approval !== 'none' ? ' · approval: ' + i.approval : ''}`;
    const badge = (i) => (i.approval === 'pending' ? mark('clock', 'Waiting for approval') : i.approval === 'changes' ? mark('reply', 'Changes asked for') : i.approval === 'approved' && i.status !== 'sent' ? mark('check', 'Approved') : '');
    const chip = (i, key, withTime = true) => `<button class="cx-chip ${i.status}" ${(i.status === 'scheduled' || i.status === 'draft') && here(i) ? 'draggable="true"' : ''} data-k="${key}" style="--cc:${esc(colorOf(i))}" title="${esc(tip(i))}"><span class="cx-t">${mark(ICON[i.status], LABEL[i.status])}${badge(i)}${withTime && i.at ? ' ' + esc(fmtTime(i.at)) : ''}</span> ${allClients ? `<b>${esc(i.client)}</b> ` : ''}${esc(i.name)}</button>`;
    const noteChip = (n) => `<button class="cx-chip note" draggable="true" data-n="${n.id}" style="--cc:${esc(n.color || NOTE_COLORS[0])}" title="${esc(n.title)}">${esc(n.title)}</button>`;
    const key = (i) => (i.at ? 'i' + D.items.indexOf(i) : 'd' + D.drafts.indexOf(i));
    const find = (k) => (k[0] === 'i' ? D.items[+k.slice(1)] : D.drafts[+k.slice(1)]);

    // ----- the three views
    function monthHtml() {
      const [a, b] = range(), days = []; for (let d = a; d < b; d = addDays(d, 1)) days.push(d);
      const cols = days.filter((d) => P.weekends || (d.getDay() % 6 !== 0)), head = cols.slice(0, P.weekends ? 7 : 5), max = P.density === 'compact' ? 3 : 4, td = ymd(today());
      return `<div class="cx-month" style="--n:${head.length}" data-density="${P.density}">${head.map((d) => `<div class="cx-h">${esc(d.toLocaleDateString([], { weekday: 'short' }))}</div>`).join('')}${cols.map((d) => {
        const its = itemsOn(d), nts = notesOn(d), all = [...nts.map((n) => ['n', n]), ...its.map((i) => ['i', i])], rest = all.length - max;
        return `<div class="cx-d ${ymd(d) === td ? 'today' : ''} ${d.getMonth() !== anchor.getMonth() ? 'other' : ''}" data-day="${ymd(d)}"><button class="cx-n" data-open-day="${ymd(d)}" aria-label="${esc(longDay(d))}">${d.getDate() === 1 ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : d.getDate()}</button>${all.slice(0, max).map(([k, x]) => (k === 'n' ? noteChip(x) : chip(x, key(x)))).join('')}${rest > 0 ? `<button class="cx-more" data-open-day="${ymd(d)}">+${rest} more</button>` : ''}<span class="cx-dots">${all.map(([k, x]) => `<i style="background:${esc(k === 'n' ? x.color || NOTE_COLORS[0] : colorOf(x))}"></i>`).join('')}</span></div>`;
      }).join('')}</div>`;
    }
    function weekHtml() {
      const [a] = range(), days = Array.from({ length: 7 }, (_, k) => addDays(a, k)).filter((d) => P.weekends || d.getDay() % 6 !== 0), td = ymd(today());
      const hrs = []; for (let hr = P.startHour; hr <= P.endHour; hr++) hrs.push(hr);
      const slot = (d, hr) => itemsOn(d).filter((i) => { const x = new Date(i.at).getHours(); return x === hr || (hr === P.startHour && x < hr) || (hr === P.endHour && x > hr); });
      return `<div class="cx-week" style="--n:${days.length}"><div class="cx-wh"></div>${days.map((d) => `<div class="cx-wh ${ymd(d) === td ? 'today' : ''}"><button class="cx-wd" data-open-day="${ymd(d)}"><small>${esc(d.toLocaleDateString([], { weekday: 'short' }))}</small><b>${d.getDate()}</b></button></div>`).join('')}
        <div class="cx-wt">all day</div>${days.map((d) => `<div class="cx-wc cx-allday" data-day="${ymd(d)}">${notesOn(d).map(noteChip).join('')}</div>`).join('')}
        ${hrs.map((hr) => `<div class="cx-wt">${esc(fmtHour(hr))}</div>${days.map((d) => `<div class="cx-wc ${ymd(d) === td ? 'today' : ''}" data-day="${ymd(d)}" data-hour="${hr}">${slot(d, hr).map((i) => chip(i, key(i))).join('')}</div>`).join('')}`).join('')}</div>`;
    }
    function agendaHtml() {
      const [a, b] = range(), out = [];
      for (let d = a; d < b; d = addDays(d, 1)) {
        const its = itemsOn(d), nts = notesOn(d); if (!its.length && !nts.length) continue;
        out.push(`<div class="cx-ag"><div class="cx-agd ${ymd(d) === ymd(today()) ? 'today' : ''}" data-open-day="${ymd(d)}"><b>${d.getDate()}</b><small>${esc(d.toLocaleDateString([], { weekday: 'short', month: 'short' }))}</small></div><div class="cx-agl">${nts.map((n) => `<div class="cx-agr"><span class="cx-dot" style="background:${esc(n.color || NOTE_COLORS[0])}"></span><button class="cx-link" data-n="${n.id}">${esc(n.title)}</button></div>`).join('')}${its.map((i) => `<div class="cx-agr"><span class="cx-dot" style="background:${esc(colorOf(i))}"></span><span class="cx-time">${esc(fmtTime(i.at))}</span><button class="cx-link" data-k="${key(i)}"><b>${esc(i.name)}</b></button><span class="hint">${allClients ? esc(i.client) + ' · ' : ''}${LABEL[i.status]}${i.recipients ? ` · ${i.recipients}${i.status === 'scheduled' ? ' recipients' : ' sent'}` : ''}${i.status === 'sent' && i.recipients ? ` · ${pct(i)}% opened` : ''}${badge(i) ? ' ' + badge(i) : ''}</span></div>`).join('')}</div></div>`);
      }
      return `<div class="cx-agenda">${out.join('') || `<div class="empty">${icon('calendar', 32)}<h2>Nothing planned for the next 60 days</h2><p>Schedule a campaign, or add a note to a day.</p><button class="primary" id="cx-newc">${icon('plus')} New campaign</button></div>`}</div>`;
    }

    // ----- the page
    const summary = () => {
      const [a, b] = range(), its = D.items.filter((i) => i.at >= a.getTime() && i.at < b.getTime() && shown(i)), c = (s) => its.filter((i) => i.status === s).length;
      const sent = its.filter((i) => i.status === 'sent' && i.recipients), avg = sent.length ? Math.round(sent.reduce((t, i) => t + pct(i), 0) / sent.length) : null;
      const hidden = P.weekends ? 0 : its.filter((i) => [0, 6].includes(new Date(i.at).getDay())).length;
      return `<span><b>${c('scheduled')}</b> scheduled</span><span><b>${c('sent')}</b> sent</span>${avg !== null ? `<span><b>${avg}%</b> average open rate</span>` : ''}${c('sending') + c('paused') ? `<span><b>${c('sending') + c('paused')}</b> sending</span>` : ''}<span><b>${D.drafts.length}</b> draft${D.drafts.length === 1 ? '' : 's'}</span>${hidden ? `<span>${hidden} on weekends not shown</span>` : ''}`;
    };
    function paintBody() {
      const body = $('#cx-body'); if (!body) return;
      if (loading) body.setAttribute('aria-busy', 'true'); else body.removeAttribute('aria-busy');
      if (failed) body.innerHTML = `<div class="card state-error">${icon('alert')} The calendar could not be loaded. ${esc(failed)} <button class="small" id="cx-retry">Try again</button></div>`;
      else body.innerHTML = loading && !loaded ? skeleton(4) : view === 'month' ? monthHtml() : view === 'week' ? weekHtml() : agendaHtml();
      $('#cx-sum').innerHTML = summary();
      $('#cx-title').textContent = title();
    }
    function paintDrafts() {
      const box = $('#cx-drafts'); if (!box) return;
      box.hidden = !P.drafts;
      box.innerHTML = `<h3>Drafts <span class="hint">not scheduled yet${P.drafts && D.drafts.length ? ' · drag one onto a day' : ''}</span></h3>${D.drafts.length ? `<div class="cx-dr">${D.drafts.map((i) => chip(i, key(i), false)).join('')}</div>` : '<p class="hint">No drafts waiting.</p>'}`;
    }
    function paintAll() { paintBody(); paintDrafts(); }
    function shell() {
      main.innerHTML = `<div class="cx" id="cx"><div class="page-head">
        <div><h1>Calendar</h1><p class="sub" id="cx-sub"></p></div>
        <div class="row"><label class="cx-all" title="Show campaigns from every client"><input type="checkbox" id="cx-all" ${allClients ? 'checked' : ''}> All clients</label>
        <button id="cx-set" title="Calendar settings">${icon('settings', 14)} Settings</button><button class="primary" id="cx-new">${icon('plus')} New campaign</button></div></div>
        <div class="cx-bar"><div class="row cx-nav"><button class="icon" id="cx-prev" aria-label="Previous">${icon('chevronLeft')}</button><button id="cx-today">Today</button><button class="icon" id="cx-next" aria-label="Next">${icon('chevronRight')}</button></div><h2 id="cx-title" class="cx-ttl" aria-live="polite"></h2>
          <span class="grow"></span><div class="chips" id="cx-fl" role="group" aria-label="Show">${[['sent', 'Sent'], ['scheduled', 'Scheduled'], ['sending', 'Sending']].map(([k, l]) => `<button type="button" class="chip ${P.show[k] !== false ? 'on' : ''}" aria-pressed="${P.show[k] !== false}" data-fl="${k}">${icon(ICON[k], 12)} ${l}</button>`).join('')}<button type="button" class="chip ${P.notes ? 'on' : ''}" aria-pressed="${P.notes}" data-fl="notes">Notes</button></div>
          <div class="seg" id="cx-views" role="group" aria-label="View">${[['month', 'Month'], ['week', 'Week'], ['agenda', 'List']].map(([k, l]) => `<button data-v="${k}" class="${view === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="cx-sum" id="cx-sum"></div><div id="cx-body"></div>
        <div class="cx-drafts" id="cx-drafts"></div>
        <p class="hint">${icon('check', 12)} sent · ${icon('clock', 12)} scheduled or waiting for client approval · ${icon('send', 12)} sending now · ${icon('reply', 12)} client asked for changes. Click one for details, or drag a scheduled campaign to another day to move it. Times are in your computer’s time zone. Shortcuts: <span class="kbd">t</span> today · <span class="kbd">←</span> <span class="kbd">→</span> · <span class="kbd">m</span> <span class="kbd">w</span> <span class="kbd">l</span> views.</p></div>`;
      $('#cx-sub').textContent = `What is going out, and when${allClients ? ', across all your clients' : ''}.`;
    }

    // ----- moving around
    const step = (n) => { if (view === 'month') anchor = new Date(anchor.getFullYear(), anchor.getMonth() + n, 1); else anchor = addDays(anchor, n * (view === 'week' ? 7 : 30)); load(); };
    const goToday = () => { anchor = today(); load(); };
    const setView = (v) => { view = v; setPrefs({ view: v }); P = prefs(); $$('#cx-views button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); load(); };

    // ----- a day, a note, a schedule
    function dayModal(dstr) {
      const d = parse(dstr), its = itemsOn(d), nts = notesOn(d);
      const m = modal(`<h2>${esc(longDay(d))}</h2>${nts.length || its.length ? `<div class="cx-dl">${nts.map((n) => `<div class="cx-agr"><span class="cx-dot" style="background:${esc(n.color || NOTE_COLORS[0])}"></span><button class="cx-link" data-n="${n.id}">${esc(n.title)}</button></div>`).join('')}${its.map((i) => `<div class="cx-agr"><span class="cx-dot" style="background:${esc(colorOf(i))}"></span><span class="cx-time">${esc(fmtTime(i.at))}</span><button class="cx-link" data-k="${key(i)}"><b>${esc(i.name)}</b></button><span class="hint">${allClients ? esc(i.client) + ' · ' : ''}${LABEL[i.status]}</span></div>`).join('')}</div>` : '<p class="hint">Nothing planned for this day.</p>'}
        <div class="row" style="margin-top:14px"><button id="dm-note">Add a note</button>${D.drafts.length ? '<button id="dm-draft">Schedule a draft here</button>' : ''}<button class="primary" id="dm-new">Write a campaign</button></div>`);
      m.el.parentElement.classList.add('drawer');
      m.el.onclick = (e) => { const k = e.target.closest('[data-k]'), n = e.target.closest('[data-n]'); if (k) { m.close(); eventModal(find(k.dataset.k)); } else if (n) { m.close(); noteModal(D.notes.find((x) => x.id === +n.dataset.n)); } };
      $('#dm-note', m.el).onclick = () => { m.close(); noteModal(null, dstr); };
      $('#dm-draft', m.el)?.addEventListener('click', () => { m.close(); draftPicker(dstr); });
      $('#dm-new', m.el).onclick = () => { m.close(); go('#/campaign/new'); };
    }
    function noteModal(n, dstr) {
      const g = { title: n?.title || '', day: n?.day || dstr || ymd(today()), color: n?.color || NOTE_COLORS[0] };
      const m = modal(`<h2>${n ? 'Edit note' : 'Add a note'}</h2><div class="field"><label>What should you remember?</label><input id="nt-t" data-nodraft maxlength="120" value="${esc(g.title)}" placeholder="e.g. Black Friday starts, send the report, client call"></div>
        <div class="two"><div class="field"><label>Day</label><input type="date" id="nt-d" data-nodraft value="${esc(g.day)}"></div><div class="field"><label>Colour</label><div class="chips" id="nt-c">${NOTE_COLORS.map((c) => `<button type="button" class="cx-sw ${c === g.color ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-pressed="${c === g.color}" aria-label="Colour ${NOTE_COLORS.indexOf(c) + 1}"></button>`).join('')}</div></div></div>
        <div class="row" style="margin-top:12px"><button class="primary" id="nt-s">Save</button><button id="nt-x">Cancel</button>${n ? '<span class="grow"></span><button class="danger" id="nt-del">Delete</button>' : ''}</div>`);
      $('#nt-c', m.el).onclick = (e) => { const c = e.target.closest('[data-c]'); if (!c) return; g.color = c.dataset.c; $$('.cx-sw', m.el).forEach((x) => { x.classList.toggle('on', x === c); x.setAttribute('aria-pressed', x === c); }); };
      $('#nt-x', m.el).onclick = m.close;
      const save = guard(async () => { const body = { title: $('#nt-t', m.el).value, day: $('#nt-d', m.el).value, color: g.color }; if (n) await api('/calendar/notes/' + n.id, 'PUT', body); else await api('/calendar/notes', 'POST', body); m.close(); load(true); toast('Saved'); });
      $('#nt-s', m.el).onclick = save; $('#nt-t', m.el).addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
      $('#nt-del', m.el)?.addEventListener('click', guard(async () => { await api('/calendar/notes/' + n.id, 'DELETE'); m.close(); load(true); toast('Note deleted'); }));
    }
    function draftPicker(dstr) {
      const m = modal(`<h2>Pick a draft to schedule</h2><p class="hint">For ${esc(longDay(parse(dstr)))}</p><div class="cx-dl">${D.drafts.map((i, k) => `<div class="cx-agr"><span class="cx-dot" style="background:${esc(colorOf(i))}"></span><button class="cx-link" data-d="${k}"><b>${esc(i.name)}</b></button><span class="hint">${allClients ? esc(i.client) : ''}${badge(i) ? ' ' + badge(i) : ''}</span></div>`).join('')}</div>`);
      m.el.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; const i = D.drafts[+b.dataset.d]; m.close(); if (!here(i)) return otherClient(i); scheduleModal(i, dstr, P.sendTime); };
    }
    const otherClient = (i) => { if (confirm(`“${i.name}” belongs to ${i.client}. Switch to that client to change it?`)) open(i); };
    function scheduleModal(i, dstr, time) {
      const m = modal(`<h2>${i.status === 'scheduled' ? 'Reschedule campaign' : 'Schedule campaign'}</h2><p><b>${esc(i.name)}</b>${i.client ? ` <span class="hint">· ${esc(i.client)}</span>` : ''}</p>
        <div class="two"><div class="field"><label>Day</label><input type="date" id="sc-d" data-nodraft value="${esc(dstr)}"></div><div class="field"><label>Time</label><input type="time" id="sc-t" data-nodraft value="${esc(time)}"></div></div>
        <p class="hint" id="sc-h"></p><div class="row" style="margin-top:10px"><button class="primary" id="sc-go">${i.status === 'scheduled' ? 'Move it' : 'Schedule it'}</button><button id="sc-x">Cancel</button></div>`);
      const at = () => new Date(`${$('#sc-d', m.el).value}T${$('#sc-t', m.el).value || '09:00'}`).getTime();
      const hint = () => { const t = at(); $('#sc-h', m.el).textContent = Number.isNaN(t) ? 'Choose a day and a time.' : t < Date.now() + 60000 ? 'That time has already passed. Choose a later one.' : `It will start sending ${new Date(t).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: hour12() })}${i.recipients ? ` to ${i.recipients} people` : ''}.`; };
      m.el.addEventListener('input', hint); hint();
      $('#sc-x', m.el).onclick = m.close;
      $('#sc-go', m.el).onclick = guard(async () => { const t = at(); if (Number.isNaN(t) || t < Date.now() + 60000) return toast('Choose a time in the future.', true); await api(`/campaigns/${i.id}/send`, 'POST', { scheduled_at: t }); m.close(); toast(`Scheduled for ${new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: hour12() })}`); load(true); });
    }
    function open(i) { const target = ['sent', 'sending', 'paused'].includes(i.status) ? '#/campaign/' + i.id : '#/campaign/edit/' + i.id; if (!here(i)) { try { sessionStorage.setItem('mp_goto', target); } catch {} switchClient(i.ws); } else go(target); }
    function eventModal(i) {
      if (!i) return;
      const when = i.at ? new Date(i.at).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: hour12() }) : '';
      const m = modal(`<h2>${esc(i.name)}</h2><p class="hint" style="margin-top:-6px">${esc(i.client)}${i.approval !== 'none' ? ' · approval: ' + esc(i.approval) : ''}</p>
        <div class="cx-facts"><div><small>Status</small><b style="color:${STATUS[i.status]}">${mark(ICON[i.status])} ${LABEL[i.status] || i.status}</b></div>${when ? `<div><small>${i.status === 'scheduled' ? 'Goes out' : 'When'}</small><b>${esc(when)}</b></div>` : ''}<div><small>Subject</small><b>${esc(i.subject || '(none yet)')}</b></div>${i.recipients ? `<div><small>${i.status === 'scheduled' ? 'Will receive it' : 'Sent to'}</small><b>${i.recipients} recipients</b></div>` : ''}${i.status === 'sent' && i.recipients ? `<div><small>Opened</small><b>${i.opens || 0} (${pct(i)}%)</b></div>` : ''}</div>
        <div class="row" style="margin-top:14px"><button class="primary" id="ev-open">${['sent', 'sending', 'paused'].includes(i.status) ? 'See results' : 'Open and edit'}</button>${['scheduled', 'draft'].includes(i.status) ? `<button id="ev-res">${i.status === 'scheduled' ? 'Reschedule' : 'Schedule'}</button>` : ''}${i.status === 'scheduled' ? '<button id="ev-un">Back to draft</button>' : ''}<button id="ev-dup">Duplicate</button></div>`);
      m.el.parentElement.classList.add('drawer');
      $('#ev-open', m.el).onclick = () => { m.close(); open(i); };
      const guardHere = (fn) => () => (here(i) ? fn() : (m.close(), otherClient(i)));
      $('#ev-res', m.el)?.addEventListener('click', guardHere(() => { m.close(); const d = i.at ? new Date(i.at) : null; scheduleModal(i, d ? ymd(d) : ymd(addDays(today(), 1)), d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : P.sendTime); }));
      $('#ev-un', m.el)?.addEventListener('click', guardHere(guard(async () => { if (!confirm('Stop this scheduled send and turn it back into a draft?')) return; await api(`/campaigns/${i.id}/cancel`, 'POST', {}); m.close(); toast('Back to a draft. Nothing will be sent.'); load(true); })));
      $('#ev-dup', m.el).addEventListener('click', guardHere(guard(async () => { const r = await api(`/campaigns/${i.id}/duplicate`, 'POST', {}); m.close(); go('#/campaign/edit/' + r.id); })));
    }

    // ----- export to another calendar app
    async function exportIcs() {
      const t0 = addDays(today(), -10), r = await api(`/calendar?from=${t0.getTime()}&to=${addDays(t0, 100).getTime()}&all=${allClients ? 1 : 0}`);
      const esc2 = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/[;,]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
      const utc = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');
      const fold = (l) => { const o = []; while (l.length > 73) { o.push(l.slice(0, 73)); l = ' ' + l.slice(73); } o.push(l); return o.join('\r\n'); };
      const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MailPilot//Calendar//EN', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:MailPilot'];
      for (const i of r.items.filter((x) => ['scheduled', 'sent', 'sending'].includes(x.status))) L.push('BEGIN:VEVENT', `UID:mp-${i.ws}-${i.id}@mailpilot`, `DTSTAMP:${utc(Date.now())}`, `DTSTART:${utc(i.at)}`, `DTEND:${utc(i.at + 30 * 60000)}`, fold(`SUMMARY:✉ ${esc2(i.name)}${allClients ? ' (' + esc2(i.client) + ')' : ''}`), fold(`DESCRIPTION:${esc2(`${LABEL[i.status]}. Subject: ${i.subject || ''}`)}`), 'END:VEVENT');
      for (const n of r.notes) L.push('BEGIN:VEVENT', `UID:mp-note-${n.id}@mailpilot`, `DTSTAMP:${utc(Date.now())}`, `DTSTART;VALUE=DATE:${n.day.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${ymd(addDays(parse(n.day), 1)).replace(/-/g, '')}`, fold(`SUMMARY:📌 ${esc2(n.title)}`), 'END:VEVENT');
      L.push('END:VCALENDAR');
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([L.join('\r\n')], { type: 'text/calendar' })); a.download = 'mailpilot-calendar.ics'; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast(`Saved ${r.items.length + r.notes.length} entries. Open the file to add them to Google, Apple or Outlook Calendar.`);
    }

    // ----- settings
    function settingsModal() {
      const p = prefs(), sel = (id, opts, v) => `<select id="${id}" data-nodraft>${opts.map(([a, b]) => `<option value="${a}" ${String(a) === String(v) ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
      const hrs = (v, id) => sel(id, Array.from({ length: 24 }, (_, k) => [k, fmtHour(k)]), v);
      const m = modal(`<h2>Calendar settings</h2>
        <div class="two"><div class="field"><label>Open the calendar as</label>${sel('cs-view', [['month', 'Month'], ['week', 'Week'], ['agenda', 'List']], p.view)}</div><div class="field"><label>Week starts on</label>${sel('cs-ws', [[1, 'Monday'], [0, 'Sunday'], [6, 'Saturday']], p.weekStart)}</div></div>
        <div class="two"><div class="field"><label>Clock</label>${sel('cs-time', [['auto', 'Match my computer'], ['12', '12-hour (9:00 AM)'], ['24', '24-hour (09:00)']], p.time)}</div><div class="field"><label>Colour campaigns by</label>${sel('cs-col', [['client', 'Client'], ['status', 'Status (sent, scheduled…)']], p.colorBy)}</div></div>
        <div class="two"><div class="field"><label>Month rows</label>${sel('cs-den', [['comfortable', 'Comfortable (4 per day)'], ['compact', 'Compact (3 per day)']], p.density)}</div><div class="field"><label>Time suggested when scheduling a draft</label><input type="time" id="cs-st" data-nodraft value="${esc(p.sendTime)}"></div></div>
        <div class="two"><div class="field"><label>Week view starts at</label>${hrs(p.startHour, 'cs-sh')}</div><div class="field"><label>and ends at</label>${hrs(p.endHour, 'cs-eh')}</div></div>
        <label class="mx-opt"><input type="checkbox" id="cs-we" ${p.weekends ? 'checked' : ''}> Show Saturday and Sunday</label>
        <label class="mx-opt"><input type="checkbox" id="cs-dr" ${p.drafts ? 'checked' : ''}> Show the list of unscheduled drafts under the calendar</label>
        <label class="mx-opt"><input type="checkbox" id="cs-nt" ${p.notes ? 'checked' : ''}> Show my notes</label>
        <div class="field" style="margin-top:12px"><label>Use in another calendar app</label><button id="cs-ics">${icon('download', 14)} Download an .ics file</button><div class="hint">Your scheduled and recently sent campaigns and your notes, as a file Google Calendar, Apple Calendar and Outlook can import. It is a snapshot, not a live link.</div></div>
        <div class="row" style="margin-top:14px"><button class="primary" id="cs-save">Save</button><button id="cs-x">Cancel</button><span class="grow"></span><button class="ghost small" id="cs-reset">Reset</button></div>`, { wide: false });
      const v = (id) => $('#' + id, m.el);
      $('#cs-x', m.el).onclick = m.close; $('#cs-ics', m.el).onclick = guard(exportIcs);
      $('#cs-reset', m.el).onclick = () => { store.set('calPrefs', {}); P = prefs(); m.close(); view = P.view; load(); toast('Calendar settings reset'); };
      $('#cs-save', m.el).onclick = guard(async () => {
        let sh = +v('cs-sh').value, eh = +v('cs-eh').value; if (eh <= sh) { eh = Math.min(23, sh + 1); if (eh <= sh) sh = 22; }
        setPrefs({ view: v('cs-view').value, weekStart: +v('cs-ws').value, time: v('cs-time').value, colorBy: v('cs-col').value, density: v('cs-den').value, sendTime: v('cs-st').value || '09:00', startHour: sh, endHour: eh, weekends: v('cs-we').checked, drafts: v('cs-dr').checked, notes: v('cs-nt').checked });
        const was = P.view; P = prefs(); if (P.view !== was) view = P.view; m.close(); toast('Saved'); $$('#cx-views button').forEach((b) => b.classList.toggle('on', b.dataset.v === view)); $('.chip[data-fl="notes"]')?.classList.toggle('on', P.notes); $('.chip[data-fl="notes"]')?.setAttribute('aria-pressed', P.notes); load(true);
      });
    }

    // ----- go
    shell(); paintAll(); await load();
    if (my !== nav()) return;
    const root = $('#cx');
    $('#cx-prev').onclick = () => step(-1); $('#cx-next').onclick = () => step(1); $('#cx-today').onclick = goToday;
    $('#cx-new').onclick = () => go('#/campaign/new'); $('#cx-set').onclick = settingsModal;
    $('#cx-all').onchange = (e) => { allClients = e.target.checked; $('#cx-sub').textContent = `What is going out, and when${allClients ? ', across all your clients' : ''}.`; load(); };
    $('#cx-views').onclick = (e) => { const b = e.target.closest('[data-v]'); if (b) setView(b.dataset.v); };
    const toggleFilter = (c) => { const k = c.dataset.fl; if (k === 'notes') setPrefs({ notes: !P.notes }); else setPrefs({ show: { ...P.show, [k]: !(P.show[k] !== false) } }); P = prefs(); const on = k === 'notes' ? P.notes : P.show[k] !== false; c.classList.toggle('on', on); c.setAttribute('aria-pressed', on); paintBody(); };
    $('#cx-fl').onclick = (e) => { const c = e.target.closest('[data-fl]'); if (c) toggleFilter(c); };

    root.addEventListener('click', (e) => {
      if (e.target.closest('#cx-newc')) return go('#/campaign/new');
      if (e.target.closest('#cx-retry')) return load();
      const k = e.target.closest('[data-k]'); if (k) { e.stopPropagation(); return eventModal(find(k.dataset.k)); }
      const n = e.target.closest('[data-n]'); if (n) { e.stopPropagation(); return noteModal(D.notes.find((x) => x.id === +n.dataset.n)); }
      const od = e.target.closest('[data-open-day]'); if (od) { e.stopPropagation(); return dayModal(od.dataset.openDay); }
      const cell = e.target.closest('.cx-d, .cx-wc'); if (!cell || !cell.dataset.day) return;
      e.stopPropagation();
      if (window.innerWidth < 700) return dayModal(cell.dataset.day);
      const day = cell.dataset.day, hr = cell.dataset.hour;
      menu(cell, [[`${icon('edit', 14)} Add a note`, () => noteModal(null, day)], D.drafts.length && [`${icon('clock', 14)} Schedule a draft here…`, () => draftPicker(day)], [`${icon('mail', 14)} Write a campaign`, () => go('#/campaign/new')], [`${icon('eye', 14)} See this day`, () => dayModal(day)]].filter(Boolean));
      void hr;
    });

    // drag to move
    root.addEventListener('dragstart', (e) => {
      const c = e.target.closest('.cx-chip'); if (!c) return;
      drag = c.dataset.n ? { note: D.notes.find((x) => x.id === +c.dataset.n) } : { item: find(c.dataset.k) };
      if (!drag.note && !drag.item) { drag = null; return; }
      e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', 'mailpilot'); } catch {} c.classList.add('drag');
    });
    root.addEventListener('dragend', () => { drag = null; $$('.cx-chip.drag, .cx-over').forEach((x) => x.classList.remove('drag', 'cx-over')); });
    root.addEventListener('dragover', (e) => { const c = e.target.closest('.cx-d, .cx-wc'); if (!drag || !c?.dataset.day) return; e.preventDefault(); $$('.cx-over').forEach((x) => x !== c && x.classList.remove('cx-over')); c.classList.add('cx-over'); });
    root.addEventListener('drop', guard(async (e) => {
      const c = e.target.closest('.cx-d, .cx-wc'); if (!drag || !c?.dataset.day) return; e.preventDefault();
      const day = c.dataset.day, hr = c.dataset.hour, d = drag; drag = null; $$('.cx-over').forEach((x) => x.classList.remove('cx-over'));
      if (d.note) { if (d.note.day !== day) { await api('/calendar/notes/' + d.note.id, 'PUT', { title: d.note.title, day, color: d.note.color }); load(true); } return; }
      const i = d.item; if (!i) return;
      const cur = i.at ? new Date(i.at) : null;
      const time = hr !== undefined ? `${pad(hr)}:${cur ? pad(cur.getMinutes()) : '00'}` : cur ? `${pad(cur.getHours())}:${pad(cur.getMinutes())}` : P.sendTime;
      if (cur && ymd(cur) === day && (hr === undefined || cur.getHours() === +hr)) return;
      scheduleModal(i, day, time);
    }));

    // keyboard
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !$('#cx') || /^(input|textarea|select)$/i.test(e.target.tagName) || document.querySelector('#modal-root .modal')) return;
      const f = { t: goToday, ArrowLeft: () => step(-1), ArrowRight: () => step(1), m: () => setView('month'), w: () => setView('week'), l: () => setView('agenda'), a: () => setView('agenda'), n: () => noteModal(null, ymd(view === 'month' ? today() : anchor)) }[e.key];
      if (f) { e.preventDefault(); f(); }
    };
    document.addEventListener('keydown', onKey);
    window.__viewCleanup = () => document.removeEventListener('keydown', onKey);
    void debounce;
  };
}
