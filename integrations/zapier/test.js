// A quick structure check that needs no Zapier account: every trigger, action and search has what Zapier requires.
const assert = require('node:assert/strict');
const app = require('./index.js');
for (const [k, t] of Object.entries(app.triggers)) { assert.equal(t.key, k); assert.ok(t.operation.perform, k); if (t.operation.type === 'hook') { assert.ok(t.operation.performSubscribe && t.operation.performUnsubscribe && t.operation.performList, k + ' needs subscribe, unsubscribe and a sample list'); } }
for (const [k, c] of Object.entries(app.creates)) { assert.equal(c.key, k); assert.ok(c.operation.perform && c.operation.sample && c.display.label, k); }
for (const [k, s] of Object.entries(app.searches)) { assert.equal(s.key, k); assert.ok(s.operation.perform, k); }
assert.deepEqual(app.authentication.fields.map((f) => f.key), ['base_url', 'api_key']);
console.log('ok: ' + Object.keys(app.triggers).length + ' triggers, ' + Object.keys(app.creates).length + ' actions, ' + Object.keys(app.searches).length + ' search');
