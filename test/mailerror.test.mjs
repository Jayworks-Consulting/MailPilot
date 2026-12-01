// What the person is told when a provider cannot be reached. Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MAILPILOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-mailerr-'));
process.env.SENDGRID_API_URL = 'http://sendgrid.no-such-host.invalid';                 // ".invalid" can never be found: a safe way to make the lookup fail
const M = await import('../lib/mail.js');
const db = await import('../lib/db.js');
test.after(() => { db.closeAllDbs(); try { fs.rmSync(process.env.MAILPILOT_DATA, { recursive: true, force: true }); } catch { /* still in use */ } });

test('an address that cannot be found is named, with what to check', () => {
  const m = M.reachMessage('ENOTFOUND', 'api.zeptomail.com');
  assert.match(m, /Could not find “api\.zeptomail\.com”/); assert.match(m, /did not leave/); assert.match(m, /internet connection/); assert.match(m, /VPN/);
  assert.match(M.reachMessage('EAI_AGAIN', 'api.brevo.com'), /Could not find “api\.brevo\.com”/);
  assert.match(M.reachMessage('ETIMEDOUT', 'api.mailgun.net'), /Could not connect to “api\.mailgun\.net” \(ETIMEDOUT\)/);
  assert.equal(M.reachMessage('WEIRD', 'x', 'boom'), 'Could not reach the provider: WEIRD');
  assert.equal(M.reachMessage('', 'x', 'boom'), 'Could not reach the provider: boom');
});

test('a mail server name that does not exist is named too, with a hint to check the spelling', () => {
  const m = M.friendlyError(Object.assign(new Error('getaddrinfo ENOTFOUND smtp.nope.invalid'), { code: 'ENOTFOUND', hostname: 'smtp.nope.invalid' }));
  assert.match(m, /“smtp\.nope\.invalid”/); assert.match(m, /spelling/);
});

test('a lookup that fails is tried once more, then reported with the address in plain words', async () => {
  const acc = { type: 'sendgrid', pass: 'SG.test', from_email: 'me@example.com', from_name: 'Me' };
  const t0 = Date.now();
  await assert.rejects(M.sendMail(acc, { to: 'you@example.com', subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' }), (e) => {
    assert.match(e.message, /Could not find “sendgrid\.no-such-host\.invalid”/);
    assert.equal(e.code, 'ECONNECTION');                                                 // still treated as temporary, so the worker retries it later
    return true;
  });
  assert.ok(Date.now() - t0 >= 1400, 'it waited and tried again before giving up');
});
