/* A compressed copy of the whole CRM each night, in table crm_backup. The last 30 are kept. */
const zlib = require('zlib');
const { sql, load } = require('./_lib');
const KEEP = 30;
const ready = () => sql()`create table if not exists crm_backup (id text primary key, at timestamptz not null default now(), clients int not null, data text not null)`;
async function save(id) {
  await ready(); const s = (await load()).state, data = zlib.gzipSync(JSON.stringify(s)).toString('base64');
  await sql()`insert into crm_backup (id, clients, data) values (${id}, ${s.clients.length}, ${data}) on conflict (id) do update set at = now(), clients = excluded.clients, data = excluded.data`;
  await sql()`delete from crm_backup where id not in (select id from crm_backup order by at desc limit ${KEEP})`;
  return s.clients.length;
}
const list = async () => { await ready(); return (await sql()`select id, at, clients from crm_backup order by at desc`).map(r => ({ id: r.id, at: new Date(r.at).getTime(), clients: r.clients })); };
const read = async id => { await ready(); const r = await sql()`select data from crm_backup where id = ${id}`; return r.length ? zlib.gunzipSync(Buffer.from(r[0].data, 'base64')).toString('utf8') : null; };
module.exports = { save, list, read };
