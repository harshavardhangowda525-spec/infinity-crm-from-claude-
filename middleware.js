// Vercel Routing Middleware: pages are only served to a signed-in user.
// Left out on purpose, because clients open them: /book, /deal and /work.
// Checks the same HMAC session cookie the API sets (see api/_lib.js).
export const config = {
  matcher: ['/', '/index', '/index.html', '/clients', '/clients.html', '/analytics', '/analytics.html', '/jarvis', '/jarvis.html', '/calendar', '/calendar.html', '/messages', '/messages.html', '/projects', '/projects.html', '/quote', '/quote.html', '/automations', '/automations.html', '/call', '/call.html', '/leads', '/leads.html', '/booking', '/booking.html', '/login', '/login.html']
};

const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function signedIn(request) {
  const m = /(?:^|;\s*)pulse_s=(\d+)\.([\w-]+)/.exec(request.headers.get('cookie') || '');
  if (!m || +m[1] <= Date.now()) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(process.env.SESSION_SECRET || ''), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('pulse.' + m[1])));
  if (want.length !== m[2].length) return false;
  let d = 0; for (let i = 0; i < want.length; i++) d |= want.charCodeAt(i) ^ m[2].charCodeAt(i);
  return d === 0;
}

export default async function middleware(request) {
  const url = new URL(request.url), isLogin = /^\/login(\.html)?$/.test(url.pathname);
  const ok = await signedIn(request);
  if (isLogin && ok) return Response.redirect(new URL('/', url), 302);
  if (!isLogin && !ok) return Response.redirect(new URL('/login', url), 302);
  // fall through: serve the page
}
