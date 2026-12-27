// The automation list and builder: a node canvas you build from the trigger down.
//   trigger (what starts it) -> steps (email, wait, tag, list, stop) -> if/else branches that split and rejoin
// Select a box to edit it in the side panel, drag it or use Alt + arrows to move it, press + on a connector to add one.
import { createMenu } from './ui.js';
import { icon } from './icons.js';
import { senderFields, extraFroms } from './sender.js';

export function initAutomations(h) {
  const { $, $$, esc, toast, guard, api, modal, main, go, dt, pct, every, nav, store, cache, views, createEditor, templatePicker, replyBox, fileKb, readFile, ask, loadClassic } = h;
  const menu = createMenu();
  const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ------------------------------------------------------------ words
  const STEP = { email: ['mail', 'Send an email'], wait: ['clock', 'Wait'], condition: ['branch', 'If / else'], tag: ['tag', 'Change tags'], list: ['list', 'Change lists'], end: ['pause', 'Stop here'] };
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
    ['welcome', 'mail', 'Welcome series', 'Greet new subscribers over a week: a hello, how to get started, and a friendly question.', 'list', () => [
      mail('Welcome, {{first_name|there}}!', 'Hi {{first_name|there}},\n\nThanks for joining us. Here is what you can expect from us…\n\nTalk soon,'), wait(2),
      mail('Here is how to get started', 'Hi {{first_name|there}},\n\nA quick guide to the three things most people do first…', 0), wait(3),
      mail('A quick question for you', 'Hi {{first_name|there}},\n\nWhat would you most like to hear from us? Just hit reply and tell us.', 0)]],
    ['nurture', 'branch', 'Follow up on interest', 'Send an email, then give contacts who clicked something different from contacts who did not.', 'list', () => [
      mail('Something you might like', 'Hi {{first_name|there}},\n\nHere is something we think you will find useful: https://example.com', 0), wait(2),
      cond('clicked_previous', [tag('interested'), mail('Great, here is more', 'Hi {{first_name|there}},\n\nSince you had a look, here is the next step…', 0)], [mail('Did you miss this?', 'Hi {{first_name|there}},\n\nIn case it got buried, here it is again: https://example.com', 0)]),
      wait(3), mail('What next?', 'Hi {{first_name|there}},\n\nIf you would like to talk, just reply to this email.', 0)]],
    ['winback', 'refresh', 'Win back quiet subscribers', 'Reach out to contacts who stopped opening, and tag the ones who never come back.', 'tag', () => [
      mail('We miss you, {{first_name|there}}', 'Hi {{first_name|there}},\n\nIt has been a while. Is there anything you would like to see from us?', 0), wait(5),
      cond('opened_previous', [tag('engaged')], [mail('Should we stay in touch?', 'Hi {{first_name|there}},\n\nIf you would rather not hear from us, no hard feelings: just unsubscribe below.', 0), wait(7), tag('cold')])]],
    ['birthday', 'calendar', 'Birthday wish', 'A short note on the day. Needs a “Birthday” detail on your contacts.', 'date', () => [mail('Happy birthday, {{first_name|there}}!', 'Hi {{first_name|there}},\n\nWishing you a very happy birthday from all of us.', 0)]],
    ['thanks', 'link', 'Thank people who click', 'When someone clicks a link, thank them and tag them so you can follow up.', 'click', () => [tag('clicked'), mail('Thanks for your interest', 'Hi {{first_name|there}},\n\nThanks for taking a look. If you have questions, just reply.', 0)]],
    ['blank', 'plus', 'Start from nothing', 'An empty flow. Add your own steps.', '', () => []],
  ];

  // ------------------------------------------------------------ the list of automations
  const count = (nodes = []) => nodes.reduce((n, x) => n + 1 + (x.type === 'condition' ? count(x.yes) + count(x.no) : 0), 0);
  const stepCount = (a) => (a.flow ? count(a.flow) : a.steps.length);
  const toggle = (checked, attrs, label) => `<label class="au-sw"><input type="checkbox" role="switch" ${attrs} ${checked ? 'checked' : ''} aria-label="${esc(label)}"><span></span></label>`;
  const filt = { show: 'all', q: '' };
  views.automations = async () => {
    const my = nav();
    const [list, camps] = await Promise.all([api('/automations'), api('/campaigns'), loadSurveys(), h.loadRefs()]);
    if (my !== nav()) return;
    const lists = cache.lists, picked = new Set();
    const startsWhen = (a) => (a.config.triggers.length ? 'When someone ' + a.config.triggers.map((t) => esc(trigText(t, camps, lists))).join(' <i>or</i> ') : `<span class="au-nostart">${icon('alert', 13)} No start chosen yet</span>`);
    const on = list.filter((a) => a.active).length, going = list.reduce((n, a) => n + a.enrolled - a.completed, 0), done = list.reduce((n, a) => n + a.completed, 0);
    main.innerHTML = `<div class="page-head"><div><h1>Automations</h1><p class="sub">Emails and actions that run by themselves when something happens to a contact.</p></div><button class="primary" id="a-new">${icon('plus')} New automation</button></div>
      ${list.length ? `<div class="kpis"><div class="kpi"><span>Switched on</span><b>${on}</b><small>of ${list.length}</small></div><div class="kpi"><span>In progress</span><b>${going}</b><small>contacts part-way through</small></div><div class="kpi"><span>Finished</span><b>${done}</b><small>since the start</small></div></div>
        <div class="toolbar"><div class="seg" id="au-show" role="group" aria-label="Show">${[['all', 'All', list.length], ['on', 'On', on], ['off', 'Off', list.length - on]].map(([k, l, n]) => `<button type="button" data-show="${k}" class="${filt.show === k ? 'on' : ''}" aria-pressed="${filt.show === k}">${l} <small>${n}</small></button>`).join('')}</div>
          <input type="search" id="au-q" placeholder="Search automations" aria-label="Search automations" value="${esc(filt.q)}">
          <div class="au-bulk" id="au-bulk" hidden><b id="au-n"></b><button class="small" data-bulk="on">${icon('play', 14)} Turn on</button><button class="small" data-bulk="off">${icon('pause', 14)} Turn off</button><button class="small danger" data-bulk="del">${icon('trash', 14)} Delete</button></div></div>
        <div class="au-table" role="table" aria-label="Automations">
          <div class="au-tr au-th" role="row"><span role="columnheader"><input type="checkbox" id="au-all" aria-label="Select all shown"></span><span role="columnheader">Automation</span><span role="columnheader">Status</span><span role="columnheader" class="num">Steps</span><span role="columnheader" class="num">In progress</span><span role="columnheader" class="num">Finished</span><span role="columnheader"><span class="sr-only">Actions</span></span></div>
          <div id="au-rows" role="rowgroup"></div></div>`
        : `<div class="card empty">${icon('automations', 32)}<h2>No automations yet</h2><p>An automation sends the right email at the right time without you doing anything. Start from a ready-made one and change the words.</p><button class="primary" id="a-new2">${icon('plus')} Make your first automation</button></div>`}`;
    const open = () => recipeModal(list, camps);
    $('#a-new').onclick = open; $('#a-new2')?.addEventListener('click', open);
    if (!list.length) return;
    const visible = () => list.filter((a) => (filt.show === 'all' || (filt.show === 'on') === !!a.active) && (!filt.q || a.name.toLowerCase().includes(filt.q.toLowerCase())));
    const bulkBar = () => {
      const v = visible(), all = $('#au-all'), n = v.filter((a) => picked.has(a.id)).length;
      $('#au-bulk').hidden = !picked.size; $('#au-n').textContent = `${picked.size} selected`;
      all.checked = !!v.length && n === v.length; all.indeterminate = n > 0 && n < v.length;
    };
    const rows = () => {
      const v = visible();
      $('#au-rows').innerHTML = v.map((a) => `<div class="au-tr ${picked.has(a.id) ? 'sel' : ''}" role="row" data-id="${a.id}"><span role="cell"><input type="checkbox" data-pick="${a.id}" ${picked.has(a.id) ? 'checked' : ''} aria-label="Select ${esc(a.name)}"></span>
        <span role="cell" class="au-main"><a class="au-name" href="#/automation/${a.id}">${esc(a.name)}</a><small>${startsWhen(a)}</small></span>
        <span role="cell" class="au-state">${toggle(a.active, `data-act="${a.id}"`, `Turn ${a.name} on or off`)}<span class="badge ${a.active ? 'ok' : ''}">${a.active ? 'On' : 'Off'}</span></span>
        <span role="cell" class="num" data-l="steps">${stepCount(a)}</span><span role="cell" class="num" data-l="in progress">${a.enrolled - a.completed}</span><span role="cell" class="num" data-l="finished">${a.completed}</span>
        <span role="cell" class="au-act"><button class="small ghost icon" data-more="${a.id}" aria-label="More actions for ${esc(a.name)}" aria-haspopup="menu">${icon('more')}</button></span></div>`).join('') || '<div class="au-none">No automation matches. Change the filter or the search.</div>';
      bulkBar();
    };
    rows();
    $('#au-q').oninput = (e) => { filt.q = e.target.value; rows(); };
    $('#au-show').onclick = (e) => { const b = e.target.closest('[data-show]'); if (!b) return; filt.show = b.dataset.show; $$('#au-show button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); rows(); };
    $('#au-all').onchange = (e) => { visible().forEach((a) => (e.target.checked ? picked.add(a.id) : picked.delete(a.id))); rows(); };
    $('#au-rows').addEventListener('change', guard(async (e) => {
      const el = e.target;
      if (el.dataset.pick) { picked[el.checked ? 'add' : 'delete'](+el.dataset.pick); el.closest('.au-tr').classList.toggle('sel', el.checked); return bulkBar(); }
      if (el.dataset.act) {
        const a = list.find((x) => x.id == el.dataset.act); el.disabled = true;
        try { await save(a, { active: el.checked }); } catch (err) { el.checked = !el.checked; el.disabled = false; throw err; }
        toast(el.checked ? 'Automation is on' : 'Automation is off'); views.automations();
      }
    }));
    $('#au-rows').addEventListener('click', (e) => {
      const b = e.target.closest('[data-more]');
      if (b) {
        e.stopPropagation(); const a = list.find((x) => x.id == b.dataset.more);
        return menu(b, [[`${icon('edit', 14)} Open`, () => go('#/automation/' + a.id)], [`${icon('copy', 14)} Duplicate`, guard(async () => { const r = await api('/automations', 'POST', { ...payload(a, true), name: a.name + ' (copy)', active: false }); toast('Copy made. It is switched off.'); go('#/automation/' + r.id); })],
          [`${icon('trash', 14)} Delete…`, guard(async () => { if (!confirm(`Delete “${a.name}”? People currently in it will stop.`)) return; await api('/automations/' + a.id, 'DELETE'); toast('Deleted'); views.automations(); }), true]]);
      }
      const r = e.target.closest('.au-tr[data-id]');
      if (r && !e.target.closest('a,input,label,button')) go('#/automation/' + r.dataset.id);
    });
    $('#au-bulk').onclick = guard(async (e) => {
      const b = e.target.closest('[data-bulk]'); if (!b) return;
      const what = b.dataset.bulk, sel = list.filter((a) => picked.has(a.id));
      if (what === 'del' && !confirm(`Delete ${plural(sel.length, 'automation')}? People currently in them will stop.`)) return;
      if (what === 'on' && !confirm(`Turn on ${plural(sel.length, 'automation')}?`)) return;
      b.disabled = true;
      try { for (const a of sel) { if (what === 'del') await api('/automations/' + a.id, 'DELETE'); else await save(a, { active: what === 'on' }); } toast(what === 'del' ? 'Deleted' : what === 'on' ? 'Turned on' : 'Turned off'); }
      finally { views.automations(); }
    });
  };
  // what to send to the server for an automation
  const payload = (a, copy) => ({ name: a.name, account_id: a.account_id, config: { triggers: a.config.triggers, goals: a.config.goals, reenroll: a.config.reenroll }, ...(a.flow ? { flow: copy ? strip(a.flow) : a.flow } : { steps: a.steps }), active: a.active });
  const strip = (flow) => JSON.parse(JSON.stringify(flow)).map(function fix(n) { if (n.attach_ids) n.attach_ids = []; if (n.type === 'condition') { n.yes = n.yes.map(fix); n.no = n.no.map(fix); } return n; });
  const save = (a, over) => api('/automations/' + a.id, 'PUT', { ...payload(a), ...over });

  function recipeModal(list, camps) {
    const m = modal(`<h2>New automation</h2><p class="sub">Pick a starting point. You can change everything afterwards.</p>
      <div class="au-recipes">${RECIPES.map(([k, ic, n, d]) => `<button type="button" class="au-recipe" data-k="${k}"><span class="au-ric">${icon(ic, 18)}</span><span><b>${esc(n)}</b><small>${esc(d)}</small></span></button>`).join('')}</div>`);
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
    let st = stats, sel = null, dirty = false, saving = false, dragging = null, timer = 0, zoom = Math.max(0.5, Math.min(1.25, +store.get('flZoom', 1) || 1));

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
      for (const t of a.config.triggers) if ((t.type === 'list_join' && !t.list_id) || (t.type === 'tag_added' && !t.tag) || (t.type === 'survey_answered' && !t.survey_id) || (t.type === 'date' && !t.field)) p('trigger', 'error', 'The start of this automation is not finished.');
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
    const listName = (id0) => lists.find((l) => l.id == id0)?.name || '?';
    // [title, detail] as plain text; escaped where it is printed
    const summary = (n) => {
      if (n.type === 'email') return [n.subject || 'No subject yet', `${n.delay_days || n.delay_hours ? 'after ' + delayWords(n.delay_days, n.delay_hours) : 'right away'} · ${n.mode === 'text' ? 'plain text' : 'HTML'}`];
      if (n.type === 'wait') return [`Wait ${delayWords(n.delay_days, n.delay_hours) || 'no time'}`, ''];
      if (n.type === 'condition') return [`If they ${ruleText(n.rule, lists)}`, ''];
      if (n.type === 'tag') return [[n.add?.length && `Add ${n.add.map((t) => '“' + t + '”').join(', ')}`, n.remove?.length && `Remove ${n.remove.map((t) => '“' + t + '”').join(', ')}`].filter(Boolean).join(' · ') || 'Choose a tag', ''];
      if (n.type === 'list') return [[n.add && `Add to “${listName(n.add)}”`, n.remove && `Remove from “${listName(n.remove)}”`].filter(Boolean).join(' · ') || 'Choose a list', ''];
      return ['This person is done', ''];
    };
    const issueHtml = (issue) => (issue ? `<div class="fl-issue ${issue.level}">${icon('alert', 13)}<span>${esc(issue.msg)}</span></div>` : '');
    const hit = (id0, ic, kind, title, sub, label) => `<button type="button" class="fl-hit" data-key="n-${id0}" aria-pressed="${sel?.id === id0}" aria-label="${esc(label)}"><span class="fl-ic">${icon(ic, 16)}</span><span class="fl-tx"><small>${kind}</small><b>${title}</b>${sub ? `<em>${sub}</em>` : ''}</span></button>`;
    const nodeHtml = (n, bad) => {
      const [t, sub] = summary(n), ns = nodeStats(n), issue = bad.get(n.id), [ic, kind] = STEP[n.type];
      const bits = ns ? [n.type === 'email' && ns.sent && `${ns.sent} sent`, n.type === 'email' && ns.sent && `${pct(ns.opens, ns.sent)} opened`, n.type === 'email' && ns.sent && `${pct(ns.clicks, ns.sent)} clicked`, ns.waiting && `${ns.waiting} waiting here`].filter(Boolean) : [];
      const card = `<div class="fl-node t-${n.type} ${sel?.id === n.id ? 'sel' : ''} ${issue ? 'bad ' + issue.level : ''}" data-id="${n.id}">
        ${hit(n.id, ic, kind, esc(t), esc(sub), `${kind}: ${t}${issue ? '. Needs attention: ' + issue.msg : ''}`)}
        ${bits.length ? `<div class="fl-st">${bits.map((b) => `<span>${b}</span>`).join('')}</div>` : ''}${issueHtml(issue)}
        <div class="fl-tools"><button type="button" class="fl-grip" draggable="true" data-drag="${n.id}" tabindex="-1" aria-label="Drag to move" title="Drag to move">${icon('grip', 14)}</button><button type="button" data-dup="${n.id}" data-key="dup-${n.id}" aria-label="Duplicate" title="Duplicate (Ctrl+D)">${icon('copy', 14)}</button><button type="button" data-del="${n.id}" data-key="del-${n.id}" aria-label="Delete" title="Delete (Del)">${icon('trash', 14)}</button></div></div>`;
      if (n.type !== 'condition') return card;
      return `<div class="fl-cond">${card}<div class="fl-branches">${['yes', 'no'].map((side) => `<div class="fl-branch ${side}" role="group" aria-label="${side === 'yes' ? 'Yes' : 'No'} branch"><span class="fl-pill ${side}">${icon(side === 'yes' ? 'check' : 'x', 12)} ${side === 'yes' ? 'Yes' : 'No'}</span>${seq(n[side], n.id + '.' + side, bad)}${n[side].length ? '' : '<div class="fl-none">Nothing here, they carry straight on</div>'}<div class="fl-fill"></div><div class="fl-bj"></div></div>`).join('')}</div></div>`;
    };
    const slot = (path, i) => `<div class="fl-slot" data-slot="${path}:${i}"><button type="button" class="fl-plus" data-plus="${path}:${i}" data-key="plus-${path}-${i}" title="Add a step here" aria-label="Add a step here" aria-haspopup="menu">${icon('plus', 14)}</button></div>`;
    const seq = (list, path, bad) => {
      let out = slot(path, 0);
      list.forEach((n, i) => { out += nodeHtml(n, bad); out += n.type !== 'end' ? slot(path, i + 1) : i < list.length - 1 ? '<div class="fl-gap"></div>' : ''; });
      return `<div class="fl-seq">${out}</div>`;
    };
    function draw() {
      const stage = $('#fl-stage'); if (!stage) return;
      const ps = problems(), bad = new Map(); ps.forEach((p) => { if (!bad.has(p.id) || p.level === 'error') bad.set(p.id, p); });
      const trigBad = bad.get('trigger'), words = a.config.triggers.map((t) => trigText(t, camps, lists));
      const focused = stage.contains(document.activeElement) ? document.activeElement.dataset.key : null;
      stage.innerHTML = `<div class="fl-node t-trigger ${sel?.id === 'trigger' ? 'sel' : ''} ${trigBad ? 'bad error' : ''}" data-id="trigger">
          ${hit('trigger', 'automations', 'Starts when someone', words.length ? words.map(esc).join(' <i>or</i> ') : 'Choose what starts this…', '', 'Trigger: ' + (words.join(' or ') || 'not chosen'))}${issueHtml(trigBad)}</div>
        ${seq(a.flow, 'root', bad)}<div class="fl-finish">${icon('check', 13)} Finished</div>
        ${a.config.goals.length ? `<button type="button" class="fl-goal ${sel?.id === 'goals' ? 'sel' : ''}" data-id="goals" data-key="n-goals">${icon('star', 14)} <span>Stops early if ${a.config.goals.map((g) => g.type === 'tag' ? `they get “${esc(g.tag || '…')}”` : g.type === 'list' ? `they join “${esc(lists.find((l) => l.id == g.list_id)?.name || '…')}”` : 'they click a link').join(' or ')}</span></button>` : ''}`;
      if (focused) stage.querySelector(`[data-key="${focused}"]`)?.focus({ preventScroll: true });
      const errs = ps.filter((p) => p.level === 'error').length;
      $('#fl-bar-prob').innerHTML = errs ? `<button class="small danger" id="fl-prob" aria-haspopup="menu">${icon('alert', 14)} ${errs} to fix</button>` : ps.length ? `<button class="small" id="fl-prob" aria-haspopup="menu">${icon('info', 14)} ${plural(ps.length, 'tip')}</button>` : `<span class="badge ok">${icon('check', 12)} Ready</span>`;
      const goal = st?.ended?.goal || 0, left = st?.ended?.unsubscribed || 0;
      $('#fl-nums').innerHTML = [['Entered', st?.enrolled || 0], ['In progress', st?.active || 0], ['Finished', (st?.completed || 0) + (st?.stopped || 0)], ['Reached goal', goal], ['Unsubscribed', left]].map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('');
      $('#fl-state').innerHTML = `<span class="badge ${a.active ? 'ok' : ''}">${a.active ? 'On' : 'Off'}</span>`;
      const live = $('#fl-live');
      live.hidden = !(a.active && st?.active);
      if (!live.hidden) live.innerHTML = `${icon('info', 14)}<span>${st.active} ${st.active === 1 ? 'contact is' : 'contacts are'} part-way through. Your changes apply to everyone, and contacts stay on the step they are on.</span>`;
    }

    // ----- the settings panel on the right
    const listOpts = (v, blank) => `${blank ? `<option value="">${blank}</option>` : ''}${lists.map((l) => `<option value="${l.id}" ${l.id == v ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}`;
    const campOpts = (v) => `<option value="">Any campaign</option>${camps.map((c) => `<option value="${c.id}" ${c.id == v ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    const delayBox = (n, first) => `<div class="field"><label>${first ? 'Wait before sending' : 'Wait before this step'}</label><div class="row fl-delay"><input type="number" min="0" class="mini" data-f="delay_days" value="${n.delay_days || 0}" aria-label="Days"> days <input type="number" min="0" class="mini" data-f="delay_hours" value="${n.delay_hours || 0}" aria-label="Hours"> hours</div>
      <div class="chips fl-quick">${[[0, 0, 'Right away'], [0, 1, '1 hour'], [1, 0, '1 day'], [2, 0, '2 days'], [7, 0, '1 week']].map(([d, hr, l]) => `<button type="button" class="chip ${(+n.delay_days || 0) === d && (+n.delay_hours || 0) === hr ? 'on' : ''}" data-delay="${d}:${hr}">${l}</button>`).join('')}</div></div>`;
    const panelHead = (ic, title) => `<div class="fl-ph"><span class="fl-ic">${icon(ic, 16)}</span><h2>${title}</h2><button type="button" class="small ghost icon fl-close" data-close aria-label="Close panel">${icon('x', 14)}</button></div>`;
    const stepTools = (f) => `<div class="fl-foot"><button type="button" class="small" data-shift="-1" ${f.i ? '' : 'disabled'} title="Alt + up arrow">${icon('chevronDown', 14)} Move up</button><button type="button" class="small" data-shift="1" ${f.i < f.list.length - 1 ? '' : 'disabled'} title="Alt + down arrow">${icon('chevronDown', 14)} Move down</button><button type="button" class="small" data-pdup>${icon('copy', 14)} Duplicate</button><button type="button" class="small danger" data-pdel>${icon('trash', 14)} Delete</button></div>`;
    function inspector() {
      const box = $('#fl-insp'); if (!box) return; const f = sel && sel.id !== 'trigger' && sel.id !== 'goals' && sel.id !== 'settings' ? find(sel.id) : null, n = f?.n;
      const ns = n ? nodeStats(n) : null;
      const prob = problems().filter((p) => p.id === sel?.id).map((p) => `<div class="fl-note ${p.level}">${icon(p.level === 'error' ? 'alert' : 'info', 14)}<span>${esc(p.msg)}</span></div>`).join('');
      if (sel?.id === 'trigger') {
        box.innerHTML = `${panelHead('automations', 'What starts it')}${prob}${a.config.triggers.map((t, i) => `<div class="trigrow"><b>${TRIGGER_NAMES[t.type]}</b>
          ${t.type === 'list_join' ? `<select aria-label="List" data-t="list_id" data-i="${i}">${listOpts(t.list_id, '— choose a list —')}</select>` : ''}
          ${t.type === 'tag_added' ? `<input data-t="tag" data-i="${i}" placeholder="the tag, e.g. vip" value="${esc(t.tag)}">` : ''}
          ${t.type === 'link_click' ? `<select data-t="campaign_id" data-i="${i}">${campOpts(t.campaign_id)}</select><input data-t="url_contains" data-i="${i}" placeholder="link contains… (optional)" value="${esc(t.url_contains)}">` : ''}
          ${t.type === 'email_open' ? `<select data-t="campaign_id" data-i="${i}">${campOpts(t.campaign_id)}</select>` : ''}
          ${t.type === 'survey_answered' ? `<select data-t="survey_id" data-i="${i}">${SV.map((x) => `<option value="${x.id}" ${x.id === t.survey_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('') || '<option value="">(create a survey first)</option>'}</select><input type="number" min="0" max="10" data-t="min_score" data-i="${i}" placeholder="score at least… (optional)" value="${t.min_score ?? ''}" style="width:190px"><input type="number" min="0" max="10" data-t="max_score" data-i="${i}" placeholder="score at most… (optional)" value="${t.max_score ?? ''}" style="width:190px">` : ''}
          ${t.type === 'date' ? `<input data-t="field" data-i="${i}" placeholder="profile detail, e.g. Birthday" value="${esc(t.field)}"><select data-t="offset_days" data-i="${i}">${OFFSETS.map(([v, l]) => `<option value="${v}" ${v === t.offset_days ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}
          <button class="small ghost danger" data-tdel="${i}">${icon('trash', 13)} Remove</button></div>`).join('') || '<p class="hint">Add something that makes people enter the automation.</p>'}
          <div class="field fl-add"><select id="t-add" aria-label="Add a way to start"><option value="">Add a way to start…</option>${Object.entries(TRIGGER_NAMES).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
          <button class="small" id="a-enr">Also add contacts who already match</button>`;
      } else if (sel?.id === 'goals') {
        box.innerHTML = `${panelHead('star', 'Stop early')}<p class="hint">For example: stop the follow-ups once they buy. People who unsubscribe always stop.</p>${a.config.goals.map((g, i) => `<div class="trigrow">${g.type === 'tag' ? `…they get the tag <input data-g="tag" data-i="${i}" value="${esc(g.tag)}" placeholder="e.g. bought">` : g.type === 'list' ? `…they join <select data-g="list_id" data-i="${i}">${listOpts(g.list_id, '— choose a list —')}</select>` : '…they click a link in this automation'}<button class="small ghost danger" data-gdel="${i}">${icon('trash', 13)} Remove</button></div>`).join('')}
          <select id="g-add" aria-label="Add a stop condition"><option value="">Add a stop condition…</option><option value="tag">They get a tag</option><option value="list">They join a list</option><option value="click">They click a link in this automation</option></select>`;
      } else if (n && n.type === 'email') {
        const first = f.i === 0 && !f.parent;
        box.innerHTML = `${panelHead('mail', 'Send an email')}${prob}${delayBox(n, first)}
          <div class="field"><label>Subject</label><input data-f="subject" value="${esc(n.subject)}" placeholder="e.g. Welcome, {{first_name|there}}!"></div>
          <div class="fl-prev">${esc(((n.mode === 'text' ? n.text : String(n.html || '').replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, ' ')) || '').replace(/\s+/g, ' ').trim().slice(0, 200)) || '<i>Nothing written yet</i>'}</div>
          <div class="row fl-write"><button class="primary" id="fl-edit">${icon('edit', 14)} Write the email</button><span class="badge">${n.mode === 'text' ? 'plain text' : 'HTML'}</span></div>
          <div class="field"><label>Send me a test</label><div class="row"><input id="fl-to" aria-label="Test email address" placeholder="you@example.com" value="${esc(store.get('testTo', ''))}" style="flex:1"><button id="fl-test">Send</button></div></div>
          ${ns && ns.sent ? `<div class="fl-note">${icon('analytics', 14)}<span>${ns.sent} sent · ${pct(ns.opens, ns.sent)} opened · ${pct(ns.clicks, ns.sent)} clicked${ns.waiting ? ` · ${ns.waiting} waiting here` : ''}</span></div>` : ''}`;
      } else if (n && n.type === 'wait') {
        box.innerHTML = `${panelHead('clock', 'Wait')}${prob}${delayBox(n)}${ns?.waiting ? `<div class="fl-note">${icon('contacts', 14)}<span>${ns.waiting} waiting here</span></div>` : ''}<p class="hint">Tip: put a wait before an “If / else” that checks opens or clicks, so people have time to act.</p>`;
      } else if (n && n.type === 'condition') {
        const r = n.rule || {};
        box.innerHTML = `${panelHead('branch', 'If / else')}${prob}<div class="field"><label>If the person…</label><select data-r="kind">${Object.entries(RULES).map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
          ${r.kind === 'has_tag' ? `<div class="field"><input data-r="tag" value="${esc(r.tag)}" placeholder="tag"></div>` : ''}${r.kind === 'in_list' ? `<div class="field"><select data-r="list_id">${listOpts(r.list_id, '— choose a list —')}</select></div>` : ''}
          ${r.kind === 'field_equals' ? `<div class="field"><input data-r="field" value="${esc(r.field)}" placeholder="detail, e.g. City"> = <input data-r="value" value="${esc(r.value)}" placeholder="value"></div>` : ''}${r.kind === 'opened_days' ? `<div class="field"><input type="number" min="1" class="mini" data-r="days" value="${r.days || 7}"> days</div>` : ''}
          <p class="hint">People who match go down <b>Yes</b> (left), everyone else down <b>No</b> (right). Both sides meet again underneath. Leave a side empty if nothing should happen there.</p>`;
      } else if (n && n.type === 'tag') {
        box.innerHTML = `${panelHead('tag', 'Change tags')}${prob}<div class="field"><label>Add tags</label><input data-tags="add" value="${esc((n.add || []).join(', '))}" placeholder="vip, customer"></div><div class="field"><label>Remove tags</label><input data-tags="remove" value="${esc((n.remove || []).join(', '))}" placeholder="lead"></div>`;
      } else if (n && n.type === 'list') {
        box.innerHTML = `${panelHead('list', 'Change lists')}${prob}<div class="field"><label>Add to</label><select data-list="add">${listOpts(n.add, '— no change —')}</select></div><div class="field"><label>Remove from</label><select data-list="remove">${listOpts(n.remove, '— no change —')}</select></div>`;
      } else if (n && n.type === 'end') {
        box.innerHTML = `${panelHead('pause', 'Stop here')}${prob}<p class="hint">Anyone who reaches this box is finished. Use it at the end of a branch.</p>`;
      } else {
        const sum = st && st.enrolled ? `${st.enrolled} ${st.enrolled === 1 ? 'contact has' : 'contacts have'} entered · ${st.active} in progress · ${st.completed + st.stopped} finished${st.ended?.goal ? ` (${st.ended.goal} reached the goal)` : ''}${st.ended?.unsubscribed ? ` · ${st.ended.unsubscribed} unsubscribed` : ''}` : 'Nobody has entered yet.';
        box.innerHTML = `${panelHead('settings', 'Settings')}${prob}<div class="field"><label>Send emails from</label><select id="a-acc">${cache.accounts.map((x) => `<option value="${x.id}" ${x.id === a.account_id ? 'selected' : ''}>${esc(x.name)} — ${esc(x.from_email || 'test sink')}</option>`).join('') || '<option value="">No accounts yet</option>'}</select></div>
          <label class="field" style="display:flex;gap:8px;align-items:flex-start"><input type="checkbox" id="a-re" ${a.config.reenroll ? 'checked' : ''}> <span>Let the same person go through it again if it triggers again <span class="hint">(birthdays do this automatically)</span></span></label>
          <button class="small" id="a-goals">${icon('star', 14)} ${a.config.goals.length ? 'Edit' : 'Add'} stop conditions</button>
          <div class="fl-note">${icon('analytics', 14)}<span>${esc(sum)}</span></div>
          <div class="fl-foot"><button class="small" id="a-enr">${icon('contacts', 14)} Add contacts who already match</button><button class="small danger" id="a-del">${icon('trash', 14)} Delete</button></div>
          <p class="hint fl-keys">Keys on the canvas: <span class="kbd">↑</span> <span class="kbd">↓</span> move between steps, <span class="kbd">Alt</span> + arrows reorder, <span class="kbd">Ctrl</span> <span class="kbd">D</span> duplicate, <span class="kbd">Del</span> delete.</p>`;
      }
      if (n) box.insertAdjacentHTML('beforeend', stepTools(f));
      box.classList.toggle('open', !!sel);
      box.querySelectorAll('.field, .trigrow').forEach((w) => { const l = w.querySelector('label:not([for])'), c = w.querySelector('input:not([type=checkbox]),select,textarea'); if (l && c && !l.contains(c) && !c.getAttribute('aria-label')) c.setAttribute('aria-label', l.textContent.trim()); });
    }

    // ----- saving
    const setStatus = (t, bad) => { const el = $('#fl-status'); if (el) { el.textContent = t; el.classList.toggle('bad', !!bad); } };
    async function persist() {
      if (saving) { dirty = true; return; }
      saving = true; dirty = false; setStatus('Saving…');
      try {
        const errors = problems().filter((p) => p.level === 'error');
        if (a.active && errors.length) { a.active = false; const sw = $('#a-act'); if (sw) { sw.checked = false; draw(); } toast('Switched off, because something needs fixing first.', true); }
        await api('/automations/' + a.id, 'PUT', payload(a));
        st = await api(`/automations/${a.id}/stats`).catch(() => st);
        setStatus('Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      } catch (e) { setStatus('Not saved: ' + e.message, true); dirty = true; }
      saving = false; if (dirty) soon();
    }
    const soon = () => { clearTimeout(timer); timer = setTimeout(persist, 900); setStatus('Unsaved changes…'); };
    const touch = (structural = true) => { dirty = true; if (structural) draw(); soon(); };
    window.__autoFlush = () => { clearTimeout(timer); if (dirty) persist(); };

    // ----- page
    main.innerHTML = `<div class="fl-page"><h1 class="sr-only" id="fl-h1">${esc(a.name)}</h1>
      <div class="fl-top"><div class="fl-id"><a class="btn small ghost icon" href="#/automations" aria-label="All automations" title="All automations">${icon('chevronLeft')}</a><div><input id="a-name" class="fl-name" maxlength="80" value="${esc(a.name)}" aria-label="Automation name">
          <div class="fl-sub"><span id="fl-state"></span><span id="fl-status" aria-live="polite">All changes saved</span></div></div></div>
        <div class="fl-actions"><span id="fl-bar-prob"></span><button id="fl-walk" title="See what a person would receive, and when">${icon('play', 14)} Walk through</button><button id="fl-set" title="Account, repeat rules, stop conditions">${icon('settings', 14)} Settings</button><label class="au-sw au-sw-big" title="Turn the automation on or off"><input type="checkbox" role="switch" id="a-act" ${a.active ? 'checked' : ''}><span></span><em>${a.active ? 'On' : 'Off'}</em></label></div></div>
      <dl class="fl-nums" id="fl-nums" aria-label="Enrolment numbers"></dl>
      <div class="fl-note" id="fl-live" hidden></div>
      <div id="fl-root" class="fl-wrap"><div class="fl-board">
          <div class="fl-tray" id="fl-tray" role="toolbar" aria-label="Add a step"><span class="fl-tray-l">Add</span>${Object.entries(STEP).map(([k, [ic, l]]) => `<button type="button" class="fl-chip t-${k}" draggable="true" data-add="${k}" title="Click to add after the selected step, or drag into the flow">${icon(ic, 14)} ${l}</button>`).join('')}</div>
          <div class="fl-canvas" id="fl-canvas" role="region" aria-label="Automation flow"><div class="fl-stage" id="fl-stage"></div></div>
          <div class="fl-zoom" role="group" aria-label="Zoom"><button type="button" class="small ghost icon" data-zoom="out" aria-label="Zoom out">−</button><button type="button" class="small ghost" data-zoom="reset" id="fl-zv" title="Back to 100%"></button><button type="button" class="small ghost icon" data-zoom="in" aria-label="Zoom in">+</button><button type="button" class="small ghost" data-zoom="fit" title="Fit the whole flow in view">Fit</button></div>
        </div><aside class="fl-insp" id="fl-insp" aria-label="Step settings"></aside></div></div>`;
    const root = $('#fl-root'), canvas = $('#fl-canvas'), stage = $('#fl-stage');
    const setZoom = (z, keep = true) => { zoom = Math.round(Math.max(0.4, Math.min(1.25, z)) * 100) / 100; stage.style.zoom = zoom; $('#fl-zv').textContent = Math.round(zoom * 100) + '%'; if (keep) store.set('flZoom', zoom); };
    const fit = () => { stage.style.zoom = 1; setZoom(Math.min(1, canvas.clientWidth / stage.scrollWidth, Math.max(0.6, canvas.clientHeight / stage.scrollHeight)), false); canvas.scrollTo(Math.max(0, (canvas.scrollWidth - canvas.clientWidth) / 2), 0); };
    draw(); inspector(); setZoom(zoom, false); canvas.scrollLeft = Math.max(0, (canvas.scrollWidth - canvas.clientWidth) / 2);
    $('.fl-zoom').onclick = (e) => { const b = e.target.closest('[data-zoom]'); if (!b) return; const k = b.dataset.zoom; if (k === 'fit') fit(); else setZoom(k === 'in' ? zoom + 0.1 : k === 'out' ? zoom - 0.1 : 1); };
    canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(zoom - Math.sign(e.deltaY) * 0.1); }, { passive: false });
    // drag the empty background to move around
    let pan = null, panned = false;
    canvas.addEventListener('pointerdown', (e) => { panned = false; if (e.pointerType !== 'mouse' || e.button || e.target.closest('button,.fl-node')) return; pan = { x: e.clientX, y: e.clientY, l: canvas.scrollLeft, t: canvas.scrollTop }; });
    canvas.addEventListener('pointermove', (e) => { if (!pan) return; const dx = e.clientX - pan.x, dy = e.clientY - pan.y; if (!panned && Math.hypot(dx, dy) < 4) return; if (!panned) { panned = true; canvas.setPointerCapture(e.pointerId); canvas.classList.add('panning'); } canvas.scrollLeft = pan.l - dx; canvas.scrollTop = pan.t - dy; });
    const endPan = () => { pan = null; canvas.classList.remove('panning'); };
    canvas.addEventListener('pointerup', endPan); canvas.addEventListener('pointercancel', endPan);

    $('#a-name').oninput = (e) => { a.name = e.target.value; $('#fl-h1').textContent = a.name; dirty = true; soon(); };
    $('#a-act').onchange = guard(async (e) => {
      if (e.target.checked) { const errs = problems().filter((p) => p.level === 'error'); if (errs.length) { e.target.checked = false; toast(errs[0].msg, true); choose(errs[0].id); return; } }
      a.active = e.target.checked; e.target.parentElement.querySelector('em').textContent = a.active ? 'On' : 'Off'; draw(); await persist(); if (a.active) { toast('Automation is on. People who match from now on will enter it.'); }
    });
    const choose = (id0) => { sel = id0 ? { id: id0 } : null; draw(); inspector(); };
    const reveal = (id0) => stage.querySelector(`[data-id="${id0}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    $('#fl-set').onclick = () => choose('settings');
    $('#fl-walk').onclick = walk_;
    $('#fl-bar-prob').onclick = (e) => {
      const b = e.target.closest('#fl-prob'); if (!b) return; e.stopPropagation();
      menu(b, problems().map((p) => [`${icon(p.level === 'error' ? 'alert' : 'info', 14)} ${esc(p.msg)}`, () => { choose(p.id); if (p.id !== 'settings') reveal(p.id); }]));
    };

    // ----- adding, copying, moving, deleting
    const listPath = (f) => (f.parent ? f.parent.id + '.' + (f.parent.yes === f.list ? 'yes' : 'no') : 'root');
    const insertAt = (path, i, node) => { const l = listAt(path); if (!l) return; l.splice(Math.min(i, l.length), 0, node); sel = { id: node.id }; touch(); inspector(); reveal(node.id); if (node.type === 'email') setTimeout(() => $('[data-f=subject]')?.focus({ preventScroll: true }), 30); };
    const addMenu = (anchor, path, i) => menu(anchor, Object.entries(STEP).map(([k, [ic, l]]) => [`${icon(ic, 14)} ${l}`, () => insertAt(path, i, newNode(k))]));
    const moveTo = (id0, path, i) => {
      const f = find(id0); if (!f) return;
      const target = listAt(path); if (!target) return;
      if (f.n.type === 'condition' && (path === id0 + '.yes' || path === id0 + '.no' || path.startsWith(id0 + '.') || contains(f.n, path.split('.')[0]))) return toast('A step cannot go inside itself.', true);
      let idx = i; if (target === f.list && f.i < i) idx--;
      f.list.splice(f.i, 1); target.splice(Math.min(idx, target.length), 0, f.n); sel = { id: id0 }; touch(); inspector();
    };
    const shift = (id0, by) => { const f = find(id0); if (!f) return; const j = f.i + by; if (j < 0 || j >= f.list.length) return; moveTo(id0, listPath(f), by < 0 ? j : j + 1); reveal(id0); };
    const duplicate = (id0) => { const f = find(id0); if (!f) return; const cp = JSON.parse(JSON.stringify(f.n)); const fresh = (n) => { n.id = uid(); if (n.type === 'condition') { n.yes.forEach(fresh); n.no.forEach(fresh); } }; fresh(cp); f.list.splice(f.i + 1, 0, cp); sel = { id: cp.id }; touch(); inspector(); reveal(cp.id); };
    const remove = (id0) => { const f = find(id0); if (!f) return; const has = f.n.type === 'condition' && (f.n.yes.length || f.n.no.length); if (has && !confirm('Delete this if / else and everything inside both branches?')) return; const next = f.list[f.i + 1] || f.list[f.i - 1] || f.parent; f.list.splice(f.i, 1); if (sel && !find(sel.id) && !['trigger', 'goals', 'settings'].includes(sel.id)) sel = null; touch(); inspector(); stage.querySelector(`[data-key="n-${next?.id || 'trigger'}"]`)?.focus({ preventScroll: true }); };
    $('#fl-tray').addEventListener('click', (e) => {
      const c = e.target.closest('[data-add]'); if (!c) return; const n = newNode(c.dataset.add), f = sel && find(sel.id);
      if (f) insertAt(listPath(f), f.i + 1, n); else insertAt('root', a.flow.length, n);
    });

    canvas.addEventListener('click', (e) => {
      if (panned) { panned = false; return; }
      const plus = e.target.closest('[data-plus]'); if (plus) { e.stopPropagation(); const [path, i] = plus.dataset.plus.split(':'); return addMenu(plus, path, +i); }
      const dup = e.target.closest('[data-dup]'); if (dup) return duplicate(dup.dataset.dup);
      const del = e.target.closest('[data-del]'); if (del) return remove(del.dataset.del);
      if (e.target.closest('[data-drag]')) return;
      const node = e.target.closest('[data-id]'); choose(node ? node.dataset.id : null);
    });
    canvas.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sel) { e.preventDefault(); return choose(null); }
      const node = e.target.closest('[data-id]'); if (!node) return;
      const id0 = node.dataset.id, step = !!find(id0);
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault(); const by = e.key === 'ArrowUp' ? -1 : 1;
        if (e.altKey) return step && shift(id0, by);
        const all = $$('.fl-hit, .fl-goal', stage), i = all.indexOf(node.matches('.fl-goal') ? node : node.querySelector('.fl-hit'));
        all[i + by]?.focus(); return;
      }
      if (step && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(id0); }
      if (step && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(id0); }
    });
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
      if (b.dataset.close !== undefined) { const was = sel?.id; choose(null); stage.querySelector(`[data-key="n-${was}"]`)?.focus({ preventScroll: true }); return; }
      if (n && b.dataset.shift) return shift(n.id, +b.dataset.shift);
      if (n && b.dataset.pdup !== undefined) return duplicate(n.id);
      if (n && b.dataset.pdel !== undefined) return remove(n.id);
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
      const li = (ic, html) => `<li><span class="fl-ic">${icon(ic, 14)}</span><div>${html}</div></li>`;
      const run = (list, t) => {
        let out = '';
        for (const n of list) {
          if (n.type === 'email' || n.type === 'wait') t += (+n.delay_days || 0) * 86400000 + (+n.delay_hours || 0) * 3600000;
          if (n.type === 'email') out += li('mail', `<b>${esc(n.subject || 'Untitled email')}</b> <span class="hint">· ${t ? 'after ' + fmt(t) : 'straight away'}</span>`);
          else if (n.type === 'wait') out += li('clock', `Wait ${esc(delayWords(n.delay_days, n.delay_hours) || 'no time')}`);
          else if (n.type === 'tag' || n.type === 'list') out += li(STEP[n.type][0], esc(summary(n)[0]));
          else if (n.type === 'end') { out += li('pause', '<b>Stop here</b> (they are finished)'); return { html: out, t }; }
          else if (n.type === 'condition') {
            const y = run(n.yes, t), no = run(n.no, t);
            out += li('branch', `If they ${esc(ruleText(n.rule, lists))}:<div class="wk-br"><div><b class="wk-yes">Yes</b><ul>${y.html || '<li class="hint">Nothing, they carry on</li>'}</ul></div><div><b class="wk-no">No</b><ul>${no.html || '<li class="hint">Nothing, they carry on</li>'}</ul></div></div><span class="hint">Then everyone who is still going carries on:</span>`);
            t = Math.max(y.t, no.t);
          }
        }
        return { html: out, t };
      };
      const r = run(a.flow, 0);
      const m = modal(`<div class="row between"><h2>Walk through</h2><button type="button" class="small ghost icon" id="wk-x" aria-label="Close">${icon('x', 14)}</button></div><p class="sub">What one person experiences, in order. Times are counted from the moment they start.</p>
        <ol class="wk">${li('automations', `Someone ${a.config.triggers.length ? a.config.triggers.map((t) => esc(trigText(t, camps, lists))).join(' <i>or</i> ') : '…'}`)}${r.html}${li('check', `Finished${r.t ? ` <span class="hint">· about ${fmt(r.t)} after they start</span>` : ''}`)}</ol>`);
      m.el.parentElement.classList.add('drawer'); $('#wk-x', m.el).onclick = m.close;
    }

    // refresh the numbers while it runs
    every(() => { if (dragging || pan || document.activeElement?.closest?.('#fl-insp')) return; api(`/automations/${a.id}/stats`).then((s) => { if (JSON.stringify(s) === JSON.stringify(st)) return; st = s; draw(); }).catch(() => {}); }, 8000);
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
      <div class="row" style="margin-top:14px"><button id="sl">${icon('templates', 14)} Start from a template</button><button class="primary" id="sk">Done</button></div>`);
    s.mode ||= 'text'; s.html ??= ''; s.text ??= '';
    const ed = createEditor($('#ed', m.el), s, { chooser: true });
    const drawAtt = async () => {
      const all = await api(`/attachments?scope=automation&owner_id=${a.id}`).catch(() => []), mine = all.filter((f) => (s.attach_ids || []).includes(f.id));
      $('#s-att', m.el).innerHTML = mine.map((f) => `<div class="row between attrow"><span>${esc(f.name)} <span class="hint">${fileKb(f.size)}</span></span><button class="small ghost danger icon" data-sdel="${f.id}" aria-label="Remove ${esc(f.name)}">${icon('x', 13)}</button></div>`).join('') || '<span class="hint">No files attached to this email.</span>';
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
