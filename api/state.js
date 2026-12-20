const { load, send, handler } = require('./_lib');
module.exports = handler({ method: 'GET', auth: 'user' }, async (req, res) => {
  const d = await load();
  const v = new URL(req.url, 'http://x').searchParams.get('v');
  if (v != null && +v === d.version) return send(res, 200, { version: d.version, same: true });
  send(res, 200, d);
});
