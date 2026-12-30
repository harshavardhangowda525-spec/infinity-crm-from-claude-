/* Pulse CRM — shared shell: header, alerts bell, drawers (add client, client profile), toasts, browser notifications. */
(function () {
  'use strict';
  const S = window.Store, esc = S.esc;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const PAGES = [['dashboard', 'Today', '/'], ['clients', 'Clients', '/clients'], ['messages', 'Messages', '/messages'], ['calendar', 'Calendar', '/calendar'], ['analytics', 'Analytics', '/analytics'], ['automations', 'Automations', '/automations']];
  const stPill = k => { const s = S.STATUSES.find(x => x.k === k) || S.STATUSES[0]; return `<span class="st ${s.ki}" style="--d:${s.dot}">${s.n}</span>`; };
  const who = o => `<span class="who ${o}">${o === 'jarvis' ? 'JARVIS' : 'YOU'}</span>`;
  const dot = k => (S.STATUSES.find(x => x.k === k) || {}).dot;
  const LOST = ['Price too high', 'Chose a competitor', 'No response', 'Bad timing', 'No budget', 'Did it themselves', 'Other'];
  let page = 'dashboard', render = () => {}, openId = null, drawerKind = null;

  function toast(m, undo) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { t.classList.remove('on'); undo(); }; t.appendChild(b); } t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), undo ? 6000 : 2600); }

  /* ---------- one-tap status changes ---------- */
  const midnight = (n = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d.getTime(); };
  const token = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  /* a follow-up is a day, not a time: 10:00, or an hour from now when that has passed today */
  function dueOn(day) { const d = new Date(day); d.setHours(10, 0, 0, 0); const late = new Date(day).setHours(23, 0, 0, 0); return d.getTime() > Date.now() || day < midnight() ? d.getTime() : Math.max(d.getTime(), Math.min(Date.now() + S.HOUR, late)); }
  function dayName(t) { const d = new Date(t).setHours(0, 0, 0, 0); return d === midnight() ? 'Today' : d === midnight(1) ? 'Tomorrow' : d < midnight() ? 'Overdue' : S.date(t); }
  const longDay = t => new Date(t).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  /* quick dates; every button shows the real date */
  const QUICK = [['Today', '0'], ['Tomorrow', '1'], ['3 days', '3'], ['1 week', '7'], ['2 weeks', '14'], ['1 month', 'm']];
  const dayIn = k => { if (k !== 'm') return midnight(+k); const d = new Date(midnight()), n = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(n, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return d.getTime(); };
  const quick = attr => QUICK.map(([n, k]) => `<button type="button" ${attr}="${k}"><span>${n}</span>${k === '0' ? '' : `<small>${longDay(dayIn(k))}</small>`}</button>`).join('');
  /* fills the date (and time) from the words in a note, until you pick one yourself */
  function readDate(note, date, time, say, call) {
    let own = !!date.value; const mine = () => { own = true; };
    date.addEventListener('input', mine); time.addEventListener('input', mine);
    const go = () => { if (own) return; const r = call() && S.dateIn(note.value);   /* words in a message to the client are not your date */ date.value = r ? isoDay(r.day) : ''; time.value = r ? r.time : ''; say(!!r); };
    note.addEventListener('input', go); go(); return { own: () => { own = true; }, go };
  }
  /* date and time together, for a meeting or a call at a fixed time */
  const at = (day, t) => new Date(day + 'T' + t).getTime();
  function askMeeting(c, cb, pre = {}) {
    let m = $('#askM'); if (m) m.remove();
    const f0 = S.followups({ clientId: c.id, done: false }).find(f => f.channel === 'Meeting');
    document.body.insertAdjacentHTML('beforeend', `<div class="askw" id="askM"><form class="modal" role="dialog" aria-modal="true" aria-label="Book a meeting"><h2>${f0 ? 'Change the meeting' : 'Book a meeting'}</h2><p class="hint">${esc(c.name)}</p>
      <div class="f mt"><div class="fl"><label for="mD">Date</label><input class="in" type="date" id="mD" required min="${isoDay(Date.now())}" value="${isoDay(pre.day || (f0 && f0.due > Date.now() ? f0.due : Date.now() + S.DAY))}"></div><div class="fl"><label for="mT">Time</label><input class="in" type="time" id="mT" required value="${pre.time || (f0 ? S.time(f0.due) : '11:00')}"></div></div>
      <label class="lbl" for="mN" style="margin-top:12px">Place, video link or notes (optional)</label><input class="in" id="mN" maxlength="300" value="${esc(pre.note || (f0 ? f0.note : ''))}">
      <div class="btns"><button class="btn pri">${f0 ? 'Save' : 'Book meeting'}</button><button type="button" class="btn" id="askNo">Cancel</button></div></form></div>`);
    m = $('#askM'); const back = document.activeElement, shut = () => { m.remove(); removeEventListener('keydown', key, true); if (back && back.isConnected) back.focus(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    addEventListener('keydown', key, true); $('#mD', m).focus();
    m.onclick = e => { if (e.target === m || e.target.id === 'askNo') shut(); };
    $('form', m).onsubmit = e => { e.preventDefault(); const due = at($('#mD', m).value, $('#mT', m).value); if (!(due > Date.now())) { toast('That time has already passed'); $('#mT', m).focus(); return; } const o = { due, channel: 'Meeting', owner: 'me', note: $('#mN', m).value.trim() }; shut(); cb(o); };
  }
  /* what to say next: continue, or pitch as new */
  const reachTag = c => { const r = S.reach(c); return r ? `<span class="tag rt ${r.go ? 'g' : 'y'}">${r.text}</span>` : ''; };
  const upBtns = v => [[1, 'Picked up'], [0, 'Didn’t pick up']].map(b => `<button type="button" data-pu="${b[0]}" class="${v === b[0] ? 'on' : ''}" aria-pressed="${v === b[0]}">${b[1]}</button>`).join('');
  function ask(c, cb, how, said, call) {
    let m = $('#askM'); if (m) m.remove();
    const wa = !!S.dial(c.phone), f0 = S.nextFollowup(c.id), j = S.state.settings.jarvis.linked;
    const r0 = call ? null : S.reach(c); let up;   // up: only what you tap here is saved
    let last = 'me'; try { last = localStorage.getItem('pulse.how') || 'me'; } catch (e) {}
    how = how === 'jarvis' ? (wa ? 'WhatsApp' : c.email ? 'Email' : 'me') : how || last; if (how === 'pulse' && !S.canMsg(c)) how = 'me';
    const f1 = f0 && S.kindOf(f0) === 'call' ? f0.note : '';
    document.body.insertAdjacentHTML('beforeend', `<div class="askw" id="askM"><div class="modal" role="dialog" aria-modal="true" aria-label="Plan a follow-up"><h2>Plan a follow-up</h2><p class="hint">${esc(c.name)}</p>
      <span class="lbl" style="margin-top:16px">Did they pick up?</span><div class="chips" id="askU" style="margin:0"></div><p class="hint" id="askV" role="status" style="margin-top:8px"></p>
      <span class="lbl" style="margin-top:12px">Call or message?</span><div class="chips" id="askW" style="margin:0"><button data-how="me">I’ll call</button><button data-how="pulse" ${S.canMsg(c) ? '' : 'disabled'}>Send WhatsApp messages</button>${j ? `<button data-how="WhatsApp" ${wa ? '' : 'disabled'}>Jarvis: WhatsApp</button><button data-how="Email" ${c.email ? '' : 'disabled'}>Jarvis: email</button>` : ''}</div>
      <p class="hint" style="margin-top:8px" id="askH"></p>
      <label class="lbl" for="askN" id="askL" style="margin-top:12px"></label><input class="in" id="askN" maxlength="300" value="${esc(said || (how === 'me' ? f1 : ''))}">
      <div id="askP" hidden><div class="row" style="margin-top:10px"><button type="button" class="btn" id="askG">See the message</button><button type="button" class="lnk" id="askS">Write it myself</button></div><div id="askB" hidden><label class="lbl" for="askX" style="margin-top:12px">What they read (change anything)</label><textarea class="in" id="askX" rows="4" maxlength="420"></textarea></div><p class="hint" id="askE" role="status" style="margin-top:8px"></p></div>
      ${f0 && f0.channel !== 'Meeting' ? `<p class="hint" style="margin-top:8px">Planned now: <b>${longDay(f0.due)}</b>. The new date replaces it.</p>` : ''}
      <label class="lbl" for="askT" style="margin-top:12px">Time (optional)</label><input class="in" type="time" id="askT">
      <span class="lbl" style="margin-top:14px">When? One tap saves it</span><div class="chips qd">${quick('data-due')}<button data-due="none">No date</button></div>
      <label class="lbl" for="askD" style="margin-top:14px">Or pick any date</label><input class="in" type="date" id="askD" min="${isoDay(Date.now())}"><p class="hint rd" id="askR" role="status" hidden>Date taken from your note</p><div class="btns"><button class="btn pri" id="askOk">Save date</button><button class="btn" id="askNo">Cancel</button></div></div></div>`);
    m = $('#askM'); const back = document.activeElement, shut = () => { m.remove(); removeEventListener('keydown', key, true); if (back && back.isConnected) back.focus(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    const paintUp = () => { const v = up == null ? r0 && r0.up : up; $('#askU', m).innerHTML = upBtns(v); $('#askV', m).textContent = v === 1 ? 'Next time Pulse says: continue where you left off.' : v === 0 ? ((S.reach(c) || {}).go ? 'You spoke before, so Pulse says: continue.' : 'Next time Pulse says: pitch as new.') : ''; };
    const paint = () => { $$('[data-how]', m).forEach(b => b.classList.toggle('on', b.dataset.how === how)); $('#askH', m).textContent = how === 'me' ? 'This goes on your call list.' : how === 'pulse' ? 'They read: “Hello ' + (c.contact || c.name) + ', this is Infinity Web & Apps.” Then your line.' + (S.state.settings.auto.series ? ` If they don’t reply, Pulse plans ${S.state.settings.auto.lines.length - 1} more messages, then a call.` : '') : 'Jarvis only sends messages. It never calls.'; const wr = S.state.settings.auto.write; $('#askP', m).hidden = how !== 'pulse' || !wr; if (how === 'pulse' && wr) $('#askH', m).textContent = 'Pulse writes the message from your note and your past chats, then sends it.' + (S.state.settings.auto.series ? ' No reply: it sends up to ' + (S.state.settings.auto.lines.length - 1) + ' more, then puts them on your call list.' : ''); $('#askL', m).textContent = how === 'me' ? 'What did they say? (optional)' : how === 'pulse' ? (wr ? 'What is this follow-up about? Only you see this note' : 'Your line (empty = “' + S.line(1) + '”)') : 'What should Jarvis say? (empty = a simple check-in)'; $('#askN', m).placeholder = how === 'me' ? 'Like: call after 2 weeks' : how === 'pulse' && wr ? 'Like: asked the price, decides after Pongal' : ''; $('[data-due="none"]', m).hidden = how !== 'me'; $('[data-due="0"]', m).firstChild.textContent = how === 'pulse' ? 'Now' : 'Today'; };
    const on = day => $('#askT', m).value ? at(isoDay(day), $('#askT', m).value) : dueOn(day);
    const done = due => { if (due && due < Date.now() - 6e4) { toast('That time has already passed'); $('#askT', m).focus(); return; }
      try { if (how === 'me' || how === 'pulse') localStorage.setItem('pulse.how', how); } catch (e) {}
      const o = { due, up, owner: how === 'me' || how === 'pulse' ? 'me' : 'jarvis', send: how === 'pulse', channel: how === 'me' ? 'Call' : how === 'pulse' ? 'WhatsApp' : how, note: $('#askN', m).value.trim() }; if (o.send && S.state.settings.auto.write) { o.memo = o.note; o.note = $('#askB', m).hidden ? '' : $('#askX', m).value.trim(); o.ai = o.note === made ? 'done' : 'own'; } shut(); cb(o); };
    let made = '', turn = 0;
    const show = t => { $('#askB', m).hidden = false; $('#askX', m).value = t; };
    const draft = async () => { const g = $('#askG', m), my = ++turn; g.disabled = true; g.textContent = 'Writing…'; $('#askE', m).textContent = '';
      try { const v = $('#askD', m).value, r = await fetch('/api/draft', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client: c.id, up, note: $('#askN', m).value.trim(), due: v ? new Date(v + 'T11:00').getTime() : 0 }) }), j = await r.json(); if (!r.ok) throw new Error(j.error); if (my !== turn) return; made = j.text; show(made); $('#askE', m).textContent = `Before it: “Hello ${c.contact || c.name}, this is ${S.BRAND}.” After it: “Reply here, or tell us a good time to call.”` + (j.plain ? ' Pulse knows nothing about this client yet, so this is your standard line. Add a note to make it personal.' : ''); }
      catch (e) { if (my === turn) $('#askE', m).textContent = e.message && !/fetch|JSON/i.test(e.message) ? e.message : 'No connection. Save it, and Pulse writes it later.'; }
      if (my === turn) { g.disabled = false; g.textContent = made ? 'Write it again' : 'See the message'; } };
    $('#askN', m).addEventListener('input', () => { if (made && $('#askX', m).value === made) { $('#askB', m).hidden = true; $('#askX', m).value = ''; $('#askE', m).textContent = ''; $('#askG', m).textContent = 'See the message'; } });
    const okTxt = read => { const v = $('#askD', m).value; $('#askOk', m).textContent = v ? 'Save for ' + longDay(v + 'T00:00') : 'Save date'; $('#askR', m).hidden = !(v && read === true); };
    addEventListener('keydown', key, true); paintUp(); paint(); $('#askD', m).addEventListener('input', () => okTxt()); const rd = readDate($('#askN', m), $('#askD', m), $('#askT', m), okTxt, () => how === 'me'); $('#askN', m).focus();
    $('#askN', m).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#askOk', m).click(); } };
    m.onclick = e => {
      if (e.target.id === 'askG') { draft(); return; } if (e.target.id === 'askS') { turn++; $('#askG', m).disabled = false; $('#askG', m).textContent = 'Write it for me'; show($('#askX', m).value); $('#askX', m).focus(); return; }
      const u = e.target.closest('[data-pu]'); if (u) { up = +u.dataset.pu; paintUp(); $(`[data-pu="${up}"]`, m).focus(); return; }
      const w = e.target.closest('[data-how]'); if (w) { const n = $('#askN', m); if (n.value === f1) n.value = ''; how = w.dataset.how; if (how === 'me' && !n.value) n.value = f1; paint(); rd.go(); return; }
      const b = e.target.closest('[data-due]');
      if (b) done(b.dataset.due === 'none' ? null : how === 'pulse' && b.dataset.due === '0' && !$('#askT', m).value ? Date.now() : on(dayIn(b.dataset.due)));
      else if (e.target.id === 'askOk') { const v = $('#askD', m).value; if (v) done(on(new Date(v + 'T00:00').getTime())); else $('#askD', m).focus(); }
      else if (e.target === m || e.target.id === 'askNo') shut();
    };
  }
  /* moves a follow-up (or several) between the call list and the message list */
  function swapKind(ids, kind) { const r = S.setKind(ids, kind), one = r.n === 1; if (!r.n) { toast('No phone number to message'); return; } toast(kind === 'msg' ? `${one ? 'Moved' : r.n + ' moved'} to messages. ${S.state.settings.auto.mode === 'auto' ? 'Pulse sends ' + (one ? 'it.' : 'them.') : 'Send from Messages.'}` : `${one ? 'Moved' : r.n + ' moved'} to your call list`, () => S.setKind(ids, kind === 'msg' ? 'call' : 'msg')); }
  function takeOver(id) { const f = S.state.followups.find(x => x.id === id), c = f && S.client(f.clientId); if (!c) return; S.reassign(id, 'me'); toast(`${c.name} is yours to call. Jarvis won’t message them.`); }
  /* call: true when this is the result of a call from the Today page */
  function nextTry(id) { const c = S.client(id), f = S.followups({ clientId: id, done: false }).find(f => f.owner === 'me' && f.channel === 'Call'), t = c.retryAt || (c.tries && f && f.due); return !S.state.settings.auto.retry || c.status === 'meeting' ? 'Moved to the end of the list.' : t ? 'Next try: ' + S.when(t) + '.' : `That was try ${c.tries}. See “Needs you”.`; }
  function setStatus(id, to, call, how, said, pre) {
    const c = S.client(id); if (!c || (!call && c.status === to && !S.dated(to))) return;
    const nm = c.name, go = p => {
      const o = Object.assign({ day: midnight(), token: token() }, p || {}), due = o.due; o.fid = 'f_' + o.token;
      if (call) S.logCall(id, to, o); else S.setStatus(id, to, 'me', o);
      toast(`${nm}: ` + (to === 'noanswer' ? 'no answer. ' + nextTry(id) : S.name(to) + (to === 'rejected' ? '. No more follow-ups.' : due && to === 'meeting' ? ', ' + S.when(due) : due ? ', ' + (dayName(due) === 'Today' ? 'today' : longDay(due)) + (o.send ? (S.state.settings.auto.mode === 'auto' ? (o.note || !S.state.settings.auto.write ? '. Pulse sends the message.' : '. Pulse writes and sends the message.') : '. Send it from Messages.') : o.owner === 'jarvis' ? `. Jarvis will ${o.channel === 'Email' ? 'email' : 'WhatsApp'} them.` : '') : '')), () => S.undoLast(o.token));
      /* "Now" with one-tap sending: open WhatsApp straight away */
      const m = o.send && due <= Date.now() && S.state.settings.auto.mode !== 'auto' && S.state.msgs.find(m => m.id === 'fol_' + o.fid && m.state === 'ready' && !S.waiting(m));
      if (m) { window.open(waLink(c, S.msgText(m)), '_blank', 'noopener'); sentByMe(m.id); }
    };
    if (to === 'followup') ask(c, go, how, said, call); else if (to === 'meeting') askMeeting(c, go, pre); else go();
  }

  /* ---------- a small dialog: Escape and a tap outside close it, and focus goes back ---------- */
  function dialog(id, label, html, wide) {
    const old = $('#' + id); if (old) old.remove();
    document.body.insertAdjacentHTML('beforeend', `<div class="askw" id="${id}"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1">${html}</div></div>`);
    const m = $('#' + id), box = m.firstChild, back = document.activeElement, shut = () => { m.remove(); removeEventListener('keydown', key, true); if (back && back.isConnected) back.focus(); };
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); shut(); } };
    addEventListener('keydown', key, true); m.addEventListener('click', e => { if (e.target === m || e.target.closest('[data-shut]')) shut(); }); box.focus();
    return { box, shut };
  }
  /* they say something hard: your best answer. Your own words are kept in settings.say */
  function whatToSay() {
    const D = dialog('sayM', 'What do I say?', '', true), box = D.box, order = () => S.state.settings.say.slice().sort((a, b) => (b.ok || 0) - (a.ok || 0)); let q = (order()[0] || {}).q, edit = false; const noted = new Set();
    const paint = () => { const L = order(), x = L.find(x => x.q === q) || L[0];
      box.innerHTML = `<h2>What do I say?</h2><p class="hint">Tap what they said</p><div class="chips">${L.map(y => `<button data-q="${esc(y.q)}" class="${!edit && y === x || edit === 'old' && y === x ? 'on' : ''}" aria-pressed="${edit !== 'new' && y === x}">${esc(y.q)}</button>`).join('')}<button data-new class="${edit === 'new' ? 'on' : ''}">＋ Add one</button></div>` + (edit || !x ?
        `<form id="sayF"><label class="lbl" for="sq">They say</label><input class="in" id="sq" maxlength="80" required value="${esc(edit === 'old' ? x.q : '')}"><label class="lbl" for="sa" style="margin-top:12px">You say</label><textarea class="in" id="sa" rows="3" maxlength="300" required>${esc(edit === 'old' ? x.a : '')}</textarea><label class="lbl" for="st" style="margin-top:12px">Then ask (optional)</label><input class="in" id="st" maxlength="200" value="${esc(edit === 'old' ? x.t : '')}"><p class="gerr" role="alert" id="sE" hidden style="margin-top:12px"></p><div class="btns"><button class="btn pri">Save</button><button type="button" class="btn" data-no>Cancel</button>${edit === 'old' && L.length > 1 ? '<button type="button" class="btn" data-del>Delete</button>' : ''}</div></form>` :
        `<div class="sayc"><small>You say</small><p class="big">“${esc(x.a)}”</p>${x.t ? `<small>Then ask</small><p>“${esc(x.t)}”</p>` : ''}</div><div class="btns"><button class="btn pri" data-ok ${noted.has(x.q) ? 'disabled' : ''}>${noted.has(x.q) ? 'Noted, it worked' : 'This worked'}</button><button class="btn" data-edit>Write my own</button><button class="btn" data-shut>Close</button></div>${x.ok ? `<p class="hint" style="margin-top:10px">Worked ${x.ok === 1 ? 'once' : x.ok + ' times'}</p>` : ''}`); };
    paint();
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
      if (d.q != null) { q = d.q; edit = false; } else if (d.new != null) edit = 'new'; else if (d.edit != null) edit = 'old'; else if (d.no != null) edit = false;
      else if (d.ok != null) { const x = order().find(x => x.q === q); noted.add(x.q); S.saidWorked(x.q); }
      else if (d.del != null) { S.setSetting('say', S.state.settings.say.filter(x => x.q !== q)); edit = false; q = (order()[0] || {}).q; } else return;
      paint(); const f = $('#sq', box) || $('[aria-pressed=true]', box); if (f) f.focus(); });
    box.addEventListener('submit', e => { e.preventDefault(); const v = { q: $('#sq', box).value.trim(), a: $('#sa', box).value.trim(), t: $('#st', box).value.trim() }, L = S.state.settings.say; if (!v.q || !v.a) return;
      if (L.some(x => x.q === v.q && !(edit === 'old' && x.q === q))) { $('#sE', box).textContent = 'You already have an answer for that one'; $('#sE', box).hidden = false; return; }
      S.setSetting('say', edit === 'old' ? L.map(x => x.q === q ? Object.assign({}, x, v) : x) : L.concat(Object.assign(v, { ok: 0 }))); q = v.q; edit = false; paint(); toast('Answer saved'); });
  }
  /* one page for a meeting, and what happens after it */
  const AFTER = [['yes', 'They said yes'], ['think', 'They’re thinking'], ['noshow', 'They didn’t come'], ['no', 'They said no']];
  function openSheet(id) {
    const c = S.client(id), f = c && S.followups({ clientId: id, done: false }).find(f => f.channel === 'Meeting'); if (!f) return;
    const X = S.sheet(c), d = S.dial(c.phone), past = f.due <= Date.now(), after = `<h3>How did it go?</h3><label class="lbl" for="shN" style="margin-top:10px">What did you talk about? (optional)</label><input class="in" id="shN" maxlength="300"><div class="four">${AFTER.map(a => `<button class="btn" data-how="${a[0]}">${a[1]}</button>`).join('')}</div>`;
    const page = `<h3>What they told you</h3>${X.told.length ? `<ul>${X.told.map(t => `<li>${esc(t.t)} <small>${S.date(t.at)}</small></li>`).join('')}</ul>` : `<p>${X.notes ? esc(X.notes) : 'Nothing is written down yet.'}</p>`}<h3>Ask these three</h3><ol>${X.ask.map(q => `<li>${esc(q)}</li>`).join('')}</ol>`;
    const D = dialog('sheetM', 'Meeting sheet', `<p class="hint">${longDay(f.due)}, ${S.ampm(f.due)}${f.note ? ' · ' + esc(f.note) : ''}</p><h2>${esc(c.name)}</h2><p>${esc([c.contact, c.phone].filter(Boolean).join(' · '))}</p>
      <div class="shp ${past ? 'past' : ''}"><section>${page}<div class="row">${d ? `<a class="btn pri" href="tel:+${d}">Call them</a>` : ''}<a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(X.map)}" target="_blank" rel="noopener">Open map</a></div></section><section class="aft">${after}</section></div><div class="btns"><button class="btn" data-shut>Close</button></div>`, true);
    D.box.addEventListener('click', e => { const b = e.target.closest('[data-how]'); if (!b) return; const how = b.dataset.how, t = token(), note = $('#shN', D.box).value; D.shut();
      const r = S.meetingDone(id, how, { token: t, fid: 'f_' + t, day: midnight(), note }); if (!r.ok) { toast('That meeting is already closed'); return; }
      const back = () => S.undoLast(t), m = r.msg && S.state.msgs.find(m => m.id === r.msg);
      toast(`${c.name}: ` + { yes: 'Accepted', think: r.due ? 'call planned for ' + longDay(r.due) : 'saved', noshow: m ? (S.state.settings.auto.mode === 'auto' ? 'Pulse asks for a new time on WhatsApp' : 'message ready, asking for a new time') : r.due ? 'call planned for ' + longDay(r.due) : 'saved', no: 'closed. No more follow-ups.' }[how], back);
      if (m && S.state.settings.auto.mode !== 'auto') { window.open(waLink(c, S.msgText(m)), '_blank', 'noopener'); sentByMe(m.id); }
      if (how === 'yes') askAmount(id); });
  }
  function askAmount(id) {
    const c = S.client(id), D = dialog('amtM', 'Amount', `<form><h2>${esc(c.name)} said yes</h2><label class="lbl" for="amA" style="margin-top:14px">How much did they agree to? (₹)</label><input class="in" id="amA" type="number" min="0" inputmode="numeric" value="${c.value || ''}"><label class="lbl" for="amP" style="margin-top:12px">Money they already paid, if any (₹)</label><input class="in" id="amP" type="number" min="0" inputmode="numeric"><p class="hint" style="margin-top:8px">What they paid goes into your revenue in Analytics.</p><div class="btns"><button class="btn pri">Save</button><button type="button" class="btn" data-shut>Later</button></div></form>`);
    $('#amA', D.box).focus();
    $('form', D.box).onsubmit = e => { e.preventDefault(); const a = +$('#amA', D.box).value, p = +$('#amP', D.box).value; D.shut(); if (a > 0) S.updateClient(id, { value: a }); if (p > 0) S.addIncome({ id: 'in_' + token(), at: Date.now(), amount: p, clientId: id }); if (a > 0 || p > 0) toast('Saved'); };
  }

  /* ---------- today's calls: remove a wrong one, or reset the count ---------- */
  function openCalls() {
    if ($('#callsM')) return;
    document.body.insertAdjacentHTML('beforeend', '<div class="askw" id="callsM"><div class="modal" role="dialog" aria-modal="true" aria-label="Calls today" tabindex="-1"></div></div>');
    const m = $('#callsM'), box = m.firstChild, back = document.activeElement;
    const paint = () => {
      const all = S.callsToday(true).sort((a, b) => b.at - a.at), n = all.filter(x => !x.off).length, off = all.length - n, top = box.scrollTop;
      box.innerHTML = `<h2>Calls today: ${n}</h2><p class="hint">Removing a call only changes the count. The client’s status stays the same.</p>
        <ul class="calls">${all.map(x => { const c = S.client(x.clientId); return `<li class="${x.off ? 'off' : ''}"><span><b>${esc(c ? c.name : 'Deleted client')}</b><small>${S.time(x.at)} · ${x.k === 'notcontacted' ? 'No answer' : S.name(x.k)}${x.off ? ' · not counted' : ''}</small></span><button class="mini" data-cnt="${esc(x.clientId)}" data-at="${x.at}" data-on="${x.off ? 1 : ''}">${x.off ? 'Count it' : 'Remove'}</button></li>`; }).join('') || '<li>No calls counted yet today</li>'}</ul>
        <div class="btns" style="flex-wrap:wrap"><button class="btn pri" data-shut>Done</button>${n ? '<button class="btn" data-all="">Reset to 0</button>' : ''}${off ? '<button class="btn" data-all="1">Put all back</button>' : ''}</div>`;
      box.scrollTop = top;
    };
    const stop = S.on(paint), shut = () => { stop(); m.remove(); removeEventListener('keydown', key); const b = $('#callsBtn'); if (back && back.isConnected) back.focus(); else if (b) b.focus(); };
    const key = e => { if (e.key === 'Escape') shut(); };
    addEventListener('keydown', key); paint(); box.focus();
    m.onclick = e => {
      const c = e.target.closest('[data-cnt]'), a = e.target.closest('[data-all]');
      if (c) S.countCalls([[c.dataset.cnt, +c.dataset.at]], !!c.dataset.on);
      else if (a) { const on = !!a.dataset.all; S.countCalls(S.callsToday(true).filter(x => !!x.off === on).map(x => [x.clientId, x.at]), on); }
      else if (e.target === m || e.target.closest('[data-shut]')) { shut(); return; } else return;
      box.focus();
    };
  }

  /* ---------- header ---------- */
  const waiting = () => { const n = Date.now(); return S.state.msgs.filter(m => m.state === 'ready' && m.at <= n).length + S.threads().filter(t => t.clientId && t.open.length).length; };
  /* opens your WhatsApp with the message written; the message counts as sent, with an undo */
  const waLink = (c, text) => `https://wa.me/${S.dial(c.phone)}?text=${encodeURIComponent(text)}`;
  function sentByMe(id) { setTimeout(() => { const t = token(); S.msgSent(id, { token: t, day: midnight() }); toast('Marked as sent', () => S.msgBack(id, t)); }, 300); }
  function header() {
    const j = S.state.settings.jarvis;
    return `<a class="brand" href="/"><i>◆</i>Pulse</a>
      <nav class="nav" aria-label="Main">${PAGES.map(p => `<a href="${p[2]}" class="${p[0] === page ? 'on' : ''}" ${p[0] === page ? 'aria-current="page"' : ''}>${p[1]}${p[0] === 'messages' && waiting() ? ` <b class="nb">${waiting()}</b>` : ''}</a>`).join('')}</nav>
      <div class="sp"></div>
      <button class="cchip" id="callsBtn" aria-haspopup="dialog" title="See, fix or reset today’s calls">Calls today <b>${S.callsToday().length}</b></button>
      ${j.linked ? '<a class="jchip" href="/jarvis" title="Jarvis link settings"><i></i>Jarvis linked</a>' : ''}
      <div class="bellw"><button class="bell" id="bell" aria-label="Alerts" aria-expanded="false" aria-controls="panel">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg><span id="bellN"></span></button>
        <div class="panel" id="panel" role="dialog" aria-label="Alerts"></div></div>
      <button class="btn pri" id="addBtn">＋ Add client</button>`;
  }
  function paintBell() {
    const A = S.alerts(), un = A.filter(a => !a.read).length, b = $('#bell');
    if (!b) return;
    $('#bellN').innerHTML = un ? `<b>${un > 99 ? '99+' : un}</b>` : '';
    b.setAttribute('aria-label', un ? `Alerts, ${un} unread` : 'Alerts');
    const p = $('#panel');
    p.innerHTML = `<div class="ch"><div><h3>Alerts</h3><p>${A.length ? A.length + ' things need a look' : 'All clear'}</p></div>${un ? '<button class="lnk" id="readAll">Mark all read</button>' : ''}</div>
      ${A.length ? `<ul class="narr">${A.slice(0, 30).map(a => `<li class="n-${a.kind} ${a.read ? '' : 'unread'}" data-id="${a.id}" data-c="${a.clientId}"><span class="n-tag">${a.tag}</span><span class="n-tx">${a.text}<br><small style="color:#9c9ab8">${S.rel(a.at)}</small>${a.approval ? `<span style="display:flex;gap:6px;margin-top:8px"><button class="mini lime" data-yes="${a.approval}">Approve</button><button class="mini" data-no="${a.approval}">Decline</button></span>` : ''}</span></li>`).join('')}</ul>` : '<p class="empty">Nothing waiting. Jarvis will ping you here.</p>'}
      ${S.state.settings.notify.browser ? '' : '<p style="margin-top:14px"><button class="lnk" id="askNotif">Also alert me with desktop notifications →</button></p>'}`;
  }
  function wireHeader() {
    $('#addBtn').onclick = () => openAdd();
    $('#callsBtn').onclick = openCalls;
    const b = $('#bell'), p = $('#panel');
    b.onclick = e => { e.stopPropagation(); const on = !p.classList.contains('on'); p.classList.toggle('on', on); b.setAttribute('aria-expanded', on); };
    p.addEventListener('click', e => {
      const y = e.target.closest('[data-yes]'), n = e.target.closest('[data-no]');
      if (y) { S.decide(y.dataset.yes, true); toast('Approved. Jarvis will go ahead.'); return; }
      if (n) { S.decide(n.dataset.no, false); toast('Declined. Jarvis will hold.'); return; }
      if (e.target.closest('#readAll')) { S.markRead(); return; }
      if (e.target.closest('#askNotif')) { askNotifications(); return; }
      const li = e.target.closest('li[data-id]');
      if (li) { S.markRead([li.dataset.id]); p.classList.remove('on'); openClient(li.dataset.c); }
    });
  }

  /* ---------- drawer ---------- */
  function ensureDrawer() {
    if ($('#drawer')) return;
    document.body.insertAdjacentHTML('beforeend', '<div class="scrim" id="scrim"></div><aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-label="Details"></aside>');
    $('#scrim').onclick = closeDrawer;
    addEventListener('keydown', e => { if (e.key === 'Escape' && $('#drawer').classList.contains('on')) closeDrawer(); });
  }
  function showDrawer(html, kind) {
    ensureDrawer(); const d = $('#drawer'); drawerKind = kind; d.innerHTML = html;
    const wasOpen = d.classList.contains('on');
    d.classList.add('on'); $('#scrim').classList.add('on');
    if (!wasOpen) setTimeout(() => (d.querySelector('[autofocus]') || d.querySelector('.x')).focus(), 60);
    $$('[data-close]', d).forEach(b => b.onclick = closeDrawer);
    return d;
  }
  function closeDrawer() { const d = $('#drawer'); if (!d) return; d.classList.remove('on'); $('#scrim').classList.remove('on'); openId = null; drawerKind = null; const u = new URL(location); if (u.searchParams.has('id')) { u.searchParams.delete('id'); history.replaceState(null, '', u); } }
  const opts = (list, sel) => (sel && !list.includes(sel) ? [sel, ...list] : list).map(x => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const isoDay = t => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
  const hhmm = t => S.time(t);

  /* Add client */
  function openAdd(pre = {}) {
    const st = pre.status || 'new';
    const d = showDrawer(`
      <div class="dh"><div><h2>Add client</h2><p>Only the name is required. Got a list? <a href="/clients?import" style="color:var(--acc);font-weight:650">Import a file</a></p></div><button class="x" data-close aria-label="Close">✕</button></div>
      <form id="addF">
      <section class="card"><div class="f">
          <div class="fl full"><label for="a-name">Business name</label><input class="in" id="a-name" name="name" required autofocus value="${esc(pre.name || '')}"></div>
          <div class="fl"><label for="a-phone">Phone / WhatsApp</label><input class="in" id="a-phone" name="phone" type="tel" value="${esc(pre.phone || '')}"></div>
          <div class="fl"><label for="a-svc">Service</label><select class="in" id="a-svc" name="service">${opts(S.LISTS.services)}</select></div>
        </div></section>
      <section class="card"><span class="lbl">Status</span><div class="chips st-pick" id="a-st" role="radiogroup" aria-label="Status">${S.STATUSES.map(s => `<button type="button" role="radio" aria-checked="${s.k === st}" class="${s.k === st ? 'on' : ''}" style="--d:${s.dot}" data-v="${s.k}">${s.n}</button>`).join('')}</div>
        <div class="f" id="a-fu" style="margin-top:16px" hidden>
          <div class="fl"><label for="a-d" id="a-dl"></label><input class="in" id="a-d" type="date" min="${isoDay(Date.now())}"></div>
          <div class="fl"><label for="a-t">Time</label><input class="in" id="a-t" type="time"></div>
          <div class="fl full"><label for="a-note">Notes for it</label><input class="in" id="a-note"></div></div>
        <label class="ck" for="a-called"><input type="checkbox" id="a-called">I called them today (adds 1 to your call count)</label></section>
      <details class="card more"><summary>More details</summary><div class="f">
          <div class="fl"><label for="a-contact">Contact person</label><input class="in" id="a-contact" name="contact"></div>
          <div class="fl"><label for="a-val">Value (₹)</label><input class="in" id="a-val" name="value" type="number" min="0" step="500" placeholder="0"></div>
          <div class="fl"><label for="a-cat">Category</label><select class="in" id="a-cat" name="category">${opts(S.LISTS.categories, 'Other')}</select></div>
          <div class="fl"><label for="a-src">Source</label><select class="in" id="a-src" name="source">${opts(S.LISTS.sources, 'Cold outreach')}</select></div>
          <div class="fl full"><label for="a-notes">Notes</label><textarea class="in" id="a-notes" name="notes"></textarea></div>
        </div></details>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn pri" type="submit">Save client</button></div>
      </form>`, 'add');
    const sync = () => { const v = $('#a-st .on', d).dataset.v; $('#a-fu', d).hidden = !S.dated(v); $('#a-dl', d).textContent = v === 'meeting' ? 'Meeting date' : 'Follow-up date (optional)'; $('#a-d', d).required = $('#a-t', d).required = v === 'meeting'; $('#a-called', d).checked = S.spoke(v); };
    chips($('#a-st', d)); $('#a-st', d).addEventListener('click', sync); sync();
    $('#addF', d).onsubmit = e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target)); if (!v.name.trim()) return;
      v.status = $('#a-st .on', d).dataset.v; v.called = $('#a-called', d).checked;
      const day = S.dated(v.status) && $('#a-d', d).value, tm = $('#a-t', d).value;
      const c = S.addClient(v, day ? { due: tm ? at(day, tm) : dueOn(new Date(day + 'T00:00').getTime()), channel: v.status === 'meeting' ? 'Meeting' : 'Call', owner: 'me', note: $('#a-note', d).value } : null);
      closeDrawer(); toast(`${c.name} added as ${S.name(c.status)}` + (v.called ? `. Calls today: ${S.callsToday().length}` : ''));
    };
  }
  function chips(g) {
    g.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $$('button', g).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); });
  }

  /* Client profile */
  function openClient(id) {
    const c = S.client(id); if (!c) return;
    openId = id;
    const u = new URL(location); if (u.searchParams.get('id') !== id) { u.searchParams.set('id', id); history.replaceState(null, '', u); }
    paintClient();
  }
  function paintClient() {
    const c = S.client(openId); if (!c) { closeDrawer(); return; }
    const keep = document.activeElement && document.activeElement.id;
    const pend = S.followups({ clientId: c.id, done: false }), done = S.followups({ clientId: c.id, done: true }).reverse().slice(0, 3);
    const feed = S.activity(c.id).slice(0, 14), digits = S.dial(c.phone), shut = S.closed(c.status);
    const d = showDrawer(`
      <div class="dh"><div><p>${esc(c.category)} · ${esc(c.service)} · added ${S.date(c.createdAt)}</p><h2>${esc(c.name)}</h2><p>${esc(c.contact || 'No contact yet')}${c.phone ? ' · ' + esc(c.phone) : ''}</p></div><button class="x" data-close aria-label="Close">✕</button></div>
      <div class="dq">${stPill(c.status)}<span class="val">${S.inrFull(c.value)}</span><span class="sp"></span>
        ${digits ? `<a class="btn" href="tel:+${digits}">Call</a><a class="btn" href="https://wa.me/${digits}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${S.followups({ clientId: c.id, done: false }).some(f => f.channel === 'Meeting') ? '<button class="btn" id="shB">Meeting sheet</button>' : ''}</div>
      <section class="card"><div class="ch"><div><h3>Status</h3><p>One tap to change it</p></div></div>
        <div class="stepper" role="group" aria-label="Status">${S.STATUSES.map(s => `<button data-st="${s.k}" aria-pressed="${s.k === c.status}" class="${s.k === c.status ? 'on' : ''}" style="--d:${s.dot}">${s.n}</button>`).join('')}</div></section>
      ${c.status === 'rejected' ? `<section class="card"><div class="ch"><div><h3>Why did they say no?</h3><p>Optional, for your own notes</p></div></div>
        <div class="chips" id="lostR">${LOST.map(r => `<button type="button" class="${c.lostReason === r ? 'on' : ''}" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div></section>` : ''}
      <section class="card"><div class="ch"><div><h3>Follow-ups</h3><p>${shut ? `${S.name(c.status)}, so no follow-up needed` : (pend.length ? pend.length + ' planned' : 'Nothing planned') + '. Planning one moves the client to Follow up, or to Meeting booked.'}</p></div></div>
        ${shut ? '' : `<span class="lbl">Did they pick up?</span><div class="chips" id="upB" style="margin:0 0 8px">${upBtns((S.reach(c) || {}).up)}</div><p style="margin-bottom:12px">${reachTag(c)}</p>`}
        ${pend.map(f => `<div class="fu" data-f="${f.id}"><div class="tx"><b class="${f.due < Date.now() ? 'neg' : ''}">${f.channel} · ${S.when(f.due)}</b> ${who(f.owner)}<small>${esc(S.kindOf(f) === 'msg' && f.owner === 'me' ? (f.send && f.note) || (S.unwritten(f) ? 'Pulse is writing this one' : S.line(f.step)) : f.note || '—')}${f.step ? ` · message ${f.step}` : ''}</small></div>
          <div style="display:flex;gap:6px">${f.channel === 'Meeting' ? '<button class="mini" data-remeet>Change</button>' : S.kindOf(f) === 'msg' && f.owner === 'me' ? `<button class="mini" data-kind="call" data-f1="${f.id}">Call instead</button>` : f.owner === 'me' && S.canMsg(c) ? `<button class="mini" data-kind="msg" data-f1="${f.id}">Message instead</button>` : !S.state.settings.jarvis.linked && f.owner === 'me' ? '' : `<button class="mini" data-swap="${f.id}" title="Reassign">${f.owner === 'jarvis' ? 'Take over' : 'Give to Jarvis'}</button>`}<button class="mini lime" data-done="${f.id}">Done</button></div>
          <div class="close"><input class="in" placeholder="How did it go? (optional)" aria-label="Outcome"><button class="mini lime" data-save="${f.id}">Save</button></div></div>`).join('')}
        ${done.map(f => `<div class="fu" style="opacity:.55"><div class="tx"><b>✓ ${f.channel} · ${S.when(f.doneAt || f.due)}</b> ${who(f.doneBy || f.owner)}<small>${esc(f.outcome || f.note || '')}</small></div></div>`).join('')}
        ${shut ? '' : `<form id="fuF" class="f" style="margin-top:14px;padding-top:14px;border-top:1px dashed var(--line)">
          <div class="fl full"><label for="u-note">What did they say?</label><input class="in" id="u-note" maxlength="300" placeholder="Like: call after 2 weeks"></div>
          <div class="fl full"><span class="lbl">When?</span><div class="chips qd" id="u-q">${quick('data-in')}</div></div>
          <div class="fl"><label for="u-d">Date</label><input class="in" id="u-d" type="date" min="${isoDay(Date.now())}"></div>
          <div class="fl"><label for="u-t">Time (optional)</label><input class="in" id="u-t" type="time"></div>
          <div class="fl"><label for="u-ch">Channel</label><select class="in" id="u-ch">${opts(S.LISTS.channels, 'Call')}</select></div>
          <div class="fl"><span class="lbl">Who</span><div class="chips" id="u-own" role="radiogroup" aria-label="Who does it"><button type="button" role="radio" aria-checked="true" class="on" data-v="me">Me</button>${S.state.settings.jarvis.linked ? '<button type="button" role="radio" aria-checked="false" data-v="jarvis">Jarvis</button>' : ''}</div></div>
          <div class="fl full"><p class="hint rd" id="u-r" role="status" hidden>Date taken from your note</p><button class="btn pri" type="submit" id="u-ok" style="justify-self:start">Save follow-up</button></div>
        </form>`}</section>
      <section class="card"><div class="ch"><div><h3>Details</h3><p>Changes save as you leave a field</p></div></div>
        <div class="kv">
          <div class="fl"><label for="e-name">Business</label><input class="in" id="e-name" data-k="name" value="${esc(c.name)}"></div>
          <div class="fl"><label for="e-contact">Contact</label><input class="in" id="e-contact" data-k="contact" value="${esc(c.contact)}"></div>
          <div class="fl"><label for="e-phone">Phone</label><input class="in" id="e-phone" data-k="phone" value="${esc(c.phone)}"></div>
          <div class="fl"><label for="e-value">Value (₹)</label><input class="in" id="e-value" data-k="value" type="number" min="0" step="500" value="${c.value}"></div>
          <div class="fl"><label for="e-cat">Category</label><select class="in" id="e-cat" data-k="category">${opts(S.LISTS.categories, c.category)}</select></div>
          <div class="fl"><label for="e-svc">Service</label><select class="in" id="e-svc" data-k="service">${opts(S.LISTS.services, c.service)}</select></div>
          <div class="fl"><label for="e-src">Source</label><select class="in" id="e-src" data-k="source">${opts(S.LISTS.sources, c.source)}</select></div>
          <div class="fl"><label for="e-email">Email</label><input class="in" id="e-email" data-k="email" type="email" value="${esc(c.email)}"></div>
          <div class="fl" style="grid-column:1/-1"><label for="e-notes">Notes</label><textarea class="in" id="e-notes" data-k="notes">${esc(c.notes)}</textarea></div>
        </div><label class="ck" for="e-nomsg"><input type="checkbox" id="e-nomsg" ${c.noMsg ? 'checked' : ''}>Never send this client messages from Pulse</label></section>
      <section class="card"><div class="ch"><div><h3>Activity</h3><p>You and Jarvis, newest first</p></div></div>
        <ul class="feed">${feed.map(a => `<li><i class="${a.by}">${a.by === 'jarvis' ? 'J' : 'H'}</i><span>${esc(a.text)}<small>${a.by === 'jarvis' ? 'Jarvis' : 'You'} · ${S.when(a.at)}</small></span></li>`).join('')}</ul></section>
      <button class="danger" id="delC">Delete this client</button>`, 'client');
    if (!shut) {
      const uD = $('#u-d', d), uSay = read => { const v = uD.value; $('#u-ok', d).textContent = v ? 'Save for ' + longDay(v + 'T00:00') : 'Save follow-up'; $('#u-r', d).hidden = !(v && read === true); $$('[data-in]', d).forEach(b => b.classList.toggle('on', !!v && isoDay(dayIn(b.dataset.in)) === v)); };
      const uOwn = readDate($('#u-note', d), uD, $('#u-t', d), uSay, () => $('#u-ch', d).value !== 'WhatsApp'); uD.addEventListener('input', () => uSay());
      $('#u-q', d).onclick = e => { const b = e.target.closest('[data-in]'); if (!b) return; uOwn.own(); uD.value = isoDay(dayIn(b.dataset.in)); uSay(); };
      chips($('#u-own', d));   // Jarvis only sends messages, so picking Jarvis never leaves "Call" selected, and the other way round
      $('#u-own', d).addEventListener('click', e => { const b = e.target.closest('button'); if (b && b.dataset.v === 'jarvis' && !S.texts($('#u-ch', d).value)) $('#u-ch', d).value = 'WhatsApp'; });
      $('#u-ch', d).onchange = e => { uOwn.go(); $('[for=u-note]', d).textContent = e.target.value === 'WhatsApp' ? 'What the client reads (optional)' : 'What did they say?'; $('#u-note', d).placeholder = e.target.value === 'WhatsApp' ? S.line(1) : 'Like: call after 2 weeks'; if (!S.texts(e.target.value)) $('#u-own [data-v=me]', d).click(); };
    }
    $$('#upB button', d).forEach(b => b.onclick = () => S.setPicked(c.id, +b.dataset.pu));
    const sb = $('#shB', d); if (sb) sb.onclick = () => openSheet(c.id);
    $$('.stepper button', d).forEach(b => b.onclick = () => setStatus(c.id, b.dataset.st));
    $('#e-nomsg', d).onchange = e => S.noMessages(c.id, e.target.checked);
    $$('[data-kind]', d).forEach(b => b.onclick = () => swapKind(b.dataset.f1, b.dataset.kind));
    $$('[data-remeet]', d).forEach(b => b.onclick = () => setStatus(c.id, 'meeting'));
    $$('[data-swap]', d).forEach(b => b.onclick = () => { const f = S.state.followups.find(x => x.id === b.dataset.swap); if (f.owner === 'jarvis') takeOver(f.id); else setStatus(c.id, 'followup', false, 'jarvis'); });
    $$('[data-done]', d).forEach(b => b.onclick = () => { const r = b.closest('.fu'); r.classList.add('closing'); r.querySelector('.close input').focus(); });
    $$('[data-save]', d).forEach(b => b.onclick = () => { const said = b.closest('.fu').querySelector('.close input').value.trim(); S.completeFollowup(b.dataset.save, said, 'me', { day: midnight() }); toast('Follow-up done');
      /* "call me in a week" as the result: offer that date straight away */
      if (said && S.dateIn(said) && !S.closed(S.client(c.id).status) && S.client(c.id).status !== 'meeting') setStatus(c.id, 'followup', false, null, said); });
    $$('.close input', d).forEach(i => i.onkeydown = e => { if (e.key === 'Enter') i.nextElementSibling.click(); });
    const lr = $('#lostR', d); if (lr) lr.onclick = e => { const b = e.target.closest('button'); if (b) S.updateClient(c.id, { lostReason: b.dataset.r }); };
    $$('[data-k]', d).forEach(i => i.onchange = () => S.updateClient(c.id, { [i.dataset.k]: i.value }));
    if (!shut) $('#fuF', d).onsubmit = e => {
      e.preventDefault(); const day = $('#u-d', d).value, tm = $('#u-t', d).value; if (!day) { toast('Pick a date first'); $('#u-d', d).focus(); return; }
      const due = tm ? at(day, tm) : dueOn(new Date(day + 'T00:00').getTime()); if (due < Date.now() - 6e4) { toast('That time has already passed'); $('#u-t', d).focus(); return; }
      const f = S.addFollowup({ clientId: c.id, due, swap: true, channel: $('#u-ch', d).value, owner: $('#u-own .on', d).dataset.v, send: true, note: $('#u-note', d).value });
      toast(f.owner === 'jarvis' ? `Jarvis will ${f.channel.toLowerCase()} ${S.when(f.due)}` : S.kindOf(f) === 'msg' ? `Message planned for ${S.when(f.due)}` : `Saved for ${longDay(f.due)}, ${S.time(f.due)}`);
    };
    $('#delC', d).onclick = () => { if (confirm(`Delete ${c.name} and all its follow-ups? This can’t be undone.`)) { S.deleteClient(c.id); closeDrawer(); toast('Client deleted'); } };
    if (keep && $('#' + keep, d) && keep !== 'u-d') $('#' + keep, d).focus();
  }

  /* ---------- browser notifications ---------- */
  function askNotifications() {
    if (!('Notification' in window)) { toast('This browser can’t show desktop notifications'); return; }
    Notification.requestPermission().then(p => {
      S.setSetting('notify.browser', p === 'granted');
      toast(p === 'granted' ? 'Desktop alerts on. Keep a Pulse tab open.' : 'Desktop alerts blocked in the browser settings');
    });
  }
  function notifyDue() {
    const st = S.state; if (!st.settings.notify.browser || !('Notification' in window) || Notification.permission !== 'granted') return;
    let seen = {}; try { seen = JSON.parse(localStorage.getItem('pulse.notified')) || {}; } catch (e) {}
    const fresh = S.alerts().filter(a => (a.tag === 'Due soon' || a.tag === 'Overdue' || a.tag === 'Needs you') && !seen[a.id]);
    fresh.slice(0, 3).forEach(a => {
      const n = new Notification('Pulse · ' + a.tag, { body: a.text.replace(/<[^>]+>/g, ''), tag: a.id });
      n.onclick = () => { focus(); openClient(a.clientId); };
    });
    if (fresh.length) { fresh.forEach(a => seen[a.id] = 1); try { localStorage.setItem('pulse.notified', JSON.stringify(seen)); } catch (e) {} const b = $('#bell'); b && (b.classList.remove('ring'), void b.offsetWidth, b.classList.add('ring')); }
  }

  /* ---------- boot ---------- */
  function init(o = {}) {
    page = o.page || page; render = o.render || render;
    const host = $('#shell'); host.className = 'shell'; host.innerHTML = header(); wireHeader(); paintBell();
    document.addEventListener('click', e => { if (!e.target.closest('.bellw')) { const p = $('#panel'), b = $('#bell'); if (p) p.classList.remove('on'); if (b) b.setAttribute('aria-expanded', 'false'); } });
    render();
    S.on(() => { const pOn = $('#panel').classList.contains('on'); const nx = ($('.nav') || {}).scrollLeft; host.innerHTML = header(); $('.nav').scrollLeft = nx || 0; wireHeader(); paintBell(); if (pOn) $('#panel').classList.add('on'); render(); if (drawerKind === 'client') paintClient(); });
    setInterval(() => { paintBell(); notifyDue(); if (o.tick) o.tick(); }, 30e3);
    notifyDue();
    S.onError = toast;
    document.head.insertAdjacentHTML('beforeend', '<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/assets/icon.png"><link rel="apple-touch-icon" href="/assets/icon.png">');
    if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
    const on = $('.nav .on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'center' });
    const q = new URLSearchParams(location.search);
    if (q.get('id')) (S.ready || Promise.resolve()).then(() => openClient(q.get('id')));
    if (q.get('add') != null) openAdd();
  }
  window.Shell = { whatToSay, openSheet, dialog, reachTag, longDay, dayIn, swapKind, waLink, sentByMe, isoDay, openCalls, setStatus, takeOver, ask, dayName, midnight, dueOn, token, init, openClient, openAdd, openRaw: html => showDrawer(html, 'raw'), closeDrawer, toast, stPill, who, dot };
})();
