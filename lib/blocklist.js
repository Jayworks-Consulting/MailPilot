// DNS blocklist (DNSBL) lookups for sending IPs and domains.
import { R } from './deliverability.js';

const IP_LISTS = [
  { zone: 'zen.spamhaus.org', name: 'Spamhaus ZEN' },
  { zone: 'bl.spamcop.net', name: 'SpamCop' },
  { zone: 'psbl.surgate.net', name: 'PSBL' },
  { zone: 'dnsbl-1.uceprotect.net', name: 'UCEPROTECT L1' },
  { zone: 'dnsbl.dronebl.org', name: 'DroneBL' },
];
const DOMAIN_LISTS = [
  { zone: 'dbl.spamhaus.org', name: 'Spamhaus DBL' },
  { zone: 'multi.surbl.org', name: 'SURBL' },
  { zone: 'multi.uribl.com', name: 'URIBL' },
];
const NOT_FOUND = ['ENODATA', 'ENOTFOUND', 'NXDOMAIN'];

async function query(name, list) {
  try {
    const ips = await R('resolve4', `${name}.${list.zone}`);
    const code = ips[0] || '';
    // Spamhaus answers 127.255.255.x (and URIBL 127.0.0.1) when it refuses your DNS resolver — not a real listing.
    if (/^127\.255\.255\./.test(code) || (list.zone === 'multi.uribl.com' && code === '127.0.0.1'))
      return { list: list.name, status: 'unavailable', detail: 'This list refuses queries from your DNS resolver (common with ISP/public DNS).' };
    return { list: list.name, status: 'listed', detail: `Listed (${code}).` };
  } catch (e) {
    if (NOT_FOUND.includes(e.code)) return { list: list.name, status: 'clean' };
    return { list: list.name, status: 'unavailable', detail: 'Lookup failed (' + (e.code || 'error') + ').' };
  }
}

const reverse = (ip) => ip.split('.').reverse().join('.');
const isIp = (s) => /^\d{1,3}(\.\d{1,3}){3}$/.test(s);

export async function checkTarget(value, kind) {
  value = String(value).trim().toLowerCase();
  if (kind === 'host' && !isIp(value)) {
    let ips = [];
    try { ips = await R('resolve4', value); } catch { return { value, kind: 'host', error: 'Could not resolve this server name.', results: [] }; }
    const ip = ips[0];
    const results = await Promise.all(IP_LISTS.map((l) => query(reverse(ip), l)));
    return { value, kind: 'host', ip, results, note: 'Only meaningful if this is a server you control; shared providers (Gmail, SES…) manage their own IP reputation.' };
  }
  if (isIp(value)) return { value, kind: 'ip', ip: value, results: await Promise.all(IP_LISTS.map((l) => query(reverse(value), l))) };
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(value)) return { value, kind: 'domain', error: 'Not a valid domain or IP.', results: [] };
  return { value, kind: 'domain', results: await Promise.all(DOMAIN_LISTS.map((l) => query(value, l))) };
}

export async function checkTargets(targets) {
  return Promise.all(targets.slice(0, 30).map((t) => checkTarget(t.value, t.kind)));
}
