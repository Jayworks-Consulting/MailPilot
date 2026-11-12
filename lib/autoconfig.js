// Finds a mailbox's SMTP + IMAP/POP3 server settings from just an email address.
// Order: known providers -> Thunderbird/ISP autoconfig (domain, then Mozilla's database) -> MX records -> SRV records -> probing common host names.
import net from 'node:net';
import tls from 'node:tls';
import dns from 'node:dns/promises';
import { R } from './deliverability.js';

const S = (host, port) => ({ host, port, secure: port === 465 });            // SMTP: 465 = SSL, 587 = STARTTLS
const I = (type, host, port) => ({ type, host, port, secure: port === 993 || port === 995 });

const PROVIDERS = [
  { id: 'gmail', name: 'Gmail', domains: ['gmail.com', 'googlemail.com'], mx: /(^|\.)(google|googlemail)\.com\.?$/i, smtp: S('smtp.gmail.com', 465), imap: I('imap', 'imap.gmail.com', 993), pop3: I('pop3', 'pop.gmail.com', 995),
    note: 'Gmail needs an App Password (Google Account → Security → 2-Step Verification → App passwords). Gmail allows about 500 emails a day.' },
  { id: 'outlook', name: 'Outlook / Microsoft 365', domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.co.uk', 'hotmail.co.uk', 'live.co.uk', 'office365.com'], mx: /(^|\.)(outlook\.com|protection\.outlook\.com|hotmail\.com)\.?$/i, smtp: S('smtp.office365.com', 587), imap: I('imap', 'outlook.office365.com', 993), pop3: I('pop3', 'outlook.office365.com', 995),
    note: 'Microsoft may require an App Password, and Microsoft 365 admins must have “SMTP AUTH” enabled for the mailbox.' },
  { id: 'yahoo', name: 'Yahoo Mail', domains: ['yahoo.com', 'yahoo.co.uk', 'yahoo.ca', 'yahoo.com.au', 'yahoo.fr', 'yahoo.de', 'yahoo.it', 'yahoo.es', 'yahoo.in', 'ymail.com', 'rocketmail.com'], mx: /yahoodns\.net\.?$/i, smtp: S('smtp.mail.yahoo.com', 465), imap: I('imap', 'imap.mail.yahoo.com', 993), pop3: I('pop3', 'pop.mail.yahoo.com', 995),
    note: 'Yahoo needs an App Password (Account Security → Generate app password).' },
  { id: 'icloud', name: 'iCloud Mail', domains: ['icloud.com', 'me.com', 'mac.com'], mx: /icloud\.com\.?$/i, smtp: S('smtp.mail.me.com', 587), imap: I('imap', 'imap.mail.me.com', 993), pop3: null,
    note: 'iCloud needs an app-specific password (appleid.apple.com → Sign-In and Security). iCloud does not offer POP3.' },
  { id: 'zoho', name: 'Zoho Mail', domains: ['zoho.com', 'zohomail.com'], mx: /zoho\.(com|eu|in|com\.au|jp)\.?$/i, smtp: S('smtp.zoho.com', 465), imap: I('imap', 'imap.zoho.com', 993), pop3: I('pop3', 'pop.zoho.com', 995),
    note: 'Use an application-specific password. If your Zoho account is in the EU or India, replace “.com” in the server names with “.eu” or “.in”.' },
  { id: 'aol', name: 'AOL Mail', domains: ['aol.com'], mx: /aol\.com\.?$/i, smtp: S('smtp.aol.com', 465), imap: I('imap', 'imap.aol.com', 993), pop3: I('pop3', 'pop.aol.com', 995), note: 'AOL needs an App Password.' },
  { id: 'fastmail', name: 'Fastmail', domains: ['fastmail.com', 'fastmail.fm'], mx: /messagingengine\.com\.?$/i, smtp: S('smtp.fastmail.com', 465), imap: I('imap', 'imap.fastmail.com', 993), pop3: I('pop3', 'pop.fastmail.com', 995), note: 'Use an App Password (Settings → Privacy & Security).' },
  { id: 'gmx', name: 'GMX', domains: ['gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch'], mx: /gmx\.(net|com)\.?$/i, smtp: S('mail.gmx.com', 587), imap: I('imap', 'imap.gmx.com', 993), pop3: I('pop3', 'pop.gmx.com', 995), note: 'Enable POP3/IMAP access in GMX settings first.' },
  { id: 'mailcom', name: 'Mail.com', domains: ['mail.com', 'email.com', 'usa.com'], mx: /mail\.com\.?$/i, smtp: S('smtp.mail.com', 587), imap: I('imap', 'imap.mail.com', 993), pop3: I('pop3', 'pop.mail.com', 995), note: '' },
  { id: 'yandex', name: 'Yandex Mail', domains: ['yandex.com', 'yandex.ru', 'ya.ru'], mx: /yandex\.(net|ru|com)\.?$/i, smtp: S('smtp.yandex.com', 465), imap: I('imap', 'imap.yandex.com', 993), pop3: I('pop3', 'pop.yandex.com', 995), note: 'Create an app password and enable IMAP/POP in Yandex Mail settings.' },
  { id: 'proton', name: 'Proton Mail', domains: ['proton.me', 'protonmail.com', 'pm.me'], mx: /protonmail\.ch\.?$/i, smtp: { host: '127.0.0.1', port: 1025, secure: false }, imap: { type: 'imap', host: '127.0.0.1', port: 1143, secure: false }, pop3: null,
    note: 'Proton Mail only works through the free “Proton Mail Bridge” app running on this computer. Install and sign in to Bridge, then use the username and password Bridge shows you.' },
  { id: 'godaddy', name: 'GoDaddy Workspace Email', domains: [], mx: /secureserver\.net\.?$/i, smtp: S('smtpout.secureserver.net', 465), imap: I('imap', 'imap.secureserver.net', 993), pop3: I('pop3', 'pop.secureserver.net', 995), note: '' },
  { id: 'namecheap', name: 'Namecheap Private Email', domains: [], mx: /(privateemail\.com|registrar-servers\.com)\.?$/i, smtp: S('mail.privateemail.com', 465), imap: I('imap', 'mail.privateemail.com', 993), pop3: I('pop3', 'mail.privateemail.com', 995), note: '' },
  { id: 'hostinger', name: 'Hostinger Email', domains: [], mx: /hostinger\.com\.?$/i, smtp: S('smtp.hostinger.com', 465), imap: I('imap', 'imap.hostinger.com', 993), pop3: I('pop3', 'pop.hostinger.com', 995), note: '' },
  { id: 'titan', name: 'Titan Email', domains: [], mx: /titan\.email\.?$/i, smtp: S('smtp.titan.email', 465), imap: I('imap', 'imap.titan.email', 993), pop3: I('pop3', 'pop.titan.email', 995), note: '' },
  { id: 'zohocustom', name: 'Zoho Mail (your domain)', domains: [], mx: /zoho\.(com|eu|in)\.?$/i, smtp: S('smtp.zoho.com', 465), imap: I('imap', 'imap.zoho.com', 993), pop3: I('pop3', 'pop.zoho.com', 995), note: 'If your Zoho account is in the EU/India, use .eu/.in instead of .com in the server names.' },
];

const withTimeout = (p, ms, fb = null) => Promise.race([p, new Promise((r) => setTimeout(() => r(fb), ms))]);
const isPrivateIp = (ip) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd][0-9a-f]{2}:)/i.test(ip);

async function isPublicHost(host) {
  try { const a = await dns.lookup(host, { all: true }); return a.length > 0 && a.every((x) => !isPrivateIp(x.address)); } catch { return false; }
}

function result(base, fromProvider, source) {
  const pick = fromProvider.imap || fromProvider.pop3;
  return {
    ok: true, source, provider: base.provider || fromProvider.name || '', note: fromProvider.note || '',
    username: fromProvider.username || 'email', smtp: fromProvider.smtp, incoming: pick,
    alternatives: { imap: fromProvider.imap || null, pop3: fromProvider.pop3 || null },
  };
}

// ---- Thunderbird "autoconfig" XML
function parseAutoconfig(xml, email) {
  const [local, domain] = email.split('@');
  const fill = (s) => String(s || '').replace(/%EMAILADDRESS%/g, email).replace(/%EMAILLOCALPART%/g, local).replace(/%EMAILDOMAIN%/g, domain);
  const servers = [...xml.matchAll(/<(incomingServer|outgoingServer)\s+type="(\w+)"\s*>([\s\S]*?)<\/\1>/gi)].map((m) => {
    const g = (t) => (m[3].match(new RegExp(`<${t}>([^<]*)</${t}>`, 'i')) || [])[1]?.trim();
    const socket = (g('socketType') || '').toUpperCase();
    return { kind: m[1].toLowerCase().startsWith('in') ? 'in' : 'out', type: m[2].toLowerCase(), host: fill(g('hostname')), port: Number(g('port')), socket, username: fill(g('username') || '') };
  }).filter((s) => s.host && s.port);
  const rank = (s) => (s.socket === 'SSL' ? 0 : s.socket === 'STARTTLS' ? 1 : 2);
  const best = (kind, type) => servers.filter((s) => s.kind === kind && s.type === type).sort((a, b) => rank(a) - rank(b))[0];
  const smtp = best('out', 'smtp'), imap = best('in', 'imap'), pop3 = best('in', 'pop3');
  if (!smtp || !(imap || pop3)) return null;
  const sec = (s) => s.socket === 'SSL';
  const user = (smtp.username || imap?.username || pop3?.username || '%EMAILADDRESS%');
  return {
    name: (xml.match(/<displayName>([^<]*)<\/displayName>/i) || [])[1]?.trim() || '',
    username: user === local ? 'local' : 'email',
    smtp: { host: smtp.host, port: smtp.port, secure: sec(smtp) },
    imap: imap ? { type: 'imap', host: imap.host, port: imap.port, secure: sec(imap) } : null,
    pop3: pop3 ? { type: 'pop3', host: pop3.host, port: pop3.port, secure: sec(pop3) } : null,
  };
}

async function fetchAutoconfig(domain, email) {
  const q = encodeURIComponent(email);
  const urls = [
    `https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${q}`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml?emailaddress=${q}`,
    `http://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${q}`,
  ];
  for (const url of urls) {
    const host = new URL(url).hostname;
    if (!(await isPublicHost(host))) continue;                 // never probe private/internal addresses
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(4000), redirect: 'manual' });
      if (res.ok) { const cfg = parseAutoconfig((await res.text()).slice(0, 200000), email); if (cfg) return { cfg, source: 'autoconfig' }; }
    } catch { /* next */ }
  }
  try {
    const res = await fetch(`https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) { const cfg = parseAutoconfig((await res.text()).slice(0, 200000), email); if (cfg) return { cfg, source: 'thunderbird' }; }
  } catch { /* none */ }
  return null;
}

async function viaMx(domain) {
  let mx = [];
  try { mx = await R('resolveMx', domain); } catch { return null; }
  for (const m of mx.sort((a, b) => a.priority - b.priority)) {
    const p = PROVIDERS.find((x) => x.mx.test(m.exchange));
    if (p) return { provider: p, mxHost: m.exchange };
  }
  return null;
}

async function viaSrv(domain) {
  const one = async (name) => { try { const r = await R('resolveSrv', `${name}.${domain}`); return r.filter((x) => x.name && x.name !== '.').sort((a, b) => a.priority - b.priority)[0] || null; } catch { return null; } };
  const [imaps, imap, subs, sub, pop3s] = await Promise.all(['_imaps._tcp', '_imap._tcp', '_submissions._tcp', '_submission._tcp', '_pop3s._tcp'].map(one));
  const smtpR = subs || sub, inR = imaps || imap || pop3s;
  if (!smtpR || !inR) return null;
  const inType = imaps || imap ? 'imap' : 'pop3';
  const mk = (r, t) => ({ type: t, host: r.name, port: r.port, secure: [993, 995].includes(r.port) });
  return { smtp: { host: smtpR.name, port: smtpR.port, secure: smtpR.port === 465 }, imap: inType === 'imap' ? mk(inR, 'imap') : null, pop3: inType === 'pop3' ? mk(inR, 'pop3') : null };
}

// ---- last resort: see which likely server names actually answer
const connectOk = (host, port, useTls) => new Promise((resolve) => {
  const done = (v) => { try { s.destroy(); } catch {} resolve(v); };
  const s = useTls ? tls.connect({ host, port, rejectUnauthorized: false, servername: host }, () => done(true)) : net.connect({ host, port }, () => done(true));
  s.setTimeout(3500, () => done(false)); s.on('error', () => done(false));
});

async function probe(domain) {
  const names = (pre) => [`${pre}.${domain}`, `mail.${domain}`, domain];
  const first = async (cands, port, useTls) => { const r = await Promise.all(cands.map(async (h) => ((await isPublicHost(h)) && (await connectOk(h, port, useTls)) ? h : null))); return r.find(Boolean) || null; };
  const [imapH, popH, smtpSsl, smtpTls] = await Promise.all([first(names('imap'), 993, true), first(names('pop'), 995, true), first(names('smtp'), 465, true), first(names('smtp'), 587, false)]);
  const smtp = smtpSsl ? S(smtpSsl, 465) : smtpTls ? S(smtpTls, 587) : null;
  if (!smtp || !(imapH || popH)) return null;
  return { smtp, imap: imapH ? I('imap', imapH, 993) : null, pop3: popH ? I('pop3', popH, 995) : null };
}

export async function discover(emailIn) {
  const email = String(emailIn || '').trim().toLowerCase();
  const m = email.match(/^[^\s@]+@([a-z0-9.-]+\.[a-z]{2,})$/);
  if (!m) throw Object.assign(new Error('Enter a valid email address first.'), { status: 400 });
  const domain = m[1];

  const known = PROVIDERS.find((p) => p.domains.includes(domain));
  if (known) return result({ provider: known.name }, { ...known, username: 'email' }, 'known');

  const [ac, mx, srv] = await Promise.all([withTimeout(fetchAutoconfig(domain, email), 11000), withTimeout(viaMx(domain), 6000), withTimeout(viaSrv(domain), 6000)]);
  if (ac) return result({ provider: ac.cfg.name }, { ...ac.cfg, name: ac.cfg.name }, ac.source === 'thunderbird' ? 'thunderbird' : 'autoconfig');
  if (mx) { const r = result({ provider: mx.provider.name }, { ...mx.provider, username: 'email' }, 'mx'); r.mxHost = mx.mxHost; return r; }
  if (srv) return result({ provider: '' }, { ...srv, username: 'email', note: '' }, 'srv');
  const g = await withTimeout(probe(domain), 12000);
  if (g) { const r = result({ provider: '' }, { ...g, username: 'email', note: 'These servers were guessed from common names. Press Test to confirm, and check with your email host if sign-in fails.' }, 'guess'); return r; }
  return { ok: false, message: `Couldn't find server settings for ${domain}. Check the spelling, or choose your provider below and enter the details from your email host's help page (look for “IMAP/SMTP settings”).` };
}
