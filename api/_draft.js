/* POST /api/draft { client, note, due } → { text }: shows the message before you save the follow-up. Nothing is saved or sent. */
const { Store, mutate, send, body, handler } = require('./_lib');
const W = require('./_write');
module.exports = handler({ method: 'POST', auth: 'user' }, async (req, res) => {
  const b = body(req) || {}; if (!W.on()) return send(res, 503, { error: 'Pulse can’t write messages right now' });
  const d = await mutate(S => S.srv.facts(String(b.client || ''), String(b.note || '').slice(0, 300), +b.due || 0, [0, 1].includes(b.up) ? b.up : null), true); if (d.result == null) return send(res, 404, { error: 'This client is not here any more' });
  if (!d.result) return send(res, 200, { text: Store.line(1), plain: true });
  const text = await W.ask(d.result); return text ? send(res, 200, { text }) : send(res, 502, { error: 'Pulse could not write this one. Try again, or write it yourself.' });
});
