/* The small endpoints share one function: Vercel's free plan allows 12 per site. /api/login, /api/logout, /api/push, /api/backup, /api/whatsapp for the owner; /api/book, /api/deal, /api/work are public; /api/file and /api/places are the owner's */
const R = { login: require('./_login'), logout: require('./_logout'), push: require('./_push-api'), backup: require('./_backup-api'), whatsapp: require('./_whatsapp'), book: require('./_book'), deal: require('./_deal'), file: require('./_file').api, places: require('./_places-api'), work: require('./_work') };
const { send } = require('./_lib');
module.exports = (req, res) => {
  const n = new URL(req.url, 'http://x').pathname.split('/')[2];
  return Object.hasOwn(R, n) ? R[n](req, res) : send(res, 404, { error: 'Not found' });
};
