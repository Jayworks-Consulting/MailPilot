// The public page a client opens to review and approve an email. Self-contained (no login, no app files).
// NOTE: the script inside is plain browser JS written without backticks, because it lives in a template string.
export const approvalPage = (tok) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Please review this email</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#f2f4f7;color:#1c2230;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:18px 12px 60px}
#app{max-width:860px;margin:0 auto}
.card{background:#fff;border:1px solid #e4e7ec;border-radius:14px;padding:20px 22px;margin-bottom:16px}
h1{font-size:26px;margin:2px 0 4px;letter-spacing:-.01em}h2{font-size:17px;margin:0 0 12px}
.eyebrow{text-transform:uppercase;letter-spacing:.09em;font-size:12px;font-weight:700;color:#2563eb}
.muted{color:#667085}.logo{max-height:44px;max-width:200px;display:block;margin-bottom:12px}
.head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;flex-wrap:wrap}
dl{display:grid;grid-template-columns:130px 1fr;gap:8px 14px;margin:0}dt{color:#667085;font-size:14px}dd{margin:0;word-break:break-word}
.seg{display:inline-flex;border:1px solid #d0d5dd;border-radius:9px;overflow:hidden;margin-bottom:12px}
.seg button{border:0;background:#fff;padding:7px 14px;font:inherit;font-size:14px;cursor:pointer;color:#344054}.seg button.on{background:#2563eb;color:#fff}
.frame{display:flex;justify-content:center;background:#eef0f4;border-radius:10px;padding:12px}
iframe{border:0;background:#fff;width:100%;height:640px;border-radius:6px;box-shadow:0 1px 6px rgba(0,0,0,.12);transition:width .25s}
iframe.mobile{width:375px;max-width:100%}
label{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}
input,textarea{font:inherit;width:100%;padding:10px 12px;border:1px solid #d0d5dd;border-radius:9px;background:#fff;color:#1c2230}
input:focus,textarea:focus{outline:2px solid #bfd3fb;border-color:#2563eb}
.row{display:flex;gap:10px;flex-wrap:wrap;margin-top:16px}
button.act{font:inherit;font-weight:700;padding:12px 20px;border-radius:10px;border:2px solid transparent;cursor:pointer;flex:1 1 200px}
.ok{background:#15803d;color:#fff}.ok:hover{background:#166534}.chg{background:#fff;color:#92400e;border-color:#d97706}.chg:hover{background:#fffbeb}
button:disabled{opacity:.55;cursor:wait}
.banner{border-radius:12px;padding:16px 20px;margin-bottom:16px;font-weight:500}
.banner.good{background:#ecfdf3;border:1px solid #86efac;color:#14532d}.banner.warn{background:#fffbeb;border:1px solid #fcd34d;color:#78350f}.banner.wait{background:#eff4ff;border:1px solid #bfd3fb;color:#1e3a8a}
.banner small{display:block;font-weight:400;margin-top:4px;opacity:.9;white-space:pre-wrap}
.err{color:#b91c1c;font-size:14px;margin-top:10px;min-height:20px}
.hist{margin:0;padding:0;list-style:none}.hist li{padding:8px 0;border-bottom:1px solid #eef0f4;font-size:14px}.hist li:last-child{border:0}
.foot{color:#667085;font-size:12.5px;text-align:center;margin-top:20px}
@media (max-width:560px){dl{grid-template-columns:1fr;gap:2px}dt{margin-top:8px}.card{padding:16px}h1{font-size:22px}iframe{height:520px}}
</style>
<body><div id="app">Loading…</div>
<script>
(function () {
  var TOK = ${JSON.stringify(tok)}, base = '/a/' + TOK, app = document.getElementById('app'), D = null, device = 'desktop', busy = false, msg = '';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(ms) { return new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }
  function stored(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  function load() {
    fetch(base + '/data').then(function (r) { if (!r.ok) throw new Error('This review link is no longer active.'); return r.json(); })
      .then(function (d) { D = d; document.title = 'Review: ' + d.campaign.name; draw(); })
      .catch(function (e) { app.innerHTML = '<div class="card"><h2>Link not available</h2><p>' + esc(e.message) + ' Ask the person who sent it for a new link.</p></div>'; });
  }

  function decision() {
    var s = D.state, last = D.rounds[0] || {};
    if (s === 'approved') return '<div class="banner good">✅ Approved by ' + esc(last.reviewer) + ' on ' + fmt(last.decided_at) + (last.comment ? '<small>' + esc(last.comment) + '</small>' : '') + '<small>Thank you! It will be sent as approved. If anything changes, you will be asked to review it again.</small></div>';
    if (s === 'changes') return '<div class="banner warn">✎ You asked for changes (' + esc(last.reviewer) + ', ' + fmt(last.decided_at) + ')<small>' + esc(last.comment) + '</small><small>The sender will update the email and send it to you again to review. You can use this same link.</small></div>';
    if (s === 'stale') return '<div class="banner wait">⏳ This email was updated after it was approved.<small>The sender needs to send it to you for review again. You can use this same link.</small></div>';
    if (s !== 'pending') return '<div class="banner wait">This email is not waiting for review right now.</div>';
    return '<div class="card"><h2>Your decision</h2><p class="muted" style="margin-top:-6px">Nothing is sent until you approve.</p>' +
      '<label for="nm">Your name</label><input id="nm" maxlength="80" autocomplete="name" placeholder="e.g. Ada Okafor" value="' + esc(stored('mp_reviewer')) + '">' +
      '<label for="cm">Comments <span class="muted" style="font-weight:400">(required if you want changes)</span></label><textarea id="cm" rows="4" maxlength="1500" placeholder="Anything you would like us to know or change…"></textarea>' +
      '<div class="row"><button class="act ok" id="ap" ' + (busy ? 'disabled' : '') + '>✅ Approve for sending</button><button class="act chg" id="ch" ' + (busy ? 'disabled' : '') + '>✎ Request changes</button></div><div class="err" id="er">' + esc(msg) + '</div></div>';
  }

  function draw() {
    var c = D.campaign, b = D;
    var aud = c.audience.length ? c.audience.join(', ') : 'the selected audience';
    var hist = D.rounds.length > 1 ? '<div class="card"><h2>History</h2><ul class="hist">' + D.rounds.map(function (r) {
      var t = r.status === 'approved' ? '✅ Approved' : r.status === 'changes' ? '✎ Changes requested' : '⏳ Waiting for review';
      return '<li><b>Round ' + r.round + '</b> · ' + t + (r.decided_at ? ' by ' + esc(r.reviewer) + ' · ' + fmt(r.decided_at) : ' · sent ' + fmt(r.requested_at)) + (r.comment ? '<div class="muted">' + esc(r.comment) + '</div>' : '') + '</li>';
    }).join('') + '</ul></div>' : '';
    app.innerHTML =
      '<div class="card head"><div>' + (b.logo ? '<img class="logo" alt="" referrerpolicy="no-referrer" src="' + esc(b.logo) + '">' : '') + '<div class="eyebrow">Email review</div><h1>' + esc(c.name) + '</h1>' +
      '<div class="muted">For ' + esc(b.client) + '</div></div>' + (b.agency ? '<div class="muted" style="text-align:right">Prepared by<br><b style="color:#1c2230">' + esc(b.agency) + '</b></div>' : '') + '</div>' +
      (D.state === 'pending' ? '<div class="banner wait">👋 Please look through the email below, then approve it or ask for changes at the bottom of the page.</div>' : decision()) +
      '<div class="card"><h2>Details</h2><dl><dt>From</dt><dd>' + esc(c.from) + '</dd><dt>Subject</dt><dd>' + esc(c.subject) + (c.subject_b ? '<div class="muted">Version B: ' + esc(c.subject_b) + ' (we test both subjects)</div>' : '') + '</dd>' +
      (c.preheader ? '<dt>Preview text</dt><dd>' + esc(c.preheader) + '</dd>' : '') +
      '<dt>Sent to</dt><dd><b>' + c.recipients.toLocaleString('en') + '</b> ' + (c.recipients === 1 ? 'person' : 'people') + ' · ' + esc(aud) + '</dd>' +
      '<dt>When</dt><dd>' + (c.scheduled_at ? fmt(c.scheduled_at) : 'As soon as it is approved') + '</dd></dl></div>' +
      '<div class="card"><h2>The email</h2><div class="seg"><button data-d="desktop" class="' + (device === 'desktop' ? 'on' : '') + '">🖥 Computer</button><button data-d="mobile" class="' + (device === 'mobile' ? 'on' : '') + '">📱 Phone</button></div>' +
      '<div class="frame"><iframe id="pv" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" title="Email preview" class="' + device + '" src="' + base + '/preview?h=' + esc(b.hash) + '"></iframe></div>' +
      '<p class="muted" style="font-size:13px;margin:10px 0 0">Personal details such as names are shown with sample values. Links open in a new tab so you can check them.</p></div>' + (D.state === 'pending' ? decision() : '') + hist +
      '<div class="foot">This is a private link. Please do not share it.</div>';
    Array.prototype.forEach.call(app.querySelectorAll('.seg button'), function (x) { x.onclick = function () { device = x.getAttribute('data-d'); draw(); }; });
    var ap = document.getElementById('ap'), ch = document.getElementById('ch');
    if (ap) { ap.onclick = function () { send('approve'); }; ch.onclick = function () { send('changes'); }; }
  }

  function send(kind) {
    var nm = document.getElementById('nm').value.trim(), cm = document.getElementById('cm').value.trim(), er = document.getElementById('er');
    if (!nm) { er.textContent = 'Please type your name.'; document.getElementById('nm').focus(); return; }
    if (kind === 'changes' && !cm) { er.textContent = 'Please tell us what you would like changed.'; document.getElementById('cm').focus(); return; }
    if (kind === 'approve' && !confirm('Approve this email for sending?')) return;
    store('mp_reviewer', nm); busy = true; msg = '';
    document.getElementById('ap').disabled = true; document.getElementById('ch').disabled = true;
    fetch(base + '/decide', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: kind, name: nm, comment: cm, hash: D.hash }) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (r) { busy = false; if (!r.ok) { msg = r.j.error || 'Something went wrong.'; load(); return; } load(); window.scrollTo(0, 0); })
      .catch(function () { busy = false; msg = 'Could not reach the server. Please try again.'; draw(); });
  }
  load();
})();
</script>`;
