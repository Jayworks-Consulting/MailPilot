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
