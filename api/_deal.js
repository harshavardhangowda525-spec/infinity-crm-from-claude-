/* The client's own page, from quote to project start. Only someone with the long random link can open it.
   GET ?t= → where it stands. POST { t, a: 'approve' | 'paid' | 'pay' | 'file' | 'info', … }.
   For the signed-in owner: GET ?keys → is Razorpay connected. POST { a: 'keys', id, secret } | { a: 'nokeys' } */
const crypto = require('crypto');
const { load, mutate, putRow, send, body, handler, same, isUser, Store } = require('./_lib');
const { later } = require('./_google');
const { notify } = require('./_push');
const F = require('./_file'), RZ = require('./_razorpay');
const find = (s, t) => t.length >= 22 && (s.quotes || []).find(q => same(q.token, t));
const upi = (P, amount, no) => `upi://pay?${new URLSearchParams({ pa: P.upi, pn: P.name || 'Infinity Web & Apps', am: String(amount), cu: 'INR', tn: 'Quote ' + no }).toString().replace(/\+/g, '%20')}`;
const code = async text => { const m = require('qrcode').create(text, { errorCorrectionLevel: 'M' }).modules; let d = ''; for (let y = 0; y < m.size; y++) for (let x = 0; x < m.size; x++) if (m.get(y, x)) d += `M${x} ${y}h1v1h-1z`; return { n: m.size, d }; };
/* past its date, or replaced by a newer quote */
const over = q => !q.ok && (Date.now() > q.at + 16 * Store.DAY || Store.lastQuote(q.clientId) !== q);
async function view(s, q) {
  Store._set(s); const c = Store.client(q.clientId) || { name: '' }, p = q.ok ? Store.srv.dealProject(q) : null, d = p && Store.deal(p), P = s.settings.pay, total = p ? p.total : q.price, adv = p ? d.adv : Math.round(q.price * q.advance / 100), rz = P.how === 'rzp' && !!(await RZ.keys());
  const step = !q.ok ? (over(q) ? 'ended' : 'quote') : !p ? 'done' : p.started ? 'done' : d.left > 0 && !p.claim ? 'pay' : !p.info ? 'info' : 'wait';
  const o = { step, name: c.name, no: q.no, service: q.service, items: q.items, total, adv, days: q.days, valid: q.at + 15 * Store.DAY, due: p && p.deliver, files: p ? (p.files || []).map(f => ({ id: f.id, k: f.k, name: f.name })) : [] };
  if (step === 'pay') { o.left = d.left; o.how = rz ? 'rzp' : P.upi ? 'upi' : ''; if (o.how === 'upi') { o.upi = P.upi; o.link = upi(P, d.left, q.no); o.qr = await code(o.link); } }
  return o;
}
module.exports = handler({}, async (req, res) => {
  const u = new URL(req.url, 'http://x').searchParams, b = req.method === 'POST' ? body(req) || {} : {};
  if (u.has('keys')) return isUser(req) ? send(res, 200, { on: !!(await RZ.keys()) }) : send(res, 401, { error: 'Sign in first' });
  if (b.a === 'keys' || b.a === 'nokeys') {
    if (!isUser(req)) return send(res, 401, { error: 'Sign in first' });
    if (b.a === 'nokeys') { await putRow(6, {}); return send(res, 200, { on: false }); }
    const id = String(b.id || '').trim(), secret = String(b.secret || '').trim();
    if (!/^rzp_(live|test)_\w{8,40}$/.test(id) || !/^\S{16,80}$/.test(secret)) return send(res, 400, { error: 'Those don’t look like Razorpay keys. The ID starts with rzp_live_.' });
    try { await RZ.connect(id, secret); } catch (e) { return send(res, 400, { error: e.rz === 401 ? 'Razorpay did not accept these keys' : 'Could not reach Razorpay. Please try again.' }); }
    return send(res, 200, { on: true });
  }
  if (!['GET', 'POST'].includes(req.method)) return send(res, 405, { error: 'Use GET or POST' });
  const t = String((req.method === 'POST' ? b.t : u.get('t')) || ''); let s = (await load()).state, q = find(s, t);
  if (!q) return send(res, 404, { error: 'This page is no longer available. Please reply to us on WhatsApp.' });
  Store._set(s); let p = q.ok && Store.srv.dealProject(q);
  if (req.method === 'GET') { if (p && p.rz && u.has('razorpay_payment_link_id')) { await RZ.check(p.id); s = (await load()).state; q = find(s, t); } return send(res, 200, await view(s, q)); }
  /* a step that already happened changes nothing, and only the first time tells the owner */
  const step = async (f, say) => {
    const out = await mutate(S => { const q = find(S.state, t); if (!q) return { ok: false }; const p = q.ok && S.srv.dealProject(q); return Object.assign({ name: (S.client(q.clientId) || {}).name }, f(S, q, p)); }, true), r = out.result;
    if (!r.ok) return send(res, 409, { error: 'That can’t be done right now. Please reply to us on WhatsApp.' });
    send(res, 200, await view(out.state, find(out.state, t)));
    if (r.first) { const w = Promise.all([notify(Object.assign({ url: '/projects', tag: 'deal_' + q.id }, say(r))).catch(e => console.error(e.message)), later(out)]); try { require('@vercel/functions').waitUntil(w); } catch (e) { /* not on Vercel */ } return w; }
  };
  if (b.a === 'approve') return step((S, q) => (over(q) ? { ok: false } : S.srv.dealApprove(q)), r => ({ title: `${r.name} approved the quote`, body: `${Store.inrFull(q.price)}. Pulse now asks for the advance.` }));
  if (!p || p.started) return send(res, 409, { error: p ? 'Everything is done here already' : 'Please approve the quote first' });
  const left = Store.deal(p).left;
  if (b.a === 'paid') return step((S, q, p) => (p ? S.srv.dealClaim(p) : { ok: false }), r => ({ title: `${r.name} says they paid ${Store.inrFull(left)}`, body: 'Check your bank app, then tap “I got the money” in Projects.' }));
  if (b.a === 'pay') { if (!(left > 0)) return send(res, 409, { error: 'The advance is already paid' }); try { const url = await RZ.link(p, left, `${Store.SITE}/deal?t=${t}`); return send(res, url ? 200 : 409, url ? { url } : { error: 'Online payment is off. Please reply to us on WhatsApp.' }); } catch (e) { console.error('razorpay:', e.message); return send(res, 502, { error: 'The payment page did not open. Please try again.' }); } }
  if (b.a === 'file') {
    if ((p.files || []).length >= 15) return send(res, 400, { error: 'That’s 15 pictures already. You can send more on WhatsApp.' });
    const id = crypto.randomBytes(16).toString('base64url'), name = Store.srv.word(b.name, 80) || 'Picture', k = b.k === 'logo' ? 'logo' : 'photo';
    if (!(await F.save(id, p.id, name, b.data))) return send(res, 400, { error: 'Please choose a JPG, PNG or WebP picture under 2.5 MB' });
    const out = await mutate(S => { const q = find(S.state, t), p = q && S.srv.dealProject(q); return p ? S.srv.dealFile(p, { id, k, name }) : { ok: false }; });
    if (!out.result.ok) { await F.drop(id); return send(res, 409, { error: 'That picture could not be added' }); }
    return send(res, 200, { id, k, name });
  }
  if (b.a === 'info') {
    if (!Store.srv.word(b.services, 50) || !Store.srv.word(b.address, 50)) return send(res, 400, { error: 'Please fill in your services and your address' });
    return step((S, q, p) => (p ? S.srv.dealInfo(p, b) : { ok: false }), r => ({ title: `${r.name} sent the project details`, body: r.started ? 'The project has started.' : 'Confirm the advance to start the project.' }));
  }
  send(res, 400, { error: 'Unknown step' });
});
