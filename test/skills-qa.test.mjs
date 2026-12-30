// Copy checks, ready-made sequences and pop-up triggers.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unfilled, stockPhrases, textTips, abVerdict, abDetectable } from '../public/copychecks.js';
import { recipes } from '../public/sequences.js';
import { analyze } from '../lib/render.js';

test('a note left to fill in is found, ordinary brackets and links are not', () => {
  assert.equal(unfilled('Hello', 'Buy [your offer] today'), '[your offer]');
  assert.equal(unfilled('[Add the link]'), '[Add the link]');
  for (const ok of ['[PDF] guide', '[Add to calendar](https://a.b)', 'Hi {{first_name|there}}', '']) assert.equal(unfilled(ok), '', ok);
});

test('the send review stops unfinished wording, including the preview text', () => {
  const errors = (o) => analyze({ mode: 'text', subject: 'Hi', text: 'Body', ...o }).filter((w) => w.level === 'error');
  assert.equal(errors({}).length, 0);
  assert.equal(errors({ text: '[Write your offer]' }).length, 1);
  assert.equal(errors({ preheader: '[Add a line]' }).length, 1);
  assert.match(analyze({ mode: 'text', subject: 'Hi', text: 'I hope this email finds you well. https://example.com' }).map((w) => w.msg).join(' '), /Stock phrases.*example\.com/);
  assert.deepEqual(stockPhrases('Your order has shipped.'), []);
});

test('every ready-made sequence is well formed, and none can go out without the writer adding their own facts where needed', () => {
  let n = 0;
  const list = recipes({ mail: (subject, text, delay_days, preheader) => ({ type: 'email', subject, text, preheader }), wait: (d) => ({ type: 'wait', d }), tag: (t) => ({ type: 'tag', t }), cond: (kind, yes, no) => ({ type: 'condition', yes, no }) });
  const walk = (steps, out) => { for (const s of steps) { if (s.type === 'email') out.push(s); if (s.type === 'condition') { walk(s.yes, out); walk(s.no, out); } } return out; };
  for (const [k, , name, about, , build] of list) {
    const mails = walk(build(), []); n += mails.length;
    assert.ok(name && about, k);
    for (const e of mails) {
      assert.ok(e.subject.length <= 60 && e.preheader, `${k}: ${e.subject}`);
      assert.doesNotMatch(e.subject, /\[|^re:|^fwd:/i);
      assert.doesNotMatch(e.text, /example\.com|…/);
    }
    if (['welcome', 'lead', 'customer'].includes(k)) assert.ok(mails.every((e) => k === 'customer' || unfilled(e.text)), `${k} needs facts from the writer`);
  }
  assert.ok(n >= 20);
});

test('text advice and A/B honesty', () => {
  assert.equal(textTips('Ada Bakes: 2 loaves for 1 today. Reply YES', ['Ada Bakes']).length, 0);
  assert.equal(textTips('Fresh bread today', ['Ada Bakes']).length, 2);
  assert.equal(abVerdict(4, 10, 7, 10).clear, false);
  assert.equal(abVerdict(200, 1000, 300, 1000).clear, true);
  assert.ok(abDetectable(20) > abDetectable(2000));
});

test('the pop-up script offers the triggers the editor writes', () => {
  const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const script = /const EMBED_JS = `([\s\S]*?)`;\r?\n/.exec(server)[1].replace(/\\\\/g, '\\');
  new Function(script);                                                        // parses
  for (const t of ["trig==='click'", "trig==='scroll'", "trig==='exit'", 'No thanks']) assert.ok(script.includes(t), t);
});
