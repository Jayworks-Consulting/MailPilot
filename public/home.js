// Home: what needs you today across the whole product, how things are going, what is coming up, quick ways to start, and what to do next.

import { icon } from './icons.js';
import { trendChart } from './analytics.js';
import { skeleton } from './ui.js';

export function initHome(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, store, views, nav, cache, dt, switchClient, composeModal, importModal, openPalette } = h;
  const DAY = 86400000;
  const prefs = () => ({ days: 30, hide: {}, snooze: {}, ...store.get('homePrefs', {}) });
  const setPrefs = (p) => store.set('homePrefs', { ...prefs(), ...p });
  const SECTIONS = [['kpis', 'Key numbers'], ['chart', 'Activity chart'], ['camps', 'Campaign performance'], ['activity', 'Sending now and coming up'], ['quick', 'Quick actions'], ['setup', 'Set-up checklist'], ['health', 'Health at a glance'], ['insight', 'Suggestion of the day'], ['clients', 'Your other clients']];
  const num = (n) => Number(n || 0).toLocaleString();
  const pct = (x) => (x ? (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%' : '0%');
  const today = () => new Date().toISOString().slice(0, 10);
  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const when = (t) => { const d = Math.floor((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY); return `${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : new Date(t).toLocaleDateString([], { weekday: 'long' })} at ${clock(t)}`; };
  const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const hr = (x) => `${x % 12 || 12}${x < 12 ? ' am' : ' pm'}`;

  views.dashboard = async () => {
    const my = nav(); let P = prefs();
    const [home, allCamps, wsr] = await Promise.all([api('/home?days=' + P.days), api('/campaigns'), api('/workspaces').catch(() => ({ workspaces: [], current: 1 }))]);
    if (my !== nav()) return;
    const S = { home, camps: allCamps.filter((c) => !c.archived), ws: wsr, cur: wsr.workspaces.find((w) => String(w.id) === String(wsr.current)) || { name: 'your client', color: '#2563eb' }, health: null, unread: null };
    const hour = new Date().getHours(), greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const fresh = !home.totals.any_accounts && !home.totals.contacts && !home.totals.campaigns;
    main.innerHTML = `<div class="hm"><div class="page-head"><div><h1>${greet}</h1><p class="sub"><span class="ws-dot" style="background:${esc(S.cur.color)}"></span> ${esc(S.cur.name)} · ${esc(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div>
        <div class="row"><div class="seg" id="hm-days" role="group" aria-label="Period">${[7, 30, 90].map((v) => `<button type="button" data-d="${v}" class="${P.days === v ? 'on' : ''}" aria-pressed="${P.days === v}">${v} days</button>`).join('')}</div><button id="hm-cust" title="Choose what Home shows">${icon('settings')} Customise</button><button class="primary" id="hm-new">${icon('plus')} New campaign</button></div></div>
      <div id="hm-att"></div>
      <div class="hm-grid"><div class="hm-main" id="hm-main">${skeleton(4)}</div><aside class="hm-side" id="hm-side"></aside></div></div>`;

    // ------------------------------------------------------------ what needs you today
    const items = () => {
      const out = [], cur = S.cur;
      for (const a of cache.accounts.filter((x) => x.auth_error)) out.push({ id: 'acc-' + a.id, ic: 'alert', cls: 'bad', text: `<b>${esc(a.name)}</b> cannot sign in. Sending is paused until the password is fixed.`, label: 'Fix it', go: '#/settings/edit/' + a.id });
      for (const c of S.camps) {
        const nm = `<b>${esc(c.name)}</b>`;
        if (c.status === 'paused') out.push({ id: `p-${c.id}`, ic: 'pause', cls: 'bad', text: `${nm} is paused.${c.pause_reason ? ' ' + esc(c.pause_reason).slice(0, 110) : ''}`, label: 'Open', go: '#/campaign/' + c.id });
        if (c.approval === 'changes') out.push({ id: `ac-${c.id}`, ic: 'reply', cls: 'warn', text: `${esc(cur.name)} asked for changes to ${nm}.`, label: 'See what they said', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'stale') out.push({ id: `as-${c.id}`, ic: 'alert', cls: 'warn', text: `${nm} was edited after approval and needs approving again.`, label: 'Open', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'approved' && ['draft', 'scheduled'].includes(c.status)) out.push({ id: `ap-${c.id}`, ic: 'check', cls: 'good', text: `${nm} was approved${c.status === 'draft' ? ' and is ready to send' : ''}.`, label: c.status === 'draft' ? 'Send it' : 'Open', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'pending') out.push({ id: `aw-${c.id}`, ic: 'clock', cls: 'info', text: `Waiting for ${esc(cur.name)} to approve ${nm}.`, label: 'Open', go: '#/campaign/edit/' + c.id });
      }
      for (const u of S.home.upcoming.filter((x) => new Date(x.at).toDateString() === new Date().toDateString())) out.push({ id: `td-${u.id}`, ic: 'clock', cls: 'info', text: `<b>${esc(u.name)}</b> goes out today at ${clock(u.at)} to ${num(u.recipients)} recipients.`, label: 'Review', go: '#/campaign/edit/' + u.id });
      for (const t of (S.health?.todo || []).filter((x) => x.severity === 'high').slice(0, 2)) out.push({ id: 'dv-' + t.id, ic: 'deliverability', cls: 'bad', text: `<b>Deliverability:</b> ${esc(t.title)}.`, label: t.action.label, go: t.action.tab ? '#/deliverability/' + t.action.tab : t.action.route });
      if (S.unread > 0) out.push({ id: 'inbox', ic: 'inbox', cls: 'info', text: `<b>${S.unread}</b> unread message${S.unread > 1 ? 's' : ''} in your inbox.`, label: 'Open inbox', go: '#/inbox' });
      for (const w of S.ws.workspaces.filter((x) => !x.archived && String(x.id) !== String(S.ws.current) && x.health === 'attention')) out.push({ id: 'cl-' + w.id, ic: 'clients', cls: 'warn', text: `<b>${esc(w.name)}</b> needs you: ${esc(w.issues[0]?.text || 'something needs attention')}${w.issues.length > 1 ? ` (+${w.issues.length - 1} more)` : ''}.`, label: 'Switch to them', client: w, go: w.issues[0]?.go });
      const sn = P.snooze, t0 = today();
      const order = { bad: 0, warn: 1, good: 2, info: 3 };
      return out.filter((x) => sn[x.id] !== t0).sort((x, y) => order[x.cls] - order[y.cls]);
    };
    const paintAtt = () => {
      const a = items(), box = $('#hm-att'); if (!box) return;
      const row = (x) => `<li class="hm-att ${x.cls}"><span class="hm-ai">${icon(x.ic)}</span><div>${x.text}</div><button class="small ${x.cls === 'bad' ? 'primary' : ''}" ${x.client ? `data-sw="${x.client.id}" data-goto="${esc(x.go || '')}"` : `data-go="${esc(x.go)}"`}>${esc(x.label)}</button><button class="small ghost icon" data-sn="${esc(x.id)}" title="Hide until tomorrow">${icon('x', 14, 'Hide until tomorrow')}</button></li>`;
      box.innerHTML = fresh ? '' : a.length ? `<section class="hm-needs"><h2>Needs your attention <span class="badge warn">${a.length}</span></h2><ul>${a.slice(0, 5).map(row).join('')}</ul>${a.length > 5 ? `<details><summary>Show ${a.length - 5} more</summary><ul>${a.slice(5).map(row).join('')}</ul></details>` : ''}</section>` : `<p class="hm-clear">${icon('check')} <b>All clear.</b> Nothing needs your attention right now.</p>`;
    };

    // ------------------------------------------------------------ numbers and chart
    const kpis = () => {
      const k = S.home.kpis, p = k.prev, hasPrev = p.sent > 0 || p.new_subscribers > 0;
      const dl = (cur, prev, kind, goodUp) => { if (!hasPrev) return ''; const d = kind === 'rate' ? (cur - prev) * 100 : prev ? ((cur - prev) / prev) * 100 : cur ? 100 : 0; if (Math.abs(d) < (kind === 'rate' ? 0.05 : 0.5)) return '<em class="delta">no change</em>'; const up = d > 0; return `<em class="delta ${up === goodUp ? 'up' : 'down'}" title="Compared with the ${S.home.days} days before">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(kind === 'rate' ? 1 : 0)}${kind === 'rate' ? ' pts' : '%'}</em>`; };
      const T = (label, val, sub, d, to) => `<a class="kpi" href="${to}"><span>${label}</span><b>${val}</b><small>${d} ${sub}</small></a>`;
      return `<div class="kpis hm-kpis">${T('Subscribers', num(k.subscribers), `${k.new_subscribers ? '+' + num(k.new_subscribers) + ' new' : 'no new'}${k.unsubscribes ? ` · ${num(k.unsubscribes)} left` : ''}`, dl(k.new_subscribers, p.new_subscribers, 'count', true), '#/contacts')}
        ${T('Emails sent', num(k.sent), `last ${S.home.days} days`, dl(k.sent, p.sent, 'count', true), '#/analytics')}
        ${T('Open rate', k.sent ? pct(k.open_rate) : '—', k.sent ? 'of emails sent' : 'nothing sent yet', k.sent ? dl(k.open_rate, p.open_rate, 'rate', true) : '', '#/analytics')}
        ${T('Click rate', k.sent ? pct(k.click_rate) : '—', k.sent ? 'of emails sent' : '', k.sent ? dl(k.click_rate, p.click_rate, 'rate', true) : '', '#/analytics')}
        ${T('Bounce rate', k.sent ? pct(k.bounce_rate) : '—', k.bounce_rate > 0.02 ? '<strong class="hm-bad">over the 2% limit</strong>' : 'keep it under 2%', k.sent ? dl(k.bounce_rate, p.bounce_rate, 'rate', false) : '', '#/deliverability/reputation')}</div>`;
    };
    const sec = (title, body, link = '') => `<section class="dx-sec"><header><h2>${title}</h2>${link}</header>${body}</section>`;
    const more = (href, text) => `<a href="${href}">${text} ${icon('chevronRight', 12)}</a>`;
    const chart = () => (S.home.series.some((x) => x.sent || x.opens) ? sec('Activity', '<div id="hm-chart"></div>', more('#/analytics', 'Open analytics')) : '');
    const drawChart = () => {
      const box = $('#hm-chart'); if (!box) return;
      trendChart(box, { rows: S.home.series, series: [{ key: 'sent', label: 'Sent', color: 'var(--brand)' }, { key: 'opens', label: 'Opened', color: 'var(--ok)' }], height: 200, label: (t, long) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}) }) });
    };
    const camps = () => {
      const recent = S.camps.filter((c) => c.status === 'sent').sort((a, b) => (b.sent_at || 0) - (a.sent_at || 0)).slice(0, 6);
      const rate = (a, b) => (b ? pct(a / b) : '—');
      return sec('Campaign performance', recent.length ? `<div class="table-wrap"><table><thead><tr><th>Campaign</th><th class="n hm-opt">Sent on</th><th class="n">Emails sent</th><th class="n">Open rate</th><th class="n">Click rate</th></tr></thead><tbody>${recent.map((c) => `<tr class="click" data-go="#/campaign/${c.id}"><td><a href="#/campaign/${c.id}"><b>${esc(c.name)}</b></a></td><td class="n hm-opt">${c.sent_at ? esc(new Date(c.sent_at).toLocaleDateString([], { day: 'numeric', month: 'short' })) : '—'}</td><td class="n">${num(c.stats.sent)}</td><td class="n">${rate(c.stats.opens, c.stats.sent)}</td><td class="n">${rate(c.stats.clicks, c.stats.sent)}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty">${icon('campaigns', 28)}<p>Nothing sent yet. Your results will appear here.</p><button class="small" data-go="#/campaign/new">Write a campaign</button></div>`, recent.length ? more('#/campaigns', 'All campaigns') : '');
    };
    const activity = () => {
      const sending = S.home.sending, up = S.home.upcoming;
      return sec('Sending now and coming up', sending.length || up.length ? `<ul class="dx-list">${sending.map((c) => `<li><span class="hm-ai info">${icon('send')}</span><div><b>${esc(c.name)}</b><div class="progress"><i style="width:${c.pct}%"></i></div><small>${num(c.sent)} of ${num(c.total)} sent</small></div><button class="small" data-go="#/campaign/${c.id}">Watch</button></li>`).join('')}${up.map((c) => `<li><span class="hm-ai">${icon('clock')}</span><div><b>${esc(c.name)}</b><small>${esc(when(c.at))} · ${num(c.recipients)} recipients</small></div><button class="small" data-go="#/campaign/edit/${c.id}">Open</button></li>`).join('')}</ul>` : '<p class="hint">Nothing scheduled for the next 7 days.</p>', more('#/calendar', 'Calendar'));
    };

    // ------------------------------------------------------------ the side column
    const quick = () => {
      const Q = (ic, t, d, a) => `<button class="hm-q" ${a}>${icon(ic)}<span><b>${t}</b><small>${d}</small></span></button>`;
      return sec('Quick actions', `<div class="hm-qs">${Q('campaigns', 'Campaign', 'Email your list', 'data-go="#/campaign/new"')}${Q('templates', 'From a template', 'Ready-made designs', 'data-go="#/templates"')}${Q('mail', 'One email', 'Write to one person', 'data-act="quick"')}${Q('upload', 'Import contacts', 'CSV or paste', 'data-act="import"')}${Q('forms', 'Signup form', 'Grow your list', 'data-go="#/forms"')}${Q('automations', 'Automation', 'Emails on autopilot', 'data-go="#/automations"')}${Q('inbox', 'Inbox', S.unread ? `${S.unread} unread` : 'Read and reply', 'data-go="#/inbox"')}${Q('reports', 'Reports', 'Share results', 'data-go="#/reports"')}</div>`, `<button class="small ghost" data-act="search">${icon('search', 14)} Search <span class="kbd">Ctrl K</span></button>`);
    };
    const setupSteps = () => {
      const H = S.home, cur = S.cur;
      return [[!['Main workspace', 'My first client'].includes(cur.name), 'Give this client its real name', '#/client/' + cur.id, `Rename “${cur.name}” so you always know who you are working for.`],
        [H.totals.any_accounts > 0, 'Connect a sending account', '#/settings', 'Gmail, Outlook or any email service, or a free “Test mode” to practise without sending anything real.'],
        [H.totals.contacts > 0, 'Add contacts', '#/contacts', 'Paste email addresses or import a CSV file.'],
        [H.setup.brand, 'Set your brand', '#/templates/brand', 'Your name, colour and logo make every template yours.'],
        [H.setup.domain, 'Check your email setup', '#/deliverability/auth', 'SPF, DKIM and DMARC keep you out of spam.'],
        [H.totals.sent_campaigns > 0, 'Send the first campaign', '#/campaign/new', 'Pick a template, preview it, send a test to yourself.'],
        [H.setup.form, 'Put a signup form on the website', '#/forms', 'Let visitors subscribe to your list themselves.', true],
        [H.setup.automation, 'Start a welcome automation', '#/automations', 'A friendly email to every new subscriber.', true],
        [H.setup.report, 'Share results with the client', '#/reports', 'A private link, a client portal or automatic report emails.', true]];
    };
    const setup = () => {
      const st = setupSteps(), done = st.filter((x) => x[0]).length, req = st.filter((x) => !x[4]), reqDone = req.filter((x) => x[0]).length, next = st.find((x) => !x[0]);
      if (done === st.length) return `<p class="hm-clear">${icon('check')} <b>Set-up complete.</b> Everything is in place.</p>`;
      const li = ([ok, t, href, , opt]) => `<li class="${ok ? 'done' : ''}">${ok ? icon('check', 14, 'Done') : '<i aria-hidden="true"></i>'}<a href="${href}">${t}</a>${opt ? '<small>optional</small>' : ''}</li>`;
      return sec(`Set up ${esc(S.cur.name)}`, `<div class="hint">${done} of ${st.length} done. ${reqDone < req.length ? `${req.length - reqDone} essential step${req.length - reqDone > 1 ? 's' : ''} left.` : 'The essentials are done.'}</div><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${st.length}" aria-valuenow="${done}"><i style="width:${done / st.length * 100}%"></i></div>
        ${next ? `<div class="hm-next"><b>Next: ${next[1]}</b><p class="hint">${esc(next[3])}</p><a class="btn small" href="${next[2]}">Do this now</a></div>` : ''}<details class="hm-all"><summary>All steps</summary><ul class="hm-steps">${st.map(li).join('')}</ul></details>`);
    };
    const health = () => {
      const H = S.health, F = S.home.forms, A = S.home.automations, COL = { excellent: 'var(--ok)', good: 'var(--ok)', work: 'var(--warn)', risk: 'var(--err)', none: 'var(--faint)' };
      const R = (ic, t, v, to) => `<a class="hm-r" href="${to}">${icon(ic)}<span>${t}</span><b>${v}</b></a>`;
      return sec('At a glance', `${H ? `<a class="hm-dv" href="#/deliverability"><span class="hm-sc" style="border-color:${COL[H.grade]}">${H.score ?? '—'}</span><span><b>Deliverability: ${esc(H.label)}</b><small>${H.todo[0] ? esc(H.todo[0].title) : 'Nothing to fix'}</small></span></a>` : '<div class="hint">Checking deliverability…</div>'}
        ${R('forms', 'Signup forms', F.count ? `${num(F.signups7)} new this week` : 'none yet', '#/forms')}${R('automations', 'Automations', A.active ? `${A.active} on · ${num(A.people)} contacts` : 'none running', '#/automations')}${R('inbox', 'Inbox', S.noInbox ? 'not connected' : S.unread === null ? '…' : S.unread ? `${S.unread} unread` : 'all read', '#/inbox')}${R('x', 'Suppression list', S.health ? num(S.health.list.suppressed) : '…', '#/deliverability/suppressed')}`);
    };
    const insight = () => {
      const k = S.home.kpis, bt = S.home.best_time; let t = null;
      if (k.sent >= 50 && k.bounce_rate > 0.02) t = ['Your bounce rate is above 2%', 'Verify your list and remove invalid addresses before the next send.', '#/deliverability/list', 'Clean the list'];
      else if (bt) t = [`Most opens happen on ${DAYS[bt.weekday]} around ${hr(bt.hour)}`, 'Schedule your next campaign for then to get seen first.', '#/campaign/new', 'Write a campaign'];
      else if (k.subscribers >= 30 && !S.home.automations.active) t = ['Welcome new subscribers automatically', 'A short welcome series is the easiest way to get more from every new signup.', '#/automations', 'Create one'];
      else if (!S.home.forms.count) t = ['Add a signup form to the website', 'Pick a ready-made form and paste one line of code.', '#/forms', 'Choose a form'];
      else t = ['Start from a template', 'Ready-made emails for sales, shops, events and more, in your brand colours.', '#/templates', 'Browse templates'];
      return `<div class="hm-tip">${icon('sparkle')}<div><b>${esc(t[0])}</b><p class="hint">${esc(t[1])}</p><button class="small" data-go="${t[2]}">${t[3]}</button></div></div>`;
    };
    const clients = () => {
      const live = S.ws.workspaces.filter((w) => !w.archived); if (live.length < 2) return '';
      const rank = { attention: 0, new: 1, idle: 2, good: 3 }, list = [...live].sort((a, b) => (rank[a.health] ?? 3) - (rank[b.health] ?? 3)).slice(0, 5), P_ = { good: ['ok', 'Healthy'], attention: ['warn', 'Needs you'], new: ['info', 'New'], idle: ['', 'Quiet'] };
      return sec('Your clients', `<div>${list.map((w) => { const [c, l] = P_[w.health] || ['', '']; return `<button class="hm-cl" data-sw="${w.id}" ${String(w.id) === String(S.ws.current) ? 'disabled' : ''}><i class="ws-dot" style="background:${esc(w.color)}"></i><span><b>${esc(w.name)}</b>${String(w.id) === String(S.ws.current) ? ' <small>(here)</small>' : ''}</span><small>${w.sent30 ? num(w.sent30) + ' sent' : 'no sends'}</small>${l ? `<span class="badge ${c}">${l}</span>` : ''}</button>`; }).join('')}</div>`, more('#/clients', `All ${live.length}`));
    };

    // ------------------------------------------------------------ draw everything
    const paint = () => {
      P = prefs(); const hide = P.hide, show = (k, f) => (hide[k] ? '' : f());
      const hero = fresh ? `<section class="hm-hero"><h2>Welcome to MailPilot</h2><p class="sub">Three steps and you will be sending: connect an account, add your contacts, write your first email. Each step takes a couple of minutes.</p><ol><li><b>Connect a sending account</b><span class="hint">Gmail, Outlook, any email service, or a free test mode.</span><button class="primary" data-go="#/settings">Connect</button></li><li><b>Add your contacts</b><span class="hint">Import a CSV file or paste addresses.</span><button data-go="#/contacts">Add contacts</button></li><li><b>Write a campaign</b><span class="hint">Start from a template and send yourself a test.</span><button data-go="#/campaign/new">Write</button></li></ol></section>` : '';
      $('#hm-main').innerHTML = hero + (fresh ? '' : `${show('kpis', kpis)}${show('chart', chart)}${show('camps', camps)}${show('activity', activity)}`);
      $('#hm-side').innerHTML = `${show('quick', quick)}${show('setup', setup)}${fresh ? '' : show('health', health)}${fresh ? '' : show('insight', insight)}${show('clients', clients)}`;
      paintAtt(); drawChart();
    };
    paint();
    // the slower pieces arrive after the page is already useful
    api('/deliverability/health').then((hh) => { S.health = hh; if (my === nav()) paint(); }).catch(() => {});
    const imap = cache.accounts.find((a) => a.imap_host && a.type !== 'sink');
    S.noInbox = !imap;
    if (imap) api(`/inbox/counts?account_id=${imap.id}&inbox_only=1`).then((c) => { S.unread = c[0]?.unseen ?? 0; if (my === nav()) paint(); }).catch(() => {});

    main.onclick = guard(async (e) => {
      const t = e.target;
      const sn = t.closest('[data-sn]'); if (sn) { const keep = Object.fromEntries(Object.entries(prefs().snooze).filter(([, d]) => d === today())); keep[sn.dataset.sn] = today(); setPrefs({ snooze: keep }); P = prefs(); return paintAtt(); }
      const g = t.closest('[data-go]'); if (g) { if (t.closest('a')) return; const to = g.dataset.go; if (to) go(to); return; }
      const sw = t.closest('[data-sw]'); if (sw) { const to = sw.dataset.goto; if (to) { try { sessionStorage.setItem('mp_goto', to); } catch { /* it still switches */ } } return switchClient(sw.dataset.sw); }
      const a = t.closest('[data-act]'); if (a) { const k = a.dataset.act; if (k === 'quick') composeModal(); else if (k === 'import') importModal(); else if (k === 'search') openPalette(); }
    });
    $('#hm-new').onclick = () => go('#/campaign/new');
    $('#hm-days').onclick = guard(async (e) => { const b = e.target.closest('[data-d]'); if (!b) return; $$('#hm-days button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); setPrefs({ days: +b.dataset.d }); P = prefs(); $('#hm-main').setAttribute('aria-busy', 'true'); try { S.home = await api('/home?days=' + P.days); } finally { $('#hm-main')?.removeAttribute('aria-busy'); } if (my === nav()) paint(); });
    $('#hm-cust').onclick = () => {
      const m = modal(`<h2>Customise Home</h2><p class="hint" style="margin-top:-6px">Choose what Home shows on this device. “Needs your attention” always stays.</p>${SECTIONS.map(([k, l]) => `<label class="mx-opt"><input type="checkbox" data-s="${k}" ${P.hide[k] ? '' : 'checked'}> ${l}</label>`).join('')}<div class="row" style="margin-top:12px"><button class="primary" id="hc-save">Save</button><button id="hc-x">Cancel</button><button class="ghost small" id="hc-reset">Show everything</button></div>`);
      $('#hc-x', m.el).onclick = m.close;
      $('#hc-reset', m.el).onclick = () => { setPrefs({ hide: {} }); m.close(); paint(); };
      $('#hc-save', m.el).onclick = () => { setPrefs({ hide: Object.fromEntries($$('[data-s]', m.el).filter((c) => !c.checked).map((c) => [c.dataset.s, true])) }); m.close(); paint(); };
    };
    void dt;
  };
}
