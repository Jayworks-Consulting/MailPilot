// "When something happens in MailPilot": instant triggers (REST hooks). Zapier gives us a URL, we tell MailPilot to call it.
const { api, flatten } = require('./lib');

const make = (key, event, noun, description, label) => ({
  key, noun, display: { label, description },
  operation: {
    type: 'hook',
    performSubscribe: async (z, bundle) => { const r = await api(z, bundle, 'POST', '/hooks', { body: { url: bundle.targetUrl, event, name: 'Zapier ' + event } }); return { id: r.id }; },
    performUnsubscribe: async (z, bundle) => api(z, bundle, 'DELETE', '/hooks/' + bundle.subscribeData.id),
    perform: (z, bundle) => [flatten(bundle.cleanedRequest || {})],
    performList: async (z, bundle) => (await api(z, bundle, 'GET', '/samples/' + event)).map(flatten),
    sample: flatten({ id: 'sample', type: event, created_at: '2026-01-15T09:30:00.000Z', client: { name: 'Example client' }, data: { contact: { id: 1, email: 'jane@example.com', first_name: 'Jane', last_name: 'Doe', tags: ['customer'], status: 'subscribed' } } }),
  },
});

module.exports = [
  make('new_subscriber', 'subscribed', 'Subscriber', 'Triggers when someone joins through a signup form or the API, or is added by hand. For imports, use Joined a List.', 'New Subscriber'),
  make('unsubscribed', 'unsub', 'Unsubscribe', 'Triggers when someone unsubscribes.', 'Subscriber Unsubscribed'),
  make('tag_added', 'tag_added', 'Tag', 'Triggers when a person gets a tag.', 'Tag Added to Subscriber'),
  make('joined_list', 'list_join', 'List Join', 'Triggers when a person is added to a list.', 'Subscriber Joined a List'),
  make('email_bounced', 'bounce', 'Bounce', 'Triggers when an email bounces.', 'Email Bounced'),
  make('spam_complaint', 'complaint', 'Complaint', 'Triggers when someone marks an email as spam.', 'Spam Complaint'),
  make('link_clicked', 'click', 'Click', 'Triggers when someone clicks a link in a campaign.', 'Link Clicked'),
  make('email_opened', 'open', 'Open', 'Triggers when someone opens a campaign email.', 'Email Opened'),
  make('campaign_sent', 'campaign_sent', 'Campaign', 'Triggers when a campaign has been sent to everyone.', 'Campaign Sent'),
];
