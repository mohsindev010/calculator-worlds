// /sitemap.xml and /robots.txt, built from the live content on every request.
const { getPages } = require('./site');
const { loadSiteData, sitemapRows } = require('./public');
const { hasDatabase } = require('./db');
const { SITE_URL } = require('./env');
const { escapeHtml } = require('./content');

// Pages that hide from search engines, or name another address as the original, stay out.
const isListed = (url, { noindex, canonical }) => !noindex && (!canonical || canonical === SITE_URL + url);

async function sitemapEntries() {
  if (!hasDatabase()) return getPages(null).filter((p) => p.url !== '/search/').map((p) => ({ url: p.url }));

  const [data, rows] = await Promise.all([loadSiteData(), sitemapRows()]);
  const changed = new Map(rows.map((r) => [r.path, r.changed_at]));
  const entries = getPages(data)
    .filter((p) => p.url !== '/search/' && isListed(p.url, p.locals))
    .map((p) => ({ url: p.url, changed: changed.get(p.url) }));

  // Rows are newest change first, so each list page takes the date of its first article.
  // Tag pages are left out: they repeat the same few articles.
  const lists = new Map([['/blogs/', undefined]]);
  const articles = rows.filter((r) => r.kind === 'article' && isListed(r.path, { noindex: r.noindex, canonical: r.canonical_url }));
  articles.forEach((r) => {
    ['/blogs/', r.category_slug && `/blogs/category/${r.category_slug}/`, r.author_slug && `/blogs/author/${r.author_slug}/`]
      .filter(Boolean)
      .forEach((url) => { if (!lists.get(url)) lists.set(url, r.changed_at); });
  });
  lists.forEach((date, url) => entries.push({ url, changed: date }));
  articles.forEach((r) => entries.push({ url: r.path, changed: r.changed_at }));
  return entries;
}

async function sitemapXml() {
  const urls = (await sitemapEntries()).map(({ url, changed }) => {
    const lastmod = changed ? `<lastmod>${new Date(changed).toISOString()}</lastmod>` : '';
    return `  <url><loc>${escapeHtml(SITE_URL + url)}</loc>${lastmod}</url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

const robotsTxt = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;

module.exports = { sitemapXml, robotsTxt };
