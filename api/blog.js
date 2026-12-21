// Vercel function for /blogs/..., /media/... and old addresses that redirect (see vercel.json).
// Every other page is static, built by build.js.
const path = require('path');
const ejs = require('ejs');
const { commonLocals, notFoundPage } = require('../lib/site');
const { resolvePath, findMediaFile } = require('../lib/public');
const { getNavigation } = require('../lib/store');

async function render(res, status, view, locals, url) {
  let nav = commonLocals.nav;
  try {
    nav = await getNavigation();
  } catch (err) {
    console.error(`Could not load navigation: ${err.message}`);
  }
  const html = await ejs.renderFile(path.join(__dirname, '..', 'views', `${view}.ejs`), {
    ...commonLocals,
    nav,
    base: '',
    year: new Date().getFullYear(),
    currentPath: url,
    ...locals,
  });
  // Vercel caches good pages for 60s; older copies cover a database outage for up to a day.
  res.setHeader('Cache-Control', status === 200 ? 'public, s-maxage=60, stale-while-revalidate=86400' : 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(status).send(html);
}

module.exports = async (req, res) => {
  try {
    if (req.query.media) {
      const file = await findMediaFile(`/media/${req.query.media}`);
      if (file) {
        res.setHeader('Content-Type', file.mime);
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800');
        return res.status(200).send(file.bytes);
      }
      return render(res, 404, notFoundPage.view, notFoundPage.locals, '/404/');
    }
    const wanted = String(req.query.path || '/blogs/');
    const page = await resolvePath(wanted);
    if (page && page.redirect) {
      res.setHeader('Cache-Control', 'public, s-maxage=300');
      res.setHeader('Location', page.redirect);
      return res.status(301).end();
    }
    if (page) return render(res, page.status, page.view, page.locals, page.url);
    return render(res, 404, notFoundPage.view, notFoundPage.locals, wanted);
  } catch (err) {
    console.error(`Could not load page: ${err.message}`);
    return render(res, 503, 'page', {
      title: 'Temporarily unavailable | Calculator Worlds',
      page: { title: 'Temporarily unavailable', body: 'Please try again in a few minutes.' },
    }, '/');
  }
};
