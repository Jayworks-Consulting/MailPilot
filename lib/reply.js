// Who do replies go to? Each email can: send replies to the sender (default), to another address, or be a "no-reply" email.
//   reply_mode: ''       replies go to the sending account (or its saved Reply-To)
//               'custom' replies go to reply_to (for example the client's support inbox)
//               'none'   no-reply: Reply-To is a no-reply address, the email is marked as automated, and the footer says replies are not monitored
const clean = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
export const isEmailAddr = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(String(s || ''));
const bad = (m) => Object.assign(new Error(m), { status: 400 });

/** Throws a friendly error when the reply settings are not usable. */
export function checkReply(item = {}) {
  const mode = item.reply_mode || '';
  if (!['', 'custom', 'none'].includes(mode)) throw bad('Choose where replies should go.');
  const addr = clean(item.reply_to);
  if (mode === 'custom' && !isEmailAddr(addr)) throw bad('Type the email address replies should go to.');
  if (mode === 'none' && addr && !isEmailAddr(addr)) throw bad('The no-reply address does not look like an email address.');
}

/** What to put on the outgoing email for these settings. */
export function replyOf(item = {}, acc = null) {
  const mode = item.reply_mode || '', addr = clean(item.reply_to);
  if (mode === 'none') {
    const domain = String(acc?.from_email || '').split('@')[1] || 'example.com';
    return { replyTo: isEmailAddr(addr) ? addr : `noreply@${domain}`, headers: { 'Auto-Submitted': 'auto-generated' }, noReply: true };
  }
  if (mode === 'custom' && isEmailAddr(addr)) return { replyTo: addr, headers: {}, noReply: false };
  return { replyTo: null, headers: {}, noReply: false };
}

/** The same fields, cleaned, for saving. */
export const cleanReply = (item = {}) => { checkReply(item); return { reply_mode: item.reply_mode || '', reply_to: clean(item.reply_to).slice(0, 200) }; };
