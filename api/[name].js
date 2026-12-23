/* The small endpoints share one function: Vercel's free plan allows 12 per site. /api/login, /api/logout, /api/push, /api/backup, /api/whatsapp */
const R = { login: require('./_login'), logout: require('./_logout'), push: require('./_push-api'), backup: require('./_backup-api'), whatsapp: require('./_whatsapp') };
const { send } = require('./_lib');
module.exports = (req, res) => {
  const n = new URL(req.url, 'http://x').pathname.split('/')[2];
  return Object.hasOwn(R, n) ? R[n](req, res) : send(res, 404, { error: 'Not found' });
};
