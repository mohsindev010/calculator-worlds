// Vercel function for the CMS at /admin/ (see vercel.json). Same app as the local server.
const { createApp } = require('../lib/app');

module.exports = createApp();
