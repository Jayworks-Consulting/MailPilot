// How does MailPilot behave with a large list? Makes a throwaway database, starts a real server on it, times the
// screens people use and measures how fast a campaign goes out to the Test outbox. Nothing is sent to anyone.
//   node scripts/loadtest.mjs [contacts, default 100000]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = Math.max(1000, Number(process.argv[2]) || 100000);
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-load-'));
const port = 4900 + Math.floor(Math.random() * 90), base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
let child, cookie = '';
const api = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${url}: ${r.status} ${j.error || ''}`);
  return j;
};
const timed = async (label, fn) => { const t = performance.now(); const out = await fn(); console.log(`${label.padEnd(48)} ${((performance.now() - t) / 1000).toFixed(2)} s`); return out; };
// times a job, and how long a visitor (think: an unsubscribe link) had to wait at worst while it ran
const timedWithWait = async (label, fn) => {
  let done = false, worst = 0;
  const probe = (async () => { while (!done) { const t = performance.now(); await fetch(base + '/healthz').catch(() => {}); worst = Math.max(worst, performance.now() - t); await new Promise((r) => setTimeout(r, 50)); } })();
  const out = await timed(label, fn);
  done = true; await probe;
  console.log(`${'  longest wait for anyone else meanwhile'.padEnd(48)} ${(worst / 1000).toFixed(2)} s`);
  return out;
};
const start = async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  cookie = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
};

try {
  await start();
  console.log(`MailPilot load test: ${N.toLocaleString()} contacts, Node ${process.version}, ${os.cpus()[0].model.trim()}\n`);
  const list = await api('POST', '/api/lists', { name: 'Big' });
  const account = await api('POST', '/api/accounts', { name: 'Outbox', type: 'sink', from_name: 'Load test', from_email: 'test@example.test', per_minute: 3000 });
  const domains = ['gmail.com', 'yahoo.com', 'outlook.com', 'example.org'];
  const csv = 'email,first_name,plan\n' + Array.from({ length: N }, (_, i) => `person${i}@${domains[i % 4]},Person${i},${i % 3 ? 'free' : 'pro'}`).join('\n');
  await timedWithWait(`Import ${N.toLocaleString()} rows`, () => api('POST', '/api/contacts/import', { csv, listId: list.id }));
  await timed('Contacts page (first 50)', () => api('GET', '/api/contacts?limit=50'));
  await timed('Contacts search', () => api('GET', '/api/contacts?q=person999&limit=50'));
  await timed('Lists', () => api('GET', '/api/lists'));
  await timed('List insights', () => api('GET', `/api/lists/${list.id}/insights`));
  await timed('Dashboard', () => api('GET', '/api/dashboard'));
  await timed('Deliverability health', () => api('GET', '/api/deliverability/health'));
  const camp = await api('POST', '/api/campaigns', { name: 'Load', account_id: account.id, subject: 'Hello {{first_name}}', mode: 'html', html: '<p>Hello {{first_name}}{{#if plan = pro}}, pro{{/if}}. <a href="https://example.org">Read</a></p>', audience: { lists: [list.id] } });
  await timedWithWait('Start the campaign, until every email is queued', async () => {
    await api('POST', `/api/campaigns/${camp.id}/send`, {});
    while ((await api('GET', `/api/campaigns/${camp.id}`)).stats.total < N) await new Promise((r) => setTimeout(r, 500));
  });
  const before = (await api('GET', `/api/campaigns/${camp.id}`)).stats.sent, secs = 30;
  await new Promise((r) => setTimeout(r, secs * 1000));
  const after = (await api('GET', `/api/campaigns/${camp.id}`)).stats.sent, rate = ((after - before) / secs) * 60;
  console.log(`${'Sending speed (account set to 3,000 a minute)'.padEnd(48)} ${Math.round(rate).toLocaleString()} a minute`);
  await timed('Campaign report while sending', () => api('GET', `/api/campaigns/${camp.id}`));
  await timed('Contacts page while sending', () => api('GET', '/api/contacts?limit=50'));
  await timed('Deliverability health while sending', () => api('GET', '/api/deliverability/health'));
} finally {
  child?.kill();
  await new Promise((r) => setTimeout(r, 800));
  try { fs.rmSync(data, { recursive: true, force: true }); } catch { console.log('(temporary data left in ' + data + ')'); }
}
