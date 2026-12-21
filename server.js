// Local dev server: `npm run dev` -> http://localhost:3000 (the CMS is at /admin/).
// On Vercel the static site is built by build.js; api/blog.js serves /blogs/ and /media/, api/admin.js serves /admin/.
const { createApp } = require('./lib/app');

const PORT = process.env.PORT || 3000;

createApp().listen(PORT, () => {
  console.log(`Calculator Worlds running at http://localhost:${PORT}`);
  console.log(`CMS: http://localhost:${PORT}/admin/`);
});
