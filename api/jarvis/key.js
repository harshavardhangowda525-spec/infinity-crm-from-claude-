const { send, handler, jarvisKey, newJarvisKey } = require('../_lib');
/* For the signed-in owner. GET: when the key was made. POST: make a new one, returned this once; the old one stops working. */
module.exports = handler({ auth: 'user' }, async (req, res) => {
  if (req.method === 'POST') return send(res, 200, await newJarvisKey());
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET or POST' });
  const k = await jarvisKey();
  send(res, 200, { createdAt: k ? k.createdAt : null });
});
