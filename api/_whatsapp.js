/* Official WhatsApp, for the signed-in owner. GET → status.
   POST { a: 'kapso', key, phoneId? } | { a: 'save', phoneId, wabaId, token, appSecret } | { a: 'check' } | { a: 'send', id } | { a: 'reply', key (client id or number), text } | { a: 'disconnect' } */
const crypto = require('crypto');
const { mutate, load, getRow, putRow, patchRow, send, body, handler } = require('./_lib');
const { seal, open, later } = require('./_google');
const W = require('./_wa');
/* Kapso gives every account a test number (sandbox). It can't send to clients, so it is never used. */
const SANDBOX = 'Your key works, but only Kapso’s test number is there. In Kapso, open Connected numbers, Connect new number, choose WhatsApp Business App and scan the QR code. Then come back and connect again.';
module.exports = handler({ auth: 'user' }, async (req, res) => {
  const host = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const status = w => ({ connected: !!(w && w.token), via: w && w.via,  number: w && w.number, name: w && w.name, hook: host + '/api/wa-hook', verify: w && w.verify, heard: (w && w.heard) || null, tpl: (w && w.tpl) || {}, tplError: w && w.tplError, ok: W.approved(w), error: (w && w.error) || null });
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
    } else if (b.a === 'kapso') {
      const key = t('key'), token = 'kapso:' + key;
      if (!/^[\x21-\x7e]{16,300}$/.test(key)) return send(res, 400, { error: 'That Kapso key doesn’t look right' });
      const N = (await W.kapso(token, 'platform/v1/whatsapp/phone_numbers?per_page=50')).data || [];
      const real = N.filter(x => !/sandbox/i.test([x.kind, x.name, x.status].join(' ')) && x.is_sandbox !== true); if (N.length && !real.length) return send(res, 400, { error: SANDBOX });
      const own = real.filter(x => /^\d{6,25}$/.test(x.phone_number_id) && /^\d{6,25}$/.test(x.business_account_id)), app = own.filter(x => x.is_coexistence === true), n = own.length === 1 ? own[0] : own.find(x => x.phone_number_id === t('phoneId')) || (app.length === 1 ? app[0] : null);
      if (!n) return send(res, 400, own.length ? { error: 'Kapso has more than one number. Pick the one to use.', numbers: own.map(x => ({ id: x.phone_number_id, number: x.display_phone_number || x.phone_number_id })) } : { error: 'No WhatsApp number is connected in Kapso yet. Scan the QR code there first.' });
      const secret = crypto.randomBytes(32).toString('hex');
      await W.hook(token, n.phone_number_id, host + '/api/wa-hook', secret);
      w = { via: 'kapso', phoneId: n.phone_number_id, wabaId: n.business_account_id, token: seal(token), appSecret: seal(secret), number: n.display_phone_number || '', name: n.verified_name || n.name || '', tpl: {}, heard: Date.now(), error: null, at: Date.now() };
      await putRow(4, w); await W.templates(w, true);
    } else if (b.a === 'check' && live) { await W.templates(w, true); await patchRow(4, { error: null }); }
    else if (b.a === 'send' && live) {
      await require('./_write').pending(t('id')); const d = await W.flush(t('id')); if (!d || !d.sent.length) return send(res, 409, { error: 'This message can’t go out right now' });
      send(res, d.sent[0].ok ? 200 : 502, d.sent[0].ok ? { ok: true } : { error: d.sent[0].err }); return later(d);
    } else if (b.a === 'reply' && live) {
      const text = t('text').slice(0, 4000), T = (await load()).state.replies.filter(x => !x.out), r = b.key ? T.filter(x => (x.clientId || x.from) === b.key).pop() : T.find(x => x.id === b.id);
      if (!text || !r) return send(res, 400, { error: 'Write a reply first' });
      if (Date.now() - Math.max(...T.filter(x => x.from === r.from).map(x => x.at)) > 24 * 36e5) return send(res, 409, { error: 'More than 24 hours since their last message. WhatsApp allows only approved messages now.' });
      await W.graph(open(w.token), w.phoneId + '/messages', { messaging_product: 'whatsapp', to: r.from, type: 'text', text: { body: text } });
      await mutate(S => S.srv.sentText(r.from, r.clientId, text));
      return send(res, 200, { ok: true });
    } else if (b.a === 'disconnect') { await putRow(4, { verify: w && w.verify }); await mutate(S => S.applyOp('setSetting', ['auto.mode', 'tap'])); }
    else return send(res, 400, { error: live ? 'Unknown action' : 'Connect official WhatsApp first' });
  } catch (e) { if (!e.meta) throw e; if (b.a === 'kapso' && /sandbox/i.test(e.message)) return send(res, 400, { error: SANDBOX }); return send(res, 400, { error: (b.a === 'kapso' ? 'Kapso said: ' : 'WhatsApp said: ') + (W.WHY[e.code] || e.message) }); }
  send(res, 200, status(await getRow(4)));
});
