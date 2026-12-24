// Heuristic spam-risk scorer (SpamAssassin-style). An ESTIMATE of how filters may see the email — not a guarantee.
import { htmlToText } from './render.js';

const STRONG = ['viagra', 'cialis', 'lottery', 'you have won', 'winner', '100% free', 'no obligation', 'cash bonus', 'earn $', 'work from home', 'make money fast', 'weight loss', 'miracle', 'casino', 'no credit check', 'increase your sales', 'double your'];
const MEDIUM = ['act now', 'click here', 'buy now', 'limited time', 'urgent', 'guarantee', 'risk-free', 'risk free', 'free money', 'congratulations', 'dear friend', 'order now', 'once in a lifetime', 'special promotion', 'apply now', 'call now', 'while supplies last', "don't delete", 'this is not spam'];
const SHORTENERS = /^(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|cutt\.ly|rb\.gy|buff\.ly|shorturl\.at|tiny\.cc)$/i;
const FREEMAIL = /@(gmail|yahoo|hotmail|outlook|aol|icloud|live|msn)\.[a-z.]+$/i;

/** The spam-trigger phrases found in some text (a subject line, say). */
export function spamHits(text) {
  const lower = String(text || '').toLowerCase();
  return [...STRONG, ...MEDIUM].filter((p) => lower.includes(p));
}

export function spamScore({ mode, subject = '', html = '', text = '', fromEmail = '', address = '', attachments = 0 }) {
  const rules = [];
  const add = (name, points, why, fix) => rules.push({ name, points, why, fix });
  const body = mode === 'text' ? text : htmlToText(html);
  const lower = (subject + ' ' + body).toLowerCase();

  if (attachments > 0) add('attachment', 1.5, 'Bulk email with attachments is filtered or blocked more often by mail providers.', 'Link to the file instead (for example a download page), or keep the attachment small.');

  // subject
  if (!subject.trim()) add('EMPTY_SUBJECT', 3, 'No subject line.', 'Add a clear subject.');
  const letters = subject.replace(/[^A-Za-z]/g, '');
  if (letters.length > 5 && subject === subject.toUpperCase()) add('SUBJECT_ALL_CAPS', 1.5, 'Subject is ALL CAPS.', 'Use normal sentence case.');
  if ((subject.match(/!/g) || []).length >= 2) add('SUBJECT_EXCLAIM', 1, 'Several exclamation marks in the subject.', 'Use at most one.');
  if (/\$|€|£|\bfree\b/i.test(subject)) add('SUBJECT_MONEY', 0.8, 'Money symbols or “free” in the subject.', 'Be specific instead.');
  if (/^\s*(re|fw|fwd):/i.test(subject)) add('SUBJECT_FAKE_REPLY', 1.5, 'Starts with RE:/FW: — looks deceptive in bulk mail.', 'Remove the RE:/FW: prefix.');
  if (subject.length > 80) add('SUBJECT_LONG', 0.5, 'Very long subject.', 'Keep it under 60 characters.');
  if ((subject.match(/\p{Extended_Pictographic}/gu) || []).length > 3) add('SUBJECT_EMOJI', 0.6, 'Lots of emoji in the subject.', 'Use one or none.');

  // phrases
  let ph = 0; const hit = [];
  for (const p of STRONG) if (lower.includes(p)) { ph += 1; hit.push(p); }
  for (const p of MEDIUM) if (lower.includes(p)) { ph += 0.5; hit.push(p); }
  if (ph) add('SPAM_PHRASES', Math.min(ph, 3.5), `Spam-trigger phrases: ${hit.slice(0, 6).join(', ')}.`, 'Reword these naturally.');
  if ((body.match(/!/g) || []).length > 5) add('BODY_EXCLAIM', 0.7, 'Many exclamation marks in the body.', 'Tone it down.');
  const bl = body.replace(/[^A-Za-z]/g, '');
  if (bl.length > 200 && (bl.match(/[A-Z]/g) || []).length / bl.length > 0.3) add('BODY_CAPS', 1, 'A lot of capital letters in the body.', 'Use normal capitalisation.');
  if (!body.trim()) add('EMPTY_BODY', 3, 'The body is empty.', 'Write your message.');

  if (mode !== 'text') {
    const links = [...html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((m) => ({ href: m[1], label: m[2].replace(/<[^>]+>/g, '').trim() }));
    const web = links.filter((l) => /^https?:\/\//i.test(l.href) && !/unsubscribe/i.test(l.href));
    if (web.length > 15) add('MANY_LINKS', 1, `${web.length} links in one email.`, 'Fewer, clearer links work better.');
    let sh = 0, ip = 0, mismatch = 0, plain = 0;
    for (const l of web) {
      let host = ''; try { host = new URL(l.href).hostname; } catch { continue; }
      if (SHORTENERS.test(host)) sh++;
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) ip++;
      if (l.href.startsWith('http://')) plain++;
      const m = l.label.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)/i);
      if (m) { try { if (!host.replace(/^www\./, '').endsWith(m[1].toLowerCase().replace(/^www\./, ''))) mismatch++; } catch {} }
    }
    if (sh) add('URL_SHORTENER', Math.min(sh * 1.5, 3), 'Link shorteners (bit.ly etc.) are heavily abused by spammers.', 'Use full links on your own domain.');
    if (ip) add('IP_LINK', 2, 'A link points to a raw IP address.', 'Use a proper domain name.');
    if (mismatch) add('LINK_MISMATCH', 2, 'A link’s visible text shows one website but goes to another (looks like phishing).', 'Make the text match the destination.');
    if (plain) add('HTTP_LINKS', Math.min(plain * 0.3, 1), 'Some links use http:// instead of https://.', 'Switch to https://.');

    const imgs = (html.match(/<img\b/gi) || []).length;
    if (imgs && body.replace(/\s+/g, ' ').trim().length < 100) add('IMAGE_ONLY', 2, 'Mostly images with very little text.', 'Add at least a few sentences of real text.');
    const noAlt = (html.match(/<img\b(?![^>]*\balt\s*=)[^>]*>/gi) || []).length;
    if (noAlt) add('IMG_NO_ALT', 0.3, `${noAlt} image(s) without alt text.`, 'Describe each image in alt="…".');
    if (/display\s*:\s*none/i.test(html.replace(/<div[^>]*display:none;max-height:0[^>]*>[\s\S]*?<\/div>/i, ''))) add('HIDDEN_TEXT', 1.5, 'Hidden content (display:none) detected.', 'Remove hidden text.');
    if (/<script\b/i.test(html)) add('HAS_SCRIPT', 2, 'JavaScript in the email.', 'Remove scripts.');
    if (/<iframe\b|<object\b|<embed\b/i.test(html)) add('HAS_EMBED', 2, 'Embedded frames/objects.', 'Remove them.');
    if (/<form\b/i.test(html)) add('HAS_FORM', 1.5, 'A form inside the email.', 'Link to a web form instead.');
    if (Buffer.byteLength(html) > 100000) add('BIG_HTML', 1, 'HTML is over 100 KB (Gmail clips it).', 'Trim the code or images.');
  }
  if (!address) add('NO_ADDRESS', 0.5, 'No postal address set — required by CAN-SPAM and many laws.', 'Add it in Settings → General → Compliance & tracking.');
  if (fromEmail && FREEMAIL.test(fromEmail)) add('FREEMAIL_FROM', 1.5, 'Bulk email from a free address (gmail/yahoo/outlook…) fails DMARC alignment and is often junked.', 'Send from your own domain.');

  const score = Math.round(rules.reduce((a, r) => a + r.points, 0) * 10) / 10;
  return { score, label: score < 2.5 ? 'good' : score < 5 ? 'review' : 'poor', rules };
}
