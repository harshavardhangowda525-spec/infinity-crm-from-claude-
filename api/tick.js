/* Runs by itself: every 15 minutes from 9 to 9, and at 2 at night (see "triggers" in wrangler.jsonc).
   Private: only Cloudflare's timetable can start it, there is no address for it. Each step stands alone, so one failure never stops the others. */
const { mutate, load, getRow, once, Store } = require('./_lib');
const { later } = require('./_google');
const { notify } = require('./_push');
const W = require('./_wa');
const B = require('./_backup');
const D = require('./_write');
const n = (x, a, b) => `${x} ${x === 1 ? a : b || a + 's'}`;
module.exports = async (req, res) => {
  const step = async (name, f) => { try { await f(); } catch (e) { console.error('tick', name + ':', e); } };
  const d = new Date(), h = d.getHours(), day = d.toLocaleDateString('sv-SE'); let doc, changed;
  await step('backup', async () => { const A = (await load()).state.settings || {}; if ((A.auto || {}).backup === false || h < 2 || !(await once('backup', day))) return; const c = await B.save(day); await mutate(S => S.srv.did('Backup saved', n(c, 'client') + ', with notes and meetings')); });
  if (h >= 9) {
    await step('day', async () => { doc = await mutate(S => S.srv.tick(), true); if (!doc.same) changed = doc; });
    await step('templates', async () => { const w = await getRow(4); if (w && w.token && w.tpl && !w.error) { const fresh = Object.values(Store.TEMPLATES).some(t => !(t.tpl in w.tpl)); if (fresh || Object.values(w.tpl).includes('PENDING')) await W.templates(w, fresh); } });   // wordings added later go to Meta once
    await step('refill', async () => { const s = (await load()).state, L = s.settings.leads; if (!L || !L.refill || !L.saved.length || s.dry === day || s.clients.filter(c => c.status === 'new').length >= 50) return;
      const P = require('./_places'), r = await mutate(S => P.refill(S, 100, day), true);
      if (r.result) await notify({ title: `${r.result} new leads added`, body: 'Pulse refilled your call list.', url: '/call', tag: 'leads' }); });
    await step('paid', async () => { await require('./_razorpay').check(); });
    await step('write', async () => { const r = await D.pending(); if (r) changed = r; });
    await step('send', async () => { const r = await W.flush(); if (r) changed = r; });
    await step('tell', async () => {
      const w = W.approved(await getRow(4)), r = await mutate(S => (S.state.settings.auto.mode === 'auto' && w.length ? [] : S.srv.tell()), true);
      if (r.result.length) await notify({ title: r.result.length === 1 ? `${r.result[0].what}: ${r.result[0].name}` : n(r.result.length, 'message') + ' ready to send', body: 'Tap to send on WhatsApp.', url: '/messages', tag: 'msgs' });
    });
    await step('morning', async () => {
      const s = (await load()).state; if (!s.settings.auto.morning || h >= 12 || !(await once('morning', day))) return;
      const t = await mutate(S => S.today(), true), T = t.result;
      await notify({ title: 'Good morning. Here’s your day', body: [n(T.meetings, 'meeting'), n(T.backs, 'call-back'), n(T.leads, 'new lead'), n(T.msgs, 'message')].join(', ') + (T.pay ? `. ${n(T.pay, 'payment')} to collect` : '') + '.', url: '/', tag: 'morning' });
    });
    await step('weekly', async () => {
      if (d.getDay() !== 0 || h < 19 || !(await load()).state.settings.auto.weekly || !(await once('weekly', day))) return;
      const w = (await mutate(S => S.week(S.monday(Date.now())), true)).result;
      await notify({ title: 'Your week', body: `${n(w.calls, 'call')}, ${n(w.meetings, 'meeting')} booked, ${n(w.won, 'client')} won.`, url: '/analytics#week', tag: 'week' });
    });
    if (changed) await later();
  }
  res.statusCode = 200; res.end('ok');
};
