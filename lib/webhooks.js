// Outgoing webhooks: MailPilot tells another tool (Zapier, Make, a client's website...) when something happens.
// Each client has its own list. Deliveries are signed (HMAC-SHA256) so the receiver can check they are genuine.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { all, get, run, now, currentWs, inWorkspace, listWorkspaces } from './db.js';
import { safeJson } from './render.js';
import { tagList } from './automations.js';

export const EVENTS = ['subscribed', 'unsub', 'tag_added', 'list_join', 'open', 'click', 'bounce', 'complaint', 'approval', 'campaign_sent', 'erased'];
export const DEFAULT_EVENTS = ['subscribed', 'unsub', 'tag_added', 'bounce', 'complaint', 'approval', 'campaign_sent'];
const RETRY_MS = (process.env.MAILPILOT_HOOK_RETRY_MS || '10000,60000,300000').split(',').map(Number);
const bad = (m) => Object.assign(new Error(m), { status: 400 });

// ---- never let a webhook reach into a private network (a server of ours must not be used to probe its neighbours)
export function privateIp(ip) {
  if (net.isIPv6(ip)) { const l = ip.toLowerCase(); return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:') && privateIp(l.slice(7)); }
  const p = ip.split('.').map(Number);
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
}
export async function checkUrl(u) {
  let url; try { url = new URL(u); } catch { throw bad('That address is not valid. It should look like https://example.com/hook'); }
  const allow = !!process.env.MAILPILOT_ALLOW_PRIVATE_WEBHOOKS;
  if (!/^https?:$/.test(url.protocol)) throw bad('The address must start with https://');
  if (url.protocol === 'http:' && !allow) throw bad('Use an https:// address so the data is encrypted on its way.');
  if (url.username || url.password) throw bad('Put the address without a username or password in it.');
  if (!allow) {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => { throw bad('Could not find that website. Check the address.'); })).map((r) => r.address);
    if (ips.some(privateIp)) throw bad('That address points to a private network, which is not allowed.');
  }
  return url.toString();
}

const sign = (secret, body) => 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');

function setStatus(wsId, id, ok, note) {
  inWorkspace(wsId, () => run('UPDATE webhooks SET last_status=?, last_at=?, failures=CASE WHEN ? THEN 0 ELSE failures+1 END WHERE id=?', note, now(), ok ? 1 : 0, id));
}
async function post(wsId, h, body, event, deliveryId, attempt = 0) {
  try {
    if (!process.env.MAILPILOT_ALLOW_PRIVATE_WEBHOOKS) await checkUrl(h.url); // checked again at send time
    const r = await fetch(h.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'MailPilot-Webhook/1', 'X-MailPilot-Event': event, 'X-MailPilot-Delivery': deliveryId, 'X-MailPilot-Signature': sign(h.secret, body) }, body });
    if (r.status >= 200 && r.status < 300) return setStatus(wsId, h.id, true, `OK (${r.status})`);
    throw new Error(`The receiver answered ${r.status}`);
  } catch (e) {
    const wait = RETRY_MS[attempt];
    setStatus(wsId, h.id, false, `${String(e.message).slice(0, 120)}${wait ? ' — will retry' : ''}`);
    if (wait) setTimeout(() => post(wsId, h, body, event, deliveryId, attempt + 1), wait).unref?.();
  }
}

/** An event happened in the current client: send it to every webhook that listens for it. */
export function deliverEvent(type, data = {}) {
  const hooks = all('SELECT * FROM webhooks WHERE active=1');
  if (!hooks.length) return;
  const wsId = currentWs();
  const c = data.contact_id ? get('SELECT id,email,first_name,last_name,tags,status FROM contacts WHERE id=?', data.contact_id) : null;
  const { contact_id, ...rest } = data;
  const payload = {
    id: crypto.randomUUID(), type, created_at: new Date().toISOString(), client: { id: wsId, name: listWorkspaces().find((w) => w.id === wsId)?.name || '' },
    data: { ...rest, ...(c ? { contact: { id: c.id, email: c.email, first_name: c.first_name, last_name: c.last_name, tags: tagList(c.tags), status: c.status } } : data.email ? { contact: { email: data.email } } : {}) },
  };
  const body = JSON.stringify(payload);
  for (const h of hooks) {
    const want = safeJson(h.events, []);
    if (want.includes(type) || want.includes('*')) post(wsId, h, body, type, payload.id);
  }
}

export async function cleanHook(b, cur = {}) {
  const url = await checkUrl(b.url ?? cur.url);
  const events = (Array.isArray(b.events) ? b.events : cur.events ? safeJson(cur.events, []) : DEFAULT_EVENTS).filter((e) => EVENTS.includes(e));
  if (!events.length) throw bad('Choose at least one thing to be told about.');
  return { url, events: JSON.stringify(events), name: String(b.name ?? cur.name ?? '').slice(0, 60) };
}

export const hookOut = (h) => ({ id: h.id, name: h.name, url: h.url, events: safeJson(h.events, []), secret: h.secret, active: !!h.active, last_status: h.last_status || '', last_at: h.last_at || null, failures: h.failures || 0 });
export const newSecret = () => 'whsec_' + crypto.randomBytes(18).toString('hex');

/** One test delivery (no retries) so the owner can see right away whether the receiver works. */
export async function sendTest(wsId, h) {
  const payload = { id: crypto.randomUUID(), type: 'test', created_at: new Date().toISOString(), client: { id: wsId, name: listWorkspaces().find((w) => w.id === wsId)?.name || '' }, data: { message: 'This is a test from MailPilot.' } };
  const body = JSON.stringify(payload);
  try {
    if (!process.env.MAILPILOT_ALLOW_PRIVATE_WEBHOOKS) await checkUrl(h.url);
    const r = await fetch(h.url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'Content-Type': 'application/json', 'User-Agent': 'MailPilot-Webhook/1', 'X-MailPilot-Event': 'test', 'X-MailPilot-Delivery': payload.id, 'X-MailPilot-Signature': sign(h.secret, body) }, body });
    const ok = r.status >= 200 && r.status < 300;
    setStatus(wsId, h.id, ok, ok ? `OK (${r.status})` : `The receiver answered ${r.status}`);
    return { ok, status: r.status };
  } catch (e) { setStatus(wsId, h.id, false, String(e.message).slice(0, 120)); return { ok: false, message: e.message }; }
}
