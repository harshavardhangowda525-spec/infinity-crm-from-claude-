/* Optional: advance payments through Razorpay. Row 6 of crm_doc holds { id, secret (encrypted) }, entered on the Projects page. */
const { getRow, putRow, mutate, load, Store } = require('./_lib');
const { seal, open } = require('./_google');
const { notify } = require('./_push');
const API = 'https://api.razorpay.com/v1/payment_links';
async function call(k, path, payload) {
  const r = await fetch(API + path, { method: payload ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Basic ' + Buffer.from(k.id + ':' + open(k.secret)).toString('base64') }, payload ? { 'Content-Type': 'application/json' } : {}), body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(12e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(String((j.error || {}).description || 'Razorpay error ' + r.status).slice(0, 200)), { rz: r.status });
  return j;
}
const keys = async () => { const k = await getRow(6); return k && k.id && k.secret ? k : null; };
async function connect(id, secret) { const k = { id, secret: seal(secret) }; await call(k, '?count=1'); await putRow(6, k); }
/* the payment page for one project; the same one is used again while the amount is the same */
async function link(p, amount, back) {
  const k = await keys(); if (!k) return null;
  if (p.rz && p.rz.amount === amount && !p.rz.off) return p.rz.url;
  const j = await call(k, '', { amount: amount * 100, currency: 'INR', accept_partial: false, description: `Advance for ${p.service}`.slice(0, 200), reference_id: (p.id + '_' + Date.now().toString(36)).slice(-40), callback_url: back, callback_method: 'get', reminder_enable: false });
  await mutate(S => { const x = S.state.projects.find(x => x.id === p.id); if (x) { x.rz = { id: j.id, url: j.short_url, amount, at: Date.now() }; } });
  return j.short_url;
}
/* asks Razorpay whether open links are paid. pid: just that project. The answer comes from Razorpay itself, never from the browser. */
async function check(pid) {
  const L = (await load()).state.projects.filter(p => p.rz && !p.rz.off && (!pid || p.id === pid) && Date.now() - p.rz.at < 60 * 864e5 && !p.payments.some(x => x.id === p.rz.id)); if (!L.length) return;
  const k = await keys(); if (!k) return;
  for (const p of L.slice(0, 20)) {
    let j; try { j = await call(k, '/' + encodeURIComponent(p.rz.id)); } catch (e) { console.error('razorpay:', e.message); continue; }
    if (j.status === 'paid') {
      const r = await mutate(S => { const x = S.state.projects.find(x => x.id === p.id); if (!x) return {}; return Object.assign({ name: (S.client(x.clientId) || {}).name }, S.srv.dealPaid(x, p.rz.id, Math.round(j.amount_paid / 100))); }, true);
      if (r.result.first) await notify({ title: `${r.result.name} paid ${Store.inrFull(j.amount_paid / 100)}`, body: 'Received through Razorpay.', url: '/projects', tag: 'pay_' + p.id });
    } else if (j.status === 'cancelled' || j.status === 'expired') await mutate(S => { const x = S.state.projects.find(x => x.id === p.id); if (x && x.rz) x.rz.off = 1; }, true);
  }
}
module.exports = { keys, connect, link, check };
