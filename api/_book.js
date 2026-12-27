/* Public: the booking page. GET ?c=<client's own link> → free times. POST { at, c, name, phone, note } → books one.
   Nothing about other clients or the owner's calendar is ever returned, only free times. */
const crypto = require('crypto');
const { load, mutate, send, body, handler, Store } = require('./_lib');
const G = require('./_google');
const { notify } = require('./_push');
const DAY = 864e5, CODE = /^[\w-]{16,40}$/;
module.exports = handler({}, async (req, res) => {
  if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'Use GET or POST' });
  const post = req.method === 'POST', b = post ? body(req) || {} : {}, q = new URL(req.url, 'http://x').searchParams, code = String((post ? b.c : q.get('c')) || ''), c = CODE.test(code) ? code : '';
  if (post && b.company_url) return send(res, 200, { ok: true, at: +b.at || 0 });   // the hidden box only bots fill in
  let busy;
  try { busy = await G.busy(Date.now() - DAY, Date.now() + 16 * DAY, post) || []; }
  catch (e) { console.error('booking:', e.message); return send(res, 503, { error: 'Booking is closed for a moment. Please reply on WhatsApp and we will fix a time.' }); }   // never offer a time that may be taken
  const show = () => { const me = c && Store.state.clients.find(x => x.bt === c), m = me && Store.followups({ clientId: me.id, done: false }).find(f => f.channel === 'Meeting' && f.due > Date.now()); return { len: Store.state.settings.book.len, name: me ? me.name : '', at: m ? m.due : 0, days: Store.slots(busy) }; };
  if (!post) { Store._set((await load()).state); return send(res, 200, show()); }
  if (!c && !Store.dial(String(b.phone || ''))) return send(res, 400, { error: 'Please check your phone number' });
  const bt = crypto.randomBytes(15).toString('base64url');
  const out = await mutate(S => S.srv.book({ at: b.at, c, name: b.name, phone: b.phone, note: b.note, bt }, busy), true), r = out.result;
  if (!r.ok) { Store._set(out.state); return send(res, r.why === 'taken' ? 409 : r.why === 'busy' ? 429 : 400, Object.assign({ error: { taken: 'Someone just took that time. Please pick another.', busy: 'Too many bookings just now. Please try again in an hour.', phone: 'Please enter your name and phone number', has: 'This number already has a meeting booked. To change it, please reply to us on WhatsApp.' }[r.why] }, r.why === 'taken' ? { days: Store.slots(busy) } : {})); }
  send(res, 200, { ok: true, at: +b.at, c: r.c });
  const p = Promise.all([notify({ title: `${r.name} ${r.moved ? 'moved the meeting' : 'booked a meeting'}`, body: Store.when(+b.at), url: '/clients?id=' + r.id, tag: 'book_' + r.id }).catch(e => console.error(e.message)), G.later(out)]);
  try { require('@vercel/functions').waitUntil(p); } catch (e) { /* not on Vercel */ }
  return p;
});
