// Signup form links with a source tag (?src=instagram): counted per place, kept on each new contact. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-formsrc-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

test('the server starts', async () => {
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests' };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
});

const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: admin }, body: body === undefined ? undefined : JSON.stringify(body) });
const signup = (ref, fields, extra = {}) => fetch(`${base}/f/${ref}`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...extra }, body: new URLSearchParams(fields) });
let id;
const contactsOf = async () => { const l = await (await api('GET', '/api/contacts')).json(); return l.contacts || l.rows || l; };

test('a form is made, and its plain link shows no tag', async () => {
  const made = await (await api('POST', '/api/forms', { name: 'Newsletter', new_list_name: 'Subscribers', double_optin: false })).json();
  id = made.id; assert.ok(id > 0);
  const html = await (await fetch(`${base}/f/${id}`)).text();
  assert.ok(!html.includes('name="src"'), 'no tag, no hidden field');
});

test('a tagged link counts its own views, and carries the tag into the form', async () => {
  const page = await (await fetch(`${base}/f/${id}?src=Instagram`)).text();
  assert.match(page, /<input type="hidden" name="src" value="instagram">/);                       // tidied to lower case
  await fetch(`${base}/f/${id}?src=instagram`); await fetch(`${base}/f/${id}?utm_source=flyer`); await fetch(`${base}/f/${id}`);
  await fetch(`${base}/f/${id}?src=instagram&preview=1`);                                         // the editor's own preview is never counted
  const f = (await (await api('GET', '/api/forms')).json()).find((x) => x.id === id);
  const by = Object.fromEntries(f.by_source.map((r) => [r.source, r]));
  assert.equal(by.instagram.views, 2); assert.equal(by.flyer.views, 1);
  assert.equal(by[''].views, 2);                                                                    // the plain link, opened twice: what is left over
  assert.equal(f.views, 5);
});

test('whatever is typed as a tag is reduced to a short, harmless label', async () => {
  const page = await (await fetch(`${base}/f/${id}?src=${encodeURIComponent('"><script>alert(1)</script> Big Sale!!')}`)).text();
  assert.ok(!page.includes('<script>alert'), 'no injection');
  assert.match(page, /name="src" value="script-alert-1-script-big-sale"/);
  const long = await (await fetch(`${base}/f/${id}?src=${'a'.repeat(200)}`)).text();
  assert.match(long, new RegExp(`name="src" value="${'a'.repeat(40)}"`));                           // 40 at most
});

test('each new signup remembers where it came from, whether sent by the page, a pasted embed or plain HTML', async () => {
  assert.equal((await signup(id, { email: 'ada@example.com', src: 'instagram' })).status, 200);
  const json = await fetch(`${base}/f/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ email: 'bola@example.com', src: 'Flyer' }) });
  assert.equal((await json.json()).ok, true);
  await signup(id, { email: 'chi@example.com' });                                                  // no tag at all
  await signup(id, { email: 'dee@example.com', src: '<b>x</b>' });
  const rows = await contactsOf();
  const origin = Object.fromEntries(rows.map((c) => [c.email, c.origin]));
  assert.deepEqual([origin['ada@example.com'], origin['bola@example.com'], origin['chi@example.com'], origin['dee@example.com']], ['instagram', 'flyer', '', 'b-x-b']);
});

test('someone already on the list is never relabelled by a later signup', async () => {
  await signup(id, { email: 'ada@example.com', src: 'facebook' });
  const rows = await contactsOf();
  assert.equal(rows.find((c) => c.email === 'ada@example.com').origin, 'instagram');
});

test('the form shows views, signups and how many of the views signed up, for each place', async () => {
  const f = (await (await api('GET', '/api/forms')).json()).find((x) => x.id === id);
  const by = Object.fromEntries(f.by_source.map((r) => [r.source, r]));
  assert.deepEqual([by.instagram.views, by.instagram.signups, by.instagram.conversion], [2, 1, 50]);
  assert.equal(by.flyer.signups, 1); assert.equal(by[''].signups, 1);
  assert.equal(f.by_source[0].signups >= f.by_source.at(-1).signups, true);                         // best first
  assert.equal(f.signups, 4);
});

test('a pasted embed script can carry a tag of its own', async () => {
  const js = await (await fetch(`${base}/f/embed.js`)).text();
  assert.ok(js.includes("data-source") && js.includes("'&src='+encodeURIComponent(src)"));
});

test('contacts can be found and exported by where they signed up', async () => {
  const q = (rule) => api('POST', '/api/segments/preview', { match: 'all', rules: [rule] }).then((r) => r.json());
  assert.equal((await q({ type: 'signup_source', value: 'Instagram' })).count, 1);                  // case does not matter
  assert.equal((await q({ type: 'signup_source', value: 'nowhere' })).count, 0);
  const csv = await (await api('GET', '/api/contacts/export')).text();
  assert.match(csv.split('\r\n')[0], /,city,signed_up_from(,|$)/);
  assert.ok(/ada@example\.com[^\r\n]*instagram/.test(csv));
});
