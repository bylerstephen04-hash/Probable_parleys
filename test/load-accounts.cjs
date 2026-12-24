const m = { exports: {} };
new Function('module', require('node:fs').readFileSync(require('node:path').join(__dirname, '../public/accounts.js'), 'utf8'))(m);
module.exports = m.exports;
