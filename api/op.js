const { Store, mutate, send, body, handler } = require('./_lib');
const { later } = require('./_google');
const W = require('./_wa');
module.exports = handler({ method: 'POST', auth: 'user' }, async (req, res) => {
  const b = body(req);
  if (!b || typeof b.name !== 'string' || !Store.OPS.includes(b.name)) return send(res, 400, { error: 'Unknown operation' });
  const out = await mutate(S => {
    const r = S.applyOp(b.name, Array.isArray(b.args) ? b.args : []);
    return r && typeof r === 'object' && ('ok' in r || 'added' in r) ? r : undefined;
  });
  send(res, 200, { version: out.version, state: out.state, result: out.result });
  /* automatic sending: a message that is due goes out now, not at the next 15-minute run */
  const s = out.state, now = Date.now(), due = s.settings.auto.mode === 'auto' && s.msgs.some(m => m.state === 'ready' && m.at <= now && !Store.TEMPLATES[m.kind].ask);
  const p = (async () => { const sent = due && await W.flush().catch(e => { console.error('send now:', e.message); }); return later(sent || out); })();
  try { require('@vercel/functions').waitUntil(p); } catch (e) { /* not on Vercel */ }
  return p;
});
