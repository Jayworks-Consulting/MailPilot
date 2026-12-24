// Who is really on the other end of a request? Small, pure functions so they can be tested on their own.
import net from 'node:net';

// A BlockList also matches the IPv6 spellings of an IPv4 address (::ffff:127.0.0.1 and ::ffff:7f00:1 alike).
const list = (ranges) => { const l = new net.BlockList(); for (const [a, bits] of ranges) l.addSubnet(a, bits, net.isIPv4(a) ? 'ipv4' : 'ipv6'); return l; };
const inList = (l, a) => { const t = net.isIP(a); return !!t && l.check(a, t === 6 ? 'ipv6' : 'ipv4'); };
const PRIVATE = list([['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['100.64.0.0', 10], ['169.254.0.0', 16], ['::1', 128], ['fc00::', 7], ['fe80::', 10]]);
const RESERVED = list([['0.0.0.0', 8], ['224.0.0.0', 3], ['::', 128], ['64:ff9b::', 96], ['ff00::', 8]]);
/** Not somewhere on the public internet: MailPilot must never be talked into calling it. */
export const isNonPublic = (a) => inList(PRIVATE, String(a || '')) || inList(RESERVED, String(a || ''));
const v4 = (a) => { const m = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(String(a || '')); return m ? m.slice(1).map(Number) : null; };

/**
 * What opened or clicked? A rough, honest guess from the User-Agent: device (desktop / mobile / tablet), mail program, and
 * whether it looks like Apple Mail's privacy feature (which fetches pictures for people, so the "open" is not a person).
 */
export function parseUA(ua, ip = '') {
  ua = String(ua || '').slice(0, 400); const l = ua.toLowerCase();
  if (!ua) return { device: '', client: '', machine: 0 };
  const device = /ipad|tablet|kindle|silk/.test(l) || (/android/.test(l) && !/mobile/.test(l)) ? 'tablet' : /iphone|ipod|mobile|android|blackberry|windows phone/.test(l) ? 'mobile' : 'desktop';
  const webkitOnly = /applewebkit/.test(l) && !/(safari|chrome|crios|fxios|edg|edgios|firefox|opr|version)\//.test(l);
  let client = 'Other', machine = 0;
  if (/googleimageproxy/.test(l)) client = 'Gmail';
  else if (/yahoomailproxy|yahoo! slurp/.test(l)) client = 'Yahoo Mail';
  else if (/outlook|ms-office|microsoft office|msoffice|office\/|windows-live|hotmail/.test(l)) client = 'Outlook';
  else if (/thunderbird/.test(l)) client = 'Thunderbird';
  else if (/(macintosh|iphone|ipad|ipod|mac os x)/.test(l) && webkitOnly) { client = 'Apple Mail'; machine = /^17\./.test(String(ip).replace(/^::ffff:/i, '')) ? 1 : 0; }
  else if (/edg\//.test(l)) client = 'Edge (webmail)';
  else if (/(chrome|crios)\//.test(l)) client = 'Chrome (webmail)';
  else if (/firefox|fxios/.test(l)) client = 'Firefox (webmail)';
  else if (/safari\//.test(l)) client = 'Safari (webmail)';
  return { device, client, machine };
}

export function isLoopback(addr) {
  const a = String(addr || '').toLowerCase();
  if (a === '::1') return true;
  const p = v4(a);
  return !!p && p[0] === 127;
}
/** Addresses that belong to this machine or its own network, i.e. where a reverse proxy would connect from. */
export const isPrivate = (addr) => inList(PRIVATE, String(addr || ''));

/**
 * The visitor's address, for rate limits. X-Forwarded-For is only believed when the connection comes from our own
 * network (a proxy such as Render, Fly or Caddy), and then only its LAST entry, which is the one the proxy added.
 * Anything a visitor writes into the header themselves is ignored.
 */
export function clientIp(headers, remote) {
  const r = String(remote || '').replace(/^::ffff:/i, '');
  if (isPrivate(remote)) {
    const xs = String(headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (xs.length) return xs[xs.length - 1].replace(/^::ffff:/i, '');
  }
  return r;
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'true-client-ip', 'x-client-ip'];
/**
 * Is this request from a browser on the same computer? Saying "Host: localhost" is not enough: the connection must
 * really come from this machine and must not have passed through a proxy or tunnel.
 */
export function isLocalRequest(headers, remote) {
  return LOCAL_HOST.test(String(headers.host || '')) && isLoopback(remote) && !PROXY_HEADERS.some((h) => headers[h] !== undefined);
}
