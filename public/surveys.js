// Surveys: CSAT, NPS, pick-one and feedback forms with several questions, shown on pages that wear the client's brand.
// People answer the first question with one click from an email; opening the link records nothing until they confirm.
export function initSurveys(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, views, nav } = h;

  const STATUS = { draft: 'Draft', open: 'Open', closed: 'Closed' };
  const TYPE = { csat: 'CSAT', nps: 'NPS', choice: 'Pick one', form: 'Form' };
  const GROUP = { promoters: 'Promoters (9–10)', passives: 'Passives (7–8)', detractors: 'Detractors (0–6)', satisfied: 'Satisfied (4–5)', neutral: 'Neutral (3)', unsatisfied: 'Unhappy (1–2)' };
  const when = (t) => (t ? new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : '');
  const copy = async (text, msg) => { try { await navigator.clipboard.writeText(text); toast(msg || 'Copied'); } catch { prompt('Copy this:', text); } };
  const bar = (pct, color = '#2563eb') => `<div style="background:#e5e7eb;border-radius:6px;height:12px;overflow:hidden"><div style="width:${Math.max(0, Math.min(100, pct))}%;height:100%;background:${color}"></div></div>`;
  const tile = (value, label, hint = '') => `<div class="card" style="flex:1;min-width:140px;text-align:center"><div style="font-size:30px;font-weight:700;line-height:1.1">${value}</div><div><b>${label}</b></div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
  const badge = (s) => `<span class="badge ${s.status === 'open' ? 'sent' : ''}">${STATUS[s.status]}</span>`;
  const pct = (n, total) => (total ? Math.round(n / total * 100) : 0);

  // ------------------------------------------------------------ the list
  views.surveys = async () => {
    const my = nav(), list = await api('/surveys');
    if (my !== nav()) return;
    main.innerHTML = `<div class="row between"><div><h1>Surveys</h1><p class="sub">Ask your customers one question, or several, by email and see how they answer. Ready-made: <b>CSAT</b> (how satisfied were you?), <b>NPS</b> (would you recommend us?), a <b>feedback form</b> and <b>event feedback</b>.</p></div><button class="primary" id="sv-new">＋ New survey</button></div>
      ${list.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">${list.map((s) => `<div class="card" data-open="${s.id}" style="cursor:pointer">
        <div class="row between"><b>${esc(s.name)}</b>${badge(s)}</div><div class="hint">${TYPE[s.kind]} · created ${when(s.created_at)}</div>
        <p style="margin:8px 0">${esc(s.question || s.intro || s.name)}</p>
        <div class="row" style="gap:18px"><div><b style="font-size:22px">${s.responses}</b><div class="hint">answers</div></div><div><b style="font-size:22px">${s.sent ? pct(s.responses, s.sent) + '%' : '—'}</b><div class="hint">${s.sent ? `answered, of ${s.sent} emailed` : 'not emailed yet'}</div></div></div></div>`).join('')}</div>`
        : `<div class="card empty" style="padding:36px;text-align:center"><div style="font-size:42px">📋</div><h2 style="margin-top:6px">Find out what your customers really think</h2><p class="hint" style="max-width:500px;margin:6px auto 14px">Put a one-click question in any email, or send a short feedback form. People answer in a minute, and you see the scores, the comments and who is happy or unhappy.</p><button class="primary" id="sv-new2">Create your first survey</button></div>`}`;
    $('#sv-new')?.addEventListener('click', newModal); $('#sv-new2')?.addEventListener('click', newModal);
    main.onclick = (e) => { const c = e.target.closest('[data-open]'); if (c) go('#/survey/' + c.dataset.open); };
  };

  async function newModal() {
    const { templates } = await api('/surveys/templates');
    const m = modal(`<h2>New survey</h2><p class="hint">Pick a starting point. You can change every word, add questions and choose the look afterwards.</p>
      <div style="display:grid;gap:10px">${templates.map((t) => `<div class="card" data-t="${t.key}" style="cursor:pointer"><b>${esc(t.name)}</b> <span class="badge">${TYPE[t.kind]}</span><div class="hint">${esc(t.about)}</div><p style="margin:6px 0 0"><i>${t.question ? `“${esc(t.question)}”` : `${t.questions.length} questions`}</i></p></div>`).join('')}
        <div class="card" data-t="choice" style="cursor:pointer"><b>Pick one answer</b> <span class="badge">Pick one</span><div class="hint">Your own question with 2 to 8 answers, for example “Which product would you like next?”.</div></div>
        <div class="card" data-t="blank" style="cursor:pointer"><b>Blank feedback form</b> <span class="badge">Form</span><div class="hint">Start from an empty list and add your own questions.</div></div></div>
      <div class="row" style="margin-top:12px"><button id="sv-x">Cancel</button></div>`);
    $('#sv-x', m.el).onclick = m.close;
    m.el.onclick = guard(async (e) => {
      const c = e.target.closest('[data-t]'); if (!c) return;
      const key = c.dataset.t;
      const body = key === 'choice' ? { kind: 'choice', name: 'Pick one', question: 'Which would you prefer?', choices: ['Option A', 'Option B'], thanks: 'Thank you for your answer.' }
        : key === 'blank' ? { kind: 'form', name: 'Feedback form', intro: 'We would love to hear from you.', questions: [{ type: 'rating5', text: 'How would you rate us?', required: true, low_label: 'Poor', high_label: 'Excellent' }], thanks: 'Thank you for your time.' }
          : { template: key };
      const r = await api('/surveys', 'POST', body); m.close(); toast('Survey created. Check the wording and the look, then open it.'); go('#/survey/' + r.id + '/edit');
    });
  }

  // ------------------------------------------------------------ one survey
  views.survey = async (id, tab = 'results') => {
    const my = nav();
    const flt = views.survey.filters?.[id] || {};
    const q = new URLSearchParams(); if (flt.days) q.set('days', flt.days); if (flt.group) q.set('group', flt.group);
    const [s, r] = await Promise.all([api('/surveys/' + id), api(`/surveys/${id}/results${q.toString() ? '?' + q : ''}`)]);
    if (my !== nav()) return;
    const tabs = [['results', 'Results'], ['edit', 'Edit and look'], ['send', 'Send it']];
    main.innerHTML = `<div class="row between"><div><a class="btn small" href="#/surveys">← Surveys</a><h1 style="margin:8px 0 2px">${esc(s.name)} ${badge(s)}</h1><div class="hint">${TYPE[s.kind]} · ${esc(s.question || s.intro || '')}</div></div>
      <div class="row" style="gap:8px">${s.status === 'open' ? '<button id="sv-close">Close survey</button>' : `<button class="primary" id="sv-open">${s.status === 'closed' ? 'Reopen survey' : 'Open survey'}</button>`}</div></div>
      <div class="tabs" style="margin-top:12px">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div><div id="sv-body"></div>`;
    $$('[data-tab]', main).forEach((b) => b.addEventListener('click', () => go(`#/survey/${id}/${b.dataset.tab}`)));
    const setStatus = (status) => guard(async () => { await api(`/surveys/${id}/status`, 'POST', { status }); toast(status === 'open' ? 'Survey is open: answers are being collected' : 'Survey closed'); views.survey(id, tab); });
    $('#sv-open')?.addEventListener('click', setStatus('open')); $('#sv-close')?.addEventListener('click', setStatus('closed'));
    ({ results, edit, send }[tab] || results)(s, r, $('#sv-body'));
  };

  // ---- results
  function qBlock(q, total) {
    const head = `<div class="row between"><h3 style="margin:0">${esc(q.text)}</h3><span class="hint">${q.count} answer${q.count === 1 ? '' : 's'}</span></div>`;
    if (!q.count) return `<div class="card">${head}<p class="hint" style="margin:6px 0 0">No answers yet.</p></div>`;
    if (q.distribution) return `<div class="card">${head}<div style="font-size:26px;font-weight:700;margin:4px 0">${q.average} <span class="hint" style="font-size:13px;font-weight:400">average</span></div>${q.distribution.map((d) => `<div class="row" style="gap:8px;align-items:center;margin:3px 0"><span style="width:24px;text-align:right"><b>${d.value}</b></span><div style="flex:1">${bar(pct(d.count, q.count))}</div><span style="width:44px" class="hint">${d.count}</span></div>`).join('')}</div>`;
    if (q.counts) return `<div class="card">${head}${q.counts.map((c) => `<div style="margin:8px 0"><div class="row between"><span>${esc(c.label)}</span><b>${c.count} <span class="hint">(${pct(c.count, q.count)}%)</span></b></div>${bar(pct(c.count, q.count))}</div>`).join('')}</div>`;
    return `<div class="card">${head}${q.texts.map((c) => `<div style="padding:10px 0;border-top:1px solid #e5e7eb"><div class="row" style="gap:8px"><b>${esc(c.name || c.email || 'Anonymous')}</b>${c.score != null ? `<span class="badge">${c.score}</span>` : ''}<span class="hint">${when(c.at)}</span></div><div style="margin-top:4px;white-space:pre-wrap">${esc(c.text)}</div></div>`).join('')}</div>`;
  }

  function results(s, r, box) {
    const flt = (views.survey.filters ||= {})[s.id] ||= {};
    const filterBar = r.total || r.filtered ? `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px"><span class="hint">Show</span>
      <select id="rf-days" style="width:auto">${[[0, 'All time'], [7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days']].map(([v, l]) => `<option value="${v}" ${(flt.days || 0) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      ${r.groups.length ? `<select id="rf-group" style="width:auto"><option value="">Everyone who answered</option>${r.groups.map((g) => `<option value="${g}" ${flt.group === g ? 'selected' : ''}>${GROUP[g]}</option>`).join('')}</select>` : ''}
      ${r.filtered ? `<span class="hint">Showing ${r.count} of ${r.total} answers</span> <button class="small" id="rf-clear">Clear</button>` : ''}</div>` : '';
    const refilter = () => { flt.days = Number($('#rf-days', box)?.value) || 0; flt.group = $('#rf-group', box)?.value || ''; views.survey(s.id, 'results'); };
    if (!r.total) {
      box.innerHTML = `<div class="card empty" style="text-align:center;padding:30px"><div style="font-size:36px">📭</div><h3>No answers yet</h3><p class="hint">${s.status === 'open' ? 'The survey is open. Answers appear here as people reply.' : 'Open the survey, then send it from the “Send it” tab.'}</p><button class="primary" data-tab2="send">How to send it</button></div>`;
      $('[data-tab2]', box).onclick = () => go(`#/survey/${s.id}/send`);
      return;
    }
    const tiles = s.kind === 'nps'
      ? [tile(r.nps == null ? '—' : r.nps > 0 ? '+' + r.nps : r.nps, 'NPS', 'from −100 to +100')]
      : s.kind === 'csat' ? [tile(r.average == null ? '—' : r.average + ' / 5', 'average score'), tile(r.csat == null ? '—' : r.csat + '%', 'satisfied', 'gave 4 or 5')] : [];
    tiles.push(tile(r.count, 'answers', `${r.last7} in the last 7 days`));
    if (s.questions.length) tiles.push(tile(pct(r.completed, r.count) + '%', 'finished', s.kind === 'form' ? 'answered every required question' : 'also answered the follow-up questions'));
    tiles.push(tile(r.response_rate == null ? '—' : r.response_rate + '%', 'answered', r.response_rate == null ? 'shows once it has been emailed' : `of ${r.sent} people emailed`));
    let first = '';
    if (s.kind === 'choice') first = `<div class="card"><h3 style="margin:0 0 8px">${esc(s.question)}</h3>${r.counts.map((c) => `<div style="margin:8px 0"><div class="row between"><span>${esc(c.label)}</span><b>${c.count} <span class="hint">(${pct(c.count, r.count)}%)</span></b></div>${bar(pct(c.count, r.count))}</div>`).join('')}</div>`;
    else if (r.distribution) first = `<div class="card"><h3 style="margin:0 0 8px">${esc(s.question)}</h3>${s.kind === 'nps' ? `<div style="display:flex;height:16px;border-radius:8px;overflow:hidden;margin-bottom:10px"><div style="width:${pct(r.detractors, r.count)}%;background:#dc2626" title="Detractors"></div><div style="width:${pct(r.passives, r.count)}%;background:#9ca3af" title="Passives"></div><div style="width:${pct(r.promoters, r.count)}%;background:#16a34a" title="Promoters"></div></div>
        <div class="row" style="gap:16px;margin-bottom:10px"><span>🔴 <b>${r.detractors}</b> detractors (0–6)</span><span>⚪ <b>${r.passives}</b> passives (7–8)</span><span>🟢 <b>${r.promoters}</b> promoters (9–10)</span></div>` : ''}
        ${r.distribution.map((d) => `<div class="row" style="gap:8px;align-items:center;margin:4px 0"><span style="width:26px;text-align:right"><b>${d.value}</b></span><div style="flex:1">${bar(pct(d.count, r.count))}</div><span style="width:60px" class="hint">${d.count}</span></div>`).join('')}</div>`;
    const seg = s.kind === 'nps' ? [['Promoters (9–10)', 'survey_min', 9], ['Detractors (0–6)', 'survey_max', 6]] : s.kind === 'csat' ? [['Happy (4–5)', 'survey_min', 4], ['Unhappy (1–2)', 'survey_max', 2]] : [];
    box.innerHTML = `${filterBar}<div class="row" style="gap:12px;flex-wrap:wrap">${tiles.join('')}</div>${first}${r.questions.map((q) => qBlock(q, r.count)).join('')}
      ${seg.length ? `<div class="card"><h3 style="margin:0 0 6px">Talk to the right people</h3><p class="hint" style="margin:0 0 8px">Save a group from the answers, then email only them (a thank-you to the happy ones, a follow-up to the unhappy ones).</p><div class="row" style="gap:8px">${seg.map(([l], i) => `<button class="small" data-seg="${i}">Save “${l}” as a segment</button>`).join('')}</div></div>` : ''}
      <div class="row between"><p class="hint" style="margin:0">${esc(r.note)} ${r.anonymous ? `${r.anonymous} answer${r.anonymous === 1 ? ' came' : 's came'} from the shared link, so we do not know who.` : ''}</p><a class="btn small" href="/api/surveys/${s.id}/export">⬇ Download all answers (CSV)</a></div>`;
    $('#rf-days', box)?.addEventListener('change', refilter); $('#rf-group', box)?.addEventListener('change', refilter);
    $('#rf-clear', box)?.addEventListener('click', () => { flt.days = 0; flt.group = ''; views.survey(s.id, 'results'); });
    $$('[data-seg]', box).forEach((b) => b.addEventListener('click', guard(async () => {
      const [label, type, n] = seg[+b.dataset.seg];
      await api('/segments', 'POST', { name: `${s.name}: ${label}`, match: 'all', rules: [{ type, id: s.id, n }] });
      toast('Segment saved. Find it under Contacts → Segments.');
    })));
  }

  // ---- edit and look
  async function edit(s, r, box) {
    const { types, brand } = await api('/surveys/templates');
    const locked = r.total > 0, hasFirst = s.kind !== 'form';
    const qs = s.questions.map((q) => ({ id: q.id, type: q.type, text: q.text, required: q.required, options: [...q.options], low_label: q.low_label, high_label: q.high_label }));
    const th = { ...s.theme };
    const optTypes = Object.entries(types);
    const accentShown = th.accent || brand.color;

    const qRow = (q, i) => `<div class="card" data-qi="${i}" style="margin:8px 0;background:var(--bg-soft,transparent)">
      <div class="row" style="gap:8px;align-items:center"><b style="width:22px">${hasFirst ? i + 2 : i + 1}.</b>
        <select data-f="type" style="width:auto" ${q.id && locked ? 'title="Answers exist, so the type is fixed"' : ''}>${optTypes.map(([k, t]) => `<option value="${k}" ${q.type === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>
        <label style="margin:0 0 0 auto"><input type="checkbox" data-f="required" ${q.required ? 'checked' : ''}> Required</label>
        <button class="small ghost" data-mv="-1" ${i === 0 ? 'disabled' : ''} title="Move up">↑</button><button class="small ghost" data-mv="1" ${i === qs.length - 1 ? 'disabled' : ''} title="Move down">↓</button><button class="small ghost danger" data-rm title="Remove this question">✕</button></div>
      <div class="field" style="margin-top:6px"><input data-f="text" maxlength="300" placeholder="The question" value="${esc(q.text)}"></div>
      ${types[q.type].options ? `<div class="field"><label>Answers to choose from <span class="hint">(one per line, 2 to 10)</span></label><textarea data-f="options" rows="4">${esc(q.options.join('\n'))}</textarea></div>` : ''}
      ${q.type === 'rating5' || q.type === 'rating10' ? `<div class="two"><div class="field"><label>Low end</label><input data-f="low_label" maxlength="60" value="${esc(q.low_label)}"></div><div class="field"><label>High end</label><input data-f="high_label" maxlength="60" value="${esc(q.high_label)}"></div></div>` : ''}</div>`;

    box.innerHTML = `<div class="two" style="align-items:flex-start"><div>
      <div class="card"><h3 style="margin:0 0 8px">The survey</h3>
        <div class="field"><label>Survey name <span class="hint">(only you see this)</span></label><input id="se-name" maxlength="100" value="${esc(s.name)}"></div>
        <div class="field"><label>Introduction <span class="hint">(shown above the questions, optional)</span></label><textarea id="se-intro" rows="2" maxlength="600">${esc(s.intro)}</textarea></div>
        ${hasFirst ? `<div class="field"><label>First question <span class="hint">(people can answer it with one click from the email)</span></label><input id="se-q" maxlength="300" value="${esc(s.question)}"></div>
          ${s.kind === 'choice' ? `<div class="field"><label>Its answers <span class="hint">(one per line, 2 to 8)</span></label><textarea id="se-ch" rows="4">${esc(s.choices.join('\n'))}</textarea></div>`
    : `<div class="two"><div class="field"><label>Low end</label><input id="se-lo" maxlength="60" value="${esc(s.low_label)}"></div><div class="field"><label>High end</label><input id="se-hi" maxlength="60" value="${esc(s.high_label)}"></div></div>`}` : ''}
        <div class="field"><label>Thank-you message</label><input id="se-th" maxlength="400" value="${esc(s.thanks)}"></div>
        ${locked ? `<p class="hint">This survey already has answers, so its type is fixed${s.kind === 'choice' ? ' and the number of answers to the first question cannot change' : ''}. You can still reword everything and add questions.</p>` : ''}</div>
      <div class="card"><div class="row between"><h3 style="margin:0">${hasFirst ? 'More questions' : 'Questions'}</h3><span class="hint" id="qn"></span></div>
        ${hasFirst ? '<p class="hint" style="margin:4px 0 0">Asked after the first answer. Leave empty for a one-question survey.</p>' : ''}<div id="qs"></div>
        <div class="row" style="margin-top:8px"><button id="q-add">＋ Add a question</button></div></div>
      <div class="card"><h3 style="margin:0 0 8px">The look</h3>
        <div class="two"><div class="field"><label>Main colour</label><div class="row" style="gap:8px"><input type="color" id="lk-a" value="${esc(accentShown)}" style="width:56px;padding:2px"><button class="small" id="lk-a0" title="Use the client's brand colour">Use brand colour</button></div><div class="hint" id="lk-ah">${th.accent ? 'Your own colour' : `Following the brand colour (${esc(brand.color)})`}</div></div>
        <div class="field"><label>Page background</label><div class="row" style="gap:8px"><input type="color" id="lk-b" value="${esc(th.bg || '#f5f6f8')}" style="width:56px;padding:2px"><button class="small" id="lk-b0">Reset</button></div></div></div>
        <div class="two"><div class="field"><label>Lettering</label><select id="lk-f">${[['system', 'Clean (system)'], ['serif', 'Classic (serif)'], ['rounded', 'Friendly (rounded)']].map(([v, l]) => `<option value="${v}" ${th.font === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="field"><label>Button wording</label><input id="lk-s" maxlength="40" value="${esc(th.submit_text)}"></div></div>
        <label class="mx-opt"><input type="checkbox" id="lk-l" ${th.logo ? 'checked' : ''}> Show the client's logo or name at the top <span class="hint">(${brand.logo_url ? 'logo set in the brand kit' : brand.name ? 'no logo yet, the name is shown' : 'set a name and logo under Templates → Brand'})</span></label></div>
      <div class="row"><button class="primary" id="se-save">Save changes</button><button class="danger" id="se-del">Delete survey…</button></div></div>
      <div style="position:sticky;top:10px"><div class="card"><div class="row between"><h3 style="margin:0">Preview</h3><div class="seg" id="pv-t"><button data-v="page" class="on">The page</button><button data-v="email">In the email</button></div></div>
        <p class="hint" id="pv-msg" style="margin:4px 0 8px">Updates as you type. Nothing is saved until you press Save.</p>
        <iframe id="pv-f" sandbox title="Preview" style="width:100%;height:560px;border:1px solid #e5e7eb;border-radius:8px;background:#fff"></iframe></div></div></div>`;

    // ---- the questions
    const drawQs = () => {
      $('#qs', box).innerHTML = qs.length ? qs.map(qRow).join('') : '<p class="hint">No questions yet.</p>';
      $('#qn', box).textContent = qs.length ? `${qs.length} question${qs.length === 1 ? '' : 's'}` : '';
      preview();
    };
    const row = (e) => e.target.closest('[data-qi]');
    $('#qs', box).addEventListener('input', (e) => { const r0 = row(e); if (!r0) return; const q = qs[+r0.dataset.qi], f = e.target.dataset.f; if (!f) return;
      q[f] = f === 'required' ? e.target.checked : f === 'options' ? e.target.value.split('\n') : e.target.value; if (f !== 'type') preview(); });
    $('#qs', box).addEventListener('change', (e) => { const r0 = row(e); if (!r0) return; const q = qs[+r0.dataset.qi];
      if (e.target.dataset.f === 'type') { q.type = e.target.value; if (types[q.type].options && q.options.length < 2) q.options = ['Option 1', 'Option 2']; drawQs(); } });
    $('#qs', box).addEventListener('click', (e) => { const r0 = row(e); if (!r0) return; const i = +r0.dataset.qi;
      if (e.target.closest('[data-rm]')) { if (qs[i].id && locked && !confirm('This question may have answers. Removing it deletes them for good. Remove it?')) return; qs.splice(i, 1); drawQs(); }
      const mv = e.target.closest('[data-mv]'); if (mv) { const j = i + Number(mv.dataset.mv); if (j >= 0 && j < qs.length) { [qs[i], qs[j]] = [qs[j], qs[i]]; drawQs(); } } });
    $('#q-add', box).onclick = () => { qs.push({ id: 0, type: 'short', text: '', required: false, options: [], low_label: '', high_label: '' }); drawQs(); $$('#qs [data-f=text]', box).at(-1)?.focus(); };

    // ---- the look
    const set = (k, v) => { th[k] = v; preview(); };
    $('#lk-a', box).oninput = (e) => { set('accent', e.target.value); $('#lk-ah', box).textContent = 'Your own colour'; };
    $('#lk-a0', box).onclick = () => { th.accent = ''; $('#lk-a', box).value = brand.color; $('#lk-ah', box).textContent = `Following the brand colour (${brand.color})`; preview(); };
    $('#lk-b', box).oninput = (e) => set('bg', e.target.value); $('#lk-b0', box).onclick = () => { th.bg = ''; $('#lk-b', box).value = '#f5f6f8'; preview(); };
    $('#lk-f', box).onchange = (e) => set('font', e.target.value); $('#lk-s', box).oninput = (e) => set('submit_text', e.target.value); $('#lk-l', box).onchange = (e) => set('logo', e.target.checked);

    // ---- gather everything and preview it without saving
    const gather = () => {
      const body = { name: $('#se-name', box).value, intro: $('#se-intro', box).value, thanks: $('#se-th', box).value, kind: s.kind, theme: { ...th },
        questions: qs.map((q) => ({ ...q, options: Array.isArray(q.options) ? q.options : [] })) };
      if (hasFirst) { body.question = $('#se-q', box).value; if (s.kind === 'choice') body.choices = $('#se-ch', box).value.split('\n'); else { body.low_label = $('#se-lo', box).value; body.high_label = $('#se-hi', box).value; } }
      return body;
    };
    let view = 'page', timer = null, last = null;
    const paint = () => { const f = $('#pv-f', box); if (f && last) f.srcdoc = view === 'page' ? last.page : `<body style="font-family:Arial,sans-serif;padding:18px;background:#fff;color:#111">${last.email}</body>`; };
    const preview = () => { clearTimeout(timer); timer = setTimeout(async () => {
      try { last = await api('/surveys/preview', 'POST', { id: s.id, survey: gather() }); $('#pv-msg', box).textContent = 'Updates as you type. Nothing is saved until you press Save.'; $('#pv-msg', box).style.color = ''; paint(); }
      catch (e) { const m = $('#pv-msg', box); if (m) { m.textContent = e.message; m.style.color = 'var(--warn,#b45309)'; } } }, 250); };
    $('#pv-t', box).onclick = (e) => { const v = e.target.dataset.v; if (!v) return; view = v; $$('#pv-t button', box).forEach((b) => b.classList.toggle('on', b.dataset.v === v)); paint(); };
    box.querySelectorAll('#se-name,#se-intro,#se-q,#se-ch,#se-lo,#se-hi,#se-th').forEach((el) => el.addEventListener('input', preview));

    $('#se-save', box).onclick = guard(async () => { await api('/surveys/' + s.id, 'PUT', gather()); toast('Saved'); views.survey(s.id, 'edit'); });
    $('#se-del', box).onclick = guard(async () => {
      if (!confirm(`Delete “${s.name}” and its ${r.total} answer${r.total === 1 ? '' : 's'} for good? This cannot be undone.`)) return;
      await api('/surveys/' + s.id, 'DELETE'); toast('Survey deleted'); go('#/surveys');
    });
    drawQs();
  }

  // ---- send
  function send(s, r, box) {
    const local = /localhost|127\.0\.0\.1/.test(s.public_url), form = s.kind === 'form';
    box.innerHTML = `${s.status !== 'open' ? `<div class="card" style="border-color:var(--warn,#d97706)"><b>⚠ This survey is ${s.status === 'closed' ? 'closed' : 'still a draft'}.</b> An email that contains it cannot be sent, and the links do not record answers, until you open it. <button class="primary small" id="sd-open">Open survey</button></div>` : ''}
      <div class="card"><h3 style="margin:0 0 6px">1. Put it in an email</h3>
        <p class="hint">Paste this tag anywhere in a campaign or an automation email (in the HTML or the plain-text version). ${form ? 'Each reader gets a button that opens the survey.' : 'Each reader gets their own answer buttons in its place' + (s.questions.length ? ', and the follow-up questions come after they answer.' : '.')}</p>
        <div class="row" style="gap:8px"><code style="padding:8px 12px;background:#f3f4f6;color:#111;border-radius:6px;font-size:16px">${esc(s.tag)}</code><button class="small" id="sd-copy">Copy</button><button class="small primary" id="sd-camp">Start a campaign with this survey</button></div>
        <div style="background:#fff;color:#111;border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin-top:10px">${s.preview}</div></div>
      <div class="card"><h3 style="margin:0 0 6px">2. Or share a link</h3><p class="hint">Anyone with this link can answer, and you will not know who (good for a website or social post). ${local ? '<b>It only works on this computer until you set your public web address in Settings.</b>' : ''}</p>
        <div class="row" style="gap:8px"><input readonly value="${esc(s.public_url)}" style="flex:1"><button class="small" id="sd-link">Copy link</button><a class="btn small" href="${esc(s.public_url)}" target="_blank" rel="noopener">Open it</a></div></div>
      <div class="card"><h3 style="margin:0 0 6px">3. Follow up</h3><p class="hint" style="margin:0">After answers come in, filter the Results by group, save a segment (for example “promoters”), or start an automation with <b>Someone answers a survey</b> to thank happy customers or follow up with unhappy ones.</p></div>
      <p class="hint">Opening an email button only shows the person their choice. The answer counts after they press <b>${esc(s.theme.submit_text)}</b>, so email security scanners cannot create false answers.</p>`;
    $('#sd-open', box)?.addEventListener('click', guard(async () => { await api(`/surveys/${s.id}/status`, 'POST', { status: 'open' }); toast('Survey is open'); views.survey(s.id, 'send'); }));
    $('#sd-copy', box).onclick = () => copy(s.tag, 'Tag copied');
    $('#sd-link', box).onclick = () => copy(s.public_url, 'Link copied');
    $('#sd-camp', box).onclick = guard(async () => {
      const c = await api('/campaigns', 'POST', { name: 'Survey: ' + s.name, subject: s.question || s.name, mode: 'html', html: `<p>Hi {{first_name|there}},</p><p>${form ? 'We would love your feedback.' : 'We would love a quick answer from you. It takes one click.'}</p>${s.tag}<p>Thank you!</p>`, audience: {} });
      toast('Campaign created. Choose who receives it, then send.'); go('#/campaign/edit/' + c.id);
    });
  }
}
