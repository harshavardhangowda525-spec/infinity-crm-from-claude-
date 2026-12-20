/* Pulse — Analytics, computed from the live CRM data (Store). Same Bento layout as the approved design. */
(function () {
'use strict';
const S = window.Store, esc = S.esc;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DAY = 864e5, HOUR = 36e5;
const inr = S.inr, fmtN = n => Math.round(n).toLocaleString('en-IN');
const pct = (a, b) => b ? a / b * 100 : null;
const smooth = pts => { if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : ''; let d = `M${pts[0][0]},${pts[0][1]}`; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2, t = .16; d += ` C${p1[0] + (p2[0] - p0[0]) * t},${p1[1] + (p2[1] - p0[1]) * t} ${p2[0] - (p3[0] - p1[0]) * t},${p2[1] - (p3[1] - p1[1]) * t} ${p2[0]},${p2[1]}`; } return d; };
function countUp(el, to, fmt, dur = 900) { if (reduce || !first) { el.textContent = fmt(to); return; } const t0 = performance.now(); (function f(t) { const p = Math.max(0, Math.min(1, (t - t0) / dur)), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(f); })(t0); }
const empty = (msg) => `<p class="empty">${msg}</p>`;
let first = true, PKEY = '30D', CUR = null;
const STATE = { sort: {}, done: (() => { try { return JSON.parse(localStorage.getItem('pulse.gapsDone')) || {}; } catch (e) { return {}; } })() };

/* ---------- periods ---------- */
const PERIODS = { '7D': { n: 7, unit: 'day', label: 'last 7 days' }, '30D': { n: 30, unit: 'day', label: 'last 30 days' }, '90D': { n: 13, unit: 'week', label: 'last 90 days' }, '12M': { n: 12, unit: 'month', label: 'last 12 months' } };
function edgesFor(key, end) {
  const P = PERIODS[key], e = [], d0 = new Date(end); d0.setHours(0, 0, 0, 0);
  if (P.unit === 'day') for (let i = P.n - 1; i >= 0; i--) e.push(d0.getTime() - i * DAY);
  else if (P.unit === 'week') for (let i = P.n - 1; i >= 0; i--) e.push(d0.getTime() - i * 7 * DAY - 6 * DAY);
  else { const m = new Date(d0); m.setDate(1); for (let i = P.n - 1; i >= 0; i--) { const x = new Date(m); x.setMonth(m.getMonth() - i); e.push(x.getTime()); } }
  e.push(end); return e;
}
const label = (key, t) => PERIODS[key].unit === 'month' ? new Date(t).toLocaleDateString('en-IN', { month: 'short' }) : new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/* ---------- facts about a client ---------- */
const lastTo = (c, k) => { for (let i = c.history.length - 1; i >= 0; i--) if (c.history[i].to === k) return c.history[i]; return null; };
const wonAt = c => c.status === 'won' ? (c.wonAt || (lastTo(c, 'won') || {}).at || c.updatedAt) : null;
const lostAt = c => { if (c.status !== 'lost') return null; const h = lastTo(c, 'lost'); return h && !(c.imported && h.from == null) ? h.at : c.updatedAt; };
function reachedIdx(c) { // furthest stage reached (0..4); lost clients use the stage they dropped from
  let mx = 0; c.history.forEach(h => { if (h.to !== 'lost') mx = Math.max(mx, S.ORDER[h.to]); });
  if (c.status !== 'lost') mx = Math.max(mx, S.ORDER[c.status]);
  return mx;
}
const droppedFrom = c => { const h = lastTo(c, 'lost'); return h && h.from && h.from !== 'lost' ? S.ORDER[h.from] : reachedIdx(c); };
function firstTouch(c, acts) { // first contact after the lead was added
  const a = acts.filter(x => x.clientId === c.id && x.type !== 'created' && x.type !== 'followup' && x.at >= c.createdAt).sort((x, y) => x.at - y.at)[0];
  const h = c.history.find(x => x.from && x.at > c.createdAt);
  const t = Math.min(a ? a.at : Infinity, h ? h.at : Infinity);
  return isFinite(t) ? t : null;
}
const lastMove = (c, acts) => Math.max(c.updatedAt || 0, c.history.length ? c.history[c.history.length - 1].at : 0, ...acts.filter(a => a.clientId === c.id).map(a => a.at));

/* ---------- the model ---------- */
function model(key) {
  const now = Date.now(), st = S.state, C = st.clients, F = st.followups.filter(f => S.client(f.clientId)), A = st.activity;
  const E = edgesFor(key, now), start = E[0], span = now - start, pStart = start - span;
  const inR = (t, a = start, b = now) => t != null && t >= a && t < b;
  const bucket = t => { for (let i = 0; i < E.length - 1; i++) if (t >= E[i] && t < E[i + 1]) return i; return -1; };
  const n = E.length - 1;
  const won = C.filter(c => inR(wonAt(c))), wonP = C.filter(c => inR(wonAt(c), pStart, start));
  const lost = C.filter(c => inR(lostAt(c))), lostP = C.filter(c => inR(lostAt(c), pStart, start));
  const leads = C.filter(c => inR(c.createdAt)), leadsP = C.filter(c => inR(c.createdAt, pStart, start));
  const sum = a => a.reduce((x, c) => x + c.value, 0);
  const revenue = sum(won), prevRev = sum(wonP);
  const winRate = pct(won.length, won.length + lost.length), prevWin = pct(wonP.length, wonP.length + lostP.length);
  const avgDeal = won.length ? revenue / won.length : null, prevAvg = wonP.length ? prevRev / wonP.length : null;
  const cyc = a => { a = a.filter(c => wonAt(c) > c.createdAt); return a.length ? a.reduce((x, c) => x + (wonAt(c) - c.createdAt) / DAY, 0) / a.length : null; };
  const cycle = cyc(won), prevCycle = cyc(wonP);
  const fuIn = (a, b) => F.filter(f => f.due >= a && f.due < Math.min(b, now));
  const onTime = f => f.done && f.doneAt <= f.due + DAY;
  const fu = fuIn(start, now), fuP = fuIn(pStart, start);
  const ontime = pct(fu.filter(onTime).length, fu.length), prevOntime = pct(fuP.filter(onTime).length, fuP.length);
  const monthly = +st.settings.target || 0, target = monthly * span / (30.44 * DAY);
  const open = C.filter(c => !['won', 'lost'].includes(c.status)), openV = sum(open);

  /* series per bucket */
  const z = () => Array(n).fill(0);
  const revB = z(), leadB = z(), leadVB = z(), wonNB = z(), lostNB = z(), cycB = z(), cycN = z(), fuB = z(), fuOkB = z();
  won.forEach(c => { const i = bucket(wonAt(c)); if (i >= 0) { revB[i] += c.value; wonNB[i]++; if (wonAt(c) > c.createdAt) { cycB[i] += (wonAt(c) - c.createdAt) / DAY; cycN[i]++; } } });
  lost.forEach(c => { const i = bucket(lostAt(c)); if (i >= 0) lostNB[i]++; });
  leads.forEach(c => { const i = bucket(c.createdAt); if (i >= 0) { leadB[i]++; leadVB[i] += c.value; } });
  fu.forEach(f => { const i = bucket(f.due); if (i >= 0) { fuB[i]++; if (onTime(f)) fuOkB[i]++; } });
  const cum = a => { let s = 0; return a.map(v => s += v); };
  const rev = cum(revB), pipe = cum(leadVB), tgt = E.slice(1).map(t => monthly ? monthly * (t - start) / (30.44 * DAY) : 0);
  const sparks = [revB, rev.map((v, i) => tgt[i] ? v / tgt[i] * 100 : 0), leadB, wonNB.map((w, i) => w + lostNB[i] ? w / (w + lostNB[i]) * 100 : 0),
    revB.map((v, i) => wonNB[i] ? v / wonNB[i] : 0), cycB.map((v, i) => cycN[i] ? v / cycN[i] : 0), fuB.map((v, i) => v ? fuOkB[i] / v * 100 : 0), leadVB];

  /* funnel (leads added in the period) */
  const stages = S.STATUSES.slice(0, 5);
  const funnel = stages.map((s, i) => {
    const reached = leads.filter(c => reachedIdx(c) >= i);
    const dropped = leads.filter(c => c.status === 'lost' && droppedFrom(c) === i);
    return { n: s.n, k: s.k, v: reached.length, dropN: dropped.length, dropV: sum(dropped) };
  });
  funnel.forEach((s, i) => { s.conv = i ? pct(s.v, funnel[i - 1].v) : 100; });

  /* sources (leads added in the period) */
  const srcMap = {};
  leads.forEach(c => { const k = c.source || 'Unknown'; const o = srcMap[k] || (srcMap[k] = { src: k, leads: 0, won: 0, lost: 0, rev: 0, openV: 0 }); o.leads++; if (c.status === 'won') { o.won++; o.rev += c.value; } else if (c.status === 'lost') o.lost++; else o.openV += c.value; });
  const sources = Object.values(srcMap).map(o => Object.assign(o, { win: o.won + o.lost ? o.won / (o.won + o.lost) * 100 : null, avg: o.won ? o.rev / o.won : null })).sort((a, b) => b.leads - a.leads);

  /* speed to first touch (clients added in Pulse, not imported) */
  const native = C.filter(c => !c.imported);
  const SB = [['< 1 hr', 0, HOUR], ['1–4 hrs', HOUR, 4 * HOUR], ['4–24 hrs', 4 * HOUR, DAY], ['1–3 days', DAY, 3 * DAY], ['> 3 days', 3 * DAY, Infinity]];
  const touched = native.map(c => ({ c, d: (firstTouch(c, A) || Infinity) - c.createdAt })).filter(x => isFinite(x.d));
  const resp = SB.map(([b, lo, hi]) => { const g = touched.filter(x => x.d >= lo && x.d < hi), w = g.filter(x => x.c.status === 'won').length, l = g.filter(x => x.c.status === 'lost').length; return { b, n: g.length, share: touched.length ? g.length / touched.length * 100 : 0, win: w + l ? w / (w + l) * 100 : null }; });
  const medianTouch = (() => { const d = touched.filter(x => inR(x.c.createdAt)).map(x => x.d).sort((a, b) => a - b); return d.length ? d[Math.floor(d.length / 2)] : null; })();

  /* loss reasons */
  const lr = {}; lost.forEach(c => { const k = c.lostReason || 'Not recorded'; lr[k] = (lr[k] || 0) + 1; });
  const loss = Object.entries(lr).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v / lost.length * 100, v]);

  /* heat: completed follow-ups by weekday × hour */
  const heat = Array.from({ length: 7 }, () => Array(12).fill(0));
  F.filter(f => f.done && inR(f.doneAt)).forEach(f => { const d = new Date(f.doneAt), h = d.getHours(); if (h >= 8 && h < 20) heat[(d.getDay() + 6) % 7][h - 8]++; });

  /* cohorts: last 6 months */
  const cohort = []; const m0 = new Date(); m0.setDate(1); m0.setHours(0, 0, 0, 0);
  for (let i = 5; i >= 0; i--) { const a = new Date(m0); a.setMonth(m0.getMonth() - i); const b = new Date(a); b.setMonth(a.getMonth() + 1);
    const g = C.filter(c => c.createdAt >= a.getTime() && c.createdAt < b.getTime());
    cohort.push({ c: a.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }), n: g.length, cont: pct(g.filter(c => reachedIdx(c) >= 1).length, g.length), quo: pct(g.filter(c => reachedIdx(c) >= 2).length, g.length), won: g.filter(c => c.status === 'won').length, wonV: sum(g.filter(c => c.status === 'won')) }); }

  /* you vs jarvis */
  const reps = ['me', 'jarvis'].map(o => {
    const mine = fu.filter(f => (f.done ? (f.doneBy || f.owner) : f.owner) === o);
    const moves = C.reduce((x, c) => x + c.history.filter(h => h.by === o && h.from && inR(h.at) && h.to !== 'lost' && S.ORDER[h.to] > S.ORDER[h.from]).length, 0);
    return { rep: o === 'me' ? 'You' : 'Jarvis', due: mine.length, done: mine.filter(f => f.done).length, ontime: pct(mine.filter(onTime).length, mine.length),
      overdue: F.filter(f => !f.done && f.owner === o && f.due < now).length, moves, touched: new Set(A.filter(a => a.by === o && inR(a.at) && a.type !== 'created').map(a => a.clientId)).size };
  });

  /* deals at risk (open, now) */
  const deals = open.map(c => {
    const nx = S.nextFollowup(c.id), idle = Math.floor((now - lastMove(c, A)) / DAY);
    const issue = nx && nx.due < now ? 'Follow-up overdue ' + Math.max(1, Math.round((now - nx.due) / DAY)) + ' d' : !nx ? 'No next step planned' : idle >= 10 ? 'No movement for ' + idle + ' days' : null;
    return { id: c.id, deal: c.name, stage: S.name(c.status), val: c.value, idle, next: nx ? S.when(nx.due) + (nx.owner === 'jarvis' ? ' · Jarvis' : '') : '—', issue, overdue: !!(nx && nx.due < now), nonext: !nx, stalled: idle >= 10 };
  }).filter(d => d.issue);

  return { key, P: PERIODS[key], E, n, start, now, revenue, prevRev, won, wonP, lost, leads, leadsP, winRate, prevWin, avgDeal, prevAvg, cycle, prevCycle, ontime, prevOntime, fu,
    monthly, target, open, openV, rev, pipe, tgt, sparks, funnel, sources, resp, touched, medianTouch, loss, heat, cohort, reps, deals, total: C.length };
}

/* ---------- gaps (real) ---------- */
function buildGaps(m) {
  const sumV = a => a.reduce((x, d) => x + d.val, 0), G = [];
  const od = m.deals.filter(d => d.overdue), nn = m.deals.filter(d => d.nonext), sl = m.deals.filter(d => d.stalled && !d.overdue && !d.nonext);
  const N = Math.max(1, m.open.length);
  if (m.open.length) G.push({ t: 'Overdue follow-ups', act: od.length, tgt: 0, u: '', risk: sumV(od), ratio: 1 - od.length / N, owner: 'You + Jarvis', eff: 'Low',
    why: od.length ? `${od.length} open deal${od.length > 1 ? 's have' : ' has'} a follow-up that slipped. Deals go cold in silence more often than they end in a “no”.` : 'Every open deal’s follow-up is on time.',
    fix: ['Clear the overdue list on the dashboard before noon', 'Hand routine nudges to Jarvis so they never slip', 'Reschedule rather than skip when a day gets busy'] });
  if (m.open.length) G.push({ t: 'Deals with no next step', act: nn.length, tgt: 0, u: '', risk: sumV(nn), ratio: 1 - nn.length / N, owner: 'You', eff: 'Low',
    why: nn.length ? `${nn.length} open deal${nn.length > 1 ? 's have' : ' has'} nothing planned. Without a dated next step, nobody calls.` : 'Every open deal has a next step.',
    fix: ['Plan a follow-up on each one from its profile', 'Assign first touches on new leads to Jarvis', 'Close-lost anything that is truly dead to keep the pipeline honest'] });
  if (m.open.length) G.push({ t: 'Stalled deals (10+ days)', act: sl.length, tgt: 0, u: '', risk: sumV(sl), ratio: 1 - sl.length / N, owner: 'You', eff: 'Medium',
    why: sl.length ? `${sl.length} deal${sl.length > 1 ? 's haven’t' : ' hasn’t'} moved in 10+ days even though a follow-up is planned.` : 'Nothing has sat still for 10+ days.',
    fix: ['Offer a time-limited reason to decide (slot, price validity)', 'Ask directly who else needs to approve', 'Move it forward or close it this week'] });
  if (m.ontime != null) { const late = m.open.filter(c => S.followups({ clientId: c.id }).some(f => f.due >= m.start && f.due < m.now && (!f.done || f.doneAt > f.due + DAY))); G.push({ t: 'Follow-ups done on time', act: m.ontime, tgt: 90, u: '%', risk: late.reduce((x, c) => x + c.value, 0), ratio: Math.min(1, m.ontime / 90), owner: 'You + Jarvis', eff: 'Low',
    why: `${Math.round(m.ontime)}% of follow-ups due in this period were done within a day of their time.`,
    fix: ['Keep the “Today” list on the dashboard as your first stop', 'Turn on desktop alerts from the bell', 'Give repeat nudges to Jarvis'] }); }
  if (m.medianTouch != null) { const h = m.medianTouch / HOUR, slow = m.open.filter(c => !c.imported && inRange(c.createdAt, m) && ((firstTouch(c, S.state.activity) || Date.now()) - c.createdAt) > 4 * HOUR); G.push({ t: 'First touch on new leads', act: h, tgt: 1, u: ' h', risk: slow.reduce((x, c) => x + c.value, 0), ratio: Math.min(1, 1 / Math.max(h, .01)), owner: 'Jarvis', eff: 'Low',
    why: `Half of new leads wait more than ${h < 1 ? Math.round(h * 60) + ' minutes' : h.toFixed(1) + ' hours'} for a first contact.`,
    fix: ['Assign the first follow-up on every new lead to Jarvis', 'Plan the first touch inside the Add client form', 'Check the New column on the board twice a day'] }); }
  const quoted = m.funnel[2], wonS = m.funnel[4];
  if (quoted && quoted.v >= 3) { const r = pct(wonS.v, quoted.v); const qOpen = m.open.filter(c => ['quoted', 'negotiating'].includes(c.status)); G.push({ t: 'Quote → won', act: r, tgt: 50, u: '%', risk: qOpen.reduce((x, c) => x + c.value, 0), ratio: Math.min(1, r / 50), owner: 'You', eff: 'Medium',
    why: `${Math.round(r)}% of leads that got a quote in this period were won.`,
    fix: ['Put a 7-day validity on every quote', 'Follow up within 48 hours of sending a quote', 'Note the loss reason on every lost deal to see the pattern'] }); }
  const keep = G.filter(g => g.risk > 0 || g.ratio < 1); G.length = 0; G.push(...keep);
  G.forEach(g => { g.ratio = Math.max(0, Math.min(1, g.ratio)); g.sev = g.ratio < .5 ? 'critical' : g.ratio < .8 ? 'high' : 'watch'; });
  return G.sort((a, b) => b.risk - a.risk || a.ratio - b.ratio);
}
const inRange = (t, m) => t >= m.start && t < m.now;
const fv = (g, v) => g.u === '%' ? Math.round(v) + '%' : g.u === ' h' ? (v < 1 ? Math.round(v * 60) + ' min' : v.toFixed(1) + ' h') : Math.round(v) + g.u;

/* ---------- renderers ---------- */
function renderNarrative(m) {
  const L = [];
  if (!m.total) { $('#narr').innerHTML = `<li class="n-warn"><span class="n-tag">Start here</span><span class="n-tx">No clients yet. <a href="/clients?import" style="color:#d4ff58">Import your old CRM</a> or add a client, and this page fills in.</span></li>`; return; }
  const d = m.prevRev ? (m.revenue / m.prevRev - 1) * 100 : null;
  L.push([m.revenue ? (d == null || d >= 0 ? 'pos' : 'neg') : 'warn', 'Revenue', m.revenue ? `<b>${inr(m.revenue)}</b> won from ${m.won.length} deal${m.won.length > 1 ? 's' : ''}${d != null ? `, ${d >= 0 ? 'up' : 'down'} ${Math.abs(d).toFixed(0)}% on the prior period` : ''}${m.target ? `, <b>${Math.round(m.revenue / m.target * 100)}% of target</b>` : ''}.` : `Nothing won in the ${m.P.label}.${m.open.length ? ` <b>${inr(m.openV)}</b> is open in the pipeline.` : ''}`]);
  L.push(['warn', 'New leads', `<b>${m.leads.length}</b> new lead${m.leads.length === 1 ? '' : 's'} (prior period ${m.leadsP.length})${m.winRate != null ? `. Win rate <b>${Math.round(m.winRate)}%</b>${m.prevWin != null ? ` vs ${Math.round(m.prevWin)}% before` : ''}` : ''}.`]);
  const od = m.deals.filter(x => x.overdue);
  if (od.length) L.push(['neg', 'Overdue', `<b>${od.length} deal${od.length > 1 ? 's' : ''} worth ${inr(od.reduce((a, x) => a + x.val, 0))}</b> ${od.length > 1 ? 'have' : 'has'} an overdue follow-up.`]);
  let wi = 0, w = 101; for (let i = 1; i < m.funnel.length; i++) if (m.funnel[i - 1].v >= 3 && m.funnel[i].conv != null && m.funnel[i].conv < w) { w = m.funnel[i].conv; wi = i; }
  if (wi) L.push(['neg', 'Biggest leak', `<b>${m.funnel[wi - 1].n} → ${m.funnel[wi].n}</b> converts ${Math.round(w)}% for leads added in this period.`]);
  const ranked = m.sources.filter(s => s.win != null && s.won + s.lost >= 2).sort((a, b) => b.win - a.win);
  if (ranked.length >= 2) L.push(['warn', 'Channel mix', `<b>${esc(ranked[0].src)}</b> wins ${Math.round(ranked[0].win)}% of closed leads; <b>${esc(ranked[ranked.length - 1].src)}</b> wins ${Math.round(ranked[ranked.length - 1].win)}%.`]);
  const j = m.reps[1], me = m.reps[0];
  if (j.done + me.done) L.push(['pos', 'Jarvis', `Jarvis did <b>${j.done}</b> of ${j.done + me.done} follow-ups done in this period (${Math.round(j.done / (j.done + me.done) * 100)}%).`]);
  else if (m.ontime != null) L.push(['warn', 'Follow-ups', `${Math.round(m.ontime)}% of follow-ups due were done on time.`]);
  $('#narr').innerHTML = L.slice(0, 5).map(x => `<li class="n-${x[0]}"><span class="n-tag">${x[1]}</span><span class="n-tx">${x[2]}</span></li>`).join('');
}

function renderKPIs(m) {
  const ch = (a, b) => a == null || b == null || !b ? null : (a / b - 1) * 100;
  const dd = (a, b) => a == null || b == null ? null : a - b;
  const K = [
    { l: 'Revenue won', v: m.revenue, f: inr, d: ch(m.revenue, m.prevRev), u: '%', g: 1, t: m.won.length + ' deal' + (m.won.length === 1 ? '' : 's') },
    { l: 'Target attainment', v: m.target ? m.revenue / m.target * 100 : null, f: x => Math.round(x) + '%', d: null, u: '', g: 1, t: m.target ? 'target ' + inr(m.target) : 'set a monthly target' },
    { l: 'New leads', v: m.leads.length, f: fmtN, d: ch(m.leads.length, m.leadsP.length), u: '%', g: 1, t: inr(m.leads.reduce((a, c) => a + c.value, 0)) + ' potential' },
    { l: 'Win rate', v: m.winRate, f: x => Math.round(x) + '%', d: dd(m.winRate, m.prevWin), u: ' pp', g: 1, t: m.won.length + ' won · ' + m.lost.length + ' lost' },
    { l: 'Avg deal size', v: m.avgDeal, f: inr, d: ch(m.avgDeal, m.prevAvg), u: '%', g: 1, t: 'won deals' },
    { l: 'Sales cycle', v: m.cycle, f: x => Math.round(x) + ' days', d: ch(m.cycle, m.prevCycle), u: '%', g: 0, t: 'added → won' },
    { l: 'Follow-ups on time', v: m.ontime, f: x => Math.round(x) + '%', d: dd(m.ontime, m.prevOntime), u: ' pp', g: 1, t: m.fu.length + ' due in period' },
    { l: 'Open pipeline', v: m.openV, f: inr, d: null, u: '', g: 1, t: m.open.length + ' open deal' + (m.open.length === 1 ? '' : 's') + ' now' }];
  $('#kpis').innerHTML = K.map((k, i) => {
    const has = k.d != null && isFinite(k.d) && Math.abs(k.d) >= 0.05, up = has && k.d >= 0, ok = k.g ? up : !up, sp = m.sparks[i], mn = Math.min(...sp), mx = Math.max(...sp), pts = sp.map((y, j) => [j * (100 / Math.max(1, sp.length - 1)), 30 - ((y - mn) / (mx - mn || 1)) * 26]);
    const cls = has ? (ok ? 'pos' : 'neg') : 'nil';
    return `<div class="kpi ki${i}"><div class="k-l">${k.l}</div><div class="k-v" data-i="${i}">${k.v == null ? '—' : '0'}</div>
     <div class="k-d ${cls}">${has ? (up ? '▲' : '▼') + ' ' + Math.abs(k.d).toFixed(k.u === ' pp' ? 0 : 1) + k.u : '—'}</div><div class="k-t">${k.t}</div>
     <svg class="k-s" viewBox="0 0 100 32" preserveAspectRatio="none"><path class="k-sa" d="${smooth(pts)} L100,32 L0,32Z"/><path class="k-sl ${cls === 'neg' ? 'neg' : 'pos'}" d="${smooth(pts)}" vector-effect="non-scaling-stroke"/></svg></div>`;
  }).join('');
  $$('#kpis .k-v').forEach(e => { const k = K[+e.dataset.i]; if (k.v != null) countUp(e, k.v, k.f); });
}

function renderRevenue(m) {
  const wrap = $('#revChart'), W = wrap.clientWidth || 800, H = 300, pad = { l: 58, r: 14, t: 12, b: 26 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, n = m.n;
  const max = Math.max(1000, m.rev[n - 1], m.pipe[n - 1], m.tgt[n - 1]) * 1.08;
  const X = i => pad.l + (n > 1 ? i / (n - 1) : .5) * iw, Y = v => pad.t + ih - v / max * ih, mk = a => a.map((v, i) => [X(i), Y(v)]);
  let g = ''; for (let i = 0; i <= 4; i++) { const y = Y(max * i / 4); g += `<line class="gl" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/><text class="ax" x="${pad.l - 8}" y="${y + 4}" text-anchor="end">${inr(max * i / 4).replace('.00', '')}</text>`; }
  const step = Math.max(1, Math.ceil(n / 8)); for (let i = 0; i < n; i += step) g += `<text class="ax" x="${X(i)}" y="${H - 7}" text-anchor="middle">${label(m.key, m.E[i])}</text>`;
  const rd = smooth(mk(m.rev));
  wrap.querySelector('svg')?.remove();
  wrap.insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="ra" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--c1);stop-opacity:.28"/><stop offset="1" style="stop-color:var(--c1);stop-opacity:0"/></linearGradient><clipPath id="cr"><rect id="crr" x="0" y="0" width="${reduce || !first ? W : 0}" height="${H}"/></clipPath></defs>${g}
   ${m.target ? `<path class="l-tgt" d="${smooth(mk(m.tgt))}"/>` : ''}<g clip-path="url(#cr)"><path class="l-pipe" d="${smooth(mk(m.pipe))}"/><path d="${rd} L${X(n - 1)},${pad.t + ih} L${X(0)},${pad.t + ih}Z" fill="url(#ra)"/><path class="l-rev" d="${rd}"/></g>
   <line id="rx" class="gl2" y1="${pad.t}" y2="${pad.t + ih}" opacity="0"/><circle id="rd1" class="dot1" r="4.5" opacity="0"/><rect id="hit" x="${pad.l}" y="${pad.t}" width="${iw}" height="${ih}" fill="transparent"/></svg>`);
  if (!reduce && first) { const c = $('#crr'), t0 = performance.now(); (function f(t) { const p = Math.max(0, Math.min(1, (t - t0) / 1300)); c.setAttribute('width', W * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(f); })(t0); }
  $('#tgtLg').style.display = m.target ? '' : 'none';
  const tt = $('#revTT'), hit = $('#hit');
  hit.onmousemove = e => { const rc = wrap.getBoundingClientRect(), mx = (e.clientX - rc.left) * (W / rc.width), i = Math.max(0, Math.min(n - 1, Math.round((mx - pad.l) / iw * (n - 1)))), x = X(i);
    $('#rx').setAttribute('x1', x); $('#rx').setAttribute('x2', x); $('#rx').setAttribute('opacity', 1); const c = $('#rd1'); c.setAttribute('cx', x); c.setAttribute('cy', Y(m.rev[i])); c.setAttribute('opacity', 1);
    const gap = m.rev[i] - m.tgt[i];
    tt.innerHTML = `<div class="d">${label(m.key, m.E[i])}${m.P.unit !== 'day' ? ' →' : ''}</div><div class="r"><span><i class="s1"></i>Won</span><b>${inr(m.rev[i])}</b></div><div class="r"><span><i class="s2"></i>Pipeline added</span><b>${inr(m.pipe[i])}</b></div>${m.target ? `<div class="r"><span><i class="s3"></i>Target</span><b>${inr(m.tgt[i])}</b></div><div class="r sep"><span>vs target</span><b class="${gap >= 0 ? 'pos' : 'neg'}">${gap >= 0 ? '+' : '−'}${inr(Math.abs(gap))}</b></div>` : ''}`;
    const px = x * (rc.width / W); tt.style.left = (px + 170 > rc.width ? px - 176 : px + 14) + 'px'; tt.style.top = '8px'; tt.classList.add('on'); };
  hit.onmouseleave = () => { tt.classList.remove('on'); $('#rx').setAttribute('opacity', 0); $('#rd1').setAttribute('opacity', 0); };
  $('#revSub').innerHTML = m.target ? `Cumulative won vs target · <b class="${m.revenue >= m.target ? 'pos' : 'neg'}">${Math.round(m.revenue / m.target * 100)}% of target</b> · ${m.revenue >= m.target ? 'ahead by' : 'short by'} <b>${inr(Math.abs(m.target - m.revenue))}</b>` : `Cumulative won and new pipeline · set a monthly target on the purple card to compare`;
}

function renderStages(m) {
  const wrap = $('#bridge'), W = wrap.clientWidth || 420, H = 250, pad = { l: 8, r: 8, t: 26, b: 42 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  const B = S.STATUSES.slice(0, 4).map(s => ({ n: s.n, sub: 'open', v: m.open.filter(c => c.status === s.k).reduce((a, c) => a + c.value, 0), c: m.open.filter(c => c.status === s.k).length, dot: s.dot }))
    .concat([{ n: 'Won', sub: 'in period', v: m.revenue, c: m.won.length, dot: S.STATUSES[4].dot }, { n: 'Lost', sub: 'in period', v: m.lost.reduce((a, c) => a + c.value, 0), c: m.lost.length, dot: S.STATUSES[5].dot }]);
  if (!B.some(b => b.c)) { wrap.innerHTML = empty('No deals yet.'); return; }
  const mx = Math.max(1, ...B.map(b => b.v)) * 1.1, Y = v => pad.t + ih - v / mx * ih, bw = iw / B.length;
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${B.map((b, i) => { const x = pad.l + i * bw + bw * .17, w = bw * .66, y = Y(b.v);
    return `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(2, pad.t + ih - y)}" rx="4" style="fill:${b.dot};opacity:${b.sub === 'open' ? .85 : .55}"><title>${b.n}: ${b.c} deal(s), ${inr(b.v)}</title></rect><text class="bl" x="${x + w / 2}" y="${y - 6}" text-anchor="middle">${inr(b.v).replace('.00', '')}</text><text class="ax" x="${x + w / 2}" y="${H - 24}" text-anchor="middle">${b.n}</text><text class="ax" x="${x + w / 2}" y="${H - 10}" text-anchor="middle">${b.c} · ${b.sub}</text>`; }).join('')}</svg>`;
}

function renderFunnel(m) {
  const f = m.funnel, max = f[0].v;
  if (!max) { $('#funnelT').innerHTML = empty('No leads were added in this period.'); return; }
  let wi = -1, w = 101; for (let i = 1; i < f.length; i++) if (f[i - 1].v >= 3 && f[i].conv != null && f[i].conv < w) { w = f[i].conv; wi = i; }
  $('#funnelT').innerHTML = `<table class="t"><thead><tr><th>Stage</th><th class="r">Reached</th><th style="width:34%">Share of leads</th><th class="r">Step conv.</th><th class="r">Lost at this stage</th><th class="r">₹ lost here</th></tr></thead><tbody>${f.map((s, i) => `<tr class="${i === wi ? 'hl' : ''}"><td><b>${s.n}</b></td><td class="r num">${fmtN(s.v)}</td><td><div class="bar"><i style="width:${s.v / max * 100}%" class="${i === wi ? 'neg' : ''}"></i></div></td><td class="r num ${i && s.conv != null ? (s.conv < 50 ? 'neg' : 'pos') : ''}">${i ? (s.conv == null ? '—' : Math.round(s.conv) + '%') : '—'}</td><td class="r num ${s.dropN ? 'neg' : 'mut'}">${s.dropN || '—'}</td><td class="r num ${s.dropV ? 'neg' : 'mut'}">${s.dropV ? inr(s.dropV) : '—'}</td></tr>`).join('')}</tbody></table>`;
}

function renderResp(m) {
  const wrap = $('#respChart'), R = m.resp;
  if (!m.touched.length) { wrap.innerHTML = empty('Shows once clients added in Pulse get their first call or message.'); $('#respNote').textContent = ''; return; }
  const W = wrap.clientWidth || 460, H = 220, pad = { l: 34, r: 6, t: 16, b: 34 }, iw = W - pad.l - pad.r, ih = H - pad.t - pad.b, bw = iw / R.length, Y = v => pad.t + ih - v / 100 * ih;
  let g = ''; [0, 25, 50, 75, 100].forEach(v => g += `<line class="gl" x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text class="ax" x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${v}%</text>`);
  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${g}${R.map((r, i) => { const x = pad.l + i * bw + bw * .12, w = bw * .34, wv = r.win || 0;
    return `<rect class="rb-s" x="${x}" y="${Y(r.share)}" width="${w}" height="${pad.t + ih - Y(r.share)}" rx="2"><title>${r.n} leads</title></rect><rect class="${wv >= 40 ? 'rb-wp' : wv >= 20 ? 'rb-ww' : 'rb-wn'}" x="${x + w + 3}" y="${Y(wv)}" width="${w}" height="${pad.t + ih - Y(wv)}" rx="2"/><text class="bl" x="${x + w + 3 + w / 2}" y="${Y(wv) - 5}" text-anchor="middle">${r.win == null ? '—' : Math.round(r.win) + '%'}</text><text class="ax" x="${pad.l + i * bw + bw / 2}" y="${H - 12}" text-anchor="middle">${r.b}</text>`; }).join('')}</svg>`;
  const fast = R.slice(0, 2), slow = R.slice(3), wr = g2 => { let w = 0, n = 0; g2.forEach(r => { if (r.win != null) { w += r.win * r.n; n += r.n; } }); return n ? Math.round(w / n) : null; };
  const a = wr(fast), b = wr(slow);
  $('#respNote').innerHTML = a != null && b != null ? `Leads touched within 4 hours win <b class="pos">${a}%</b>; after a day, <b class="neg">${b}%</b>.` : `${m.touched.length} lead${m.touched.length > 1 ? 's' : ''} measured so far. Win rates appear as deals close.`;
}

function renderGaps(m) {
  const G = CUR.gaps = buildGaps(m), tot = m.deals.reduce((a, d) => a + d.val, 0);
  $('#heroRec').textContent = inr(tot);
  $('#gapPct').textContent = m.openV ? Math.round(tot / m.openV * 100) + '%' : '0%';
  $('#recList').innerHTML = G.filter(g => g.risk).slice(0, 3).map(g => `<div class="rl"><span>${g.t}</span><b>${inr(g.risk)}</b></div>`).join('') || `<div class="rl"><span>${m.open.length ? 'Nothing at risk right now' : 'No open deals yet'}</span><b>✓</b></div>`;
  $('#gaps').innerHTML = G.length ? G.map((g, i) => { const done = STATE.done[g.t] || [];
    return `<div class="gap ${i === 0 ? 'open' : ''}" data-sev="${g.sev}"><button class="gap-h"><span class="g-rk">${String(i + 1).padStart(2, '0')}</span><span class="g-t"><b>${g.t}</b><span class="sev ${g.sev}">${g.sev}</span></span>
     <span class="g-m"><span class="gm-bar"><i data-w="${g.ratio * 96}" class="${g.sev}"></i><u></u></span><span class="gm-l"><span>actual <b>${fv(g, g.act)}</b></span><span>target ${fv(g, g.tgt)}</span></span></span>
     <span class="g-o">${g.owner}</span><span class="g-r"><b>${inr(g.risk)}</b><small>at risk</small></span><span class="g-c">▾</span></button>
     <div class="gap-b"><div><div class="gap-in"><p class="why">${g.why}</p><div class="fx">${g.fix.map((f, j) => `<label class="fxi"><input type="checkbox" data-g="${g.t}" data-j="${j}" ${done.includes(j) ? 'checked' : ''}><span>${f}</span></label>`).join('')}</div><div class="meta">Owner <b>${g.owner}</b> · Effort <b>${g.eff}</b> · Value at risk <b class="neg">${inr(g.risk)}</b></div></div></div></div></div>`; }).join('') : empty('Gaps appear once you have open deals and follow-ups.');
  setTimeout(() => $$('#gaps .gm-bar i').forEach(e => e.style.width = e.dataset.w + '%'), 60);
  $$('#gaps .gap-h').forEach(b => b.onclick = () => { const p = b.parentElement, was = p.classList.contains('open'); $$('#gaps .gap').forEach(x => x.classList.remove('open')); if (!was) p.classList.add('open'); });
  $$('#gaps input').forEach(c => c.onchange = () => { const a = STATE.done[c.dataset.g] || (STATE.done[c.dataset.g] = []), j = +c.dataset.j; if (c.checked) a.push(j); else a.splice(a.indexOf(j), 1); try { localStorage.setItem('pulse.gapsDone', JSON.stringify(STATE.done)); } catch (e) {} });
  const healthy = m.open.length - m.deals.length, sc = m.open.length ? Math.round(healthy / m.open.length * 100) : 100;
  $('#score').textContent = sc; $('#scoreBar').style.width = sc + '%'; $('#scoreBar').className = sc >= 75 ? 'pos' : sc >= 55 ? 'warn' : 'neg';
  $('#doneCnt').textContent = m.open.length ? `${healthy} of ${m.open.length} open deals are on track` : 'Add clients to see pipeline health';
}

function renderLoss(m) {
  if (!m.loss.length) { $('#loss').innerHTML = empty('No deals lost in this period.'); return; }
  const mx = Math.max(...m.loss.map(x => x[1])), nr = m.loss.find(x => x[0] === 'Not recorded');
  $('#loss').innerHTML = m.loss.map((l, i) => `<div class="ls"><span>${esc(l[0])}</span><div class="bar"><i style="width:${l[1] / mx * 100}%" class="${l[0] === 'Not recorded' ? '' : 'neg'}"></i></div><b class="num">${Math.round(l[1])}%</b></div>`).join('') +
    `<p class="lnote">${m.lost.length} deal${m.lost.length > 1 ? 's' : ''} lost, worth ${inr(m.lost.reduce((a, c) => a + c.value, 0))}.${nr ? ` ${nr[2]} without a reason: open the client and pick one under “Why was it lost?”.` : ''}</p>`;
}

function renderHeat(m) {
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], mx = Math.max(1, ...m.heat.flat());
  if (!m.heat.flat().some(Boolean)) { $('#heat').style.display = 'block'; $('#heat').innerHTML = empty('Completed follow-ups in this period will show here.'); return; }
  $('#heat').style.display = '';
  let h = '<div></div>' + Array.from({ length: 12 }, (_, i) => `<div class="hh">${i + 8 > 12 ? i - 4 : i + 8}${i + 8 >= 12 ? 'p' : 'a'}</div>`).join('');
  m.heat.forEach((row, d) => { h += `<div class="hr">${days[d]}</div>` + row.map((v, i) => `<div class="hc" style="background:${v ? `color-mix(in srgb,var(--acc) ${Math.round(18 + v / mx * 72)}%,#fff)` : 'var(--thbg)'};animation-delay:${first ? (d * 12 + i) * 8 : 0}ms" title="${days[d]} ${i + 8}:00: ${v} follow-up${v === 1 ? '' : 's'} done"></div>`).join(''); });
  $('#heat').innerHTML = h;
}
function renderCohort(m) {
  if (!m.cohort.some(c => c.n)) { $('#cohort').innerHTML = empty('No leads added in the last 6 months.'); return; }
  const chip = v => v == null ? '<span class="mut">—</span>' : `<span class="cc" style="--a:${(v / 100).toFixed(2)}">${Math.round(v)}%</span>`;
  $('#cohort').innerHTML = `<table class="t cohort"><thead><tr><th>Month</th><th class="r">Leads</th><th class="r">Contacted</th><th class="r">Quoted</th><th class="r">Won</th></tr></thead><tbody>${m.cohort.map(c => `<tr><td><b>${c.c}</b></td><td class="r">${c.n || '—'}</td><td class="r">${c.n ? chip(c.cont) : ''}</td><td class="r">${c.n ? chip(c.quo) : ''}</td><td class="r" title="${inr(c.wonV)}">${c.n ? c.won : ''}</td></tr>`).join('')}</tbody></table>`;
}

function sortable(id, rows, cols, key, rowAttr, limit) {
  const el = $(id), St = STATE.sort[id] || (STATE.sort[id] = { k: key, d: -1 });
  if (!rows.length) { el.innerHTML = empty('Nothing in this period.'); return; }
  const val = v => v == null ? -Infinity : v;
  const draw = () => { const All = [...rows].sort((a, b) => (val(a[St.k]) > val(b[St.k]) ? 1 : val(a[St.k]) < val(b[St.k]) ? -1 : 0) * St.d), R = limit && !St.all ? All.slice(0, limit) : All; const mx = {}; cols.forEach(c => { if (c.bar) mx[c.k] = Math.max(1, ...rows.map(r => r[c.k] || 0)); });
    el.innerHTML = `<table class="t"><thead><tr>${cols.map(c => `<th class="${c.r ? 'r' : ''} ${St.k === c.k ? 'on' : ''}" data-k="${c.k}" scope="col">${c.h}<em>${St.k === c.k ? (St.d < 0 ? '↓' : '↑') : ''}</em></th>`).join('')}</tr></thead><tbody>${R.map(r => `<tr ${rowAttr ? rowAttr(r) : ''}>${cols.map(c => { const v = r[c.k], t = v == null ? '—' : c.f ? c.f(v, r) : esc(v), cl = (v != null && c.cls ? c.cls(v, r) : '') + (c.r ? ' r num' : ''); return `<td class="${cl}">${c.bar ? `<div class="cb"><span>${t}</span><div class="bar"><i style="width:${(v || 0) / mx[c.k] * 100}%"></i></div></div>` : t}</td>`; }).join('')}</tr>`).join('')}</tbody></table>${R.length < All.length ? `<div style="text-align:center;padding-top:12px"><button class="btn" data-more>Show all ${All.length}</button></div>` : ''}`;
    const mb = $('[data-more]', el); if (mb) mb.onclick = () => { St.all = true; draw(); };
    $$('th', el).forEach(t => t.onclick = () => { const k = t.dataset.k; if (St.k === k) St.d *= -1; else { St.k = k; St.d = -1; } draw(); }); };
  draw();
}
function renderTables(m) {
  const gc = (v, hi, lo, inv) => inv ? (v <= lo ? 'pos' : v <= hi ? 'warn' : 'neg') : (v >= hi ? 'pos' : v >= lo ? 'warn' : 'neg');
  sortable('#srcT', m.sources, [{ k: 'src', h: 'Source' }, { k: 'leads', h: 'Leads', r: 1, f: fmtN }, { k: 'won', h: 'Won', r: 1, f: fmtN }, { k: 'win', h: 'Win rate', r: 1, f: v => Math.round(v) + '%', cls: v => gc(v, 40, 20) }, { k: 'rev', h: 'Won ₹', r: 1, f: inr, bar: 1 }, { k: 'openV', h: 'Open ₹', r: 1, f: inr }, { k: 'avg', h: 'Avg deal', r: 1, f: inr }], 'leads');
  sortable('#repT', m.reps, [{ k: 'rep', h: 'Who' }, { k: 'due', h: 'Due', r: 1, f: fmtN }, { k: 'done', h: 'Done', r: 1, f: fmtN }, { k: 'ontime', h: 'On time', r: 1, f: v => Math.round(v) + '%', cls: v => gc(v, 85, 60) }, { k: 'overdue', h: 'Overdue now', r: 1, f: fmtN, cls: v => v ? 'neg' : 'pos' }, { k: 'moves', h: 'Moved forward', r: 1, f: fmtN }, { k: 'touched', h: 'Clients touched', r: 1, f: fmtN }], 'done');
  sortable('#dealsT', m.deals, [{ k: 'deal', h: 'Deal' }, { k: 'stage', h: 'Stage' }, { k: 'val', h: 'Value', r: 1, f: inr }, { k: 'idle', h: 'Idle', r: 1, f: v => v + ' d', cls: v => v >= 15 ? 'neg' : 'warn' }, { k: 'next', h: 'Next step' }, { k: 'issue', h: 'Blocker', cls: () => 'neg' }], 'val', r => `data-id="${r.id}" style="cursor:pointer" tabindex="0"`, 20);
  $('#dealsSum').textContent = m.deals.length ? `${m.deals.length} flagged · ${inr(m.deals.reduce((a, d) => a + d.val, 0))} at risk · click a row to open it` : (m.open.length ? 'Every open deal has a current next step' : 'No open deals');
}

function renderRing(m) {
  const el = $('#ring'), R = 52, C = 2 * Math.PI * R, p = m.target ? Math.min(1, m.revenue / m.target) : 0;
  el.innerHTML = `<circle class="rg-bg" cx="60" cy="60" r="${R}" fill="none" stroke-width="10"/><circle class="rg-fg" cx="60" cy="60" r="${R}" fill="none" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C}" transform="rotate(-90 60 60)"/>`;
  const fg = $('.rg-fg', el); setTimeout(() => { fg.style.transition = 'stroke-dashoffset 1.3s cubic-bezier(.2,.8,.2,1)'; fg.style.strokeDashoffset = C * (1 - p); }, 60);
  if (m.target) countUp($('#ringV'), m.revenue / m.target * 100, x => Math.round(x) + '%', 1200); else $('#ringV').textContent = '—';
  $('#ringSub').textContent = m.target ? 'of target' : 'no target set';
  const focused = document.activeElement && document.activeElement.id === 'tgtIn';
  if (!focused) $('#ringMeta').innerHTML = `<div><span>Won</span><b>${inr(m.revenue)}</b></div><div><span>${m.target ? (m.revenue >= m.target ? 'Ahead' : 'Short') : 'Open'}</span><b class="${m.target && m.revenue < m.target ? 'neg' : ''}">${m.target ? inr(Math.abs(m.target - m.revenue)) : inr(m.openV)}</b></div>
    <div style="display:block"><span style="display:block;margin-bottom:4px">Monthly target ₹</span><input id="tgtIn" class="in" type="number" min="0" step="10000" value="${m.monthly || ''}" placeholder="Amount" style="height:34px;background:rgba(255,255,255,.18);color:#fff;border-radius:10px"></div>`;
  const t = $('#tgtIn'); if (t && !focused) t.onchange = () => { S.setSetting('target', Math.max(0, +t.value || 0)); Shell.toast('Monthly target saved'); };
}
function renderMix(m) {
  const el = $('#mix'), srcs = m.sources, total = m.leads.length;
  if (!total) { el.innerHTML = empty('No new leads in this period.'); return; }
  const R = 46, C = 2 * Math.PI * R; let off = 0;
  const top = srcs.slice(0, 5), rest = srcs.slice(5); if (rest.length) top.push({ src: 'Other', leads: rest.reduce((a, s) => a + s.leads, 0), win: null });
  const seg = top.map((s, i) => { const len = s.leads / total * C, o = `<circle class="mx" cx="60" cy="60" r="${R}" fill="none" style="stroke:var(--p${i + 1})" stroke-width="13" stroke-dasharray="${Math.max(0, len - (top.length > 1 ? 2.5 : 0))} ${C}" stroke-dashoffset="${-off}" transform="rotate(-90 60 60)"/>`; off += len; return o; }).join('');
  el.innerHTML = `<div class="mx-d"><svg viewBox="0 0 120 120"><circle class="rg-bg" cx="60" cy="60" r="${R}" fill="none" stroke-width="13"/>${seg}</svg><div class="mx-c"><b>${fmtN(total)}</b><small>leads</small></div></div>
   <div class="mx-l">${top.map((s, i) => `<div><i style="background:var(--p${i + 1})"></i><span>${esc(s.src)}</span><em>${Math.round(s.leads / total * 100)}%</em><b class="${s.win == null ? 'mut' : s.win >= 40 ? 'pos' : s.win >= 20 ? 'warn' : 'neg'}">${s.win == null ? '—' : Math.round(s.win) + '%'}</b></div>`).join('')}</div>`;
}

function render(key) {
  PKEY = key || PKEY; const m = CUR = model(PKEY); $('#plabel').textContent = m.P.label;
  renderNarrative(m); renderKPIs(m); renderRevenue(m); renderStages(m); renderFunnel(m); renderResp(m); renderGaps(m); renderLoss(m); renderHeat(m); renderCohort(m); renderTables(m); renderRing(m); renderMix(m);
  first = false;
}
function pill() { const s = $('#segP'), o = s.querySelector('.on'), p = s.querySelector('.pill'); if (p && o) { p.style.left = o.offsetLeft + 'px'; p.style.width = o.offsetWidth + 'px'; } }
function setP(k) { $$('#segP button').forEach(b => b.classList.toggle('on', b.dataset.p === k)); pill(); first = true; render(k); }
$$('#segP button').forEach(b => b.onclick = () => setP(b.dataset.p));
let rz; addEventListener('resize', () => { pill(); clearTimeout(rz); rz = setTimeout(() => { if (CUR) { renderRevenue(CUR); renderStages(CUR); renderResp(CUR); } }, 150); });
addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return; const k = { '1': '7D', '2': '30D', '3': '90D', '4': '12M' }[e.key]; if (k) setP(k); });
document.addEventListener('click', e => { const tr = e.target.closest('#dealsT tr[data-id]'); if (tr) Shell.openClient(tr.dataset.id); });
$('#copyBrief').onclick = async () => { const m = CUR, t = `PULSE BRIEF — ${m.P.label}\nWon ${inr(m.revenue)} from ${m.won.length} deals${m.target ? ` (${Math.round(m.revenue / m.target * 100)}% of target)` : ''}. New leads ${m.leads.length}. Open pipeline ${inr(m.openV)}; ${inr(m.deals.reduce((a, d) => a + d.val, 0))} at risk.\n\n` + m.gaps.map((g, i) => `${i + 1}. ${g.t}: ${fv(g, g.act)} (target ${fv(g, g.tgt)}), ${inr(g.risk)} at risk\n   ${g.why}\n${g.fix.map(f => '   [ ] ' + f).join('\n')}`).join('\n\n') + (m.deals.length ? '\n\nDeals at risk:\n' + m.deals.sort((a, b) => b.val - a.val).slice(0, 10).map(d => `- ${d.deal} (${d.stage}, ${inr(d.val)}): ${d.issue}`).join('\n') : ''); try { await navigator.clipboard.writeText(t); Shell.toast('Brief copied'); } catch (e) { Shell.toast('Copy blocked by browser'); } };
$('#toGaps').onclick = () => $('#gapsSec').scrollIntoView({ behavior: 'smooth' });
(function () { const h = new Date().getHours(), me = S.state.settings.owner || ''; $('#greet').textContent = (h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (me ? ', ' + me : ''); })();

Shell.init({ page: 'analytics', render: () => { pill(); render(); } });
})();
