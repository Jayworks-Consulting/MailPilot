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
  {
    name: 'Welcome series: day 2 tips', mode: 'html', subject: '3 quick tips to get started, {{first_name|friend}}',
    html: wrap(`<div style="padding:30px 28px;">
<h1 style="font-size:24px;margin:0 0 12px;">Get the most out of {{company|us}}</h1>
<p>Hi {{first_name|there}}, here are three things our best customers do first:</p>
<p><b>1. Tip one.</b> A sentence on why it helps.</p>
<p><b>2. Tip two.</b> A sentence on why it helps.</p>
<p><b>3. Tip three.</b> A sentence on why it helps.</p>
${btn('Start now')}
<p>Reply to this email if you have any questions. We read every message.</p>
</div>`),
  },
  {
    name: 'Event invitation', mode: 'html', subject: 'You are invited: {{first_name|friend}}, save the date',
    html: wrap(`<div style="background:#111827;color:#fff;padding:34px 28px;text-align:center;"><p style="margin:0;letter-spacing:.12em;font-size:13px;color:#9ca3af;">YOU ARE INVITED</p><h1 style="margin:10px 0 6px;font-size:28px;">Event name</h1><p style="margin:0;font-size:17px;">Saturday 14 December · 10:00 am · Venue, City</p></div>
<div style="padding:28px;"><p>Hi {{first_name|there}},</p><p>Join us for an afternoon of talks, food and good company. Explain what guests can expect in two or three sentences.</p>
${btn('Reserve my seat', '#111827')}<p style="font-size:14px;color:#6b7280;">Free entry. Places are limited.</p></div>`),
  },
  {
    name: 'Webinar reminder', mode: 'html', subject: 'Starting soon: your webinar today at 3 pm',
    html: wrap(`<div style="padding:30px 28px;"><h1 style="font-size:24px;margin:0 0 10px;">We go live in a few hours</h1><p>Hi {{first_name|there}}, a quick reminder that <b>Webinar title</b> starts today at <b>3:00 pm</b>.</p>
<p>Here is what we will cover:</p><ul><li>Topic one</li><li>Topic two</li><li>Live questions and answers</li></ul>${btn('Join the webinar')}<p style="font-size:14px;color:#6b7280;">Can't make it? Register anyway and we will send the recording.</p></div>`),
  },
  {
    name: 'Product launch', mode: 'html', subject: 'Now available: {{first_name|friend}}, meet our newest product',
    html: wrap(`<div style="background:#7c3aed;color:#fff;padding:36px 28px;text-align:center;"><p style="margin:0;font-size:13px;letter-spacing:.12em;">JUST LAUNCHED</p><h1 style="font-size:30px;margin:8px 0 0;">Product name</h1></div>
<div style="padding:28px;"><p>Hi {{first_name|there}},</p><p>Say what the product does and who it is for in one sentence. Then give three short reasons to care.</p>
<ul><li><b>Benefit one</b> with a short explanation</li><li><b>Benefit two</b> with a short explanation</li><li><b>Benefit three</b> with a short explanation</li></ul>${btn('See it in action', '#7c3aed')}</div>`),
  },
  {
    name: 'Still thinking? follow-up', mode: 'html', subject: 'Still thinking it over, {{first_name|friend}}?',
    html: wrap(`<div style="padding:30px 28px;"><p>Hi {{first_name|there}},</p><p>You looked at <b>product or service name</b> recently and we wanted to check in. Do you have any questions we can answer?</p>
<p>Many people ask us about price, timing and what happens next. Add a one-line answer to each here.</p>${btn('Talk to us')}<p>Or simply reply to this email. A real person will answer.</p></div>`),
  },
  {
    name: 'Feedback / review request', mode: 'html', subject: 'How did we do, {{first_name|friend}}?',
    html: wrap(`<div style="padding:30px 28px;text-align:center;"><h1 style="font-size:24px;margin:0 0 10px;">Thank you for choosing us</h1><p>Hi {{first_name|there}}, your opinion helps us improve and helps others decide. It takes under a minute.</p>${btn('Leave a review', '#16a34a')}<p style="font-size:14px;color:#6b7280;">If something was not right, just reply and we will put it right.</p></div>`),
  },
  {
    name: 'Customer story', mode: 'html', subject: 'How {{company|a customer}} got results with us',
    html: wrap(`<div style="padding:30px 28px;"><p style="font-size:13px;letter-spacing:.1em;color:#6b7280;margin:0;">CUSTOMER STORY</p><h1 style="font-size:25px;margin:6px 0 14px;">Customer name saw big results</h1>
<p style="border-left:4px solid #2563eb;padding-left:14px;font-size:17px;font-style:italic;">“A short quote from your customer about the difference you made.”</p>
<p><b>The challenge:</b> one sentence.<br><b>What we did:</b> one sentence.<br><b>The result:</b> a number or outcome.</p>${btn('Read the full story')}</div>`),
  },
  {
    name: 'Birthday wish', mode: 'html', subject: 'Happy birthday, {{first_name|friend}}! A gift inside',
    html: wrap(`<div style="background:#db2777;color:#fff;padding:36px 28px;text-align:center;"><h1 style="margin:0;font-size:30px;">Happy birthday, {{first_name|friend}}!</h1></div>
<div style="padding:28px;text-align:center;"><p style="font-size:17px;">Everyone here wishes you a wonderful day. To celebrate, here is a little something from us:</p>
<p style="font-size:26px;font-weight:bold;letter-spacing:.08em;border:2px dashed #db2777;display:inline-block;padding:10px 22px;">BIRTHDAY15</p><p>15% off, valid for 7 days.</p>${btn('Treat yourself', '#db2777')}</div>`),
  },
  {
    name: 'We miss you (re-engagement)', mode: 'html', subject: 'We miss you, {{first_name|friend}}',
    html: wrap(`<div style="padding:32px 28px;text-align:center;"><h1 style="font-size:26px;margin:0 0 12px;">It has been a while</h1><p>Hi {{first_name|there}}, we have not heard from you in some time. Here is what is new since you left:</p>
<p>• One new thing<br>• Another new thing<br>• A third new thing</p>${btn('Come back and have a look')}<p style="font-size:14px;color:#6b7280;">Not interested any more? No hard feelings. You can unsubscribe at the bottom of this email.</p></div>`),
  },
  {
    name: 'Booking / order confirmation', mode: 'html', subject: 'Confirmed: your booking on 14 December',
    html: wrap(`<div style="padding:30px 28px;"><h1 style="font-size:24px;margin:0 0 10px;">Your booking is confirmed</h1><p>Hi {{first_name|there}}, thank you. Here are your details:</p>
<table style="width:100%;border-collapse:collapse;font-size:15px;"><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#6b7280;">What</td><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">Service or product</td></tr><tr><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;color:#6b7280;">When</td><td style="padding:8px 0;border-bottom:1px solid #e5e7eb;">Saturday 14 December, 10:00 am</td></tr><tr><td style="padding:8px 0;color:#6b7280;">Where</td><td style="padding:8px 0;">Address</td></tr></table>
<p>Need to change something? Just reply to this email.</p></div>`),
  },
  {
    name: 'Season\'s greetings', mode: 'html', subject: 'Warm wishes from all of us, {{first_name|friend}}',
    html: wrap(`<div style="background:#065f46;color:#fff;padding:38px 28px;text-align:center;"><h1 style="margin:0;font-size:30px;">Season\'s greetings</h1></div><div style="padding:28px;text-align:center;"><p style="font-size:17px;">Thank you for being part of our year, {{first_name|friend}}. We wish you and your loved ones peace, health and joy.</p><p>Our offices close on 24 December and reopen on 2 January.</p><p>With gratitude,<br>The Team</p></div>`),
  },
  {
    name: 'Plain text follow-up', mode: 'text', subject: 'Following up, {{first_name|there}}',
    text: `Hi {{first_name|there}},

I wanted to follow up on my last message in case it got buried.

In short: [one sentence about what you offer and why it matters to them].

Would you be open to a quick chat this week? Just reply with a time that suits you.

Thanks,
Your name
`,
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
