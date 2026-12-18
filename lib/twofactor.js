// Two-step sign-in with an authenticator app (TOTP, RFC 6238), written with Node's own crypto: nothing to install.
// Works with Google Authenticator, Microsoft Authenticator, Authy, 1Password and any other authenticator app.
//
// What is stored (setting `two_factor`, one per MailPilot): the secret (sealed like every other secret), the
// SHA-256 of each unused recovery code, and the last time-step that was accepted so one code cannot be used twice.
import crypto from 'node:crypto';
import { getSetting, setSetting } from './db.js';
import { seal, unseal } from './secrets.js';

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const base32 = (buf) => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += A[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
export const unbase32 = (s) => { let bits = ''; for (const c of String(s).toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += A.indexOf(c).toString(2).padStart(5, '0'); const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2)); return Buffer.from(out); };

export const newSecret = () => base32(crypto.randomBytes(20));
export const STEP = 30;

/** The 6-digit code for one 30-second step. */
export function codeAt(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15, n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The time-step a typed code belongs to (this one or one either side, for clocks a little out), or null. A step at or before `last` is refused: a code works once. */
export function checkCode(secret, input, last = 0, at = Date.now()) {
  const typed = String(input || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(typed)) return null;
  const now = Math.floor(at / 1000 / STEP);
  for (const c of [now, now - 1, now + 1]) if (c > last && same(codeAt(secret, c), typed)) return c;
  return null;
}

export const otpauthUri = (secret, account, issuer = 'MailPilot') => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

const norm = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hashCode = (c) => crypto.createHash('sha256').update(norm(c)).digest('hex');
export function newRecoveryCodes(n = 8) {
  const plain = Array.from({ length: n }, () => { const h = crypto.randomBytes(5).toString('hex'); return h.slice(0, 5) + '-' + h.slice(5); });
  return { plain, hashes: plain.map(hashCode) };
}

// ---- stored state
const read = () => { try { return JSON.parse(getSetting('two_factor', '{}')) || {}; } catch { return {}; } };
const write = (s) => setSetting('two_factor', JSON.stringify(s));
export const disabledByEnv = () => !!process.env.MAILPILOT_DISABLE_2FA;       // the way back in when the phone is lost and so are the recovery codes

export function status() {
  const s = read();
  return { on: !!(s.secret && s.enabled) && !disabledByEnv(), recovery_left: (s.recovery || []).length, env_off: disabledByEnv() && !!(s.secret && s.enabled) };
}
export function startSetup() { const secret = newSecret(); const s = read(); write({ ...s, pending: seal(secret) }); return secret; }
export function pendingSecret() { const s = read(); return s.pending ? unseal(s.pending) : ''; }

/** Turn it on once the person has proved their app shows the right codes. Returns the recovery codes (shown once), or null. */
export function enable(code) {
  const s = read(), secret = s.pending ? unseal(s.pending) : '';
  const step = secret && checkCode(secret, code, 0);
  if (!step) return null;
  const rec = newRecoveryCodes();
  write({ secret: seal(secret), enabled: true, last: step, recovery: rec.hashes });
  return rec.plain;
}
/** A sign-in code or a recovery code. Marks it used. Returns 'app', 'recovery' or null. */
export function verify(input) {
  const s = read();
  if (!s.secret || !s.enabled) return null;
  const step = checkCode(unseal(s.secret), input, s.last || 0);
  if (step) { write({ ...s, last: step }); return 'app'; }
  const h = hashCode(input), left = (s.recovery || []);
  if (norm(input).length >= 8 && left.includes(h)) { write({ ...s, recovery: left.filter((x) => x !== h) }); return 'recovery'; }
  return null;
}
export function regenerate() { const s = read(), rec = newRecoveryCodes(); write({ ...s, recovery: rec.hashes }); return rec.plain; }
export function disable() { write({}); }
