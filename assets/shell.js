/* Pulse CRM — shared shell: header, alerts bell, drawers (add client, client profile), toasts, browser notifications. */
(function () {
  'use strict';
  const S = window.Store, esc = S.esc;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const PAGES = [['dashboard', 'Dashboard', '/'], ['clients', 'Clients', '/clients'], ['analytics', 'Analytics', '/analytics'], ['jarvis', 'Jarvis', '/jarvis']];
  const stPill = k => { const s = S.STATUSES.find(x => x.k === k) || S.STATUSES[0]; return `<span class="st ${s.ki}" style="--d:${s.dot}">${s.n}</span>`; };
  const who = o => `<span class="who ${o}">${o === 'jarvis' ? 'JARVIS' : 'YOU'}</span>`;
  const dot = k => (S.STATUSES.find(x => x.k === k) || {}).dot;
  const LOST = ['Price too high', 'Chose a competitor', 'No response', 'Bad timing', 'No budget', 'Did it themselves', 'Other'];
  let page = 'dashboard', render = () => {}, openId = null, drawerKind = null;

  function toast(m) { let t = $('#toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); } t.textContent = m; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 2600); }

  /* ---------- header ---------- */
  function header() {
    const j = S.state.settings.jarvis;
    return `<a class="brand" href="/"><i>◆</i>Pulse</a>
      <nav class="nav" aria-label="Main">${PAGES.map(p => `<a href="${p[2]}" class="${p[0] === page ? 'on' : ''}" ${p[0] === page ? 'aria-current="page"' : ''}>${p[1]}</a>`).join('')}</nav>
      <div class="sp"></div>
      <a class="jchip ${j.linked ? '' : 'off'}" href="/jarvis" title="Jarvis link settings"><i></i>${j.linked ? 'Jarvis linked' : 'Jarvis off'}</a>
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
    const t = Date.now() + 2 * S.HOUR, st = pre.status || 'new';
    const d = showDrawer(`
      <div class="dh"><div><p>New client</p><h2>Add a client</h2></div><button class="x" data-close aria-label="Close">✕</button></div>
      <form id="addF">
      <section class="card"><div class="ch"><div><h3>Who</h3><p>The business and the person you talk to</p></div></div>
        <div class="f">
          <div class="fl full"><label for="a-name">Business name</label><input class="in" id="a-name" name="name" required autofocus placeholder="e.g. Café Bloom"></div>
          <div class="fl"><label for="a-contact">Contact person</label><input class="in" id="a-contact" name="contact" placeholder="Name"></div>
          <div class="fl"><label for="a-phone">Phone / WhatsApp</label><input class="in" id="a-phone" name="phone" inputmode="tel" placeholder="+91"></div>
          <div class="fl"><label for="a-cat">Category</label><select class="in" id="a-cat" name="category">${opts(S.LISTS.categories)}</select></div>
          <div class="fl"><label for="a-src">Source</label><select class="in" id="a-src" name="source">${opts(S.LISTS.sources)}</select></div>
        </div></section>
      <section class="card"><div class="ch"><div><h3>Deal</h3><p>What they want and what it’s worth</p></div></div>
        <div class="f">
          <div class="fl"><label for="a-svc">Service</label><select class="in" id="a-svc" name="service">${opts(S.LISTS.services)}</select></div>
          <div class="fl"><label for="a-val">Value (₹)</label><input class="in" id="a-val" name="value" type="number" min="0" step="500" placeholder="0"></div>
          <div class="fl full"><span class="lbl">Status</span><div class="chips st-pick" id="a-st" role="radiogroup" aria-label="Status">${S.STATUSES.map(s => `<button type="button" role="radio" aria-checked="${s.k === st}" class="${s.k === st ? 'on' : ''}" style="--d:${s.dot}" data-v="${s.k}">${s.n}</button>`).join('')}</div></div>
        </div></section>
      <section class="card"><div class="ch"><div><h3>First follow-up</h3><p>Leave the date empty to skip</p></div></div>
        <div class="f">
          <div class="fl"><label for="a-d">Date</label><input class="in" id="a-d" type="date" value="${isoDay(t)}"></div>
          <div class="fl"><label for="a-t">Time</label><input class="in" id="a-t" type="time" value="${hhmm(t)}"></div>
          <div class="fl"><label for="a-ch">Channel</label><select class="in" id="a-ch">${opts(S.LISTS.channels, 'WhatsApp')}</select></div>
          <div class="fl"><span class="lbl">Who does it</span><div class="chips" id="a-own" role="radiogroup" aria-label="Who does it"><button type="button" role="radio" aria-checked="false" data-v="me">I’ll do it</button><button type="button" role="radio" aria-checked="true" class="on" data-v="jarvis">Assign to Jarvis</button></div></div>
          <div class="fl full"><label for="a-note">What to say</label><input class="in" id="a-note" placeholder="e.g. Share portfolio and ask for a call slot"></div>
          <div class="fl full"><label for="a-notes">Notes</label><textarea class="in" id="a-notes" name="notes" placeholder="Anything worth remembering"></textarea></div>
        </div></section>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn pri" type="submit">Save client</button></div>
      </form>`, 'add');
    chips($('#a-st', d)); chips($('#a-own', d));
    $('#addF', d).onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target), v = Object.fromEntries(fd);
      v.status = $('#a-st .on', d).dataset.v;
      const day = $('#a-d', d).value, tm = $('#a-t', d).value || '10:00';
      const first = day ? { due: new Date(day + 'T' + tm).getTime(), channel: $('#a-ch', d).value, owner: $('#a-own .on', d).dataset.v, note: $('#a-note', d).value } : null;
      const c = S.addClient(v, first);
      toast(`${c.name} added${first ? (first.owner === 'jarvis' ? '. Jarvis has the first follow-up.' : '. Follow-up on your list.') : '.'}`);
      openClient(c.id);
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
    const feed = S.activity(c.id).slice(0, 14), digits = (c.phone || '').replace(/\D/g, ''), past = S.ORDER[c.status];
    const t = Date.now() + S.DAY;
    const d = showDrawer(`
      <div class="dh"><div><p>${esc(c.category)} · ${esc(c.service)} · added ${S.date(c.createdAt)}</p><h2>${esc(c.name)}</h2><p>${esc(c.contact || 'No contact yet')}${c.phone ? ' · ' + esc(c.phone) : ''}</p></div><button class="x" data-close aria-label="Close">✕</button></div>
      <div class="dq">${stPill(c.status)}<span class="val">${S.inrFull(c.value)}</span><span class="sp"></span>
        ${digits ? `<a class="btn" href="tel:+${digits}">Call</a><a class="btn" href="https://wa.me/${digits}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
      <section class="card"><div class="ch"><div><h3>Status</h3><p>Every move is logged with who made it</p></div></div>
        <div class="stepper" role="group" aria-label="Status">${S.STATUSES.map((s, i) => `<button data-st="${s.k}" aria-pressed="${s.k === c.status}" class="${s.k === c.status ? 'on' : (i < past && c.status !== 'lost' && s.k !== 'lost' ? 'past' : '')}" style="--d:${s.dot}">${s.n}</button>`).join('')}</div></section>
      ${c.status === 'lost' ? `<section class="card"><div class="ch"><div><h3>Why was it lost?</h3><p>Feeds the loss reasons in Analytics</p></div></div>
        <div class="chips" id="lostR">${LOST.map(r => `<button type="button" class="${c.lostReason === r ? 'on' : ''}" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div></section>` : ''}
      <section class="card"><div class="ch"><div><h3>Follow-ups</h3><p>${pend.length ? pend.length + ' planned' : 'Nothing planned'} · hand any of them to Jarvis</p></div></div>
        ${pend.map(f => `<div class="fu" data-f="${f.id}"><div class="tx"><b class="${f.due < Date.now() ? 'neg' : ''}">${f.channel} · ${S.when(f.due)}</b> ${who(f.owner)}<small>${esc(f.note || '—')}</small></div>
          <div style="display:flex;gap:6px"><button class="mini" data-swap="${f.id}" title="Reassign">${f.owner === 'jarvis' ? 'Take it' : 'Give to Jarvis'}</button><button class="mini lime" data-done="${f.id}">Done</button></div>
          <div class="close"><input class="in" placeholder="How did it go? (optional)" aria-label="Outcome"><button class="mini lime" data-save="${f.id}">Save</button></div></div>`).join('')}
        ${done.map(f => `<div class="fu" style="opacity:.55"><div class="tx"><b>✓ ${f.channel} · ${S.when(f.doneAt || f.due)}</b> ${who(f.doneBy || f.owner)}<small>${esc(f.outcome || f.note || '')}</small></div></div>`).join('')}
        <form id="fuF" class="f" style="margin-top:14px;padding-top:14px;border-top:1px dashed var(--line)">
          <div class="fl"><label for="u-d">Date</label><input class="in" id="u-d" type="date" value="${isoDay(t)}"></div>
          <div class="fl"><label for="u-t">Time</label><input class="in" id="u-t" type="time" value="11:00"></div>
          <div class="fl"><label for="u-ch">Channel</label><select class="in" id="u-ch">${opts(S.LISTS.channels, 'Call')}</select></div>
          <div class="fl"><span class="lbl">Who</span><div class="chips" id="u-own" role="radiogroup" aria-label="Who does it"><button type="button" role="radio" aria-checked="true" class="on" data-v="me">Me</button><button type="button" role="radio" aria-checked="false" data-v="jarvis">Jarvis</button></div></div>
          <div class="fl full" style="display:flex;gap:8px;align-items:end"><div style="flex:1"><label class="lbl" for="u-note">Note</label><input class="in" id="u-note" placeholder="What to talk about"></div><button class="btn pri" type="submit">Plan it</button></div>
        </form></section>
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
        </div></section>
      <section class="card"><div class="ch"><div><h3>Activity</h3><p>You and Jarvis, newest first</p></div></div>
        <ul class="feed">${feed.map(a => `<li><i class="${a.by}">${a.by === 'jarvis' ? 'J' : 'H'}</i><span>${esc(a.text)}<small>${a.by === 'jarvis' ? 'Jarvis' : 'You'} · ${S.when(a.at)}</small></span></li>`).join('')}</ul></section>
      <button class="danger" id="delC">Delete this client</button>`, 'client');
    chips($('#u-own', d));
    $$('.stepper button', d).forEach(b => b.onclick = () => { S.setStatus(c.id, b.dataset.st, 'me'); toast(`${c.name} → ${S.name(b.dataset.st)}`); });
    $$('[data-swap]', d).forEach(b => b.onclick = () => { const f = S.state.followups.find(x => x.id === b.dataset.swap); S.reassign(f.id, f.owner === 'jarvis' ? 'me' : 'jarvis'); });
    $$('[data-done]', d).forEach(b => b.onclick = () => { const r = b.closest('.fu'); r.classList.add('closing'); r.querySelector('.close input').focus(); });
    $$('[data-save]', d).forEach(b => b.onclick = () => { S.completeFollowup(b.dataset.save, b.closest('.fu').querySelector('.close input').value.trim()); toast('Follow-up done'); });
    $$('.close input', d).forEach(i => i.onkeydown = e => { if (e.key === 'Enter') i.nextElementSibling.click(); });
    const lr = $('#lostR', d); if (lr) lr.onclick = e => { const b = e.target.closest('button'); if (b) S.updateClient(c.id, { lostReason: b.dataset.r }); };
    $$('[data-k]', d).forEach(i => i.onchange = () => S.updateClient(c.id, { [i.dataset.k]: i.value }));
    $('#fuF', d).onsubmit = e => {
      e.preventDefault(); const day = $('#u-d', d).value; if (!day) return;
      const f = S.addFollowup({ clientId: c.id, due: new Date(day + 'T' + ($('#u-t', d).value || '11:00')).getTime(), channel: $('#u-ch', d).value, owner: $('#u-own .on', d).dataset.v, note: $('#u-note', d).value });
      toast(f.owner === 'jarvis' ? `Jarvis will ${f.channel.toLowerCase()} ${S.when(f.due)}` : `On your list for ${S.when(f.due)}`);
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
    S.on(() => { const pOn = $('#panel').classList.contains('on'); host.innerHTML = header(); wireHeader(); paintBell(); if (pOn) $('#panel').classList.add('on'); render(); if (drawerKind === 'client') paintClient(); });
    setInterval(() => { paintBell(); notifyDue(); if (o.tick) o.tick(); }, 30e3);
    notifyDue();
    S.onError = toast;
    const q = new URLSearchParams(location.search);
    if (q.get('id')) (S.ready || Promise.resolve()).then(() => openClient(q.get('id')));
    if (q.get('add') != null) openAdd();
  }
  window.Shell = { init, openClient, openAdd, openRaw: html => showDrawer(html, 'raw'), closeDrawer, toast, stPill, who, dot };
})();
