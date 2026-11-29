// Automatic report emails: every month (or week) the client gets a short summary by email, with a link to the full report.
// Works inside the current client workspace.
import { getSetting, setSetting, listWorkspaces, currentWs, get, all } from './db.js';
import { buildReport, rangeFromQuery } from './report.js';
import { sendMail, friendlyError } from './mail.js';
import { newToken, safeJson, esc } from './render.js';

export const DEFAULT = { enabled: false, freq: 'monthly', day: 1, recipients: [], account_id: null, include_link: true, last_period: '', last_sent_at: 0, last_error: '' };
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const isEmail = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(s);
export const getSchedule = () => ({ ...DEFAULT, ...safeJson(getSetting('report_schedule', '{}'), {}) });

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const isoWeekday = (d) => (d.getDay() === 0 ? 7 : d.getDay());
const mondayOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - (isoWeekday(d) - 1));

/** Which period is due today? {key, range} or null when it is not time yet. */
export function duePeriod(s, today = new Date()) {
  if (s.freq === 'weekly') {
    if (isoWeekday(today) < s.day) return null;
    return { key: ymd(mondayOf(today)), range: '7' };
  }
  if (today.getDate() < s.day) return null;
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return { key: `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`, range: 'lastmonth' };
}
/** When will the next automatic email go out? (for the screen) */
export function nextSend(s, today = new Date()) {
  if (!s.enabled) return null;
  const due = duePeriod(s, today);
  if (due && due.key !== s.last_period) return today.getTime();
  if (s.freq === 'weekly') { const m = mondayOf(today); return new Date(m.getFullYear(), m.getMonth(), m.getDate() + 7 + (s.day - 1)).getTime(); }
  return new Date(today.getFullYear(), today.getMonth() + 1, s.day).getTime();
}

export function saveSchedule(body) {
  const cur = getSchedule();
  const freq = body.freq === 'weekly' ? 'weekly' : 'monthly';
  const day = Math.floor(Number(body.day));
  if (freq === 'monthly' && !(day >= 1 && day <= 28)) throw bad('Choose a day of the month between 1 and 28.');
  if (freq === 'weekly' && !(day >= 1 && day <= 7)) throw bad('Choose a day of the week.');
  const recipients = [...new Set((Array.isArray(body.recipients) ? body.recipients : String(body.recipients || '').split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean))];
  if (recipients.length > 10) throw bad('Up to 10 recipients.');
  for (const r of recipients) if (!isEmail(r)) throw bad(`“${r}” does not look like an email address.`);
  const enabled = !!body.enabled;
  if (enabled && !recipients.length) throw bad('Add at least one email address to send the report to.');
  const next = { ...cur, enabled, freq, day, recipients, account_id: Number(body.account_id) || null, include_link: body.include_link !== false };
  // switching it on today must not fire for a period that has already finished: the first email goes out next cycle
  if (enabled && (!cur.enabled || cur.freq !== freq || cur.day !== day)) { const d = duePeriod(next); if (d) next.last_period = d.key; }
  setSetting('report_schedule', JSON.stringify(next));
  return next;
}

const pct = (x) => (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%';
const num = (n) => Number(n || 0).toLocaleString('en');
const day = (ms) => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
function delta(cur, prev, goodUp, has) {
  if (!has) return '';
  const d = (cur - prev) * 100;
  if (Math.abs(d) < 0.05) return '<span style="color:#667085">no change</span>';
  const good = (d > 0) === goodUp;
  return `<span style="color:${good ? '#15803d' : '#b91c1c'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} pts</span>`;
}

/** The email itself: short, readable on a phone, no images required. */
export function buildReportEmail(data, brand, link, label) {
  const c = data.current, p = data.previous, has = p.delivered >= 20 && c.delivered >= 20;
  const kpi = (name, value, sub) => `<td style="width:50%;padding:6px;"><div style="border:1px solid #e4e7ec;border-radius:10px;padding:12px 14px;"><div style="color:#667085;font-size:13px;">${name}</div><div style="font-size:26px;font-weight:bold;line-height:1.2;">${value}</div><div style="font-size:12px;color:#667085;">${sub}</div></div></td>`;
  const top = data.campaigns.slice(0, 5);
  const html = `<div style="background:#f2f4f7;padding:20px 10px;"><div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;padding:26px;font-family:Arial,Helvetica,sans-serif;color:#1c2230;line-height:1.55;">
<div style="font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:#2563eb;font-weight:bold;">Email marketing report</div>
<h1 style="font-size:24px;margin:4px 0 2px;">${esc(brand.client)}</h1><div style="color:#667085;margin-bottom:16px;">${esc(label)}</div>
${brand.note ? `<div style="background:#f4f7ff;border-left:4px solid #2563eb;border-radius:6px;padding:10px 14px;margin-bottom:14px;">${esc(brand.note).replace(/\n/g, '<br>')}</div>` : ''}
${c.sent ? `<table style="width:100%;border-collapse:collapse;"><tr>${kpi('Emails sent', num(c.sent), `${num(c.delivered)} delivered`)}${kpi('Open rate', pct(c.openRate), `${num(c.opens)} opened ${delta(c.openRate, p.openRate, true, has)}`)}</tr><tr>${kpi('Click rate', pct(c.clickRate), `${num(c.clicks)} clicked ${delta(c.clickRate, p.clickRate, true, has)}`)}${kpi('Unsubscribes', num(c.unsubs), `${pct(c.unsubRate)} of delivered`)}</tr></table>
<h2 style="font-size:16px;margin:18px 0 6px;">Highlights</h2><ul style="margin:0;padding-left:20px;">${data.highlights.map((h) => `<li style="margin:4px 0;">${esc(h)}</li>`).join('')}</ul>
${top.length ? `<h2 style="font-size:16px;margin:18px 0 6px;">Campaigns</h2><table style="width:100%;border-collapse:collapse;font-size:14px;"><tr style="color:#667085;text-align:left;"><th style="padding:6px 4px;border-bottom:2px solid #e4e7ec;">Campaign</th><th style="padding:6px 4px;border-bottom:2px solid #e4e7ec;text-align:right;">Sent</th><th style="padding:6px 4px;border-bottom:2px solid #e4e7ec;text-align:right;">Opened</th><th style="padding:6px 4px;border-bottom:2px solid #e4e7ec;text-align:right;">Clicked</th></tr>${top.map((x) => `<tr><td style="padding:7px 4px;border-bottom:1px solid #eef0f4;">${esc(x.name)}</td><td style="padding:7px 4px;border-bottom:1px solid #eef0f4;text-align:right;">${num(x.delivered)}</td><td style="padding:7px 4px;border-bottom:1px solid #eef0f4;text-align:right;">${pct(x.openRate)}</td><td style="padding:7px 4px;border-bottom:1px solid #eef0f4;text-align:right;">${pct(x.clickRate)}</td></tr>`).join('')}</table>` : ''}`
  : '<p>No emails were sent in this period.</p>'}
${link ? `<p style="text-align:center;margin:24px 0 8px;"><a href="${esc(link)}" style="background:#2563eb;color:#fff;text-decoration:none;padding:12px 26px;border-radius:8px;font-weight:bold;display:inline-block;">View the full report</a></p>` : ''}
<div style="color:#667085;font-size:12px;border-top:1px solid #e4e7ec;margin-top:18px;padding-top:12px;">${brand.agency ? `Prepared by ${esc(brand.agency)}. ` : ''}Opens are approximate, because some mail apps load or hide images; clicks are more reliable.</div>
</div></div>`;
  const text = [`EMAIL MARKETING REPORT: ${brand.client}`, label, '', brand.note || '', c.sent ? `Sent ${num(c.sent)} · Delivered ${num(c.delivered)} · Open rate ${pct(c.openRate)} · Click rate ${pct(c.clickRate)} · Unsubscribes ${num(c.unsubs)}` : 'No emails were sent in this period.', '', ...data.highlights.map((h) => '• ' + h), '', link ? `Full report: ${link}` : '', brand.agency ? `Prepared by ${brand.agency}` : ''].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
  return { html, text };
}

function brandOf() {
  return { client: (listWorkspaces().find((w) => w.id === currentWs()) || {}).name || 'Your campaigns', agency: getSetting('agency_name'), note: getSetting('report_note') };
}
function pickAccount(s) {
  if (s.account_id) return get('SELECT * FROM accounts WHERE id=?', s.account_id);
  return get("SELECT * FROM accounts WHERE type<>'sink' AND COALESCE(auth_error,'')='' ORDER BY id LIMIT 1");
}
const monthName = (from) => new Date(from).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** Build and send the report for a period. `baseUrl` is the public web address (for the "view full report" link). */
export async function sendReportNow({ range, to, baseUrl, test = false }) {
  const s = getSchedule();
  const recipients = to && to.length ? to : s.recipients;
  if (!recipients.length) throw bad('Add at least one email address first.');
  const acc = pickAccount(s);
  if (!acc) throw bad('Choose a sending account for the report emails first (a real one, not the test sink).');
  const r = rangeFromQuery({ range });
  const data = buildReport(r.from, r.to), brand = brandOf();
  let link = '';
  if (s.include_link && !/localhost|127\.0\.0\.1/i.test(baseUrl)) {
    let t = getSetting('report_token');
    if (!t) { t = newToken(); setSetting('report_token', t); }
    link = `${baseUrl.replace(/\/$/, '')}/r/${t}`;
  }
  const label = range === 'lastmonth' ? monthName(r.from) : `${day(r.from)} – ${day(r.to)}`;
  const mail = buildReportEmail(data, brand, link, label);
  for (const addr of recipients) await sendMail(acc, { to: addr, subject: `${test ? '[TEST] ' : ''}${brand.client}: your email report for ${label}`, html: mail.html, text: mail.text });
  return { sent: recipients.length, label, link: !!link };
}

/** Called every day by the sender (once per day per client). */
export async function runReportSchedule(baseUrl) {
  const s = getSchedule();
  if (!s.enabled) return false;
  const due = duePeriod(s);
  if (!due || due.key === s.last_period) return false;
  try {
    await sendReportNow({ range: due.range, baseUrl });
    setSetting('report_schedule', JSON.stringify({ ...getSchedule(), last_period: due.key, last_sent_at: Date.now(), last_error: '' }));
    return true;
  } catch (e) {
    setSetting('report_schedule', JSON.stringify({ ...getSchedule(), last_error: friendlyError(e) || e.message }));
    return false;
  }
}
