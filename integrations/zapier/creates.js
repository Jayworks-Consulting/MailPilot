// "Do something in MailPilot".
const { api, list, contactRow } = require('./lib');

const listChoice = { key: 'lists', label: 'Lists', helpText: 'Names or numbers of the lists. A list that does not exist is ignored unless you tick "Create lists".', list: true, dynamic: 'lists.id.name' };

module.exports = [
  {
    key: 'add_or_update_contact', noun: 'Contact', display: { label: 'Add or Update Contact', description: 'Adds a person, or updates them if their email is already there. Unsubscribed people are never re-added.' },
    operation: {
      inputFields: [
        { key: 'email', label: 'Email', required: true }, { key: 'first_name', label: 'First name' }, { key: 'last_name', label: 'Last name' },
        listChoice, { key: 'tags', label: 'Tags', list: true, helpText: 'Added to the person.' },
        { key: 'create_lists', label: 'Create lists that do not exist yet', type: 'boolean' },
        { key: 'phone', label: 'Phone (with country code)' }, { key: 'sms_consent', label: 'They agreed to receive text messages', type: 'boolean', helpText: 'Only tick this if the person really said yes.' },
        { key: 'fields', label: 'Other details', dict: true, helpText: 'For example plan = pro. Available as {{plan}} in emails.' },
      ],
      perform: async (z, bundle) => { const d = bundle.inputData, r = await api(z, bundle, 'POST', '/contacts', { body: { email: d.email, first_name: d.first_name, last_name: d.last_name, lists: list(d.lists), tags: list(d.tags), create_lists: !!d.create_lists, phone: d.phone, sms_consent: d.sms_consent === true || undefined, fields: d.fields } }); return { ...contactRow(r.contact), created: r.created }; },
      sample: { id: 1, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe', status: 'subscribed', tags: 'customer', lists: 'Newsletter', created: true },
    },
  },
  {
    key: 'change_tags', noun: 'Tag', display: { label: 'Add or Remove Tags', description: 'Adds tags to a person, removes tags, or both.' },
    operation: {
      inputFields: [{ key: 'email', label: 'Email', required: true }, { key: 'add', label: 'Tags to add', list: true }, { key: 'remove', label: 'Tags to remove', list: true }],
      perform: async (z, bundle) => { const d = bundle.inputData, r = await api(z, bundle, 'POST', '/contacts/tags', { body: { email: d.email, add: list(d.add), remove: list(d.remove) } }); return contactRow(r.contact); },
      sample: { id: 1, email: 'jane@example.com', tags: 'customer, vip' },
    },
  },
  {
    key: 'change_lists', noun: 'List', display: { label: 'Add or Remove from Lists', description: 'Puts a person on lists, takes them off lists, or both.' },
    operation: {
      inputFields: [{ key: 'email', label: 'Email', required: true }, { key: 'add', label: 'Lists to add to', list: true, dynamic: 'lists.id.name' }, { key: 'remove', label: 'Lists to remove from', list: true, dynamic: 'lists.id.name' }],
      perform: async (z, bundle) => { const d = bundle.inputData, r = await api(z, bundle, 'POST', '/contacts/lists', { body: { email: d.email, add: list(d.add), remove: list(d.remove) } }); return contactRow(r.contact); },
      sample: { id: 1, email: 'jane@example.com', lists: 'Newsletter' },
    },
  },
  {
    key: 'unsubscribe', noun: 'Contact', display: { label: 'Unsubscribe Contact', description: 'Unsubscribes a person from all emails.' },
    operation: { inputFields: [{ key: 'email', label: 'Email', required: true }], perform: async (z, bundle) => api(z, bundle, 'POST', '/unsubscribe', { body: { email: bundle.inputData.email } }), sample: { ok: true, email: 'jane@example.com' } },
  },
  {
    key: 'send_email', noun: 'Email', display: { label: 'Send a One-off Email', description: 'Sends a single email (a receipt, a welcome, a password link) through one of your sending accounts.' },
    operation: {
      inputFields: [{ key: 'to', label: 'To', required: true }, { key: 'subject', label: 'Subject', required: true }, { key: 'html', label: 'Email body (HTML)', required: true }, { key: 'text', label: 'Plain text version' }, { key: 'first_name', label: 'First name (for {{first_name}})' }],
      perform: async (z, bundle) => { const d = bundle.inputData; return api(z, bundle, 'POST', '/send', { body: { to: d.to, subject: d.subject, html: d.html, text: d.text, data: d.first_name ? { first_name: d.first_name } : undefined } }); },
      sample: { ok: true, to: 'jane@example.com' },
    },
  },
  {
    key: 'send_text', noun: 'Text', display: { label: 'Send a Text Message', description: 'Sends one SMS or WhatsApp message to a person who agreed to texts.' },
    operation: {
      inputFields: [{ key: 'to', label: 'Phone number (with country code)', required: true }, { key: 'body', label: 'Message', required: true }, { key: 'channel', label: 'Channel', choices: { sms: 'SMS', whatsapp: 'WhatsApp' }, default: 'sms' }],
      perform: async (z, bundle) => api(z, bundle, 'POST', '/texts', { body: { to: bundle.inputData.to, body: bundle.inputData.body, channel: bundle.inputData.channel || 'sms' } }),
      sample: { ok: true },
    },
  },
  {
    key: 'report_bounce', noun: 'Bounce', display: { label: 'Report a Bounce or Complaint', description: 'Tells MailPilot that an address bounced, complained or unsubscribed somewhere else, so it stops emailing them.', hidden: false },
    operation: {
      inputFields: [{ key: 'email', label: 'Email', required: true }, { key: 'event', label: 'What happened', required: true, choices: { hard_bounce: 'Hard bounce (address does not exist)', soft_bounce: 'Soft bounce (temporary problem)', complaint: 'Marked as spam', unsubscribe: 'Unsubscribed' } }],
      perform: async (z, bundle) => api(z, bundle, 'POST', '/bounces', { body: { email: bundle.inputData.email, event: bundle.inputData.event } }),
      sample: { ok: true },
    },
  },
];
