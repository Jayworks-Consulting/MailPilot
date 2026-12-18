const { api, contactRow } = require('./lib');
module.exports = [{
  key: 'find_contact', noun: 'Contact', display: { label: 'Find Contact', description: 'Finds a person by email address.' },
  operation: {
    inputFields: [{ key: 'email', label: 'Email', required: true }],
    perform: async (z, bundle) => (await api(z, bundle, 'GET', '/contacts/find', { params: { email: bundle.inputData.email } })).contacts.map(contactRow),
    sample: { id: 1, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe', status: 'subscribed', tags: 'customer', lists: 'Newsletter' },
  },
}];
