// Renders a client report as HTML. Used by the in-app Reports page and by the public client link.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n || 0).toLocaleString('en');
const pct = (x) => (x ? (x * 100).toFixed(x < 0.1 ? 1 : 0).replace(/\.0$/, '') + '%' : '0%');
const day = (ms, withYear = true) => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hr = (h) => `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`;

// change vs the previous period. kind: 'count' (percent change) or 'rate' (percentage points); goodWhen: 'up' | 'down'
function delta(cur, prev, kind, goodWhen, hasPrev) {
  if (!hasPrev) return '<span class="rp-delta none">no earlier data</span>';
  const d = kind === 'rate' ? (cur - prev) * 100 : prev ? ((cur - prev) / prev) * 100 : cur ? 100 : 0;
  if (Math.abs(d) < (kind === 'rate' ? 0.05 : 0.5)) return '<span class="rp-delta none">no change</span>';
  const up = d > 0, good = (goodWhen === 'up') === up;
  return `<span class="rp-delta ${good ? 'good' : 'bad'}">${up ? '▲' : '▼'} ${Math.abs(d).toFixed(kind === 'rate' ? 1 : 0)}${kind === 'rate' ? ' pts' : '%'} <i>vs previous period</i></span>`;
}

function chart(daily, bucket) {
  const W = 720, H = 190, L = 38, B = 24, T = 10, R = 8, w = W - L - R, h = H - T - B;
  const max = Math.max(1, ...daily.map((d) => Math.max(d.sent, d.opens)));
  const step = w / daily.length, bw = Math.max(2, Math.min(18, step * 0.38));
  const y = (v) => T + h - (v / max) * h;
  const tick = Math.max(1, Math.ceil(daily.length / 8));
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Emails sent and opened over time" class="rp-chart">`;
  for (const f of [0, 0.5, 1]) { const v = Math.round(max * f); s += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${num(v)}</text>`; }
  daily.forEach((d, i) => {
    const cx = L + step * i + step / 2;
    if (d.sent) s += `<rect x="${cx - bw - 1}" y="${y(d.sent)}" width="${bw}" height="${T + h - y(d.sent)}" class="sent" rx="2"><title>${day(d.t, false)}: ${num(d.sent)} sent</title></rect>`;
    if (d.opens) s += `<rect x="${cx + 1}" y="${y(d.opens)}" width="${bw}" height="${T + h - y(d.opens)}" class="opens" rx="2"><title>${day(d.t, false)}: ${num(d.opens)} opened</title></rect>`;
    if (i % tick === 0) s += `<text x="${cx}" y="${H - 6}" text-anchor="middle">${day(d.t, false)}</text>`;
  });
  return s + '</svg>';
}

function bars(vals, labels, hi) {
  const max = Math.max(1, ...vals);
  return `<div class="rp-bars">${vals.map((v, i) => `<div class="b ${i === hi ? 'hi' : ''}" title="${esc(labels[i])}: ${v} opens"><i style="height:${Math.max(2, (v / max) * 100)}%"></i><span>${esc(labels[i])}</span></div>`).join('')}</div>`;
}

export const SECTIONS = [['summary', 'Your summary note'], ['kpis', 'Key numbers'], ['highlights', 'Highlights'], ['tips', 'Suggested next steps'], ['chart', 'Activity over time'], ['campaigns', 'Campaigns table'], ['automations', 'Automated emails'], ['links', 'Most clicked links'], ['list', 'List health'], ['times', 'When contacts read']];
const tintOf = (hex) => { const n = parseInt(String(hex).slice(1), 16), m = (v) => Math.round(v + (255 - v) * 0.7).toString(16).padStart(2, '0'); return '#' + m(n >> 16) + m((n >> 8) & 255) + m(n & 255); };

/** Plain-language suggestions for what to do next, based on the numbers. */
export function nextSteps(d) {
  const c = d.current, p = d.previous, g = (d.brand?.style?.goals) || {}, out = [], bt = d.bestTimes, hasPrev = p.sent > 0;
  if (!c.sent) return out;
  const days = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  if (c.bounceRate > 0.03) out.push(`The bounce rate is ${pct(c.bounceRate)}. Remove invalid addresses before the next send to protect delivery.`);
  if (c.unsubRate > 0.005) out.push(`${pct(c.unsubRate)} of recipients unsubscribed. Try sending a little less often, or send to smaller, more relevant groups.`);
  if (g.open_rate && c.openRate * 100 < g.open_rate) out.push(`The open rate (${pct(c.openRate)}) is below the ${g.open_rate}% goal. Test a shorter, more specific subject line.`);
  else if (c.sent >= 100 && c.openRate < 0.15) out.push(`Opens are low (${pct(c.openRate)}). Try a subject-line test and a clearer sender name.`);
  if (g.click_rate && c.clickRate * 100 < g.click_rate) out.push(`The click rate (${pct(c.clickRate)}) is below the ${g.click_rate}% goal. Use one clear button near the top of each email.`);
  else if (c.sent >= 100 && c.clickRate < 0.01) out.push('Few recipients clicked. Make sure each email has one obvious button near the top.');
  if (hasPrev && (p.openRate - c.openRate) * 100 > 2) out.push(`Opens fell by ${((p.openRate - c.openRate) * 100).toFixed(1)} points since the previous period. Look at what changed in your subject lines or send times.`);
  if (bt?.enough) { const h = bt.hours.indexOf(Math.max(...bt.hours)), w = bt.weekdays.indexOf(Math.max(...bt.weekdays)); out.push(`Schedule the next send for ${days[w]} around ${hr(h)}m, when most opens happen.`); }
  if (!d.list.newContacts) out.push('No new contacts joined this period. Put a signup form on the website to keep the list growing.');
  if (!d.automations.length) out.push('Set up a welcome email that sends automatically to every new subscriber.');
  if (d.topLinks[0]) out.push(`“${d.topLinks[0].url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50)}” was the most clicked link. Feature that topic again.`);
  return out.slice(0, 5);
}

export function renderReport(d, opts = {}) {
  const c = d.current, p = d.previous, b = d.brand || {}, st = b.style || {}, goals = st.goals || {};
  const sec = (k) => st.sections?.[k] !== false;
  const compare = opts.compare ?? st.compare !== false, hasPrev = compare && p.sent > 0;
  const accent = /^#[0-9a-f]{6}$/i.test(st.accent || '') ? st.accent : '';
  const goal = (v, target, up) => { if (!target) return ''; const ok = up ? v * 100 >= target : v * 100 <= target; return `<small class="rp-goal ${ok ? 'ok' : 'miss'}">Goal ${up ? '' : 'under '}${target}% ${ok ? '✓ met' : up ? '✗ not yet' : '✗ over'}</small>`; };
  const kpi = (label, value, sub, dl, gl) => `<div class="rp-kpi"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}${compare ? dl || '' : ''}${gl || ''}</div>`;
  const empty = !c.sent;
  const bt = d.bestTimes;
  const topH = bt.hours.indexOf(Math.max(...bt.hours)), topD = bt.weekdays.indexOf(Math.max(...bt.weekdays));
  const so = opts.sort || { key: 'sent_at', dir: -1 }, arrow = (k) => (so.key === k ? (so.dir > 0 ? ' ▲' : ' ▼') : '');
  const camps = [...d.campaigns].sort((x, y) => (typeof x[so.key] === 'string' ? String(x[so.key]).localeCompare(y[so.key]) : (x[so.key] ?? 0) - (y[so.key] ?? 0)) * so.dir);
  const th = (k, label, cls = '') => `<th class="${cls}${opts.sortable ? ' sortable' : ''}" ${opts.sortable ? `data-sort="${k}" tabindex="0" role="button"` : ''}>${label}${arrow(k)}</th>`;
  const steps = sec('tips') ? nextSteps(d) : [];

  return `<div class="rp-in" ${accent ? `style="--acc:${accent};--acc2:${tintOf(accent)}"` : ''}>
  <header class="rp-head">
    <div>${b.logo ? `<img class="rp-logo" src="${esc(b.logo)}" alt="" referrerpolicy="no-referrer">` : ''}<div class="rp-eyebrow">${esc(st.title || 'Email marketing report')}</div>
      <h1>${esc(b.client || 'Your campaigns')}</h1>
      <div class="rp-period">${day(d.range.from)} – ${day(d.range.to)} <span>· ${esc(d.label)}</span></div></div>
    ${b.agency ? `<div class="rp-by">Prepared by<br><b>${esc(b.agency)}</b></div>` : ''}
  </header>
  ${b.note && sec('summary') ? `<section class="rp-note"><h2>Summary</h2><p>${esc(b.note).replace(/\n/g, '<br>')}</p></section>` : ''}
  ${empty ? '<section class="rp-card"><p>No emails were sent in this period. Pick a longer period to see results.</p></section>' : `
  ${sec('kpis') ? `<section class="rp-kpis">
    ${kpi('Emails sent', num(c.sent), `${num(c.people)} recipients`, delta(c.sent, p.sent, 'count', 'up', hasPrev))}
    ${kpi('Delivered', num(c.delivered), pct(c.delivered / Math.max(c.sent, 1)) + ' of sent', '')}
    ${kpi('Open rate', pct(c.openRate), `${num(c.opens)} opened`, delta(c.openRate, p.openRate, 'rate', 'up', hasPrev), goal(c.openRate, goals.open_rate, true))}
    ${kpi('Click rate', pct(c.clickRate), `${num(c.clicks)} clicked`, delta(c.clickRate, p.clickRate, 'rate', 'up', hasPrev), goal(c.clickRate, goals.click_rate, true))}
    ${kpi('Unsubscribes', num(c.unsubs), pct(c.unsubRate) + ' of delivered', delta(c.unsubRate, p.unsubRate, 'rate', 'down', hasPrev), goal(c.unsubRate, goals.max_unsub, false))}
    ${kpi('Bounce rate', pct(c.bounceRate), `${num(c.bounced)} bounced`, delta(c.bounceRate, p.bounceRate, 'rate', 'down', hasPrev), goal(c.bounceRate, goals.max_bounce, false))}
  </section>` : ''}
  ${sec('highlights') ? `<section class="rp-card"><h2>Highlights</h2><ul class="rp-hl">${d.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></section>` : ''}
  ${steps.length ? `<section class="rp-card rp-tips"><h2>Suggested next steps</h2><ol class="rp-hl">${steps.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></section>` : ''}
  ${sec('chart') ? `<section class="rp-card"><h2>Activity over time</h2>
    <div class="rp-legend"><span><i class="sent"></i>Sent</span><span><i class="opens"></i>Opened</span>${d.range.bucket > 1 ? '<span class="rp-muted">each bar = 1 week</span>' : ''}</div>
    ${chart(d.daily, d.range.bucket)}</section>` : ''}
  ${sec('campaigns') ? `<section class="rp-card"><h2>Campaigns</h2>${camps.length ? `<div class="rp-scroll"><table class="rp-table"><thead><tr>${th('name', 'Campaign')}${th('sent_at', 'Sent')}${th('delivered', 'Delivered', 'n')}${th('openRate', 'Opened', 'n')}${th('clickRate', 'Clicked', 'n')}${th('unsubs', 'Unsubs', 'n')}${th('bounced', 'Bounced', 'n')}</tr></thead><tbody>
    ${camps.map((x) => `<tr><td><b>${esc(x.name)}</b><small>${esc(x.subject)}</small></td><td>${day(x.sent_at)}</td><td class="n">${num(x.delivered)}</td>
      <td class="n"><b>${pct(x.openRate)}</b><small>${num(x.opens)}</small></td><td class="n"><b>${pct(x.clickRate)}</b><small>${num(x.clicks)}</small></td><td class="n">${num(x.unsubs)}</td><td class="n">${num(x.bounced)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="rp-muted">No campaigns were sent in this period.</p>'}</section>` : ''}
  ${sec('automations') && d.automations.length ? `<section class="rp-card"><h2>Automated emails</h2><div class="rp-scroll"><table class="rp-table"><thead><tr><th>Automation</th><th class="n">Delivered</th><th class="n">Opened</th><th class="n">Clicked</th></tr></thead><tbody>
    ${d.automations.map((a) => `<tr><td><b>${esc(a.name)}</b></td><td class="n">${num(a.delivered)}</td><td class="n"><b>${pct(a.openRate)}</b></td><td class="n"><b>${pct(a.clickRate)}</b></td></tr>`).join('')}</tbody></table></div></section>` : ''}
  ${sec('links') || sec('list') ? `<div class="${sec('links') && sec('list') ? 'rp-two' : ''}">
    ${sec('links') ? `<section class="rp-card"><h2>Most clicked links</h2>${d.topLinks.length ? `<ol class="rp-links">${d.topLinks.map((l) => `<li><span title="${esc(l.url)}">${esc(l.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</span><b>${num(l.people)}</b></li>`).join('')}</ol>` : '<p class="rp-muted">No link clicks yet.</p>'}</section>` : ''}
    ${sec('list') ? `<section class="rp-card"><h2>List health</h2><div class="rp-list"><div><b>${num(d.list.size)}</b><span>subscribers now</span></div><div><b>+${num(d.list.newContacts)}</b><span>new contacts</span></div><div><b>${num(d.list.unsubscribed)}</b><span>unsubscribed</span></div></div></section>` : ''}
  </div>` : ''}
  ${sec('times') ? `<section class="rp-card"><h2>When contacts read</h2>${bt.enough ? `<p class="rp-muted">Most opens happen on <b>${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][topD]}</b> around <b>${hr(topH)}m</b>.</p>
    <div class="rp-two"><div><h3>By hour of day</h3>${bars(bt.hours, bt.hours.map((_, i) => (i % 3 === 0 ? hr(i) : '')), topH)}</div><div><h3>By day of week</h3>${bars(bt.weekdays, WD, topD)}</div></div>` : '<p class="rp-muted">Not enough opens yet to show a pattern (needs about 20).</p>'}</section>` : ''}`}
  <footer class="rp-foot">${st.footer ? `${esc(st.footer)}<br>` : ''}Generated ${new Date(d.generated).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}. Rates are based on emails sent during the period. Some mail apps load images automatically or hide them, so open counts are approximate; clicks are more reliable.</footer></div>`;
}
