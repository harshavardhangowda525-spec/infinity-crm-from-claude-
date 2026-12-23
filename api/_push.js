/* Alerts on the owner's phone or computer (Web Push). Row 5 holds { vapid: { pub, key (encrypted) }, subs } next to the daily job marks. */
const lib = () => import('web-push').then(m => m.default || m);   // ES module only: Vercel can't require() it
const { getRow, patchRow } = require('./_lib');
const { seal, open } = require('./_google');
const { Store } = require('./_lib');

async function keys() {
  const r = (await getRow(5)) || {};
  if (r.vapid) return r;
  const k = (await lib()).generateVAPIDKeys(), vapid = { pub: k.publicKey, key: seal(k.privateKey) };
  await patchRow(5, { vapid }); return Object.assign(r, { vapid });
}
/* n: { title, body, url, tag }. Devices that are gone are forgotten. Returns how many got it. */
async function notify(n) {
  const r = await getRow(5); if (!r || !r.vapid || !(r.subs || []).length) return 0;
  const webpush = await lib(), o = { vapidDetails: { subject: Store.SITE, publicKey: r.vapid.pub, privateKey: open(r.vapid.key) }, TTL: 6 * 3600, timeout: 10e3 };
  const gone = []; let ok = 0;
  await Promise.all(r.subs.map(s => webpush.sendNotification(s, JSON.stringify(n), o).then(() => { ok++; }, e => { if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint); else console.error('push:', e.statusCode || e.message); })));
  if (gone.length) { const now = (await getRow(5)).subs || []; await patchRow(5, { subs: now.filter(s => !gone.includes(s.endpoint)) }); }
  return ok;
}
module.exports = { keys, notify };
