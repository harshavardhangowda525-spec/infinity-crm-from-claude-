/* /api/jarvis/key, /leads, /queue and /results share one function (see api/[name].js). */
const R = { key: require('./_key'), leads: require('./_leads'), queue: require('./_queue'), results: require('./_results') };
const { send } = require('../_lib');
module.exports = (req, res) => {
  const n = new URL(req.url, 'http://x').pathname.split('/')[3];
  return Object.hasOwn(R, n) ? R[n](req, res) : send(res, 404, { error: 'Not found' });
};
