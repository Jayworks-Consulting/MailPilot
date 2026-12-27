// Making sure pictures in an email really show up where it is read.
// Most "missing picture" problems come from a handful of causes: the picture is pasted inside the email (data:), its address only
// works on your own computer, it is a share link (Google Drive, Dropbox) rather than a picture, the other site refuses outside
// use, or the format is not understood by mail apps. We find those before sending and can move the pictures onto this server.
import dns from 'node:dns/promises';
import net from 'node:net';
import { isNonPublic } from './netutil.js';

const MAX_BYTES = 2 * 1024 * 1024;
const GOOD = new Set(['image/png', 'image/jpeg', 'image/gif']);
const RISKY = { 'image/webp': 'WebP (Outlook and some older mail apps cannot show it; use PNG or JPG)', 'image/svg+xml': 'SVG (Gmail and Outlook do not show it; use PNG or JPG)', 'image/avif': 'AVIF (many mail apps cannot show it; use PNG or JPG)', 'image/bmp': 'BMP (use PNG or JPG)', 'image/tiff': 'TIFF (use PNG or JPG)' };
const SHARE = /(^|\.)(drive\.google\.com|docs\.google\.com|dropbox\.com|photos\.google\.com|photos\.app\.goo\.gl|onedrive\.live\.com|1drv\.ms|box\.com|wetransfer\.com|we\.tl|canva\.com|figma\.com|instagram\.com|facebook\.com)$/i;

/** Every <img> in the HTML, with its address. */
export function listImages(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<img\b[^>]*>/gi)) {
    const src = (m[0].match(/\bsrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i) || []);
    const v = (src[2] ?? src[3] ?? src[4] ?? '').trim().replace(/&amp;/g, '&');
    out.push({ tag: m[0], src: v });
  }
  return out;
}

/** Is this web address one that anyone on the internet could reach? */
export function publicHost(url) {
  let u; try { u = new URL(url); } catch { return false; }
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!h || h === 'localhost' || /\.(local|lan|internal|home|test|localhost)$/.test(h)) return false;
  if (net.isIP(h)) return !isNonPublic(h);
  return h.includes('.');
}

export function sniffType(b) {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && b.subarray(0, 4).toString('latin1') === 'GIF8') return 'image/gif';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (/^\s*(<\?xml[^>]*>\s*)?<svg\b/i.test(b.subarray(0, 300).toString('utf8'))) return 'image/svg+xml';
  if (b.length > 12 && b.subarray(4, 12).toString('latin1').startsWith('ftypavif')) return 'image/avif';
  return null;
}

/** Downloads a picture from the internet, never from this computer's own network. */
export async function fetchImage(url, { timeout = 8000 } = {}) {
  let cur = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = new URL(cur);
    if (!/^https?:$/.test(u.protocol)) throw new Error('not a web address');
    const host = u.hostname.replace(/^\[|\]$/g, '');
    const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => { throw new Error('the website name could not be found'); });
    if (!addrs.length || addrs.some((a) => isNonPublic(a.address))) throw new Error('that address is not on the public internet');
    const res = await fetch(cur, { signal: AbortSignal.timeout(timeout), redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MailPilotImageCheck/1.0)', Accept: 'image/*' } });
    if ([301, 302, 303, 307, 308].includes(res.status)) { const loc = res.headers.get('location'); if (!loc) throw new Error('bad redirect'); cur = new URL(loc, cur).href; continue; }
    if (!res.ok) throw new Error(res.status === 403 || res.status === 401 ? 'the website refuses to show this picture to others (' + res.status + ')' : res.status === 404 ? 'the picture no longer exists (404)' : 'the website answered ' + res.status);
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_BYTES * 3) throw new Error('the picture is very large (' + Math.round(len / 1048576) + ' MB)');
    const parts = []; let size = 0;                        // read in pieces: a server may declare no size, or a false one
    for await (const c of res.body || []) { size += c.length; if (size > MAX_BYTES * 3) throw new Error('the picture is very large'); parts.push(c); }
    const buf = Buffer.concat(parts);
    return { buf, headerType: (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), finalUrl: cur };
  }
  throw new Error('too many redirects');
}

const dataUri = (src) => { const m = /^data:([\w/+.-]+)?(;base64)?,(.*)$/is.exec(src); if (!m) return null; try { return m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])); } catch { return null; } };

/**
 * Looks at every picture. Returns { ok, summary, items:[{src, level:'ok'|'warn'|'error', msg, fixable}], global:[...] }.
 * `ownOrigin` is this app's public web address; `ownPath(src)` says whether a src is one of our own hosted pictures.
 */
export async function checkImages(html, base, { fetcher = fetchImage } = {}) {
  const imgs = listImages(html), items = [], glob = [];
  const origin = String(base || '').replace(/\/$/, '');
  const ownOk = publicHost(origin) && /^https:/i.test(origin);
  const seen = new Map();
  let usesOwn = false;
  for (const { tag, src } of imgs) {
    const it = { src: src.length > 90 ? src.slice(0, 87) + '…' : src, level: 'ok', msg: 'Looks fine', fixable: false };
    const set = (level, msg, fixable = false) => { if (it.level === 'ok' || level === 'error') { it.level = level; it.msg = msg; it.fixable = fixable; } };
    if (!src) set('error', 'This picture has no address.');
    else if (/^cid:/i.test(src)) it.msg = 'Embedded in the email';
    else if (/^data:/i.test(src)) set('error', 'The picture is pasted inside the email text. Gmail and Outlook hide these.', true);
    else if (/^(file:|[a-z]:\\|\\\\)/i.test(src)) set('error', 'This points to a file on your computer. Nobody else can see it.');
    else if (/^\/i\/[A-Za-z0-9]+$/.test(src)) { usesOwn = true; set('warn', 'Short address; it will be completed with your web address when sent.', true); }
    else if (!/^https?:\/\//i.test(src)) set('error', 'The address is incomplete. It must start with https://.');
    else {
      const u = new URL(src), own = origin && src.startsWith(origin + '/i/');
      if (own) usesOwn = true;
      if (SHARE.test(u.hostname)) set('error', `${u.hostname} gives a web page, not a picture, so it will show as broken. Upload the picture instead.`);
      else if (!publicHost(src)) set('error', 'This address only works on your own computer or network.');
      else {
        if (/^http:/i.test(src)) set('warn', 'Not secure (http://). Some mail apps block these.', true);
        if (!seen.has(src)) seen.set(src, (async () => { try { const r = await fetcher(src); return { ok: true, ...r }; } catch (e) { return { ok: false, error: e.message || String(e) }; } })());
        it.pending = src;
      }
    }
    if (!/\bwidth\s*=|width\s*:/i.test(tag) && it.level === 'ok' && !it.pending) it.msg = 'Looks fine';
    items.push(it);
  }
  for (const it of items) {
    if (!it.pending) continue;
    const r = await seen.get(it.pending); delete it.pending;
    const own = origin && it.src.startsWith(origin + '/i/');
    const set = (level, msg, fixable = false) => { if (it.level === 'ok' || level === 'error' || (level === 'warn' && it.level === 'warn' && fixable)) { it.level = level; it.msg = msg; it.fixable = fixable || it.fixable; } };
    if (!r.ok) { set('error', 'Could not load this picture: ' + r.error + '.'); continue; }
    const type = sniffType(r.buf) || (r.headerType.startsWith('image/') ? r.headerType : null);
    if (!type) { set('error', 'This address is not a picture (it returned ' + (r.headerType || 'something else') + '), so it will show as broken.'); continue; }
    if (RISKY[type]) set('warn', 'The format is ' + RISKY[type] + '.');
    else if (!GOOD.has(type)) set('warn', 'Unusual picture format (' + type + ').');
    if (r.buf.length > 1024 * 1024) set('warn', 'Large picture (' + (r.buf.length / 1048576).toFixed(1) + ' MB). It may load slowly on phones and be clipped in some apps.', GOOD.has(type) || type === 'image/webp' ? false : false);
    if (!own && it.level !== 'error') { it.fixable = it.fixable || (r.buf.length <= MAX_BYTES && (GOOD.has(type) || type === 'image/webp')); if (it.level === 'ok') it.msg = 'Loads fine. Copying it to your server protects against it being removed or blocked later.'; }
  }
  if (usesOwn || items.some((i) => i.fixable)) {
    if (!publicHost(origin)) glob.push({ level: 'error', msg: `Your public web address is ${origin || 'not set'}, which only works on this computer. Pictures you uploaded will be broken for everyone else. Set your real address in Settings → General → Compliance & tracking.` });
    else if (!ownOk) glob.push({ level: 'warn', msg: `Your public web address (${origin}) is not https://. Some mail apps block pictures from it.` });
  }
  const bad = items.filter((i) => i.level === 'error').length + glob.filter((g) => g.level === 'error').length;
  const warn = items.filter((i) => i.level === 'warn').length + glob.filter((g) => g.level === 'warn').length;
  const fixable = items.filter((i) => i.fixable).length;
  return { count: items.length, bad, warn, fixable, global: glob, items, ok: bad === 0 };
}

/**
 * Moves pasted and outside pictures onto this server and completes short addresses, so the email only points at pictures we host.
 * `store(buf, name)` saves a picture and returns its public path (/i/xxxx).
 */
export async function fixImages(html, base, { store, fetcher = fetchImage } = {}) {
  const origin = String(base || '').replace(/\/$/, '');
  let out = String(html || ''), fixed = 0;
  const failed = [], done = new Map();
  for (const { src } of listImages(out)) {
    if (!src || done.has(src) || /^cid:/i.test(src)) continue;
    let next = null;
    try {
      if (/^data:/i.test(src)) {
        const buf = dataUri(src); if (!buf) throw new Error('unreadable picture data');
        const t = sniffType(buf); if (!t || !GOOD.has(t) && t !== 'image/webp') throw new Error('unsupported picture type');
        if (buf.length > 5 * 1024 * 1024) throw new Error('over 5 MB');
        next = origin + store(buf, 'pasted-picture');
      } else if (/^\/i\/[A-Za-z0-9]+$/.test(src)) next = origin + src;
      else if (/^https?:\/\//i.test(src) && !(origin && src.startsWith(origin + '/i/'))) {
        const u = new URL(src);
        if (SHARE.test(u.hostname)) throw new Error('a share page, not a picture');
        const r = await fetcher(src), t = sniffType(r.buf);
        if (!t) throw new Error('not a picture');
        if (!GOOD.has(t) && t !== 'image/webp') throw new Error('format ' + t + ' cannot be shown by most mail apps');
        if (r.buf.length > MAX_BYTES) throw new Error('over 2 MB');
        next = origin + store(r.buf, decodeURIComponent((u.pathname.split('/').pop() || 'picture').slice(0, 60)) || 'picture');
      }
    } catch (e) { failed.push({ src: src.length > 90 ? src.slice(0, 87) + '…' : src, msg: e.message || String(e) }); }
    if (next) done.set(src, next);
  }
  for (const [from, to] of done) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const variants = [from, from.replace(/&/g, '&amp;')];
    for (const v of variants) out = out.replace(new RegExp(`(\\bsrc\\s*=\\s*["']?)${esc(v)}`, 'gi'), `$1${to}`);
    fixed++;
  }
  // mail apps like Outlook behave better with these set
  out = out.replace(/<img\b[^>]*>/gi, (tag) => {
    let t = tag;
    if (!/\bborder\s*=/i.test(t)) t = t.replace(/<img\b/i, '<img border="0"');
    if (!/\balt\s*=/i.test(t)) t = t.replace(/<img\b/i, '<img alt=""');
    if (!/max-width/i.test(t)) t = /\bstyle\s*=\s*"/i.test(t) ? t.replace(/\bstyle\s*=\s*"/i, 'style="max-width:100%;height:auto;') : t.replace(/<img\b/i, '<img style="max-width:100%;height:auto;"');
    return t;
  });
  return { html: out, fixed, failed };
}
