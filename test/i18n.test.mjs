// Languages for the pages people outside the team see. Run with:  npm test
import { freePort } from './port.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-i18n-'));
process.env.MAILPILOT_DATA = data;
const db = await import('../lib/db.js');
const L = await import('../lib/i18n.js');
const { buildEmail } = await import('../lib/render.js');

// ---------------------------------------------------------------- the words
test('every language has every word, and a missing word falls back to English', () => {
  const codes = Object.keys(L.LANGS), en = Object.keys(L.CATALOG_FOR_TESTS.en);
  assert.deepEqual(codes, ['en', 'fr', 'es', 'pt', 'de', 'ar', 'ha', 'yo', 'ig']);
  for (const c of codes) {
    const have = Object.keys(L.CATALOG_FOR_TESTS[c]);
    assert.deepEqual(en.filter((k) => !have.includes(k)), [], `${c} is missing words`);
    assert.deepEqual(have.filter((k) => !en.includes(k)), [], `${c} has words English does not`);
    for (const k of en) assert.ok(String(L.CATALOG_FOR_TESTS[c][k]).trim(), `${c}/${k} is empty`);
  }
  assert.equal(L.t('fr', 'unsub.yes'), 'Oui, me désabonner');
  assert.equal(L.t('xx', 'unsub.yes'), 'Yes, unsubscribe me', 'an unknown language is English');
  assert.equal(L.t('fr', 'no.such.word'), 'no.such.word');
  assert.equal(L.dirOf('ar'), 'rtl'); assert.equal(L.dirOf('fr'), 'ltr');
});
test('the browser’s language list is read with its preferences', () => {
  assert.equal(L.fromHeader('fr-CA,fr;q=0.9,en;q=0.5'), 'fr');
  assert.equal(L.fromHeader('zh-CN,zh;q=0.9,pt-BR;q=0.8'), 'pt');
  assert.equal(L.fromHeader('de;q=0.4, es;q=0.8'), 'es', 'the one they prefer most wins');
  assert.equal(L.fromHeader('zh,ja'), '');
  assert.equal(L.fromHeader('fr;q=0'), '', 'q=0 means "not this one"');
  assert.equal(L.fromHeader(undefined), '');
});
test('the setting is "match the visitor" or one language, nothing else', () => {
  assert.equal(L.languageSetting(), 'en'); assert.equal(L.pageLang('fr'), 'en', 'by default every page is English, as before');
  assert.throws(() => L.saveLanguage('klingon'), /listed languages/);
  L.saveLanguage('ES'); assert.equal(L.pageLang('fr'), 'es'); assert.equal(L.emailLang(), 'es');
  L.saveLanguage('auto'); assert.equal(L.pageLang('pt-BR,pt;q=0.9'), 'pt'); assert.equal(L.pageLang('zh'), 'en'); assert.equal(L.pageLang(undefined), 'en'); assert.equal(L.emailLang(), 'en', 'an email has no browser to ask');
  assert.ok(L.languageList().find((l) => l.code === 'yo').draft); assert.ok(!L.languageList().find((l) => l.code === 'fr').draft);
});
test('the standard words in an email footer follow the language, words the team wrote do not', () => {
  const tpl = { mode: 'html', subject: 'Hi', html: '<p>Hello</p>', text: '' }, plain = { mode: 'text', subject: 'Hi', html: '', text: 'Hello' }, c = { email: 'a@x.com', first_name: 'A' };
  L.saveLanguage('en');
  assert.match(buildEmail(tpl, c, { baseUrl: 'http://x', token: 'abc' }).html, />Unsubscribe</);
  L.saveLanguage('fr');
  const fr = buildEmail(tpl, c, { baseUrl: 'http://x', token: 'abc', noReply: true });
  assert.match(fr.html, />Se désabonner</); assert.match(fr.html, /Vous recevez cet e-mail/); assert.match(fr.html, /Ceci est un message automatique/);
  assert.match(buildEmail(plain, c, { baseUrl: 'http://x', token: 'abc' }).text, /Pour ne plus recevoir ces e-mails/);
  db.setSetting('footer_style', JSON.stringify({ link_text: 'Stop these' }));
  assert.match(buildEmail(tpl, c, { baseUrl: 'http://x', token: 'abc' }).html, />Stop these</, 'the team’s own wording is left alone');
  db.setSetting('footer_style', '');
  L.saveLanguage('en');
});

// ---------------------------------------------------------------- seeded people, a form and a published email
const T = Date.now() - 86400e3;
db.run("INSERT INTO lists(name,created_at,public,public_name) VALUES('News',?,1,'Weekly news')", T);
db.run("INSERT INTO contacts(email,first_name,created_at) VALUES('ann@example.com','Ann',?)", T);
db.run("INSERT INTO list_members(list_id,contact_id) VALUES(1,1)");
db.run("INSERT INTO messages(campaign_id,contact_id,status,token,created_at,send_at,sent_at) VALUES(NULL,1,'sent','ab01cdcdcdcdcdcdcdcdcdcd',?,?,?)", T, T, T);
db.run("INSERT INTO forms(name,list_id,double_optin,created_at) VALUES('Join',1,1,?)", T);
db.run("INSERT INTO forms(name,list_id,double_optin,button_text,created_at) VALUES('Club',1,0,'Join the club',?)", T);
db.run("INSERT INTO campaigns(name,subject,html,status,public_archive,created_at,sent_at) VALUES('c','',?,'sent',1,?,?)", '<p>x</p>', T, T);
db.closeAllDbs();

const port = await freePort(), base = `http://127.0.0.1:${port}`;
let child, admin;
test.after(() => { child?.kill(); try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* still in use */ } });
const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', MAILPILOT_DATA: data, MAILPILOT_ADMIN_PASSWORD: 'admin-password-for-tests', MAILPILOT_PUBLIC_URL: base };
delete env.NODE_TEST_CONTEXT; delete env.NODE_TEST_WORKER_ID;
const api = (method, url, body) => fetch(base + url, { method, headers: { 'Content-Type': 'application/json', cookie: admin }, body: body === undefined ? undefined : JSON.stringify(body) });
const get = async (url, lang) => (await fetch(base + url, { headers: lang ? { 'Accept-Language': lang } : {} })).text();
const setLang = (value) => api('PUT', '/api/language', { value });
const U = '/u/ab01cdcdcdcdcdcdcdcdcdcd';

test('the server starts', async () => {
  child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: 'ignore' });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/healthz')).ok; } catch { await new Promise((r) => setTimeout(r, 250)); } }
  assert.ok(up);
  const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'admin-password-for-tests' }) });
  admin = (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
});
test('the setting is saved through the app and bad values are refused', async () => {
  const g = await (await api('GET', '/api/language')).json();
  assert.equal(g.value, 'en'); assert.equal(g.languages.length, 9);
  assert.equal((await setLang('klingon')).status, 400);
  assert.equal((await (await setLang('fr')).json()).value, 'fr');
});
test('the unsubscribe and preference pages speak the chosen language', async () => {
  await setLang('en');
  let html = await get(U);
  assert.match(html, /<html lang="en" dir="ltr">/); assert.match(html, /Weekly news/);
  await setLang('fr');
  html = await get(U);
  assert.match(html, /<html lang="fr" dir="ltr">/); assert.match(html, /Vos préférences e-mail/); assert.match(html, /Enregistrer mes choix/); assert.match(html, /Me désabonner de tout/);
  assert.ok(!html.includes('Save my choices'));
  assert.match(await get('/u/ffffffffffffffffffffffff'), /Lien non reconnu/);
  await setLang('ar');
  html = await get(U);
  assert.match(html, /dir="rtl"/); assert.match(html, /تفضيلات البريد الإلكتروني/);
  assert.match(await get(U + '/erase'), /هل تريد حذف كل ما نحتفظ به عنك/);
  assert.match(await get(U + '/erase'), /نعم، احذف بياناتي/);
});
test('"match each visitor" uses the browser’s language and falls back to English', async () => {
  await setLang('auto');
  assert.match(await get(U, 'es-MX,es;q=0.9,en;q=0.4'), /Tus preferencias de correo/);
  assert.match(await get(U, 'ig'), /Nhọrọ ozi ịntanetị gị/);
  assert.match(await get(U, 'zh-CN'), /Your email preferences/);
  assert.match(await get(U), /Your email preferences/);
});
test('the signup form, the archive and the not-found pages are translated too, and the team’s own words are not', async () => {
  await setLang('de');
  const form = await get('/f/1');
  assert.match(form, /<html lang="de"/); assert.match(form, />Anmelden</); assert.match(form, /Ihre E-Mail-Adresse/); assert.match(form, /Sie erhalten eine E-Mail zur Bestätigung\. Jederzeit abbestellbar\./);
  assert.match(form, /E-Mail-Adresse|Vorname/);
  const archive = await get('/archive/w1x');
  assert.match(archive, /<html lang="de"/); assert.match(archive, /E-Mail-Archiv/); assert.match(archive, /\(kein Betreff\)/); assert.match(archive, /RSS-Feed/);
  assert.match(await get('/archive/w1x/feed.xml'), /<title>E-Mail-Archiv<\/title>/);
  assert.match(await get('/archive/w1x/999'), /Diese E-Mail ist nicht veröffentlicht/);
  assert.match(await get('/v/ffffffffffffffffffffffff'), /Diese E-Mail ist nicht mehr verfügbar/);
  await api('PUT', '/api/archive', { title: 'Our newsletter' });
  assert.match(await get('/archive/w1x'), /<h1>Our newsletter<\/h1>/, 'a title the team wrote is kept');
  assert.match(await get('/f/2'), />Join the club</, 'so is a button label they chose');
});
test('the "view in browser" words follow the language until the team writes their own', async () => {
  await setLang('pt');
  assert.equal((await (await api('GET', '/api/archive')).json()).view_text, 'Ver este e-mail no navegador');
  await api('PUT', '/api/archive', { view_text: 'Open in browser' });
  await setLang('fr');
  assert.equal((await (await api('GET', '/api/archive')).json()).view_text, 'Open in browser');
  await api('PUT', '/api/archive', { view_text: 'Voir cet e-mail dans votre navigateur' });          // saving the standard words keeps them "standard"
  await setLang('es');
  assert.equal((await (await api('GET', '/api/archive')).json()).view_text, 'Ver este correo en tu navegador');
});
