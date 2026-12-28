/* The database: Cloudflare D1 (SQLite). sql()`select … ${value}` runs one statement and gives its rows.
   One row can hold 2 MB, so a very large CRM document is kept compressed. */
const zlib = require('zlib');
const BIG = 1.4e6;
const pack = o => { const s = typeof o === 'string' ? o : JSON.stringify(o); return Buffer.byteLength(s) < BIG ? s : 'gz:' + zlib.gzipSync(s).toString('base64'); };
const unpack = s => JSON.parse(s.startsWith('gz:') ? zlib.gunzipSync(Buffer.from(s.slice(3), 'base64')).toString('utf8') : s);
let db = null;
const use = d => { db = d; };
async function run(text, values) {
  if (!db) throw new Error('No database');
  const r = await db.prepare(text).bind(...values).all();
  return r.results.map(x => (typeof x.state === 'string' ? Object.assign({}, x, { state: unpack(x.state) }) : x));
}
const tag = (q, ...v) => run(q.join('?'), v);
const sql = () => tag;
/* puts new values over the old ones in one stored row, key by key; everything else in it stays. guard: only while this key still has this value */
function merge(id, p, guard) {
  const k = Object.keys(p).filter(x => p[x] !== undefined); if (k.some(x => !/^\w+$/.test(x))) throw new Error('Bad key');
  return run(`update crm_doc set state = json_set(state${k.map(x => `, '$.${x}', json(?)`).join('')}), version = version + 1, updated_at = ${NOW} where id = ?${guard ? ` and json_extract(state, '$.${guard[0]}') = ?` : ''} returning state`,
    k.map(x => JSON.stringify(p[x])).concat(id, guard ? [guard[1]] : []));
}
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
module.exports = { use, sql, merge, pack };
