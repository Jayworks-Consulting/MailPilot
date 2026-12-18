// Small helpers shared by every trigger, action and search.
const clean = (url) => String(url || '').trim().replace(/\/+$/, '');

/** Call MailPilot. `z` and `bundle` come from Zapier (or from test.js). */
async function api(z, bundle, method, path, { body, params } = {}) {
  const headers = { Authorization: 'Bearer ' + bundle.authData.api_key, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
  const r = await z.request({ method, url: clean(bundle.authData.base_url) + '/api/v1' + path, params, headers, ...(body !== undefined ? { body } : {}) });
  if (r.status >= 400) {
    let msg = 'MailPilot answered ' + r.status; try { msg = (r.data && r.data.error) || (r.json && r.json.error) || msg; } catch (e) { /* keep the status */ }
    const err = new Error(msg); err.status = r.status; throw err;
  }
  return r.data !== undefined ? r.data : r.json;
}

/** Zapier wants flat, predictable rows. One event from MailPilot becomes one row. */
function flatten(ev) {
  const d = ev.data || {}, c = d.contact || {};
  return {
    id: ev.id, event: ev.type, created_at: ev.created_at, client: ev.client && ev.client.name,
    email: c.email || '', first_name: c.first_name || '', last_name: c.last_name || '', contact_id: c.id, status: c.status, tags: (c.tags || []).join(', '),
    list_id: d.list_id, list_name: d.list_name, tag: d.tag, url: d.url, campaign_id: d.campaign_id, name: d.name, recipients: d.recipients, reason: d.reason, hard: d.hard, source: d.source, decision: d.decision,
  };
}
const list = (v) => (Array.isArray(v) ? v : String(v == null ? '' : v).split(',')).map((x) => String(x).trim()).filter(Boolean);
const contactRow = (c) => ({ id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, status: c.status, tags: (c.tags || []).join(', '), lists: (c.lists || []).map((l) => l.name).join(', '), phone: c.phone, created_at: c.created_at });
module.exports = { api, flatten, list, contactRow, clean };
