// Redraws the PNG and ICO app icons from public/icon.svg.
//   node scripts/icons.mjs            (needs Chrome or Edge; set BROWSER=path if it is not found)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const browser = process.env.BROWSER || ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => fs.existsSync(p));
if (!browser) throw new Error('No Chrome or Edge found. Set BROWSER to its full path.');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-icons-'));
const debug = 9300 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const svg = fs.readFileSync(path.join(pub, 'icon.svg'), 'utf8');
// phones cut their own corners: fill the whole square and keep the mark inside the safe area
const fullBleed = (scale) => svg.replace('rx="116"', 'rx="0"').replace('<g id="mark"', `<g id="mark" transform="translate(256 256) scale(${scale}) translate(-256 -256)"`);
let chrome, ws;
try {
  chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${debug}`, `--user-data-dir=${tmp}`, 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not yet */ } }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const draw = (source, size) => new Promise((res) => {
    ws.onmessage = (e) => res(Buffer.from(JSON.parse(e.data).result.result.value.split(',')[1], 'base64'));
    const expression = `new Promise((done) => { const i = new Image(); i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size}; c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); done(c.toDataURL('image/png')); }; i.src = 'data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}'; })`;
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  const save = async (name, source, size) => fs.writeFileSync(path.join(pub, name), await draw(source, size));
  await save('icon-192.png', svg, 192);
  await save('icon-512.png', svg, 512);
  await save('icon-maskable-512.png', fullBleed(0.8), 512);
  await save('apple-touch-icon.png', fullBleed(0.9), 180);
  // favicon.ico: PNG pictures inside an ICO wrapper
  const sizes = [16, 32, 48, 256], pics = [];
  for (const s of sizes) pics.push(await draw(svg, s));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const at = 6 + 16 * i;
    head[at] = head[at + 1] = s % 256;
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(pics[i].length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += pics[i].length;
  });
  fs.writeFileSync(path.join(pub, 'favicon.ico'), Buffer.concat([head, ...pics]));
  console.log('icons written to', pub);
} finally {
  ws?.close();
  chrome?.kill();
  await sleep(500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* still in use */ }
}
