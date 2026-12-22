const { Store, mutate, send, body, handler } = require('./_lib');
const { later } = require('./_google');
module.exports = handler({ method: 'POST', auth: 'user' }, async (req, res) => {
  const b = body(req);
  if (!b || typeof b.name !== 'string' || !Store.OPS.includes(b.name)) return send(res, 400, { error: 'Unknown operation' });
  const out = await mutate(S => {
    const r = S.applyOp(b.name, Array.isArray(b.args) ? b.args : []);
    return r && typeof r === 'object' && ('ok' in r || 'added' in r) ? r : undefined;
  });
  send(res, 200, { version: out.version, state: out.state, result: out.result });
  return later(out);
});
