// The whole site and the CMS (/admin/). Locally: `npm run dev` -> http://localhost:3000.
// On Vercel this file is the Express entrypoint (Vercel finds it by its express import) and serves
// every page, so CMS changes reach the live site without a rebuild. api/blog.js serves /blogs/ and /media/.
const express = require('express');
const { createApp } = require('./lib/app');

const app = express();
app.use(createApp());

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Calculator Worlds running at http://localhost:${PORT}`);
  console.log(`CMS: http://localhost:${PORT}/admin/`);
});

module.exports = app;
