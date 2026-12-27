/* Pictures clients send with their project details. Kept in table crm_file; only the signed-in owner can open them. */
const { sql, send, handler } = require('./_lib');
const MAX = 2.5e6;
const ready = () => sql()`create table if not exists crm_file (id text primary key, project text not null, name text not null, type text not null, data text not null, at timestamptz not null default now())`;
/* the type comes from the picture itself, not from what the sender says */
const kind = b => b.length > 12 && (b[0] === 0xff && b[1] === 0xd8 ? 'image/jpeg' : b.readUInt32BE(0) === 0x89504e47 ? 'image/png' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null);
async function save(id, project, name, base64) {
  if (typeof base64 !== 'string' || base64.length > MAX * 1.4) return null;
  const b = Buffer.from(base64, 'base64'), type = kind(b); if (!type || b.length > MAX) return null;
  await ready(); await sql()`insert into crm_file (id, project, name, type, data) values (${id}, ${project}, ${name}, ${type}, ${b.toString('base64')})`;
  return type;
}
const drop = id => sql()`delete from crm_file where id = ${id}`;
const api = handler({ method: 'GET', auth: 'user' }, async (req, res) => {
  await ready(); const id = new URL(req.url, 'http://x').searchParams.get('id') || '', r = await sql()`select name, type, data from crm_file where id = ${id}`;
  if (!r.length) return send(res, 404, { error: 'Not found' });
  const b = Buffer.from(r[0].data, 'base64');
  res.statusCode = 200; res.setHeader('Content-Type', r[0].type); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, max-age=86400'); res.setHeader('Content-Length', b.length);
  res.setHeader('Content-Disposition', `inline; filename="${r[0].name.replace(/[^\w.-]+/g, '-').slice(0, 60)}.${r[0].type.slice(6)}"`); res.end(b);
});
module.exports = { save, drop, api };
