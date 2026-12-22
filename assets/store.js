/* Pulse CRM — data layer.
   Everything lives in localStorage for now (one browser). The shape matches docs/JARVIS_API.md,
   so the same calls can move to a server later without touching the pages. */
(function () {
  'use strict';
  const KEY = 'pulse.crm.v1', DAY = 864e5, HOUR = 36e5;

  const STATUSES = [
    { k: 'new', n: 'New', ki: 'ki2', dot: '#2f8fe0', d: 'Just added' },
    { k: 'notcontacted', n: 'Not contacted', ki: 'ki4', dot: '#c98a00', d: 'Still to call' },
    { k: 'contacted', n: 'Contacted', ki: 'ki0', dot: '#5b4bff', d: 'Spoke to them' },
    { k: 'accepted', n: 'Accepted', ki: 'ki1', dot: '#0f9f67', d: 'Said yes' },
    { k: 'rejected', n: 'Rejected', ki: 'ki5', dot: '#e8375f', d: 'Closed for good' },
    { k: 'followup', n: 'Follow up', ki: 'ki3', dot: '#e0532d', d: 'Call them back' },
    { k: 'meeting', n: 'Meeting booked', ki: 'ki7', dot: '#0b8798', d: 'Date is fixed' }];
  /* names used before the redesign: old backups and Jarvis may still send them */
  const ALIAS = { quoted: 'followup', negotiating: 'followup', won: 'accepted', lost: 'rejected' };
  const norm = k => (Object.prototype.hasOwnProperty.call(ALIAS, k) ? ALIAS[k] : k);
  const closed = k => k === 'accepted' || k === 'rejected';   // no follow-ups for these
  const texts = ch => ch === 'WhatsApp' || ch === 'Email';   // the only things Jarvis may do; calls and visits are always yours
  const dated = k => k === 'followup' || k === 'meeting';   // these carry a date
  const spoke = k => ['contacted', 'accepted', 'rejected', 'followup', 'meeting'].includes(k);   // reaching one of these means a call was made
  const ORDER = Object.fromEntries(STATUSES.map((s, i) => [s.k, i]));
  const LISTS = {
    categories: ['Fitness', 'Healthcare', 'Food & café', 'Restaurant', 'Retail', 'Beauty & salon', 'Education', 'Real estate', 'Other'],
    services: ['Website', 'Mobile app', 'Website + app', 'Branding', 'SEO / ads', 'Maintenance'],
    sources: ['Referral', 'WhatsApp', 'Instagram', 'Website form', 'Walk-in', 'Cold outreach', 'Jarvis'],
    channels: ['Call', 'WhatsApp', 'Email', 'Visit', 'Meeting']
  };

  /* ---------- helpers ---------- */
  /* digits with country code, for tel: and wa.me links. Indian numbers are often saved as 98… or 098… */
  const dial = p => { let d = String(p || '').replace(/\D/g, ''); if (!/^\s*\+/.test(String(p || ''))) { d = d.replace(/^0+/, ''); if (d.length === 10) d = '91' + d; } return d.length >= 8 ? d : ''; };
  const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const at = (d, h, m = 0) => { const x = new Date(); x.setHours(h, m, 0, 0); return x.getTime() + d * DAY; };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = n => { n = Math.round(+n || 0); const a = Math.abs(n), s = n < 0 ? '−' : ''; if (a >= 1e7) return s + '₹' + (a / 1e7).toFixed(2) + ' Cr'; if (a >= 1e5) return s + '₹' + (a / 1e5).toFixed(2) + ' L'; return s + '₹' + a.toLocaleString('en-IN'); };
  const inrFull = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
  const time = t => new Date(t).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  const date = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  function when(t) {
    const n = Date.now();
    if (sameDay(t, n)) return 'today ' + time(t);
    if (sameDay(t, n + DAY)) return 'tomorrow ' + time(t);
    if (sameDay(t, n - DAY)) return 'yesterday ' + time(t);
    return date(t) + ' ' + time(t);
  }
  function rel(t) {
    const d = t - Date.now(), a = Math.abs(d), f = d >= 0;
    if (a < 60e3) return f ? 'now' : 'just now';
    if (a < HOUR) { const m = Math.round(a / 60e3); return f ? 'in ' + m + ' min' : m + ' min ago'; }
    if (a < DAY) { const h = Math.round(a / HOUR); return f ? 'in ' + h + ' h' : h + ' h ago'; }
    const dd = Math.round(a / DAY); return f ? 'in ' + dd + ' d' : dd + ' d ago';
  }

  function defaults() {
    return {
      owner: 'Harshavardhan', target: 0,
      valuation: { low: 50000, high: 60000, target: 1000000, by: '2027-01-31' },
      statsFrom: Date.UTC(2026, 11, 22, 10, 0),   // analytics count from here; everything earlier is left out
      jarvis: {
        linked: true, number: '', lastSync: null, cadence: '2d', language: 'English + Kannada',
        quietFrom: 21, quietTo: 9, askAbove: 50000,
        perms: { read: true, followups: true, log: true, leads: true }
      },
      notify: { browser: false }
    };
  }

  function blank() { return { v: 1, schema: 3, clients: [], followups: [], activity: [], calls: [], undo: null, approvals: [], read: {}, notified: {}, settings: defaults() }; }

  /* ---------- state ---------- */
  const IS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
  const CACHE = 'pulse.cache.v2';
  let S;
  function load() {
    if (IS_BROWSER && !S) { try { S = JSON.parse(localStorage.getItem(CACHE)); } catch (e) { S = null; } }
    if (!S || S.v !== 1) S = blank();
    normalize();
  }
  function normalize() {
    const d = defaults();
    S.settings = Object.assign(d, S.settings || {});
    S.settings.jarvis = Object.assign(defaults().jarvis, S.settings.jarvis || {});
    S.settings.jarvis.perms = Object.assign(defaults().jarvis.perms, S.settings.jarvis.perms || {});
    S.read = S.read || {}; S.notified = S.notified || {}; S.approvals = S.approvals || []; S.calls = S.calls || [];
    if (!(S.schema >= 2)) migrate();
    if (S.schema === 2) { S.followups.forEach(f => { if (!f.done && f.owner === 'jarvis' && !texts(f.channel)) f.owner = 'me'; }); S.schema = 3; }
  }
  /* Old stages → the six statuses. Clients that are closed lose their open follow-ups. */
  function migrate() {
    const shut = {};
    S.clients.forEach(c => {
      c.status = ORDER[norm(c.status)] != null ? norm(c.status) : 'new'; shut[c.id] = closed(c.status);
      (c.history = c.history || []).forEach(h => { h.from = norm(h.from); h.to = norm(h.to); });
    });
    S.followups.forEach(f => { if (!f.done && shut[f.clientId]) closeFu(f, 'Closed: client no longer needs follow-up'); });
    S.approvals.forEach(a => { if (a.action) a.action.to = norm(a.action.to); });
    S.schema = 2;
  }
  function closeFu(f, why) { f.done = true; f.doneAt = Date.now(); f.outcome = why; f.doneBy = f.owner; f.closed = true; }
  function persist() { if (!IS_BROWSER) return; try { localStorage.setItem(CACHE, JSON.stringify(S)); } catch (e) { console.warn('Could not save', e); } }
  const subs = new Set();
  function emit() { persist(); subs.forEach(f => { try { f(); } catch (e) { console.error(e); } }); }
  load();

  /* ---------- reads ---------- */
  const client = id => S.clients.find(c => c.id === id);
  const clients = () => S.clients.slice();
  function followups(q = {}) {
    return S.followups.filter(f => (q.clientId ? f.clientId === q.clientId : true) && (q.owner ? f.owner === q.owner : true) &&
      (q.done == null ? true : f.done === q.done) && client(f.clientId)).sort((a, b) => a.due - b.due);
  }
  const nextFollowup = id => followups({ clientId: id, done: false })[0] || null;
  const activity = id => S.activity.filter(a => !id || a.clientId === id).sort((a, b) => b.at - a.at);

  /* ---------- writes ---------- */
  function log(clientId, by, type, text) { S.activity.push({ id: uid('a'), clientId, at: Date.now(), by, type, text }); }
  function touch(c) { c.updatedAt = Date.now(); }

  function addClient(d, first) {
    const st0 = ORDER[norm(d.status)] != null ? norm(d.status) : 'new';
    const c = {
      id: d.id || uid('c'), name: (d.name || '').trim() || 'Untitled client', contact: d.contact || '', phone: d.phone || '', email: d.email || '',
      category: d.category || 'Other', service: d.service || 'Website', value: Math.max(0, +d.value || 0), source: d.source || 'Referral',
      status: st0, createdAt: Date.now(), updatedAt: Date.now(), wonAt: st0 === 'accepted' ? Date.now() : null,
      notes: d.notes || '', history: [{ at: Date.now(), from: null, to: st0, by: d.by || 'me' }]
    };
    S.clients.push(c);
    log(c.id, d.by || 'me', 'created', d.by === 'jarvis' ? 'Jarvis created this lead.' : 'Client added.');
    if (d.called && d.by !== 'jarvis') S.calls.push({ clientId: c.id, at: Date.now(), k: spoke(st0) ? st0 : 'notcontacted', f: 0 });
    if (first && first.due && !closed(st0)) addFollowup(Object.assign({ clientId: c.id }, first), true);
    emit(); return c;
  }
  function updateClient(id, patch, by = 'me') {
    const c = client(id); if (!c) return;
    ['name', 'contact', 'phone', 'email', 'category', 'service', 'source', 'notes', 'lostReason'].forEach(k => { if (k in patch) c[k] = patch[k]; });
    if ('value' in patch) c.value = Math.max(0, +patch.value || 0);
    touch(c); emit();
  }
  /* ---------- calls ----------
     S.calls: one entry per call you made { clientId, at, k: result, f: 1 when it was a follow-up call, off: 1 when you took it out of the count }. */
  const callsToday = all => S.calls.filter(x => (all || !x.off) && sameDay(x.at, Date.now()));
  /* list: [[clientId, at], …]. Takes calls out of the count, or puts them back. Clients don't change. */
  function countCalls(list, on) {
    if (!Array.isArray(list)) return;
    list.forEach(([id, at]) => {   // the server's time for a call can differ slightly from the browser's
      const x = S.calls.filter(x => x.clientId === id && !x.off !== !!on && Math.abs(x.at - at) < 60000).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0];
      if (x) { if (on) delete x.off; else x.off = 1; }
    });
    S.undo = null; emit();
  }
  /* the server runs in UTC, so "today" for a write comes from the browser (o.day = local midnight) */
  const dayStart = o => (o && +o.day) || new Date().setHours(0, 0, 0, 0);
  const openFus = id => S.followups.filter(f => f.clientId === id && !f.done);
  function remember(c, token) {
    S.undo = token ? { token, clientId: c.id, client: JSON.parse(JSON.stringify(c)), followups: JSON.parse(JSON.stringify(S.followups.filter(f => f.clientId === c.id))), calls: JSON.parse(JSON.stringify(S.calls.filter(x => x.clientId === c.id))), acts: S.activity.filter(a => a.clientId === c.id).map(a => a.id) } : null;
  }
  function undoLast(token) {
    const u = S.undo; if (!u || !token || u.token !== token) return;
    const i = S.clients.findIndex(c => c.id === u.clientId); if (i < 0) return;
    S.clients[i] = u.client;
    S.followups = S.followups.filter(f => f.clientId !== u.clientId).concat(u.followups);
    S.calls = S.calls.filter(x => x.clientId !== u.clientId).concat(u.calls);
    S.activity = S.activity.filter(a => a.clientId !== u.clientId || u.acts.includes(a.id));
    S.undo = null; emit();
  }
  function move(c, to, by) {
    if (c.status === to) return;
    const from = c.status;
    c.history.push({ at: Date.now(), from, to, by }); c.status = to;
    if (to === 'accepted') c.wonAt = Date.now();
    log(c.id, by, 'status', `Status: ${name(from)} → ${name(to)}.`);
  }
  /* one date per client: a new date replaces whatever was planned, no date just clears it */
  function plan(c, o, by) {
    openFus(c.id).forEach(f => closeFu(f, 'Replaced by a new date'));
    const meet = c.status === 'meeting';
    if (+o.due) addFollowup({ clientId: c.id, due: +o.due, channel: meet ? 'Meeting' : o.channel === 'Meeting' ? 'Call' : o.channel || 'Call', owner: meet ? 'me' : o.owner, note: o.note || '', by }, true);
  }
  /* The result of a call: 'noanswer' or a status. Always counts as one call. o: { due, day, token } */
  function logCall(id, result, o = {}) {
    const c = client(id); if (!c) return { ok: false };
    const to = norm(result);
    if (to !== 'noanswer' && !spoke(to)) return { ok: false };
    remember(c, o.token);
    S.calls.push({ clientId: id, at: Date.now(), k: to === 'noanswer' ? 'notcontacted' : to, f: c.status === 'followup' || openFus(id).length ? 1 : 0 });
    log(id, 'me', 'call', to === 'noanswer' ? 'Called: no answer.' : `Called: ${name(to).toLowerCase()}.`);
    if (to === 'noanswer') { if (c.status === 'new') move(c, 'notcontacted', 'me'); }
    else {
      move(c, to, 'me');
      if (dated(to)) plan(c, o, 'me'); else openFus(id).forEach(f => closeFu(f, 'Called: ' + name(to).toLowerCase()));
    }
    touch(c); emit(); return { ok: true };
  }
  /* by: 'me' | 'jarvis'. Accepted and Rejected are always yours; Jarvis asks first above the deal limit. */
  function setStatus(id, to, by = 'me', o = {}) {
    to = norm(to); o = o || {};
    const c = client(id); if (!c || ORDER[to] == null || (c.status === to && !dated(to))) return { ok: false };
    if (by === 'jarvis') {
      if (c.status === to) return { ok: false };
      if (closed(to)) return { ok: false, reason: 'Only you can mark a client Accepted or Rejected.' };
      if (to === 'meeting') return { ok: false, reason: 'Only you can book a meeting. Send a handover with the time they asked for.' };
      if (closed(c.status)) return { ok: false, reason: `${c.name} is ${name(c.status)}. Only you can reopen it.` };
      if (c.value > S.settings.jarvis.askAbove && to === 'followup') {
        S.approvals.push({ id: uid('p'), clientId: id, at: Date.now(), state: 'pending', by: 'jarvis', action: { type: 'status', to }, text: `Jarvis wants to move ${c.name} (${inrFull(c.value)}) to ${name(to)}.` });
        emit(); return { ok: false, pending: true };
      }
    } else {
      remember(c, o.token);
      /* moving a client you spoke to counts as a call, once per client per day */
      if (c.status !== to && spoke(to) && o.owner !== 'jarvis') {
        const x = S.calls.filter(x => x.clientId === id && !x.off && x.at >= dayStart(o)).pop();
        if (x) x.k = to; else S.calls.push({ clientId: id, at: Date.now(), k: to, f: c.status === 'followup' || openFus(id).length ? 1 : 0 });
      }
    }
    move(c, to, by);
    if (dated(to)) { if (by !== 'jarvis' && 'due' in o) plan(c, o, by); }
    else openFus(id).forEach(f => closeFu(f, 'Closed: moved to ' + name(to)));
    touch(c); emit(); return { ok: true };
  }
  /* open clients that have a planned follow-up but are not in Follow up yet */
  const strays = () => { const p = {}; S.followups.forEach(f => { if (!f.done) p[f.clientId] = 1; }); return S.clients.filter(c => p[c.id] && !dated(c.status) && !closed(c.status)); };
  function adoptFollowups() {
    const l = strays();
    l.forEach(c => { c.history.push({ at: Date.now(), from: c.status, to: 'followup', by: 'me', auto: true }); c.status = 'followup'; });
    S.undo = null; emit(); return { ok: true, n: l.length };
  }
  function deleteClient(id) {
    S.clients = S.clients.filter(c => c.id !== id);
    S.followups = S.followups.filter(f => f.clientId !== id);
    S.activity = S.activity.filter(a => a.clientId !== id);
    S.approvals = S.approvals.filter(a => a.clientId !== id);
    S.calls = S.calls.filter(a => a.clientId !== id);
    emit();
  }
  /* Keeps Jarvis out of quiet hours: a Jarvis follow-up inside them moves to the next morning. */
  function respectQuiet(due) {
    const j = S.settings.jarvis, d = new Date(due), h = d.getHours() + d.getMinutes() / 60;
    const inQuiet = j.quietFrom > j.quietTo ? (h >= j.quietFrom || h < j.quietTo) : (h >= j.quietFrom && h < j.quietTo);
    if (!inQuiet) return due;
    if (h >= j.quietFrom && j.quietFrom > j.quietTo) d.setDate(d.getDate() + 1);
    d.setHours(j.quietTo, 0, 0, 0); return d.getTime();
  }
  function addFollowup(d, silent) {
    const c = client(d.clientId);
    if (!c || closed(c.status)) return null;   // accepted and rejected clients are never followed up
    const owner = d.owner === 'jarvis' && texts(d.channel) ? 'jarvis' : 'me';
    let due = +d.due || Date.now() + HOUR;
    const moved = owner === 'jarvis' && respectQuiet(due) !== due;
    if (moved) due = respectQuiet(due);
    const f = { id: d.id || uid('f'), clientId: d.clientId, due, channel: d.channel || 'Call', owner, note: d.note || '', done: false, doneAt: null, outcome: '', doneBy: null, createdAt: Date.now() };
    S.followups.push(f);
    log(d.clientId, d.by || 'me', 'followup', `${f.channel} planned for ${when(due)}${owner === 'jarvis' ? ', assigned to Jarvis' : ''}${moved ? ' (moved out of quiet hours)' : ''}.`);
    /* a client with a meeting booked stays there when a call is planned as well */
    const to = f.channel === 'Meeting' ? 'meeting' : c.status === 'meeting' && openFus(c.id).some(x => x.channel === 'Meeting') ? 'meeting' : 'followup';
    if (c.status !== to && !(d.by === 'jarvis' && c.value > S.settings.jarvis.askAbove)) { move(c, to, d.by || 'me'); touch(c); }
    if (!silent) emit();
    return f;
  }
  function completeFollowup(id, outcome = '', by = 'me', o = {}) {
    const f = S.followups.find(x => x.id === id); if (!f || f.done) return;
    f.done = true; f.doneAt = Date.now(); f.outcome = outcome; f.doneBy = by;
    if (by === 'me' && f.channel === 'Call' && client(f.clientId) && !S.calls.some(x => x.clientId === f.clientId && !x.off && x.at >= dayStart(o)))
      S.calls.push({ clientId: f.clientId, at: Date.now(), k: spoke(client(f.clientId).status) ? client(f.clientId).status : 'contacted', f: 1 });
    log(f.clientId, by, f.channel === 'Call' ? 'call' : 'message', `${f.channel} done${outcome ? ': ' + outcome : '.'}`);
    emit();
  }
  /* to Jarvis: becomes a message. Back to you: becomes a call. */
  function reassign(id, owner, channel) {
    const f = S.followups.find(x => x.id === id); if (!f || f.done || f.channel === 'Meeting') return;   // meetings are always yours
    f.owner = owner === 'jarvis' ? 'jarvis' : 'me';
    if (f.owner === 'jarvis') { f.channel = texts(channel) ? channel : texts(f.channel) ? f.channel : 'WhatsApp'; f.due = respectQuiet(f.due); }
    else f.channel = 'Call';
    log(f.clientId, 'me', 'followup', f.owner === 'jarvis' ? `${f.channel} on ${when(f.due)} handed to Jarvis.` : `You took over: call ${when(f.due)}.`);
    emit();
  }
  function removeFollowup(id) { S.followups = S.followups.filter(f => f.id !== id); emit(); }
  function decide(approvalId, yes) {
    const a = S.approvals.find(x => x.id === approvalId); if (!a || a.state !== 'pending') return;
    a.state = yes ? 'approved' : 'declined'; a.decidedAt = Date.now();
    const c = client(a.clientId);
    if (yes && c && a.action.type === 'status') { move(c, norm(a.action.to), 'jarvis'); touch(c); }
    if (c) log(c.id, 'me', 'approval', `${yes ? 'Approved' : 'Declined'}: ${a.text}`);
    emit();
  }
  /* setSetting('jarvis.perms.read', true) */
  function setSetting(path, val) {
    const k = String(path).split('.'); let o = S.settings;
    for (let i = 0; i < k.length - 1; i++) { if (!o[k[i]] || typeof o[k[i]] !== 'object') return; o = o[k[i]]; }
    if (!(k[k.length - 1] in o)) return;
    o[k[k.length - 1]] = val; emit();
  }
  function markRead(ids) { (ids || alerts().map(a => a.id)).forEach(i => S.read[i] = 1); emit(); }

  /* ---------- alerts ---------- */
  function alerts() {
    const t = Date.now(), out = [];
    S.approvals.filter(a => a.state === 'pending').forEach(a => { const c = client(a.clientId); if (c) out.push({ id: 'ap_' + a.id, kind: 'neg', tag: 'Needs you', at: a.at, clientId: c.id, approval: a.id, text: esc(a.text) }); });
    S.followups.filter(f => !f.done).forEach(f => {
      const c = client(f.clientId); if (!c || closed(c.status)) return;
      const who = f.owner === 'jarvis' ? ' Jarvis has it.' : '';
      if (f.due < t) out.push({ id: 'od_' + f.id, kind: 'neg', tag: 'Overdue', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} was due ${rel(f.due)}.${who}` });
      else if (f.due - t < HOUR) out.push({ id: 'ds_' + f.id, kind: 'warn', tag: 'Due soon', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} ${rel(f.due)}.${who}` });
    });
    S.clients.filter(c => t - c.createdAt < DAY && c.status === 'new').forEach(c => out.push({ id: 'nl_' + c.id, kind: 'warn', tag: 'New lead', at: c.createdAt, clientId: c.id, text: `<b>${esc(c.name)}</b>, ${esc(c.category)}, ${inr(c.value)}. Not called yet.` }));
    S.activity.filter(a => a.by === 'jarvis' && t - a.at < DAY && a.type !== 'created').forEach(a => { const c = client(a.clientId); if (c) out.push({ id: 'jv_' + a.id, kind: 'pos', tag: 'Jarvis', at: a.at, clientId: c.id, text: `<b>${esc(c.name)}</b>: ${esc(a.text)}` }); });
    const rank = { 'Needs you': 0, Overdue: 1, 'Due soon': 2, 'New lead': 3, Jarvis: 4 };
    return out.sort((a, b) => rank[a.tag] - rank[b.tag] || b.at - a.at).map(a => Object.assign(a, { read: !!S.read[a.id] }));
  }

  /* ---------- numbers ---------- */
  function stats() {
    const by = Object.fromEntries(STATUSES.map(s => [s.k, 0]));
    S.clients.forEach(c => { by[c.status]++; });
    const from = S.settings.statsFrom || 0, moves = Object.fromEntries(STATUSES.map(s => [s.k, 0]));
    S.clients.forEach(c => c.history.forEach(h => { if (h.at >= from && !h.auto && h.to in moves) moves[h.to]++; }));
    return { total: S.clients.length, by, moves, calls: S.calls.filter(x => !x.off && x.at >= from).length };
  }
  /* Who to call now: follow-ups due today or earlier (a meeting shows up once its time has passed, to ask how it went), then new, then not contacted. "No answer" goes to the end. */
  function callQueue() {
    const now = Date.now(), end = new Date().setHours(23, 59, 59, 999), next = {}, tried = {};
    S.followups.forEach(f => { if (!f.done && (!next[f.clientId] || f.due < next[f.clientId].due)) next[f.clientId] = f; });
    S.calls.forEach(x => { if (sameDay(x.at, now) && x.k === 'notcontacted') tried[x.clientId] = x.at; });
    return S.clients.filter(c => !closed(c.status)).map(c => ({ c, f: next[c.id] || null }))
      .filter(q => (q.f ? q.f.owner === 'me' && q.f.due <= (q.f.channel === 'Meeting' ? now : end) : q.c.status === 'new' || q.c.status === 'notcontacted'))
      .sort((a, b) => (tried[a.c.id] || 0) - (tried[b.c.id] || 0) || (a.f ? 0 : 1) - (b.f ? 0 : 1) || (a.f ? a.f.due - b.f.due : ORDER[a.c.status] - ORDER[b.c.status] || b.c.createdAt - a.c.createdAt));
  }

  /* ---------- Jarvis bridge ----------
     queue(): what Jarvis should do next.  apply(payload): what Jarvis did.
     Same JSON as the future HTTP API (docs/JARVIS_API.md). */
  function jarvisQueue() {
    const p = S.settings.jarvis.perms, now = Date.now(), awake = respectQuiet(now) === now;
    if (!p.followups) return [];
    return followups({ owner: 'jarvis', done: false }).filter(f => texts(f.channel) && !closed(client(f.clientId).status)).map(f => {
      const c = client(f.clientId);
      return { followupId: f.id, due: new Date(f.due).toISOString(), dueNow: awake && f.due <= now, channel: f.channel, note: f.note,
        client: { id: c.id, name: c.name, contact: c.contact, phone: p.read ? c.phone : undefined, whatsapp: p.read ? dial(c.phone) : undefined, email: p.read ? c.email : undefined, service: c.service, category: c.category, status: c.status, value: c.value } };
    });
  }
  function jarvisApply(payload) {
    const j = S.settings.jarvis, res = { results: 0, leads: 0, skipped: [] };
    if (!j.linked) { res.skipped.push('Jarvis is unlinked. Nothing applied.'); return res; }
    (payload.results || []).forEach(r => {
      const f = S.followups.find(x => x.id === r.followupId);
      if (!f) return res.skipped.push(`No follow-up ${r.followupId}`);
      if (f.owner !== 'jarvis') return res.skipped.push(`${r.followupId} is not assigned to Jarvis`);
      if (!j.perms.log) return res.skipped.push('Logging calls is switched off');
      if (!f.done) { f.done = true; f.doneAt = Date.now(); f.outcome = r.outcome || ''; f.doneBy = 'jarvis'; }
      log(f.clientId, 'jarvis', f.channel === 'Call' ? 'call' : 'message', r.summary || r.outcome || `${f.channel} done.`);
      if (r.status) { const s = setStatus(f.clientId, r.status, 'jarvis'); if (s.reason) res.skipped.push(s.reason); }
      if (r.next && r.next.due && j.perms.followups) { const nf = addFollowup({ clientId: f.clientId, due: Date.parse(r.next.due), channel: r.next.channel === 'Meeting' ? 'Call' : r.next.channel, note: r.next.note, owner: 'me', by: 'jarvis' }, true); if (!nf) res.skipped.push(`${r.followupId}: client is closed, no new follow-up planned`); }
      if (r.handover) {
        const c = client(f.clientId), why = String(r.handover).slice(0, 300);
        if (c && closed(c.status)) res.skipped.push(`${r.followupId}: client is closed, no call added`);
        else { const had = openFus(f.clientId).find(x => x.owner === 'me' && x.channel !== 'Meeting'); if (had) { had.due = Math.min(had.due, Date.now()); had.channel = 'Call'; had.note = 'From Jarvis: ' + why; log(f.clientId, 'jarvis', 'followup', 'Needs you: ' + why); } else addFollowup({ clientId: f.clientId, due: Date.now(), channel: 'Call', owner: 'me', note: 'From Jarvis: ' + why, by: 'jarvis' }, true); }
      }
      res.results++;
    });
    (payload.leads || []).forEach(l => {
      if (!j.perms.leads) return res.skipped.push('Creating leads is switched off');
      addClient(Object.assign({}, l, { status: 'new', called: false, source: l.source || 'Jarvis', by: 'jarvis' }), l.next ? { due: Date.parse(l.next.due), channel: l.next.channel, note: l.next.note, owner: 'me' } : null);
      res.leads++;
    });
    j.lastSync = Date.now();
    emit(); return res;
  }

  /* ---------- import from a previous CRM ----------
     rows: [{ name, contact, phone, email, category, service, value, source, status, createdAt, wonAt,
              lastContactAt, lastContactNote, notes, next: { due, channel, note, owner } }]
     mode: 'skip' (keep existing, ignore duplicates) | 'update' (fill in existing clients) */
  /* Same phone = same client. Same name counts only when one of the two has no phone (branches share names). */
  function dupFinder() {
    const digits = p => { const d = String(p || '').replace(/\D/g, '').slice(-10); return d.length >= 8 ? d : ''; };
    const byPhone = new Map(), byName = new Map();
    const add = c => { const d = digits(c.phone), n = c.name.toLowerCase(); if (d) byPhone.set(d, c); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(c); };
    S.clients.forEach(add);
    return { add, find: (name, phone) => { const d = digits(phone); return (d && byPhone.get(d)) || (byName.get(name.toLowerCase()) || []).find(c => !d || !digits(c.phone)); } };
  }
  function importClients(rows, mode) {
    const out = { added: 0, updated: 0, skipped: 0 };
    if (!Array.isArray(rows)) return out;
    const str = (v, n = 300) => (v == null ? '' : String(v)).trim().slice(0, n);
    const num = v => { const t = +v; return isFinite(t) && t > 0 ? t : null; };
    const dups = dupFinder();
    rows.slice(0, 20000).forEach(r => {
      const name = str(r.name, 160); if (!name) { out.skipped++; return; }
      const dup = dups.find(name, str(r.phone, 40));
      const status = ORDER[norm(r.status)] != null ? norm(r.status) : 'new';
      const created = Math.min(num(r.createdAt) || Date.now(), Date.now());
      const fields = { contact: str(r.contact, 120), phone: str(r.phone, 40), email: str(r.email, 160), category: str(r.category, 80), service: str(r.service, 80), source: str(r.source, 80) };
      if (dup) {
        if (mode !== 'update') { out.skipped++; return; }
        Object.keys(fields).forEach(k => { if (fields[k]) dup[k] = fields[k]; });
        if (num(r.value)) dup.value = Math.round(num(r.value));
        if (r.notes) dup.notes = (dup.notes ? dup.notes + '\n' : '') + str(r.notes, 4000);
        if (r.status && ORDER[norm(r.status)] != null && dup.status !== status) { dup.history.push({ at: Date.now(), from: dup.status, to: status, by: 'me' }); dup.status = status; if (closed(status)) openFus(dup.id).forEach(f => closeFu(f, 'Closed: moved to ' + name(status))); }
        importExtras(dup, r); dup.updatedAt = Date.now(); out.updated++; return;
      }
      const c = Object.assign({ id: uid('c'), name, value: Math.round(num(r.value) || 0), status, createdAt: created,
        updatedAt: Math.max(created, num(r.lastContactAt) || 0) || created, wonAt: status === 'accepted' ? (num(r.wonAt) || num(r.lastContactAt) || created) : null,
        notes: str(r.notes, 4000), imported: true, history: [{ at: created, from: null, to: status, by: 'me' }] }, fields);
      if (!c.category) c.category = 'Other'; if (!c.service) c.service = 'Website'; if (!c.source) c.source = 'Imported';
      S.clients.push(c);
      S.activity.push({ id: uid('a'), clientId: c.id, at: created, by: 'me', type: 'created', text: 'Imported from a file' + (status !== 'new' ? ' as ' + name_(status) : '') + '.' });
      importExtras(c, r);
      dups.add(c);
      out.added++;
    });
    function importExtras(c, r) {
      if (num(r.lastContactAt)) S.activity.push({ id: uid('a'), clientId: c.id, at: Math.min(num(r.lastContactAt), Date.now()), by: 'me', type: 'note', text: r.lastContactNote ? 'Last contact: ' + str(r.lastContactNote, 1000) : 'Last contact (from previous CRM).' });
      const n = r.next || {};
      if (num(n.due) && !closed(c.status)) {
        if (!dated(c.status)) { c.history.push({ at: Date.now(), from: c.status, to: 'followup', by: 'me', auto: true }); c.status = 'followup'; }
        S.followups.push({ id: uid('f'), clientId: c.id, due: num(n.due), channel: c.status === 'meeting' ? 'Meeting' : LISTS.channels.includes(n.channel) && n.channel !== 'Meeting' ? n.channel : 'Call', owner: c.status !== 'meeting' && n.owner === 'jarvis' && texts(n.channel) ? 'jarvis' : 'me', note: str(n.note, 500), done: false, doneAt: null, outcome: '', doneBy: null, createdAt: Date.now() });
      }
    }
    if (out.added || out.updated) emit();
    return out;
  }
  const name_ = k => (STATUSES.find(s => s.k === k) || { n: k }).n;

  function exportAll() { return JSON.stringify(S, null, 2); }
  function importAll(json) { const d = typeof json === 'string' ? JSON.parse(json) : json; if (!d || d.v !== 1 || !Array.isArray(d.clients)) throw new Error('Not a Pulse CRM export'); const keep = S.settings; S = d; if (!S.settings) S.settings = keep; normalize(); emit(); }
  function reset() { const keep = S.settings; S = blank(); S.settings = keep; normalize(); emit(); }

  const name = k => (STATUSES.find(s => s.k === k) || { n: k || '—' }).n;

  /* ---------- operations: the only way state changes. Same code runs in the browser and on the server. ---------- */
  const OPS = { logCall, undoLast, countCalls, adoptFollowups, addClient, updateClient, setStatus, deleteClient, addFollowup, completeFollowup, reassign, removeFollowup, decide, setSetting, markRead, jarvisApply, importAll, reset, importClients };
  function applyOp(nm, args) {
    if (!Object.prototype.hasOwnProperty.call(OPS, nm)) throw new Error('Unknown operation ' + nm);
    return OPS[nm].apply(null, Array.isArray(args) ? args : []);
  }

  const Store = {
    STATUSES, ORDER, LISTS, closed, spoke, texts, dated, dupFinder, dial, strays, callQueue, callsToday, DAY, HOUR, esc, inr, inrFull, time, date, when, rel, sameDay, name,
    get state() { return S; }, on: f => (subs.add(f), () => subs.delete(f)),
    client, clients, followups, nextFollowup, activity, alerts, stats,
    jarvis: { queue: jarvisQueue }, exportAll, blank,
    applyOp, OPS: Object.keys(OPS),
    _set(state) { S = state; normalize(); },
    mode: 'local', onError: null
  };

  /* ---------- browser: optimistic local apply, then the server's copy wins ---------- */
  let version = -1, chain = Promise.resolve(), pending = 0;
  function remoteCall(nm, args) {
    pending++;
    chain = chain.then(() => fetch('/api/op', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm, args }) }))
      .then(r => { if (r.status === 401) { location.href = '/login'; throw new Error('Signed out'); } return r.json().then(j => { if (!r.ok) throw new Error(j.error || 'Save failed'); return j; }); })
      .then(j => { pending--; version = j.version; if (!pending) { S = j.state; normalize(); emit(); } })
      .catch(e => { pending--; if (Store.onError) Store.onError('Not saved: ' + e.message); if (!pending) pull(true); });
  }
  function wrap(nm, prep) {
    return function () {
      const args = [].slice.call(arguments);
      const out = OPS[nm].apply(null, args);
      if (Store.mode === 'remote') remoteCall(nm, prep ? prep(args, out) : args);
      return out;
    };
  }
  Object.keys(OPS).forEach(nm => { Store[nm] = wrap(nm); });
  Store.addClient = wrap('addClient', (a, c) => { const d = Object.assign({}, a[0], { id: c.id }); return [d, a[1] || null]; });
  Store.addFollowup = wrap('addFollowup', (a, f) => [f ? Object.assign({}, a[0], { id: f.id }) : a[0], a[1]]);
  Store.jarvis.apply = Store.jarvisApply;

  function pull(force) {
    if (pending && !force) return Promise.resolve();
    return fetch('/api/state' + (force ? '' : '?v=' + version), { credentials: 'same-origin', cache: 'no-store' }).then(r => {
      if (r.status === 401) { location.href = '/login'; return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(j => { Store.mode = 'remote'; if (j.same || pending) return; version = j.version; S = j.state; normalize(); emit(); });
    });
  }
  if (IS_BROWSER) {
    const local = location.protocol === 'file:' || /[?&]local\b/.test(location.search);
    Store.ready = local ? Promise.resolve(goLocal()) : pull(true).catch(() => goLocal());
    function goLocal() { Store.mode = 'local'; normalize(); emit(); }
    setInterval(() => { if (Store.mode === 'remote' && !document.hidden) pull(false).catch(() => {}); }, 20e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Store.mode === 'remote') pull(false).catch(() => {}); });
    window.Store = Store;
    /* For Jarvis or any script running in this browser: window.PulseCRM.jarvis.queue() / .apply({...}) */
    window.PulseCRM = Store;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})();
