// The sending pace and the indexes that keep large lists quick (found with scripts/loadtest.mjs). Run with:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MAILPILOT_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mailpilot-pace-'));
const db = await import('../lib/db.js');
const { paced } = await import('../lib/worker.js');
test.after(() => { db.closeAllDbs(); try { fs.rmSync(process.env.MAILPILOT_DATA, { recursive: true, force: true }); } catch { /* still in use */ } });

/** How many emails one account is allowed in `seconds`, with the worker waking every 700 ms. */
function allowed(acc, seconds, start) {
  let n = 0;
  for (let t = start; t < start + seconds * 1000; t += 700) { while (t >= (acc.next || 0)) { acc.next = paced(acc, t); n++; if (n > 100000) throw new Error('runaway'); } }
  return n;
}

test('a fast account reaches its own limit instead of one email per wake', () => {
  const n = allowed({ id: 1, per_minute: 3000 }, 60, 1_000_000);
  assert.ok(n >= 2950 && n <= 3060, `3,000 a minute gave ${n}`);
});
test('a slow account stays slow, and a quiet spell is not followed by a flood', () => {
  const a = { id: 2, per_minute: 30 };
  const n = allowed(a, 60, 2_000_000);
  assert.ok(n >= 29 && n <= 32, `30 a minute gave ${n}`);
  a.next = 0;
  assert.ok(allowed(a, 1, 9_000_000) <= 2, 'after hours of nothing only the next one or two go');
});
test('the send queue and campaign counts use their indexes', () => {
  const plan = (sql) => db.all('EXPLAIN QUERY PLAN ' + sql).map((r) => r.detail).join(' ');
  assert.match(plan("SELECT 1 x FROM messages WHERE campaign_id=1 AND status='queued'"), /idx_msg_camp_status/);
  assert.match(plan("SELECT * FROM messages INDEXED BY idx_msg_queue WHERE status='queued' ORDER BY id LIMIT 300"), /idx_msg_queue/);
  assert.match(plan('SELECT list_id FROM list_members WHERE contact_id=1'), /idx_lm_contact/);
});
