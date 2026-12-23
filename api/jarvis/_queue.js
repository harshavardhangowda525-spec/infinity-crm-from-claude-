const { Store, load, send, handler } = require('../_lib');
module.exports = handler({ method: 'GET', auth: 'jarvis' }, async (req, res) => {
  const d = await load();
  Store._set(d.state);
  if (!d.state.settings.jarvis.linked) return send(res, 403, { error: 'Jarvis is unlinked in Pulse' });
  const j = d.state.settings.jarvis;
  send(res, 200, { queue: Store.jarvis.queue(), rules: { quietFrom: j.quietFrom, quietTo: j.quietTo, timezone: 'Asia/Kolkata', askAbove: j.askAbove, cadence: j.cadence, language: j.language, number: j.number, perms: j.perms } });
});
