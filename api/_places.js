/* Businesses in Bengaluru to call. The list comes from Overture Maps (open data, CDLA Permissive 2.0 and similar licences),
   made ready in _places.json.gz: { date, types: [[key, name]], areas: [name], rows: [[name, mobile, type, area, has website, lat, lng, confidence]] } */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
let P = null;
const data = () => P || (P = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '_places.json.gz')))));
/* best first: no website, then close to other leads of the same kind, then how sure the source is that it exists */
function find(S, area, type, n) {
  const D = data(), a = D.areas.indexOf(area), t = D.types.findIndex(x => x[0] === type); if (a < 0 || t < 0) return { total: 0, list: [] };
  const dups = S.dupFinder(), R = D.rows.filter(r => r[3] === a && r[2] === t), L = R.filter(r => !dups.find(r[0], r[1])), open = L.filter(r => !r[4]);
  const near = r => open.filter(o => o !== r && Math.hypot((o[5] - r[5]) * 110.6, (o[6] - r[6]) * 108.4) < 0.7).length;
  L.forEach(r => { r.s = (r[4] ? 0 : 100) + Math.min(20, near(r)) * 1.5 + r[7] / 5; }); L.sort((x, y) => y.s - x.s);
  return { total: L.length, had: R.length - L.length, list: L.slice(0, n).map(r => ({ name: r[0], phone: '+91 ' + r[1].slice(0, 5) + ' ' + r[1].slice(5), area, type, cat: D.types[t][1], web: r[4] })) };
}
/* fills the call list from the saved areas, taking turns. Runs inside a change to the CRM. */
function refill(S, n, day) {
  const Q = S.state.settings.leads.saved.map(x => find(S, x[0], x[1], n).list.filter(r => !r.web)), pick = [];
  for (let i = 0; pick.length < n && Q.some(q => q[i]); i++) Q.forEach(q => { if (q[i] && pick.length < n) pick.push(q[i]); });
  const got = pick.length ? S.applyOp('addLeads', [pick]).n : 0;
  if (got) S.srv.did(`Added ${got} new leads`, 'From your saved areas: ' + S.state.settings.leads.saved.map(x => x[0]).filter((x, i, l) => l.indexOf(x) === i).join(', '));
  else { S.srv.did('No new leads left in your saved areas', 'Add another area on Find leads'); S.state.dry = day; }
  return got;
}
module.exports = { data, find, refill };
