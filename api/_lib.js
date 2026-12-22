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
async function mutate(fn) {
  for (let i = 0; i < 6; i++) {
    const d = await load();
    Store._set(d.state);
    const result = fn(Store);           // synchronous: nothing else touches Store in between
    const state = JSON.stringify(Store.state);
    const r = await sql()`update crm_doc set state = ${state}::jsonb, version = version + 1, updated_at = now()
                          where id = 1 and version = ${d.version} returning version`;
    if (r.length) return { version: r[0].version, state: JSON.parse(state), result };
    await new Promise(ok => setTimeout(ok, 40 + Math.random() * 120));
  }
  throw Object.assign(new Error('Busy, please retry'), { status: 409 });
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
function isJarvis(req) {
  const k = (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || req.headers['x-api-key'] || '';
  return !!process.env.JARVIS_API_KEY && !!k && same(k, process.env.JARVIS_API_KEY);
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
      if (o.auth === 'jarvis' && !isJarvis(req)) return send(res, 401, { error: 'Bad or missing API key' });
      await fn(req, res);
    } catch (e) {
      console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
    }
  };
}
module.exports = { Store, load, mutate, send, body, handler, sessionCookie, same, isUser };
