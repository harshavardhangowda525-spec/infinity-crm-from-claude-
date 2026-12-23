const { send, body, handler, sessionCookie, same } = require('./_lib');
module.exports = handler({ method: 'POST' }, async (req, res) => {
  const b = body(req) || {};
  if (!process.env.APP_PASSWORD || !same(b.password, process.env.APP_PASSWORD)) {
    await new Promise(ok => setTimeout(ok, 600));
    return send(res, 401, { error: 'Wrong password' });
  }
  res.setHeader('Set-Cookie', sessionCookie());
  send(res, 200, { ok: true });
});
