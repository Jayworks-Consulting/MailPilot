// Watching your email setup so a broken record is found by you and not by your subscribers.
// Once a day, each sending domain is checked again. If something got worse (a record disappeared, a policy changed)
// the team is told, and the change is kept in a short log.
import { getSetting, setSetting, now } from './db.js';
import { safeJson } from './render.js';
import { checkDomain } from './deliverability.js';
import { savedDomains, rememberDomain, sendingDomains } from './delivhealth.js';

const RANK = { ok: 0, warn: 1, fail: 2 };
export const watchLog = () => safeJson(getSetting('deliv_watch_log', '[]'), []);
export const watchOn = () => getSetting('deliv_watch', '1') !== '0';
export const setWatch = (on) => setSetting('deliv_watch', on ? '1' : '0');

/** Check every sending domain again and compare with what was saved. `check` can be swapped for a test. */
export async function runWatch({ check = checkDomain, notify } = {}) {
  const changes = [], log = watchLog();
  for (const domain of sendingDomains().slice(0, 10)) {
    const before = savedDomains()[domain];
    let r; try { r = await check(domain); } catch { continue; }
    if (before) {
      for (const it of r.items || []) {
        const old = before.items.find((x) => x.id === it.id);
        if (old && (RANK[it.status] ?? 0) > (RANK[old.status] ?? 0)) changes.push({ at: now(), domain, id: it.id, title: it.title, from: old.status, to: it.status, detail: String(it.detail || '').slice(0, 200) });
      }
    }
    rememberDomain(r);
  }
  setSetting('deliv_watch_last', String(now()));
  if (changes.length) {
    setSetting('deliv_watch_log', JSON.stringify([...changes, ...log].slice(0, 30)));
    if (notify) await notify('Your email setup got worse', changes.map((c) => `• ${c.domain}: ${c.title} went from “${c.from}” to “${c.to}”. ${c.detail}`).join('\r\n') + '\r\n\r\nOpen Deliverability → Authentication to see how to fix it. Email from this domain may start landing in spam until it is fixed.');
  }
  return { checked: sendingDomains().length, changes, last: now() };
}
export const watchState = () => ({ on: watchOn(), last: Number(getSetting('deliv_watch_last', '0')) || null, log: watchLog().slice(0, 10) });
