// The client portal: one private, read-only page per client. No contact details are ever shown.
import { all, get, getSetting, listWorkspaces, currentWs } from './db.js';
import { buildReport, rangeFromQuery } from './report.js';
import { approvalState, latestRound } from './approvals.js';

const distinct = (sql, ...p) => get(sql, ...p).n;

export function portalData(baseUrl) {
  const base = baseUrl.replace(/\/$/, '');
  const client = (listWorkspaces().find((w) => w.id === currentWs()) || {}).name || 'Your campaigns';
  const camps = all('SELECT * FROM campaigns ORDER BY id DESC LIMIT 200');

  const awaiting = camps.filter((c) => c.require_approval && c.approval_token && approvalState(c) === 'pending')
    .map((c) => ({ name: c.name, subject: c.subject, link: `${base}/a/${c.approval_token}`, since: latestRound(c.id)?.requested_at || null }));

  const upcoming = camps.filter((c) => c.status === 'scheduled' && c.scheduled_at).sort((a, b) => a.scheduled_at - b.scheduled_at)
    .map((c) => ({ name: c.name, subject: c.subject, when: c.scheduled_at, approved: !c.require_approval || approvalState(c) === 'approved' }));

  const recent = camps.filter((c) => c.status === 'sent').sort((a, b) => (b.sent_at || 0) - (a.sent_at || 0)).slice(0, 6).map((c) => {
    const delivered = distinct("SELECT COUNT(*) n FROM messages WHERE campaign_id=? AND status='sent'", c.id);
    const ev = (t) => distinct('SELECT COUNT(DISTINCT message_id) n FROM events WHERE campaign_id=? AND type=?', c.id, t);
    return { name: c.name, subject: c.subject, sent_at: c.sent_at, delivered, open_rate: delivered ? ev('open') / delivered : 0, click_rate: delivered ? ev('click') / delivered : 0 };
  });

  const r = rangeFromQuery({ range: '30' }), rep = buildReport(r.from, r.to);
  const rt = getSetting('report_token');
  return {
    client, agency: getSetting('agency_name'), logo: getSetting('agency_logo'), note: getSetting('report_note'),
    awaiting, upcoming, recent,
    results: { sent: rep.current.sent, delivered: rep.current.delivered, open_rate: rep.current.openRate, click_rate: rep.current.clickRate, unsubs: rep.current.unsubs, label: 'Last 30 days' },
    report_link: rt ? `${base}/r/${rt}` : '',
  };
}

// plain browser JS inside a template string: no backticks, no ${} in the script
export const portalPage = (tok) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Your campaigns</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f4f7;color:#1c2230;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:18px 12px 60px}
#app{max-width:860px;margin:0 auto}.card{background:#fff;border:1px solid #e4e7ec;border-radius:14px;padding:20px 22px;margin-bottom:16px}
h1{font-size:26px;margin:2px 0 4px}h2{font-size:17px;margin:0 0 12px}.eyebrow{text-transform:uppercase;letter-spacing:.09em;font-size:12px;font-weight:700;color:#2563eb}
.muted{color:#667085}.logo{max-height:44px;max-width:200px;display:block;margin-bottom:12px}.head{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:flex-start}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.kpi{border:1px solid #e4e7ec;border-radius:10px;padding:12px}.kpi b{display:block;font-size:24px}.kpi span{color:#667085;font-size:13px}
.item{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid #eef0f4;flex-wrap:wrap}.item:last-child{border:0}
a.btn{background:#2563eb;color:#fff;text-decoration:none;padding:9px 18px;border-radius:9px;font-weight:600;white-space:nowrap}a.ghost{background:#fff;color:#2563eb;border:1px solid #bfd3fb}
.attn{border-color:#fcd34d;background:#fffbeb}.pill{display:inline-block;padding:2px 10px;border-radius:99px;font-size:12px;font-weight:600;background:#ecfdf3;color:#15803d}.pill.w{background:#fffbeb;color:#92400e}
table{width:100%;border-collapse:collapse;font-size:14px}th{text-align:left;color:#667085;font-size:12px;padding:6px 4px;border-bottom:2px solid #e4e7ec}td{padding:8px 4px;border-bottom:1px solid #eef0f4}td.n,th.n{text-align:right}
.foot{color:#667085;font-size:12.5px;text-align:center;margin-top:20px}@media (max-width:600px){.kpis{grid-template-columns:1fr 1fr}.card{padding:16px}h1{font-size:22px}}
</style>
<body><div id="app">Loading…</div>
<script>
(function () {
  var base = '/p/' + ${JSON.stringify(tok)}, app = document.getElementById('app');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(ms) { return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }
  function day(ms) { return new Date(ms).toLocaleDateString([], { dateStyle: 'medium' }); }
  function pct(x) { return (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\\.0$/, '') + '%'; }
  function num(n) { return Number(n || 0).toLocaleString('en'); }
  fetch(base + '/data').then(function (r) { if (!r.ok) throw new Error('This link is no longer active.'); return r.json(); }).then(function (d) {
    document.title = d.client + ' - campaigns';
    var h = '<div class="card head"><div>' + (d.logo ? '<img class="logo" alt="" referrerpolicy="no-referrer" src="' + esc(d.logo) + '">' : '') + '<div class="eyebrow">Your email campaigns</div><h1>' + esc(d.client) + '</h1></div>' + (d.agency ? '<div class="muted" style="text-align:right">Prepared by<br><b style="color:#1c2230">' + esc(d.agency) + '</b></div>' : '') + '</div>';
    if (d.awaiting.length) h += '<div class="card attn"><h2>👋 Waiting for your review</h2>' + d.awaiting.map(function (a) { return '<div class="item"><div><b>' + esc(a.name) + '</b><div class="muted">' + esc(a.subject) + (a.since ? ' · sent for review ' + day(a.since) : '') + '</div></div><a class="btn" href="' + esc(a.link) + '">Review and approve</a></div>'; }).join('') + '</div>';
    h += '<div class="card"><h2>Results, ' + esc(d.results.label.toLowerCase()) + '</h2>' + (d.results.sent ? '<div class="kpis"><div class="kpi"><b>' + num(d.results.sent) + '</b><span>Emails sent</span></div><div class="kpi"><b>' + pct(d.results.open_rate) + '</b><span>Opened</span></div><div class="kpi"><b>' + pct(d.results.click_rate) + '</b><span>Clicked a link</span></div><div class="kpi"><b>' + num(d.results.unsubs) + '</b><span>Unsubscribed</span></div></div>' : '<p class="muted">No emails were sent in this period.</p>') + (d.report_link ? '<p style="margin:14px 0 0"><a class="btn ghost" href="' + esc(d.report_link) + '">Open the full report</a></p>' : '') + '</div>';
    h += '<div class="card"><h2>Coming up</h2>' + (d.upcoming.length ? d.upcoming.map(function (u) { return '<div class="item"><div><b>' + esc(u.name) + '</b><div class="muted">' + esc(u.subject) + '</div></div><div style="text-align:right">' + fmt(u.when) + '<br><span class="pill' + (u.approved ? '' : ' w') + '">' + (u.approved ? 'approved' : 'not approved yet') + '</span></div></div>'; }).join('') : '<p class="muted">Nothing is scheduled right now.</p>') + '</div>';
    h += '<div class="card"><h2>Recently sent</h2>' + (d.recent.length ? '<table><tr><th>Campaign</th><th>Sent</th><th class="n">Delivered</th><th class="n">Opened</th><th class="n">Clicked</th></tr>' + d.recent.map(function (r) { return '<tr><td><b>' + esc(r.name) + '</b></td><td>' + (r.sent_at ? day(r.sent_at) : '') + '</td><td class="n">' + num(r.delivered) + '</td><td class="n">' + pct(r.open_rate) + '</td><td class="n">' + pct(r.click_rate) + '</td></tr>'; }).join('') + '</table>' : '<p class="muted">No campaigns sent yet.</p>') + '</div>';
    h += '<div class="foot">This is a private link. Please do not share it. Open rates are approximate; clicks are more reliable.</div>';
    app.innerHTML = h;
  }).catch(function (e) { app.innerHTML = '<div class="card"><h2>Link not available</h2><p>' + esc(e.message) + ' Ask the person who sent it for a new link.</p></div>'; });
})();
</script>`;
