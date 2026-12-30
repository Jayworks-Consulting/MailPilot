// Plain checks on marketing copy and test results, used by the server and the browser alike. No DOM, no network.

/** A note left to fill in, as the ready-made sequences write them: "[your offer]", "[add a link]". A link's text "[Add to calendar](url)" is not one. */
const PLACEHOLDER = /\[(?:add|your|insert|write|choose|put)\b[^\]\n]{0,120}\](?!\()/i;
export const unfilled = (...texts) => { for (const t of texts) { const m = PLACEHOLDER.exec(String(t ?? '')); if (m) return m[0]; } return ''; };

const STOCK = [['I hope this email finds you well', /i hope this (e-?mail|message) finds you well/i], ['Just checking in', /\bjust checking in\b/i], ['Say goodbye to', /\bsay goodbye to\b/i],
  ['Unlock the power of', /\bunlock the (full )?(power|potential) of\b/i], ['to the next level', /\bto the next level\b/i], ['Feel free to reach out', /\bfeel free to (reach out|contact)\b/i]];
/** Stock phrases readers skim past. */
export const stockPhrases = (text) => STOCK.filter(([, re]) => re.test(String(text || ''))).map(([label]) => label);

/** Advice for a marketing text: who it is from, what to do, one thing at a time. */
export function textTips(body, names = []) {
  const t = String(body || '').trim(), tips = [];
  if (!t) return tips;
  const known = names.map((n) => String(n || '').trim().toLowerCase()).filter((n) => n.length > 1);
  if (known.length && !known.some((n) => t.toLowerCase().includes(n))) tips.push('Start with your business name, so people know who is texting.');
  const links = t.match(/\b(https?:\/\/|www\.)\S+/gi) || [];
  if (!links.length && !/\b(reply|call|visit|book|order|shop|claim|rsvp|text|show|come|pay|get|use|join|confirm|register)\b/i.test(t)) tips.push('Say what to do next, for example “Reply YES” or “Book here:” before a link.');
  if (links.length > 1) tips.push('Use one link. A text works best with a single thing to do.');
  return tips;
}

/**
 * Is the gap between two subject lines' open counts bigger than chance? A standard two-proportion test at 95%.
 * { clear, text }. With few emails a large-looking gap happens by chance all the time.
 */
export function abVerdict(aOpens, aSent, bOpens, bSent) {
  if (!aSent || !bSent) return { clear: false, text: 'Not enough emails sent to compare yet.' };
  const pa = aOpens / aSent, pb = bOpens / bSent, pool = (aOpens + bOpens) / (aSent + bSent);
  const se = Math.sqrt(pool * (1 - pool) * (1 / aSent + 1 / bSent));
  const clear = Math.min(aSent, bSent) >= 30 && se > 0 && Math.abs(pa - pb) / se >= 1.96;
  if (clear) return { clear, text: `Subject ${pb > pa ? 'B' : 'A'} did better by more than chance would explain. Open counts include automatic opens by some mail apps.` };
  return { clear, text: `Too close to call: with ${Math.min(aSent, bSent)} emails per subject, a gap like this often happens by chance. Do not read much into the winner.` };
}

/** Roughly the smallest open-rate gap (in points) a test of this size can tell from chance, assuming about 25% open. */
export const abDetectable = (perVersion) => (perVersion > 0 ? Math.round(Math.sqrt(15.7 * 0.25 * 0.75 / perVersion) * 100) : null);
