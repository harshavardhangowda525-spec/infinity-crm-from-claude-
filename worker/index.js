/* Pulse on Cloudflare.
   - This Worker serves the pages (only to a signed-in owner, except the ones clients open) and passes /api to PulseServer.
   - PulseServer is one Durable Object that runs all the server code in api/. One place for every change, and more computing time than a plain Worker gets.
   - The data is in D1 (binding DB), see schema.sql. The timetable is in wrangler.jsonc. */
import './india.js';
import { DurableObject } from 'cloudflare:workers';
import regular from '../api/_fonts/Inter_400Regular.ttf';
import bold from '../api/_fonts/Inter_700Bold.ttf';
import places from '../api/_places.json.gz';
import files from '../api/_files.js';
import db from '../api/_db.js';
import write from '../api/_write.js';
import small from '../api/[name].js';
import jarvis from '../api/jarvis/[name].js';
import op from '../api/op.js';
import state from '../api/state.js';
import google from '../api/google.js';
import lead from '../api/lead.js';
import quote from '../api/quote.js';
import hook from '../api/wa-hook.js';
import tick from '../api/tick.js';

files.give('_fonts/Inter_400Regular.ttf', regular); files.give('_fonts/Inter_700Bold.ttf', bold); files.give('_places.json.gz', places);
const API = { op, state, google, lead, quote };
const MAX = 6e6;

/* runs a (req, res) function and gives its answer as soon as it is ready; what it still does after that is kept going */
function answer(fn, req, keep) {
  return new Promise(done => {
    const headers = new Headers(), res = {
      statusCode: 200, setHeader: (k, v) => headers.set(k, String(v)),
      end: b => done(new Response([204, 302, 304].includes(res.statusCode) ? null : b == null ? '' : b, { status: res.statusCode, headers }))
    };
    keep(Promise.resolve().then(() => fn(req, res)).catch(e => { console.error(e); done(Response.json({ error: 'Server error' }, { status: 500 })); }));
  });
}
export class PulseServer extends DurableObject {
  constructor(ctx, env) { super(ctx, env); db.use(env.DB); write.use(env.AI); }
  async fetch(request) {
    const url = new URL(request.url), name = url.pathname.split('/')[2], m = request.method;
    if (name === 'wa-hook') return Object.hasOwn(hook, m) ? hook[m](request) : new Response('', { status: 405 });
    if (+request.headers.get('content-length') > MAX) return Response.json({ error: 'Too big' }, { status: 413 });
    const headers = Object.fromEntries(request.headers); headers.host = url.host; delete headers['x-forwarded-host'];
    const text = m === 'GET' || m === 'HEAD' ? '' : await request.text(); if (text.length > MAX) return Response.json({ error: 'Too big' }, { status: 413 });
    const body = !text ? undefined : /urlencoded/.test(headers['content-type'] || '') ? Object.fromEntries(new URLSearchParams(text)) : text;
    const fn = name === 'jarvis' ? jarvis : Object.hasOwn(API, name) ? API[name] : small;
    return answer(fn, { method: m, url: url.pathname + url.search, headers, body }, p => this.ctx.waitUntil(p));
  }
  tick() { return answer(tick, {}, p => this.ctx.waitUntil(p)).then(() => true); }
}

/* ---------- pages ---------- */
const PRIVATE = ['/', '/index', '/clients', '/analytics', '/jarvis', '/calendar', '/messages', '/projects', '/quote', '/automations', '/call', '/leads', '/booking'];   // not /book, /deal, /work: clients open those
const enc = new TextEncoder();
/* the same signed cookie that api/_lib.js makes */
async function signedIn(request, secret) {
  const m = /(?:^|;\s*)pulse_s=(\d+)\.([\w-]+)/.exec(request.headers.get('cookie') || '');
  if (!secret || !m || +m[1] <= Date.now()) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  let sig; try { sig = Uint8Array.from(atob(m[2].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); } catch (e) { return false; }
  return crypto.subtle.verify('HMAC', key, sig, enc.encode('pulse.' + m[1]));
}
const server = env => env.PULSE.get(env.PULSE.idFromName('pulse'), { locationHint: 'apac' });
export default {
  async fetch(request, env) {
    const url = new URL(request.url), page = url.pathname.toLowerCase().replace(/\.html$/, '').replace(/(.)\/+$/, '$1');
    if (url.pathname.startsWith('/api/')) return server(env).fetch(request);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('', { status: 405 });
    const mine = PRIVATE.includes(page);
    if (mine || page === '/login') {
      const ok = await signedIn(request, env.SESSION_SECRET), to = mine && !ok ? '/login' : !mine && ok ? '/' : null;
      if (to) return new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'no-store' } });
    }
    const r = await env.ASSETS.fetch(request), h = new Headers(r.headers);
    if (mine) h.set('Cache-Control', 'private, no-cache');
    if (page === '/sw.js') h.set('Cache-Control', 'no-cache');
    if (page === '/book' || page === '/deal') { h.set('Referrer-Policy', 'no-referrer'); h.set('X-Robots-Tag', 'noindex'); h.set('X-Frame-Options', 'SAMEORIGIN'); }
    return new Response(r.body, { status: r.status, headers: h });
  },
  /* every 15 minutes in the day, and once at night. Outside 9 am to 9 pm India time only the night run does anything. */
  async scheduled(event, env) {
    const h = new Date(event.scheduledTime).getHours();
    if (h === 2 || (h >= 9 && h < 21)) await server(env).tick();
  }
};
