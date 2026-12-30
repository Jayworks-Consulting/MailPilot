import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ImapFlow, simpleParser } from './lib/lazy.js';
import { keyInfo, exportKey } from './lib/secrets.js';
import { aiSettings, saveAiConfig, listModels, writeHelp } from './lib/ai.js';
import { inRoot, sealSecret, sealStoredSecrets, sealBackupFiles, db, all, get, run, tx, now, getSetting, setSetting, suppress, unsuppress, outboxDir, closeAllDbs, maintenance, DATA_DIR, activeWorkspaces, currentWs, inWorkspace, workspaceExists, listWorkspaces, createWorkspace, updateWorkspace, updateWorkspaceMeta, deleteWorkspace, workspaceDb, breathe, cached } from './lib/db.js';
import { checkDomain, verifyMany } from './lib/deliverability.js';
import { scanAll, applyBounce } from './lib/bounces.js';
import { checkTargets } from './lib/blocklist.js';
import { notifyKinds, saveNotifyKinds, campaignDefaults, saveCampaignDefaults, bccSettings, saveBcc, bccInvalid } from './lib/prefs.js';
import { healthReport, delivSettings, saveDelivSettings, rememberDomain, rememberBlocklist, weeklyTrend, unengagedSql } from './lib/delivhealth.js';
import { discover } from './lib/autoconfig.js';
import { checkImages, fixImages } from './lib/imagecare.js';
import { popList, popGet, popTest } from './lib/pop3.js';
import { segmentContacts, segmentCount, validateRules } from './lib/segments.js';
import { spamScore } from './lib/spam.js';
import { buildReport, rangeFromQuery, eventCounts } from './lib/report.js';
import { buildAnalytics } from './lib/analytics.js';
import { buildSearch, normSubject, snippetOf, hasAttachmentIn, unsubscribeOf, inlineImages, addrList, rawMessage, prefsOf, setPrefs, wantsSentCopy } from './lib/inbox.js';
import { lookupIp, geoEnabled, geoStatus, startDownload, removeGeo, setGeoEnabled, ipBytes } from './lib/geo.js';
import { contentHash, approvalState, approvalRounds, requestApproval, manualApprove, markSeen, hasUnseen, decide } from './lib/approvals.js';
import { approvalPage } from './lib/approvalPage.js';
import net from 'node:net';
import { enroll, fireTrigger, addTags, removeTags, tagList, cleanSteps, cleanConfig, triggersOf, configOf, enrollExisting, automationStats, runDateTriggers, cleanFlow, compileFlow, decompileSteps, remapEnrollments, remapMessages } from './lib/automations.js';
import { emit } from './lib/bus.js';
import { getSchedule, saveSchedule, nextSend, sendReportNow } from './lib/reportSchedule.js';
import { portalData, portalPage } from './lib/portal.js';
import { route as v1Route, hashKey, newKey, keyWs } from './lib/apiV1.js';
import { deliverEvent, cleanHook, hookOut, newSecret, sendTest, EVENTS as HOOK_EVENTS } from './lib/webhooks.js';
import { onEvent } from './lib/bus.js';
import { clientIp as clientIpOf, isLocalRequest, parseUA } from './lib/netutil.js';
import { replyOf, checkReply, cleanReply } from './lib/reply.js';
import { parseAddresses, senderFor, checkFrom, parseHeaders } from './lib/sender.js';
import { historyItems, textsOf, surveysOf } from './lib/history.js';
import { backupArchive, backupStatus, startBackups, BACKUP_DIR } from './lib/backup.js';
import { restoreArchive } from './lib/restore.js';
import { operatorDenied, emailInList, parseEmailList, accessFor, cleanAccess, ADMIN_ONLY_MESSAGE } from './lib/roles.js';
import { describe as describeAction, targetName, record as recordActivity, recent as recentActivity, prune as pruneActivity } from './lib/activity.js';
import { sendingState, isPaused, resumeSending } from './lib/clientguard.js';
import { scoreSubject, ideasFor, detectGoal, clientInsights, sendCoach, brandName } from './lib/coach.js';
import * as tfa from './lib/twofactor.js';
import { atRisk, stoppedBySoft } from './lib/softbounce.js';
import * as texts from './lib/texts.js';
import { handlers as apiHandlers } from './lib/apiV1.js';
import { listInsights } from './lib/listinsights.js';
import { checkLinks } from './lib/linkcheck.js';
import { providerReport } from './lib/provreport.js';
import { bulkSenderRules } from './lib/bulkrules.js';
import { runWatch, watchState, setWatch } from './lib/domainwatch.js';
import { renderPage, pageStyle, savePageStyle, samplePage, brandNow, FONTS as PAGE_FONTS } from './lib/pagestyle.js';
import { t as tr, pageLang, dirOf, languageSetting, saveLanguage, languageList } from './lib/i18n.js';
import { recentTransactional } from './lib/transactional.js';
import { archiveSettings, saveArchiveSettings, messageEmail, archivePage, archiveIndex, archiveFeed } from './lib/archive.js';
import { privacySettings, privacyView, savePrivacy, checkEmail, captchaHtml, captchaOn, captchaToken, verifyCaptcha, recordConsent, recordConfirmation, preferenceLists, savePreferences, exportData, eraseContact } from './lib/privacy.js';
import { TEMPLATES as SURVEY_TEMPLATES, getSurvey, createSurvey, updateSurvey, setSurveyStatus, deleteSurvey, scaleOf, isValidAnswer, hasFirstQuestion, validateSubmission, saveSubmission, myAnswers, cleanSurvey, cleanTheme as cleanSurveyTheme, tooManyAnonymous, results as surveyResults, exportCsv as surveyCsv, responseCount as surveyResponses, sentCount as surveySent, publicLink, expandSurveyTags, previewBlock as surveyEmailBlock, notOpen as surveysNotOpen, QTYPES as SURVEY_QTYPES } from './lib/surveys.js';
import * as SP from './lib/surveypage.js';
import { buildEmail, analyze, newToken, SAMPLE_CONTACT, safeJson, esc, htmlToText, utmOf, footerSettings, cleanFooter, frameSettings, cleanFrame, SOCIALS } from './lib/render.js';
import { unfilled, abVerdict } from './public/copychecks.js';
// Ready-made wording has [notes] to replace; nothing goes out while one is left in.
const needFilled = (...texts) => { const gap = unfilled(...texts); need(!gap, `Replace ${gap} with your own words first.`); };
import { sendMail, verifyAccount, dropTransport, friendlyError, fromHeader } from './lib/mail.js';
import { sendTimeInfo, onAuthFailure, clearAuthError, recheckAccount, startWorker, startCampaign, notifyOwner, resolveAudience, enrollInAutomations, baseUrl, delayMs, warmupDay, warmupCap, effectiveCap, sentToday } from './lib/worker.js';

const PORT = Number(process.env.PORT) || 3417;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MASK = '••••••••';

// ---------- helpers ----------
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type + (type.startsWith('text') || type === 'application/json' ? '; charset=utf-8' : ''), 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const readBody = (req, max = 30e6) => new Promise((resolve, reject) => {   // pages anyone can reach pass a small limit
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});
/** Did another website send this? An Origin that cannot be read (browsers send "null") counts as another website. */
function crossOrigin(req) {
  const o = req.headers.origin;
  if (!o) return false;
  try { return new URL(o).host !== req.headers.host; } catch { return true; }
}
const readBinary = (req, max) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('That file is too large to restore here.'), { status: 413 })); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});
const isEmail = (s) => /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[A-Za-z]{2,}$/.test(s);
/** A JSON body that should be an object. Anything else ("null", a number, broken JSON) counts as empty. */
const jsonBody = (raw) => { const v = safeJson(raw, {}); return v && typeof v === 'object' ? v : {}; };
/** A programming, database or file error: logged, never shown, because the text can name tables and folders. */
const internalError = (e) => !e.status && !e.friendly && !e.cause && (e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError || e instanceof SyntaxError || e.code === 'ERR_SQLITE_ERROR' || !!(e.syscall && e.path));
const publicError = (e) => !internalError(e) ? e.message || 'Server error' : /UNIQUE constraint/.test(e.message) ? 'That already exists.' : 'Something went wrong. Please check what you entered and try again.';
const cleanAccount = (a) => ({ ...a, pass: a.pass ? MASK : '', warmup_day: warmupDay(a), warmup_cap: warmupCap(a), effective_cap: effectiveCap(a), sent_today: sentToday(a.id) });

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch;
    } else if (ch === '"' && !cur.trim()) { q = true; cur = ''; }   // a stray quote inside a value (5" pipe) is just a character
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows.map((r) => r.map((c) => c.replace(/^'(?=[=+\-@])/, '')));   // the guard csvCell adds comes off again
}
// A value starting with = + - or @ is run as a formula by spreadsheets, and anyone can type one into a signup form.
const csvCell = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().-]+$/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
const snake = (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** What an import may do with the people in the file. Everything but "add" and "new" leaves new people out of your contacts. */
export const IMPORT_MODES = {
  add: 'Add new people and update the ones already here',
  new: 'Add new people only, leave existing people untouched',
  overwrite: 'Add new people and replace the details of existing people with the file',
  unsubscribe: 'Unsubscribe everyone in the file (from the chosen list, or from everything)',
  blocklist: 'Block everyone in the file: never email them again',
  remove: 'Remove everyone in the file from the chosen list',
};
const ROLLBACK = new Error('dry run');

const IMPORT_BATCH = 300;   // rows saved between two chances to answer other requests
async function importContacts({ csv, listId, newListName, tags, mode = 'add', dryRun = false }) {
  mode = Object.prototype.hasOwnProperty.call(IMPORT_MODES, mode) ? mode : 'add';
  const rows = parseCSV(String(csv ?? ''));
  need(rows.length, 'No rows found. Paste a list of emails or a CSV with an "email" column.');
  let header = null;
  if (!rows[0].some((c) => c.includes('@'))) header = rows.shift().map(snake);
  const firstRow = header ? 2 : 1;
  const col = (names) => header ? header.findIndex((h) => names.includes(h)) : -1;
  let ie = header ? col(['email', 'e_mail', 'email_address', 'emailaddress', 'mail']) : -1;
  need(!header || ie >= 0, 'Could not find an "email" column in the header row.');
  const ifn = col(['first_name', 'firstname', 'fname', 'first', 'given_name']);
  const iln = col(['last_name', 'lastname', 'lname', 'last', 'surname', 'family_name']);
  const iname = col(['name', 'full_name', 'fullname']);
  const itags = col(['tags', 'tag']);
  const iphone = col(['phone', 'mobile', 'phone_number', 'phonenumber', 'cell', 'whatsapp', 'telephone']);
  const istatus = col(['status', 'email_status', 'subscription_status']);   // a file from MailPilot or another tool says who already said no
  const ADDED_BY_US = ['status', 'signed_up_from', 'agreed_at', 'agreed_from_address'];   // columns of our own export, not details about the person
  const used = new Set([ie, ifn, iln, iname, itags, iphone]);
  const changesPeople = ['add', 'new', 'overwrite'].includes(mode);
  need(mode !== 'remove' || listId, 'Pick the list to remove these people from.');
  need(!listId || get('SELECT id FROM lists WHERE id=?', Number(listId)), 'That list no longer exists.');
  const res = { mode, dryRun: !!dryRun, rows: rows.length, added: 0, updated: 0, invalid: 0, duplicates: 0, skippedUnsubscribed: 0, skippedExisting: 0, suppressed: 0, blocked: 0, unsubscribed: 0, blocklisted: 0, removed: 0, notFound: 0, blockedSamples: [], invalidSamples: [], problems: [] };
  const problem = (row, email, reason) => { if (res.problems.length < 1000) res.problems.push({ row, email, reason }); };
  const priv = privacySettings();
  // asked row by row, so someone who unsubscribes while a long import runs is not added back
  const blockedBefore = (email) => !!get('SELECT 1 x FROM suppressions WHERE email=?', email);
  const seen = new Set();
  const touched = [], tagEvents = [];
  let lid = listId ? Number(listId) : null;
  if (changesPeople && !lid && newListName && !dryRun) {    // a list of that name is used, not doubled
    lid = get('SELECT id FROM lists WHERE LOWER(name)=LOWER(?)', String(newListName).trim())?.id
      || Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', String(newListName).trim(), now()).lastInsertRowid);
  }
  const importRow = (r, n) => {
        const rowNo = n + firstRow;
        let email = (header ? r[ie] : r.find((c) => c.includes('@')) ?? r[0] ?? '').trim().toLowerCase();
        const m = email.match(/<([^>]+)>/); if (m) email = m[1];
        if (!isEmail(email)) { res.invalid++; if (res.invalidSamples.length < 5) res.invalidSamples.push(email || '(blank)'); problem(rowNo, email, 'Not a valid email address'); return; }
        if (seen.has(email)) { res.duplicates++; problem(rowNo, email, 'Appears more than once in the file'); return; }
        seen.add(email);
        const ex = get('SELECT * FROM contacts WHERE email=?', email);

        // ---- modes that act on people already known
        if (mode === 'unsubscribe') {
          if (!ex) { res.notFound++; problem(rowNo, email, 'Not in your contacts'); return; }
          if (lid) { run('INSERT OR IGNORE INTO list_optouts(contact_id,list_id,at) VALUES(?,?,?)', ex.id, lid, now()); res.unsubscribed++; return; }
          if (ex.status === 'subscribed') run("UPDATE contacts SET status='unsubscribed' WHERE id=?", ex.id);
          suppress(email, 'unsubscribe'); res.unsubscribed++; return;
        }
        if (mode === 'blocklist') {
          if (blockedBefore(email)) { res.suppressed++; problem(rowNo, email, 'Already blocked'); return; }
          suppress(email, 'blocked by import');
          if (ex && ex.status === 'subscribed') run("UPDATE contacts SET status='unsubscribed' WHERE id=?", ex.id);
          res.blocklisted++; return;
        }
        if (mode === 'remove') {
          if (!ex) { res.notFound++; problem(rowNo, email, 'Not in your contacts'); return; }
          const had = run('DELETE FROM list_members WHERE list_id=? AND contact_id=?', lid, ex.id).changes;
          if (had) res.removed++; else { res.notFound++; problem(rowNo, email, 'Was not on this list'); }
          return;
        }

        // ---- modes that add people
        const said = istatus >= 0 ? (r[istatus] || '').trim().toLowerCase() : '';
        const gone = /^(unsubscribed|opted[ _-]?out)$/.test(said) ? 'unsubscribed' : /^(bounced|hard[ _-]?bounced?|cleaned|complained|complaint|spam)$/.test(said) ? 'bounced' : '';
        if (blockedBefore(email)) { res.suppressed++; problem(rowNo, email, 'Unsubscribed or bounced before, never re-added'); return; }
        if (!checkEmail(email, priv).ok) { res.blocked++; if (res.blockedSamples.length < 5) res.blockedSamples.push(email); problem(rowNo, email, 'Blocked by your signup protection rules'); return; }
        if (ex && mode === 'new') {
          res.skippedExisting++; problem(rowNo, email, 'Already in your contacts (left untouched)');
          if (lid && ex.status === 'subscribed') { run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', lid, ex.id); touched.push(ex.id); }
          return;
        }
        let fn = ifn >= 0 ? (r[ifn] || '').trim() : '', ln = iln >= 0 ? (r[iln] || '').trim() : '';
        if (iname >= 0 && !fn && !ln) { const parts = (r[iname] || '').trim().split(/\s+/); fn = parts.shift() || ''; ln = parts.join(' '); }
        const phone = iphone >= 0 ? texts.normalizePhone(r[iphone], texts.textSettings().country) : '';          // a number only; being on the list does not mean they agreed to texts
        const fields = {};
        if (header) header.forEach((h, i) => { if (!used.has(i) && h && !(header.includes('signed_up_from') && ADDED_BY_US.includes(h)) && !(i === istatus && gone) && (r[i] || '').trim()) fields[h] = r[i].trim(); });
        const rowTags = [tags, itags >= 0 ? r[itags] : ''].filter(Boolean).join(',').split(/[,;|]/).map((t) => t.trim()).filter(Boolean);
        let cid;
        if (ex) {
          cid = ex.id;
          const over = mode === 'overwrite';
          const mf = over ? fields : { ...safeJson(ex.fields, {}), ...fields };
          const mt = over ? [...new Set(rowTags)].join(',') : [...new Set([...(ex.tags || '').split(',').map((t) => t.trim()).filter(Boolean), ...rowTags])].join(',');
          { const had = new Set(tagList(ex.tags).map((t) => t.toLowerCase())); for (const t of rowTags) if (!had.has(t.toLowerCase())) tagEvents.push([ex.id, t]); }
          run('UPDATE contacts SET first_name=?, last_name=?, fields=?, tags=? WHERE id=?', over ? fn : fn || ex.first_name, over ? ln : ln || ex.last_name, JSON.stringify(mf), mt, cid);
          if (phone && (over || !ex.phone)) run('UPDATE contacts SET phone=? WHERE id=?', phone, cid);
          res.updated++;
          if (ex.status !== 'subscribed') { res.skippedUnsubscribed++; problem(rowNo, email, 'Details updated, but not added to the list: this person unsubscribed'); return; }
        } else {
          cid = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,tags,created_at) VALUES(?,?,?,?,?,?)',
            email, fn, ln, JSON.stringify(fields), [...new Set(rowTags)].join(','), now()).lastInsertRowid);
          if (phone) run('UPDATE contacts SET phone=? WHERE id=?', phone, cid);
          res.added++;
          for (const t of new Set(rowTags)) tagEvents.push([cid, t]);
        }
        if (gone) {                         // never email someone the file marks as unsubscribed or bounced
          run('UPDATE contacts SET status=? WHERE id=?', gone, cid);
          suppress(email, gone === 'bounced' ? 'bounce' : 'unsubscribe');
          res.skippedUnsubscribed++; problem(rowNo, email, `Marked as ${gone} in the file, so they will not be emailed`);
          return;
        }
        if (changesPeople && (lid || dryRun)) { if (lid) run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', lid, cid); touched.push(cid); }
  };
  for (let from = 0; from < rows.length; from += IMPORT_BATCH) {
    if (from) await breathe();
    try {
      tx(() => {
        rows.slice(from, from + IMPORT_BATCH).forEach((r, i) => importRow(r, from + i));
        if (dryRun) throw ROLLBACK;     // look, don't touch: the batch is undone
      });
    } catch (e) { if (e !== ROLLBACK) throw e; }
  }
  if (dryRun) { res.problems = res.problems.slice(0, 1000); return res; }
  for (let from = 0; lid && from < touched.length; from += IMPORT_BATCH) { await breathe(); enrollInAutomations(lid, touched.slice(from, from + IMPORT_BATCH)); }
  for (let from = 0; from < tagEvents.length; from += IMPORT_BATCH) {
    await breathe();
    for (const [cid, t] of tagEvents.slice(from, from + IMPORT_BATCH)) { emit('tag_added', { contact_id: cid, tag: t }); fireTrigger('tag_added', cid, { tag: t }); }
  }
  res.listId = lid;
  return res;
}

// the numbers of one campaign, or of all of them at once (id left out): three passes however many campaigns there are
function campaignStatsFor(id) {
  const one = id === undefined ? [] : [id], only = (none) => (one.length ? 'WHERE campaign_id=?' : none);
  const msgs = new Map(), evs = new Map();
  for (const r of all(`SELECT campaign_id c, status, variant, COUNT(*) n FROM messages ${only('WHERE campaign_id IS NOT NULL')} GROUP BY 1, 2, 3`, ...one)) (msgs.get(r.c) || msgs.set(r.c, []).get(r.c)).push(r);
  for (const r of all(`SELECT campaign_id c, type, COUNT(DISTINCT message_id) n FROM events ${only('')} GROUP BY 1, 2`, ...one)) evs.set(`${r.c}:${r.type}`, r.n);
  return (cid) => {
    const rows = msgs.get(Number(cid)) || [], ev = (type) => evs.get(`${Number(cid)}:${type}`) || 0;
    const count = (...st) => rows.reduce((t, r) => (st.includes(r.status) ? t + r.n : t), 0);
    const sentOf = (v) => rows.reduce((t, r) => (r.status === 'sent' && r.variant === v ? t + r.n : t), 0);
    const stats = {
      total: rows.reduce((t, r) => t + r.n, 0), queued: count('queued', 'held'), held: count('held'), sent: count('sent'), failed: count('failed'), bounced: count('bounced'),
      opens: ev('open'), clicks: ev('click'), unsubs: ev('unsub'), complaints: ev('complaint'),
    };
    const variants = {}, split = rows.some((r) => r.variant === 'B');   // without a B version every open belongs to A
    for (const v of ['A', 'B']) {
      const sent = sentOf(v);
      if (!sent) continue;
      variants[v] = { sent, opens: split ? get("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type='open' AND m.variant=?", cid, v).n : stats.opens };
    }
    stats.variants = variants;
    return stats;
  };
}
const campaignStats = (id) => campaignStatsFor(id)(id);

// ---------- IMAP inbox ----------
async function withImap(acc, fn) {
  if (!acc.imap_host) throw new Error('This account has no incoming (IMAP) server set. Add one in Settings.');
  const client = new (ImapFlow())({
    host: acc.imap_host, port: acc.imap_port || 993, secure: !!acc.imap_secure,
    auth: { user: acc.user, pass: acc.pass }, logger: false,
  });
  client.on('error', () => {});
  await client.connect();
  try { return await fn(client); } finally { await client.logout().catch(() => {}); }
}

// ---------- routes ----------
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });
const need = (v, msg) => { if (!v) { const e = new Error(msg); e.status = 400; throw e; } return v; };
/** The JSON a request sent. Anything that is not a JSON object or list is the sender's mistake, not a server error. */
function parseBody(raw) {
  if (!raw.trim()) return {};
  let b; try { b = JSON.parse(raw); } catch { b = null; }
  return need(b && typeof b === 'object' && b, 'That request could not be read. Send it as JSON.');
}
// errors that only happen when a field has the wrong type or points at something that is not there
const BAD_INPUT = /is not a function|cannot be bound|constraint failed|datatype mismatch|Cannot read properties of|must be of type/;

// settings
route('GET', '/api/settings', () => ({
  base_url: baseUrl(), company_address: getSetting('company_address'), alert_email: getSetting('alert_email'), data_dir: DATA_DIR, port: PORT,
}));
// the unsubscribe footer added to every marketing email: the wording of the link, whether your address shows, how it looks
route('GET', '/api/page-style', () => ({ style: pageStyle(), brand: brandNow(), fonts: Object.keys(PAGE_FONTS) }));
route('PUT', '/api/page-style', ({ body }) => ({ style: savePageStyle(body), brand: brandNow(), fonts: Object.keys(PAGE_FONTS) }));
route('POST', '/api/page-style/preview', ({ body }) => ({ html: samplePage(body, languageSetting() === 'auto' ? 'en' : languageSetting()) }));
route('GET', '/api/language', () => ({ value: languageSetting(), languages: languageList() }));
route('PUT', '/api/language', ({ body }) => { try { saveLanguage(body.value); } catch (e) { throw Object.assign(new Error(e.message), { status: 400 }); } return { value: languageSetting(), languages: languageList() }; });
route('GET', '/api/footer', () => footerSettings());
route('PUT', '/api/footer', ({ body }) => { const f = cleanFooter({ ...footerSettings(), ...body }); setSetting('footer_style', JSON.stringify(f)); return f; });
// the header and footer details of every email: what is in them, and the sample you see while you edit
const brandForFrame = () => { const b = safeJson(getSetting('brand_kit', '{}'), {}); return { name: b.name || '', logo_url: b.logo_url || '' }; };
route('GET', '/api/email-frame', () => ({ frame: frameSettings(), footer: footerSettings(), brand: brandForFrame(), address: getSetting('company_address'), socials: SOCIALS }));
route('PUT', '/api/email-frame', ({ body }) => {
  const frame = cleanFrame({ header: { ...frameSettings().header, ...(body.header || {}) }, footer: { ...frameSettings().footer, ...(body.footer || {}), social: { ...frameSettings().footer.social, ...(body.footer?.social || {}) } } });
  setSetting('email_frame', JSON.stringify(frame));
  if (body.unsubscribe) setSetting('footer_style', JSON.stringify(cleanFooter({ ...footerSettings(), ...body.unsubscribe })));
  return { frame, footer: footerSettings() };
});
route('POST', '/api/email-frame/preview', ({ body }) => {
  const frame = cleanFrame({ header: body.header, footer: body.footer }), fs = cleanFooter({ ...footerSettings(), ...(body.unsubscribe || {}) });
  const sample = '<div style="max-width:560px;margin:0 auto;padding:8px 20px;font-family:Arial,sans-serif;color:#1f2937;line-height:1.6"><h2 style="margin:0 0 8px">Your email content goes here</h2><p>This is a sample paragraph so you can see how the top and the bottom of your emails will look around your message.</p><p style="text-align:center"><a href="#" style="background:#2563eb;color:#fff;padding:10px 22px;border-radius:6px;text-decoration:none;display:inline-block">A button</a></p></div>';
  const tpl = { mode: 'html', subject: 's', html: `<html><body>${sample}</body></html>`, show_header: body.show_header, show_footer: body.show_footer };
  const built = buildEmail(tpl, SAMPLE_CONTACT, { preview: true, address: getSetting('company_address') || 'Your business name, street, city', frame: { frame, footer: fs } });
  return { html: built.html };
});
// which alerts are emailed, and where
route('GET', '/api/notifications', () => ({ alert_email: getSetting('alert_email'), kinds: notifyKinds() }));
route('PUT', '/api/notifications', ({ body }) => {
  if (body.alert_email !== undefined) { const e = String(body.alert_email).trim(); need(!e || isEmail(e), 'That email address does not look right.'); setSetting('alert_email', e); }
  if (body.kinds) saveNotifyKinds(body.kinds);
  return { alert_email: getSetting('alert_email'), kinds: notifyKinds() };
});
route('POST', '/api/notifications/test', async () => {
  const to = getSetting('alert_email');
  if (!to) return { ok: false, message: 'Type your email address and save first.' };
  const acc = get("SELECT * FROM accounts WHERE type<>'sink' AND COALESCE(auth_error,'')='' ORDER BY id LIMIT 1");
  if (!acc) return { ok: false, message: 'Connect a working sending account first. Alerts are sent from one of your accounts.' };
  try { await sendMail(acc, { to, subject: 'MailPilot: test alert', text: 'This is a test. If you can read it, alerts will reach you here.' }); return { ok: true, message: `Test sent to ${to}` }; }
  catch (e) { return { ok: false, message: 'Could not send: ' + friendlyError(e) }; }
});
// what a new campaign starts with
route('GET', '/api/bcc', () => ({ ...bccSettings(), last_error: safeJson(getSetting('bcc_last_error', 'null'), null) }));
route('PUT', '/api/bcc', ({ body }) => {
  need(!bccInvalid(body?.emails).length, `“${bccInvalid(body.emails)[0]}” is not a valid email address.`);
  need(!body?.enabled || String(Array.isArray(body.emails) ? body.emails.join('') : body.emails || '').trim(), 'Add at least one email address to receive the copies.');
  return saveBcc(body);
});
route('GET', '/api/defaults', () => campaignDefaults());
route('PUT', '/api/defaults', ({ body }) => saveCampaignDefaults(body, (id) => !!get('SELECT 1 x FROM accounts WHERE id=?', id)));
// facts for "About" and for asking someone for help (no passwords, no contact details)
route('GET', '/api/diagnostics', ({ allowed }) => {
  const live = listWorkspaces().filter((w) => !w.archived && canSee(allowed, w.id)), fmt = (sec) => { const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60); return d ? `${d} day${d > 1 ? 's' : ''} ${h} h` : h ? `${h} h ${m} min` : `${m} min`; };
  let contacts = 0, queued = 0, sent24 = 0, bytes = 0;
  for (const w of live) {
    const d = workspaceDb(w.id), n = (sql, ...p) => d.prepare(sql).get(...p).n;
    contacts += n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"); queued += n("SELECT COUNT(*) n FROM messages WHERE status IN ('queued','held')"); sent24 += n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>?", Date.now() - 86400000);
    try { const dir = w.id === 1 ? DATA_DIR : path.join(DATA_DIR, 'workspaces', String(w.id)); for (const f of fs.readdirSync(dir)) if (/^mailpilot\.db/.test(f)) bytes += fs.statSync(path.join(dir, f)).size; } catch { /* a missing file is just not counted */ }
  }
  let ver = ''; try { ver = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'package.json'), 'utf8')).version; } catch { /* unknown */ }
  const url = baseUrl(), bk = backupStatus();
  return { source_url: SOURCE_URL, version: ver || 'unknown', node: process.version, platform: `${process.platform} ${process.arch}`, uptime: fmt(process.uptime()), data_dir: DATA_DIR, data_mb: Math.max(0.1, Math.round(bytes / 1048576 * 10) / 10), clients: live.length, contacts, queued, sent_24h: sent24, public_url: url, public_ok: !/localhost|127\.0\.0\.1|\[::1\]/i.test(url), protected: !!(adminHash() || googleOn()), encrypted: !!keyInfo()?.on, backup_last: bk?.last_day || '', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone };
});
route('PUT', '/api/settings', ({ body }) => {
  for (const k of ['base_url', 'company_address', 'alert_email']) need(body[k] === undefined || typeof body[k] === 'string', 'That setting must be text.');
  if (body.base_url !== undefined) setSetting('base_url', body.base_url.trim().replace(/\/$/, ''));
  if (body.company_address !== undefined) setSetting('company_address', body.company_address.trim());
  if (body.alert_email !== undefined) setSetting('alert_email', body.alert_email.trim());
  return { ok: true };
});

// accounts
route('GET', '/api/alerts', () => [...(isPaused() ? [{ kind: 'sending_paused', level: 'error', name: 'Sending is paused', message: sendingState().reason, at: sendingState().at }] : []), ...all("SELECT id, name, auth_error, auth_error_at, in_error FROM accounts WHERE COALESCE(auth_error,'')<>'' OR COALESCE(in_error,'')<>''")
  .flatMap((a) => [a.auth_error && { account_id: a.id, name: a.name, level: 'error', message: a.auth_error, at: a.auth_error_at }, a.in_error && { account_id: a.id, name: a.name, level: 'warn', message: 'Incoming mail: ' + a.in_error }]).filter(Boolean)]);
// ---------- surveys (the admin side) ----------
route('GET', '/api/surveys/templates', () => ({ templates: SURVEY_TEMPLATES, types: Object.fromEntries(Object.entries(SURVEY_QTYPES).map(([k, v]) => [k, { label: v.label, options: !!v.options }])), brand: brandKit() }));
// the live preview in the editor: drawn from what is on screen, saved nowhere
route('POST', '/api/surveys/preview', ({ body }) => {
  const c = cleanSurvey(body.survey || {}), s = { ...c, id: Number(body.id) || 0, status: 'open', questions: c.questions.map((q, i) => ({ ...q, id: q.id || -(i + 1) })) };
  return { page: SP.fullPage({ s, brand: brandKit(), action: '#', preview: true }), email: surveyEmailBlock(s, baseUrl()) };
});
route('GET', '/api/surveys', () => all('SELECT * FROM surveys ORDER BY id DESC').map((s) => ({ ...s, choices: safeJson(s.choices, []), responses: surveyResponses(s.id), sent: surveySent(s.id) })));
route('POST', '/api/surveys', ({ body }) => {
  const t = body.template ? need(SURVEY_TEMPLATES.find((x) => x.key === body.template), 'Unknown template.') : {};
  return { id: createSurvey({ ...t, ...body, name: body.name || t.name }) };
});
route('GET', '/api/surveys/:id', ({ params }) => {
  const s = need(getSurvey(params.id), 'Survey not found');
  return { ...s, tag: `{{survey_${s.id}}}`, public_url: publicLink(baseUrl(), s.id), responses: surveyResponses(s.id), scale: scaleOf(s), preview: expandSurveyTags(`{{survey_${s.id}}}`, { base: baseUrl(), preview: true }) };
});
route('PUT', '/api/surveys/:id', ({ params, body }) => { updateSurvey(params.id, body); return { ok: true }; });
route('POST', '/api/surveys/:id/status', ({ params, body }) => { setSurveyStatus(params.id, body.status); return { ok: true }; });
route('DELETE', '/api/surveys/:id', ({ params }) => { need(getSurvey(params.id), 'Survey not found'); deleteSurvey(params.id); return { ok: true }; });
route('GET', '/api/surveys/:id/results', ({ params, query }) => need(surveyResults(params.id, { days: Number(query.days) || 0, group: String(query.group || '') }), 'Survey not found'));
route('GET', '/api/surveys/:id/export', ({ params }) => { const csv = need(surveyCsv(params.id), 'Survey not found'); return { __raw: csv, type: 'text/csv', filename: `survey-${params.id}-answers.csv` }; });
// ---------- the email coach: advice on the subject line, and on who is about to get the email ----------
route('POST', '/api/coach/subject', ({ body }) => {
  const text = body.mode === 'text' ? String(body.text || '') : htmlToText(String(body.html || ''));
  const r = scoreSubject(String(body.subject || '').slice(0, 400), { preheader: String(body.preheader || '').slice(0, 400), body: text.slice(0, 20000) });
  const goal = ideasFor(String(body.goal || '') || detectGoal(body.subject, text.slice(0, 3000)), brandName());
  return { ...r, ...goal };
});
route('GET', '/api/coach/history', () => clientInsights());

// writing help from whichever AI service the owner set up (lib/ai.js)
route('GET', '/api/ai', () => aiSettings());
route('PUT', '/api/ai', ({ body }) => { saveAiConfig(body); return aiSettings(); });
route('POST', '/api/ai/models', ({ body }) => listModels(body.provider));
route('POST', '/api/ai/write', ({ body }) => writeHelp({ ...body, text: body.mode === 'html' ? htmlToText(String(body.html || '')) : String(body.text || '') }));
route('GET', '/api/campaigns/:id/coach', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  return { tips: sendCoach(resolveAudience(c.audience), { hasAb: !!c.subject_b }) };
});
route('GET', '/api/sending', () => sendingState());
route('POST', '/api/sending/resume', ({ actor }) => { need(isPaused(), 'Sending is not paused.'); resumeSending(actor); return { ok: true }; });
route('GET', '/api/activity', ({ query }) => ({ rows: recentActivity({ ws: Number(query.client) || 0, limit: Number(query.limit) || 200, before: Number(query.before) || 0 }), clients: listWorkspaces().map((w) => ({ id: w.id, name: w.name })) }));
route('GET', '/api/activity/export', () => {
  const cell = (v) => { const t = String(v ?? '').replace(/"/g, '""'); return `"${/^[=+\-@\t\r]/.test(t) ? "'" + t : t}"`; };    // a spreadsheet must never run a cell as a formula
  const lines = recentActivity({ limit: 1000 }).map((r) => [new Date(r.at).toISOString(), r.client, r.who, r.role, r.action, r.detail].map(cell).join(','));
  return { __raw: ['When,Client,Who,Role,What,Detail', ...lines].join('\r\n'), type: 'text/csv', filename: 'mailpilot-activity.csv' };
});
route('GET', '/api/accounts', () => all('SELECT * FROM accounts ORDER BY id').map(cleanAccount));
const accFields = ['name', 'type', 'host', 'port', 'secure', 'user', 'pass', 'from_name', 'from_email', 'from_extra', 'reply_to', 'imap_host', 'imap_port', 'imap_secure', 'per_minute', 'daily_limit', 'warmup', 'in_type'];
route('POST', '/api/accounts', ({ body }) => {
  need(body.name, 'Give the account a name.');
  parseAddresses(body.from_extra);
  const type = body.type || 'smtp';
  need(['smtp', 'sink', 'sendgrid', 'brevo', 'zeptomail', 'mailgun', 'ses'].includes(type), 'Choose what kind of sending account this is.');
  if (type !== 'sink') need(isEmail(body.from_email || ''), 'Enter a valid "From" email address.');
  const row = { ...body, type };
  const given = accFields.filter((f) => row[f] !== undefined && row[f] !== null);
  const vals = given.map((f) => (typeof row[f] === 'boolean' ? +row[f] : f === 'pass' ? sealSecret(row[f]) : row[f]));
  const r = run(`INSERT INTO accounts(${[...given, 'created_at'].join(',')}) VALUES(${[...given, 'created_at'].map(() => '?').join(',')})`, ...vals, now());
  if (body.warmup) run('UPDATE accounts SET warmup_start=? WHERE id=?', now(), r.lastInsertRowid);
  return cleanAccount(get('SELECT * FROM accounts WHERE id=?', r.lastInsertRowid));
});
route('PUT', '/api/accounts/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM accounts WHERE id=?', params.id), 'Not found');
  if (body.pass === MASK || body.pass === undefined) body.pass = cur.pass;
  if (body.from_extra !== undefined) parseAddresses(body.from_extra);
  const vals = accFields.map((f) => (body[f] === undefined ? cur[f] : typeof body[f] === 'boolean' ? +body[f] : f === 'pass' ? sealSecret(body[f]) : body[f])).map((v, i) => (accFields[i] === 'pass' && body.pass === undefined ? sealSecret(v) : v));
  run(`UPDATE accounts SET ${accFields.map((f) => f + '=?').join(',')} WHERE id=?`, ...vals, params.id);
  if (body.warmup && !cur.warmup) run('UPDATE accounts SET warmup_start=? WHERE id=?', now(), params.id);
  dropTransport(Number(params.id));
  if (['host', 'port', 'user', 'pass', 'secure'].some((k) => body[k] !== undefined && String(body[k]) !== String(cur[k]))) recheckAccount(Number(params.id)).catch(() => {});
  return { ok: true };
});
route('DELETE', '/api/accounts/:id', ({ params }) => {
  const busy = all("SELECT name FROM campaigns WHERE account_id=? AND status IN ('sending','paused')", params.id);
  need(!busy.length, `“${busy[0]?.name}” is still being sent from this account. Let it finish or stop it first.`);
  tx(() => {   // the next account added gets this number again, so nothing may keep pointing at it
    for (const table of ['campaigns', 'automations', 'forms']) run(`UPDATE ${table} SET account_id=NULL WHERE account_id=?${table === 'campaigns' ? " AND status<>'sent'" : ''}`, params.id);
    run("UPDATE messages SET status='failed', error='Sending account was deleted' WHERE account_id=? AND status='queued'", params.id);
    run('DELETE FROM inbox_snooze WHERE account_id=?', params.id);
    run('DELETE FROM accounts WHERE id=?', params.id);
  });
  dropTransport(Number(params.id));
  return { ok: true };
});
route('POST', '/api/accounts/discover', async ({ body }) => discover(body.email));
route('POST', '/api/accounts/:id/test', async ({ params }) => {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', params.id), 'Not found');
  const out = await verifyAccount(acc);
  if (acc.type === 'sink') return out;
  if (out.ok) clearAuthError(acc.id); else if (out.auth) onAuthFailure(acc, out.message);
  if (out.ok && acc.type === 'smtp' && acc.imap_host) {
    const kind = acc.in_type === 'pop3' ? 'POP3' : 'IMAP';
    try {
      if (acc.in_type === 'pop3') await popTest(acc); else await withImap(acc, async () => {});
      run("UPDATE accounts SET in_error='' WHERE id=?", acc.id);
      out.message += ` Incoming mail (${kind}) also works.`;
    } catch (e) {
      const msg = friendlyError(e);
      run('UPDATE accounts SET in_error=? WHERE id=?', msg, acc.id);
      out.ok = false; out.incoming_failed = true; out.message = `Sending works, but incoming mail (${kind}) failed: ${msg}`;
    }
  }
  return out;
});

// lists
route('GET', '/api/lists', () => all(`SELECT l.*, (SELECT COUNT(*) FROM list_members lm JOIN contacts c ON c.id=lm.contact_id WHERE lm.list_id=l.id AND c.status='subscribed' AND NOT EXISTS (SELECT 1 FROM list_optouts o WHERE o.contact_id=lm.contact_id AND o.list_id=l.id)) AS subscribed, (SELECT COUNT(*) FROM list_optouts o WHERE o.list_id=l.id) AS optouts,
  (SELECT COUNT(*) FROM list_members lm WHERE lm.list_id=l.id) AS total FROM lists l ORDER BY l.name`));
// a list name must be filled in, short, and different from every other list
function listName(raw, exceptId = 0) {
  const name = String(raw || '').trim().replace(/\s+/g, ' ');
  need(name, 'Type a name for the list.');
  need(name.length <= 80, 'Please keep the list name under 80 characters.');
  const same = get('SELECT id FROM lists WHERE LOWER(name)=LOWER(?) AND id<>?', name, Number(exceptId) || 0);
  if (same) { const e = new Error(`You already have a list called “${name}”.`); e.status = 409; throw e; }
  return name;
}
route('GET', '/api/lists/:id/insights', ({ params, query }) => { need(get('SELECT id FROM lists WHERE id=?', params.id), 'That list no longer exists.'); return listInsights(Number(params.id), Number(query.days) || 90); });
route('GET', '/api/import/modes', () => IMPORT_MODES);
route('POST', '/api/lists', ({ body }) => ({ id: Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', listName(body.name), now()).lastInsertRowid) }));
route('PUT', '/api/lists/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM lists WHERE id=?', params.id), 'That list no longer exists.');
  const name = body.name === undefined ? cur.name : listName(body.name, params.id);
  run('UPDATE lists SET name=?, public=?, public_name=?, public_about=? WHERE id=?', name, body.public === undefined ? cur.public : (body.public ? 1 : 0),
    body.public_name === undefined ? cur.public_name : String(body.public_name).trim().slice(0, 80), body.public_about === undefined ? cur.public_about : String(body.public_about).trim().slice(0, 300), params.id);
  return { ok: true };
});
route('GET', '/api/privacy', () => privacyView());
route('PUT', '/api/privacy', ({ body }) => savePrivacy(body));
// deleting a list never deletes the people in it
// a campaign that has not finished must not lose the list or segment it points at: an exclusion that vanished would email the excluded people
const inUse = (key, id) => [...all("SELECT name, audience FROM campaigns WHERE status<>'sent' AND COALESCE(status,'')<>'cancelled'"), ...all("SELECT name, audience FROM text_campaigns WHERE status<>'sent' AND COALESCE(status,'')<>'cancelled'")]
  .filter((c) => (safeJson(c.audience, {})[key] || []).map(Number).includes(Number(id))).map((c) => `“${c.name}”`);
const mustBeFree = (names, what) => need(!names.length, `This ${what} is used by ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and others' : ''}. Take it out of the audience there first.`);
/** Does anything in these rules, steps or settings point at list `id`? */
const pointsAtList = (v, id) => !!v && typeof v === 'object' && (Number(v.list_id) === id
  || (v.type === 'list' && (Number(v.add) === id || Number(v.remove) === id))
  || (['in_list', 'not_in_list'].some((k) => v.type === k || v.field === k || v.kind === k) && Number(v.id) === id)
  || Object.values(v).some((x) => pointsAtList(x, id)));
route('DELETE', '/api/lists/:id', ({ params }) => {
  const id = Number(params.id);
  mustBeFree(inUse('excludeLists', id), 'list');
  const used = [
    ...all('SELECT name FROM forms WHERE list_id=?', id).map((f) => `the form “${f.name}”`),
    ...all('SELECT * FROM automations').filter((a) => Number(a.trigger_list_id) === id || pointsAtList(safeJson(a.steps, []), id) || pointsAtList(safeJson(a.config, {}), id)).map((a) => `the automation “${a.name}”`),
    ...all('SELECT name, rules FROM segments').filter((g) => pointsAtList(safeJson(g.rules, []), id)).map((g) => `the segment “${g.name}”`),
  ];
  need(!used.length, `This list is used by ${used.slice(0, 3).join(', ')}${used.length > 3 ? ' and others' : ''}. Change that first, or merge the list into another one.`);
  const n = get('SELECT COUNT(*) n FROM list_members WHERE list_id=?', id).n;
  tx(() => {
    // the next list made gets this number again, so no campaign may keep pointing at it
    for (const table of ['campaigns', 'text_campaigns']) for (const c of all(`SELECT id, audience FROM ${table}`)) {
      const aud = safeJson(c.audience, {});
      let changed = false;
      for (const k of ['lists', 'excludeLists']) if (Array.isArray(aud[k]) && aud[k].map(Number).includes(id)) { aud[k] = aud[k].filter((x) => Number(x) !== id); changed = true; }
      if (changed) run(`UPDATE ${table} SET audience=? WHERE id=?`, JSON.stringify(aud), c.id);
    }
    run('DELETE FROM lists WHERE id=?', id);
  });
  return { ok: true, people: n };
});
// merge one list into another: everyone moves across, the old list goes away, and forms / automations / campaigns that used it now use the other one
route('POST', '/api/lists/:id/merge', ({ params, body }) => {
  const from = Number(params.id), into = Number(body.into);
  need(from && into && from !== into, 'Choose a different list to merge into.');
  const a = need(get('SELECT * FROM lists WHERE id=?', from), 'That list no longer exists.'), b = need(get('SELECT * FROM lists WHERE id=?', into), 'The list to merge into no longer exists.');
  let moved = 0;
  tx(() => {
    // someone who opted out of the old list stays opted out, unless they are already on the other one in their own right
    run('INSERT OR IGNORE INTO list_optouts(contact_id,list_id,at) SELECT contact_id, ?, at FROM list_optouts WHERE list_id=? AND contact_id NOT IN (SELECT contact_id FROM list_members WHERE list_id=?)', into, from, into);
    moved = get('SELECT COUNT(*) n FROM list_members WHERE list_id=? AND contact_id NOT IN (SELECT contact_id FROM list_members WHERE list_id=?)', from, into).n;
    run('INSERT OR IGNORE INTO list_members(list_id,contact_id) SELECT ?, contact_id FROM list_members WHERE list_id=?', into, from);
    run('UPDATE forms SET list_id=? WHERE list_id=?', into, from);
    run('UPDATE automations SET trigger_list_id=? WHERE trigger_list_id=?', into, from);
    const swap = (ids) => [...new Set(ids.map((x) => (Number(x) === from ? into : x)))];
    for (const table of ['campaigns', 'text_campaigns']) for (const c of all(`SELECT id, audience FROM ${table}`)) {
      const aud = safeJson(c.audience, {}); let changed = false;
      for (const k of ['lists', 'excludeLists']) if (Array.isArray(aud[k]) && aud[k].map(Number).includes(from)) { aud[k] = swap(aud[k]); changed = true; }
      if (changed) run(`UPDATE ${table} SET audience=? WHERE id=?`, JSON.stringify(aud), c.id);
    }
    // triggers, goals, list steps and conditions in automations, and segment rules
    const repoint = (v) => {
      if (!v || typeof v !== 'object') return v;
      for (const x of Object.values(v)) repoint(x);
      if (Number(v.list_id) === from) v.list_id = into;
      if (v.type === 'list') for (const k of ['add', 'remove']) if (Number(v[k]) === from) v[k] = into;
      if ((v.type === 'in_list' || v.type === 'not_in_list' || v.field === 'in_list' || v.field === 'not_in_list' || v.kind === 'in_list') && Number(v.id) === from) v.id = into;
      return v;
    };
    for (const a of all('SELECT id, steps, config FROM automations')) run('UPDATE automations SET steps=?, config=? WHERE id=?', JSON.stringify(repoint(safeJson(a.steps, []))), JSON.stringify(repoint(safeJson(a.config, {}))), a.id);
    for (const g of all('SELECT id, rules FROM segments')) run('UPDATE segments SET rules=? WHERE id=?', JSON.stringify(repoint(safeJson(g.rules, []))), g.id);
    run('DELETE FROM lists WHERE id=?', from);
  });
  return { ok: true, moved, from: a.name, into: b.name };
});

// contacts
/** Engagement over the last 90 days: opens (up to 10) + 3 x clicks (up to 10), so 0 to 40. */
function engagement(contactId) {
  const since = Date.now() - 90 * 86400000;
  const q = (t) => get('SELECT COUNT(DISTINCT message_id) n FROM events WHERE contact_id=? AND type=? AND created_at>=?', contactId, t, since).n;
  const opens = q('open'), clicks = q('click');
  return { opens, clicks, score: Math.min(10, opens) + 3 * Math.min(10, clicks) };
}
function contactWhere(q) {
  const where = ['1=1'], p = [];
  if (q.q) { where.push("(c.email LIKE ? ESCAPE '\\' OR c.first_name LIKE ? ESCAPE '\\' OR c.last_name LIKE ? ESCAPE '\\' OR c.tags LIKE ? ESCAPE '\\')"); const s = `%${String(q.q).replace(/[\\%_]/g, '\\$&')}%`; p.push(s, s, s, s); }   // _ and % are ordinary characters in a search
  if (q.list) { where.push('c.id IN (SELECT contact_id FROM list_members WHERE list_id=?)'); p.push(q.list); }
  if (q.status) { where.push('c.status=?'); p.push(q.status); }
  if (q.country) { where.push('c.country=?'); p.push(String(q.country).toUpperCase().slice(0, 2)); }
  if (q.tag) { where.push("(c.tags LIKE ? AND (',' || REPLACE(LOWER(c.tags), ', ', ',') || ',') LIKE ?)"); p.push(`%${q.tag}%`, `%,${String(q.tag).trim().toLowerCase()},%`); }
  return { where: where.join(' AND '), p };
}
const CONTACT_SORTS = { oldest: 'c.id ASC', email: 'LOWER(c.email) ASC', name: "(CASE WHEN TRIM(c.first_name||c.last_name)='' THEN 1 ELSE 0 END), LOWER(TRIM(c.first_name||' '||c.last_name)) ASC, LOWER(c.email) ASC" };
route('GET', '/api/contacts', ({ query }) => {
  const { where, p } = contactWhere(query);
  const limit = Math.min(Math.max(Math.floor(Number(query.limit)) || 50, 1), 500), offset = (Math.min(Math.max(Math.floor(Number(query.page)) || 1, 1), 1e7) - 1) * limit;
  const total = get(`SELECT COUNT(*) n FROM contacts c WHERE ${where}`, ...p).n;
  const since = Date.now() - 90 * 86400000;
  const byScore = query.sort === 'score';
  // sorting by score adds up everyone's opens and clicks in one pass: asking per contact took many seconds on a large list
  const scores = `LEFT JOIN (SELECT contact_id, MIN(10, COUNT(DISTINCT CASE WHEN type='open' THEN message_id END)) + 3 * MIN(10, COUNT(DISTINCT CASE WHEN type='click' THEN message_id END)) AS s
    FROM events WHERE type IN ('open','click') AND created_at>=? GROUP BY contact_id) es ON es.contact_id=c.id`;
  const rows = all(`SELECT c.*, (SELECT group_concat(list_id) FROM list_members WHERE contact_id=c.id) AS list_ids FROM contacts c ${byScore ? scores : ''} WHERE ${where}
    ORDER BY ${byScore ? 'COALESCE(es.s,0) DESC, c.id DESC' : (CONTACT_SORTS[query.sort] || 'c.id DESC')} LIMIT ? OFFSET ?`, ...(byScore ? [since] : []), ...p, limit, offset);
  return { total, rows: rows.map((r) => ({ ...r, fields: safeJson(r.fields, {}), list_ids: r.list_ids ? r.list_ids.split(',').map(Number) : [], score: engagement(r.id).score })) };
});
const cleanPhone = (v) => { const s = String(v ?? '').trim(); if (!s) return ''; const p = texts.normalizePhone(s, texts.textSettings().country); need(p, 'That phone number does not look right. Write it with the country code, like +2348012345678.'); return p; };
/** The lists a contact is to be on: checked before anything is written, so a list deleted in another tab cannot leave a half-saved contact. */
const listIdsOf = (v) => {
  need(Array.isArray(v), 'Choose lists from the menu.');
  const ids = [...new Set(v.map(Number))];
  need(ids.every((l) => get('SELECT 1 x FROM lists WHERE id=?', l || 0)), 'One of those lists no longer exists. Reload the page and try again.');
  return ids;
};
route('POST', '/api/contacts', ({ body }) => {
  const email = (body.email || '').trim().toLowerCase();
  need(isEmail(email), 'That email address does not look valid.');
  if (get('SELECT 1 x FROM contacts WHERE email=?', email)) { const e = new Error('That contact already exists.'); e.status = 409; throw e; }
  const phone = cleanPhone(body.phone), lists = body.list_ids == null ? [] : listIdsOf(body.list_ids);
  const id = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,tags,phone,created_at) VALUES(?,?,?,?,?,?,?)',
    email, body.first_name || '', body.last_name || '', JSON.stringify(body.fields || {}), body.tags || '', phone, now()).lastInsertRowid);
  for (const l of lists) run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', l, id);
  for (const l of lists) enrollInAutomations(l, [id]);
  for (const t of tagList(body.tags)) { emit('tag_added', { contact_id: id, tag: t }); fireTrigger('tag_added', id, { tag: t }); }
  emit('subscribed', { contact_id: id, email, source: 'manual' });
  return { id };
});
route('PUT', '/api/contacts/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM contacts WHERE id=?', params.id), 'Not found');
  need(!body.status || body.status === cur.status || ['subscribed', 'unsubscribed', 'bounced', 'pending'].includes(body.status), 'Unknown status.');
  if (body.phone !== undefined) cleanPhone(body.phone);                     // refuse a bad number before anything is saved
  const lists = body.list_ids ? listIdsOf(body.list_ids) : null;
  run('UPDATE contacts SET first_name=?, last_name=?, fields=?, tags=?, status=? WHERE id=?',
    body.first_name ?? cur.first_name, body.last_name ?? cur.last_name, JSON.stringify(body.fields ?? safeJson(cur.fields, {})), body.tags ?? cur.tags, body.status ?? cur.status, params.id);
  { const had = new Set(tagList(cur.tags).map((t) => t.toLowerCase())); for (const t of tagList(body.tags ?? cur.tags)) if (!had.has(t.toLowerCase())) { emit('tag_added', { contact_id: Number(params.id), tag: t }); fireTrigger('tag_added', Number(params.id), { tag: t }); } }
  if (body.notes !== undefined) run('UPDATE contacts SET notes=? WHERE id=?', String(body.notes).slice(0, 5000), params.id);
  if (body.phone !== undefined) { const p = cleanPhone(body.phone); if (p !== (cur.phone || '')) { run("UPDATE contacts SET phone=?, sms_status=CASE WHEN ?='' THEN 'none' ELSE sms_status END, wa_status=CASE WHEN ?='' THEN 'none' ELSE wa_status END WHERE id=?", p, p, p, params.id); } }
  if (body.status && body.status !== cur.status) { if (body.status === 'subscribed') unsuppress(cur.email); else suppress(cur.email, body.status === 'bounced' ? 'bounce' : 'unsubscribe'); }
  if (lists) {
    const before = new Set(all('SELECT list_id FROM list_members WHERE contact_id=?', params.id).map((r) => r.list_id));
    run('DELETE FROM list_members WHERE contact_id=?', params.id);
    for (const l of lists) { run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', l, params.id); if (!before.has(l)) enrollInAutomations(l, [Number(params.id)]); }
  }
  return { ok: true };
});
route('GET', '/api/contacts/:id/profile', ({ params }) => {
  const c = need(get('SELECT * FROM contacts WHERE id=?', params.id), 'Not found');
  const lists = all('SELECT l.id, l.name FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=?', c.id);
  const items = [];
  for (const m of all(`SELECT m.status, m.sent_at, m.created_at, m.error, k.name camp, a.name auto FROM messages m LEFT JOIN campaigns k ON k.id=m.campaign_id LEFT JOIN automations a ON a.id=m.automation_id WHERE m.contact_id=? ORDER BY m.id DESC LIMIT 80`, c.id)) {
    const what = m.camp ? `“${m.camp}”` : m.auto ? `automation “${m.auto}”` : 'an email';
    items.push({ t: m.sent_at || m.created_at, kind: m.status, text: m.status === 'sent' ? `Received ${what}` : m.status === 'bounced' ? `Bounced: ${what}` : m.status === 'failed' ? `Could not deliver ${what}${m.error ? ' (' + String(m.error).slice(0, 80) + ')' : ''}` : m.status === 'queued' ? `Waiting to receive ${what}` : `${m.status}: ${what}` });
  }
  for (const e of all(`SELECT e.type, e.created_at, l.url, k.name camp FROM events e LEFT JOIN links l ON l.id=e.link_id LEFT JOIN campaigns k ON k.id=e.campaign_id WHERE e.contact_id=? ORDER BY e.id DESC LIMIT 120`, c.id)) {
    items.push({ t: e.created_at, kind: e.type, text: e.type === 'open' ? `Opened ${e.camp ? '“' + e.camp + '”' : 'an email'}` : e.type === 'click' ? `Clicked ${e.url || 'a link'}` : e.type === 'unsub' ? 'Unsubscribed' : e.type === 'complaint' ? 'Marked as spam' : e.type });
  }
  items.push(...historyItems(c));
  items.push({ t: c.created_at, kind: 'joined', text: `Added to MailPilot${c.source ? ` (${c.source})` : ''}` });
  items.sort((a, b) => (b.t || 0) - (a.t || 0));
  const eng = engagement(c.id);
  return {
    stats: { ...eng, sent: get("SELECT COUNT(*) n FROM messages WHERE contact_id=? AND status='sent'", c.id).n, last_open: get("SELECT MAX(created_at) t FROM events WHERE contact_id=? AND type='open'", c.id).t },
    lists, timeline: items.slice(0, 100),
    automations: all(`SELECT a.name, e.status, e.step_index, e.ended_reason FROM enrollments e JOIN automations a ON a.id=e.automation_id WHERE e.contact_id=?`, c.id),
  };
});
// Their data, as a file (for a "what do you hold about me?" request)
route('GET', '/api/contacts/:id/export', ({ params }) => {
  const c = need(get('SELECT * FROM contacts WHERE id=?', params.id), 'Not found');
  const data = {
    exported_at: new Date().toISOString(),
    contact: { email: c.email, first_name: c.first_name, last_name: c.last_name, status: c.status, tags: tagList(c.tags), fields: safeJson(c.fields, {}), notes: c.notes || '', source: c.source || '', added_at: new Date(c.created_at).toISOString() },
    texts: { phone: c.phone || null, sms: c.sms_status || 'none', whatsapp: c.wa_status || 'none', agreed_at: c.text_consent_at ? new Date(c.text_consent_at).toISOString() : null, agreed_how: c.text_consent_source || null, received: textsOf(c).reverse().map((m) => ({ channel: m.channel, status: m.status, sent: m.sent_at ? new Date(m.sent_at).toISOString() : null, message: m.body })) },
    survey_answers: surveysOf(c).reverse().map((r) => ({ survey: r.survey, at: new Date(r.at).toISOString(), answers: r.answers })),
    lists: all('SELECT l.name FROM list_members lm JOIN lists l ON l.id=lm.list_id WHERE lm.contact_id=?', c.id).map((r) => r.name),
    emails_received: all(`SELECT m.status, m.sent_at, k.name campaign, k.subject, a.name automation FROM messages m LEFT JOIN campaigns k ON k.id=m.campaign_id LEFT JOIN automations a ON a.id=m.automation_id WHERE m.contact_id=? ORDER BY m.id`, c.id).map((r) => ({ ...r, sent_at: r.sent_at ? new Date(r.sent_at).toISOString() : null })),
    activity: all(`SELECT e.type, e.created_at, l.url FROM events e LEFT JOIN links l ON l.id=e.link_id WHERE e.contact_id=? ORDER BY e.id`, c.id).map((r) => ({ type: r.type, at: new Date(r.created_at).toISOString(), link: r.url || undefined })),
  };
  return { __raw: JSON.stringify(data, null, 2), type: 'application/json', filename: `contact-${c.id}-data.json` };
});
// Erase everything about a person. By default their address stays on the do-not-email list, so they cannot be re-added by accident.
route('POST', '/api/contacts/:id/erase', ({ params, body }) => {
  need(get('SELECT 1 x FROM contacts WHERE id=?', params.id), 'Not found');
  const r = eraseContact(Number(params.id), { keepBlock: body.keep_block !== false });
  emit('erased', { email: r.email });
  return { ok: true, removed: r.removed, blocked: r.blocked };
});
route('GET', '/api/tags', () => {
  const m = new Map();
  for (const r of all("SELECT tags FROM contacts WHERE tags<>''")) for (const t of tagList(r.tags)) { const k = t.toLowerCase(), e = m.get(k) || { tag: t, count: 0 }; e.count++; m.set(k, e); }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
});
route('POST', '/api/tags/rename', ({ body }) => {
  const from = String(body.from || '').trim().toLowerCase(), to = String(body.to || '').trim();
  need(from && to, 'Type the current and the new name.');
  let n = 0;
  for (const r of all('SELECT id, tags FROM contacts WHERE LOWER(tags) LIKE ?', `%${from}%`)) {
    const list = tagList(r.tags);
    if (!list.some((t) => t.toLowerCase() === from)) continue;
    const seen = new Set(), next = [];
    for (const t of list.map((x) => (x.toLowerCase() === from ? to : x))) if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); next.push(t); }
    run('UPDATE contacts SET tags=? WHERE id=?', next.join(','), r.id); n++;
  }
  return { changed: n };
});
route('POST', '/api/tags/delete', ({ body }) => {
  const t = String(body.tag || '').trim().toLowerCase(); need(t, 'Which tag?');
  let n = 0;
  for (const r of all('SELECT id, tags FROM contacts WHERE LOWER(tags) LIKE ?', `%${t}%`)) { const list = tagList(r.tags); if (list.some((x) => x.toLowerCase() === t)) { run('UPDATE contacts SET tags=? WHERE id=?', list.filter((x) => x.toLowerCase() !== t).join(','), r.id); n++; } }
  return { changed: n };
});
route('POST', '/api/contacts/import', ({ body }) => importContacts(body));
route('POST', '/api/contacts/bulk', ({ body }) => {
  let ids = body.ids;
  if (body.all) { const { where, p } = contactWhere(body.filter || {}); ids = all(`SELECT c.id FROM contacts c WHERE ${where}`, ...p).map((r) => r.id); } // "select everyone matching", across all pages
  ids = need(Array.isArray(ids) && ids.length ? ids.map(Number).filter(Boolean) : null, 'Select at least one contact.');
  const chunks = []; for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
  const each = (fn) => chunks.forEach((c) => fn(c, c.map(() => '?').join(',')));
  let listId = Number(body.listId) || 0, out = {};
  switch (body.action) {
    case 'delete': tx(() => each((c, ph) => run(`DELETE FROM contacts WHERE id IN (${ph})`, ...c))); break;
    case 'unsubscribe': tx(() => each((c, ph) => { run(`UPDATE contacts SET status='unsubscribed' WHERE id IN (${ph})`, ...c); all(`SELECT email FROM contacts WHERE id IN (${ph})`, ...c).forEach((r) => suppress(r.email, 'unsubscribe')); })); break;
    case 'resubscribe': tx(() => each((c, ph) => { run(`UPDATE contacts SET status='subscribed' WHERE id IN (${ph})`, ...c); all(`SELECT email FROM contacts WHERE id IN (${ph})`, ...c).forEach((r) => unsuppress(r.email)); })); break;
    case 'addList': case 'moveList': {
      if (!listId && body.newListName) { listId = Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', listName(body.newListName), now()).lastInsertRowid); out.created = true; }
      need(listId && get('SELECT 1 x FROM lists WHERE id=?', listId), 'Choose a list, or type a name for a new one.');
      tx(() => { for (const i of ids) run('INSERT OR IGNORE INTO list_members(list_id,contact_id) SELECT ?, id FROM contacts WHERE id=?', listId, i); if (body.action === 'moveList' && Number(body.fromList) && Number(body.fromList) !== listId) each((c, ph) => run(`DELETE FROM list_members WHERE list_id=? AND contact_id IN (${ph})`, Number(body.fromList), ...c)); });
      enrollInAutomations(listId, ids); out.listId = listId; break;
    }
    case 'removeList': need(listId, 'Choose a list.'); tx(() => each((c, ph) => run(`DELETE FROM list_members WHERE list_id=? AND contact_id IN (${ph})`, listId, ...c))); break;
    case 'addTag': need(String(body.tag || '').trim(), 'Type the tag.'); tx(() => { for (const i of ids) addTags(i, [body.tag]); }); break;
    case 'removeTag': need(String(body.tag || '').trim(), 'Type the tag.'); tx(() => { for (const i of ids) removeTags(i, [body.tag]); }); break;
    default: need(false, 'Unknown action');
  }
  return { ok: true, count: ids.length, ...out };
});
route('GET', '/api/contacts/export', ({ query }) => {
  const { where, p } = contactWhere(query);
  const rows = all(`SELECT c.* FROM contacts c WHERE ${where} ORDER BY c.id`, ...p);
  const keys = [...new Set(rows.flatMap((r) => Object.keys(safeJson(r.fields, {}))))];
  const lines = [['email', 'first_name', 'last_name', 'status', 'tags', 'country', 'region', 'city', 'signed_up_from', 'agreed_at', 'agreed_from_address', ...keys].map(csvCell).join(',')];
  for (const r of rows) { const f = safeJson(r.fields, {}); lines.push([r.email, r.first_name, r.last_name, r.status, r.tags, r.country, r.region, r.city, r.origin, r.consent_at ? new Date(r.consent_at).toISOString() : '', r.consent_ip || '', ...keys.map((k) => f[k])].map(csvCell).join(',')); }
  return { __raw: lines.join('\r\n'), type: 'text/csv', filename: 'contacts.csv' };
});

// templates
const tplOut = (t) => ({ ...t, starred: !!t.starred, uses: t.uses || 0, preheader: t.preheader || '', category: t.category || '', description: t.description || '' });
const TPL_COLS = ['name', 'mode', 'subject', 'preheader', 'html', 'text', 'category', 'description', 'starred'];
function tplVals(body, cur = {}) {
  const pick = (k) => (body[k] === undefined ? cur[k] : body[k]);
  const str = (k, max) => String(pick(k) ?? '').slice(0, max);
  const name = need(str('name', 120).trim(), 'Give the template a name.');
  const html = str('html', 1.5e6), text = str('text', 3e5);
  return { name, mode: pick('mode') === 'text' ? 'text' : 'html', subject: str('subject', 300), preheader: str('preheader', 300), html, text, category: str('category', 40).trim(), description: str('description', 200).trim(), starred: +!!pick('starred') };
}
route('GET', '/api/templates', () => all('SELECT * FROM templates ORDER BY id DESC').map(tplOut));
route('POST', '/api/templates', ({ body }) => {
  need(get('SELECT COUNT(*) n FROM templates').n < 500, 'You have 500 templates. Delete some you no longer use.');
  const v = tplVals(body);
  return { id: Number(run(`INSERT INTO templates(${TPL_COLS.join(',')},created_at,updated_at) VALUES(${TPL_COLS.map(() => '?').join(',')},?,?)`, ...TPL_COLS.map((k) => v[k]), now(), now()).lastInsertRowid) };
});
route('PUT', '/api/templates/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM templates WHERE id=?', params.id), 'Not found');
  const v = tplVals(body, cur);
  run(`UPDATE templates SET ${TPL_COLS.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`, ...TPL_COLS.map((k) => v[k]), now(), params.id);
  return { ok: true };
});
route('DELETE', '/api/templates/:id', ({ params }) => { run('DELETE FROM templates WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/templates/:id/duplicate', ({ params }) => {
  const t = need(get('SELECT * FROM templates WHERE id=?', params.id), 'Not found');
  const v = tplVals({ name: String(t.name).slice(0, 108) + ' (copy)', starred: 0 }, t);
  return { id: Number(run(`INSERT INTO templates(${TPL_COLS.join(',')},created_at,updated_at) VALUES(${TPL_COLS.map(() => '?').join(',')},?,?)`, ...TPL_COLS.map((k) => v[k]), now(), now()).lastInsertRowid) };
});
route('POST', '/api/templates/:id/use', ({ params }) => { run('UPDATE templates SET uses=COALESCE(uses,0)+1, last_used=? WHERE id=?', now(), params.id); return { ok: true }; });
// the brand (name, colour, logo, website, sender) the template gallery is built with: one per client
const brandKit = () => {
  const w = listWorkspaces().find((x) => x.id === currentWs()), saved = safeJson(getSetting('brand_kit', '{}'), {});
  return { name: saved.name || (w && w.id !== 1 ? w.name : 'Your Company'), color: saved.color || w?.color || '#2563eb', logo_url: saved.logo_url || '', website: saved.website || '', sender: saved.sender || 'The Team' };
};
route('GET', '/api/brand', () => brandKit());
route('PUT', '/api/brand', ({ body }) => {
  const url = (v, what) => { const x = String(v || '').trim().slice(0, 500); need(!x || /^https?:\/\/[^\s"'<>]+$/i.test(x), `The ${what} must start with https://`); return x; };
  const color = String(body.color || '').trim(); need(/^#[0-9a-f]{6}$/i.test(color), 'Choose a colour.');
  setSetting('brand_kit', JSON.stringify({ name: String(body.name || '').trim().slice(0, 80), color: color.toLowerCase(), logo_url: url(body.logo_url, 'logo address'), website: url(body.website, 'website address'), sender: String(body.sender || '').trim().slice(0, 80) }));
  return brandKit();
});

// ---------- attachments ----------
const BLOCKED_FILES = /\.(exe|bat|cmd|com|scr|pif|js|jse|vbs|vbe|wsf|msi|jar|ps1|lnk|dll|reg|hta|cpl|msc|sh|apk)$/i;
const MAX_FILE = 10e6, MAX_TOTAL = 20e6;
const safeType = (t) => (/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(String(t || '')) ? String(t) : 'application/octet-stream');
const safeName = (n) => String(n || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 120) || 'file';
function checkFile(name, size) {
  need(size > 0, 'That file is empty.');
  need(!BLOCKED_FILES.test(name), 'Programs and scripts (like .exe or .js) cannot be attached: mail providers block them.');
  need(size <= MAX_FILE, 'That file is over 10 MB. Link to it instead of attaching it.');
}
/** Files sent along in one request (not stored): [{name,type,data(base64)}] */
function decodeUploads(list) {
  if (!Array.isArray(list) || !list.length) return [];
  need(list.length <= 5, 'You can attach up to 5 files.');
  let total = 0;
  return list.map((f) => {
    const buf = Buffer.from(String(f.data || ''), 'base64'), name = safeName(f.name);
    checkFile(name, buf.length); total += buf.length; need(total <= MAX_TOTAL, 'The attachments are over 20 MB in total.');
    return { filename: name, contentType: safeType(f.type), content: buf };
  });
}
const storedFiles = (scope, ownerId) => all('SELECT name,type,data FROM attachments WHERE scope=? AND owner_id=? ORDER BY id', scope, ownerId).map((r) => ({ filename: r.name, contentType: r.type || 'application/octet-stream', content: Buffer.from(r.data) }));
route('GET', '/api/attachments', ({ query }) => all('SELECT id,name,type,size,created_at FROM attachments WHERE scope=? AND owner_id=? ORDER BY id', String(query.scope), Number(query.owner_id) || 0));
route('POST', '/api/attachments', ({ body }) => {
  need(['campaign', 'automation'].includes(body.scope), 'Unknown place to attach to.');
  const owner = Number(body.owner_id);
  need(get(`SELECT 1 x FROM ${body.scope === 'campaign' ? 'campaigns' : 'automations'} WHERE id=?`, owner), 'Save it first, then attach files.');
  const buf = Buffer.from(String(body.data || ''), 'base64'), name = safeName(body.name);
  checkFile(name, buf.length);
  need(get('SELECT COALESCE(SUM(size),0) n FROM attachments WHERE scope=? AND owner_id=?', body.scope, owner).n + buf.length <= MAX_TOTAL, 'That would take the attachments over 20 MB in total.');
  need(get('SELECT COUNT(*) n FROM attachments WHERE scope=? AND owner_id=?', body.scope, owner).n < 10, 'You can attach up to 10 files.');
  const id = Number(run('INSERT INTO attachments(scope,owner_id,name,type,size,data,created_at) VALUES(?,?,?,?,?,?,?)', body.scope, owner, name, safeType(body.type), buf.length, buf, now()).lastInsertRowid);
  return { id, name, size: buf.length, type: safeType(body.type) };
});
// ---------- pictures for the email builder ----------
const IMG_MAX = 5 * 1024 * 1024;
function sniffImage(b) {
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { type: 'image/png', ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: 'image/jpeg', ext: 'jpg', h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + b.readUInt16BE(i + 2); }
    return { type: 'image/jpeg', ext: 'jpg', w: 0, h: 0 };
  }
  if (b.length > 10 && b.subarray(0, 4).toString('latin1') === 'GIF8') return { type: 'image/gif', ext: 'gif', w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  if (b.length > 16 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return { type: 'image/webp', ext: 'webp', w: 0, h: 0 };
  return null;
}
const imageOut = (r) => ({ id: r.id, name: r.name, size: r.size, width: r.width, height: r.height, url: `${baseUrl().replace(/\/$/, '')}/i/${r.token}`, path: `/i/${r.token}`, created_at: r.created_at });
/** Saves a picture on this server and returns its public path (/i/xxxx). */
function storeImage(buf, name) {
  const kind = need(sniffImage(buf), 'Please choose a PNG, JPG, GIF or WebP picture.');
  const token = newToken().replace(/[a-f0-9]+$/, '') + crypto.randomBytes(12).toString('hex');
  run('INSERT INTO images(token,name,type,size,width,height,data,created_at) VALUES(?,?,?,?,?,?,?,?)', token, String(name || 'picture').replace(/[^\w .()-]+/g, '_').slice(0, 80) || 'picture', kind.type, buf.length, kind.w || 0, kind.h || 0, buf, now());
  return '/i/' + token;
}
// check that the pictures in an email will really show for the people who get it, and move them onto this server if needed
route('POST', '/api/images/check', async ({ body }) => checkImages(String(body.html || ''), baseUrl()));
route('POST', '/api/images/fix', async ({ body }) => fixImages(String(body.html || ''), baseUrl(), { store: storeImage }));
route('POST', '/api/images', ({ body }) => {
  const buf = Buffer.from(String(body.data || ''), 'base64');
  need(buf.length, 'That file is empty.');
  need(buf.length <= IMG_MAX, 'Pictures can be up to 5 MB. Try a smaller or compressed version.');
  const kind = need(sniffImage(buf), 'Please choose a PNG, JPG, GIF or WebP picture.');
  const name = String(body.name || 'picture').replace(/[^\w .()-]+/g, '_').slice(0, 80) || 'picture';
  const token = newToken().replace(/[a-f0-9]+$/, '') + crypto.randomBytes(12).toString('hex');
  const id = Number(run('INSERT INTO images(token,name,type,size,width,height,data,created_at) VALUES(?,?,?,?,?,?,?,?)', token, name, kind.type, buf.length, kind.w || 0, kind.h || 0, buf, now()).lastInsertRowid);
  return imageOut(get('SELECT id,token,name,size,width,height,created_at FROM images WHERE id=?', id));
});
route('GET', '/api/images', () => all('SELECT id,token,name,size,width,height,created_at FROM images ORDER BY id DESC LIMIT 80').map(imageOut));
route('DELETE', '/api/images/:id', ({ params }) => { run('DELETE FROM images WHERE id=?', params.id); return { ok: true }; });
route('DELETE', '/api/attachments/:id', ({ params }) => { run('DELETE FROM attachments WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/attachments/:id/download', ({ params }) => {
  const a = need(get('SELECT * FROM attachments WHERE id=?', params.id), 'Not found');
  return { __raw: Buffer.from(a.data), type: safeType(a.type), binary: true, filename: a.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '_'), utf8Name: a.name };
});

// preview + analysis
route('POST', '/api/preview', ({ body }) => {
  let contact = SAMPLE_CONTACT;
  if (body.contact_id) contact = get('SELECT * FROM contacts WHERE id=?', body.contact_id) || SAMPLE_CONTACT;
  const tpl = { mode: body.mode, subject: body.subject || '', subject_b: body.subject_b || '', preheader: body.preheader || '', html: body.html || '', text: body.text || '', show_header: body.show_header ?? null, show_footer: body.show_footer ?? null };
  const acc = body.account_id ? get('SELECT from_email FROM accounts WHERE id=?', body.account_id) : null;
  const built = buildEmail(tpl, contact, { preview: true, address: getSetting('company_address'), utm: utmOf(body), noReply: replyOf(body, acc).noReply });
  const spam = spamScore({ mode: tpl.mode, subject: built.subject, html: tpl.html, text: tpl.text, fromEmail: acc?.from_email || '', address: getSetting('company_address'), attachments: Number(body.attachments) || 0 });
  return { subject: built.subject, html: built.html, text: built.text, warnings: analyze(tpl), spam, bytes: Buffer.byteLength(built.html || built.text || '') };
});

// campaigns
const campFields = ['name', 'account_id', 'subject', 'subject_b', 'preheader', 'mode', 'html', 'text', 'show_header', 'show_footer', 'track_opens', 'track_clicks', 'ab_auto', 'ab_pct', 'ab_hours', 'send_optimized', 'utm_on', 'utm_source', 'utm_medium', 'utm_campaign', 'reply_mode', 'reply_to', 'from_addr', 'headers'];
// refuse bad extra headers, or a From address the chosen account does not have, before anything is saved
const checkSender = (c) => { parseHeaders(c.headers); if (c.from_addr) checkFrom(get('SELECT * FROM accounts WHERE id=?', c.account_id), c.from_addr); };
const CAMP_TEXT = new Set(['name', 'subject', 'subject_b', 'preheader', 'mode', 'html', 'text', 'utm_source', 'utm_medium', 'utm_campaign', 'reply_mode', 'reply_to', 'from_addr', 'headers']);
const campValue = (f, v) => (CAMP_TEXT.has(f) ? String(v ?? '') : typeof v === 'boolean' ? +v : v);
const CAMP_DEF = { show_header: null, show_footer: null, reply_mode: '', reply_to: '', track_opens: 1, track_clicks: 1, mode: 'html', account_id: null, ab_auto: 0, ab_pct: 20, ab_hours: 4, send_optimized: 0, utm_on: 0 };
route('GET', '/api/campaigns', () => {
  const stats = cached('campaign-stats', 60000, () => campaignStatsFor());
  return all('SELECT id,name,subject,mode,status,scheduled_at,created_at,sent_at,require_approval,archived,pause_reason,public_archive FROM campaigns ORDER BY id DESC').map(({ require_approval, ...c }) => ({
    ...c, stats: stats(c.id),
    approval: require_approval ? approvalState(get('SELECT * FROM campaigns WHERE id=?', c.id)) : 'none', approval_new: !!require_approval && hasUnseen(c.id),
  }));
});
route('POST', '/api/campaigns', ({ body }) => {
  checkReply(body);
  checkSender(body);
  const vals = campFields.map((f) => (body[f] === undefined ? (f in CAMP_DEF ? CAMP_DEF[f] : '') : campValue(f, body[f])));
  const r = run(`INSERT INTO campaigns(${campFields.join(',')},audience,created_at) VALUES(${campFields.map(() => '?').join(',')},?,?)`, ...vals, JSON.stringify(body.audience || {}), now());
  return { id: Number(r.lastInsertRowid) };
});
route('GET', '/api/campaigns/:id', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  return { ...c, audience: safeJson(c.audience, {}), stats: campaignStats(c.id), approval: approvalState(c) };
});
route('PUT', '/api/campaigns/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  if (!['draft', 'scheduled'].includes(cur.status)) need(false, 'Only drafts and scheduled campaigns can be edited. Duplicate it to make changes.');
  checkReply({ reply_mode: body.reply_mode ?? cur.reply_mode, reply_to: body.reply_to ?? cur.reply_to });
  checkSender({ account_id: body.account_id ?? cur.account_id, from_addr: body.from_addr ?? cur.from_addr, headers: body.headers ?? cur.headers });
  const vals = campFields.map((f) => (body[f] === undefined ? cur[f] : campValue(f, body[f])));
  run(`UPDATE campaigns SET ${campFields.map((f) => f + '=?').join(',')}, audience=? WHERE id=?`, ...vals, JSON.stringify(body.audience ?? safeJson(cur.audience, {})), params.id);
  return { ok: true };
});
// a campaign that is in the middle of sending cannot be deleted or archived: pause or stop it first
const BUSY = 'This campaign is sending right now. Pause or stop it first.';
const dropCampaign = (id) => { run("DELETE FROM attachments WHERE scope='campaign' AND owner_id=?", id); run('DELETE FROM events WHERE campaign_id=?', id); run('DELETE FROM messages WHERE campaign_id=?', id); run('DELETE FROM campaigns WHERE id=?', id); };
route('POST', '/api/campaigns/bulk', ({ body }) => {
  const ids = need(Array.isArray(body.ids) && body.ids.length ? body.ids.map(Number).filter(Boolean) : null, 'Select at least one campaign.');
  need(['archive', 'unarchive', 'delete'].includes(body.action), 'Unknown action');
  let done = 0, skipped = 0;
  tx(() => {
    for (const id of ids) {
      const c = get('SELECT status FROM campaigns WHERE id=?', id);
      if (!c || c.status === 'sending') { skipped++; continue; }
      if (body.action === 'delete') dropCampaign(id); else run('UPDATE campaigns SET archived=? WHERE id=?', body.action === 'archive' ? 1 : 0, id);
      done++;
    }
  });
  return { ok: true, done, skipped };
});
route('GET', '/api/archive', ({ ws }) => ({ ...archiveSettings(), url: `${baseUrl().replace(/\/$/, '')}/archive/w${ws}x`, campaigns: all("SELECT id, name, subject, sent_at FROM campaigns WHERE public_archive=1 AND archived=0 ORDER BY COALESCE(sent_at, created_at) DESC") }));
route('PUT', '/api/archive', ({ body }) => saveArchiveSettings(body));
route('POST', '/api/campaigns/:id/public', ({ params, body }) => {          // put a sent campaign on the public archive, or take it off
  const c = need(get('SELECT status FROM campaigns WHERE id=?', params.id), 'Not found');
  need(!body.on || ['sent', 'sending'].includes(c.status), 'A campaign can be published once it has been sent.');
  run('UPDATE campaigns SET public_archive=? WHERE id=?', body.on ? 1 : 0, params.id);
  return { ok: true, on: !!body.on };
});
route('POST', '/api/campaigns/:id/archive', ({ params, body }) => {
  const c = need(get('SELECT status FROM campaigns WHERE id=?', params.id), 'Not found');
  need(c.status !== 'sending', BUSY);
  run('UPDATE campaigns SET archived=? WHERE id=?', body.archived === false ? 0 : 1, params.id);
  return { ok: true };
});
route('DELETE', '/api/campaigns/:id', ({ params }) => { const c = get('SELECT status FROM campaigns WHERE id=?', params.id); need(!c || c.status !== 'sending', BUSY); dropCampaign(params.id); return { ok: true }; });
route('POST', '/api/campaigns/:id/duplicate', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const r = run(`INSERT INTO campaigns(name,account_id,subject,subject_b,preheader,mode,html,text,audience,track_opens,track_clicks,ab_auto,ab_pct,ab_hours,send_optimized,utm_on,utm_source,utm_medium,utm_campaign,reply_mode,reply_to,from_addr,headers,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    c.name + ' (copy)', c.account_id, c.subject, c.subject_b, c.preheader, c.mode, c.html, c.text, c.audience, c.track_opens, c.track_clicks, c.ab_auto, c.ab_pct, c.ab_hours, c.send_optimized, c.utm_on, c.utm_source, c.utm_medium, c.utm_campaign, c.reply_mode || '', c.reply_to || '', c.from_addr || '', c.headers || '', now());
  const newId = Number(r.lastInsertRowid);
  for (const a of all("SELECT name,type,size,data,created_at FROM attachments WHERE scope='campaign' AND owner_id=?", c.id)) run("INSERT INTO attachments(scope,owner_id,name,type,size,data,created_at) VALUES('campaign',?,?,?,?,?,?)", newId, a.name, a.type, a.size, a.data, a.created_at);
  return { id: newId };
});
// turn a campaign (draft or already sent) into a reusable template: subject, preheader and the email itself
route('POST', '/api/campaigns/:id/to-template', ({ params, body }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  need(get('SELECT COUNT(*) n FROM templates').n < 500, 'You have 500 templates. Delete some you no longer use.');
  need(String(c.html || c.text || '').trim(), 'This campaign has no email content yet.');
  const v = tplVals({ name: body?.name || c.name || c.subject, mode: c.mode, subject: c.subject, preheader: c.preheader, html: c.html, text: c.text, category: body?.category || 'My campaigns', description: body?.description || `From the campaign “${String(c.name).slice(0, 80)}”`, starred: 0 });
  return { id: Number(run(`INSERT INTO templates(${TPL_COLS.join(',')},created_at,updated_at) VALUES(${TPL_COLS.map(() => '?').join(',')},?,?)`, ...TPL_COLS.map((k) => v[k]), now(), now()).lastInsertRowid), name: v.name };
});
/** A time to send at, or null for "now". A time that cannot be read or has passed must never turn into an immediate send. */
function scheduleTime(v) {
  if (v === undefined || v === null || v === '' || v === 0) return null;
  const t = Number(v);
  need(Number.isFinite(t) && t < now() + 5 * 365 * 86400000, 'Choose a valid date and time.');
  need(t > now() - 60000, 'That time has already passed. Choose a time in the future.');
  return t;
}
route('POST', '/api/campaigns/:id/send', ({ params, body }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  if (!['draft', 'scheduled'].includes(c.status)) need(false, 'This campaign was already sent or is sending.');
  const n = resolveAudience(c.audience, 'c.id, c.tags').length;
  need(n > 0, 'Your audience has no subscribed contacts. Pick a list with contacts.');
  need(!surveysNotOpen(`${c.html} ${c.text}`).length, 'This email contains a survey that is not open yet. Open the survey first (Surveys), then send.');
  needFilled(c.subject, c.subject_b, c.preheader, c.mode === 'text' ? c.text : c.html);
  startCampaign(c.id, scheduleTime(body.scheduled_at));
  return { ok: true, recipients: n };
});
route('POST', '/api/campaigns/:id/pause', ({ params }) => { run("UPDATE campaigns SET status='paused' WHERE id=? AND status='sending'", params.id); return { ok: true }; });
// resuming a campaign that the bounce/complaint guard stopped overrides the guard; other pauses (sign-in, restore) leave it on
route('POST', '/api/campaigns/:id/resume', ({ params }) => { run("UPDATE campaigns SET status='sending', pause_reason=CASE WHEN pause_reason LIKE 'Auto-paused%' OR pause_reason='override' THEN 'override' ELSE '' END WHERE id=? AND status='paused'", params.id); return { ok: true }; });
route('POST', '/api/campaigns/:id/cancel', ({ params }) => {
  run("UPDATE messages SET status='skipped', error='Campaign cancelled' WHERE campaign_id=? AND status IN ('queued','held')", params.id);
  run("UPDATE campaigns SET status=CASE WHEN status='scheduled' THEN 'draft' ELSE 'sent' END, sent_at=? WHERE id=? AND status IN ('sending','paused','scheduled')", now(), params.id);
  return { ok: true };
});
route('GET', '/api/campaigns/:id/report', ({ params }) => {
  const id = params.id;
  const links = all(`SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) unique_clicks FROM events e JOIN links l ON l.id=e.link_id WHERE e.campaign_id=? AND e.type='click' GROUP BY l.id ORDER BY clicks DESC`, id);
  const messages = all(`SELECT m.id, m.status, m.error, m.variant, m.sent_at, c.email,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='open') opens,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='click') clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.campaign_id=? ORDER BY m.id DESC LIMIT 500`, id);
  return { links, messages };
});
route('POST', '/api/audience/besttimes', ({ body }) => sendTimeInfo(body));
route('POST', '/api/audience/count', ({ body }) => ({ count: resolveAudience(body).length }));

// one-off sends (test + quick email)
async function sendOne(accId, to, tpl) {
  const acc = need(get('SELECT * FROM accounts WHERE id=?', accId), 'Choose a sending account first.');
  const recipients = String(to).split(/[,;\s]+/).filter(Boolean);
  need(recipients.length && recipients.every(isEmail), 'Enter a valid email address to send to.');
  const contact = get('SELECT * FROM contacts WHERE email=?', recipients[0]) || { ...SAMPLE_CONTACT, email: recipients[0] };
  const files = [...decodeUploads(tpl.attachments), ...(tpl.campaign_id ? storedFiles('campaign', Number(tpl.campaign_id)) : [])];
  checkReply(tpl);
  const rp = replyOf(tpl, acc);
  checkFrom(acc, tpl.from_addr);
  const sender = senderFor(acc, tpl.from_addr), extra = parseHeaders(tpl.headers);
  if (tpl.compose) {                                                  // a normal email from the inbox, not a campaign: one message for everyone
    const list = (v) => String(v || '').split(/[,;\s]+/).filter(Boolean), cc = list(tpl.cc), bcc = list(tpl.bcc);
    need(cc.every(isEmail) && bcc.every(isEmail), 'One of the Cc or Bcc addresses is not valid.'); need(recipients.length + cc.length + bcc.length <= 50, 'Please send to 50 people or fewer at once.');
    const built = buildEmail(tpl, { ...contact, email: recipients[0] }, { preview: true, address: '', noReply: rp.noReply, personal: true });
    const clean = (v) => String(v || '').split(/\s+/).filter((x) => /^<[^<>\r\n\s]{1,250}>$/.test(x)).join(' ');
    const irt = clean(tpl.in_reply_to) ? { 'In-Reply-To': clean(tpl.in_reply_to), References: clean(tpl.references) || clean(tpl.in_reply_to) } : undefined;
    const params = { to: recipients, cc, bcc, subject: built.subject, html: built.html, text: built.text, attachments: files, replyTo: rp.replyTo, headers: { ...extra, ...irt, ...rp.headers } };
    await sendMail(sender, params);
    let copy = false;
    if (wantsSentCopy(acc)) {
      try {
        const raw = await rawMessage({ from: fromHeader(sender), to: recipients, cc, bcc, keepBcc: true, subject: built.subject, html: built.html || undefined, text: built.text, attachments: files, replyTo: rp.replyTo || undefined, headers: params.headers, date: new Date() });
        copy = await withImap(acc, async (c) => { const l = await c.list(), f = l.find((x) => x.specialUse === '\\Sent') || l.find((x) => /^sent/i.test(x.path)); if (!f) return false; await c.append(f.path, raw, ['\\Seen']); return true; });
      } catch (e) { console.error('[sent copy]', e.message); }
    }
    return { ok: true, sent: recipients.length + cc.length + bcc.length, copy };
  }
  for (const r of recipients) {
    const built = buildEmail(tpl, { ...contact, email: r }, { preview: true, address: getSetting('company_address'), noReply: rp.noReply });
    const irt = /^<[^<>\r\n\s]{1,250}>$/.test(String(tpl.in_reply_to || '')) ? { 'In-Reply-To': tpl.in_reply_to, References: tpl.in_reply_to } : undefined;
    await sendMail(sender, { to: r, subject: (tpl.test ? '[TEST] ' : '') + built.subject, html: built.html, text: built.text, attachments: files, replyTo: rp.replyTo, headers: { ...extra, ...irt, ...rp.headers } });
  }
  return { ok: true, sent: recipients.length };
}
route('POST', '/api/send-test', async ({ body }) => {
  try { return await sendOne(body.account_id, body.to, { ...body, test: true }); } catch (e) { if (!e.status) { e.message = friendlyError(e); e.friendly = true; } throw e; }
});
route('POST', '/api/send-single', async ({ body }) => {
  try { return await sendOne(body.account_id, body.to, { ...body, test: false, preheader: '' }); } catch (e) { if (!e.status) { e.message = friendlyError(e); e.friendly = true; } throw e; }
});

// automations
// what the visual builder edits: the saved flow, or one read from older steps (null when the steps cannot be shown as a flow)
const flowOf = (a) => { const f = configOf(a).flow; if (f) return { flow: f, legacy: false }; const d = decompileSteps(safeJson(a.steps, [])); return d ? { flow: d.flow, legacy: true } : { flow: null, legacy: true }; };
const autoOut = (a) => ({ ...a, ...flowOf(a), steps: safeJson(a.steps, []), config: { ...configOf(a), triggers: triggersOf(a) }, active: !!a.active, enrolled: get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=?", a.id).n, completed: get("SELECT COUNT(*) n FROM enrollments WHERE automation_id=? AND status='completed'", a.id).n, sent: get("SELECT COUNT(*) n FROM messages WHERE automation_id=? AND status='sent'", a.id).n });
route('GET', '/api/automations', () => all('SELECT * FROM automations ORDER BY id DESC').map(autoOut));
// a step may only use a From address that the automation's sending account lists
function checkStepSenders(steps, accountId) {
  const acc = accountId ? get('SELECT * FROM accounts WHERE id=?', accountId) : null;
  for (const s of steps) if (s.from_addr) checkFrom(acc, s.from_addr);
}
// the first "someone joins a list" trigger is mirrored into trigger_list_id (older code and backups read it)
const mainList = (cfg) => cfg.triggers.find((t) => t.type === 'list_join')?.list_id || null;
// steps (and the flow they came from) from what the editor sent
function buildSteps(body, cfg) {
  if (body.flow !== undefined && body.flow !== null) { const flow = cleanFlow(body.flow), c = compileFlow(flow); cfg.flow = flow; return { steps: cleanSteps(c.steps), map: c.map }; }
  return { steps: cleanSteps(body.steps || []), map: null };
}
route('POST', '/api/automations', ({ body }) => {
  const cfg = cleanConfig(body.config || { triggers: body.trigger_list_id ? [{ type: 'list_join', list_id: body.trigger_list_id }] : [] });
  const { steps } = buildSteps(body, cfg);
  checkStepSenders(steps, body.account_id);
  return { id: Number(run('INSERT INTO automations(name,account_id,trigger_list_id,active,steps,config,created_at) VALUES(?,?,?,?,?,?,?)',
    need(body.name?.trim(), 'Name required'), body.account_id || null, mainList(cfg), 0, JSON.stringify(steps), JSON.stringify(cfg), now()).lastInsertRowid) };
});
route('PUT', '/api/automations/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM automations WHERE id=?', params.id), 'Not found');
  const cfg = cleanConfig(body.config || { triggers: triggersOf(cur), goals: configOf(cur).goals });
  const { steps, map } = buildSteps(body, cfg);
  checkStepSenders(steps, body.account_id);
  if (body.active) for (const s of steps) if ((s.type || 'email') === 'email') needFilled(s.subject, s.preheader, s.mode === 'text' ? s.text : s.html);
  const before = safeJson(cur.steps, []), oldOwner = configOf(cur).flow ? compileFlow(configOf(cur).flow).owner : decompileSteps(before)?.owner;
  run('UPDATE automations SET name=?, account_id=?, trigger_list_id=?, active=?, steps=?, config=? WHERE id=?', need(String(body.name || '').trim(), 'Give the automation a name.'), body.account_id || null, mainList(cfg), body.active ? 1 : 0, JSON.stringify(steps), JSON.stringify(cfg), params.id);
  if (map && oldOwner) { remapEnrollments(cur.id, oldOwner, map); remapMessages(cur.id, oldOwner, map); } // people part-way through stay on the same step even if steps were added or removed before it
  if (body.active && cfg.triggers.some((t) => t.type === 'date')) runDateTriggers(true); // birthdays etc. that match today start right away
  return { ok: true };
});
route('DELETE', '/api/automations/:id', ({ params }) => { run('DELETE FROM messages WHERE automation_id=? AND status=\'queued\'', params.id); run('DELETE FROM enrollments WHERE automation_id=?', params.id); run("DELETE FROM attachments WHERE scope='automation' AND owner_id=?", params.id); run('DELETE FROM automations WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/automations/:id/enroll-existing', ({ params }) => {
  const a = need(get('SELECT * FROM automations WHERE id=?', params.id), 'Not found');
  need(triggersOf(a).length, 'Add a “starts when” trigger first.');
  need(safeJson(a.steps, []).length, 'Add at least one step first.');
  return { enrolled: enrollExisting(a) };
});
route('GET', '/api/automations/:id/stats', ({ params }) => automationStats(need(get('SELECT * FROM automations WHERE id=?', params.id), 'Not found')));

// dashboard
route('GET', '/api/dashboard', () => {
  const d30 = now() - 30 * 86400000;
  const sent = get("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>=?", d30).n;
  // of the emails counted in `sent` (an open of an older email must not push the rate past 100%)
  const reached = (type) => get("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type=? AND e.created_at>=? AND m.status='sent' AND m.sent_at>=?", type, d30, d30).n;
  const opened = reached('open'), clicked = reached('click');
  return {
    contacts: get("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'").n,
    unsubscribed: get("SELECT COUNT(*) n FROM contacts WHERE status='unsubscribed'").n,
    lists: get('SELECT COUNT(*) n FROM lists').n, accounts: get('SELECT COUNT(*) n FROM accounts').n,
    campaigns: get('SELECT COUNT(*) n FROM campaigns').n, queued: get("SELECT COUNT(*) n FROM messages WHERE status='queued'").n,
    sent30: sent, openRate: sent ? opened / sent : 0, clickRate: sent ? clicked / sent : 0,
  };
});

// everything the Home page needs in one go: numbers with the previous period for comparison, a daily chart, what is sending and coming up, and set-up progress
route('GET', '/api/home', ({ query }) => {
  const days = [7, 30, 90].includes(Number(query.days)) ? Number(query.days) : 30;
  return cached(`home:${days}`, 30000, () => homeData(days));      // any write drops it at once
});
function homeData(days) {
  const DAYMS = 86400000, t = now();
  const startOfDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const from = startOfDay(t - (days - 1) * DAYMS), prevFrom = from - days * DAYMS, n = (sql, ...p) => get(sql, ...p).n;
  const win = (a, b) => {
    const sent = n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>=? AND sent_at<?", a, b), bounced = n("SELECT COUNT(*) n FROM messages WHERE status='bounced' AND sent_at>=? AND sent_at<?", a, b);
    const ev = eventCounts(a, b - 1);
    return { sent, open_rate: sent ? ev('open') / sent : 0, click_rate: sent ? ev('click') / sent : 0, bounce_rate: sent + bounced ? bounced / (sent + bounced) : 0, unsubscribes: n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='unsub' AND created_at>=? AND created_at<?", a, b), new_subscribers: n("SELECT COUNT(*) n FROM contacts WHERE created_at>=? AND created_at<? AND status IN ('subscribed','pending')", a, b) };
  };
  const cur = win(from, t + 1), prev = win(prevFrom, from);
  const series = Array.from({ length: days }, (_, i) => ({ t: from + i * DAYMS, sent: 0, opens: 0 }));
  const at = (ms) => Math.min(days - 1, Math.max(0, Math.floor((startOfDay(ms) - from) / DAYMS)));
  // counted per quarter of an hour first (every time zone's midnight and hour changes fall on one)
  const Q = 900000, sum = (sql, since) => all(sql, since).map((r) => ({ t: r.q * Q, n: r.n }));
  for (const r of sum(`SELECT sent_at / ${Q} q, COUNT(*) n FROM messages WHERE status='sent' AND sent_at>=? GROUP BY q`, from)) series[at(r.t)].sent += r.n;
  for (const r of sum(`SELECT created_at / ${Q} q, COUNT(*) n FROM events WHERE type='open' AND created_at>=? GROUP BY q`, from)) series[at(r.t)].opens += r.n;
  // the day and hour when most opens happen (needs about 20 opens in the last 90 days)
  const hrs = Array(24).fill(0), wk = Array(7).fill(0); let nOpens = 0;
  for (const r of sum(`SELECT created_at / ${Q} q, COUNT(*) n FROM events WHERE type='open' AND created_at>=? GROUP BY q`, t - 90 * DAYMS)) { const d = new Date(r.t); hrs[d.getHours()] += r.n; wk[d.getDay()] += r.n; nOpens += r.n; }
  const best_time = nOpens >= 20 ? { weekday: wk.indexOf(Math.max(...wk)), hour: hrs.indexOf(Math.max(...hrs)) } : null;
  const sending = all("SELECT id, name FROM campaigns WHERE status='sending' AND COALESCE(archived,0)=0").map((c) => {
    const total = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('sent','queued','held','failed','bounced')", c.id), done = n("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('sent','failed','bounced')", c.id);
    return { id: c.id, name: c.name, sent: done, total, pct: total ? Math.round(done / total * 100) : 0 };
  });
  const upcoming = all("SELECT id, name, scheduled_at, audience FROM campaigns WHERE status='scheduled' AND scheduled_at BETWEEN ? AND ? AND COALESCE(archived,0)=0 ORDER BY scheduled_at LIMIT 6", t, t + 7 * DAYMS).map((c) => ({ id: c.id, name: c.name, at: c.scheduled_at, recipients: resolveAudience(c.audience, 'c.id, c.tags').length }));
  const formsN = n('SELECT COUNT(*) n FROM forms'), sched = safeJson(getSetting('report_schedule', '{}'), {});
  const setting = (k) => !!getSetting(k);
  return {
    days, kpis: { subscribers: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"), ...cur, prev }, series, best_time, sending, upcoming,
    forms: { count: formsN, signups7: n("SELECT COUNT(*) n FROM contacts WHERE source LIKE 'form:%' AND created_at>=?", t - 7 * DAYMS), pending: n("SELECT COUNT(*) n FROM contacts WHERE source LIKE 'form:%' AND status='pending'") },
    automations: { active: n('SELECT COUNT(*) n FROM automations WHERE active=1'), people: n("SELECT COUNT(*) n FROM enrollments WHERE status='active'") },
    totals: { contacts: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"), campaigns: n('SELECT COUNT(*) n FROM campaigns'), sent_campaigns: n("SELECT COUNT(*) n FROM campaigns WHERE status IN ('sent','sending')"), accounts: n("SELECT COUNT(*) n FROM accounts WHERE type<>'sink'"), any_accounts: n('SELECT COUNT(*) n FROM accounts') },
    setup: { brand: setting('brand_kit'), domain: Object.keys(safeJson(getSetting('deliv_domains', '{}'), {})).length > 0, form: formsN > 0, automation: n('SELECT COUNT(*) n FROM automations') > 0, report: !!sched.enabled || setting('report_token') || setting('portal_token') },
  };
}

// inbox (IMAP) + test outbox
// ---------- inbox ----------
const hasAttachment = (n) => !!n && ((n.disposition && /attachment/i.test(n.disposition)) || (n.childNodes || []).some(hasAttachment));
const FOLDER_ORDER = ['\\Inbox', '\\Drafts', '\\Sent', '\\Archive', '\\Junk', '\\Trash'];
const imapAccount = (id) => need(get('SELECT * FROM accounts WHERE id=?', id), 'Choose an account.');
const imapErr = (e) => { if (!e.status) { e.message = friendlyError(e); e.friendly = true; } return e; };
route('GET', '/api/inbox/folders', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  if (acc.in_type === 'pop3') return [{ path: 'INBOX', name: 'Inbox', special: '\\Inbox' }];
  try {
    return await withImap(acc, async (c) => (await c.list()).filter((f) => !(f.flags && f.flags.has('\\Noselect')))
      .map((f) => ({ path: f.path, name: f.name, special: f.specialUse || (f.path.toUpperCase() === 'INBOX' ? '\\Inbox' : '') }))
      .sort((x, y) => { const a = FOLDER_ORDER.indexOf(x.special), b = FOLDER_ORDER.indexOf(y.special); return (a < 0 ? 99 : a) - (b < 0 ? 99 : b) || x.name.localeCompare(y.name); }));
  } catch (e) { throw imapErr(e); }
});
// the list of messages in a folder: flags, previews, search words (from: is:unread has:attachment before:…), and snoozed mail kept out of sight
async function wakeSnoozed(c, accountId, folder) {
  for (const r of all('SELECT id, uid FROM inbox_snooze WHERE account_id=? AND folder=? AND until<=?', accountId, folder, now())) {
    await c.messageFlagsRemove(r.uid, ['\\Seen'], { uid: true }).catch(() => {});            // it comes back as unread
    run('DELETE FROM inbox_snooze WHERE id=?', r.id);
  }
}
route('GET', '/api/inbox', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  if (acc.in_type === 'pop3') { try { return await popList(acc); } catch (e) { throw imapErr(e); } }
  const per = 40, page = Math.max(1, Number(query.page) || 1), folder = query.folder || 'INBOX', preview = query.preview !== '0';
  const sq = buildSearch(query.q, query.filter);
  try {
    return await withImap(acc, async (c) => {
      const lock = await c.getMailboxLock(folder);
      try {
        await wakeSnoozed(c, acc.id, folder);
        const hidden = new Set(all('SELECT uid FROM inbox_snooze WHERE account_id=? AND folder=? AND until>?', acc.id, folder, now()).map((r) => r.uid));
        let total = c.mailbox.exists, uids = null;
        if (sq.search || sq.attachments) { uids = ((await c.search(sq.search || { all: true }, { uid: true })) || []).sort((x, y) => y - x).filter((u) => !hidden.has(u)); total = uids.length; }
        if (!total) return { total: 0, page, per, has_more: false, messages: [], notes: sq.notes };
        const want = { envelope: true, flags: true, uid: true, bodyStructure: true, size: true, ...(preview ? { source: { start: 0, maxLength: 6000 } } : {}) };
        const rowOf = async (m) => {
          const f = m.envelope.from?.[0] || {}, subject = m.envelope.subject || '(no subject)';
          return { uid: m.uid, subject, from: f.name || f.address || '', from_email: f.address || '', date: m.envelope.date, seen: m.flags.has('\\Seen'), flagged: m.flags.has('\\Flagged'), answered: m.flags.has('\\Answered'),
            attachment: hasAttachmentIn(m.bodyStructure), size: m.size || 0, thread: normSubject(subject), snippet: preview ? await snippetOf(m.source) : '' };
        };
        let slice = null, has_more = false, approximate = false;
        if (sq.attachments) {                                       // the server cannot ask for "has an attachment", so look through recent matches
          const found = [], want2 = page * per + 1; let looked = 0;
          for (let i = 0; i < uids.length && found.length < want2 && looked < 600; i += 60) {
            const chunk = uids.slice(i, i + 60); looked += chunk.length;
            for await (const m of c.fetch(chunk.join(','), { uid: true, bodyStructure: true }, { uid: true })) if (hasAttachmentIn(m.bodyStructure)) found.push(m.uid);
          }
          found.sort((x, y) => y - x); slice = found.slice((page - 1) * per, page * per); has_more = found.length > page * per || looked < uids.length; total = found.length; approximate = true;
        } else if (uids) { slice = uids.slice((page - 1) * per, page * per); has_more = page * per < total; }
        const messages = [];
        if (slice) { if (slice.length) for await (const m of c.fetch(slice.join(','), want, { uid: true })) messages.push(await rowOf(m)); }
        else { const end = total - (page - 1) * per; if (end >= 1) for await (const m of c.fetch(`${Math.max(1, end - per + 1)}:${end}`, want)) messages.push(await rowOf(m)); has_more = page * per < total; }
        return { total, page, per, has_more, approximate, notes: sq.notes, messages: messages.filter((m) => !hidden.has(m.uid)).sort((x, y) => y.uid - x.uid) };
      } finally { lock.release(); }
    });
  } catch (e) { throw imapErr(e); }
});
const fetchParsed = async (c, folder, uid) => {
  const lock = await c.getMailboxLock(folder || 'INBOX');
  try {
    const dl = await c.download(Number(uid), undefined, { uid: true });
    const chunks = []; for await (const ch of dl.content) chunks.push(ch);
    return { parsed: await simpleParser(Buffer.concat(chunks)), c };
  } finally { lock.release(); }
};
route('GET', '/api/inbox/message', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  if (acc.in_type === 'pop3') return popGet(acc, query.uid);
  try {
    return await withImap(acc, async (c) => {
      const { parsed: p } = await fetchParsed(c, query.folder, query.uid);
      const lock = await c.getMailboxLock(query.folder || 'INBOX');
      let flags = new Set();
      try {
        if (query.peek !== '1') await c.messageFlagsAdd(Number(query.uid), ['\\Seen'], { uid: true }).catch(() => {});   // peek=1: just look, do not mark as read
        flags = (await c.fetchOne(Number(query.uid), { flags: true }, { uid: true }).catch(() => null))?.flags || new Set();
      } finally { lock.release(); }
      const from = p.from?.value?.[0] || {};
      return {
        subject: p.subject, from: p.from?.text, from_name: from.name || '', from_email: from.address || '', to: p.to?.text, cc: p.cc?.text || '', to_list: addrList(p.to), cc_list: addrList(p.cc),
        date: p.date, html: inlineImages(p.html || null, p.attachments), text: p.text || '',
        reply_to: p.replyTo?.value?.[0]?.address || from.address || '', message_id: p.messageId || '', in_reply_to: p.inReplyTo || '', references: [].concat(p.references || []),
        seen: query.peek === '1' ? flags.has('\\Seen') : true, flagged: flags.has('\\Flagged'), unsubscribe: unsubscribeOf(p),
        attachments: (p.attachments || []).filter((a) => !a.related).map((a, i) => ({ index: (p.attachments || []).indexOf(a), name: a.filename || `attachment-${i + 1}`, type: a.contentType, size: a.size })),
      };
    });
  } catch (e) { throw imapErr(e); }
});
route('GET', '/api/inbox/attachment', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  try {
    return await withImap(acc, async (c) => {
      const { parsed: p } = await fetchParsed(c, query.folder, query.uid);
      const a = need((p.attachments || [])[Number(query.index)], 'That attachment was not found.');
      const type = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(a.contentType || '') ? a.contentType : 'application/octet-stream';
      return { __raw: a.content, type, binary: true, filename: String(a.filename || 'attachment').replace(/[^\x20-\x7e]/g, '_').replace(/["\\/]/g, '_') };
    });
  } catch (e) { throw imapErr(e); }
});
// the raw text of an email (headers and all), for the "show original" view
route('GET', '/api/inbox/source', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  try {
    return await withImap(acc, async (c) => {
      const lock = await c.getMailboxLock(query.folder || 'INBOX');
      try {
        const dl = await c.download(Number(query.uid), undefined, { uid: true }); const chunks = []; let n = 0;
        for await (const ch of dl.content) { chunks.push(ch); n += ch.length; if (n > 400000) break; }
        return { __raw: Buffer.concat(chunks).toString('utf8'), type: 'text/plain', filename: 'message.eml' };
      } finally { lock.release(); }
    });
  } catch (e) { throw imapErr(e); }
});
// what to do with one or many messages: read / unread / star / archive / spam / delete / move
async function applyAction(c, folder, uids, action, to) {
  const set = uids.join(','), list = await c.list();
  const find = (use, names) => list.find((f) => f.specialUse === use) || list.find((f) => names.includes(f.path.toLowerCase()));
  const lock = await c.getMailboxLock(folder);
  try {
    if (action === 'seen') await c.messageFlagsAdd(set, ['\\Seen'], { uid: true });
    else if (action === 'unseen') await c.messageFlagsRemove(set, ['\\Seen'], { uid: true });
    else if (action === 'star') await c.messageFlagsAdd(set, ['\\Flagged'], { uid: true });
    else if (action === 'unstar') await c.messageFlagsRemove(set, ['\\Flagged'], { uid: true });
    else if (action === 'archive') { const dest = need(find('\\Archive', ['archive', 'archives', 'all mail']), 'This mailbox has no Archive folder.'); await c.messageMove(set, dest.path, { uid: true }); }
    else if (action === 'spam') { const dest = need(find('\\Junk', ['junk', 'spam', 'bulk mail']), 'This mailbox has no Spam folder.'); await c.messageMove(set, dest.path, { uid: true }); }
    else if (action === 'move') { const dest = need(list.find((f) => f.path === to), 'That folder does not exist.'); need(dest.path !== folder, 'They are already in that folder.'); await c.messageMove(set, dest.path, { uid: true }); }
    else { const trash = find('\\Trash', ['trash', 'deleted items', 'bin']); if (trash && trash.path !== folder) await c.messageMove(set, trash.path, { uid: true }); else await c.messageDelete(set, { uid: true }); }
  } finally { lock.release(); }
}
const ACTIONS = ['seen', 'unseen', 'star', 'unstar', 'archive', 'spam', 'delete', 'move'];
route('POST', '/api/inbox/action', async ({ body }) => {
  const acc = imapAccount(body.account_id), uid = Number(body.uid);
  need(uid > 0, 'Choose a message.'); need(ACTIONS.includes(body.action), 'Unknown action.');
  try { return await withImap(acc, async (c) => { await applyAction(c, body.folder || 'INBOX', [uid], body.action, body.to); return { ok: true }; }); } catch (e) { throw imapErr(e); }
});
route('POST', '/api/inbox/bulk', async ({ body }) => {
  const acc = imapAccount(body.account_id);
  const uids = [...new Set((Array.isArray(body.uids) ? body.uids : []).map(Number).filter((n) => n > 0))].slice(0, 300);
  need(uids.length, 'Choose at least one message.'); need(ACTIONS.includes(body.action), 'Unknown action.');
  try { return await withImap(acc, async (c) => { await applyAction(c, body.folder || 'INBOX', uids, body.action, body.to); return { ok: true, count: uids.length }; }); } catch (e) { throw imapErr(e); }
});
// unread counts for every folder (or just the Inbox)
route('GET', '/api/inbox/counts', async ({ query }) => {
  const acc = imapAccount(query.account_id);
  if (acc.in_type === 'pop3') return [];
  try {
    return await withImap(acc, async (c) => {
      const out = []; let list = (await c.list()).filter((f) => !(f.flags && f.flags.has('\\Noselect')));
      if (query.inbox_only === '1') list = list.filter((f) => f.path.toUpperCase() === 'INBOX');
      for (const f of list.slice(0, 40)) { try { const s = await c.status(f.path, { messages: true, unseen: true }); out.push({ path: f.path, unseen: s.unseen || 0, total: s.messages || 0 }); } catch {} }
      return out;
    });
  } catch (e) { throw imapErr(e); }
});
// everything in the same conversation (same subject, in this folder and in Sent)
route('GET', '/api/inbox/thread', async ({ query }) => {
  const acc = imapAccount(query.account_id), base = normSubject(query.subject);
  need(base, 'This message has no subject to match on.');
  try {
    return await withImap(acc, async (c) => {
      const list = await c.list(), sent = list.find((f) => f.specialUse === '\\Sent') || list.find((f) => /^sent/i.test(f.path));
      const folders = [...new Set([query.folder || 'INBOX', sent?.path].filter(Boolean))], out = [];
      for (const folder of folders) {
        const lock = await c.getMailboxLock(folder);
        try {
          const uids = ((await c.search({ subject: base.slice(0, 80) }, { uid: true })) || []).slice(-30);
          if (!uids.length) continue;
          for await (const m of c.fetch(uids.join(','), { envelope: true, flags: true, uid: true }, { uid: true })) {
            if (normSubject(m.envelope.subject) !== base) continue;
            const f = m.envelope.from?.[0] || {};
            out.push({ folder, uid: m.uid, subject: m.envelope.subject || '', from: f.name || f.address || '', from_email: f.address || '', date: m.envelope.date, seen: m.flags.has('\\Seen'), mine: !!f.address && f.address.toLowerCase() === String(acc.from_email || '').toLowerCase() });
          }
        } finally { lock.release(); }
      }
      return out.sort((x, y) => new Date(x.date) - new Date(y.date)).slice(-25);
    });
  } catch (e) { throw imapErr(e); }
});
// snooze: hide a message until a chosen time, then bring it back as unread
route('POST', '/api/inbox/snooze', ({ body }) => {
  imapAccount(body.account_id);
  const uid = Number(body.uid), until = Number(body.until);
  need(uid > 0, 'Choose a message.'); need(until > now() + 30000 && until < now() + 366 * 86400000, 'Choose a time in the future (within a year).');
  run('DELETE FROM inbox_snooze WHERE account_id=? AND folder=? AND uid=?', body.account_id, body.folder || 'INBOX', uid);
  run('INSERT INTO inbox_snooze(account_id,folder,uid,until,subject,from_name,created_at) VALUES(?,?,?,?,?,?,?)', body.account_id, body.folder || 'INBOX', uid, until, String(body.subject || '').slice(0, 200), String(body.from || '').slice(0, 120), now());
  return { ok: true };
});
route('POST', '/api/inbox/unsnooze', ({ body }) => { run('DELETE FROM inbox_snooze WHERE id=?', Number(body.id)); return { ok: true }; });
route('GET', '/api/inbox/snoozed', ({ query }) => all('SELECT * FROM inbox_snooze WHERE account_id=? ORDER BY until', Number(query.account_id)));
// per-account inbox settings: signature, and whether to keep a copy of sent mail in the Sent folder
route('GET', '/api/inbox/prefs', () => Object.fromEntries(all('SELECT id FROM accounts').map((a) => [a.id, prefsOf(a.id)])));
route('PUT', '/api/inbox/prefs', ({ body }) => { imapAccount(body.account_id); return setPrefs(body.account_id, body); });
route('GET', '/api/outbox', () => fs.readdirSync(outboxDir()).filter((f) => f.endsWith('.eml')).sort().reverse().slice(0, 200).map((f) => {
  const raw = fs.readFileSync(path.join(outboxDir(), f), 'utf8').slice(0, 4000);
  const h = (n) => (raw.match(new RegExp('^' + n + ':\\s*(.*)$', 'mi')) || [])[1] || '';
  return { file: f, subject: h('Subject'), to: h('To'), from: h('From'), date: h('Date') };
}));
route('GET', '/api/outbox/:file', async ({ params }) => {
  const f = path.basename(params.file);
  if (!f.endsWith('.eml') || !fs.existsSync(path.join(outboxDir(), f))) throw Object.assign(new Error('That test email is no longer there.'), { status: 404 });
  const p = await simpleParser(fs.readFileSync(path.join(outboxDir(), f)));
  return { subject: p.subject, from: p.from?.text, to: p.to?.text, date: p.date, html: p.html || null, text: p.text || '' };
});
route('DELETE', '/api/outbox', () => { for (const f of fs.readdirSync(outboxDir())) fs.unlinkSync(path.join(outboxDir(), f)); return { ok: true }; });

// ---------- deliverability ----------
route('GET', '/api/deliverability/overview', () => {
  const v = (s) => get("SELECT COUNT(*) n FROM contacts WHERE status='subscribed' AND " + s).n;
  let last = null; try { last = JSON.parse(getSetting('bounce_last') || 'null'); } catch {}
  return {
    accounts: all('SELECT * FROM accounts ORDER BY id').map(cleanAccount),
    suppressed: get('SELECT COUNT(*) n FROM suppressions').n,
    verify: { ok: v("verify='ok'"), risky: v("verify='risky'"), invalid: v("verify='invalid'"), unchecked: v("COALESCE(verify,'')=''") },
    bounce_last: last,
  };
});
route('POST', '/api/deliverability/domain', async ({ body }) => { const r = await checkDomain(body.domain, body.selector); rememberDomain(r); return r; });
// the whole picture: one score, what to fix first, the weekly trend
route('GET', '/api/deliverability/health', () => ({ ...healthReport({ baseUrl: baseUrl() }), trend: weeklyTrend(8) }));
route('GET', '/api/deliverability/settings', () => delivSettings());
route('GET', '/api/deliverability/soft', () => ({ settings: delivSettings(), people: atRisk(50), stopped: stoppedBySoft() }));
route('PUT', '/api/deliverability/settings', ({ body }) => saveDelivSettings({ ...delivSettings(), ...body }));
// people who were emailed several times lately and never opened or clicked: download them, or tag them to win them back
const unengagedRows = (days) => {
  const d = [90, 180, 365].includes(Number(days)) ? Number(days) : 180, u = unengagedSql(d, delivSettings().sunset_min_sends);
  return { days: d, rows: all(`SELECT c.id, c.email, c.first_name, c.tags, c.created_at FROM contacts c WHERE c.status='subscribed' AND c.email NOT IN (SELECT email FROM suppressions) AND ${u.sql} ORDER BY c.id`, ...u.params) };
};
route('GET', '/api/deliverability/unengaged', ({ query }) => { const r = unengagedRows(query.days); return { __raw: ['email,first_name,added', ...r.rows.map((c) => [c.email, c.first_name, new Date(c.created_at).toISOString().slice(0, 10)].map(csvCell).join(','))].join('\r\n'), type: 'text/csv', filename: `unengaged-${r.days}-days.csv` }; });
route('POST', '/api/deliverability/unengaged/tag', ({ body }) => {
  const r = unengagedRows(body.days); let n = 0;
  tx(() => { for (const c of r.rows) { const t = tagList(c.tags); if (!t.some((x) => x.toLowerCase() === 'unengaged')) { run('UPDATE contacts SET tags=? WHERE id=?', [...t, 'unengaged'].join(','), c.id); n++; } } });
  return { tagged: n, total: r.rows.length, days: r.days };
});
route('POST', '/api/bounces/scan', async () => {
  if (!get("SELECT 1 x FROM accounts WHERE imap_host IS NOT NULL AND imap_host<>''")) need(false, 'Add an incoming (IMAP) server to a sending account in Settings first, so MailPilot can read bounce messages.');
  return { results: await scanAll() };
});

const verifyJobs = new Map();   // one check at a time for each client, and each sees only its own
route('POST', '/api/verify/start', ({ body }) => {
  const running = verifyJobs.get(currentWs());
  if (running && !running.done) return { already: true };
  const rows = body.listId
    ? all("SELECT c.id, c.email FROM contacts c JOIN list_members lm ON lm.contact_id=c.id WHERE lm.list_id=? AND c.status='subscribed'", body.listId)
    : all("SELECT id, email FROM contacts WHERE status='subscribed'");
  need(rows.length, 'No subscribed contacts to check.');
  const job = { done: false, total: rows.length, progress: 0, problems: [] };
  verifyJobs.set(currentWs(), job);
  verifyMany(rows, (d) => { job.progress = d; }).then((res) => {
    tx(() => res.forEach((r, i) => {
      run('UPDATE contacts SET verify=?, verify_note=? WHERE id=?', r.status, r.reasons.join('; ') + (r.suggestion ? ` → did you mean ${r.suggestion}?` : ''), rows[i].id);
      if (r.status !== 'ok') job.problems.push({ id: rows[i].id, email: rows[i].email, status: r.status, note: r.reasons.join('; '), suggestion: r.suggestion });
    }));
    job.counts = { ok: res.filter((r) => r.status === 'ok').length, risky: job.problems.filter((p) => p.status === 'risky').length, invalid: job.problems.filter((p) => p.status === 'invalid').length };
    job.done = true;
  }).catch((e) => { job.done = true; job.error = e.message; });
  return { started: true, total: rows.length };
});
route('GET', '/api/verify/status', () => { const job = verifyJobs.get(currentWs()); return job ? { ...job, problems: job.problems.slice(0, 200) } : { none: true }; });
route('POST', '/api/verify/apply', ({ body }) => {
  const levels = body.includeRisky ? ['invalid', 'risky'] : ['invalid'];
  const rows = all(`SELECT id, email FROM contacts WHERE status='subscribed' AND verify IN (${levels.map(() => '?').join(',')})`, ...levels);
  tx(() => rows.forEach((r) => { run("UPDATE contacts SET status='bounced' WHERE id=?", r.id); suppress(r.email, 'invalid address'); }));
  return { suppressed: rows.length };
});

route('GET', '/api/suppressions', ({ query }) => {
  const q = `%${query.q || ''}%`;
  return { total: get('SELECT COUNT(*) n FROM suppressions').n, rows: all('SELECT * FROM suppressions WHERE email LIKE ? ORDER BY id DESC LIMIT 300', q) };
});
route('POST', '/api/suppressions', ({ body }) => {
  const emails = String(body.emails || '').split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(isEmail);
  need(emails.length, 'Enter at least one valid email address.');
  tx(() => emails.forEach((e) => { suppress(e, body.reason || 'manual'); run("UPDATE contacts SET status='unsubscribed' WHERE email=? AND status='subscribed'", e); }));
  return { added: emails.length };
});
route('DELETE', '/api/suppressions/:id', ({ params }) => { run('DELETE FROM suppressions WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/suppressions/export', () => ({ __raw: ['email,reason,date', ...all('SELECT * FROM suppressions ORDER BY id').map((r) => [r.email, r.reason, new Date(r.created_at).toISOString()].map(csvCell).join(','))].join('\r\n'), type: 'text/csv', filename: 'suppression-list.csv' }));

// ---------- segments ----------
route('GET', '/api/segments', () => all('SELECT * FROM segments ORDER BY name').map((s) => ({ ...s, rules: safeJson(s.rules, []), count: segmentCount(s) })));
const checkedRules = (r) => { try { validateRules(r || []); } catch (e) { e.status = 400; throw e; } return r || []; };
route('POST', '/api/segments', ({ body }) => ({ id: Number(run('INSERT INTO segments(name,match,rules,created_at) VALUES(?,?,?,?)', need(body.name?.trim(), 'Give the segment a name.'), body.match === 'any' ? 'any' : 'all', JSON.stringify(checkedRules(body.rules)), now()).lastInsertRowid) }));
route('PUT', '/api/segments/:id', ({ params, body }) => { need(get('SELECT 1 x FROM segments WHERE id=?', params.id), 'That segment no longer exists.'); run('UPDATE segments SET name=?, match=?, rules=? WHERE id=?', need(body.name?.trim(), 'Give the segment a name.'), body.match === 'any' ? 'any' : 'all', JSON.stringify(checkedRules(body.rules)), params.id); return { ok: true }; });
route('DELETE', '/api/segments/:id', ({ params }) => { mustBeFree([...inUse('excludeSegments', params.id), ...inUse('segments', params.id)], 'segment'); run('DELETE FROM segments WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/segments/preview', ({ body }) => {
  try {
    const rows = segmentContacts({ match: body.match, rules: body.rules || [] });
    return { count: rows.length, sample: rows.slice(0, 8).map((r) => r.email) };
  } catch (e) { e.status = 400; e.message = 'That rule could not be applied: ' + e.message; throw e; }
});

// ---------- blocklists ----------
// ---- more delivery tooling: link check before sending, the rules Gmail and Yahoo apply, per-provider results, a daily watch on your setup
route('POST', '/api/deliverability/links', async ({ body }) => {
  let tpl = body;
  if (body.campaign_id) { const c = need(get('SELECT * FROM campaigns WHERE id=?', Number(body.campaign_id)), 'Campaign not found.'); tpl = { mode: c.mode, html: c.html, text: c.text }; }
  need(String(tpl.html || '').trim() || String(tpl.text || '').trim(), 'There is no email to check yet.');
  return checkLinks(tpl);
});
route('GET', '/api/deliverability/rules', () => bulkSenderRules());
route('GET', '/api/deliverability/providers', ({ query }) => providerReport(Number(query.days) || 30));
route('GET', '/api/deliverability/watch', () => watchState());
route('PUT', '/api/deliverability/watch', ({ body }) => { setWatch(body.on !== false); return watchState(); });
route('POST', '/api/deliverability/watch/run', async () => { const r = await runWatch({ notify: (s, t) => notifyOwner(s, t, 'domainwatch') }); return { ...r, ...watchState() }; });
route('POST', '/api/deliverability/blocklist', async ({ body }) => {
  let targets = body.targets;
  if (!targets?.length) {
    targets = [];
    for (const a of all('SELECT * FROM accounts')) {
      const dom = (a.from_email || '').split('@')[1];
      if (dom && !dom.endsWith('.local')) targets.push({ value: dom, kind: 'domain' });
      if (a.type === 'smtp' && a.host) targets.push({ value: a.host, kind: 'host' });
    }
    targets = targets.filter((t, i, arr) => arr.findIndex((x) => x.value === t.value && x.kind === t.kind) === i);
  }
  need(targets.length, 'Nothing to check yet. Add a sending account, or type a domain or IP.');
  const results = await checkTargets(targets);
  if (!body.targets?.length) rememberBlocklist(results);
  return { results };
});
route('POST', '/api/campaigns/:id/check-links', async ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const hosts = new Set();
  for (const m of (c.html + ' ' + c.text).matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) hosts.add(m[1].toLowerCase().replace(/^www\./, ''));
  const list = [...hosts].filter((h) => !['example.com', 'localhost'].includes(h)).slice(0, 15);
  return { results: await checkTargets(list.map((value) => ({ value, kind: 'domain' }))) };
});


// ---------- clients (workspaces) ----------
const WS_COLORS = ['#2563eb', '#16a34a', '#db2777', '#ea580c', '#7c3aed', '#0891b2', '#ca8a04', '#dc2626'];
const DAY = 86400000;
/** Everything the Clients page shows about one client, read straight from that client's own data. */
function clientStats(w) {
  const d = workspaceDb(w.id), one = (sql, ...p) => d.prepare(sql).get(...p), n = (sql, ...p) => one(sql, ...p)?.n || 0;
  const setting = (k) => one('SELECT value FROM settings WHERE key=?', k)?.value || '';
  const t = Date.now(), t30 = t - 30 * DAY, rate = (a, b) => (b ? Math.round(a / b * 1000) / 10 : null);
  const sent30 = n("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>?", t30);
  const opens = n("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type='open' AND m.status='sent' AND m.sent_at>?", t30);
  const clicks = n("SELECT COUNT(DISTINCT e.message_id) n FROM events e JOIN messages m ON m.id=e.message_id WHERE e.type='click' AND m.status='sent' AND m.sent_at>?", t30);
  const bounced30 = n("SELECT COUNT(*) n FROM messages WHERE status='bounced' AND sent_at>?", t30);
  const complaints30 = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='complaint' AND created_at>?", t30);
  const unsubs30 = n("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='unsub' AND created_at>?", t30);
  const next = one("SELECT id, name, scheduled_at FROM campaigns WHERE status='scheduled' AND scheduled_at>? ORDER BY scheduled_at LIMIT 1", t);
  const s = {
    contacts: n("SELECT COUNT(*) n FROM contacts WHERE status='subscribed'"), new_contacts30: n("SELECT COUNT(*) n FROM contacts WHERE created_at>? AND status IN ('subscribed','pending')", t30),
    campaigns: n('SELECT COUNT(*) n FROM campaigns WHERE COALESCE(archived,0)=0'), sent_campaigns: n("SELECT COUNT(*) n FROM campaigns WHERE status IN ('sent','sending')"),
    sending: n("SELECT COUNT(*) n FROM campaigns WHERE status='sending'"), paused: n("SELECT COUNT(*) n FROM campaigns WHERE status='paused'"),
    sent30, open_rate: rate(opens, sent30), click_rate: rate(clicks, sent30), bounce_rate: rate(bounced30, sent30 + bounced30), unsubs30, complaints30,
    last_sent_at: one("SELECT MAX(sent_at) m FROM messages WHERE status='sent'")?.m || null,
    next_send_at: next?.scheduled_at || null, next_send_name: next?.name || '', scheduled7: n("SELECT COUNT(*) n FROM campaigns WHERE status='scheduled' AND scheduled_at BETWEEN ? AND ?", t, t + 7 * DAY),
    waiting_approval: n("SELECT COUNT(*) n FROM campaigns WHERE require_approval=1 AND status IN ('draft','scheduled')"),
    accounts: n("SELECT COUNT(*) n FROM accounts WHERE type<>'sink'"), problems: n("SELECT COUNT(*) n FROM accounts WHERE COALESCE(auth_error,'')<>''"),
    forms: n('SELECT COUNT(*) n FROM forms'), replies: n("SELECT COUNT(*) n FROM approvals WHERE by_client=1 AND seen=0 AND status IN ('approved','changes')"),
  };
  const sched = safeJson(setting('report_schedule'), {});
  const steps = [
    { id: 'brand', label: 'Set the brand (name, colour, logo)', done: !!setting('brand_kit'), go: '#/templates/brand', action: 'Set brand' },
    { id: 'account', label: 'Connect a sending account', done: s.accounts > 0, go: '#/settings', action: 'Add account' },
    { id: 'contacts', label: 'Add contacts', done: s.contacts > 0, go: '#/contacts', action: 'Import contacts' },
    { id: 'form', label: 'Put a signup form on their website', done: s.forms > 0, go: '#/forms', action: 'Create a form', optional: true },
    { id: 'campaign', label: 'Send the first campaign', done: s.sent_campaigns > 0, go: '#/campaign/new', action: 'Write a campaign' },
    { id: 'report', label: 'Share results: report emails or the client portal', done: !!sched.enabled || !!setting('portal_token'), go: '#/reports', action: 'Set up reports' },
  ];
  const issues = [];
  if (s.problems) issues.push({ kind: 'login', text: s.problems > 1 ? `${s.problems} sending accounts cannot sign in` : 'A sending account cannot sign in', go: '#/settings', action: 'Fix it' });
  if (s.replies) issues.push({ kind: 'reply', text: `${s.replies} client ${s.replies > 1 ? 'replies' : 'reply'} to review`, go: '#/campaigns', action: 'Review' });
  if (s.paused) issues.push({ kind: 'paused', text: `${s.paused} campaign${s.paused > 1 ? 's' : ''} paused`, go: '#/campaigns', action: 'Open' });
  if (s.bounce_rate !== null && s.bounce_rate > 5 && sent30 >= 50) issues.push({ kind: 'bounce', text: `High bounce rate (${s.bounce_rate}%)`, go: '#/deliverability', action: 'Clean the list' });
  if (complaints30 > 0 && sent30 > 0 && complaints30 / sent30 > 0.001) issues.push({ kind: 'complaint', text: `${complaints30} spam complaint${complaints30 > 1 ? 's' : ''} in 30 days`, go: '#/deliverability', action: 'Check' });
  const required = steps.filter((x) => !x.optional), done = steps.filter((x) => x.done).length;
  const onboarding = !s.accounts || !s.contacts;
  const health = w.archived ? 'archived' : issues.length ? 'attention' : onboarding ? 'new' : (s.campaigns && (!s.last_sent_at || t - s.last_sent_at > 60 * DAY) && !s.next_send_at ? 'idle' : 'good');
  return { ...s, steps, issues, progress: Math.round(done / steps.length * 100), next_step: required.find((x) => !x.done) || null, health };
}
const clientMeta = (w) => ({ contact_name: w.contact_name || '', contact_email: w.contact_email || '', website: w.website || '', industry: w.industry || '', pinned: !!w.pinned, has_notes: !!(w.notes || '').trim() });
route('GET', '/api/workspaces', ({ ws, allowed }) => {
  const list = listWorkspaces().filter((w) => canSee(allowed, w.id)).map((w) => ({ id: w.id, name: w.name, color: w.color, archived: !!w.archived, created_at: w.created_at, ...clientMeta(w), ...clientStats(w) }));
  const upcoming = [];
  for (const w of list.filter((x) => !x.archived)) for (const c of workspaceDb(w.id).prepare("SELECT id, name, scheduled_at FROM campaigns WHERE status='scheduled' AND scheduled_at BETWEEN ? AND ? ORDER BY scheduled_at LIMIT 5").all(Date.now(), Date.now() + 7 * DAY)) upcoming.push({ ws: w.id, client: w.name, color: w.color, id: c.id, name: c.name, at: c.scheduled_at });
  upcoming.sort((a, b) => a.at - b.at);
  return { current: ws, workspaces: list, upcoming: upcoming.slice(0, 12) };
});
route('GET', '/api/workspaces/:id/summary', ({ params, allowed }) => {
  if (!canSee(allowed, params.id)) throw noAccess();
  const id = Number(params.id), w = need(listWorkspaces().find((x) => x.id === id), 'Client not found'), d = workspaceDb(id);
  const base = { id: w.id, name: w.name, color: w.color, archived: !!w.archived, created_at: w.created_at, notes: w.notes || '', ...clientMeta(w), ...clientStats(w) };
  const recent = d.prepare("SELECT id, name, status, sent_at, scheduled_at, created_at FROM campaigns WHERE COALESCE(archived,0)=0 ORDER BY COALESCE(sent_at, scheduled_at, created_at) DESC LIMIT 8").all().map((c) => ({
    ...c, at: c.sent_at || c.scheduled_at || c.created_at,
    sent: d.prepare("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'").get(c.id).n,
    opens: d.prepare("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='open'").get(c.id).n,
  }));
  const t0 = Date.now() - 29 * DAY, pad = (n) => String(n).padStart(2, '0'), ymd = (ms) => { const x = new Date(ms); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const by = {}; for (const r of d.prepare("SELECT sent_at FROM messages WHERE status='sent' AND sent_at>?").all(t0 - DAY)) { const k = ymd(r.sent_at); by[k] = (by[k] || 0) + 1; }
  const series = Array.from({ length: 30 }, (_, i) => { const k = ymd(t0 + i * DAY); return { d: k, n: by[k] || 0 }; });
  const accounts = d.prepare("SELECT name, type, from_email, COALESCE(auth_error,'') auth_error FROM accounts ORDER BY id").all();
  return { ...base, recent, series, accounts };
});
const clientVals = (body, cur = {}) => {
  const pick = (k) => (body[k] === undefined ? cur[k] : body[k]);
  const str = (k, max) => String(pick(k) ?? '').trim().slice(0, max);
  const email = str('contact_email', 120); need(!email || isEmail(email), 'That contact email does not look right.');
  const web = str('website', 200); need(!web || /^https?:\/\/[^\s"'<>]+$/i.test(web), 'The website must start with https://');
  return { contact_name: str('contact_name', 80), contact_email: email, website: web, industry: str('industry', 60), notes: str('notes', 4000), pinned: !!pick('pinned') };
};
route('POST', '/api/workspaces', ({ body }) => {
  const name = String(body.name || '').trim().slice(0, 60);
  need(name, 'Type the client’s name.');
  need(!listWorkspaces().some((w) => w.name.toLowerCase() === name.toLowerCase()), 'You already have a client with that name.');
  const meta = clientVals(body);
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : WS_COLORS[listWorkspaces().length % WS_COLORS.length];
  const src = body.copy_from ? need(listWorkspaces().find((x) => x.id === Number(body.copy_from)), 'The client to copy from was not found.') : null;
  const id = createWorkspace(name, color);
  updateWorkspaceMeta(id, meta);
  let copied = 0;
  if (src) {                                              // reuse your templates; contacts, accounts and passwords are never copied
    const from = workspaceDb(src.id), to = workspaceDb(id);
    const ins = to.prepare('INSERT INTO templates(name,mode,subject,preheader,html,text,category,description,starred,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)');
    for (const t of from.prepare('SELECT * FROM templates ORDER BY id').all()) { ins.run(t.name, t.mode, t.subject, t.preheader || '', t.html, t.text, t.category || '', t.description || '', t.starred || 0, Date.now(), Date.now()); copied++; }
  }
  return { id, copied };
});
// A safe place to learn: a client whose only sending account is the test outbox, with made-up people on example.com.
route('POST', '/api/workspaces/sample', () => {
  const name = 'Practice client (sample)';
  const have = listWorkspaces().find((w) => w.name === name);
  if (have) return { id: have.id, existed: true };
  const id = createWorkspace(name, '#0ea5a4');
  inWorkspace(id, () => {
    const acc = Number(run("INSERT INTO accounts(name,type,from_name,from_email,created_at) VALUES(?,?,?,?,?)", 'Practice outbox (nothing is really sent)', 'sink', 'Sunrise Bakery', 'hello@sunrise-bakery.example', now()).lastInsertRowid);
    const list = Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', 'Practice customers', now()).lastInsertRowid);
    const people = [['Ada', 'Okafor'], ['Tunde', 'Bello'], ['Ngozi', 'Eze'], ['Musa', 'Danjuma'], ['Chioma', 'Nwosu'], ['Femi', 'Adeyemi'], ['Zainab', 'Yusuf'], ['Emeka', 'Obi'], ['Bisi', 'Ajayi'], ['Kemi', 'Balogun'], ['Ife', 'Olawale'], ['Sade', 'Ibrahim']];
    people.forEach(([f, l], i) => {
      const cid = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,tags,created_at) VALUES(?,?,?,?,?,?)', `${f}.${l}@example.com`.toLowerCase(), f, l, '{}', i % 3 ? 'practice' : 'practice,vip', now()).lastInsertRowid);
      run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', list, cid);
    });
    const html = '<h1 style="margin:0 0 10px;font-size:24px;">Fresh bread, every morning</h1><p>Hi {{first_name|there}}, this is a practice email from Sunrise Bakery. Nothing here is real, so click anything you like.</p><p><a href="https://example.com/menu">See this week\'s menu</a></p>';
    run('INSERT INTO campaigns(name,account_id,subject,preheader,mode,html,text,audience,created_at) VALUES(?,?,?,?,?,?,?,?,?)', 'Practice: weekly newsletter', acc, 'Fresh bread, every morning', 'A practice email: nothing is really sent', 'html', html,
      'Hi {{first_name|there}}, this is a practice email from Sunrise Bakery. Nothing here is real.', JSON.stringify({ lists: [list] }), now());
  });
  return { id };
});
route('PUT', '/api/workspaces/:id', ({ params, body }) => {
  const id = Number(params.id), w = need(listWorkspaces().find((x) => x.id === id), 'Client not found');
  const name = String(body.name ?? w.name).trim().slice(0, 60);
  need(name, 'The name cannot be empty.');
  need(!listWorkspaces().some((x) => x.id !== id && x.name.toLowerCase() === name.toLowerCase()), 'You already have a client with that name.');
  const color = /^#[0-9a-f]{6}$/i.test(body.color || '') ? body.color : w.color;
  const archived = body.archived === undefined ? !!w.archived : !!body.archived;
  need(!(archived && id === 1) || listWorkspaces().filter((x) => x.id !== 1 && !x.archived).length > 0, 'Keep at least one active client.');
  const meta = clientVals(body, w);
  updateWorkspace(id, name, color, archived);
  updateWorkspaceMeta(id, meta);
  return { ok: true };
});
route('DELETE', '/api/workspaces/:id', ({ params, body }) => {
  const id = Number(params.id), w = need(listWorkspaces().find((x) => x.id === id), 'Client not found');
  need(id !== 1, 'The first client cannot be deleted. You can archive it instead.');
  need(w.archived, 'Archive the client first. Only archived clients can be deleted.');
  need(String(body.confirm || '').trim().toLowerCase() === w.name.toLowerCase(), 'Type the client’s name exactly to confirm.');
  deleteWorkspace(id);
  return { ok: true };
});



// ---------- hosting: status, backups, port test ----------
route('GET', '/api/hosting', () => {
  const url = baseUrl(), e = process.env;
  return {
    url, public_ok: !/localhost|127\.0\.0\.1|\[::1\]/i.test(url), https: /^https:/i.test(url),
    own_domain: !/localhost|127\.0\.0\.1|\[::1\]/i.test(url) && !/(\.onrender\.com|\.fly\.dev|\.railway\.app|\.up\.railway\.app|\.trycloudflare\.com|\.ngrok(-free)?\.(app|io|dev)|\.herokuapp\.com|\.vercel\.app|\.loca\.lt)$/i.test((() => { try { return new URL(url).hostname; } catch { return ''; } })()),
    protected: !!(adminHash() || googleOn()), password_env: !!envHash,
    platform: e.RENDER ? 'Render' : e.FLY_APP_NAME ? 'Fly.io' : e.RAILWAY_ENVIRONMENT ? 'Railway' : '',
    data_dir: DATA_DIR, backup: backupStatus(), node: process.version, host: HOST, encryption: keyInfo(),
  };
});
route('GET', '/api/encryption/key', () => {
  const k = exportKey();
  need(k, 'The encryption key is set by MAILPILOT_SECRET_KEY on this server, so there is nothing to download. Use the same value on the new server.');
  return { __raw: `MailPilot encryption key. Keep it private and separate from your backups.

To use it on another server, set MAILPILOT_SECRET_KEY to the line below.



${k}

`, type: 'text/plain', filename: 'mailpilot-encryption-key.txt' };
});
route('GET', '/api/backup', () => { const b = backupArchive(); return { __raw: b.data, type: 'application/gzip', binary: true, filename: b.name }; });
route('POST', '/api/hosting/ports', async () => {
  const probe = (label, host, port) => new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 4500 });
    const done = (ok, note = '') => { s.destroy(); resolve({ label, host, port, ok, note }); };
    s.once('connect', () => done(true)); s.once('timeout', () => done(false, 'timed out')); s.once('error', (er) => done(false, er.code || er.message));
  });
  const web = (async () => { try { await fetch('https://api.sendgrid.com/', { method: 'HEAD', signal: AbortSignal.timeout(6000) }); return { label: 'Web (HTTPS) services', host: 'api.sendgrid.com', port: 443, ok: true, note: '' }; } catch (er) { return { label: 'Web (HTTPS) services', host: 'api.sendgrid.com', port: 443, ok: false, note: er.name === 'TimeoutError' ? 'timed out' : 'failed' }; } })();
  const results = await Promise.all([
    probe('Sending via SMTP (587)', 'smtp.gmail.com', 587), probe('Sending via SMTP (465)', 'smtp.gmail.com', 465),
    probe('Port 25 (usually blocked, MailPilot does not need it)', 'gmail-smtp-in.l.google.com', 25), probe('Reading mail (IMAP 993)', 'imap.gmail.com', 993), web,
  ]);
  const by = (p) => results.find((r) => r.port === p)?.ok;
  const smtpOk = by(587) || by(465), httpsOk = results.find((r) => r.port === 443).ok;
  const advice = smtpOk ? 'Normal email sending (Gmail, Outlook, your own mail server) can work from here.'
    : httpsOk ? 'This server blocks normal email ports. Send through SendGrid, Mailgun or Amazon SES instead: they work over the web and are not blocked. Add one in Settings → Add account.'
    : 'This server could not reach the internet for email at all. Check the hosting plan’s network settings.';
  return { results, advice };
});

// ---------- client approval of campaigns ----------
const apprLink = (c) => (c.approval_token ? `${baseUrl().replace(/\/$/, '')}/a/${c.approval_token}` : '');
const apprInfo = (c) => ({ required: !!c.require_approval, state: approvalState(c), link: apprLink(c), rounds: approvalRounds(c.id), client: reportBrand().client });
const campaignOf = (id) => need(get('SELECT * FROM campaigns WHERE id=?', id), 'Not found');
route('GET', '/api/campaigns/:id/approval', ({ params }) => apprInfo(campaignOf(params.id)));
route('POST', '/api/campaigns/:id/approval', ({ params, body }) => {
  const c = campaignOf(params.id), a = body.action;
  const editable = () => need(['draft', 'scheduled'].includes(c.status), 'Only drafts and scheduled campaigns can be sent for approval.');
  const complete = () => {
    need(c.subject.trim(), 'Add a subject line first.');
    need((c.mode === 'text' ? c.text : c.html).trim(), 'The email body is empty.');
    need(c.account_id, 'Choose a sending account first.');
  };
  if (a === 'request') {
    editable(); complete();
    need(approvalState(c) !== 'approved', 'This email is already approved. Nothing has changed since.');
    requestApproval(c);
  } else if (a === 'manual') { editable(); complete(); manualApprove(c, body.note); }
  else if (a === 'renew') { need(c.require_approval, 'Approval is not turned on for this campaign.'); run('UPDATE campaigns SET approval_token=? WHERE id=?', newToken(), c.id); }
  else if (a === 'off') run("UPDATE campaigns SET require_approval=0, approval_token='' WHERE id=?", c.id);
  else need(false, 'Unknown action.');
  return apprInfo(campaignOf(c.id));
});
route('POST', '/api/campaigns/:id/approval/seen', ({ params }) => { markSeen(Number(params.id)); return { ok: true }; });

// What the client sees. The link is a long random secret; nothing here exposes any contact's details.
const sampleSubject = (s) => (s ? buildEmail({ mode: 'text', subject: s, text: '' }, SAMPLE_CONTACT, { preview: true }).subject : '');
function approvalPublic(c) {
  const aud = safeJson(c.audience, {}), names = [];
  if (aud.all) names.push('All subscribed contacts');
  for (const id of aud.lists || []) { const l = get('SELECT name FROM lists WHERE id=?', id); if (l) names.push(l.name); }
  for (const id of aud.segments || []) { const g = get('SELECT name FROM segments WHERE id=?', id); if (g) names.push(g.name); }
  const usual = get('SELECT from_name, from_email, from_extra FROM accounts WHERE id=?', c.account_id), acc = usual && senderFor(usual, c.from_addr);
  const b = reportBrand();
  return {
    client: b.client, agency: b.agency, logo: b.logo, hash: contentHash(c), state: approvalState(c),
    // the reviewer reads the subject as a recipient would, with the same sample person the preview below uses
    campaign: { name: c.name, subject: sampleSubject(c.subject), subject_b: sampleSubject(c.subject_b), preheader: c.preheader, audience: names, recipients: resolveAudience(c.audience).length, scheduled_at: c.scheduled_at || null,
      from: acc ? (acc.from_name ? `${acc.from_name} <${acc.from_email}>` : acc.from_email) : 'Not chosen yet' },
    rounds: approvalRounds(c.id).map((r) => ({ round: r.round, status: r.status, reviewer: r.reviewer, comment: r.comment, requested_at: r.requested_at, decided_at: r.decided_at })),
  };
}
const reviewHits = new Map(); // ip -> recent review attempts (limit: 40 per hour)
function tooManyReviews(ip) {
  const t = Date.now(), arr = (reviewHits.get(ip) || []).filter((x) => t - x < 3600000);
  arr.push(t); reviewHits.set(ip, arr);
  if (reviewHits.size > 5000) reviewHits.clear();
  return arr.length > 40;
}
async function handleApproval(req, res, url) {
  const m = url.pathname.match(/^\/a\/((?:w\d+x)?[a-f0-9]{24})(?:\/(data|preview|decide))?$/);
  if (!m) return false;
  const c = get("SELECT * FROM campaigns WHERE approval_token=? AND approval_token<>''", m[1]);
  const hdr = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' };
  const html = (code, body, { frame, ...extra } = {}) => { res.writeHead(code, { ...hdr, ...(frame ? {} : { 'X-Frame-Options': 'DENY' }), 'Content-Type': 'text/html; charset=utf-8', ...extra }); res.end(body); return true; };
  const json = (code, o) => { res.writeHead(code, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); return true; };
  if (!c) return html(404, pageShell('Link not available', '<h2>This review link is not active.</h2><p>Ask the person who sent it for a new link.</p>'));
  if (!m[2] && req.method === 'GET') return html(200, approvalPage(m[1]));
  if (m[2] === 'data' && req.method === 'GET') return json(200, approvalPublic(c));
  if (m[2] === 'preview' && req.method === 'GET') {
    const built = buildEmail({ mode: c.mode, subject: c.subject, subject_b: '', preheader: c.preheader, html: c.html, text: c.text, show_header: c.show_header, show_footer: c.show_footer }, SAMPLE_CONTACT, { preview: true, address: getSetting('company_address') });
    const doc = c.mode === 'text'
      ? `<!doctype html><meta charset="utf-8"><body style="font:15px/1.6 ui-monospace,Menlo,Consolas,monospace;padding:20px;white-space:pre-wrap;color:#222;word-break:break-word">${esc(built.text)}</body>`
      : (/<head[^>]*>/i.test(built.html) ? built.html.replace(/<head[^>]*>/i, (h) => h + '<base target="_blank">') : '<base target="_blank">' + built.html);
    return html(200, doc, { frame: true, 'Content-Security-Policy': "default-src 'none'; img-src * data:; style-src * 'unsafe-inline'; font-src *; frame-ancestors 'self'" });
  }
  if (m[2] === 'decide' && req.method === 'POST') {
    const o = req.headers.origin;
    if (crossOrigin(req)) return json(403, { error: 'Cross-origin request blocked' });
    if (tooManyReviews(clientIp(req))) return json(429, { error: 'Too many attempts. Please try again later.' });
    const raw = await readBody(req, 40000);
    if (raw.length > 8000) return json(413, { error: 'Too large' });
    const b = jsonBody(raw);
    try {
      decide(c, { decision: b.decision, name: b.name, comment: b.comment, seenHash: b.hash });
      emit('approval', { campaign_id: c.id, campaign: c.name, decision: b.decision === 'approve' ? 'approved' : 'changes_requested', reviewer: String(b.name || '').slice(0, 80), comment: String(b.comment || '').slice(0, 1500) });
    } catch (e) { return json(e.status || 400, { error: e.message }); }
    const client = reportBrand().client || 'Your client', who = String(b.name || '').trim().slice(0, 80);
    const verb = b.decision === 'approve' ? 'approved' : 'asked for changes to';
    notifyOwner(`${client}: ${who} ${verb} “${c.name}”`, `${who} ${verb} the email “${c.name}” (subject: ${c.subject}) for ${client}.\r\n\r\n${b.comment ? 'Their comment:\r\n' + String(b.comment).slice(0, 1500) + '\r\n\r\n' : ''}Open MailPilot, switch to ${client} and go to Campaigns.`, 'approval').catch(() => {});
    return json(200, approvalPublic(get('SELECT * FROM campaigns WHERE id=?', c.id)));
  }
  return html(405, pageShell('Not allowed', '<h2>Not allowed</h2>'));
}


// ---------- automatic report emails, portal link, calendar ----------
route('GET', '/api/report/schedule', () => { const s = getSchedule(); return { ...s, next: nextSend(s) }; });
route('PUT', '/api/report/schedule', ({ body }) => { const s = saveSchedule(body); return { ...s, next: nextSend(s) }; });
route('POST', '/api/report/schedule/send', async ({ body }) => {
  const to = (Array.isArray(body.to) ? body.to : String(body.to || '').split(/[\s,;]+/)).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  for (const a of to) need(isEmail(a), `“${a}” does not look like an email address.`);
  try { return await sendReportNow({ range: ['7', '30', 'lastmonth'].includes(body.range) ? body.range : 'lastmonth', to, baseUrl: baseUrl(), test: body.test !== false }); }
  catch (e) { if (!e.status) { e.message = friendlyError(e); e.friendly = true; } throw e; }
});
const portalLink = () => { const t = getSetting('portal_token'); return { enabled: !!t, url: t ? `${baseUrl().replace(/\/$/, '')}/p/${t}` : '' }; };
route('GET', '/api/portal', () => portalLink());
route('POST', '/api/portal', ({ body }) => {
  if (body.action === 'revoke') setSetting('portal_token', ''); else if (body.action === 'renew' || !getSetting('portal_token')) setSetting('portal_token', newToken());
  return portalLink();
});
route('GET', '/api/calendar', ({ query, allowed }) => {
  const m = /^(\d{4})-(\d{2})$/.exec(String(query.month || ''));
  const t = new Date(), d0 = m ? new Date(+m[1], +m[2] - 1, 1) : new Date(t.getFullYear(), t.getMonth(), 1);
  let from = d0.getTime(), to = new Date(d0.getFullYear(), d0.getMonth() + 1, 1).getTime();
  if (/^\d{10,14}$/.test(String(query.from || '')) && /^\d{10,14}$/.test(String(query.to || ''))) { from = Number(query.from); to = Number(query.to); need(to > from && to - from <= 100 * 86400000, 'Choose a shorter range (up to 100 days).'); }
  const list = query.all === '1' ? activeWorkspaces().filter((w) => canSee(allowed, w.id)) : listWorkspaces().filter((w) => w.id === currentWs());
  const items = [], drafts = [];
  for (const w of list) inWorkspace(w.id, () => {
    for (const c of all('SELECT * FROM campaigns')) {
      const at = c.status === 'sent' ? c.sent_at : c.status === 'scheduled' ? c.scheduled_at : ['sending', 'paused'].includes(c.status) ? (c.sent_at || c.created_at) : null;
      const b = { ws: w.id, client: w.name, color: w.color, id: c.id, name: c.name, subject: c.subject, status: c.status, archived: !!c.archived, approval: c.require_approval ? approvalState(c) : 'none' };
      if (at && at >= from && at < to) {
        const x = { ...b, at };
        if (c.status === 'scheduled') x.recipients = resolveAudience(c.audience).length;
        else { x.recipients = get("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", c.id).n; x.opens = get("SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type='open'", c.id).n; }
        items.push(x);
      } else if (!at && c.status === 'draft') drafts.push({ ...b, created_at: c.created_at });
    }
  });
  items.sort((a, b) => a.at - b.at);
  const pad = (n) => String(n).padStart(2, '0'), ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const notes = all('SELECT id, day, title, color FROM cal_notes WHERE day>=? AND day<=? ORDER BY day, id', ymd(from - 86400000), ymd(to + 86400000));
  return { month: `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}`, from, to, items, drafts: drafts.filter((d) => !d.archived).slice(0, 60), notes };
});
// short notes on a day (a reminder, a deadline, "Black Friday starts"); they belong to the client you are working in
const noteBody = (body) => {
  const day = String(body.day || ''); need(/^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(new Date(day + 'T00:00:00Z').getTime()), 'Choose a day.');
  const title = need(String(body.title || '').trim().slice(0, 120), 'Write a few words for the note.');
  const color = /^#[0-9a-f]{6}$/i.test(String(body.color || '')) ? body.color : '';
  return { day, title, color };
};
route('POST', '/api/calendar/notes', ({ body }) => {
  const n = noteBody(body); need(get('SELECT COUNT(*) n FROM cal_notes').n < 2000, 'There are too many notes. Delete some old ones.');
  return { id: Number(run('INSERT INTO cal_notes(day,title,color,created_at) VALUES(?,?,?,?)', n.day, n.title, n.color, now()).lastInsertRowid), ...n };
});
route('PUT', '/api/calendar/notes/:id', ({ params, body }) => {
  need(get('SELECT id FROM cal_notes WHERE id=?', params.id), 'Not found');
  const n = noteBody(body); run('UPDATE cal_notes SET day=?, title=?, color=? WHERE id=?', n.day, n.title, n.color, params.id); return { ok: true, ...n };
});
route('DELETE', '/api/calendar/notes/:id', ({ params }) => { run('DELETE FROM cal_notes WHERE id=?', params.id); return { ok: true }; });

// Public, read-only portal page for a client (a long random link; totals only, never contact details).
async function handlePortal(req, res, url) {
  const m = url.pathname.match(/^\/p\/((?:w\d+x)?[a-f0-9]{24})(?:\/(data))?$/);
  if (!m) return false;
  const want = getSetting('portal_token');
  const ok = !!want && m[1].length === want.length && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(want));
  const hdr = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY' };
  if (!ok || req.method !== 'GET') { res.writeHead(404, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' }); res.end(pageShell('Not available', '<h2>This link is not active.</h2><p>Ask the person who sent it for a new link.</p>')); return true; }
  if (m[2] === 'data') { res.writeHead(200, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(portalData(baseUrl()))); return true; }
  res.writeHead(200, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' }); res.end(portalPage(m[1])); return true;
}

// ---------- connecting other tools: API keys, the public API, outgoing webhooks ----------
route('GET', '/api/keys', () => all('SELECT id, name, prefix, created_at, last_used FROM api_keys ORDER BY id DESC'));
route('POST', '/api/keys', ({ body }) => {
  const name = need(String(body.name || '').trim().slice(0, 60), 'Give the key a name, for example “Website form”.');
  const key = newKey(currentWs());
  const id = Number(run('INSERT INTO api_keys(name,prefix,hash,created_at) VALUES(?,?,?,?)', name, key.slice(0, 14), hashKey(key), now()).lastInsertRowid);
  return { id, name, key }; // the full key is shown this one time only
});
route('DELETE', '/api/keys/:id', ({ params }) => { run('DELETE FROM api_keys WHERE id=?', params.id); return { ok: true }; });
route('GET', '/api/outhooks', () => ({ hooks: all('SELECT * FROM webhooks ORDER BY id').map(hookOut), events: HOOK_EVENTS }));
route('POST', '/api/outhooks', async ({ body }) => {
  const h = await cleanHook(body);
  need(get('SELECT COUNT(*) n FROM webhooks').n < 10, 'You can have up to 10 webhooks.');
  const id = Number(run('INSERT INTO webhooks(name,url,events,secret,active,created_at) VALUES(?,?,?,?,1,?)', h.name, h.url, h.events, sealSecret(newSecret()), now()).lastInsertRowid);
  return hookOut(get('SELECT * FROM webhooks WHERE id=?', id));
});
route('PUT', '/api/outhooks/:id', async ({ params, body }) => {
  const cur = need(get('SELECT * FROM webhooks WHERE id=?', params.id), 'Not found');
  const h = await cleanHook(body, cur);
  run('UPDATE webhooks SET name=?, url=?, events=?, active=? WHERE id=?', h.name, h.url, h.events, body.active === undefined ? cur.active : body.active ? 1 : 0, params.id);
  return hookOut(get('SELECT * FROM webhooks WHERE id=?', params.id));
});
route('DELETE', '/api/outhooks/:id', ({ params }) => { run('DELETE FROM webhooks WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/outhooks/:id/test', async ({ params }) => sendTest(currentWs(), need(get('SELECT * FROM webhooks WHERE id=?', params.id), 'Not found')));

// The public API. Not behind the admin sign-in: the API key is the credential, and it belongs to one client.
async function handleV1(req, res, url) {
  if (!url.pathname.startsWith('/api/v1/')) return false;
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); return true; };
  const auth = String(req.headers.authorization || '');
  const key = /^Bearer mp_\d+_[a-f0-9]{32}$/.test(auth) ? get('SELECT * FROM api_keys WHERE hash=?', hashKey(auth.slice(7))) : null;
  if (!key) return json(401, { error: 'Missing or invalid API key. Send it as the header  Authorization: Bearer <your key>' });
  try {
    let body = {};
    if (req.method === 'POST') { const raw = await readBody(req, 400000); if (raw.length > 200000) return json(413, { error: 'That request is too large.' }); body = raw.trim() ? JSON.parse(raw) : {}; if (!body || typeof body !== 'object') return json(400, { error: 'The request body must be a JSON object.' }); }
    const [code, out] = await v1Route(req.method, url.pathname.slice(7), Object.fromEntries(url.searchParams), body, key);
    return json(code, out);
  } catch (e) { return json(e instanceof SyntaxError ? 400 : e.status || 500, { error: e instanceof SyntaxError ? 'The request body must be JSON.' : publicError(e) }); }
}

// ---------- client reports ----------
const REPORT_SECTIONS = ['summary', 'kpis', 'highlights', 'tips', 'chart', 'campaigns', 'automations', 'links', 'list', 'times'];
const REPORT_RANGES = ['7', '30', '90', 'month', 'lastmonth', 'quarter', 'lastquarter', 'year'];
/** How this client's report looks and what it shows: title, colour, footer, which sections, goals, comparison. */
function cleanReportStyle(x) {
  x = x && typeof x === 'object' ? x : {};
  const sections = {}; for (const k of REPORT_SECTIONS) sections[k] = x.sections?.[k] !== false;
  const goal = (v) => { const n = Number(v); return v !== '' && v !== null && v !== undefined && Number.isFinite(n) && n > 0 && n <= 100 ? Math.round(n * 10) / 10 : null; };
  return {
    title: String(x.title || '').trim().slice(0, 60), accent: /^#[0-9a-f]{6}$/i.test(x.accent || '') ? x.accent.toLowerCase() : '', footer: String(x.footer || '').trim().slice(0, 300), sections,
    goals: { open_rate: goal(x.goals?.open_rate), click_rate: goal(x.goals?.click_rate), max_unsub: goal(x.goals?.max_unsub), max_bounce: goal(x.goals?.max_bounce) },
    compare: x.compare !== false, allow_period: x.allow_period !== false, default_range: REPORT_RANGES.includes(x.default_range) ? x.default_range : '30',
  };
}
const reportStyle = () => cleanReportStyle(safeJson(getSetting('report_style', '{}'), {}));
const reportBrand = () => ({
  agency: getSetting('agency_name'), logo: getSetting('agency_logo'), note: getSetting('report_note'), style: reportStyle(),
  client: (listWorkspaces().find((w) => w.id === currentWs()) || {}).name || '',
});
const reportData = (q) => { const r = rangeFromQuery(q); return { ...buildReport(r.from, r.to), label: r.label, brand: reportBrand() }; };
const reportExpiry = () => Number(getSetting('report_token_expires', '0')) || 0;
const reportLink = () => {
  const t = getSetting('report_token'), exp = reportExpiry();
  return { enabled: !!t, url: t ? `${baseUrl().replace(/\/$/, '')}/r/${t}` : '', expires_at: exp || null, expired: !!(t && exp && Date.now() > exp), views: Number(getSetting('report_views', '0')) || 0, last_view: Number(getSetting('report_last_view', '0')) || null };
};
route('GET', '/api/report', ({ query }) => reportData(query));
// every active client side by side, for the same period (the agency's overview)
route('GET', '/api/report/overview', ({ query, allowed }) => {
  const r = rangeFromQuery(query), pick = (x) => ({ sent: x.sent, delivered: x.delivered, opens: x.opens, clicks: x.clicks, unsubs: x.unsubs, bounced: x.bounced, people: x.people, openRate: x.openRate, clickRate: x.clickRate, unsubRate: x.unsubRate, bounceRate: x.bounceRate });
  const clients = activeWorkspaces().filter((w) => canSee(allowed, w.id)).map((w) => inWorkspace(w.id, () => {
    const rep = buildReport(r.from, r.to);
    return { id: w.id, name: w.name, color: w.color, current: pick(rep.current), previous: pick(rep.previous), list: rep.list, campaigns: rep.campaigns.length, goals: reportStyle().goals };
  }));
  const sum = (k) => clients.reduce((t, c) => t + c.current[k], 0), d = Math.max(sum('delivered'), 1);
  const totals = { sent: sum('sent'), delivered: sum('delivered'), opens: sum('opens'), clicks: sum('clicks'), unsubs: sum('unsubs'), bounced: sum('bounced'), people: sum('people'), subscribers: clients.reduce((t, c) => t + c.list.size, 0), newContacts: clients.reduce((t, c) => t + c.list.newContacts, 0) };
  totals.openRate = totals.opens / d; totals.clickRate = totals.clicks / d; totals.unsubRate = totals.unsubs / d; totals.bounceRate = totals.bounced / Math.max(totals.sent, 1);
  return { range: { from: r.from, to: r.to }, label: r.label, clients, totals };
});
// ---------- locations
route('GET', '/api/geo', () => geoStatus());
route('POST', '/api/geo/download', ({ body }) => { startDownload(body.edition); return geoStatus(); });
route('POST', '/api/geo/enabled', ({ body }) => { setGeoEnabled(!!body.on); return geoStatus(); });
route('DELETE', '/api/geo', () => { removeGeo(); return geoStatus(); });
route('GET', '/api/geo/lookup', ({ query }) => {
  const ip = String(query.ip || '').trim();
  need(ip.length <= 45 && ipBytes(ip), 'Type a public IP address, for example 8.8.8.8.');
  return { ip, place: lookupIp(ip) };
});
route('GET', '/api/contacts/countries', () => all("SELECT country, COUNT(*) n FROM contacts WHERE country<>'' GROUP BY country ORDER BY n DESC"));
route('GET', '/api/analytics', ({ query }) => buildAnalytics(query));
route('GET', '/api/report/settings', () => ({ ...reportBrand(), link: reportLink() }));
route('PUT', '/api/report/settings', ({ body, role }) => {
  // The agency name and logo appear on every client's report, so only the admin changes them.
  const owner = role !== 'operator';
  const logo = String(body.logo || '').trim();
  need(!logo || /^https:\/\/[^\s"'<>]+$/i.test(logo), 'The logo address must start with https://');
  if (owner) { setSetting('agency_name', String(body.agency || '').trim().slice(0, 80)); setSetting('agency_logo', logo); }
  setSetting('report_note', String(body.note || '').slice(0, 2000));
  if (body.style !== undefined) setSetting('report_style', JSON.stringify(cleanReportStyle(body.style)));
  return { ok: true, style: reportStyle() };
});
route('POST', '/api/report/link', ({ body }) => {
  const days = [0, 7, 30, 90, 365].includes(Number(body.days)) ? Number(body.days) : null;
  const fresh = () => { setSetting('report_token', newToken()); setSetting('report_views', '0'); setSetting('report_last_view', '0'); };
  if (body.action === 'revoke') { setSetting('report_token', ''); setSetting('report_token_expires', '0'); }
  else if (body.action === 'renew' || !getSetting('report_token')) fresh();
  if (body.action !== 'revoke' && days !== null) setSetting('report_token_expires', String(days ? Date.now() + days * 86400000 : 0));
  else if (body.action === 'renew' || body.action === 'create') setSetting('report_token_expires', '0');
  return reportLink();
});

// Public, read-only report page for the client. The link is a long random secret; it shows totals only, never contact emails.
async function handleShared(req, res, url) {
  const m = url.pathname.match(/^\/r\/((?:w\d+x)?[a-f0-9]{24})(?:\/(data|report\.js|report\.css))?$/);
  if (!m) return false;
  const want = getSetting('report_token');
  const exp = reportExpiry(), ok = !!want && m[1].length === want.length && crypto.timingSafeEqual(Buffer.from(m[1]), Buffer.from(want)) && !(exp && Date.now() > exp);
  const hdr = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY' };
  if (!ok || req.method !== 'GET') {
    res.writeHead(404, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' });
    res.end(pageShell('Report not available', '<h2>This report link is not active.</h2><p>Ask the person who sent it for a new link.</p>'));
    return true;
  }
  const tok = m[1];
  if (m[2] === 'data') {
    try { res.writeHead(200, { ...hdr, 'Content-Type': 'application/json; charset=utf-8' }); const sty = reportStyle(); res.end(JSON.stringify(reportData(sty.allow_period ? Object.fromEntries(url.searchParams) : { range: sty.default_range }))); }
    catch (e) { res.writeHead(400, { ...hdr, 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message })); }
    return true;
  }
  if (m[2]) {
    res.writeHead(200, { ...hdr, 'Content-Type': m[2] === 'report.js' ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8' });
    res.end(fs.readFileSync(path.join(PUBLIC, m[2])));
    return true;
  }
  const sty = reportStyle();
  setSetting('report_views', String((Number(getSetting('report_views', '0')) || 0) + 1)); setSetting('report_last_view', String(Date.now()));
  res.writeHead(200, { ...hdr, 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Email marketing report</title>
<link rel="stylesheet" href="/r/${tok}/report.css">
<body class="rp-public"><div class="rp-bar"><label>Period <select id="rp-range"><option value="7">Last 7 days</option><option value="30" selected>Last 30 days</option><option value="90">Last 90 days</option><option value="month">This month</option><option value="lastmonth">Last month</option></select></label><button id="rp-print" type="button">Print / Save as PDF</button></div>
<div id="rp" class="rp">Loading…</div>
<script type="module">
import { renderReport } from '/r/${tok}/report.js';
const box = document.getElementById('rp'), sel = document.getElementById('rp-range');
sel.value = '${sty.default_range}'; if (!sel.value) sel.value = '30'; if (${sty.allow_period ? 'false' : 'true'}) sel.closest('label').hidden = true;
async function load() {
  box.textContent = 'Loading…';
  try {
    const r = await fetch('/r/${tok}/data?range=' + encodeURIComponent(sel.value));
    if (!r.ok) throw new Error('This report link is no longer active.');
    const d = await r.json(); box.innerHTML = renderReport(d); document.title = (d.brand.client ? d.brand.client + ' — ' : '') + 'Email marketing report';
  } catch (e) { box.textContent = e.message; }
}
sel.onchange = load; document.getElementById('rp-print').onclick = () => print(); load();
</script>`);
  return true;
}

// ---------- provider webhooks (bounces / complaints from SendGrid, Mailgun, Amazon SES) ----------
const webhookSecret = () => { let s = getSetting('webhook_secret'); if (!s) { s = newToken(); setSetting('webhook_secret', s); } return s; };
route('GET', '/api/transactional', () => recentTransactional());
route('GET', '/api/mcp', () => ({ script: path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp', 'mailpilot-mcp.mjs'), url: baseUrl() }));
route('GET', '/api/webhooks', () => ({ base: baseUrl(), secret: webhookSecret() }));

// ---------- text messages: SMS and WhatsApp ----------
const textErr = (e) => { throw Object.assign(new Error(e.message), { status: e.status || 400 }); };
const textHook = () => `${baseUrl().replace(/\/$/, '')}/webhook/${webhookSecret()}/twilio`;
const kudiHook = () => textHook().replace(/twilio$/, 'kudisms');
route('POST', '/api/texts/delivery-reports', async () => {
  need(/^https:\/\/(?!localhost|127\.)/i.test(kudiHook()), 'Delivery reports need MailPilot online at a public https address. See Settings → Hosting & backup.');
  try { return await texts.registerKudiReports(kudiHook()); } catch (e) { textErr(e); }
});
// the webhook address carries the secret that lets a provider report bounces: not for operators
route('GET', '/api/texts/settings', ({ actor }) => ({ ...texts.textSettingsView(), webhook: actor?.role === 'operator' ? '' : textHook(), ready: { sms: texts.channelReady('sms'), whatsapp: texts.channelReady('whatsapp') } }));
route('PUT', '/api/texts/settings', ({ body }) => { try { texts.saveTextSettings(body); } catch (e) { textErr(e); } webhookSecret(); return { ...texts.textSettingsView(), webhook: textHook(), ready: { sms: texts.channelReady('sms'), whatsapp: texts.channelReady('whatsapp') } }; });
route('POST', '/api/texts/test', async ({ body }) => { try { return await texts.sendSingle({ to: body.to, body: body.body || 'Test message from MailPilot.', channel: body.channel === 'whatsapp' ? 'whatsapp' : 'sms', baseUrl: baseUrl(), secret: getSetting('webhook_secret') }); } catch (e) { textErr(e); } });
route('POST', '/api/texts/preview', ({ body }) => {                                        // what one person will get, and how many messages it is billed as
  const c = { ...SAMPLE_CONTACT, phone: '+2348012345678' }, channel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms';
  const text = texts.renderText(body.body || '', c, channel);
  return { text, ...texts.textParts(text) };
});
route('POST', '/api/texts/audience', ({ body }) => {
  const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'sms', rows = resolveAudience(body.audience || {});
  const { people, why } = texts.eligible(rows, channel);
  return { count: people.length, of: rows.length, why, why_text: texts.whyText(why), sample: people.slice(0, 5).map((p) => p.first_name || p.email) };
});
route('GET', '/api/texts/campaigns', () => all('SELECT * FROM text_campaigns ORDER BY id DESC').map(texts.campaignOut));
route('GET', '/api/texts/campaigns/:id', ({ params }) => ({ ...texts.campaignOut(need(get('SELECT * FROM text_campaigns WHERE id=?', params.id), 'Not found')), recent: texts.recentMessages(Number(params.id)) }));
route('POST', '/api/texts/campaigns', ({ body }) => { try { return { id: texts.saveCampaign(null, body) }; } catch (e) { textErr(e); } });
route('PUT', '/api/texts/campaigns/:id', ({ params, body }) => { try { return { id: texts.saveCampaign(Number(params.id), body) }; } catch (e) { textErr(e); } });
route('DELETE', '/api/texts/campaigns/:id', ({ params }) => { const c = need(get('SELECT * FROM text_campaigns WHERE id=?', params.id), 'Not found'); need(c.status !== 'sending', 'Cancel the campaign before deleting it.'); run('DELETE FROM text_messages WHERE campaign_id=?', c.id); run('DELETE FROM text_campaigns WHERE id=?', c.id); return { ok: true }; });
route('POST', '/api/texts/campaigns/:id/send', ({ params, body }) => { const scheduleAt = scheduleTime(body.schedule_at); try { return texts.startCampaign(Number(params.id), resolveAudience, { scheduleAt }); } catch (e) { textErr(e); } });
route('POST', '/api/texts/campaigns/:id/cancel', ({ params }) => {
  const c = need(get('SELECT * FROM text_campaigns WHERE id=?', params.id), 'Not found');
  need(['sending', 'scheduled'].includes(c.status), 'Only a campaign that is sending or scheduled can be cancelled.');
  run("UPDATE text_messages SET status='skipped', error='Cancelled' WHERE campaign_id=? AND status='queued'", c.id);
  run("UPDATE text_campaigns SET status='cancelled', scheduled_at=NULL WHERE id=?", c.id);
  return { ok: true };
});
route('POST', '/api/contacts/:id/text-consent', ({ params, body }) => { try { texts.setConsent(Number(params.id), body.channel === 'whatsapp' ? 'whatsapp' : 'sms', !!body.on, 'added by the team'); } catch (e) { textErr(e); } return { ok: true }; });

function unsubscribeEmail(email, reason) {
  emit('unsub', { email, source: 'provider' });
  run("UPDATE contacts SET status='unsubscribed' WHERE email=? AND status='subscribed'", email);
  suppress(email, reason);
}
/** The words a custom sender uses, turned into what MailPilot does. Returns false for a word it does not know. */
function reportBounce(event, email, token) {
  const ev = String(event || '').toLowerCase().replace(/[\s-]/g, '_');
  if (['hard_bounce', 'bounce', 'hard'].includes(ev)) handleProviderEvent('bounce', email, token, true);
  else if (['soft_bounce', 'soft', 'blocked'].includes(ev)) handleProviderEvent('bounce', email, token, false);
  else if (['complaint', 'spam', 'spam_complaint'].includes(ev)) handleProviderEvent('complaint', email, token);
  else if (['unsubscribe', 'unsubscribed', 'unsub'].includes(ev)) handleProviderEvent('unsub', email);
  else return false;
  return true;
}
apiHandlers.reportBounce = reportBounce;
function handleProviderEvent(kind, email, token, hard = true) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return;
  if (kind === 'unsub') return unsubscribeEmail(email, 'unsubscribe');
  applyBounce({ kind, hard, recipient: email, token: token || null }, 'provider webhook');
  if (hard && !get('SELECT 1 x FROM contacts WHERE email=?', email)) suppress(email, kind === 'complaint' ? 'complaint' : 'bounce');
}

async function handleWebhook(req, res, url) {
  const m = url.pathname.match(/^\/webhook\/((?:w\d+x)?[a-f0-9]+)\/(sendgrid|mailgun|ses|zeptomail|brevo|postmark|resend|mailjet|mailersend|generic|twilio|kudisms)$/);
  if (!m) return false;
  if (m[1] !== webhookSecret() || req.method !== 'POST') { send(res, 403, { error: 'Forbidden' }); return true; }
  let payload;
  try {
    const raw = await readBody(req);
    if (m[2] === 'twilio') payload = Object.fromEntries(new URLSearchParams(raw));
    // Kudi SMS does not say how it encodes its reports: accept JSON, or form fields such as data[recipient]
    else if (m[2] === 'kudisms' && !raw.trim().startsWith('{')) {
      payload = { data: {} };
      for (const [k, v] of new URLSearchParams(raw)) { const inner = /^data\[(\w+)\]$/.exec(k); if (inner) payload.data[inner[1]] = v; else if (k !== 'data') payload[k] = v; }
    } else payload = JSON.parse(raw);
  } catch { send(res, 400, { error: 'Bad JSON' }); return true; }
  try {
    if (m[2] === 'sendgrid') {
      for (const e of Array.isArray(payload) ? payload : [payload]) {
        if (e.event === 'bounce' && String(e.type || '').toLowerCase() === 'blocked') handleProviderEvent('bounce', e.email, e.token, false);   // blocked = a temporary refusal
        else if (e.event === 'bounce' || (e.event === 'dropped' && /bounced|invalid/i.test(e.reason || ''))) handleProviderEvent('bounce', e.email, e.token, true);
        else if (e.event === 'spamreport') handleProviderEvent('complaint', e.email, e.token);
        else if (e.event === 'unsubscribe' || e.event === 'group_unsubscribe') handleProviderEvent('unsub', e.email);
      }
    } else if (m[2] === 'twilio') {
      // Twilio: a reply from a phone (From + Body, SmsStatus=received) or a delivery report (MessageSid + MessageStatus). The secret in the address is what proves it is Twilio.
      if (payload.MessageStatus && !(payload.SmsStatus === 'received')) texts.handleStatus(payload.MessageSid, payload.MessageStatus, payload.ErrorCode);
      else if (payload.From) texts.handleReply(payload.From, payload.Body);
    } else if (m[2] === 'kudisms') {
      texts.handleKudiReport(payload);
    } else if (m[2] === 'postmark') {
      // Postmark: { RecordType: 'Bounce' | 'SpamComplaint' | 'SubscriptionChange', Type, Email | Recipient, Metadata: { token }, Tag }
      for (const e of [].concat(payload.Records || payload)) {
        const kind = String(e?.RecordType || '').toLowerCase(), type = String(e?.Type || e?.TypeCode || '').toLowerCase().replace(/[\s_-]/g, ''), email = e?.Email || e?.Recipient;
        const tok = e?.Metadata?.token || /^mp-([a-f0-9]+)$/i.exec(String(e?.Tag || ''))?.[1] || null;
        if (kind === 'spamcomplaint' || ['spamcomplaint', 'spamnotification'].includes(type)) handleProviderEvent('complaint', email, tok);
        else if (kind === 'subscriptionchange') { if (e.SuppressSending && /hardbounce|spamcomplaint/i.test(String(e.SuppressionReason || ''))) handleProviderEvent(/spam/i.test(e.SuppressionReason) ? 'complaint' : 'bounce', email, tok, true); else if (e.SuppressSending) handleProviderEvent('unsub', email); }
        else if (kind === 'bounce') {
          if (['hardbounce', 'bademailaddress', 'manuallydeactivated'].includes(type)) handleProviderEvent('bounce', email, tok, true);
          else if (['softbounce', 'transient', 'dnserror', 'blocked', 'smtpapierror', 'unknown'].includes(type)) handleProviderEvent('bounce', email, tok, false);
          else if (type === 'unsubscribe') handleProviderEvent('unsub', email);
        }
      }
    } else if (m[2] === 'resend') {
      // Resend: { type: 'email.bounced' | 'email.complained', data: { to: [...], bounce: { type: 'Permanent' | 'Transient' | 'Undetermined' }, tags: { token } } }
      for (const e of [].concat(payload)) {
        const type = String(e?.type || '').toLowerCase(), d = e?.data || {}, tags = d.tags || {}, tok = (Array.isArray(tags) ? tags.find((x) => x?.name === 'token')?.value : tags.token) || null;
        const who = [].concat(d.to || d.email || []).map((x) => (typeof x === 'string' ? x : x?.email)).filter(Boolean);
        for (const r of who) {
          if (type === 'email.bounced') handleProviderEvent('bounce', r, tok, String(d.bounce?.type || d.bounce_type || 'Permanent').toLowerCase() === 'permanent');
          else if (type === 'email.complained') handleProviderEvent('complaint', r, tok);
        }
      }
    } else if (m[2] === 'mailjet') {
      // Mailjet: one event or a list: { event: 'bounce' | 'blocked' | 'spam' | 'unsub', email, hard_bounce: true, CustomID }
      for (const e of [].concat(payload)) {
        const ev = String(e?.event || '').toLowerCase(), tok = e?.CustomID || e?.customid || null;
        if (ev === 'bounce') handleProviderEvent('bounce', e.email, tok, e.hard_bounce === true || e.hard_bounce === 'true');
        else if (ev === 'blocked') handleProviderEvent('bounce', e.email, tok, false);
        else if (ev === 'spam') handleProviderEvent('complaint', e.email, tok);
        else if (ev === 'unsub') handleProviderEvent('unsub', e.email);
      }
    } else if (m[2] === 'mailersend') {
      // MailerSend: { type: 'activity.hard_bounced' | 'activity.soft_bounced' | 'activity.spam_complaint' | 'activity.unsubscribed', data: { email: { recipient: { email } } } }
      const type = String(payload?.type || '').toLowerCase(), email = payload?.data?.email?.recipient?.email || payload?.data?.recipient?.email;
      if (type === 'activity.hard_bounced') handleProviderEvent('bounce', email, null, true);
      else if (type === 'activity.soft_bounced') handleProviderEvent('bounce', email, null, false);
      else if (type === 'activity.spam_complaint') handleProviderEvent('complaint', email, null);
      else if (type === 'activity.unsubscribed') handleProviderEvent('unsub', email);
    } else if (m[2] === 'generic') {
      // anything else: { event: 'hard_bounce' | 'soft_bounce' | 'complaint' | 'unsubscribe', email, token? }, or a list of them
      for (const e of [].concat(Array.isArray(payload) ? payload : payload.events || payload)) reportBounce(e?.event || e?.type, e?.email, e?.token);
    } else if (m[2] === 'brevo') {
      // Brevo: one event per request, or a list: { event: 'hard_bounce' | 'blocked' | 'invalid_email' | 'spam' | 'unsubscribed' | …, email, tags: ['mp-<token>'] }
      for (const e of [].concat(Array.isArray(payload) ? payload : payload.events || payload)) {
        const ev = String(e?.event || '').toLowerCase().replace(/[\s-]/g, '_'), tags = [].concat(e?.tags || e?.tag || []).map(String), tok = tags.map((t) => /^mp-([a-f0-9]+)$/i.exec(t)?.[1]).find(Boolean);
        if (['soft_bounce', 'softbounce'].includes(ev)) handleProviderEvent('bounce', e.email, tok, false);
        else if (['hard_bounce', 'hardbounce', 'blocked', 'invalid_email', 'invalid'].includes(ev)) handleProviderEvent('bounce', e.email, tok, true);
        else if (['spam', 'complaint', 'complained'].includes(ev)) handleProviderEvent('complaint', e.email, tok);
        else if (['unsubscribed', 'unsubscribe', 'list_addition_unsubscribed'].includes(ev)) handleProviderEvent('unsub', e.email);
      }
    } else if (m[2] === 'zeptomail') {
      // ZeptoMail: { event_name: ['hardbounce'], event_message: [{ email_info: { to, client_reference }, event_data: [{ details: [{ bounced_recipient }] }] }] }
      const names = [].concat(payload.event_name || []).map((x) => String(x).toLowerCase());
      const kind = names.some((n) => n === 'hardbounce') ? 'bounce' : names.some((n) => /spam|complain|feedback/.test(n)) ? 'complaint' : names.some((n) => /unsub/.test(n)) ? 'unsub' : null;
      if (kind) for (const ev of [].concat(payload.event_message || [])) {
        const info = ev.email_info || {}, tok = info.client_reference || null;
        const who = new Set();
        for (const d of [].concat(ev.event_data || [])) for (const x of [].concat(d.details || [])) { const r = x.bounced_recipient || x.recipient || x.email_address; if (typeof r === 'string') who.add(r); }
        if (!who.size) for (const t of [].concat(info.to || [])) { const r = t?.email_address?.address || t?.address; if (r) who.add(r); }
        for (const r of who) handleProviderEvent(kind, r, tok, true);
      }
    } else if (m[2] === 'mailgun') {
      const d = payload['event-data'] || {};
      const tok = d['user-variables']?.token;
      if (d.event === 'failed' && d.severity === 'permanent') handleProviderEvent('bounce', d.recipient, tok, true);
      else if (d.event === 'complained') handleProviderEvent('complaint', d.recipient, tok);
      else if (d.event === 'unsubscribed') handleProviderEvent('unsub', d.recipient);
    } else {
      // Amazon SES via SNS
      if (payload.Type === 'SubscriptionConfirmation' && /^https:\/\/sns\.[a-z0-9-]+\.amazonaws\.com\//i.test(payload.SubscribeURL || '')) await fetch(payload.SubscribeURL).catch(() => {});
      else if (payload.Type === 'Notification') {
        const n = safeJson(payload.Message, {});
        const tok = (n.mail?.tags?.token || [])[0];
        if (n.notificationType === 'Bounce' && n.bounce?.bounceType === 'Permanent') for (const r of n.bounce.bouncedRecipients || []) handleProviderEvent('bounce', r.emailAddress, tok, true);
        else if (n.notificationType === 'Bounce' && n.bounce?.bounceType === 'Transient') for (const r of n.bounce.bouncedRecipients || []) handleProviderEvent('bounce', r.emailAddress, tok, false);
        else if (n.notificationType === 'Complaint') for (const r of n.complaint?.complainedRecipients || []) handleProviderEvent('complaint', r.emailAddress, tok);
      }
    }
  } catch (e) { console.error('[webhook]', e.message); }
  send(res, 200, { ok: true });
  return true;
}

// ---------- signup forms (public pages + admin API) ----------
const formRef = (id) => (currentWs() === 1 ? String(id) : `w${currentWs()}-${id}`);
const FORM_DEF = { button_text: 'Subscribe', success_message: 'Thanks! Please check your inbox to confirm your subscription.', confirm_subject: 'Please confirm your subscription', confirm_intro: 'Please confirm that you want to receive emails from us.', confirm_button: 'Yes, subscribe me', confirmed_message: "You're subscribed 🎉 Thanks for confirming your email address." };
const STYLE_DEF = { bg: '#ffffff', text: '#1f2937', accent: '#2563eb', radius: 10, font: 'system', layout: 'stacked', width: 440, align: 'left', labels: false, border: true };
const FONTS = { system: 'system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif', serif: 'Georgia,"Times New Roman",serif', rounded: 'ui-rounded,"Trebuchet MS","Segoe UI",sans-serif', mono: 'ui-monospace,Menlo,Consolas,monospace' };
const FORM_RESERVED = new Set(['email', 'first_name', 't', 'website', 'consent', 'name', 'tags', 'status', 'source', 'unsubscribe_url', 'id']);
const hexOr = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
function cleanStyle(x) {
  x = x && typeof x === 'object' ? x : {};
  return {
    bg: x.bg === '' ? '' : hexOr(x.bg, STYLE_DEF.bg), text: hexOr(x.text, STYLE_DEF.text), accent: hexOr(x.accent, STYLE_DEF.accent),
    radius: Math.max(0, Math.min(30, Math.round(Number(x.radius ?? STYLE_DEF.radius)) || 0)), font: FONTS[x.font] ? x.font : 'system',
    layout: x.layout === 'inline' ? 'inline' : 'stacked', width: Math.max(280, Math.min(720, Math.round(Number(x.width)) || STYLE_DEF.width)),
    align: x.align === 'center' ? 'center' : 'left', labels: !!x.labels, border: x.border !== false,
  };
}
const slugKey = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30);
function cleanFormFields(arr) {
  const out = [], seen = new Set();
  need(!Array.isArray(arr) || arr.length <= 8, 'A form can have up to 8 extra questions.');
  for (const x of Array.isArray(arr) ? arr : []) {
    const label = String(x?.label || '').trim().slice(0, 60); if (!label) continue;
    const type = ['text', 'tel', 'select', 'checkbox', 'textarea', 'date', 'multi'].includes(x.type) ? x.type : 'text';
    const key = slugKey(x.key || label); need(key && !FORM_RESERVED.has(key), `“${label}” cannot be used as a field name. Try a different name.`); need(!seen.has(key), `Two questions are both called “${label}”.`); seen.add(key);
    const f = { key, label, type, required: !!x.required };
    if (type === 'select' || type === 'multi') { f.options = [...new Set((Array.isArray(x.options) ? x.options : String(x.options || '').split('\n')).map((o) => String(o).trim().slice(0, 60)).filter(Boolean))].slice(0, 20); need(f.options.length >= 2, `Give “${label}” at least two choices.`); }
    out.push(f);
  }
  return out;
}
const parseJ = (v, d) => (typeof v === 'string' ? safeJson(v, d) : v ?? d);
// Where a signup came from: the tag on the link (?src=instagram). Anyone can type anything, so it is reduced to a short harmless label.
const cleanSource = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 40);
// Views and signups for each place a form link was used. Views without a tag (the plain link, or a pasted embed) are what is left over.
function sourceStats(f, totalViews) {
  const seen = new Map(all('SELECT source, views FROM form_source_views WHERE form_id=?', f.id).map((r) => [r.source, r.views]));
  const got = new Map(all("SELECT origin, COUNT(*) n FROM contacts WHERE source=? GROUP BY origin", 'form:' + f.id).map((r) => [r.origin || '', r.n]));
  const tagged = [...seen.values()].reduce((a, b) => a + b, 0);
  const rows = [...new Set(['', ...seen.keys(), ...got.keys()])].map((source) => {
    const views = source ? seen.get(source) || 0 : Math.max(0, totalViews - tagged), signups = got.get(source) || 0;
    return { source, views, signups, conversion: views ? Math.min(100, Math.round(signups / views * 100)) : null };
  });
  return rows.filter((r) => r.source || r.views || r.signups).sort((a, b) => b.signups - a.signups || b.views - a.views);
}
const formOut = (f) => {
  const signups = get("SELECT COUNT(*) n FROM contacts WHERE source=?", 'form:' + f.id).n, views = f.views || 0;
  return {
    ...f, ref: formRef(f.id), double_optin: !!f.double_optin, ask_name: !!f.ask_name, notify: !!f.notify, status: f.status === 'off' ? 'off' : 'on',
    fields: parseJ(f.fields, []), style: { ...STYLE_DEF, ...parseJ(f.style, {}) }, views, signups, conversion: views ? Math.min(100, Math.round(signups / views * 100)) : null,
    subscribed: get("SELECT COUNT(*) n FROM contacts WHERE source=? AND status='subscribed'", 'form:' + f.id).n,
    pending: get("SELECT COUNT(*) n FROM contacts WHERE source=? AND status='pending'", 'form:' + f.id).n,
    by_source: sourceStats(f, views),
  };
};
const formFields = ['name', 'list_id', 'double_optin', 'ask_name', 'account_id', 'button_text', 'success_message', 'redirect_url', 'confirm_subject', 'status', 'title', 'description', 'fields', 'consent_text', 'tags', 'style', 'confirm_intro', 'confirm_button', 'confirmed_message', 'confirmed_url', 'notify'];
route('GET', '/api/forms', () => all('SELECT * FROM forms ORDER BY id DESC').map(formOut));
function formVals(body, cur = {}, { strict = true } = {}) {
  const pick = (k) => (body[k] === undefined ? cur[k] : body[k]);
  const str = (k, max, def = '') => { const x = pick(k); return (x == null ? '' : String(x).trim().slice(0, max)) || def; };
  const name = str('name', 80); if (strict) need(name, 'Give the form a name.');
  const red = str('redirect_url', 500), cu = str('confirmed_url', 500);
  if (strict) { need(!red || /^https?:\/\//i.test(red), 'The redirect address must start with https://'); need(!cu || /^https?:\/\//i.test(cu), 'The address to send people to after they confirm must start with https://'); }
  const dbl = +!!pick('double_optin'), acc = pick('account_id') ? Number(pick('account_id')) : null;
  if (strict && dbl && acc == null) need(false, 'Choose a sending account — it is needed to send the confirmation email.');
  const tags = tagList(str('tags', 300)).slice(0, 10).map((t) => t.slice(0, 40)).join(',');
  const fields = strict ? cleanFormFields(parseJ(pick('fields'), [])) : (() => { try { return cleanFormFields(parseJ(pick('fields'), [])); } catch { return []; } })();
  return {
    name, list_id: pick('list_id') ? Number(pick('list_id')) : null, double_optin: dbl, ask_name: +!!pick('ask_name'), account_id: acc,
    button_text: str('button_text', 40, FORM_DEF.button_text), success_message: str('success_message', 300, FORM_DEF.success_message), redirect_url: red,
    confirm_subject: str('confirm_subject', 150, FORM_DEF.confirm_subject), status: pick('status') === 'off' ? 'off' : 'on', title: str('title', 120), description: str('description', 400),
    fields: JSON.stringify(fields), consent_text: str('consent_text', 300), tags, style: JSON.stringify(cleanStyle(parseJ(pick('style'), {}))),
    notify: +!!pick('notify'), confirm_intro: str('confirm_intro', 600, FORM_DEF.confirm_intro), confirm_button: str('confirm_button', 40, FORM_DEF.confirm_button), confirmed_message: str('confirmed_message', 300, FORM_DEF.confirmed_message), confirmed_url: cu,
  };
}
route('POST', '/api/forms', ({ body }) => {
  let listId = body.list_id;
  // a list of the typed name is used, not doubled; a new one is made only once the rest of the form is accepted
  const typed = listId ? '' : String(body.new_list_name ?? '').trim().replace(/\s+/g, ' ');
  if (typed) listId = get('SELECT id FROM lists WHERE LOWER(name)=LOWER(?)', typed)?.id;
  const newName = typed && !listId ? listName(typed) : '';
  need(newName || (listId && get('SELECT 1 x FROM lists WHERE id=?', Number(listId))), 'Choose a list for new subscribers.');
  const v = formVals({ double_optin: true, ask_name: true, ...body, list_id: listId });
  if (newName) v.list_id = Number(run('INSERT INTO lists(name,created_at) VALUES(?,?)', newName, now()).lastInsertRowid);
  const r = run(`INSERT INTO forms(${formFields.join(',')},created_at) VALUES(${formFields.map(() => '?').join(',')},?)`, ...formFields.map((k) => v[k]), now());
  return { id: Number(r.lastInsertRowid) };
});
route('PUT', '/api/forms/:id', ({ params, body }) => {
  const cur = need(get('SELECT * FROM forms WHERE id=?', params.id), 'Not found');
  const v = formVals(body, cur);
  run(`UPDATE forms SET ${formFields.map((f) => f + '=?').join(',')} WHERE id=?`, ...formFields.map((k) => v[k]), params.id);
  return { ok: true };
});
route('DELETE', '/api/forms/:id', ({ params }) => { run('DELETE FROM confirmations WHERE form_id=?', params.id); run('DELETE FROM forms WHERE id=?', params.id); return { ok: true }; });
route('POST', '/api/forms/:id/duplicate', ({ params }) => {
  const f = need(get('SELECT * FROM forms WHERE id=?', params.id), 'Not found');
  const r = run(`INSERT INTO forms(${formFields.join(',')},created_at) VALUES(${formFields.map(() => '?').join(',')},?)`, ...formFields.map((k) => (k === 'name' ? String(f.name).slice(0, 70) + ' (copy)' : f[k])), now());
  return { id: Number(r.lastInsertRowid) };
});
route('GET', '/api/forms/:id/recent', ({ params }) => all("SELECT id, email, first_name, status, created_at FROM contacts WHERE source=? ORDER BY id DESC LIMIT 12", 'form:' + params.id));
// the page exactly as visitors will see it, for the editor's live preview (nothing is saved)
route('POST', '/api/forms/preview', ({ body }) => {
  const id = Number(body.id) || 0, cur = id ? get('SELECT * FROM forms WHERE id=?', id) || {} : {};
  const v = formVals(body, cur, { strict: false });
  return { html: renderForm({ id, ...v }, { preview: true }) };
});

const hits = new Map(); // ip -> recent signup timestamps (simple abuse limiter)
function tooMany(ip) {
  const t = Date.now(), arr = (hits.get(ip) || []).filter((x) => t - x < 3600000);
  arr.push(t); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > (Number(process.env.MAILPILOT_SIGNUP_LIMIT) || 8);
}
const clientIp = (req) => clientIpOf(req.headers, req.socket.remoteAddress);
const formPage = (title, body) => pageShell(title, body);

const lumOf = (h) => { const n = parseInt(String(h).slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
function renderForm(f0, o = {}) {
  const L = o.lang || pageLang(null), w = (k) => tr(L, k);
  const f = { ...f0, fields: parseJ(f0.fields, []), style: { ...STYLE_DEF, ...parseJ(f0.style, {}) } };
  const s = f.style, ref = formRef(f.id), val = o.values || {};
  const ink = lumOf(s.accent) > 0.6 ? '#111827' : '#ffffff', dark = s.bg ? lumOf(s.bg) < 0.4 : lumOf(s.text) > 0.6;
  const inBg = dark ? 'rgba(255,255,255,.09)' : '#ffffff', inInk = dark ? s.text : '#111827', inBd = dark ? 'rgba(255,255,255,.28)' : '#c9ced8';
  const inp = (type, name, ph, extra = '') => `<input type="${type}" name="${esc(name)}" placeholder="${esc(ph)}" value="${esc(val[name] || '')}" ${extra}>`;
  const wrap = (label, inner) => `<div class="fld">${s.labels ? `<label><span>${esc(label)}</span>${inner}</label>` : inner}</div>`;
  const extras = [];
  if (f.ask_name) extras.push(wrap(w('form.first'), inp('text', 'first_name', w('form.first'), 'autocomplete="given-name"')));
  for (const x of f.fields) {
    const req = x.required ? 'required' : '', k = x.key;
    if (x.type === 'select') extras.push(wrap(x.label, `<select name="${esc(k)}" ${req}><option value="">${esc(s.labels ? w('form.choose') : x.label + (x.required ? ' *' : ''))}</option>${(x.options || []).map((op) => `<option ${val[k] === op ? 'selected' : ''}>${esc(op)}</option>`).join('')}</select>`));
    else if (x.type === 'textarea') extras.push(wrap(x.label, `<textarea name="${esc(k)}" rows="4" maxlength="1500" placeholder="${esc(x.label + (x.required && !s.labels ? ' *' : ''))}" ${req}>${esc(val[k] || '')}</textarea>`));
    else if (x.type === 'date') extras.push(`<div class="fld"><label><span>${esc(x.label)}${x.required ? ' *' : ''}</span><input type="date" name="${esc(k)}" value="${esc(val[k] || '')}" ${req}></label></div>`);
    else if (x.type === 'multi') extras.push(`<fieldset class="grp"><legend>${esc(x.label)}${x.required ? ' *' : ''}</legend>${(x.options || []).map((op) => `<label class="chk"><input type="checkbox" name="${esc(k)}" value="${esc(op)}"> <span>${esc(op)}</span></label>`).join('')}</fieldset>`);
    else if (x.type === 'checkbox') extras.push(`<div class="fld"><label class="chk"><input type="checkbox" name="${esc(k)}" value="Yes" ${req} ${val[k] ? 'checked' : ''}> <span>${esc(x.label)}</span></label></div>`);
    else extras.push(wrap(x.label, inp(x.type === 'tel' ? 'tel' : 'text', k, x.label + (x.required && !s.labels ? ' *' : ''), `${req} ${x.type === 'tel' ? 'autocomplete="tel"' : k === 'company' ? 'autocomplete="organization"' : k === 'last_name' ? 'autocomplete="family-name"' : ''}`)));
  }
  const emailHtml = wrap(w('form.email'), inp('email', 'email', w('form.email_ph'), 'required autocomplete="email"'));
  const btn = `<button type="submit">${esc(!f.button_text || f.button_text === FORM_DEF.button_text ? w('form.subscribe') : f.button_text)}</button>`;
  const inline = s.layout === 'inline' && !extras.length && !f.consent_text && !o.captcha;
  const body = inline ? `<div class="inl">${emailHtml}${btn}</div>` : `${extras.join('')}${emailHtml}${f.consent_text ? `<div class="fld"><label class="chk"><input type="checkbox" name="consent" value="1" required> <span>${esc(f.consent_text)}</span></label></div>` : ''}${o.captcha || ''}${btn}`;
  const css = `*{box-sizing:border-box}html{background:transparent}body{margin:0;padding:${o.embed ? '2px' : '18px'};font-family:${FONTS[s.font]};color:${s.text};font-size:16px;line-height:1.45}
form{max-width:${s.width}px;margin:0 auto;${s.bg ? `background:${s.bg};padding:24px;border-radius:${s.radius}px;${s.border ? `box-shadow:0 1px 3px rgba(0,0,0,.12),0 8px 24px rgba(0,0,0,.06)` : ''}` : ''}text-align:${s.align}}
h2{margin:0 0 6px;font-size:22px;line-height:1.25}.desc{margin:0 0 16px;opacity:.82}
.fld{margin-bottom:10px}.fld label span{display:block;font-size:13px;font-weight:600;margin-bottom:4px}
input[type=text],input[type=email],input[type=tel],input[type=date],textarea,select{width:100%;padding:12px;border:1px solid ${inBd};border-radius:${Math.min(s.radius, 14)}px;font:inherit;background:${inBg};color:${inInk}}
textarea{resize:vertical;min-height:96px}.grp{border:0;margin:0 0 10px;padding:0}.grp legend{font-size:13px;font-weight:600;margin-bottom:6px;padding:0}
input:focus,select:focus,textarea:focus,button:focus-visible{outline:2px solid ${s.accent};outline-offset:1px}
.chk{display:flex;gap:8px;align-items:flex-start;font-size:14px;text-align:left}.chk input{margin-top:3px}
button{width:100%;padding:13px;border:0;border-radius:${Math.min(s.radius, 14)}px;background:${s.accent};color:${ink};font:inherit;font-weight:700;cursor:pointer}button:disabled{opacity:.6;cursor:wait}
.inl{display:flex;gap:8px}.inl .fld{flex:1;margin:0}.inl button{width:auto;padding:12px 20px;white-space:nowrap}
.err{background:#fee2e2;color:#991b1b;border-radius:8px;padding:9px 12px;margin-bottom:12px;font-size:14px;text-align:left}
.ok{padding:14px 4px;font-size:18px;font-weight:600;text-align:center}
.fine{font-size:12px;opacity:.65;margin:10px 0 0;text-align:center}
@media(max-width:420px){.inl{flex-direction:column}.inl button{width:100%}}`;
  const script = o.preview ? '' : `<script>(function(){var f=document.forms[0],ref=f.getAttribute('data-ref'),b=f.querySelector('button');
function h(){try{parent.postMessage({mpForm:ref,height:Math.ceil(document.body.getBoundingClientRect().height)+2},'*')}catch(e){}}
h();if(window.ResizeObserver)new ResizeObserver(h).observe(document.body);
function say(t,ok){var e=f.querySelector('.err');if(!e){e=document.createElement('div');e.className='err';e.setAttribute('role','alert');f.insertBefore(e,f.firstChild)}e.textContent=t;h()}
f.addEventListener('submit',function(ev){ev.preventDefault();b.disabled=true;
fetch(f.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json'},body:new URLSearchParams(new FormData(f)).toString()}).then(function(r){return r.json()}).then(function(j){
if(!j.ok){b.disabled=false;try{if(window.turnstile)turnstile.reset();if(window.hcaptcha)hcaptcha.reset()}catch(e){}say(j.error||${JSON.stringify(w('form.error'))});return}
if(j.redirect){try{parent.postMessage({mpForm:ref,done:1,redirect:j.redirect},'*')}catch(e){}if(window.top===window)location.href=j.redirect;return}
var d=document.createElement('div');d.className='ok';d.setAttribute('role','status');d.textContent=j.message;f.innerHTML='';f.appendChild(d);try{parent.postMessage({mpForm:ref,done:1},'*')}catch(e){}h()
}).catch(function(){f.submit()})})})()</script>`;
  return `<!doctype html><html lang="${L}" dir="${dirOf(L)}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(f.name || 'Signup form')}</title><style>${css}</style>
<body><form method="post" action="${o.preview ? '#' : '/f/' + ref}" data-ref="${esc(ref)}">${o.source ? `<input type="hidden" name="src" value="${esc(o.source)}">` : ''}
${o.note ? `<div class="err" role="alert">${esc(o.note)}</div>` : ''}${f.title ? `<h2>${esc(f.title)}</h2>` : ''}${f.description ? `<p class="desc">${esc(f.description)}</p>` : ''}
${body}
<input name="website" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
<input type="hidden" name="t" value="${Date.now()}">
<p class="fine">${f.double_optin ? w('form.confirm_note') + ' ' : ''}${w('form.fine')}</p>
</form>${script}</body></html>`;
}

async function sendConfirmation(f, contact) {
  // the form's account may have been deleted since: the person was told to check their inbox, so use another one
  const acc = get('SELECT * FROM accounts WHERE id=?', f.account_id) || get("SELECT * FROM accounts ORDER BY type='sink', id LIMIT 1");
  if (!acc) throw new Error('There is no sending account, so the confirmation email could not be sent.');
  const token = newToken();
  run('INSERT INTO confirmations(token,contact_id,form_id,created_at) VALUES(?,?,?,?)', token, contact.id, f.id, now());
  const link = `${baseUrl()}/confirm/${token}`;
  const addr = getSetting('company_address'), accent = hexOr(parseJ(f.style, {}).accent, '#2563eb'), ink = lumOf(accent) > 0.6 ? '#111827' : '#ffffff';
  const intro = f.confirm_intro || FORM_DEF.confirm_intro, label = f.confirm_button || FORM_DEF.confirm_button;
  const name = contact.first_name ? `Hi ${contact.first_name},` : 'Hi,';
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#222;line-height:1.6"><p>${esc(name)}</p><p>${esc(intro).replace(/\n/g, '<br>')}</p><p style="text-align:center;margin:28px 0"><a href="${esc(link)}" style="background:${accent};color:${ink};text-decoration:none;padding:13px 28px;border-radius:6px;font-weight:bold;display:inline-block">${esc(label)}</a></p><p style="font-size:13px;color:#777">If you didn't ask for this, just ignore this email — you won't be subscribed.${addr ? '<br>' + esc(addr) : ''}</p></div>`;
  const text = `${name}\n\n${intro}\n${label}: ${link}\n\nIf you didn't ask for this, ignore this email.${addr ? '\n' + addr : ''}`;
  await sendMail(acc, { to: contact.email, subject: f.confirm_subject || FORM_DEF.confirm_subject, html, text });
}

function applyFormTags(f, id) {
  const c = get('SELECT tags FROM contacts WHERE id=?', id); if (!c) return;
  const had = tagList(c.tags), low = new Set(had.map((t) => t.toLowerCase())), add = tagList(f.tags).filter((t) => !low.has(t.toLowerCase()));
  if (!add.length) return;
  run('UPDATE contacts SET tags=? WHERE id=?', [...had, ...add].join(','), id);
  for (const t of add) { emit('tag_added', { contact_id: id, tag: t }); fireTrigger('tag_added', id, { tag: t }); }
}

// the small script websites load to show a form inline or as a pop-up (it only adds a frame; the form itself stays on this server)
const EMBED_JS = `(function(){var s=document.currentScript;if(!s)return;var ref=s.getAttribute('data-form'),src=(s.getAttribute('data-source')||'').slice(0,40),mode=s.getAttribute('data-mode')||'inline',delay=Math.max(0,+s.getAttribute('data-delay')||5),trig=s.getAttribute('data-trigger')||'delay',depth=Math.min(95,Math.max(5,+s.getAttribute('data-scroll')||50)),base=new URL(s.src).origin;
if(!/^(w\\d+-)?\\d+$/.test(ref||''))return;
function frame(){var i=document.createElement('iframe');i.src=base+'/f/'+ref+'?embed=1'+(src?'&src='+encodeURIComponent(src):'');i.title='Signup form';i.setAttribute('loading','lazy');i.style.cssText='border:0;width:100%;height:260px;display:block;background:transparent;color-scheme:normal';return i}
var fr=frame(),box;
window.addEventListener('message',function(e){var d=e.data;if(e.origin!==base||!d||d.mpForm!==ref)return;if(d.height)fr.style.height=d.height+'px';if(d.redirect&&/^https?:\\/\\//i.test(d.redirect))setTimeout(function(){location.href=d.redirect},d.height?0:0);if(d.done&&mode==='popup')setTimeout(close,3500)});
function close(){if(box){box.remove();box=null}try{localStorage.setItem('mpf_'+ref,String(Date.now()))}catch(e){}}
if(mode==='popup'){
function seen(){try{return Date.now()-(+localStorage.getItem('mpf_'+ref)||0)<14*864e5}catch(e){return false}}
var from;
function open(){if(box)return;from=document.activeElement;var small=window.innerWidth<600;
box=document.createElement('div');box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-label','Signup form');box.style.cssText='position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:'+(small?'flex-end':'center')+';justify-content:center;padding:'+(small?'0':'16px');
var c=document.createElement('div');c.style.cssText='position:relative;width:100%;max-width:480px;max-height:'+(small?'85vh':'92vh')+';overflow:auto;border-radius:'+(small?'14px 14px 0 0':'14px')+';background:transparent';
var x=document.createElement('button');x.type='button';x.setAttribute('aria-label','Close');x.textContent='\\u00d7';x.style.cssText='position:absolute;top:2px;right:6px;z-index:2;border:0;background:rgba(255,255,255,.9);color:#222;width:44px;height:44px;border-radius:50%;font-size:26px;line-height:40px;cursor:pointer';x.onclick=close;
var no=document.createElement('button');no.type='button';no.textContent='No thanks';no.style.cssText='display:block;width:100%;border:0;background:#fff;color:#555;padding:12px;font:14px system-ui,sans-serif;text-decoration:underline;cursor:pointer';no.onclick=close;
box.onclick=function(e){if(e.target===box)close()};document.addEventListener('keydown',function k(e){if(e.key==='Escape'){close();document.removeEventListener('keydown',k);if(from&&from.focus)from.focus()}});c.appendChild(x);c.appendChild(fr);c.appendChild(no);box.appendChild(c);document.body.appendChild(box);x.focus()}
var shown=false;function auto(){if(!shown&&!seen()){shown=true;open()}}
if(trig==='click'){var b=document.createElement('button');b.type='button';b.textContent=s.getAttribute('data-button')||'Sign up';b.className='mp-signup-button';b.style.cssText='cursor:pointer;padding:10px 18px;font:inherit';b.onclick=open;s.parentNode.insertBefore(b,s)}
else if(!seen()){var onScroll=function(){var h=document.documentElement.scrollHeight-window.innerHeight;if(h<=0||(window.pageYOffset||document.documentElement.scrollTop)/h*100>=depth){window.removeEventListener('scroll',onScroll);auto()}};
if(trig==='scroll')window.addEventListener('scroll',onScroll,{passive:true});
else if(trig==='exit'){if(window.matchMedia&&window.matchMedia('(pointer:coarse)').matches)window.addEventListener('scroll',onScroll,{passive:true});else document.addEventListener('mouseout',function out(e){if(!e.relatedTarget&&e.clientY<=0){document.removeEventListener('mouseout',out);auto()}})}
else setTimeout(auto,delay*1000)}}
else s.parentNode.insertBefore(fr,s)})();`;

function activate(contactId, listId) {
  emit('subscribed', { contact_id: contactId, list_id: listId, source: 'form' });
  run("UPDATE contacts SET status='subscribed' WHERE id=?", contactId);
  run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', listId, contactId);
  enrollInAutomations(listId, [contactId]);
}

async function handlePublic(req, res, url) {
  // pictures uploaded in the email builder: public, so every email client can load them
  const im = url.pathname.match(/^\/i\/((?:w\d+x)?[a-f0-9]{24})(?:\.[a-z]{3,4})?$/);
  if (im) {
    const r = req.method === 'GET' || req.method === 'HEAD' ? get('SELECT type, data FROM images WHERE token=?', im[1]) : null;
    if (!r) { send(res, 404, 'Not found', 'text/plain'); return true; }
    res.writeHead(200, { 'Content-Type': r.type, 'Content-Length': r.data.length, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cross-Origin-Resource-Policy': 'cross-origin' });
    res.end(req.method === 'HEAD' ? undefined : r.data); return true;
  }
  if (url.pathname === '/f/embed.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600', 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' }); res.end(EMBED_JS); return true; }
  let m = url.pathname.match(/^\/f\/(?:w\d+-)?(\d+)$/);
  if (m) {
    const f = get('SELECT * FROM forms WHERE id=?', m[1]);
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Accept', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '600' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return true; }
    if (!f) { send(res, 404, formPage('Not found', '<h2>Form not found</h2>'), 'text/html'); return true; }
    if (req.method === 'GET') {
      if (f.status === 'off') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(formPage('Closed', '<h2>Signups are closed right now.</h2><p>Please check back later.</p>')); return true; }
      const src = cleanSource(url.searchParams.get('src') || url.searchParams.get('utm_source'));
      if (url.searchParams.get('preview') !== '1') {
        run('UPDATE forms SET views=COALESCE(views,0)+1 WHERE id=?', f.id);
        if (src) run('INSERT INTO form_source_views(form_id,source,views) VALUES(?,?,1) ON CONFLICT(form_id,source) DO UPDATE SET views=views+1', f.id, src);
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(renderForm(f, { lang: pageLang(req.headers['accept-language']), embed: url.searchParams.get('embed') === '1', source: src, captcha: captchaHtml() })); return true;
    }
    if (req.method !== 'POST') { send(res, 405, 'Method not allowed', 'text/plain'); return true; }
    const raw = await readBody(req, 100000);
    if (raw.length > 20000) { send(res, 413, 'Too large', 'text/plain'); return true; }
    const ct = String(req.headers['content-type'] || ''), wantsJson = ct.includes('json') || /application\/json/.test(String(req.headers.accept || ''));
    const sp = ct.includes('json') ? null : new URLSearchParams(raw), data = sp ? Object.fromEntries(sp) : jsonBody(raw);
    const many = (k) => (sp ? sp.getAll(k) : [].concat(data[k] ?? [])).map(String);
    const jsonOut = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors }); res.end(JSON.stringify(obj)); return true; };
    const goTo = /^https?:\/\//i.test(String(f.redirect_url || '')) ? f.redirect_url : '';
    const done = () => {
      if (wantsJson) return jsonOut(200, { ok: true, message: f.success_message, redirect: goTo });
      if (goTo) { res.writeHead(303, { Location: goTo }); res.end(); }
      else { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(formPage('Thank you', `<h2>${esc(f.success_message)}</h2>`)); }
      return true;
    };
    const fail = (msg, code = 400) => { if (wantsJson) return jsonOut(code, { ok: false, error: msg }); res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(renderForm(f, { lang: pageLang(req.headers['accept-language']), note: msg, values: data, source: cleanSource(data.src), captcha: captchaHtml() })); return true; };
    if (f.status === 'off') return fail('Signups are closed right now.', 403);
    const email = String(data.email || '').trim().toLowerCase();
    const elapsed = Date.now() - Number(data.t || 0);
    if (data.website || (data.t && elapsed < 1500)) return done();               // bot traps: pretend success
    if (tooMany(clientIp(req))) { if (wantsJson) return jsonOut(429, { ok: false, error: 'Too many sign-ups from your network. Please try again later.' }); send(res, 429, formPage('Slow down', '<h2>Too many sign-ups from your network. Please try again later.</h2>'), 'text/html'); return true; }
    if (!isEmail(email)) return fail('That email address does not look right. Please check it.');
    const priv = privacySettings(), rule = checkEmail(email, priv);
    if (!rule.ok) return fail(rule.message);
    if (captchaOn(priv) && !(await verifyCaptcha(captchaToken(data, priv), clientIp(req), priv))) return fail('Please complete the “I am not a robot” check, then press the button again.');
    const first = String(data.first_name || '').trim().slice(0, 80);
    const extra = {}; let last = '';
    for (const q of parseJ(f.fields, [])) {
      let v;
      if (q.type === 'multi') v = [...new Set(many(q.key).filter((x) => (q.options || []).includes(x)))].join(', ');
      else if (q.type === 'checkbox') v = data[q.key] ? 'Yes' : '';
      else {
        v = String(data[q.key] ?? '').trim().slice(0, q.type === 'textarea' ? 1500 : 200);
        if (q.type === 'select' && v && !(q.options || []).includes(v)) v = '';
        if (q.type === 'date' && v && !(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(v + 'T00:00:00Z').getTime()))) v = '';
      }
      if (!v && q.required) return fail(`Please fill in “${q.label}”.`);
      if (v) { if (q.key === 'last_name') last = v; else extra[q.key] = v; }
    }
    if (f.consent_text && !data.consent) return fail('Please tick the box to agree before subscribing.');
    const consentNote = f.consent_text ? `Agreed on ${new Date().toISOString().slice(0, 10)}: “${f.consent_text}” (form: ${f.name})` : '';
    if (f.notify) {                                                             // an email to you for every real entry (demo, quote and contact forms)
      const qs = parseJ(f.fields, []), out = [`Someone filled in “${f.name}”.`, '', `Email: ${email}`];
      if (first) out.push(`First name: ${first}`);
      if (last) out.push(`Last name: ${last}`);
      for (const [k, v] of Object.entries(extra)) out.push(`${qs.find((y) => y.key === k)?.label || k}: ${v}`);
      if (consentNote) out.push('', consentNote);
      out.push('', `Open it in MailPilot: ${baseUrl()}/#/contacts`);
      notifyOwner(`New entry: ${f.name}`, out.join('\n')).catch((e) => console.error('[form alert]', e.message));
    }
    const sup = get('SELECT reason FROM suppressions WHERE email=?', email);
    let c = get('SELECT * FROM contacts WHERE email=?', email);
    // never re-contact bounces/complaints; previously unsubscribed people may only return through double opt-in
    if (sup && ['bounce', 'complaint', 'invalid address'].includes(sup.reason)) return done();
    if (c && ['unsubscribed', 'bounced'].includes(c.status) && !f.double_optin) return done();
    if (!c) {
      const id = Number(run('INSERT INTO contacts(email,first_name,last_name,fields,notes,created_at,status,source,origin) VALUES(?,?,?,?,?,?,?,?,?)', email, first, last, JSON.stringify(extra), consentNote, now(), f.double_optin ? 'pending' : 'subscribed', 'form:' + f.id, cleanSource(data.src)).lastInsertRowid);
      c = get('SELECT * FROM contacts WHERE id=?', id);
      recordConsent(id, { ip: clientIp(req), formId: f.id }, priv);
      if (!f.double_optin) { activate(id, f.list_id); applyFormTags(f, id); }
    } else {
      // someone else's address: only fill in blanks, never overwrite what is already known
      const had = safeJson(c.fields, {}), merged = { ...extra, ...had };
      run('UPDATE contacts SET first_name=?, last_name=?, fields=? WHERE id=?', c.first_name || first, c.last_name || last, JSON.stringify(merged), c.id);
      if (c.status === 'subscribed') {
        run('INSERT OR IGNORE INTO list_members(list_id,contact_id) VALUES(?,?)', f.list_id, c.id);
        enrollInAutomations(f.list_id, [c.id]);
        return done();                                                            // same answer whether or not they existed
      }
    }
    if (f.double_optin && !get('SELECT 1 x FROM confirmations WHERE contact_id=? AND form_id=? AND created_at>? AND used_at IS NULL', c.id, f.id, now() - 60000)) {
      sendConfirmation(f, c).catch((e) => console.error('[confirm email]', e.message));
    }
    return done();
  }
  m = url.pathname.match(/^\/confirm\/((?:w\d+x)?[a-f0-9]+)$/);
  if (m) {
    const cf = get('SELECT * FROM confirmations WHERE token=?', m[1]);
    const f = cf && get('SELECT * FROM forms WHERE id=?', cf.form_id);
    if (!cf || !f || now() - cf.created_at > 7 * 86400000) { send(res, 410, formPage('Link expired', '<h2>This confirmation link has expired.</h2><p>Please sign up again.</p>'), 'text/html'); return true; }
    // Mail scanners open links before people do, and people click twice: a used link says "confirmed" again but changes nothing.
    const c = cf.used_at ? null : get('SELECT * FROM contacts WHERE id=?', cf.contact_id);
    if (c) {
      const sup = get('SELECT reason FROM suppressions WHERE email=?', c.email);
      if (!sup || sup.reason === 'unsubscribe') { unsuppress(c.email); activate(c.id, f.list_id); applyFormTags(f, c.id); recordConfirmation(c.id, { ip: clientIp(req) }); }
    }
    run('UPDATE confirmations SET used_at=? WHERE token=? AND used_at IS NULL', now(), m[1]);
    if (/^https?:\/\//i.test(f.confirmed_url || '')) { res.writeHead(303, { Location: f.confirmed_url }); res.end(); }
    else send(res, 200, formPage('Confirmed', `<h2>${esc(f.confirmed_message || FORM_DEF.confirmed_message)}</h2>`), 'text/html');
    return true;
  }
  return false;
}

// ---------- admin lock + login ----------
// Rules: public endpoints (tracking, unsubscribe, signup forms, webhooks) are always open.
// Everything else (the admin app and /api) is open ONLY from this computer (Host = localhost) when no password is set,
// and requires the admin password from anywhere once one is set. Tunnels/hosts therefore never expose the admin by accident.
const isLocalHost = (h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(h || ''));
const hashPw = (pw) => { const salt = crypto.randomBytes(16).toString('hex'); return salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); };
const checkPw = (pw, stored) => {
  try { const [salt, h] = String(stored).split(':'); const a = crypto.scryptSync(String(pw), salt, 32), b = Buffer.from(h, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); } catch { return false; }
};
const envHash = process.env.MAILPILOT_ADMIN_PASSWORD ? hashPw(process.env.MAILPILOT_ADMIN_PASSWORD) : '';
const adminHash = () => envHash || getSetting('admin_password') || '';
// A second, limited way in for a colleague (see lib/roles.js). It only works once an admin password exists, so it can never lock the owner out.
const envOpHash = process.env.MAILPILOT_OPERATOR_PASSWORD ? hashPw(process.env.MAILPILOT_OPERATOR_PASSWORD) : '';
const operatorHash = () => (adminHash() ? envOpHash || getSetting('operator_password') || '' : '');
const googleOperators = () => parseEmailList(process.env.MAILPILOT_GOOGLE_OPERATORS || getSetting('google_operators'));
const sessions = new Map(); // token -> { exp, email }
const SESSION_MS = 30 * 86400000;
const cookieGet = (req, name) => (String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + name + '=([A-Za-z0-9_.-]+)')) || [])[1];
const cookieOf = (req) => cookieGet(req, 'mp_session');
const sessionOf = (req) => { const t = cookieOf(req); const s = t && sessions.get(t); if (s && s.exp > Date.now()) return s; if (t) sessions.delete(t); return null; };
const roleOf = (req) => sessionOf(req)?.role || 'admin';
// Which clients may this person open? null = all. Read from the main database whichever client the request is about.
const accessOf = (req) => { const s = sessionOf(req); return s && s.role === 'operator' ? inRoot(() => accessFor(safeJson(getSetting('operator_access', '{}'), {}), { role: 'operator', email: s.email })) : null; };
const canSee = (allowed, id) => !allowed || allowed.includes(Number(id));
const noAccess = () => Object.assign(new Error('You do not have access to that client. Ask the admin.'), { status: 403 });
// who is acting, for the activity log: a Google email, or the role when a shared password was used
const actorOf = (req) => { const s = sessionOf(req); return { who: s?.email || (s ? (s.role === 'operator' ? 'Operator' : 'Admin') : 'Admin (this computer)'), role: s?.role || 'admin' }; };
const audit = (req, action, detail = '', ws = 1) => recordActivity({ ...actorOf(req), ws, action, detail });   // no session means the owner on their own computer

// ---- Sign in with Google (OpenID Connect authorization-code flow with PKCE)
const GOOGLE_AUTH = process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const GOOGLE_CERTS = process.env.GOOGLE_CERTS_URL || 'https://www.googleapis.com/oauth2/v3/certs';
const googleCfg = () => ({
  id: process.env.MAILPILOT_GOOGLE_CLIENT_ID || getSetting('google_client_id'),
  secret: process.env.MAILPILOT_GOOGLE_CLIENT_SECRET || getSetting('google_client_secret'),
  allowed: (process.env.MAILPILOT_GOOGLE_ALLOWED || getSetting('google_allowed') || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean),
});
const googleOn = () => { const c = googleCfg(); return !!(c.id && c.secret); };
const googleRedirect = () => baseUrl().replace(/\/$/, '') + '/auth/google/callback';
const oauthStates = new Map(); // state -> { nonce, verifier, exp }
const emailAllowed = (email, list) => { const e = email.toLowerCase(), dom = '@' + e.split('@')[1]; return list.some((x) => x === e || x === dom || x === '*' + dom); };
const revokeSessions = (email) => { for (const [t, s] of sessions) if (s.email === email) sessions.delete(t); };
/** After the access lists change, people already signed in get what the lists now say: nothing, or a different role. */
const recheckSessions = () => { for (const [t, s] of sessions) if (s.email) { if (!emailAllowed(s.email, googleCfg().allowed)) sessions.delete(t); else s.role = emailInList(s.email, googleOperators()) ? 'operator' : 'admin'; } };
const b64j = (x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'));

async function verifyIdToken(idToken, clientId, nonce) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('Google returned an unreadable sign-in token.');
  const header = b64j(parts[0]), payload = b64j(parts[1]);
  if (header.alg !== 'RS256') throw new Error('Unexpected token signature type.');
  const certs = await (await fetch(GOOGLE_CERTS, { signal: AbortSignal.timeout(8000) })).json();
  const jwk = (certs.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('Could not verify the token (unknown signing key).');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('The sign-in token signature is not valid.');
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(payload.iss) && !process.env.GOOGLE_AUTH_URL) throw new Error('The token was not issued by Google.');
  if (payload.aud !== clientId) throw new Error('The token was issued for a different app.');
  if (!payload.exp || payload.exp * 1000 < Date.now()) throw new Error('The sign-in token has expired.');
  if (payload.nonce !== nonce) throw new Error('Sign-in could not be matched to your request. Please try again.');
  if (!payload.email || payload.email_verified !== true) throw new Error('Your Google email address is not verified.');
  return payload;
}

function addCookie(res, c) { const cur = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', cur ? [].concat(cur, c) : c); }
const isHttps = (req) => /https/i.test(String(req.headers['x-forwarded-proto'] || ''));
function startSession(req, res, email = '', role = 'admin') {
  const t = crypto.randomBytes(24).toString('hex');
  sessions.set(t, { exp: Date.now() + SESSION_MS, email, role });
  addCookie(res, `mp_session=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}${isHttps(req) ? '; Secure' : ''}`);
}
function authorized(req) {
  if (adminHash()) return !!sessionOf(req);
  if (googleOn()) return isLocalRequest(req.headers, req.socket.remoteAddress) || !!sessionOf(req);
  return isLocalRequest(req.headers, req.socket.remoteAddress);
}
const LOGIN_LIMIT = Number(process.env.MAILPILOT_LOGIN_LIMIT) || 8;   // wrong attempts per address in 15 minutes
const pending2fa = new Map();   // ticket -> { exp, tries }: a password that was right and is waiting for its code
const fails = new Map(); let globalFails = [];
function loginBlocked(ip) {
  const t = Date.now(), arr = (fails.get(ip) || []).filter((x) => t - x < 900000);
  globalFails = globalFails.filter((x) => t - x < 900000);
  fails.set(ip, arr);
  return arr.length >= LOGIN_LIMIT || (arr.length > 0 && globalFails.length >= 60);   // many guessers slow each other down, never a newcomer such as the owner
}
const noteFail = (ip) => { fails.get(ip)?.push(Date.now()); globalFails.push(Date.now()); if (fails.size > 5000) fails.clear(); };

const GOOGLE_BTN = `<a href="/auth/google" style="display:flex;align-items:center;justify-content:center;gap:10px;padding:11px;border:1px solid #d5d9e2;border-radius:8px;background:#fff;color:#1c2230;font-size:16px;font-weight:600;text-decoration:none"><svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.500 42.600 14.600 48 24 48z"/></svg>Continue with Google</a>`;
// The AGPL asks that people using MailPilot over a network can get its source. Running a changed version? Point this at your code.
const SOURCE_URL = /^https?:\/\//i.test(process.env.MAILPILOT_SOURCE_URL || '') ? process.env.MAILPILOT_SOURCE_URL : 'https://github.com/Jayworks-Consulting/MailPilot';
// The app's icon, for the admin screens. These files are public: the sign-in page needs them.
const ICON_LINKS = '<link rel="icon" href="/favicon.ico" sizes="32x32"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">';
const ICON_FILES = new Set(['/favicon.ico', '/icon.svg', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/manifest.webmanifest']);
function handleIcons(req, res, url) {
  if (req.method !== 'GET' || !ICON_FILES.has(url.pathname)) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(url.pathname)], 'Cache-Control': 'public, max-age=86400' });
  res.end(fs.readFileSync(path.join(PUBLIC, url.pathname)));
  return true;
}
const pageShell2 = (title, inner) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>${ICON_LINKS}
<body style="font-family:system-ui,Arial,sans-serif;background:#f5f6f8;margin:0;display:grid;place-items:center;min-height:100vh;color:#1c2230"><div style="background:#fff;padding:28px;border-radius:12px;box-sizing:border-box;width:min(92vw,416px);box-shadow:0 6px 30px rgba(0,0,0,.12)">${inner}<p style="margin:18px 0 0;text-align:center;font-size:12px;color:#9aa3b5">Open source (AGPL-3.0) · <a href="${esc(SOURCE_URL)}" style="color:#6b7385" rel="noreferrer" target="_blank">Source code</a></p></div></body>`;
const loginPage = (msg = '') => {
  const pw = !!adminHash(), g = googleOn();
  return pageShell2('MailPilot — sign in', `<h2 style="margin:0 0 4px"><img src="/icon.svg" alt="" width="28" height="28" style="vertical-align:-5px;margin-right:8px">MailPilot</h2><p style="margin:0 0 16px;color:#6b7385">${pw && g ? 'Sign in to continue.' : pw ? 'Enter the admin password.' : 'Sign in with your Google account.'}</p>
${g ? GOOGLE_BTN : ''}${pw && g ? '<p style="text-align:center;color:#9aa3b5;margin:14px 0">or</p>' : ''}
${pw ? `<form id="f"><input id="p" type="password" autofocus autocomplete="current-password" placeholder="Password" style="width:100%;box-sizing:border-box;padding:11px;border:1px solid #d5d9e2;border-radius:8px;font-size:16px"><p id="e" style="color:#b91c1c;min-height:20px;margin:8px 0">${esc(msg)}</p>
<button style="width:100%;padding:11px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-size:16px;font-weight:600;cursor:pointer">Sign in</button></form>
<script>document.getElementById('f').onsubmit=async(e)=>{e.preventDefault();const p=document.getElementById('p'),er=document.getElementById('e');const code=!!window.__t;const r=await fetch(code?'/api/login/2fa':'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(code?{ticket:window.__t,code:p.value}:{password:p.value})});const j=await r.json().catch(()=>({}));if(j.needs_code){window.__t=j.ticket;p.value='';p.type='text';p.autocomplete='one-time-code';p.inputMode='numeric';p.placeholder='6-digit code';document.querySelector('p').textContent='Open your authenticator app and enter the code for MailPilot. A recovery code also works.';er.textContent='';p.focus();return;}if(j.restart){window.__t=null;p.type='password';p.placeholder='Password';p.value='';}if(r.ok)location.href='/';else er.textContent=j.error||'Sign-in failed';};</script>` : `<p style="color:#b91c1c;min-height:20px;margin:12px 0 0">${esc(msg)}</p>`}`);
};
const authMessage = (title, msg) => pageShell2(title, `<h2 style="margin:0 0 8px">${esc(title)}</h2><p style="color:#444">${esc(msg)}</p><p><a href="/login" style="color:#2563eb">← Back to sign in</a></p>`);

const lockedPage = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MailPilot is locked</title>${ICON_LINKS}
<body style="font-family:system-ui,Arial,sans-serif;max-width:520px;margin:12vh auto;padding:0 20px;color:#222"><h2>🔒 The admin area is locked here</h2>
<p>For safety, MailPilot's admin screens only open on the computer it runs on (<code>http://localhost:${PORT}</code>) until you set an admin password or turn on Google sign-in.</p>
<p>To use it from this address, set the <code>MAILPILOT_ADMIN_PASSWORD</code> environment variable on the server and restart, or set up a password / Google sign-in in <b>Settings → Security</b> on the host computer.</p>
<p style="color:#666;font-size:14px">Tracking, unsubscribe links and signup forms still work for your recipients.</p></body>`;

async function handleAuth(req, res, url) {
  const p = url.pathname;
  const crossSite = () => crossOrigin(req);
  const html = (code, body) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' }); res.end(body); return true; };
  const redirect = (loc) => { res.writeHead(302, { Location: loc, 'Cache-Control': 'no-store' }); res.end(); return true; };

  if (p === '/login' && req.method === 'GET') {
    if (!adminHash() && !googleOn()) return redirect('/');
    if (authorized(req)) return redirect('/');
    return html(200, loginPage());
  }

  // ---- Google: step 1 (send the user to Google)
  if (p === '/auth/google' && req.method === 'GET') {
    if (!googleOn()) return html(400, authMessage('Google sign-in is not set up', 'Ask the MailPilot owner to turn it on in Settings → Security.'));
    const base = new URL(baseUrl());
    if (req.headers.host !== base.host) return redirect(base.origin + '/auth/google'); // cookies must live on the same address Google returns to
    const state = crypto.randomBytes(16).toString('hex'), nonce = crypto.randomBytes(16).toString('hex'), verifier = crypto.randomBytes(32).toString('base64url');
    for (const [k, v] of oauthStates) if (v.exp < Date.now()) oauthStates.delete(k);
    oauthStates.set(state, { nonce, verifier, exp: Date.now() + 600000 });
    addCookie(res, `mp_oauth=${state}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600${isHttps(req) ? '; Secure' : ''}`);
    const q = new URLSearchParams({ client_id: googleCfg().id, redirect_uri: googleRedirect(), response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
    return redirect(`${GOOGLE_AUTH}?${q}`);
  }
  // ---- Google: step 2 (Google sends the user back with a code)
  if (p === '/auth/google/callback' && req.method === 'GET') {
    const state = url.searchParams.get('state') || '';
    const st = oauthStates.get(state); oauthStates.delete(state);
    addCookie(res, 'mp_oauth=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0');
    if (url.searchParams.get('error')) return html(400, authMessage('Sign-in cancelled', 'Google sign-in was cancelled or refused.'));
    if (!googleOn() || !st || st.exp < Date.now() || cookieGet(req, 'mp_oauth') !== state) return html(400, authMessage('Sign-in expired', 'That sign-in attempt is no longer valid. Please start again.'));
    const ip = clientIp(req);
    if (loginBlocked(ip)) return html(429, authMessage('Too many attempts', 'Please wait 15 minutes and try again.'));
    try {
      const cfg = googleCfg();
      const tok = await fetch(GOOGLE_TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({ code: url.searchParams.get('code') || '', client_id: cfg.id, client_secret: cfg.secret, redirect_uri: googleRedirect(), grant_type: 'authorization_code', code_verifier: st.verifier }) });
      const tj = await tok.json().catch(() => ({}));
      if (!tok.ok || !tj.id_token) throw new Error('Google did not accept the sign-in (' + (tj.error_description || tj.error || tok.status) + '). Check the Client ID, secret and redirect address in Settings.');
      const claims = await verifyIdToken(tj.id_token, cfg.id, st.nonce);
      const email = String(claims.email).toLowerCase();
      const row = get('SELECT * FROM google_users WHERE email=?', email);
      if (row && row.blocked) { noteFail(ip); return html(403, authMessage('Access removed', `${email} no longer has access to MailPilot.`)); }
      if (!emailAllowed(email, cfg.allowed)) { noteFail(ip); return html(403, authMessage('Not on the access list', `${email} is not allowed to use this MailPilot. Ask the owner to add your email address in Settings → Security.`)); }
      if (row) run('UPDATE google_users SET name=?, picture=?, last_login=? WHERE email=?', claims.name || '', claims.picture || '', now(), email);
      else run('INSERT INTO google_users(email,name,picture,created_at,last_login) VALUES(?,?,?,?,?)', email, claims.name || '', claims.picture || '', now(), now()); // first sign-in = sign-up
      const gRole = emailInList(email, googleOperators()) ? 'operator' : 'admin';
      startSession(req, res, email, gRole); recordActivity({ who: email, role: gRole, action: 'Signed in with Google', detail: ip });
      return redirect('/');
    } catch (e) { noteFail(ip); return html(400, authMessage('Google sign-in failed', e.message)); }
  }

  if (p === '/api/login' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const ip = clientIp(req);
    const body = jsonBody(await readBody(req, 40000));
    // checked after the body has arrived, with nothing to wait for before the attempt is counted: parallel requests cannot slip past
    if (loginBlocked(ip)) { send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
    if (!adminHash()) { if (googleOn()) send(res, 400, { error: 'Password sign-in is not turned on. Use “Continue with Google”.' }); else send(res, 200, { ok: true }); return true; }
    if (checkPw(body.password || '', adminHash()) && tfa.status().on) {                        // right password, but a code from the phone is needed too
      const ticket = crypto.randomBytes(18).toString('hex');
      for (const [k, v] of pending2fa) if (v.exp < Date.now()) pending2fa.delete(k);
      pending2fa.set(ticket, { exp: Date.now() + 300000, tries: 0 });
      send(res, 200, { ok: false, needs_code: true, ticket }); return true;
    }
    if (checkPw(body.password || '', adminHash())) { startSession(req, res, '', 'admin'); recordActivity({ who: 'Admin', role: 'admin', action: 'Signed in', detail: ip }); send(res, 200, { ok: true }); return true; }
    if (operatorHash() && checkPw(body.password || '', operatorHash())) { startSession(req, res, '', 'operator'); recordActivity({ who: 'Operator', role: 'operator', action: 'Signed in', detail: ip }); send(res, 200, { ok: true }); return true; }
    noteFail(ip); recordActivity({ who: 'Unknown', role: '', action: 'Failed sign-in attempt', detail: ip }); send(res, 401, { error: 'Wrong password' }); return true;
  }
  if (p === '/api/login/2fa' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const ip = clientIp(req);
    const body = jsonBody(await readBody(req, 40000)), t = pending2fa.get(String(body.ticket || ''));
    if (loginBlocked(ip)) { send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
    if (!t || t.exp < Date.now()) { send(res, 401, { error: 'That sign-in took too long. Enter your password again.', restart: true }); return true; }
    if (++t.tries > 5) { pending2fa.delete(body.ticket); noteFail(ip); send(res, 401, { error: 'Too many wrong codes. Enter your password again.', restart: true }); return true; }
    const how = tfa.verify(body.code);
    if (!how) { noteFail(ip); recordActivity({ who: 'Unknown', role: '', action: 'Wrong two-step code', detail: ip }); send(res, 401, { error: 'That code is not right. Codes change every 30 seconds, so try the newest one.' }); return true; }
    pending2fa.delete(body.ticket);
    startSession(req, res, '', 'admin');
    recordActivity({ who: 'Admin', role: 'admin', action: how === 'recovery' ? 'Signed in with a recovery code' : 'Signed in with two-step code', detail: ip });
    send(res, 200, { ok: true, recovery_left: how === 'recovery' ? tfa.status().recovery_left : undefined }); return true;
  }
  if (p === '/api/logout' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const t = cookieOf(req); if (t) sessions.delete(t);
    res.setHeader('Set-Cookie', 'mp_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    send(res, 200, { ok: true }); return true;
  }
  // ---- gate: everything below is admin-only
  if (!authorized(req)) {
    if (adminHash() || googleOn()) {
      if (p.startsWith('/api/')) send(res, 401, { error: 'Please sign in.', login: true });
      else redirect('/login');
    } else if (p.startsWith('/api/')) send(res, 403, { error: 'Admin is locked on this address. Open MailPilot on the host computer, or set an admin password.' });
    else html(403, lockedPage);
    return true;
  }
  // an operator may see who they are signed in as, and nothing else under /api/security
  if (roleOf(req) === 'operator' && p.startsWith('/api/security')) {
    if (p === '/api/security' && req.method === 'GET') send(res, 200, { signed_in: true, email: sessionOf(req)?.email || '', role: 'operator' });
    else send(res, 403, { error: ADMIN_ONLY_MESSAGE, role: 'operator' });
    return true;
  }
  if (req.method === 'POST' && p.startsWith('/api/security/')) {
    const what = { '/api/security/password': 'Changed or removed the admin password', '/api/security/google': 'Changed Google sign-in', '/api/security/google/users': 'Changed who may sign in with Google', '/api/security/operators': 'Changed operator access', '/api/security/2fa/enable': 'Turned on two-step sign-in', '/api/security/2fa/disable': 'Turned off two-step sign-in', '/api/security/2fa/codes': 'Made new recovery codes' }[p] || 'Changed security settings';
    res.on('finish', () => { if (res.statusCode === 200) audit(req, what); });
  }
  if (p === '/api/security' && req.method === 'GET') {
    const c = googleCfg(), s = sessionOf(req);
    send(res, 200, {
      two_factor: tfa.status(), password_set: !!adminHash(), managed_by_env: !!envHash, local: isLocalRequest(req.headers, req.socket.remoteAddress), signed_in: !!s, email: s?.email || '', role: 'admin',
      clients: listWorkspaces().filter((w) => !w.archived).map((w) => ({ id: w.id, name: w.name, color: w.color })),
      operators: { access: safeJson(getSetting('operator_access', '{}'), {}), password_set: !!operatorHash(), password_env: !!envOpHash, password_possible: !!adminHash(), google: googleOperators().join('\n'), google_env: !!process.env.MAILPILOT_GOOGLE_OPERATORS },
      google: { enabled: googleOn(), client_id: c.id || '', has_secret: !!c.secret, allowed: c.allowed.join('\n'), redirect_uri: googleRedirect(), env: !!process.env.MAILPILOT_GOOGLE_CLIENT_ID,
        users: all('SELECT email, name, picture, created_at, last_login, blocked FROM google_users ORDER BY last_login DESC').map((u) => ({ ...u, role: emailInList(u.email, googleOperators()) ? 'operator' : 'admin' })) },
    }); return true;
  }
  if (p === '/api/security/google' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const body = jsonBody(await readBody(req));
    const bad = (m) => { send(res, 400, { error: m }); return true; };
    if (process.env.MAILPILOT_GOOGLE_CLIENT_ID) return bad('Google sign-in is configured by environment variables on the server. Change it there.');
    if (body.disable) { setSetting('google_client_id', ''); setSetting('google_client_secret', ''); sessions.forEach((s, t) => { if (s.email) sessions.delete(t); }); send(res, 200, { ok: true }); return true; }
    const id = String(body.client_id || '').trim();
    if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(id) && !process.env.GOOGLE_AUTH_URL) return bad('The Client ID should end in “.apps.googleusercontent.com”. Copy it from Google Cloud Console.');
    const secret = String(body.client_secret || '').trim() || getSetting('google_client_secret');
    if (!secret) return bad('Paste the Client secret from Google Cloud Console.');
    const list = String(body.allowed || '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(x) || /^\*?@[^\s@]+\.[a-z]{2,}$/.test(x));
    if (!list.length) return bad('Add at least one allowed Google email address (or a whole domain like @yourcompany.com). Otherwise nobody could sign in.');
    setSetting('google_client_id', id); setSetting('google_client_secret', secret); setSetting('google_allowed', [...new Set(list)].join('\n'));
    recheckSessions();
    send(res, 200, { ok: true }); return true;
  }
  if (p === '/api/security/google/users' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const b = jsonBody(await readBody(req)); const email = String(b.email || '').toLowerCase();
    if (b.action === 'block') { run('UPDATE google_users SET blocked=1 WHERE email=?', email); revokeSessions(email); }
    else if (b.action === 'unblock') run('UPDATE google_users SET blocked=0 WHERE email=?', email);
    else if (b.action === 'delete') { run('DELETE FROM google_users WHERE email=?', email); revokeSessions(email); }
    send(res, 200, { ok: true }); return true;
  }
  if (p.startsWith('/api/security/2fa/') && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const body = jsonBody(await readBody(req)), bad = (m) => { send(res, 400, { error: m }); return true; };
    const st = tfa.status();
    if (p === '/api/security/2fa/start') {
      if (!adminHash()) return bad('Set an admin password first. Two-step sign-in adds a code to the password sign-in.');
      if (st.on) return bad('Two-step sign-in is already on.');
      const secret = tfa.startSetup();
      send(res, 200, { secret, uri: tfa.otpauthUri(secret, 'Admin') }); return true;
    }
    if (p === '/api/security/2fa/enable') {
      const codes = tfa.enable(body.code);
      if (!codes) return bad('That code is not right. Open your authenticator app and type the 6 digits it shows for MailPilot.');
      send(res, 200, { ok: true, recovery: codes }); return true;
    }
    if (p === '/api/security/2fa/disable' || p === '/api/security/2fa/codes') {
      if (!st.on) return bad('Two-step sign-in is not on.');
      if (loginBlocked(clientIp(req))) { send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
      if (!tfa.verify(body.code)) { noteFail(clientIp(req)); return bad('Type a current code from your app (or a recovery code) to confirm it is you.'); }
      if (p.endsWith('/disable')) { tfa.disable(); send(res, 200, { ok: true }); return true; }
      send(res, 200, { ok: true, recovery: tfa.regenerate() }); return true;
    }
  }
  if (p === '/api/security/password' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const body = jsonBody(await readBody(req));
    const bad = (m) => { send(res, 400, { error: m }); return true; };
    if (envHash) return bad('The password is set by the MAILPILOT_ADMIN_PASSWORD environment variable on the server. Change it there.');
    const stored = getSetting('admin_password');
    if (stored && loginBlocked(clientIp(req))) { send(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' }); return true; }
    if (stored && !checkPw(body.current || '', stored)) { noteFail(clientIp(req)); return bad('Your current password is not correct.'); }
    if (!body.password) { // remove
      if (!stored) return bad('No password is set.');
      setSetting('admin_password', ''); tfa.disable(); sessions.clear(); send(res, 200, { ok: true, password_set: false }); return true;
    }
    if (String(body.password).length < 10) return bad('Use at least 10 characters.');
    setSetting('admin_password', hashPw(String(body.password)));
    sessions.clear(); startSession(req, res);
    send(res, 200, { ok: true, password_set: true }); return true;
  }
  if (p === '/api/security/operators' && req.method === 'POST') {
    if (crossSite()) { send(res, 403, { error: 'Cross-origin request blocked' }); return true; }
    const b = jsonBody(await readBody(req));
    const bad = (m) => { send(res, 400, { error: m }); return true; };
    if (b.remove_password) { if (process.env.MAILPILOT_OPERATOR_PASSWORD) return bad('The operator password is set by an environment variable on the server. Change it there.'); setSetting('operator_password', ''); }
    else if (b.password) {
      if (process.env.MAILPILOT_OPERATOR_PASSWORD) return bad('The operator password is set by an environment variable on the server. Change it there.');
      if (!adminHash()) return bad('Set the admin password first. The operator password only works alongside it.');
      if (String(b.password).length < 10) return bad('Use at least 10 characters.');
      if (checkPw(String(b.password), adminHash())) return bad('The operator password must be different from the admin password.');
      setSetting('operator_password', hashPw(String(b.password)));
    }
    if (b.google !== undefined) {
      if (process.env.MAILPILOT_GOOGLE_OPERATORS) return bad('The operator list is set by an environment variable on the server. Change it there.');
      const list = parseEmailList(b.google);
      if (list.some((x) => !(/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(x) || /^\*?@[^\s@]+\.[a-z]{2,}$/.test(x)))) return bad('Use full email addresses (colleague@gmail.com) or a whole company (@company.com), one per line.');
      const me = sessionOf(req)?.email;
      if (me && emailInList(me, list)) return bad('You cannot make yourself an operator: you would lose access to this page.');
      setSetting('google_operators', [...new Set(list)].join('\n'));
      recheckSessions();
    }
    if (b.access !== undefined) {
      const live = listWorkspaces().filter((w) => !w.archived).map((w) => w.id), shared = cleanAccess(b.access, live, googleOperators());
      for (const [k, ids] of [['the shared operator password', shared.password], ...Object.entries(shared.people)]) if (Array.isArray(ids) && !ids.length) return bad(`Choose at least one client for ${k}, or choose all clients. An operator with no clients cannot do anything.`);
      setSetting('operator_access', JSON.stringify(shared));
    }
    for (const [t, x] of sessions) if (x.role === 'operator' || (x.email && emailInList(x.email, googleOperators()))) sessions.delete(t);   // they sign in again with their new access
    send(res, 200, { ok: true }); return true;
  }
  return false;
}

// ---------- per-campaign tools: rename, analytics, export, follow-ups ----------
route('POST', '/api/campaigns/:id/rename', ({ params, body }) => {
  need(get('SELECT 1 x FROM campaigns WHERE id=?', params.id), 'Not found');
  const name = need(String(body.name || '').trim().replace(/\s+/g, ' '), 'Type a name.');
  need(name.length <= 120, 'Please keep the name under 120 characters.');
  run('UPDATE campaigns SET name=? WHERE id=?', name, params.id);
  return { ok: true, name };
});

route('GET', '/api/campaigns/:id/export', ({ params }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const rows = all(`SELECT c.email, m.status, m.variant, m.sent_at, m.error,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='open') opens,
    (SELECT COUNT(*) FROM events WHERE message_id=m.id AND type='click') clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id WHERE m.campaign_id=? ORDER BY m.id`, params.id);
  const lines = ['email,status,variant,sent_at,opens,clicks,note', ...rows.map((r) => [r.email, r.status, r.variant, r.sent_at ? new Date(r.sent_at).toISOString() : '', r.opens, r.clicks, r.error || ''].map(csvCell).join(','))];
  return { __raw: lines.join('\r\n'), type: 'text/csv', filename: c.name.replace(/[^\w.-]+/g, '_').slice(0, 40) + '-recipients.csv' };
});

route('POST', '/api/campaigns/:id/follow-up', ({ params, body }) => {
  const c = need(get('SELECT * FROM campaigns WHERE id=?', params.id), 'Not found');
  const id = Number(c.id);
  const kinds = {
    'non-openers': ['Did not open', [{ type: 'not_opened_campaign', id }]],
    'non-clickers': ['Did not click', [{ type: 'not_clicked_campaign', id }]],
    'openers-no-click': ['Opened but did not click', [{ type: 'opened_campaign', id }, { type: 'not_clicked_campaign', id }]],
  };
  const k = need(kinds[body.kind], 'Unknown follow-up type.');
  const rules = JSON.stringify(k[1]), name = `${k[0]}: ${c.name}`.slice(0, 80);
  const segRow = get('SELECT id FROM segments WHERE name=?', name);
  let segId;
  if (segRow) { segId = segRow.id; run('UPDATE segments SET rules=?, match=? WHERE id=?', rules, 'all', segId); }
  else segId = Number(run('INSERT INTO segments(name,match,rules,created_at) VALUES(?,?,?,?)', name, 'all', rules, now()).lastInsertRowid);
  const count = segmentContacts({ match: 'all', rules: k[1] }).length;
  need(count > 0, 'Nobody matches — there is no one left to follow up with.');
  const r = run(`INSERT INTO campaigns(name,account_id,subject,subject_b,preheader,mode,html,text,audience,track_opens,track_clicks,ab_auto,ab_pct,ab_hours,send_optimized,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, `Follow-up: ${c.name}`.slice(0, 80), c.account_id, c.subject, '', c.preheader, c.mode, c.html, c.text, JSON.stringify({ segments: [segId] }), c.track_opens, c.track_clicks, 0, 20, 4, c.send_optimized, now());
  return { id: Number(r.lastInsertRowid), count };
});

route('GET', '/api/campaigns/:id/analytics', ({ params }) => {
  const id = Number(params.id);
  const c = need(get('SELECT * FROM campaigns WHERE id=?', id), 'Not found');
  const st = campaignStats(id);
  // first open / first click per message
  const firstOf = (type) => all(`SELECT e.message_id, MIN(e.created_at) ts, m.sent_at, m.variant FROM events e JOIN messages m ON m.id=e.message_id WHERE e.campaign_id=? AND e.type=? GROUP BY e.message_id`, id, type);
  const opens = firstOf('open'), clicks = firstOf('click');
  const all_ = [...opens, ...clicks].map((x) => x.ts);
  let minTs = Infinity, maxTs = -Infinity;
  for (const x of all_) { if (x < minTs) minTs = x; if (x > maxTs) maxTs = x; }
  const firstSent = get("SELECT MIN(sent_at) s FROM messages WHERE campaign_id=? AND status='sent'", id)?.s;
  const t0 = all_.length ? Math.min(minTs, firstSent ?? Infinity) : 0;
  const span = all_.length ? maxTs - t0 : 0;
  const bucketMs = span > 72 * 3600000 ? 86400000 : 3600000;
  const timeline = [];
  if (all_.length) {
    const b0 = Math.floor(t0 / bucketMs) * bucketMs, b1 = Math.floor(maxTs / bucketMs) * bucketMs;
    const n = Math.min(Math.round((b1 - b0) / bucketMs) + 1, 120);
    for (let i = 0; i < n; i++) timeline.push({ t: b0 + i * bucketMs, opens: 0, clicks: 0 });
    for (const o of opens) { const i = Math.floor((o.ts - b0) / bucketMs); if (timeline[i]) timeline[i].opens++; }
    for (const o of clicks) { const i = Math.floor((o.ts - b0) / bucketMs); if (timeline[i]) timeline[i].clicks++; }
  }
  const hours = new Array(24).fill(0);
  for (const o of opens) hours[new Date(o.ts).getHours()]++;
  const ttf = opens.filter((o) => o.sent_at && o.ts >= o.sent_at).map((o) => (o.ts - o.sent_at) / 60000).sort((a, b) => a - b);
  const medianMin = ttf.length ? ttf[Math.floor(ttf.length / 2)] : null;
  const domains = all(`SELECT lower(substr(c.email, instr(c.email,'@')+1)) AS domain,
      SUM(m.status='sent') sent, SUM(m.status='bounced') bounced,
      COUNT(DISTINCT CASE WHEN e.type='open' THEN m.id END) opened,
      COUNT(DISTINCT CASE WHEN e.type='click' THEN m.id END) clicked
    FROM messages m JOIN contacts c ON c.id=m.contact_id LEFT JOIN events e ON e.message_id=m.id
    WHERE m.campaign_id=? AND m.status IN ('sent','bounced') GROUP BY domain ORDER BY sent DESC LIMIT 10`, id);
  const engaged = all(`SELECT c.email, COUNT(CASE WHEN e.type='open' THEN 1 END) opens, COUNT(CASE WHEN e.type='click' THEN 1 END) clicks
    FROM messages m JOIN contacts c ON c.id=m.contact_id JOIN events e ON e.message_id=m.id
    WHERE m.campaign_id=? AND e.type IN ('open','click') GROUP BY m.id ORDER BY clicks DESC, opens DESC LIMIT 10`, id);
  const problems = all(`SELECT status, COALESCE(NULLIF(error,''),'(no detail)') reason, COUNT(*) n FROM messages WHERE campaign_id=? AND status IN ('failed','bounced','skipped') GROUP BY status, reason ORDER BY n DESC LIMIT 8`, id);
  const links = all(`SELECT l.url, COUNT(*) clicks, COUNT(DISTINCT e.message_id) unique_clicks FROM events e JOIN links l ON l.id=e.link_id WHERE e.campaign_id=? AND e.type='click' GROUP BY l.id ORDER BY clicks DESC LIMIT 10`, id);

  const pct = (a, b) => (b ? a / b : 0);
  const sent = st.sent, rate = { open: pct(st.opens, sent), click: pct(st.clicks, sent), ctor: pct(st.clicks, st.opens), unsub: pct(st.unsubs, sent), bounce: pct(st.bounced, sent + st.bounced) };
  // plain-language insights
  const insights = [];
  if (!sent) insights.push('Nothing has been delivered yet, so there is nothing to analyse.');
  else {
    if (!st.opens && !st.clicks) insights.push('No opens or clicks recorded. If you sent as plain text, or your public web address is still “localhost”, tracking cannot work (see Settings).');
    const bh = hours.indexOf(Math.max(...hours));
    if (Math.max(...hours) >= 3) insights.push(`Most people opened it around ${String(bh).padStart(2, '0')}:00 (your computer's time) — a good hour to schedule future sends.`);
    if (medianMin !== null) insights.push(`Half of the openers opened within ${medianMin < 60 ? Math.max(1, Math.round(medianMin)) + ' minutes' : (medianMin / 60).toFixed(1) + ' hours'} of delivery.`);
    if (st.opens >= 5) insights.push(`${(rate.ctor * 100).toFixed(0)}% of openers clicked a link${rate.ctor < 0.05 ? ' — try a clearer button or call to action.' : rate.ctor > 0.2 ? ' — strong engagement.' : '.'}`);
    if (links[0]) insights.push(`Top link: ${links[0].url} (${links[0].unique_clicks} people).`);
    const best = domains.filter((d) => d.sent >= 5).map((d) => ({ ...d, r: pct(d.opened, d.sent) })).sort((a, b) => b.r - a.r)[0];
    if (best && best.r > rate.open + 0.1) insights.push(`${best.domain} readers opened most (${(best.r * 100).toFixed(0)}% vs ${(rate.open * 100).toFixed(0)}% overall).`);
    if (rate.bounce > 0.02) insights.push(`Bounce rate is ${(rate.bounce * 100).toFixed(1)}% — above the 2% safe limit. Run “Verify contacts” on the Deliverability page.`);
    if (rate.unsub > 0.01) insights.push(`${(rate.unsub * 100).toFixed(1)}% unsubscribed — higher than usual; check that the content matches what people signed up for.`);
    if (Object.keys(st.variants).length > 1) { const a = st.variants.A, b = st.variants.B; insights.push(`A/B test: subject ${pct(b.opens, b.sent) > pct(a.opens, a.sent) ? 'B' : 'A'} had the higher open rate (${(pct(a.opens, a.sent) * 100).toFixed(0)}% vs ${(pct(b.opens, b.sent) * 100).toFixed(0)}%). ${abVerdict(a.opens, a.sent, b.opens, b.sent).text}`); }
    if (st.opens && sent - st.opens > 0) insights.push(`${sent - st.opens} delivered contacts did not open it. Use “Follow up” to resend to them.`);
  }
  return { stats: st, rate, timeline, bucket: bucketMs === 86400000 ? 'day' : 'hour', hours, medianMin, domains, engaged, problems, links, insights };
});

// ---------- public tracking endpoints ----------
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const pageShell = (title, body, lang = 'en') => renderPage({ title, body, lang });

function unsubscribe(m) {
  emit('unsub', { contact_id: m.contact_id, campaign_id: m.campaign_id, source: 'link' });
  run("UPDATE contacts SET status='unsubscribed' WHERE id=?", m.contact_id);
  const ce = get('SELECT email FROM contacts WHERE id=?', m.contact_id); if (ce) suppress(ce.email, 'unsubscribe');
  if (!get("SELECT 1 x FROM events WHERE message_id=? AND type='unsub'", m.id)) run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at) VALUES(?,?,?,?,?)', m.id, m.campaign_id, m.contact_id, 'unsub', now());
  run("UPDATE enrollments SET status='stopped' WHERE contact_id=? AND status='active'", m.contact_id);
}

// Where did this open or click come from? Only when a location database is installed and switched on.
// Mail programs that fetch pictures for their users (Gmail, Yahoo, Apple Mail privacy) show their own servers' place, not the reader's, so those are not located.
const NO_PLACE = { country: '', region: '', city: '' };
function whereIs(req, ua) {
  if (!geoEnabled() || ua.machine || ['Gmail', 'Yahoo Mail'].includes(ua.client)) return NO_PLACE;
  const p = lookupIp(clientIp(req));
  return p ? { country: p.country, region: p.region, city: p.city } : NO_PLACE;
}
const rememberPlace = (contactId, loc) => { if (loc.country) run('UPDATE contacts SET country=?, region=?, city=? WHERE id=?', loc.country, loc.region, loc.city, contactId); };

// ---------- surveys: the pages people see when they answer ----------
// /s/<token>/<survey>            the whole survey (a shared link, or "view in browser")
// /s/<token>/<survey>/<answer>   from an email button: shows the choice and asks to confirm. Opening it records NOTHING,
//                                so a mail scanner that follows every link cannot invent answers.
// /s/<token>/<survey>/more       the follow-up questions, after the first answer was confirmed
// /s/<token>/<survey>/done       thank you
// <token> is the reader's private email token, or "anon" for a link anyone can use. How pages look: lib/surveypage.js.
const SURVEY_URL = /^\/s\/((?:w\d+x)?(?:[a-f0-9]+|anon))\/(\d+)(?:\/(\d+|done|more))?$/;
const readSmall = (req, max = 40000) => new Promise((resolve, reject) => {
  const chunks = []; let size = 0;
  req.on('data', (c) => { size += c.length; if (size > max) { reject(new Error('Too much text.')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

async function handleSurvey(req, res, url) {
  const m = url.pathname.match(SURVEY_URL);
  if (!m) return false;
  const [, tok, sid, tail] = m;
  const brand = brandKit(), s = getSurvey(sid), plain = { name: 'Survey', theme: cleanSurveyTheme({}) };
  const page = (html, code = 200) => { res.setHeader('X-Frame-Options', 'DENY'); res.setHeader('Referrer-Policy', 'same-origin'); send(res, code, html, 'text/html'); return true; };   // "no-referrer" would make the browser hide where the answer form came from
  const notice = (sv, title, text, code = 200) => page(SP.noticePage({ s: sv || plain, brand, title, text }), code);
  if (req.method !== 'GET' && req.method !== 'POST') return notice(s, 'Not allowed', 'That is not allowed here.', 405);
  const origin = req.headers.origin;
  if (req.method === 'POST' && crossOrigin(req)) return notice(s, 'Blocked', 'That request was blocked.', 403);
  const anon = /anon$/.test(tok), msg = anon ? null : get('SELECT * FROM messages WHERE token=?', tok);
  if (!s || (!anon && !msg)) return notice(s, 'Link not recognised', 'This survey link is not valid any more.', 404);
  if (s.status !== 'open') return notice(s, s.status === 'closed' ? 'This survey is closed' : 'This survey is not open yet', 'Thank you for your interest.');

  const base = `/s/${tok}/${s.id}`, contactId = msg?.contact_id || null, scale = scaleOf(s);
  const label = (v) => scale.find((o) => o.value === v)?.label ?? '';
  const form = async () => new URLSearchParams(await readSmall(req).catch(() => ''));
  const answered = (value) => {                                               // tell the rest of MailPilot (segments read the stored answer; automations start here)
    emit('survey_answered', { contact_id: contactId, survey_id: s.id, score: value });
    if (contactId) fireTrigger('survey_answered', contactId, { survey_id: s.id, score: value });
  };
  const mine = () => myAnswers(s, contactId);
  const tooMany = () => anon && tooManyAnonymous(clientIp(req));

  if (!tail) {
    if (req.method === 'GET') return page(SP.fullPage({ s, brand, action: base, mine: mine() }));
    if (tooMany()) return notice(s, 'Slow down', 'Too many answers from your network. Please try again later.', 429);
    const f = await form(), v = validateSubmission(s, f, 'all');
    if (v.errors.length) return page(SP.fullPage({ s, brand, action: base, mine: mine(), form: f, errors: v.errors }), 400);
    saveSubmission(s, { contactId, messageId: msg?.id || null, value: v.value, answers: v.answers, complete: true });
    answered(v.value);
    return page(SP.thanksPage({ s, brand, label: v.value != null ? label(v.value) : '' }));
  }
  if (/^\d+$/.test(tail)) {                                                    // an answer button in an email
    const value = Number(tail);
    if (!hasFirstQuestion(s) || !isValidAnswer(s, value)) return notice(s, 'Not found', 'That is not one of the answers.', 404);
    if (req.method === 'GET') return page(SP.confirmPage({ s, brand, action: `${base}/${value}`, label: label(value) }));
    if (tooMany()) return notice(s, 'Slow down', 'Too many answers from your network. Please try again later.', 429);
    saveSubmission(s, { contactId, messageId: msg?.id || null, value, answers: [], complete: s.questions.length === 0 });
    answered(value);
    res.writeHead(303, { Location: `${base}/${s.questions.length && contactId ? 'more' : 'done'}`, 'Cache-Control': 'no-store' }); res.end(); return true;
  }
  if (tail === 'more') {
    const had = mine();
    if (!contactId || !had || !s.questions.length) { res.writeHead(303, { Location: base }); res.end(); return true; }
    if (req.method === 'GET') return page(SP.morePage({ s, brand, action: `${base}/more`, mine: had, label: label(had.score) }));
    const f = await form(), v = validateSubmission(s, f, 'followups');
    if (v.errors.length) return page(SP.morePage({ s, brand, action: `${base}/more`, mine: had, form: f, errors: v.errors, label: label(had.score) }), 400);
    saveSubmission(s, { contactId, messageId: msg.id, answers: v.answers, complete: true });
    return page(SP.thanksPage({ s, brand, label: label(had.score) }));
  }
  if (tail === 'done' && req.method === 'GET') { const had = mine(); return page(SP.thanksPage({ s, brand, label: had && had.score != null ? label(had.score) : '' })); }
  return notice(s, 'Not found', 'That page does not exist.', 404);
}

// Web versions of emails run no scripts and cannot post forms; pictures and styles may come from anywhere, as they do in a mail app.
const WEB_CSP = "default-src 'none'; img-src * data:; style-src 'unsafe-inline' *; font-src * data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
async function handleTracking(req, res, url) {
  let m;
  if ((m = url.pathname.match(/^\/t\/o\/((?:w\d+x)?[a-f0-9]+)\.gif$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    if (msg) {
      const ua = parseUA(req.headers['user-agent'], clientIp(req)), loc = whereIs(req, ua);
      run('INSERT INTO events(message_id,campaign_id,contact_id,type,created_at,device,client,machine,country,region,city) VALUES(?,?,?,?,?,?,?,?,?,?,?)', msg.id, msg.campaign_id, msg.contact_id, 'open', now(), ua.device, ua.client, ua.machine, loc.country, loc.region, loc.city);
      rememberPlace(msg.contact_id, loc);
      emit('open', { contact_id: msg.contact_id, campaign_id: msg.campaign_id, automation_id: msg.automation_id });
      fireTrigger('email_open', msg.contact_id, { campaign_id: msg.campaign_id });
    }
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' }); res.end(GIF); return true;
  }
  if ((m = url.pathname.match(/^\/t\/c\/((?:w\d+x)?[a-f0-9]+)\/(\d+)$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    const link = get('SELECT * FROM links WHERE id=?', m[2]);
    if (!link) { send(res, 404, 'Link not found', 'text/plain'); return true; }
    if (msg) {
      const ua = parseUA(req.headers['user-agent'], clientIp(req)), loc = whereIs(req, ua);
      run('INSERT INTO events(message_id,campaign_id,contact_id,type,link_id,created_at,device,client,machine,country,region,city) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', msg.id, msg.campaign_id, msg.contact_id, 'click', link.id, now(), ua.device, ua.client, ua.machine, loc.country, loc.region, loc.city);
      rememberPlace(msg.contact_id, loc);
      emit('click', { contact_id: msg.contact_id, campaign_id: msg.campaign_id, automation_id: msg.automation_id, url: link.url });
      fireTrigger('link_click', msg.contact_id, { campaign_id: msg.campaign_id, url: link.url });
    }
    res.writeHead(302, { Location: link.url }); res.end(); return true;
  }
  if ((m = url.pathname.match(/^\/v\/((?:w\d+x)?[a-f0-9]+)$/))) {                            // view in browser: the email this person received, as a page
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    const built = msg && messageEmail(msg, baseUrl());
    if (!built) { const L = pageLang(req.headers['accept-language']); send(res, 404, pageShell(tr(L, 'notfound'), `<h2>${esc(tr(L, 'email.gone'))}</h2>`, L), 'text/html'); return true; }
    const body = built.html || `<pre style="font:16px/1.5 system-ui,sans-serif;white-space:pre-wrap;max-width:640px;margin:24px auto;padding:0 16px">${esc(built.text || '')}</pre>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': WEB_CSP, 'Referrer-Policy': 'no-referrer' });
    res.end(body); return true;
  }
  if ((m = url.pathname.match(/^\/archive\/w(\d+)x(?:\/(feed\.xml|\d+))?$/))) {                  // the public archive: only what the admin chose to publish
    const base = baseUrl(), ws = Number(m[1]);
    if (!m[2]) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Content-Security-Policy': WEB_CSP }); res.end(archiveIndex(base, ws, pageLang(req.headers['accept-language']))); return true; }
    if (m[2] === 'feed.xml') { res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' }); res.end(archiveFeed(base, ws, pageLang(req.headers['accept-language']))); return true; }
    const page = archivePage(Number(m[2]), base, ws);
    if (!page) { const L = pageLang(req.headers['accept-language']); send(res, 404, pageShell(tr(L, 'notfound'), `<h2>${esc(tr(L, 'email.unpublished'))}</h2>`, L), 'text/html'); return true; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': WEB_CSP, 'Referrer-Policy': 'no-referrer' });
    res.end(page.html); return true;
  }
  if ((m = url.pathname.match(/^\/u\/((?:w\d+x)?[a-f0-9]+)(?:\/(data|erase))?$/))) {
    const msg = get('SELECT * FROM messages WHERE token=?', m[1]);
    const L = pageLang(req.headers['accept-language']), w = (k) => esc(tr(L, k));
    const page = (title, body, code = 200) => { send(res, code, pageShell(title, body, L), 'text/html'); return true; };
    if (!msg || !get('SELECT 1 x FROM contacts WHERE id=?', msg.contact_id)) {
      const gone = get('SELECT email FROM gone_tokens WHERE token=?', m[1]);
      if (!gone) return page(tr(L, 'notfound'), `<h2>${w('link.unknown')}</h2>`, 404);
      if (req.method !== 'POST') return page(tr(L, 'unsub.title'), `<form method="post" action="/u/${m[1]}"><button style="font-size:16px;padding:10px 22px">${w('unsub.title')}</button></form>`);
      unsubscribeEmail(gone.email, 'unsubscribe');
      return page(tr(L, 'unsub.title'), `<h2>${w('unsub.done')}</h2><p>${w('unsub.done2')}</p>`);
    }
    const me = `/u/${m[1]}`, who = get('SELECT * FROM contacts WHERE id=?', msg.contact_id), ps = privacySettings();
    const gone = `<h2>${w('unsub.done')}</h2><p>${w('unsub.done2')}</p>`;
    // a copy of what is held about them
    if (m[2] === 'data') {
      if (!who || !ps.pref_export) return page(tr(L, 'na.title'), `<h2>${w('na.head')}</h2><p>${w('na.export')}</p>`, 404);
      recordActivity({ who: 'A contact', role: '', ws: currentWs(), action: 'A contact downloaded their own data' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="my-data.json"', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(exportData(who.id), null, 2)); return true;
    }
    // deleting it: ask first, then do it
    if (m[2] === 'erase') {
      if (!who || !ps.pref_erase) return page(tr(L, 'na.title'), `<h2>${w('na.head')}</h2><p>${w('na.erase')}</p>`, 404);
      if (req.method === 'POST') {
        const f = new URLSearchParams(await readBody(req, 40000).catch(() => ''));
        if (f.get('confirm') !== 'yes') { res.writeHead(303, { Location: me }); res.end(); return true; }
        eraseContact(who.id, { keepBlock: true });
        recordActivity({ who: 'A contact', role: '', ws: currentWs(), action: 'A contact deleted their own data' });
        return page(tr(L, 'erase.done_title'), `<h2>${w('erase.done')}</h2><p>${w('erase.done2')}</p>`);
      }
      return page(tr(L, 'erase.title'), `<h2>${w('erase.ask')}</h2><p>${w('erase.explain')}</p><form method="post" action="${me}/erase"><input type="hidden" name="confirm" value="yes"><button style="font-size:16px;padding:10px 22px;border:0;border-radius:6px;background:#b91c1c;color:#fff;cursor:pointer">${w('erase.yes')}</button></form><p><a href="${me}">${w('erase.no')}</a></p>`);
    }
    if (req.method === 'POST') {
      const f = new URLSearchParams(await readBody(req, 40000).catch(() => '')), act = f.get('action');
      if (act === 'save' && who) {                                              // they chose which lists to keep
        const r = savePreferences(who.id, f.getAll('keep'));
        if (r.everything) { unsubscribe(msg); return page(tr(L, 'unsub.title'), gone); }
        return page(tr(L, 'prefs.saved_title'), `<h2>${w('prefs.saved')}</h2><p>${w('prefs.saved2')}</p><p><a href="${me}">${w('prefs.change')}</a></p>`);
      }
      unsubscribe(msg);                                                        // "unsubscribe from everything", or the one-click request a mail app sends
      return page(tr(L, 'unsub.title'), gone);
    }
    const lists = who && who.status === 'subscribed' ? preferenceLists(who.id) : [];
    if (lists.length) {
      const own = (ps.pref_export || ps.pref_erase) ? `<hr style="border:0;border-top:1px solid #ddd;margin:22px 0 12px"><p style="font-size:14px;color:#555">${w('own.label')} ${[ps.pref_export ? `<a href="${me}/data">${w('own.download')}</a>` : '', ps.pref_erase ? `<a href="${me}/erase">${w('own.delete')}</a>` : ''].filter(Boolean).join(' · ')}</p>` : '';
      return page(tr(L, 'prefs.title'), `<h2>${w('prefs.title')}</h2><p style="color:#555">${w('prefs.intro')}</p>
        <form method="post" action="${me}" style="text-align:left;max-width:380px;margin:0 auto">${lists.map((l) => `<label style="display:block;margin:10px 0;padding:10px 12px;border:1px solid #d5d9e2;border-radius:8px;cursor:pointer"><input type="checkbox" name="keep" value="${l.id}" ${l.subscribed ? 'checked' : ''}> <b>${esc(l.name)}</b>${l.about ? `<div style="font-size:13px;color:#666;margin-left:22px">${esc(l.about)}</div>` : ''}</label>`).join('')}
        <div style="text-align:center;margin-top:14px"><button name="action" value="save" style="font-size:16px;padding:10px 22px;border:0;border-radius:6px;background:#2563eb;color:#fff;cursor:pointer">${w('prefs.save')}</button></div>
        <div style="text-align:center;margin-top:12px"><button name="action" value="all" style="font-size:14px;padding:6px 12px;border:0;background:none;color:#b91c1c;text-decoration:underline;cursor:pointer">${w('prefs.all')}</button></div></form>${own}`);
    }
    return page(tr(L, 'unsub.title'), `<h2>${w('unsub.ask')}</h2><form method="post"><button class="mp-btn">${w('unsub.yes')}</button></form>${who && (ps.pref_export || ps.pref_erase) ? `<p style="font-size:14px;color:#555;margin-top:22px">${w('own.label')} ${[ps.pref_export ? `<a href="${me}/data">${w('own.download')}</a>` : '', ps.pref_erase ? `<a href="${me}/erase">${w('own.delete')}</a>` : ''].filter(Boolean).join(' · ')}</p>` : ''}`);
  }
  return false;
}

// ---------- server ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };


// Which client is this request about?  Public links carry it in the token; the admin app sends it with every call.
const requestedWs = (req, url) => {
  const allowed = accessOf(req), given = req.headers['x-workspace'] || url.searchParams.get('ws');
  if (given) {
    const id = Number(given);
    if (!workspaceExists(id)) throw Object.assign(new Error('That client no longer exists. Reload the page.'), { status: 400 });
    if (!canSee(allowed, id)) throw noAccess();
    return id;
  }
  const ck = /(?:^|;\s*)mp_ws=(\d+)/.exec(req.headers.cookie || ''), pick = ck && workspaceExists(Number(ck[1])) ? Number(ck[1]) : 1;
  if (canSee(allowed, pick)) return pick;
  const first = activeWorkspaces().find((w) => canSee(allowed, w.id));                 // the client they last used is not theirs: start on the first one that is
  if (!first) throw Object.assign(new Error('No clients have been given to you yet. Ask the admin.'), { status: 403 });
  return first.id;
};
function pickWorkspace(req, url) {
  const p = url.pathname;
  const m = p.match(/^\/(?:t\/o|t\/c|u|v|archive|s|confirm|webhook|r|a|p|i)\/w(\d+)x/) || p.match(/^\/f\/w(\d+)-/);
  if (m) { if (!workspaceExists(Number(m[1]))) throw Object.assign(new Error('Not found'), { status: 404 }); return Number(m[1]); }
  if (p.startsWith('/api/v1/')) { const id = keyWs(req.headers.authorization); return id && workspaceExists(id) ? id : 1; }
  if (!p.startsWith('/api/') || /^\/api\/(security|login|logout|workspaces)(\/|$)/.test(p)) return 1;
  return requestedWs(req, url);
}

onEvent(deliverEvent); // outgoing webhooks listen to everything that happens

const server = http.createServer((req, res) => {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { res.writeHead(400); res.end('Bad request'); return; }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (isHttps(req)) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  if (maintenance.on && url.pathname !== '/healthz') {
    res.writeHead(503, { 'Content-Type': 'application/json', 'Retry-After': '15', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'MailPilot is restoring a backup. Please try again in a minute.' }));
    return;
  }
  if (url.pathname === '/healthz') {
    try { get('SELECT 1 x'); res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end('{"ok":true}'); }
    catch { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"ok":false}'); }
    return;
  }
  let ws;
  try { ws = pickWorkspace(req, url); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
  inWorkspace(ws, () => handle(req, res, url));
});

async function handle(req, res, url) {
  try {
    if (handleIcons(req, res, url)) return;
    if (await handleSurvey(req, res, url)) return;
    if (await handleTracking(req, res, url)) return;
    if (await handleWebhook(req, res, url)) return;
    if (await handlePublic(req, res, url)) return;
    if (await handleShared(req, res, url)) return;
    if (await handleApproval(req, res, url)) return;
    if (await handlePortal(req, res, url)) return;
    if (await handleV1(req, res, url)) return;
    if (await handleAuth(req, res, url)) return;
    if (url.pathname.startsWith('/api/')) {
      // Block cross-site requests from other web pages in the user's browser.
      const origin = req.headers.origin;
      if (crossOrigin(req)) return send(res, 403, { error: 'Cross-origin request blocked' });
      if (roleOf(req) === 'operator' && operatorDenied(req.method, url.pathname)) return send(res, 403, { error: ADMIN_ONLY_MESSAGE, role: 'operator' });
      if (url.pathname === '/api/backup/restore' && req.method === 'POST') { const restored = await restoreArchive(await readBinary(req, 250e6)); audit(req, 'Restored a backup'); return send(res, 200, restored); }
      const hit = describeAction(req.method, url.pathname);
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.re);
        if (!m) continue;
        const raw = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readBody(req) : '';
        const body = parseBody(raw);
        const wsNow = requestedWs(req, url), named = hit ? targetName(hit.kind, hit.id) : '';          // the name is read first: a deleted thing is gone afterwards
        const out = await r.handler({ params: m.groups || {}, query: Object.fromEntries(url.searchParams), body, ws: wsNow, actor: actorOf(req), allowed: accessOf(req), role: roleOf(req) });
        if (hit) audit(req, hit.action, named ? `“${named}”` : (typeof body.name === 'string' && body.name ? `“${body.name}”` : hit.id ? `#${hit.id}` : ''), wsNow);
        if (out?.__raw !== undefined) {
          res.writeHead(200, { 'Content-Type': out.binary ? out.type : out.type + '; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${out.filename}"` + (out.utf8Name ? `; filename*=UTF-8''${encodeURIComponent(out.utf8Name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}` : '') });
          return res.end(out.__raw);
        }
        return send(res, 200, out ?? { ok: true });
      }
      return send(res, 404, { error: 'Not found' });
    }
    let file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
    res.setHeader('X-Frame-Options', 'DENY');
    if (/\.html$/.test(file)) {
      // The admin screens only ever run MailPilot's own scripts. If a stray bit of script were ever injected, the browser refuses to run it.
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    }
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    if (!e.status) console.error(e);
    if (!e.status && url.pathname.startsWith('/api/') && BAD_INPUT.test(e.message)) return send(res, 400, { error: 'Something in that request is missing or not in the expected format.' });
    send(res, e.status || (/UNIQUE constraint/.test(e.message) ? 409 : 500), { error: publicError(e) });
  }
}

for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { console.log(`\n  ${sig} received - saving and shutting down...`); server.close(); closeAllDbs(); setTimeout(() => process.exit(0), 300); });
process.on('uncaughtException', (e) => console.error('[uncaught]', e));
process.on('unhandledRejection', (e) => console.error('[unhandled]', e));
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.error(`
  Port ${PORT} is already in use - MailPilot is probably already running at http://localhost:${PORT}
`); process.exit(1); }
  throw e;
});
try { const r = sealStoredSecrets(); if (r.sealed) sealBackupFiles(BACKUP_DIR); if (r.sealed || r.lost) console.log(`[secrets] encrypted ${r.sealed} stored secret(s)` + (r.lost ? `; ${r.lost} could not be unlocked and need to be entered again` : '')); } catch (e) { console.error('[secrets]', e.message); }
pruneActivity(); setInterval(pruneActivity, 12 * 3600e3).unref();   // the activity log keeps about 13 months
server.listen(PORT, HOST, () => {
  startWorker(); // only the instance that owns the port sends mail (prevents double sending)
  startBackups();
  console.log(`\n  MailPilot is running  →  http://localhost:${PORT}\n  Data folder: ${DATA_DIR}\n  (Press Ctrl+C to stop. Scheduled emails only send while this window is open.)\n`);
});
