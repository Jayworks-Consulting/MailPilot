// Texts: SMS and WhatsApp campaigns next to email.
// Only people who said yes to texts on that channel are ever texted, every marketing text carries "Reply STOP", and nothing goes out at night.
import { textTips } from './copychecks.js';
import { icon } from './icons.js';

export function initTexts(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, views, nav, cache, every } = h;

  const CH = { sms: 'SMS', whatsapp: 'WhatsApp' };
  const ST = { draft: 'Draft', scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent', cancelled: 'Cancelled' };
  const when = (t) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const debounce = (fn, ms = 350) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const badge = (s) => `<span class="badge ${esc(s)}">${ST[s] || esc(s)}</span>`;
  const tile = (v, l) => `<div class="kpi"><span>${l}</span><b>${v}</b></div>`;

  // ------------------------------------------------------------ list
  views.texts = async () => {
    const my = nav(), [list, set] = await Promise.all([api('/texts/campaigns'), api('/texts/settings')]);
    if (my !== nav()) return;
    const ready = set.ready.sms || set.ready.whatsapp;
    const whenLine = (c) => (c.sent_at ? 'Sent ' + when(c.sent_at) : c.scheduled_at ? 'Goes out ' + when(c.scheduled_at) : 'Created ' + when(c.created_at));
    main.innerHTML = `<div class="page-head"><div><h1>Texts</h1><p class="sub">Send SMS and WhatsApp messages to people who agreed to receive them. Email consent does not count: each person must say yes to texts, and <b>Reply STOP</b> is added for you.</p></div>
      <div class="row"><button type="button" class="adm" id="tx-setup">${icon('settings', 14)} Setup</button><button type="button" id="tx-test">${icon('send', 14)} Send a test</button><button type="button" class="primary" id="tx-new">${icon('plus')} New text campaign</button></div></div>
      ${set.provider === 'test' ? `<div class="tx-note" role="status">${icon('alert')} <div><b>Test mode.</b> Nothing is really sent yet: messages are only recorded so you can try everything. Open <b>Setup</b> and add your Twilio, Termii or Kudi SMS details to send for real.</div></div>` : ''}
      ${list.length ? `<div class="table-wrap tx-list"><table><thead><tr><th>Campaign</th><th>Status</th><th>Channel</th><th class="num">People</th><th class="num">Delivered</th><th class="num">Failed</th><th>When</th></tr></thead><tbody>${list.map((c) => `<tr class="tx-row" data-open="${c.id}"><td class="tx-main"><a href="#/text/${c.id}">${esc(c.name)}</a><div class="hint">${esc((c.body || (c.content_sid ? '(WhatsApp template)' : '')).slice(0, 90))}</div></td><td>${badge(c.status)}</td><td>${CH[c.channel]}</td>
        <td class="num">${c.total || '–'}</td><td class="num">${c.total ? c.counts.delivered || 0 : '–'}</td><td class="num">${c.total ? c.counts.failed || 0 : '–'}</td><td class="hint">${whenLine(c)}</td></tr>`).join('')}</tbody></table></div>`
        : `<div class="card empty">${icon('texts', 32)}<h2>Reach people where they read first</h2><p>A short text is read within minutes. Add a phone number to a contact, tick that they agreed to texts, then write your message.${ready ? '' : ' Start in test mode: nothing is sent until you add a provider.'}</p><button type="button" class="primary" id="tx-new2">${icon('plus')} New text campaign</button></div>`}`;
    const mk = guard(async () => { const r = await api('/texts/campaigns', 'POST', { name: 'New text campaign', channel: 'sms', body: '' }); go('#/text/' + r.id); });
    $('#tx-new')?.addEventListener('click', mk); $('#tx-new2')?.addEventListener('click', mk);
    $('#tx-setup').onclick = setupModal; $('#tx-test').onclick = testModal;
    $$('.tx-row').forEach((r) => r.addEventListener('click', (e) => { if (!e.target.closest('a')) go('#/text/' + r.dataset.open); }));
  };

  // ------------------------------------------------------------ one campaign
  views.text = async (id) => {
    const my = nav();
    let c = await api('/texts/campaigns/' + id);
    if (my !== nav()) return;
    const editable = ['draft', 'scheduled'].includes(c.status);
    const aud = c.audience || {}; aud.lists ||= []; aud.segments ||= [];
    const render = () => {
      main.innerHTML = `<div class="page-head"><div><h1>${esc(c.name)}</h1><p class="sub">${badge(c.status)} ${CH[c.channel]}</p></div>
        <div class="row">${editable ? `<button type="button" id="t-save">Save</button><button type="button" id="t-later">${icon('clock', 14)} Schedule…</button><button type="button" class="primary" id="t-send">${icon('send', 14)} Send now</button>` : ''}${['sending', 'scheduled'].includes(c.status) ? '<button type="button" class="danger" id="t-cancel">Cancel sending</button>' : ''}${c.status !== 'sending' ? `<button type="button" class="ghost icon danger" id="t-del" aria-label="Delete" title="Delete">${icon('trash')}</button>` : ''}</div></div>
      ${c.total ? `<div class="kpis">${tile(c.total, 'people')}${tile(c.counts.delivered || 0, 'delivered')}${tile(c.counts.sent || 0, 'sent')}${tile(c.counts.queued || 0, 'waiting')}${tile(c.counts.failed || 0, 'failed')}${tile(c.parts, 'messages billed')}</div>` : ''}
      <div class="cw-cols"><div class="cw-main"><section class="cw-panel"><div class="two"><div class="field"><label>Name <span class="hint">(only you see it)</span></label><input id="t-name" value="${esc(c.name)}" ${editable ? '' : 'disabled'}></div>
        <div class="field"><label>Channel</label><select id="t-ch" ${editable ? '' : 'disabled'}>${Object.entries(CH).map(([k, v]) => `<option value="${k}" ${c.channel === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
        <div class="field"><label>Message <span class="hint">(use {{first_name}} and other merge fields)</span></label><textarea id="t-body" rows="5" maxlength="1600" ${editable ? '' : 'disabled'} placeholder="Hi {{first_name}}, our sale starts Friday. Show this text in store for 10% off.">${esc(c.body)}</textarea>
          <div class="hint" id="t-count"></div></div>
        <div id="t-wa" style="display:${c.channel === 'whatsapp' ? 'block' : 'none'}"><div class="hint" style="margin-bottom:6px">WhatsApp only lets a business start a conversation with an <b>approved template</b>. Paste the Content SID of the template you made in Twilio (it starts with HX). Leave it empty to send the message above as plain text, which works only for people who wrote to you in the last 24 hours.</div>
          <div class="two"><div class="field"><label>Template Content SID</label><input id="t-sid" value="${esc(c.content_sid)}" placeholder="HXxxxxxxxx" ${editable ? '' : 'disabled'}></div>
          <div class="field"><label>Template values <span class="hint">(JSON, merge fields allowed)</span></label><input id="t-vars" value="${esc(c.content_vars)}" placeholder='{"1":"{{first_name}}"}' ${editable ? '' : 'disabled'}></div></div></div></section>
      <section class="cw-panel"><h2>Who gets it</h2>
        ${cache.lists.length ? `<div class="chips" id="t-lists">${cache.lists.map((l) => `<button type="button" class="chip ${aud.lists.includes(l.id) ? 'on' : ''}" aria-pressed="${aud.lists.includes(l.id)}" data-id="${l.id}" ${editable ? '' : 'disabled'}>${esc(l.name)}</button>`).join('')}</div>` : '<p class="hint">Make a list on the Contacts page first.</p>'}
        ${cache.segments.length ? `<div class="hint" style="margin-top:10px">Or segments:</div><div class="chips" id="t-segs">${cache.segments.map((s) => `<button type="button" class="chip ${aud.segments.includes(s.id) ? 'on' : ''}" aria-pressed="${aud.segments.includes(s.id)}" data-id="${s.id}" ${editable ? '' : 'disabled'}>${esc(s.name)}</button>`).join('')}</div>` : ''}
        <label class="cw-all tx-all"><input type="checkbox" id="t-all" ${aud.all ? 'checked' : ''} ${editable ? '' : 'disabled'}> Everyone</label></section></div>
      <aside class="cw-side"><div class="cw-panel"><span class="cw-label">Audience</span><div id="t-aud" aria-live="polite"><span class="hint">Counting…</span></div></div></aside></div>
      ${c.recent?.length ? `<h2 class="cr-h">Latest messages</h2><div class="table-wrap"><table><thead><tr><th>Number</th><th>Status</th><th>Detail</th></tr></thead><tbody>${c.recent.map((m) => `<tr><td>${esc(m.phone)}</td><td><span class="badge ${esc(m.status)}">${esc(m.status)}</span></td><td class="hint">${esc(m.error || '')}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
      wire();
    };
    const collect = () => ({ name: $('#t-name').value, channel: $('#t-ch').value, body: $('#t-body').value, content_sid: $('#t-sid').value, content_vars: $('#t-vars').value, audience: aud });
    const refreshCount = debounce(guard(async () => {
      const p = await api('/texts/preview', 'POST', { body: $('#t-body').value, channel: $('#t-ch').value });
      $('#t-count').innerHTML = `${p.length} characters · <b>${p.parts}</b> message${p.parts === 1 ? '' : 's'} per person${p.encoding === 'unicode' ? ' (an emoji or accented letter makes each message shorter)' : ''}. Reads, with the opt-out line: <i style="white-space:pre-wrap">${esc(p.text)}</i>${textTips($('#t-body').value, [document.querySelector('.ws-name b')?.textContent]).map((t) => `<br>Tip: ${esc(t)}`).join('')}`;
    }));
    const refreshAud = debounce(guard(async () => {
      const a = await api('/texts/audience', 'POST', { audience: aud, channel: $('#t-ch').value });
      $('#t-aud').innerHTML = `<b>${a.count}</b> ${a.count === 1 ? 'person' : 'people'} will be texted${a.of > a.count ? ` · ${a.of - a.count} left out: ${esc(a.why_text)}` : ''}${a.sample.length ? `<div class="hint">e.g. ${a.sample.map(esc).join(', ')}</div>` : ''}`;
    }));
    const wire = () => {
      refreshCount(); refreshAud();
      $('#t-body')?.addEventListener('input', refreshCount);
      $('#t-ch')?.addEventListener('change', () => { $('#t-wa').style.display = $('#t-ch').value === 'whatsapp' ? 'block' : 'none'; refreshCount(); refreshAud(); });
      const toggle = (key) => (e) => { if (!editable) return; const b = e.target.closest('[data-id]'), i = +b?.dataset.id; if (!i) return; const s = new Set(aud[key]); s.has(i) ? s.delete(i) : s.add(i); aud[key] = [...s]; b.classList.toggle('on', s.has(i)); b.setAttribute('aria-pressed', s.has(i)); refreshAud(); };
      $('#t-lists')?.addEventListener('click', toggle('lists')); $('#t-segs')?.addEventListener('click', toggle('segments'));
      $('#t-all')?.addEventListener('change', (e) => { aud.all = e.target.checked; refreshAud(); });
      const save = async () => { await api('/texts/campaigns/' + id, 'PUT', collect()); };
      $('#t-save')?.addEventListener('click', guard(async () => { await save(); toast('Saved'); }));
      $('#t-send')?.addEventListener('click', guard(async () => {
        await save();
        const a = await api('/texts/audience', 'POST', { audience: aud, channel: $('#t-ch').value });
        if (!confirm(`Send this text to ${a.count} ${a.count === 1 ? 'person' : 'people'} now?\n\nIt is billed as ${a.count} × the message count shown above, by your provider. Texts are only sent between your allowed hours, so some may wait until morning.`)) return;
        const r = await api(`/texts/campaigns/${id}/send`, 'POST', {});
        toast(r.scheduled ? 'Scheduled' : `Sending to ${r.queued} people`); views.text(id);
      }));
      $('#t-later')?.addEventListener('click', () => {
        const m = modal(`<h2>Schedule this text</h2><div class="field"><label>Send on</label><input type="datetime-local" id="sc-at"></div><div class="row"><button class="primary" id="sc-go">Schedule</button><button id="sc-x">Cancel</button></div>`);
        $('#sc-x', m.el).onclick = m.close;
        $('#sc-go', m.el).onclick = guard(async () => { const at = new Date($('#sc-at', m.el).value).getTime(); if (!at || at < Date.now() + 60000) throw new Error('Pick a time at least a minute from now.'); await save(); await api(`/texts/campaigns/${id}/send`, 'POST', { schedule_at: at }); m.close(); toast('Scheduled'); views.text(id); });
      });
      $('#t-cancel')?.addEventListener('click', guard(async () => { if (!confirm('Stop this campaign? Messages not yet sent will not go out.')) return; await api(`/texts/campaigns/${id}/cancel`, 'POST', {}); views.text(id); }));
      $('#t-del')?.addEventListener('click', guard(async () => { if (!confirm('Delete this text campaign?')) return; await api('/texts/campaigns/' + id, 'DELETE'); go('#/texts'); }));
    };
    render();
    if (c.status === 'sending') every(() => { api('/texts/campaigns/' + id).then((x) => { if (x.status !== 'sending' || x.counts.queued !== c.counts.queued) { c = x; if (my === nav()) render(); } }).catch(() => {}); }, 4000);
  };

  // ------------------------------------------------------------ setup and test
  async function setupModal() {
    if (window.__mpRole === 'operator') return toast('This is for the MailPilot owner. Ask them to do it.');
    const s = await api('/texts/settings');
    const m = modal(`<h2>Text message setup</h2>
      <div class="field"><label>Provider</label><select id="s-prov"><option value="test" ${s.provider === 'test' ? 'selected' : ''}>Test mode (nothing is sent)</option><option value="twilio" ${s.provider === 'twilio' ? 'selected' : ''}>Twilio (SMS and WhatsApp)</option><option value="termii" ${s.provider === 'termii' ? 'selected' : ''}>Termii (SMS, Nigeria and Africa)</option><option value="kudisms" ${s.provider === 'kudisms' ? 'selected' : ''}>Kudi SMS (SMS, Nigeria)</option></select></div>
      <div id="s-twilio" style="display:none"><div class="two"><div class="field"><label>Account SID</label><input id="s-sid" value="${esc(s.twilio.sid)}" placeholder="ACxxxxxxxx"></div><div class="field"><label>Auth Token</label><input id="s-tok" type="password" placeholder="${s.twilio.has_token ? 'Saved. Type to replace.' : ''}" autocomplete="off"></div></div>
        <div class="two"><div class="field"><label>SMS number</label><input id="s-smsf" value="${esc(s.twilio.sms_from)}" placeholder="+15551234567"></div><div class="field"><label>WhatsApp number</label><input id="s-waf" value="${esc(s.twilio.wa_from)}" placeholder="+15551234567"></div></div>
        <div class="field"><label>Messaging Service SID <span class="hint">(optional, instead of an SMS number)</span></label><input id="s-ms" value="${esc(s.twilio.service_sid)}"></div></div>
      <div id="s-termii" style="display:none"><div class="two"><div class="field"><label>API key</label><input id="s-key" type="password" placeholder="${s.termii.has_key ? 'Saved. Type to replace.' : ''}" autocomplete="off"></div><div class="field"><label>Sender ID</label><input id="s-sender" value="${esc(s.termii.sender_id)}"></div></div></div>
      <div id="s-kudi" style="display:none"><div class="two"><div class="field"><label>API key</label><input id="s-kkey" type="password" placeholder="${s.kudisms.has_key ? 'Saved. Type to replace.' : ''}" autocomplete="off"></div><div class="field"><label>Sender ID</label><input id="s-ksender" maxlength="11" value="${esc(s.kudisms.sender_id)}"></div></div><p class="hint">Use a <b>promotional</b> sender ID that Kudi SMS has approved. Numbers on Do-Not-Disturb are not delivered to, and Kudi SMS refunds them.</p>
        <div class="field"><button type="button" id="s-kreports">Turn on delivery reports</button> <span class="hint">Save your API key first. Needs MailPilot online. Kudi SMS keeps one address per account, so reports reach only the last client you turned this on for.</span></div></div>
      <div class="two"><div class="field"><label>Country code <span class="hint">(for numbers that start with 0)</span></label><input id="s-cc" value="${esc(s.country)}" placeholder="234"></div><div class="field"><label>Speed <span class="hint">(messages per minute)</span></label><input id="s-pm" type="number" min="5" max="600" value="${s.per_minute}"></div></div>
      <div class="two"><div class="field"><label>Do not text before</label><select id="s-qs">${Array.from({ length: 24 }, (_, i) => `<option value="${i}" ${s.quiet_start === i ? 'selected' : ''}>${i}:00</option>`).join('')}</select></div><div class="field"><label>Do not text after</label><select id="s-qe">${Array.from({ length: 24 }, (_, i) => i + 1).map((i) => `<option value="${i}" ${s.quiet_end === i ? 'selected' : ''}>${i}:00</option>`).join('')}</select></div></div>
      <div class="hint" id="s-twhook" style="margin-bottom:10px" ${s.webhook ? '' : 'hidden'}>Replies and delivery reports: in Twilio, set the “when a message comes in” and “status callback” address to<br><code style="user-select:all;word-break:break-all">${esc(s.webhook)}</code><br>so a reply of STOP switches that person off for you.</div>
      <div class="row"><button class="primary" id="s-save">Save</button><button id="s-x">Cancel</button></div>`);
    const show = () => { const p = $('#s-prov', m.el).value; $('#s-twilio', m.el).style.display = p === 'twilio' ? 'block' : 'none'; $('#s-termii', m.el).style.display = p === 'termii' ? 'block' : 'none'; $('#s-kudi', m.el).style.display = p === 'kudisms' ? 'block' : 'none'; $('#s-twhook', m.el).style.display = p === 'twilio' ? 'block' : 'none'; };
    $('#s-kreports', m.el).onclick = guard(async () => { await api('/texts/delivery-reports', 'POST', {}); toast('Kudi SMS will now send delivery reports'); });
    $('#s-prov', m.el).onchange = show; show();
    $('#s-x', m.el).onclick = m.close;
    $('#s-save', m.el).onclick = guard(async () => {
      await api('/texts/settings', 'PUT', { provider: $('#s-prov', m.el).value, country: $('#s-cc', m.el).value, per_minute: $('#s-pm', m.el).value, quiet_start: +$('#s-qs', m.el).value, quiet_end: +$('#s-qe', m.el).value,
        twilio: { sid: $('#s-sid', m.el).value, token: $('#s-tok', m.el).value, sms_from: $('#s-smsf', m.el).value, wa_from: $('#s-waf', m.el).value, service_sid: $('#s-ms', m.el).value }, termii: { api_key: $('#s-key', m.el).value, sender_id: $('#s-sender', m.el).value }, kudisms: { api_key: $('#s-kkey', m.el).value, sender_id: $('#s-ksender', m.el).value } });
      m.close(); toast('Saved'); views.texts();
    });
  }
  function testModal() {
    const m = modal(`<h2>Send a test text</h2><p class="sub">Goes to one number, straight away. Use your own phone.</p><div class="two"><div class="field"><label>Number</label><input id="x-to" placeholder="+2348012345678"></div><div class="field"><label>Channel</label><select id="x-ch"><option value="sms">SMS</option><option value="whatsapp">WhatsApp</option></select></div></div>
      <div class="field"><label>Message</label><textarea id="x-body" rows="3">Test message from MailPilot.</textarea></div><div class="row"><button class="primary" id="x-go">Send</button><button id="x-x">Cancel</button></div>`);
    $('#x-x', m.el).onclick = m.close;
    $('#x-go', m.el).onclick = guard(async () => { const r = await api('/texts/test', 'POST', { to: $('#x-to', m.el).value, channel: $('#x-ch', m.el).value, body: $('#x-body', m.el).value }); m.close(); toast(`Sent to ${r.to}`); });
  }
}
