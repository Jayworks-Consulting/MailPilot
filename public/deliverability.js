// Deliverability: a health score with what to fix first, email-setup checks with the exact records to add, a 30-day reputation trend,
// list health, sending limits and warm-up, a content checker, blocklists, the suppression list and your own safety limits.

import { icon } from './icons.js';
import { skeleton } from './ui.js';

export function initDeliverability(h) {
  const { $, $$, esc, toast, guard, api, modal, main, store, views, nav, cache, dt, route, ws, debounce, go } = h;
  const GROUPS = [['Health', [['overview', 'Overview'], ['reputation', 'Reputation'], ['providers', 'Inbox providers'], ['blocklists', 'Blocklists']]],
    ['Setup', [['auth', 'Authentication'], ['rules', 'Gmail & Yahoo rules'], ['sending', 'Sending & warm-up']]],
    ['Lists & content', [['list', 'List health'], ['suppressed', 'Suppression list'], ['content', 'Content check']]],
    ['', [['settings', 'Safety settings']]]];
  const TABS = GROUPS.flatMap((g) => g[1]);
  const COLOR = { excellent: 'var(--ok)', good: 'var(--ok)', work: 'var(--warn)', risk: 'var(--err)', none: 'var(--faint)' };
  // one way to show a result everywhere on this screen: an icon with a colour and a spoken word
  const S = { ok: ['ok', 'check', 'Passed'], warn: ['warn', 'alert', 'Warning'], fail: ['err', 'x', 'Failed'], unknown: ['', 'help', 'Unknown'], info: ['info', 'info', 'Note'] };
  const mk = (k) => { const [c, i, l] = S[k] || S.unknown; return `<span class="dv-s ${c}">${icon(i, 14, l)}</span>`; };
  const pct = (x, d = 1) => (x === null || x === undefined ? '—' : (x * 100).toFixed(d).replace(/\.0+$/, '') + '%');
  const num = (n) => Number(n || 0).toLocaleString();
  const ago = (t) => { if (!t) return 'never'; const d = Math.floor((Date.now() - t) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago'; };
  const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { toast('Select the text and press Ctrl+C.', true); } };
  const sev = { high: ['Fix now', 'failed'], med: ['Soon', 'warn'], low: ['Nice to have', ''] };

  views.deliverability = async (tab0) => {
    const my = nav();
    let H = await api('/deliverability/health'); if (my !== nav()) return;
    let tab = TABS.some((t) => t[0] === tab0) ? tab0 : store.get('delivTab', 'overview'); if (!TABS.some((t) => t[0] === tab)) tab = 'overview';
    const high = () => H.todo.filter((x) => x.severity === 'high').length;
    main.innerHTML = `<div class="page-head"><div><h1>Deliverability</h1><p class="sub">Keep your emails out of spam: one health score, what to fix first, and the tools to fix it.</p></div><button id="dv-refresh" title="Recalculate">${icon('refresh')} Refresh</button></div>
      <div class="dv-layout"><nav class="dv-nav" id="dv-tabs" role="tablist" aria-label="Deliverability sections">${GROUPS.map(([g, list]) => `${g ? `<div class="dv-g" role="presentation">${g}</div>` : '<hr>'}${list.map(([k, l]) => `<button role="tab" class="tab ${k === tab ? 'on' : ''}" aria-selected="${k === tab}" data-t="${k}">${l}${k === 'overview' && high() ? ` <span class="dv-n" aria-label="${high()} to fix now">${high()}</span>` : ''}</button>`).join('')}`).join('')}</nav><div id="dv-pane"></div></div>`;
    const pane = $('#dv-pane');
    const show = (t) => { tab = t; store.set('delivTab', t); history.replaceState(null, '', '#/deliverability' + (t === 'overview' ? '' : '/' + t)); $$('#dv-tabs .tab').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); if (b.dataset.t === t) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); P[t](); };
    const reload = async () => { H = await api('/deliverability/health'); show(tab); };
    const act = (a) => { if (!a) return; if (a.tab) show(a.tab); else if (a.route) go(a.route); };
    $('#dv-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };
    $('#dv-refresh').onclick = guard(async () => { await reload(); toast('Updated'); });
    pane.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) { try { act(JSON.parse(b.dataset.act)); } catch { /* ignore */ } } });

    const ring = (score, grade) => { const r = 54, c = 2 * Math.PI * r, v = score === null ? 0 : score; return `<svg viewBox="0 0 130 130" class="dv-ring" role="img" aria-label="Health score ${score ?? 'not available'}"><circle cx="65" cy="65" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/><circle cx="65" cy="65" r="${r}" fill="none" style="stroke:${COLOR[grade]}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(v / 100) * c} ${c}" transform="rotate(-90 65 65)"/><text x="65" y="64" text-anchor="middle" font-size="34" font-weight="700" fill="currentColor">${score ?? '—'}</text><text x="65" y="84" text-anchor="middle" font-size="11" fill="currentColor" opacity=".6">out of 100</text></svg>`; };
    const miniBars = (vals, thr, label, fmt) => { const max = Math.max(thr * 1.6, ...vals.map((v) => v ?? 0), 0.0001), W = 260, Hh = 70, bw = W / vals.length; return `<div class="dv-mini"><div class="row between"><b>${label}</b><span class="hint">limit ${fmt(thr)}</span></div><svg viewBox="0 0 ${W} ${Hh + 14}" role="img" aria-label="${label} per week">${vals.map((v, i) => { const hh = v === null ? 0 : Math.max(v ? 2 : 0, v / max * Hh), bad = v !== null && v > thr; return `<rect x="${i * bw + 3}" y="${Hh - hh}" width="${bw - 6}" height="${hh}" rx="3" style="fill:${bad ? 'var(--err)' : 'var(--brand)'}" opacity="${v === null ? 0.15 : 1}"><title>${v === null ? 'no emails' : fmt(v)}</title></rect>`; }).join('')}<line x1="0" x2="${W}" y1="${Hh - thr / max * Hh}" y2="${Hh - thr / max * Hh}" style="stroke:var(--err)" stroke-dasharray="4 3" opacity=".7"/></svg></div>`; };

    const P = {
      // ------------------------------------------------------------------ overview
      overview() {
        const s = H.score, g = H.grade;
        const tile = (l, v, sub, bad) => `<div class="kpi"><span>${l}</span><b class="${bad ? 'dv-bad' : ''}">${v}</b><small>${sub}</small></div>`;
        pane.innerHTML = `<div class="dv-top"><div class="dv-ringw">${ring(s, g)}</div><div class="dv-sum"><h2>${esc(H.label)}</h2><p class="sub">${s === null ? 'Connect a sending account and send a few emails and your score appears here.' : g === 'excellent' ? 'Your emails are in great shape to reach the inbox. Keep an eye on the trend.' : g === 'good' ? 'Mostly healthy. A few things below will make inbox placement more reliable.' : g === 'work' ? 'Some problems could send your emails to spam. Start with the first items below.' : 'Your emails are at risk of landing in spam or being blocked. Fix the red items first.'}</p>
          <div class="dv-parts">${H.parts.map((p) => `<div class="dv-part"><div class="row between"><span>${esc(p.label)}</span><b>${p.score === null ? '—' : p.score}</b></div><div class="cl-bar"><i style="width:${p.score ?? 0}%;background:${p.score === null ? 'var(--line)' : p.score >= 70 ? COLOR.excellent : p.score >= 50 ? COLOR.work : COLOR.risk}"></i></div><small class="hint">${esc(p.note)}</small></div>`).join('')}</div></div></div>
          <section class="dx-sec"><header><h2>${H.todo.length ? 'Fix these first' : 'Nothing to fix right now'}</h2></header>${H.todo.length ? H.todo.map((t) => `<div class="dv-todo"><span class="badge ${sev[t.severity][1]}">${sev[t.severity][0]}</span><div><b>${esc(t.title)}</b><div class="hint">${esc(t.why)}</div></div><button class="small ${t.severity === 'high' ? 'primary' : ''}" data-act='${esc(JSON.stringify(t.action))}'>${esc(t.action.label)}</button></div>`).join('') : `<p class="hint">Your email setup, list and sending practices all look good. Check back after your next big send.</p>`}</section>
          <section class="dx-sec"><header><h2>Last 30 days</h2></header><div class="kpis">${tile('Emails sent', num(H.month.sent), 'campaigns and automations')}${tile('Bounce rate', pct(H.month.bounceRate), 'keep it under 2%', H.month.bounceRate >= 0.02)}${tile('Complaint rate', pct(H.month.complaintRate, 2), 'keep it under 0.1%', H.month.complaintRate > 0.001)}${tile('Subscribers', num(H.list.subscribed), 'right now')}${tile('Suppression list', num(H.list.suppressed), 'never emailed again')}</div></section>`;
      },
      // ------------------------------------------------------------------ email setup
      auth() {
        const box = (d) => `<div class="card dv-dom" data-domain="${esc(d.domain)}"><div class="row between"><div><h3 style="margin:0">${mk(d.checked ? d.summary : 'unknown')} ${esc(d.domain)}</h3><div class="hint">${d.checked ? `Checked ${esc(ago(d.at))}${d.provider ? ' · mail provider: ' + esc(d.provider) : ''}` : 'Not checked yet'}</div></div><div class="row" style="gap:6px"><input data-dk placeholder="DKIM selector (optional)" value="${esc(store.get('dkim.' + d.domain, ''))}" style="max-width:200px" aria-label="DKIM selector"><button class="primary small" data-check="${esc(d.domain)}">${d.checked ? 'Check again' : 'Check now'}</button></div></div>
          ${d.items.length ? d.items.map((i) => `<div class="dv-item"><b>${mk(i.status)} ${esc(i.title)}</b>${i.detail ? `<div class="hint" style="word-break:break-all">${esc(i.detail)}</div>` : ''}${i.fix ? `<div class="dv-fix"><span>${esc(i.fix)}</span> <button class="small ghost" data-copy="${esc(i.fix)}">Copy</button></div>` : ''}</div>`).join('') : '<p class="hint" style="margin:10px 0 0">Press “Check now” to look up this domain’s SPF, DKIM, DMARC and mail server records.</p>'}</div>`;
        pane.innerHTML = `<p class="hint" style="margin-top:0">These three records prove an email really comes from you. Gmail and Yahoo now reject bulk email without them. You add them where your domain’s DNS is managed (your domain registrar or hosting company); changes can take up to a few hours.</p>
          ${H.domains.length ? H.domains.map(box).join('') : '<div class="card"><p class="hint" style="margin:0">Connect a sending account first (Settings), or check any domain below.</p></div>'}
          <div class="card"><h3 style="margin-top:0">Check another domain</h3><div class="row"><input id="dv-other" aria-label="Another domain to check" placeholder="yourcompany.com" style="max-width:260px"><button id="dv-other-go">Check</button></div><div id="dv-other-res" style="margin-top:10px"></div></div>
          <details class="card"><summary><b>What are SPF, DKIM and DMARC?</b></summary><ul class="hint"><li><b>SPF</b> lists the services allowed to send email for your domain.</li><li><b>DKIM</b> adds a digital signature so nobody can change your email on the way.</li><li><b>DMARC</b> tells inboxes what to do with email that fails those checks, and sends you reports.</li></ul></details>`;
        const run_ = guard(async (domain, selector, btn) => { btn.disabled = true; btn.textContent = 'Checking…'; try { store.set('dkim.' + domain, selector || ''); await api('/deliverability/domain', 'POST', { domain, selector }); await reload(); toast('Checked ' + domain); } finally { btn.disabled = false; } });
        pane.querySelectorAll('[data-check]').forEach((b) => { b.onclick = () => run_(b.dataset.check, b.closest('.dv-dom').querySelector('[data-dk]').value, b); });
        pane.querySelectorAll('[data-copy]').forEach((b) => { b.onclick = () => copy(b.dataset.copy); });
        $('#dv-other-go').onclick = guard(async () => { const d = $('#dv-other').value.trim(); if (!d) return; $('#dv-other-res').textContent = 'Checking…'; const r = await api('/deliverability/domain', 'POST', { domain: d, selector: '' }); $('#dv-other-res').innerHTML = `<b>${mk(r.summary)} ${esc(r.domain)}</b>${r.items.map((i) => `<div class="dv-item"><b>${mk(i.status)} ${esc(i.title)}</b><div class="hint" style="word-break:break-all">${esc(i.detail)}</div>${i.fix ? `<div class="dv-fix"><span>${esc(i.fix)}</span></div>` : ''}</div>`).join('')}`; });
      },
      // ------------------------------------------------------------------ reputation
      reputation() {
        const tr = H.trend, ds = H.settings, wk = (t) => new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
        const has = tr.some((w) => w.sent + w.bounced);
        pane.innerHTML = `<p class="hint" style="margin-top:0">Inbox providers judge you by how many emails bounce, get marked as spam or lead to unsubscribes. Weeks over the limit show in red.</p>
          <div class="dv-minis">${miniBars(tr.map((w) => w.bounceRate), 0.02, 'Bounce rate', (v) => pct(v))}${miniBars(tr.map((w) => w.complaintRate), 0.001, 'Spam complaints', (v) => pct(v, 2))}${miniBars(tr.map((w) => w.unsubRate), 0.01, 'Unsubscribes', (v) => pct(v))}</div>
          ${has ? `<div class="card"><table><tr><th>Week of</th><th>Sent</th><th>Bounced</th><th>Spam complaints</th><th>Unsubscribed</th><th>Opens</th></tr>${[...tr].reverse().map((w) => `<tr><td>${wk(w.from)}</td><td>${num(w.sent)}</td><td style="color:${w.bounceRate > 0.02 ? COLOR.risk : ''}">${num(w.bounced)} <small>${pct(w.bounceRate)}</small></td><td style="color:${w.complaintRate > 0.001 ? COLOR.risk : ''}">${num(w.complaints)} <small>${pct(w.complaintRate, 2)}</small></td><td>${num(w.unsubs)} <small>${pct(w.unsubRate)}</small></td><td>${num(w.opens)}</td></tr>`).join('')}</table></div>` : '<div class="card"><p class="hint" style="margin:0">No emails sent in the last 8 weeks yet. The trend appears after your first send.</p></div>'}
          <div class="card"><h3 style="margin-top:0">What good looks like</h3><ul class="hint"><li><b>Bounces</b> under 1% is healthy; over 2% harms your reputation${ds.auto_pause ? ` (campaigns auto-pause at ${ds.bounce_pause}%)` : ''}.</li><li><b>Spam complaints</b> should stay under 0.1% (1 in 1,000)${ds.auto_pause ? `; campaigns auto-pause at ${ds.complaint_pause}%` : ''}.</li><li><b>Unsubscribes</b> under 0.5% per send is normal; over 1% means the content or frequency is off.</li></ul><p class="hint">MailPilot reads bounce and complaint reports from your inbox every 10 minutes and stops emailing those contacts automatically (needs an incoming server on your account).</p></div>`;
      },
      // ------------------------------------------------------------------ list health
      async list() {
        const v = H.list.verify, t = Math.max(H.list.subscribed, 1), un = H.list.unengaged, ds = H.settings;
        pane.innerHTML = `<div class="card"><h3 style="margin-top:0">Verify your contacts</h3><p class="hint" style="margin-top:-4px">Finds fake domains, typos (gmial.com), throwaway addresses and shared inboxes before they bounce.</p>
          <div class="dv-stack" aria-label="List verification"><i style="width:${v.ok / t * 100}%;background:${COLOR.excellent}" title="Good"></i><i style="width:${v.risky / t * 100}%;background:${COLOR.work}" title="Risky"></i><i style="width:${v.invalid / t * 100}%;background:${COLOR.risk}" title="Invalid"></i><i style="width:${v.unchecked / t * 100}%;background:var(--line)" title="Not checked"></i></div>
          <div class="hint" style="margin:6px 0 10px">${mk('ok')} ${num(v.ok)} good · ${mk('warn')} ${num(v.risky)} risky · ${mk('fail')} ${num(v.invalid)} invalid · ${num(v.unchecked)} not checked yet</div>
          <div class="row"><select id="vf-list" aria-label="Which contacts to check" style="width:auto"><option value="">All subscribed contacts</option>${cache.lists.map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select><button class="primary" id="vf-go">Verify now</button></div><div id="vf-res" style="margin-top:12px"></div></div>
          <div class="card"><h3 style="margin-top:0">People who never engage</h3><p class="hint" style="margin-top:-4px">Sending to contacts who ignore your emails teaches inbox providers that your mail is unwanted. These are contacts emailed at least ${ds.sunset_min_sends} times in the period who never opened or clicked.</p>
          <table><tr><th>Period</th><th>People</th><th>Of your list</th><th></th></tr>${[[90, un.d90], [180, un.d180], [365, un.d365]].map(([d, c]) => `<tr><td>${d} days</td><td><b>${num(c)}</b></td><td>${pct(c / t, 0)}</td><td class="row" style="gap:6px"><a class="btn small" href="/api/deliverability/unengaged?days=${d}&ws=${ws()}">${icon('download', 14)} Download</a><button class="small" data-tag="${d}" ${c ? '' : 'disabled'}>Tag “unengaged”</button></td></tr>`).join('')}</table>
          <p class="hint">Tagging adds the tag <b>unengaged</b> so you can send them a “still interested?” campaign. ${ds.sunset_days ? `<b>Automatic skipping is on</b>: campaigns skip contacts with no opens or clicks in ${ds.sunset_days} days.` : 'You can also have campaigns skip them automatically in <a href="#" data-act=\'{"tab":"settings"}\'>Safety settings</a>.'}</p></div>`;
        const showVerify = (j) => {
          const el = $('#vf-res'); if (!el || j.none) return;
          if (!j.done) { el.innerHTML = `<div class="progress"><i style="width:${(j.progress / j.total) * 100}%"></i></div><div class="hint">Checked ${j.progress} of ${j.total}…</div>`; return; }
          if (j.error) { el.innerHTML = `<div class="badge failed">${esc(j.error)}</div>`; return; }
          el.innerHTML = `<div>${mk('ok')} <b>${j.counts.ok}</b> good · ${mk('warn')} <b>${j.counts.risky}</b> risky · ${mk('fail')} <b>${j.counts.invalid}</b> invalid</div>
            ${j.problems.length ? `<div class="row" style="margin:10px 0"><button class="danger" id="vf-inv">Stop emailing the invalid (${j.counts.invalid})</button><button id="vf-all">Invalid + risky</button></div><table><tr><th>Email</th><th>Result</th><th>Why</th></tr>${j.problems.map((p) => `<tr><td>${esc(p.email)}</td><td><span class="badge ${p.status === 'invalid' ? 'failed' : 'warn'}">${p.status}</span></td><td class="hint">${esc(p.note)}${p.suggestion ? ` — try <b>${esc(p.suggestion)}</b>` : ''}</td></tr>`).join('')}</table>` : '<p>Your list looks clean.</p>'}`;
          const apply = (risky) => guard(async () => { if (!confirm('Stop emailing these contacts and add them to the suppression list?')) return; const r = await api('/verify/apply', 'POST', { includeRisky: risky }); toast(`${r.suppressed} contacts suppressed`); await reload(); });
          $('#vf-inv')?.addEventListener('click', apply(false)); $('#vf-all')?.addEventListener('click', apply(true));
        };
        const poll = guard(async () => { const j = await api('/verify/status'); showVerify(j); if (!j.none && !j.done && $('#vf-res')) setTimeout(poll, 700); });
        $('#vf-go').onclick = guard(async () => { await api('/verify/start', 'POST', { listId: $('#vf-list').value || null }); poll(); });
        api('/verify/status').then((j) => { if (!j.none) { showVerify(j); if (!j.done) poll(); } });
        pane.querySelectorAll('[data-tag]').forEach((b) => { b.onclick = guard(async () => { const r = await api('/deliverability/unengaged/tag', 'POST', { days: +b.dataset.tag }); toast(r.tagged ? `${r.tagged} contacts tagged “unengaged”` : 'They already have the tag'); }); });
      },
      // ------------------------------------------------------------------ sending
      async sending() {
        pane.innerHTML = skeleton(4);
        const o = await api('/deliverability/overview'); if (tab !== 'sending') return;
        pane.innerHTML = `<p class="hint" style="margin-top:0">New accounts must build trust slowly. With warm-up on, MailPilot starts at 20 emails a day and raises the limit about 35% each day.</p>
          <div class="card">${o.accounts.length ? `<table><tr><th>Account</th><th>Speed</th><th>Warm-up</th><th>Today’s limit</th><th>Sent today</th><th></th></tr>${o.accounts.map((a) => { const cap = a.effective_cap; return `<tr><td><b>${esc(a.name)}</b>${a.auth_error ? ' <span class="badge failed">sign-in problem</span>' : ''}</td><td>${a.per_minute || 30}/min</td><td>${a.warmup ? `Day ${a.warmup_day}` : '<span class="hint">off</span>'}</td><td>${cap || 'no daily limit'}</td><td>${a.sent_today}${cap ? ` <div class="cl-bar" style="width:80px"><i style="width:${Math.min(100, a.sent_today / cap * 100)}%"></i></div>` : ''}</td><td>${a.type === 'sink' ? '' : `<button class="small adm" data-warm="${a.id}" data-on="${a.warmup ? 0 : 1}">${a.warmup ? 'Turn off' : 'Turn on warm-up'}</button>`}</td></tr>`; }).join('')}</table>` : '<p class="hint" style="margin:0">No accounts yet. Add one in Settings.</p>'}</div>
          <div class="card"><h3 style="margin-top:0">Bounces and complaints</h3><p class="hint" style="margin-top:-4px">MailPilot reads “undeliverable” and spam-complaint reports from your inbox every 10 minutes and stops emailing those contacts. Needs an incoming (IMAP) server on your account.</p><div class="row"><button id="bn-go">Scan inbox now</button><span class="hint" id="bn-res">${o.bounce_last ? `Last scan ${esc(dt(o.bounce_last.at))}: ${o.bounce_last.results.map((r) => esc(r.account) + ' — ' + (r.error ? 'error: ' + esc(r.error) : `${r.bounces} bounces, ${r.complaints} complaints`)).join('; ') || 'no accounts with IMAP'}` : 'Not scanned yet.'}</span></div></div>`;
        pane.querySelectorAll('[data-warm]').forEach((b) => { b.onclick = guard(async () => { await api('/accounts/' + b.dataset.warm, 'PUT', { warmup: b.dataset.on === '1' }); await cacheRefresh(); toast(b.dataset.on === '1' ? 'Warm-up is on' : 'Warm-up is off'); await reload(); }); });
        $('#bn-go').onclick = guard(async () => { $('#bn-res').textContent = 'Scanning…'; const r = await api('/bounces/scan', 'POST'); $('#bn-res').textContent = r.results.map((x) => `${x.account}: ` + (x.error ? 'error — ' + x.error : `${x.scanned} message(s) checked, ${x.bounces} bounces, ${x.complaints} complaints`)).join(' | '); });
      },
      // ------------------------------------------------------------------ content check
      async content() {
        const camps = (await api('/campaigns')).filter((c) => ['draft', 'scheduled'].includes(c.status)); if (tab !== 'content') return;
        pane.innerHTML = `<p class="hint" style="margin-top:0">See how spam filters may see an email before you send it. Pick a campaign, or paste your own text.</p>
          <div class="card"><div class="row"><select id="ct-c" aria-label="Campaign to check" style="width:auto;max-width:340px"><option value="">Paste my own…</option>${camps.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><button class="primary" id="ct-go">Check it</button></div>
          <div id="ct-own" style="margin-top:10px"><div class="field"><label>Subject</label><input id="ct-s" placeholder="Your subject line"></div><div class="field"><label>Email text or HTML</label><textarea id="ct-b" rows="6" placeholder="Paste the email here"></textarea></div></div><div id="ct-res" style="margin-top:12px"></div></div>`;
        pane.insertAdjacentHTML('beforeend', '<div class="card" style="margin-top:12px"><h3 style="margin-top:0">Test every link</h3><p class="hint" style="margin-top:0">Opens each link in the email to see if it works, and spots shortened links, plain http and links whose words say one website but go to another. Uses the campaign picked above, or the text you pasted.</p><button id="lt-go">Test the links</button><div id="lt-res" style="margin-top:10px"></div></div>');
        $('#lt-go').onclick = guard(async () => {
          const id = $('#ct-c').value, t = $('#ct-b').value, body = id ? { campaign_id: +id } : { mode: /<[a-z][\s\S]*>/i.test(t) ? 'html' : 'text', html: /<[a-z][\s\S]*>/i.test(t) ? t : '', text: /<[a-z][\s\S]*>/i.test(t) ? '' : t };
          $('#lt-res').textContent = 'Testing…'; const k = await api('/deliverability/links', 'POST', body), ST = { ok: mk('ok'), slow: mk('warn'), broken: mk('fail'), local: mk('fail'), skipped: mk('info'), personal: mk('info') };
          $('#lt-res').innerHTML = !k.total ? 'There are no web links in this email.' : `<p><b>${k.verdict === 'ok' ? `${mk('ok')} All good` : k.broken ? `${mk('fail')} ${k.broken} ${k.broken === 1 ? 'link needs' : 'links need'} fixing` : `${mk('warn')} ${k.warnings} ${k.warnings === 1 ? 'link' : 'links'} to look at`}</b> · ${k.checked} of ${k.total} tested${k.truncated ? ' (the first ' + k.checked + ')' : ''}</p>` + k.links.map((l) => `<div class="dv-item">${ST[l.status] || mk('unknown')} <code style="word-break:break-all">${esc(l.url)}</code>${l.label ? ` <span class="hint">“${esc(l.label)}”</span>` : ''}${l.code ? ` <span class="hint">(${l.code}${l.ms ? ', ' + l.ms + ' ms' : ''})</span>` : ''}${l.finalUrl ? `<div class="hint">goes on to ${esc(l.finalUrl)}</div>` : ''}${l.notes.map((n) => `<div class="hint">${esc(n)}</div>`).join('')}</div>`).join('');
        });
        $('#ct-c').onchange = (e) => { $('#ct-own').hidden = !!e.target.value; };
        $('#ct-go').onclick = guard(async () => {
          let body; const id = $('#ct-c').value;
          if (id) { const c = await api('/campaigns/' + id); body = { mode: c.mode, subject: c.subject, preheader: c.preheader, html: c.html, text: c.text, account_id: c.account_id }; }
          else { const t = $('#ct-b').value; if (!t.trim()) return toast('Paste the email first.', true); body = { mode: /<[a-z][\s\S]*>/i.test(t) ? 'html' : 'text', subject: $('#ct-s').value, html: /<[a-z][\s\S]*>/i.test(t) ? t : '', text: /<[a-z][\s\S]*>/i.test(t) ? '' : t }; }
          $('#ct-res').textContent = 'Checking…'; const r = await api('/preview', 'POST', body); const sp = r.spam;
          $('#ct-res').innerHTML = `<h3 style="margin:0">${mk(sp.label === 'good' ? 'ok' : sp.label === 'review' ? 'warn' : 'fail')} ${sp.label === 'good' ? 'Low' : sp.label === 'review' ? 'Medium' : 'High'} spam risk <span class="hint">(${sp.score} points, under 2.5 is good)</span></h3>
            ${sp.rules.length ? sp.rules.map((x) => `<div class="dv-item"><b>+${x.points} ${esc(x.why)}</b><div class="hint">${esc(x.fix)}</div></div>`).join('') : '<p>Nothing suspicious found.</p>'}
            ${(r.warnings || []).length ? `<h4>Also worth fixing</h4>${r.warnings.map((w) => `<div class="dv-item">${mk(w.level === 'error' ? 'fail' : 'warn')} ${esc(w.message || w.text || String(w))}</div>`).join('')}` : ''}
            ${id ? '<div class="row" style="margin-top:12px"><button id="ct-links">Check the links in this email</button></div><div id="ct-lk" style="margin-top:8px"></div>' : ''}<p class="hint">An estimate of how spam filters may see this email, not a guarantee.</p>`;
          $('#ct-links')?.addEventListener('click', guard(async () => { $('#ct-lk').textContent = 'Checking…'; const k = await api(`/campaigns/${id}/check-links`, 'POST'); $('#ct-lk').innerHTML = k.results.length ? k.results.map(blRow).join('') : '<p class="hint">This email has no outside links to check.</p>'; }));
        });
      },
      // ------------------------------------------------------------------ inbox providers
      async providers() {
        pane.innerHTML = skeleton(4);
        const days = +store.get('delivProvDays', 30) || 30, r = await api('/deliverability/providers?days=' + days); if (tab !== 'providers') return;
        const o = r.overall;
        pane.innerHTML = `<div class="row between"><p class="hint" style="margin:0">How your email does at each big inbox provider. A problem that hits only one of them hides in the overall numbers.</p><select id="pv-days" aria-label="Time period" style="width:auto">${[7, 30, 90, 180].map((d) => `<option value="${d}" ${d === r.days ? 'selected' : ''}>Last ${d} days</option>`).join('')}</select></div>
          ${r.hints.length ? r.hints.map((x) => `<div class="card" style="border-color:${x.level === 'high' ? COLOR.risk : COLOR.work};margin-top:10px">${mk(x.level === 'high' ? 'fail' : 'warn')} ${esc(x.text)}</div>`).join('') : r.providers.length ? `<div class="card" style="margin-top:10px">${mk('ok')} No provider stands out as a problem.</div>` : ''}
          ${r.providers.length ? `<div class="card" style="margin-top:10px;overflow-x:auto"><table style="width:100%"><tr class="hint"><td>Provider</td><td style="text-align:right">Emails</td><td style="text-align:right">Bounced</td><td style="text-align:right">Opened</td><td style="text-align:right">Clicked</td><td style="text-align:right">Spam reports</td><td style="text-align:right">Unsubscribed</td></tr>
            ${r.providers.map((g) => `<tr><td><b>${esc(g.name)}</b>${g.enough ? '' : ' <span class="hint">(too few to judge)</span>'}</td><td style="text-align:right">${num(g.attempted)}</td><td style="text-align:right;color:${g.bounceRate >= 0.02 ? COLOR.risk : 'inherit'}">${pct(g.bounceRate)}</td><td style="text-align:right">${pct(g.openRate, 0)}</td><td style="text-align:right">${pct(g.clickRate)}</td><td style="text-align:right;color:${g.complaintRate > 0.001 ? COLOR.risk : 'inherit'}">${pct(g.complaintRate, 2)}</td><td style="text-align:right">${pct(g.unsubRate)}</td></tr>`).join('')}
            <tr><td><b>All together</b></td><td style="text-align:right">${num(o.attempted)}</td><td style="text-align:right">${pct(o.bounceRate)}</td><td style="text-align:right">${pct(o.openRate, 0)}</td><td></td><td style="text-align:right">${pct(o.complaintRate, 2)}</td><td></td></tr></table></div>` : '<div class="card" style="margin-top:10px">Nothing has been sent in this period yet. Once you send campaigns, the results by provider show up here.</div>'}
          <p class="hint">Open numbers are estimates: Apple Mail and some others load images in advance, which makes opens look higher for those readers.</p>`;
        $('#pv-days').onchange = (e) => { store.set('delivProvDays', +e.target.value); P.providers(); };
      },
      // ------------------------------------------------------------------ the rules Gmail and Yahoo apply
      async rules() {
        pane.innerHTML = skeleton(4);
        const [r, w] = await Promise.all([api('/deliverability/rules'), api('/deliverability/watch')]); if (tab !== 'rules') return;
        const wlog = (x) => `<div class="dv-item">${mk('warn')} <b>${esc(x.domain)}</b>: ${esc(x.title)} went from ${esc(x.from)} to ${esc(x.to)} <span class="hint">· ${esc(ago(x.at))}</span></div>`;
        pane.innerHTML = `<p class="hint" style="margin-top:0">Gmail and Yahoo block bulk email from senders that break these rules. <b>${r.passed} of ${r.total}</b> are in place.</p>
          ${r.rules.map((x) => `<div class="card" style="margin-top:8px"><div class="row between"><b>${mk(x.status)} ${esc(x.title)}</b></div><div class="hint">${esc(x.why)}</div><div style="margin-top:4px">${esc(x.detail)}</div>${x.status !== 'ok' && x.fix ? `<div class="dv-fix"><span>${esc(x.fix)}</span></div>` : ''}</div>`).join('')}
          <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Daily watch on your email setup</h3><p class="hint" style="margin-top:0">Every day MailPilot checks your sending domains again. If a record disappears or a policy gets worse, you are emailed (to your alert address) before subscribers notice.</p>
            <label class="mx-opt"><input type="checkbox" id="wt-on" ${w.on ? 'checked' : ''}> <span>Check my domains every day</span></label>
            <div class="row" style="margin-top:8px"><button id="wt-run">Check now</button><span class="hint">${w.last ? 'Last checked ' + esc(ago(w.last)) : 'Not checked yet'}</span></div><div id="wt-res" style="margin-top:8px">${w.log.length ? '<h4 style="margin:8px 0 4px">Recent changes</h4>' + w.log.map(wlog).join('') : ''}</div></div>`;
        $('#wt-on').onchange = guard(async (e) => { await api('/deliverability/watch', 'PUT', { on: e.target.checked }); toast(e.target.checked ? 'Daily watch is on' : 'Daily watch is off'); });
        $('#wt-run').onclick = guard(async () => { $('#wt-res').textContent = 'Checking…'; const x = await api('/deliverability/watch/run', 'POST'); $('#wt-res').innerHTML = x.changes.length ? x.changes.map(wlog).join('') : `${mk('ok')} Nothing got worse${x.checked ? ' across ' + x.checked + (x.checked === 1 ? ' domain' : ' domains') : ''}.`; });
      },
      // ------------------------------------------------------------------ blocklists
      blocklists() {
        const b = H.blocklist;
        pane.innerHTML = `<p class="hint" style="margin-top:0">Checks your sending domains and mail servers against public spam blocklists (Spamhaus, SpamCop, SURBL…). Being listed is a major cause of junk-folder delivery.</p>
          ${b ? `<div class="card" style="border-color:${b.listed.length ? COLOR.risk : COLOR.excellent}"><b>${b.listed.length ? `${mk('fail')} Listed: ` + esc(b.listed.join(', ')) : `${mk('ok')} All clear`}</b> <span class="hint">· last checked ${esc(ago(b.at))}</span></div>` : ''}
          <div class="card"><div class="row"><button class="primary" id="bl-go">Check my accounts</button><input id="bl-in" aria-label="Address, domain or IP to check" placeholder="…or a domain / IP address" style="max-width:260px"><button id="bl-one">Check</button></div><div id="bl-res" style="margin-top:12px"></div></div>`;
        const showBl = (rs) => { $('#bl-res').innerHTML = rs.map(blRow).join('') + '<p class="hint">“unavailable” means that list refuses lookups from your DNS resolver (Spamhaus and URIBL do this for many ISP and public DNS servers). It does not mean you are listed.</p>'; };
        $('#bl-go').onclick = guard(async () => { $('#bl-res').textContent = 'Checking…'; showBl((await api('/deliverability/blocklist', 'POST', {})).results); H = await api('/deliverability/health'); });
        $('#bl-one').onclick = guard(async () => { const v = $('#bl-in').value.trim(); if (!v) return; $('#bl-res').textContent = 'Checking…'; showBl((await api('/deliverability/blocklist', 'POST', { targets: [{ value: v, kind: /^[\d.]+$/.test(v) ? 'ip' : 'domain' }] })).results); });
      },
      // ------------------------------------------------------------------ suppression list
      suppressed() {
        pane.innerHTML = `<div class="card"><div class="row between"><h3 style="margin:0">Suppression list <span class="badge">${num(H.list.suppressed)}</span></h3><a class="btn" href="/api/suppressions/export?ws=${ws()}">${icon('download', 14)} Export</a></div>
          <p class="hint">Addresses that must never be emailed again: unsubscribes, bounces, complaints and invalid addresses are added automatically. Imports and campaigns always skip them.</p>
          <div class="row"><textarea id="sp-in" aria-label="Addresses to suppress" rows="2" placeholder="Add addresses to suppress (one per line or comma-separated)" style="flex:1;min-width:240px"></textarea><button id="sp-add">Add</button></div>
          <div class="row" style="margin:12px 0"><input id="sp-q" aria-label="Search the suppression list" placeholder="Search…" style="max-width:260px"></div><div id="sp-list"></div></div>`;
        const drawSup = guard(async () => {
          const r = await api('/suppressions?q=' + encodeURIComponent($('#sp-q').value)); if (!$('#sp-list')) return;
          $('#sp-list').innerHTML = r.rows.length ? `<table><tr><th>Email</th><th>Reason</th><th>Added</th><th></th></tr>${r.rows.map((s) => `<tr><td>${esc(s.email)}</td><td><span class="badge">${esc(s.reason)}</span></td><td>${esc(dt(s.created_at))}</td><td><button class="small ghost danger" data-r="${s.id}">Remove</button></td></tr>`).join('')}</table>${r.total > r.rows.length ? `<p class="hint">Showing latest ${r.rows.length} of ${r.total}. Use search or export.</p>` : ''}` : '<p class="hint">Nothing here yet.</p>';
          $$('[data-r]', pane).forEach((b) => { b.onclick = guard(async () => { if (confirm('Remove from the suppression list? Only do this if the person has asked to hear from you again.')) { await api('/suppressions/' + b.dataset.r, 'DELETE'); drawSup(); } }); });
        });
        $('#sp-q').oninput = debounce(drawSup, 250);
        $('#sp-add').onclick = guard(async () => { const r = await api('/suppressions', 'POST', { emails: $('#sp-in').value }); toast(`${r.added} added`); $('#sp-in').value = ''; drawSup(); });
        drawSup();
      },
      // ------------------------------------------------------------------ safety settings
      settings() {
        const s = H.settings, un = H.list.unengaged;
        pane.innerHTML = `<div class="card"><h3 style="margin-top:0">Automatic safety stop</h3><label class="mx-opt"><input type="checkbox" id="ss-on" ${s.auto_pause ? 'checked' : ''}> <b>Pause automatically</b> when sending starts hurting your reputation: a single campaign that goes over, or <b>all of this client's sending</b> if the last week's bounces or spam complaints (campaigns and automations together, at least 100 emails) go over. Emails stay queued, and only the admin can resume.</label>
          <div class="two" style="margin-top:8px"><div class="field"><label>…if more than this many emails bounce</label><div class="row" style="gap:6px"><input type="number" id="ss-b" min="0.5" max="20" step="0.5" value="${s.bounce_pause}" style="width:90px"><span>%</span><span class="hint">Recommended: 2</span></div></div>
          <div class="field"><label>…or this many get marked as spam</label><div class="row" style="gap:6px"><input type="number" id="ss-c" min="0.02" max="2" step="0.02" value="${s.complaint_pause}" style="width:90px"><span>%</span><span class="hint">Recommended: 0.1</span></div></div></div>
          <p class="hint">It only judges a campaign after at least 50 emails (bounces) or 3 complaints, so one early bounce does not stop it. You can resume a paused campaign yourself.</p></div>
        <div class="card"><h3 style="margin-top:0">Suppress unengaged contacts (sunset policy)</h3><p class="hint" style="margin-top:-4px">When on, campaigns skip contacts who were emailed several times in the period and never opened or clicked. They stay on your list and you can still reach them with automations, or by turning this off.</p>
          <div class="two"><div class="field"><label>Skip contacts with no opens or clicks in</label><select id="ss-d">${[[0, 'Off (email everyone)'], [90, '90 days'], [180, '180 days (recommended)'], [365, '1 year']].map(([v, l]) => `<option value="${v}" ${s.sunset_days === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          <div class="field"><label>…after being emailed at least</label><div class="row" style="gap:6px"><input type="number" id="ss-m" min="2" max="10" value="${s.sunset_min_sends}" style="width:80px"><span>times</span></div></div></div>
          <p class="hint" id="ss-prev">${[[90, un.d90], [180, un.d180], [365, un.d365]].map(([d, c]) => `${d} days: <b>${num(c)}</b> contacts`).join(' · ')} would be skipped today.</p></div>
        <div class="card"><h3 style="margin-top:0">Soft bounces (“try again later”)</h3><p class="hint" style="margin-top:-4px">A soft bounce is a temporary problem: a full inbox, a busy server. One means nothing, so the person stays on your list. But an address that keeps failing is dead in practice, and emailing it hurts your reputation. After enough soft bounces with <b>no open or click in between</b>, MailPilot treats the address as bounced and stops emailing it.</p>
          <div class="two"><div class="field"><label>Stop emailing after</label><div class="row" style="gap:6px"><select id="ss-sl">${[[0, 'Never stop (only count)'], ...[2, 3, 4, 5, 6, 8, 10].map((n) => [n, n + ' soft bounces'])].map(([v, l]) => `<option value="${v}" ${s.soft_limit === v ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="hint">Recommended: 3</span></div></div>
          <div class="field"><label>…within</label><select id="ss-sd">${[7, 14, 30, 60, 90].map((d) => `<option value="${d}" ${s.soft_days === d ? 'selected' : ''}>${d} days</option>`).join('')}</select></div></div>
          <div id="ss-soft" class="hint">Loading…</div></div>
        <div class="row"><button class="primary" id="ss-save">Save</button><span class="hint">These apply to this client only. Alert emails are set in <a href="#/settings">Settings</a>.</span></div>`;
        api('/security').then((sec) => { const b = $('#ss-save'); if (b && sec.role === 'operator') { b.disabled = true; b.title = 'Only the admin can change these'; } });
        $('#ss-save').onclick = guard(async () => { H.settings = await api('/deliverability/settings', 'PUT', { auto_pause: $('#ss-on').checked, bounce_pause: +$('#ss-b').value, complaint_pause: +$('#ss-c').value, sunset_days: +$('#ss-d').value, sunset_min_sends: +$('#ss-m').value, soft_limit: +$('#ss-sl').value, soft_days: +$('#ss-sd').value }); toast('Saved'); await reload(); });
        api('/deliverability/soft').then((d) => { const b = $('#ss-soft'); if (!b) return; b.innerHTML = (d.stopped ? `<b>${num(d.stopped)}</b> address${d.stopped === 1 ? ' was' : 'es were'} stopped because of repeated soft bounces. ` : '') + (d.people.length ? `<b>Having trouble lately:</b><table style="margin-top:6px"><tr><th>Address</th><th>Soft bounces</th><th>Last</th><th></th></tr>${d.people.slice(0, 15).map((p) => `<tr><td>${esc(p.email)}</td><td>${p.n}</td><td>${dt(p.last)}</td><td>${p.status === 'subscribed' ? (p.left ? `${p.left} more stops it` : 'still emailed') : `<span class="badge failed">${esc(p.status)}</span>`}</td></tr>`).join('')}</table>` : 'Nobody has had a soft bounce in this period.'); }).catch(() => {});
      },
    };
    const blRow = (t) => `<div class="dv-item"><b>${mk(t.results.some((x) => x.status === 'listed') ? 'fail' : 'ok')} ${esc(t.value)}</b> <span class="hint">${esc(t.kind)}${t.ip ? ' · ' + esc(t.ip) : ''}</span>${t.error ? `<div class="hint">${esc(t.error)}</div>` : ''}<div class="chips" style="margin-top:4px">${t.results.map((x) => `<span class="badge ${x.status === 'listed' ? 'failed' : x.status === 'clean' ? 'ok' : 'warn'}" title="${esc(x.detail || '')}">${esc(x.list)}: ${x.status}</span>`).join('')}</div>${t.note ? `<div class="hint">${esc(t.note)}</div>` : ''}</div>`;
    const cacheRefresh = async () => { try { cache.accounts = await api('/accounts'); } catch { /* the page still works */ } };
    void route;
    show(tab);
  };
}
