// The pages a person sees when they answer a survey. Pure functions: a survey, the client's brand and what has been
// answered so far go in, a complete HTML page comes out. The same code draws the live preview in the editor, so what
// you see there is what they get.
import { esc, FONTS, readableOn, accentOf, scaleOf, hasFirstQuestion } from './surveys.js';

const css = (a, ink, bg, font) => `:root{--a:${a};--i:${ink}}*{box-sizing:border-box}body{font-family:${font};background:${bg};color:#1c2230;margin:0;padding:22px 14px}
main{max-width:560px;margin:4vh auto;background:#fff;padding:28px;border-radius:14px;box-shadow:0 6px 30px rgba(0,0,0,.1);border-top:6px solid var(--a)}
.brand{text-align:center;margin:0 0 18px}.brand img{max-height:52px;max-width:220px}.brand b{font-size:18px}
h1{margin:0 0 6px;font-size:22px}h2{margin:0 0 12px;font-size:19px;line-height:1.3}p{line-height:1.5}.intro{color:#4b5563;margin:0 0 18px}
.q{margin:0 0 22px}.q>label.t,.q>.t{display:block;font-weight:700;margin-bottom:8px;line-height:1.35}.req{color:#b91c1c}
.sc{display:flex;flex-wrap:wrap;gap:6px}.sc label{cursor:pointer}.sc input,.ch input.r{position:absolute;opacity:0}
.sc span{display:inline-block;min-width:40px;padding:10px 8px;text-align:center;border:2px solid var(--a);border-radius:8px;font-weight:700;color:var(--a);background:#fff}
.sc input:checked+span{background:var(--a);color:var(--i)}.sc input:focus-visible+span,.ch input:focus-visible+span{outline:3px solid #93c5fd}
.lb{display:flex;justify-content:space-between;font-size:12px;color:#6b7280;margin-top:4px}
.ch label{display:block;margin:6px 0;cursor:pointer}.ch label>span{display:block;padding:10px 12px;border:2px solid #d5d9e2;border-radius:8px}
.ch input:checked+span{border-color:var(--a);background:#f3f4f6;font-weight:600}.ch .box{display:flex;align-items:center;gap:8px;padding:10px 12px;border:2px solid #d5d9e2;border-radius:8px}
textarea,input[type=text]{width:100%;padding:10px;border:1px solid #cfd4de;border-radius:8px;font:inherit}textarea{min-height:96px}
button.go{margin-top:6px;padding:13px 26px;border:0;border-radius:10px;background:var(--a);color:var(--i);font-size:16px;font-weight:700;cursor:pointer;font-family:inherit}
.err{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;padding:10px 14px;border-radius:8px;margin:0 0 16px}.err p{margin:2px 0}.muted{color:#6b7280;font-size:13px}`;

export function shell({ s, brand = {}, title, body }) {
  const accent = accentOf(s), ink = readableOn(accent), bg = s.theme.bg || '#f5f6f8', font = FONTS[s.theme.font] || FONTS.system;
  const head = s.theme.logo ? (brand.logo_url ? `<div class="brand"><img src="${esc(brand.logo_url)}" alt="${esc(brand.name || '')}"></div>` : brand.name ? `<div class="brand"><b>${esc(brand.name)}</b></div>` : '') : '';
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title || s.name)}</title><style>${css(accent, ink, bg, font)}</style><body><main>${head}${body}</main></body></html>`;
}

const errorsHtml = (errors) => (errors?.length ? `<div class="err" role="alert">${errors.map((e) => `<p>${esc(e)}</p>`).join('')}</div>` : '');

/** One input for one follow-up question. `val` is what to show already chosen: { num, text } from an earlier answer, or the submitted form. */
function inputFor(q, val) {
  const name = `q${q.id}`, num = val?.num, picks = q.type === 'multi' ? (val?.picks || []) : [];
  if (q.type === 'rating5' || q.type === 'rating10') {
    const [lo, hi] = q.type === 'rating5' ? [1, 5] : [0, 10];
    return `<div class="sc">${Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((v) => `<label><input type="radio" name="${name}" value="${v}" ${num === v ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>${q.low_label || q.high_label ? `<div class="lb"><span>${esc(q.low_label)}</span><span>${esc(q.high_label)}</span></div>` : ''}`;
  }
  if (q.type === 'yesno') return `<div class="sc">${[[1, 'Yes'], [0, 'No']].map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${num === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  if (q.type === 'choice') return `<div class="ch">${q.options.map((o, i) => `<label><input class="r" type="radio" name="${name}" value="${i}" ${num === i ? 'checked' : ''}><span>${esc(o)}</span></label>`).join('')}</div>`;
  if (q.type === 'multi') return `<div class="ch">${q.options.map((o, i) => `<label><span class="box"><input type="checkbox" name="${name}" value="${i}" ${picks.includes(i) ? 'checked' : ''}> ${esc(o)}</span></label>`).join('')}</div>`;
  if (q.type === 'short') return `<input type="text" id="${name}" name="${name}" maxlength="300" value="${esc(val?.text || '')}">`;
  return `<textarea id="${name}" name="${name}" maxlength="2000">${esc(val?.text || '')}</textarea>`;
}

/** What to show already answered for each follow-up: from the submitted form (when something went wrong) or from earlier answers. */
function shown(s, mine, form) {
  const out = new Map();
  for (const q of s.questions) {
    if (form) {
      const raw = form.get(`q${q.id}`), n = raw === null || raw === '' ? NaN : Number(raw);
      out.set(q.id, { num: Number.isFinite(n) ? n : null, text: raw || '', picks: form.getAll(`q${q.id}`).map(Number).filter(Number.isFinite) });
    } else {
      const a = mine?.byQ.get(q.id);
      out.set(q.id, a ? { num: a.num, text: a.text || '', picks: q.type === 'multi' ? (() => { try { return JSON.parse(a.text || '[]'); } catch { return []; } })() : [] } : null);
    }
  }
  return out;
}

const questionsHtml = (s, mine, form, from = 1) => {
  const vals = shown(s, mine, form);
  return s.questions.map((q, i) => {
    const textual = q.type === 'short' || q.type === 'long';
    const title = `${from + i}. ${esc(q.text)}${q.required ? ' <span class="req" title="Required">*</span>' : ''}`;
    return `<div class="q">${textual ? `<label class="t" for="q${q.id}">${title}</label>` : `<div class="t">${title}</div>`}${inputFor(q, vals.get(q.id))}</div>`;
  }).join('');
};

const firstQuestionHtml = (s, mine, form) => {
  const scale = scaleOf(s), cur = form ? Number(form.get('value')) : mine?.score;
  const inputs = s.kind === 'choice'
    ? `<div class="ch">${scale.map((o) => `<label><input class="r" type="radio" name="value" value="${o.value}" ${cur === o.value ? 'checked' : ''}><span>${esc(o.label)}</span></label>`).join('')}</div>`
    : `<div class="sc">${scale.map((o) => `<label><input type="radio" name="value" value="${o.value}" ${cur === o.value ? 'checked' : ''}><span>${o.label}</span></label>`).join('')}</div>${s.low_label || s.high_label ? `<div class="lb"><span>${esc(s.low_label)}</span><span>${esc(s.high_label)}</span></div>` : ''}`;
  return `<div class="q"><div class="t">1. ${esc(s.question)} <span class="req" title="Required">*</span></div>${inputs}</div>`;
};

/** The whole survey on one page: shared link, "view in browser", or the preview in the editor. */
export function fullPage({ s, brand, action, mine = null, form = null, errors = [], preview = false }) {
  const first = hasFirstQuestion(s);
  const heading = first ? '' : `<h1>${esc(s.name)}</h1>${s.intro ? `<p class="intro">${esc(s.intro)}</p>` : ''}`;
  const lead = first && s.intro ? `<p class="intro">${esc(s.intro)}</p>` : '';
  const note = mine ? '<p class="muted">You answered this before. You can change your answers.</p>' : '';
  const body = `${heading}${lead}${note}${errorsHtml(errors)}<form method="post" action="${esc(action)}">${first ? firstQuestionHtml(s, mine, form) : ''}${questionsHtml(s, mine, form, first ? 2 : 1)}<button class="go" ${preview ? 'type="button"' : ''}>${esc(s.theme.submit_text)}</button></form>`;
  return shell({ s, brand, title: s.name, body });
}

/** From an email button: show the choice and ask to confirm. Opening it records nothing. */
export function confirmPage({ s, brand, action, label }) {
  return shell({ s, brand, body: `<h2>${esc(s.question)}</h2><p>Your answer: <b>${esc(label)}</b></p><form method="post" action="${esc(action)}"><button class="go">${esc(s.theme.submit_text)}</button></form><p class="muted">Nothing is sent until you press the button.</p>` });
}

/** The follow-up questions, shown after the first answer was confirmed. */
export function morePage({ s, brand, action, mine, form = null, errors = [], label = '' }) {
  const body = `<h2>Thank you${label ? `: <span style="color:var(--a)">${esc(label)}</span>` : ''}</h2><p class="intro">${s.questions.length === 1 ? 'One more question.' : `${s.questions.length} more questions.`}${s.questions.some((q) => q.required) ? '' : ' All are optional.'}</p>${errorsHtml(errors)}<form method="post" action="${esc(action)}">${questionsHtml(s, mine, form, 2)}<button class="go">${s.questions.some((q) => q.required) ? esc(s.theme.submit_text) : 'Send'}</button></form>`;
  return shell({ s, brand, body });
}

export const thanksPage = ({ s, brand, label = '' }) => shell({ s, brand, title: 'Thank you', body: `<h2>${esc(s.thanks)}</h2>${label ? `<p class="muted">Your answer: ${esc(label)}</p>` : ''}` });
export const noticePage = ({ s, brand, title, text }) => shell({ s, brand, title, body: `<h2>${esc(title)}</h2><p>${esc(text)}</p>` });
