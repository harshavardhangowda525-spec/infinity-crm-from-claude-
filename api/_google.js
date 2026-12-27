/* Google Calendar: puts open follow-ups and meetings on the owner's calendar. One way, Pulse → Google.
   Row 3 of crm_doc holds { clientId, secret, refresh (both encrypted), events: { followupId: [hash, due] }, lock, dirty, lastSync, error }. */
const crypto = require('crypto');
const { load, sql, Store } = require('./_lib');
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TOKEN = 'https://oauth2.googleapis.com/token';
const SITE = 'https://pulse-crm-alpha.vercel.app';
const LOCK = 90e3, BUDGET = 40e3;

const key = () => { if (!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET is missing'); return crypto.createHash('sha256').update('pulse.google.' + process.env.SESSION_SECRET).digest(); };
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv), d = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64');
}
function open(s) {
  const b = Buffer.from(s, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
/* what was entered in Pulse wins; otherwise GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from Vercel */
async function row() {
  const r = await sql()`select state from crm_doc where id = 3`, e = process.env;
  if (r.length && r[0].state.clientId) return r[0].state;
  return e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET ? { clientId: e.GOOGLE_CLIENT_ID.trim(), secret: seal(e.GOOGLE_CLIENT_SECRET.trim()), events: {} } : null;
}
async function put(state) {
  await sql()`insert into crm_doc (id, version, state) values (3, 1, ${JSON.stringify(state)}::jsonb)
              on conflict (id) do update set state = excluded.state, version = crm_doc.version + 1, updated_at = now()`;
}
async function patch(p) { await sql()`update crm_doc set state = state || ${JSON.stringify(p)}::jsonb, updated_at = now() where id = 3`; }

async function tokenCall(params) {
  const r = await fetch(TOKEN, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params), signal: AbortSignal.timeout(15e3) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'token ' + r.status), { code: j.error });
  return j;
}

/* ---------- what should be on the calendar ---------- */
function wanted(state, now) {
  const today = new Date(now).setHours(0, 0, 0, 0), clients = new Map(state.clients.map(c => [c.id, c])), out = new Map();
  state.followups.forEach(f => {
    const c = clients.get(f.clientId);
    if (f.done || !c || Store.off(f, c) || !(f.due >= today)) return;
    const meet = f.channel === 'Meeting', jarvis = f.owner === 'jarvis';
    const ev = {
      summary: meet ? `Meeting: ${c.name}` : jarvis ? `Jarvis: ${f.channel} ${c.name}` : `${f.channel === 'Call' ? 'Call' : f.channel + ':'} ${c.name}`,
      description: [f.note, c.contact && 'Contact: ' + c.contact, c.phone && 'Phone: ' + c.phone, c.service && 'Service: ' + c.service, `${SITE}/clients?id=${encodeURIComponent(c.id)}`].filter(Boolean).join('\n'),
      start: { dateTime: new Date(f.due).toISOString(), timeZone: 'Asia/Kolkata' },
      end: { dateTime: new Date(f.due + (meet ? f.mins || 60 : 15) * 6e4).toISOString(), timeZone: 'Asia/Kolkata' },
      transparency: meet ? 'opaque' : 'transparent', status: 'confirmed',
      reminders: { useDefault: false, overrides: jarvis ? [] : (meet ? [60, 10] : [10]).map(minutes => ({ method: 'popup', minutes })) }
    };
    out.set(f.id, { ev, due: f.due, h: crypto.createHash('sha1').update(JSON.stringify(ev)).digest('base64').slice(0, 12) });
  });
  return out;
}
/* The event id comes from the follow-up id, so a repeated sync can never make a second copy. */
const eventId = fid => 'pulse' + crypto.createHash('sha256').update(fid).digest('hex').slice(0, 40);

/* [kind, followupId, item] for everything that differs from what was sent before */
function changes(state, events, now) {
  const want = wanted(state, now), byId = new Map(state.followups.map(f => [f.id, f])), out = [];
  want.forEach((w, id) => { const had = events[id]; if (!had) out.push(['add', id, w]); else if (had[0] !== w.h) out.push(['set', id, w]); });
  Object.keys(events).forEach(id => {
    if (want.has(id)) return;
    const f = byId.get(id);
    if (f && !f.done && f.due === events[id][1]) return;                      // overdue: stays where it was
    out.push([f && f.done && events[id][1] <= now ? 'forget' : 'del', id]);   // finished ones stay as history
  });
  const rank = { del: 0, set: 1, add: 2 };
  return out.sort((a, b) => (rank[a[0]] || 0) - (rank[b[0]] || 0) || (a[2] ? a[2].due : 0) - (b[2] ? b[2].due : 0));
}

async function google(access, method, id, ev, tries = 0) {
  const r = await fetch(API + (method === 'POST' ? '' : '/' + id), { method, headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' }, body: ev ? JSON.stringify(method === 'POST' ? Object.assign({ id }, ev) : ev) : undefined, signal: AbortSignal.timeout(15e3) });
  if (r.ok) { await r.arrayBuffer(); return r.status; }
  const text = await r.text();
  if ((r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimit|quota/i.test(text))) && tries < 3) { await new Promise(ok => setTimeout(ok, 500 * 2 ** tries + Math.random() * 300)); return google(access, method, id, ev, tries + 1); }
  if ([404, 409, 410].includes(r.status)) return r.status;
  throw Object.assign(new Error(`Google ${r.status}: ${text.slice(0, 200)}`), { code: /accessNotConfigured|has not been used/.test(text) ? 'api_off' : r.status === 401 ? 'invalid_grant' : 'google_' + r.status });
}
async function push(access, kind, id, w) {
  const eid = eventId(id);
  if (kind === 'forget') return;
  if (kind === 'del') return google(access, 'DELETE', eid);
  let s = await google(access, kind === 'add' ? 'POST' : 'PUT', eid, w.ev);
  if (s === 409) s = await google(access, 'PUT', eid, w.ev);
  else if (s === 404 || s === 410) s = await google(access, 'POST', eid, w.ev);
  if (s >= 400) throw Object.assign(new Error('Google ' + s), { code: 'google_' + s });
}

/* Runs one sync at a time. A change that arrives during a sync marks it dirty, and the running one goes again. */
async function sync(doc) {
  const began = Date.now();
  while (Date.now() - began < BUDGET) {
    const now = Date.now();
    const got = await sql()`update crm_doc set state = state || jsonb_build_object('lock', ${now + LOCK}::bigint, 'dirty', false)
      where id = 3 and state->>'refresh' is not null and coalesce((state->>'lock')::bigint, 0) < ${now}::bigint returning state`;
    if (!got.length) {
      /* someone else is syncing: leave a mark for them. If they finished just before the mark, do it here. */
      const m = await sql()`update crm_doc set state = state || '{"dirty":true}'::jsonb where id = 3 and state->>'refresh' is not null returning coalesce((state->>'lock')::bigint, 0) as lock`;
      if (m.length && Number(m[0].lock) < Date.now()) { doc = null; continue; }
      return;
    }
    const g = got[0].state, events = g.events || {}, p = { lock: 0, error: null };
    let left = 0;
    try {
      /* use the copy just saved only if nothing newer was saved since */
      const v = doc && (await sql()`select version from crm_doc where id = 1`)[0];
      const todo = changes(v && v.version === doc.version ? doc.state : (await load()).state, events, now);
      if (todo.length) {
        const access = (await tokenCall({ client_id: g.clientId, client_secret: open(g.secret), refresh_token: open(g.refresh), grant_type: 'refresh_token' })).access_token;
        let i = 0, fail = null;
        await Promise.all([0, 1, 2, 3].map(async () => {
          while (i < todo.length && !fail && Date.now() - began < BUDGET) {
            const [kind, id, w] = todo[i++];
            try { await push(access, kind, id, w); if (w) events[id] = [w.h, w.due]; else delete events[id]; } catch (e) { fail = fail || e; }
          }
        }));
        left = todo.length - i;
        if (fail) throw fail;
      }
      p.lastSync = Date.now();
    } catch (e) {
      console.error('calendar sync:', e.message);
      p.error = ['invalid_grant', 'invalid_client', 'unauthorized_client', 'api_off'].includes(e.code) ? e.code : 'failed';
    }
    p.events = events; p.left = left;
    const end = await sql()`update crm_doc set state = state || ${JSON.stringify(p)}::jsonb, updated_at = now() where id = 3 and state->>'refresh' = ${g.refresh} returning state->>'dirty' as dirty`;
    if (!end.length || p.error || left || end[0].dirty !== 'true') return;
    doc = null;   // changed meanwhile: read it fresh
  }
}
/* after the response is sent, so saving in Pulse stays quick */
function later(doc) {
  const p = sync(doc).catch(e => console.error('calendar sync:', e.message));
  try { require('@vercel/functions').waitUntil(p); } catch (e) { /* not on Vercel */ }
  return p;
}
/* times taken in the owner's calendar, as [from, to]. null: no calendar connected. Throws when Google can't be asked.
   Pulse's own events are left out: Pulse already knows about those. */
let seen = null;
async function busy(from, to, fresh) {
  if (!fresh && seen && Date.now() - seen.t < 60e3 && Date.now() >= seen.t) return seen.b;
  const g = await row(); if (!g || !g.refresh) return null;
  const access = (await tokenCall({ client_id: g.clientId, client_secret: open(g.secret), refresh_token: open(g.refresh), grant_type: 'refresh_token' })).access_token, b = [];
  let page = '';
  for (let i = 0; i < 6; i++) {
    const r = await fetch(API + '?' + new URLSearchParams(Object.assign({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: 'true', maxResults: '250', fields: 'nextPageToken,items(id,status,transparency,start,end,attendees(self,responseStatus))' }, page && { pageToken: page })), { headers: { Authorization: 'Bearer ' + access }, signal: AbortSignal.timeout(10e3) });
    if (!r.ok) throw new Error('Google ' + r.status);
    const j = await r.json();
    (j.items || []).forEach(e => {
      if (e.status === 'cancelled' || e.transparency === 'transparent' || /^pulse[0-9a-f]{40}$/.test(e.id || '') || (e.attendees || []).some(a => a.self && a.responseStatus === 'declined')) return;
      const t = x => x && (x.dateTime ? Date.parse(x.dateTime) : x.date ? Date.parse(x.date + 'T00:00:00+05:30') : 0), a = t(e.start), z = t(e.end); if (a && z > a) b.push([a, z]);
    });
    page = j.nextPageToken; if (!page) break;
  }
  seen = { t: Date.now(), b }; return b;
}
module.exports = { busy, SCOPE, seal, open, row, put, patch, tokenCall, changes, sync, later };
