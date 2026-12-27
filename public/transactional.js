// Transactional email: delivery results, the log, templates and keys for email your own software sends.
// Everything here comes from calls the server already had: /transactional (the latest 50 sends and the last 24 hours),
// /templates, /keys (the owner only) and /settings (the public address).
import { icon } from './icons.js';
import { skeleton } from './ui.js';
import { trendChart } from './analytics.js';

const HOUR = 3600000, DAY = 86400000;
const TABS = [['activity', 'Activity'], ['templates', 'Templates'], ['keys', 'API keys'], ['send', 'Send from your software']];
const STATUS = { sent: ['sent', 'Sent'], failed: ['failed', 'Failed'], queued: ['pending', 'Sending'] };
// tags MailPilot fills in by itself, so your software does not have to send them
const OWN_TAGS = new Set(['email', 'first_name', 'last_name', 'unsubscribe_url', 'view_url', 'preferences_url', 'date', 'year']);

/** What went wrong, in plain words, and what to do about it. */
export function explain(error = '') {
  const e = String(error);
  const E = (title, what, fix, to, label) => ({ title, what, fix, to, label });
  if (/wrong username or password|\b535\b|\b534\b|invalid login|authentication|invalid credentials|signature/i.test(e)) return E('The mail service refused the sign-in', 'Your sending account’s username, password or key was not accepted, so nothing can be sent from it.', 'Open the sending account, enter the password or key again, then press Test.', '#/settings/sending', 'Open sending accounts');
  if (/could not reach|ENOTFOUND|ETIMEDOUT|ECONNE|ESOCKET|timed? ?out|network/i.test(e)) return E('The mail server could not be reached', 'MailPilot could not connect to your mail service. The internet connection, the server name or the port may be wrong.', 'Check the connection and the account’s server settings, then ask your software to send again.', '#/settings/sending', 'Open sending accounts');
  if (/5\.1\.\d|user unknown|does not exist|no such (user|mailbox|address)|recipient.{0,20}(rejected|unknown|invalid)|invalid (recipient|address)|mailbox (not found|unavailable)/i.test(e)) return E('That address does not exist', 'The receiving server says there is no mailbox with this address. It may be a typing mistake.', 'Check the spelling with the person. An address that does not exist is added to the suppression list so it is not tried again.', '#/deliverability/suppressed', 'Open the suppression list');
  if (/mailbox (is )?full|quota exceeded|over quota|5\.2\.2/i.test(e)) return E('Their mailbox is full', 'The person cannot receive email until they make room.', 'Try again later, or reach them another way.');
  if (/limit|too many|rate|quota|throttl|\b421\b|\b450\b|\b451\b|\b452\b/i.test(e)) return E('The mail service asked you to slow down', 'A sending limit was reached, or the service was busy.', 'Wait a while and send again. If it happens often, check your plan’s daily limit.');
  if (/not (been )?verified|unverified|relay|not authori[sz]ed|sender.{0,20}(rejected|denied)|sandbox/i.test(e)) return E('Your sender address is not allowed yet', 'The mail service will not send from this address or domain until you have proved it is yours.', 'Verify the sender or domain with your mail provider, then check your domain’s records.', '#/deliverability/auth', 'Check email setup');
  if (/spam|block|blacklist|denylist|policy|reputation|5\.7\.\d/i.test(e)) return E('Refused as unwanted mail', 'The receiving server’s filter turned this email away. It says nothing about whether the address exists.', 'Check your domain’s SPF, DKIM and DMARC records and the wording of the email.', '#/deliverability', 'Open Deliverability');
  return E('The email was not sent', 'The mail service refused it. Its own words are below.', 'Check the sending account with its Test button, then send again.', '#/settings/sending', 'Open sending accounts');
}

export function initTransactional(h) {
  const { $, $$, esc, toast, guard, api, modal, main, views, nav, store, dt, debounce } = h;
  const num = (n) => Number(n || 0).toLocaleString();
  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };
  const copy = async (text, what = 'Copied') => { try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Select the text and press Ctrl+C.', true); } };
  const badge = (s) => { const [c, l] = STATUS[s] || ['', s]; return `<span class="badge ${c}">${esc(l)}</span>`; };
  const tagsOf = (t) => [...new Set([...`${t.subject || ''} ${t.mode === 'text' ? t.text || '' : t.html || ''}`.matchAll(/\{\{\s*([a-z0-9_]+)\s*(?:\|[^}]*)?\}\}/gi)].map((m) => m[1].toLowerCase()))].filter((x) => !OWN_TAGS.has(x));
  const example = (tag) => (tag.endsWith('_url') ? 'https://example.com/r/1042' : /total|amount|price/.test(tag) ? '59.00' : /number|code|id$/.test(tag) ? '1042' : /name/.test(tag) ? 'Ada' : /date|time/.test(tag) ? '12 May' : 'example');
  const download = (name, rows) => {
    // a cell starting with = + - @ is read as a formula by spreadsheets
    const q = (x) => { const v = String(x ?? ''); return '"' + (/^[=+\-@]/.test(v) ? "'" + v : v).replace(/"/g, '""') + '"'; };
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  };
  const failBox = (e, retry) => `<div class="card state-error" role="alert"><h2>${icon('alert')} ${retry}</h2><p>${esc(e.message)}</p><button type="button" data-retry>${icon('refresh')} Try again</button></div>`;

  views.transactional = async (tab0) => {
    const my = nav();
    const S = { tab: TABS.some((t) => t[0] === tab0) ? tab0 : store.get('txTab', 'activity'), q: '', status: 'all', tpl: '', period: 'all', log: null, templates: null, keys: null, adminOnly: false, base: location.origin, pick: '', lang: 'curl' };
    if (!TABS.some((t) => t[0] === S.tab)) S.tab = 'activity';
    main.innerHTML = `<div class="tx"><div class="page-head"><div><h1>Transactional email</h1><p class="sub">Receipts, password resets and confirmations that your own software sends through MailPilot, one person at a time.</p></div>
      <div class="row"><button id="tx-refresh">${icon('refresh')} Refresh</button><button class="primary" id="tx-new">${icon('key')} Create API key</button></div></div>
      <div class="tabs" role="tablist" id="tx-tabs">${TABS.map(([k, l]) => `<button role="tab" class="tab ${k === S.tab ? 'on' : ''}" aria-selected="${k === S.tab}" data-t="${k}">${l}</button>`).join('')}</div>
      <div id="tx-pane" role="tabpanel">${skeleton(6)}</div></div>`;
    const pane = $('#tx-pane');
    const gone = () => my !== nav();

    const load = async () => {
      const [log, templates, keys, settings] = await Promise.all([
        api('/transactional'), api('/templates').catch(() => []),
        api('/security').catch(() => ({})).then((s) => (s.role === 'operator' ? Promise.reject(new Error('admin-only')) : api('/keys'))).catch((e) => { if (/admin-only/i.test(e.message)) { S.adminOnly = true; return []; } throw e; }),
        api('/settings').catch(() => ({})),
      ]);
      Object.assign(S, { log, templates, keys });
      if (settings.base_url) S.base = settings.base_url;
      S.base = S.base.replace(/\/$/, '');
    };
    const refresh = async () => {
      try { await load(); } catch (e) { if (gone()) return false; pane.innerHTML = failBox(e, 'The send log could not load'); return false; }
      if (gone()) return false;
      $('#tx-new').hidden = S.adminOnly;
      paint();
      return true;
    };

    // ------------------------------------------------------------ activity
    const rowsShown = () => {
      const q = S.q.toLowerCase(), from = S.period === 'all' ? 0 : Date.now() - (S.period === '24h' ? DAY : 7 * DAY);
      return S.log.rows.filter((r) => (S.status === 'all' || r.status === S.status) && (!S.tpl || r.template === S.tpl) && r.created_at >= from
        && (!q || `${r.to_email} ${r.subject} ${r.error || ''}`.toLowerCase().includes(q)));
    };
    const tplName = (ref) => (ref ? (/^\d+$/.test(ref) ? S.templates.find((t) => String(t.id) === ref)?.name || `Template ${ref}` : ref) : '');
    const table = () => {
      const box = $('#tx-table'); if (!box) return; const rows = rowsShown();
      $('#tx-count').textContent = `${num(rows.length)} of ${num(S.log.rows.length)}`;
      $('#tx-csv').disabled = !rows.length;
      box.innerHTML = rows.length ? `<div class="table-wrap"><table class="tx-log"><thead><tr><th>To</th><th>Subject</th><th class="tx-opt">Template</th><th>Status</th><th>When</th></tr></thead><tbody>${rows.map((r) => `<tr class="click" data-row="${r.id}" tabindex="0" aria-label="Details of the email to ${esc(r.to_email)}">
          <td><b>${esc(r.to_email)}</b></td><td class="tx-sub">${esc(r.subject)}${r.status === 'failed' ? `<small class="tx-why">${esc(explain(r.error).title)}</small>` : ''}</td><td class="tx-opt">${esc(tplName(r.template)) || '<span class="hint">none</span>'}</td><td>${badge(r.status)}</td><td class="tx-when" title="${esc(dt(r.created_at))}">${esc(ago(r.created_at))}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="empty">${icon('filter', 28)}<p>No email matches these filters.</p><button class="small" id="tx-clear">Clear filters</button></div>`;
    };
    const activity = () => {
      const { rows, last24h } = S.log;
      if (!rows.length) {
        pane.innerHTML = `<div class="empty">${icon('transactional', 32)}<h2>Nothing has been sent yet</h2><p>When your website or software sends a receipt or password reset through MailPilot, it appears here with its result.</p><div class="row tx-center"><button class="primary" data-goto="send">Show me how to send</button>${S.adminOnly ? '' : '<button data-goto="keys">Create an API key</button>'}</div></div>`;
        return;
      }
      const day = last24h.n || 0, failed = last24h.failed || 0;
      const latestOk = rows.filter((r) => r.status === 'sent').length, latestDone = latestOk + rows.filter((r) => r.status === 'failed').length;
      const rate = latestDone ? Math.round((latestOk / latestDone) * 1000) / 10 : null;
      const kpi = (label, value, sub, filter, bad) => `<${filter ? 'button type="button"' : 'div'} class="kpi" ${filter ? `data-filter="${filter}" title="Show these in the log"` : ''}><span>${label}</span><b class="${bad ? 'tx-bad' : ''}">${value}</b><small>${sub}</small></${filter ? 'button' : 'div'}>`;
      const names = [...new Set(rows.map((r) => r.template).filter(Boolean))];
      pane.innerHTML = `<div class="kpis">${kpi('Emails, last 24 hours', num(day), 'all requests that were logged', 'all')}${kpi('Failed, last 24 hours', num(failed), failed ? 'open one to see why' : 'nothing failed', 'failed', failed > 0)}${kpi('Success rate', rate === null ? '—' : rate + '%', `of the latest ${num(latestDone)} sends`, '')}${kpi('Latest send', esc(ago(rows[0].created_at)), esc(rows[0].to_email), '')}</div>
        <section class="dx-sec"><header><h2>Recent volume</h2><span class="hint">The latest ${num(rows.length)} sends</span></header><div id="tx-chart"></div></section>
        <section class="dx-sec"><header><h2>Send log</h2><span class="hint" id="tx-count"></span></header>
          <div class="toolbar"><input type="search" id="tx-q" placeholder="Search address, subject or error" aria-label="Search the log" value="${esc(S.q)}">
            <div class="seg" id="tx-status" role="group" aria-label="Status">${[['all', 'All'], ['sent', 'Sent'], ['failed', 'Failed'], ['queued', 'Sending']].map(([v, l]) => `<button type="button" data-s="${v}" class="${S.status === v ? 'on' : ''}" aria-pressed="${S.status === v}">${l}</button>`).join('')}</div>
            <select id="tx-tpl" aria-label="Template"><option value="">Any template</option>${names.map((n) => `<option value="${esc(n)}" ${S.tpl === n ? 'selected' : ''}>${esc(tplName(n))}</option>`).join('')}</select>
            <select id="tx-period" aria-label="Time">${[['all', 'Any time'], ['24h', 'Last 24 hours'], ['7d', 'Last 7 days']].map(([v, l]) => `<option value="${v}" ${S.period === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <span class="grow"></span><button class="small" id="tx-csv">${icon('download', 14)} Export CSV</button></div>
          <div id="tx-table"></div><p class="hint">The screen shows the latest 50 sends. MailPilot keeps the log for 90 days.</p></section>`;
      // one bar per hour when everything happened within two days, otherwise per day
      const newest = rows[0].created_at, oldest = rows[rows.length - 1].created_at, size = newest - oldest < 2 * DAY ? HOUR : DAY;
      const floor = (t) => { const d = new Date(t); if (size === DAY) d.setHours(0, 0, 0, 0); else d.setMinutes(0, 0, 0); return d.getTime(); };
      const end = floor(Date.now()), count = Math.min(90, Math.max(size === DAY ? 14 : 24, Math.round((end - floor(oldest)) / size) + 1));
      const buckets = Array.from({ length: count }, (_, i) => ({ t: floor(end - (count - 1 - i) * size + (size === DAY ? 12 * HOUR : 0)), sent: 0, failed: 0 }));
      for (const r of rows) { const b = buckets.find((x) => x.t === floor(r.created_at)); if (b && b[r.status] !== undefined) b[r.status]++; }
      trendChart($('#tx-chart'), { rows: buckets, bars: true, height: 160, series: [{ key: 'sent', label: 'Sent', color: 'var(--brand)' }, { key: 'failed', label: 'Failed', color: 'var(--err)' }],
        label: (t, long) => (size === DAY ? new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}) }) : new Date(t).toLocaleString([], { hour: 'numeric', ...(long ? { day: 'numeric', month: 'short' } : {}) })) });
      table();
    };

    // ------------------------------------------------------------ one email, opened beside the log
    const drawer = (r) => {
      const x = r.status === 'failed' ? explain(r.error) : null;
      const rows = [['To', esc(r.to_email)], ['Subject', esc(r.subject)], ['Template', esc(tplName(r.template)) || 'None (subject and content sent by your software)'], ['Time', esc(dt(r.created_at))], ['Log number', num(r.id)]];
      const m = modal(`<div class="dx-drawhead"><h2>${esc(r.to_email)}</h2><button class="ghost icon small" data-x>${icon('x', 16, 'Close')}</button></div>
        <p>${badge(r.status)}</p>
        ${x ? `<div class="tx-explain"><h3>${icon('alert')} ${esc(x.title)}</h3><p>${esc(x.what)}</p><p><b>What to do:</b> ${esc(x.fix)}</p>${x.to ? `<a class="btn small" href="${x.to}" data-x-link>${esc(x.label)}</a>` : ''}</div>
          <h3 class="mh">What the mail service said</h3><pre class="code tx-raw">${esc(r.error || 'No message was given.')}</pre>`
        : r.status === 'sent' ? '<p class="hint">Your mail service accepted this email. Transactional email has no open or click tracking, so MailPilot cannot tell whether it was read.</p>' : '<p class="hint">MailPilot has not had an answer from the mail service yet. Press Refresh in a moment.</p>'}
        <dl class="tx-dl">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
        <div class="row"><button data-copy-to>${icon('copy', 14)} Copy address</button><button data-copy-all>${icon('copy', 14)} Copy details</button></div>`);
      m.el.parentElement.classList.add('drawer');
      $('[data-x]', m.el).onclick = m.close;
      $('[data-x-link]', m.el)?.addEventListener('click', m.close);
      $('[data-copy-to]', m.el).onclick = () => copy(r.to_email);
      $('[data-copy-all]', m.el).onclick = () => copy(`To: ${r.to_email}\nSubject: ${r.subject}\nStatus: ${r.status}\nTime: ${dt(r.created_at)}\nLog number: ${r.id}${r.error ? '\nError: ' + r.error : ''}`);
      $('[data-x]', m.el).focus();
    };

    // ------------------------------------------------------------ templates
    const templates = () => {
      const used = (t) => S.log.rows.filter((r) => r.template === String(t.id) || r.template.toLowerCase() === t.name.slice(0, 80).toLowerCase()).length;
      pane.innerHTML = S.templates.length ? `<div class="toolbar"><input type="search" id="tx-tq" placeholder="Search templates" aria-label="Search templates"><span class="grow"></span><a class="btn" href="#/templates">${icon('templates')} Edit on the Templates page</a></div>
        <div class="table-wrap"><table class="tx-tpls"><thead><tr><th>Template</th><th class="tx-opt">Values your software sends</th><th class="n tx-opt">In latest sends</th><th></th></tr></thead><tbody>${S.templates.map((t) => { const tags = tagsOf(t); return `<tr data-name="${esc(`${t.name} ${t.subject}`.toLowerCase())}"><td><b>${esc(t.name)}</b><small>${esc(t.subject) || 'No subject: your software must send one'}</small></td><td class="tx-opt">${tags.length ? tags.map((x) => `<code>${esc(x)}</code>`).join(' ') : '<span class="hint">none</span>'}</td><td class="n tx-opt">${num(used(t))}</td><td class="tx-act"><button class="small" data-use="${t.id}">${icon('code', 14)} Send example</button></td></tr>`; }).join('')}</tbody></table></div>
        <p class="hint">Any saved template can be sent. Write <code>{{order_number}}</code> in it where a value goes. No unsubscribe footer is added and nothing is tracked.</p>`
        : `<div class="empty">${icon('templates', 32)}<h2>No saved templates yet</h2><p>Save an email on the Templates page, then send it by name from your software. You can also send your own subject and content without a template.</p><a class="btn primary" href="#/templates">Open Templates</a></div>`;
    };

    // ------------------------------------------------------------ API keys (the owner only, like Settings)
    const keys = () => {
      if (S.adminOnly) { pane.innerHTML = `<div class="empty">${icon('key', 32)}<h2>Only the MailPilot owner can manage keys</h2><p>A key lets software send email and add contacts, so it is kept with the owner. Ask them to create one for you.</p></div>`; return; }
      pane.innerHTML = S.keys.length ? `<div class="table-wrap"><table><thead><tr><th>Name</th><th>Key starts with</th><th class="tx-opt">Created</th><th>Last used</th><th></th></tr></thead><tbody>${S.keys.map((k) => `<tr><td><b>${esc(k.name)}</b></td><td><code>${esc(k.prefix)}…</code></td><td class="tx-opt">${esc(dt(k.created_at))}</td><td>${k.last_used ? esc(dt(k.last_used)) : '<span class="hint">never</span>'}</td><td class="tx-act"><button class="small danger" data-revoke="${k.id}">Revoke</button></td></tr>`).join('')}</tbody></table></div>
        <p class="hint">These are the same keys as in Settings, Integrations. Each belongs to this client only, and also works for adding contacts. Keep them on your server, never in a web page.</p>`
        : `<div class="empty">${icon('key', 32)}<h2>No API keys yet</h2><p>A key is the password your website or software uses to send through MailPilot.</p><button class="primary" data-newkey>Create API key</button></div>`;
    };
    const newKey = () => {
      const m = modal(`<h2>Create API key</h2><p class="hint">Name it after what will use it, so you know what to revoke later.</p><div class="field"><label for="tx-kname">Name</label><input id="tx-kname" data-nodraft maxlength="60" placeholder="For example: Online shop"></div><div class="row"><button class="primary" data-ok>Create key</button><button data-x>Cancel</button></div>`);
      const input = $('#tx-kname', m.el);
      const create = guard(async () => {
        const btn = $('[data-ok]', m.el); if (btn.disabled) return; btn.disabled = true;
        let r; try { r = await api('/keys', 'POST', { name: input.value }); } finally { btn.disabled = false; }
        m.close();
        const done = modal(`<h2>Your new key</h2><p>Copy it now. <b>For your safety it is shown only this once.</b> If you lose it, revoke it and make another.</p><div class="row"><input readonly value="${esc(r.key)}" class="tx-key" aria-label="API key"><button class="primary" data-ok>${icon('copy', 14)} Copy</button></div><div class="row tx-gap"><button data-x>Done</button></div>`);
        $('[data-ok]', done.el).onclick = () => copy(r.key, 'Key copied'); $('[data-x]', done.el).onclick = done.close;
        await refresh();
      });
      $('[data-ok]', m.el).onclick = create; $('[data-x]', m.el).onclick = m.close;
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } };
      input.focus();
    };

    // ------------------------------------------------------------ how to send
    const snippet = () => {
      const t = S.templates.find((x) => String(x.id) === String(S.pick));
      const body = t ? { to: 'ada@example.com', template: t.name, ...(tagsOf(t).length ? { data: Object.fromEntries(tagsOf(t).map((x) => [x, example(x)])) } : {}), ...(t.subject ? {} : { subject: 'Your receipt' }) }
        : { to: 'ada@example.com', subject: 'Your receipt', text: 'Hi Ada, thank you for order 1042.' };
      const json = JSON.stringify(body, null, 2), url = `${S.base}/api/v1/send`;
      if (S.lang === 'js') return `// on your server (Node 18 or newer). Keep the key out of web pages.\nconst res = await fetch(${JSON.stringify(url)}, {\n  method: 'POST',\n  headers: {\n    'Authorization': 'Bearer ' + process.env.MAILPILOT_KEY,\n    'Content-Type': 'application/json'\n  },\n  body: JSON.stringify(${json.replace(/\n/g, '\n  ')})\n});\nconsole.log(res.status, await res.json());`;
      return `curl -X POST ${url} \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '${json.replace(/'/g, "'\\''")}'`;
    };
    const send = () => {
      pane.innerHTML = `<div class="tx-how"><div><section class="dx-sec"><header><h2>Send one email</h2></header>
          <div class="toolbar"><select id="tx-pick" aria-label="Template for the example"><option value="">Without a template</option>${S.templates.map((t) => `<option value="${t.id}" ${String(t.id) === String(S.pick) ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
            <div class="seg" id="tx-lang" role="group" aria-label="Language">${[['curl', 'curl'], ['js', 'JavaScript']].map(([v, l]) => `<button type="button" data-l="${v}" class="${S.lang === v ? 'on' : ''}" aria-pressed="${S.lang === v}">${l}</button>`).join('')}</div>
            <span class="grow"></span><button class="small" id="tx-copy">${icon('copy', 14)} Copy</button></div>
          <pre class="code" id="tx-code" tabindex="0"></pre>
          <p class="hint">Replace <code>YOUR_KEY</code> with an API key. ${/localhost|127\.0\.0\.1/.test(S.base) ? 'This address only works on this computer. To send from a website elsewhere, set your <a href="#/settings/general">public web address</a> first.' : ''}</p></section>
          <section class="dx-sec"><header><h2>If the request is refused</h2></header><p class="hint">The answer has an <code>error</code> in plain words. Requests refused before sending are not in the log.</p>
          <div class="table-wrap"><table><thead><tr><th>Code</th><th>Meaning</th></tr></thead><tbody>${[[400, 'Something is missing or badly written, such as the address or the subject.'], [401, 'The key is missing, wrong or revoked.'], [404, 'No template or sending account has that name.'], [409, 'That address bounced, complained or was erased, or there is no working sending account.'], [413, 'The email is too large.'], [429, 'More than 120 requests in a minute with one key.'], [502, 'The mail service refused it. It appears in the log as Failed.']].map(([c, t]) => `<tr><td><code>${c}</code></td><td>${t}</td></tr>`).join('')}</tbody></table></div></section></div>
        <aside><section class="dx-sec"><header><h2>What you can send</h2></header><dl class="tx-dl tx-fields">${[['to', 'One email address. Required.'], ['template', 'Name or number of a saved template.'], ['data', 'Your values for the {{tags}}. Names ending in _url must be web addresses.'], ['subject, html, text', 'Instead of a template, or to replace its subject.'], ['account', 'Which sending account, by name or number.'], ['from', 'One of that account’s From addresses.'], ['reply_to', 'Where replies go.'], ['headers', 'Extra headers, for example {"X-Order": "1042"}.'], ['idempotency_key', 'Repeat it on a retry and the email is never sent twice within a day.']].map(([k, v]) => `<div><dt><code>${k}</code></dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>
          <p class="hint">Transactional email has no unsubscribe footer and no tracking. It reaches people who unsubscribed from your newsletters, and it does not add anyone to your contacts. It does not reach addresses that bounced or complained.</p></aside></div>`;
      $('#tx-code').textContent = snippet();
    };

    const P = { activity, templates, keys, send };
    function paint() { P[S.tab](); }
    const show = (t) => { S.tab = t; store.set('txTab', t); $$('#tx-tabs .tab').forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-selected', b.dataset.t === t); }); if (S.log) paint(); };

    $('#tx-tabs').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) show(b.dataset.t); };
    $('#tx-refresh').onclick = guard(async () => { if (await refresh()) toast('Updated'); });
    $('#tx-new').onclick = newKey;
    const search = debounce(() => table(), 150);
    pane.addEventListener('input', (e) => {
      if (e.target.id === 'tx-q') { S.q = e.target.value.trim(); search(); }
      if (e.target.id === 'tx-tq') { const q = e.target.value.trim().toLowerCase(); $$('.tx-tpls tbody tr', pane).forEach((r) => { r.hidden = !r.dataset.name.includes(q); }); }
    });
    pane.addEventListener('change', (e) => {
      if (e.target.id === 'tx-tpl') { S.tpl = e.target.value; table(); }
      if (e.target.id === 'tx-period') { S.period = e.target.value; table(); }
      if (e.target.id === 'tx-pick') { S.pick = e.target.value; $('#tx-code').textContent = snippet(); }
    });
    const setStatus = (v) => { S.status = v; $$('#tx-status button').forEach((b) => { b.classList.toggle('on', b.dataset.s === v); b.setAttribute('aria-pressed', b.dataset.s === v); }); table(); };
    pane.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[data-row]')) { e.preventDefault(); e.target.click(); } });
    pane.addEventListener('click', guard(async (e) => {
      const t = e.target;
      if (t.closest('[data-retry]')) { pane.innerHTML = skeleton(6); return refresh(); }
      const row = t.closest('tr[data-row]'); if (row) return drawer(S.log.rows.find((r) => String(r.id) === row.dataset.row));
      const st = t.closest('#tx-status [data-s]'); if (st) return setStatus(st.dataset.s);
      const k = t.closest('[data-filter]'); if (k) { if (k.dataset.filter) { S.period = '24h'; $('#tx-period').value = '24h'; setStatus(k.dataset.filter); $('#tx-table').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } return; }
      if (t.closest('#tx-clear')) { Object.assign(S, { q: '', status: 'all', tpl: '', period: 'all' }); return activity(); }
      if (t.closest('#tx-csv')) return download('transactional-log.csv', [['Time', 'To', 'Subject', 'Template', 'Status', 'Error'], ...rowsShown().map((r) => [new Date(r.created_at).toISOString(), r.to_email, r.subject, tplName(r.template), r.status, r.error || ''])]);
      const go_ = t.closest('[data-goto]'); if (go_) return show(go_.dataset.goto);
      const use = t.closest('[data-use]'); if (use) { S.pick = use.dataset.use; return show('send'); }
      const l = t.closest('[data-l]'); if (l) { S.lang = l.dataset.l; $$('#tx-lang button').forEach((b) => { b.classList.toggle('on', b === l); b.setAttribute('aria-pressed', b === l); }); $('#tx-code').textContent = snippet(); return; }
      if (t.closest('#tx-copy')) return copy(snippet());
      if (t.closest('[data-newkey]')) return newKey();
      const rv = t.closest('[data-revoke]'); if (rv) { const key = S.keys.find((x) => String(x.id) === rv.dataset.revoke); if (!confirm(`Revoke the key “${key.name}”? Anything using it will stop working immediately.`)) return; await api('/keys/' + key.id, 'DELETE'); toast('Key revoked'); await refresh(); }
    }));

    await refresh();
  };
}
