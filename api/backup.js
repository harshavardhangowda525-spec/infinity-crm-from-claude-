/* Backups for the signed-in owner. GET → list. GET ?id= → download. POST { a: 'now' } | { a: 'restore', id } */
const { mutate, send, body, handler } = require('./_lib');
const { later } = require('./_google');
const B = require('./_backup');
const stamp = () => new Date().toLocaleString('sv-SE').replace(' ', '-').replace(/:/g, '.');
module.exports = handler({ auth: 'user' }, async (req, res) => {
  const id = new URL(req.url, 'http://x').searchParams.get('id');
  if (req.method === 'GET' && id) {
    const s = await B.read(id); if (!s) return send(res, 404, { error: 'No such backup' });
    res.statusCode = 200; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Disposition', `attachment; filename="pulse-${id.replace(/[^\w.-]/g, '')}.json"`); return res.end(s);
  }
  if (req.method === 'GET') return send(res, 200, { list: await B.list() });
  const b = body(req) || {};
  if (req.method === 'POST' && b.a === 'now') { await B.save(stamp()); return send(res, 200, { list: await B.list() }); }
  if (req.method === 'POST' && b.a === 'restore') {
    const s = await B.read(String(b.id || '')); if (!s) return send(res, 404, { error: 'No such backup' });
    await B.save('before-restore-' + stamp());   // so a restore can be taken back
    const out = await mutate(S => S.applyOp('importAll', [s])); send(res, 200, { ok: true, version: out.version }); return later(out);
  }
  send(res, 400, { error: 'Unknown action' });
});
