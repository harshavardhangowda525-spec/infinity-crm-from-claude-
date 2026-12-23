/* Public: a quote as a PDF. Only someone with the long random link can open it. */
const path = require('path');
const { load, send, handler, same } = require('./_lib');
const S = require('../assets/store.js');
const FONT = f => path.join(__dirname, '_fonts', f);
module.exports = handler({ method: 'GET' }, async (req, res) => {
  const t = new URL(req.url, 'http://x').searchParams.get('t') || '';
  let d, q;
  if (t === 'example') {   // the sample link in the wording sent to Meta for approval
    d = { clients: [{ id: 'x', name: 'Example Cafe' }] }; q = { no: 0, clientId: 'x', service: 'Website', items: S.PLANS.Website[1], price: 25000, advance: 50, days: 15, at: Date.now() };
  } else { d = t.length >= 22 && (await load()).state; q = d && (d.quotes || []).find(q => same(q.token, t)); }
  if (!q) return send(res, 404, { error: 'This quote is no longer available' });
  const PDF = (await import('pdfkit')).default;   // ES module inside: Vercel can't require() it
  const c = d.clients.find(c => c.id === q.clientId) || { name: '' }, inr = S.inrFull, day = x => new Date(x).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const doc = new PDF({ size: 'A4', font: FONT('Inter_400Regular.ttf'), margin: 56, info: { Title: `Quote ${q.no}`, Author: 'Infinity Web & Apps' } }), L = 56, W = doc.page.width - 112, ink = '#15132e', mut = '#6c6a8d';
  doc.registerFont('r', FONT('Inter_400Regular.ttf')); doc.registerFont('b', FONT('Inter_700Bold.ttf'));
  const buf = []; doc.on('data', x => buf.push(x)); const end = new Promise(ok => doc.on('end', ok));
  const f = doc.font('r')._font.font, safe = s => [...String(s)].filter(ch => f.hasGlyphForCodePoint(ch.codePointAt(0))).join('').replace(/\s+/g, ' ').trim();   // letters the font can't draw are left out
  doc.rect(0, 0, doc.page.width, 14).fill('#d4ff58');
  doc.font('b').fontSize(15).fillColor(ink).text('Infinity Web & Apps', L, 56);
  doc.font('r').fontSize(10.5).fillColor(mut).text(`Quote ${q.no}`, L, 57, { width: W, align: 'right' }).text(day(q.at), { width: W, align: 'right' });
  doc.font('b').fontSize(27).fillColor(ink).text('Quote for ' + (safe(c.name) || safe(c.contact) || 'you'), L, 118, { width: W });
  doc.moveDown(0.8).fontSize(14).text(safe(q.service)); doc.moveDown(0.4).font('r').fontSize(11.5).fillColor('#3b3957');
  q.items.map(safe).filter(Boolean).forEach(i => { const y = doc.y; doc.circle(L + 3, y + 7, 2).fill('#5b4bff'); doc.fillColor('#3b3957').text(i, L + 16, y, { width: W - 16 }).moveDown(0.35); });
  doc.y += 18;
  const line = (a, b, big) => { const y = doc.y; doc.moveTo(L, y).lineTo(L + W, y).lineWidth(big ? 1.6 : 0.7).stroke(big ? ink : '#dcd9ee'); doc.font(big ? 'b' : 'r').fontSize(big ? 17 : 11.5).fillColor(ink).text(a, L, y + 12); const e = doc.y; doc.font('b').text(b, L, y + 12, { width: W, align: 'right' }); doc.y = e + 12; };
  const adv = Math.round(q.price * q.advance / 100);
  if (q.advance > 0) line(`Advance (${q.advance}%)`, inr(adv));
  line(`On delivery, in about ${q.days} ${q.days === 1 ? 'day' : 'days'}`, inr(q.price - adv)); line('Total', inr(q.price), true);
  doc.moveDown(0.6).font('r').fontSize(10.5).fillColor(mut).text(`Valid until ${day(q.at + 15 * 864e5)}.`, L, doc.y, { width: W });
  doc.end(); await end; const out = Buffer.concat(buf);
  res.statusCode = 200; res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Length', out.length); res.setHeader('Cache-Control', 'private, no-store'); res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Content-Disposition', `inline; filename="Infinity-Web-Apps-Quote-${q.no}.pdf"`); res.end(out);
});
