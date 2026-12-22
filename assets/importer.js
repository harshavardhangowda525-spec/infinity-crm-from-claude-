/* Pulse CRM — import clients from another CRM's CSV export.
   Steps: pick file → match columns (auto-guessed) → match status values → preview → import. */
(function () {
  'use strict';
  const S = window.Store, esc = S.esc;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- CSV parsing (quotes, commas/semicolons/tabs, CRLF, BOM) ---------- */
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const cand = [',', ';', '\t', '|'];
    const delim = cand.map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); f = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; }
      else f += ch;
    }
    row.push(f); if (row.some(x => x.trim() !== '')) rows.push(row);
    const head = (rows.shift() || []).map((h, i) => h.trim() || 'Column ' + (i + 1));
    return { head, rows };
  }

  /* ---------- fields Pulse understands, with the names other CRMs use for them ---------- */
  const FIELDS = [
    ['name', 'Business / client name', ['business', 'company', 'company name', 'business name', 'client', 'client name', 'account', 'account name', 'organisation', 'organization', 'name', 'lead name', 'customer', 'customer name', 'deal', 'deal name', 'title']],
    ['contact', 'Contact person', ['contact', 'contact name', 'contact person', 'person', 'owner name', 'full name', 'first name', 'poc', 'spoc']],
    ['phone', 'Phone / WhatsApp', ['phone', 'mobile', 'phone number', 'mobile number', 'contact number', 'whatsapp', 'whatsapp number', 'cell', 'tel', 'telephone', 'number']],
    ['email', 'Email', ['email', 'email address', 'e-mail', 'mail']],
    ['category', 'Category', ['category', 'industry', 'business type', 'type', 'segment', 'vertical', 'niche']],
    ['service', 'Service', ['service', 'services', 'product', 'requirement', 'project', 'project type', 'interested in', 'package', 'plan']],
    ['value', 'Value (₹)', ['value', 'deal value', 'amount', 'price', 'budget', 'quote', 'quotation', 'quoted amount', 'revenue', 'deal amount', 'total', 'expected revenue', 'project value']],
    ['source', 'Source', ['source', 'lead source', 'channel', 'how did you hear', 'referral', 'medium', 'origin']],
    ['status', 'Status / stage', ['status', 'stage', 'deal stage', 'lead status', 'pipeline stage', 'state', 'pipeline']],
    ['createdAt', 'Date added', ['created', 'created at', 'created on', 'date added', 'added on', 'date', 'lead date', 'created date', 'enquiry date', 'inquiry date', 'first contact']],
    ['lastContactAt', 'Last contacted', ['last contact', 'last contacted', 'last activity', 'last activity date', 'last follow up', 'last followup', 'last follow-up', 'updated', 'updated at', 'modified', 'last modified']],
    ['lastContactNote', 'Last contact note', ['last contact note', 'last remark', 'remark', 'remarks', 'last note', 'feedback', 'response', 'outcome', 'last activity note']],
    ['nextDue', 'Next follow-up date', ['next follow up', 'next followup', 'next follow-up', 'follow up date', 'followup date', 'follow-up date', 'next action date', 'next contact', 'reminder', 'due date', 'callback', 'call back']],
    ['nextNote', 'Next follow-up note', ['next action', 'next step', 'follow up note', 'followup note', 'to do', 'todo', 'task']],
    ['notes', 'Notes', ['notes', 'note', 'description', 'comments', 'comment', 'details', 'requirements', 'additional info', 'info']],
    ['wonAt', 'Date won', ['won date', 'closed date', 'close date', 'closed on', 'converted on', 'conversion date']]
  ];
  const norm = s => String(s || '').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
  function guessMap(head) {
    const H = head.map(norm), used = new Set(), map = {};
    // exact name first, then "contains"
    [0, 1].forEach(pass => FIELDS.forEach(([k, , syn]) => {
      if (map[k] != null) return;
      const i = H.findIndex((h, j) => !used.has(j) && syn.some(x => pass === 0 ? h === x : (h.includes(x) && x.length > 3)));
      if (i >= 0) { map[k] = i; used.add(i); }
    }));
    return map;
  }

  /* status words from other CRMs → Pulse statuses */
  const STATUS_WORDS = [
    ['notcontacted', ['not contacted', 'no response', 'no answer', 'not answered', 'not reachable', 'untouched', 'attempted', 'to call']],
    ['rejected', ['rejected', 'lost', 'closed lost', 'closedlost', 'dead', 'junk', 'not interested', 'cancelled', 'canceled', 'dropped', 'disqualified', 'unqualified', 'spam', 'invalid', 'archived']],
    ['accepted', ['accepted', 'won', 'win', 'closed won', 'closedwon', 'converted', 'customer', 'client', 'signed', 'paid', 'done', 'completed', 'active', 'live', 'delivered', 'success', 'booked', 'confirmed', 'onboarded']],
    ['followup', ['follow up', 'followup', 'follow-up', 'call back', 'callback', 'negotiation', 'negotiating', 'negotiate', 'decision', 'decision making', 'commit', 'verbal', 'hot', 'final', 'closing', 'in discussion', 'discussion', 'quoted', 'quote', 'quotation', 'quotation sent', 'proposal', 'proposal sent', 'estimate', 'estimate sent', 'pricing sent', 'demo done', 'interested', 'warm']],
    ['contacted', ['contacted', 'contact', 'in progress', 'working', 'called', 'qualified', 'meeting', 'demo', 'nurturing', 'open']],
    ['new', ['new', 'lead', 'fresh', 'enquiry', 'inquiry', 'cold', 'prospect', 'raw', '']]];
  function guessStatus(v) {
    const n = norm(v);
    for (const [k, w] of STATUS_WORDS) if (w.includes(n)) return k;
    for (const [k, w] of STATUS_WORDS) if (w.some(x => x.length > 3 && n.includes(x))) return k;
    return 'new';
  }

  /* ---------- values ---------- */
  function money(v) {
    let t = String(v || '').toLowerCase().replace(/[₹,\s]|rs\.?|inr/g, '');
    if (!t) return 0;
    let mult = 1;
    if (/(cr|crore)$/.test(t)) { mult = 1e7; t = t.replace(/(cr|crore)$/, ''); }
    else if (/(l|lakh|lac|lakhs|lacs)$/.test(t)) { mult = 1e5; t = t.replace(/(l|lakh|lac|lakhs|lacs)$/, ''); }
    else if (/k$/.test(t)) { mult = 1e3; t = t.slice(0, -1); }
    const n = parseFloat(t.replace(/[^0-9.]/g, ''));
    return isFinite(n) ? Math.round(n * mult) : 0;
  }
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  /* order: 'dmy' (Indian default) or 'mdy' */
  function date(v, order) {
    const t = String(v || '').trim(); if (!t) return null;
    let m, y, mo, d, h = 0, mi = 0;
    const tm = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(t);
    if (tm) { h = +tm[1]; mi = +tm[2]; if (tm[3]) { const pm = /pm/i.test(tm[3]); if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; } }
    if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t))) { y = +m[1]; mo = +m[2] - 1; d = +m[3]; }
    else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(t))) {
      let a = +m[1], b = +m[2]; y = +m[3]; if (y < 100) y += 2000;
      if (order === 'mdy') { mo = a - 1; d = b; } else { d = a; mo = b - 1; }
      if (mo > 11 && d <= 12) { const x = mo; mo = d - 1; d = x + 1; }
    }
    else if ((m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,9})\.?,?[\s-]+(\d{2,4})/i.exec(t)) && MON[m[2].slice(0, 3).toLowerCase()] != null) { d = +m[1]; mo = MON[m[2].slice(0, 3).toLowerCase()]; y = +m[3]; if (y < 100) y += 2000; }
    else if ((m = /^([a-z]{3,9})[\s-]+(\d{1,2}),?[\s-]+(\d{2,4})/i.exec(t)) && MON[m[1].slice(0, 3).toLowerCase()] != null) { mo = MON[m[1].slice(0, 3).toLowerCase()]; d = +m[2]; y = +m[3]; if (y < 100) y += 2000; }
    else if (/^\d{5}(\.\d+)?$/.test(t)) { const ms = (parseFloat(t) - 25569) * 864e5; return ms > 0 ? ms + new Date().getTimezoneOffset() * 6e4 : null; } // Excel serial
    else { const p = Date.parse(t); return isNaN(p) ? null : p; }
    const r = new Date(y, mo, d, h, mi).getTime();
    return isNaN(r) || mo < 0 || mo > 11 || d < 1 || d > 31 ? null : r;
  }
  function guessOrder(rows, cols) {
    for (const r of rows) for (const c of cols) { const m = /^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/.exec((r[c] || '').trim()); if (m) { if (+m[1] > 12) return 'dmy'; if (+m[2] > 12) return 'mdy'; } }
    return 'dmy';
  }
  const pick = (list, v) => { const n = norm(v); return list.find(x => norm(x) === n) || (v || '').trim(); };

  /* ---------- UI ---------- */
  let P = null; // { file, head, rows, map, smap, order, mode }
  function open() {
    P = null;
    const d = drawer(`
      <div class="dh"><div><p>Bring your history across</p><h2>Import clients from CSV</h2><p>Export from your old CRM (or Excel / Google Sheets → Download as CSV), then drop the file here.</p></div><button class="x" data-close aria-label="Close">✕</button></div>
      <section class="card"><label class="drop" id="drop" for="csvFile"><b>Choose a CSV file</b><span>or drag it onto this box</span><input type="file" id="csvFile" accept=".csv,text/csv,.txt,.tsv" hidden></label>
      <p class="hint" style="margin-top:12px">Columns are matched automatically and you can fix any match. Original dates, statuses, notes and next follow-ups are kept. <a href="#" id="tpl" style="color:var(--acc);font-weight:650">Download a template</a></p></section>
      <div id="step2"></div>`);
    const inp = $('#csvFile', d), drop = $('#drop', d);
    inp.onchange = () => inp.files[0] && read(inp.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) read(f); };
    $('#tpl', d).onclick = e => { e.preventDefault(); download('pulse-import-template.csv', 'Business,Contact,Phone,Email,Category,Service,Value,Source,Status,Date added,Last contacted,Last contact note,Next follow-up,Next follow-up note,Notes\nCafé Bloom,Asha Menon,+91 97400 33127,asha@example.com,Food & café,Website,30000,Instagram,Follow up,12/10/2025,15/12/2025,Sent quote on WhatsApp,22/12/2025 11:00,Ask about menu photos,Wants online ordering\n'); };
  }
  function drawer(html) { Shell.openRaw(html); return $('#drawer'); }
  function read(file) {
    if (file.size > 8e6) { Shell.toast('That file is over 8 MB. Split it into smaller CSVs.'); return; }
    const fr = new FileReader();
    fr.onload = () => {
      const { head, rows } = parseCSV(String(fr.result));
      if (!rows.length) { Shell.toast('No rows found in that file'); return; }
      const map = guessMap(head);
      const dateCols = ['createdAt', 'lastContactAt', 'nextDue', 'wonAt'].map(k => map[k]).filter(x => x != null);
      P = { file: file.name, head, rows, map, smap: {}, order: guessOrder(rows.slice(0, 300), dateCols), mode: 'skip', owner: 'me' };
      paint();
    };
    fr.onerror = () => Shell.toast('Could not read that file');
    fr.readAsText(file);
  }
  function statusValues() {
    if (P.map.status == null) return [];
    const c = {}; P.rows.forEach(r => { const v = (r[P.map.status] || '').trim(); c[v] = (c[v] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 40);
  }
  function build() {
    const m = P.map, g = (r, k) => m[k] == null ? '' : (r[m[k]] || '').trim();
    return P.rows.map(r => {
      const sv = g(r, 'status');
      const nd = date(g(r, 'nextDue'), P.order);
      return {
        name: g(r, 'name') || g(r, 'contact'), contact: g(r, 'contact'), phone: g(r, 'phone'), email: g(r, 'email'),
        category: g(r, 'category') ? pick(S.LISTS.categories, g(r, 'category')) : '', service: g(r, 'service') ? pick(S.LISTS.services, g(r, 'service')) : '',
        source: g(r, 'source') ? pick(S.LISTS.sources, g(r, 'source')) : '', value: money(g(r, 'value')),
        status: m.status == null ? 'new' : (P.smap[sv] || guessStatus(sv)),
        createdAt: date(g(r, 'createdAt'), P.order), wonAt: date(g(r, 'wonAt'), P.order),
        lastContactAt: date(g(r, 'lastContactAt'), P.order), lastContactNote: g(r, 'lastContactNote'),
        notes: g(r, 'notes'), next: nd ? { due: nd, channel: 'Call', note: g(r, 'nextNote'), owner: P.owner } : null
      };
    });
  }
  function paint() {
    const d = $('#drawer'), box = $('#step2', d);
    const sel = k => `<select class="in" data-map="${k}"><option value="">— Don’t import —</option>${P.head.map((h, i) => `<option value="${i}" ${P.map[k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select>`;
    const sv = statusValues();
    const B = build(), ok = B.filter(r => r.name);
    const digits = p => (p || '').replace(/\D/g, '').slice(-10);
    const ex = new Set(S.clients().flatMap(c => [c.name.toLowerCase(), digits(c.phone).length >= 8 ? 'p' + digits(c.phone) : '']));
    const dups = ok.filter(r => ex.has(r.name.toLowerCase()) || (digits(r.phone).length >= 8 && ex.has('p' + digits(r.phone)))).length;
    const counts = {}; ok.forEach(r => counts[r.status] = (counts[r.status] || 0) + 1);
    const dated = ok.filter(r => r.createdAt).length, nexts = ok.filter(r => r.next && !S.closed(r.status)).length;
    box.innerHTML = `
      <section class="card"><div class="ch"><div><h3>Match columns</h3><p>${esc(P.file)} · ${P.rows.length} rows · ${P.head.length} columns</p></div></div>
        <div class="f">${FIELDS.map(([k, l]) => `<div class="fl"><label>${l}${k === 'name' ? ' *' : ''}</label>${sel(k)}</div>`).join('')}</div>
        <div class="f" style="margin-top:12px"><div class="fl"><label for="ord">Dates are written as</label><select class="in" id="ord"><option value="dmy" ${P.order === 'dmy' ? 'selected' : ''}>Day / Month / Year (31/12/2025)</option><option value="mdy" ${P.order === 'mdy' ? 'selected' : ''}>Month / Day / Year (12/31/2025)</option></select></div>
        <div class="fl"><label for="own">Imported follow-ups go to</label><select class="in" id="own"><option value="me" ${P.owner === 'me' ? 'selected' : ''}>Me</option><option value="jarvis" ${P.owner === 'jarvis' ? 'selected' : ''}>Jarvis</option></select></div></div>
      </section>
      ${sv.length ? `<section class="card"><div class="ch"><div><h3>Match statuses</h3><p>Your old CRM’s stages → Pulse statuses</p></div></div>
        <div class="smap">${sv.map(([v, n]) => `<div class="smr"><span><b>${esc(v || '(blank)')}</b> <span class="mut">${n}</span></span><select class="in" data-sv="${esc(v)}">${S.STATUSES.map(s => `<option value="${s.k}" ${(P.smap[v] || guessStatus(v)) === s.k ? 'selected' : ''}>${s.n}</option>`).join('')}</select></div>`).join('')}</div></section>` : ''}
      <section class="card"><div class="ch"><div><h3>Preview</h3><p>First 5 clients as they’ll appear</p></div></div>
        ${P.map.name == null && P.map.contact == null ? '<p class="neg" style="font-weight:650">Pick the column that holds the business or client name.</p>' : `
        <div class="scroll"><table class="t pv"><thead><tr><th>Client</th><th>Status</th><th class="r">Value</th><th>Added</th><th>Next</th></tr></thead><tbody>
        ${ok.slice(0, 5).map(r => `<tr><td><b>${esc(r.name)}</b><small style="display:block;color:var(--mut)">${esc(r.contact)}${r.phone ? ' · ' + esc(r.phone) : ''}</small></td><td>${Shell.stPill(r.status)}</td><td class="r">${S.inr(r.value)}</td><td>${r.createdAt ? S.date(r.createdAt) + ' ' + new Date(r.createdAt).getFullYear() : '<span class="mut">today</span>'}</td><td>${r.next ? S.date(r.next.due) + ' ' + new Date(r.next.due).getFullYear() : '<span class="mut">—</span>'}</td></tr>`).join('')}
        </tbody></table></div>
        <div class="lg" style="margin-top:12px">${S.STATUSES.filter(s => counts[s.k]).map(s => `<span>${Shell.stPill(s.k)} <b>${counts[s.k]}</b></span>`).join('')}</div>
        <p class="hint" style="margin-top:10px"><b>${ok.length}</b> clients · <b>${dated}</b> with an original date · <b>${nexts}</b> next follow-ups${P.rows.length - ok.length ? ` · <span class="neg">${P.rows.length - ok.length} rows without a name will be skipped</span>` : ''}</p>`}
      </section>
      ${dups ? `<section class="card"><div class="ch"><div><h3>${dups} already in Pulse</h3><p>Matched by phone number or name</p></div></div>
        <div class="chips" id="dupMode"><button type="button" class="${P.mode === 'skip' ? 'on' : ''}" data-v="skip">Skip them</button><button type="button" class="${P.mode === 'update' ? 'on' : ''}" data-v="update">Update them with this file</button></div></section>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end"><button type="button" class="btn" data-close>Cancel</button><button class="btn pri" id="doImport" ${ok.length ? '' : 'disabled'}>Import ${ok.length} client${ok.length === 1 ? '' : 's'}</button></div>`;
    $$('[data-close]', box).forEach(b => b.onclick = Shell.closeDrawer);
    $$('[data-map]', box).forEach(s => s.onchange = () => { const k = s.dataset.map; if (s.value === '') delete P.map[k]; else { const i = +s.value; Object.keys(P.map).forEach(x => { if (P.map[x] === i) delete P.map[x]; }); P.map[k] = i; } paint(); });
    $$('[data-sv]', box).forEach(s => s.onchange = () => { P.smap[s.dataset.sv] = s.value; paint(); });
    $('#ord', box).onchange = e => { P.order = e.target.value; paint(); };
    $('#own', box).onchange = e => { P.owner = e.target.value; paint(); };
    const dm = $('#dupMode', box); if (dm) dm.onclick = e => { const b = e.target.closest('button'); if (b) { P.mode = b.dataset.v; paint(); } };
    $('#doImport', box).onclick = () => {
      const r = S.importClients(ok, P.mode);
      Shell.closeDrawer();
      Shell.toast(`Imported ${r.added} client${r.added === 1 ? '' : 's'}${r.updated ? `, updated ${r.updated}` : ''}${r.skipped ? `, skipped ${r.skipped}` : ''}`);
    };
  }
  function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }

  window.Importer = { open, parseCSV, date, money, guessMap, guessStatus };
})();
