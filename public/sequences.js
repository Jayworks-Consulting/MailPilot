// Ready-made automations. The wording is a starting frame: every [bracketed note] must be replaced before the
// automation can be switched on, so nothing half-written or invented (quotes, offers, results) reaches anyone.
// Shape follows common email practice: one job per email, give before asking, a clear next step.
export function recipes({ mail, wait, tag, cond }) {
  const hi = 'Hi {{first_name|there}},\n\n';
  const m = (subject, preheader, body) => mail(subject, hi + body, 0, preheader);
  return [
    ['welcome', 'mail', 'Welcome series', '5 emails over 10 days: hello, first step, your story, proof, then an offer.', 'list', () => [
      m('Welcome, {{first_name|there}}', 'What you will get from us, and how often', 'Thanks for joining [your business name]. [Add what you promised at signup, with its link.]\n\nYou will hear from us [how often], mostly about [your topics].\n\n[Your name]'), wait(2),
      m('One thing to try first', 'It takes a few minutes', 'If you only do one thing this week, make it this: [add the first step and why it helps].\n\n[Add the link]\n\n[Your name]'), wait(2),
      m('Why we started', 'The short version', '[Write two or three sentences about the problem that made you start, in your own words.]\n\nDoes that sound familiar? Reply and tell me.\n\n[Your name]'), wait(3),
      m('How one customer did it', 'A real example', '[Add a real customer story or quote, with their permission. Delete this email if you have none yet.]\n\n[Add the link to see more]\n\n[Your name]'), wait(3),
      m('Ready when you are', 'What you get and how to start', '[Write your offer: what they get, the price and how to start.]\n\n[Add the link]\n\nQuestions? Just reply.\n\n[Your name]')]],
    ['lead', 'user', 'Nurture new leads', '6 emails over 2 weeks for people who took a free guide or enquired.', 'list', () => [
      m('Here is what you asked for', 'Your link is inside', '[Add the link to the guide or answer they asked for.]\n\nOver the next two weeks I will send a few short notes on [your topic].\n\n[Your name]'), wait(2),
      m('The part most people miss', 'A short addition to the guide', '[Add one useful tip that goes beyond what they downloaded.]\n\n[Your name]'), wait(3),
      m('Why this keeps happening', 'The cause behind the symptom', '[Describe the problem the way your customers describe it, and what causes it.]\n\n[Your name]'), wait(3),
      m('How we approach it', 'The steps we follow', '[Explain your method in three steps.]\n\n[Add a link to read more]\n\n[Your name]'), wait(3),
      m('“What if it does not work for me?”', 'The question we hear most', '[Answer the most common worry honestly, including who this is not for.]\n\n[Your name]'), wait(4),
      m('Shall we get started?', 'The offer, in plain words', '[Write the offer: what they get, the price and the one next step.]\n\n[Add the link]\n\n[Your name]')]],
    ['nurture', 'branch', 'Follow up on interest', 'Send an email, then give contacts who clicked something different from contacts who did not.', 'list', () => [
      m('Something you might like', 'Picked for you', '[Say what it is and why it is useful.]\n\n[Add the link]\n\n[Your name]'), wait(2),
      cond('clicked_previous', [tag('interested'), m('Here is the next step', 'Since you had a look', '[Add the next step for someone who is interested.]\n\n[Add the link]\n\n[Your name]')], [m('In case you missed it', 'A different angle', '[Give a new reason to look: a different benefit, not the same email again.]\n\n[Add the link]\n\n[Your name]')]),
      wait(3), m('What next?', 'One question', 'Would it help to talk it through? Just reply to this email.\n\n[Your name]')]],
    ['winback', 'refresh', 'Win back quiet subscribers', 'Check in, remind them what is new, then ask whether to stop. Tags the ones who never return.', 'tag', () => [
      m('Still want to hear from us?', 'Tell us what would be useful', 'It has been a while. What would you actually like to get from us? Reply with a line and we will listen.\n\n[Your name]'), wait(4),
      cond('opened_previous', [tag('engaged')], [
        m('What has changed since you last looked', 'Three things that are new', '[List what is new or improved since they last engaged.]\n\n[Add the link]\n\n[Your name]'), wait(7),
        cond('opened_previous', [tag('engaged')], [
          m('Should we stop emailing you?', 'Stay or go, your choice', 'We would rather not fill your inbox if this is no longer useful.\n\nTo stay, click here: [add a link to your website]\nTo leave, use the unsubscribe link below. No hard feelings.\n\n[Your name]'), wait(7), tag('cold')])])]],
    ['customer', 'check', 'Look after new customers', 'Thank them, help them get started, check in, then ask for a review.', 'tag:customer', () => [
      m('Thank you, {{first_name|there}}', 'What happens next', 'Thank you for choosing [your business name]. Here is what happens next: [add delivery, access or appointment details].\n\n[Your name]'), wait(3),
      m('Getting the most from it', 'A tip from us', '[Add one tip that helps them get a good result quickly.]\n\n[Your name]'), wait(7),
      m('How is it going?', 'Reply with anything', 'Is everything working as you hoped? If something is not right, reply and we will sort it out.\n\n[Your name]'), wait(10),
      m('Would you leave us a review?', 'It takes a minute', 'If you are happy, a short review helps other people choose.\n\n[Add your review link]\n\n[Your name]')]],
    ['birthday', 'calendar', 'Birthday wish', 'A short note on the day. Needs a “Birthday” detail on your contacts.', 'date', () => [m('Happy birthday, {{first_name|there}}', 'A note from us', 'Wishing you a very happy birthday from all of us.')]],
    ['thanks', 'link', 'Thank people who click', 'When someone clicks a link, thank them and tag them so you can follow up.', 'click', () => [tag('clicked'), m('Thanks for taking a look', 'Questions welcome', 'If anything was unclear, just reply to this email.\n\n[Your name]')]],
    ['blank', 'plus', 'Start from nothing', 'An empty flow. Add your own steps.', '', () => []],
  ];
}
