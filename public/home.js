// Home: what needs you today across the whole product, how things are going, what is coming up, quick ways to start, and what to do next.

export function initHome(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, store, views, nav, cache, dt, switchClient, composeModal, importModal, openPalette } = h;
  const DAY = 86400000;
  const prefs = () => ({ days: 30, hide: {}, snooze: {}, ...store.get('homePrefs', {}) });
  const setPrefs = (p) => store.set('homePrefs', { ...prefs(), ...p });
  const SECTIONS = [['kpis', 'Key numbers'], ['chart', 'Activity chart'], ['activity', 'Coming up and recently sent'], ['quick', 'Quick start buttons'], ['setup', 'Set-up checklist'], ['health', 'Health at a glance'], ['insight', 'Suggestion of the day'], ['clients', 'Your other clients']];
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
    main.innerHTML = `<div class="hm"><div class="hm-top"><div><h1 style="margin:0">${greet}</h1><p class="sub" style="margin:2px 0 0"><span class="ws-dot" style="background:${esc(S.cur.color)}"></span> ${esc(S.cur.name)} · ${esc(new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div><span class="grow"></span>
        <select id="hm-days" aria-label="Period" style="width:auto">${[[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, l]) => `<option value="${v}" ${P.days === v ? 'selected' : ''}>${l}</option>`).join('')}</select><button id="hm-cust" title="Choose what Home shows">⚙ Customise</button><button class="primary" id="hm-new">＋ New campaign</button></div>
      <div id="hm-att"></div>
      <div class="hm-grid"><div class="hm-main" id="hm-main"></div><aside class="hm-side" id="hm-side"></aside></div></div>`;

    // ------------------------------------------------------------ what needs you today
    const items = () => {
      const out = [], cur = S.cur;
      for (const a of cache.accounts.filter((x) => x.auth_error)) out.push({ id: 'acc-' + a.id, ic: '⚠️', cls: 'bad', text: `<b>${esc(a.name)}</b> cannot sign in. Sending is paused until the password is fixed.`, label: 'Fix it', go: '#/settings/edit/' + a.id });
      for (const c of S.camps) {
        const nm = `<b>${esc(c.name)}</b>`;
        if (c.status === 'paused') out.push({ id: `p-${c.id}`, ic: '⏸', cls: 'bad', text: `${nm} is paused.${c.pause_reason ? ' ' + esc(c.pause_reason).slice(0, 110) : ''}`, label: 'Open', go: '#/campaign/' + c.id });
        if (c.approval === 'changes') out.push({ id: `ac-${c.id}`, ic: '💬', cls: 'warn', text: `${esc(cur.name)} asked for changes to ${nm}.`, label: 'See what they said', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'stale') out.push({ id: `as-${c.id}`, ic: '⚠️', cls: 'warn', text: `${nm} was edited after approval and needs approving again.`, label: 'Open', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'approved' && ['draft', 'scheduled'].includes(c.status)) out.push({ id: `ap-${c.id}`, ic: '✅', cls: 'good', text: `${nm} was approved${c.status === 'draft' ? ' and is ready to send' : ''}.`, label: c.status === 'draft' ? 'Send it' : 'Open', go: '#/campaign/edit/' + c.id });
        else if (c.approval === 'pending') out.push({ id: `aw-${c.id}`, ic: '⏳', cls: 'info', text: `Waiting for ${esc(cur.name)} to approve ${nm}.`, label: 'Open', go: '#/campaign/edit/' + c.id });
      }
      for (const u of S.home.upcoming.filter((x) => new Date(x.at).toDateString() === new Date().toDateString())) out.push({ id: `td-${u.id}`, ic: '⏰', cls: 'info', text: `<b>${esc(u.name)}</b> goes out today at ${clock(u.at)} to ${num(u.recipients)} recipients.`, label: 'Review', go: '#/campaign/edit/' + u.id });
      for (const t of (S.health?.todo || []).filter((x) => x.severity === 'high').slice(0, 2)) out.push({ id: 'dv-' + t.id, ic: '🛡', cls: 'bad', text: `<b>Deliverability:</b> ${esc(t.title)}.`, label: t.action.label, go: t.action.tab ? '#/deliverability/' + t.action.tab : t.action.route });
      if (S.unread > 0) out.push({ id: 'inbox', ic: '📥', cls: 'info', text: `<b>${S.unread}</b> unread message${S.unread > 1 ? 's' : ''} in your inbox.`, label: 'Open inbox', go: '#/inbox' });
      for (const w of S.ws.workspaces.filter((x) => !x.archived && String(x.id) !== String(S.ws.current) && x.health === 'attention')) out.push({ id: 'cl-' + w.id, ic: '🏢', cls: 'warn', text: `<b>${esc(w.name)}</b> needs you: ${esc(w.issues[0]?.text || 'something needs attention')}${w.issues.length > 1 ? ` (+${w.issues.length - 1} more)` : ''}.`, label: 'Switch to them', client: w, go: w.issues[0]?.go });
      const sn = P.snooze, t0 = today();
      const order = { bad: 0, warn: 1, good: 2, info: 3 };
      return out.filter((x) => sn[x.id] !== t0).sort((x, y) => order[x.cls] - order[y.cls]);
    };
    const paintAtt = () => {
      const a = items(), box = $('#hm-att'); if (!box) return;
      const row = (x) => `<div class="att-row ${x.cls}"><div><span class="att-ic">${x.ic}</span> ${x.text}</div><div class="row" style="gap:4px;flex-wrap:nowrap"><button class="small ${x.cls === 'bad' ? 'primary' : ''}" ${x.client ? `data-sw="${x.client.id}" data-goto="${esc(x.go || '')}"` : `data-go="${esc(x.go)}"`}>${esc(x.label)}</button><button class="small ghost" data-sn="${esc(x.id)}" title="Hide until tomorrow" aria-label="Hide until tomorrow">✕</button></div></div>`;
      box.innerHTML = fresh ? '' : a.length ? `<div class="card att-card"><h2>Needs your attention <span class="badge">${a.length}</span></h2>${a.slice(0, 7).map(row).join('')}${a.length > 7 ? `<div class="hint">…and ${a.length - 7} more.</div>` : ''}</div>` : '<div class="card ok-card">✅ <b>All clear.</b> Nothing needs your attention right now.</div>';
    };

    // ------------------------------------------------------------ numbers and chart
    const kpis = () => {
      const k = S.home.kpis, p = k.prev, hasPrev = p.sent > 0 || p.new_subscribers > 0;
      const dl = (cur, prev, kind, goodUp) => { if (!hasPrev) return ''; const d = kind === 'rate' ? (cur - prev) * 100 : prev ? ((cur - prev) / prev) * 100 : cur ? 100 : 0; if (Math.abs(d) < (kind === 'rate' ? 0.05 : 0.5)) return '<em class="hm-d">no change</em>'; const up = d > 0; return `<em class="hm-d ${up === goodUp ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(kind === 'rate' ? 1 : 0)}${kind === 'rate' ? ' pts' : '%'}</em>`; };
      const spark = (vals, color) => { const W = 90, H = 26, max = Math.max(1, ...vals), bw = W / vals.length; return `<svg viewBox="0 0 ${W} ${H}" class="hm-spark" aria-hidden="true">${vals.map((v, i) => `<rect x="${i * bw}" y="${H - Math.max(v ? 2 : 1, v / max * H)}" width="${Math.max(1, bw - 1)}" height="${Math.max(v ? 2 : 1, v / max * H)}" fill="${color}" opacity="${v ? 1 : 0.25}"/>`).join('')}</svg>`; };
      const T = (label, val, sub, d, to, sp) => `<a class="hm-k" href="${to}"><span>${label}</span><b>${val}</b><small>${sub}</small>${d}${sp || ''}</a>`;
      return `<div class="hm-kpis">${T('Subscribers', num(k.subscribers), `${k.new_subscribers ? '+' + num(k.new_subscribers) + ' new' : 'no new'}${k.unsubscribes ? ` · ${num(k.unsubscribes)} left` : ''}`, dl(k.new_subscribers, p.new_subscribers, 'count', true), '#/contacts')}
        ${T('Emails sent', num(k.sent), `last ${S.home.days} days`, dl(k.sent, p.sent, 'count', true), '#/reports', spark(S.home.series.map((x) => x.sent), 'var(--brand)'))}
        ${T('Open rate', k.sent ? pct(k.open_rate) : '—', k.sent ? 'of emails sent' : 'nothing sent yet', k.sent ? dl(k.open_rate, p.open_rate, 'rate', true) : '', '#/analytics', spark(S.home.series.map((x) => x.opens), '#16a34a'))}
        ${T('Click rate', k.sent ? pct(k.click_rate) : '—', k.sent ? 'of emails sent' : '', k.sent ? dl(k.click_rate, p.click_rate, 'rate', true) : '', '#/analytics')}
        ${T('Bounced', k.sent ? pct(k.bounce_rate) : '—', k.bounce_rate > 0.02 ? '⚠ over the 2% limit' : 'keep it under 2%', k.sent ? dl(k.bounce_rate, p.bounce_rate, 'rate', false) : '', '#/deliverability/reputation')}</div>`;
    };
    const chart = () => {
      const s = S.home.series; if (!s.some((x) => x.sent || x.opens)) return '';
      const W = 720, H = 170, L = 34, B = 22, T = 8, R = 6, w = W - L - R, hh = H - T - B, max = Math.max(1, ...s.map((x) => Math.max(x.sent, x.opens))), step = w / s.length, bw = Math.max(2, Math.min(16, step * 0.4)), y = (v) => T + hh - (v / max) * hh, tick = Math.max(1, Math.ceil(s.length / 8));
      const dd = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
      return `<div class="card"><div class="row between"><h2 style="margin:0">Activity</h2><div class="hm-leg"><span><i style="background:var(--brand)"></i>Sent</span><span><i style="background:#16a34a"></i>Opened</span></div></div><svg viewBox="0 0 ${W} ${H}" class="hm-chart" role="img" aria-label="Emails sent and opened each day">${[0, 0.5, 1].map((f) => `<line x1="${L}" x2="${W - R}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line)"/><text x="${L - 5}" y="${y(max * f) + 4}" text-anchor="end" font-size="10" fill="var(--muted)">${num(Math.round(max * f))}</text>`).join('')}${s.map((x, i) => { const cx = L + step * i + step / 2; return `${x.sent ? `<rect x="${cx - bw - 1}" y="${y(x.sent)}" width="${bw}" height="${T + hh - y(x.sent)}" rx="2" fill="var(--brand)"><title>${dd(x.t)}: ${x.sent} sent</title></rect>` : ''}${x.opens ? `<rect x="${cx + 1}" y="${y(x.opens)}" width="${bw}" height="${T + hh - y(x.opens)}" rx="2" fill="#16a34a"><title>${dd(x.t)}: ${x.opens} opened</title></rect>` : ''}${i % tick === 0 ? `<text x="${cx}" y="${H - 5}" text-anchor="middle" font-size="10" fill="var(--muted)">${dd(x.t)}</text>` : ''}`; }).join('')}</svg></div>`;
    };
    const activity = () => {
      const sending = S.home.sending, up = S.home.upcoming, recent = S.camps.filter((c) => c.status === 'sent').slice(0, 4);
      return `<div class="hm-two"><div class="card"><h2>Coming up</h2>${sending.map((c) => `<div class="att-row"><div style="flex:1;min-width:0">▶️ <b>${esc(c.name)}</b><div class="cl-bar" style="margin-top:4px"><i style="width:${c.pct}%"></i></div><div class="hint">${num(c.sent)} of ${num(c.total)} sent</div></div><button class="small" data-go="#/campaign/${c.id}">Watch</button></div>`).join('')}${up.map((c) => `<div class="att-row"><div>⏰ <b>${esc(c.name)}</b><div class="hint">${esc(when(c.at))} · ${num(c.recipients)} recipients</div></div><button class="small" data-go="#/campaign/edit/${c.id}">Open</button></div>`).join('')}${sending.length || up.length ? '' : '<p class="hint">Nothing scheduled for the next 7 days.</p><div class="row"><button class="small" data-go="#/campaign/new">Write a campaign</button><button class="small" data-go="#/calendar">Open the calendar</button></div>'}</div>
        <div class="card"><h2>Recently sent</h2>${recent.length ? recent.map((c) => `<div class="att-row"><div><b>${esc(c.name)}</b><div class="hint">${num(c.stats.sent)} sent · ${pct(c.stats.sent ? c.stats.opens / c.stats.sent : 0)} opened · ${pct(c.stats.sent ? c.stats.clicks / c.stats.sent : 0)} clicked</div></div><button class="small" data-go="#/campaign/${c.id}">Results</button></div>`).join('') : '<p class="hint">Nothing sent yet. Your results will appear here.</p>'}</div></div>`;
    };

    // ------------------------------------------------------------ the side column
    const quick = () => {
      const Q = (ic, t, d, a) => `<button class="hm-q" ${a}><span>${ic}</span><b>${t}</b><small>${d}</small></button>`;
      return `<div class="card"><h2>Start something</h2><div class="hm-qs">${Q('📣', 'Campaign', 'Email your list', 'data-go="#/campaign/new"')}${Q('🧩', 'From a template', '60+ ready-made', 'data-go="#/templates"')}${Q('✉️', 'One email', 'Write to one person', 'data-act="quick"')}${Q('⬆', 'Import', 'Add contacts', 'data-act="import"')}${Q('📝', 'Signup form', 'Grow your list', 'data-go="#/forms"')}${Q('⚡', 'Automation', 'Emails on autopilot', 'data-go="#/automations"')}${Q('📥', 'Inbox', S.unread ? `${S.unread} unread` : 'Read and reply', 'data-go="#/inbox"')}${Q('📊', 'Reports', 'Share results', 'data-go="#/reports"')}</div><button class="small ghost" data-act="search" style="margin-top:8px">🔎 Search everything <span class="kbd">Ctrl K</span></button></div>`;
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
      if (done === st.length) return '<div class="card ok-card" style="margin:0 0 14px">🎉 <b>Set-up complete.</b> Everything is in place.</div>';
      const r = 26, c = 2 * Math.PI * r;
      return `<div class="card"><div class="row" style="gap:12px;align-items:center"><svg viewBox="0 0 64 64" width="56" height="56" aria-label="${done} of ${st.length} done"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--line)" stroke-width="7"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--brand)" stroke-width="7" stroke-linecap="round" stroke-dasharray="${done / st.length * c} ${c}" transform="rotate(-90 32 32)"/><text x="32" y="37" text-anchor="middle" font-size="15" font-weight="700" fill="currentColor">${done}/${st.length}</text></svg><div><h2 style="margin:0">Get ${esc(S.cur.name)} set up</h2><div class="hint">${reqDone < req.length ? `${req.length - reqDone} essential step${req.length - reqDone > 1 ? 's' : ''} left` : 'The essentials are done. These make it better.'}</div></div></div>
        <ul class="check-list" style="list-style:none;padding:0;margin:12px 0 0">${st.map(([ok, t, href, why, opt]) => `<li style="margin-bottom:7px">${ok ? '✅' : next && next[1] === t ? '👉' : '⬜'} <a href="${href}"><b>${t}</b></a>${opt ? ' <small class="hint">(optional)</small>' : ''}${!ok && next && next[1] === t ? `<div class="hint" style="margin-left:24px">${why}</div>` : ''}</li>`).join('')}</ul></div>`;
    };
    const health = () => {
      const H = S.health, F = S.home.forms, A = S.home.automations, COL = { excellent: '#16a34a', good: '#65a30d', work: '#d97706', risk: '#dc2626', none: '#94a3b8' };
      const R = (ic, t, v, to) => `<a class="hm-r" href="${to}"><span>${ic} ${t}</span><b>${v}</b></a>`;
      return `<div class="card"><h2>At a glance</h2>
        ${H ? `<a class="hm-dv" href="#/deliverability"><span class="hm-sc" style="border-color:${COL[H.grade]};color:${COL[H.grade]}">${H.score ?? '—'}</span><span><b>Deliverability: ${esc(H.label)}</b><small class="hint" style="display:block">${H.todo[0] ? esc(H.todo[0].title) : 'Nothing to fix'}</small></span></a>` : '<div class="hint">Checking deliverability…</div>'}
        ${R('📝', 'Signup forms', F.count ? `${num(F.signups7)} new this week` : 'none yet', '#/forms')}${R('⚡', 'Automations', A.active ? `${A.active} on · ${num(A.people)} contacts` : 'none running', '#/automations')}${R('📥', 'Inbox', S.unread === null ? '…' : S.unread ? `${S.unread} unread` : 'all read', '#/inbox')}${R('🚫', 'Suppression list', S.health ? num(S.health.list.suppressed) : '…', '#/deliverability/suppressed')}</div>`;
    };
    const insight = () => {
      const k = S.home.kpis, bt = S.home.best_time; let t = null;
      if (k.sent >= 50 && k.bounce_rate > 0.02) t = ['🧹', 'Your bounce rate is above 2%', 'Verify your list and remove invalid addresses before the next send.', '#/deliverability/list', 'Clean the list'];
      else if (bt) t = ['🕒', `Most opens happen on ${DAYS[bt.weekday]} around ${hr(bt.hour)}`, 'Schedule your next campaign for then to get seen first.', '#/campaign/new', 'Write a campaign'];
      else if (k.subscribers >= 30 && !S.home.automations.active) t = ['⚡', 'Welcome new subscribers automatically', 'A short welcome series is the easiest way to get more from every new signup.', '#/automations', 'Create one'];
      else if (!S.home.forms.count) t = ['📝', 'Add a signup form to the website', 'Pick one of 33 ready-made forms and paste one line of code.', '#/forms', 'Choose a form'];
      else t = ['🧩', 'Start from a template', 'Over 60 ready-made emails for sales, shops, events and more, in your brand colours.', '#/templates', 'Browse templates'];
      return `<div class="card hm-ins"><div class="hint" style="text-transform:uppercase;letter-spacing:.06em;font-size:11px">Suggestion</div><h3 style="margin:2px 0 4px">${t[0]} ${esc(t[1])}</h3><p class="hint" style="margin:0 0 8px">${esc(t[2])}</p><button class="small" data-go="${t[3]}">${t[4]}</button></div>`;
    };
    const clients = () => {
      const live = S.ws.workspaces.filter((w) => !w.archived); if (live.length < 2) return '';
      const rank = { attention: 0, new: 1, idle: 2, good: 3 }, list = [...live].sort((a, b) => (rank[a.health] ?? 3) - (rank[b.health] ?? 3)).slice(0, 5), P_ = { good: '✅', attention: '⚠️', new: '🚀', idle: '💤' };
      return `<div class="card"><div class="row between"><h2 style="margin:0">Your clients</h2><a href="#/clients" class="hint">All ${live.length} →</a></div>${list.map((w) => `<button class="hm-cl" data-sw="${w.id}" ${String(w.id) === String(S.ws.current) ? 'disabled' : ''}><i class="ws-dot" style="background:${esc(w.color)}"></i><span style="flex:1;text-align:left"><b>${esc(w.name)}</b>${String(w.id) === String(S.ws.current) ? ' <small class="hint">(here)</small>' : ''}</span><span class="hint">${w.sent30 ? num(w.sent30) + ' sent' : 'no sends'}</span><span>${P_[w.health] || ''}</span></button>`).join('')}</div>`;
    };

    // ------------------------------------------------------------ draw everything
    const paint = () => {
      P = prefs(); const hide = P.hide, show = (k, f) => (hide[k] ? '' : f());
      const hero = fresh ? `<div class="card hm-hero"><h2 style="margin:0">Welcome to MailPilot 👋</h2><p class="sub">Three steps and you will be sending: connect an account, add your contacts, write your first email. Each step below takes a couple of minutes.</p><div class="row"><button class="primary" data-go="#/settings">1 · Connect a sending account</button><button data-go="#/contacts">2 · Add contacts</button><button data-go="#/campaign/new">3 · Write a campaign</button></div></div>` : '';
      $('#hm-main').innerHTML = hero + (fresh ? '' : `${show('kpis', kpis)}${show('chart', chart)}${show('activity', activity)}`);
      $('#hm-side').innerHTML = `${show('quick', quick)}${show('setup', setup)}${fresh ? '' : show('health', health)}${fresh ? '' : show('insight', insight)}${show('clients', clients)}`;
      paintAtt();
    };
    paint();
    // the slower pieces arrive after the page is already useful
    api('/deliverability/health').then((hh) => { S.health = hh; if (my === nav()) paint(); }).catch(() => {});
    const imap = cache.accounts.find((a) => a.imap_host && a.type !== 'sink');
    if (imap) api(`/inbox/counts?account_id=${imap.id}&inbox_only=1`).then((c) => { S.unread = c[0]?.unseen ?? 0; if (my === nav()) paint(); }).catch(() => {});

    main.onclick = guard(async (e) => {
      const t = e.target;
      const sn = t.closest('[data-sn]'); if (sn) { const keep = Object.fromEntries(Object.entries(prefs().snooze).filter(([, d]) => d === today())); keep[sn.dataset.sn] = today(); setPrefs({ snooze: keep }); P = prefs(); return paintAtt(); }
      const g = t.closest('[data-go]'); if (g) { const to = g.dataset.go; if (to) go(to); return; }
      const sw = t.closest('[data-sw]'); if (sw) { const to = sw.dataset.goto; if (to) { try { sessionStorage.setItem('mp_goto', to); } catch { /* it still switches */ } } return switchClient(sw.dataset.sw); }
      const a = t.closest('[data-act]'); if (a) { const k = a.dataset.act; if (k === 'quick') composeModal(); else if (k === 'import') importModal(); else if (k === 'search') openPalette(); }
    });
    $('#hm-new').onclick = () => go('#/campaign/new');
    $('#hm-days').onchange = guard(async (e) => { setPrefs({ days: +e.target.value }); P = prefs(); S.home = await api('/home?days=' + P.days); paint(); });
    $('#hm-cust').onclick = () => {
      const m = modal(`<h2>Customise Home</h2><p class="hint" style="margin-top:-6px">Choose what Home shows on this device. “Needs your attention” always stays.</p>${SECTIONS.map(([k, l]) => `<label class="mx-opt"><input type="checkbox" data-s="${k}" ${P.hide[k] ? '' : 'checked'}> ${l}</label>`).join('')}<div class="row" style="margin-top:12px"><button class="primary" id="hc-save">Save</button><button id="hc-x">Cancel</button><button class="ghost small" id="hc-reset">Show everything</button></div>`);
      $('#hc-x', m.el).onclick = m.close;
      $('#hc-reset', m.el).onclick = () => { setPrefs({ hide: {} }); m.close(); paint(); };
      $('#hc-save', m.el).onclick = () => { setPrefs({ hide: Object.fromEntries($$('[data-s]', m.el).filter((c) => !c.checked).map((c) => [c.dataset.s, true])) }); m.close(); paint(); };
    };
    void dt;
  };
}
