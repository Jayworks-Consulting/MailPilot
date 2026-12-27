// Settings card: install, update, switch off and try the location database.
import { icon } from './icons.js';

export function renderGeoCard(h) {
  const { $, esc, api, toast, guard, main, every } = h;
  const el = document.createElement('div'); el.className = 'card'; el.id = 'geo-card';
  el.innerHTML = '<h2>Locations</h2>';   // the settings tabs sort cards by this title
  main.append(el);
  const mb = (n) => (n >= 1e6 ? Math.round(n / 1e6) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
  const when = (ms) => (ms ? new Date(ms).toLocaleDateString([], { month: 'long', year: 'numeric' }) : '');
  let st = null;

  function paint() {
    const j = st.job || {}, busy = j.state === 'downloading', pc = j.total ? Math.min(99, Math.round((j.bytes / j.total) * 100)) : 0;
    el.innerHTML = `<h2>Locations</h2>
      <p class="hint" style="margin-top:-6px">See which countries and cities your readers open from. MailPilot uses a free database file that stays on this computer. Nothing is sent to anyone, and the reader’s IP address is <b>never saved</b>, only the place.</p>
      ${st.installed ? `<div class="row" style="gap:10px;flex-wrap:wrap"><span class="badge ok">${st.cities ? 'City' : 'Country'} database installed</span><span class="hint">${esc(st.name)}${st.built ? ` · from ${esc(when(st.built))}` : ''} · ${mb(st.size)}${st.source === 'env' ? ' · file chosen by MAILPILOT_GEO_DB' : ''}</span></div>
        <label style="margin:10px 0"><input type="checkbox" id="geo-on" ${st.enabled ? 'checked' : ''}> <b>Record where readers are</b> <span class="hint">(from now on; switch off to stop)</span></label>`
        : `<div class="row"><span class="badge">Not installed</span><span class="hint">${st.error ? `<b style="color:var(--err)">${esc(st.error)}</b>` : 'Download the free database below to start.'}</span></div>`}
      ${busy ? `<div style="margin:12px 0"><div class="progress"><i style="width:${pc}%"></i></div><div class="hint" style="margin-top:4px">Downloading… ${j.total ? `${pc}% (${mb(j.bytes)} of ${mb(j.total)})` : mb(j.bytes)}. You can leave this page.</div></div>` : ''}
      ${j.state === 'error' ? `<p style="color:var(--err)"><b>${esc(j.error)}</b></p>` : ''}${j.state === 'done' && !st.installed ? '' : ''}
      ${st.source === 'env' ? '' : `<div class="row" style="margin:10px 0">
        <button class="${st.installed && st.cities ? '' : 'primary'}" data-dl="city" ${busy ? 'disabled' : ''}>${icon('download', 14)} ${st.installed && st.cities ? 'Update' : 'Download'} city database <span class="hint">(about 125 MB)</span></button>
        <button data-dl="country" ${busy ? 'disabled' : ''}>${icon('download', 14)} ${st.installed && !st.cities ? 'Update' : 'Download'} country-only <span class="hint">(about 8 MB)</span></button>
        ${st.installed ? '<button class="danger" id="geo-rm" ' + (busy ? 'disabled' : '') + '>Remove</button>' : ''}</div>`}
      <p class="hint">The <b>city</b> file shows countries, regions and cities and needs about 125 MB of disk. The <b>country-only</b> file is small, a good choice on a small server. The files are published monthly by <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">DB-IP</a>; press Update now and then to refresh. Prefer MaxMind GeoLite2? Put its .mmdb file on the server and set <code>MAILPILOT_GEO_DB</code> to its path.</p>
      ${st.installed ? `<div class="field" style="max-width:420px"><label>Try it</label><div class="row"><input id="geo-ip" placeholder="An address, e.g. 8.8.8.8" style="flex:1"><button id="geo-try">Check</button></div><div class="hint" id="geo-res"></div></div>` : ''}
      <p class="hint">Good to know: Gmail, Yahoo and Apple Mail’s privacy feature open emails through their own servers, so those readers cannot be placed. A place is approximate (usually the town, sometimes only the region). In some countries a reader’s place counts as personal data, so mention it in your privacy policy. IP geolocation by <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer">DB-IP.com</a> (CC BY 4.0).</p>`;
  }

  let wasBusy = false;
  async function refresh() {
    try { if ((await api('/security')).role === 'operator') return; st = await api('/geo'); } catch { return; }
    paint();
    const busy = st.job?.state === 'downloading';
    if (wasBusy && !busy && st.job?.state === 'done') toast('Location database installed. New opens will show where readers are.');
    wasBusy = busy;
  }
  every(() => { if (st?.job?.state === 'downloading') refresh(); }, 1500);   // stops by itself when you leave the page
  el.addEventListener('click', guard(async (e) => {
    const dl = e.target.closest('[data-dl]');
    if (dl) {
      const big = dl.dataset.dl === 'city';
      if (big && !confirm('Download the city database? It is about 125 MB and will be saved in your MailPilot data folder.')) return;
      await api('/geo/download', 'POST', { edition: dl.dataset.dl }); return refresh();
    }
    if (e.target.id === 'geo-rm') { if (!confirm('Remove the location database? Places already recorded stay, but new opens will not be placed.')) return; await api('/geo', 'DELETE'); toast('Removed'); return refresh(); }
    if (e.target.id === 'geo-try') {
      const ip = $('#geo-ip', el).value.trim(), out = $('#geo-res', el);
      try { const r = await api('/geo/lookup?ip=' + encodeURIComponent(ip)); out.textContent = r.place ? `${[r.place.city, r.place.region, r.place.country].filter(Boolean).join(', ')}` : 'No place found for that address.'; }
      catch (err) { out.innerHTML = `<b style="color:var(--err)">${esc(err.message)}</b>`; }
    }
  }));
  el.addEventListener('change', guard(async (e) => { if (e.target.id === 'geo-on') { await api('/geo/enabled', 'POST', { on: e.target.checked }); toast(e.target.checked ? 'Locations are being recorded' : 'Locations are switched off'); } }));
  refresh();
}
