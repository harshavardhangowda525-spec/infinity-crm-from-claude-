const { mutate, send, body, handler } = require('../_lib');
const { later } = require('../_google');
module.exports = handler({ method: 'POST', auth: 'jarvis' }, async (req, res) => {
  const b = body(req);
  if (!b || (!Array.isArray(b.results) && !Array.isArray(b.leads))) return send(res, 400, { error: 'Send { "results": [...], "leads": [...] }' });
  const out = await mutate(S => S.applyOp('jarvisApply', [{ results: b.results || [], leads: b.leads || [] }]));
  send(res, 200, out.result);
  return later(out);
});
