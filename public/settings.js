// Settings hub: every setting in the product in one place, grouped, with search.
// The older cards (accounts, security, Google sign-in, connections, hosting…) are sorted into the groups; new cards add notifications,
// campaign defaults, appearance, privacy and help.

import { icon } from './icons.js';

export function initSettings(h) {
  const { $, $$, esc, toast, guard, api, main, store, cache, dt, route, go, applyTheme, getTheme } = h;

  const CATS = [['general', 'settings', 'General', 'Your details, alerts and look'], ['sending', 'send', 'Sending', 'Sending accounts, defaults for new campaigns and bounce reports'], ['security', 'deliverability', 'Security & access', 'Passwords, sign-in, operators and the activity log'], ['connect', 'key', 'Integrations', 'AI, API keys and webhooks'],
    ['data', 'eye', 'Data & privacy', 'Locations, tracking and signup protection'], ['hosting', 'external', 'Hosting & backup', 'Going online, backups and running in the background'], ['help', 'help', 'Help & about', 'Shortcuts, tour and diagnostics']];
  // which group each card belongs to, and the order inside the page
  const PLACE = [['Language of public pages', 'general'], ['Look of public pages', 'general'], ['Compliance & tracking', 'general'], ['Email header & footer', 'general'], ['Notifications', 'general'], ['Appearance', 'general'], ['Sending accounts', 'sending'], ['Campaign defaults', 'sending'], ['Web version and public archive', 'sending'], ['Copy to the client (Bcc)', 'sending'], ['Bounce & complaint webhooks', 'sending'],
    ['Security', 'security'], ['Sign in with Google', 'security'], ['Two-step sign-in', 'security'], ['Operators (limited access)', 'security'], ['Activity log', 'security'], ['AI writing help', 'connect'], ['Connect other tools', 'connect'], ['Privacy & tracking', 'data'], ['Signup protection and privacy', 'data'], ['Locations', 'data'], ['Go online (hosting)', 'hosting'], ['Run in the background (Windows)', 'hosting'],
    ['Help & shortcuts', 'help'], ['About & diagnostics', 'help']];
  const catOf = (title) => PLACE.find((p) => p[0] === title)?.[1] || 'general';
  const rank = (title) => { const i = PLACE.findIndex((p) => p[0] === title); return i < 0 ? 999 : i; };

  // ---------------------------------------------------------------- density (applies everywhere, from the first page)
  const density = () => store.get('density', 'comfortable');
  const applyDensity = (d = density()) => { document.documentElement.dataset.density = d === 'compact' ? 'compact' : 'comfortable'; };
  applyDensity();

  const card = (title, html) => { const el = document.createElement('div'); el.className = 'card'; el.innerHTML = `<h2>${esc(title)}</h2>${html}`; return el; };

  // ---------------------------------------------------------------- the new cards
  async function notificationsCard() {
    if ((await api('/security')).role === 'operator') return document.createElement('template'); // where alerts go is the owner's choice
    const n = await api('/notifications'), el = card('Notifications', '');
    const KINDS = [['login', 'A sending account cannot sign in', 'The wrong password stops your campaigns, so you will want to know at once.'], ['approval', 'A client answers an approval request', 'They approved, or asked for changes.'], ['paused', 'A campaign pauses itself', 'Too many bounces or spam complaints (see Deliverability).'], ['finished', 'A campaign finishes sending', 'A short summary: how many were sent and how many bounced.']];
    el.insertAdjacentHTML('beforeend', `<p class="hint" style="margin-top:-6px">MailPilot emails you from one of this client’s working sending accounts.</p>
      <div class="field"><label>Email me at</label><input id="nt-to" data-nodraft value="${esc(n.alert_email)}" placeholder="you@example.com" maxlength="120"></div>
      ${KINDS.map(([k, t, d]) => `<label class="mx-opt" style="align-items:flex-start"><input type="checkbox" data-k="${k}" ${n.kinds[k] ? 'checked' : ''}><span><b>${t}</b><br><small class="hint">${d}</small></span></label>`).join('')}
      <p class="hint">New entries on a signup form are set per form (in the form’s Alerts section).</p>
      <div class="row"><button class="primary" id="nt-save">Save</button><button id="nt-test">Send a test alert</button><span class="hint" id="nt-st" role="status"></span></div>`);
    const body = () => ({ alert_email: $('#nt-to', el).value, kinds: Object.fromEntries($$('[data-k]', el).map((c) => [c.dataset.k, c.checked])) });
    $('#nt-save', el).onclick = guard(async () => { await api('/notifications', 'PUT', body()); toast('Saved'); });
    $('#nt-test', el).onclick = guard(async () => { await api('/notifications', 'PUT', body()); $('#nt-st', el).textContent = 'Sending…'; const r = await api('/notifications/test', 'POST'); $('#nt-st', el).textContent = ''; toast(r.message, !r.ok); });
    return el;
  }
  async function defaultsCard() {
    const d = await api('/defaults'), el = card('Campaign defaults', ''), accs = cache.accounts.filter((a) => a.type !== 'sink');
    el.insertAdjacentHTML('beforeend', `<p class="hint" style="margin-top:-6px">What every <b>new</b> campaign starts with. You can still change each one. Campaigns you already made are not touched.</p>
      <div class="field"><label>Send from</label><select id="df-acc" data-nodraft><option value="">The first account</option>${cache.accounts.map((a) => `<option value="${a.id}" ${a.id === d.account_id ? 'selected' : ''}>${esc(a.name)}${a.type === 'sink' ? ' (test)' : ''}</option>`).join('')}</select></div>
      <label class="mx-opt"><input type="checkbox" id="df-o" ${d.track_opens ? 'checked' : ''}> Track opens <small class="hint">(a tiny hidden picture; some mail apps always report an open)</small></label>
      <label class="mx-opt"><input type="checkbox" id="df-c" ${d.track_clicks ? 'checked' : ''}> Track clicks</label>
      <label class="mx-opt"><input type="checkbox" id="df-u" ${d.utm_on ? 'checked' : ''}> Add campaign tags to links so your website analytics can tell where visits came from</label>
      <div class="two" id="df-ut" ${d.utm_on ? '' : 'hidden'}><div class="field"><label>Source</label><input id="df-us" data-nodraft value="${esc(d.utm_source)}" placeholder="newsletter" maxlength="40"></div><div class="field"><label>Medium</label><input id="df-um" data-nodraft value="${esc(d.utm_medium)}" placeholder="email" maxlength="40"></div></div>
      <div class="field"><label>Replies go to</label><select id="df-rm" data-nodraft><option value="" ${d.reply_mode === '' ? 'selected' : ''}>The sending account</option><option value="custom" ${d.reply_mode === 'custom' ? 'selected' : ''}>Another address</option><option value="none" ${d.reply_mode === 'none' ? 'selected' : ''}>Nobody (no-reply email)</option></select></div>
      <div class="field" id="df-rt" ${d.reply_mode === 'custom' ? '' : 'hidden'}><label>Reply address</label><input id="df-ra" data-nodraft value="${esc(d.reply_to)}" placeholder="support@yourbusiness.com" maxlength="200"></div>
      <div class="row"><button class="primary" id="df-save">Save defaults</button></div>${accs.length ? '' : '<p class="hint">Add a real sending account first to choose one here.</p>'}`);
    $('#df-u', el).onchange = (e) => { $('#df-ut', el).hidden = !e.target.checked; };
    $('#df-rm', el).onchange = (e) => { $('#df-rt', el).hidden = e.target.value !== 'custom'; };
    $('#df-save', el).onclick = guard(async () => { await api('/defaults', 'PUT', { account_id: +$('#df-acc', el).value || null, track_opens: $('#df-o', el).checked, track_clicks: $('#df-c', el).checked, utm_on: $('#df-u', el).checked, utm_source: $('#df-us', el).value, utm_medium: $('#df-um', el).value, reply_mode: $('#df-rm', el).value, reply_to: $('#df-ra', el).value }); toast('Saved. New campaigns will start like this.'); });
    return el;
  }
  async function bccCard() {
    if ((await api('/security')).role === 'operator') return document.createElement('template'); // the admin's to set
    const b = await api('/bcc'), el = card('Copy to the client (Bcc)', '');
    el.insertAdjacentHTML('beforeend', `<p class="hint" style="margin-top:-6px">Send the client a hidden copy (Bcc) of the emails you send for them, so they can see exactly what went out. Recipients never see these addresses.</p>
      <label class="mx-opt"><input type="checkbox" id="bc-on" ${b.enabled ? 'checked' : ''}> <b>Bcc the client on emails I send</b></label>
      <div id="bc-body">
        <div class="field"><label>Send the copies to <span class="hint">(up to 5 addresses, separated by commas)</span></label><input id="bc-to" data-nodraft maxlength="400" value="${esc(b.emails.join(', '))}" placeholder="client@theirbusiness.com"></div>
        <div class="two"><div class="field"><label>Which emails</label><select id="bc-sc" data-nodraft><option value="all" ${b.scope === 'all' ? 'selected' : ''}>Every email sent</option><option value="sample" ${b.scope === 'sample' ? 'selected' : ''}>Only the first few of each campaign</option></select></div>
          <div class="field" id="bc-sw" ${b.scope === 'sample' ? '' : 'hidden'}><label>How many</label><select id="bc-n" data-nodraft>${[1, 3, 5, 10].map((n) => `<option value="${n}" ${b.sample === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
        <label class="mx-opt"><input type="checkbox" id="bc-c" ${b.campaigns ? 'checked' : ''}> Campaigns</label>
        <label class="mx-opt"><input type="checkbox" id="bc-a" ${b.automations ? 'checked' : ''}> Automations</label>
        <p class="hint">Good to know: a copy is the exact email sent to that person, including their own unsubscribe link, so ask the client not to click it. “Every email” doubles your sending count and uses up your daily limit faster; “first few” is usually enough as proof. Personal replies and form confirmations are not copied.</p>
        ${b.last_error ? `<p class="hint st-err">The last copy was refused (${esc(b.last_error.message)}), so that email went out without it. Check the address.</p>` : ''}
      </div>
      <div class="row"><button class="primary" id="bc-save">Save</button></div>`);
    const dim = () => { $('#bc-body', el).style.opacity = $('#bc-on', el).checked ? '' : '.8'; };
    $('#bc-on', el).onchange = dim; dim();
    $('#bc-sc', el).onchange = (e) => { $('#bc-sw', el).hidden = e.target.value !== 'sample'; };
    $('#bc-save', el).onclick = guard(async () => { await api('/bcc', 'PUT', { enabled: $('#bc-on', el).checked, emails: $('#bc-to', el).value, scope: $('#bc-sc', el).value, sample: +$('#bc-n', el).value, campaigns: $('#bc-c', el).checked, automations: $('#bc-a', el).checked }); toast('Saved'); });
    return el;
  }
  // ---------------------------------------------------------------- the AI service that helps with writing (admin only)
  async function aiCard() {
    if ((await api('/security')).role === 'operator') return document.createElement('template'); // nothing to show
    let A = await api('/ai');
    const el = card('AI writing help', `<p class="hint" style="margin-top:-6px">Use a key from Claude, DeepSeek, OpenAI or another AI service to suggest subject lines and draft or tidy emails. Only the words you are writing are sent, never your contacts. The provider charges your account for each use. This setting is shared by all clients.</p>
      <div class="field"><label>Provider</label><select id="ai-p" data-nodraft>${A.providers.map((p) => `<option value="${p.provider}">${esc(p.label)}</option>`).join('')}</select></div>
      <div class="field" id="ai-bw"><label>API address <span class="hint">(from the service’s documentation; it must accept the OpenAI chat format)</span></label><input id="ai-b" data-nodraft placeholder="https://api.example.com/v1"></div>
      <div class="field"><label>API key <span class="hint" id="ai-kh"></span></label><input id="ai-k" type="password" data-nodraft autocomplete="new-password"></div>
      <div class="field"><label>Model</label><div class="row" style="gap:6px;flex-wrap:nowrap"><input id="ai-m" data-nodraft list="ai-ml" style="flex:1;min-width:0" placeholder="The model’s name, as the provider writes it"><button type="button" id="ai-l">List models</button></div><datalist id="ai-ml"></datalist></div>
      <div class="row"><button class="primary" id="ai-s">Save and use this</button><button id="ai-x">Remove this key</button><span class="hint" id="ai-st" role="status"></span></div>`);
    const sel = $('#ai-p', el), cur = () => A.providers.find((p) => p.provider === sel.value);
    const show = () => {
      const p = cur();
      $('#ai-bw', el).hidden = p.provider !== 'custom'; $('#ai-b', el).value = p.provider === 'custom' ? p.baseUrl : '';
      $('#ai-k', el).value = ''; $('#ai-k', el).placeholder = p.hasKey ? '•••••••• saved' : 'Paste the key';
      $('#ai-kh', el).textContent = p.keys ? `(from ${p.keys})` : '';
      $('#ai-m', el).value = p.model; $('#ai-ml', el).innerHTML = '';
      $('#ai-x', el).hidden = !p.hasKey;
      const on = A.providers.find((x) => x.provider === A.provider);
      $('#ai-st', el).textContent = on.ready ? `In use now: ${on.label} (${on.model})` : 'Not set up yet.';
    };
    const body = (extra) => ({ provider: sel.value, baseUrl: $('#ai-b', el).value, key: $('#ai-k', el).value, model: $('#ai-m', el).value, ...extra });
    const save = async (extra) => { A = await api('/ai', 'PUT', body(extra)); show(); };
    sel.value = A.provider; sel.onchange = show; show();
    $('#ai-s', el).onclick = guard(async () => { await save(); toast(cur().ready ? 'Saved' : 'Saved. Add a key and a model to start using it.'); });
    $('#ai-x', el).onclick = guard(async () => { await save({ removeKey: true, key: '' }); toast('Key removed'); });
    $('#ai-l', el).onclick = guard(async () => {
      await save();
      const r = await api('/ai/models', 'POST', { provider: sel.value });
      $('#ai-ml', el).innerHTML = r.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
      $('#ai-st', el).textContent = r.models.length ? `${r.models.length} models found. Click in the Model box to choose one.` : 'No models listed. Type the name yourself.';
      const m = $('#ai-m', el); m.value = ''; m.focus();
    });
    return el;
  }

  async function footerCard() {
    const R = await api('/email-frame'), el = card('Email header & footer', '');
    const H = R.frame.header, F = R.frame.footer, U = R.footer, brand = R.brand;
    const SW = [['website', 'Website', 'https://yourbusiness.com'], ['facebook', 'Facebook', 'https://facebook.com/yourpage'], ['instagram', 'Instagram', 'https://instagram.com/yourhandle'], ['x', 'X', 'https://x.com/yourhandle'], ['linkedin', 'LinkedIn', 'https://linkedin.com/company/you'], ['youtube', 'YouTube', 'https://youtube.com/@you'], ['tiktok', 'TikTok', 'https://tiktok.com/@you'], ['whatsapp', 'WhatsApp', 'https://wa.me/234…']];
    const M = { header: { mode: H.mode, html: H.html, image_path: H.image_path, image_url: H.image_url, image_alt: H.image_alt, image_link: H.image_link, image_width: H.image_width, info: null }, footer: { mode: F.mode, html: F.html, image_path: F.image_path, image_url: F.image_url, image_alt: F.image_alt, image_link: F.image_link, image_width: F.image_width, info: null } };
    const REC = { header: 'about <b>1200 × 250 px</b> (it is shown 600 px wide, so this stays sharp on phones)', footer: 'about <b>1200 × 300 px</b> (it is shown 600 px wide, so this stays sharp on phones)' };
    const modes = (k, simple) => `<div class="seg st-mode" data-k="${k}" role="group" aria-label="How to build the ${k}">${[['built', simple], ['html', `${icon('code', 14)} Your own HTML`], ['image', `${icon('image', 14)} Upload a picture`]].map(([v, l]) => `<button type="button" data-m="${v}" class="${M[k].mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const imgPane = (k) => `<div class="st-img" data-k="${k}"><p class="hint" style="margin:0 0 8px">Use a picture that is ${REC[k]}. PNG, JPG, GIF or WebP, ideally under 200 KB. It is saved on this server and linked from your emails, so it needs your public address to show for recipients.</p>
      <div class="row" style="gap:8px;align-items:center"><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" data-up="${k}"><button class="small ghost" type="button" data-rmimg="${k}" ${M[k].image_url ? '' : 'hidden'}>Remove picture</button></div>
      <div class="st-imgnote" data-note="${k}"></div><div data-thumb="${k}" style="margin:8px 0"></div>
      <div class="two"><div class="field"><label>Describe the picture <span class="hint">(shown if images are blocked)</span></label><input data-ia="${k}" data-nodraft maxlength="120" value="${esc(M[k].image_alt)}" placeholder="e.g. Brand Bakery: fresh bread daily"></div><div class="field"><label>Where it links to <span class="hint">(optional)</span></label><input data-il="${k}" data-nodraft maxlength="300" value="${esc(M[k].image_link)}" placeholder="https://yourbusiness.com"></div></div>
      <div class="field"><label>Show it this wide</label><select data-iw="${k}" data-nodraft>${[[600, 'Full width (600 px)'], [500, '500 px'], [400, '400 px'], [300, '300 px'], [250, '250 px'], [200, '200 px (a logo)'], [150, '150 px (a small logo)']].map(([v, l]) => `<option value="${v}" ${M[k].image_width === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div>`;
    const htmlPane = (k) => `<div class="st-html" data-k="${k}"><p class="hint" style="margin:0 0 6px">Paste the HTML for the ${k}. Use simple, email-safe HTML (tables, inline styles; images need full web addresses). Scripts are removed. You can use tags like <code>{{first_name|there}}</code>${k === 'footer' ? ' and <code>{{unsubscribe_url}}</code> (if you include the unsubscribe link yourself, no second one is added)' : ''}.</p><textarea data-ht="${k}" data-nodraft rows="8" spellcheck="false" style="font-family:ui-monospace,Consolas,monospace;font-size:13px" placeholder="${k === 'footer' ? '<p style=&quot;text-align:center;font-size:12px&quot;>Thanks for reading!<br><a href=&quot;{{unsubscribe_url}}&quot;>Unsubscribe</a></p>' : '<div style=&quot;text-align:center&quot;>…</div>'}">${esc(M[k].html)}</textarea>${k === 'footer' ? '<div class="row" style="margin-top:6px"><button class="small" type="button" data-insunsub>Insert the unsubscribe link</button></div>' : ''}</div>`;
    el.insertAdjacentHTML('beforeend', `<p class="hint" style="margin-top:-6px">What goes at the top and the bottom of your emails. Each part can be switched on or off here for all emails, and again for each campaign while you write it. Build each one the simple way, with your own HTML, or with a picture you upload.</p>
      <div class="st-sub"><label class="mx-opt"><input type="checkbox" id="fh-on" ${H.enabled ? 'checked' : ''}> <b>Header</b> <small class="hint" id="fh-hint"></small></label>
        <div id="fh-body">${modes('header', 'Logo and text')}
          <div class="st-pane" data-k="header" data-m="built"><div class="two"><div class="field"><label>Logo</label><label class="mx-opt" style="margin:0"><input type="checkbox" id="fh-lg" ${H.show_logo ? 'checked' : ''}> Show my logo ${brand.logo_url ? '<small class="hint">(from your brand)</small>' : '<small class="hint">(add one below, or in Templates → Your brand)</small>'}</label></div>
            <div class="field"><label>Logo address <span class="hint">(optional, replaces the brand logo)</span></label><input id="fh-lu" data-nodraft maxlength="300" value="${esc(H.logo_url)}" placeholder="https://yoursite.com/logo.png"></div></div>
          <label class="mx-opt"><input type="checkbox" id="fh-nm" ${H.show_name ? 'checked' : ''}> Show my business name when there is no logo <small class="hint">(${brand.name ? esc(brand.name) : 'set it in Templates → Your brand'})</small></label>
          <div class="field"><label>Tagline <span class="hint">(optional)</span></label><input id="fh-tg" data-nodraft maxlength="120" value="${esc(H.tagline)}" placeholder="e.g. Fresh bread, delivered daily"></div>
          <div class="two"><div class="field"><label>Alignment</label><select id="fh-al" data-nodraft><option value="center" ${H.align === 'center' ? 'selected' : ''}>Centred</option><option value="left" ${H.align === 'left' ? 'selected' : ''}>Left</option></select></div><div class="field"><label>Text colour</label><input type="color" id="fh-co" data-nodraft value="${esc(H.color)}" style="width:64px;height:36px;padding:2px"></div></div>
          <div class="row" style="gap:14px"><label class="mx-opt" style="margin:0"><input type="checkbox" id="fh-bgon" ${H.bg ? 'checked' : ''}> Background colour</label><input type="color" id="fh-bg" aria-label="Header background colour" data-nodraft value="${esc(H.bg || '#f3f4f6')}" style="width:64px;height:34px;padding:2px"><label class="mx-opt" style="margin:0"><input type="checkbox" id="fh-dv" ${H.divider ? 'checked' : ''}> Line under it</label></div></div>
          <div class="st-pane" data-k="header" data-m="html">${htmlPane('header')}</div><div class="st-pane" data-k="header" data-m="image">${imgPane('header')}</div></div></div>
      <div class="st-sub"><label class="mx-opt"><input type="checkbox" id="ff-on" ${F.enabled ? 'checked' : ''}> <b>Footer details</b> <small class="hint" id="ff-hint"></small></label>
        <div id="ff-body">${modes('footer', 'Message and links')}
          <div class="st-pane" data-k="footer" data-m="built"><div class="field"><label>A message <span class="hint">(optional)</span></label><input id="ff-ms" data-nodraft maxlength="240" value="${esc(F.message)}" placeholder="e.g. Thank you for being part of our community."></div>
          <div class="field"><label>Social and web links <span class="hint">(fill in the ones you use)</span></label><div class="st-soc">${SW.map(([k, l, ph]) => `<label><span>${l}</span><input data-so="${k}" data-nodraft maxlength="300" value="${esc(F.social[k])}" placeholder="${ph}"></label>`).join('')}</div></div>
          <div class="field"><label>Legal line <span class="hint">(optional)</span></label><input id="ff-lg" data-nodraft maxlength="200" value="${esc(F.legal)}" placeholder="e.g. Acme Ltd, registered in Nigeria, RC 123456"></div>
          <div class="two"><div class="field"><label>Privacy policy link</label><input id="ff-pr" data-nodraft maxlength="300" value="${esc(F.privacy_url)}" placeholder="https://yoursite.com/privacy"></div><div class="field"><label>Terms link</label><input id="ff-tm" data-nodraft maxlength="300" value="${esc(F.terms_url)}" placeholder="https://yoursite.com/terms"></div></div></div>
          <div class="st-pane" data-k="footer" data-m="html">${htmlPane('footer')}</div><div class="st-pane" data-k="footer" data-m="image">${imgPane('footer')}</div>
          <div class="row" style="gap:14px;margin-top:8px"><label class="mx-opt" style="margin:0"><input type="checkbox" id="ff-bgon" ${F.bg ? 'checked' : ''}> Background colour</label><input type="color" id="ff-bg" aria-label="Footer background colour" data-nodraft value="${esc(F.bg || '#f3f4f6')}" style="width:64px;height:34px;padding:2px"></div></div></div>
      <div class="st-sub"><b>Unsubscribe link and address</b> <small class="hint">always included in marketing emails (the law requires it)</small>
        <div class="field" style="margin-top:8px"><label>Line above the link</label><input id="ft-in" data-nodraft maxlength="200" value="${esc(U.intro)}" placeholder="You are receiving this email because you subscribed to our list."></div>
        <div class="two"><div class="field"><label>Wording of the link</label><input id="ft-lk" data-nodraft maxlength="40" value="${esc(U.link_text)}" placeholder="Unsubscribe"></div><div class="field"><label>Alignment</label><select id="ft-al" data-nodraft><option value="center" ${U.align === 'center' ? 'selected' : ''}>Centred</option><option value="left" ${U.align === 'left' ? 'selected' : ''}>Left</option></select></div></div>
        <div class="two"><div class="field"><label>Text size</label><select id="ft-sz" data-nodraft>${[11, 12, 13, 14, 16].map((n) => `<option value="${n}" ${U.size === n ? 'selected' : ''}>${n} px${n === 12 ? ' (usual)' : ''}</option>`).join('')}</select></div><div class="field"><label>Colour</label><input type="color" id="ft-co" data-nodraft value="${esc(U.color)}" style="width:64px;height:36px;padding:2px"></div></div>
        <label class="mx-opt"><input type="checkbox" id="ft-ad" ${U.show_address ? 'checked' : ''}> Show my business address <small class="hint">(set in Your details above)</small></label>
        <div class="row"><code>{{unsubscribe_url}}</code><button class="small" id="ft-cp" type="button">Copy</button><span class="hint">Put this tag in a button or link anywhere in an email to place the link yourself.</span></div></div>
      <div class="field"><label>How an email will look</label><div class="row" style="gap:6px;margin-bottom:6px"><label class="mx-opt" style="margin:0"><input type="checkbox" id="pv-h" checked> with header</label><label class="mx-opt" style="margin:0"><input type="checkbox" id="pv-f" checked> with footer details</label></div><iframe id="ft-pv" class="ft-frame" sandbox title="Preview of the header and footer"></iframe></div>
      <div class="row"><button class="primary" id="ft-save">Save</button><button id="ft-reset" class="ghost">Back to the usual</button></div>`);

    // ----- the three ways to build each part
    const showPanes = () => { for (const p of $$('.st-pane', el)) p.hidden = M[p.dataset.k].mode !== p.dataset.m; for (const g of $$('.st-mode', el)) $$('[data-m]', g).forEach((b) => b.classList.toggle('on', b.dataset.m === M[g.dataset.k].mode)); };
    const sizeNote = (k) => {
      const m = M[k], box = $(`[data-note="${k}"]`, el), th = $(`[data-thumb="${k}"]`, el), rm = $(`[data-rmimg="${k}"]`, el);
      rm.hidden = !m.image_url; th.innerHTML = m.image_url ? `<img src="${esc(m.image_url)}" alt="" style="max-width:100%;max-height:120px;border:1px solid var(--line);border-radius:6px;background:#fff">` : '';
      const i = m.info; if (!i) { box.innerHTML = m.image_url ? '<span class="hint">Saved picture.</span>' : ''; return; }
      const w = [], ratio = i.width ? i.height / i.width : 0, kb = Math.round(i.size / 1024);
      if (i.width && i.width < 600) w.push(`It is only ${i.width} px wide, so it will look blurry. Use at least 600 px wide (1200 px is ideal).`);
      if (i.width > 2400) w.push(`It is ${i.width} px wide, far more than needed. Resize it to about 1200 px wide so the email stays light.`);
      if (i.height && ratio > 0.6) w.push(`It is ${i.width} × ${i.height} px, quite tall for a ${k}. It pushes your message down. Aim for about 1200 × ${k === 'header' ? 250 : 300}.`);
      if (kb > 300) w.push(`It weighs ${kb} KB. Compress it under 200 KB so it loads quickly.`);
      box.innerHTML = w.length ? w.map((t) => `<div class="st-warn">${icon('alert', 14)} ${esc(t)}</div>`).join('') : `<div class="st-ok">${icon('check', 14)} ${i.width} × ${i.height} px, ${kb} KB. A good size.</div>`;
    };
    const upload = async (k, file) => {
      if (!file) return;
      if (!/^image\/(png|jpeg|gif|webp)$/.test(file.type)) return toast('Please choose a PNG, JPG, GIF or WebP picture.', true);
      const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => no(new Error('Could not read that file.')); r.readAsDataURL(file); });
      const im = await api('/images', 'POST', { name: file.name, type: file.type, data });
      Object.assign(M[k], { image_path: im.path, image_url: im.url, info: { width: im.width, height: im.height, size: im.size } }); sizeNote(k); preview();
    };
    const read = () => ({
      header: { ...assetOf('header'), enabled: $('#fh-on', el).checked, show_logo: $('#fh-lg', el).checked, logo_url: $('#fh-lu', el).value, show_name: $('#fh-nm', el).checked, tagline: $('#fh-tg', el).value, align: $('#fh-al', el).value, color: $('#fh-co', el).value, bg: $('#fh-bgon', el).checked ? $('#fh-bg', el).value : '', divider: $('#fh-dv', el).checked },
      footer: { ...assetOf('footer'), enabled: $('#ff-on', el).checked, bg: $('#ff-bgon', el).checked ? $('#ff-bg', el).value : '', message: $('#ff-ms', el).value, legal: $('#ff-lg', el).value, privacy_url: $('#ff-pr', el).value, terms_url: $('#ff-tm', el).value, social: Object.fromEntries($$('[data-so]', el).map((i) => [i.dataset.so, i.value])) },
      unsubscribe: { intro: $('#ft-in', el).value, link_text: $('#ft-lk', el).value, align: $('#ft-al', el).value, size: +$('#ft-sz', el).value, color: $('#ft-co', el).value, show_address: $('#ft-ad', el).checked },
    });
    const assetOf = (k) => { const m = M[k]; return { mode: m.mode, html: $(`[data-ht="${k}"]`, el).value, image_path: m.image_path, image_url: m.image_url, image_alt: $(`[data-ia="${k}"]`, el).value, image_link: $(`[data-il="${k}"]`, el).value, image_width: +$(`[data-iw="${k}"]`, el).value }; };
    const dim = () => { const hv = $('#fh-on', el).checked, fv = $('#ff-on', el).checked; $('#fh-body', el).style.opacity = hv ? '' : '.5'; $('#ff-body', el).style.opacity = fv ? '' : '.5'; $('#fh-hint', el).textContent = hv ? 'shown on emails by default' : 'hidden by default (you can still switch it on for a campaign)'; $('#ff-hint', el).textContent = fv ? 'shown on emails by default' : 'hidden by default (you can still switch it on for a campaign)'; };
    const preview = h.debounce(async () => { const d = read(); try { const r = await api('/email-frame/preview', 'POST', { header: d.header, footer: d.footer, unsubscribe: d.unsubscribe, show_header: $('#pv-h', el).checked, show_footer: $('#pv-f', el).checked }); const f = $('#ft-pv', el); if (f) f.srcdoc = r.html; } catch { /* keep the last preview */ } }, 250);
    showPanes(); ['header', 'footer'].forEach(sizeNote); dim(); preview();
    el.addEventListener('input', () => { dim(); preview(); }); el.addEventListener('change', (e) => { if (e.target.dataset.up) return; dim(); preview(); });
    el.addEventListener('click', guard(async (e) => {
      const mb = e.target.closest('.st-mode [data-m]'); if (mb) { M[mb.closest('.st-mode').dataset.k].mode = mb.dataset.m; showPanes(); return preview(); }
      const rm = e.target.closest('[data-rmimg]'); if (rm) { Object.assign(M[rm.dataset.rmimg], { image_path: '', image_url: '', info: null }); sizeNote(rm.dataset.rmimg); return preview(); }
      if (e.target.closest('[data-insunsub]')) { const t = $('[data-ht="footer"]', el), a = t.selectionStart ?? t.value.length; t.setRangeText('<a href="{{unsubscribe_url}}">Unsubscribe</a>', a, t.selectionEnd ?? a, 'end'); t.focus(); preview(); }
    }));
    el.addEventListener('change', guard(async (e) => { const f = e.target.closest('[data-up]'); if (f) { await upload(f.dataset.up, f.files[0]); f.value = ''; } }));
    $('#ft-cp', el).onclick = async () => { try { await navigator.clipboard.writeText('{{unsubscribe_url}}'); toast('Copied'); } catch { toast('Select it and press Ctrl+C.', true); } };
    $('#ft-save', el).onclick = guard(async () => { const d = read(); await api('/email-frame', 'PUT', { header: d.header, footer: d.footer, unsubscribe: d.unsubscribe }); toast('Saved. Every email sent from now on uses it.'); });
    $('#ft-reset', el).onclick = guard(async () => {
      if (!confirm('Clear the header and footer details and go back to the usual wording?')) return;
      const blank = { mode: 'built', html: '', image_path: '', image_url: '', image_alt: '', image_link: '', image_width: 600 };
      await api('/email-frame', 'PUT', { header: { ...blank, enabled: true, show_logo: true, logo_url: '', show_name: true, tagline: '', align: 'center', color: '#1f2937', bg: '', divider: true }, footer: { ...blank, enabled: true, bg: '', message: '', legal: '', privacy_url: '', terms_url: '', social: Object.fromEntries(SW.map(([k]) => [k, ''])) }, unsubscribe: { intro: '', link_text: 'Unsubscribe', align: 'center', size: 12, color: '#777777', show_address: true } });
      toast('Back to the usual'); route();
    });
    return el;
  }
  function appearanceCard() {
    const el = card('Appearance', `<p class="hint" style="margin-top:-6px">These apply to you, on this device.</p>
      <div class="field"><label>Theme</label><div class="seg" id="ap-th">${[['auto', 'auto', 'Match my device'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']].map(([k, i, l]) => `<button data-v="${k}" class="${getTheme() === k ? 'on' : ''}">${icon(i, 14)} ${l}</button>`).join('')}</div></div>
      <div class="field"><label>Spacing</label><div class="seg" id="ap-de">${[['comfortable', 'Comfortable'], ['compact', 'Compact (more on screen)']].map(([k, l]) => `<button data-v="${k}" class="${density() === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`);
    $('#ap-th', el).onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; applyTheme(b.dataset.v); $$('#ap-th button', el).forEach((x) => x.classList.toggle('on', x === b)); };
    $('#ap-de', el).onclick = (e) => { const b = e.target.closest('[data-v]'); if (!b) return; store.set('density', b.dataset.v); applyDensity(b.dataset.v); $$('#ap-de button', el).forEach((x) => x.classList.toggle('on', x === b)); };
    return el;
  }
  function privacyCard() {
    return card('Privacy & tracking', `<ul class="hint" style="line-height:1.7;margin-top:-4px"><li><b>IP addresses are not stored</b> when people open or click. A country or city is worked out from the address at that moment and the address is thrown away. The one exception is a signup form: if you switch on <i>Keep the network address of each signup</i> under <a href="#" data-goset="data">Signup protection and privacy</a>, it is kept as proof of consent. It is off unless you turn it on.</li>
      <li><b>Open and click tracking</b> is chosen per campaign, and its starting point is in <a href="#" data-goset="sending">Campaign defaults</a>.</li>
      <li><b>Unsubscribe and bounces</b> are always honoured: contacts on the suppression list are skipped by every campaign, import and form (see <a href="#/deliverability/suppressed">Deliverability</a>).</li>
      <li><b>Passwords</b> for your sending accounts are encrypted on disk. See <a href="#" data-goset="hosting">Hosting &amp; backup</a>.</li>
      <li><b>Agreement:</b> signup forms can ask subscribers to tick a box, and the wording and date are saved on the contact.</li></ul>
      <div class="row"><a class="btn" href="#/contacts">Export or manage contacts</a><a class="btn" href="#/deliverability/settings">Safety settings</a></div>`);
  }
  function helpCard() {
    const K = (a, b) => `<tr><td>${a.map((k) => `<kbd>${esc(k)}</kbd>`).join(' ')}</td><td>${esc(b)}</td></tr>`;
    const el = card('Help & shortcuts', `<div class="row" style="margin-top:-4px"><button id="hp-tour">${icon('play', 14)} Take the product tour again</button><button id="hp-search">${icon('search', 14)} Open quick search</button></div>
      <table class="mx-keys" style="margin-top:10px"><tr><th>Anywhere</th><th></th></tr>${K(['Ctrl', 'K'], 'Quick search: jump to any page, campaign, contact or client')}${K(['Esc'], 'Close the window you are in (your typing is kept)')}
      <tr><th>Inbox</th><th></th></tr>${K(['j', 'k'], 'Next / previous message')}${K(['e'], 'Archive')}${K(['r', 'a', 'f'], 'Reply, reply all, forward')}${K(['c'], 'Write a new message')}${K(['?'], 'All inbox shortcuts')}
      <tr><th>Calendar</th><th></th></tr>${K(['t'], 'Go to today')}${K(['m', 'w', 'l'], 'Month, week, list view')}${K(['n'], 'Add a note')}</table>`);
    $('#hp-tour', el).onclick = () => window.startMailPilotTour?.();
    $('#hp-search', el).onclick = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
    return el;
  }
  async function aboutCard() {
    const el = card('About & diagnostics', '<p class="hint">Loading…</p>');
    const d = await api('/diagnostics');
    const rows = [['MailPilot', d.version], ['Running on', `${d.platform} · Node ${d.node}`], ['Running for', d.uptime], ['Data folder', d.data_dir], ['Data size', `${d.data_mb} MB`], ['Clients', d.clients], ['Contacts (all clients)', d.contacts.toLocaleString()], ['Emails waiting to send', d.queued.toLocaleString()], ['Sent in the last 24 hours', d.sent_24h.toLocaleString()],
      ['Public address', d.public_url + (d.public_ok ? '' : ' (this computer only)')], ['Sign-in protection', d.protected ? 'On' : 'Off (this computer only)'], ['Passwords encrypted', d.encrypted ? 'Yes' : 'No'], ['Latest backup', d.backup_last || 'none yet'], ['Time zone', d.timezone]];
    el.innerHTML = `<h2>About &amp; diagnostics</h2><table style="max-width:640px">${rows.map(([k, v]) => `<tr><td style="width:220px"><b>${esc(k)}</b></td><td>${esc(String(v))}</td></tr>`).join('')}</table>
      <div class="row" style="margin-top:12px"><button id="ab-copy">Copy these details</button><span class="hint">Handy if you ask someone for help. It contains no passwords or contact details.</span></div>
      <p class="hint">MailPilot by Jayworks Consulting (jayworksconsulting@gmail.com). Free software under the GNU AGPL v3.${d.source_url ? ` <a href="${esc(d.source_url)}" target="_blank" rel="noreferrer">Source code</a>` : ''}</p>`;
    $('#ab-copy', el).onclick = async () => { try { await navigator.clipboard.writeText(rows.map(([k, v]) => `${k}: ${v}`).join('\n')); toast('Copied'); } catch { toast('Select the text and press Ctrl+C.', true); } };
    return el;
  }

  // ---------------------------------------------------------------- put the cards where they belong
  function mount(op) {
    const sub = main.querySelector('.sub'); if (sub) sub.textContent = 'Everything that controls how MailPilot works for this client, in one place.';
    // the tour points at "Add account", and someone with no account yet needs it first: open Sending for them
    const fallback = document.getElementById('tour') || !cache.accounts.length ? 'sending' : store.get('settingsCat', 'general');
    let cur = CATS.some((c) => c[0] === op) ? op : document.getElementById('tour') ? 'sending' : fallback;
    if (op === 'edit') cur = 'sending';
    const root = document.createElement('div'); root.className = 'st';
    root.innerHTML = `<aside class="st-nav"><input type="search" id="st-q" data-nodraft placeholder="Search settings" aria-label="Search settings"><nav id="st-cats" aria-label="Settings groups"></nav></aside><section class="st-body"><header class="st-head"><h2 id="st-title"></h2><p id="st-desc"></p></header><div id="st-empty" class="empty" hidden></div><div id="st-cards"></div></section>`;
    (sub || main.querySelector('h1')).after(root);
    const holder = $('#st-cards', root); let q = '';
    const badge = (id) => (id === 'sending' && cache.accounts.some((a) => a.auth_error) ? ' <span class="dv-n" title="An account cannot sign in">!</span>' : '');
    const paintNav = () => {
      $('#st-cats', root).innerHTML = CATS.map(([id, ic, name]) => `<button class="st-cat ${!q && id === cur ? 'on' : ''}" data-c="${id}" aria-current="${!q && id === cur}">${icon(ic)}<span>${name}</span>${badge(id)}</button>`).join('');
      const c = CATS.find((x) => x[0] === cur);
      $('#st-title', root).textContent = q ? 'Search results' : c[2]; $('#st-desc', root).textContent = q ? `Settings that mention “${q}”` : c[3];
    };
    const apply = () => {
      let shown = 0;
      for (const el of holder.children) {
        const hit = q ? el.textContent.toLowerCase().includes(q) : el.dataset.cat === cur;
        el.hidden = !hit; if (hit) shown++;
        el.querySelector('.st-tag')?.remove();
        if (q && hit) { const t = document.createElement('div'); t.className = 'st-tag hint'; t.textContent = CATS.find((c) => c[0] === el.dataset.cat)?.[2] || ''; el.prepend(t); }
      }
      const empty = $('#st-empty', root);
      empty.hidden = !!shown;
      if (!shown) empty.innerHTML = q ? `${icon('search', 28)}<p>No setting matches that. Try another word, such as <i>password</i>, <i>backup</i>, <i>address</i> or <i>webhook</i>.</p>`
        : `${icon('info', 28)}<p>Nothing to show here yet. Some settings are only for the MailPilot owner.</p>`;
    };
    const place = (el) => { const t = (el.querySelector('h2')?.textContent || '').trim().replace(/\s+(On|Off)$/, ''); el.dataset.cat = catOf(t); el.dataset.rank = rank(t); if (t === 'Connect other tools' && !el.querySelector('.st-tx')) el.insertAdjacentHTML('afterbegin', `<a class="st-tx" href="#/transactional">Transactional email screen ${icon('chevronRight', 12)}</a>`); holder.append(el); [...holder.children].sort((a, b) => a.dataset.rank - b.dataset.rank).forEach((n) => holder.append(n)); apply(); };
    const sweep = () => { for (const el of [...main.children]) if (el.classList?.contains('card') && el !== root) place(el); };
    sweep();
    const obs = new MutationObserver(() => { if (!/^#\/settings/.test(location.hash)) return obs.disconnect(); sweep(); });
    obs.observe(main, { childList: true });
    paintNav();
    $('#st-cats', root).onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; cur = b.dataset.c; q = ''; $('#st-q', root).value = ''; store.set('settingsCat', cur); history.replaceState(null, '', '#/settings/' + cur); paintNav(); apply(); window.scrollTo(0, 0); };
    $('#st-q', root).oninput = (e) => { q = e.target.value.trim().toLowerCase(); paintNav(); apply(); };
    root.addEventListener('click', (e) => { const g = e.target.closest('[data-goset]'); if (g) { e.preventDefault(); cur = g.dataset.goset; q = ''; $('#st-q', root).value = ''; paintNav(); apply(); window.scrollTo(0, 0); } });
    // the cards that are new
    const add = async (fn) => { try { place(await fn()); } catch { /* one card failing must not hide the rest */ } };
    add(footerCard); add(aiCard); add(notificationsCard); add(defaultsCard); add(bccCard); place(appearanceCard()); place(privacyCard()); place(helpCard()); add(aboutCard);
    void route; void go; void dt;
  }
  return { mount };
}
