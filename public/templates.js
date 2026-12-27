// Templates: a gallery of ready-made emails (B2B and B2C) shown in your brand, plus your own saved templates.
import { createMenu, createAsk, skeleton } from './ui.js';
import { icon } from './icons.js';
import { GALLERY, CATEGORIES, DEFAULT_BRAND, build, sampleFill } from './gallery.js';

export function initTemplates(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, views, nav, cache, createEditor, debounce, route } = h;
  const menu = createMenu(), ask = createAsk({ modal, esc, $ });
  const CAT = Object.fromEntries(CATEGORIES.map(([id, , name]) => [id, { name }]));
  const AUD = { b2b: 'Business (B2B)', b2c: 'Customers (B2C)', both: 'Any business' };
  const item = (ic, label) => `${icon(ic, 14)} <span>${label}</span>`;
  let BRAND = { ...DEFAULT_BRAND };
  const loadBrand = async () => { try { BRAND = { ...DEFAULT_BRAND, ...(await api('/brand')) }; } catch { /* the gallery still works with defaults */ } return BRAND; };
  const frameDoc = (html) => `<!doctype html><meta charset="utf-8"><base target="_blank"><style>body{margin:0;background:#f3f4f6}</style>${sampleFill(html)}`;
  const previewHtml = (t) => (t.mode === 'text' ? `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#f3f4f6;font-family:Arial,sans-serif"><div style="max-width:560px;margin:24px auto;background:#fff;padding:26px;border-radius:10px;white-space:pre-wrap;line-height:1.6;color:#1f2937">${esc(sampleFill(t.text))}</div></body>` : frameDoc(t.html));

  // ------------------------------------------------------------ the brand
  function brandModal(done) {
    const g = { ...BRAND }, SW = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#16a34a', '#0d9488', '#111827'];
    const m = modal(`<h2>Your brand</h2><p class="hint">Templates are built with these, so they already look like yours. Each client has its own.</p>
      <div class="two"><div class="field"><label>Business name</label><input id="br-n" data-nodraft maxlength="80" value="${esc(g.name)}"></div><div class="field"><label>Who the emails are from</label><input id="br-s" data-nodraft maxlength="80" value="${esc(g.sender)}" placeholder="e.g. Jane at Acme"></div></div>
      <div class="field"><label>Main colour</label><div class="row" style="gap:8px"><input type="color" id="br-c" data-nodraft value="${esc(g.color)}" style="width:56px;height:38px;padding:2px"><div class="chips">${SW.map((c) => `<button type="button" class="cx-sw" data-sw="${c}" style="background:${c}" aria-label="Use colour ${c}"></button>`).join('')}</div></div></div>
      <div class="two"><div class="field"><label>Logo address <span class="hint">(optional, a link to a picture)</span></label><input id="br-l" data-nodraft value="${esc(g.logo_url)}" placeholder="https://yoursite.com/logo.png" maxlength="500"></div><div class="field"><label>Website</label><input id="br-w" data-nodraft value="${esc(g.website)}" placeholder="https://yoursite.com" maxlength="500"></div></div>
      <p class="hint">Tip: upload a picture in the email builder, then copy its address here.</p>
      <div class="row" style="margin-top:12px"><button class="primary" id="br-save">Save brand</button><button id="br-x">Cancel</button></div>`);
    $('#br-x', m.el).onclick = m.close;
    $$('[data-sw]', m.el).forEach((s) => { s.onclick = () => { $('#br-c', m.el).value = s.dataset.sw; }; });
    $('#br-save', m.el).onclick = guard(async () => {
      BRAND = { ...DEFAULT_BRAND, ...(await api('/brand', 'PUT', { name: $('#br-n', m.el).value, sender: $('#br-s', m.el).value, color: $('#br-c', m.el).value, logo_url: $('#br-l', m.el).value, website: $('#br-w', m.el).value })) };
      m.close(); toast('Brand saved. Templates now use it.'); done?.();
    });
  }

  // ------------------------------------------------------------ one template, large
  function previewModal(t, actions) {
    const m = modal(`<div class="tp-pv"><div class="tp-pvl"><div class="row" style="margin-bottom:8px"><b>Preview</b><span class="grow"></span><div class="seg" id="pv-d"><button data-d="desktop" class="on">Desktop</button><button data-d="phone">Phone</button></div></div>
      <div class="tp-frame desktop" id="pv-f"><iframe sandbox title="Template preview"></iframe></div><p class="hint">Names and details are examples. Real ones fill in when you send.</p></div>
      <div class="tp-pvr"><h2 style="margin:0 0 4px">${esc(t.name)}</h2><div class="chips" style="margin-bottom:8px">${t.audience ? `<span class="chip">${AUD[t.audience]}</span>` : ''}${t.category && CAT[t.category] ? `<span class="chip">${esc(CAT[t.category].name)}</span>` : t.category ? `<span class="chip">${esc(t.category)}</span>` : ''}<span class="chip">${t.mode === 'text' ? 'Plain text' : 'Designed'}</span></div>
      ${t.description ? `<p>${esc(t.description)}</p>` : ''}<div class="field"><label>Subject line</label><div class="tp-sub">${esc(sampleFill(t.subject))}</div></div>${t.preheader ? `<div class="field"><label>Preview text</label><div class="tp-sub">${esc(sampleFill(t.preheader))}</div></div>` : ''}
      <div class="col" id="pv-a" style="display:flex;flex-direction:column;gap:8px;margin-top:14px">${actions.map(([label, , kind], i) => `<button data-i="${i}" class="${kind === 'primary' ? 'primary' : kind === 'danger' ? 'danger' : ''}">${label}</button>`).join('')}</div></div></div>`, { wide: true });
    $('iframe', m.el).srcdoc = previewHtml(t);
    $('#pv-d', m.el).onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; $$('#pv-d button', m.el).forEach((x) => x.classList.toggle('on', x === b)); $('#pv-f', m.el).className = 'tp-frame ' + b.dataset.d; };
    $('#pv-a', m.el).onclick = guard(async (e) => { const b = e.target.closest('[data-i]'); if (!b) return; const a = actions[+b.dataset.i]; if (a[3] !== 'stay') m.close(); await a[1](); });
    return m;
  }

  // ------------------------------------------------------------ the library (page and picker share it)
  /** ctx: { pick: fn(item) | null, current: the campaign being written (to warn before replacing), reload } */
  async function library(root, ctx = {}) {
    const S = { tab: ctx.tab || 'gallery', q: '', aud: '', fmt: '', cat: '', sort: 'recent', mine: [] };
    await loadBrand();
    const refreshMine = async () => { S.mine = (await api('/templates')).map((t) => ({ ...t, starred: !!t.starred })); };
    await refreshMine();
    let items = [], byKey = new Map();
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { fill(e.target); io.unobserve(e.target); } }), { rootMargin: '300px' });
    const fill = (el) => {
      const t = byKey.get(el.dataset.th); if (!t) return;
      if (t.mode === 'text') { el.innerHTML = `<div class="tp-txt">${esc(sampleFill(t.text).slice(0, 360))}</div>`; return; }
      const fr = document.createElement('iframe'); fr.setAttribute('sandbox', ''); fr.tabIndex = -1; fr.setAttribute('aria-hidden', 'true'); fr.srcdoc = frameDoc(t.html);
      const sc = (el.clientWidth || 220) / 600; fr.style.transform = `scale(${sc})`; el.append(fr);
    };
    const mineItems = () => S.mine.map((t) => ({ ...t, key: 'm' + t.id, mine: true }));
    const galItems = () => GALLERY.map((e) => ({ ...build(e, BRAND), key: 'g' + e[0], gallery: true }));
    const match = (t) => (!S.q || (t.name + ' ' + (t.subject || '') + ' ' + (t.description || '') + ' ' + (t.category || '')).toLowerCase().includes(S.q))
      && (!S.aud || t.audience === S.aud || t.audience === 'both' || t.mine) && (!S.fmt || (S.fmt === 'text' ? t.mode === 'text' : t.mode !== 'text')) && (!S.cat || t.category === S.cat);

    const card = (t) => `<div class="tp-card" data-k="${t.key}" tabindex="0" role="button" aria-label="${esc(t.name)}"><div class="tp-th" data-th="${t.key}"></div>
      <div class="tp-meta"><div class="row between" style="gap:6px;flex-wrap:nowrap"><b class="tp-nm">${esc(t.name)}</b>${t.mine ? `<button class="tp-star ${t.starred ? 'on' : ''}" data-star="${t.id}" title="${t.starred ? 'Remove from favourites' : 'Favourite'}" aria-label="Favourite" aria-pressed="${!!t.starred}">${icon('star', 16)}</button>` : ''}</div>
      <div class="hint tp-ds">${esc(t.description || sampleFill(t.subject))}</div><div class="chips tp-bd">${t.audience ? `<span class="tp-b">${t.audience === 'both' ? 'Any' : t.audience.toUpperCase()}</span>` : ''}<span class="tp-b">${t.mode === 'text' ? 'Plain' : 'Designed'}</span>${t.mine && t.uses ? `<span class="tp-b">Used ${t.uses}×</span>` : ''}</div></div></div>`;

    function paint() {
      const base = S.tab === 'mine' ? mineItems() : galItems(); items = base; byKey = new Map(base.map((t) => [t.key, t]));
      const list = base.filter(match);
      if (S.tab === 'mine') list.sort((a, b) => (b.starred - a.starred) || (S.sort === 'name' ? a.name.localeCompare(b.name) : S.sort === 'used' ? (b.uses || 0) - (a.uses || 0) : (b.created_at || 0) - (a.created_at || 0)));
      const counts = {}; base.filter((t) => match({ ...t, category: S.cat ? S.cat : t.category }) || true).forEach((t) => { counts[t.category] = (counts[t.category] || 0) + 1; });
      const cats = S.tab === 'mine' ? [...new Set(S.mine.map((t) => t.category).filter(Boolean))].map((id) => [id, '', CAT[id]?.name || id]) : CATEGORIES;
      $('#lb-body', root).innerHTML = `${cats.length ? `<div class="chips tp-cats"><button type="button" class="chip ${S.cat ? '' : 'on'}" data-cat="" aria-pressed="${!S.cat}">All <small>${base.length}</small></button>${cats.map(([id, , name]) => `<button type="button" class="chip ${S.cat === id ? 'on' : ''}" data-cat="${esc(id)}" aria-pressed="${S.cat === id}">${esc(name)} <small>${counts[id] || 0}</small></button>`).join('')}</div>` : ''}
        ${list.length ? `<div class="tp-grid">${list.map(card).join('')}</div>` : S.tab === 'mine' && !S.mine.length ? `<div class="card empty">${icon('templates', 32)}<h2>Your templates will live here</h2><p>Open any template in the gallery and choose “Save to my templates”, or start from a blank page.</p><button type="button" id="lb-blank" class="primary">${icon('plus', 14)} Blank template</button></div>` : '<p class="hint tp-none">Nothing matches. Try fewer words, or clear the filters.</p>'}`;
      $$('[data-th]', root).forEach((el) => io.observe(el));
      $$('#lb-tabs button', root).forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
      $('#lb-sortw', root).hidden = S.tab !== 'mine'; $('#lb-audw', root).hidden = S.tab === 'mine';
      $('#lb-count', root).textContent = `${list.length} template${list.length === 1 ? '' : 's'}`;
    }
    root.innerHTML = `<div class="tp-tools"><div class="seg" id="lb-tabs"><button data-tab="gallery">Gallery <small>${GALLERY.length}</small></button><button data-tab="mine">My templates <small id="lb-mn">${S.mine.length}</small></button></div>
      <input id="lb-q" type="search" data-nodraft placeholder="Search: welcome, invoice, sale, follow-up…" aria-label="Search templates">
      <div class="seg" id="lb-audw"><button data-aud="" class="on">All</button><button data-aud="b2b">B2B</button><button data-aud="b2c">B2C</button></div>
      <div class="seg" id="lb-fmt"><button data-fmt="" class="on">Any format</button><button data-fmt="html">Designed</button><button data-fmt="text">Plain</button></div>
      <label id="lb-sortw" hidden style="margin:0">Sort <select id="lb-sort" data-nodraft style="width:auto"><option value="recent">Newest</option><option value="name">Name</option><option value="used">Most used</option></select></label>
      <span class="grow"></span><span class="hint" id="lb-count"></span><button class="small" id="lb-brand" title="Colours and name used in the gallery">${icon('settings', 14)} <span id="lb-bn"></span></button></div><div id="lb-body"></div>`;
    const paintBrand = () => { $('#lb-bn', root).innerHTML = `<i class="tp-dot" style="background:${esc(BRAND.color)}"></i> ${esc(BRAND.name)}`; };
    paintBrand(); paint();

    // ----- what happens when you choose one
    const useNew = async (t) => {
      const acc = cache.accounts.find((a) => a.type !== 'sink') || cache.accounts[0];
      const r = await api('/campaigns', 'POST', { name: t.name, subject: t.subject, preheader: t.preheader || '', mode: t.mode, html: t.html || '', text: t.text || '', account_id: acc?.id || null, audience: {} });
      if (t.mine) api(`/templates/${t.id}/use`, 'POST', {}).catch(() => {});
      go('#/campaign/edit/' + r.id);
    };
    const saveMine = async (t) => { await api('/templates', 'POST', { name: t.name, mode: t.mode, subject: t.subject, preheader: t.preheader || '', html: t.html || '', text: t.text || '', category: t.category || '', description: t.description || '' }); await refreshMine(); $('#lb-mn', root).textContent = S.mine.length; toast('Saved to “My templates”. Edit it any time.'); if (S.tab === 'mine') paint(); };
    const apply = (t) => { if (t.mine) api(`/templates/${t.id}/use`, 'POST', {}).catch(() => {}); ctx.pick(t); };
    const open = (t) => {
      const acts = [];
      if (ctx.pick) {
        acts.push([item('check', 'Use this template'), () => { if (ctx.hasWork?.() && !confirm(`Replace what you have written with “${t.name}”?`)) return; apply(t); }, 'primary']);
        if (t.gallery) acts.push([item('star', 'Save to my templates'), () => saveMine(t), '', 'stay']);
      } else {
        acts.push([item('mail', 'Use in a new campaign'), () => useNew(t), 'primary']);
        if (t.gallery) acts.push([item('star', 'Save to my templates'), () => saveMine(t), '', 'stay']);
        if (t.mine) { acts.push([item('edit', 'Edit'), () => templateModal(t, async () => { await refreshMine(); paint(); })]); acts.push([item('copy', 'Duplicate'), async () => { await api(`/templates/${t.id}/duplicate`, 'POST', {}); await refreshMine(); $('#lb-mn', root).textContent = S.mine.length; paint(); toast('Duplicated'); }]); acts.push([item('trash', 'Delete'), async () => { if (confirm(`Delete “${t.name}”? Campaigns that already used it are not affected.`)) { await api('/templates/' + t.id, 'DELETE'); await refreshMine(); $('#lb-mn', root).textContent = S.mine.length; paint(); toast('Deleted'); } }, 'danger']); }
      }
      previewModal(t, acts);
    };

    // ----- events
    root.onclick = guard(async (e) => {
      const tb = e.target.closest('[data-tab]'); if (tb) { S.tab = tb.dataset.tab; S.cat = ''; return paint(); }
      const au = e.target.closest('[data-aud]'); if (au) { S.aud = au.dataset.aud; $$('#lb-audw button', root).forEach((b) => b.classList.toggle('on', b === au)); return paint(); }
      const fm = e.target.closest('[data-fmt]'); if (fm) { S.fmt = fm.dataset.fmt; $$('#lb-fmt button', root).forEach((b) => b.classList.toggle('on', b === fm)); return paint(); }
      const ct = e.target.closest('[data-cat]'); if (ct) { S.cat = ct.dataset.cat; return paint(); }
      if (e.target.closest('#lb-brand')) return brandModal(() => { paintBrand(); paint(); });
      if (e.target.closest('#lb-blank')) return templateModal({ name: '', mode: 'html', subject: '', html: '', text: '', category: '', description: '' }, async () => { await refreshMine(); paint(); });
      const st = e.target.closest('[data-star]'); if (st) { e.stopPropagation(); const t = S.mine.find((x) => x.id == st.dataset.star); await api('/templates/' + t.id, 'PUT', { starred: !t.starred }); t.starred = !t.starred; return paint(); }
      const c = e.target.closest('[data-k]'); if (c) open(byKey.get(c.dataset.k));
    });
    root.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.tp-card')) { e.preventDefault(); e.target.click(); } };
    $('#lb-q', root).oninput = debounce((e) => { S.q = e.target.value.trim().toLowerCase(); paint(); }, 200);
    $('#lb-sort', root).onchange = (e) => { S.sort = e.target.value; paint(); };
    return { reloadMine: async () => { await refreshMine(); paint(); } };
  }

  // ------------------------------------------------------------ editing a saved template
  function templateModal(t, done) {
    const cats = [...new Set([...CATEGORIES.map((c) => c[0]), t.category].filter(Boolean))];
    const m = modal(`<h2>${t.id ? 'Edit template' : 'New template'}</h2><div class="two"><div class="field"><label>Template name</label><input id="tn" data-nodraft maxlength="120" value="${esc(t.name)}" placeholder="e.g. Monthly newsletter"></div>
      <div class="field"><label>Group</label><select id="tc" data-nodraft><option value="">No group</option>${cats.map((c) => `<option value="${esc(c)}" ${c === t.category ? 'selected' : ''}>${esc(CAT[c] ? CAT[c].name : c)}</option>`).join('')}</select></div></div>
      <div class="field"><label>Note to yourself <span class="hint">(optional: when to use it)</span></label><input id="td" data-nodraft maxlength="200" value="${esc(t.description || '')}"></div>
      <div id="ed"></div><div class="row" style="margin-top:14px"><button class="primary" id="ts">Save template</button><button id="tl">${icon('templates', 14)} Start from the gallery</button><button id="tx">Cancel</button></div>`, { wide: true });
    const ed = createEditor($('#ed', m.el), t);
    $('#tx', m.el).onclick = m.close;
    $('#tl', m.el).onclick = () => pickerModal(t, ed);
    $('#ts', m.el).onclick = guard(async () => {
      t.name = $('#tn', m.el).value; t.category = $('#tc', m.el).value; t.description = $('#td', m.el).value;
      const body = { name: t.name, mode: t.mode, subject: t.subject, preheader: t.preheader || '', html: t.html || '', text: t.text || '', category: t.category, description: t.description };
      if (t.id) await api('/templates/' + t.id, 'PUT', body); else await api('/templates', 'POST', body);
      m.close(); toast('Template saved'); if (done) done(); else route();
    });
  }

  /** "Start from a template" inside a campaign, an automation step or the template editor. */
  async function pickerModal(st, editor, afterLoad) {
    const hasWork = () => !!((st.html || '').trim() || (st.text || '').trim());
    const m = modal(`<h2>Start from a template</h2><p class="sub">${hasWork() ? 'Choosing one replaces what you have written so far.' : 'Pick a starting point. You can change everything afterwards.'}</p><div id="pk"></div>`, { wide: true });
    await library($('#pk', m.el), {
      hasWork,
      pick: (t) => {
        const had = hasWork();
        Object.assign(st, { mode: t.mode, html: t.html || '', text: t.text || '' });
        if (t.subject && (!st.subject || had)) st.subject = t.subject;
        if (t.preheader && (!st.preheader || had)) st.preheader = t.preheader;
        m.close(); editor.refresh(); afterLoad?.();
      },
    });
  }
  const picker = (st, editor, afterLoad) => guard(() => pickerModal(st, editor, afterLoad));

  // ------------------------------------------------------------ the Templates page
  views.templates = async () => {
    const my = nav();
    main.innerHTML = `<div class="page-head"><div><h1>Templates</h1><p class="sub">${GALLERY.length} ready-made emails for businesses and shops, in your brand colours. Open one to preview it, then use it in a campaign.</p></div><button type="button" class="primary" id="t-new">${icon('plus')} Blank template</button></div><div id="lib">${skeleton(4)}</div>`;
    if (my !== nav()) return;
    const lib = await library($('#lib'), {});
    if (/^#\/templates\/brand/.test(location.hash)) { history.replaceState(null, '', '#/templates'); brandModal(() => lib.reloadMine()); }
    $('#t-new').onclick = () => templateModal({ name: '', mode: 'html', subject: '', html: '', text: '', category: '', description: '' }, () => lib.reloadMine());
  };

  return { picker };
}
