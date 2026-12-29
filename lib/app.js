// The site and the CMS as one Express app, mounted by server.js (locally and on Vercel).
require('./env');
const path = require('path');
const express = require('express');
const { getPages, notFoundPage, commonLocals } = require('./site');
const { resolvePath, loadSiteData, findMediaFile } = require('./public');
const { createRouter: createAdminRouter } = require('./admin');
const { sitemapXml, robotsTxt } = require('./sitemap');
const { hasDatabase } = require('./db');

const ROOT = path.join(__dirname, '..');

// The CMS's pages, homepage stories and navigation, read fresh on every request so edits show at once.
async function siteData() {
  if (!hasDatabase()) return null;
  try {
    return await loadSiteData();
  } catch (err) {
    console.error(`Could not load CMS content, showing the built-in copy: ${err.message}`);
    return null;
  }
}

function createApp() {
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.disable('x-powered-by');
  app.use(express.static(path.join(ROOT, 'public')));

  app.use((req, res, next) => {
    Object.assign(res.locals, commonLocals, {
      base: '',
      year: new Date().getFullYear(),
      currentPath: req.path.endsWith('/') ? req.path : `${req.path}/`,
    });
    next();
  });

  app.use('/admin', createAdminRouter());

  app.get('/media/:file', async (req, res, next) => {
    try {
      const file = await findMediaFile(`/media/${req.params.file}`);
      if (!file) return next();
      res.set({ 'Content-Type': file.mime, 'Cache-Control': 'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800' });
      return res.send(file.bytes);
    } catch (err) {
      return next(err);
    }
  });

  app.get('/robots.txt', (req, res) => {
    res.set('Cache-Control', 'public, max-age=0, s-maxage=3600').type('text/plain').send(robotsTxt());
  });

  // If the database is down this fails instead of listing half the site; search engines try again later.
  app.get('/sitemap.xml', async (req, res) => {
    try {
      const xml = await sitemapXml();
      res.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300').type('application/xml').send(xml);
    } catch (err) {
      console.error(`Could not build the sitemap: ${err.message}`);
      res.set('Cache-Control', 'no-store').status(503).type('text/plain').send('Sitemap temporarily unavailable');
    }
  });

  app.get('*', async (req, res, next) => {
    try {
      const data = await siteData();
      if (data) res.locals.nav = data.nav;
      const wanted = req.path.endsWith('/') ? req.path : `${req.path}/`;
      const page = getPages(data).find((p) => p.url === wanted);
      // Vercel's CDN keeps public pages for up to a minute, so CMS changes show within a minute.
      res.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
      if (page) return res.render(page.view, { ...page.locals, currentPath: page.url });

      const dynamic = data ? await resolvePath(req.path) : null;
      if (dynamic && dynamic.redirect) return res.redirect(301, dynamic.redirect);
      if (dynamic && dynamic.status !== 200) res.set('Cache-Control', 'no-store');
      if (dynamic) return res.status(dynamic.status).render(dynamic.view, { ...dynamic.locals, currentPath: dynamic.url });
      return next();
    } catch (err) {
      return next(err);
    }
  });

  app.use((req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(404).render(notFoundPage.view, notFoundPage.locals);
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).render('page', {
      title: 'Something went wrong | Calculator Worlds',
      page: { title: 'Something went wrong', body: 'Please try again in a few minutes.' },
    });
  });
  return app;
}

module.exports = { createApp };
