// Domain authentication checks (SPF / DKIM / DMARC / MX) and email-address verification.
import dns from 'node:dns/promises';

// Use the system resolver; if it is unusable (e.g. a broken local stub), fall back to public DNS.
const sys = new dns.Resolver({ timeout: 4000, tries: 1 });
const pub = new dns.Resolver({ timeout: 4000, tries: 2 });
pub.setServers(['1.1.1.1', '8.8.8.8']);
let usePublic = false;
const BROKEN = ['ECONNREFUSED', 'ETIMEOUT', 'ESERVFAIL', 'EREFUSED', 'ECONNRESET'];
export async function R(method, name) {
  if (!usePublic) {
    try { return await sys[method](name); }
    catch (e) { if (!BROKEN.includes(e.code)) throw e; usePublic = true; }
  }
  return pub[method](name);
}
const txt = async (name) => {
  try { return (await R('resolveTxt', name)).map((c) => c.join('')); }
  catch (e) { if (['ENODATA', 'ENOTFOUND', 'NXDOMAIN'].includes(e.code)) return []; throw e; }
};
const safe = async (fn, fb) => { try { return await fn(); } catch { return fb; } };

// ---------- domain check ----------
const DKIM_SELECTORS = ['default', 'google', 'selector1', 'selector2', 'k1', 'k2', 's1', 's2', 'mail', 'smtp', 'dkim', 'mandrill', 'mxvault', 'zoho', 'zmail', 'brevo', 'brevo1', 'brevo2', 'sendgrid', 'em', 'pm', 'amazonses'];

async function spfLookups(record, depth = 0, seen = new Set()) {
  let n = 0;
  for (const term of record.split(/\s+/).slice(1)) {
    const t = term.replace(/^[+\-~?]/, '');
    if (/^(a|mx|ptr)(:|\/|$)/i.test(t) || /^exists:/i.test(t)) n++;
    else if (/^(include:|redirect=)/i.test(t)) {
      n++;
      const dom = t.split(/[:=]/)[1];
      if (depth < 6 && !seen.has(dom)) {
        seen.add(dom);
        const sub = (await safe(() => txt(dom), [])).find((r) => /^v=spf1/i.test(r));
        if (sub) n += await spfLookups(sub, depth + 1, seen);
      }
    }
  }
  return n;
}

export async function checkDomain(domain, selector) {
  domain = String(domain || '').trim().toLowerCase().replace(/^.*@/, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw Object.assign(new Error('Enter a domain like yourcompany.com'), { status: 400 });
  const items = [];
  const mx = (await safe(() => R('resolveMx', domain), [])).filter((m) => m.exchange && m.exchange !== '.');
  const mxHost = mx.map((m) => m.exchange.toLowerCase()).join(' ');
  const provider = /google|gmail/.test(mxHost) ? 'google' : /outlook|protection\.outlook/.test(mxHost) ? 'outlook' : /zoho/.test(mxHost) ? 'zoho' : null;
  const include = { google: 'include:_spf.google.com', outlook: 'include:spf.protection.outlook.com', zoho: 'include:zoho.com' }[provider] || 'include:YOUR-SENDING-SERVICE';

  // MX
  items.push(mx.length
    ? { id: 'mx', title: 'Mail server (MX)', status: 'ok', detail: `Found: ${mx.slice(0, 3).map((m) => m.exchange).join(', ')}.` }
    : { id: 'mx', title: 'Mail server (MX)', status: 'warn', detail: 'No MX record. Replies to your emails would have nowhere to go, and some providers treat that as suspicious.', fix: 'Add MX records from your email host.' });

  // SPF
  let spf;
  try {
    const recs = (await txt(domain)).filter((r) => /^v=spf1/i.test(r));
    if (!recs.length) spf = { status: 'fail', detail: 'No SPF record. Gmail and Yahoo require SPF for bulk senders.', fix: `Add a TXT record on ${domain}:  v=spf1 ${include} ~all` };
    else if (recs.length > 1) spf = { status: 'fail', detail: 'You have more than one SPF record. That makes SPF fail completely.', fix: 'Merge them into a single TXT record that starts with v=spf1.' };
    else {
      const r = recs[0], lookups = await spfLookups(r);
      if (/\+all\b/.test(r)) spf = { status: 'fail', detail: 'Your SPF ends in +all, which allows anyone to send as you.', fix: 'Change the end to ~all (or -all).' };
      else if (!/[~\-]all\b/.test(r) && !/redirect=/i.test(r)) spf = { status: 'warn', detail: `SPF has no "all" rule at the end: ${r}`, fix: 'End the record with ~all or -all.' };
      else if (lookups > 10) spf = { status: 'fail', detail: `SPF needs about ${lookups} DNS lookups; the limit is 10, so it will break.`, fix: 'Remove unused include: entries.' };
      else spf = { status: 'ok', detail: `${r}  (≈${lookups}/10 lookups)` };
    }
  } catch { spf = { status: 'warn', detail: 'Could not look up SPF right now (DNS timeout). Try again.' }; }
  items.push({ id: 'spf', title: 'SPF — who may send for you', ...spf });

  // DKIM
  const sels = selector ? [selector.trim()] : DKIM_SELECTORS;
  const probes = await Promise.all(sels.map(async (s) => {
    const name = `${s}._domainkey.${domain}`;
    const t = (await safe(() => txt(name), [])).find((r) => /v=DKIM1|p=/i.test(r));
    const c = t ? null : (await safe(() => R('resolveCname', name), []))[0];
    return t || c ? { s, t, c } : null;
  }));
  const found = probes.find(Boolean) || null;
  items.push(found
    ? { id: 'dkim', title: 'DKIM — signature proving the email is really yours', status: 'ok', detail: `Found selector “${found.s}”${found.c ? ` (points to ${found.c})` : ''}.` }
    : selector
      ? { id: 'dkim', title: 'DKIM — signature proving the email is really yours', status: 'fail', detail: `No DKIM record at ${selector}._domainkey.${domain}.`, fix: 'Copy the DKIM record from your email provider\'s dashboard and add it exactly as shown, then wait up to an hour.' }
      : { id: 'dkim', title: 'DKIM — signature proving the email is really yours', status: 'warn', detail: 'No DKIM record found under the common selector names. Yours may use a custom one.', fix: 'Find the “selector” in your email provider\'s DKIM settings, type it into the DKIM selector box and check again. If you have no DKIM at all, enable it in your provider — required for bulk sending.' });

  // DMARC
  try {
    const d = (await txt(`_dmarc.${domain}`)).find((r) => /^v=DMARC1/i.test(r));
    if (!d) items.push({ id: 'dmarc', title: 'DMARC — your policy for failed checks', status: 'fail', detail: 'No DMARC record. Required by Gmail/Yahoo for bulk senders.', fix: `Add a TXT record on _dmarc.${domain}:  v=DMARC1; p=none; rua=mailto:you@${domain}` });
    else {
      const p = (d.match(/;\s*p=(\w+)/i) || d.match(/^v=DMARC1;\s*p=(\w+)/i) || [])[1]?.toLowerCase();
      items.push(p === 'none'
        ? { id: 'dmarc', title: 'DMARC — your policy for failed checks', status: 'ok', detail: `${d}  — monitoring only, which is a fine start. Move to p=quarantine once reports look clean.` }
        : { id: 'dmarc', title: 'DMARC — your policy for failed checks', status: 'ok', detail: d });
      if (!/rua=/i.test(d)) items[items.length - 1].detail += '  Tip: add rua=mailto:… to receive reports.';
    }
  } catch { items.push({ id: 'dmarc', title: 'DMARC', status: 'warn', detail: 'Could not look up DMARC right now. Try again.' }); }

  const bad = items.filter((i) => i.status === 'fail').length, warn = items.filter((i) => i.status === 'warn').length;
  return { domain, provider, items, summary: bad ? 'fail' : warn ? 'warn' : 'ok' };
}

// ---------- email verification ----------
const DISPOSABLE = new Set(('mailinator.com guerrillamail.com guerrillamail.net 10minutemail.com tempmail.com temp-mail.org throwawaymail.com yopmail.com trashmail.com getnada.com sharklasers.com maildrop.cc dispostable.com fakeinbox.com mintemail.com mohmal.com emailondeck.com tempinbox.com spamgourmet.com mailnesia.com burnermail.io tempr.email discard.email moakt.com inboxkitten.com fakemail.net mytemp.email tmpmail.org anonbox.net 33mail.com jetable.org spambox.us').split(' '));
/** Is this a throw-away email service? */
export const isDisposable = (domain) => DISPOSABLE.has(String(domain || '').toLowerCase());
const ROLE = new Set('info admin administrator support sales contact hello office postmaster abuse noreply no-reply donotreply webmaster billing help team marketing enquiries enquiry security hostmaster root mailer-daemon feedback jobs careers press'.split(' '));
const POPULAR = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'live.com', 'msn.com', 'protonmail.com', 'yahoo.co.uk', 'me.com', 'mail.com', 'gmx.com'];
const KNOWN_TYPOS = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com', 'hotmail.con': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com', 'iclod.com': 'icloud.com' };

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

const mxCache = new Map(); // domain -> 'ok' | 'none' | 'unknown'
async function domainDeliverable(domain) {
  if (mxCache.has(domain)) return mxCache.get(domain);
  let r;
  try {
    const mx = await R('resolveMx', domain);
    r = mx.length === 1 && (mx[0].exchange === '' || mx[0].exchange === '.') ? 'none' : mx.length ? 'ok' : 'none';
  } catch (e) {
    if (['ENODATA', 'ENOTFOUND', 'NXDOMAIN'].includes(e.code)) {
      // no MX: mail can still go to the A record, but only if the domain exists
      try { const a = await R('resolve4', domain); r = a.length ? 'ok' : 'none'; } catch (e2) { r = ['ENODATA', 'ENOTFOUND', 'NXDOMAIN'].includes(e2.code) ? 'none' : 'unknown'; }
    } else r = 'unknown';
  }
  mxCache.set(domain, r);
  return r;
}

export async function verifyEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  const reasons = []; let status = 'ok', suggestion = '';
  const m = e.match(/^([^\s@]+)@([^\s@]+\.[a-z]{2,})$/);
  if (!m) return { status: 'invalid', reasons: ['Not a valid email format'], suggestion };
  const [, local, domain] = m;
  if (/\.\./.test(e) || local.startsWith('.') || local.endsWith('.')) return { status: 'invalid', reasons: ['Malformed address (dots)'], suggestion };
  if (KNOWN_TYPOS[domain]) { status = 'invalid'; suggestion = `${local}@${KNOWN_TYPOS[domain]}`; reasons.push(`Looks like a typo of ${KNOWN_TYPOS[domain]}`); }
  else {
    const near = !POPULAR.includes(domain) && POPULAR.find((p) => lev(p, domain) === 1 && domain.length > 6);
    if (near) { status = 'risky'; suggestion = `${local}@${near}`; reasons.push(`Possible typo of ${near}`); }
  }
  if (DISPOSABLE.has(domain)) { status = 'invalid'; reasons.push('Disposable / throwaway email service'); }
  if (ROLE.has(local.replace(/[._]/g, '-')) || ROLE.has(local)) { if (status === 'ok') status = 'risky'; reasons.push('Role address (shared inbox, higher complaint risk)'); }
  const dom = await domainDeliverable(domain);
  if (dom === 'none') { status = 'invalid'; reasons.push('Domain cannot receive email (no mail server)'); }
  else if (dom === 'unknown') reasons.push('Could not check the domain (DNS timeout)');
  return { status, reasons, suggestion };
}

export async function verifyMany(rows, onProgress, concurrency = 12) {
  let i = 0, done = 0;
  const out = new Array(rows.length);
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, async () => {
    while (i < rows.length) {
      const k = i++;
      out[k] = await verifyEmail(rows[k].email).catch(() => ({ status: 'ok', reasons: ['Check failed'] }));
      onProgress?.(++done, rows.length);
    }
  }));
  return out;
}
