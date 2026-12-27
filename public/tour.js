import { icon } from './icons.js';
// MailPilot guided tour: a spotlight that glides between parts of the screen, an animated cursor that
// "clicks" for you, and a short tip for each step. Starts on a first visit; replay with "Take the tour".
const $ = (s, r = document) => r.querySelector(s);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const KEY = 'mp_tour_seen';
const seen = () => { try { return !!localStorage.getItem(KEY); } catch { return true; } };
const markSeen = () => { try { localStorage.setItem(KEY, '1'); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Each step: where to be (route), what to point at (target), what to say, and whether to "click" it.
const STEPS = [
  { route: '#/', title: 'Welcome to MailPilot', text: 'Free bulk email that runs on your computer. This 2-minute tour shows you how to send your first campaign. Use the <b>→ ←</b> keys or the buttons below.' },
  { route: '#/', target: '#ws-switch', title: 'Working for a client', text: 'Each client you manage has their own space: contacts, sending accounts, campaigns and reports are kept completely separate. The colour and name here always show <b>who you are working for</b>. Use it to switch clients or add a new one.' },
  { route: '#/', target: '#nav a[data-id="settings"]', demo: true, title: '1 · Start in Settings', text: 'Before you can send anything, MailPilot needs an email account to send <i>from</i>. That lives in <b>Settings</b>.' },
  { route: '#/settings', target: '#s-add', demo: true, title: 'Connect a sending account', text: 'Click <b>Add account</b>, type your email and press <b>Find my settings automatically</b>. Gmail, Outlook, Yahoo and others fill in by themselves. Use an <b>app password</b> (the <b>Show</b> button lets you see what you type). Not ready yet? Add a free <b>Test mode</b> to practise without sending anything real.' },
  { route: '#/contacts', target: '#c-imp', title: '2 · Add your contacts', text: '<b>Import</b> a CSV file or paste a list of emails. People who unsubscribe or bounce are blocked automatically, so you never email them again.' },
  { route: '#/contacts', target: '#c-newseg', title: 'Segments', text: 'Group contacts by what they <i>do</i>, for example “opened your last email” or “never clicked”. You can send to a segment just like a list.' },
  { route: '#/campaigns', target: '#c-new', demo: true, title: '3 · Create a campaign', text: 'A campaign is one email sent to many recipients. Click <b>＋ New campaign</b> to begin.' },
  { route: '#/campaign/new', target: '.steps', title: 'Three easy steps', text: '<b>Who &amp; from</b> → <b>Write &amp; preview</b> → <b>Review &amp; send</b>. You can save a draft at any time and come back later.' },
  { route: '#/campaign/new', target: '#f-name', title: 'Name it and pick who gets it', text: 'Give the campaign a name (only you see it), choose the account to send from, then tick the list(s) or segment(s) that should receive it.' },
  { route: '#/campaign/new', target: '#next', demo: true, title: '4 · Write with a live preview', text: 'Press <b>Next</b> to open the editor. Write your email and see exactly how it will look: switch between <b>Write</b>, <b>Side by side</b> and <b>Preview</b>, check phone and desktop views, and build visually by dragging blocks, pasting your own HTML, or sending plain text.' },
  { route: '#/campaigns', target: '#nav a[data-id="campaigns"]', title: '5 · Send, then watch the results', text: 'On the last step you can send your <b>client an approval link</b> so nothing goes out until they sign off, then run a <b>spam check</b> and <b>test send</b>, and choose <b>send now</b> or <b>schedule</b>. Afterwards, open any campaign to see opens, clicks and tips. You can also <b>edit, duplicate, delete or follow up</b> with non-openers.' },
  { route: '#/reports', target: '#nav a[data-id="reports"]', title: 'Reports your client will love', text: 'Turn results into a clean report for each client: opens, clicks, best campaigns and list growth, with a comparison to the previous period. <b>Share a private link</b> with the client or <b>save it as a PDF</b>.' },
  { route: '#/calendar', target: '#nav a[data-id="calendar"]', title: 'See everything that is going out', text: 'The <b>Calendar</b> shows what was sent, what is scheduled and which drafts are waiting, with approval status. Tick <b>All clients</b> to see everyone at once.' },
  { route: '#/automations', target: '#nav a[data-id="automations"]', title: 'Let it run by itself', text: '<b>Automations</b> start when someone joins a list, gets a tag, clicks a link or has a birthday, then send emails, wait, check what they did, tag them and more. Great for welcome series and follow-ups.' },
  { route: '#/deliverability', target: '#nav a[data-id="deliverability"]', title: 'Land in the inbox, not spam', text: '<b>Deliverability</b> checks your domain (SPF, DKIM, DMARC), cleans bad addresses, checks blocklists and warms up new accounts gradually.' },
  { route: '#/', title: "You're ready to send", text: 'Follow the <b>Get started</b> checklist on the Home page. You can replay this tour any time with <b>Take the tour</b> in the left menu.' },
];

let st = null; // running tour state

function build() {
  const root = document.createElement('div');
  root.id = 'tour';
  root.innerHTML = `<div class="tour-shield"></div><div class="tour-spot"></div>
    <svg class="tour-cursor" viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="M4 2l15 9-6.5 1.6L9 19z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>
    <div class="tour-ripple"></div>
    <div class="tour-tip" role="dialog" aria-live="polite" aria-label="MailPilot tour">
      <button class="tour-x" aria-label="Close tour" title="Close (Esc)">✕</button>
      <h3></h3><p></p>
      <div class="tour-foot"><div class="tour-dots"></div><div class="tour-btns"><button class="tour-back">Back</button><button class="tour-next primary">Next →</button></div></div>
    </div>`;
  document.body.appendChild(root);
  return root;
}

async function waitFor(sel, ms = 4000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const el = $(sel);
    if (el && el.getBoundingClientRect().width > 0 && !/Loading…/.test($('#main')?.innerText.slice(0, 20) || '')) return el;
    await sleep(80);
  }
  return null;
}

function place(el) {
  const { root } = st, spot = $('.tour-spot', root), tip = $('.tour-tip', root);
  if (!el) {
    spot.style.cssText = 'left:50%;top:50%;width:0;height:0;border-radius:50%';
    tip.className = 'tour-tip center';
    tip.style.cssText = '';
    return null;
  }
  const r = el.getBoundingClientRect(), pad = 8;
  spot.style.cssText = `left:${r.left - pad}px;top:${r.top - pad}px;width:${r.width + pad * 2}px;height:${r.height + pad * 2}px;border-radius:12px`;
  tip.className = 'tour-tip';
  if (innerWidth < 640) { tip.style.cssText = ''; tip.classList.add('dock'); return r; }
  const tw = Math.min(360, innerWidth - 32), th = tip.offsetHeight || 200;
  let left, top, side;
  if (r.right + 16 + tw < innerWidth && r.width < innerWidth * 0.5) { left = r.right + pad + 14; top = r.top + r.height / 2 - th / 2; side = 'right'; }
  else if (r.bottom + pad + th + 20 < innerHeight) { left = r.left + r.width / 2 - tw / 2; top = r.bottom + pad + 14; side = 'below'; }
  else { left = r.left + r.width / 2 - tw / 2; top = r.top - pad - th - 14; side = 'above'; }
  left = Math.max(16, Math.min(left, innerWidth - tw - 16)); top = Math.max(16, Math.min(top, innerHeight - th - 16));
  tip.style.cssText = `left:${left}px;top:${top}px;width:${tw}px`;
  tip.classList.add(side);
  return r;
}

async function moveCursor(el) {
  const c = $('.tour-cursor', st.root), rip = $('.tour-ripple', st.root);
  if (REDUCED || !el) { c.classList.remove('show'); return; }
  const r = el.getBoundingClientRect(), x = r.left + Math.min(r.width * 0.55, r.width - 6), y = r.top + r.height * 0.6;
  if (!c.classList.contains('show')) { c.style.transform = `translate(${innerWidth * 0.55}px,${innerHeight + 40}px)`; c.getBoundingClientRect(); }
  c.classList.add('show');
  c.style.transform = `translate(${x}px,${y}px)`;
  await sleep(850);
  if (!st) return;
  c.classList.add('press'); rip.style.cssText = `left:${x}px;top:${y}px`; rip.classList.remove('go'); void rip.offsetWidth; rip.classList.add('go');
  await sleep(220); c.classList.remove('press');
}

async function show(i) {
  if (!st) return;
  st.i = i; const step = STEPS[i], my = ++st.token, { root } = st;
  const tip = $('.tour-tip', root);
  tip.classList.add('swap');
  if (step.route && location.hash.replace(/^#?\/?/, '#/') !== step.route && !(step.route === '#/' && (location.hash === '' || location.hash === '#/'))) { location.hash = step.route; await sleep(120); }
  let el = null;
  if (step.target) { el = await waitFor(step.target, step.wait || 4000); if (my !== st.token) return; }
  if (step.target && !el && step.optional) { return show(i + 1); }
  if (el) { el.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' }); await sleep(REDUCED ? 0 : 320); if (my !== st.token) return; }
  $('h3', tip).innerHTML = step.title; $('p', tip).innerHTML = step.text;
  $('.tour-dots', tip).innerHTML = STEPS.map((_, k) => `<i class="${k === i ? 'on' : k < i ? 'done' : ''}"></i>`).join('');
  $('.tour-back', tip).style.visibility = i === 0 ? 'hidden' : 'visible';
  $('.tour-next', tip).textContent = i === STEPS.length - 1 ? 'Finish ✓' : i === 0 ? "Let's go →" : 'Next →';
  tip.classList.remove('swap');
  place(el);
  if (el && step.demo) await moveCursor(el); else $('.tour-cursor', root).classList.remove('show');
}

const reflow = () => { if (!st) return; const s = STEPS[st.i], el = s.target && $(s.target); place(el && el.getBoundingClientRect().width ? el : null); };

function end(done = true) {
  if (!st) return;
  markSeen();
  st.root.classList.add('out');
  const r = st.root; removeEventListener('keydown', onKey, true); removeEventListener('resize', reflow); removeEventListener('scroll', reflow, true);
  st = null; setTimeout(() => r.remove(), REDUCED ? 0 : 250);
  if (done && location.hash !== '#/' && location.hash !== '') location.hash = '#/';
}
function onKey(e) {
  if (!st) return;
  if (e.key === 'Escape') { e.preventDefault(); end(false); }
  else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
}
const next = () => (st.i >= STEPS.length - 1 ? end(true) : show(st.i + 1));
const back = () => { if (st.i > 0) show(st.i - 1); };

export function startTour() {
  if (st) return;
  const root = build();
  st = { root, i: 0, token: 0 };
  $('.tour-x', root).onclick = () => end(false);
  $('.tour-next', root).onclick = next;
  $('.tour-back', root).onclick = back;
  addEventListener('keydown', onKey, true); addEventListener('resize', reflow); addEventListener('scroll', reflow, true);
  requestAnimationFrame(() => root.classList.add('in'));
  show(0);
}
window.startMailPilotTour = startTour;

// "Take the tour" button in the left menu (+ automatic start the first time someone visits)
function addButton() {
  const foot = $('.side-foot');
  if (!foot || $('#tour-btn')) return;
  const b = document.createElement('button');
  b.id = 'tour-btn'; b.className = 'small ghost'; b.type = 'button'; b.title = 'Take the tour'; b.innerHTML = icon('help') + 'Take the tour';
  b.onclick = startTour;
  foot.before(b);
}
addButton();
if (!seen() && ['', '#/', '#/dashboard'].includes(location.hash)) setTimeout(() => { if (!st && !$('.modal')) startTour(); }, 1200);
