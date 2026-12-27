/* GET /api/places → areas and types. ?area=&type= → the best leads there that are not in Pulse yet. For the signed-in owner. */
const { load, send, handler, Store } = require('./_lib');
const P = require('./_places');
module.exports = handler({ method: 'GET', auth: 'user' }, async (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams, D = P.data();
  if (!q.get('area')) return send(res, 200, { areas: D.areas.slice().sort(), types: D.types, date: D.date });
  const s = (await load()).state; Store._set(s);
  send(res, 200, P.find(Store, q.get('area'), q.get('type'), 60));
});
