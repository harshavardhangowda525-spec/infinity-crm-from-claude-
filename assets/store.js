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

  /* types of business: key, name, "a website we made for …", "I make websites for …", words that give it away (first match wins) */
  const TYPES = [
    ['dental', 'Dentist', 'a dental clinic', 'dental clinics', /dent(al|ist)|smile|tooth|teeth|orthodon/i],
    ['physio', 'Physiotherapist', 'a physiotherapy clinic', 'physiotherapy clinics', /physio|rehab/i],
    ['gym', 'Gym', 'a gym', 'gyms', /\bgyms?\b|fitness|crossfit|yoga|zumba/i],
    ['salon', 'Salon', 'a salon', 'salons', /salon|beauty|\bspa\b|\bhair|parlou?r|make ?up/i],
    ['food', 'Restaurant or café', 'a restaurant', 'restaurants', /restaurant|caf[eé]|\bfoods?\b|bakery|kitchen|biryani|coffee/i],
    ['school', 'School or coaching', 'a school', 'schools', /school|academy|coaching|tuition|institute|education|college|montessori/i],
    ['estate', 'Real estate', 'a real estate business', 'real estate businesses', /real estate|realt(y|or)|propert(y|ies)|builders?\b|developers\b|construction/i],
    ['clinic', 'Clinic or doctor', 'a clinic', 'clinics', /clinic|hospital|doctor|\bdr\b|health|diagnos|ayur|\bskin\b|derma/i],
    ['shop', 'Shop', 'a shop', 'shops', /\bshop|\bstores?\b|retail|boutique|jewel|furniture|\bmart\b|textile/i],
    ['other', 'Anything else', '', 'local businesses', /^/]];
  const SAY = [
    { q: 'It’s too costly', a: 'I understand. We can start with one simple page and add the rest later.', t: 'What did you have in mind to spend?', ok: 0 },
    { q: 'I already have a website', a: 'Good. Does it bring you new customers every month?', t: 'Can I look at it and tell you what I would change?', ok: 0 },
    { q: 'Call me later', a: 'Sure. I’ll call when you’re free, so I don’t disturb you.', t: 'Which day and time suit you?', ok: 0 },
    { q: 'I get enough customers', a: 'That’s great. A site saves you time, because people stop calling for timings and prices.', t: 'How many such calls do you get in a day?', ok: 0 }];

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
      samples: Object.fromEntries(TYPES.map(t => [t[0], ''])),   // links to past work, one per type of business
      say: SAY.map(x => Object.assign({}, x)),   // answers for hard moments on a call
      auto: {
        spread: false, perDay: 15, retry: true, retryDays: 2, retryMax: 4, morning: true, remind: true, missed: true,
        leads: true, weekly: true, backup: true,
        best: true,                     // the call list starts with the clients most likely to say yes
        referral: true,                 // 30 days after a yes, Pulse asks for one more name
        series: true, seriesDays: [3, 7],      // days before message 2 and message 3
        lines: ['We are checking in about your website.', 'Would you like to see some websites we made for businesses like yours?', 'Is this still something you want to do? If now is not a good time, just tell us.'],
        write: true,                    // Pulse writes the follow-up line itself, from your note and past chats
        mode: 'tap', siteKey: ''        // mode: 'tap' = you press send in your own WhatsApp, 'auto' = official WhatsApp sends
      }
    };
  }

  function blank() { return { v: 1, schema: 3, clients: [], followups: [], activity: [], calls: [], undo: null, approvals: [], read: {}, notified: {}, projects: [], quotes: [], income: [], kept: {}, msgs: [], replies: [], hide: [], did: [], settings: defaults() }; }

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
    S.settings.samples = Object.assign(defaults().samples, S.settings.samples || {});
    S.kept = S.kept || {};
    ['projects', 'quotes', 'income', 'msgs', 'replies', 'did', 'hide'].forEach(k => { S[k] = S[k] || []; });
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
    if ('value' in patch) { c.value = Math.max(0, +patch.value || 0); }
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
    S.undo = token ? { token, clientId: c.id, client: JSON.parse(JSON.stringify(c)), followups: JSON.parse(JSON.stringify(S.followups.filter(f => f.clientId === c.id))), calls: JSON.parse(JSON.stringify(S.calls.filter(x => x.clientId === c.id))), msgs: S.msgs.filter(m => m.clientId === c.id).map(m => m.id), acts: S.activity.filter(a => a.clientId === c.id).map(a => a.id), open: S.replies.filter(r => r.clientId === c.id && !r.done).map(r => r.id) } : null;
  }
  function undoLast(token) {
    const u = S.undo; if (!u || !token || u.token !== token) return;
    const i = S.clients.findIndex(c => c.id === u.clientId); if (i < 0) return;
    S.clients[i] = u.client;
    S.followups = S.followups.filter(f => f.clientId !== u.clientId).concat(u.followups);
    S.calls = S.calls.filter(x => x.clientId !== u.clientId).concat(u.calls);
    S.activity = S.activity.filter(a => a.clientId !== u.clientId || u.acts.includes(a.id));
    if (u.msgs) S.msgs = S.msgs.filter(m => m.clientId !== u.clientId || m.state !== 'ready' || u.msgs.includes(m.id));
    if (u.open) S.replies.forEach(r => { if (u.open.includes(r.id)) delete r.done; });
    S.undo = null; emit();
  }
  function move(c, to, by) {
    if (c.status === to) return;
    const from = c.status;
    c.history.push({ at: Date.now(), from, to, by }); c.status = to;
    if (to === 'accepted') c.wonAt = Date.now();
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
    if (one(o.said) && !dated(to)) log(id, 'me', 'note', 'Note: ' + one(o.said).slice(0, 300));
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
    refer: { n: 'Referral', cat: 'MARKETING', tpl: 'pulse_referral', x: `Hello {{1}}, this is ${BRAND}. We hope your {{2}} is helping your business. Do you know one more business that needs a website or an app? Just send us their name and number here. Reply STOP if you don’t want messages from us.`, eg: ['Asha', 'website'] }
  };
  /* kinds Pulse no longer sends. Hidden from every list, but messages sent earlier can still be read. */
  Object.entries({
    pay: ['Payment', `Hello {{1}}, a reminder from ${BRAND}: {{2}} is due for your {{3}} project. Please tell us once it is paid. Thank you.`],
    quote: ['Quote', `Hello {{1}}, here is the quote you asked for from ${BRAND}. {{2}}, total {{3}}: {{4}} Tell us if you have any questions.`],
    details: ['Work and prices', `Hello {{1}}, this is ${BRAND}. Here are the services and prices you asked for: {{2}} Reply here with any question. Reply STOP if you don’t want messages from us.`],
    book: ['Booking link', `Hello {{1}}, this is ${BRAND}. As we discussed on the call, please pick a time for our meeting here: {{2}} You will get a confirmation as soon as you choose.`],
    step: ['Next step', `Hello {{1}}, this is ${BRAND}. For your {{2}} project, the next step is to {{3}}. You can do it on this page: {{4}} Reply here if you need help.`]
  }).forEach(([k, t]) => Object.defineProperty(TEMPLATES, k, { value: { n: t[0], x: t[1], gone: 1 } }));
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
      if (f.channel === 'WhatsApp') { const own = (f.send && one(f.note)) || line(f.step), add = f.plain || /https?:/.test(own) ? '' : sampleLine(c); want.set('fol_' + f.id, { kind: 'follow', at: f.due, vars: [hi, own + add], smp: add ? 1 : 0, c, f }); return; }
      if (!A.remind || f.due <= now) return;
      let a = f.due - DAY; const h = new Date(a).getHours();
      if (h < OPEN_H) a = hour(a, OPEN_H); else if (h >= SHUT_H) a = hour(a, 20, 30);
      if (a > f.createdAt && now < f.due - 3 * HOUR && now < hour(f.due, 0)) want.set(`day_${f.id}_${f.due}`, { kind: 'day', at: a, vars: [hi, date(f.due), ampm(f.due)], c, f });
      a = Math.max(f.due - 2 * HOUR, hour(f.due, OPEN_H));
      if (a > f.createdAt && a <= f.due - 45 * 6e4 && now < f.due - 10 * 6e4) want.set(`soon_${f.id}_${f.due}`, { kind: 'soon', at: a, vars: [hi, ampm(f.due)], c, f });
    });
    /* one more name, 30 days after a yes. Once per client. */
    if (A.referral) S.clients.forEach(c => {
      if (c.status !== 'accepted' || !c.wonAt || c.askedRef || !canMsg(c)) return;
      const a = hour(workday(c.wonAt + 30 * DAY), 11); if (now > a - 3 * DAY && now < a + 30 * DAY) want.set('refer_' + c.id, { kind: 'refer', at: a, vars: [one(c.contact || c.name), /app/i.test(c.service) && !/web/i.test(c.service) ? 'app' : 'website'], c, f: { id: '' } });
    });
    S.msgs = S.msgs.filter(m => {
      if (TEMPLATES[m.kind].gone && !['sent', 'sending'].includes(m.state)) return false;
      const c = byId.get(m.clientId), w = want.get(m.id); if (!c) return false;
      if (w) { if (m.state === 'ready') { if (m.at !== w.at) delete m.told; m.at = w.at; m.vars = w.vars; if (w.smp) m.smp = 1; else delete m.smp; } want.delete(m.id); return true; }
      if (m.state !== 'ready') return now - (m.doneAt || m.at) < 45 * DAY || m.kind === 'missed';   // the missed-call message goes once per client
      if (['day', 'soon', 'follow', 'refer'].includes(m.kind)) return false;
      if (m.kind === 'missed' && (spoke(c.status) || !A.missed)) return false;
      return canMsg(c) && now - m.at < 7 * DAY;
    });
    want.forEach((w, id) => S.msgs.push({ id, clientId: w.c.id, kind: w.kind, at: w.at, vars: w.vars, state: 'ready', ref: w.f.id, smp: w.smp || undefined }));
  }
  /* the message after a missed call */
  function queueMsg(kind, clientId, x, silent) {
    const c = client(clientId); x = x || {}; if (!canMsg(c)) return { ok: false, reason: c && c.noMsg ? 'This client asked for no messages' : 'No phone number saved' };
    const hi = one(c.contact || c.name); let id, vars;
    if (kind === 'missed') { id = 'missed_' + c.id; vars = [hi]; }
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
    if (m.smp || (m.kind === 'follow' && /https?:/.test(m.vars[1] || ''))) c.smpAt = Date.now(); if (m.kind === 'refer') c.askedRef = Date.now();
    if (by === 'auto') did(`${TEMPLATES[m.kind].n} message sent to ${c.name}`, msgText(m), c.id);
  }
  function msgSent(id, o = {}) { sweep(); const m = S.msgs.find(m => m.id === id); if (!m || !['ready', 'failed'].includes(m.state)) return; const c = client(m.clientId); if (c) remember(c, o.token); sentMsg(m, 'me', o); emit(); }
  /* undo of "sent" or "skip" */
  function msgBack(id, token) { const m = S.msgs.find(m => m.id === id); if (!m || m.by === 'auto') return; m.state = 'ready'; delete m.doneAt; delete m.by; if (token) undoLast(token); const c = client(m.clientId); if (c) { if (m.smp) delete c.smpAt; if (m.kind === 'refer') delete c.askedRef; }
    const f = m.kind === 'follow' && S.followups.find(f => f.id === m.ref);
    if (f && f.done && !closed((client(f.clientId) || {}).status)) { f.done = false; f.doneAt = f.doneBy = null; f.outcome = ''; S.followups = S.followups.filter(x => x.id !== f.id + 'n' || x.done); }
    emit(); }
  function msgStop(id) { sweep(); const m = S.msgs.find(m => m.id === id); if (!m || !['ready', 'failed'].includes(m.state)) return; m.state = 'stopped'; m.doneAt = Date.now(); if (m.kind === 'refer') client(m.clientId).askedRef = Date.now(); if (m.kind === 'follow') { const f = S.followups.find(f => f.id === m.ref); if (f && !f.done) toCall(f); } emit(); }
  /* your own words for a follow-up message; empty: Pulse writes it again */
  function msgEdit(id, text) { sweep(); const m = S.msgs.find(m => m.id === id), f = m && m.kind === 'follow' && ['ready', 'failed'].includes(m.state) && S.followups.find(f => f.id === m.ref); if (!f || f.done) return { ok: false }; f.send = 1; rewrite(f); f.note = one(text).slice(0, 420); if (f.note) { f.ai = 'own'; f.plain = 1; } else delete f.plain; emit(); return { ok: true }; }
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
    if (/\b(prices?|pricing|costs?|how much|charges?|rates?|quot(e|ation)|budget|packages?|kitna|esthu)\b/.test(s)) return call ? { a: 'price' } : null;
    const d = last.map(dateIn).filter(Boolean).pop(); if (d && call) return { a: 'date', due: d.time ? new Date(d.day).setHours(...d.time.split(':'), 0, 0) : 0, day: d.day };
    if (!call) return null;
    if (/\b(meet|meeting|visit|zoom|google meet)\b/.test(s)) return { a: 'meet' };
    return { a: 'today' };
  }
  const settleThread = key => S.replies.forEach(r => { if (!r.out && (r.clientId || r.from) === key) r.done = 1; });
  /* does the step and marks the chat as handled. o: { due, note, token, day, fid, bt } */
  function replyStep(key, act, o = {}) {
    const c = client(key); let out = { ok: true };
    if (act === 'reopen') { const L = S.replies.filter(r => !r.out && (r.clientId || r.from) === key).pop(); if (L) delete L.done; emit(); return out; }
    if (!c) { if (act === 'done') settleThread(key); emit(); return out; }
    remember(c, o.token);
    if (act === 'date' || act === 'today' || act === 'price') {
      openFus(key).filter(f => kindOf(f) !== 'meeting').forEach(f => closeFu(f, 'Replaced by a new date'));
      if (!addFollowup({ id: o.fid, clientId: key, due: +o.due || Date.now(), channel: 'Call', owner: 'me', note: (act === 'price' ? 'They asked the price' : 'They replied') + (o.note ? ': ' + one(o.note).slice(0, 200) : '') }, true)) out = { ok: false };
    } else if (act === 'stop') { openFus(key).filter(f => kindOf(f) === 'msg').forEach(toCall); c.noMsg = 1; log(key, 'me', 'note', 'Asked for no more messages.'); }
    else if (act === 'close') { c.lostReason = 'Not interested'; move(c, 'rejected', 'me'); openFus(key).forEach(f => closeFu(f, 'Not interested')); }
    if (out.ok) settleThread(key); touch(c); emit(); return out;
  }
  function hideNumber(from, on) { from = String(from || ''); if (!/^\d{6,20}$/.test(from)) return; S.hide = S.hide.filter(x => x !== from); if (on) S.hide = S.hide.concat(from).slice(-500); emit(); }
  /* the number of a new client: their earlier messages move under the client */
  function adoptReplies(id) { const c = client(id), t = c && tail(c.phone); if (!t) return; S.replies.forEach(r => { if (!r.clientId && tail('+' + r.from) === t) { r.clientId = id; if (!r.out) r.name = c.name; } }); }

  /* Jarvis's open follow-ups become messages from Pulse (or calls, without a number), and Jarvis is switched off */
  function jarvisOff() { const l = S.followups.filter(f => !f.done && f.owner === 'jarvis'); S.settings.jarvis.linked = false; l.forEach(f => { if (!canMsg(client(f.clientId))) toCall(f); }); setKind(l.filter(f => f.owner === 'jarvis').map(f => f.id), 'msg'); return { ok: true, n: l.length }; }

  /* ---------- money that came in ----------
     S.income: { id, at, amount, clientId }. Payments saved with old projects still count. */
  const moneyList = () => S.income.concat(...S.projects.map(p => (p.payments || []).map(x => ({ id: x.id, at: x.at, amount: x.amount, clientId: p.clientId, old: 1 }))));
  const moneyIn = (start, end) => moneyList().reduce((a, x) => a + (x.at >= start && x.at < end ? x.amount : 0), 0);
  function addIncome(x) {
    const n = Math.round(+(x && x.amount) || 0); if (!(n > 0) || n > 1e9) return { ok: false };
    const c = x.clientId && client(x.clientId), at = Math.min(+x.at || Date.now(), Date.now());
    if (S.income.some(y => y.id === x.id)) return { ok: true };
    S.income.push({ id: x.id || uid('in'), at, amount: n, clientId: c ? c.id : '' });
    if (c) log(c.id, 'me', 'note', `Payment received: ${inrFull(n)}.`); emit(); return { ok: true };
  }
  function removeIncome(id) { S.income = S.income.filter(x => x.id !== id); emit(); }
  /* the last n months, oldest first */
  function months(n = 6) {
    const L = moneyList(), d = new Date();
    return Array.from({ length: n }, (_, i) => { const a = new Date(d.getFullYear(), d.getMonth() - n + 1 + i, 1).getTime(), z = new Date(d.getFullYear(), d.getMonth() - n + 2 + i, 1).getTime(), list = L.filter(x => x.at >= a && x.at < z).sort((x, y) => y.at - x.at); return { at: a, end: z, list, total: list.reduce((s, x) => s + x.amount, 0) }; });
  }

  /* ---------- samples of your work ---------- */
  function typeOf(c) {
    const kind = (String(c.notes || '').match(/^Type: .*$/m) || [''])[0], hit = t => TYPES.find(x => x[0] !== 'other' && x[4].test(t));
    return hit(c.name) || hit(kind) || hit(c.category || '') || TYPES[TYPES.length - 1];
  }
  const link = u => /^https?:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(u || '') ? u : '';
  function sample(c) {
    const L = S.settings.samples, t = typeOf(c), u = link(L[t[0]]) || (t[0] === 'dental' || t[0] === 'physio' ? link(L.clinic) : ''), any = link(L.other), k = link(L[t[0]]) ? t : TYPES.find(x => x[0] === 'clinic');
    return u ? { url: u, text: k[2] ? `Here is a website we made for ${k[2]}: ${u}` : `Here is a website we made: ${u}` } : any ? { url: any, text: `Here is a website we made: ${any}` } : null;
  }
  /* added to one follow-up message per client */
  const sampleLine = c => { const x = !c.smpAt && sample(c); return x ? ' ' + x.text : ''; };

  /* ---------- your own words about each client ----------
     newest private note and newest message from them. Lines Pulse wrote itself don't count. */
  const MADE = /^(They replied|They asked the price|No reply to \d|From Jarvis|Last try|Booked by the client|After the meeting$|They didn’t come)/;
  function wordsOf(id) {
    const W = new Map(), put = (cid, k, at, t) => { t = one(t); if (!t || (id && cid !== id)) return; const w = W.get(cid) || {}; if (!w[k] || at >= w[k].at) w[k] = { at, t }; W.set(cid, w); };
    S.followups.forEach(f => { if (f.owner !== 'me' || f.closed && !f.memo && f.send) return; const n = f.memo || (f.send ? '' : f.note); if (n && !MADE.test(n)) put(f.clientId, 'note', f.createdAt, n.replace(/^After the meeting\. /, '')); if (f.done && !f.closed && f.outcome && f.outcome !== 'Message sent') put(f.clientId, 'note', f.doneAt, f.outcome); });
    S.activity.forEach(a => { if (a.type === 'note' && /^Note: /.test(a.text)) put(a.clientId, 'note', a.at, a.text.slice(6)); });
    S.replies.forEach(r => { if (!r.out && r.clientId) put(r.clientId, 'said', r.at, r.text); });
    return W;
  }
  const TOPIC = [['price', /\b(prices?|pricing|costs?|quot(e|ation)|estimate|budget|charges?|rates?)\b/i, 'Asked about the price'], ['work', /\b(samples?|portfolio|demo|previous work|examples?)\b/i, 'Wants to see your work'], ['decide', /\b(son|daughter|wife|husband|partner|brother|father|boss|management|discuss|think about|thinking|decide)\b/i, 'Is talking it over'], ['details', /\b(details|proposal|brochure|interested|keen)\b/i, 'Wants to know more'], ['later', /\b(later|call ?back|call after|busy|next (week|month))\b/i, 'Asked you to call back']];
  const NOPE = /\b(not interested|no need|don.?t (want|need)|too costly|no budget|not now)\b/i;
  const topic = t => t && !NOPE.test(t) ? TOPIC.find(x => x[1].test(t)) || null : null;

  /* types of business that pick up clearly more often at this hour, from your own calls (10 or more at about this time) */
  function goodNow() {
    const h = new Date().getHours(), T = {}, by = new Map(S.clients.map(c => [c.id, c])), out = new Set(); let all = 0, hit = 0;
    S.calls.forEach(x => { const c = !x.off && by.get(x.clientId); if (!c) return; const ok = x.k === 'notcontacted' ? 0 : 1; all++; hit += ok; if (Math.abs(new Date(x.at).getHours() - h) > 1) return; const k = typeOf(c)[0], t = T[k] = T[k] || [0, 0]; t[0]++; t[1] += ok; });
    Object.entries(T).forEach(([k, t]) => { if (t[0] >= 10 && t[1] / t[0] > Math.max(.3, hit / all * 1.2)) out.add(k); }); return out;
  }

  /* ---------- how likely is a yes ---------- v: 3 hot, 2 warm, 1 cold */
  function heat(c, f, W) {
    const w = (W || wordsOf(c.id)).get(c.id) || {}, now = Date.now(), r = reach(c), up = [], t = topic(w.note && w.note.t), add = (n, why) => up.push([n, why]); let down = 0;
    if (w.said && now - w.said.at < 7 * DAY && !NOPE.test(w.said.t)) add(40, 'Replied on WhatsApp ' + rel(w.said.at));
    if (c.source === 'Website form' && (c.status === 'new' || c.status === 'notcontacted')) add(45, 'Filled in your website form');
    if (c.source === 'Referral' && c.refBy) add(32, 'Came from a happy client');
    if (t) add({ price: 32, work: 30, details: 26, decide: 16, later: 6 }[t[0]], t[2]);
    if (W && W.now && W.now.size) { const T = typeOf(c); if (W.now.has(T[0])) add(8, T[3][0].toUpperCase() + T[3].slice(1) + ' usually pick up around now'); }
    if (r && r.up === 1) add(12, 'Picked up last time');
    if (f && f.due >= new Date().setHours(0, 0, 0, 0)) add(5, 'You planned it for today');
    if (c.tries) down += c.tries * 8; else if (r && r.up === 0) down += 6;
    if (w.note && NOPE.test(w.note.t)) down += 15;
    up.sort((a, b) => b[0] - a[0]); const n = up.reduce((a, x) => a + x[0], 0) - down;
    return { n, v: n >= 30 ? 3 : n >= 10 ? 2 : 1, why: up.slice(0, 2).map((x, i) => i ? x[1][0].toLowerCase() + x[1].slice(1) : x[1]).join(', ') || (c.tries ? `No answer ${c.tries === 1 ? 'once' : c.tries + ' times'}` : r && r.up === 0 ? 'Didn’t pick up last time' : c.status === 'new' ? 'New lead' : 'Nothing written down') };
  }

  /* ---------- before you call: what happened, how to start, what to find out ---------- */
  function brief(c) {
    const w = wordsOf(c.id).get(c.id) || {}, r = reach(c), T = typeOf(c), calls = S.calls.filter(x => x.clientId === c.id && !x.off), miss = calls.filter(x => x.k === 'notcontacted').length, talk = calls.filter(x => x.k !== 'notcontacted').pop();
    const said = w.said && (!w.note || w.said.at > w.note.at) ? w.said : null, go = !!said || !!(r && r.go), t = topic(said ? said.t : w.note && w.note.t), k = t && t[0], cut = x => x.length > 150 ? x.slice(0, 150) + '…' : x;
    const svc = /app/i.test(c.service) && !/web/i.test(c.service) ? 'an app' : 'a website', web = /^Has a website$/m.test(c.notes || '');
    const last = said ? `They wrote: “${cut(said.t)}”` : w.note ? cut(w.note.t) : go ? `You spoke${talk ? ' on ' + date(talk.at) : ' before'}. Nothing was written down.` : miss ? `You called ${miss === 1 ? 'once' : miss + ' times'}, no answer. You have never spoken.` : 'You have not called them yet.';
    const start = !go ? `“I make websites for ${T[3]} in Bengaluru. Is this a good time?”` : k === 'price' ? '“You asked me about the price. Do you have two minutes?”' : k === 'work' ? '“You wanted to see our work. Can I show you one website now?”' : k === 'decide' ? '“Did you get a chance to talk it over?”' : k === 'later' ? '“You asked me to call back. Is this a good time?”' : `“We spoke about ${svc} for your business. Is this a good time?”`;
    const find = !go ? (web ? 'Does their website bring them new customers?' : 'How do new customers find them today?') : k === 'price' ? 'What do they want to spend, and by when?' : k === 'decide' ? 'Who decides, and by when?' : k === 'work' ? 'Which one do they like, and why?' : 'What do they want it to do for them?';
    return { last, start, find, go };
  }
  /* one page for a meeting */
  const ASK = { dental: 'Which treatments do they want more of?', physio: 'Which treatments do they want more of?', clinic: 'Which treatments do they want more of?', gym: 'Do they want new members, or an app for the members they have?', salon: 'Do they want online booking?', food: 'Do they want table booking or online orders?', school: 'When do admissions open?', estate: 'How many projects should it show?', shop: 'Do they want to sell online?', other: 'What should it do for their business?' };
  function sheet(c) {
    const L = [], add = (at, t) => { t = one(t).slice(0, 220); if (t && !L.some(x => x.t === t)) L.push({ at, t }); };
    S.followups.forEach(f => { if (f.clientId !== c.id || f.owner !== 'me' || (f.channel === 'Meeting' && !f.done)) return; const n = f.memo || (f.send ? '' : f.note); if (n && !/^(No reply to \d|Last try)/.test(n)) add(f.createdAt, n); if (f.done && !f.closed && f.outcome && f.outcome !== 'Message sent') add(f.doneAt, f.outcome); });
    S.activity.forEach(a => { if (a.clientId === c.id && a.type === 'note' && /^Note: /.test(a.text)) add(a.at, a.text.slice(6)); });
    S.replies.forEach(r => { if (r.clientId === c.id && !r.out) add(r.at, 'They wrote: ' + r.text); });
    const area = (String(c.notes || '').match(/^(?:Area|Address): *(.+)$/m) || [])[1] || '';
    return { told: L.sort((a, b) => b.at - a.at).slice(0, 5), notes: L.length ? '' : one(c.notes).slice(0, 300), ask: [ASK[typeOf(c)[0]], 'Who sends the photos, timings and address?', 'When do they want it live, and who says the final yes?'], map: `${c.name} ${area} Bengaluru`.replace(/\s+/g, ' '), type: typeOf(c)[1] };
  }
  /* after a meeting: 'yes' | 'think' | 'noshow' | 'no'. Not a call, so the call count stays. */
  function meetingDone(id, how, o = {}) {
    const c = client(id), W = { yes: 'They said yes', think: 'They are thinking', noshow: 'They didn’t come', no: 'They said no' }; if (!c || !Object.prototype.hasOwnProperty.call(W, how)) return { ok: false };
    const M = openFus(id).filter(f => f.channel === 'Meeting'); if (!M.length) return { ok: false };
    remember(c, o.token); const now = Date.now(), said = one(o.note).slice(0, 300);
    M.forEach(f => { f.done = true; f.doneAt = now; f.doneBy = 'me'; f.outcome = W[how]; if (how === 'noshow') f.closed = true; });
    log(id, 'me', 'meeting', 'Meeting: ' + W[how].toLowerCase() + '.'); if (said) log(id, 'me', 'note', 'Note: ' + said);
    if (how !== 'noshow') { c.met = 1; c.up = 1; }
    let f = null;
    if (how === 'yes' || how === 'no') { if (how === 'yes' || c.status !== 'accepted') { move(c, how === 'yes' ? 'accepted' : 'rejected', 'me'); openFus(id).forEach(x => closeFu(x, W[how])); } }
    else if (c.status !== 'accepted') {
      const msg = how === 'noshow' && canMsg(c), day = dayStart(o);
      openFus(id).forEach(x => closeFu(x, 'Replaced after the meeting'));
      f = addFollowup(msg ? { id: o.fid, clientId: id, due: now, channel: 'WhatsApp', owner: 'me', send: true, ai: 'own', note: 'We missed you at our meeting. When is a better time for you?', memo: 'They didn’t come to the meeting' } : { id: o.fid, clientId: id, due: workday(day + (how === 'think' ? 2 : 1) * DAY + 11 * HOUR), channel: 'Call', owner: 'me', note: how === 'think' ? ['After the meeting', said].filter(Boolean).join('. ') : 'They didn’t come to the meeting. Ask for a new time' }, true);
    }
    if (f && f.send) { f.plain = 1; sweep(); }   // no sample in this one
    touch(c); emit(); return { ok: true, due: f ? f.due : null, msg: f && f.send ? 'fol_' + f.id : null };
  }

  /* ---------- what you promised ----------
     read from your own notes of the last 7 days. Ticked ones are kept in S.kept. */
  const PEOPLE = 'son|daughter|wife|husband|brother|sister|father|partner|owner|manager|boss', WHAT = [['price', 'Send the price', '(?:the |a )?(?:prices?|pricing|cost|quot(?:e|ation)|estimate|rates?)'], ['samples', 'Send samples', '(?:some |the |our |a )?(?:samples?|portfolio|demo|previous work|our work|examples?|website links?)'], ['details', 'Send the details', '(?:the |all |more )?(?:details|info(?:rmation)?|proposal|brochure)']];
  function promiseIn(t) {
    const s = ' ' + t.toLowerCase() + ' ', out = [];
    WHAT.forEach(([k, n, re]) => { if (new RegExp(`\\b(send|share|mail|email|give|forward|show)(?: (?:him|her|them|me|it))? (?:[a-z]+ (?:and|&) )?${re}\\b|\\b(want|need|ask|asked|wants|needs|asking)(?:ed|s)?(?: for)? ${re}(?: \\w+){0,2} (?:on|by|in|over) (?:whatsapp|wa|mail|email)\\b`).test(s) && !/\b(already|don.?t|do not|not|they(?:.ll| will)|he(?:.ll| will)|she(?:.ll| will)|will he|have|has) (send|sent|share|shared|give|given)\b|\bsent\b/.test(s)) out.push([k, n]); });
    const p = s.match(new RegExp(`\\b(?:call|speak to|talk to|ring) (?:the |his |her |their )?(${PEOPLE})\\b|\\b(${PEOPLE}) (?:handles|decides|looks after|takes care)`)); if (p) out.push(['who', 'Call the ' + (p[1] || p[2])]);
    const a = /\b(show|share|explain)(?: (?:him|her|them))? (?:the |an |our )?app\b/.test(s); if (a) out.push(['app', 'Show the app idea']);
    return out;
  }
  function promises() {
    const now = Date.now(), out = new Map(), byId = new Map(S.clients.map(c => [c.id, c]));
    const read = (cid, at, text) => { const c = byId.get(cid); if (!c || c.status === 'rejected' || now - at > 7 * DAY || !text || MADE.test(text)) return;
      String(text).split(/[,.;\n]| and (?=call|send|share|will)| then /i).forEach(part => promiseIn(part).forEach(([k, n]) => { const id = `${cid}_${k}_${new Date(at).toISOString().slice(0, 10)}`; if (S.kept[id] || out.has(id)) return; const d = dateIn(part, at); out.set(id, { id, clientId: cid, k, n, note: one(text), due: d ? d.day : new Date(at).setHours(0, 0, 0, 0) }); })); };
    S.followups.forEach(f => { if (f.owner === 'me') { read(f.clientId, f.createdAt, f.memo || (f.send ? '' : f.note)); if (f.done && !f.closed) read(f.clientId, f.doneAt, f.outcome); } });
    S.activity.forEach(a => { if (a.type === 'note' && /^Note: /.test(a.text)) read(a.clientId, a.at, a.text.slice(6)); });
    /* the same promise written twice counts once, the newest one */
    const seen = new Set(); return [...out.values()].reverse().filter(p => { const k = p.clientId + p.k; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.due - b.due);
  }
  function keepPromise(id, on = true) {
    id = String(id || ''); const m = id.match(/^(.+)_([a-z]+)_\d{4}-\d\d-\d\d$/); if (!m) return; const old = Date.now() - 30 * DAY;
    if (on) promises().concat({ id }).forEach(p => { if (p.id === id) S.kept[p.id] = Date.now(); }); else delete S.kept[id];
    Object.keys(S.kept).forEach(k => { if (S.kept[k] < old) delete S.kept[k]; }); emit();
  }

  /* ---------- nobody forgotten ---------- clients you spoke to, open, with no next date */
  function forgotten() {
    const has = {}, W = wordsOf(); S.followups.forEach(f => { if (!f.done) has[f.clientId] = 1; });
    return S.clients.filter(c => (c.status === 'contacted' || c.status === 'followup') && !has[c.id]).map(c => ({ c, hot: heat(c, null, W) })).sort((a, b) => b.hot.n - a.hot.n || b.c.updatedAt - a.c.updatedAt).map(x => x.c);
  }
  /* free places from tomorrow on, at most perDay calls a day, none on Sunday */
  function filler(day) {
    const per = Math.max(1, S.settings.auto.perDay | 0), load = {}, key = t => new Date(t).setHours(0, 0, 0, 0), step = t => { const n = new Date(t); n.setDate(n.getDate() + 1); return n.getTime(); };
    S.followups.forEach(f => { if (!f.done && f.owner === 'me' && f.channel === 'Call' && f.due >= day) load[key(f.due)] = (load[key(f.due)] || 0) + 1; });
    const was = Object.assign({}, load); let d = step(day);
    return { was, load, step, per, next() { while ((load[d] || 0) >= per || new Date(d).getDay() === 0) d = step(d); const i = load[d] || 0; load[d] = i + 1; return d + 10 * HOUR + Math.min(i, 30) * 20 * 6e4; } };
  }
  /* the next 5 working days: calls planned already, and what planning everyone would add */
  function planDays(n) { const day = new Date().setHours(0, 0, 0, 0), F = filler(day), out = []; for (let i = 0; i < n; i++) F.next(); for (let d = F.step(day); out.length < 5; d = F.step(d)) if (new Date(d).getDay()) out.push({ at: d, n: F.was[d] || 0, add: (F.load[d] || 0) - (F.was[d] || 0) }); return out; }
  function planAll(o = {}) {
    const L = forgotten(), F = filler(dayStart(o)), W = wordsOf(), ids = [], was = {}; if (!L.length) return { ok: false, n: 0 }; let due = 0;
    L.forEach(c => {
      due = F.next(); was[c.id] = c.status; const w = W.get(c.id);
      if (c.status !== 'followup') { c.history.push({ at: Date.now(), from: c.status, to: 'followup', by: 'me', auto: true }); c.status = 'followup'; }
      const f = { id: uid('f'), clientId: c.id, due, channel: 'Call', owner: 'me', note: w && w.note ? w.note.t.slice(0, 300) : '', done: false, doneAt: null, outcome: '', doneBy: null, createdAt: w && w.note ? w.note.at : Date.now() };
      S.followups.push(f); ids.push(f.id);
    });
    S.planned = { at: Date.now(), n: L.length, until: due, ids, was }; S.undo = null;
    did(`Gave ${L.length} ${L.length === 1 ? 'client' : 'clients'} a next date, up to ${date(due)}`, `At most ${F.per} calls a day, none on Sunday`); emit(); return { ok: true, n: L.length, until: due };
  }
  function undoPlanAll() {
    const u = S.planned; if (!u) return; const ids = new Set(u.ids), back = new Set();
    S.followups = S.followups.filter(f => { if (!ids.has(f.id) || f.done) return true; back.add(f.clientId); return false; });
    S.clients.forEach(c => { const h = c.history[c.history.length - 1]; if (back.has(c.id) && c.status === 'followup' && u.was[c.id] !== 'followup' && h && h.auto) { c.history.pop(); c.status = u.was[c.id]; } });
    delete S.planned; emit();
  }

  /* a note on its own, for clients who already said yes */
  function addNote(id, text) { const c = client(id); if (!c || !one(text)) return { ok: false }; log(id, 'me', 'note', 'Note: ' + one(text).slice(0, 300)); touch(c); emit(); return { ok: true }; }
  /* an answer that worked: it moves up the list */
  function saidWorked(q) { const x = (S.settings.say || []).find(x => x.q === q); if (x) { x.ok = (x.ok || 0) + 1; emit(); } }

  /* a happy client answered with a name and number: a new lead */
  function referred(c, text) {
    const m = String(text).match(/(?:\+?91[\s-]?)?0?([6-9]\d{4}[\s-]?\d{5})(?!\d)/); if (!m || tail(m[1]) === tail(c.phone)) return;
    const nm = one(text.replace(m[0], ' ').replace(/\b(name|number|phone|contact|mobile|no|is|his|her|their|and|you can|please|sure|yes|yeah|ok|okay|hi|hello|thanks|thank you|sir|madam|my|friend|brother|sister|save|call|this|here|try|talk to|speak to)\b|[:\-–,.()]/gi, ' ')).slice(0, 80) || m[1], had = dupFinder().find(nm, m[1]); if (had) return;
    const n = addClient({ name: nm, phone: m[1], status: 'new', source: 'Referral', notes: `Referred by ${c.name}. They wrote: ${one(text).slice(0, 300)}` }); n.refBy = c.id;
    did(`New lead from ${c.name}: ${n.name}`, 'They answered your referral message', n.id);
  }

  /* ---------- type it once ----------
     "asha dental picked up, wants price, call after pongal" → who, what happened, when, and the note.
     cur: the client on the call card, used when no name is written. Nothing is saved here: the page shows it first. */
  const SAID = [
    ['rejected', /\b(not interested|no need|said no|says no|rejected|reject|don.?t (?:want|need)|doesn.?t (?:want|need)|wrong number)\b/],
    ['noanswer', /\b(no answer|no response|(?:did ?n.?t|did not|does ?n.?t|not|never|no one|nobody) (?:pick(?:ed|ing)?(?: up)?|answer(?:ed|ing)?|reachable)|unanswered|switched off|not reachable|ringing|rang out|cut the call)\b/],
    ['meeting', /\b(meeting|meet|visit|appointment)\b/],
    ['accepted', /\b(said yes|says yes|accepted|agreed|confirmed|deal done|closed the deal|paid(?: the)? advance)\b/],
    ['contacted', /\b(picked up|picked|answered|spoke|talked|contacted)\b/]];
  const FILL = new Set('call called calling try again back follow up him her them they on at by in the a an after before till until for to with and but then please will ill said me us is it next this coming day days week weeks month months tomorrow today tmrw evening morning afternoon night noon am pm oclock monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri sat sun jan feb mar apr may jun jul aug sep oct nov dec january february march april june july august september october november december pongal sankranti sankranthi diwali deepavali ugadi holi dasara dussehra christmas xmas new year one two three four five six seven ten couple few of booked fixed'.split(' '));
  const WHEN = /^(\d.*|to(day|morrow|night)|am|pm|noon|morning|evening|afternoon|days?|weeks?|months?|(mon|tues|wednes|thurs|fri|satur|sun)day|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december|pongal|diwali|sankranti)$/;
  const NOT = new Set('call called picked price website meeting tomorrow today evening morning answer after before next week month wants want need needs interested later back send samples not yes said and the for with app web spoke talked'.split(' '));
  const parts = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const near = (a, b) => { if (a === b) return 1; if (a.length < 4 || b.length < 4) return 0; if (b.startsWith(a) || a.startsWith(b)) return .8; if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return 0; let i = 0, x = a, y = b; while (x[i] === y[i] && i < x.length) i++; const rest = (p, q) => p === q; return rest(x.slice(i + 1), y.slice(i + 1)) || rest(x.slice(i + 1), y.slice(i)) || rest(x.slice(i), y.slice(i + 1)) ? .7 : 0; };
  function whoIn(text) {
    const phone = (String(text).replace(/[\s-]/g, '').match(/\d{10}/) || [])[0]; if (phone) { const c = S.clients.find(c => tail(c.phone) === phone); if (c) return { list: [c], sure: true, used: new Set() }; }
    const P = parts(text), T = P.concat(P.slice(1).map((w, i) => P[i] + w)).filter(w => w.length > 1 && !/^\d+$/.test(w)), N = S.clients.map(c => [c, [...new Set(parts(c.name))]]), freq = {}; N.forEach(([, n]) => n.forEach(w => { freq[w] = (freq[w] || 0) + 1; }));
    const total = Math.max(2, N.length), memo = {}, match = w => { if (w in memo) return memo[w]; let b = null; T.forEach(t => { if (NOT.has(t) && !(t === w && P[0] === t)) return; const k = near(t, w); if (k && (!b || k > b[1])) b = [t, k]; }); return memo[w] = b; };
    const L = []; N.forEach(([c, n]) => { let s = 0, miss = 0; const used = new Set(); n.forEach((w, i) => { const v = Math.log(1 + total / freq[w]), m = w.length > 1 && match(w); if (m) { s += v * m[1] * (i ? 1 : 1.25); used.add(m[0]); P.forEach((w, i) => { if (P[i + 1] && w + P[i + 1] === m[0]) used.add(w).add(P[i + 1]); }); } else miss += v; }); if (s > 0) L.push({ c, s: s - miss * .12, used, top: s }); });
    L.sort((a, b) => b.s - a.s || closed(a.c.status) - closed(b.c.status) || b.c.updatedAt - a.c.updatedAt); const a = L[0]; if (!a || a.top < Math.min(1.6, Math.log(1 + total) * .5)) return { list: [], sure: false, used: new Set() };
    const same = L.filter(x => x.s > a.s * .85); return { list: same.slice(0, 6).map(x => x.c), sure: same.length === 1, used: a.used };
  }
  function typed(text, cur) {
    const raw = one(text).replace(/\b(tom+or+ow|tmrw|tmr|tmw)\b/gi, 'tomorrow'); if (raw.length < 3) return null; const low = raw.toLowerCase().replace(/’/g, "'"), W = whoIn(raw), w0 = parts(raw)[0], says = SAID.some(x => { const m = low.match(x[1]); return m && m.index < 2; }) || FILL.has(w0) || NOT.has(w0), here = !W.list.length && says && cur ? client(cur) : null, d = dateIn(low);
    let to = (SAID.find(x => x[1].test(low)) || [])[0] || '', time = d ? d.time : ''; if (!time && d) time = /\bmorning\b/.test(low) ? '10:30' : /\bafternoon\b/.test(low) ? '15:00' : /\b(evening|night)\b/.test(low) ? '18:00' : '';
    let up = to === 'noanswer' ? 0 : to ? 1 : null;
    if (to === 'noanswer' && d) to = 'followup';
    else if ((to === 'contacted' || !to) && (d || /\b(call ?back|follow ?up|call (?:him |her |them )?(?:later|again|after))\b/.test(low))) { to = 'followup'; up = 1; }
    const first = W.used, note = raw.split(/[,;.]+(?=\s|$)|\s+(?:and|then|but)\s+/i).map(p => {
      let q = ' ' + p.replace(/’/g, "'") + ' '; SAID.forEach(x => { q = q.replace(new RegExp(x[1].source, 'gi'), ' '); });
      const w = q.trim().split(/\s+/).filter(Boolean), clean = x => parts(x)[0] || ''; let i = 0; while (i < w.length && (first.has(clean(w[i])) || !clean(w[i]))) { first.delete(clean(w[i])); i++; }
      let left = w.slice(i), k = 0, day = 0; while (k < left.length && (FILL.has(clean(left[k])) || /^\d/.test(clean(left[k])) || !clean(left[k]))) { if (WHEN.test(clean(left[k]))) day = k + 1; k++; } left = left.slice(day); return left.every(x => FILL.has(clean(x)) || /^\d/.test(clean(x)) || !clean(x)) ? '' : left.join(' ');
    }).filter(Boolean).join(', ');
    return { client: here || W.list[0] || null, list: W.list, sure: !!here || W.sure, here: !!here, to: to || (note || W.list.length ? 'contacted' : ''), up, day: d ? d.day : 0, time, won: !!((here || W.list[0]) && (here || W.list[0]).status === 'accepted' && !['meeting', 'rejected', 'accepted'].includes(to)), note: note ? note[0].toUpperCase() + note.slice(1) : '' };
  }

  /* ---------- the week ---------- */
  const monday = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); };
  function week(start) {
    const from = S.settings.statsFrom || 0, days = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = new Date(start); d.setDate(d.getDate() + i); return d.getTime(); }), e = new Date(start); e.setDate(e.getDate() + 7); const end = e.getTime();
    const inW = t => t >= start && t < end && t >= from, calls = S.calls.filter(x => !x.off && inW(x.at)), moved = k => S.clients.filter(c => c.history.some(h => h.to === k && !h.auto && h.from !== k && inW(h.at))).length;
    return { days: days.map(d => ({ at: d, n: calls.filter(x => sameDay(x.at, d)).length })), calls: calls.length, spoke: calls.filter(x => x.k !== 'notcontacted').length, meetings: moved('meeting'), won: moved('accepted'), money: moneyIn(start, end) };
  }
  /* everything Analytics shows for one stretch of time: results of the calls (also day by day), meetings, clients won, money */
  function span(start, end) {
    const from = Math.max(start, S.settings.statsFrom || 0), inS = t => t >= from && t < end, L = S.calls.filter(x => !x.off && inS(x.at)), res = Object.fromEntries(STATUSES.slice(1).map(s => [s.k, 0])), days = {};
    L.forEach(x => { if (!(x.k in res)) return; res[x.k]++; const d = new Date(x.at).setHours(0, 0, 0, 0); (days[d] = days[d] || {})[x.k] = (days[d][x.k] || 0) + 1; });
    const moved = k => S.clients.filter(c => c.history.some(h => h.to === k && !h.auto && h.from !== k && inS(h.at))).length;
    return { calls: Object.values(res).reduce((a, b) => a + b, 0), res, days, meetings: moved('meeting'), won: moved('accepted'), money: moneyIn(start, end) };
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
    return { meetings: S.followups.filter(f => !f.done && f.channel === 'Meeting' && sameDay(f.due, Date.now()) && client(f.clientId)).length, backs: Q.filter(q => q.f && q.f.channel !== 'Meeting').length + Q.filter(q => !q.f && q.c.retryAt).length, leads: S.clients.filter(c => c.status === 'new').length, msgs: S.msgs.filter(m => m.state === 'ready' && m.at <= end).length, late: lateCalls(new Date().setHours(0, 0, 0, 0)).length };
  }

  /* ---------- only the server calls these (srv) ---------- */
  const tail = p => { const d = dial(p); return d ? d.slice(-10) : ''; };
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
    tell() { const now = Date.now(); sweep(); const L = awake(now) ? S.msgs.filter(m => m.state === 'ready' && !m.told && m.at <= now && !waiting(m) && ['day', 'soon', 'follow', 'refer'].includes(m.kind)) : []; L.forEach(m => { m.told = 1; }); return L.map(m => ({ name: client(m.clientId).name, what: TEMPLATES[m.kind].n })); },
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
      if (c && c.askedRef && Date.now() - c.askedRef < 30 * DAY) referred(c, text);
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
  /* "after Pongal", "before Diwali". The dates that move each year are listed for the years known so far; the screen always shows the date. */
  const FEST = [[/new year/, '01-01'], [/pongal|sankranti|sankranthi/, '01-14', '01-17'], [/republic day/, '01-26'], [/independence day/, '08-15'], [/christmas|xmas/, '12-25'],
    [/holi/, '2027-03-22'], [/ugadi|yugadi/, '2027-04-07'], [/ganesha?( chaturthi| festival)?|ganpati/, '2027-09-04'], [/dasara|dussehra|dasera/, '2027-10-09'], [/diwali|deepavali/, '2027-10-29']];
  function festival(s, t0) {
    for (const [re, a, z] of FEST) {
      const m = s.match(new RegExp('\\b(after|post|before|by|on|until|till) (?:the )?(?:' + re.source + ')\\b')); if (!m) continue;
      const day = (md, y) => new Date((md.length > 5 ? md : y + '-' + md) + 'T00:00'), end = y => day(z || a, y);
      let y = t0.getFullYear(); if (a.length < 6 && end(y) < t0) y++; if (end(y) < t0) return null;
      const d = /after|post/.test(m[1]) ? end(y) : day(a, y); if (/after|post/.test(m[1])) d.setDate(d.getDate() + 1); if (m[1] === 'before') d.setDate(d.getDate() - 1);
      return d < t0 ? null : /after|post/.test(m[1]) ? new Date(workday(d.getTime())) : d;
    }
    return null;
  }
  /* the day somebody means in a note: "call in another week", "after 2 weeks", "on 5 Jan", "next Monday at 4 pm".
     Returns { day (midnight), time: 'HH:MM' or '' } or null. Only a suggestion: the screen always shows the date before it is saved. */
  function dateIn(text, base) {
    const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30 }, MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const s = ' ' + String(text || '').toLowerCase().replace(/\b(a )?couple( of)?\b/g, '2').replace(/\b(a )?few\b/g, '3').replace(new RegExp('\\b(' + Object.keys(NUM).join('|') + ')\\b', 'g'), w => NUM[w]).replace(/\b(another|next|a|an) (?=(week|month)\b)/g, '1 ') + ' ';
    const t0 = base ? new Date(base) : new Date(); t0.setHours(0, 0, 0, 0);
    const add = n => { const d = new Date(t0); d.setDate(d.getDate() + n); return d; };
    const on = (d, m, y) => { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? x : null; };
    const next = (d, m) => { const x = on(d, m, t0.getFullYear()); return x && x < t0 ? on(d, m, t0.getFullYear() + 1) : x; };
    let m, r = festival(s, t0);
    if (r) { /* found */ }
    else if ((m = s.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (' + MON.join('|') + ')[a-z]*\\b')))) r = next(+m[1], MON.indexOf(m[2]));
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
    const rank = { Reply: 0, 'Needs you': 0, Overdue: 1, 'Due soon': 2, 'New lead': 3, Jarvis: 4 };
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
  /* Who to call now. With "best first" the hot ones lead; otherwise by date: follow-ups due today or earlier (a meeting shows up once its time has passed, to ask how it went), then new, then not contacted. "No answer" goes to the end. */
  function callQueue() {
    const now = Date.now(), end = new Date().setHours(23, 59, 59, 999), next = {}, tried = {}, msg = {}, W = wordsOf(), best = (W.now = goodNow(), S.settings.auto.best), tier = q => best && q.hot.v === 3 ? 0 : q.f ? 1 : q.c.retryAt ? 2 : 3;
    S.followups.forEach(f => { if (!f.done && kindOf(f) === 'msg') msg[f.clientId] = 1; else if (!f.done && (!next[f.clientId] || f.due < next[f.clientId].due)) next[f.clientId] = f; });
    S.calls.forEach(x => { if (sameDay(x.at, now) && x.k === 'notcontacted') tried[x.clientId] = x.at; });
    return S.clients.filter(c => !closed(c.status)).map(c => ({ c, f: next[c.id] || null }))
      .filter(q => (q.f ? q.f.channel !== 'Meeting' && q.f.due <= end : !msg[q.c.id] && (q.c.status === 'new' || q.c.status === 'notcontacted') && !(S.settings.auto.retry && (spent(q.c) || q.c.retryAt > end))))
      .map(q => Object.assign(q, { hot: heat(q.c, q.f, W) }))
      .sort((a, b) => (tried[a.c.id] || 0) - (tried[b.c.id] || 0) || tier(a) - tier(b) || (best && (a.f || a.hot.v === 3) ? b.hot.n - a.hot.n : 0) || (a.f ? a.f.due - b.f.due : ORDER[a.c.status] - ORDER[b.c.status] || b.c.createdAt - a.c.createdAt));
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
    setKind, theyReplied, spread, undoSpread, dropLead, tryAgain, queueMsg, msgSent, msgBack, msgStop, msgEdit, noMessages, replyRead, jarvisOff, replyStep, hideNumber,
    addIncome, removeIncome, meetingDone, keepPromise, planAll, undoPlanAll, saidWorked, addNote };
  function applyOp(nm, args) {
    if (!Object.prototype.hasOwnProperty.call(OPS, nm)) throw new Error('Unknown operation ' + nm);
    return OPS[nm].apply(null, Array.isArray(args) ? args : []);
  }

  const Store = {
    STATUSES, ORDER, LISTS, closed, spoke, texts, dated, dupFinder, dial, strays, callQueue, callsToday, DAY, HOUR, esc, inr, inrFull, time, date, when, rel, sameDay, name,
    get state() { return S; }, on: f => (subs.add(f), () => subs.delete(f)),
    client, clients, followups, nextFollowup, activity, alerts, stats,
    BRAND, reach, unwritten, waiting, kindOf, line, dateIn, TEMPLATES, SITE, retryTime, workday, threads, suggest, off, OPEN_H, SHUT_H, msgText, canMsg, noReply, lateCalls, week, span, hours, goal, monday, bestTime, today, ampm, srv,
    TYPES, typeOf, sample, sampleLine, brief, heat, wordsOf, promises, forgotten, planDays, typed, sheet, months, moneyIn,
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
