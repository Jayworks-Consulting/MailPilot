// Small shared pieces of interface used by several screens.

/** The words in an uploaded file. Excel on Windows saves CSVs as Windows-1252 or UTF-16, which file.text() would garble ("Jos�"). */
export async function readText(file) {
  const b = new Uint8Array(await file.arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); }
}

/** A pop-up action menu next to a button. items: [[label, fn, danger?], ...]. Closes on outside click or Esc. */
export function createMenu() {
  let open = null, opener = null;
  // focus goes back to the button that opened the menu, unless the click was somewhere else
  const close = () => { if (!open) return; const inside = open.contains(document.activeElement); open.remove(); open = null; if (inside) opener?.focus?.(); };
  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'Tab') close();
    else if (/^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) {
      e.preventDefault();
      const b = [...open.querySelectorAll('button')], i = b.indexOf(document.activeElement);
      b[e.key === 'Home' ? 0 : e.key === 'End' ? b.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus();
    }
  });
  return function menu(anchor, items) {
    close();
    const el = document.createElement('div'); el.className = 'ct-menu'; el.setAttribute('role', 'menu');
    el.innerHTML = items.filter(Boolean).map(([label, , danger], i) => `<button type="button" role="menuitem" data-i="${i}" class="${danger ? 'danger-text' : ''}">${label}</button>`).join('');
    const list = items.filter(Boolean);
    document.body.append(el);
    const r = anchor.getBoundingClientRect();
    el.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - el.offsetHeight - 8)) + 'px';
    el.style.left = Math.max(8, Math.min(r.right - el.offsetWidth, innerWidth - el.offsetWidth - 8)) + 'px';
    el.onclick = (e) => { const b = e.target.closest('[data-i]'); if (!b) return; e.stopPropagation(); close(); list[+b.dataset.i][1](); };
    open = el; opener = anchor; el.querySelector('button')?.focus();
  };
}

/** Ask for one line of text in a window. Resolves to the text, or null if cancelled. */
export function createAsk({ modal, esc, $ }) {
  return ({ title, label, value = '', ok = 'Save', help = '', max = 80 }) => new Promise((resolve) => {
    const m = modal(`<h2>${esc(title)}</h2>${help ? `<p class="hint">${help}</p>` : ''}<div class="field"><label>${esc(label)}</label><input id="at-v" data-nodraft maxlength="${max}" value="${esc(value)}"></div>
      <div class="row"><button class="primary" id="at-ok">${esc(ok)}</button><button id="at-x">Cancel</button></div>`);
    const inp = $('#at-v', m.el); let done = false;
    const fin = (v) => { if (done) return; done = true; m.close(); resolve(v); };
    m.onGone = () => { if (!done) { done = true; resolve(null); } };   // Esc or a click outside is a Cancel: whoever asked must hear back
    $('#at-ok', m.el).onclick = () => fin(inp.value.trim() || null);
    $('#at-x', m.el).onclick = () => fin(null);
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin(inp.value.trim() || null); } };
    setTimeout(() => inp.select(), 60);
  });
}

/** Turn a text into an in-place editor: Enter or leaving the box saves, Esc cancels. */
export function inlineEdit(el, { value, max = 80, label = 'Name', onSave, onDone }) {
  const inp = document.createElement('input'); inp.className = 'ct-edit'; inp.value = value; inp.maxLength = max; inp.setAttribute('aria-label', label);
  el.replaceWith(inp); inp.focus(); inp.select();
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const v = inp.value.trim();
    try { if (save && v && v !== value) await onSave(v); } finally { onDone?.(); }
  };
  inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } };
  inp.onblur = () => finish(true);
  inp.onclick = (e) => e.stopPropagation();
  return inp;
}

/** Grey shapes where the page will be, so loading never looks like an empty or broken screen. */
export const skeleton = (rows = 6) => `<div aria-busy="true" aria-label="Loading"><span class="skeleton title"></span><span class="skeleton block"></span>${'<span class="skeleton"></span>'.repeat(rows)}</div>`;
