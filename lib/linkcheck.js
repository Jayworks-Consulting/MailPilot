// Before you send: does every link in the email work, and does any of them look suspicious to a spam filter?
// Checks only what a spam filter and a reader would notice. Nothing is changed, and nothing is sent to anyone.
import dns from 'node:dns/promises';
import net from 'node:net';
import { privateIp } from './webhooks.js';

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 'goo.gl', 't.co', 'ow.ly', 'is.gd', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at', 'tiny.cc', 'rb.gy', 'lnkd.in', 'bl.ink', 'soo.gd', 'v.gd', 'clck.ru', 'trib.al']);
const host = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const strip = (h) => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const decode = (u) => String(u).replace(/&amp;/g, '&').replace(/&#38;/g, '&').trim();

/** Every web link in the email, with the words the reader sees for it. Personalised links are kept but marked. */
export function extractLinks({ mode, html = '', text = '' }) {
  const out = new Map(), add = (url, label) => { url = decode(url); if (!/^https?:\/\//i.test(url) && !/^\{\{/.test(url)) return; if (!out.has(url)) out.set(url, { url, label: strip(label).slice(0, 80) }); };
  if (mode !== 'text') for (const m of String(html).matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) add(m[1] ?? m[2], m[3]);
  for (const m of String(mode === 'text' ? text : '').matchAll(/https?:\/\/[^\s<>"')\]]+/gi)) add(m[0].replace(/[.,;:!?]+$/, ''), '');
  return [...out.values()];
}

/** What looks wrong about a link without opening it. */
export function judgeLink({ url, label }) {
  const notes = [];
  if (/\{\{/.test(url)) return { personal: true, notes: ['This link is different for every reader, so it cannot be tested here.'] };
  let u; try { u = new URL(url); } catch { return { notes: ['This is not a valid web address.'], broken: true }; }
  const h = u.hostname.toLowerCase().replace(/^www\./, '');
  if (u.protocol === 'http:') notes.push('Uses http:// instead of https://. Some mail apps warn about it, and spam filters like it less.');
  if (SHORTENERS.has(h)) notes.push('A link shortener. Spam filters distrust them because they hide the real destination.');
  if (net.isIP(h)) notes.push('The link goes to a bare number (an IP address). Spam filters distrust that.');
  if (/^(localhost)$/.test(h) || h.endsWith('.local') || (net.isIP(h) && privateIp(h))) { notes.push('This address only works on your own computer or network. Readers will see an error.'); }
  if (u.username || u.password) notes.push('The address has a username in it, a trick used by phishing. Remove it.');
  if (url.length > 250) notes.push('A very long address. Shorten it if you can.');
  const shown = (String(label).match(/(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})/i) || [])[1];
  if (shown && host('http://' + shown) && host('http://' + shown) !== h && !h.endsWith('.' + host('http://' + shown))) notes.push(`The words say “${host('http://' + shown)}” but the link goes to ${h}. Filters treat that as phishing.`);
  return { notes, local: /localhost|\.local$/.test(h) || (net.isIP(h) && privateIp(h)) };
}

async function reachable(url, { allowPrivate }) {
  const t0 = Date.now(); let cur = url, hops = 0;
  for (; hops <= 4; hops++) {
    const u = new URL(cur);
    if (!allowPrivate) {
      const h = u.hostname.replace(/^\[|\]$/g, '');
      const ips = net.isIP(h) ? [h] : (await dns.lookup(h, { all: true }).catch(() => null))?.map((r) => r.address);
      if (!ips) return { status: 'broken', note: 'That website could not be found. Check the spelling of the address.' };
      if (ips.some(privateIp)) return { status: 'skipped', note: 'A private address, so it was not opened from here.' };
    }
    let r;
    for (const method of ['HEAD', 'GET']) {
      try {
        r = await fetch(cur, { method, redirect: 'manual', signal: AbortSignal.timeout(7000), headers: { 'User-Agent': 'MailPilot-LinkCheck/1', Accept: '*/*' } });
        if (method === 'GET' || ![403, 404, 405, 501].includes(r.status)) break;
      } catch (e) { if (method === 'GET') return { status: 'broken', note: /timeout|aborted/i.test(e.message) ? 'The website took too long to answer.' : 'The website could not be reached.' }; }
    }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { cur = new URL(r.headers.get('location'), cur).toString(); continue; }
    const ms = Date.now() - t0;
    if (r.status >= 200 && r.status < 300) return { status: ms > 4000 ? 'slow' : 'ok', code: r.status, finalUrl: cur === url ? '' : cur, ms, note: ms > 4000 ? 'It answers, but slowly. Readers may give up.' : '' };
    if ([401, 403, 429, 999].includes(r.status)) return { status: 'ok', code: r.status, finalUrl: cur === url ? '' : cur, ms, note: 'The site answers but would not show this page to a checker. It is probably fine for readers.' };
    return { status: 'broken', code: r.status, ms, note: r.status === 404 ? 'Page not found (404).' : `The website answered ${r.status}.` };
  }
  return { status: 'broken', note: 'The link redirects too many times.' };
}

/** Check up to 40 links, six at a time. */
export async function checkLinks(tpl, { allowPrivate = !!process.env.MAILPILOT_ALLOW_PRIVATE_WEBHOOKS, limit = 40 } = {}) {
  const found = extractLinks(tpl), links = found.slice(0, limit);
  const results = [];
  let i = 0;
  const worker = async () => {
    while (i < links.length) {
      const l = links[i++], j = judgeLink(l), row = { url: l.url, label: l.label, notes: [...j.notes], status: j.personal ? 'personal' : 'ok' };
      if (!j.personal && !j.broken && !(j.local && !allowPrivate)) { const r = await reachable(l.url, { allowPrivate }); Object.assign(row, { status: r.status, code: r.code, finalUrl: r.finalUrl, ms: r.ms }); if (r.note) row.notes.push(r.note); }
      else if (j.broken) row.status = 'broken';
      else if (j.local) row.status = 'local';
      results.push([links.indexOf(l), row]);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const rows = results.sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const broken = rows.filter((r) => r.status === 'broken' || r.status === 'local').length, warn = rows.filter((r) => !['broken', 'local'].includes(r.status) && r.notes.length && r.status !== 'personal').length;
  return { total: found.length, checked: rows.length, truncated: found.length > rows.length, broken, warnings: warn, links: rows, verdict: !found.length ? 'none' : broken ? 'fail' : warn ? 'warn' : 'ok' };
}
