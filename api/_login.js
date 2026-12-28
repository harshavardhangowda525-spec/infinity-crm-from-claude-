/* Sign in. POST { password }. POST { setup, password } → choose a new password with a one-time link (/login#setup=<code>).
   Row 7 of crm_doc holds { salt, hash } once a password is chosen, and { setup, until } while a link is open; only fingerprints, never the words themselves. */
const crypto = require('crypto');
const { getRow, putRow, send, body, handler, sessionCookie, same } = require('./_lib');
const stretch = (p, salt) => new Promise((ok, no) => crypto.scrypt(String(p), salt, 32, (e, k) => (e ? no(e) : ok(k.toString('hex')))));
const print = t => crypto.createHash('sha256').update(String(t)).digest('hex');
module.exports = handler({ method: 'POST' }, async (req, res) => {
  const b = body(req) || {}, w = (await getRow(7)) || {}, wrong = async (s, error) => { await new Promise(ok => setTimeout(ok, 600)); send(res, s, { error }); };
  if (b.setup) {
    if (!w.setup || !(w.until > Date.now()) || !same(print(b.setup), w.setup)) return wrong(410, 'This link has been used or is too old');
    if (typeof b.password !== 'string' || b.password.length < 8 || b.password.length > 200) return send(res, 400, { error: 'Use at least 8 letters or numbers' });
    const salt = crypto.randomBytes(16).toString('hex'); await putRow(7, { salt, hash: await stretch(b.password, salt), at: Date.now() });
  } else {
    const p = String(b.password || '').slice(0, 200), good = w.hash ? same(await stretch(p, w.salt), w.hash) : !!process.env.APP_PASSWORD && same(p, process.env.APP_PASSWORD);
    if (!good) return wrong(401, 'Wrong password');
  }
  res.setHeader('Set-Cookie', sessionCookie());
  send(res, 200, { ok: true });
});
