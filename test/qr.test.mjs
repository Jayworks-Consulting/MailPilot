// The QR code generator. There is no scanner on this computer, so the tests include a small QR READER written
// separately from the generator: if the reader gets the original text back from the drawn code, a phone will too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { qrMatrix, qrSvg, reedSolomon, formatBits, versionBits, capacity, TABLES, MAX_VERSION } from '../public/qr.js';

// ---------------------------------------------------------------- known answers from the QR standard and its worked examples
test('format and version information match the published values', () => {
  assert.equal(formatBits('L', 0), 0b111011111000100);
  assert.equal(formatBits('M', 0), 0b101010000010010);
  assert.equal(formatBits('Q', 0), 0b011010101011111);
  assert.equal(formatBits('H', 0), 0b001011010001001);
  assert.equal(formatBits('M', 5), 0b100000011001110);
  assert.equal(versionBits(7), 0b000111110010010100);
});

test('error correction reproduces the published worked example ("HELLO WORLD", version 1-M)', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(reedSolomon(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('the block tables add up to the standard sizes, and the capacities match the published ones', () => {
  const total = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346];
  for (const ecl of ['L', 'M', 'Q', 'H']) for (let v = 1; v <= MAX_VERSION; v++) {
    const [ec, groups] = TABLES[ecl][v];
    assert.equal(groups.reduce((n, [c, d]) => n + c * (d + ec), 0), total[v], `${ecl}${v}`);
  }
  const bytes = { 1: { L: 17, M: 14, Q: 11, H: 7 }, 2: { L: 32, M: 26, Q: 20, H: 14 }, 3: { L: 53, M: 42, Q: 32, H: 24 }, 4: { L: 78, M: 62, Q: 46, H: 34 }, 5: { L: 106, M: 84, Q: 60, H: 44 }, 10: { L: 271, M: 213, Q: 151, H: 119 } };
  for (const [v, row] of Object.entries(bytes)) for (const [ecl, n] of Object.entries(row)) assert.equal(capacity(ecl, Number(v)), n, `${ecl}${v}`);
});

// ---------------------------------------------------------------- an independent reader
const ALIGN = { 1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50] };
const ECL_OF = { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' };
const POW = [1]; for (let i = 1; i < 255; i++) { let x = POW[i - 1] * 2; if (x > 255) x ^= 0x11d; POW.push(x); }
const LOGT = {}; POW.forEach((p, i) => { LOGT[p] = i; });
const mul = (a, b) => (a && b ? POW[(LOGT[a] + LOGT[b]) % 255] : 0);
const bchFormat = (data) => { let r = data; for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537); return ((data << 10) | r) ^ 0x5412; };

function read(m) {
  const n = m.length, v = (n - 17) / 4;
  assert.ok(Number.isInteger(v) && v >= 1 && v <= 10, 'size ' + n);
  const isFn = (x, y) => {
    if ((x < 8 && y < 8) || (x >= n - 8 && y < 8) || (x < 8 && y >= n - 8)) return true;              // finders and their borders
    if (x === 6 || y === 6) return true;                                                                  // timing
    if ((y === 8 && (x <= 8 || x >= n - 8)) || (x === 8 && (y <= 8 || y >= n - 8))) return true;         // format information and the dark module
    if (v >= 7 && ((x >= n - 11 && x < n - 8 && y < 6) || (y >= n - 11 && y < n - 8 && x < 6))) return true;   // version information
    const a = ALIGN[v];
    for (const cy of a) for (const cx of a) {
      if ((cx === 6 && cy === 6) || (cx === 6 && cy === a.at(-1)) || (cy === 6 && cx === a.at(-1))) continue;
      if (Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2) return true;
    }
    return false;
  };
  // both copies of the format information must agree and must be a valid code word
  const copy1 = [], copy2 = [];
  for (let i = 0; i <= 5; i++) copy1[i] = m[i][8];
  copy1[6] = m[7][8]; copy1[7] = m[8][8]; copy1[8] = m[8][7];
  for (let i = 9; i < 15; i++) copy1[i] = m[8][14 - i];
  for (let i = 0; i < 8; i++) copy2[i] = m[8][n - 1 - i];
  for (let i = 8; i < 15; i++) copy2[i] = m[n - 15 + i][8];
  const num = (b) => b.reduce((a, d, i) => a | ((d ? 1 : 0) << i), 0);
  assert.equal(num(copy1), num(copy2), 'the two copies of the format information differ');
  let found = null;
  for (let d = 0; d < 32; d++) if (bchFormat(d) === num(copy1)) found = d;
  assert.notEqual(found, null, 'the format information is not a valid code word');
  const ecl = ECL_OF[found >> 3], mask = found & 7;
  if (v >= 7) {                                                                                           // the version must be written twice and correctly
    const vb = versionBits(v);
    for (let i = 0; i < 18; i++) { assert.equal(m[Math.floor(i / 3)][n - 11 + (i % 3)], ((vb >>> i) & 1) === 1); assert.equal(m[n - 11 + (i % 3)][Math.floor(i / 3)], ((vb >>> i) & 1) === 1); }
  }
  assert.equal(m[n - 8][8], true, 'the always-dark module');
  const maskFn = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0, (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0][mask];
  // read the strips of two columns, from the right, going up then down
  const bits = []; let up = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col = 5;
    for (let k = 0; k < n; k++) {
      const y = up ? n - 1 - k : k;
      for (const x of [col, col - 1]) if (!isFn(x, y)) bits.push(m[y][x] !== maskFn(x, y));
    }
    up = !up;
  }
  const [ec, groups] = TABLES[ecl][v], nWords = groups.reduce((a, [c, d]) => a + c * (d + ec), 0);
  assert.ok(bits.length >= nWords * 8 && bits.length < nWords * 8 + 8, `data modules: ${bits.length} vs ${nWords * 8}`);
  const words = []; for (let i = 0; i < nWords; i++) words.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => (a << 1) | (b ? 1 : 0), 0));
  // undo the interleaving
  const lens = groups.flatMap(([c, d]) => Array(c).fill(d)), blocks = lens.map(() => ({ d: [], e: [] }));
  let p = 0;
  for (let i = 0; i < Math.max(...lens); i++) lens.forEach((l, b) => { if (i < l) blocks[b].d.push(words[p++]); });
  for (let i = 0; i < ec; i++) blocks.forEach((b) => b.e.push(words[p++]));
  // every block must be a valid code word: its value is zero at each root of the generator
  for (const b of blocks) {
    const poly = [...b.d, ...b.e];
    for (let r = 0; r < ec; r++) { let acc = 0; for (const c of poly) acc = mul(acc, POW[r]) ^ c; assert.equal(acc, 0, 'error-correction check failed'); }
  }
  const data = blocks.flatMap((b) => b.d), bs = data.flatMap((w) => [...Array(8)].map((_, i) => (w >> (7 - i)) & 1));
  const take = (n0) => { const v0 = bs.splice(0, n0).reduce((a, b) => (a << 1) | b, 0); return v0; };
  assert.equal(take(4), 0b0100, 'byte mode');
  const count = take(v < 10 ? 8 : 16), out = []; for (let i = 0; i < count; i++) out.push(take(8));
  return { text: new TextDecoder().decode(new Uint8Array(out)), ecl, mask, version: v };
}

// ---------------------------------------------------------------- the codes themselves
const SAMPLES = ['A', 'https://example.com', 'https://mail.chamsaccess.com/f/3?src=instagram', 'https://mail.yourdomain.com/f/w2-14?src=flyer-lekki-2026&utm_medium=print', 'Ünïcødé ✓ 日本語 😀',
  'https://example.com/' + 'a'.repeat(120), 'https://example.com/' + 'b'.repeat(190)];

test('every code reads back to exactly the text it was made from, at every error-correction level', () => {
  for (const text of SAMPLES) for (const ecl of ['L', 'M', 'Q', 'H']) {
    const bytes = new TextEncoder().encode(text).length;
    if (bytes > capacity(ecl, MAX_VERSION)) continue;
    const m = qrMatrix(text, ecl), got = read(m);
    assert.equal(got.text, text, `${ecl}: ${text.slice(0, 40)}`); assert.equal(got.ecl, ecl);
  }
});

test('every one of the eight mask patterns gives a valid code', () => {
  for (let mask = 0; mask < 8; mask++) { const m = qrMatrix('https://example.com/f/3?src=flyer', 'M', { mask }); const got = read(m); assert.equal(got.text, 'https://example.com/f/3?src=flyer'); assert.equal(got.mask, mask); }
});

test('larger versions (with version information and more alignment patterns) read back correctly', () => {
  for (let v = 1; v <= 10; v++) { const m = qrMatrix('https://example.com/f/3', 'Q', { minVersion: v }); const got = read(m); assert.equal(got.version, Math.max(v, 3)); assert.equal(got.text, 'https://example.com/f/3'); }   // 23 characters need version 3 at this level; asking for more only makes it bigger
  assert.equal(read(qrMatrix('x'.repeat(213), 'M')).version, 10);                                          // the very largest this makes
});

test('a code is square, has the fixed patterns, and a longer address makes a bigger code', () => {
  const s = qrMatrix('hi', 'L'), b = qrMatrix('https://example.com/' + 'a'.repeat(100), 'L');
  assert.equal(s.length, 21); assert.ok(b.length > s.length);
  assert.ok(s.every((row) => row.length === s.length));
  for (const [x, y] of [[0, 0], [6, 0], [0, 6], [6, 6], [2, 2], [14, 0], [20, 6], [0, 14]]) assert.equal(s[y][x], true, `finder at ${x},${y}`);
  for (const [x, y] of [[1, 1], [5, 5], [7, 7], [13, 1]]) assert.equal(s[y][x], false, `light at ${x},${y}`);
});

test('text that is too long fails with a plain message instead of a broken code', () => {
  assert.throws(() => qrMatrix('x'.repeat(300), 'M'), /too long for a QR code/);
  assert.throws(() => qrMatrix('x', 'Z'), /error-correction/);
});

test('the SVG has a quiet zone, one path, safe colours and an escaped label', () => {
  const m = qrMatrix('https://example.com', 'M'), svg = qrSvg('https://example.com', { label: 'Scan <me> & join', fg: 'red;}</style><script>', bg: '#fff' });
  assert.match(svg, new RegExp(`viewBox="0 0 ${m.length + 8} ${m.length + 8}"`));
  assert.equal((svg.match(/<path /g) || []).length, 1);
  assert.ok(!svg.includes('<script>') && svg.includes('fill="#000000"'));                                   // a bad colour falls back to black
  assert.ok(svg.includes('<title>Scan &lt;me&gt; &amp; join</title>'));
  const dark = m.flat().filter(Boolean).length;
  assert.equal((svg.match(/M\d+ \d+h1v1h-1z/g) || []).length, dark);                                       // one square per dark module, no more, no fewer
});
