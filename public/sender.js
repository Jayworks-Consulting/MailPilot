// The "From address" and "Email headers" fields shared by the automation, one-off and inbox screens.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The extra From addresses of an account (Settings → the account → More From addresses). */
export const extraFroms = (acc) => String(acc?.from_extra || '').split('\n').map((l) => l.trim()).filter(Boolean)
  .map((line) => ({ line, email: (line.match(/<([^<>]*)>$/)?.[1] ?? line).trim().toLowerCase() }));

/**
 * Draw the fields into `host` and keep obj.from_addr and obj.headers up to date. Call again when the account changes:
 * an address the new account does not have is dropped.
 */
export function senderFields(host, acc, obj, onChange = () => {}) {
  const more = extraFroms(acc);
  if (obj.from_addr && !more.some((f) => f.email === obj.from_addr)) obj.from_addr = '';
  host.innerHTML = `${more.length ? `<div class="field"><label>From address</label><select data-sf="from"><option value="">${esc(acc.from_email)} (usual)</option>${more.map((f) => `<option value="${esc(f.email)}" ${f.email === obj.from_addr ? 'selected' : ''}>${esc(f.line)}</option>`).join('')}</select></div>` : ''}
    <details ${obj.headers ? 'open' : ''}><summary class="hint">Email headers (optional)</summary><textarea data-sf="headers" rows="2" placeholder="X-Campaign-Group: spring" aria-label="Extra email headers">${esc(obj.headers || '')}</textarea></details>`;
  host.querySelector('[data-sf=from]')?.addEventListener('change', (e) => { obj.from_addr = e.target.value; onChange(); });
  host.querySelector('[data-sf=headers]').addEventListener('input', (e) => { obj.headers = e.target.value; onChange(); });
}
