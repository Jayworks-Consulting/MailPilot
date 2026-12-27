// Who may do what.
//
// MailPilot has two kinds of signed-in person:
//   admin     the owner. Everything, including sending accounts (passwords and keys), security, hosting, backups.
//   operator  a colleague who runs campaigns day to day. Contacts, templates, campaigns, reports, inbox and
//             deliverability, but nothing that holds a secret or can lock the owner out.
//
// This file only decides; server.js enforces it in one place (the request gate). Keep the lists short and plain:
// anything that is not clearly day-to-day work belongs on the admin side.

export const ADMIN_ONLY_MESSAGE = 'This is an admin-only area. Ask the MailPilot owner to do it, or to give you access.';

// [method or '*', pattern]. A request is admin-only when any entry matches.
const ADMIN_ONLY = [
  ['*', /^\/api\/(hosting|encryption|backup|keys|outhooks|webhooks|geo)(\/|$)/],   // hosting, backups and keys, API keys, outgoing hooks, provider webhooks, location data
  ['*', /^\/api\/activity(\/|$)/],                                                 // the activity log is for the admin
  ['*', /^\/api\/security(\/|$)/],                                                  // passwords and who may sign in
  ['!GET', /^\/api\/accounts(\/|$)/],                                               // sending accounts: operators may see and pick them, never change them or read passwords
  ['!GET', /^\/api\/workspaces(\/|$)/],                                             // adding, editing, archiving, deleting clients
  ['!GET', /^\/api\/sending(\/|$)/],                                               // only the admin may resume sending after an automatic pause
  ['!GET', /^\/api\/texts\/(settings|delivery-reports)$/],                                         // text provider keys: operators send texts but never see or change the keys
  ['!GET', /^\/api\/ai$/],                                                        // the AI key: operators may use the writing help, never set it up
  ['*', /^\/api\/ai\/models$/],
  ['!GET', /^\/api\/notifications(\/|$)/],                                          // where alerts are sent
  ['!GET', /^\/api\/privacy$/],                                                   // signup protection and what people can do with their own data
  ['!GET', /^\/api\/bcc$/],                                                       // a hidden copy of every email is a way to take the contact list
  ['!GET', /^\/api\/deliverability\/settings$/],                                   // when sending pauses itself: an operator must not loosen it
  ['!GET', /^\/api\/settings$/],                                                    // public web address, alert address and other site-wide settings
];

/** True when an operator may not make this request. */
export function operatorDenied(method, pathname) {
  const m = String(method || 'GET').toUpperCase();
  return ADMIN_ONLY.some(([when, re]) => (when === '*' || (when === '!GET' ? m !== 'GET' : when === m)) && re.test(pathname));
}

/** "a@x.com", "@x.com" or "*@x.com" lists, one per line or separated by commas or spaces. */
export const parseEmailList = (text) => String(text || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

export function emailInList(email, list) {
  const e = String(email || '').toLowerCase(), dom = '@' + e.split('@')[1];
  return !!e && list.some((x) => x === e || x === dom || x === '*' + dom);
}

// ---------------------------------------------------------------- which clients an operator may open
// An operator can be limited to some clients. The admin's choices live in one setting:
//   { password: [2, 3] | null, people: { 'ada@gmail.com': [2], '@agency.com': null } }
// null (or no entry) means every client, so nothing changes until the admin limits someone. The admin always sees all.
const cleanIds = (v) => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null);

/** Which client ids may this person open? null = all of them. */
export function accessFor(config = {}, { role, email = '' } = {}) {
  if (role !== 'operator') return null;
  const e = String(email || '').trim().toLowerCase();
  if (!e) return cleanIds(config.password);                                       // signed in with the shared operator password
  const people = config.people || {}, dom = '@' + e.split('@')[1];
  for (const k of [e, dom, '*' + dom]) if (k in people) return cleanIds(people[k]);
  return null;
}

/** Check what the admin sent. `known` are the ids of clients that exist; `patterns` are the emails or @domains listed as operators. */
export function cleanAccess(input = {}, known = [], patterns = []) {
  const ok = new Set(known.map(Number)), keep = (v) => { const ids = cleanIds(v); return ids === null ? null : ids.filter((n) => ok.has(n)); };
  const out = { password: keep(input.password), people: {} };
  const given = Object.fromEntries(Object.entries(input.people || {}).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const p of patterns) { const k = String(p).trim().toLowerCase(); if (k in given) out.people[k] = keep(given[k]); }
  return out;
}
