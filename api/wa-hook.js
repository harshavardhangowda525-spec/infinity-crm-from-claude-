/* Meta calls this when a client replies or a message fails. Every call must carry Meta's signature.
   Uses the web handler form, because the signature covers the exact bytes that were sent. */
const crypto = require('crypto');
const { mutate, getRow, patchRow, same } = require('./_lib');
const { open } = require('./_google');
const { notify } = require('./_push');
const { WHY } = require('./_wa');
const reply = (status, text) => new Response(text || '', { status });
async function GET(req) {
  const q = new URL(req.url, 'http://x').searchParams, w = await getRow(4);
  if (q.get('hub.mode') !== 'subscribe' || !w || !w.verify || !same(q.get('hub.verify_token'), w.verify)) return reply(403, 'No');
  await patchRow(4, { heard: Date.now() }); return new Response(String(q.get('hub.challenge') || '').replace(/[^\w-]/g, ''), { headers: { 'Content-Type': 'text/plain' } });
}
async function POST(req) {
  const w = await getRow(4), kap = w && w.via === 'kapso', sig = req.headers.get(kap ? 'x-webhook-signature' : 'x-hub-signature-256') || '';
  if (!w || !w.appSecret || !sig) return reply(401);
  const raw = Buffer.from(await req.arrayBuffer());
  if (!same(sig, (kap ? '' : 'sha256=') + crypto.createHmac('sha256', open(w.appSecret)).update(raw).digest('hex'))) return reply(401);
  let j; try { j = JSON.parse(raw.toString('utf8')); } catch (e) { return reply(400); }
  const V = (j.entry || []).flatMap(e => e.changes || []).filter(c => c.field === 'messages').map(c => c.value || {}).filter(v => (v.metadata || {}).phone_number_id === w.phoneId);
  const TYPE = { image: 'photo', video: 'video', audio: 'voice message', document: 'file', sticker: 'sticker', location: 'location', contacts: 'contact' };
  const inc = V.flatMap(v => (v.messages || []).filter(m => m.type !== 'reaction' && m.type !== 'system').map(m => ({ id: m.id, from: m.from, at: m.timestamp * 1e3, name: (((v.contacts || [])[0] || {}).profile || {}).name, text: (m.text || {}).body || (m.button || {}).text || `Sent a ${TYPE[m.type] || 'message'}. Pulse can’t open it.` })));
  const bad = V.flatMap(v => (v.statuses || []).filter(s => s.status === 'failed'));
  if (inc.length || bad.length) {
    const d = await mutate(S => { bad.forEach(s => { const e = (s.errors || [])[0] || {}; S.srv.bounced(s.id, WHY[e.code] || e.title || 'Not delivered'); }); return inc.map(m => S.srv.incoming(m)).filter(Boolean); }, true);
    for (const r of d.result) await notify({ title: r.name + ' replied', body: r.text.slice(0, 160), url: '/messages', tag: 'reply' });
  }
  return reply(200, 'ok');
}
module.exports = { GET, POST };
