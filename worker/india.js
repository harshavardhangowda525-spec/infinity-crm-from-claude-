/* Cloudflare's clocks run in UTC and that can't be changed. Pulse thinks in India time (quiet hours, "today", dates in messages),
   so "local" dates are made to mean India here. India has no summer time: always 5 h 30 min ahead. Must be loaded first. */
const OFF = 330 * 6e4, ZONE = 'Asia/Kolkata', Base = Date, P = Date.prototype;
if (new Date(0).getHours() !== 5) {
  const at = d => new Base(d.getTime() + OFF);
  for (const f of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes']) P['get' + f] = function () { return at(this)['getUTC' + f](); };
  for (const f of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes']) P['set' + f] = function (...a) { const d = at(this); d['setUTC' + f](...a); return this.setTime(d.getTime() - OFF); };
  P.getTimezoneOffset = () => -330;
  for (const f of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) { const was = P[f]; P[f] = function (l, o) { return was.call(this, l, Object.assign({ timeZone: ZONE }, o)); }; }
  /* a date and time written without a zone is India time; a date alone stays UTC, as in every browser */
  const parse = Base.parse, bare = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?$/;
  const read = s => (bare.test(s) ? parse(s.replace(' ', 'T') + 'Z') - OFF : parse(s));
  Base.parse = read;
  globalThis.Date = new Proxy(Base, { construct: (T, a, N) => Reflect.construct(T, a.length > 1 ? [Base.UTC(...a) - OFF] : typeof a[0] === 'string' ? [read(a[0])] : a, N === globalThis.Date ? T : N) });
}
