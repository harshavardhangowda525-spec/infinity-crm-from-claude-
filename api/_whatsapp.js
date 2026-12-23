/* Official WhatsApp, for the signed-in owner. GET → status.
   POST { a: 'save', phoneId, wabaId, token, appSecret } | { a: 'check' } | { a: 'send', id } | { a: 'reply', id, text } | { a: 'disconnect' } */
const crypto = require('crypto');
const { mutate, load, getRow, putRow, patchRow, send, body, handler } = require('./_lib');
const { seal, open, later } = require('./_google');
const W = require('./_wa');
module.exports = handler({ auth: 'user' }, async (req, res) => {
  const host = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const status = w => ({ connected: !!(w && w.token), number: w && w.number, name: w && w.name, hook: host + '/api/wa-hook', verify: w && w.verify, heard: (w && w.heard) || null, tpl: (w && w.tpl) || {}, tplError: w && w.tplError, ok: W.approved(w), error: (w && w.error) || null });
  let w = await getRow(4);
  if (req.method === 'GET') return send(res, 200, status(w));
  if (req.method !== 'POST') return send(res, 405, { error: 'Use GET or POST' });
  const b = body(req) || {}, t = k => String(b[k] || '').trim(), live = w && w.token;
  try {
    if (b.a === 'save') {
      const phoneId = t('phoneId'), wabaId = t('wabaId'), token = t('token'), secret = t('appSecret'), pin = t('pin') || (w && w.pin && w.phoneId === phoneId ? open(w.pin) : String(crypto.randomInt(100000, 1000000)));
      if (!/^\d{6,25}$/.test(phoneId) || !/^\d{6,25}$/.test(wabaId)) return send(res, 400, { error: 'The two IDs should be numbers only' });
      if (!/^\S{40,1000}$/.test(token)) return send(res, 400, { error: 'That access token doesn’t look right' });
      if (!/^[a-f0-9]{32}$/i.test(secret)) return send(res, 400, { error: 'The app secret should be 32 letters and numbers' });
      if (!/^\d{6}$/.test(pin)) return send(res, 400, { error: 'The PIN should be 6 numbers' });
      const p = await W.graph(token, phoneId + '?fields=display_phone_number,verified_name,platform_type');
      /* a new number must be registered once before it can send; the PIN is kept encrypted */
      const fresh = p.platform_type !== 'CLOUD_API';
      if (fresh) await W.graph(token, phoneId + '/register', { messaging_product: 'whatsapp', pin });
      await W.graph(token, wabaId + '/subscribed_apps', {});
      w = { phoneId, wabaId, token: seal(token), appSecret: seal(secret), pin: fresh || t('pin') ? seal(pin) : (w && w.phoneId === phoneId && w.pin) || null, verify: (w && w.verify) || crypto.randomBytes(18).toString('base64url'), number: p.display_phone_number || '', name: p.verified_name || '', tpl: {}, error: null, at: Date.now() };
      await putRow(4, w); await W.templates(w, true);
    } else if (b.a === 'check' && live) { await W.templates(w, true); await patchRow(4, { error: null }); }
    else if (b.a === 'send' && live) {
      const d = await W.flush(t('id')); if (!d) return send(res, 409, { error: 'This message can’t go out right now' });
      send(res, d.sent[0].ok ? 200 : 502, d.sent[0].ok ? { ok: true } : { error: d.sent[0].err }); return later(d);
    } else if (b.a === 'reply' && live) {
      const text = t('text').slice(0, 4000), r = (await load()).state.replies.find(x => x.id === b.id);
      if (!text || !r) return send(res, 400, { error: 'Write a reply first' });
      await W.graph(open(w.token), w.phoneId + '/messages', { messaging_product: 'whatsapp', to: r.from, type: 'text', text: { body: text } });
      await mutate(S => { S.applyOp('replyRead', [r.id]); if (S.client(r.clientId)) S.state.activity.push({ id: 'a_' + Date.now().toString(36) + 'r', clientId: r.clientId, at: Date.now(), by: 'me', type: 'message', text: 'WhatsApp reply: ' + text }); });
      return send(res, 200, { ok: true });
    } else if (b.a === 'disconnect') { await putRow(4, { verify: w && w.verify }); await mutate(S => S.applyOp('setSetting', ['auto.mode', 'tap'])); }
    else return send(res, 400, { error: live ? 'Unknown action' : 'Connect official WhatsApp first' });
  } catch (e) { if (!e.meta) throw e; return send(res, 400, { error: 'WhatsApp said: ' + (W.WHY[e.code] || e.message) }); }
  send(res, 200, status(await getRow(4)));
});
