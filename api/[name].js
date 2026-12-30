/* The small endpoints: /api/login, /api/logout, /api/push, /api/backup, /api/whatsapp, /api/draft for the owner; /api/work is public */
const R = { login: require('./_login'), logout: require('./_logout'), push: require('./_push-api'), backup: require('./_backup-api'), whatsapp: require('./_whatsapp'), work: require('./_work'), draft: require('./_draft') };
const { send } = require('./_lib');
module.exports = (req, res) => {
  const n = new URL(req.url, 'http://x').pathname.split('/')[2];
  return Object.hasOwn(R, n) ? R[n](req, res) : send(res, 404, { error: 'Not found' });
};
