const wrap = (inner) => `<div style="background:#f3f4f6;padding:24px 12px;">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#222;line-height:1.6;">
${inner}
</div></div>`;

const btn = (label, color = '#2563eb') =>
  `<p style="text-align:center;margin:28px 0;"><a href="https://example.com" style="background:${color};color:#ffffff;text-decoration:none;padding:13px 28px;border-radius:6px;font-weight:bold;display:inline-block;">${label}</a></p>`;

export const STARTERS = [
  {
    name: 'Newsletter', mode: 'html', subject: 'This month at {{company|our team}}',
    html: wrap(`<div style="background:#2563eb;color:#fff;padding:28px;text-align:center;"><h1 style="margin:0;font-size:26px;">Monthly Newsletter</h1></div>
<div style="padding:28px;">
<p>Hi {{first_name|there}},</p>
<p>Here's what's new this month. Replace this text with your own updates.</p>
<h2 style="color:#2563eb;font-size:19px;">Story one</h2>
<p>A short summary of your first story goes here.</p>
<h2 style="color:#2563eb;font-size:19px;">Story two</h2>
<p>A short summary of your second story goes here.</p>
${btn('Read more')}
<p>Thanks for reading,<br>The Team</p>
</div>`),
  },
  {
    name: 'Announcement', mode: 'html', subject: 'Big news, {{first_name|friend}}!',
    html: wrap(`<div style="padding:36px 28px;text-align:center;">
<p style="font-size:13px;letter-spacing:.12em;color:#6b7280;margin:0;">ANNOUNCING</p>
<h1 style="font-size:30px;margin:8px 0 16px;">Something new is here</h1>
<p style="font-size:17px;">Explain the announcement in one or two sentences. Keep it short and clear.</p>
${btn('See what\'s new')}
</div>`),
  },
  {
    name: 'Welcome', mode: 'html', subject: 'Welcome aboard, {{first_name|friend}}',
    html: wrap(`<div style="padding:32px 28px;">
<h1 style="font-size:24px;margin-top:0;">Welcome, {{first_name|friend}} 👋</h1>
<p>We're so glad you're here. Here's what to expect from us:</p>
<ul><li>Helpful tips and updates</li><li>Occasional special offers</li><li>No spam — unsubscribe any time</li></ul>
${btn('Get started', '#16a34a')}
<p>Just reply to this email if you have any questions.</p>
</div>`),
  },
  {
    name: 'Promotion / Sale', mode: 'html', subject: '{{first_name|Hey}}, 20% off — this week only',
    html: wrap(`<div style="background:#111827;color:#fff;padding:36px 28px;text-align:center;">
<p style="margin:0;letter-spacing:.14em;font-size:13px;color:#fbbf24;">LIMITED OFFER</p>
<h1 style="font-size:44px;margin:8px 0;">20% OFF</h1>
<p style="margin:0;">Use code <b style="color:#fbbf24;">SAVE20</b> at checkout</p>
</div>
<div style="padding:28px;"><p>Hi {{first_name|there}}, for a few days only you can save on everything in our store.</p>${btn('Shop now', '#dc2626')}</div>`),
  },
  {
    name: 'Plain personal letter', mode: 'text', subject: 'Quick note, {{first_name|friend}}',
    text: `Hi {{first_name|there}},

I wanted to reach out personally with a quick update.

Write your message here. Plain-text emails look like they were typed by a person, which often means better replies and fewer spam-folder trips.

Best,
Your Name`,
  },
];

export const BLOCKS = {
  heading: '<h2 style="margin:24px 0 8px;font-size:20px;">Your heading</h2>\n',
  paragraph: '<p>Your paragraph text here.</p>\n',
  button: btn('Click me'),
  image: '<p style="text-align:center;"><img src="https://via.placeholder.com/560x240" alt="Describe the image" width="560" style="max-width:100%;height:auto;border-radius:6px;"></p>\n',
  divider: '<hr style="border:0;border-top:1px solid #e5e7eb;margin:24px 0;">\n',
  link: '<a href="https://example.com">link text</a>',
  bold: '<strong>bold text</strong>',
};
