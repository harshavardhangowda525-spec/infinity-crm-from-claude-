/* Pulse CRM — data layer.
   Everything lives in localStorage for now (one browser). The shape matches docs/JARVIS_API.md,
   so the same calls can move to a server later without touching the pages. */
(function () {
  'use strict';
  const KEY = 'pulse.crm.v1', DAY = 864e5, HOUR = 36e5;

  const STATUSES = [
    { k: 'new', n: 'New', ki: 'ki2', dot: '#2f8fe0' },
    { k: 'contacted', n: 'Contacted', ki: 'ki0', dot: '#5b4bff' },
    { k: 'quoted', n: 'Quoted', ki: 'ki4', dot: '#c98a00' },
    { k: 'negotiating', n: 'Negotiating', ki: 'ki3', dot: '#f0603a' },
    { k: 'won', n: 'Won', ki: 'ki1', dot: '#0f9f67' },
    { k: 'lost', n: 'Lost', ki: 'ki5', dot: '#e8375f' }];
  const ORDER = Object.fromEntries(STATUSES.map((s, i) => [s.k, i]));
  const LISTS = {
    categories: ['Fitness', 'Healthcare', 'Food & café', 'Restaurant', 'Retail', 'Beauty & salon', 'Education', 'Real estate', 'Other'],
    services: ['Website', 'Mobile app', 'Website + app', 'Branding', 'SEO / ads', 'Maintenance'],
    sources: ['Referral', 'WhatsApp', 'Instagram', 'Website form', 'Walk-in', 'Cold outreach', 'Jarvis'],
    channels: ['Call', 'WhatsApp', 'Email', 'Visit']
  };

  /* ---------- helpers ---------- */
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

  /* ---------- sample data (clearly sample; "Reset" on the Jarvis page clears it) ---------- */
  function seed() {
    const C = [ // name, contact, phone, category, service, value, source, status, days old
      ['Fit Gym', 'Ravi Kumar', '+91 98450 11201', 'Fitness', 'Website + app', 85000, 'Referral', 'negotiating', 18],
      ['Metro Physio', 'Dr. Sneha Rao', '+91 99860 22314', 'Healthcare', 'Website', 45000, 'Website form', 'quoted', 9],
      ['Café Bloom', 'Asha Menon', '+91 97400 33127', 'Food & café', 'Website', 30000, 'Instagram', 'contacted', 5],
      ['Priya Boutique', 'Priya Shetty', '+91 90080 44551', 'Retail', 'Website', 25000, 'WhatsApp', 'quoted', 12],
      ['Donne Biriyani Mane', 'Manju Gowda', '+91 98860 55410', 'Restaurant', 'Mobile app', 120000, 'Walk-in', 'new', 2],
      ['Green Leaf Salon', 'Kavya N', '+91 96320 66218', 'Beauty & salon', 'Website', 28000, 'Instagram', 'new', 1.5],
      ['Smile Dental Clinic', 'Dr. Kiran Bhat', '+91 98440 77105', 'Healthcare', 'Website + app', 150000, 'Referral', 'negotiating', 21],
      ['Tribal Brew', 'Arjun Das', '+91 95910 88342', 'Food & café', 'Branding', 40000, 'Cold outreach', 'contacted', 6],
      ['Ironcore Fitness', 'Vikram Singh', '+91 99020 99183', 'Fitness', 'Website', 65000, 'Referral', 'won', 30],
      ['Aurora Café', 'Neha Joshi', '+91 97310 10294', 'Food & café', 'Website', 32000, 'Instagram', 'lost', 25],
      ['Urban Threads', 'Rohit Jain', '+91 90350 21876', 'Retail', 'SEO / ads', 18000, 'Jarvis', 'new', 0.12],
      ['Lotus Yoga Studio', 'Meera Iyer', '+91 98455 32019', 'Fitness', 'Website', 35000, 'WhatsApp', 'won', 40]];
    const now = Date.now();
    const clients = C.map((c, i) => ({
      id: 'c' + (i + 1), name: c[0], contact: c[1], phone: c[2], email: '', category: c[3], service: c[4],
      value: c[5], source: c[6], status: c[7], createdAt: now - c[8] * DAY, updatedAt: now - Math.min(c[8], 1) * DAY * .5,
      wonAt: c[7] === 'won' ? now - Math.min(c[8], 12) * DAY : null, notes: '', history: []
    }));
    clients.forEach(c => {
      const steps = c.status === 'lost' ? ['new', 'contacted', 'quoted', 'lost'] : STATUSES.slice(0, ORDER[c.status] + 1).map(s => s.k);
      const span = (now - c.createdAt) * .9 / Math.max(1, steps.length);
      c.history = steps.map((k, j) => ({ at: c.createdAt + j * span, from: j ? steps[j - 1] : null, to: k, by: j === 1 ? 'jarvis' : 'me' }));
    });
    const F = [ // client idx, day, h, m, channel, owner, note, done, outcome
      [0, 0, 18, 0, 'Call', 'me', 'Final price call. He wants 10% off the app.'],
      [1, 0, 11, 30, 'WhatsApp', 'jarvis', 'Nudge on the quote sent Monday', 1, 'Replied: will confirm after Friday’s partner meeting.'],
      [2, 0, 15, 0, 'Call', 'jarvis', 'Check if menu photos are ready'],
      [3, -1, 17, 0, 'Call', 'me', 'Quote follow-up. She asked for a cheaper plan.'],
      [4, 0, 13, 0, 'WhatsApp', 'jarvis', 'Intro message and portfolio link'],
      [5, 1, 10, 30, 'Call', 'jarvis', 'First call'],
      [6, 0, 19, 30, 'Call', 'me', 'Walk Dr. Kiran through the app scope'],
      [7, 1, 12, 0, 'WhatsApp', 'jarvis', 'Send the branding moodboard'],
      [10, 0, 16, 30, 'WhatsApp', 'jarvis', 'Welcome message to the new lead'],
      [8, 0, 10, 0, 'Call', 'me', 'Kick-off: collect logins and content', 1, 'Got hosting login. Content by Tuesday.'],
      [11, 3, 11, 0, 'Call', 'me', 'Monthly check-in, upsell SEO']];
    const followups = F.map((f, i) => ({
      id: 'f' + (i + 1), clientId: clients[f[0]].id, due: at(f[1], f[2], f[3]), channel: f[4], owner: f[5], note: f[6],
      done: !!f[7], doneAt: f[7] ? at(f[1], f[2], f[3]) + 20 * 60e3 : null, outcome: f[8] || '', doneBy: f[7] ? f[5] : null, createdAt: now - 2 * DAY
    }));
    const A = [ // client idx, hours ago, by, type, text
      [1, 2.2, 'jarvis', 'message', 'WhatsApp to Dr. Sneha: she liked the quote and will confirm after Friday’s partner meeting.'],
      [10, 3, 'jarvis', 'lead', 'Created this lead from an inbound WhatsApp message: “Need Google ranking for my store”.'],
      [2, 5, 'jarvis', 'call', 'Called Asha (2m 40s). Menu photos are being shot this weekend.'],
      [3, 72, 'me', 'quote', 'Sent quotation Q-2412 for ₹25,000.'],
      [0, 26, 'me', 'call', 'Ravi asked for 10% off the app. Holding at ₹85,000 for now.'],
      [8, 50, 'me', 'payment', 'Advance received: ₹32,500 (50%).'],
      [9, 120, 'me', 'note', 'Lost to a cheaper freelancer. Revisit in March.']];
    const activity = A.map((a, i) => ({ id: 'a' + (i + 1), clientId: clients[a[0]].id, at: now - a[1] * HOUR, by: a[2], type: a[3], text: a[4] }));
    clients.forEach(c => activity.push({ id: 'a_' + c.id, clientId: c.id, at: c.createdAt, by: c.source === 'Jarvis' ? 'jarvis' : 'me', type: 'created', text: 'Client added.' }));
    const approvals = [{ id: 'p1', clientId: 'c5', at: now - 40 * 60e3, state: 'pending', by: 'jarvis', action: { type: 'status', to: 'quoted' }, text: 'Jarvis wants to send the ₹1,20,000 app quote to Manju and move Donne Biriyani Mane to Quoted.' }];
    return { v: 1, sample: true, clients, followups, activity, approvals, read: {}, notified: {}, settings: defaults() };
  }
  function defaults() {
    return {
      owner: 'Harshavardhan',
      jarvis: {
        linked: true, number: '', lastSync: null, cadence: '2d', language: 'English + Kannada',
        quietFrom: 21, quietTo: 9, askAbove: 50000,
        perms: { read: true, followups: true, log: true, leads: true }
      },
      notify: { browser: false }
    };
  }

  function blank() { return { v: 1, sample: false, clients: [], followups: [], activity: [], approvals: [], read: {}, notified: {}, settings: defaults() }; }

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
    S.read = S.read || {}; S.notified = S.notified || {}; S.approvals = S.approvals || [];
  }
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
    const c = {
      id: d.id || uid('c'), name: (d.name || '').trim() || 'Untitled client', contact: d.contact || '', phone: d.phone || '', email: d.email || '',
      category: d.category || 'Other', service: d.service || 'Website', value: Math.max(0, +d.value || 0), source: d.source || 'Referral',
      status: ORDER[d.status] != null ? d.status : 'new', createdAt: Date.now(), updatedAt: Date.now(), wonAt: d.status === 'won' ? Date.now() : null,
      notes: d.notes || '', history: [{ at: Date.now(), from: null, to: ORDER[d.status] != null ? d.status : 'new', by: d.by || 'me' }]
    };
    S.clients.push(c);
    log(c.id, d.by || 'me', 'created', d.by === 'jarvis' ? 'Jarvis created this lead.' : 'Client added.');
    if (first && first.due) addFollowup(Object.assign({ clientId: c.id }, first), true);
    emit(); return c;
  }
  function updateClient(id, patch, by = 'me') {
    const c = client(id); if (!c) return;
    ['name', 'contact', 'phone', 'email', 'category', 'service', 'source', 'notes'].forEach(k => { if (k in patch) c[k] = patch[k]; });
    if ('value' in patch) c.value = Math.max(0, +patch.value || 0);
    touch(c); emit();
  }
  /* by: 'me' | 'jarvis'. Jarvis may only move up to Negotiating, and asks first above the deal limit. */
  function setStatus(id, to, by = 'me') {
    const c = client(id); if (!c || ORDER[to] == null || c.status === to) return { ok: false };
    if (by === 'jarvis') {
      if (to === 'won' || to === 'lost' || ORDER[to] > ORDER.negotiating) return { ok: false, reason: 'Jarvis can move a client up to Negotiating only.' };
      if (c.value > S.settings.jarvis.askAbove && ORDER[to] >= ORDER.quoted) {
        S.approvals.push({ id: uid('p'), clientId: id, at: Date.now(), state: 'pending', by: 'jarvis', action: { type: 'status', to }, text: `Jarvis wants to move ${c.name} (${inrFull(c.value)}) to ${name(to)}.` });
        emit(); return { ok: false, pending: true };
      }
    }
    c.history.push({ at: Date.now(), from: c.status, to, by });
    c.status = to; if (to === 'won') c.wonAt = Date.now(); touch(c);
    log(id, by, 'status', `Status: ${name(c.history[c.history.length - 1].from)} → ${name(to)}.`);
    if (to === 'won' || to === 'lost') S.followups.forEach(f => { if (f.clientId === id && !f.done && f.owner === 'jarvis') { f.done = true; f.doneAt = Date.now(); f.outcome = 'Closed: client marked ' + name(to); f.doneBy = 'me'; } });
    emit(); return { ok: true };
  }
  function deleteClient(id) {
    S.clients = S.clients.filter(c => c.id !== id);
    S.followups = S.followups.filter(f => f.clientId !== id);
    S.activity = S.activity.filter(a => a.clientId !== id);
    S.approvals = S.approvals.filter(a => a.clientId !== id);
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
    const owner = d.owner === 'jarvis' ? 'jarvis' : 'me';
    let due = +d.due || Date.now() + HOUR;
    const moved = owner === 'jarvis' && respectQuiet(due) !== due;
    if (moved) due = respectQuiet(due);
    const f = { id: d.id || uid('f'), clientId: d.clientId, due, channel: d.channel || 'Call', owner, note: d.note || '', done: false, doneAt: null, outcome: '', doneBy: null, createdAt: Date.now() };
    S.followups.push(f);
    log(d.clientId, d.by || 'me', 'followup', `${f.channel} planned for ${when(due)}${owner === 'jarvis' ? ', assigned to Jarvis' : ''}${moved ? ' (moved out of quiet hours)' : ''}.`);
    if (!silent) emit();
    return f;
  }
  function completeFollowup(id, outcome = '', by = 'me') {
    const f = S.followups.find(x => x.id === id); if (!f || f.done) return;
    f.done = true; f.doneAt = Date.now(); f.outcome = outcome; f.doneBy = by;
    log(f.clientId, by, f.channel === 'Call' ? 'call' : 'message', `${f.channel} done${outcome ? ': ' + outcome : '.'}`);
    emit();
  }
  function reassign(id, owner) {
    const f = S.followups.find(x => x.id === id); if (!f || f.done) return;
    f.owner = owner === 'jarvis' ? 'jarvis' : 'me';
    if (f.owner === 'jarvis') f.due = respectQuiet(f.due);
    log(f.clientId, 'me', 'followup', `${f.channel} on ${when(f.due)} handed to ${f.owner === 'jarvis' ? 'Jarvis' : 'you'}.`);
    emit();
  }
  function removeFollowup(id) { S.followups = S.followups.filter(f => f.id !== id); emit(); }
  function decide(approvalId, yes) {
    const a = S.approvals.find(x => x.id === approvalId); if (!a || a.state !== 'pending') return;
    a.state = yes ? 'approved' : 'declined'; a.decidedAt = Date.now();
    const c = client(a.clientId);
    if (yes && c && a.action.type === 'status') { c.history.push({ at: Date.now(), from: c.status, to: a.action.to, by: 'jarvis' }); c.status = a.action.to; touch(c); }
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
      const c = client(f.clientId); if (!c) return;
      const who = f.owner === 'jarvis' ? ' Jarvis has it.' : '';
      if (f.due < t) out.push({ id: 'od_' + f.id, kind: 'neg', tag: 'Overdue', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} was due ${rel(f.due)}.${who}` });
      else if (f.due - t < HOUR) out.push({ id: 'ds_' + f.id, kind: 'warn', tag: 'Due soon', at: f.due, clientId: c.id, followup: f.id, text: `<b>${esc(c.name)}</b>: ${f.channel.toLowerCase()} ${rel(f.due)}.${who}` });
    });
    S.clients.filter(c => t - c.createdAt < DAY && c.status === 'new').forEach(c => out.push({ id: 'nl_' + c.id, kind: 'warn', tag: 'New lead', at: c.createdAt, clientId: c.id, text: `<b>${esc(c.name)}</b>, ${esc(c.category)}, ${inr(c.value)}. ${nextFollowup(c.id) ? 'First touch planned.' : 'No follow-up planned yet.'}` }));
    S.activity.filter(a => a.by === 'jarvis' && t - a.at < DAY && a.type !== 'created').forEach(a => { const c = client(a.clientId); if (c) out.push({ id: 'jv_' + a.id, kind: 'pos', tag: 'Jarvis', at: a.at, clientId: c.id, text: `<b>${esc(c.name)}</b>: ${esc(a.text)}` }); });
    const rank = { 'Needs you': 0, Overdue: 1, 'Due soon': 2, 'New lead': 3, Jarvis: 4 };
    return out.sort((a, b) => rank[a.tag] - rank[b.tag] || b.at - a.at).map(a => Object.assign(a, { read: !!S.read[a.id] }));
  }

  /* ---------- numbers ---------- */
  function stats() {
    const cs = S.clients, open = cs.filter(c => !['won', 'lost'].includes(c.status));
    const won = cs.filter(c => c.status === 'won'), lost = cs.filter(c => c.status === 'lost');
    const by = Object.fromEntries(STATUSES.map(s => [s.k, { n: 0, v: 0 }]));
    cs.forEach(c => { by[c.status].n++; by[c.status].v += c.value; });
    const today = S.followups.filter(f => sameDay(f.due, Date.now()) && client(f.clientId));
    const m = new Date(); m.setDate(1); m.setHours(0, 0, 0, 0);
    return {
      total: cs.length, by, openN: open.length, openV: open.reduce((a, c) => a + c.value, 0),
      wonV: won.reduce((a, c) => a + c.value, 0), wonMonthV: won.filter(c => (c.wonAt || 0) >= m.getTime()).reduce((a, c) => a + c.value, 0),
      winRate: won.length + lost.length ? won.length / (won.length + lost.length) * 100 : 0,
      today, todayDone: today.filter(f => f.done).length,
      overdue: S.followups.filter(f => !f.done && f.due < Date.now() && client(f.clientId)).length,
      newWeek: cs.filter(c => Date.now() - c.createdAt < 7 * DAY).length
    };
  }

  /* ---------- Jarvis bridge ----------
     queue(): what Jarvis should do next.  apply(payload): what Jarvis did.
     Same JSON as the future HTTP API (docs/JARVIS_API.md). */
  function jarvisQueue() {
    const p = S.settings.jarvis.perms;
    return followups({ owner: 'jarvis', done: false }).map(f => {
      const c = client(f.clientId);
      return { followupId: f.id, due: new Date(f.due).toISOString(), channel: f.channel, note: f.note,
        client: { id: c.id, name: c.name, contact: c.contact, phone: p.read ? c.phone : undefined, status: c.status, service: c.service, value: c.value } };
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
      if (r.next && r.next.due && j.perms.followups) addFollowup({ clientId: f.clientId, due: Date.parse(r.next.due), channel: r.next.channel, note: r.next.note, owner: 'jarvis', by: 'jarvis' }, true);
      res.results++;
    });
    (payload.leads || []).forEach(l => {
      if (!j.perms.leads) return res.skipped.push('Creating leads is switched off');
      addClient(Object.assign({}, l, { status: 'new', source: l.source || 'Jarvis', by: 'jarvis' }), l.next ? { due: Date.parse(l.next.due), channel: l.next.channel, note: l.next.note, owner: 'jarvis' } : null);
      res.leads++;
    });
    j.lastSync = Date.now();
    emit(); return res;
  }

  /* ---------- import from a previous CRM ----------
     rows: [{ name, contact, phone, email, category, service, value, source, status, createdAt, wonAt,
              lastContactAt, lastContactNote, notes, next: { due, channel, note, owner } }]
     mode: 'skip' (keep existing, ignore duplicates) | 'update' (fill in existing clients) */
  function importClients(rows, mode) {
    const out = { added: 0, updated: 0, skipped: 0 };
    if (!Array.isArray(rows)) return out;
    const str = (v, n = 300) => (v == null ? '' : String(v)).trim().slice(0, n);
    const num = v => { const t = +v; return isFinite(t) && t > 0 ? t : null; };
    const digits = p => (p || '').replace(/\D/g, '').slice(-10);
    const byPhone = {}, byName = {};
    S.clients.forEach(c => { if (digits(c.phone).length >= 8) byPhone[digits(c.phone)] = c; byName[c.name.toLowerCase()] = c; });
    rows.slice(0, 20000).forEach(r => {
      const name = str(r.name, 160); if (!name) { out.skipped++; return; }
      const ph = digits(r.phone);
      const dup = (ph.length >= 8 && byPhone[ph]) || byName[name.toLowerCase()];
      const status = ORDER[r.status] != null ? r.status : 'new';
      const created = Math.min(num(r.createdAt) || Date.now(), Date.now());
      const fields = { contact: str(r.contact, 120), phone: str(r.phone, 40), email: str(r.email, 160), category: str(r.category, 80), service: str(r.service, 80), source: str(r.source, 80) };
      if (dup) {
        if (mode !== 'update') { out.skipped++; return; }
        Object.keys(fields).forEach(k => { if (fields[k]) dup[k] = fields[k]; });
        if (num(r.value)) dup.value = Math.round(num(r.value));
        if (r.notes) dup.notes = (dup.notes ? dup.notes + '\n' : '') + str(r.notes, 4000);
        if (r.status && ORDER[r.status] != null && dup.status !== status) { dup.history.push({ at: Date.now(), from: dup.status, to: status, by: 'me' }); dup.status = status; }
        importExtras(dup, r); dup.updatedAt = Date.now(); out.updated++; return;
      }
      const c = Object.assign({ id: uid('c'), name, value: Math.round(num(r.value) || 0), status, createdAt: created,
        updatedAt: Math.max(created, num(r.lastContactAt) || 0) || created, wonAt: status === 'won' ? (num(r.wonAt) || num(r.lastContactAt) || created) : null,
        notes: str(r.notes, 4000), history: [{ at: created, from: null, to: status, by: 'me' }] }, fields);
      if (!c.category) c.category = 'Other'; if (!c.service) c.service = 'Website'; if (!c.source) c.source = 'Imported';
      S.clients.push(c);
      S.activity.push({ id: uid('a'), clientId: c.id, at: created, by: 'me', type: 'created', text: 'Imported from previous CRM' + (status !== 'new' ? ' as ' + name_(status) : '') + '.' });
      importExtras(c, r);
      if (ph.length >= 8) byPhone[ph] = c; byName[name.toLowerCase()] = c;
      out.added++;
    });
    function importExtras(c, r) {
      if (num(r.lastContactAt)) S.activity.push({ id: uid('a'), clientId: c.id, at: Math.min(num(r.lastContactAt), Date.now()), by: 'me', type: 'note', text: r.lastContactNote ? 'Last contact: ' + str(r.lastContactNote, 1000) : 'Last contact (from previous CRM).' });
      const n = r.next || {};
      if (num(n.due) && !['won', 'lost'].includes(c.status))
        S.followups.push({ id: uid('f'), clientId: c.id, due: num(n.due), channel: LISTS.channels.includes(n.channel) ? n.channel : 'Call', owner: n.owner === 'jarvis' ? 'jarvis' : 'me', note: str(n.note, 500), done: false, doneAt: null, outcome: '', doneBy: null, createdAt: Date.now() });
    }
    if (out.added || out.updated) { S.sample = false; emit(); }
    return out;
  }
  const name_ = k => (STATUSES.find(s => s.k === k) || { n: k }).n;

  function exportAll() { return JSON.stringify(S, null, 2); }
  function importAll(json) { const d = typeof json === 'string' ? JSON.parse(json) : json; if (!d || d.v !== 1 || !Array.isArray(d.clients)) throw new Error('Not a Pulse CRM export'); const keep = S.settings; S = d; if (!S.settings) S.settings = keep; normalize(); emit(); }
  function reset(empty) { const keep = S.settings; S = empty ? blank() : seed(); S.settings = keep; normalize(); emit(); }

  const name = k => (STATUSES.find(s => s.k === k) || { n: k || '—' }).n;

  /* ---------- operations: the only way state changes. Same code runs in the browser and on the server. ---------- */
  const OPS = { addClient, updateClient, setStatus, deleteClient, addFollowup, completeFollowup, reassign, removeFollowup, decide, setSetting, markRead, jarvisApply, importAll, reset, importClients };
  function applyOp(nm, args) {
    if (!Object.prototype.hasOwnProperty.call(OPS, nm)) throw new Error('Unknown operation ' + nm);
    return OPS[nm].apply(null, Array.isArray(args) ? args : []);
  }

  const Store = {
    STATUSES, ORDER, LISTS, DAY, HOUR, esc, inr, inrFull, time, date, when, rel, sameDay, name,
    get state() { return S; }, on: f => (subs.add(f), () => subs.delete(f)),
    client, clients, followups, nextFollowup, activity, alerts, stats,
    jarvis: { queue: jarvisQueue }, exportAll, blank, seed: () => seed(),
    applyOp, OPS: Object.keys(OPS),
    _set(state) { S = state; normalize(); },
    mode: 'local', onError: null
  };

  /* ---------- browser: optimistic local apply, then the server's copy wins ---------- */
  let version = -1, chain = Promise.resolve(), pending = 0;
  function remoteCall(nm, args) {
    pending++;
    chain = chain.then(() => fetch('api/op', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nm, args }) }))
      .then(r => { if (r.status === 401) { location.href = 'login.html'; throw new Error('Signed out'); } return r.json().then(j => { if (!r.ok) throw new Error(j.error || 'Save failed'); return j; }); })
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
  Store.addFollowup = wrap('addFollowup', (a, f) => [Object.assign({}, a[0], { id: f.id }), a[1]]);
  Store.jarvis.apply = Store.jarvisApply;

  function pull(force) {
    if (pending && !force) return Promise.resolve();
    return fetch('api/state' + (force ? '' : '?v=' + version), { credentials: 'same-origin', cache: 'no-store' }).then(r => {
      if (r.status === 401) { location.href = 'login.html'; return; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json().then(j => { Store.mode = 'remote'; if (j.same || pending) return; version = j.version; S = j.state; normalize(); emit(); });
    });
  }
  if (IS_BROWSER) {
    const local = location.protocol === 'file:' || /[?&]local\b/.test(location.search);
    Store.ready = local ? Promise.resolve(goLocal()) : pull(true).catch(() => goLocal());
    function goLocal() { Store.mode = 'local'; try { const old = JSON.parse(localStorage.getItem(KEY)); if (old && old.v === 1) S = old; } catch (e) {} if (!S.clients.length && !S.followups.length) S = seed(); normalize(); emit(); }
    setInterval(() => { if (Store.mode === 'remote' && !document.hidden) pull(false).catch(() => {}); }, 20e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Store.mode === 'remote') pull(false).catch(() => {}); });
    window.Store = Store;
    /* For Jarvis or any script running in this browser: window.PulseCRM.jarvis.queue() / .apply({...}) */
    window.PulseCRM = Store;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = Store;
})();
