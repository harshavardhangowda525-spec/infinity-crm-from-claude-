/* Phone alerts for the signed-in owner. GET → { key, count }. POST { a: 'on', sub } | { a: 'off', endpoint } | { a: 'test' } */
const { patchRow, getRow, send, body, handler } = require('./_lib');
const P = require('./_push');
module.exports = handler({ auth: 'user' }, async (req, res) => {
  const r = await P.keys(), subs = r.subs || [];
  if (req.method === 'GET') return send(res, 200, { key: r.vapid.pub, count: subs.length });
  if (req.method !== 'POST') return send(res, 405, { error: 'Use GET or POST' });
  const b = body(req) || {};
  if (b.a === 'on') {
    const s = b.sub || {}, k = s.keys || {};
    if (!/^https:\/\/[^\s]{10,900}$/.test(s.endpoint || '') || !/^[\w-]{40,200}=*$/.test(k.p256dh || '') || !/^[\w-]{10,60}=*$/.test(k.auth || '')) return send(res, 400, { error: 'This browser did not give a usable address' });
    await patchRow(5, { subs: subs.filter(x => x.endpoint !== s.endpoint).concat({ endpoint: s.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } }).slice(-10) });
  } else if (b.a === 'off') await patchRow(5, { subs: subs.filter(x => x.endpoint !== b.endpoint) });
  else if (b.a === 'test') return send(res, 200, { sent: await P.notify({ title: 'Pulse alerts are on', body: 'Your morning plan will arrive here at about 9:00.', url: '/', tag: 'test' }) });
  else return send(res, 400, { error: 'Unknown action' });
  send(res, 200, { count: ((await getRow(5)).subs || []).length });
});
