/* Official WhatsApp (Meta Cloud API). Row 4 holds { phoneId, wabaId, token and appSecret (encrypted), verify, number, name, tpl: { name: status }, error }. */
const { mutate, getRow, patchRow, Store } = require('./_lib');
const { open } = require('./_google');
const GRAPH = 'https://graph.facebook.com/v26.0/';
const LANG = 'en';
const OLD = 'https://pulse-crm-alpha.vercel.app/api/wa-hook';   // where Pulse lived before Cloudflare; its receiver is moved here
/* Kapso (keeps the number in the WhatsApp Business app) offers the same calls as Meta. Its key is stored as 'kapso:<key>'. */
const KAPSO = 'https://api.kapso.ai/', viaKapso = t => t.startsWith('kapso:');
async function kapso(token, path, payload, method) {
  const r = await fetch(KAPSO + path, { method: method || (payload ? 'POST' : 'GET'), headers: Object.assign({ 'X-API-Key': token.slice(6) }, payload ? { 'Content-Type': 'application/json' } : {}), body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(15e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = j.error && typeof j.error === 'object' ? j.error : { message: j.error || j.message }; throw Object.assign(new Error(String(r.status === 401 ? 'Kapso did not accept this key' : e.error_user_msg || (e.error_data && e.error_data.details) || e.message || 'Kapso error ' + r.status).slice(0, 300)), { code: r.status === 401 ? 190 : e.code, meta: r.status < 500 || !!e.code }); }
  return j;
}
/* asks Kapso to pass replies on to Pulse. One receiver per number, so another app's is never replaced. */
async function hook(token, phoneId, url, secret) {
  const base = `platform/v1/whatsapp/phone_numbers/${phoneId}/webhooks`, mine = ((await kapso(token, base)).data || []).filter(x => x.kind === 'meta');
  const own = mine.find(x => x.url === url) || mine.find(x => x.url === OLD), other = mine.find(x => x !== own && x.url !== OLD);
  if (other) throw Object.assign(new Error('Another app already receives this number’s replies in Kapso. Remove that Meta webhook there first.'), { meta: true });
  await kapso(token, base + (own ? '/' + encodeURIComponent(own.id) : ''), { whatsapp_webhook: { kind: 'meta', url, secret_key: secret, active: true } }, own ? 'PATCH' : 'POST');
}

async function graph(token, path, payload) {
  if (viaKapso(token)) return kapso(token, 'meta/whatsapp/v24.0/' + path, payload);
  const r = await fetch(GRAPH + path, { method: payload ? 'POST' : 'GET', headers: Object.assign({ Authorization: 'Bearer ' + token }, payload ? { 'Content-Type': 'application/json' } : {}), body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(15e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = j.error || {}; throw Object.assign(new Error((e.error_user_msg || (e.error_data && e.error_data.details) || e.message || 'WhatsApp error ' + r.status).slice(0, 300)), { code: e.code, meta: true }); }
  return j;
}
/* asks Meta to approve the wording, once per message type, and reads where each one stands */
async function templates(w, create) {
  const token = open(w.token), read = async () => { const m = {}; ((await graph(token, w.wabaId + '/message_templates?fields=name,status,language&limit=200')).data || []).forEach(t => { if (t.language === LANG) m[t.name] = t.status; }); return m; };
  let have = await read(), error = null;
  if (create) {
    for (const t of Object.values(Store.TEMPLATES)) if (!have[t.tpl]) {
      try { await graph(token, w.wabaId + '/message_templates', { name: t.tpl, language: LANG, category: t.cat, components: [{ type: 'BODY', text: t.x, example: { body_text: [t.eg] } }] }); }
      catch (e) { console.error('template', t.tpl, e.message); error = e.message; }
    }
    have = await read();
  }
  const tpl = {}; Object.values(Store.TEMPLATES).forEach(t => { tpl[t.tpl] = have[t.tpl] || 'MISSING'; });
  await patchRow(4, { tpl, tplError: error }); return tpl;
}
const approved = w => w && w.token && w.tpl ? Object.keys(Store.TEMPLATES).filter(k => w.tpl[Store.TEMPLATES[k].tpl] === 'APPROVED') : [];
const WHY = { 131026: 'This number is not on WhatsApp', 131047: 'More than 24 hours since their last message', 131049: 'WhatsApp held this one back to protect the client from too many messages', 131050: 'This client blocked promotional messages', 132001: 'Meta has not approved this wording yet', 131042: 'Add a payment method in Meta', 131056: 'Too many messages to this number', 133005: 'This number already has a WhatsApp PIN. Type it in the PIN box and connect again', 133006: 'Verify this number with the SMS code in Meta first', 133016: 'Too many tries. Wait 3 days, then connect again' };

/* not sent for sure, and worth another try by itself later: too fast, WhatsApp busy, held back, no payment method, access ended */
const H = 36e5, AGAIN = { 4: H / 4, 80007: H / 4, 130429: H / 4, 131000: H / 2, 131016: H / 2, 131056: H / 4, 131049: 24 * H, 131042: 6 * H, 190: H / 4, 132001: 6 * H };
/* Sends what is due, with nobody pressing anything. Each message is claimed in the database first, so it can never go out twice. id: just that one.
   Within 24 hours of the client's last message it goes as normal text, otherwise with the wording Meta approved. */
async function flush(id) {
  const w = await getRow(4); if (!w || !w.token || (w.error === 'token' && !id)) return null;
  const kinds = approved(w), c = await mutate(S => { if (S.state.settings.auto.mode !== 'auto') return []; if (!id) S.srv.takeOver(); return S.srv.claim(id, kinds); }, true);
  if (!c.result.length) return c.same ? null : Object.assign(c, { sent: [] });
  const token = open(w.token), out = [];
  const post = (m, x) => graph(token, w.phoneId + '/messages', Object.assign({ messaging_product: 'whatsapp', to: m.to }, x));
  const words = m => post(m, { type: 'template', template: { name: Store.TEMPLATES[m.kind].tpl, language: { code: LANG }, components: [{ type: 'body', parameters: m.vars.map(text => ({ type: 'text', text: String(text).slice(0, 900) })) }] } });
  for (const m of c.result) {
    try {
      const j = m.text ? await post(m, { type: 'text', text: { body: m.text } }).catch(e => { if (e.code !== 131047 || !m.ok) throw e; return words(m); }) : await words(m);
      out.push({ id: m.id, ok: true, wa: j.messages[0].id });
    } catch (e) {
      console.error('whatsapp send:', e.code || '', e.message);
      out.push({ id: m.id, ok: false, err: e.meta ? WHY[e.code] || e.message : 'Pulse could not confirm this one. Check before you send it again.', again: id ? 0 : e.meta && AGAIN[e.code] });
      if (e.code === 190) { await patchRow(4, { error: 'token' }); c.result.slice(out.length).forEach(x => out.push({ id: x.id, ok: false, err: 'WhatsApp access has ended. Connect again.', again: H / 4 })); break; }
    }
  }
  const d = await mutate(S => S.srv.settle(out));
  return Object.assign(d, { sent: out });
}
module.exports = { graph, kapso, hook, templates, approved, flush, WHY };
