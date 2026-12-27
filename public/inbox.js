// The inbox: folders, a message list with previews, a reading pane, conversations, the person behind each message,
// keyboard shortcuts, search words, bulk actions, snooze, quick and full replies with signatures, undo-send, and settings.
import { createMenu, createAsk } from './ui.js';
import { createWriter, compose } from './writer.js';
import { senderFields } from './sender.js';
import { icon } from './icons.js';
import { contactTools, personAvatar } from './contacts.js';

export function initInbox(h) {
  const { $, $$, esc, toast, guard, api, modal, main, every, nav, store, cache, views, ws, loadRefs, readFile, fileKb, debounce } = h;
  const menu = createMenu(), ask = createAsk({ modal, esc, $ });

  // ------------------------------------------------------------ preferences (this browser)
  const DEF = { layout: 'right', density: 'comfortable', previews: true, group: true, markRead: 'now', images: 'ask', trusted: [], replyDefault: 'reply', refresh: 5, notify: false, badge: true, shortcuts: true, undo: 5 };
  const ui = () => ({ ...DEF, ...store.get('inboxUi', {}) });
  const setUi = (p) => store.set('inboxUi', { ...ui(), ...p });

  // ------------------------------------------------------------ small helpers
  const ICON = { '\\Inbox': 'inbox', '\\Sent': 'send', '\\Drafts': 'edit', '\\Archive': 'archive', '\\Trash': 'trash', '\\Junk': 'alert' };
  const fIcon = (f) => icon(ICON[f.special] || 'tag', 15);
  const avatar = (name, email) => personAvatar(esc, name, email);
  const sameDay = (a, b) => a.toDateString() === b.toDateString();
  const when = (v) => { if (!v) return ''; const d = new Date(v), n = new Date(); if (sameDay(d, n)) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); if (d.getFullYear() === n.getFullYear()) return d.toLocaleDateString([], { month: 'short', day: 'numeric' }); return d.toLocaleDateString([], { year: '2-digit', month: 'short', day: 'numeric' }); };
  const longWhen = (v) => (v ? new Date(v).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const dayLabel = (v) => { const d = new Date(v), n = new Date(); if (sameDay(d, n)) return 'Today'; const y = new Date(n); y.setDate(n.getDate() - 1); if (sameDay(d, y)) return 'Yesterday'; const diff = (n - d) / 86400000; if (diff < 7) return 'This week'; if (diff < 14) return 'Last week'; return d.toLocaleDateString([], { month: 'long', year: 'numeric' }); };
  const stripRe = (x) => String(x || '').replace(/^\s*((re|fwd?|aw|sv)\s*:\s*)+/i, '');
  const addr = (a) => (a.name ? `${a.name} <${a.address}>` : a.address);
  const linkify = (t) => esc(t).replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)"'])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');

  // ------------------------------------------------------------ the unread number in the menu and the tab title (checked in the background)
  let lastBadge = 0, lastCheck = 0, knownUnread = null;
  const setBadge = (n) => {
    lastBadge = n; const a = $('#nav a[data-id="inbox"]'); if (!a) return;
    let b = a.querySelector('.nav-badge'); if (!b) { b = document.createElement('span'); b.className = 'nav-badge'; a.append(b); }
    const show = ui().badge && n > 0; b.hidden = !show; b.textContent = n > 99 ? '99+' : n;
    document.title = (show ? `(${n}) ` : '') + document.title.replace(/^\(\d+\+?\)\s*/, '');
  };
  async function checkMail(accId, quiet) {
    try {
      const c = await api(`/inbox/counts?account_id=${accId}&inbox_only=1`), n = c[0]?.unseen ?? 0;
      lastCheck = Date.now(); setBadge(n);
      if (knownUnread !== null && n > knownUnread) {
        const fresh = n - knownUnread;
        if (ui().notify && 'Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(`${fresh} new message${fresh > 1 ? 's' : ''}`, { body: 'In your MailPilot inbox' });
        if (!quiet) toast(`${fresh} new message${fresh > 1 ? 's' : ''}`);
      }
      knownUnread = n; return n;
    } catch { return null; }
  }
  setInterval(() => { // keeps the number in the menu fresh on every page, as often as you chose
    const mins = ui().refresh, acc = cache.accounts?.find((a) => a.imap_host && a.type !== 'sink');
    if (!mins || !acc || !ui().badge || document.hidden || /^#\/inbox/.test(location.hash) || Date.now() - lastCheck < mins * 60000) return;
    checkMail(acc.id, true);
  }, 30000);

  let resume = null;                      // the message to come back to after editing a contact redraws the screen

  // ------------------------------------------------------------ the screen
  views.inbox = async () => {
    const my = nav();
    const imapAccs = cache.accounts.filter((a) => a.imap_host && a.type !== 'sink'), sinks = cache.accounts.filter((a) => a.type === 'sink');
    if (!imapAccs.length && !sinks.length) {
      main.innerHTML = `<div class="page-head"><h1>Inbox</h1></div><div class="card empty">${icon('inbox', 32)}<h2>Read your mail here</h2><p>Add an incoming (IMAP) server to one of your accounts and MailPilot becomes your inbox: read, reply, search and tidy up without leaving. Your sending accounts already know your email address, so it takes a minute.</p><a class="btn primary" href="#/settings">Open Settings</a></div>`;
      return;
    }
    const S = { acc: store.get('inboxAcc', imapAccs[0] ? 'a' + imapAccs[0].id : 'sink'), folder: 'INBOX', filter: '', q: '', page: 1, items: [], has_more: false, total: 0, sel: new Set(), cur: null, folders: [], counts: {}, msg: null, aprefs: {}, loading: false, approximate: false, notes: [], timer: 0 };
    const wide = () => $('#mx')?.clientWidth >= 1060;        // room for the person panel beside the message
    if (resume && resume.acc === S.acc && Date.now() - resume.at < 600000) S.folder = resume.folder;
    if (S.acc !== 'sink' && !imapAccs.some((a) => 'a' + a.id === S.acc)) S.acc = imapAccs[0] ? 'a' + imapAccs[0].id : 'sink';
    const aid = () => S.acc.slice(1), accOf = () => cache.accounts.find((a) => 'a' + a.id === S.acc);
    const U = () => ui();

    const tool = (id, ic, label, cls = 'ghost') => `<button type="button" class="small icon ${cls}" id="${id}" aria-label="${label}" data-tip="${label}">${icon(ic, 15)}</button>`;
    main.innerHTML = `<div class="mx" id="mx">
      <div class="mx-top">
        <h1>Inbox</h1>
        <select id="mx-acc" aria-label="Mailbox">${imapAccs.map((a) => `<option value="a${a.id}">${esc(a.name)}</option>`).join('')}${sinks.length ? '<option value="sink">Test outbox (practice)</option>' : ''}</select>
        <div class="mx-search">${icon('search', 15)}<input id="mx-q" type="search" placeholder="Search mail, e.g. from:anna is:unread" aria-label="Search mail" autocomplete="off"><button type="button" class="ghost small icon" id="mx-help" title="Search words" aria-label="Search tips">${icon('help', 15)}</button></div>
        <span class="grow"></span><span class="hint" id="mx-status" role="status"></span>
        ${tool('mx-refresh', 'refresh', 'Check for new mail')}${tool('mx-set', 'settings', 'Inbox settings')}<button type="button" class="primary" id="mx-new">${icon('edit', 15)} Write</button></div>
      <div class="mx-body" id="mx-body"><nav class="mx-side" id="mx-side" aria-label="Folders"></nav>
        <section class="mx-listcol" aria-label="Messages">
          <div class="mx-filter" id="mx-filter" role="group" aria-label="Show"><button type="button" data-f="">All</button><button type="button" data-f="unread">Unread</button><button type="button" data-f="starred">Starred</button><button type="button" data-f="attachments">Files</button></div>
          <div class="mx-list" id="mx-list"></div></section>
        <section class="mx-read" id="mx-read" aria-label="Message"></section>
        <aside class="mx-ctx" id="mx-ctx" aria-label="About this person"></aside></div></div>`;
    const root = $('#mx'), L = $('#mx-list'), R = $('#mx-read'), SIDE = $('#mx-side');
    $('#mx-acc').value = S.acc; if ($('#mx-acc').value !== S.acc) { $('#mx-acc').value = $('#mx-acc').options[0]?.value || ''; S.acc = $('#mx-acc').value; }
    const applyLayout = () => { const u = U(); root.dataset.layout = u.layout; root.dataset.density = u.density; root.classList.toggle('has-msg', !!S.cur); root.classList.toggle('ctx-off', u.context === false); };
    applyLayout();
    const empty = (ic, sub) => `<div class="mx-empty">${icon(ic, 28)}<p>${sub}</p></div>`;
    const noMessage = () => empty('mail', 'Choose a message to read it<br><span class="hint">J and K move between messages, R replies.</span>');
    const skel = (n) => `<div class="mx-skel" aria-busy="true" aria-label="Loading">${'<div><span class="skeleton"></span><span class="skeleton"></span></div>'.repeat(n)}</div>`;
    const CTX = $('#mx-ctx');
    R.innerHTML = noMessage(); L.innerHTML = skel(7);

    // ----- folders
    const folderName = (f) => (f.special === '\\Inbox' ? 'Inbox' : f.special === '\\Junk' ? 'Spam' : f.name);
    function paintSide() {
      if (S.acc === 'sink') { SIDE.innerHTML = `<div class="mx-f on">${icon('send', 15)}<span class="mx-fn">Test outbox</span></div>` + '<p class="hint mx-note">Practice emails that were “sent” to a test sink appear here. Nothing really left your computer.</p>'; return; }
      const row = (f) => { const n = S.counts[f.path]?.unseen || 0; return `<button class="mx-f ${S.folder === f.path ? 'on' : ''}" data-folder="${esc(f.path)}" title="${esc(f.path)}" ${S.folder === f.path ? 'aria-current="true"' : ''}>${fIcon(f)}<span class="mx-fn">${esc(folderName(f))}</span>${n ? `<b class="mx-n">${n}</b>` : ''}</button>`; };
      const std = S.folders.filter((f) => f.special), own = S.folders.filter((f) => !f.special && f.path.toUpperCase() !== 'INBOX');
      SIDE.innerHTML = `${std.map(row).join('')}${own.length ? `<div class="mx-fh">Folders</div>${own.map(row).join('')}` : ''}<div class="mx-fh">Later</div><button class="mx-f" data-snoozed="1">${icon('clock', 15)}<span class="mx-fn">Snoozed</span></button>`;
    }
    async function loadFolders() {
      if (S.acc === 'sink') return paintSide();
      S.folders = await api('/inbox/folders?account_id=' + aid()).catch(() => [{ path: 'INBOX', name: 'Inbox', special: '\\Inbox' }]);
      if (!S.folders.some((f) => f.path === S.folder)) S.folder = S.folders[0]?.path || 'INBOX';
      paintSide();
      api('/inbox/counts?account_id=' + aid()).then((c) => { S.counts = Object.fromEntries(c.map((x) => [x.path, x])); paintSide(); const n = S.counts.INBOX?.unseen ?? S.counts[S.folders.find((f) => f.special === '\\Inbox')?.path]?.unseen; if (n !== undefined) { setBadge(n); knownUnread = n; lastCheck = Date.now(); } }).catch(() => {});
      api('/inbox/prefs').then((p) => { S.aprefs = p; }).catch(() => {});
    }

    // ----- the list
    const groups = () => {
      const u = U(); if (!u.group) return S.items.map((m) => ({ head: m, all: [m] }));
      const by = new Map();
      for (const m of S.items) { const k = m.thread || 'u' + m.uid; if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
      return [...by.values()].map((all) => { all.sort((a, b) => b.uid - a.uid); return { head: all[0], all }; });
    };
    function paintList() {
      const u = U();
      if (S.acc === 'sink') return;
      const gs = groups(); let lastDay = '', html = '';
      const bb = (b, ic, label) => `<button type="button" class="small icon ghost" data-b="${b}" aria-label="${label}" data-tip="${label}">${icon(ic, 15)}</button>`;
      const bar = S.sel.size
        ? `<div class="mx-listhead mx-bulk"><label class="mx-ck" title="Select all shown"><input type="checkbox" id="mx-all" aria-label="Select all shown"></label><b>${S.sel.size} selected</b><span class="grow"></span>${bb('archive', 'archive', 'Archive')}${bb('delete', 'trash', 'Delete')}${bb('spam', 'alert', 'Spam')}${bb('seen', 'check', 'Mark as read')}${bb('unseen', 'mail', 'Mark as unread')}${bb('star', 'star', 'Star')}${bb('move', 'external', 'Move to')}${bb('clear', 'x', 'Clear selection')}</div>`
        : `<div class="mx-listhead"><label class="mx-ck" title="Select all shown"><input type="checkbox" id="mx-all" aria-label="Select all shown"></label><span class="hint">${S.total ? `${S.items.length} of ${S.total}${S.approximate ? '+' : ''}` : ''}${S.q || S.filter ? ' · <a href="#" id="mx-clear">clear search</a>' : ''}</span></div>`;
      for (const g of gs) {
        const m = g.head, d = m.date ? dayLabel(m.date) : '';
        if (d !== lastDay) { html += `<div class="mx-day">${esc(d)}</div>`; lastDay = d; }
        const unseen = g.all.some((x) => !x.seen), names = [...new Set(g.all.map((x) => x.from || x.from_email))].slice(0, 3).join(', ');
        html += `<div class="mx-item ${unseen ? 'unseen' : ''} ${S.cur === m.uid ? 'on' : ''} ${S.sel.has(m.uid) ? 'sel' : ''}" data-u="${m.uid}" tabindex="0" role="button" aria-label="${esc(m.from)}: ${esc(m.subject)}">
          <span class="mx-lead">${avatar(m.from, m.from_email)}<label class="mx-ck"><input type="checkbox" data-ck="${m.uid}" ${S.sel.has(m.uid) ? 'checked' : ''} aria-label="Select"></label></span>
          <div class="mx-mid"><div class="mx-l1"><span class="mx-from">${esc(names)}${g.all.length > 1 ? ` <span class="mx-cnt">${g.all.length}</span>` : ''}</span><span class="mx-date">${esc(when(m.date))}</span></div>
            <div class="mx-l2"><span class="mx-subj">${esc(m.subject)}</span>${m.attachment ? icon('link', 13, 'Has a file') : ''}${m.answered ? icon('reply', 13, 'Replied') : ''}<button type="button" class="mx-star ${m.flagged ? 'on' : ''}" data-star="${m.uid}" title="${m.flagged ? 'Remove star' : 'Star'}" aria-label="${m.flagged ? 'Remove star' : 'Star'}">${icon('star', 14)}</button></div>${u.previews && m.snippet ? `<div class="mx-snip">${esc(m.snippet)}</div>` : ''}</div></div>`;
      }
      L.innerHTML = bar + (S.loading && !S.items.length ? skel(7) : html || empty(S.q || S.filter ? 'search' : 'inbox', S.q || S.filter ? 'Nothing found. Try fewer words, or use the help button next to the search box for ideas.' : 'Nothing here. Enjoy the quiet.'))
        + (S.has_more ? '<div class="mx-more"><button class="small" id="mx-more">Load older messages</button></div>' : '')
        + (S.notes.length ? `<p class="hint mx-note">${esc(S.notes.join(' '))}</p>` : '');
      const all = $('#mx-all', L); if (all) { all.checked = false; }
      paintFilter();
    }
    const paintFilter = () => $$('#mx-filter button').forEach((b) => { b.classList.toggle('on', b.dataset.f === S.filter); b.setAttribute('aria-pressed', b.dataset.f === S.filter); });

    const query = (page) => `/inbox?${new URLSearchParams({ account_id: aid(), folder: S.folder, page, q: S.q, filter: S.filter, preview: U().previews ? '1' : '0' })}`;
    async function loadList(reset = true, quiet = false) {
      if (S.acc === 'sink') return loadSink();
      if (reset && !quiet) { S.page = 1; S.items = []; S.sel.clear(); S.loading = true; paintList(); } else if (!reset) S.page++;
      try {
        const r = await api(query(reset ? 1 : S.page));
        if (my !== nav()) return;
        if (reset) S.items = r.messages; else S.items = [...S.items, ...r.messages];
        S.has_more = !!r.has_more; S.total = r.total ?? S.items.length; S.approximate = !!r.approximate; S.notes = r.notes || [];
        S.sel = new Set([...S.sel].filter((u) => S.items.some((m) => m.uid === u)));
      } catch (e) { S.items = []; L.innerHTML = `<div class="mx-empty" role="alert">${icon('alert', 28)}<p><b>${esc(e.message)}</b></p><p class="hint">Check this account’s incoming mail settings and password in <a href="#/settings">Settings</a>.</p><button type="button" class="small" id="mx-retry">Try again</button></div>`; $('#mx-retry')?.addEventListener('click', () => loadList()); S.loading = false; return; }
      S.loading = false; paintList(); stamp();
    }
    const stamp = () => { $('#mx-status').textContent = 'Checked ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

    // ----- test outbox (practice mail)
    async function loadSink() {
      SIDE.classList.add('sink'); const items = await api('/outbox');
      $('#mx-filter').hidden = true;
      L.innerHTML = (items.length ? '<div class="mx-listhead mx-bulk"><b>Practice mail</b><span class="grow"></span><button type="button" class="small danger" id="mx-clr">Clear all</button></div>' : '') + (items.map((m) => `<div class="mx-item" data-f="${esc(m.file)}" tabindex="0" role="button"><span class="mx-lead">${avatar(m.to, m.to)}</span><div class="mx-mid"><div class="mx-l1"><span class="mx-from">To ${esc(m.to)}</span><span class="mx-date">${esc(m.date ? when(m.date) : '')}</span></div><div class="mx-subj">${esc(m.subject)}</div></div></div>`).join('') || empty('send', 'Nothing sent to the test sink yet.'));
      $('#mx-clr')?.addEventListener('click', guard(async () => { await api('/outbox', 'DELETE'); loadSink(); R.innerHTML = noMessage(); }));
      stamp();
    }

    // ----- one message
    const trusted = (email) => U().trusted.includes(String(email || '').toLowerCase());
    function htmlBody(msg, box, loadImages) {
      const frame = document.createElement('iframe'); frame.className = 'mx-frame'; frame.title = 'Message'; frame.setAttribute('sandbox', 'allow-same-origin allow-popups allow-popups-to-escape-sandbox');
      let html = msg.html;
      if (!loadImages) {
        html = html.replace(/(<img\b[^>]*?\s)src\s*=\s*(["'])https?:\/\/[^"']*\2/gi, '$1data-blocked=$2$2').replace(/\ssrcset\s*=\s*(["'])[^"']*\1/gi, '').replace(/url\(\s*(['"]?)https?:[^)]*\)/gi, 'none').replace(/<link\b[^>]*rel\s*=\s*["']?stylesheet[^>]*>/gi, '');
      }
      frame.srcdoc = /<head[\s>]/i.test(html) ? html.replace(/<head([^>]*)>/i, '<head$1><base target="_blank"><style>body{font-family:system-ui,sans-serif}img{max-width:100%;height:auto}</style>') : `<base target="_blank"><style>body{font-family:system-ui,sans-serif;margin:8px}img{max-width:100%;height:auto}</style>${html}`;
      frame.onload = () => { try { const d = frame.contentDocument; frame.style.height = Math.max(120, d.documentElement.scrollHeight + 6) + 'px'; d.querySelectorAll('a').forEach((a) => a.setAttribute('rel', 'noopener noreferrer')); } catch {} };
      box.append(frame);
      return html !== msg.html;
    }
    function textBody(text, box) {
      const lines = String(text || '').split('\n'); let out = '', quoted = [];
      const flush = () => { if (quoted.length) { out += `<details class="mx-q"><summary>Show earlier messages</summary><div>${linkify(quoted.join('\n').replace(/^> ?/gm, ''))}</div></details>`; quoted = []; } };
      for (const l of lines) { if (/^\s*>/.test(l)) quoted.push(l); else { flush(); out += linkify(l) + '\n'; } }
      flush(); const d = document.createElement('div'); d.className = 'mx-text'; d.innerHTML = out; box.append(d);
    }
    function paintMessage(card, msg, ctx) {
      const u = U(), body = $('.mx-bodybox', card); body.innerHTML = '';
      const asText = card.dataset.text === '1' || !msg.html;
      if (asText) textBody(msg.text || (msg.html ? msg.html.replace(/<[^>]+>/g, ' ') : ''), body);
      else {
        const trustedSender = trusted(msg.from_email), load = u.images === 'always' || (u.images === 'ask' && trustedSender);
        const blocked = htmlBody(msg, body, load && u.images !== 'never');
        if (blocked && u.images !== 'never') {
          body.insertAdjacentHTML('afterbegin', `<div class="mx-img">${icon('image', 15)}<span>Pictures are hidden. They can tell the sender when you read this.</span><button class="small" data-img="once">Show pictures</button><button class="small ghost" data-img="always">Always show from ${esc(msg.from_email || 'this sender')}</button></div>`);
        }
      }
    }
    const meOf = () => String(accOf()?.from_email || '').toLowerCase();
    function cardHtml(msg, ctx, open) {
      const fromName = msg.from_name || msg.from_email || msg.from;
      const toText = (msg.to_list || []).map((a) => a.name || a.address).join(', ') || msg.to || '';
      return `<article class="mx-card ${open ? 'open' : ''}" data-uid="${ctx.uid}" data-folder="${esc(ctx.folder)}">
        <header class="mx-ch" tabindex="0" role="button" aria-expanded="${open}">${avatar(fromName, msg.from_email)}<div class="mx-cm"><div><b>${esc(fromName)}</b> <span class="hint">&lt;${esc(msg.from_email || '')}&gt;</span></div><div class="hint mx-to">to ${esc(toText.slice(0, 120))}${msg.cc ? ' · cc ' + esc(String(msg.cc).slice(0, 80)) : ''}</div></div><span class="hint">${esc(longWhen(msg.date))}</span></header>
        <div class="mx-cbody"><div class="mx-bodybox"></div>${(msg.attachments || []).length ? `<div class="mx-atts">${msg.attachments.map((a) => `<a class="mx-att" href="/api/inbox/attachment?account_id=${aid()}&folder=${encodeURIComponent(ctx.folder)}&uid=${ctx.uid}&index=${a.index}&ws=${ws()}" title="Download">${/^image\//.test(a.type) ? `<img src="/api/inbox/attachment?account_id=${aid()}&folder=${encodeURIComponent(ctx.folder)}&uid=${ctx.uid}&index=${a.index}&ws=${ws()}" alt="">` : icon('link', 15)}<b>${esc(a.name)}</b><small>${fileKb(a.size)}</small></a>`).join('')}</div>` : ''}</div></article>`;
    }
    async function fetchMsg(uid, folder, peek = true) { return api(`/inbox/message?${new URLSearchParams({ account_id: aid(), folder, uid, peek: peek ? '1' : '0' })}`); }

    async function openMessage(uid, { fromKey = false } = {}) {
      if (S.acc === 'sink') return;
      S.cur = uid; root.classList.add('has-msg'); applyLayout();
      $$('.mx-item', L).forEach((x) => x.classList.toggle('on', +x.dataset.u === uid));
      R.innerHTML = `<div class="mx-rscroll">${skel(4)}</div>`; CTX.innerHTML = skel(4);
      let msg; try { msg = await fetchMsg(uid, S.folder); } catch (e) {
        if (S.cur !== uid) return; CTX.innerHTML = '';
        R.innerHTML = `<div class="mx-empty" role="alert">${icon('alert', 28)}<p><b>${esc(e.message)}</b></p><div class="row" style="justify-content:center"><button type="button" class="small" id="mx-again">Try again</button><button type="button" class="small ghost mx-back" id="mx-back">Back to the list</button></div></div>`;
        $('#mx-again').onclick = () => openMessage(uid); $('#mx-back').onclick = closeMessage; return;
      }
      if (S.cur !== uid) return;
      msg.uid = uid; msg.folder = S.folder; S.msg = msg;
      const row = S.items.find((m) => m.uid === uid);
      // mark as read the way you chose
      const mr = U().markRead;
      if (row && !row.seen && mr !== 'never') {
        const mark = () => { if (S.cur === uid) act('seen', [uid], {}, { quiet: true }); };
        mr === 'now' ? mark() : setTimeout(mark, 3000);
      }
      const rb = (a, ic, label, key) => `<button type="button" class="small icon ghost" data-a="${a}" aria-label="${label}" data-tip="${label}${key ? ' (' + key + ')' : ''}">${icon(ic, 15)}</button>`;
      const rw = (id, ic, label, cls = '') => `<button type="button" class="small icon ghost ${cls}" id="${id}" aria-label="${label}" data-tip="${label}">${icon(ic, 15)}</button>`;
      const who = msg.from_name || msg.from_email || 'the sender';
      R.innerHTML = `<div class="mx-rtools" id="mx-rt"><button type="button" class="small ghost mx-back" id="mx-back" aria-label="Back to the list">${icon('chevronLeft', 15)} Back</button>
          ${rb('archive', 'archive', 'Archive', 'e')}${rb('delete', 'trash', 'Delete', '#')}${rb('spam', 'alert', 'Report spam', '!')}<i class="mx-div"></i>${rb('snooze', 'clock', 'Snooze')}${rb('move', 'external', 'Move to a folder')}${rb('unseen', 'mail', 'Mark as unread', 'Shift+U')}${rb('flag', 'star', 'Star or unstar', 's')}
          <span class="grow"></span>${rw('mx-reply', 'reply', 'Reply')}${rw('mx-replyall', 'contacts', 'Reply all')}${rw('mx-fwd', 'reply', 'Forward', 'mx-flip')}${rb('more', 'more', 'More')}${rw('mx-ctxbtn', 'user', 'About this person')}</div>
        <div class="mx-rscroll"><h2 class="mx-subjh">${esc(msg.subject || '(no subject)')}${msg.flagged ? starMark() : ''}</h2>
        ${msg.unsubscribe ? `<div class="mx-unsub">${icon('mail', 15)}<span>This looks like a mailing list.</span><button type="button" class="small" id="mx-unsub">Unsubscribe</button></div>` : ''}
        <div id="mx-conv"></div></div>
        <form class="mx-quick" id="mx-quick"><textarea id="mx-qr" rows="1" aria-label="Quick reply to ${esc(who)}" placeholder="Reply to ${esc(who)}…  (press r)">${esc(readQuick(msg))}</textarea>
          <div class="mx-qrow"><select id="mx-qhow" aria-label="Reply to"><option value="reply">Reply</option><option value="replyall">Reply all</option></select><button type="button" class="small ghost" id="mx-qfull">${icon('external', 14)} Full editor</button><span class="grow"></span><span class="hint">Ctrl+Enter sends</span><button type="submit" class="small primary">${icon('send', 14)} Send</button></div></form>`;
      paintContext(msg);
      $('#mx-back').onclick = closeMessage;
      // the conversation (this folder and Sent), if there is one
      const conv = $('#mx-conv'), ctx = { uid, folder: S.folder };
      conv.innerHTML = cardHtml(msg, ctx, true); paintMessage($('.mx-card', conv), msg, ctx);
      const g = groups().find((x) => x.all.some((m) => m.uid === uid)), likely = (g && g.all.length > 1) || /^\s*(re|fwd?|aw)\s*:/i.test(msg.subject || '');
      if (likely && U().group) {
        api(`/inbox/thread?${new URLSearchParams({ account_id: aid(), folder: S.folder, subject: msg.subject || '' })}`).then((t) => {
          if (S.cur !== uid || t.length < 2) return;
          conv.innerHTML = t.map((x) => (x.folder === S.folder && x.uid === uid ? cardHtml(msg, ctx, true) : `<article class="mx-card" data-uid="${x.uid}" data-folder="${esc(x.folder)}" data-lazy="1"><header class="mx-ch" tabindex="0" role="button" aria-expanded="false">${avatar(x.from, x.from_email)}<div class="mx-cm"><div><b>${x.mine ? 'You' : esc(x.from)}</b></div><div class="hint">${x.mine ? 'sent' : ''}</div></div><span class="hint">${esc(longWhen(x.date))}</span></header><div class="mx-cbody"><div class="mx-bodybox"></div></div></article>`)).join('');
          const cur = $(`.mx-card[data-uid="${uid}"][data-folder="${CSS.escape(S.folder)}"]`, conv); if (cur) { paintMessage(cur, msg, ctx); cur.scrollIntoView({ block: 'nearest' }); }
          conv.dataset.n = t.length;
        }).catch(() => {});
      }
      wireMessage(msg);
    }
    function closeMessage() { S.cur = null; S.msg = null; root.classList.remove('has-msg', 'ctx-open'); R.innerHTML = noMessage(); CTX.innerHTML = ''; $$('.mx-item', L).forEach((x) => x.classList.remove('on')); }
    const starMark = () => `<span class="mx-starred" title="Starred">${icon('star', 16, 'Starred')}</span>`;

    // ----- the person behind the message, from your contacts
    async function paintContext(msg) {
      const mine = msg.from_email && msg.from_email.toLowerCase() === meOf();
      const other = mine ? (msg.to_list || [])[0] || {} : { name: msg.from_name, address: msg.from_email };
      const email = String(other.address || '').toLowerCase(), uid = msg.uid;
      const shell = (body) => `<div class="mx-ctxhead"><h2>${mine ? 'Recipient' : 'Sender'}</h2><button type="button" class="small icon ghost" data-ctx="close" aria-label="Close this panel">${icon('x', 14)}</button></div>${body}`;
      if (!email) { CTX.innerHTML = shell('<p class="hint">No address on this message.</p>'); return; }
      let c = null, p = null;
      try {
        c = (await api('/contacts?limit=20&q=' + encodeURIComponent(email))).rows.find((r) => String(r.email).toLowerCase() === email) || null;
        if (c) p = await api(`/contacts/${c.id}/profile`).catch(() => null);
      } catch { if (S.cur === uid) { CTX.innerHTML = shell('<p class="hint">Could not look this person up just now.</p>'); } return; }
      if (S.cur !== uid) return;
      const name = (c && [c.first_name, c.last_name].filter(Boolean).join(' ')) || other.name || email.split('@')[0];
      const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : '');
      const block = (title, body) => (body ? `<div class="mx-ctxsec"><h3>${title}</h3>${body}</div>` : '');
      const tagsOf = (list) => list.map((t) => `<span class="crm-tag">${esc(t)}</span>`).join('');
      const theirs = S.items.filter((m) => m.uid !== uid && String(m.from_email).toLowerCase() === email).slice(0, 4);
      let html = `<div class="mx-who">${personAvatar(esc, name, email, 'lg')}<b>${esc(name)}</b><a href="mailto:${esc(email)}">${esc(email)}</a>${c ? `<span class="badge ${esc(c.status)}">${esc(c.status)}</span>` : '<span class="badge">Not in your contacts</span>'}</div>
        <div class="mx-ctxacts">${c ? `<button type="button" class="small" data-ctx="edit">${icon('edit', 14)} Open contact</button>` : `<button type="button" class="small" data-ctx="add">${icon('plus', 14)} Add to contacts</button>`}${mine ? '' : `<button type="button" class="small" data-ctx="search">${icon('search', 14)} Their mail</button>`}</div>`;
      if (c) {
        const lists = p?.lists?.map((l) => l.name) || [], tg = String(c.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
        const st = p?.stats;
        if (st) html += `<div class="mx-stats"><div><b>${st.score}</b><span>Score /40</span></div><div><b>${st.sent}</b><span>Emails sent</span></div><div><b>${st.opens}</b><span>Opened</span></div><div><b>${st.clicks}</b><span>Clicked</span></div></div>`;
        const facts = row('Mobile', esc(c.phone)) + row('Location', esc([c.city, c.country].filter(Boolean).join(', '))) + row('Signed up from', esc(c.origin)) + row('Added', c.created_at ? esc(new Date(c.created_at).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })) : '')
          + Object.entries(c.fields || {}).slice(0, 8).map(([k, v]) => row(esc(k.replace(/_/g, ' ')), esc(v))).join('');
        html += block('Details', facts && `<dl>${facts}</dl>`) + block('Lists', lists.length && `<div class="mx-tags">${tagsOf(lists)}</div>`) + block('Tags', tg.length && `<div class="mx-tags">${tagsOf(tg)}</div>`)
          + block('Notes', c.notes && `<p class="mx-notes">${esc(c.notes)}</p>`)
          + block('Recent activity', p?.timeline?.length && `<ul class="mx-tl">${p.timeline.slice(0, 6).map((x) => `<li>${esc(x.text)}<small>${x.t ? esc(when(x.t)) : ''}</small></li>`).join('')}</ul>`);
      }
      html += block('Also in this folder', theirs.length && theirs.map((m) => `<button type="button" class="mx-other" data-open="${m.uid}"><span>${esc(m.subject)}</span><small>${esc(when(m.date))}</small></button>`).join(''));
      CTX.innerHTML = shell(html);
      CTX.onclick = guard(async (e) => {
        const o = e.target.closest('[data-open]'); if (o) return openMessage(+o.dataset.open);
        const act_ = e.target.closest('[data-ctx]')?.dataset.ctx; if (!act_) return;
        if (act_ === 'close') return toggleContext(false);
        if (act_ === 'search') { S.q = 'from:' + email; $('#mx-q').value = S.q; root.classList.remove('ctx-open'); closeMessage(); return loadList(); }
        await loadRefs();
        resume = { acc: S.acc, folder: S.folder, uid, at: Date.now() };
        contactTools.open(act_ === 'edit' ? c : null);
        if (act_ === 'add') {
          const box = $('#modal-root').lastElementChild, [first, ...last] = (other.name || '').trim().split(/\s+/);
          $('#k-em', box).value = email; $('#k-fn', box).value = first || ''; $('#k-ln', box).value = last.join(' ');
        }
      });
    }
    function toggleContext(open) {
      if (wide()) { const on = open ?? U().context === false; setUi({ context: on }); applyLayout(); }
      else root.classList.toggle('ctx-open', open);
    }

    function wireMessage(msg) {
      const conv = $('#mx-conv');
      conv.onclick = guard(async (e) => {
        const img = e.target.closest('[data-img]'), card = e.target.closest('.mx-card');
        if (img && card) {
          if (img.dataset.img === 'always') { const t = U().trusted; if (!t.includes(msg.from_email.toLowerCase())) setUi({ trusted: [...t, msg.from_email.toLowerCase()] }); toast('Pictures from ' + msg.from_email + ' will be shown from now on.'); }
          const body = $('.mx-bodybox', card); body.innerHTML = ''; htmlBody(msg, body, true); return;
        }
        const head = e.target.closest('.mx-ch'); if (!head || !card) return;
        const open = card.classList.toggle('open'); head.setAttribute('aria-expanded', open);
        if (open && card.dataset.lazy === '1') {
          card.dataset.lazy = '0'; const body = $('.mx-bodybox', card); body.innerHTML = '<p class="hint">Loading…</p>';
          const m = await fetchMsg(+card.dataset.uid, card.dataset.folder); card.outerHTML = cardHtml(m, { uid: +card.dataset.uid, folder: card.dataset.folder }, true);
          const fresh = $(`.mx-card[data-uid="${card.dataset.uid}"][data-folder="${CSS.escape(card.dataset.folder)}"]`, conv); paintMessage(fresh, m, {});
        }
      });
      $('#mx-ctxbtn').onclick = () => toggleContext();
      const q = $('#mx-qr'), how = $('#mx-qhow'), grow = () => { q.style.height = 'auto'; q.style.height = Math.min(180, q.scrollHeight + 2) + 'px'; $('#mx-quick').classList.toggle('has', !!q.value); };
      how.value = U().replyDefault === 'all' ? 'replyall' : 'reply'; grow();
      q.oninput = () => { try { q.value ? localStorage.setItem(quickKey(msg), q.value) : localStorage.removeItem(quickKey(msg)); } catch {} grow(); };
      q.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#mx-quick').requestSubmit(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); q.blur(); } };
      $('#mx-quick').onsubmit = (e) => { e.preventDefault(); if (quickSend(msg, how.value, q.value)) { q.value = ''; q.blur(); grow(); } };
      $('#mx-qfull').onclick = () => writeBack(msg, how.value, q.value);
      $('#mx-reply').onclick = () => writeBack(msg, U().replyDefault === 'all' ? 'replyall' : 'reply');
      $('#mx-replyall').onclick = () => writeBack(msg, 'replyall');
      $('#mx-fwd').onclick = () => writeBack(msg, 'forward');
      $('#mx-unsub')?.addEventListener('click', () => {
        const u = msg.unsubscribe;
        if (u.url) { window.open(u.url, '_blank', 'noopener,noreferrer'); toast('Opened the sender’s unsubscribe page.'); }
        else { const m = u.mailto.replace(/^mailto:/i, '').split('?'); const p = new URLSearchParams(m[1] || ''); composeMail({ to: m[0], subject: p.get('subject') || 'unsubscribe', body: p.get('body') || '' }); }
      });
      $('#mx-rt').onclick = guard(async (e) => {
        const b = e.target.closest('[data-a]'); if (!b) return; e.stopPropagation(); const a = b.dataset.a;
        if (a === 'flag') return act(msg.flagged ? 'unstar' : 'star', [msg.uid]);
        if (a === 'more') return menu(b, [[`${icon('download', 14)} Print`, () => printMsg(msg)], [`${icon('code', 14)} Show original`, () => window.open(`/api/inbox/source?account_id=${aid()}&folder=${encodeURIComponent(msg.folder)}&uid=${msg.uid}&ws=${ws()}`, '_blank', 'noopener')], [$('.mx-card.open', conv)?.dataset.text === '1' ? `${icon('image', 14)} Show formatted` : `${icon('list', 14)} Show as plain text`, () => { const c = $('.mx-card.open', conv); c.dataset.text = c.dataset.text === '1' ? '0' : '1'; paintMessage(c, msg, {}); }]]);
        if (a === 'snooze') return snoozeMenu(b, [msg.uid]);
        if (a === 'move') return moveMenu(b, [msg.uid]);
        return act(a, [msg.uid]);
      });
    }
    function printMsg(msg) {
      // printed from a frame that cannot run scripts: the message is a stranger's HTML. (A 'noopener' window returns null, so it could never print.)
      const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-same-origin allow-modals'); f.style.cssText = 'position:fixed;width:0;height:0;border:0';
      f.onload = () => setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 1000); }, 400);
      f.srcdoc = `<title>${esc(msg.subject)}</title><body style="font-family:system-ui;max-width:760px;margin:24px auto"><h2>${esc(msg.subject)}</h2><p>From ${esc(msg.from)}<br>To ${esc(msg.to)}<br>${esc(longWhen(msg.date))}</p><hr>${msg.html ? msg.html.replace(/<script[\s\S]*?<\/script>/gi, '') : `<pre style="white-space:pre-wrap">${esc(msg.text)}</pre>`}`;
      document.body.append(f);
    }

    // ----- doing things to messages
    function moveMenu(anchor, uids) {
      const f = S.folders.filter((x) => x.path !== S.folder);
      menu(anchor, f.map((x) => [`${fIcon(x)} ${esc(folderName(x))}`, () => act('move', uids, { to: x.path })]));
    }
    function snoozeMenu(anchor, uids) {
      const at = (d, hr) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(hr, 0, 0, 0); return x.getTime(); };
      const mon = (() => { const x = new Date(); x.setDate(x.getDate() + ((8 - x.getDay()) % 7 || 7)); x.setHours(8, 0, 0, 0); return x.getTime(); })();
      const go_ = (until) => act('snooze', uids, { until });
      menu(anchor, [['Later today (in 3 hours)', () => go_(Date.now() + 3 * 3600000)], ['Tomorrow morning', () => go_(at(1, 8))], ['This weekend', () => go_((() => { const x = new Date(); x.setDate(x.getDate() + ((6 - x.getDay() + 7) % 7 || 7)); x.setHours(9, 0, 0, 0); return x.getTime(); })())], ['Next week (Monday)', () => go_(mon)],
        ['Pick a date and time…', async () => { const v = await ask({ title: 'Snooze until', label: 'Date and time', value: new Date(Date.now() + 86400000).toISOString().slice(0, 16), ok: 'Snooze', max: 20, help: 'Use the format 2026-12-01T09:00' }); const t = v && new Date(v).getTime(); if (t && t > Date.now()) go_(t); else if (v) toast('Please type a date in the future.', true); }]]);
    }
    async function act(action, uids, extra = {}, opt = {}) {
      uids = [...uids]; if (!uids.length) return;
      const keep = { seen: 1, unseen: 1, star: 1, unstar: 1 };
      try {
        if (action === 'snooze') { for (const u of uids) { const m = S.items.find((x) => x.uid === u) || S.msg || {}; await api('/inbox/snooze', 'POST', { account_id: aid(), folder: S.folder, uid: u, until: extra.until, subject: m.subject || '', from: m.from || '' }); } }
        else await api('/inbox/bulk', 'POST', { account_id: aid(), folder: S.folder, uids, action, to: extra.to });
      } catch (e) { return toast(e.message, true); }
      const mine = S.items.filter((m) => uids.includes(m.uid));
      if (action === 'seen' || action === 'unseen') { const want = action === 'seen', changed = mine.filter((m) => m.seen !== want).length; mine.forEach((m) => { m.seen = want; }); if (S.msg && uids.includes(S.msg.uid)) S.msg.seen = want; bumpCount(want ? -changed : changed); }
      else if (action === 'star' || action === 'unstar') { mine.forEach((m) => { m.flagged = action === 'star'; }); if (S.msg && uids.includes(S.msg.uid)) { S.msg.flagged = action === 'star'; const h2 = $('.mx-subjh', R); if (h2) h2.innerHTML = esc(S.msg.subject || '(no subject)') + (S.msg.flagged ? starMark() : ''); } }
      else { // the message leaves this folder
        bumpCount(-mine.filter((m) => !m.seen).length);
        S.items = S.items.filter((m) => !uids.includes(m.uid)); S.total = Math.max(0, S.total - uids.length); S.sel = new Set([...S.sel].filter((u) => !uids.includes(u)));
        if (S.cur && uids.includes(S.cur)) { const next = nextAfter(S.cur, mine); closeMessage(); if (next && U().layout !== 'list' && window.innerWidth > 900) openMessage(next); }
      }
      paintList(); paintSide();
      if (!opt.quiet) toast({ archive: 'Archived', delete: 'Moved to Trash', spam: 'Reported as spam', move: 'Moved', snooze: 'Snoozed. It will come back as unread.', seen: 'Marked as read', unseen: 'Marked as unread', star: 'Starred', unstar: 'Star removed' }[action] || 'Done');
      if (!keep[action]) loadFolderCounts();
    }
    const nextAfter = (uid) => { const gs = groups(); const i = gs.findIndex((g) => g.all.some((m) => m.uid === uid)); return (gs[i + 1] || gs[i - 1])?.head.uid; };
    const bumpCount = (d) => { const f = S.folders.find((x) => x.path === S.folder); if (!f) return; const c = S.counts[f.path] || (S.counts[f.path] = { path: f.path, unseen: 0, total: 0 }); c.unseen = Math.max(0, (c.unseen || 0) + d); paintSide(); if (f.special === '\\Inbox') setBadge(c.unseen); };
    const loadFolderCounts = () => api('/inbox/counts?account_id=' + aid()).then((c) => { S.counts = Object.fromEntries(c.map((x) => [x.path, x])); paintSide(); }).catch(() => {});

    // ----- writing
    const quickKey = (msg) => 'mp.quick.' + (msg.message_id || aid() + '.' + msg.folder + '.' + msg.uid);
    const inFlight = new Set();                                  // replies waiting out their undo seconds: not shown again, or you might send twice
    const readQuick = (msg) => { try { return inFlight.has(quickKey(msg)) ? '' : localStorage.getItem(quickKey(msg)) || ''; } catch { return ''; } };
    function replyParts(msg, how) {
      const me = meOf(), dateText = msg.date ? new Date(msg.date).toLocaleString() : '';
      const quote = `\n\nOn ${dateText}, ${msg.from_name || msg.from_email} wrote:\n` + String(msg.text || '').split('\n').map((l) => '> ' + l).join('\n');
      const refs = [...(msg.references || []), msg.message_id].filter(Boolean).join(' ');
      const to = [msg.reply_to || msg.from_email]; let cc = [];
      if (how === 'replyall') { const others = [...(msg.to_list || []), ...(msg.cc_list || [])].map((a) => a.address).filter((a) => a && a.toLowerCase() !== me && !to.map((t) => t.toLowerCase()).includes(a.toLowerCase())); cc = [...new Set(others)]; }
      return { to: to.join(', '), cc: cc.join(', '), subject: 'Re: ' + stripRe(msg.subject), body: quote, in_reply_to: msg.message_id, references: refs, key: 'reply' + msg.message_id, replyToName: msg.from_name };
    }
    const sending = () => { const accs = cache.accounts.filter((a) => a.type !== 'sink'); return { accs, mine: accOf() || accs[0] }; };
    const signature = (mine) => { const sig = (S.aprefs?.[mine?.id]?.signature || '').trim(); return sig ? `\n\n${sig}` : ''; };
    function writeBack(msg, how, typed = '') {
      const dateText = msg.date ? new Date(msg.date).toLocaleString() : '';
      if (how === 'forward') return composeMail({ subject: 'Fwd: ' + stripRe(msg.subject), body: `\n\n---------- Forwarded message ----------\nFrom: ${msg.from}\nDate: ${dateText}\nSubject: ${msg.subject}\nTo: ${msg.to}\n\n${msg.text || ''}${(msg.attachments || []).length ? '\n\n(The original had attachments: ' + msg.attachments.map((a) => a.name).join(', ') + '. They are not included here.)' : ''}`, key: 'fwd' + msg.message_id });
      const parts = replyParts(msg, how);
      // what you typed in the quick reply box goes with you into the full editor
      if (!typed.trim()) return composeMail(parts);
      let draft = null; try { draft = JSON.parse(localStorage.getItem('mp.mailDraft.' + parts.key) || 'null'); } catch {}
      composeMail({ ...parts, also: quickKey(msg), restore: draft ? { ...draft, source: typed + '\n\n' + draft.source } : { source: typed + parts.body + signature(sending().mine) } });
    }
    // send straight from the box under the message: same sender, signature, quote and undo time as the full editor
    function quickSend(msg, how, typed) {
      if (!typed.trim()) { toast('Write your reply first.', true); return false; }
      const { accs, mine } = sending();
      if (!accs.length) { toast('Add a sending account in Settings first.', true); return false; }
      const o = { ...replyParts(msg, how), also: quickKey(msg) };
      if (!o.to) { toast('This message has no address to reply to.', true); return false; }
      const source = typed + o.body + signature(mine), c = compose(source, false, { footer: false });
      const payload = { account_id: mine.id, to: o.to, cc: o.cc, bcc: '', subject: o.subject, mode: c.mode, html: c.mode === 'html' ? c.html : '', text: c.text, compose: true, from_addr: '', headers: '', in_reply_to: o.in_reply_to || '', references: o.references || '', attachments: [] };
      inFlight.add(o.also);
      sendLater(payload, { from: mine.id, to: o.to, cc: o.cc, bcc: '', subject: o.subject, source, rich: false }, o, 'mp.mailDraft.' + o.key);
      return true;
    }
    let pending = null;                                         // a message waiting out its "undo send" seconds
    function composeMail(o = {}) {
      const u = U(), accs = cache.accounts.filter((a) => a.type !== 'sink'), mine = accOf() || accs[0];
      if (!accs.length) return toast('Add a sending account in Settings first.', true);
      const key = 'mp.mailDraft.' + (o.key || 'new');
      let draft = null; try { draft = JSON.parse(localStorage.getItem(key) || 'null'); } catch {}
      const sig = (S.aprefs?.[mine?.id]?.signature || '').trim();
      const init = draft && !o.restore ? draft : { from: mine?.id, to: o.to || '', cc: o.cc || '', bcc: '', subject: o.subject || '', source: (o.body || '') + (sig ? `\n\n${sig}` : ''), rich: false, ...(o.restore || {}) };
      const m = modal(`<h2>${o.subject && /^re:/i.test(o.subject) ? 'Reply' : /^fwd:/i.test(o.subject || '') ? 'Forward' : 'New message'}</h2>
        ${draft && !o.restore ? '<div class="draft-note"><span>Your unsent draft was put back.</span><button type="button" class="small ghost" id="mc-fresh">Start over</button></div>' : ''}
        <div class="two"><div class="field"><label>From</label><select id="mc-from" data-nodraft>${accs.map((a) => `<option value="${a.id}" ${a.id == init.from ? 'selected' : ''}>${esc(a.name)} — ${esc(a.from_email || '')}</option>`).join('')}</select></div>
          <div class="field"><label>To <span class="hint">(separate with commas)</span></label><input id="mc-to" data-nodraft list="mc-dl" value="${esc(init.to)}" autocomplete="off"><datalist id="mc-dl"></datalist></div></div>
        <div class="row" style="margin:-4px 0 6px"><button class="small ghost" id="mc-ccb" ${init.cc || init.bcc ? 'hidden' : ''}>${icon('plus', 14)} Cc / Bcc</button></div>
        <div class="two" id="mc-cc" ${init.cc || init.bcc ? '' : 'hidden'}><div class="field"><label>Cc</label><input id="mc-cc-i" data-nodraft value="${esc(init.cc)}"></div><div class="field"><label>Bcc <span class="hint">(hidden from everyone else)</span></label><input id="mc-bcc" data-nodraft value="${esc(init.bcc)}"></div></div>
        <div id="mc-sender"></div>
        <div class="field"><label>Subject</label><input id="mc-sub" data-nodraft value="${esc(init.subject)}"></div><div id="mc-w"></div>
        <div class="field" style="margin-top:10px"><label>Attachments <span class="hint">(optional)</span></label><input type="file" id="mc-files" multiple></div>
        <div class="row" style="margin-top:12px"><button class="primary" id="mc-send">Send</button><button id="mc-x">Discard</button><span class="hint" id="mc-st"></span></div>`, { wide: true });
      const st = { ...init };
      const w = createWriter($('#mc-w', m.el), { source: st.source, rich: st.rich, toast, ask, fields: () => [], onChange: (v) => { st.source = v; save(); }, onRich: (r) => { st.rich = r; save(); }, onFocusMode: () => {} });
      const save = debounce(() => { try { localStorage.setItem(key, JSON.stringify({ ...st, from: +$('#mc-from', m.el).value, to: $('#mc-to', m.el).value, cc: $('#mc-cc-i', m.el).value, bcc: $('#mc-bcc', m.el).value, subject: $('#mc-sub', m.el).value })); $('#mc-st', m.el).textContent = 'Draft saved'; } catch {} }, 700);
      const drawSender = () => senderFields($('#mc-sender', m.el), accs.find((a) => a.id === +$('#mc-from', m.el).value), st, save);
      drawSender();
      m.el.addEventListener('input', save); $('#mc-from', m.el).addEventListener('change', () => { drawSender(); save(); });
      $('#mc-ccb', m.el).onclick = (e) => { e.target.hidden = true; $('#mc-cc', m.el).hidden = false; $('#mc-cc-i', m.el).focus(); };
      $('#mc-fresh', m.el)?.addEventListener('click', () => { try { localStorage.removeItem(key); } catch {} m.close(); composeMail({ ...o, restore: {} }); });
      $('#mc-x', m.el).onclick = () => { if ((st.source || '').trim().length > 40 && !confirm('Throw this message away?')) return; try { localStorage.removeItem(key); } catch {} m.close(); };
      const sug = debounce(async () => { const v = $('#mc-to', m.el).value.split(',').pop().trim(); if (v.length < 2) return; try { const r = await api('/contacts?limit=6&q=' + encodeURIComponent(v)); const pre = $('#mc-to', m.el).value.replace(/[^,]*$/, '').trim(); $('#mc-dl', m.el).innerHTML = r.rows.map((c) => `<option value="${esc((pre ? pre + ' ' : '') + c.email)}">${esc(c.first_name || '')} ${esc(c.last_name || '')}</option>`).join(''); } catch {} }, 250);
      $('#mc-to', m.el).addEventListener('input', sug);
      $('#mc-send', m.el).onclick = guard(async () => {
        const to = $('#mc-to', m.el).value.trim(); if (!to) return toast('Who is it for? Type an address in To.', true);
        if (!$('#mc-sub', m.el).value.trim() && !confirm('Send without a subject?')) return;
        const attachments = []; for (const f of [...$('#mc-files', m.el).files]) attachments.push({ name: f.name, type: f.type, data: await readFile(f) });
        const src = w.get(), c = compose(src, !!st.rich, { footer: false });
        const payload = { account_id: +$('#mc-from', m.el).value, to, cc: $('#mc-cc-i', m.el).value.trim(), bcc: $('#mc-bcc', m.el).value.trim(), subject: $('#mc-sub', m.el).value, mode: c.mode, html: c.mode === 'html' ? c.html : '', text: c.text, compose: true, from_addr: st.from_addr || '', headers: st.headers || '', in_reply_to: o.in_reply_to || '', references: o.references || '', attachments };
        const snapshot = { ...st, source: src, from: payload.account_id, to, cc: payload.cc, bcc: payload.bcc, subject: payload.subject };
        m.close(); sendLater(payload, snapshot, o, key);
      });
    }
    function sendLater(payload, snapshot, o, key) {
      const secs = U().undo; let done = false;
      let t = 0; const bar = document.createElement('div');
      const doSend = async () => { if (done) return; done = true; clearInterval(t); bar.remove(); pending = null; try { const r = await api('/send-single', 'POST', payload); try { localStorage.removeItem(key); if (o.also) localStorage.removeItem(o.also); } catch {} inFlight.delete(o.also); const box = $('#mx-qr'); if (box && o.also && S.msg && quickKey(S.msg) === o.also) { box.value = ''; box.dispatchEvent(new Event('input')); } toast(`Sent${r.copy ? ' (a copy is in Sent)' : ''}`); if (S.folder && /sent/i.test(S.folder)) loadList(true, true); } catch (e) { inFlight.delete(o.also); toast('Not sent: ' + e.message, true); composeMail({ ...o, restore: snapshot }); } };
      if (!secs) { doSend(); return; }
      let left = secs; bar.className = 'mx-undo'; bar.innerHTML = `<span>Sending in <b>${left}</b> s…</span><button id="mx-undo">Undo</button><button class="ghost" id="mx-now">Send now</button>`; document.body.append(bar);
      t = setInterval(() => { left--; const b = $('b', bar); if (b) b.textContent = left; if (left <= 0) doSend(); }, 1000);
      $('#mx-undo', bar).onclick = () => { done = true; clearInterval(t); bar.remove(); pending = null; inFlight.delete(o.also); composeMail({ ...o, restore: snapshot }); toast('Not sent. Your message is back so you can keep editing.'); };
      $('#mx-now', bar).onclick = doSend;
      pending = doSend;
    }

    // ----- events: list
    L.addEventListener('click', guard(async (e) => {
      if (e.target.id === 'mx-retry') return;
      if (e.target.id === 'mx-more') return loadList(false);
      if (e.target.id === 'mx-clear') { e.preventDefault(); S.q = ''; S.filter = ''; $('#mx-q').value = ''; return loadList(); }
      if (e.target.id === 'mx-all') { S.sel = e.target.checked ? new Set(groups().map((g) => g.head.uid)) : new Set(); return paintList(); }
      const bulk = e.target.closest('[data-b]');
      if (bulk) { e.stopPropagation(); const b = bulk.dataset.b, uids = groups().filter((g) => S.sel.has(g.head.uid)).flatMap((g) => g.all.map((m) => m.uid)); if (b === 'clear') { S.sel.clear(); return paintList(); } if (b === 'move') return moveMenu(bulk, uids); return act(b, uids); }
      const star = e.target.closest('[data-star]'); if (star) { e.stopPropagation(); const m = S.items.find((x) => x.uid === +star.dataset.star); return act(m.flagged ? 'unstar' : 'star', [m.uid]); }
      const ck = e.target.closest('[data-ck]'); if (ck) { const u = +ck.dataset.ck; ck.checked ? S.sel.add(u) : S.sel.delete(u); return paintList(); }
      if (e.target.closest('.mx-ck')) return;
      const it = e.target.closest('.mx-item'); if (!it) return;
      if (S.acc === 'sink') { $$('.mx-item', L).forEach((x) => x.classList.toggle('on', x === it)); const m = await api('/outbox/' + encodeURIComponent(it.dataset.f)); root.classList.add('has-msg'); R.innerHTML = `<div class="mx-rtools"><button type="button" class="small ghost mx-back" id="mx-back">${icon('chevronLeft', 15)} Back</button></div><div class="mx-rscroll"><h2 class="mx-subjh">${esc(m.subject)}</h2><p class="hint">From ${esc(m.from)} → ${esc(m.to)} · ${esc(longWhen(m.date))}</p><div class="mx-bodybox" id="mx-sb"></div></div>`; $('#mx-back').onclick = () => { root.classList.remove('has-msg'); }; m.from_email = ''; const box = $('#mx-sb'); if (m.html) htmlBody(m, box, true); else textBody(m.text, box); return; }
      openMessage(+it.dataset.u);
    }));
    L.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('mx-item')) { e.preventDefault(); e.target.click(); } });
    SIDE.addEventListener('click', guard(async (e) => {
      const f = e.target.closest('[data-folder]'); if (f) { S.folder = f.dataset.folder; S.cur = null; closeMessage(); paintSide(); return loadList(); }
      if (e.target.closest('[data-snoozed]')) return snoozedModal();
    }));

    // ----- events: top bar
    $('#mx-acc').onchange = guard(async (e) => { S.acc = e.target.value; store.set('inboxAcc', S.acc); S.folder = 'INBOX'; S.q = ''; S.filter = ''; $('#mx-q').value = ''; SIDE.classList.remove('sink'); $('#mx-filter').hidden = false; L.innerHTML = skel(7); closeMessage(); knownUnread = null; await loadFolders(); await loadList(); });
    const doSearch = debounce(() => { S.q = $('#mx-q').value.trim(); loadList(); }, 450);
    $('#mx-q').addEventListener('input', doSearch);
    $('#mx-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); S.q = e.target.value.trim(); loadList(); } if (e.key === 'Escape') { e.target.blur(); } });
    $('#mx-filter').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; S.filter = b.dataset.f; paintFilter(); loadList(); };
    $('#mx-refresh').onclick = guard(async () => { await loadFolders(); await loadList(true, true); toast('Up to date'); });
    $('#mx-new').onclick = () => composeMail();
    $('#mx-set').onclick = () => settingsModal();
    $('#mx-help').onclick = (e) => {
      const ex = [['from:anna', 'From a person'], ['to:me@work.com', 'Sent to an address'], ['subject:invoice', 'Words in the subject'], ['is:unread', 'Not read yet'], ['is:starred', 'With a star'], ['has:attachment', 'Has a file'], ['after:2026-10-01', 'Since a date'], ['before:2026-11-01', 'Before a date']];
      menu(e.currentTarget, ex.map(([w, d]) => [`<code>${esc(w)}</code> <span class="hint">${esc(d)}</span>`, () => { const q = $('#mx-q'); q.value = (q.value + ' ' + w).trim() + ' '; q.focus(); }]));
      e.stopPropagation();
    };

    // ----- keyboard
    let gKey = 0;
    const onKey = (e) => {
      if (!U().shortcuts || e.ctrlKey || e.metaKey || e.altKey || !$('#mx')) return;
      if (/^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable || document.querySelector('#modal-root .modal')) return;
      if (e.key === 'Enter' && e.target.closest?.('button, a, summary, [role=button]')) return;   // Enter presses what is focused
      const k = e.key, gs = groups(), idx = gs.findIndex((g) => g.all.some((m) => m.uid === S.cur));
      const cur = S.cur ? S.msg : null, uids = () => (S.sel.size ? groups().filter((g) => S.sel.has(g.head.uid)).flatMap((g) => g.all.map((m) => m.uid)) : S.cur ? [S.cur] : []);
      if (gKey && Date.now() - gKey < 1500) { gKey = 0; const f = { i: S.folders.find((x) => x.special === '\\Inbox'), t: S.folders.find((x) => x.special === '\\Sent'), d: S.folders.find((x) => x.special === '\\Drafts'), a: S.folders.find((x) => x.special === '\\Archive') }[k]; if (f) { e.preventDefault(); S.folder = f.path; closeMessage(); paintSide(); loadList(); } else if (k === 's') { e.preventDefault(); S.filter = 'starred'; loadList(); } return; }
      if (k === 'g') { gKey = Date.now(); return; }
      const open = (i) => { const g = gs[Math.max(0, Math.min(gs.length - 1, i))]; if (g) { openMessage(g.head.uid); $(`.mx-item[data-u="${g.head.uid}"]`, L)?.scrollIntoView({ block: 'nearest' }); } };
      const map = {
        j: () => open(idx + 1), ArrowDown: () => open(idx + 1), k: () => open(idx < 0 ? 0 : idx - 1), ArrowUp: () => open(idx < 0 ? 0 : idx - 1), Enter: () => open(idx < 0 ? 0 : idx), o: () => open(idx < 0 ? 0 : idx),
        u: closeMessage, Escape: () => { if (S.sel.size) { S.sel.clear(); paintList(); } else closeMessage(); },
        e: () => act('archive', uids()), '#': () => act('delete', uids()), Delete: () => act('delete', uids()), '!': () => act('spam', uids()),
        s: () => { const m = S.items.find((x) => x.uid === S.cur); if (m) act(m.flagged ? 'unstar' : 'star', [m.uid]); }, U: () => act('unseen', uids()), I: () => act('seen', uids()),
        r: () => { const box = $('#mx-qr'); if (box && box.offsetParent) { $('#mx-qhow').value = U().replyDefault === 'all' ? 'replyall' : 'reply'; box.focus(); } else if (cur) writeBack(cur, 'reply'); }, a: () => cur && writeBack(cur, 'replyall'), f: () => cur && writeBack(cur, 'forward'), c: () => composeMail(),
        x: () => { const m = S.items.find((y) => y.uid === (S.cur ?? gs[0]?.head.uid)); if (m) { S.sel.has(m.uid) ? S.sel.delete(m.uid) : S.sel.add(m.uid); paintList(); } },
        '/': () => $('#mx-q').focus(), '?': () => shortcutsHelp(),
      };
      if (map[k]) { e.preventDefault(); map[k](); }
    };
    document.addEventListener('keydown', onKey);
    window.__viewCleanup = () => { document.removeEventListener('keydown', onKey); };

    // ----- modals: shortcuts, snoozed, settings
    function shortcutsHelp() {
      const rows = [['j / k', 'Next / previous message'], ['Enter or o', 'Open'], ['u or Esc', 'Back to the list'], ['e', 'Archive'], ['# or Delete', 'Delete'], ['!', 'Report spam'], ['s', 'Star or unstar'], ['Shift+U / Shift+I', 'Mark unread / read'], ['x', 'Select'], ['r', 'Reply in the box under the message (Ctrl+Enter sends)'], ['a / f', 'Reply all / forward in the full editor'], ['c', 'Write a new message'], ['/', 'Search'], ['g then i / t / d / a / s', 'Go to Inbox / Sent / Drafts / Archive / Starred'], ['?', 'This list']];
      modal(`<h2>Keyboard shortcuts</h2><table class="mx-keys">${rows.map(([k, d]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(d)}</td></tr>`).join('')}</table><p class="hint">Turn shortcuts off in Inbox settings.</p>`);
    }
    async function snoozedModal() {
      const rows = await api('/inbox/snoozed?account_id=' + aid()).catch(() => []);
      const m = modal(`<h2>Snoozed</h2>${rows.length ? `<table class="mx-keys">${rows.map((r) => `<tr><td><b>${esc(r.subject || '(no subject)')}</b><div class="hint">${esc(r.from_name || '')} · back ${esc(longWhen(r.until))}</div></td><td><button class="small" data-un="${r.id}">Bring back now</button></td></tr>`).join('')}</table>` : '<p class="hint">Nothing is snoozed. Use Snooze on a message to hide it until you need it.</p>'}`);
      m.el.onclick = guard(async (e) => { const b = e.target.closest('[data-un]'); if (!b) return; await api('/inbox/unsnooze', 'POST', { id: +b.dataset.un }); m.close(); toast('Back in your inbox'); loadList(true, true); });
    }
    function settingsModal() {
      const u = ui(), accs = imapAccs;
      const sel = (id, opts, v) => `<select id="${id}" data-nodraft>${opts.map(([a, b]) => `<option value="${a}" ${String(a) === String(v) ? 'selected' : ''}>${b}</option>`).join('')}</select>`;
      const m = modal(`<h2>Inbox settings</h2><div class="tabs" id="st-tabs" role="tablist">${[['look', 'Look'], ['read', 'Reading'], ['check', 'New mail'], ['keys', 'Keyboard'], ['acc', 'Mailboxes']].map(([k, l], i) => `<button role="tab" class="tab ${i ? '' : 'on'}" data-st="${k}">${l}</button>`).join('')}</div>
        <div data-pane="look"><div class="two"><div class="field"><label>Layout</label>${sel('st-layout', [['right', 'Reading pane on the right'], ['bottom', 'Reading pane below the list'], ['list', 'List only (open a message full width)']], u.layout)}</div><div class="field"><label>Row height</label>${sel('st-density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], u.density)}</div></div>
          <label class="mx-opt"><input type="checkbox" id="st-prev" ${u.previews ? 'checked' : ''}> Show the first words of each message under its subject</label><label class="mx-opt"><input type="checkbox" id="st-group" ${u.group ? 'checked' : ''}> Group messages of the same conversation into one row</label></div>
        <div data-pane="read" hidden><div class="field"><label>Mark a message as read</label>${sel('st-mark', [['now', 'As soon as I open it'], ['3s', 'After I have had it open for 3 seconds'], ['never', 'Only when I say so']], u.markRead)}</div>
          <div class="field"><label>Pictures from the internet</label>${sel('st-img', [['ask', 'Hidden, unless I trust the sender'], ['always', 'Always show'], ['never', 'Never show']], u.images)}<div class="hint">Pictures can tell the sender when you opened their email.</div></div>
          <div class="field"><label>The Reply button means</label>${sel('st-rep', [['reply', 'Reply to the sender'], ['all', 'Reply to everyone']], u.replyDefault)}</div>
          <div class="field"><label>After you press Send</label>${sel('st-undo', [[0, 'Send straight away'], [5, 'Wait 5 seconds so I can undo'], [10, 'Wait 10 seconds'], [30, 'Wait 30 seconds']], u.undo)}</div>
          <div class="field"><label>Senders whose pictures are always shown</label><div class="chips">${u.trusted.map((t) => `<span class="chip" data-tr="${esc(t)}" title="Remove">${esc(t)} ${icon('x', 12)}</span>`).join('') || '<span class="hint">None yet.</span>'}</div></div></div>
        <div data-pane="check" hidden><div class="field"><label>Check for new mail</label>${sel('st-ref', [[0, 'Only when I press Check for new mail'], [1, 'Every minute'], [2, 'Every 2 minutes'], [5, 'Every 5 minutes'], [10, 'Every 10 minutes']], u.refresh)}</div>
          <label class="mx-opt"><input type="checkbox" id="st-badge" ${u.badge ? 'checked' : ''}> Show the number of unread messages in the menu and the browser tab</label>
          <label class="mx-opt"><input type="checkbox" id="st-notify" ${u.notify ? 'checked' : ''}> Tell me with a desktop notification when new mail arrives while this tab is in the background</label></div>
        <div data-pane="keys" hidden><label class="mx-opt"><input type="checkbox" id="st-keys" ${u.shortcuts ? 'checked' : ''}> Use keyboard shortcuts in the inbox</label><p><button class="small" id="st-showkeys">See all shortcuts</button></p></div>
        <div data-pane="acc" hidden>${accs.length ? `<div class="field"><label>Mailbox</label><select id="st-a" data-nodraft>${accs.map((a) => `<option value="${a.id}" ${'a' + a.id === S.acc ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
          <div class="field"><label>Signature <span class="hint">(added to new messages and replies)</span></label><textarea id="st-sig" rows="4" data-nodraft maxlength="1500" placeholder="Jane Cole&#10;Acme Ltd · acme.com"></textarea></div>
          <div class="field"><label>Keep a copy of what I send in the Sent folder</label>${sel('st-sent', [['auto', 'Automatic (not for Gmail, Outlook and others that already do it)'], ['yes', 'Always'], ['no', 'Never']], 'auto')}</div>
          <p class="hint" id="st-acchint"></p>` : '<p class="hint">Add an incoming (IMAP) server to an account in Settings to read its mail here.</p>'}</div>
        <div class="row" style="margin-top:14px"><button class="primary" id="st-save">Save</button><button id="st-x">Cancel</button></div>`, { wide: true });
      $('#st-tabs', m.el).onclick = (e) => { const b = e.target.closest('[data-st]'); if (!b) return; $$('#st-tabs .tab', m.el).forEach((x) => x.classList.toggle('on', x === b)); $$('[data-pane]', m.el).forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.st; }); };
      $('#st-x', m.el).onclick = m.close; $('#st-showkeys', m.el).onclick = () => { m.close(); shortcutsHelp(); };
      m.el.addEventListener('click', (e) => { const t = e.target.closest('[data-tr]'); if (t) { setUi({ trusted: ui().trusted.filter((x) => x !== t.dataset.tr) }); t.remove(); } });
      const loadAcc = async () => { const id = $('#st-a', m.el)?.value; if (!id) return; const p = (await api('/inbox/prefs'))[id] || {}; $('#st-sig', m.el).value = p.signature || ''; $('#st-sent', m.el).value = p.save_sent || 'auto'; const a = cache.accounts.find((x) => x.id == id); $('#st-acchint', m.el).textContent = a?.auth_error ? 'This account cannot sign in: ' + a.auth_error : a?.in_error ? 'Incoming mail problem: ' + a.in_error : `Reading mail from ${a?.imap_host || ''}.`; };
      $('#st-a', m.el)?.addEventListener('change', loadAcc); loadAcc();
      $('#st-save', m.el).onclick = guard(async () => {
        const before = ui(), v = (id) => $('#' + id, m.el);
        const next = { layout: v('st-layout').value, density: v('st-density').value, previews: v('st-prev').checked, group: v('st-group').checked, markRead: v('st-mark').value, images: v('st-img').value, replyDefault: v('st-rep').value, undo: +v('st-undo').value, refresh: +v('st-ref').value, badge: v('st-badge').checked, notify: v('st-notify').checked, shortcuts: v('st-keys').checked };
        if (next.notify && !before.notify && 'Notification' in window && Notification.permission === 'default') { const r = await Notification.requestPermission(); if (r !== 'granted') { next.notify = false; toast('Notifications were not allowed in the browser.', true); } }
        setUi(next);
        const id = v('st-a')?.value; if (id) { await api('/inbox/prefs', 'PUT', { account_id: +id, signature: v('st-sig').value, save_sent: v('st-sent').value }); S.aprefs = await api('/inbox/prefs'); }
        m.close(); toast('Saved'); applyLayout(); setBadge(lastBadge);
        if (before.previews !== next.previews || before.group !== next.group) loadList(true, true); else paintList();
      });
    }

    // ----- go
    await loadFolders(); if (my !== nav()) return;
    await loadList(); if (my !== nav()) return;
    if (resume && resume.acc === S.acc && Date.now() - resume.at < 600000) { const r = resume; resume = null; if (r.folder === S.folder && S.items.some((m) => m.uid === r.uid)) openMessage(r.uid); }
    if (ui().refresh) every(() => { if (document.hidden || S.acc === 'sink' || S.loading) return; checkMail(aid(), false).then((n) => { if (n !== null) { loadFolderCounts(); if (S.folder === 'INBOX' && !S.q && !S.filter && S.page === 1 && !S.sel.size) loadList(true, true); } }); }, Math.max(1, ui().refresh) * 60000);
  };
}
