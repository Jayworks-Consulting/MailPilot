// Small shared pieces of interface used by several screens.

/** A pop-up action menu next to a button. items: [[label, fn, danger?], ...]. Closes on outside click or Esc. */
export function createMenu() {
  let open = null;
  const close = () => { open?.remove(); open = null; };
  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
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
    open = el; el.querySelector('button')?.focus();
  };
}

/** Ask for one line of text in a window. Resolves to the text, or null if cancelled. */
export function createAsk({ modal, esc, $ }) {
  return ({ title, label, value = '', ok = 'Save', help = '', max = 80 }) => new Promise((resolve) => {
    const m = modal(`<h2>${esc(title)}</h2>${help ? `<p class="hint">${help}</p>` : ''}<div class="field"><label>${esc(label)}</label><input id="at-v" data-nodraft maxlength="${max}" value="${esc(value)}"></div>
      <div class="row"><button class="primary" id="at-ok">${esc(ok)}</button><button id="at-x">Cancel</button></div>`);
    const inp = $('#at-v', m.el); let done = false;
    const fin = (v) => { if (done) return; done = true; m.close(); resolve(v); };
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
