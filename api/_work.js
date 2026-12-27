/* Public: what /work shows. Prices only once the owner has saved them. */
const { load, send, handler, Store } = require('./_lib');
module.exports = handler({ method: 'GET' }, async (req, res) => {
  const W = Object.assign({ links: [], prices: null }, ((await load()).state.settings || {}).work);
  send(res, 200, { links: W.links, services: Object.keys(Store.PLANS).map(k => ({ n: k, items: Store.PLANS[k][1], price: (W.prices && W.prices[k]) || 0 })) });
});
