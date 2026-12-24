import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { SESv2Client, SendEmailCommand, GetAccountCommand } from '@aws-sdk/client-sesv2';
import { outboxDir, currentWs } from './db.js';
const ck = (id) => currentWs() + ':' + id;

export const API_TYPES = ['ses', 'sendgrid', 'mailgun', 'zeptomail', 'brevo'];
const cache = new Map();
const sesClients = new Map();

export function dropTransport(id) {
  const t = cache.get(ck(id));
  if (t?.transport?.close) t.transport.close();
  cache.delete(ck(id));
  sesClients.delete(ck(id));
}

function transportFor(acc) {
  const sig = JSON.stringify([acc.type, acc.host, acc.port, acc.secure, acc.user, acc.pass]);
  const hit = cache.get(ck(acc.id));
  if (hit && hit.sig === sig) return hit.transport;
  if (hit) dropTransport(acc.id);
  let transport;
  if (acc.type === 'sink' || acc.type === 'ses') {
    transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' });
  } else {
    transport = nodemailer.createTransport({
      host: acc.host, port: Number(acc.port) || 587, secure: !!acc.secure,
      auth: acc.user ? { user: acc.user, pass: acc.pass } : undefined,
      pool: true, maxConnections: 2, connectionTimeout: 20000, greetingTimeout: 20000, socketTimeout: 60000,
    });
  }
  if (acc.id) cache.set(ck(acc.id), { sig, transport });
  return transport;
}

export const fromHeader = (acc) => (acc.from_name ? { name: acc.from_name, address: acc.from_email } : acc.from_email);

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.responseCode = status;
    // let the worker retry temporary problems and treat auth problems clearly
    this.code = status === 401 || status === 403 ? 'EAUTH' : status === 429 || status >= 500 || !status ? 'ECONNECTION' : 'EAPI';
  }
}

// What went wrong when a provider could not be reached, in words a person can act on. `host` is the address we tried.
export function reachMessage(code, host, fallback = '') {
  const where = host ? `“${host}”` : 'the provider';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN')
    return `Could not find ${where}. This computer could not look the address up, so the email did not leave. Check the internet connection first. If you use a VPN, a firewall or a filtered DNS, it may be blocking ${host || 'it'}. Then try again.`;
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH')
    return `Could not connect to ${where} (${code}). The internet may be down, or a firewall is blocking it. Try again in a moment.`;
  return 'Could not reach the provider: ' + (code || fallback);
}

const DNS_BLIP = new Set(['ENOTFOUND', 'EAI_AGAIN']);
async function apiFetch(url, init) {
  let res, host = '';
  try { host = new URL(url).host; } catch { /* the address itself is wrong: fetch will say so */ }
  // A failed address lookup means nothing was sent, so trying once more is safe, and often enough: lookups drop out for a moment on busy or changing networks.
  for (let attempt = 0; ; attempt++) {
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) }); break; }
    catch (e) {
      const code = e.cause?.code || e.code;
      if (attempt === 0 && DNS_BLIP.has(code)) { await new Promise((r) => setTimeout(r, 1500)); continue; }
      throw Object.assign(new ApiError(reachMessage(code, host, e.message), 0), { timedOut: e.name === 'TimeoutError' });   // it may have been accepted
    }
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 400);
    throw new ApiError(`${res.status} ${body}`.trim(), res.status);
  }
  return res;
}

const sgUrl = () => process.env.SENDGRID_API_URL || 'https://api.sendgrid.com';
// Brevo (formerly Sendinblue): the API key goes in the password field
const brevoUrl = () => process.env.BREVO_API_URL || 'https://api.brevo.com';
const brevoAuth = (acc) => ({ 'api-key': String(acc.pass || '').trim(), 'Content-Type': 'application/json', Accept: 'application/json' });
const mgUrl = (acc) => process.env.MAILGUN_API_URL || (acc.user === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net');

// ZeptoMail (Zoho): the region lives in the "host" field: com (default), eu, in, com.au, jp
const zeptoUrl = (acc) => process.env.ZEPTOMAIL_API_URL || `https://api.zeptomail.${/^(com|eu|in|com\.au|jp|ca|sa)$/.test(acc.host || '') ? acc.host : 'com'}`;
// accept the token with or without the "Zoho-enczapikey" prefix that ZeptoMail shows next to it
const zeptoAuth = (acc) => ({ Authorization: /^Zoho-enczapikey\s/i.test(acc.pass || '') ? acc.pass.trim() : `Zoho-enczapikey ${String(acc.pass || '').trim()}`, 'Content-Type': 'application/json', Accept: 'application/json' });

function sesClient(acc) {
  const sig = JSON.stringify([acc.host, acc.user, acc.pass]);
  const hit = sesClients.get(ck(acc.id));
  if (hit && hit.sig === sig) return hit.client;
  const client = new SESv2Client({
    region: acc.host || 'us-east-1', credentials: { accessKeyId: acc.user, secretAccessKey: acc.pass },
    ...(process.env.SES_ENDPOINT ? { endpoint: process.env.SES_ENDPOINT } : {}),
  });
  sesClients.set(ck(acc.id), { sig, client });
  return client;
}

export async function sendMail(acc, { to, cc, bcc, subject, html, text, headers, meta, attachments, replyTo }) {
  const toList = [].concat(to || []), ccList = [].concat(cc || []), bccList = [].concat(bcc || []);
  const msg = { from: fromHeader(acc), to, subject, text, headers: headers || {} };
  if (ccList.length) msg.cc = ccList;
  if (bccList.length) msg.bcc = bccList;
  const files = (attachments || []).filter((a) => a && a.content);
  if (files.length) msg.attachments = files;
  if (html) msg.html = html;
  const rto = replyTo || acc.reply_to;
  if (rto) msg.replyTo = rto;

  if (acc.type === 'sendgrid') {
    const body = {
      personalizations: [{ to: toList.map((email) => ({ email })), ...(ccList.length ? { cc: ccList.map((email) => ({ email })) } : {}), ...(bccList.length ? { bcc: bccList.map((email) => ({ email })) } : {}), custom_args: meta?.token ? { token: meta.token } : undefined }],
      from: { email: acc.from_email, ...(acc.from_name ? { name: acc.from_name } : {}) },
      subject,
      content: [{ type: 'text/plain', value: text || ' ' }, ...(html ? [{ type: 'text/html', value: html }] : [])],
      headers: Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, String(v)])),
      tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false }, subscription_tracking: { enable: false } },
    };
    if (rto) body.reply_to = { email: rto };
    if (files.length) body.attachments = files.map((a) => ({ content: Buffer.from(a.content).toString('base64'), filename: a.filename, type: a.contentType || 'application/octet-stream', disposition: 'attachment' }));
    await apiFetch(`${sgUrl()}/v3/mail/send`, { method: 'POST', headers: { Authorization: `Bearer ${acc.pass}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { provider: 'sendgrid' };
  }

  if (acc.type === 'brevo') {
    const body = {
      sender: { email: acc.from_email, ...(acc.from_name ? { name: acc.from_name } : {}) },
      to: toList.map((email) => ({ email })),
      ...(ccList.length ? { cc: ccList.map((email) => ({ email })) } : {}), ...(bccList.length ? { bcc: bccList.map((email) => ({ email })) } : {}),
      subject, textContent: text || ' ',
    };
    if (html) body.htmlContent = html;
    if (rto) body.replyTo = { email: rto };
    if (meta?.token) body.tags = ['mp-' + String(meta.token)];           // comes back on bounce and complaint reports, so we know which email it was
    const hd = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, String(v)]));
    if (Object.keys(hd).length) body.headers = hd;                       // includes List-Unsubscribe, so Gmail shows its own Unsubscribe button
    if (files.length) body.attachment = files.map((a) => ({ name: a.filename, content: Buffer.from(a.content).toString('base64') }));
    await apiFetch(`${brevoUrl()}/v3/smtp/email`, { method: 'POST', headers: brevoAuth(acc), body: JSON.stringify(body) });
    return { provider: 'brevo' };
  }

  if (acc.type === 'zeptomail') {
    const body = {
      from: { address: acc.from_email, ...(acc.from_name ? { name: acc.from_name } : {}) },
      to: toList.map((address) => ({ email_address: { address } })),
      ...(ccList.length ? { cc: ccList.map((address) => ({ email_address: { address } })) } : {}), ...(bccList.length ? { bcc: bccList.map((address) => ({ email_address: { address } })) } : {}),
      subject, textbody: text || ' ',
      track_clicks: false, track_opens: false,
    };
    if (html) body.htmlbody = html;
    if (rto) body.reply_to = [{ address: rto }];
    if (meta?.token) body.client_reference = String(meta.token);
    const mh = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, String(v)]));
    if (Object.keys(mh).length) body.mime_headers = mh;
    if (files.length) body.attachments = files.map((a) => ({ name: a.filename, mime_type: a.contentType || 'application/octet-stream', content: Buffer.from(a.content).toString('base64') }));
    await apiFetch(`${zeptoUrl(acc)}/v1.1/email`, { method: 'POST', headers: zeptoAuth(acc), body: JSON.stringify(body) });
    return { provider: 'zeptomail' };
  }

  if (acc.type === 'mailgun') {
    const f = new URLSearchParams();
    f.set('from', acc.from_name ? `${acc.from_name} <${acc.from_email}>` : acc.from_email);
    f.set('to', toList.join(',')); if (ccList.length) f.set('cc', ccList.join(',')); if (bccList.length) f.set('bcc', bccList.join(',')); f.set('subject', subject); f.set('text', text || ' ');
    if (html) f.set('html', html);
    if (rto) f.set('h:Reply-To', rto);
    for (const [k, v] of Object.entries(headers || {})) f.set('h:' + k, String(v));
    f.set('o:tracking', 'no');
    if (meta?.token) f.set('v:token', meta.token);
    const auth = { Authorization: 'Basic ' + Buffer.from('api:' + acc.pass).toString('base64') };
    if (files.length) {
      const fd = new FormData();
      for (const [k, v] of f) fd.append(k, v);
      for (const a of files) fd.append('attachment', new Blob([a.content], { type: a.contentType || 'application/octet-stream' }), a.filename);
      await apiFetch(`${mgUrl(acc)}/v3/${encodeURIComponent(acc.host)}/messages`, { method: 'POST', headers: auth, body: fd });
    } else await apiFetch(`${mgUrl(acc)}/v3/${encodeURIComponent(acc.host)}/messages`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
    return { provider: 'mailgun' };
  }

  if (acc.type === 'ses') {
    const built = await transportFor(acc).sendMail(msg); // builds the raw MIME message
    try {
      await sesClient(acc).send(new SendEmailCommand({ ...(ccList.length || bccList.length || toList.length > 1 ? { Destination: { ToAddresses: toList, CcAddresses: ccList, BccAddresses: bccList } } : {}), Content: { Raw: { Data: built.message } }, ...(meta?.token ? { EmailTags: [{ Name: 'token', Value: meta.token }] } : {}) }));
    } catch (e) {
      const status = e.$metadata?.httpStatusCode || 0;
      throw new ApiError(`${e.name || 'SES error'}: ${e.message}`, status === 400 && /Throttl|Rate/i.test(e.name || '') ? 429 : status);
    }
    return { provider: 'ses' };
  }

  const info = await transportFor(acc).sendMail(msg);
  if (acc.type === 'sink') {
    const file = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.eml`;
    fs.writeFileSync(path.join(outboxDir(), file), info.message);
  }
  return info;
}

export async function verifyAccount(acc) {
  if (acc.type === 'sink') return { ok: true, message: 'Test sink needs no connection. Emails are saved to the Test Outbox.' };
  try {
    if (acc.type === 'sendgrid') {
      await apiFetch(`${sgUrl()}/v3/scopes`, { headers: { Authorization: `Bearer ${acc.pass}` } });
      return { ok: true, message: 'SendGrid API key accepted.' };
    }
    if (acc.type === 'mailgun') {
      await apiFetch(`${mgUrl(acc)}/v3/domains/${encodeURIComponent(acc.host)}`, { headers: { Authorization: 'Basic ' + Buffer.from('api:' + acc.pass).toString('base64') } });
      return { ok: true, message: 'Mailgun domain and API key accepted.' };
    }
    if (acc.type === 'brevo') {
      await apiFetch(`${brevoUrl()}/v3/account`, { headers: brevoAuth(acc) });
      return { ok: true, message: 'Brevo API key accepted. Make sure your sending domain or sender address is verified in Brevo.' };
    }
    if (acc.type === 'zeptomail') {
      // ZeptoMail has no "check my key" call, so send an empty request: a bad token is refused (401/403), a good one only complains about the missing content (400/422)
      try { await apiFetch(`${zeptoUrl(acc)}/v1.1/email`, { method: 'POST', headers: zeptoAuth(acc), body: '{}' }); }
      catch (e) { if (e.responseCode === 400 || e.responseCode === 422) return { ok: true, message: 'Connected: ZeptoMail accepted your token. This check sends no email, so it cannot tell whether your domain is verified. Use “Send a test” to confirm that.' }; throw e; }
      return { ok: true, message: 'ZeptoMail token accepted.' };
    }
    if (acc.type === 'ses') {
      const r = await sesClient(acc).send(new GetAccountCommand({}));
      return { ok: true, message: `Amazon SES connected. ${r.ProductionAccessEnabled === false ? 'Account is still in the SES sandbox — you can only email verified addresses until you request production access.' : 'Production access enabled.'}` };
    }
    const t = nodemailer.createTransport({
      host: acc.host, port: Number(acc.port) || 587, secure: !!acc.secure,
      auth: acc.user ? { user: acc.user, pass: acc.pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000,
    });
    await t.verify();
    return { ok: true, message: 'Connected and signed in successfully.' };
  } catch (e) { return { ok: false, message: friendlyError(e), auth: isAuthError(e) }; }
}

export function isAuthError(e) {
  const m = String(e?.message || e || '');
  return !!(e && (e.code === 'EAUTH' || e.authenticationFailed || e.responseCode === 535 || e.responseCode === 534 || /\b535\b|Invalid login|Username and Password|Incorrect authentication|authentication failed|AUTHENTICATIONFAILED|Invalid credentials|InvalidClientTokenId|SignatureDoesNotMatch|UnrecognizedClient|Sign-in failed|Wrong username or password/i.test(m)));
}

/** The server refused because of this sender or its setup, not because the address is bad: every further send would fail the same way. */
export function isSenderProblem(e) {
  const m = String(e?.response || e?.message || '');
  return /relay(ing)?\b.{0,20}(denied|not permitted|not allowed|prohibited|access)|relay access|authentication (is )?required|must authenticate|not authori[sz]ed to send|sender (address )?(rejected|denied|not)|not (been )?verified|unverified|sandbox|(daily|sending|rate) ?(limit|quota)|5\.7\.(0|57|60)\b/i.test(m);
}
/** A refusal about rules or reputation (spam filter, block list). It says nothing about whether the address exists. */
export const isPolicyRefusal = (e) => isSenderProblem(e) || /\b5\.7\.\d+|block(ed|list)|blacklist|denylist|spam|policy|reputation/i.test(String(e?.response || e?.message || ''));

export function friendlyError(e) {
  const m = String(e.message || e);
  if (isAuthError(e))
    return 'Wrong username or password — the mail server rejected the login. Check both carefully (Gmail, Yahoo and Outlook need an app password; some hosts must have SMTP/IMAP access switched on). Server said: ' + m.replace(/^Sign-in failed\.?\s*/i, '').slice(0, 110);
  if (e.code === 'ENOTFOUND' && !(e instanceof ApiError)) return reachMessage('ENOTFOUND', e.hostname || '') + (e.hostname ? ' Also check the spelling of the server name in the sending account.' : '');
  if (['ESOCKET', 'ECONNECTION', 'ETIMEDOUT'].includes(e.code) && !(e instanceof ApiError))
    return 'Could not reach the mail server (' + (e.code || '') + '). Check host, port and the SSL/TLS setting.';
  return m;
}
