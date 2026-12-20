// Who an email is from, and any extra headers it carries.
//   • A sending account has its usual From address and, optionally, more of them (one per line). A campaign picks one.
//     Only listed addresses can be used, because the provider has to have verified them.
//   • A campaign may add its own headers, such as "X-Campaign-Group: spring". Headers that MailPilot or the provider
//     must control (who it is from and to, unsubscribe, signatures, the message structure) are refused.

const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/;
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const lines = (text) => String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export const MAX_ADDRESSES = 20, MAX_HEADERS = 10;

/** "Jane at Acme <jane@acme.com>" or just the address, one per line. */
export function parseAddresses(text) {
  const out = [], seen = new Set();
  for (const line of lines(text)) {
    const m = line.match(/^(.*?)<([^<>]*)>$/);
    const email = (m ? m[2] : line).trim().toLowerCase(), name = m ? m[1].trim().replace(/^"(.*)"$/, '$1').trim() : '';
    if (!EMAIL.test(email)) throw bad(`“${line.slice(0, 80)}” is not an address. Write one per line, like Jane at Acme <jane@acme.com>.`);
    if (/[<>"\r\n]/.test(name) || name.length > 100) throw bad(`The name in “${line.slice(0, 80)}” cannot be used.`);
    if (seen.has(email)) continue;
    seen.add(email); out.push({ name, email });
  }
  if (out.length > MAX_ADDRESSES) throw bad(`Keep it to ${MAX_ADDRESSES} extra From addresses.`);
  return out;
}

/** The account as it should look for this email: the chosen From address if it is on the account's list, otherwise the usual one. */
export function senderFor(acc, fromAddr) {
  const want = String(fromAddr || '').trim().toLowerCase();
  if (!want || want === String(acc.from_email || '').toLowerCase()) return acc;
  let found;
  try { found = parseAddresses(acc.from_extra).find((a) => a.email === want); } catch { return acc; }
  return found ? { ...acc, from_email: found.email, from_name: found.name || acc.from_name } : acc;
}

/** Stops a campaign from being saved or started with a From address the account does not have. */
export function checkFrom(acc, fromAddr) {
  const want = String(fromAddr || '').trim().toLowerCase();
  if (!want) return;
  if (!acc || senderFor(acc, want).from_email.toLowerCase() !== want) throw bad(`${want} is not one of this sending account’s From addresses. Choose the From address again.`);
}

const RESERVED = /^(from|to|cc|bcc|subject|date|sender|reply-to|return-path|received|message-id|mime-version|content-.*|list-unsubscribe(-post)?|dkim-signature|arc-.*|authentication-results|x-mailpilot.*)$/i;

/** "Name: value" lines → { name: value }. Throws a plain message for anything unsafe. */
export function parseHeaders(text) {
  const out = {}, seen = new Set();
  for (const line of lines(text)) {
    const m = line.match(/^([A-Za-z][A-Za-z0-9-]{0,63})\s*:\s*(.+)$/);
    if (!m) throw bad(`“${line.slice(0, 80)}” is not a header. Write one per line, like X-Campaign-Group: spring`);
    const [, name, value] = m;
    if (RESERVED.test(name)) throw bad(`MailPilot sets the “${name}” header itself, so it cannot be added here.`);
    if (!/^[\x20-\x7e]{1,500}$/.test(value)) throw bad(`The value of “${name}” may only use plain letters, numbers and symbols (500 at most).`);
    if (seen.has(name.toLowerCase())) throw bad(`“${name}” is listed twice.`);
    seen.add(name.toLowerCase()); out[name] = value;
  }
  if (seen.size > MAX_HEADERS) throw bad(`Keep it to ${MAX_HEADERS} headers.`);
  return out;
}
