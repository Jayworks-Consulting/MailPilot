// MailPilot for Zapier. Publish it to your own Zapier account with the Zapier CLI (see README.md).
const { api, clean } = require('./lib');
const triggers = require('./triggers'), creates = require('./creates'), searches = require('./searches');
const byKey = (arr) => Object.fromEntries(arr.map((t) => [t.key, t]));

const authentication = {
  type: 'custom',
  fields: [
    { key: 'base_url', label: 'MailPilot address', required: true, helpText: 'The public web address of your MailPilot, for example https://mail.yourcompany.com (no slash at the end).' },
    { key: 'api_key', label: 'API key', required: true, type: 'password', helpText: 'In MailPilot, open Settings, then Connect other tools, and create a key. It starts with mp_.' },
  ],
  test: async (z, bundle) => api(z, bundle, 'GET', '/ping'),
  connectionLabel: (z, bundle) => (bundle.inputData && bundle.inputData.client) || bundle.authData.base_url,
};

const lists = {
  key: 'lists', noun: 'List', display: { label: 'Lists', description: 'Your lists', hidden: true },
  operation: { perform: async (z, bundle) => (await api(z, bundle, 'GET', '/lists')).lists.map((l) => ({ id: l.id, name: l.name })), sample: { id: 1, name: 'Newsletter' } },
};

module.exports = {
  version: require('./package.json').version,
  platformVersion: '16.0.0',
  authentication,
  beforeRequest: [(request) => { request.headers = { 'User-Agent': 'MailPilot-Zapier/1', ...request.headers }; return request; }],
  triggers: { ...byKey(triggers), lists },
  creates: byKey(creates),
  searches: byKey(searches),
  clean,
};
