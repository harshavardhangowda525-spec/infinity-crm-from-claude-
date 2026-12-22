/* Public: the enquiry form on the owner's website posts here. ?k=<site key>. JSON or a normal HTML form.
   Fields: name, phone, email, service, message. "company_url" is a trap: people never see it, only bots fill it. */
const { mutate, send, body, handler, same } = require('./_lib');
const { later } = require('./_google');
const { notify } = require('./_push');
const { dial } = require('../assets/store.js');
module.exports = handler({}, async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
  const html = /urlencoded/.test(req.headers['content-type'] || ''), b = body(req) || {}, k = new URL(req.url, 'http://x').searchParams.get('k') || '';
  const page = (status, h, p) => { if (!html) return send(res, status, status === 200 ? { ok: true } : { error: p }); res.statusCode = status; res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end(`<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>${h}</title><body style="font:18px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h1>${h}</h1><p>${p}</p></div>`); };
  if (b.company_url) return page(200, 'Thank you', 'We will call you soon.');
  if (!String(b.phone || '').trim() || !dial(String(b.phone))) return page(400, 'One thing missing', 'Please go back and enter your phone number.');
  let bad = false;
  const out = await mutate(S => { const A = S.state.settings.auto; bad = !A.leads || !A.siteKey || !same(k, A.siteKey); return bad ? null : S.srv.webLead(b); }, true);
  if (bad) return page(403, 'Form not connected', 'This form is not connected to Pulse.');
  if (!out.result.ok) return page(429, 'Please try again later', 'Too many enquiries just now. Please try again in an hour.');
  page(200, 'Thank you', 'We will call you soon.');
  const p = notify({ title: (out.result.again ? 'Enquiry again: ' : 'New lead: ') + out.result.name, body: String(b.message || b.phone).slice(0, 160), url: '/clients?id=' + out.result.id, tag: out.result.id }).catch(e => console.error(e.message));
  try { require('@vercel/functions').waitUntil(p); } catch (e) { /* not on Vercel */ }
  return later(out);
});
