/* Google Calendar connection, for the signed-in owner.
   GET ?a=start → Google's consent page. GET ?code&state → Google sends the owner back here. GET → status.
   POST { a: 'save', clientId, clientSecret } | { a: 'sync' } | { a: 'disconnect' } */
const crypto = require('crypto');
const { send, body, handler, same, isUser } = require('./_lib');
const G = require('./_google');
const back = req => `https://${req.headers['x-forwarded-host'] || req.headers.host}/api/google`;
const go = (res, to, cookie) => { res.statusCode = 302; if (cookie) res.setHeader('Set-Cookie', cookie); res.setHeader('Cache-Control', 'no-store'); res.setHeader('Location', to); res.end(); };
const CLEAR = 'pulse_g=; Path=/api/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0';

module.exports = handler({}, async (req, res) => {
  const q = new URL(req.url, 'http://x').searchParams, page = !!(q.get('a') || q.get('state'));
  if (!isUser(req)) return page ? go(res, '/login') : send(res, 401, { error: 'Sign in first' });
  const g = await G.row();
  if (req.method === 'GET' && q.get('a') === 'start') {
    if (!g) return go(res, '/calendar?google=nokeys');
    const state = crypto.randomBytes(24).toString('base64url');
    return go(res, 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: g.clientId, redirect_uri: back(req), response_type: 'code', scope: G.SCOPE, access_type: 'offline', prompt: 'consent', state }),
      `pulse_g=${state}; Path=/api/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  }
  if (req.method === 'GET' && q.get('state')) {
    const c = /(?:^|;\s*)pulse_g=([\w-]+)/.exec(req.headers.cookie || '');
    if (!c || !same(c[1], q.get('state')) || !g) return go(res, '/calendar?google=expired', CLEAR);
    if (!q.get('code')) return go(res, '/calendar?google=denied', CLEAR);
    let t;
    try { t = await G.tokenCall({ code: q.get('code'), client_id: g.clientId, client_secret: G.open(g.secret), redirect_uri: back(req), grant_type: 'authorization_code' }); }
    catch (e) { console.error('google connect:', e.message); return go(res, '/calendar?google=' + (e.code === 'invalid_client' ? 'badsecret' : 'failed'), CLEAR); }
    if (!t.refresh_token || !(t.scope || '').split(' ').includes(G.SCOPE)) return go(res, '/calendar?google=noscope', CLEAR);
    await G.put({ clientId: g.clientId, secret: g.secret, refresh: G.seal(t.refresh_token), connectedAt: Date.now(), events: {}, lock: 0, dirty: false, lastSync: null, error: null });
    go(res, '/calendar?google=ok', CLEAR);
    return G.later();
  }
  if (req.method === 'GET') return send(res, 200, status(g, req));
  if (req.method !== 'POST') return send(res, 405, { error: 'Use GET or POST' });
  const b = body(req) || {};
  if (b.a === 'save') {
    const id = String(b.clientId || '').trim(), secret = String(b.clientSecret || '').trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) return send(res, 400, { error: 'The client ID should end with .apps.googleusercontent.com' });
    if (!/^[\w-]{10,200}$/.test(secret)) return send(res, 400, { error: 'That client secret doesn’t look right' });
    await G.put({ clientId: id, secret: G.seal(secret), events: {} });
  } else if (b.a === 'sync') await G.sync();
  else if (b.a === 'disconnect') {
    if (g && g.refresh) {
      try { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: G.open(g.refresh) }), signal: AbortSignal.timeout(8e3) }); } catch (e) { console.error('google revoke:', e.message); }
      await G.put({ clientId: g.clientId, secret: g.secret, events: {} });
    }
  } else return send(res, 400, { error: 'Unknown action' });
  send(res, 200, status(await G.row(), req));
});
function status(g, req) {
  return { redirectUri: back(req), saved: !!g, clientId: g ? g.clientId.slice(0, 14) + '…' : null, connected: !!(g && g.refresh), lastSync: (g && g.lastSync) || null, error: (g && g.error) || null, left: (g && g.left) || 0, count: g && g.events ? Object.keys(g.events).length : 0 };
}
