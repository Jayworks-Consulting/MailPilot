// Takes the README's screenshots from a throwaway copy holding only the made-up practice client.
//   node scripts/screenshots.mjs            (needs Chrome or Edge; set BROWSER=path if it is not found)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.join(root, 'docs', 'screenshots');
const browser = process.env.BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found. Set BROWSER to its full path.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-shots-'));
const port = 5100 + Math.floor(Math.random() * 90), debug = port + 200, base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: path.join(tmp, 'data') };
delete env.MAILPILOT_ADMIN_PASSWORD;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn) => { for (let i = 0; i < 80; i++) { try { const v = await fn(); if (v) return v; } catch { /* not yet */ } await sleep(250); } throw new Error('Timed out'); };
let server, chrome, ws;

try {
  server = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  await until(async () => (await fetch(base + '/healthz')).ok);
  const sample = await (await fetch(base + '/api/workspaces/sample', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();

  chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--remote-debugging-port=${debug}`, `--user-data-dir=${path.join(tmp, 'profile')}`, 'about:blank'], { stdio: 'ignore' });
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((t) => t.type === 'page'));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const waiting = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const cdp = (method, params = {}) => new Promise((res, rej) => { const n = ++id; waiting.set(n, (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result))); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = (expression) => cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }).then((r) => r.result?.value);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await cdp('Page.enable');
  await cdp('Page.navigate', { url: base }); await sleep(1500);
  await run(`localStorage.setItem('mp_tour_seen','1'); localStorage.setItem('mp.tourSeen','true'); localStorage.setItem('mp_ws','${sample.id}'); sessionStorage.setItem('mp_ws','${sample.id}')`);

  fs.mkdirSync(out, { recursive: true });
  const shot = async (name, hash, then) => {
    await cdp('Page.navigate', { url: `${base}/?shot=${name}${hash}` }); await sleep(3500);
    if (then) { await run(then); await sleep(1500); }
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data, 'base64'));
    console.log('saved', name);
  };
  const first = await run(`fetch('/api/campaigns',{headers:{'x-workspace':'${sample.id}'}}).then(r=>r.json()).then(c=>c[0]?.id)`);
  // the editor, opened from the draft; then send it to the Test outbox so Home has something to show
  await shot('editor', `#/campaign/${first}`, `[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Edit'))?.click(); setTimeout(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Content'))?.click(), 800)`);
  await run(`fetch('/api/campaigns/${first}/send',{method:'POST',headers:{'Content-Type':'application/json','x-workspace':'${sample.id}'},body:'{}'}).then(r=>r.status)`);
  await sleep(30000);   // twelve emails at the practice account's pace
  await shot('home', '#/dashboard');
  await shot('contacts', '#/contacts');
} finally {
  ws?.close(); chrome?.kill(); server?.kill();
  await sleep(1200);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* the browser may still hold a file */ }
}
