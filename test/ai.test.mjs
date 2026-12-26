// The AI writing help: each provider's own format, keys that stay on the server, and who may change them.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { freePort } from './port.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-ai-'));
const port = await freePort(), base = `http://127.0.0.1:${port}`;
const seen = [];
let status = 200, child;
// stands in for every AI service
const mock = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => { body += d; });
  req.on('end', () => {
    seen.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
    const reply = req.url.endsWith('/models') ? { data: [{ id: 'model-a' }] }
      : req.url === '/v1/messages' ? { content: [{ type: 'text', text: '1. "One"\n- Two' }] } : { choices: [{ message: { content: 'A draft.' } }] };
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? reply : { error: { message: 'no' } }));
  });
});
test.after(() => { child?.kill(); mock.close(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });

test('any provider: saved per provider, never shown, admin only to change', async () => {
  await new Promise((r) => mock.listen(0, '127.0.0.1', r));
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_AI_MOCK: `http://127.0.0.1:${mock.address().port}` };
  delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  for (let i = 0; i < 240; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  const session = async (password) => (await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) })).headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  let cookie = await session('admin-password-for-tests');
  const api = async (method, url, body) => { const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, text: await r.text() }; };
  const json = async (...a) => JSON.parse((await api(...a)).text);

  assert.equal((await api('POST', '/api/ai/write', { task: 'draft', brief: 'x' })).status, 400, 'nothing set up yet');

  await api('PUT', '/api/ai', { provider: 'claude', key: 'claude-test-key' });
  assert.deepEqual((await json('POST', '/api/ai/write', { task: 'subjects', brief: 'a sale' })).subjects, ['One', 'Two']);
  assert.equal(seen.at(-1).headers['x-api-key'], 'claude-test-key');

  const saved = await api('PUT', '/api/ai', { provider: 'deepseek', key: 'deepseek-test-key', model: 'model-a' });
  assert.ok(!saved.text.includes('test-key'), 'keys are never sent to the browser');
  assert.equal((await json('POST', '/api/ai/write', { task: 'draft', brief: 'a sale' })).text, 'A draft.');
  assert.equal(seen.at(-1).url, '/chat/completions');
  assert.equal(seen.at(-1).headers.authorization, 'Bearer deepseek-test-key');
  assert.equal(seen.at(-1).body.max_tokens, 2000);

  await api('PUT', '/api/ai', { provider: 'openai', key: 'openai-test-key', model: 'model-a' });
  await api('POST', '/api/ai/write', { task: 'draft', brief: 'a sale' });
  assert.equal(seen.at(-1).body.max_completion_tokens, 2000);
  assert.deepEqual((await json('POST', '/api/ai/models', { provider: 'openai' })).models, ['model-a']);

  // another client shares the key
  const ws = await json('POST', '/api/workspaces', { name: 'Second' });
  const other = await fetch(base + '/api/ai', { headers: { cookie: `${cookie}; mp_ws=${ws.id}`, 'X-Workspace': String(ws.id) } });
  assert.equal((await other.json()).provider, 'openai');

  // a new custom address never receives the key saved for the old one
  await api('PUT', '/api/ai', { provider: 'custom', baseUrl: 'https://one.example/v1', key: 'custom-test-key', model: 'm' });
  const moved = await json('PUT', '/api/ai', { provider: 'custom', baseUrl: 'https://two.example/v1' });
  assert.equal(moved.hasKey, false);
  assert.equal((await api('PUT', '/api/ai', { provider: 'custom', baseUrl: 'http://plain.example/v1' })).status, 400);

  await api('PUT', '/api/ai', { provider: 'deepseek' });
  status = 401;
  const refused = await api('POST', '/api/ai/write', { task: 'draft', brief: 'x' });
  assert.equal(refused.status, 502);
  assert.match(refused.text, /rejected the key/);
  status = 200;

  const made = await api('POST', '/api/security/operators', { password: 'operator-password-for-tests' });
  cookie = await session('operator-password-for-tests');
  if (!cookie) assert.fail('operator could not sign in: ' + made.text);
  assert.equal((await api('PUT', '/api/ai', { provider: 'claude' })).status, 403);
  assert.equal((await api('POST', '/api/ai/models', {})).status, 403);
  assert.equal((await api('POST', '/api/ai/write', { task: 'draft', brief: 'x' })).status, 200);
});
