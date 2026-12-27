// Faults found in the interface review: unreadable grey text, quick search drawn under the page,
// double-clicks sending twice, "null/min" and the other small things that are easy to bring back.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { createAsk } = await import('../public/ui.js');
const read = (f) => fs.readFileSync(new URL('../public/' + f, import.meta.url), 'utf8');
const app = read('app.js'), ds = read('ds.css'), style = read('style.css');

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const full = (h) => (h.length === 4 ? '#' + [...h.slice(1)].map((c) => c + c).join('') : h);

test('grey text is readable on every surface, light and dark', () => {
  const blocks = [...ds.matchAll(/\{[^{}]*--faint:[^{}]*\}/g)].map((m) => m[0]);
  assert.ok(blocks.length >= 2, 'light and dark colour sets');
  const themes = [...ds.matchAll(/--bg:(#[0-9a-f]+);--panel:(#[0-9a-f]+);[^\n]*--subtle:(#[0-9a-f]+);--hover:(#[0-9a-f]+);\s*\n\s*--ink:#[0-9a-f]+;--muted:(#[0-9a-f]+);--faint:(#[0-9a-f]+)/g)];
  assert.equal(themes.length, blocks.length);
  for (const [, bg, panel, subtle, hover, muted, faint] of themes) {
    for (const fg of [muted, faint]) for (const back of [bg, panel, subtle, hover]) {
      assert.ok(ratio(full(fg), full(back)) >= 4.5, `${fg} on ${back} is ${ratio(full(fg), full(back)).toFixed(2)}:1`);
    }
  }
});

test('quick search is laid over the page although it sits outside #modal-root', () => {
  assert.match(app, /back\.id = 'pal'/);
  assert.match(ds, /#modal-root \.back,#pal\.back\{position:fixed/);
  assert.match(ds, /#modal-root \.modal,#pal \.modal\{/);
});

test('a second click while an action is running does nothing', async () => {
  const src = app.slice(app.indexOf('const inFlight'), app.indexOf('function modal('));
  const said = [];
  const guard = new Function('toast', `${src}; return guard;`)((m) => said.push(m));
  const button = {}, click = { type: 'click', target: { closest: () => button } };
  let runs = 0, done;
  const run = guard(async () => { runs++; await new Promise((r) => { done = r; }); });
  const first = run(click);
  await run(click);
  assert.equal(runs, 1);
  done(); await first;
  const again = run(click); done(); await again;
  assert.equal(runs, 2, 'the button works again afterwards');
  await guard(async () => { throw new Error('no'); })(click);
  assert.deepEqual(said, ['no']);
});

test('an account without a stored speed shows the real one, not "null/min"', () => {
  assert.doesNotMatch(app + read('deliverability.js'), /\$\{(a|acc)\.per_minute\}/);
});

test('the number boxes of the step list are not styled as badges', () => {
  assert.doesNotMatch(style, /(^|\})\s*\.mini\{/m);
});

test('menus, tour and switcher use drawn icons, not emoji', () => {
  for (const f of ['app.js', 'tour.js', 'report.css', 'ui.js', 'clients.js', 'settings.js']) {
    assert.doesNotMatch(read(f), /[\u{1F300}-\u{1FAFF}⚠✉]/u, f);
  }
});

test('closing a "type a name" window with Escape answers the question, so its button works again', async () => {
  const el = () => ({ select() {} });
  let shown;
  const ask = createAsk({ modal: () => (shown = { el: {}, close() { this.onGone?.(); } }), esc: (x) => x, $: el });
  const answer = ask({ title: 'Rename', label: 'Name' });
  shown.onGone();
  assert.equal(await answer, null);
  assert.match(app, /handle\.onGone\?\.\(\)/);
});

test('code colours outrank the editor theme that loads after our sheet', () => {
  assert.doesNotMatch(style, /\.hc-wrap \.cm-/);
  assert.match(style, /\.hc-wrap \.CodeMirror \.cm-attribute/);
});

test('keyboard: menus, quick search, switcher, code editor and report panel', () => {
  const ui = read('ui.js'), reports = read('reports.js');
  assert.match(ui, /ArrowDown\|ArrowUp/);
  assert.match(app, /e\.key === 'Tab'\) e\.preventDefault\(\)/);
  assert.match(app, /\[role="button"\]:not\(button\):not\(a\)/);
  assert.match(read('htmleditor.js'), /name: 'leave', Tab: false/);
  assert.match(reports, /window\.__viewCleanup = \(\) => \{ el\.remove\(\)/);
});
