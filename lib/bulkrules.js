// The rules Gmail and Yahoo apply to anyone who sends in bulk, checked against what MailPilot knows about your setup.
// A rule is "unknown" when MailPilot has not looked yet (for example the domain has never been checked).
import { all, get, getSetting, now } from './db.js';
import { savedDomains, sendingDomains } from './delivhealth.js';

const st = (domain, id) => (savedDomains()[domain]?.items || []).find((i) => i.id === id)?.status || null;
const lvl = (s) => (s === 'ok' ? 'ok' : s === 'warn' ? 'warn' : s === 'fail' ? 'fail' : 'unknown');

export function bulkSenderRules() {
  const doms = sendingDomains(), rules = [], t30 = now() - 30 * 86400000;
  const per = (id, title, why, fix) => {
    if (!doms.length) return rules.push({ id, title, why, status: 'unknown', detail: 'Connect a sending account first.', fix });
    const bad = [], unk = [];
    for (const d of doms) { const s = st(d, id); if (!s) unk.push(d); else if (s !== 'ok') bad.push(`${d} (${s === 'warn' ? 'needs attention' : 'missing'})`); }
    rules.push({ id, title, why, status: bad.length ? (bad.some((b) => /missing/.test(b)) ? 'fail' : 'warn') : unk.length ? 'unknown' : 'ok', detail: bad.length ? 'Problem with ' + bad.join(', ') + '.' : unk.length ? `Not checked yet for ${unk.join(', ')}. Run the check in the Authentication tab.` : 'In place for every sending domain.', fix });
  };
  per('spf', 'SPF is set up', 'Gmail and Yahoo require every bulk sender to authenticate with SPF.', 'Add the SPF record shown in the Authentication tab.');
  per('dkim', 'DKIM signs your email', 'Bulk senders must sign messages with DKIM so providers know the email really comes from you.', 'Turn on DKIM at your email provider and add its record.');
  per('dmarc', 'A DMARC policy exists', 'Senders of more than 5,000 emails a day to Gmail or Yahoo must publish a DMARC policy. Starting with p=none is enough.', 'Add a DMARC record, for example v=DMARC1; p=none; rua=mailto:you@yourdomain.com');
  rules.push({ id: 'oneclick', title: 'One-click unsubscribe', why: 'Marketing email must carry a one-click unsubscribe header and an easy link in the message.', status: 'ok', detail: 'MailPilot adds both to every campaign, so you do not need to do anything.', fix: '' });
  const sent = get("SELECT COUNT(*) n FROM messages WHERE status='sent' AND sent_at>?", t30).n, comp = get("SELECT COUNT(DISTINCT message_id) n FROM events WHERE type='complaint' AND created_at>?", t30).n;
  const rate = sent ? comp / sent : 0;
  rules.push({ id: 'spamrate', title: 'Spam complaints under 0.3% (aim for 0.1%)', why: 'Gmail and Yahoo start blocking senders whose complaint rate reaches 0.3%.', status: sent < 100 ? 'unknown' : rate >= 0.003 ? 'fail' : rate >= 0.001 ? 'warn' : 'ok', detail: sent < 100 ? 'Not enough sending in the last 30 days to measure.' : `${(rate * 100).toFixed(2)}% in the last 30 days (${comp} of ${sent}).`, fix: 'Email only people who asked, make unsubscribing easy and stop emailing people who never open.' });
  rules.push({ id: 'address', title: 'A real postal address in the footer', why: 'Anti-spam laws like CAN-SPAM require it, and filters notice when it is missing.', status: getSetting('company_address') ? 'ok' : 'warn', detail: getSetting('company_address') ? 'Set.' : 'Not set.', fix: 'Add it in Settings.' });
  rules.push({ id: 'from', title: 'You send from your own domain', why: 'Gmail and Yahoo reject bulk email that says it comes from gmail.com or yahoo.com but is sent by another service.', status: all("SELECT from_email FROM accounts WHERE type<>'sink'").some((a) => /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|aol)\./i.test(a.from_email || '')) ? 'fail' : doms.length ? 'ok' : 'unknown', detail: all("SELECT from_email FROM accounts WHERE type<>'sink'").some((a) => /@(gmail|googlemail|yahoo|ymail|outlook|hotmail|aol)\./i.test(a.from_email || '')) ? 'A sending account uses a free mailbox address as its From address.' : 'Every From address uses a domain you control.', fix: 'Use an address on your own domain, like hello@yourcompany.com.' });
  const score = rules.filter((r) => r.status !== 'unknown');
  return { rules, passed: rules.filter((r) => r.status === 'ok').length, total: rules.length, verdict: rules.some((r) => r.status === 'fail') ? 'fail' : rules.some((r) => r.status === 'warn') ? 'warn' : score.length === rules.length ? 'ok' : 'unknown' };
}
