import nodemailer from 'nodemailer';
import fs from 'node:fs';
import path from 'node:path';
import { SESv2Client, SendEmailCommand, GetAccountCommand } from '@aws-sdk/client-sesv2';
import { outboxDir, currentWs } from './db.js';
const ck = (id) => currentWs() + ':' + id;

export const API_TYPES = ['ses', 'sendgrid', 'mailgun'];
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

async function apiFetch(url, init) {
  let res;
  try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new ApiError('Could not reach the provider: ' + (e.cause?.code || e.message), 0); }
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 400);
    throw new ApiError(`${res.status} ${body}`.trim(), res.status);
  }
  return res;
}

const sgUrl = () => process.env.SENDGRID_API_URL || 'https://api.sendgrid.com';
const mgUrl = (acc) => process.env.MAILGUN_API_URL || (acc.user === 'eu' ? 'https://api.eu.mailgun.net' : 'https://api.mailgun.net');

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

export async function sendMail(acc, { to, subject, html, text, headers, meta }) {
  const msg = { from: fromHeader(acc), to, subject, text, headers: headers || {} };
  if (html) msg.html = html;
  if (acc.reply_to) msg.replyTo = acc.reply_to;

  if (acc.type === 'sendgrid') {
    const body = {
      personalizations: [{ to: [{ email: to }], custom_args: meta?.token ? { token: meta.token } : undefined }],
      from: { email: acc.from_email, ...(acc.from_name ? { name: acc.from_name } : {}) },
      subject,
      content: [{ type: 'text/plain', value: text || ' ' }, ...(html ? [{ type: 'text/html', value: html }] : [])],
      headers: Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k, String(v)])),
      tracking_settings: { click_tracking: { enable: false }, open_tracking: { enable: false }, subscription_tracking: { enable: false } },
    };
    if (acc.reply_to) body.reply_to = { email: acc.reply_to };
    await apiFetch(`${sgUrl()}/v3/mail/send`, { method: 'POST', headers: { Authorization: `Bearer ${acc.pass}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { provider: 'sendgrid' };
  }

  if (acc.type === 'mailgun') {
    const f = new URLSearchParams();
    f.set('from', acc.from_name ? `${acc.from_name} <${acc.from_email}>` : acc.from_email);
    f.set('to', to); f.set('subject', subject); f.set('text', text || ' ');
    if (html) f.set('html', html);
    if (acc.reply_to) f.set('h:Reply-To', acc.reply_to);
    for (const [k, v] of Object.entries(headers || {})) f.set('h:' + k, String(v));
    f.set('o:tracking', 'no');
    if (meta?.token) f.set('v:token', meta.token);
    await apiFetch(`${mgUrl(acc)}/v3/${encodeURIComponent(acc.host)}/messages`, { method: 'POST', headers: { Authorization: 'Basic ' + Buffer.from('api:' + acc.pass).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' }, body: f });
    return { provider: 'mailgun' };
  }

  if (acc.type === 'ses') {
    const built = await transportFor(acc).sendMail(msg); // builds the raw MIME message
    try {
      await sesClient(acc).send(new SendEmailCommand({ Content: { Raw: { Data: built.message } }, ...(meta?.token ? { EmailTags: [{ Name: 'token', Value: meta.token }] } : {}) }));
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

export function friendlyError(e) {
  const m = String(e.message || e);
  if (isAuthError(e))
    return 'Wrong username or password — the mail server rejected the login. Check both carefully (Gmail, Yahoo and Outlook need an app password; some hosts must have SMTP/IMAP access switched on). Server said: ' + m.replace(/^Sign-in failed\.?\s*/i, '').slice(0, 110);
  if (['ESOCKET', 'ECONNECTION', 'ETIMEDOUT', 'ENOTFOUND'].includes(e.code) && !(e instanceof ApiError))
    return 'Could not reach the mail server (' + (e.code || '') + '). Check host, port and the SSL/TLS setting.';
  return m;
}
