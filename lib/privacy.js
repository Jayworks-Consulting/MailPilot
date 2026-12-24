// What a client promises to the people on their lists, and how a signup form protects itself.
//
//   Preference centre   people choose which public lists to stay on, instead of leaving everything at once
//   Their own data      a person can download what is held about them, or delete it (GDPR, NDPR and similar laws)
//   Signup protection   block disposable and unwanted email domains; an optional "I am not a robot" check
//   Consent record      when and from where someone agreed, kept as proof
//
// The network (IP) address of a signup is NOT kept unless the admin switches that on: MailPilot promises it does not store them.
// Everything here belongs to ONE client (it works on the current client's database). Settings are stored as a single
// JSON value, and the captcha secret is stored encrypted like every other secret.
import { all, get, run, tx, now, getSetting, setSetting, suppress, unsuppress } from './db.js';
import { seal, unseal } from './secrets.js';
import { isDisposable } from './deliverability.js';
import { TEXTS_OF, textParams } from './history.js';

const J = (s, fb) => { try { return JSON.parse(s) ?? fb; } catch { return fb; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bad = (m) => Object.assign(new Error(m), { status: 400 });

// ---------------------------------------------------------------- settings
export const DEFAULTS = { pref_export: true, pref_erase: true, block_disposable: true, domain_block: [], domain_allow: [], record_ip: false, captcha: { provider: '', site_key: '', secret: '' } };
const PROVIDERS = ['', 'turnstile', 'hcaptcha'];

/** Domains typed by a person (one per line or separated by commas), tidied and limited. */
export const cleanDomains = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase().replace(/^@/, '')).filter((x) => /^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(x)))].slice(0, 500);

/** The settings with the captcha secret readable. For the server's own use: never send this to a browser. */
export function privacySettings() {
  const s = J(getSetting('privacy_rules', '{}'), {}), c = s.captcha || {};
  return {
    pref_export: s.pref_export !== false, pref_erase: s.pref_erase !== false, block_disposable: s.block_disposable !== false, record_ip: s.record_ip === true,
    domain_block: cleanDomains(s.domain_block), domain_allow: cleanDomains(s.domain_allow),
    captcha: { provider: PROVIDERS.includes(c.provider) ? c.provider : '', site_key: String(c.site_key || ''), secret: c.secret ? unseal(c.secret) || '' : '' },
  };
}
/** The same, safe to show in the admin screen: the secret is only reported as set or not. */
export function privacyView() { const s = privacySettings(); return { ...s, captcha: { provider: s.captcha.provider, site_key: s.captcha.site_key, has_secret: !!s.captcha.secret } }; }

export function savePrivacy(input = {}) {
  const cur = privacySettings(), c = input.captcha || {};
  const provider = PROVIDERS.includes(c.provider) ? c.provider : cur.captcha.provider;
  const site_key = String(c.site_key ?? cur.captcha.site_key).trim().slice(0, 200), secret = String(c.secret || '').trim().slice(0, 300) || cur.captcha.secret;
  if (provider && (!site_key || !secret)) throw bad('To turn the robot check on, paste both the site key and the secret key from your captcha account.');
  const next = {
    pref_export: input.pref_export ?? cur.pref_export, pref_erase: input.pref_erase ?? cur.pref_erase, block_disposable: input.block_disposable ?? cur.block_disposable, record_ip: input.record_ip ?? cur.record_ip,
    domain_block: input.domain_block !== undefined ? cleanDomains(input.domain_block) : cur.domain_block, domain_allow: input.domain_allow !== undefined ? cleanDomains(input.domain_allow) : cur.domain_allow,
    captcha: { provider, site_key: provider ? site_key : '', secret: provider && secret ? seal(secret) : '' },
  };
  for (const k of ['pref_export', 'pref_erase', 'block_disposable']) next[k] = next[k] !== false;
  next.record_ip = next.record_ip === true;                           // the network address is kept only when the admin asks for it
  setSetting('privacy_rules', JSON.stringify(next));
  return privacyView();
}

// ---------------------------------------------------------------- who may sign up
const domainOf = (email) => String(email || '').split('@')[1]?.trim().toLowerCase() || '';
const matches = (domain, list) => list.some((x) => domain === x || domain.endsWith('.' + x));

/** May this address join? Returns { ok: true } or { ok: false, reason, message }. The message is safe to show the person. */
export function checkEmail(email, s = privacySettings()) {
  const d = domainOf(email);
  if (s.domain_allow.length && !matches(d, s.domain_allow)) return { ok: false, reason: 'not_allowed', message: 'This form only accepts email addresses from approved organisations. Please use your work address.' };
  if (matches(d, s.domain_block)) return { ok: false, reason: 'blocked', message: 'Sorry, we cannot sign up addresses from that email provider. Please use a different address.' };
  if (s.block_disposable && isDisposable(d)) return { ok: false, reason: 'disposable', message: 'Please use a permanent email address, not a temporary one.' };
  return { ok: true };
}

// ---------------------------------------------------------------- the "I am not a robot" check (optional)
const VERIFY = { turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify', hcaptcha: 'https://api.hcaptcha.com/siteverify' };
const SCRIPT = { turnstile: 'https://challenges.cloudflare.com/turnstile/v0/api.js', hcaptcha: 'https://js.hcaptcha.com/1/api.js' };
export const captchaOn = (s = privacySettings()) => !!(s.captcha.provider && s.captcha.site_key && s.captcha.secret);
/** The box to put in a signup form. Empty when the check is off. */
export function captchaHtml(s = privacySettings()) {
  if (!captchaOn(s)) return '';
  const cls = s.captcha.provider === 'turnstile' ? 'cf-turnstile' : 'h-captcha';
  return `<div class="fld"><div class="${cls}" data-sitekey="${esc(s.captcha.site_key)}"></div></div><script src="${SCRIPT[s.captcha.provider]}" async defer></script>`;
}
/** The field the provider adds to the form when the person passes. */
export const captchaToken = (data, s = privacySettings()) => String((s.captcha.provider === 'turnstile' ? data['cf-turnstile-response'] : data['h-captcha-response']) || '');
/** Ask the provider whether the token is real. If the provider cannot be reached the person is asked to try again: a robot check that lets everyone through when the provider is down is no check. */
export async function verifyCaptcha(token, ip, s = privacySettings()) {
  if (!token) return false;
  try {
    const r = await fetch(process.env.CAPTCHA_VERIFY_URL || VERIFY[s.captcha.provider], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret: s.captcha.secret, response: token, ...(ip ? { remoteip: ip } : {}) }), signal: AbortSignal.timeout(8000) });
    return (await r.json()).success === true;
  } catch { return false; }
}

// ---------------------------------------------------------------- proof of consent
/** Remember when, where from and through which form someone agreed. The network address is kept only if the client allows it. */
export function recordConsent(contactId, { ip = '', formId = null } = {}, s = privacySettings()) {
  run('UPDATE contacts SET consent_at=COALESCE(consent_at, ?), consent_ip=CASE WHEN consent_ip IS NULL OR consent_ip=\'\' THEN ? ELSE consent_ip END, consent_form=COALESCE(consent_form, ?) WHERE id=?', now(), s.record_ip ? String(ip).slice(0, 64) : '', formId, contactId);
}
export function recordConfirmation(contactId, { ip = '' } = {}, s = privacySettings()) {
  run('UPDATE contacts SET confirmed_at=?, confirmed_ip=? WHERE id=?', now(), s.record_ip ? String(ip).slice(0, 64) : '', contactId);
}

// ---------------------------------------------------------------- the preference centre
/** The public lists this person is on, with whether they still want them. Lists that are not public are never shown to them. */
export function preferenceLists(contactId) {
  return all(`SELECT l.id, l.name, l.public_name, l.public_about, EXISTS(SELECT 1 FROM list_optouts o WHERE o.contact_id=lm.contact_id AND o.list_id=l.id) AS out
    FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=? AND l.public=1 ORDER BY l.name`, contactId)
    .map((r) => ({ id: r.id, name: r.public_name || r.name, about: r.public_about || '', subscribed: !r.out }));
}

/** Save which public lists they keep. `everything` is true when nothing is left on any list, so the caller unsubscribes them from all email:
 *  otherwise a mailing sent to "everyone" would still reach someone who said no to every list. */
export function savePreferences(contactId, keepIds) {
  const keep = new Set((keepIds || []).map(Number));
  tx(() => {
    for (const l of preferenceLists(contactId)) {
      if (keep.has(l.id)) run('DELETE FROM list_optouts WHERE contact_id=? AND list_id=?', contactId, l.id);
      else run('INSERT OR REPLACE INTO list_optouts(contact_id,list_id,at) VALUES(?,?,?)', contactId, l.id, now());
    }
  });
  const left = get('SELECT COUNT(*) n FROM list_members lm WHERE lm.contact_id=? AND NOT EXISTS (SELECT 1 FROM list_optouts o WHERE o.contact_id=lm.contact_id AND o.list_id=lm.list_id)', contactId).n;
  return { remaining: left, everything: left === 0 };
}

// ---------------------------------------------------------------- their own data
/** Everything held about one person, as plain data. Internal notes are not included: they are the agency's working notes. */
export function exportData(contactId) {
  const c = get('SELECT * FROM contacts WHERE id=?', contactId); if (!c) return null;
  const when = (t) => (t ? new Date(t).toISOString() : null);
  const lists = all('SELECT l.name, l.public_name, EXISTS(SELECT 1 FROM list_optouts o WHERE o.contact_id=? AND o.list_id=l.id) AS out FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=? ORDER BY l.name', contactId, contactId).map((l) => ({ list: l.public_name || l.name, subscribed: !l.out }));
  const emails = all("SELECT m.sent_at, COALESCE(c.subject, '') AS subject, EXISTS(SELECT 1 FROM events e WHERE e.message_id=m.id AND e.type='open') AS opened, EXISTS(SELECT 1 FROM events e WHERE e.message_id=m.id AND e.type='click') AS clicked FROM messages m LEFT JOIN campaigns c ON c.id=m.campaign_id WHERE m.contact_id=? AND m.status='sent' ORDER BY m.sent_at DESC LIMIT 200", contactId).map((m) => ({ sent: when(m.sent_at), subject: m.subject, opened: !!m.opened, clicked: !!m.clicked }));
  const surveys = all('SELECT r.id, s.name, r.score, r.choice, r.created_at FROM survey_responses r JOIN surveys s ON s.id=r.survey_id WHERE r.contact_id=? ORDER BY r.id', contactId).map((r) => ({
    survey: r.name, answered: when(r.created_at), score: r.score, choice: r.choice,
    answers: all('SELECT q.text AS question, a.num, a.text FROM survey_answers a JOIN survey_questions q ON q.id=a.question_id WHERE a.response_id=?', r.id).map((a) => ({ question: a.question, answer: a.text ?? a.num })),
  }));
  return {
    about: 'Everything this sender holds about you.', exported_at: new Date().toISOString(),
    you: { email: c.email, first_name: c.first_name, last_name: c.last_name, status: c.status, tags: (c.tags || '').split(',').map((t) => t.trim()).filter(Boolean), details: J(c.fields, {}), joined: when(c.created_at), joined_through: c.source || '', joined_from: c.origin || '' },
    consent: { agreed_at: when(c.consent_at), agreed_from_address: c.consent_ip || null, confirmed_at: when(c.confirmed_at), confirmed_from_address: c.confirmed_ip || null },
    texts: { phone: c.phone || null, sms: c.sms_status || 'none', whatsapp: c.wa_status || 'none', agreed_at: when(c.text_consent_at), agreed_how: c.text_consent_source || null, received: all('SELECT channel, sent_at, body FROM text_messages WHERE contact_id=? ORDER BY id', contactId).map((m) => ({ channel: m.channel, sent: when(m.sent_at), message: m.body })) },
    lists, emails_sent_to_you: emails, survey_answers: surveys,
  };
}

/** Remove a person and everything that points at them. By default their address goes on the do-not-email list, so it is never added again by accident. */
export function eraseContact(contactId, { keepBlock = true } = {}) {
  const c = get('SELECT * FROM contacts WHERE id=?', contactId); if (!c) return null;
  const removed = tx(() => {
    const events = Number(run('DELETE FROM events WHERE contact_id=?', c.id).changes), emails = Number(run('DELETE FROM messages WHERE contact_id=?', c.id).changes);
    run('DELETE FROM survey_answers WHERE response_id IN (SELECT id FROM survey_responses WHERE contact_id=?)', c.id); run('DELETE FROM survey_responses WHERE contact_id=?', c.id);
    run(`DELETE FROM text_messages WHERE ${TEXTS_OF}`, ...textParams(c));
    run('DELETE FROM confirmations WHERE contact_id=?', c.id); run('DELETE FROM enrollments WHERE contact_id=?', c.id); run('DELETE FROM list_optouts WHERE contact_id=?', c.id);
    run('DELETE FROM list_members WHERE contact_id=?', c.id); run('DELETE FROM contacts WHERE id=?', c.id);
    run('DELETE FROM gone_tokens WHERE email=?', c.email);   // erasing leaves nothing behind; a kept block does not need the link
    return { events, emails };
  });
  if (keepBlock) suppress(c.email, 'erased'); else unsuppress(c.email);
  return { email: c.email, removed, blocked: keepBlock };
}
