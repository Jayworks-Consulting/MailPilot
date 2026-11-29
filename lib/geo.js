// Where do readers open their email? An approximate place (country, region, city) worked out from the reader's IP address.
//
//  - The IP address itself is never stored, only the place.
//  - The place comes from an offline database file (MMDB format) kept in the data folder. Nothing is sent to any service.
//    "DB-IP Lite" (free, CC BY 4.0, db-ip.com) can be downloaded from Settings. Your own MaxMind GeoLite2 file also works
//    (set MAILPILOT_GEO_DB to its path).
//  - The file is read straight from disk, a few kilobytes per lookup, so a 125 MB city file does not use 125 MB of memory.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DATA_DIR, getSetting, setSetting } from './db.js';

const MARKER = Buffer.from([0xab, 0xcd, 0xef, 0x4d, 0x61, 0x78, 0x4d, 0x69, 0x6e, 0x64, 0x2e, 0x63, 0x6f, 0x6d]);   // \xAB\xCD\xEF + "MaxMind.com"
const PAGE = 16384;

// ---------------------------------------------------------------- reading an MMDB file
export class Mmdb {
  constructor(file) {
    this.fd = fs.openSync(file, 'r'); this.size = fs.fstatSync(this.fd).size; this.pages = new Map();
    try {
      const tail = Buffer.alloc(Math.min(this.size, 131072)); fs.readSync(this.fd, tail, 0, tail.length, this.size - tail.length);
      const at = tail.lastIndexOf(MARKER);
      if (at < 0) throw new Error('That is not a location database (.mmdb).');
      const start = this.size - tail.length + at + MARKER.length;
      this.meta = this.decode(start, start).v;
      const m = this.meta;
      if (!m || !m.node_count || ![24, 28, 32].includes(m.record_size)) throw new Error('This location database is damaged or in an unknown format.');
      this.nodeCount = m.node_count; this.recordSize = m.record_size; this.ipVersion = m.ip_version;
      this.nodeBytes = (m.record_size * 2) / 8; this.treeSize = this.nodeCount * this.nodeBytes; this.dataBase = this.treeSize + 16;
      this.v4 = null;
    } catch (e) { this.close(); throw e; }
  }
  close() { try { if (this.fd !== null) fs.closeSync(this.fd); } catch {} this.fd = null; this.pages.clear(); }
  page(i) {
    let b = this.pages.get(i);
    if (b) { this.pages.delete(i); this.pages.set(i, b); return b; }
    b = Buffer.alloc(PAGE); const n = fs.readSync(this.fd, b, 0, PAGE, i * PAGE); b = b.subarray(0, n);
    this.pages.set(i, b); if (this.pages.size > 96) this.pages.delete(this.pages.keys().next().value);
    return b;
  }
  read(pos, len) {
    const first = Math.floor(pos / PAGE), last = Math.floor((pos + len - 1) / PAGE);
    if (first === last) { const p = this.page(first), o = pos - first * PAGE; if (o + len > p.length) throw new Error('The location database ends too soon.'); return p.subarray(o, o + len); }
    const parts = []; for (let i = first; i <= last; i++) parts.push(this.page(i));
    const all = Buffer.concat(parts), o = pos - first * PAGE; if (o + len > all.length) throw new Error('The location database ends too soon.');
    return all.subarray(o, o + len);
  }
  uint(pos, n) { const b = this.read(pos, n); let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[i]; return v; }
  decode(pos, base) {
    const ctrl = this.uint(pos++, 1); let type = ctrl >> 5;
    if (type === 1) {
      const ss = (ctrl >> 3) & 3, vvv = ctrl & 7; let p;
      if (ss === 0) { p = vvv * 256 + this.uint(pos, 1); pos += 1; }
      else if (ss === 1) { p = vvv * 65536 + this.uint(pos, 2) + 2048; pos += 2; }
      else if (ss === 2) { p = vvv * 16777216 + this.uint(pos, 3) + 526336; pos += 3; }
      else { p = this.uint(pos, 4); pos += 4; }
      return { v: this.decode(base + p, base).v, next: pos };
    }
    if (type === 0) type = 7 + this.uint(pos++, 1);
    let size = ctrl & 31;
    if (size === 29) size = 29 + this.uint(pos++, 1); else if (size === 30) { size = 285 + this.uint(pos, 2); pos += 2; } else if (size === 31) { size = 65821 + this.uint(pos, 3); pos += 3; }
    switch (type) {
      case 2: return { v: this.read(pos, size).toString('utf8'), next: pos + size };
      case 3: return { v: this.read(pos, 8).readDoubleBE(0), next: pos + 8 };
      case 15: return { v: this.read(pos, 4).readFloatBE(0), next: pos + 4 };
      case 4: return { v: Buffer.from(this.read(pos, size)), next: pos + size };
      case 5: case 6: case 9: return { v: size ? this.uint(pos, Math.min(size, 8)) : 0, next: pos + size };
      case 10: return { v: size ? Number(BigInt('0x' + this.read(pos, size).toString('hex'))) : 0, next: pos + size };
      case 8: { const u = size ? this.uint(pos, size) : 0; return { v: size === 4 && u >= 2 ** 31 ? u - 2 ** 32 : u, next: pos + size }; }
      case 14: return { v: size !== 0, next: pos };
      case 7: { const o = {}; for (let i = 0; i < size; i++) { const k = this.decode(pos, base); const v = this.decode(k.next, base); o[k.v] = v.v; pos = v.next; } return { v: o, next: pos }; }
      case 11: { const a = []; for (let i = 0; i < size; i++) { const v = this.decode(pos, base); a.push(v.v); pos = v.next; } return { v: a, next: pos }; }
      default: throw new Error('The location database uses a data type this version cannot read.');
    }
  }
  record(node, bit) {
    const b = this.read(node * this.nodeBytes, this.nodeBytes);
    if (this.recordSize === 24) return bit ? (b[3] << 16) | (b[4] << 8) | b[5] : (b[0] << 16) | (b[1] << 8) | b[2];
    if (this.recordSize === 28) return bit ? ((b[3] & 0x0f) << 24) | (b[4] << 16) | (b[5] << 8) | b[6] : ((b[3] & 0xf0) << 20) | (b[0] << 16) | (b[1] << 8) | b[2];
    return bit ? b.readUInt32BE(4) : b.readUInt32BE(0);
  }
  /** Look up 4 or 16 address bytes. Returns the stored record or null. */
  find(bytes) {
    let node = 0, bits = bytes.length * 8;
    if (bytes.length === 16 && this.ipVersion === 4) return null;
    if (bytes.length === 4 && this.ipVersion === 6) {
      if (this.v4 === null) { let n = 0; for (let i = 0; i < 96 && n < this.nodeCount; i++) n = this.record(n, 0); this.v4 = n; }
      node = this.v4;
    }
    for (let i = 0; i < bits && node < this.nodeCount; i++) node = this.record(node, (bytes[i >> 3] >> (7 - (i & 7))) & 1);
    if (node <= this.nodeCount) return null;
    return this.decode(this.treeSize + (node - this.nodeCount), this.dataBase).v;
  }
}

// ---------------------------------------------------------------- addresses
/** "203.0.113.5" or an IPv6 address into 4 or 16 bytes, or null when it is not a public address worth looking up. */
export function ipBytes(ip) {
  let s = String(ip || '').trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/^::ffff:/i, '');
  const v = net.isIP(s);
  if (!v) return null;
  if (v === 4) {
    const p = s.split('.').map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] >= 224 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)) return null;
    return Buffer.from(p);
  }
  let head = s, tail = '';
  if (s.includes('::')) [head, tail] = s.split('::');
  const side = (x) => (x ? x.split(':') : []), a = side(head), b = side(tail);
  const toWords = (parts) => parts.flatMap((p) => (p.includes('.') ? [(+p.split('.')[0] << 8) | +p.split('.')[1], (+p.split('.')[2] << 8) | +p.split('.')[3]] : [parseInt(p, 16)]));
  const wa = toWords(a), wb = toWords(b), words = s.includes('::') ? [...wa, ...Array(8 - wa.length - wb.length).fill(0), ...wb] : wa;
  if (words.length !== 8 || words.some((w) => !(w >= 0 && w <= 0xffff))) return null;
  if (words[0] === 0 && words.slice(1, 7).every((w) => w === 0)) return null;           // ::, ::1
  if ((words[0] & 0xfe00) === 0xfc00 || (words[0] & 0xffc0) === 0xfe80) return null;     // private, link-local
  const out = Buffer.alloc(16); words.forEach((w, i) => out.writeUInt16BE(w, i * 2)); return out;
}

/** What we keep about a place. Names are in English. */
export function place(r) {
  if (!r || typeof r !== 'object') return null;
  const nm = (x) => (x && x.names ? x.names.en || x.names[Object.keys(x.names)[0]] || '' : '');
  const country = (r.country?.iso_code || r.registered_country?.iso_code || '').toUpperCase();
  if (!country) return null;
  return { country, region: nm(r.subdivisions?.[0]).slice(0, 80), city: nm(r.city).slice(0, 80), lat: r.location?.latitude ?? null, lon: r.location?.longitude ?? null };
}

// ---------------------------------------------------------------- the installed database
const dir = () => path.join(DATA_DIR, 'geo');
const managed = () => path.join(dir(), 'location.mmdb');
const sidecar = () => path.join(dir(), 'location.json');
const fileInUse = () => (process.env.MAILPILOT_GEO_DB ? { file: process.env.MAILPILOT_GEO_DB, source: 'env' } : fs.existsSync(managed()) ? { file: managed(), source: 'data' } : null);
let db = null, dbFile = '', dbError = '';
const cache = new Map();

function open() {
  const use = fileInUse();
  if (!use) { db?.close(); db = null; dbFile = ''; return null; }
  if (db && dbFile === use.file) return db;
  db?.close(); db = null; cache.clear();
  try { db = new Mmdb(use.file); dbFile = use.file; dbError = ''; } catch (e) { db = null; dbFile = ''; dbError = e.message; }
  return db;
}
export const reloadGeo = () => { db?.close(); db = null; dbFile = ''; cache.clear(); return open(); };
export const geoEnabled = () => getSetting('geo_enabled', '1') !== '0';

/** {country, region, city, lat, lon} for an address, or null (no database, private address, unknown place). */
export function lookupIp(ip) {
  const d = open(); if (!d) return null;
  const key = String(ip); if (cache.has(key)) return cache.get(key);
  let out = null;
  try { const b = ipBytes(ip); out = b ? place(d.find(b)) : null; } catch { out = null; }
  cache.set(key, out); if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return out;
}

// ---------------------------------------------------------------- downloading the free database
const HOST = 'https://download.db-ip.com/free/';
const MAX_BYTES = 450 * 1024 * 1024;
let job = { state: 'idle', bytes: 0, total: 0, error: '', edition: '' };
const monthKey = (back) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - back); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };

export function startDownload(edition) {
  if (process.env.MAILPILOT_GEO_DB) throw Object.assign(new Error('The location file is set by MAILPILOT_GEO_DB on this server, so it is not downloaded here.'), { status: 400 });
  if (job.state === 'downloading') throw Object.assign(new Error('A download is already running.'), { status: 409 });
  const kind = edition === 'country' ? 'country' : 'city';
  job = { state: 'downloading', bytes: 0, total: 0, error: '', edition: kind };
  (async () => {
    fs.mkdirSync(dir(), { recursive: true });
    const tmp = managed() + '.part';
    try {
      let res = null, month = '';
      for (const back of [0, 1, 2]) {                                   // the newest file is published at the start of each month
        month = monthKey(back);
        res = await fetch(`${HOST}dbip-${kind}-lite-${month}.mmdb.gz`, { signal: AbortSignal.timeout(30000) });
        if (res.ok) break; res = null;
      }
      if (!res) throw new Error('The free location file could not be found right now. Please try again later.');
      job.total = Number(res.headers.get('content-length')) || 0;
      let out = 0;
      const count = new Transform({ transform(chunk, enc, cb) { job.bytes += chunk.length; cb(null, chunk); } });
      const cap = new Transform({ transform(chunk, enc, cb) { out += chunk.length; out > MAX_BYTES ? cb(new Error('The file is larger than expected, so it was stopped.')) : cb(null, chunk); } });
      await pipeline(Readable.fromWeb(res.body), count, zlib.createGunzip(), cap, fs.createWriteStream(tmp));
      const probe = new Mmdb(tmp);                                       // must be a real, readable database
      const meta = probe.meta; probe.close();
      db?.close(); db = null; dbFile = ''; cache.clear();
      fs.renameSync(tmp, managed());
      fs.writeFileSync(sidecar(), JSON.stringify({ edition: kind, month, source: 'DB-IP Lite', built: meta.build_epoch ? meta.build_epoch * 1000 : 0, downloaded: Date.now() }));
      reloadGeo();
      job = { state: 'done', bytes: job.bytes, total: job.total, error: '', edition: kind };
    } catch (e) {
      try { fs.rmSync(tmp, { force: true }); } catch {}
      job = { state: 'error', bytes: 0, total: 0, error: /fetch failed|ENOTFOUND|ECONN|timeout/i.test(e.message) ? 'Could not reach db-ip.com. Check this computer’s internet connection and try again.' : e.message, edition: kind };
    }
  })();
  return job;
}

export function removeGeo() {
  if (process.env.MAILPILOT_GEO_DB) throw Object.assign(new Error('The location file is set by MAILPILOT_GEO_DB on this server.'), { status: 400 });
  db?.close(); db = null; dbFile = ''; cache.clear();
  for (const f of [managed(), sidecar()]) { try { fs.rmSync(f, { force: true }); } catch {} }
  job = { state: 'idle', bytes: 0, total: 0, error: '', edition: '' };
}

export function geoStatus() {
  const use = fileInUse(), d = open();
  let info = {};
  if (use?.source === 'data') { try { info = JSON.parse(fs.readFileSync(sidecar(), 'utf8')); } catch {} }
  const type = d?.meta?.database_type || '';
  return {
    installed: !!d, error: dbError, source: use?.source || '', enabled: geoEnabled(), job,
    edition: info.edition || (/city/i.test(type) ? 'city' : /country/i.test(type) ? 'country' : ''), type,
    built: info.built || (d?.meta?.build_epoch ? d.meta.build_epoch * 1000 : 0), downloaded: info.downloaded || 0,
    size: use ? (() => { try { return fs.statSync(use.file).size; } catch { return 0; } })() : 0,
    cities: !!d && (/city/i.test(type) || info.edition === 'city'), name: info.source || (/geolite/i.test(type) ? 'MaxMind GeoLite2' : /dbip|db-ip/i.test(type) ? 'DB-IP' : type),
  };
}
export const setGeoEnabled = (on) => setSetting('geo_enabled', on ? '1' : '0');
