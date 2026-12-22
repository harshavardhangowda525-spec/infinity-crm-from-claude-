/* Pulse CRM — turns a lead file into { head, rows } of plain text cells.
   Reads .xlsx, .csv/.tsv/.txt, .json and pasted text (Markdown tables and ```json blocks from Claude included). */
(function () {
  'use strict';
  const cell = v => (v == null ? '' : typeof v === 'object' ? (Array.isArray(v) ? v.filter(x => x != null && typeof x !== 'object').join(', ') : '') : String(v)).trim();

  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const lines = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 10);
    /* the separator that shows up most across the first lines, so a title row on top doesn't mislead it */
    const delim = [',', ';', '\t', '|'].map(d => [d, lines.reduce((a, l) => a + l.split(d).length - 1, 0)]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], f = '', q = false;
    const end = () => { row.push(f); f = ''; if (row.some(x => x.trim() !== '')) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
      else if (ch === '"' && f.trim() === '') { q = true; f = ''; }
      else if (ch === delim) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; end(); }
      else f += ch;
    }
    end(); return rows;
  }

  /* any JSON holding a list of objects: [...], { leads: [...] }, { data: { items: [...] } } */
  function fromJSON(j) {
    let list = null;
    (function find(x, depth) {
      if (depth > 4 || !x || typeof x !== 'object') return;
      if (Array.isArray(x)) { const o = x.filter(y => y && typeof y === 'object' && !Array.isArray(y)); if (o.length && (!list || o.length > list.length)) list = o; else if (x.length && x.every(Array.isArray) && !list) list = x; return; }
      Object.values(x).forEach(y => find(y, depth + 1));
    })(j, 0);
    if (!list && j && typeof j === 'object' && !Array.isArray(j)) list = [j];
    if (!list) return [];
    if (Array.isArray(list[0])) return list.map(r => r.map(cell));
    const flat = list.map(o => { const r = {}; Object.entries(o).forEach(([k, v]) => { if (v && typeof v === 'object' && !Array.isArray(v)) Object.entries(v).forEach(([k2, v2]) => { if (!(k2 in o)) r[k2] = cell(v2); }); else r[k] = cell(v); }); return r; });
    const keys = [...new Set(flat.flatMap(Object.keys))];
    return [keys.map(k => k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ')), ...flat.map(o => keys.map(k => o[k] || ''))];
  }

  function fromText(text) {
    text = text.replace(/^\uFEFF/, '').trim();
    const fence = /```[a-z]*\s*\n([\s\S]*?)```/i.exec(text); if (fence) text = fence[1].trim();
    if (/^[[{]/.test(text)) { try { return fromJSON(JSON.parse(text)); } catch (e) { throw new Error('That looks like JSON, but it is broken or cut off'); } }
    const md = text.split(/\r?\n/).map(l => l.trim()).filter(l => /^\|.*\|$/.test(l));
    if (md.length > 1) return md.filter(l => !/^[|\s:-]+$/.test(l)).map(l => l.slice(1, -1).split('|').map(x => x.replace(/\*\*/g, '').trim()));
    return parseCSV(text);
  }

  /* ---------- .xlsx (a zip of XML files) ---------- */
  async function unzip(buf) {
    const v = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('This Excel file could not be read. Save it again as .xlsx or CSV');
    const files = {}; let p = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n > 0; n--) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const nl = v.getUint16(p + 28, true);
      files[new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl))] = { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), real: v.getUint32(p + 24, true), at: v.getUint32(p + 42, true) };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return async name => {
      const f = files[name]; if (!f) return null;
      if (f.real > 150e6) throw new Error('That Excel sheet is too big. Split it into smaller files');
      const s = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = u.subarray(s, s + f.size);
      const text = f.method ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : new TextDecoder().decode(raw);
      return new DOMParser().parseFromString(text, 'application/xml');
    };
  }
  const tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  async function fromXLSX(buf) {
    const read = await unzip(buf), wb = await read('xl/workbook.xml');
    if (!wb) throw new Error('This is not an Excel workbook');
    const strings = await read('xl/sharedStrings.xml').then(d => d ? tags(d, 'si').map(si => tags(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')) : []);
    /* which cell styles are dates */
    const st = await read('xl/styles.xml'), isDate = [];
    if (st) {
      const fmt = {}; tags(st, 'numFmt').forEach(f => fmt[f.getAttribute('numFmtId')] = f.getAttribute('formatCode') || '');
      const xfs = tags(st, 'cellXfs')[0];
      if (xfs) tags(xfs, 'xf').forEach((x, i) => { const id = +x.getAttribute('numFmtId'); isDate[i] = (id >= 14 && id <= 22) || /[dy]/i.test((fmt[id] || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')); });
    }
    const base = tags(wb, 'workbookPr').some(x => /^(1|true)$/.test(x.getAttribute('date1904'))) ? 24107 : 25569;
    const day = n => { const d = new Date(Math.round((n - base) * 1440) * 6e4).toISOString(); return n % 1 ? d.slice(0, 16).replace('T', ' ') : d.slice(0, 10); };
    const rel = {}, rels = await read('xl/_rels/workbook.xml.rels');
    if (rels) tags(rels, 'Relationship').forEach(r => rel[r.getAttribute('Id')] = r.getAttribute('Target'));
    const col = ref => { let n = 0; for (const ch of /^[A-Z]+/.exec(ref)[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    let best = [], name = '';
    for (const sh of tags(wb, 'sheet')) {
      if (/hidden/i.test(sh.getAttribute('state') || '')) continue;
      const id = [...sh.attributes].find(a => a.localName === 'id' && a.name !== 'sheetId'), t = id && rel[id.value]; if (!t) continue;
      const doc = await read(t[0] === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '')); if (!doc) continue;
      const rows = tags(doc, 'row').map(r => {
        const out = []; let next = 0;
        tags(r, 'c').forEach(c => {
          const ref = c.getAttribute('r'), i = ref ? col(ref) : next; next = i + 1; if (i > 200) return;
          const ty = c.getAttribute('t'), ve = tags(c, 'v')[0], val = ve ? ve.textContent : '';
          out[i] = ty === 's' ? strings[+val] || '' : ty === 'inlineStr' ? tags(c, 't').map(x => x.textContent).join('') : ty === 'e' ? '' : ty === 'b' || ty === 'str' || val === '' ? val : isDate[+c.getAttribute('s')] && +val > 0 ? day(+val) : /e/i.test(val) ? String(+val) : val;
        });
        return Array.from(out, x => (x || '').trim());
      }).filter(r => r.some(Boolean));
      if (rows.length > best.length) { best = rows; name = sh.getAttribute('name'); }
    }
    return { rows: best, sheet: name };
  }

  /* Finds the header row (files often have a title above it) or makes one when there is none.
     score(row) says how many known column names a row holds. */
  function shape(all, score) {
    if (!all.length) return { head: [], rows: [] };
    const w = all.reduce((a, r) => Math.max(a, r.length), 0), phone = x => /^[+\d][\d\s().-]{7,}$/.test(x) && x.replace(/\D/g, '').length >= 8;
    let at = 0, top = 0; all.slice(0, 10).forEach((r, i) => { const n = r.some(phone) ? 0 : score(r); if (n > top) { top = n; at = i; } });
    let head, rows;
    if (top || !all[0].some(phone)) { head = all[at]; rows = all.slice(at + 1); }
    else { /* no header: label the phone, email and first text column */
      const s = all.slice(0, 50), most = (i, t) => s.filter(r => t((r[i] || '').trim())).length > s.length / 2; let nm = false; rows = all;
      head = Array.from({ length: w }, (_, i) => most(i, phone) ? 'Phone' : most(i, x => /@.+\./.test(x)) ? 'Email' : !nm && most(i, x => /[^\W\d]{2}/.test(x)) ? (nm = true, 'Name') : '');
    }
    return { head: Array.from({ length: w }, (_, i) => (head[i] || '').trim() || 'Column ' + (i + 1)), rows: rows.map(r => r.map(cell)) };
  }

  async function read(file) {
    const n = file.name.toLowerCase();
    if (/\.(xlsx|xlsm)$/.test(n)) return fromXLSX(await file.arrayBuffer());
    if (/\.(xls|numbers|ods|pdf|docx?|png|jpe?g)$/.test(n)) throw new Error('Pulse can’t read this type. Save it as Excel (.xlsx) or CSV first');
    const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
    if (b[0] === 0x50 && b[1] === 0x4b) return fromXLSX(buf);
    const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-8';
    let t = new TextDecoder(enc).decode(buf); if (enc === 'utf-8' && t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
    return { rows: fromText(t) };
  }
  window.LeadFile = { read, fromText, shape };
})();
