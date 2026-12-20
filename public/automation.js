// The automation builder: a visual flow you build by dragging steps into place.
//   trigger (what starts it) -> steps (email, wait, tag, list, stop) -> if/else branches that split and rejoin
// Click a box to change it, drag the grip to move it, press + between boxes to add one, watch the numbers on each box.
import { createMenu } from './ui.js';
import { senderFields, extraFroms } from './sender.js';

export function initAutomations(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, dt, pct, every, nav, store, cache, views, createEditor, templatePicker, replyBox, fileKb, readFile, ask, loadClassic } = h;
  const menu = createMenu();
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ------------------------------------------------------------ words
  const STEP = { email: ['✉️', 'Send an email'], wait: ['⏳', 'Wait'], condition: ['🔀', 'If / else'], tag: ['🏷', 'Change tags'], list: ['📋', 'Change lists'], end: ['⏹', 'Stop here'] };
  const TRIGGER_NAMES = { list_join: 'Someone joins a list', tag_added: 'Someone gets a tag', link_click: 'Someone clicks a link', email_open: 'Someone opens a campaign email', survey_answered: 'Someone answers a survey', date: 'A date on their profile arrives (birthday, renewal…)' };
  const RULES = { opened_previous: 'opened the previous email', clicked_previous: 'clicked a link in the previous email', opened_any: 'opened any email in this automation', clicked_any: 'clicked any link in this automation', has_tag: 'has the tag…', in_list: 'is on the list…', field_equals: 'has a detail equal to…', opened_days: 'opened something in the last… days' };
  const OFFSETS = [[0, 'on the day'], [1, '1 day before'], [3, '3 days before'], [7, '7 days before'], [14, '2 weeks before'], [30, '30 days before'], [-1, '1 day after'], [-7, '7 days after']];
  const delayWords = (d, hr) => { d = +d || 0; hr = +hr || 0; return [d && `${d} day${d === 1 ? '' : 's'}`, hr && `${hr} hour${hr === 1 ? '' : 's'}`].filter(Boolean).join(' ') || ''; };
  const SV = [];                                                  // the surveys, for the "someone answers a survey" start
  const loadSurveys = async () => { SV.splice(0, SV.length, ...(await api('/surveys').catch(() => []))); };
  const trigText = (t, camps, lists) => ({
    list_join: () => `joins “${lists.find((l) => l.id === t.list_id)?.name || '…'}”`, tag_added: () => `gets the tag “${t.tag || '…'}”`,
    link_click: () => `clicks ${t.url_contains ? `a link containing “${t.url_contains}”` : 'a link'}${t.campaign_id ? ` in “${camps.find((c) => c.id === t.campaign_id)?.name || '?'}”` : ''}`,
    survey_answered: () => `answers “${SV.find((x) => x.id === t.survey_id)?.name || 'a survey'}”${t.min_score != null ? ` with ${t.min_score} or more` : ''}${t.max_score != null ? ` with ${t.max_score} or less` : ''}`,
    email_open: () => `opens ${t.campaign_id ? `“${camps.find((c) => c.id === t.campaign_id)?.name || '?'}”` : 'a campaign email'}`,
    date: () => `${t.field || 'a date'} ${OFFSETS.find((o) => o[0] === t.offset_days)?.[1] || 'arrives'}`,
  }[t.type]?.() || '');
  const ruleText = (r = {}, lists = []) => ({
    has_tag: `has the tag “${r.tag || '…'}”`, in_list: `is on “${lists.find((l) => l.id === r.list_id)?.name || '…'}”`, field_equals: `has ${r.field || '…'} = “${r.value || '…'}”`,
    opened_days: `opened something in the last ${r.days || 7} days`,
  }[r.kind] || RULES[r.kind] || 'matches…');

  // ------------------------------------------------------------ ready-made starts
  const mail = (subject, text, delay_days = 0) => ({ id: uid(), type: 'email', mode: 'text', subject, text, html: '', preheader: '', delay_days, delay_hours: 0, attach_ids: [], reply_mode: '', reply_to: '' });
  const wait = (d) => ({ id: uid(), type: 'wait', delay_days: d, delay_hours: 0 });
  const tag = (t) => ({ id: uid(), type: 'tag', add: [t], remove: [] });
  const cond = (kind, yes, no, extra = {}) => ({ id: uid(), type: 'condition', rule: { kind, tag: '', list_id: null, field: '', value: '', days: 7, ...extra }, yes, no });
  const RECIPES = [
    ['welcome', '👋', 'Welcome series', 'Greet new subscribers over a week: a hello, how to get started, and a friendly question.', 'list', () => [
      mail('Welcome, {{first_name|there}}!', 'Hi {{first_name|there}},\n\nThanks for joining us. Here is what you can expect from us…\n\nTalk soon,'), wait(2),
      mail('Here is how to get started', 'Hi {{first_name|there}},\n\nA quick guide to the three things most people do first…', 0), wait(3),
      mail('A quick question for you', 'Hi {{first_name|there}},\n\nWhat would you most like to hear from us? Just hit reply and tell us.', 0)]],
    ['nurture', '🌱', 'Follow up on interest', 'Send an email, then give contacts who clicked something different from contacts who did not.', 'list', () => [
      mail('Something you might like', 'Hi {{first_name|there}},\n\nHere is something we think you will find useful: https://example.com', 0), wait(2),
      cond('clicked_previous', [tag('interested'), mail('Great, here is more', 'Hi {{first_name|there}},\n\nSince you had a look, here is the next step…', 0)], [mail('Did you miss this?', 'Hi {{first_name|there}},\n\nIn case it got buried, here it is again: https://example.com', 0)]),
      wait(3), mail('What next?', 'Hi {{first_name|there}},\n\nIf you would like to talk, just reply to this email.', 0)]],
    ['winback', '💌', 'Win back quiet subscribers', 'Reach out to contacts who stopped opening, and tag the ones who never come back.', 'tag', () => [
      mail('We miss you, {{first_name|there}}', 'Hi {{first_name|there}},\n\nIt has been a while. Is there anything you would like to see from us?', 0), wait(5),
      cond('opened_previous', [tag('engaged')], [mail('Should we stay in touch?', 'Hi {{first_name|there}},\n\nIf you would rather not hear from us, no hard feelings: just unsubscribe below.', 0), wait(7), tag('cold')])]],
    ['birthday', '🎂', 'Birthday wish', 'A short note on the day. Needs a “Birthday” detail on your contacts.', 'date', () => [mail('Happy birthday, {{first_name|there}}!', 'Hi {{first_name|there}},\n\nWishing you a very happy birthday from all of us.', 0)]],
    ['thanks', '🙏', 'Thank people who click', 'When someone clicks a link, thank them and tag them so you can follow up.', 'click', () => [tag('clicked'), mail('Thanks for your interest', 'Hi {{first_name|there}},\n\nThanks for taking a look. If you have questions, just reply.', 0)]],
    ['blank', '⬜', 'Start from nothing', 'An empty flow. Add your own steps.', '', () => []],
  ];

  // ------------------------------------------------------------ the list of automations
  views.automations = async () => {
    const [list, camps] = await Promise.all([api('/automations'), api('/campaigns'), loadSurveys()]);
    await h.loadRefs();
    const lists = cache.lists;
    const count = (nodes = []) => nodes.reduce((n, x) => n + 1 + (x.type === 'condition' ? count(x.yes) + count(x.no) : 0), 0);
    main.innerHTML = `<div class="row between"><div><h1>Automations</h1><p class="sub">Emails and actions that run by themselves: a welcome series, a birthday wish, a follow-up for contacts who clicked… Each one starts when something happens to a contact.</p></div><button class="primary" id="a-new">＋ New automation</button></div>
      ${list.length ? `<div class="au-list">${list.map((a) => `<div class="card au-card" data-id="${a.id}" tabindex="0"><div class="row between"><div style="min-width:0"><b class="au-name">${esc(a.name)}</b>
        <div class="hint">${a.config.triggers.length ? 'Starts when someone ' + a.config.triggers.map((t) => esc(trigText(t, camps, lists))).join(' <i>or</i> ') : '<span style="color:var(--warn)">No start yet</span>'}</div></div>
        <label class="au-sw" title="Turn on or off"><input type="checkbox" data-act="${a.id}" ${a.active ? 'checked' : ''}><span></span></label></div>
        <div class="au-meta"><span>${a.flow ? count(a.flow) : a.steps.length} step${(a.flow ? count(a.flow) : a.steps.length) === 1 ? '' : 's'}</span><span>👥 ${a.enrolled - a.completed} in progress</span><span>✓ ${a.completed} finished</span><span>${a.active ? '<b class="ok-t">● On</b>' : '○ Off'}</span><button class="ct-more au-more" data-more="${a.id}" aria-label="More">⋯</button></div></div>`).join('')}</div>`
        : '<div class="card empty"><h2 style="margin-top:0">No automations yet</h2><p>An automation sends the right email at the right time without you doing anything. Start from a ready-made one and change the words.</p><button class="primary" id="a-new2">＋ Make your first automation</button></div>'}`;
    const open = () => recipeModal(list, camps);
    $('#a-new').onclick = open; $('#a-new2')?.addEventListener('click', open);
    $$('.au-card').forEach((c) => c.addEventListener('click', (e) => { if (e.target.closest('.au-sw,.au-more')) return; go('#/automation/' + c.dataset.id); }));
    $$('[data-act]').forEach((c) => c.onchange = guard(async () => {
      const a = list.find((x) => x.id == c.dataset.act); await save(a, { active: c.checked });
      toast(c.checked ? 'Automation is on' : 'Automation is off'); views.automations();
    }));
    $$('[data-more]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); const a = list.find((x) => x.id == b.dataset.more);
      menu(b, [['✏ Open', () => go('#/automation/' + a.id)], ['⧉ Duplicate', guard(async () => { const r = await api('/automations', 'POST', { ...payload(a, true), name: a.name + ' (copy)', active: false }); toast('Copy made. It is switched off.'); go('#/automation/' + r.id); })],
        ['🗑 Delete…', guard(async () => { if (!confirm(`Delete “${a.name}”? People currently in it will stop.`)) return; await api('/automations/' + a.id, 'DELETE'); toast('Deleted'); views.automations(); }), true]]);
    }));
  };
  // what to send to the server for an automation
  const payload = (a, copy) => ({ name: a.name, account_id: a.account_id, config: { triggers: a.config.triggers, goals: a.config.goals, reenroll: a.config.reenroll }, ...(a.flow ? { flow: copy ? strip(a.flow) : a.flow } : { steps: a.steps }), active: a.active });
  const strip = (flow) => JSON.parse(JSON.stringify(flow)).map(function fix(n) { if (n.attach_ids) n.attach_ids = []; if (n.type === 'condition') { n.yes = n.yes.map(fix); n.no = n.no.map(fix); } return n; });
  const save = (a, over) => api('/automations/' + a.id, 'PUT', { ...payload(a), ...over });

  function recipeModal(list, camps) {
    const m = modal(`<h2>New automation</h2><p class="sub">Pick a starting point. You can change everything afterwards.</p>
      <div class="au-recipes">${RECIPES.map(([k, ic, n, d]) => `<button type="button" class="au-recipe" data-k="${k}"><span>${ic}</span><b>${esc(n)}</b><small>${esc(d)}</small></button>`).join('')}</div>`);
    m.el.onclick = guard(async (e) => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      const [k, , name, , trig, build] = RECIPES.find((r) => r[0] === b.dataset.k);
      const triggers = trig === 'list' && cache.lists[0] ? [{ type: 'list_join', list_id: cache.lists[0].id }] : trig === 'tag' ? [{ type: 'tag_added', tag: 'inactive' }] : trig === 'date' ? [{ type: 'date', field: 'Birthday', offset_days: 0, repeat: 'yearly' }] : trig === 'click' ? [{ type: 'link_click', campaign_id: null, url_contains: '' }] : [];
      const r = await api('/automations', 'POST', { name: k === 'blank' ? 'New automation' : name, account_id: cache.accounts.find((a) => a.type !== 'sink')?.id || cache.accounts[0]?.id, config: { triggers }, flow: build() });
      m.close(); go('#/automation/' + r.id);
    });
  }

  // ------------------------------------------------------------ the builder
  views.automation = async (id, how) => {
    if (how === 'classic') return loadClassic(id);
    const my = nav();
    const [all_, camps, stats] = await Promise.all([api('/automations'), api('/campaigns'), api(`/automations/${id}/stats`).catch(() => null), h.loadRefs(), loadSurveys()]);
    if (my !== nav()) return;
    const a = all_.find((x) => x.id == id);
    if (!a) return go('#/automations');
    if (!a.flow) return loadClassic(id);                          // steps a tree cannot show: the classic list editor handles them
    a.config.triggers ||= []; a.config.goals ||= [];
    const lists = cache.lists;
    let st = stats, sel = null, dirty = false, saving = false, dragging = null, statusText = '', timer = 0;

    // ----- finding things in the tree
    const find = (id0, list = a.flow, parent = null) => {
      for (let i = 0; i < list.length; i++) {
        const n = list[i];
        if (n.id === id0) return { n, list, i, parent };
        if (n.type === 'condition') { const r = find(id0, n.yes, n) || find(id0, n.no, n); if (r) return r; }
      }
      return null;
    };
    const listAt = (path) => { if (path === 'root') return a.flow; const [id0, side] = path.split('.'); const f = find(id0); return f ? f.n[side] : null; };
    const walk = (fn, list = a.flow) => list.forEach((n) => { fn(n); if (n.type === 'condition') { walk(fn, n.yes); walk(fn, n.no); } });
    const contains = (n, id0) => { let hit = false; walk((x) => { if (x.id === id0) hit = true; }, [n]); return hit; };
    const newNode = (type) => ({
      email: () => ({ id: uid(), type: 'email', mode: 'text', subject: '', text: '', html: '', preheader: '', delay_days: 0, delay_hours: 0, attach_ids: [], reply_mode: '', reply_to: '' }),
      wait: () => ({ id: uid(), type: 'wait', delay_days: 2, delay_hours: 0 }), condition: () => cond('opened_previous', [], []), tag: () => ({ id: uid(), type: 'tag', add: [], remove: [] }),
      list: () => ({ id: uid(), type: 'list', add: null, remove: null }), end: () => ({ id: uid(), type: 'end' }),
    }[type]());

    // ----- what needs fixing before it can run
    function problems() {
      const out = [], p = (id0, level, msg) => out.push({ id: id0, level, msg });
      if (!a.config.triggers.length) p('trigger', 'error', 'Choose what starts this automation.');
      for (const t of a.config.triggers) if ((t.type === 'list_join' && !t.list_id) || (t.type === 'tag_added' && !t.tag) || (t.type === 'date' && !t.field)) p('trigger', 'error', 'The start of this automation is not finished.');
      const acc = cache.accounts.find((x) => x.id === a.account_id);
      if (!acc) p('settings', 'error', 'Choose which account the emails are sent from.'); else if (acc.auth_error) p('settings', 'error', `“${acc.name}” cannot sign in, so nothing would be sent.`);
      if (!a.flow.length) p('trigger', 'error', 'Add at least one step.');
      const seq = (list) => {
        list.forEach((n, i) => {
          if (n.type === 'email') {
            if (!(n.subject || '').trim()) p(n.id, 'error', 'This email has no subject.');
            if (!((n.mode === 'text' ? n.text : n.html) || '').trim()) p(n.id, 'error', 'This email has nothing written in it yet.');
          } else if (n.type === 'condition') {
            const r = n.rule || {};
            if ((r.kind === 'has_tag' && !r.tag) || (r.kind === 'in_list' && !r.list_id) || (r.kind === 'field_equals' && !r.field)) p(n.id, 'error', 'Finish the question in this if / else.');
            seq(n.yes); seq(n.no);
          } else if (n.type === 'tag' && !(n.add?.length || n.remove?.length)) p(n.id, 'error', 'Choose a tag to add or remove.');
          else if (n.type === 'list' && !(n.add || n.remove)) p(n.id, 'error', 'Choose a list to add to or remove from.');
          if (n.type === 'end' && i < list.length - 1) p(list[i + 1].id, 'warn', 'Steps after “Stop here” are never reached.');
        });
      };
      seq(a.flow);
      return out;
    }

    // ----- drawing the flow
    const nodeStats = (n) => st?.nodes?.[n.id];
    const summary = (n) => {
      if (n.type === 'email') return [`${n.subject ? esc(n.subject) : '<i>No subject yet</i>'}`, `${n.delay_days || n.delay_hours ? 'after ' + delayWords(n.delay_days, n.delay_hours) : 'right away'} · ${n.mode === 'text' ? 'plain text' : 'HTML'}`];
      if (n.type === 'wait') return [`Wait ${delayWords(n.delay_days, n.delay_hours) || 'no time'}`, ''];
      if (n.type === 'condition') return [`If they ${esc(ruleText(n.rule, lists))}`, 'Yes goes left, No goes right'];
      if (n.type === 'tag') return [[n.add?.length && `Add ${n.add.map((t) => '“' + esc(t) + '”').join(', ')}`, n.remove?.length && `Remove ${n.remove.map((t) => '“' + esc(t) + '”').join(', ')}`].filter(Boolean).join(' · ') || '<i>Choose a tag</i>', ''];
      if (n.type === 'list') return [[n.add && `Add to “${esc(lists.find((l) => l.id == n.add)?.name || '?')}”`, n.remove && `Remove from “${esc(lists.find((l) => l.id == n.remove)?.name || '?')}”`].filter(Boolean).join(' · ') || '<i>Choose a list</i>', ''];
      return ['This person is done', ''];
    };
    const nodeHtml = (n, bad) => {
      const [t, sub] = summary(n), ns = nodeStats(n), issue = bad.get(n.id);
      const stat = ns ? (n.type === 'email' && ns.sent ? `${ns.sent} sent · ${pct(ns.opens, ns.sent)} opened · ${pct(ns.clicks, ns.sent)} clicked` : '') + (ns.waiting ? `${n.type === 'email' && ns.sent ? ' · ' : ''}👥 ${ns.waiting} here` : '') : '';
      const card = `<div class="fl-node t-${n.type} ${sel?.id === n.id ? 'sel' : ''} ${issue ? 'bad ' + issue.level : ''}" data-id="${n.id}" tabindex="0">
        <span class="fl-ic">${STEP[n.type][0]}</span><div class="fl-tx"><b>${t}</b>${sub ? `<small>${sub}</small>` : ''}${stat ? `<small class="fl-st">${stat}</small>` : ''}</div>
        ${issue ? `<span class="fl-warn" title="${esc(issue.msg)}">${issue.level === 'error' ? '!' : '⚠'}</span>` : ''}
        <div class="fl-tools"><span class="fl-grip" draggable="true" data-drag="${n.id}" title="Drag to move">⠿</span><button data-dup="${n.id}" title="Duplicate">⧉</button><button data-del="${n.id}" title="Delete">🗑</button></div></div>`;
      if (n.type !== 'condition') return card;
      return `<div class="fl-cond">${card}<div class="fl-branches">${['yes', 'no'].map((side) => `<div class="fl-branch"><span class="fl-pill ${side}">${side === 'yes' ? '✔ Yes' : '✖ No'}</span>${seq(n[side], n.id + '.' + side, bad)}${n[side].length ? '' : '<div class="hint fl-none">Nothing here, so they carry straight on</div>'}<div class="fl-bj"></div></div>`).join('')}</div></div>`;
    };
    const slot = (path, i) => `<div class="fl-slot" data-slot="${path}:${i}"><i></i><button class="fl-plus" data-plus="${path}:${i}" title="Add a step here" aria-label="Add a step here">＋</button></div>`;
    const seq = (list, path, bad) => {
      let out = slot(path, 0);
      list.forEach((n, i) => { out += nodeHtml(n, bad); if (!(n.type === 'end')) out += slot(path, i + 1); });
      return `<div class="fl-seq">${out}</div>`;
    };
    function draw() {
      const bad = new Map(); problems().forEach((p) => { if (!bad.has(p.id) || p.level === 'error') bad.set(p.id, p); });
      const trigBad = bad.get('trigger'), ps = problems();
      $('#fl-canvas').innerHTML = `<div class="fl-node t-trigger ${sel?.id === 'trigger' ? 'sel' : ''} ${trigBad ? 'bad error' : ''}" data-id="trigger" tabindex="0"><span class="fl-ic">⚡</span><div class="fl-tx"><small>STARTS WHEN SOMEONE</small><b>${a.config.triggers.length ? a.config.triggers.map((t) => esc(trigText(t, camps, lists))).join(' <i>or</i> ') : '<i>Choose what starts this…</i>'}</b></div>${trigBad ? '<span class="fl-warn" title="Not finished">!</span>' : ''}</div>
        ${seq(a.flow, 'root', bad)}<div class="fl-finish">● Finished</div>
        ${a.config.goals.length ? `<div class="fl-goal" data-id="goals">🎯 Stops early if ${a.config.goals.map((g) => g.type === 'tag' ? `they get “${esc(g.tag || '…')}”` : g.type === 'list' ? `they join “${esc(lists.find((l) => l.id == g.list_id)?.name || '…')}”` : 'they click a link').join(' or ')}</div>` : ''}`;
      $('#fl-bar-prob').innerHTML = ps.some((p) => p.level === 'error') ? `<button class="small danger" id="fl-prob">⚠ ${ps.filter((p) => p.level === 'error').length} to fix</button>` : ps.length ? `<button class="small" id="fl-prob">ℹ ${ps.length} tip${ps.length > 1 ? 's' : ''}</button>` : '<span class="hint ok-t">✓ Ready</span>';
    }

    // ----- the settings panel on the right
    const listOpts = (v, blank) => `${blank ? `<option value="">${blank}</option>` : ''}${lists.map((l) => `<option value="${l.id}" ${l.id == v ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}`;
    const campOpts = (v) => `<option value="">Any campaign</option>${camps.map((c) => `<option value="${c.id}" ${c.id == v ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    const delayBox = (n, first) => `<div class="field"><label>${first ? 'Wait before sending' : 'Wait before this step'}</label><div class="row"><input type="number" min="0" class="mini" data-f="delay_days" value="${n.delay_days || 0}"> days <input type="number" min="0" class="mini" data-f="delay_hours" value="${n.delay_hours || 0}"> hours</div>
      <div class="chips" style="margin-top:6px">${[[0, 0, 'Right away'], [0, 1, '1 hour'], [1, 0, '1 day'], [2, 0, '2 days'], [7, 0, '1 week']].map(([d, hr, l]) => `<span class="chip" data-delay="${d}:${hr}">${l}</span>`).join('')}</div></div>`;
    function inspector() {
      const box = $('#fl-insp'); const f = sel && sel.id !== 'trigger' && sel.id !== 'goals' && sel.id !== 'settings' ? find(sel.id) : null, n = f?.n;
      const ns = n ? nodeStats(n) : null;
      const prob = problems().filter((p) => p.id === sel?.id).map((p) => `<div class="fl-note ${p.level}">${p.level === 'error' ? '⚠' : 'ℹ'} ${esc(p.msg)}</div>`).join('');
      if (sel?.id === 'trigger') {
        box.innerHTML = `<h3>⚡ What starts it</h3>${prob}${a.config.triggers.map((t, i) => `<div class="trigrow"><b>${TRIGGER_NAMES[t.type]}</b>
          ${t.type === 'list_join' ? `<select data-t="list_id" data-i="${i}">${listOpts(t.list_id, '— choose a list —')}</select>` : ''}
          ${t.type === 'tag_added' ? `<input data-t="tag" data-i="${i}" placeholder="the tag, e.g. vip" value="${esc(t.tag)}">` : ''}
          ${t.type === 'link_click' ? `<select data-t="campaign_id" data-i="${i}">${campOpts(t.campaign_id)}</select><input data-t="url_contains" data-i="${i}" placeholder="link contains… (optional)" value="${esc(t.url_contains)}">` : ''}
          ${t.type === 'email_open' ? `<select data-t="campaign_id" data-i="${i}">${campOpts(t.campaign_id)}</select>` : ''}
          ${t.type === 'survey_answered' ? `<select data-t="survey_id" data-i="${i}">${SV.map((x) => `<option value="${x.id}" ${x.id === t.survey_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') || '<option value="">(create a survey first)</option>'}</select><input type="number" min="0" max="10" data-t="min_score" data-i="${i}" placeholder="score at least… (optional)" value="${t.min_score ?? ''}" style="width:190px"><input type="number" min="0" max="10" data-t="max_score" data-i="${i}" placeholder="score at most… (optional)" value="${t.max_score ?? ''}" style="width:190px">` : ''}
          ${t.type === 'date' ? `<input data-t="field" data-i="${i}" placeholder="profile detail, e.g. Birthday" value="${esc(t.field)}"><select data-t="offset_days" data-i="${i}">${OFFSETS.map(([v, l]) => `<option value="${v}" ${v === t.offset_days ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
          <button class="small ghost danger" data-tdel="${i}">Remove</button></div>`).join('') || '<p class="hint">Add something that makes people enter the automation.</p>'}
          <div class="field" style="margin-top:10px"><select id="t-add"><option value="">＋ Add a way to start…</option>${Object.entries(TRIGGER_NAMES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
          <button class="small" id="a-enr">Also add contacts who already match</button>`;
      } else if (sel?.id === 'goals') {
        box.innerHTML = `<h3>🎯 Stop early</h3><p class="hint">For example: stop the follow-ups once they buy. People who unsubscribe always stop.</p>${a.config.goals.map((g, i) => `<div class="trigrow">${g.type === 'tag' ? `…they get the tag <input data-g="tag" data-i="${i}" value="${esc(g.tag)}" placeholder="e.g. bought">` : g.type === 'list' ? `…they join <select data-g="list_id" data-i="${i}">${listOpts(g.list_id, '— choose a list —')}</select>` : '…they click a link in this automation'}<button class="small ghost danger" data-gdel="${i}">Remove</button></div>`).join('')}
          <select id="g-add"><option value="">＋ Add a stop condition…</option><option value="tag">They get a tag</option><option value="list">They join a list</option><option value="click">They click a link in this automation</option></select>`;
      } else if (n && n.type === 'email') {
        const first = f.i === 0 && !f.parent;
        box.innerHTML = `<h3>✉️ Send an email</h3>${prob}${delayBox(n, first)}
          <div class="field"><label>Subject</label><input data-f="subject" value="${esc(n.subject)}" placeholder="e.g. Welcome, {{first_name|there}}!"></div>
          <div class="fl-prev">${esc(((n.mode === 'text' ? n.text : String(n.html || '').replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ')) || '').replace(/\s+/g, ' ').trim().slice(0, 200)) || '<i>Nothing written yet</i>'}</div>
          <div class="row" style="margin:10px 0"><button class="primary" id="fl-edit">✏ Write the email</button><span class="badge">${n.mode === 'text' ? 'plain text' : 'HTML'}</span></div>
          <div class="field"><label>Send me a test</label><div class="row"><input id="fl-to" placeholder="you@example.com" value="${esc(store.get('testTo', ''))}" style="flex:1"><button id="fl-test">Send</button></div></div>
          ${ns && ns.sent ? `<div class="fl-note">📈 ${ns.sent} sent · ${pct(ns.opens, ns.sent)} opened · ${pct(ns.clicks, ns.sent)} clicked${ns.waiting ? ` · 👥 ${ns.waiting} waiting here` : ''}</div>` : ''}`;
      } else if (n && n.type === 'wait') {
        box.innerHTML = `<h3>⏳ Wait</h3>${prob}${delayBox(n)}${ns?.waiting ? `<div class="fl-note">👥 ${ns.waiting} waiting here</div>` : ''}<p class="hint">Tip: put a wait before an “If / else” that checks opens or clicks, so people have time to act.</p>`;
      } else if (n && n.type === 'condition') {
        const r = n.rule || {};
        box.innerHTML = `<h3>🔀 If / else</h3>${prob}<div class="field"><label>If the person…</label><select data-r="kind">${Object.entries(RULES).map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${r.kind === 'has_tag' ? `<div class="field"><input data-r="tag" value="${esc(r.tag)}" placeholder="tag"></div>` : ''}${r.kind === 'in_list' ? `<div class="field"><select data-r="list_id">${listOpts(r.list_id, '— choose a list —')}</select></div>` : ''}
          ${r.kind === 'field_equals' ? `<div class="field"><input data-r="field" value="${esc(r.field)}" placeholder="detail, e.g. City"> = <input data-r="value" value="${esc(r.value)}" placeholder="value"></div>` : ''}${r.kind === 'opened_days' ? `<div class="field"><input type="number" min="1" class="mini" data-r="days" value="${r.days || 7}"> days</div>` : ''}
          <p class="hint">People who match go down <b>Yes</b> (left), everyone else down <b>No</b> (right). Both sides meet again underneath. Leave a side empty if nothing should happen there.</p>`;
      } else if (n && n.type === 'tag') {
        box.innerHTML = `<h3>🏷 Change tags</h3>${prob}<div class="field"><label>Add tags</label><input data-tags="add" value="${esc((n.add || []).join(', '))}" placeholder="vip, customer"></div><div class="field"><label>Remove tags</label><input data-tags="remove" value="${esc((n.remove || []).join(', '))}" placeholder="lead"></div>`;
      } else if (n && n.type === 'list') {
        box.innerHTML = `<h3>📋 Change lists</h3>${prob}<div class="field"><label>Add to</label><select data-list="add">${listOpts(n.add, '— no change —')}</select></div><div class="field"><label>Remove from</label><select data-list="remove">${listOpts(n.remove, '— no change —')}</select></div>`;
      } else if (n && n.type === 'end') {
        box.innerHTML = `<h3>⏹ Stop here</h3>${prob}<p class="hint">Anyone who reaches this box is finished. Use it at the end of a branch.</p>`;
      } else {
        const sum = st && st.enrolled ? `${st.enrolled} ${st.enrolled === 1 ? 'contact has' : 'contacts have'} entered · ${st.active} in progress · ${st.completed + st.stopped} finished${st.ended?.goal ? ` (${st.ended.goal} reached the goal)` : ''}${st.ended?.unsubscribed ? ` · ${st.ended.unsubscribed} unsubscribed` : ''}` : 'Nobody has entered yet.';
        box.innerHTML = `<h3>⚙ Settings</h3>${prob}<div class="field"><label>Send emails from</label><select id="a-acc">${cache.accounts.map((x) => `<option value="${x.id}" ${x.id === a.account_id ? 'selected' : ''}>${esc(x.name)} — ${esc(x.from_email || 'test sink')}</option>`).join('') || '<option value="">No accounts yet</option>'}</select></div>
          <label class="field" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="a-re" ${a.config.reenroll ? 'checked' : ''}> <span>Let the same person go through it again if it triggers again <span class="hint">(birthdays do this automatically)</span></span></label>
          <button class="small" id="a-goals">🎯 ${a.config.goals.length ? 'Edit' : 'Add'} stop conditions</button>
          <div class="fl-note" style="margin-top:12px">📊 ${esc(sum)}</div>
          <div class="row" style="margin-top:14px"><button class="small" id="a-enr">Add contacts who already match</button><button class="small danger" id="a-del">🗑 Delete</button></div>`;
      }
    }

    // ----- saving
    const setStatus = (t, bad) => { statusText = t; const el = $('#fl-status'); if (el) { el.textContent = t; el.style.color = bad ? 'var(--err)' : ''; } };
    async function persist() {
      if (saving) { dirty = true; return; }
      saving = true; dirty = false; setStatus('Saving…');
      try {
        const errors = problems().filter((p) => p.level === 'error');
        if (a.active && errors.length) { a.active = false; $('#a-act').checked = false; toast('Switched off, because something needs fixing first.', true); }
        await api('/automations/' + a.id, 'PUT', payload(a));
        st = await api(`/automations/${a.id}/stats`).catch(() => st);
        setStatus('Saved ✓ ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch (e) { setStatus('Not saved: ' + e.message, true); dirty = true; }
      saving = false; if (dirty) soon();
    }
    const soon = () => { clearTimeout(timer); timer = setTimeout(persist, 900); setStatus('Unsaved changes…'); };
    const touch = (structural = true) => { dirty = true; if (structural) draw(); soon(); };
    window.__autoFlush = () => { clearTimeout(timer); if (dirty) persist(); };

    // ----- page
    main.innerHTML = `<div class="fl-top"><div><a class="hint" href="#/automations">← All automations</a><input id="a-name" class="h1-edit" maxlength="80" value="${esc(a.name)}" aria-label="Automation name (click to rename)"><div class="hint" id="fl-status" aria-live="polite"></div></div>
      <div class="row"><span id="fl-bar-prob"></span><button id="fl-walk" title="See what a person would receive, and when">▶ Walk through</button><button id="fl-set" title="Account, repeat rules, stop conditions">⚙ Settings</button><label class="au-sw au-sw-big" title="Turn the automation on or off"><input type="checkbox" id="a-act" ${a.active ? 'checked' : ''}><span></span><em>${a.active ? 'On' : 'Off'}</em></label></div></div>
      ${a.active && st?.active ? `<div class="fl-note">👥 ${st.active} ${st.active === 1 ? 'contact is' : 'contacts are'} part-way through. Your changes apply to everyone, and contacts stay on the step they are on.</div>` : ''}
      <div id="fl-root"><div class="fl-tray" id="fl-tray"><span class="hint">Drag a step into the flow, or click it:</span>${Object.entries(STEP).map(([k, [ic, l]]) => `<span class="fl-chip t-${k}" draggable="true" data-add="${k}" title="Drag into the flow">${ic} ${l}</span>`).join('')}</div>
      <div class="fl-wrap"><div class="fl-canvas" id="fl-canvas"></div><aside class="fl-insp" id="fl-insp"></aside></div></div>`;
    const root = $('#fl-root');
    draw(); inspector(); setStatus('');
    $('#a-name').oninput = (e) => { a.name = e.target.value; soon(); };
    $('#a-act').onchange = guard(async (e) => {
      if (e.target.checked) { const errs = problems().filter((p) => p.level === 'error'); if (errs.length) { e.target.checked = false; toast(errs[0].msg, true); sel = { id: errs[0].id }; draw(); inspector(); return; } }
      a.active = e.target.checked; e.target.parentElement.querySelector('em').textContent = a.active ? 'On' : 'Off'; await persist(); if (a.active) { toast('Automation is on. People who match from now on will enter it.'); }
    });
    const choose = (id0) => { sel = id0 ? { id: id0 } : null; draw(); inspector(); };
    $('#fl-set').onclick = () => choose('settings');
    $('#fl-walk').onclick = walk_;
    $('#fl-bar-prob').onclick = (e) => {
      if (!e.target.closest('#fl-prob')) return;
      menu(e.target.closest('#fl-prob'), problems().map((p) => [`${p.level === 'error' ? '⚠' : 'ℹ'} ${esc(p.msg)}`, () => { if (p.id === 'settings' || p.id === 'trigger') choose(p.id); else { choose(p.id); $(`[data-id="${p.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }]));
    };

    // ----- adding and moving
    const insertAt = (path, i, node) => { const l = listAt(path); if (!l) return; l.splice(Math.min(i, l.length), 0, node); sel = { id: node.id }; touch(); inspector(); if (node.type === 'email') setTimeout(() => $('[data-f=subject]')?.focus(), 30); };
    const addMenu = (anchor, path, i) => menu(anchor, Object.entries(STEP).map(([k, [ic, l]]) => [`${ic} ${l}`, () => insertAt(path, i, newNode(k))]));
    const moveTo = (id0, path, i) => {
      const f = find(id0); if (!f) return;
      const target = listAt(path); if (!target) return;
      if (f.n.type === 'condition' && (path === id0 + '.yes' || path === id0 + '.no' || path.startsWith(id0 + '.') || contains(f.n, path.split('.')[0]))) return toast('A step cannot go inside itself.', true);
      let idx = i; if (target === f.list && f.i < i) idx--;
      f.list.splice(f.i, 1); target.splice(Math.min(idx, target.length), 0, f.n); sel = { id: id0 }; touch(); inspector();
    };
    $('#fl-tray').addEventListener('click', (e) => {
      const c = e.target.closest('[data-add]'); if (!c) return; const n = newNode(c.dataset.add), f = sel && find(sel.id);
      if (f) insertAt(listPath(f), f.i + 1, n); else insertAt('root', a.flow.length, n);
    });
    const listPath = (f) => (f.parent ? f.parent.id + '.' + (f.parent.yes === f.list ? 'yes' : 'no') : 'root');

    const canvas = $('#fl-canvas');
    canvas.addEventListener('click', (e) => {
      const plus = e.target.closest('[data-plus]'); if (plus) { e.stopPropagation(); const [path, i] = plus.dataset.plus.split(':'); return addMenu(plus, path, +i); }
      const dup = e.target.closest('[data-dup]'); if (dup) { const f = find(dup.dataset.dup); if (f) { const cp = JSON.parse(JSON.stringify(f.n)); const fresh = (n) => { n.id = uid(); if (n.type === 'condition') { n.yes.forEach(fresh); n.no.forEach(fresh); } }; fresh(cp); f.list.splice(f.i + 1, 0, cp); sel = { id: cp.id }; touch(); inspector(); } return; }
      const del = e.target.closest('[data-del]'); if (del) { const f = find(del.dataset.del); if (f) { const has = f.n.type === 'condition' && (f.n.yes.length || f.n.no.length); if (has && !confirm('Delete this if / else and everything inside both branches?')) return; f.list.splice(f.i, 1); if (sel?.id === f.n.id) sel = null; touch(); inspector(); } return; }
      const node = e.target.closest('[data-id]'); if (node) { choose(node.dataset.id); return; }
      choose(null);
    });
    canvas.addEventListener('keydown', (e) => { const node = e.target.closest('[data-id]'); if (node && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(node.dataset.id); } if ((e.key === 'Delete') && sel && find(sel.id) && !e.target.matches('input,select,textarea')) canvas.querySelector(`[data-del="${sel.id}"]`)?.click(); });
    root.addEventListener('dragstart', (e) => {
      const add = e.target.closest?.('[data-add]'), g = e.target.closest?.('[data-drag]');
      if (add) dragging = { add: add.dataset.add }; else if (g) { dragging = { id: g.dataset.drag }; try { e.dataTransfer.setDragImage(g.closest('.fl-node'), 20, 20); } catch {} } else return;
      e.dataTransfer.setData('text/plain', 'mailpilot'); e.dataTransfer.effectAllowed = 'copyMove'; canvas.classList.add('dragging');
    });
    let lastSlot = null;
    canvas.addEventListener('dragover', (e) => {
      if (!dragging) return; const s = e.target.closest('.fl-slot'); if (!s) return; e.preventDefault();
      if (lastSlot !== s) { lastSlot?.classList.remove('over'); s.classList.add('over'); lastSlot = s; }
    });
    canvas.addEventListener('drop', (e) => {
      if (!dragging) return; const s = e.target.closest('.fl-slot'); if (!s) return; e.preventDefault();
      const [path, i] = s.dataset.slot.split(':'), d = dragging; dragging = null; endDrag();
      if (d.add) insertAt(path, +i, newNode(d.add)); else moveTo(d.id, path, +i);
    });
    const endDrag = () => { canvas.classList.remove('dragging'); lastSlot?.classList.remove('over'); lastSlot = null; };
    root.addEventListener('dragend', () => { dragging = null; endDrag(); });

    // ----- the settings panel: changes
    const insp = $('#fl-insp');
    const cur = () => (sel && find(sel.id))?.n;
    insp.addEventListener('input', (e) => {
      const el = e.target, n = cur();
      if (el.dataset.t !== undefined) { const t = a.config.triggers[+el.dataset.i], k = el.dataset.t; t[k] = ['list_id', 'campaign_id', 'offset_days', 'survey_id', 'min_score', 'max_score'].includes(k) ? (el.value === '' ? null : +el.value) : el.value; return touch(); }
      if (el.dataset.g !== undefined) { const g = a.config.goals[+el.dataset.i], k = el.dataset.g; g[k] = k === 'list_id' ? +el.value || null : el.value; return touch(); }
      if (el.id === 'a-acc') { a.account_id = +el.value; dropForeignFroms(a); return touch(); }
      if (el.id === 'a-re') { a.config.reenroll = el.checked; return touch(false); }
      if (!n) return;
      if (el.dataset.f) { n[el.dataset.f] = el.classList.contains('mini') ? Math.max(0, +el.value || 0) : el.value; return touch(); }
      if (el.dataset.r) { const k = el.dataset.r; n.rule[k] = ['list_id', 'days'].includes(k) ? (+el.value || null) : el.value; if (k === 'kind') { n.rule = { kind: el.value, tag: '', list_id: null, field: '', value: '', days: 7 }; touch(); return inspector(); } return touch(); }
      if (el.dataset.tags) { n[el.dataset.tags] = el.value.split(',').map((x) => x.trim()).filter(Boolean); return touch(); }
      if (el.dataset.list) { n[el.dataset.list] = +el.value || null; return touch(); }
    });
    insp.addEventListener('change', (e) => { const el = e.target; if (el.id === 't-add' && el.value) { a.config.triggers.push({ list_join: { type: el.value, list_id: null }, tag_added: { type: el.value, tag: '' }, link_click: { type: el.value, campaign_id: null, url_contains: '' }, email_open: { type: el.value, campaign_id: null }, survey_answered: { type: el.value, survey_id: SV[0]?.id || null, min_score: null, max_score: null }, date: { type: el.value, field: 'Birthday', offset_days: 0, repeat: 'yearly' } }[el.value]); touch(); inspector(); }
      if (el.id === 'g-add' && el.value) { a.config.goals.push(el.value === 'tag' ? { type: 'tag', tag: '' } : el.value === 'list' ? { type: 'list', list_id: null } : { type: 'click' }); touch(); inspector(); } });
    insp.addEventListener('click', guard(async (e) => {
      const b = e.target.closest('button,.chip'); if (!b) return; const n = cur();
      if (b.dataset.delay && n) { const [d, hr] = b.dataset.delay.split(':'); n.delay_days = +d; n.delay_hours = +hr; touch(); inspector(); return; }
      if (b.dataset.tdel !== undefined) { a.config.triggers.splice(+b.dataset.tdel, 1); touch(); inspector(); return; }
      if (b.dataset.gdel !== undefined) { a.config.goals.splice(+b.dataset.gdel, 1); touch(); inspector(); if (!a.config.goals.length) choose('settings'); return; }
      if (b.id === 'a-goals') { choose('goals'); return; }
      if (b.id === 'fl-edit' && n) return emailModal(a, n, () => { draw(); inspector(); soon(); });
      if (b.id === 'fl-test' && n) {
        const to = $('#fl-to').value.trim(); if (!to) return toast('Type an email address first.', true); store.set('testTo', to);
        if (!a.account_id) return toast('Choose a sending account in Settings first.', true);
        const r = await api('/send-test', 'POST', { account_id: a.account_id, to, mode: n.mode, subject: n.subject, preheader: n.preheader || '', html: n.html || '', text: n.text || '', from_addr: n.from_addr, headers: n.headers });
        return toast('Test sent to ' + (r.sent ?? 1) + ' address(es)');
      }
      if (b.id === 'a-enr') { clearTimeout(timer); await persist(); const r = await api(`/automations/${a.id}/enroll-existing`, 'POST'); toast(`${r.enrolled} ${r.enrolled === 1 ? 'contact' : 'contacts'} added`); st = await api(`/automations/${a.id}/stats`); draw(); return inspector(); }
      if (b.id === 'a-del') { if (confirm('Delete this automation? People currently in it will stop.')) { await api('/automations/' + a.id, 'DELETE'); go('#/automations'); } }
    }));

    // ----- walk through: what one person would get, and when
    function walk_() {
      const fmt = (ms) => { const d = Math.floor(ms / 86400000), hr = Math.round((ms % 86400000) / 3600000); return d || hr ? [d && `${d} day${d === 1 ? '' : 's'}`, hr && `${hr} hour${hr === 1 ? '' : 's'}`].filter(Boolean).join(' ') : 'straight away'; };
      const run = (list, t) => {
        let out = '';
        for (const n of list) {
          if (n.type === 'email' || n.type === 'wait') t += (+n.delay_days || 0) * 86400000 + (+n.delay_hours || 0) * 3600000;
          if (n.type === 'email') out += `<li>✉️ <b>${esc(n.subject || 'Untitled email')}</b> <span class="hint">· ${t ? 'after ' + fmt(t) : 'straight away'}</span></li>`;
          else if (n.type === 'wait') out += `<li>⏳ Wait ${esc(delayWords(n.delay_days, n.delay_hours) || 'no time')}</li>`;
          else if (n.type === 'tag') out += `<li>🏷 ${esc(summary(n)[0].replace(/<[^>]+>/g, ''))}</li>`;
          else if (n.type === 'list') out += `<li>📋 ${esc(summary(n)[0].replace(/<[^>]+>/g, ''))}</li>`;
          else if (n.type === 'end') { out += '<li>⏹ <b>Stop here</b> (they are finished)</li>'; return { html: out, t }; }
          else if (n.type === 'condition') {
            const y = run(n.yes, t), no = run(n.no, t);
            out += `<li>🔀 If they ${esc(ruleText(n.rule, lists))}:<div class="wk-br"><div><b class="ok-t">✔ Yes</b><ul>${y.html || '<li class="hint">Nothing, they carry on</li>'}</ul></div><div><b style="color:var(--err)">✖ No</b><ul>${no.html || '<li class="hint">Nothing, they carry on</li>'}</ul></div></div><span class="hint">Then everyone who is still going carries on:</span></li>`;
            t = Math.max(y.t, no.t);
          }
        }
        return { html: out, t };
      };
      const r = run(a.flow, 0);
      modal(`<h2>▶ Walk through</h2><p class="sub">This is what one person experiences, in order. Times are counted from the moment they start.</p>
        <ol class="wk"><li>⚡ Someone ${a.config.triggers.length ? a.config.triggers.map((t) => esc(trigText(t, camps, lists))).join(' <i>or</i> ') : '…'}</li>${r.html}<li>● Finished${r.t ? ` <span class="hint">· about ${fmt(r.t)} after they start</span>` : ''}</li></ol>`, { wide: true });
    }

    // refresh the numbers while it runs
    every(() => { if (dragging || document.activeElement?.closest?.('#fl-insp')) return; api(`/automations/${a.id}/stats`).then((s) => { st = s; draw(); }).catch(() => {}); }, 8000);
  };

  // after the sending account changes, a step must not keep a From address the new account does not have
  function dropForeignFroms(a) {
    const have = extraFroms(cache.accounts.find((x) => x.id === a.account_id)).map((f) => f.email);
    const walk = (list) => { for (const n of list || []) { if (n.from_addr && !have.includes(n.from_addr)) n.from_addr = ''; walk(n.yes); walk(n.no); } };
    walk(a.flow);
  }

  // ------------------------------------------------------------ writing the email of a step
  function emailModal(a, s, done) {
    const m = modal(`<h2>Email</h2><div id="ed"></div><div class="field" style="margin-top:12px"><label>Replies</label><div id="s-rp"></div></div><div id="s-from" style="margin-top:12px"></div><div class="field" style="margin-top:12px"><label>Attachments</label><div id="s-att"></div><input type="file" id="s-file" multiple><div class="hint" id="s-msg"></div></div>
      <div class="row" style="margin-top:14px"><button id="sl">🧩 Start from a template</button><button class="primary" id="sk">Done</button></div>`);
    s.mode ||= 'text'; s.html ??= ''; s.text ??= '';
    const ed = createEditor($('#ed', m.el), s, { chooser: true });
    const drawAtt = async () => {
      const all = await api(`/attachments?scope=automation&owner_id=${a.id}`).catch(() => []), mine = all.filter((f) => (s.attach_ids || []).includes(f.id));
      $('#s-att', m.el).innerHTML = mine.map((f) => `<div class="row between attrow"><span>📎 ${esc(f.name)} <span class="hint">${fileKb(f.size)}</span></span><button class="small ghost danger" data-sdel="${f.id}">✕</button></div>`).join('') || '<span class="hint">No files attached to this email.</span>';
      $$('[data-sdel]', m.el).forEach((b) => b.onclick = guard(async () => { await api('/attachments/' + b.dataset.sdel, 'DELETE'); s.attach_ids = (s.attach_ids || []).filter((x) => x !== +b.dataset.sdel); drawAtt(); }));
    };
    const paintRp = () => { $('#s-rp', m.el).innerHTML = replyBox(s.reply_mode, s.reply_to, 'srp'); $$('input[name="srp"]', m.el).forEach((r) => r.onchange = () => { s.reply_mode = r.value; s.reply_to = ''; paintRp(); }); $('#srp-to', m.el).oninput = (e) => { s.reply_to = e.target.value; }; };
    paintRp(); drawAtt();
    senderFields($('#s-from', m.el), cache.accounts.find((x) => x.id === a.account_id), s);
    $('#s-file', m.el).onchange = guard(async (e) => {
      const msg = $('#s-msg', m.el); msg.textContent = 'Uploading…';
      try { for (const f of [...e.target.files]) { const r = await api('/attachments', 'POST', { scope: 'automation', owner_id: a.id, name: f.name, type: f.type, data: await readFile(f) }); s.attach_ids = [...(s.attach_ids || []), r.id]; } e.target.value = ''; msg.textContent = 'Added.'; drawAtt(); }
      catch (err) { msg.innerHTML = `<b style="color:var(--err)">${esc(err.message)}</b>`; e.target.value = ''; }
    });
    $('#sl', m.el).onclick = templatePicker(s, ed);
    $('#sk', m.el).onclick = () => { m.close(); done(); };
  }
}
