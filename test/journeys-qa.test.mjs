// Faults found by walking whole journeys in a browser: a confirmation link opened twice said "expired", a form whose
// sending account had been deleted sent nothing, Excel's CSVs lost their accents, and operators saw buttons that could only fail.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { freePort } from './port.mjs';

const { readText } = await import('../public/ui.js');
const read = (f) => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 300; i++) { try { const v = await fn(); if (v) return v; } catch { /* not yet */ } await sleep(200); } throw new Error('timed out'); };

/** Just enough of a mail server to receive what MailPilot sends. */
async function fakeSmtp() {
  const mails = [];
  const server = net.createServer((s) => {
    let buf = '', data = null, to = '';
    s.on('error', () => {});
    s.write('220 fake\r\n');
    s.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\r\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data !== null) { if (line === '.') { mails.push({ to, raw: data }); data = null; s.write('250 ok\r\n'); } else data += line + '\n'; continue; }
        if (/^RCPT/i.test(line)) to = line.match(/<(.*)>/)[1];
        if (/^DATA/i.test(line)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) s.end('221 bye\r\n'); else s.write('250 ok\r\n');
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { mails, port: server.address().port, close: () => server.close() };
}
// the confirmation link out of a quoted-printable message
const confirmLink = (raw) => raw.replace(/=\n/g, '').replace(/=3D/g, '=').match(/\/confirm\/[a-f0-9]+/)[0];

test('signup, confirmation, approval and download journeys', { timeout: 120000 }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-journey-')), port = await freePort(), base = `http://127.0.0.1:${port}`, smtp = await fakeSmtp();
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: dir };
  delete env.MAILPILOT_ADMIN_PASSWORD; delete env.MAILPILOT_OPERATOR_PASSWORD;
  const server = spawn(process.execPath, ['server.js'], { cwd: new URL('..', import.meta.url), env, stdio: 'ignore' });
  t.after(async () => {
    const gone = new Promise((r) => server.once('exit', r)); server.kill(); await gone; smtp.close();
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold the database for a moment */ }
  });
  await until(async () => (await fetch(base + '/healthz')).ok);
  const api = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); const j = await r.json(); assert.ok(r.ok, `${method} ${url}: ${JSON.stringify(j)}`); return j; };
  const account = (name) => api('POST', '/api/accounts', { name, type: 'smtp', host: '127.0.0.1', port: smtp.port, secure: 0, user: 'u', pass: 'p', from_email: `${name}@sender.test` });
  const first = await account('first'), second = await account('second');
  const list = await api('POST', '/api/lists', { name: 'News' });
  const form = await api('POST', '/api/forms', { name: 'Join', list_id: list.id, double_optin: true, account_id: first.id });
  const signUp = async (email) => {
    await fetch(`${base}/f/${form.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
    return confirmLink((await until(() => smtp.mails.find((m) => m.to === email))).raw);
  };
  const person = async (email) => (await api('GET', '/api/contacts')).rows.find((c) => c.email === email);

  await t.test('a confirmation link opened twice still says confirmed, and cannot subscribe anyone again', async () => {
    const link = await signUp('ada@r.test');
    assert.equal((await fetch(base + link)).status, 200);
    const again = await fetch(base + link);
    assert.equal(again.status, 200);
    assert.doesNotMatch(await again.text(), /expired/i);
    await api('POST', '/api/contacts/bulk', { action: 'unsubscribe', ids: [(await person('ada@r.test')).id] });
    await fetch(base + link);
    assert.equal((await person('ada@r.test')).status, 'unsubscribed');
  });

  await t.test('a form whose sending account was deleted still sends the confirmation', async () => {
    await api('DELETE', `/api/accounts/${first.id}`);
    assert.match(await signUp('bo@r.test'), /^\/confirm\//);
    assert.match(smtp.mails.find((m) => m.to === 'bo@r.test').raw, /second@sender\.test/);
  });

  await t.test('the reviewer reads the subject as a recipient would', async () => {
    const c = await api('POST', '/api/campaigns', { name: 'R', subject: 'Hello {{first_name|there}}', mode: 'text', text: 'Hi', account_id: second.id, audience: { lists: [list.id] } });
    const info = await api('POST', `/api/campaigns/${c.id}/approval`, { action: 'request' });
    const shown = await (await fetch(base + new URL(info.link).pathname + '/data')).json();
    assert.doesNotMatch(shown.campaign.subject, /\{\{/);
    assert.match(shown.campaign.subject, /^Hello \S/);
  });

  await t.test('an attachment keeps its accented name when downloaded', async () => {
    const c = await api('POST', '/api/campaigns', { name: 'A', subject: 'S', mode: 'text', text: 'x', audience: {} });
    await api('POST', '/api/attachments', { scope: 'campaign', owner_id: c.id, name: 'prix é.txt', type: 'text/plain', data: 'aGk=' });
    const [file] = await api('GET', `/api/attachments?scope=campaign&owner_id=${c.id}`);
    const r = await fetch(`${base}/api/attachments/${file.id}/download`);
    assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''prix%20%C3%A9\.txt/);
  });
});

test('a CSV saved by Excel keeps its accents', async () => {
  const file = (bytes) => new Blob([new Uint8Array(bytes)]);
  assert.equal(await readText(file(Buffer.from('José', 'latin1'))), 'José');
  assert.equal(await readText(file(Buffer.from('José', 'utf8'))), 'José');
  assert.equal(await readText(file(Buffer.from('\ufeffZoë', 'utf16le'))), 'Zoë');
  assert.match(read('app.js'), /el\('#i-file'\)[\s\S]{0,200}readText\(f\)/);
});

test('the sign-in card fits a narrow phone', () => {
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server.match(/const pageShell2 = [\s\S]{0,500}/)[0], /box-sizing:border-box;width:min\(92vw/);
});

test('letting go of an email block on itself leaves it where it is', () => {
  assert.match(read('builder.js'), /drag\.k === 'moveb' && blk\.dataset\.b === drag\.id\) return null/);
});

test('operators are not offered what only the owner may do', () => {
  assert.match(read('ds.css'), /\.is-operator \.adm\{display:none!important\}/);
  const app = read('app.js');
  assert.match(app, /classList\.toggle\('is-operator'/);
  for (const id of ['s-add', 's-save']) assert.match(app, new RegExp(`class="primary adm" id="${id}"`));
  assert.match(app, /function accountModal\(acc\) \{\s*if \(ownerOnly\(\)\) return;/);
  assert.match(app, /function newClientModal\(\) \{ if \(ownerOnly\(\)\) return;/);
  assert.match(read('clients.js'), /class="primary adm" id="cl-new"/);
  for (const path of ['/webhooks', '/activity', '/hosting', '/keys', '/outhooks']) assert.ok(app.includes(`ownerGet('${path}')`), path);
});
