// QR codes, with no dependencies. Plain functions, no page access, so the same file runs in the browser (to draw a code
// next to a signup form's link) and in the tests (which read the code back to prove it is valid).
//
// What it makes: the standard QR code (ISO/IEC 18004) in byte mode, versions 1 to 10 (up to 213 characters at error
// correction M), four error-correction levels. That is plenty for a web address. Longer text throws a clear error.
//
//   qrMatrix('https://example.com/f/3?src=flyer')   -> array of rows, true = dark module
//   qrSvg('https://example.com', { size: 240 })     -> an SVG string, with the 4-module quiet zone the standard asks for
//
// Reference: the layout, tables and masking follow the published standard. Verified in test/qr.test.mjs.

// [error-correction codewords per block, [[number of blocks, data codewords per block], ...]] for versions 1..10
const T = {
  L: [null, [7, [[1, 19]]], [10, [[1, 34]]], [15, [[1, 55]]], [20, [[1, 80]]], [26, [[1, 108]]], [18, [[2, 68]]], [20, [[2, 78]]], [24, [[2, 97]]], [30, [[2, 116]]], [18, [[2, 68], [2, 69]]]],
  M: [null, [10, [[1, 16]]], [16, [[1, 28]]], [26, [[1, 44]]], [18, [[2, 32]]], [24, [[2, 43]]], [16, [[4, 27]]], [18, [[4, 31]]], [22, [[2, 38], [2, 39]]], [22, [[3, 36], [2, 37]]], [26, [[4, 43], [1, 44]]]],
  Q: [null, [13, [[1, 13]]], [22, [[1, 22]]], [18, [[2, 17]]], [26, [[2, 24]]], [18, [[2, 15], [2, 16]]], [24, [[4, 19]]], [18, [[2, 14], [4, 15]]], [22, [[4, 18], [2, 19]]], [20, [[4, 16], [4, 17]]], [24, [[6, 19], [2, 20]]]],
  H: [null, [17, [[1, 9]]], [28, [[1, 16]]], [22, [[2, 13]]], [16, [[4, 9]]], [22, [[2, 11], [2, 12]]], [28, [[4, 15]]], [26, [[4, 13], [1, 14]]], [26, [[4, 14], [2, 15]]], [24, [[4, 12], [4, 13]]], [28, [[6, 15], [2, 16]]]],
};
export const TABLES = T;
const FORMAT_BITS = { L: 1, M: 0, Q: 3, H: 2 };
export const MAX_VERSION = 10;

const ecOf = (ecl, v) => { const [ec, groups] = T[ecl][v]; return { ec, groups, blocks: groups.reduce((n, [c]) => n + c, 0), data: groups.reduce((n, [c, d]) => n + c * d, 0) }; };
/** How many bytes of text fit at this version and level (byte mode). */
export const capacity = (ecl, v) => Math.floor((ecOf(ecl, v).data * 8 - 4 - (v < 10 ? 8 : 16)) / 8);

// ---------------------------------------------------------------- Reed-Solomon over GF(256)
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
export const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
const generator = (degree) => {
  let g = [1];
  for (let i = 0; i < degree; i++) { const next = new Array(g.length + 1).fill(0); g.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= gfMul(c, EXP[i]); }); g = next; }
  return g;                                                                           // highest power first, leading 1
};
/** The error-correction codewords for one block of data codewords. */
export function reedSolomon(data, degree) {
  const g = generator(degree), rem = new Array(degree).fill(0);
  for (const b of data) { const f = b ^ rem.shift(); rem.push(0); if (f) g.slice(1).forEach((c, i) => { rem[i] ^= gfMul(c, f); }); }
  return rem;
}

// ---------------------------------------------------------------- the message as codewords
const utf8 = (s) => [...new TextEncoder().encode(String(s))];

/** Text -> the full interleaved codeword sequence (data and error correction) for the chosen version and level. */
export function encode(text, ecl = 'M', minVersion = 1) {
  if (!T[ecl]) throw new Error('Unknown error-correction level.');
  const bytes = utf8(text);
  let version = Math.max(1, minVersion);
  while (version <= MAX_VERSION && bytes.length > capacity(ecl, version)) version++;
  if (version > MAX_VERSION) throw new Error(`That is too long for a QR code here (${bytes.length} characters; the most is ${capacity(ecl, MAX_VERSION)} at this level). Use a shorter address.`);
  const { ec, groups, data: nData } = ecOf(ecl, version), bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, version < 10 ? 8 : 16); bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, nData * 8 - bits.length));                                       // terminator
  while (bits.length % 8) bits.push(0);
  const words = []; for (let i = 0; i < bits.length; i += 8) words.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; words.length < nData; pad ^= 0xec ^ 0x11) words.push(pad);     // 0xEC, 0x11, 0xEC, ...
  // split into blocks (the shorter ones first), add error correction to each, then interleave
  const blocks = []; let at = 0;
  for (const [count, len] of groups) for (let i = 0; i < count; i++) { const d = words.slice(at, at + len); at += len; blocks.push({ d, e: reedSolomon(d, ec) }); }
  const out = [], longest = Math.max(...blocks.map((b) => b.d.length));
  for (let i = 0; i < longest; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.e[i]);
  return { version, words: out, ecl, blocks: blocks.map((b) => ({ data: b.d, ec: b.e })) };
}

// ---------------------------------------------------------------- drawing the matrix
const alignmentPositions = (v) => {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, size = v * 4 + 17, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, r = [6];
  for (let p = size - 7; r.length < n; p -= step) r.splice(1, 0, p);
  return r;
};

function blank(version) {
  const size = version * 4 + 17, m = Array.from({ length: size }, () => new Array(size).fill(false)), fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = dark; fn[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }                 // timing patterns
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);                                            // three corners, with their light borders
  const pos = alignmentPositions(version), last = pos.length - 1;
  pos.forEach((cy, i) => pos.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  return { size, m, fn, set };
}

const bit = (v, i) => ((v >>> i) & 1) === 1;
export function formatBits(ecl, mask) {
  const data = (FORMAT_BITS[ecl] << 3) | mask; let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
export function versionBits(v) { let rem = v; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25); return (v << 12) | rem; }

function drawFormat(g, ecl, mask) {
  const { size, set } = g, f = formatBits(ecl, mask);
  for (let i = 0; i <= 5; i++) set(8, i, bit(f, i));
  set(8, 7, bit(f, 6)); set(8, 8, bit(f, 7)); set(7, 8, bit(f, 8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(f, i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(f, i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(f, i));
  set(8, size - 8, true);                                                                           // the one module that is always dark
}
function drawVersion(g, version) {
  if (version < 7) return;
  const b = versionBits(version);
  for (let i = 0; i < 18; i++) { const a = g.size - 11 + (i % 3), c = Math.floor(i / 3); g.set(a, c, bit(b, i)); g.set(c, a, bit(b, i)); }
}

const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0];
export const MASK_FUNCTIONS = MASKS;

/** The four standard penalty rules; the lowest total picks the mask, which only helps scanners, never correctness. */
function penalty(m) {
  const n = m.length; let score = 0;
  const lines = [...m, ...Array.from({ length: n }, (_, x) => m.map((row) => row[x]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) { if (i < n && line[i] === line[i - 1]) run++; else { if (run >= 5) score += 3 + (run - 5); run = 1; } }
    const s = line.map((d) => (d ? '1' : '0')).join('');
    for (const pat of ['10111010000', '00001011101']) { let from = 0, k; while ((k = s.indexOf(pat, from)) !== -1) { score += 40; from = k + 1; } }
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  const dark = m.reduce((a, row) => a + row.filter(Boolean).length, 0);
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;                            // how far the dark share is from half, in steps of 5%
}

/** Draw the code. Returns the rows of modules (true = dark). Pass `mask` (0 to 7) to force a pattern, for tests. */
export function qrMatrix(text, ecl = 'M', { mask = -1, minVersion = 1 } = {}) {
  const { version, words } = encode(text, ecl, minVersion), g = blank(version), { size, m, fn } = g;
  drawFormat(g, ecl, 0); drawVersion(g, version);                                                  // reserve their places (the format is redrawn per mask)
  const base = m.map((r) => r.slice());
  let i = 0;                                                                                        // data goes in two-column strips, snaking up and down from the bottom right
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
      if (!fn[y][x] && i < words.length * 8) { base[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
  let best = null, bestScore = Infinity, bestMask = 0;
  for (const k of mask >= 0 ? [mask] : [0, 1, 2, 3, 4, 5, 6, 7]) {
    const trial = base.map((r) => r.slice()), tg = { size, m: trial, fn, set: (x, y, d) => { trial[y][x] = d; } };
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fn[y][x] && MASKS[k](x, y)) trial[y][x] = !trial[y][x];
    drawFormat(tg, ecl, k); drawVersion(tg, version);
    const s = penalty(trial);
    if (s < bestScore) { best = trial; bestScore = s; bestMask = k; }
  }
  best.version = version; best.mask = bestMask; best.ecl = ecl;
  return best;
}

/** An SVG of the code in one path (small and sharp at any size), with the quiet zone that scanners need. */
export function qrSvg(text, { ecl = 'M', size = 240, margin = 4, fg = '#000000', bg = '#ffffff', label = '' } = {}) {
  const m = qrMatrix(text, ecl), n = m.length, total = n + margin * 2;
  const color = (c) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : '#000000');
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d += `M${x + margin} ${y + margin}h1v1h-1z`;
  const title = label ? `<title>${String(label).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${size}" height="${size}" shape-rendering="crispEdges" role="img">${title}<rect width="${total}" height="${total}" fill="${color(bg)}"/><path d="${d}" fill="${color(fg)}"/></svg>`;
}
