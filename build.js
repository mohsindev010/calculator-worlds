// Static build for GitHub Pages: `npm run build` -> writes the finished site to ./dist
//
// BASE_PATH is the sub-folder the site is served from.
//   - project site  https://USER.github.io/REPO/   -> BASE_PATH=/REPO
//   - user site     https://USER.github.io/        -> BASE_PATH=
//
// With DATABASE_URL set, the CMS's pages, tool texts, homepage stories and header & footer are
// built in. On Vercel the build stops if the database can't be read, so the live site keeps its
// last good version instead of losing the CMS content.
require('./lib/env');
const fs = require('fs');
const path = require('path');
const ejs = require('ejs');
const { getPages, notFoundPage, commonLocals } = require('./lib/site');
const { loadSiteData } = require('./lib/public');
const { hasDatabase, close } = require('./lib/db');
const { escapeHtml } = require('./lib/content');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const VIEWS = path.join(ROOT, 'views');

let base = (process.env.BASE_PATH || '').trim();
if (base && !base.startsWith('/')) base = '/' + base;
base = base.replace(/\/+$/, '');

function outputFile(url) {
  if (url.endsWith('/')) return path.join(DIST, url, 'index.html');
  return path.join(DIST, url);
}

async function main() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // Copy static assets (css, js, images)
  fs.cpSync(path.join(ROOT, 'public'), DIST, { recursive: true });
  fs.writeFileSync(path.join(DIST, '.nojekyll'), '');

  let siteData = null;
  if (hasDatabase()) {
    try {
      siteData = await loadSiteData();
    } catch (err) {
      if (process.env.VERCEL) throw new Error(`Could not read the CMS content: ${err.message}`);
      console.warn(`Could not read the CMS content, building with the built-in copy: ${err.message}`);
    }
  } else {
    console.warn('DATABASE_URL is not set: building with the built-in copy instead of the CMS content.');
  }

  const pages = [...getPages(siteData), notFoundPage];
  const year = new Date().getFullYear();

  for (const page of pages) {
    const html = await ejs.renderFile(path.join(VIEWS, page.view + '.ejs'), {
      ...commonLocals,
      ...(siteData ? { nav: siteData.nav } : {}),
      base,
      year,
      currentPath: page.url,
      ...page.locals,
    });
    const file = outputFile(page.url);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
  }

  // Old page addresses (a page's URL was changed in the CMS) forward to the new one.
  // Old /blogs/ addresses are handled by api/blog.js.
  let redirects = 0;
  (siteData ? siteData.redirects : []).forEach(({ from_path: from, to_path: to }) => {
    if (from.startsWith('/blogs/') || !from.endsWith('/')) return;
    const file = outputFile(from);
    if (fs.existsSync(file)) return;
    const target = escapeHtml(base + to);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><link rel="canonical" href="${target}"><meta http-equiv="refresh" content="0; url=${target}"><title>Moved</title></head><body><a href="${target}">This page has moved.</a></body></html>`);
    redirects += 1;
  });
  if (redirects) console.log(`Wrote ${redirects} redirect pages.`);

  console.log(`Built ${pages.length} pages into dist/ (base path: "${base || '/'}")`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(close);
