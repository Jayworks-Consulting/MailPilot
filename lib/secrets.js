// Encryption of stored secrets (sending-account passwords, API tokens, webhook secrets, Google client secret).
//
// Values are sealed with AES-256-GCM and saved as  enc1:<base64(iv + tag + ciphertext)>.
// The key is NOT kept in the database, so a copied database file or a downloaded backup does not expose the secrets:
//   1. MAILPILOT_SECRET_KEY (any long random text) if it is set, e.g. on a hosting platform, otherwise
//   2. a random key file  <data folder>/secret.key  that is created on first start.
// If the key cannot be created (read-only disk), MailPilot keeps working and stores secrets as before.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PREFIX = 'enc1:';
let dir = null, key, source = 'none';

export const setKeyDir = (d) => { dir = d; };
export const isSealed = (v) => typeof v === 'string' && v.startsWith(PREFIX);

function getKey() {
  if (key !== undefined) return key;
  key = null;
  const env = process.env.MAILPILOT_SECRET_KEY;
  if (env && env.length >= 16) {
    const raw = /^[A-Za-z0-9+/]{43}=$/.test(env.trim()) ? Buffer.from(env.trim(), 'base64') : null; // a key downloaded from another MailPilot
    key = raw && raw.length === 32 ? raw : crypto.scryptSync(env, 'mailpilot-secret-key-v1', 32); source = 'env'; return key;
  }
  if (env) console.error('[secrets] MAILPILOT_SECRET_KEY is shorter than 16 characters, so it was ignored.');
  if (!dir) return key;
  const file = path.join(dir, 'secret.key');
  try {
    if (fs.existsSync(file)) {
      const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64');
      if (k.length === 32) { key = k; source = 'file'; return key; }
      console.error('[secrets] secret.key is damaged. Stored passwords cannot be unlocked until it is restored.');
      return key;
    }
    const k = crypto.randomBytes(32);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, k.toString('base64') + '\n', { mode: 0o600, flag: 'wx' });
    key = k; source = 'file';
  } catch (e) { console.error('[secrets] could not create an encryption key (' + e.message + '). Secrets stay unencrypted.'); }
  return key;
}

/** Encrypt text. Already-sealed values and empty values are returned as they are. */
export function seal(text) {
  if (text === null || text === undefined || text === '' || isSealed(text)) return text;
  const k = getKey();
  if (!k) return text;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}

/** Decrypt. Plain (older) values come back unchanged; a value this key cannot open returns null. */
export function unseal(v) {
  if (!isSealed(v)) return v;
  const k = getKey();
  if (!k) return null;
  try {
    const b = Buffer.from(v.slice(PREFIX.length), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}

export const keyInfo = () => { getKey(); return { on: !!key, source, file: source === 'file' ? path.join(dir, 'secret.key') : '' }; };
/** The key as text, for moving to another server (only when it is stored in the key file). */
export const exportKey = () => { getKey(); return source === 'file' ? fs.readFileSync(path.join(dir, 'secret.key'), 'utf8').trim() : null; };
