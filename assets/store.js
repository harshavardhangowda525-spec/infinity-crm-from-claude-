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
  const off = (f, c) => c.status === 'rejected' || (c.status === 'accepted' && f.channel !== 'Meeting');   // a date that no longer counts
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
      notify: { browser: false },
      goal: 60,                                 // calls a day
      book: { days: [1, 2, 3, 4, 5, 6], from: 11, to: 18, len: 30, notice: 3 },   // 0 = Sunday; hours; minutes; hours from now
      leads: { refill: true, saved: [] },       // saved: [[area, type], …]
      pay: { how: 'upi', upi: '', name: '' },
      work: { links: [], prices: null },        // your public page: links to work, and prices once you saved them
      auto: {
        spread: false, perDay: 15, retry: true, retryDays: 2, retryMax: 4, morning: true, remind: true, missed: true,
        leads: true, projects: true, quotes: true, weekly: true, backup: true,
        series: true, seriesDays: [3, 7],      // days before message 2 and message 3
        lines: ['We are checking in about your website.', 'Would you like to see some websites we made for businesses like yours?', 'Is this still something you want to do? If now is not a good time, just tell us.'],
        write: true,                    // Pulse writes the follow-up line itself, from your note and past chats
        mode: 'tap', siteKey: ''        // mode: 'tap' = you press send in your own WhatsApp, 'auto' = official WhatsApp sends
      }
    };
  }

  function blank() { return { v: 1, schema: 3, clients: [], followups: [], activity: [], calls: [], undo: null, approvals: [], read: {}, notified: {}, projects: [], quotes: [], msgs: [], replies: [], hide: [], did: [], settings: defaults() }; }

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
    S.settings.auto = Object.assign(defaults().auto, S.settings.auto || {});
    ['book', 'leads', 'pay', 'work'].forEach(k => { S.settings[k] = Object.assign(defaults()[k], S.settings[k] || {}); });
    ['projects', 'quotes', 'msgs', 'replies', 'did', 'hide'].forEach(k => { S[k] = S[k] || []; });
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
  function emit() { sweep(); persist(); subs.forEach(f => { try { f(); } catch (e) { console.error(e); } }); }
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
    adoptReplies(c.id);
    if (first && first.due && !closed(st0)) addFollowup(Object.assign({ clientId: c.id }, first), true);
    emit(); return c;
  }
  function updateClient(id, patch, by = 'me') {
    const c = client(id); if (!c) return;
    ['name', 'contact', 'phone', 'email', 'category', 'service', 'source', 'notes', 'lostReason'].forEach(k => { if (k in patch) c[k] = patch[k]; });
    if ('value' in patch) { c.value = Math.max(0, +patch.value || 0); S.projects.forEach(p => { if (p.clientId === id && !p.total) p.total = Math.round(c.value); }); }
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
    S.undo = token ? { token, clientId: c.id, client: JSON.parse(JSON.stringify(c)), followups: JSON.parse(JSON.stringify(S.followups.filter(f => f.clientId === c.id))), calls: JSON.parse(JSON.stringify(S.calls.filter(x => x.clientId === c.id))), projects: JSON.parse(JSON.stringify(S.projects.filter(x => x.clientId === c.id))), msgs: S.msgs.filter(m => m.clientId === c.id).map(m => m.id), acts: S.activity.filter(a => a.clientId === c.id).map(a => a.id), open: S.replies.filter(r => r.clientId === c.id && !r.done).map(r => r.id) } : null;
  }
  function undoLast(token) {
    const u = S.undo; if (!u || !token || u.token !== token) return;
    const i = S.clients.findIndex(c => c.id === u.clientId); if (i < 0) return;
    S.clients[i] = u.client;
    S.followups = S.followups.filter(f => f.clientId !== u.clientId).concat(u.followups);
    S.calls = S.calls.filter(x => x.clientId !== u.clientId).concat(u.calls);
    S.activity = S.activity.filter(a => a.clientId !== u.clientId || u.acts.includes(a.id));
    if (u.projects) S.projects = S.projects.filter(x => x.clientId !== u.clientId).concat(u.projects);
    if (u.msgs) S.msgs = S.msgs.filter(m => m.clientId !== u.clientId || m.state !== 'ready' || u.msgs.includes(m.id));
    if (u.open) S.replies.forEach(r => { if (u.open.includes(r.id)) delete r.done; });
    S.undo = null; emit();
  }
  function move(c, to, by) {
    if (c.status === to) return;
    const from = c.status;
    c.history.push({ at: Date.now(), from, to, by }); c.status = to;
    if (to === 'accepted') { c.wonAt = Date.now(); if (S.settings.auto.projects) startProject(c); }
    else S.projects = S.projects.filter(p => p.clientId !== c.id || !p.auto || p.payments.length || p.stage);   // an untouched project goes when the client is no longer Accepted
    if (to !== 'notcontacted') { delete c.tries; delete c.retryAt; }
    log(c.id, by, 'status', `Status: ${name(from)} → ${name(to)}.`);
  }
  /* one date per client: a new date replaces whatever was planned, no date just clears it */
  function plan(c, o, by) {
    openFus(c.id).forEach(f => closeFu(f, 'Replaced by a new date'));
    const meet = c.status === 'meeting';
    if (+o.due) addFollowup({ clientId: c.id, id: o.fid, due: +o.due, channel: meet ? 'Meeting' : o.channel === 'Meeting' ? 'Call' : o.channel || 'Call', owner: meet ? 'me' : o.owner, send: !meet && o.send, note: o.note || '', memo: o.memo, ai: o.ai, by }, true);
  }
  /* did they pick up? c.up is the last call: 1 picked up, 0 no, 2 someone else did. c.met: you have spoken to them before.
     Not marked yet: read from the calls saved so far, or null when that does not tell. */
  function reach(c) {
    let v = c.up, met = !!c.met;
    if (v == null) {
      const T = ['contacted', 'accepted', 'meeting'], L = S.calls.filter(x => x.clientId === c.id && !x.off);
      if (T.includes(c.status) || L.some(x => T.includes(x.k))) v = 1; else if (c.tries || (L.length && L.every(x => x.k === 'notcontacted'))) v = 0; else return null;
    }
    return v === 1 ? { up: 1, go: 1, text: 'Picked up: continue' } : met ? { up: v, go: 1, text: 'Didn’t pick up last time. Spoke before: continue' } : { up: v, go: 0, text: (v === 2 ? 'Owner not reached' : 'Didn’t pick up') + ': pitch as new' };
  }
  function picked(c, v) { if (![0, 1, 2].includes(v)) return; const r = reach(c); if (v === 1 || (r && r.go)) c.met = 1; c.up = v; }
  /* set by hand on the client: also corrects a wrong tap */
  function setPicked(id, v) {
    const c = client(id); if (!c || ![0, 1].includes(v)) return;
    c.up = v; c.met = v;
    const x = S.calls.filter(x => x.clientId === id && !x.off).pop(); if (x && c.status === 'followup' && ['followup', 'notcontacted'].includes(x.k)) x.k = v ? 'followup' : 'notcontacted';
    touch(c); emit();
  }
  /* The result of a call: 'noanswer' or a status. Always counts as one call. o: { due, day, token } */
  function logCall(id, result, o = {}) {
    const c = client(id); if (!c) return { ok: false };
    const to = norm(result);
    if (to !== 'noanswer' && !spoke(to)) return { ok: false };
    remember(c, o.token);
    const miss = to === 'noanswer' || (to === 'followup' && o.up === 0);
    picked(c, miss ? 0 : to === 'followup' ? o.up : to === 'rejected' ? null : 1);
    S.calls.push({ clientId: id, at: Date.now(), k: miss ? 'notcontacted' : to, f: c.status === 'followup' || openFus(id).length ? 1 : 0 });
    log(id, 'me', 'call', miss ? 'Called: no answer.' : `Called: ${name(to).toLowerCase()}.`);
    if (to === 'noanswer') { if (c.status === 'new') move(c, 'notcontacted', 'me'); planRetry(c, o); }
    else {
      delete c.tries; delete c.retryAt;
      move(c, to, 'me');
      if (dated(to)) plan(c, o, 'me'); else openFus(id).forEach(f => closeFu(f, 'Called: ' + name(to).toLowerCase()));
    }
    touch(c); emit(); return { ok: true };
  }
  /* ---------- no answer: try again by itself ----------
     The next try is a few days later, at another time of day. After the last try Pulse asks you what to do. */
  const SLOTS = [[11, 30], [16, 30], [10, 30], [18, 0]];
  const workday = t => { const d = new Date(t); if (d.getDay() === 0) d.setDate(d.getDate() + 1); return d.getTime(); };   // no calls on Sunday
  const spent = c => (c.tries || 0) >= S.settings.auto.retryMax;
  function retryTime(c, day) {
    const A = S.settings.auto, h = new Date().getHours(), best = bestTime();
    let slot = SLOTS[(c.tries || 0) % SLOTS.length];
    if (best && (h < best.from || h >= best.to)) slot = [best.from, 30];
    else if (Math.abs(slot[0] - h) < 2) slot = SLOTS[((c.tries || 0) + 1) % SLOTS.length];
    const d = new Date(day); d.setDate(d.getDate() + A.retryDays); const w = new Date(workday(d.getTime())); w.setHours(slot[0], slot[1], 0, 0); return w.getTime();
  }
  function planRetry(c, o) {
    const A = S.settings.auto; if (!A.retry || closed(c.status) || c.status === 'meeting') return;
    c.tries = (c.tries || 0) + 1;
    if (A.missed && c.tries === 1) queueMsg('missed', c.id, {}, true);
    const f = openFus(c.id).find(f => f.owner === 'me' && f.channel === 'Call');
    delete c.retryAt;
    if (spent(c)) { if (f) closeFu(f, 'No answer ' + c.tries + ' times'); return; }
    const t = retryTime(c, dayStart(o));
    if (f) f.due = t; else c.retryAt = t;
    c.retrySet = Date.now();
    log(c.id, 'me', 'followup', `Pulse planned try ${c.tries + 1} for ${when(t)}.`);
  }
  /* clients that never picked up: you decide */
  const noReply = () => S.settings.auto.retry ? S.clients.filter(c => spent(c) && !closed(c.status) && c.status !== 'meeting' && !openFus(c.id).length) : [];
  function dropLead(id, o = {}) {   // closes it without counting a call
    const c = client(id); if (!c) return; remember(c, o.token);
    c.lostReason = 'No response'; move(c, 'rejected', 'me'); openFus(id).forEach(f => closeFu(f, 'Dropped: no answer')); touch(c); emit();
  }
  function tryAgain(id, o = {}) {
    const c = client(id); if (!c) return; remember(c, o.token);
    c.tries = S.settings.auto.retryMax - 1; c.retryAt = workday(dayStart(o) + DAY + 11.5 * HOUR);
    if (c.status !== 'new' && c.status !== 'notcontacted') { delete c.retryAt; addFollowup({ clientId: id, due: workday(dayStart(o) + DAY + 11.5 * HOUR), channel: 'Call', owner: 'me', note: 'Last try' }, true); }
    log(id, 'me', 'followup', 'One more try planned.'); touch(c); emit();
  }

  /* ---------- fast calls: one tap saves the call, the note, the status, the next date and the message ----------
     o: { day, token, due (for 'later'), note, bt (random part of the booking link) } */
  const RESULTS = {
    noanswer: ['No answer'], reception: ['Receptionist'], wrong: ['Wrong number'],
    details: ['Wants details'], later: ['Call later'], book: ['Book meeting'], website: ['Has a website'], yes: ['Said yes'], no: ['Not interested']
  };
  const inDays = (day, n) => { const d = new Date(day); d.setDate(d.getDate() + n); return workday(d.setHours(11, 0, 0, 0)); };
  const inMonth = day => { const d = new Date(day), n = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(n, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return workday(d.setHours(11, 0, 0, 0)); };
  function callResult(id, kind, o = {}) {
    const c = client(id); if (!c || !Object.prototype.hasOwnProperty.call(RESULTS, kind)) return { ok: false };
    const day = dayStart(o), said = one(o.note).slice(0, 300), join = (a, b) => [a, b].filter(Boolean).join('. ');
    if (kind === 'later' && !(+o.due > 0)) return { ok: false };
    const plan = { reception: [inDays(day, 1), 'Ask for the owner'], details: [inDays(day, 2), 'Ask about the details you sent'], later: [+o.due, ''], book: [inDays(day, 1), 'Booking link sent. Did they pick a time?'], website: [inMonth(day), 'Has a website. Offer a redesign'] }[kind];
    const to = plan ? 'followup' : kind === 'noanswer' ? 'noanswer' : kind === 'yes' ? 'accepted' : 'rejected';
    logCall(id, to, plan ? { day, token: o.token, fid: o.fid, due: plan[0], up: kind === 'reception' ? 2 : 1, channel: 'Call', owner: 'me', note: join(plan[1], said) } : { day, token: o.token });
    if (kind === 'reception') { const x = S.calls.filter(x => x.clientId === id).pop(); if (x) x.k = 'notcontacted'; }   // you didn't reach the owner
    if (said) log(id, 'me', 'note', 'Note: ' + said);
    if (kind === 'wrong') c.lostReason = 'Wrong number';
    if (kind === 'yes') startProject(c);
    const m = kind === 'details' || kind === 'book' ? queueMsg(kind, id, { bt: o.bt }, true) : null;
    emit(); return { ok: true, due: plan ? plan[0] : null, msg: m && m.ok ? m.id : null, why: m && !m.ok ? m.reason : '' };
  }

  /* ---------- old call-backs: spread them over the next days ---------- */
  /* a follow-up is a 'meeting', a 'msg' (WhatsApp) or a 'call'. No phone number to message: it is a call. */
  const kindOf = f => f.channel === 'Meeting' ? 'meeting' : f.owner === 'jarvis' || (f.channel === 'WhatsApp' && canMsg(client(f.clientId))) ? 'msg' : 'call';
  /* moves follow-ups between the call list and the message list. Your own note is never sent: it is kept in memo. */
  function setKind(ids, kind) {
    const L = [].concat(ids).map(id => S.followups.find(f => f.id === id)).filter(f => f && !f.done && f.channel !== 'Meeting'); let n = 0;
    L.forEach(f => {
      if (kind === 'msg') { if (!canMsg(client(f.clientId)) || (f.owner === 'me' && f.channel === 'WhatsApp' && f.send)) return; f.owner = 'me'; f.channel = 'WhatsApp'; f.send = 1; f.memo = f.note; f.note = ''; f.step = 1; rewrite(f); S.msgs = S.msgs.filter(m => m.id !== 'fol_' + f.id || m.state === 'sent'); }
      else toCall(f);
      n++;
    });
    emit(); return { ok: true, n };
  }
  function toCall(f) { f.owner = 'me'; f.channel = 'Call'; f.note = f.memo || (f.send ? '' : f.note); delete f.send; delete f.memo; delete f.step; rewrite(f); }
  /* f.memo: your private note. f.note: the line the client reads. f.ai: 'done' written by Pulse, 'own' by you, 'std' the standard line */
  function rewrite(f) { delete f.ai; delete f.aiTry; delete f.aiAt; }
  const unwritten = f => !!f && !f.done && !!f.send && !f.note && f.ai !== 'std' && !!S.settings.auto.write;
  const waiting = m => m.kind === 'follow' && m.state !== 'sent' && unwritten(S.followups.find(f => f.id === m.ref));
  const lateCalls = day => S.followups.filter(f => { if (f.done || kindOf(f) !== 'call' || f.due >= day) return false; const c = client(f.clientId); return c && !closed(c.status); });
  function spread(o = {}) {
    const day = dayStart(o), per = Math.max(1, S.settings.auto.perDay | 0), late = lateCalls(day).sort((a, b) => b.due - a.due), load = {}, moves = [];
    const key = t => new Date(t).setHours(0, 0, 0, 0);
    S.followups.forEach(f => { if (!f.done && f.owner === 'me' && f.channel === 'Call' && f.due >= day) load[key(f.due)] = (load[key(f.due)] || 0) + 1; });
    let d = day;
    late.forEach(f => {
      while ((load[d] || 0) >= per || new Date(d).getDay() === 0) { const n = new Date(d); n.setDate(n.getDate() + 1); d = n.getTime(); }
      const i = load[d] || 0, due = d + 10 * HOUR + Math.min(i, 30) * 20 * 6e4; load[d] = i + 1;
      moves.push([f.id, f.due, due]); f.due = due;
    });
    if (moves.length) {
      S.spread = { at: Date.now(), n: moves.length, until: d, moves };
      did(`Spread ${moves.length} old ${moves.length === 1 ? 'call-back' : 'call-backs'} up to ${date(d)}`, `At most ${per} a day, none on Sunday`);
    }
    if (o.keep) S.settings.auto.spread = true;
    emit(); return { ok: true, n: moves.length };
  }
  function undoSpread() {
    const u = S.spread; if (!u) return;
    const by = new Map(S.followups.map(f => [f.id, f]));
    u.moves.forEach(([id, was, now]) => { const f = by.get(id); if (f && !f.done && f.due === now) f.due = was; });
    delete S.spread; S.settings.auto.spread = false; emit();
  }
  /* what Pulse did by itself, for the home page */
  function did(t, s, c) { S.did.push({ at: Date.now(), t, s: s || '', c: c || '' }); if (S.did.length > 60) S.did = S.did.slice(-60); }

  /* ---------- WhatsApp messages ----------
     Fixed wording, because official WhatsApp only sends wording that Meta has approved.
     S.msgs: { id, clientId, kind, vars, at, state: ready|sending|sent|stopped|failed, ref } */
  const BRAND = 'Infinity Web & Apps';
  const TEMPLATES = {
    day: { n: 'Meeting tomorrow', cat: 'UTILITY', tpl: 'pulse_meeting_tomorrow', x: `Hello {{1}}, this is ${BRAND}. A reminder of our meeting tomorrow, {{2}}, at {{3}}. Does the time still work for you?`, eg: ['Asha', '5 Jan', '11:00 am'] },
    soon: { n: 'Meeting today', cat: 'UTILITY', tpl: 'pulse_meeting_today', x: `Hello {{1}}, this is ${BRAND}. See you today at {{2}} for our meeting. Reply here if anything changes.`, eg: ['Asha', '4:00 pm'] },
    missed: { n: 'Missed call', cat: 'MARKETING', tpl: 'pulse_missed_call', ask: 1, x: `Hello {{1}}, this is ${BRAND}. We tried calling you about a website for your business. When is a good time to talk? Reply STOP if you don’t want messages from us.`, eg: ['Asha'] },
    follow: { n: 'Follow-up', cat: 'MARKETING', tpl: 'pulse_follow_up', x: `Hello {{1}}, this is ${BRAND}. {{2}} Reply here, or tell us a good time to call. Reply STOP if you don’t want messages from us.`, eg: ['Asha', 'We are checking in about your website.'] },
    pay: { n: 'Payment', cat: 'UTILITY', tpl: 'pulse_payment', x: `Hello {{1}}, a reminder from ${BRAND}: {{2}} is due for your {{3}} project. Please tell us once it is paid. Thank you.`, eg: ['Asha', '₹12,500', 'Website'] },
    quote: { n: 'Quote', cat: 'UTILITY', tpl: 'pulse_quote', x: `Hello {{1}}, here is the quote you asked for from ${BRAND}. {{2}}, total {{3}}: {{4}} Tell us if you have any questions.`, eg: ['Asha', 'Website', '₹25,000', 'https://pulse.infinitywebandapps.workers.dev/api/quote?t=example'] }
  };
  Object.assign(TEMPLATES, {
    details: { n: 'Work and prices', cat: 'MARKETING', tpl: 'pulse_work_and_prices', x: `Hello {{1}}, this is ${BRAND}. Here are the services and prices you asked for: {{2}} Reply here with any question. Reply STOP if you don’t want messages from us.`, eg: ['Asha', 'https://pulse.infinitywebandapps.workers.dev/work'] },
    book: { n: 'Booking link', cat: 'UTILITY', tpl: 'pulse_booking_link', x: `Hello {{1}}, this is ${BRAND}. As we discussed on the call, please pick a time for our meeting here: {{2}} You will get a confirmation as soon as you choose.`, eg: ['Asha', 'https://pulse.infinitywebandapps.workers.dev/book'] },
    step: { n: 'Next step', cat: 'UTILITY', tpl: 'pulse_next_step', x: `Hello {{1}}, this is ${BRAND}. For your {{2}} project, the next step is to {{3}}. You can do it on this page: {{4}} Reply here if you need help.`, eg: ['Asha', 'Website', 'approve the quote', 'https://pulse.infinitywebandapps.workers.dev/deal?t=example'] }
  });
  const one = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const ampm = t => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase();
  const msgText = m => TEMPLATES[m.kind].x.replace(/\{\{(\d)\}\}/g, (_, i) => m.vars[i - 1]);
  const canMsg = c => !!c && !c.noMsg && !!dial(c.phone);
  const OPEN_H = 9, SHUT_H = 21;   // clients get no messages outside these hours
  const hour = (t, h, m = 0) => new Date(t).setHours(h, m, 0, 0);
  const awake = t => { const h = new Date(t).getHours(); return h >= OPEN_H && h < SHUT_H; };
  /* keeps the list of waiting messages in step with meetings and follow-ups */
  function sweep() {
    const now = Date.now(), A = S.settings.auto, want = new Map(), byId = new Map(S.clients.map(c => [c.id, c]));
    S.followups.forEach(f => {
      if (f.done || !(f.channel === 'Meeting' || (f.owner === 'me' && f.channel === 'WhatsApp'))) return;
      const c = byId.get(f.clientId); if (!canMsg(c) || off(f, c)) return;
      const hi = one(c.contact || c.name);
      if (f.channel === 'WhatsApp') { want.set('fol_' + f.id, { kind: 'follow', at: f.due, vars: [hi, (f.send && one(f.note)) || line(f.step)], c, f }); return; }
      if (!A.remind || f.due <= now) return;
      let a = f.due - DAY; const h = new Date(a).getHours();
      if (h < OPEN_H) a = hour(a, OPEN_H); else if (h >= SHUT_H) a = hour(a, 20, 30);
      if (a > f.createdAt && now < f.due - 3 * HOUR && now < hour(f.due, 0)) want.set(`day_${f.id}_${f.due}`, { kind: 'day', at: a, vars: [hi, date(f.due), ampm(f.due)], c, f });
      a = Math.max(f.due - 2 * HOUR, hour(f.due, OPEN_H));
      if (a > f.createdAt && a <= f.due - 45 * 6e4 && now < f.due - 10 * 6e4) want.set(`soon_${f.id}_${f.due}`, { kind: 'soon', at: a, vars: [hi, ampm(f.due)], c, f });
    });
    S.msgs = S.msgs.filter(m => {
      const c = byId.get(m.clientId), w = want.get(m.id); if (!c) return false;
      if (w) { if (m.state === 'ready') { if (m.at !== w.at) delete m.told; m.at = w.at; m.vars = w.vars; } want.delete(m.id); return true; }
      if (m.state !== 'ready') return now - (m.doneAt || m.at) < 45 * DAY || m.kind === 'missed';   // the missed-call message goes once per client
      if (['day', 'soon', 'follow'].includes(m.kind)) return false;
      if (m.kind === 'missed' && (spoke(c.status) || !A.missed)) return false;
      return canMsg(c) && now - m.at < 7 * DAY;
    });
    want.forEach((w, id) => S.msgs.push({ id, clientId: w.c.id, kind: w.kind, at: w.at, vars: w.vars, state: 'ready', ref: w.f.id }));
  }
  /* messages you ask for: a missed call, a payment reminder, a quote */
  function queueMsg(kind, clientId, x, silent) {
    const c = client(clientId); x = x || {}; if (!canMsg(c)) return { ok: false, reason: c && c.noMsg ? 'This client asked for no messages' : 'No phone number saved' };
    const hi = one(c.contact || c.name); let id, vars;
    if (kind === 'missed') { id = 'missed_' + c.id; vars = [hi]; }
    else if (kind === 'pay') { const p = S.projects.find(p => p.id === x.id); if (!p) return { ok: false }; const n = nextPay(p); if (!(n > 0)) return { ok: false, reason: 'Nothing left to pay' }; id = 'pay_' + p.id + '_' + new Date().toISOString().slice(0, 10); vars = [hi, inrFull(n), one(p.service)]; }
    else if (kind === 'quote') { const q = S.quotes.find(q => q.id === x.id); if (!q) return { ok: false }; id = 'quote_' + q.id; vars = [hi, one(q.service), inrFull(q.price), `${SITE}/deal?t=${q.token}`]; }
    else if (kind === 'details') { id = 'details_' + c.id; vars = [hi, SITE + '/work']; }
    else if (kind === 'book') { if (!c.bt && /^[\w-]{16,40}$/.test(x.bt || '')) c.bt = x.bt; id = 'book_' + c.id; vars = [hi, SITE + '/book' + (c.bt ? '?c=' + c.bt : '')]; }
    else if (kind === 'step') { const p = S.projects.find(p => p.id === x.id), d = p && deal(p); if (!d || !d.ask) return { ok: false, reason: 'Nothing to ask them right now' }; id = 'step_' + p.id; vars = [hi, one(p.service), d.ask, `${SITE}/deal?t=${d.q.token}`]; }
    else return { ok: false };
    const had = S.msgs.find(m => m.id === id);
    if (had) { if (kind === 'missed' || had.state === 'sending') return { ok: false, id }; Object.assign(had, { vars, at: Date.now(), state: 'ready', err: '' }); }
    else S.msgs.push({ id, clientId, kind, at: Date.now(), vars, state: 'ready', ref: x.id || '' });
    if (!silent) emit(); return { ok: true, id };
  }
  const SITE = 'https://pulse.infinitywebandapps.workers.dev';
  const line = step => one(S.settings.auto.lines[(step || 1) - 1]) || 'We are checking in about your website.';
  /* after a follow-up message: the next one, or a call once all of them went out. A reply stops it. */
  function nextStep(f, o) {
    const A = S.settings.auto, c = client(f.clientId), step = f.step || 1; if (!A.series || closed(c.status) || c.status === 'meeting' || openFus(c.id).length) return;
    const more = step < A.lines.length, days = more ? A.seriesDays[step - 1] || 3 : 2;
    const n = addFollowup({ id: f.id + 'n', clientId: c.id, due: workday(dayStart(o) + days * DAY + 11 * HOUR), channel: more ? 'WhatsApp' : 'Call', send: more, owner: 'me', memo: f.memo, note: more ? '' : [`No reply to ${step} messages`, f.memo].filter(Boolean).join('. ') }, true);
    if (n && more) n.step = step + 1;
  }
  /* the client answered: no more automatic messages, and you call them today */
  function theyReplied(id, text, silent) {
    const c = client(id); if (!c) return;
    openFus(id).filter(f => kindOf(f) === 'msg').forEach(f => closeFu(f, 'They replied'));
    if (!c.noMsg && !closed(c.status) && c.status !== 'meeting' && !openFus(id).some(f => f.due < new Date().setHours(23, 59, 59, 999))) addFollowup({ clientId: id, due: Date.now(), channel: 'Call', owner: 'me', note: 'They replied' + (text ? ': ' + one(text).slice(0, 200) : '') }, true);
    if (!silent) emit();
  }
  function sentMsg(m, by, o) {
    m.state = 'sent'; m.doneAt = Date.now(); m.by = by; delete m.err; const c = client(m.clientId); if (!c) return;
    log(c.id, 'me', 'message', `WhatsApp ${by === 'auto' ? 'sent by Pulse' : 'sent'}: ${msgText(m)}`);
    if (m.kind === 'follow') { const f = S.followups.find(f => f.id === m.ref); if (f && !f.done) { f.done = true; f.doneAt = Date.now(); f.doneBy = 'me'; f.outcome = 'Message sent'; nextStep(f, o); } }
    if (m.kind === 'quote') { const q = S.quotes.find(q => q.id === m.ref); if (q) q.sent = Date.now(); }
    if (m.kind === 'quote' && S.settings.auto.quotes && !closed(c.status) && !openFus(c.id).length) addFollowup({ clientId: c.id, due: workday(dayStart(o) + 2 * DAY + 11 * HOUR), channel: 'Call', owner: 'me', note: 'Ask about the quote' }, true);
    if (by === 'auto') did(`${TEMPLATES[m.kind].n} message sent to ${c.name}`, msgText(m), c.id);
  }
  function msgSent(id, o = {}) { sweep(); const m = S.msgs.find(m => m.id === id); if (!m || !['ready', 'failed'].includes(m.state)) return; const c = client(m.clientId); if (c) remember(c, o.token); sentMsg(m, 'me', o); emit(); }
  /* undo of "sent" or "skip" */
  function msgBack(id, token) { const m = S.msgs.find(m => m.id === id); if (!m || m.by === 'auto') return; m.state = 'ready'; delete m.doneAt; delete m.by; if (token) undoLast(token);
    const f = m.kind === 'follow' && S.followups.find(f => f.id === m.ref);
    if (f && f.done && !closed((client(f.clientId) || {}).status)) { f.done = false; f.doneAt = f.doneBy = null; f.outcome = ''; S.followups = S.followups.filter(x => x.id !== f.id + 'n' || x.done); }
    emit(); }
  function msgStop(id) { sweep(); const m = S.msgs.find(m => m.id === id); if (!m || !['ready', 'failed'].includes(m.state)) return; m.state = 'stopped'; m.doneAt = Date.now(); if (m.kind === 'follow') { const f = S.followups.find(f => f.id === m.ref); if (f && !f.done) toCall(f); } emit(); }
  /* your own words for a follow-up message; empty: Pulse writes it again */
  function msgEdit(id, text) { sweep(); const m = S.msgs.find(m => m.id === id), f = m && m.kind === 'follow' && ['ready', 'failed'].includes(m.state) && S.followups.find(f => f.id === m.ref); if (!f || f.done) return { ok: false }; f.send = 1; rewrite(f); f.note = one(text).slice(0, 420); if (f.note) f.ai = 'own'; emit(); return { ok: true }; }
  /* what is known about a client, for writing a message. No phone number, email or value. '' when there was no contact yet and no note. */
  function facts(c, f) {
    const r0 = f.up == null ? reach(c) : { go: f.up === 1 || !!c.met }, cold = !!r0 && !r0.go && !S.replies.some(r => r.clientId === c.id && !r.out);   // never spoken to
    const L = [], day = t => new Date(t).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }), add = (at, x) => { x = one(x).slice(0, 300); if (x && !L.some(l => l[1] === x && sameDay(l[0], at))) L.push([at, x]); };
    S.activity.forEach(a => { if (a.clientId !== c.id) return;
      if (a.type === 'call') { const k = String(a.text).replace(/^Called: |\.$/g, ''); add(a.at, k === 'no answer' || cold ? 'we called, no answer' : `phone call, we spoke to them. Result: ${k}`); }
      else if (a.type === 'note' && /^Note: /.test(a.text)) add(a.at, 'owner’s private note after a call: ' + a.text.slice(6)); });
    S.followups.forEach(x => { if (x.clientId === c.id && x.id !== f.id && x.owner === 'me') { const n = x.memo || (x.send ? '' : x.note); if (n && n !== f.memo) add(x.createdAt, 'owner’s private note: ' + n); if (x.done && !x.closed && x.channel === 'Meeting') add(x.due, 'we had a meeting'); } });
    S.replies.forEach(r => { if (r.clientId === c.id) add(r.at, (r.out ? 'we wrote on WhatsApp: ' : 'they wrote on WhatsApp: ') + r.text); });
    S.msgs.forEach(m => { if (m.clientId === c.id && m.state === 'sent') add(m.doneAt, 'we wrote on WhatsApp: ' + msgText(m).replace(/ Reply here, or tell us.*$/, '')); });
    S.quotes.forEach(q => { if (q.clientId === c.id) add(q.sent || q.at, `quote ${q.sent ? 'sent' : 'made, not sent yet'}: ${q.service}, total ${inrFull(q.price)}`); });
    const old = String(c.notes || '').split('\n').filter(l => !/^\s*(area|rating|reviews?|type|google maps.*|address|has a website|no website listed)\s*(:|$)/i.test(l)).join(' '), memo = one(f.memo);
    if (!L.length && !one(old) && !memo && !cold) return '';
    L.sort((a, b) => a[0] - b[0]);
    return [`Client: ${one(c.name)}${c.contact ? ` (contact: ${one(c.contact)})` : ''}. Business type: ${one(c.category)}. Wants: ${one(c.service)}.`,
      one(old) && 'Older private note: ' + one(old).slice(0, 400), L.length ? 'What happened, oldest first:\n' + L.slice(-14).map(l => `- ${day(l[0])}: ${l[1]}`).join('\n') : 'What happened: nothing is written down.',
      cold && 'We have never spoken to them. Write to them as someone new: say we tried to call, and in one line what we can do for their business. Never say or hint that we talked.',
      `Sent on: ${day(Math.max(f.due || 0, Date.now()))}`, (f.step || 1) > 1 && `This is message ${f.step}. They did not answer the earlier ones, so write something new and shorter.`, memo ? 'Private note for this follow-up: ' + memo : 'There is no private note for this follow-up.' + (cold ? '' : ' Check in about what you last talked about.')].filter(Boolean).join('\n');
  }
  function noMessages(id, on) { const c = client(id); if (!c) return; if (on) { openFus(id).filter(f => kindOf(f) === 'msg').forEach(toCall); c.noMsg = 1; } else delete c.noMsg; emit(); }
  function replyRead(id) { const r = S.replies.find(r => r.id === id); if (r) { r.done = 1; emit(); } }
  /* the newest 400 messages with clients and 100 with other numbers are kept */
  function trimReplies() { let a = 400, b = 100; S.replies = S.replies.slice().reverse().filter(r => (r.clientId ? a-- : b--) > 0).reverse(); }
  /* one entry per person: { key, clientId, from, name, last, open: [replies not handled], in: [their messages], msgs: [{ out, text, at }] } */
  function threads() {
    const by = new Map();
    S.replies.forEach(r => { if (S.hide.includes(r.from)) return; const k = r.clientId || r.from; let t = by.get(k); if (!t) by.set(k, t = { key: k, clientId: r.clientId || '', from: r.from, name: r.name, in: [], open: [], msgs: [] }); if (!r.out) { t.from = r.from; if (r.name) t.name = r.name; t.in.push(r); if (!r.done) t.open.push(r); } t.msgs.push({ out: r.out, text: r.text, at: r.at }); });
    S.msgs.forEach(m => { const t = m.state === 'sent' && by.get(m.clientId); if (t) t.msgs.push({ out: 1, text: msgText(m), at: m.doneAt }); });
    return [...by.values()].filter(t => t.in.length).map(t => { t.msgs.sort((a, b) => a.at - b.at); t.last = t.in.reduce((a, r) => Math.max(a, r.at), 0); return t; }).sort((a, b) => !!b.open.length - !!a.open.length || b.last - a.last);
  }
  /* the next step for what they wrote. Only a suggestion: nothing happens until you tap it */
  function suggest(t) {
    const c = client(t.clientId), last = t.open.slice(-6).map(r => r.text), s = last.join(' . ').toLowerCase(); if (!c || !last.length) return null;
    const call = c.status !== 'rejected' && c.status !== 'accepted';
    if (/\b(stop|unsubscribe|remove me)\b|(don.?t|do not|dont) (message|text|msg|contact|disturb)/.test(s)) return c.noMsg ? null : { a: 'stop' };
    if (/\bnot interested\b|\bno need\b|\b(don.?t|do not|dont) (need|want)\b/.test(s)) return call ? { a: 'close' } : null;
    if (/\b(prices?|pricing|costs?|how much|charges?|rates?|quot(e|ation)|budget|packages?|kitna|esthu)\b/.test(s)) return { a: 'quote' };
    const d = last.map(dateIn).filter(Boolean).pop(); if (d && call) return { a: 'date', due: d.time ? new Date(d.day).setHours(...d.time.split(':'), 0, 0) : 0, day: d.day };
    if (!call) return null;
    if (/\b(meet|meeting|visit|zoom|google meet)\b/.test(s)) return { a: 'book' };
    return { a: 'today' };
  }
  const settleThread = key => S.replies.forEach(r => { if (!r.out && (r.clientId || r.from) === key) r.done = 1; });
  /* does the step and marks the chat as handled. o: { due, note, token, day, fid, bt } */
  function replyStep(key, act, o = {}) {
    const c = client(key); let out = { ok: true };
    if (act === 'reopen') { const L = S.replies.filter(r => !r.out && (r.clientId || r.from) === key).pop(); if (L) delete L.done; emit(); return out; }
    if (!c) { if (act === 'done') settleThread(key); emit(); return out; }
    remember(c, o.token);
    if (act === 'date' || act === 'today') {
      openFus(key).filter(f => kindOf(f) !== 'meeting').forEach(f => closeFu(f, 'Replaced by a new date'));
      if (!addFollowup({ id: o.fid, clientId: key, due: +o.due || Date.now(), channel: 'Call', owner: 'me', note: 'They replied' + (o.note ? ': ' + one(o.note).slice(0, 200) : '') }, true)) out = { ok: false };
    } else if (act === 'stop') { openFus(key).filter(f => kindOf(f) === 'msg').forEach(toCall); c.noMsg = 1; log(key, 'me', 'note', 'Asked for no more messages.'); }
    else if (act === 'close') { c.lostReason = 'Not interested'; move(c, 'rejected', 'me'); openFus(key).forEach(f => closeFu(f, 'Not interested')); }
    else if (act === 'book' || act === 'details') out = queueMsg(act, key, { bt: o.bt }, true);
    if (out.ok) settleThread(key); touch(c); emit(); return out;
  }
  function hideNumber(from, on) { from = String(from || ''); if (!/^\d{6,20}$/.test(from)) return; S.hide = S.hide.filter(x => x !== from); if (on) S.hide = S.hide.concat(from).slice(-500); emit(); }
  /* the number of a new client: their earlier messages move under the client */
  function adoptReplies(id) { const c = client(id), t = c && tail(c.phone); if (!t) return; S.replies.forEach(r => { if (!r.clientId && tail('+' + r.from) === t) { r.clientId = id; if (!r.out) r.name = c.name; } }); }

  /* ---------- leads from the list of places ---------- rows: [{ id, name, phone, area, cat, web }] */
  const CATS = { dental: 'Healthcare', physio: 'Healthcare', clinic: 'Healthcare', gym: 'Fitness', salon: 'Beauty & salon', food: 'Restaurant', cafe: 'Food & café', school: 'Education', coach: 'Education', estate: 'Real estate' };
  function addLeads(rows, save) {
    const dups = dupFinder(), now = Date.now(); let n = 0;
    (Array.isArray(rows) ? rows : []).slice(0, 200).forEach(r => {
      const nm = one(r && r.name).slice(0, 120), phone = one(r && r.phone).slice(0, 40); if (!nm || !dial(phone) || dups.find(nm, phone)) return;
      const c = { id: /^c_\w{4,40}$/.test(r.id || '') && !client(r.id) ? r.id : uid('c'), name: nm, contact: '', phone, email: '', category: CATS[r.type] || 'Other', service: 'Website', value: 0, source: 'Find leads', status: 'new', createdAt: now - n, updatedAt: now - n, wonAt: null,
        notes: `Area: ${one(r.area).slice(0, 60)}\nType: ${one(r.cat).slice(0, 60)}\n${r.web ? 'Has a website' : 'No website listed'}`, history: [{ at: now, from: null, to: 'new', by: 'me' }] };
      S.clients.push(c); S.activity.push({ id: uid('a'), clientId: c.id, at: now, by: 'me', type: 'created', text: 'Added from Find leads.' }); dups.add(c); n++;
    });
    if (save && save[0]) saveArea(save);
    if (n) delete S.dry; emit(); return { ok: true, n };
  }
  function saveArea(x, on = true) { const L = S.settings.leads, k = String(x); L.saved = L.saved.filter(s => String(s) !== k); if (on) L.saved = L.saved.concat([[one(x[0]).slice(0, 60), one(x[1]).slice(0, 20)]]).slice(-12); delete S.dry; }
  function leadArea(x, on) { if (Array.isArray(x)) { saveArea(x, on); emit(); } }
  function dropLeads(ids) { const k = new Set(ids || []); S.clients = S.clients.filter(c => !(k.has(c.id) && c.status === 'new' && c.source === 'Find leads' && c.history.length === 1)); emit(); }   // undo of adding

  /* ---------- times a client can book ---------- busy: [[from, to], …] from Google */
  const HORIZON = 14;
  function slots(busy, now = Date.now()) {
    const B = S.settings.book, step = Math.max(15, +B.len || 30) * 6e4, first = now + Math.max(0, +B.notice || 0) * HOUR, out = [];
    const taken = S.followups.filter(f => !f.done && f.channel === 'Meeting' && client(f.clientId) && f.due > now - DAY).map(f => [f.due, f.due + (f.mins || 60) * 6e4]).concat(busy || []);
    for (let i = 0; i <= HORIZON; i++) {
      const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + i); if (!B.days.includes(d.getDay())) continue;
      const end = new Date(d).setHours(+B.to, 0, 0, 0), S1 = [];
      for (let t = new Date(d).setHours(+B.from, 0, 0, 0); t + step <= end; t += step) if (t >= first && !taken.some(b => b[0] < t + step && b[1] > t)) S1.push(t);
      if (S1.length) out.push({ day: d.getTime(), at: S1 });
    }
    return out;
  }

  /* Jarvis's open follow-ups become messages from Pulse (or calls, without a number), and Jarvis is switched off */
  function jarvisOff() { const l = S.followups.filter(f => !f.done && f.owner === 'jarvis'); S.settings.jarvis.linked = false; l.forEach(f => { if (!canMsg(client(f.clientId))) toCall(f); }); setKind(l.filter(f => f.owner === 'jarvis').map(f => f.id), 'msg'); return { ok: true, n: l.length }; }

  /* ---------- projects and payments ----------
     { id, clientId, service, total, stage 0–4 (steps finished), deliver, payBy, payments: [{ id, at, amount }], auto } */
  const STAGES = ['Advance', 'Design', 'Build', 'Delivered'];
  const paid = p => p.payments.reduce((a, x) => a + x.amount, 0), balance = p => Math.max(0, p.total - paid(p));
  const lastQuote = id => S.quotes.filter(q => q.clientId === id).sort((a, b) => b.at - a.at)[0];
  /* the advance first, then the rest */
  function nextPay(p) { const adv = Math.round(p.total * (p.adv == null ? 50 : p.adv) / 100), got = paid(p); return got < adv ? adv - got : balance(p); }
  function startProject(c, x = {}) {
    if (S.projects.some(p => p.clientId === c.id && p.stage < 4)) return null;
    const q = lastQuote(c.id), p = { id: x.id || uid('p'), clientId: c.id, service: x.service || (q && q.service) || c.service || 'Website', total: Math.max(0, Math.round(+x.total || (q && q.price) || c.value || 0)), adv: q ? q.advance : 50, stage: 0, deliver: null, payBy: null, payments: [], at: Date.now() };
    if (!x.id) p.auto = 1; S.projects.push(p); return p;
  }
  function addProject(clientId, x) { const c = client(clientId); if (!c || !x || !x.id) return; startProject(c, x); emit(); }
  function updateProject(id, patch) {
    const p = S.projects.find(p => p.id === id); if (!p || !patch) return; delete p.auto;
    if ('service' in patch) p.service = one(patch.service).slice(0, 80) || p.service;
    if ('total' in patch) p.total = Math.max(0, Math.round(+patch.total || 0));
    if ('stage' in patch) p.stage = Math.min(4, Math.max(0, patch.stage | 0));
    ['deliver', 'payBy'].forEach(k => { if (k in patch) p[k] = +patch[k] || null; });
    emit();
  }
  function addPayment(id, x) {
    const p = S.projects.find(p => p.id === id), n = Math.round(+(x && x.amount) || 0); if (!p || !(n > 0)) return; delete p.auto;
    p.payments.push({ id: x.id || uid('pm'), at: +x.at || Date.now(), amount: n }); if (!p.stage) p.stage = 1; if (!balance(p)) p.payBy = null; delete p.claim; kick(p);
    S.msgs = S.msgs.filter(m => !(m.kind === 'pay' && m.ref === id && m.state === 'ready'));
    log(p.clientId, 'me', 'note', `Payment received: ${inrFull(n)}.`); emit();
  }
  /* ---------- from yes to paid ----------
     q.ok: the client approved. p.claim: the client says the advance is paid. p.info: logo, photos, services, address. p.started: work can begin. */
  const advance = p => Math.round(p.total * (p.adv == null ? 50 : p.adv) / 100);
  function kick(p) {
    const q = lastQuote(p.clientId);
    if (p.started || !p.info || paid(p) < advance(p)) return;
    p.started = Date.now(); if (!p.stage) p.stage = 1;
    if (!p.deliver) { const d = new Date(); d.setDate(d.getDate() + (q ? q.days : 15)); d.setHours(10, 0, 0, 0); p.deliver = d.getTime(); }
    did(`Project started: ${(client(p.clientId) || {}).name || ''}`, `${p.service}, due ${date(p.deliver)}`, p.clientId);
  }
  /* the client said yes by phone, or sent the details another way */
  function dealOk(qid) { const q = S.quotes.find(q => q.id === qid); if (q) srv.dealApprove(q); }
  function haveInfo(id) { const p = S.projects.find(p => p.id === id); if (!p || p.info) return; p.info = { at: Date.now(), own: 1 }; kick(p); emit(); }
  /* where a project stands. ask: what the client should do next, in words for the reminder */
  function deal(p) {
    const q = lastQuote(p.clientId), adv = advance(p), left = Math.max(0, adv - paid(p));
    const steps = [true, !!(q && (q.sent || q.ok)), !!(q && q.ok), !!(p.total && !left), !!p.info, !!p.started], at = steps.indexOf(false);
    return { q, adv, left, steps, at, ask: !q ? '' : !q.ok ? 'approve the quote' : left > 0 ? `pay the advance of ${inrFull(left)}` : !p.info ? 'send your logo, photos and details' : '' };
  }

  function removePayment(id, pid) { const p = S.projects.find(p => p.id === id); if (!p) return; p.payments = p.payments.filter(x => x.id !== pid); emit(); }
  function deleteProject(id) { S.projects = S.projects.filter(p => p.id !== id); emit(); }
  /* money to ask for: due within 2 days, or late */
  const payDue = () => S.projects.filter(p => client(p.clientId) && balance(p) > 0 && p.payBy && p.payBy < new Date().setHours(0, 0, 0, 0) + 3 * DAY).sort((a, b) => a.payBy - b.payBy);

  /* ---------- quotes ---------- */
  const PLANS = {
    'Website': [25000, ['Up to 6 pages', 'Works on phones and computers', 'WhatsApp button and enquiry form']],
    'Mobile app': [60000, ['Android app', 'Admin page', 'Play Store upload']],
    'Website + app': [75000, ['Everything in Website', 'Android app', 'One admin page for both']],
    'Branding': [15000, ['Logo', 'Colours and fonts', 'Social media kit']],
    'SEO / ads': [10000, ['Google Business profile', 'Search setup for your website', 'Monthly report']],
    'Maintenance': [5000, ['Small changes each month', 'Backups and updates', 'Help on WhatsApp']]
  };
  function saveQuote(q) {
    const c = q && client(q.clientId); if (!c || !/^[\w-]{22,64}$/.test(q.token || '') || !(+q.price > 0)) return { ok: false };
    const old = S.quotes.find(x => x.id === q.id);
    const x = { id: q.id || uid('q'), clientId: c.id, token: q.token, service: one(q.service).slice(0, 80) || 'Website', items: (Array.isArray(q.items) ? q.items : []).map(i => one(i).slice(0, 120)).filter(Boolean).slice(0, 12), price: Math.round(+q.price), advance: Math.min(100, Math.max(0, Math.round(+q.advance || 0))), days: Math.min(365, Math.max(1, Math.round(+q.days || 15))), at: Date.now(), no: old ? old.no : 1 + S.quotes.reduce((a, b) => Math.max(a, b.no || 0), 0) };
    if (old && old.price !== x.price) delete old.ok;   // a new price needs a new yes
    if (old) Object.assign(old, x, { token: old.token }); else { S.quotes.push(x); log(c.id, 'me', 'note', `Quote ${x.no} made: ${x.service}, ${inrFull(x.price)}.`); }
    S.projects.forEach(p => { if (p.clientId === c.id && !p.payments.length && p.stage < 1) Object.assign(p, { service: x.service, total: x.price, adv: x.advance }); });   // nothing paid yet: the project follows the quote
    c.value = x.price; touch(c); emit(); return { ok: true, id: x.id };
  }

  /* ---------- the week ---------- */
  const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); };
  function week(start) {
    const from = S.settings.statsFrom || 0, days = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = new Date(start); d.setDate(d.getDate() + i); return d.getTime(); }), e = new Date(start); e.setDate(e.getDate() + 7); const end = e.getTime();
    const inW = t => t >= start && t < end && t >= from, calls = S.calls.filter(x => !x.off && inW(x.at)), moved = k => S.clients.filter(c => c.history.some(h => h.to === k && !h.auto && h.from !== k && inW(h.at))).length;
    return { days: days.map(d => ({ at: d, n: calls.filter(x => sameDay(x.at, d)).length })), calls: calls.length, spoke: calls.filter(x => x.k !== 'notcontacted').length, meetings: moved('meeting'), won: moved('accepted'), money: S.projects.reduce((a, p) => a + p.payments.filter(x => x.at >= start && x.at < end).reduce((b, x) => b + x.amount, 0), 0) };
  }
  /* everything Analytics shows for one stretch of time: results of the calls (also day by day), meetings, clients won, money */
  function span(start, end) {
    const from = Math.max(start, S.settings.statsFrom || 0), inS = t => t >= from && t < end, L = S.calls.filter(x => !x.off && inS(x.at)), res = Object.fromEntries(STATUSES.slice(1).map(s => [s.k, 0])), days = {};
    L.forEach(x => { if (!(x.k in res)) return; res[x.k]++; const d = new Date(x.at).setHours(0, 0, 0, 0); (days[d] = days[d] || {})[x.k] = (days[d][x.k] || 0) + 1; });
    const moved = k => S.clients.filter(c => c.history.some(h => h.to === k && !h.auto && h.from !== k && inS(h.at))).length;
    return { calls: Object.values(res).reduce((a, b) => a + b, 0), res, days, meetings: moved('meeting'), won: moved('accepted'), money: S.projects.reduce((a, p) => a + p.payments.filter(x => x.at >= start && x.at < end).reduce((b, x) => b + x.amount, 0), 0) };
  }
  /* pick-ups and interest for every two hours of the day, last 60 days */
  function hours() {
    const by = {}, since = Math.max(Date.now() - 60 * DAY, S.settings.statsFrom || 0);
    S.calls.forEach(x => { if (x.off || x.at < since) return; const h = new Date(x.at).getHours(), b = h - h % 2, o = by[b] = by[b] || { from: b, to: b + 2, n: 0, got: 0, keen: 0 }; o.n++; if (x.k !== 'notcontacted') o.got++; if (['followup', 'meeting', 'accepted'].includes(x.k)) o.keen++; });
    return Object.values(by).sort((a, b) => a.from - b.from);
  }
  /* the valuation goal: where a straight climb from the start should be today, and where you are */
  function goal(now = Date.now()) {
    const v = S.settings.valuation, mid = (v.low + v.high) / 2, s = v.start || { at: S.settings.statsFrom || now, mid }, by = new Date(v.by + 'T23:59:59').getTime(), k = by > s.at ? Math.min(1, Math.max(0, (now - s.at) / (by - s.at))) : 1, plan = s.mid + (v.target - s.mid) * k, left = Math.ceil((by - now) / DAY);
    return { mid, start: s, by, plan, k, left, gap: plan - mid, weekly: left > 0 ? Math.max(0, v.target - mid) / Math.max(1, left / 7) : 0, log: (v.log || []).filter(x => x.at >= s.at), state: mid >= v.target ? 'done' : now > by ? 'over' : mid >= plan * .98 ? 'on' : 'behind' };
  }
  /* the two hours with the most pick-ups in the last 60 days, once there are enough calls to tell */
  function bestTime() {
    const by = {}, since = Math.max(Date.now() - 60 * DAY, S.settings.statsFrom || 0);
    S.calls.forEach(x => { if (x.off || x.at < since) return; const h = new Date(x.at).getHours(), b = h - h % 2; (by[b] = by[b] || [0, 0])[0]++; if (x.k !== 'notcontacted') by[b][1]++; });
    const L = Object.keys(by).map(b => ({ from: +b, to: +b + 2, n: by[b][0], got: by[b][1], rate: by[b][1] / by[b][0] })).filter(x => x.n >= 10 && x.from >= 8 && x.from < 20).sort((a, b) => b.rate - a.rate);
    return L.length > 1 && L[0].rate > 0 ? Object.assign(L[0], { worst: L[L.length - 1] }) : null;
  }
  /* today at a glance: the morning plan */
  function today() {
    const end = new Date().setHours(23, 59, 59, 999), Q = callQueue();
    return { meetings: S.followups.filter(f => !f.done && f.channel === 'Meeting' && sameDay(f.due, Date.now()) && client(f.clientId)).length, backs: Q.filter(q => q.f && q.f.channel !== 'Meeting').length + Q.filter(q => !q.f && q.c.retryAt).length, leads: S.clients.filter(c => c.status === 'new').length, msgs: S.msgs.filter(m => m.state === 'ready' && m.at <= end).length, late: lateCalls(new Date().setHours(0, 0, 0, 0)).length, pay: payDue().length };
  }

  /* ---------- only the server calls these (srv) ---------- */
  const tail = p => { const d = dial(p); return d ? d.slice(-10) : ''; };
  const join2 = (a, b) => [a, b].filter(Boolean).join('. ');
  const dealProject = q => S.projects.filter(p => p.clientId === q.clientId && p.stage < 4).sort((a, b) => b.at - a.at)[0] || null;
  const srv = {
    /* follow-up lines to write now: { id, facts }. Without any facts, or when it failed 4 times, the standard line goes out. */
    toWrite(id, on) {
      sweep(); const now = Date.now(), m = id && S.msgs.find(m => m.id === id), out = [];
      S.followups.filter(f => unwritten(f) && (id ? m && f.id === m.ref : !(f.aiAt > now))).sort((a, b) => a.due - b.due).forEach(f => {
        const c = client(f.clientId), x = on && canMsg(c) ? facts(c, f) : ''; if (!x) f.ai = 'std'; else if (out.length < 8) out.push({ id: f.id, facts: x }); });
      sweep(); return out;
    },
    written(R) { R.forEach(r => { const f = S.followups.find(f => f.id === r.id); if (!unwritten(f)) return; if (r.text) { f.note = r.text; f.ai = 'done'; delete f.aiTry; delete f.aiAt; } else { f.aiTry = (f.aiTry || 0) + 1; f.aiAt = Date.now() + 10 * 6e4; if (f.aiTry >= 4) f.ai = 'std'; } }); emit(); },
    facts(id, memo, due, up) { const c = client(id); return c ? facts(c, { memo, due, up }) : null; },
    /* once a day: yesterday's missed call-backs move to free days */
    tick() { const d = new Date(), k = d.toDateString(); sweep(); if (S.settings.auto.spread && d.getHours() >= OPEN_H && S.tickDay !== k && lateCalls(d.setHours(0, 0, 0, 0)).length) { S.tickDay = k; spread(); } },
    did, sweep, awake,
    webLead(d) {
      const now = Date.now(), t = (v, n) => one(v).slice(0, n); S.leadTimes = (S.leadTimes || []).filter(x => now - x < HOUR);
      if (S.leadTimes.length >= 30) return { ok: false, busy: true }; S.leadTimes.push(now);
      const phone = t(d.phone, 40), nm = t(d.name, 120) || phone, msg = String(d.message || '').trim().slice(0, 1000), had = dupFinder().find(nm, phone);
      if (had) { log(had.id, 'me', 'note', 'Filled in your website form again' + (msg ? ': ' + msg : '.')); touch(had); did(`${had.name} filled in your website form again`, msg, had.id); emit(); return { ok: true, id: had.id, name: had.name, again: true }; }
      const c = addClient({ name: nm, phone, email: t(d.email, 160), contact: t(d.contact, 120), service: LISTS.services.includes(d.service) ? d.service : 'Website', notes: msg, status: 'new', source: 'Website form' });
      did(`New lead from your website: ${c.name}`, msg || c.phone, c.id); emit(); return { ok: true, id: c.id, name: c.name };
    },
    /* a client picked a time on /book. d: { at, c (their link), name, phone, note }. busy comes from Google */
    book(d, busy) {
      const now = Date.now(), len = +S.settings.book.len || 30, mine = d.c && S.clients.find(c => c.bt === d.c), t = (v, n) => one(v).slice(0, n);
      let c = mine; const phone = t(d.phone, 40);
      if (!c) {
        S.bookTimes = (S.bookTimes || []).filter(x => now - x < HOUR); if (S.bookTimes.length >= 12) return { ok: false, why: 'busy' };
        if (!dial(phone) || !t(d.name, 120)) return { ok: false, why: 'phone' };
        c = S.clients.find(c => tail(c.phone) === tail(phone));
        if (c && openFus(c.id).some(f => f.channel === 'Meeting' && f.due > now)) return { ok: false, why: 'has' };   // only their own link can move a meeting
        S.bookTimes.push(now);
      }
      const old = c && openFus(c.id).find(f => f.channel === 'Meeting'); if (old) old.done = true;   // their own old time is free again
      const free = slots(busy, now).some(x => x.at.includes(+d.at)); if (old) old.done = false;
      if (!free) return { ok: false, why: 'taken' };
      const fresh = !c; if (fresh) { c = addClient({ name: t(d.name, 120), phone, status: 'new', source: 'Booking link' }); c.bt = d.bt; }
      if (c.status === 'rejected') move(c, 'contacted', 'me');
      openFus(c.id).forEach(f => closeFu(f, f.channel === 'Meeting' ? 'Moved by the client' : 'Booked a meeting'));
      addFollowup({ clientId: c.id, due: +d.at, channel: 'Meeting', owner: 'me', mins: len, note: join2('Booked by the client', t(d.note, 300)) }, true);
      const m = S.msgs.find(m => m.id === 'book_' + c.id); if (m && m.state === 'ready') m.state = 'stopped', m.doneAt = now;
      did(`${c.name} ${old ? 'moved the meeting' : 'booked a meeting'}`, when(+d.at), c.id); emit();
      return { ok: true, id: c.id, name: c.name, moved: !!old, c: mine || fresh ? c.bt : '' };
    },
    /* the client's own page. Each step can be sent twice without harm */
    dealApprove(q) {
      const c = client(q.clientId); if (!c || q.ok) return { ok: !!c };
      q.ok = Date.now(); if (c.status !== 'accepted') { move(c, 'accepted', 'me'); openFus(c.id).filter(f => f.channel !== 'Meeting').forEach(f => closeFu(f, 'Quote approved')); }
      startProject(c); const p = dealProject(q); if (p && !p.payments.length) Object.assign(p, { service: q.service, total: q.price, adv: q.advance });
      if (p) delete p.auto; log(c.id, 'me', 'note', `Quote ${q.no} approved by the client.`); did(`${c.name} approved the quote`, inrFull(q.price), c.id); if (p) kick(p); emit(); return { ok: true, name: c.name, first: true };
    },
    dealClaim(p) { if (p.claim || paid(p) >= advance(p)) return { ok: true }; p.claim = Date.now(); log(p.clientId, 'me', 'note', 'The client says the advance is paid.'); emit(); return { ok: true, first: true }; },
    dealInfo(p, x) { const first = !p.info; p.info = { at: Date.now(), services: String(x.services || '').trim().slice(0, 4000), address: String(x.address || '').trim().slice(0, 1000) }; if (first) { log(p.clientId, 'me', 'note', 'The client sent the project details.'); did(`Details received from ${client(p.clientId).name}`, p.service, p.clientId); } kick(p); emit(); return { ok: true, first, started: !!p.started }; },
    dealFile(p, f) { p.files = (p.files || []).filter(x => x.id !== f.id); if (p.files.length >= 15) return { ok: false }; p.files.push(f); emit(); return { ok: true }; },
    dealPaid(p, id, amount) { if (p.payments.some(x => x.id === id)) return { ok: true }; addPayment(p.id, { id, amount }); did(`Payment received from ${(client(p.clientId) || {}).name || ''}`, inrFull(amount), p.clientId); return { ok: true, first: true }; },
    dealProject, word: (v, n) => one(v).slice(0, n),
    sentText(from, id, text) { const c = client(id); S.replies.push({ id: uid('o'), out: 1, done: 1, from, clientId: c ? c.id : '', name: '', text, at: Date.now() }); trimReplies(); settleThread(c ? c.id : from); if (c) log(c.id, 'me', 'message', 'WhatsApp reply: ' + text); emit(); },
    /* takes the messages that are due, so no other run can send them too */
    claim(id, kinds) {
      const now = Date.now(); sweep();
      S.msgs.forEach(m => { if (m.state === 'sending' && now - m.claimed > 10 * 6e4) { m.state = 'failed'; m.doneAt = now; m.err = 'Pulse could not confirm this one. Check before you send it again.'; } });
      /* WhatsApp allows normal text for 24 hours after someone's last message; after that only approved wording. A little is kept spare. */
      const heard = new Map(); S.replies.forEach(r => { if (!r.out) heard.set(r.from, Math.max(heard.get(r.from) || 0, r.at)); });
      const to = m => dial(client(m.clientId).phone), text = m => now - (heard.get(to(m)) || 0) < 23.5 * HOUR;
      const L = S.msgs.filter(m => id ? m.id === id && ['ready', 'failed'].includes(m.state) : m.state === 'ready' && m.at <= now && !(m.hold > now) && !TEMPLATES[m.kind].ask && awake(now)).filter(m => !waiting(m)).filter(m => canMsg(client(m.clientId)) && (kinds.includes(m.kind) || text(m))).slice(0, 25);
      L.forEach(m => { m.state = 'sending'; m.claimed = now; }); return L.map(m => ({ id: m.id, kind: m.kind, vars: m.vars, to: to(m), text: text(m) ? msgText(m) : '', ok: kinds.includes(m.kind) }));
    },
    /* messages waiting for your tap that you haven't been told about */
    tell() { const now = Date.now(); sweep(); const L = awake(now) ? S.msgs.filter(m => m.state === 'ready' && !m.told && m.at <= now && !waiting(m) && ['day', 'soon', 'follow'].includes(m.kind)) : []; L.forEach(m => { m.told = 1; }); return L.map(m => ({ name: client(m.clientId).name, what: TEMPLATES[m.kind].n })); },
    settle(R) { R.forEach(r => { const m = S.msgs.find(m => m.id === r.id); if (!m || m.state !== 'sending') return; if (r.ok) { m.wa = r.wa; sentMsg(m, 'auto'); } else { m.err = r.err;
      /* surely not sent, and it may work later: Pulse tries again by itself, up to 5 times */
      if (r.again && (m.tries || 0) < 5) { m.state = 'ready'; m.hold = Date.now() + r.again; m.tries = (m.tries || 0) + 1; } else { m.state = 'failed'; m.doneAt = Date.now(); } } }); emit(); },
    /* follow-up messages nobody sent are Pulse's to send: those Jarvis left for a day, and those that failed before Pulse could try again by itself */
    takeOver() {
      const now = Date.now(), late = S.followups.filter(f => !f.done && f.owner === 'jarvis' && f.channel === 'WhatsApp' && now - f.due > DAY && canMsg(client(f.clientId)) && !off(f, client(f.clientId))).map(f => f.id);
      S.msgs.forEach(m => { if (m.state === 'failed' && m.kind === 'follow' && !m.tries && /^(Add a payment method in Meta|WhatsApp access has ended)/.test(m.err || '')) { m.state = 'ready'; m.tries = 1; delete m.doneAt; } });
      if (late.length) { setKind(late, 'msg'); did(`Took over ${late.length} follow-up ${late.length === 1 ? 'message' : 'messages'} from Jarvis`, 'They were more than a day late'); } return late.length;
    },
    bounced(wa, err) { const m = S.msgs.find(m => m.wa === wa); if (!m || m.state === 'failed') return false; m.state = 'failed'; m.err = err; emit(); return true; },
    incoming(x) {
      if (S.replies.some(r => r.id === x.id) || S.hide.includes(x.from)) return null;
      const c = S.clients.find(c => tail(c.phone) && tail(c.phone) === tail('+' + x.from)), text = String(x.text || '').slice(0, 2000);
      S.replies.push({ id: x.id, from: x.from, clientId: c ? c.id : '', name: c ? c.name : one(x.name).slice(0, 80), text, at: +x.at || Date.now() }); trimReplies();
      if (c) { log(c.id, 'me', 'message', 'They replied: ' + text); const had = openFus(c.id).some(f => kindOf(f) === 'msg'); if (/^\s*(stop|unsubscribe|remove me)\b/i.test(text)) { c.noMsg = 1; log(c.id, 'me', 'note', 'Asked for no more messages.'); openFus(c.id).filter(f => f.channel === 'WhatsApp').forEach(f => closeFu(f, 'Asked for no more messages')); } const m = S.msgs.find(m => m.id === 'missed_' + c.id); if (m && m.state === 'ready') m.state = 'stopped'; if (had) theyReplied(c.id, text, true); }
      emit(); return { name: c ? c.name : one(x.name) || '+' + x.from, text };
    }
  };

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
      const k = to === 'followup' && o.up === 0 ? 'notcontacted' : to; if (to === 'followup') picked(c, o.up); else if (to === 'contacted') picked(c, 1);
      /* moving a client you spoke to counts as a call, once per client per day */
      if (c.status !== to && spoke(to) && o.owner !== 'jarvis' && !o.send) {
        const x = S.calls.filter(x => x.clientId === id && !x.off && x.at >= dayStart(o)).pop();
        if (x) x.k = k; else S.calls.push({ clientId: id, at: Date.now(), k, f: c.status === 'followup' || openFus(id).length ? 1 : 0 });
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
    ['projects', 'quotes', 'msgs', 'replies'].forEach(k => { S[k] = S[k].filter(a => a.clientId !== id); });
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
  /* the day somebody means in a note: "call in another week", "after 2 weeks", "on 5 Jan", "next Monday at 4 pm".
     Returns { day (midnight), time: 'HH:MM' or '' } or null. Only a suggestion: the screen always shows the date before it is saved. */
  function dateIn(text) {
    const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 }, MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const s = ' ' + String(text || '').toLowerCase().replace(/\b(a )?couple( of)?\b/g, '2').replace(/\b(a )?few\b/g, '3').replace(new RegExp('\\b(' + Object.keys(NUM).join('|') + ')\\b', 'g'), w => NUM[w]).replace(/\b(another|next|a|an) (?=(week|month)\b)/g, '1 ') + ' ';
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const add = n => { const d = new Date(t0); d.setDate(d.getDate() + n); return d; };
    const on = (d, m, y) => { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? x : null; };
    const next = (d, m) => { const x = on(d, m, t0.getFullYear()); return x && x < t0 ? on(d, m, t0.getFullYear() + 1) : x; };
    let m, r = null;
    if ((m = s.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (' + MON.join('|') + ')[a-z]*\\b')))) r = next(+m[1], MON.indexOf(m[2]));
    else if ((m = s.match(new RegExp('\\b(' + MON.join('|') + ')[a-z]* (\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)')))) r = next(+m[2], MON.indexOf(m[1]));
    else if ((m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/)) && m[0] !== '24/7') r = next(+m[1], m[2] - 1);
    else if (/\bday after tomorrow\b/.test(s)) r = add(2);
    else if (/\b(tomorrow|tmrw)\b/.test(s)) r = add(1);
    else if ((m = s.match(/(\b(?:since|last|past|for|from) )?\b(\d{1,3})(?: ?(?:-|to|or) ?\d{1,3})? ?(day|week|month)s?\b( ago| old| back)?/)) && !m[1] && !m[4]) {
      if (m[3] === 'month') { const n = +m[2], x = new Date(t0.getFullYear(), t0.getMonth() + n, 1), last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); x.setDate(Math.min(t0.getDate(), last)); r = n <= 24 ? x : null; }
      else r = add(m[2] * (m[3] === 'week' ? 7 : 1));
    }
    else if (/\b(month end|end of (the |this )?month)\b/.test(s)) r = new Date(t0.getFullYear(), t0.getMonth() + 1, 0);
    else if ((m = s.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)) && !new RegExp('\\b(last|every) ' + m[1]).test(s)) r = add(((DAYS.indexOf(m[1]) - t0.getDay() + 7) % 7) || 7);
    else if ((m = s.match(/\b(?:on|by|after|before) (?:the )?(\d{1,2})(?:st|nd|rd|th)\b/))) { for (let i = 0; i < 3 && !r; i++) { const x = new Date(t0.getFullYear(), t0.getMonth() + i, 1), y = on(+m[1], x.getMonth(), x.getFullYear()); if (y && y > t0) r = y; } }
    if (!r || r - t0 > 740 * DAY) return null;
    const h = s.match(/\b(1[0-2]|0?[1-9])(?::([0-5]\d))? ?(am|pm)\b/);
    const w = !h && s.match(/\bat (1[0-2]|[1-9])(?::([0-5]\d))?(?= *(?:$|[.,!?]|o.?clock|for |to |and |on |in ))/);   // "at 5" means 5 in the afternoon, "at 10" the morning
    if (w) return { day: r.getTime(), time: String(+w[1] < 8 ? +w[1] + 12 : +w[1]).padStart(2, '0') + ':' + (w[2] || '00') };
    return { day: r.getTime(), time: h ? String(h[1] % 12 + (h[3] === 'pm' ? 12 : 0)).padStart(2, '0') + ':' + (h[2] || '00') : '' };
  }
  /* d.swap: the new date takes the place of the old one (a meeting only replaces a meeting) */
  function addFollowup(d, silent) {
    const c = client(d.clientId);
    if (!c || (closed(c.status) && !(c.status === 'accepted' && d.channel === 'Meeting'))) return null;   // closed clients are never followed up; an accepted one can still book a meeting
    const owner = d.owner === 'jarvis' && texts(d.channel) ? 'jarvis' : 'me';
    let due = +d.due || Date.now() + HOUR;
    const moved = owner === 'jarvis' && respectQuiet(due) !== due;
    if (moved) due = respectQuiet(due);
    const f = { id: d.id || uid('f'), clientId: d.clientId, due, channel: d.channel || 'Call', owner, note: d.note || '', done: false, doneAt: null, outcome: '', doneBy: null, createdAt: Date.now() };
    if (+d.mins > 0 && f.channel === 'Meeting') f.mins = Math.min(480, +d.mins);
    if (d.send && owner === 'me' && f.channel === 'WhatsApp') { f.send = 1; if (one(d.memo)) f.memo = one(d.memo).slice(0, 300); f.note = one(f.note).slice(0, 420); if (f.note) f.ai = d.ai === 'done' ? 'done' : 'own'; }   // the note is what the client reads; memo is private
    if (d.swap) openFus(c.id).filter(x => (x.channel === 'Meeting') === (f.channel === 'Meeting')).forEach(x => closeFu(x, 'Replaced by a new date'));
    S.followups.push(f);
    log(d.clientId, d.by || 'me', 'followup', `${f.channel} planned for ${when(due)}${owner === 'jarvis' ? ', assigned to Jarvis' : ''}${moved ? ' (moved out of quiet hours)' : ''}.`);
    /* a client with a meeting booked stays there when a call is planned as well */
    const to = f.channel === 'Meeting' ? 'meeting' : c.status === 'meeting' && openFus(c.id).some(x => x.channel === 'Meeting') ? 'meeting' : 'followup';
    if (c.status !== to && c.status !== 'accepted' && !(d.by === 'jarvis' && c.value > S.settings.jarvis.askAbove)) { move(c, to, d.by || 'me'); touch(c); }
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
    if (path === 'valuation' && val) {   // remember each update; a new target or date starts a new climb
      const p = o.valuation, now = Date.now(), mid = x => (x.low + x.high) / 2, same = p.target === val.target && p.by === val.by, s = same ? p.start || { at: S.settings.statsFrom || now, mid: mid(p) } : { at: now, mid: mid(val) };
      val = { low: val.low, high: val.high, target: val.target, by: val.by, start: s, log: (p.log || []).filter(x => !sameDay(x.at, now)).concat({ at: now, mid: mid(val) }).slice(-80) };
    }
    o[k[k.length - 1]] = val; emit();
  }
  function markRead(ids) { (ids || alerts().map(a => a.id)).forEach(i => S.read[i] = 1); emit(); }

  /* ---------- alerts ---------- */
  function alerts() {
    const t = Date.now(), out = [];
    S.approvals.filter(a => a.state === 'pending').forEach(a => { const c = client(a.clientId); if (c) out.push({ id: 'ap_' + a.id, kind: 'neg', tag: 'Needs you', at: a.at, clientId: c.id, approval: a.id, text: esc(a.text) }); });
    S.followups.filter(f => !f.done).forEach(f => {
      const c = client(f.clientId); if (!c || off(f, c)) return;
      const who = f.owner === 'jarvis' ? ' Jarvis has it.' : '';
      if (f.due < t) out.push({ id: 'od_' + f.id, kind: 'neg', tag: 'Overdue', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} was due ${rel(f.due)}.${who}` });
      else if (f.due - t < HOUR) out.push({ id: 'ds_' + f.id, kind: 'warn', tag: 'Due soon', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} ${rel(f.due)}.${who}` });
    });
    S.clients.filter(c => t - c.createdAt < DAY && c.status === 'new').forEach(c => out.push({ id: 'nl_' + c.id, kind: 'warn', tag: 'New lead', at: c.createdAt, clientId: c.id, text: `<b>${esc(c.name)}</b>, ${esc(c.category)}, ${inr(c.value)}. Not called yet.` }));
    S.activity.filter(a => a.by === 'jarvis' && t - a.at < DAY && a.type !== 'created').forEach(a => { const c = client(a.clientId); if (c) out.push({ id: 'jv_' + a.id, kind: 'pos', tag: 'Jarvis', at: a.at, clientId: c.id, text: `<b>${esc(c.name)}</b>: ${esc(a.text)}` }); });
    S.replies.filter(r => !r.done).forEach(r => out.push({ id: 're_' + r.id, kind: 'pos', tag: 'Reply', at: r.at, clientId: r.clientId, text: `<b>${esc(r.name || '+' + r.from)}</b>: ${esc(r.text.slice(0, 120))}` }));
    payDue().forEach(p => out.push({ id: 'pd_' + p.id + p.payBy, kind: p.payBy < t ? 'neg' : 'warn', tag: 'Payment', at: p.payBy, clientId: p.clientId, text: `<b>${esc(client(p.clientId).name)}</b>: ${inrFull(nextPay(p))} due ${date(p.payBy)}.` }));
    const rank = { Reply: 0, 'Needs you': 0, Payment: 1, Overdue: 1, 'Due soon': 2, 'New lead': 3, Jarvis: 4 };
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
    const now = Date.now(), end = new Date().setHours(23, 59, 59, 999), next = {}, tried = {}, msg = {};
    S.followups.forEach(f => { if (!f.done && kindOf(f) === 'msg') msg[f.clientId] = 1; else if (!f.done && (!next[f.clientId] || f.due < next[f.clientId].due)) next[f.clientId] = f; });
    S.calls.forEach(x => { if (sameDay(x.at, now) && x.k === 'notcontacted') tried[x.clientId] = x.at; });
    return S.clients.filter(c => !closed(c.status)).map(c => ({ c, f: next[c.id] || null }))
      .filter(q => (q.f ? q.f.due <= (q.f.channel === 'Meeting' ? now : end) : !msg[q.c.id] && (q.c.status === 'new' || q.c.status === 'notcontacted') && !(S.settings.auto.retry && (spent(q.c) || q.c.retryAt > end))))
      .sort((a, b) => (tried[a.c.id] || 0) - (tried[b.c.id] || 0) || (a.f ? 0 : a.c.retryAt ? 1 : 2) - (b.f ? 0 : b.c.retryAt ? 1 : 2) || (a.f ? a.f.due - b.f.due : ORDER[a.c.status] - ORDER[b.c.status] || b.c.createdAt - a.c.createdAt));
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
  const OPS = { logCall, undoLast, setPicked, countCalls, adoptFollowups, addClient, updateClient, setStatus, deleteClient, addFollowup, completeFollowup, reassign, removeFollowup, decide, setSetting, markRead, jarvisApply, importAll, reset, importClients,
    setKind, theyReplied, spread, undoSpread, dropLead, tryAgain, queueMsg, msgSent, msgBack, msgStop, msgEdit, noMessages, replyRead, jarvisOff, addProject, updateProject, addPayment, removePayment, deleteProject, saveQuote, callResult, replyStep, hideNumber, addLeads, leadArea, dropLeads, dealOk, haveInfo };
  function applyOp(nm, args) {
    if (!Object.prototype.hasOwnProperty.call(OPS, nm)) throw new Error('Unknown operation ' + nm);
    return OPS[nm].apply(null, Array.isArray(args) ? args : []);
  }

  const Store = {
    STATUSES, ORDER, LISTS, closed, spoke, texts, dated, dupFinder, dial, strays, callQueue, callsToday, DAY, HOUR, esc, inr, inrFull, time, date, when, rel, sameDay, name,
    get state() { return S; }, on: f => (subs.add(f), () => subs.delete(f)),
    client, clients, followups, nextFollowup, activity, alerts, stats,
    BRAND, reach, unwritten, waiting, kindOf, line, dateIn, TEMPLATES, STAGES, PLANS, SITE, RESULTS, retryTime, workday, threads, suggest, slots, deal, advance, lastQuote, off, OPEN_H, SHUT_H, msgText, canMsg, noReply, lateCalls, nextPay, paid, balance, payDue, week, span, hours, goal, monday, bestTime, today, ampm, srv,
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
  Store.saved = () => chain;                        // resolves once every change so far is on the server
  Store.refresh = () => (Store.mode === 'remote' ? chain.then(() => pull(true)).catch(() => {}) : Promise.resolve());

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
