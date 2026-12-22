/* Shared server helpers: Neon storage, sessions, Jarvis key. */
process.env.TZ = 'Asia/Kolkata';   // quiet hours and dates follow India time, not the server's UTC
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');
const Store = require('../assets/store.js');

let _sql;
const sql = () => (_sql = _sql || neon(process.env.DATABASE_URL));

/* The whole CRM is one JSON document with a version number; every write is an operation
   run by the same code the browser uses, and saved only if nobody wrote in between. */
async function load() {
  const r = await sql()`select version, state from crm_doc where id = 1`;
  if (r.length) return { version: r[0].version, state: r[0].state };
  await sql()`insert into crm_doc (id, version, state) values (1, 0, ${JSON.stringify(Store.blank())}::jsonb) on conflict (id) do nothing`;
  return load();
}
/* quiet: nothing is written when nothing changed */
async function mutate(fn, quiet) {
  for (let i = 0; i < 6; i++) {
    const d = await load();
    const before = quiet && JSON.stringify(d.state);
    Store._set(d.state);
    const result = fn(Store);           // synchronous: nothing else touches Store in between
    const state = JSON.stringify(Store.state);
    if (quiet && state === before) return { version: d.version, state: d.state, result, same: true };
    const r = await sql()`update crm_doc set state = ${state}::jsonb, version = version + 1, updated_at = now()
                          where id = 1 and version = ${d.version} returning version`;
    if (r.length) return { version: r[0].version, state: JSON.parse(state), result };
    await new Promise(ok => setTimeout(ok, 40 + Math.random() * 120));
  }
  throw Object.assign(new Error('Busy, please retry'), { status: 409 });
}

/* the other rows of crm_doc: 2 Jarvis key, 3 Google, 4 WhatsApp, 5 phone alerts and daily jobs */
const getRow = async id => { const r = await sql()`select state from crm_doc where id = ${id}`; return r.length ? r[0].state : null; };
const patchRow = (id, p) => sql()`insert into crm_doc (id, version, state) values (${id}, 1, ${JSON.stringify(p)}::jsonb)
  on conflict (id) do update set state = crm_doc.state || excluded.state, version = crm_doc.version + 1, updated_at = now()`;
const putRow = (id, s) => sql()`insert into crm_doc (id, version, state) values (${id}, 1, ${JSON.stringify(s)}::jsonb)
  on conflict (id) do update set state = excluded.state, version = crm_doc.version + 1, updated_at = now()`;
/* true for the first caller only, so a daily job never runs twice */
async function once(job, mark) {
  await sql()`insert into crm_doc (id, version, state) values (5, 1, '{}'::jsonb) on conflict (id) do nothing`;
  const r = await sql()`update crm_doc set state = state || jsonb_build_object(${job}::text, ${mark}::text) where id = 5 and coalesce(state->>${job}::text, '') <> ${mark}::text returning id`;
  return r.length > 0;
}

const hash = s => crypto.createHash('sha256').update(String(s || '')).digest();
const same = (a, b) => crypto.timingSafeEqual(hash(a), hash(b));
const sign = exp => crypto.createHmac('sha256', process.env.SESSION_SECRET || '').update('pulse.' + exp).digest('base64url');
const DAYS = 30;
function sessionCookie() {
  const exp = Date.now() + DAYS * 864e5;
  return `pulse_s=${exp}.${sign(exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}`;
}
function isUser(req) {
  if (!process.env.SESSION_SECRET) return false;
  const m = /(?:^|;\s*)pulse_s=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  return !!m && +m[1] > Date.now() && same(m[2], sign(m[1]));
}
/* Jarvis's key. Made on the Jarvis page and kept only as a hash, in row 2 of crm_doc.
   Once one exists it replaces the JARVIS_API_KEY environment variable. */
async function jarvisKey() {
  const r = await sql()`select state from crm_doc where id = 2`;
  return r.length ? r[0].state : null;
}
async function newJarvisKey() {
  const key = 'pulse_' + crypto.randomBytes(32).toString('base64url');
  const state = { hash: hash(key).toString('hex'), createdAt: Date.now() };
  await sql()`insert into crm_doc (id, version, state) values (2, 1, ${JSON.stringify(state)}::jsonb)
              on conflict (id) do update set state = excluded.state, version = crm_doc.version + 1, updated_at = now()`;
  return { key, createdAt: state.createdAt };
}
async function isJarvis(req) {
  const k = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-api-key'] || '';
  if (!k) return false;
  const saved = await jarvisKey();
  if (saved) return crypto.timingSafeEqual(hash(k), Buffer.from(saved.hash, 'hex'));
  return !!process.env.JARVIS_API_KEY && same(k, process.env.JARVIS_API_KEY);
}
function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (e) { return null; } }
  return null;
}
/* wraps a handler: method check, auth, errors */
function handler(o, fn) {
  return async (req, res) => {
    try {
      if (o.method && req.method !== o.method) return send(res, 405, { error: 'Use ' + o.method });
      if (o.auth === 'user' && !isUser(req)) return send(res, 401, { error: 'Sign in first' });
      if (o.auth === 'jarvis' && !(await isJarvis(req))) return send(res, 401, { error: 'Bad or missing API key' });
      await fn(req, res);
    } catch (e) {
      console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
    }
  };
}
module.exports = { getRow, patchRow, putRow, once, sql, Store, load, mutate, send, body, handler, sessionCookie, same, isUser, jarvisKey, newJarvisKey };
