/* Files that come with the server: fonts and the lead list. On Cloudflare they are part of the upload (worker/index.js gives them here); on a computer they are read from this folder. */
const given = {};
module.exports = {
  give: (name, bytes) => { given[name] = Buffer.from(bytes); },
  read: name => given[name] || require('fs').readFileSync(require('path').join(__dirname, name))
};
