// Richer segment rules (groups, NOT, more fields) and the MCP server. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-segmcp-'));
process.env.MAILPILOT_DATA = data;
const db = await import('../lib/db.js');
const { segmentContacts, validateRules, MAX_DEPTH } = await import('../lib/segments.js');
const { createServer, TOOLS } = await import('../mcp/mailpilot-mcp.mjs');

// ---------------------------------------------------------------- seed
const DAY = 86400e3, T = Date.now();
const add = (email, first, f, extra = {}) => db.run('INSERT INTO contacts(email,first_name,fields,tags,country,city,created_at,status) VALUES(?,?,?,?,?,?,?,?)', email, first, JSON.stringify(f), extra.tags || '', extra.country || '', extra.city || '', extra.at || T - 10 * DAY, extra.status || 'subscribed');
add('ada@acme.com', 'Ada', { plan: 'pro', seats: '12', renews: '2027-03-01', company: 'Acme_Co 100%' }, { tags: 'vip', country: 'Nigeria', city: 'Lagos' });
add('bob@eu.acme.com', 'Bob', { plan: 'free', seats: '3', renews: '2026-01-15' }, { country: 'Germany', city: 'Berlin' });
add('cy@gmail.com', 'Cy', { plan: 'pro', seats: '40' }, { tags: 'vip,beta', country: 'Nigeria', city: 'Abuja', at: T - 100 * DAY });
add('dee@notacme.com', 'Dee', { plan: 'Pro' }, { country: 'Ghana', city: 'Accra' });
add('eli@gmail.com', 'Eli', {}, { status: 'unsubscribed' });
db.run("INSERT INTO lists(name,created_at) VALUES('L',?)", T);
db.run("INSERT INTO campaigns(name,subject,html,status,created_at,sent_at) VALUES('News','Big news','<p>x</p>','sent',?,?)", T - 5 * DAY, T - 5 * DAY);
const sent = (cid, n) => { for (let i = 0; i < n; i++) db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(1,?,'sent',?,?,?,?)", cid, `c${cid}m${i}${'ab'.repeat(8)}`.slice(0, 24), T, T, T); };
sent(1, 3); sent(2, 1); sent(3, 2);                                                         // Ada 3 emails, Bob 1, Cy 2
db.run("INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(1,1,1,'open',?),(1,1,1,'click',?)", T - DAY, T - DAY);
db.run("INSERT INTO soft_bounces(contact_id,message_id,at) VALUES(2,500,?)", T - 2 * DAY);
const emails = (rules, match = 'all') => segmentContacts({ match, rules }).map((c) => c.email).sort();

// ---------------------------------------------------------------- rules
test('the old flat rules still work exactly as before', () => {
  assert.deepEqual(emails([{ type: 'tag', value: 'vip' }]), ['ada@acme.com', 'cy@gmail.com']);
  assert.deepEqual(emails([{ type: 'tag', value: 'vip' }, { type: 'opened_days', days: 7 }]), ['ada@acme.com']);
  assert.deepEqual(emails([{ type: 'tag', value: 'beta' }, { type: 'opened_days', days: 7 }], 'any'), ['ada@acme.com', 'cy@gmail.com']);
  assert.deepEqual(emails([]), []);
});

test('NOT turns any rule upside down', () => {
  assert.deepEqual(emails([{ type: 'tag', value: 'vip', not: true }]), ['bob@eu.acme.com', 'dee@notacme.com']);            // unsubscribed people are never in a segment
  assert.deepEqual(emails([{ type: 'in_list', id: 1, not: true }]), ['ada@acme.com', 'bob@eu.acme.com', 'cy@gmail.com', 'dee@notacme.com']);
});

test('a group mixes ALL and ANY: Nigeria AND (opened recently OR beta)', () => {
  const rules = [{ type: 'country', value: 'nigeria' }, { type: 'group', match: 'any', rules: [{ type: 'opened_days', days: 7 }, { type: 'tag', value: 'beta' }] }];
  assert.deepEqual(emails(rules), ['ada@acme.com', 'cy@gmail.com']);
  const only = [{ type: 'country', value: 'nigeria' }, { type: 'group', match: 'any', rules: [{ type: 'opened_days', days: 7 }] }];
  assert.deepEqual(emails(only), ['ada@acme.com']);
  assert.deepEqual(emails([{ type: 'group', match: 'all', rules: [{ type: 'country', value: 'Nigeria' }, { type: 'tag', value: 'beta' }], not: true }, { type: 'tag', value: 'vip' }]), ['ada@acme.com']);   // a NOT group
  assert.deepEqual(emails([{ type: 'country', value: 'Ghana' }, { type: 'group', match: 'any', rules: [] }]), ['dee@notacme.com'], 'an empty group changes nothing');
});

test('groups are limited in depth and size, and unknown rules are refused in plain words', () => {
  let r = [{ type: 'tag', value: 'x' }];
  for (let i = 0; i < MAX_DEPTH; i++) r = [{ type: 'group', match: 'all', rules: r }];
  assert.throws(() => validateRules(r), /levels deep/);
  assert.throws(() => validateRules(Array.from({ length: 61 }, () => ({ type: 'tag', value: 'x' }))), /60 rules/);
  assert.throws(() => validateRules([{ type: 'drop_table' }]), /unknown type/);
  assert.throws(() => emails([{ type: 'nonsense' }]), /unknown type/);
});

test('new rule types: domain, place, how many emails, dates, form and soft bounces', () => {
  assert.deepEqual(emails([{ type: 'email_domain', value: 'acme.com' }]), ['ada@acme.com', 'bob@eu.acme.com']);             // the domain and its sub-domains, not notacme.com
  assert.deepEqual(emails([{ type: 'city', value: 'lagos' }]), ['ada@acme.com']);
  assert.deepEqual(emails([{ type: 'received_min', n: 2 }]), ['ada@acme.com', 'cy@gmail.com']);
  assert.deepEqual(emails([{ type: 'received_max', n: 1 }]), ['bob@eu.acme.com', 'dee@notacme.com']);
  const d = (x) => new Date(x).toISOString().slice(0, 10);
  assert.deepEqual(emails([{ type: 'added_before', value: d(T - 50 * DAY) }]), ['cy@gmail.com']);
  assert.deepEqual(emails([{ type: 'added_after', value: d(T - 50 * DAY) }]), ['ada@acme.com', 'bob@eu.acme.com', 'dee@notacme.com']);
  assert.deepEqual(emails([{ type: 'soft_bounced', days: 7 }]), ['bob@eu.acme.com']);
});

test('field operators: text, lists, numbers and dates', () => {
  const f = (op, value, key = 'plan') => emails([{ type: 'field', key, op, value }]);
  assert.deepEqual(f('equals', 'PRO'), ['ada@acme.com', 'cy@gmail.com', 'dee@notacme.com']);                                  // not case sensitive
  assert.deepEqual(f('starts_with', 'pr'), ['ada@acme.com', 'cy@gmail.com', 'dee@notacme.com']);
  assert.deepEqual(f('ends_with', 'ee'), ['bob@eu.acme.com']);
  assert.deepEqual(f('not_contains', 'pro'), ['bob@eu.acme.com']);
  assert.deepEqual(f('one_of', 'free, enterprise'), ['bob@eu.acme.com']);
  assert.deepEqual(f('is_empty', '', 'seats'), ['dee@notacme.com']);
  assert.deepEqual(f('not_empty', '', 'seats'), ['ada@acme.com', 'bob@eu.acme.com', 'cy@gmail.com']);
  assert.deepEqual(f('gt', '10', 'seats'), ['ada@acme.com', 'cy@gmail.com']);                                                 // numbers compare as numbers: 12 and 40 beat 10, "3" does not
  assert.deepEqual(f('lte', '3', 'seats'), ['bob@eu.acme.com']);
  assert.deepEqual(f('before', '2027-01-01', 'renews'), ['bob@eu.acme.com']);
  assert.deepEqual(f('after', '2027-01-01', 'renews'), ['ada@acme.com']);
  assert.deepEqual(f('contains', '100%', 'company'), ['ada@acme.com'], 'a % in what you type is a plain character');
  assert.deepEqual(f('contains', '_Co', 'company'), ['ada@acme.com']);
  assert.deepEqual(f('contains', 'Acme%Co', 'company'), [], 'and so is a wildcard');
});

// ---------------------------------------------------------------- the MCP server, as a library
test('it speaks the protocol: initialize, tools, and clear errors', async () => {
  const h = createServer({ url: 'http://x', key: 'k', fetchImpl: async () => { throw Object.assign(new Error('boom'), { cause: { code: 'ECONNREFUSED' } }); } });
  const init = await h({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  assert.equal(init.result.protocolVersion, '2025-03-26'); assert.equal(init.result.serverInfo.name, 'mailpilot'); assert.ok(init.result.capabilities.tools);
  assert.equal((await h({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } })).result.protocolVersion, '2025-06-18');
  assert.equal(await h({ jsonrpc: '2.0', method: 'notifications/initialized' }), null, 'notifications get no reply');
  const list = (await h({ jsonrpc: '2.0', id: 3, method: 'tools/list' })).result.tools;
  assert.equal(list.length, TOOLS.length); assert.ok(list.every((t) => t.name && t.description && t.inputSchema.type === 'object'));
  assert.ok(!list.some((t) => /campaign/.test(t.name) && /send/.test(t.name)), 'there is no tool that sends a campaign');
  assert.equal(list.find((t) => t.name === 'mailpilot_list_campaigns').annotations.readOnlyHint, true);
  assert.equal(list.find((t) => t.name === 'mailpilot_unsubscribe_contact').annotations.destructiveHint, true);
  assert.equal((await h({ jsonrpc: '2.0', id: 4, method: 'nope' })).error.code, -32601);
  assert.equal((await h({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope' } })).error.code, -32602);
  const down = (await h({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'mailpilot_ping', arguments: {} } })).result;
  assert.equal(down.isError, true); assert.match(down.content[0].text, /Could not reach MailPilot at http:\/\/x/);
  const unset = (await createServer({})({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'mailpilot_ping' } })).result;
  assert.match(unset.content[0].text, /MAILPILOT_URL and MAILPILOT_API_KEY/);
});

// ---------------------------------------------------------------- the real thing: MailPilot server + the MCP process over stdio
db.closeAllDbs();
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, mcp, key, admin, buf = '';
const waiting = new Map();
test.after(() => { child?.kill(); mcp?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (cookie, method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
let nextId = 100;
const rpc = (method, params) => new Promise((resolve, reject) => { const id = nextId++; waiting.set(id, resolve); setTimeout(() => reject(new Error('no answer to ' + method)), 15000); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
const call = async (name, args) => { const r = (await rpc('tools/call', { name, arguments: args })).result; return { error: !!r.isError, text: r.content[0].text, json: r.isError ? null : JSON.parse(r.content[0].text) }; };

test('MailPilot and the MCP process start', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  key = (await (await api(admin, 'POST', '/api/keys', { name: 'Assistant' })).json()).key;
  db.closeAllDbs();
  const conf = await (await api(admin, 'GET', '/api/mcp')).json();
  assert.ok(fs.existsSync(conf.script), 'the settings page points at a file that exists'); assert.equal(conf.url, base);
  mcp = spawn(process.execPath, [conf.script], { env: { ...process.env, MAILPILOT_URL: base, MAILPILOT_API_KEY: key }, stdio: ['pipe', 'pipe', 'ignore'] });
  mcp.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line); waiting.get(m.id)?.(m); waiting.delete(m.id); } });
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'mailpilot');
  mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
});

test('an assistant can look around: lists, a contact, campaigns, segments', async () => {
  assert.equal((await call('mailpilot_ping', {})).json.ok, true);
  assert.equal((await call('mailpilot_get_contact', { email: 'ADA@acme.com' })).json.contact.first_name, 'Ada');
  assert.match((await call('mailpilot_get_contact', { email: 'nobody@x.com' })).text, /No contact/);
  const c = (await call('mailpilot_list_campaigns', { limit: 5 })).json.campaigns[0];
  assert.equal(c.name, 'News'); assert.equal(c.stats.sent, 6); assert.equal(c.stats.opened, 1); assert.equal(c.stats.click_rate, 16.7);
  assert.equal((await call('mailpilot_get_campaign', { id: c.id })).json.campaign.id, c.id);
  assert.match((await call('mailpilot_get_campaign', { id: 999 })).text, /No campaign/);
  await api(admin, 'POST', '/api/segments', { name: 'Nigeria VIPs', match: 'all', rules: [{ type: 'country', value: 'Nigeria' }, { type: 'tag', value: 'vip' }] });
  const s = (await call('mailpilot_list_segments', {})).json.segments[0];
  assert.deepEqual([s.name, s.count], ['Nigeria VIPs', 2]);
});

test('it can count an audience from rules with groups, and says what is wrong with bad rules', async () => {
  const r = await call('mailpilot_count_audience', { rules: [{ type: 'country', value: 'Nigeria' }, { type: 'group', match: 'any', rules: [{ type: 'opened_days', days: 7 }, { type: 'tag', value: 'beta' }] }] });
  assert.equal(r.json.count, 2); assert.deepEqual(r.json.sample.sort(), ['ada@acme.com', 'cy@gmail.com']);
  const bad = await call('mailpilot_count_audience', { rules: [{ type: 'drop_table' }] });
  assert.equal(bad.error, true); assert.match(bad.text, /unknown type/);
});

test('it can add, tag and unsubscribe a contact, and the segment API refuses over-deep groups', async () => {
  const added = await call('mailpilot_add_contact', { email: 'new@example.com', first_name: 'New', tags: ['from-claude'], lists: ['Assistant list'], create_lists: true });
  assert.equal(added.json.created, true); assert.deepEqual(added.json.contact.tags, ['from-claude']);
  assert.equal((await call('mailpilot_tag_contact', { email: 'new@example.com', add: ['vip'], remove: ['from-claude'] })).json.contact.tags.includes('vip'), true);
  assert.equal((await call('mailpilot_unsubscribe_contact', { email: 'new@example.com' })).json.ok, true);
  assert.match((await call('mailpilot_add_contact', { email: 'new@example.com' })).text, /do-not-email list/);
  let r = [{ type: 'tag', value: 'x' }];
  for (let i = 0; i < 5; i++) r = [{ type: 'group', match: 'all', rules: r }];
  const res = await api(admin, 'POST', '/api/segments', { name: 'Too deep', rules: r });
  assert.equal(res.status, 400); assert.match((await res.json()).error, /levels deep/);
});

test('a wrong key is reported in plain words, and the assistant cannot reach anything a key cannot', async () => {
  const bad = createServer({ url: base, key: 'mp_1_' + 'a'.repeat(32) });
  const r = (await bad({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'mailpilot_ping', arguments: {} } })).result;
  assert.equal(r.isError, true); assert.match(r.content[0].text, /invalid API key/i);
  assert.ok(TOOLS.every((t) => !/account|password|secret|setting|key/i.test(t.name)), 'no tool for accounts, passwords or settings');
});
