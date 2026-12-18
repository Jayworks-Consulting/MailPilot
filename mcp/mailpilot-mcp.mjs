#!/usr/bin/env node
// MailPilot as a tool for AI assistants (Model Context Protocol, over standard input/output).
//
// It lets an assistant such as Claude look up people, add or tag a contact, check how campaigns did, count how many
// people a set of rules reaches, and send one transactional email, by talking to MailPilot's own public API
// (/api/v1) with ONE client's API key. So it can do nothing the key cannot: it only sees that client, it cannot read
// sending-account passwords or settings, and there is deliberately NO tool that sends a campaign to a list: a mass
// send stays a decision a person makes in MailPilot.
//
// Setup (Settings → Connect other tools → "Use with Claude and other AI assistants" shows the exact text):
//   command: node   args: ["<this file>"]   env: MAILPILOT_URL=http://localhost:3000  MAILPILOT_API_KEY=mp_1_...
// No packages to install: this file speaks the protocol itself.
import { pathToFileURL } from 'node:url';

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const str = (description) => ({ type: 'string', description });
const strs = (description) => ({ type: 'array', items: { type: 'string' }, description });
const RULES_HELP = 'Each rule is an object with a "type" and its settings, e.g. {"type":"opened_days","days":30}, {"type":"tag","value":"vip"}, {"type":"country","value":"Nigeria"}, {"type":"field","key":"plan","op":"equals","value":"pro"}, {"type":"received_min","n":3}. Add "not":true to any rule to invert it. {"type":"group","match":"any","rules":[...]} nests rules with their own ALL/ANY. Other types: opened_last_n, not_opened_last_n, not_opened_days, clicked_days, not_clicked_days, clicked_url, in_list (id), not_in_list (id), no_tag, added_days, added_before/added_after (value YYYY-MM-DD), email_domain, city, never_emailed, score_min, signup_source, soft_bounced (days). Field ops: equals, not_equals, contains, not_contains, starts_with, ends_with, is_empty, not_empty, one_of, gt, gte, lt, lte, before, after.';

export const TOOLS = [
  { name: 'mailpilot_ping', title: 'Check the connection', description: 'Checks the connection and says which client (business) this key belongs to.', schema: { type: 'object', properties: {} }, ro: true, call: (a, api) => api('GET', '/ping') },
  { name: 'mailpilot_list_lists', title: 'List the mailing lists', description: 'Lists the mailing lists and how many subscribers each has.', schema: { type: 'object', properties: {} }, ro: true, call: (a, api) => api('GET', '/lists') },
  { name: 'mailpilot_get_contact', title: 'Look up a contact', description: 'Looks up one person by email address: status, tags, custom fields and lists.', schema: { type: 'object', properties: { email: str('Email address') }, required: ['email'] }, ro: true, call: (a, api) => api('GET', '/contacts?email=' + encodeURIComponent(a.email || '')) },
  { name: 'mailpilot_add_contact', title: 'Add or update a contact', description: 'Adds a person, or updates them if they already exist. Never re-adds someone who unsubscribed, bounced or was erased. Adding to a list or tag can start an automation.',
    schema: { type: 'object', properties: { email: str('Email address'), first_name: str('First name'), last_name: str('Last name'), tags: strs('Tags to add'), lists: strs('List names or numbers to add them to'), create_lists: { type: 'boolean', description: 'Create a list if its name does not exist yet' }, fields: { type: 'object', description: 'Extra fields such as {"company":"Acme"}', additionalProperties: { type: 'string' } } }, required: ['email'] },
    call: (a, api) => api('POST', '/contacts', a) },
  { name: 'mailpilot_tag_contact', title: 'Add or remove tags', description: 'Adds or removes tags on a subscribed contact. Adding a tag can start an automation.', schema: { type: 'object', properties: { email: str('Email address'), add: strs('Tags to add'), remove: strs('Tags to remove') }, required: ['email'] }, call: (a, api) => api('POST', '/contacts/tags', a) },
  { name: 'mailpilot_unsubscribe_contact', title: 'Unsubscribe a contact', description: 'Unsubscribes a person and puts them on the do-not-email list. Only do this when the person asked, or the user told you to.', schema: { type: 'object', properties: { email: str('Email address') }, required: ['email'] }, destructive: true, call: (a, api) => api('POST', '/unsubscribe', a) },
  { name: 'mailpilot_list_campaigns', title: 'Recent campaigns and results', description: 'Lists recent campaigns, newest first, with sent, opened, clicked and bounced counts and rates.', schema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50, description: 'How many (default 10)' } } }, ro: true, call: (a, api) => api('GET', '/campaigns?limit=' + (Number(a.limit) || 10)) },
  { name: 'mailpilot_get_campaign', title: 'One campaign\'s results', description: 'Results for one campaign.', schema: { type: 'object', properties: { id: { type: 'integer', description: 'Campaign number' } }, required: ['id'] }, ro: true, call: (a, api) => api('GET', '/campaigns/' + encodeURIComponent(a.id)) },
  { name: 'mailpilot_list_segments', title: 'Saved segments', description: 'Lists saved segments (rule-based groups of people) with how many people each reaches right now.', schema: { type: 'object', properties: {} }, ro: true, call: (a, api) => api('GET', '/segments') },
  { name: 'mailpilot_count_audience', title: 'Count who a set of rules reaches', description: 'Counts the subscribed people matching a set of rules, with a few example addresses. Nothing is saved or sent. ' + RULES_HELP,
    schema: { type: 'object', properties: { match: { type: 'string', enum: ['all', 'any'], description: 'ALL rules must be true (default) or ANY one' }, rules: { type: 'array', items: { type: 'object' }, description: 'The rules' } }, required: ['rules'] }, ro: true, call: (a, api) => api('POST', '/segments/count', { match: a.match, rules: a.rules }) },
  { name: 'mailpilot_send_transactional_email', title: 'Send one email to one person', description: 'Sends ONE email to ONE person right now (a receipt, a confirmation, a reply). It has no unsubscribe footer. Use a saved template (by name) with data values, or give a subject and text/html. Never use it to email many people. Pass an idempotency_key to make a retry safe.',
    schema: { type: 'object', properties: { to: str('Recipient email address'), template: str('Name or number of a template'), subject: str('Subject (needed without a template)'), text: str('Plain-text body'), html: str('HTML body'), data: { type: 'object', description: 'Values for {{tags}} in the template, e.g. {"order_number":"1042"}', additionalProperties: { type: 'string' } }, reply_to: str('Reply-to address'), idempotency_key: str('Stops the same send happening twice') }, required: ['to'] },
    destructive: true, openWorld: true, call: (a, api) => api('POST', '/send', a) },
];

/** The protocol: one function that takes a decoded message and returns the reply (or null for notifications). */
export function createServer({ url, key, fetchImpl = fetch } = {}) {
  const base = String(url || '').replace(/\/+$/, '');
  const api = async (method, path, body) => {
    if (!base || !key) throw new Error('MailPilot is not set up: set MAILPILOT_URL and MAILPILOT_API_KEY for this tool.');
    let r;
    try { r = await fetchImpl(base + '/api/v1' + path, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) }); }
    catch (e) { throw new Error(`Could not reach MailPilot at ${base}. Is it running? (${e.cause?.code || e.message})`); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `MailPilot answered ${r.status}.`);
    return j;
  };
  const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
  const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

  return async function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(msg?.id ?? null, -32600, 'Invalid request');
    const { id, method, params = {} } = msg, isNote = id === undefined || id === null;
    if (method === 'initialize') return ok(id, { protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'mailpilot', title: 'MailPilot', version: '1.0.0' }, instructions: 'MailPilot manages one client\'s email marketing. You can look up and update contacts, read campaign results, count audiences and send single transactional emails. You cannot send a campaign to a list; ask the user to do that in MailPilot.' });
    if (isNote) return null;                                                 // notifications/initialized, cancelled… need no answer
    if (method === 'ping') return ok(id, {});
    if (method === 'tools/list') return ok(id, { tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.schema, annotations: { title: t.title, readOnlyHint: !!t.ro, destructiveHint: !!t.destructive, idempotentHint: !!t.ro, openWorldHint: !!t.openWorld } })) });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) return fail(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const out = await tool.call(params.arguments && typeof params.arguments === 'object' ? params.arguments : {}, api);
        return ok(id, { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out && typeof out === 'object' && !Array.isArray(out) ? out : undefined });
      } catch (e) { return ok(id, { content: [{ type: 'text', text: e.message }], isError: true }); }          // a tool problem is reported to the assistant, not as a protocol error
    }
    return fail(id, -32601, `Method not found: ${method}`);
  };
}

// ---- run over stdin/stdout when started directly
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const handle = createServer({ url: process.env.MAILPILOT_URL || 'http://localhost:3000', key: process.env.MAILPILOT_API_KEY || '' });
  let buf = '';
  const reply = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  const run = async (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return reply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    for (const m of Array.isArray(msg) ? msg : [msg]) { const r = await handle(m); if (r) reply(r); }
  };
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) run(line); } });
  process.stdin.on('end', () => setTimeout(() => process.exit(0), 200));
  process.stderr.write('MailPilot MCP server ready\n');   // stdout carries only protocol messages
}
