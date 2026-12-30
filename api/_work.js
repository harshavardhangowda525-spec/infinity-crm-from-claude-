/* Public: what /work shows. Prices only once the owner has saved them. */
const { load, send, handler } = require('./_lib');
/* name: [usual price, what is included] */
const PLANS = {
  'Website': [25000, ['Up to 6 pages', 'Works on phones and computers', 'WhatsApp button and enquiry form']],
  'Mobile app': [60000, ['Android app', 'Admin page', 'Play Store upload']],
  'Website + app': [75000, ['Everything in Website', 'Android app', 'One admin page for both']],
  'Branding': [15000, ['Logo', 'Colours and fonts', 'Social media kit']],
  'SEO / ads': [10000, ['Google Business profile', 'Search setup for your website', 'Monthly report']],
  'Maintenance': [5000, ['Small changes each month', 'Backups and updates', 'Help on WhatsApp']]
};
module.exports = handler({ method: 'GET' }, async (req, res) => {
  const W = Object.assign({ links: [], prices: null }, ((await load()).state.settings || {}).work);
  send(res, 200, { links: W.links, services: Object.keys(PLANS).map(k => ({ n: k, items: PLANS[k][1], price: (W.prices && W.prices[k]) || 0 })) });
});
