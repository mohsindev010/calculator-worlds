// What the public site shows from the CMS: articles, pages, tool texts, homepage stories,
// navigation, redirects and media. Used by server.js, api/blog.js (Vercel) and build.js.
const { query } = require('./db');
const { SITE_URL } = require('./env');
const {
  decorateHtml, outlineHtml, splitIntro, parseFaqs, faqAnswerHtml, parseSchema, hasType, jsonLdTags, slugify, SLUG_PATTERN,
} = require('./content');
const { fromRow, latestData, publicPath } = require('./entries');
const { formatDate, fromLocalInput } = require('./time');
const store = require('./store');

const SITE_NAME = 'Calculator Worlds';
const LIVE = "deleted_at IS NULL AND status = 'published' AND published_at <= NOW()";

const absolute = (url) => (!url || /^https?:/i.test(url) ? url : SITE_URL + url);

// Cloudinary images (older posts) can be resized on the fly.
const resized = (url, transform) => (/res\.cloudinary\.com\/.+\/image\/upload\//.test(url)
  ? url.replace('/image/upload/', `/image/upload/${transform}/`)
  : url);

function imageOf(data) {
  if (!data.image_url) return null;
  return {
    url: resized(data.image_url, 'c_limit,w_1200,f_auto,q_auto'),
    cardUrl: resized(data.image_url, 'c_fill,w_500,h_333,f_auto,q_auto'),
    alt: data.image_alt || '',
    width: data.image_width,
    height: data.image_height,
  };
}

const toCard = (row) => ({
  id: row.id,
  title: row.title,
  path: publicPath('article', row.slug),
  description: row.description,
  date: formatDate(row.published_at),
  image: imageOf(row),
  category: row.category_slug ? { name: row.category_name, path: `/blogs/category/${row.category_slug}/` } : null,
  author: row.author_slug ? { name: row.author_name, path: `/blogs/author/${row.author_slug}/` } : null,
});

// ---------- Lookups ----------

const liveArticles = async (where = '', params = [], limit = 500) => (await query(
  `SELECT p.*, c.name AS category_name, c.slug AS category_slug, a.name AS author_name, a.slug AS author_slug
   FROM (SELECT * FROM posts WHERE kind = 'article' AND ${LIVE} ${where} ORDER BY published_at DESC, id DESC LIMIT ${limit}) p
   LEFT JOIN categories c ON c.id = p.category_id
   LEFT JOIN authors a ON a.id = p.author_id
   ORDER BY p.published_at DESC, p.id DESC`,
  params,
)).rows;

const findLive = async (kind, slug) => (SLUG_PATTERN.test(slug || '')
  ? (await query(`SELECT * FROM posts WHERE kind = $1 AND slug = $2 AND ${LIVE}`, [kind, slug])).rows[0]
  : null);

const byId = async (table, id) => (id ? (await query(`SELECT * FROM ${table} WHERE id = $1`, [id])).rows[0] : null);

const categoryLink = (c) => (c ? { name: c.name, path: `/blogs/category/${c.slug}/` } : null);
const authorLink = (a) => (a ? {
  name: a.name, role: a.role, bio: a.bio, photo: a.photo_url, path: `/blogs/author/${a.slug}/`,
} : null);
const tagLinks = (tags) => (tags || []).map((t) => ({ name: t, path: `/blogs/tag/${slugify(t)}/` })).filter((t) => t.path !== '/blogs/tag//');

async function relatedFor(id, data) {
  if (Array.isArray(data.related_ids) && data.related_ids.length) {
    const rows = await liveArticles('AND id = ANY($1)', [data.related_ids], 3);
    const order = new Map(data.related_ids.map((rid, i) => [rid, i]));
    return rows.sort((a, b) => order.get(a.id) - order.get(b.id)).map(toCard);
  }
  // Automatic: the newest stories from the same category.
  const rows = data.category_id
    ? await liveArticles('AND id <> $1 AND category_id = $2', [id || 0, data.category_id], 4)
    : await liveArticles('AND id <> $1', [id || 0], 4);
  return rows.map(toCard);
}

// ---------- Head: title, description, canonical, JSON-LD ----------

function headFor({ data, path, fallbackTitle, schemaItems }) {
  const custom = parseSchema(data.schema_json).items;
  const faqs = parseFaqs(data.faqs).items;
  const items = [...schemaItems];
  if (faqs.length && !custom.some((i) => hasType(i, 'FAQPage'))) {
    items.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })),
    });
  }
  items.push(...custom);
  return {
    title: data.seo_title || fallbackTitle,
    description: data.description || undefined,
    canonical: data.canonical_url || SITE_URL + path,
    noindex: Boolean(data.noindex),
    jsonLd: jsonLdTags(items),
    faqs: faqs.map((f) => ({ question: f.question, answerHtml: faqAnswerHtml(f.answer) })),
  };
}

const breadcrumb = (crumbs) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: SITE_URL + c.path })),
});

// ---------- Views ----------

// `data` is editor data (fromRow for the public version, latestData for a preview).
async function articleView(row, data) {
  const path = publicPath('article', data.slug);
  const [category, author] = await Promise.all([byId('categories', data.category_id), byId('authors', data.author_id)]);
  const publishedAt = fromLocalInput(data.publish_at) || row.published_at || new Date();
  const image = imageOf(data);
  const crumbs = [{ name: 'Home', path: '/' }, { name: 'Blogs', path: '/blogs/' }];
  if (category) crumbs.push({ name: category.name, path: `/blogs/category/${category.slug}/` });
  crumbs.push({ name: data.title, path });
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: data.title,
    description: data.description || undefined,
    datePublished: new Date(publishedAt).toISOString(),
    dateModified: new Date(row.updated_at || publishedAt).toISOString(),
    image: image ? [absolute(image.url)] : undefined,
    author: author
      ? { '@type': 'Person', name: author.name, url: SITE_URL + authorLink(author).path }
      : { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: data.canonical_url || SITE_URL + path,
  };
  const head = headFor({ data, path, fallbackTitle: `${data.title} | ${SITE_NAME}`, schemaItems: [article, breadcrumb(crumbs)] });
  const { intro, html: body } = splitIntro(decorateHtml(data.content));
  const { html, toc } = outlineHtml(body);
  return {
    view: 'post',
    url: path,
    locals: {
      ...head,
      blogLayout: true,
      post: {
        title: data.title,
        intro,
        date: formatDate(publishedAt),
        image,
        html,
        toc,
        faqs: head.faqs,
        category: categoryLink(category),
        author: authorLink(author),
        tags: tagLinks(data.tags),
        related: await relatedFor(row.id, data),
      },
    },
  };
}

function pageView(row, data) {
  const path = publicPath('page', data.slug);
  const head = headFor({
    data,
    path,
    fallbackTitle: `${data.title} | ${SITE_NAME}`,
    schemaItems: [breadcrumb([{ name: 'Home', path: '/' }, { name: data.title, path }])],
  });
  return {
    view: 'cms-page',
    url: path,
    locals: { ...head, page: { title: data.title, html: decorateHtml(data.content), faqs: head.faqs } },
  };
}

// The CMS part of a tool page: long content, FAQs and SEO. Title, intro and the calculator stay in code.
function toolPageContent(data, tool) {
  const path = publicPath('tool', tool.slug);
  const head = headFor({
    data,
    path,
    fallbackTitle: `${tool.name} | ${SITE_NAME}`,
    schemaItems: [breadcrumb([{ name: 'Home', path: '/' }, { name: 'Tools', path: '/tools/' }, { name: tool.name, path }])],
  });
  return { ...head, toolPage: { html: decorateHtml(data.content), faqs: head.faqs } };
}

const listingView = ({ heading, intro, rows, url, title, description }) => ({
  view: 'blog',
  url,
  locals: {
    title: title || `${heading} | ${SITE_NAME}`,
    description,
    canonical: SITE_URL + url,
    blogLayout: true,
    heading,
    intro,
    posts: rows.map(toCard),
  },
});

const notFound = (url) => ({
  status: 404,
  url,
  view: 'page',
  locals: {
    title: `Page not found | ${SITE_NAME}`,
    page: { title: '404 - Page not found', body: 'The page you are looking for does not exist.' },
  },
});

// /blogs/, /blogs/<slug>/, /blogs/category|author|tag/<slug>/
async function resolveBlog(segments) {
  const [first, second] = segments;
  const url = `/blogs/${segments.length ? `${segments.join('/')}/` : ''}`;
  if (!first) {
    return { status: 200, ...listingView({ heading: 'Blogs', rows: await liveArticles(), url }) };
  }
  if (segments.length === 1) {
    const row = await findLive('article', first);
    return row ? { status: 200, ...(await articleView(row, fromRow(row))) } : null;
  }
  if (segments.length !== 2 || !SLUG_PATTERN.test(second)) return null;
  if (first === 'category') {
    const c = (await query('SELECT * FROM categories WHERE slug = $1', [second])).rows[0];
    if (!c) return null;
    return {
      status: 200,
      ...listingView({
        heading: c.name, intro: c.description, title: c.seo_title, description: c.seo_description || c.description,
        rows: await liveArticles('AND category_id = $1', [c.id]), url,
      }),
    };
  }
  if (first === 'author') {
    const a = (await query('SELECT * FROM authors WHERE slug = $1', [second])).rows[0];
    if (!a) return null;
    const page = listingView({
      heading: a.name, intro: a.bio, description: a.bio, rows: await liveArticles('AND author_id = $1', [a.id]), url,
    });
    page.locals.author = authorLink(a);
    return { status: 200, ...page };
  }
  if (first === 'tag') {
    const rows = (await liveArticles()).filter((r) => (r.tags || []).some((t) => slugify(t) === second));
    if (!rows.length) return null;
    const name = rows[0].tags.find((t) => slugify(t) === second);
    return { status: 200, ...listingView({ heading: `Tag: ${name}`, rows, url }) };
  }
  return null;
}

// Any dynamic address: blog pages, then redirects. Returns null when nothing matches.
async function resolvePath(pathname) {
  const path = pathname.endsWith('/') ? pathname : `${pathname}/`;
  const segments = path.split('/').filter(Boolean);
  if (segments[0] === 'blogs') {
    const page = await resolveBlog(segments.slice(1));
    if (page) return page;
  }
  const redirect = await store.findRedirect(path);
  if (redirect) return { redirect: redirect.to_path };
  return null;
}

// ---------- Data for the rest of the site (pages, tool texts, homepage, navigation) ----------

async function loadSiteData() {
  const [pages, nav, homepage] = await Promise.all([
    query(`SELECT * FROM posts WHERE kind IN ('page', 'tool') AND ${LIVE}`),
    store.getNavigation(),
    store.getSetting('homepage', store.DEFAULT_HOMEPAGE),
  ]);
  const ids = [...new Set([...(homepage.picks || []), homepage.spotlight].filter(Boolean))];
  const stories = ids.length ? await liveArticles('AND id = ANY($1)', [ids]) : [];
  const card = (id) => {
    const row = stories.find((r) => r.id === id);
    return row ? toCard(row) : null;
  };
  return {
    nav,
    homepage: {
      spotlight: card(homepage.spotlight),
      picks: (homepage.picks || []).map(card).filter(Boolean),
    },
    pages: pages.rows.filter((r) => r.kind === 'page').map((r) => pageView(r, fromRow(r))),
    toolPages: Object.fromEntries(pages.rows.filter((r) => r.kind === 'tool').map((r) => [r.slug, fromRow(r)])),
    redirects: await store.listRedirects(),
  };
}

// Every public CMS entry for the sitemap, most recently changed first. Saving a draft also moves
// updated_at, so the date comes from the last time the entry was published.
const sitemapRows = async () => (await query(
  `SELECT p.kind, p.slug, p.noindex, p.canonical_url, c.slug AS category_slug, a.slug AS author_slug,
     GREATEST(p.published_at, (SELECT MAX(r.created_at) FROM revisions r WHERE r.post_id = p.id AND r.action LIKE 'Published%')) AS changed_at
   FROM (SELECT * FROM posts WHERE ${LIVE}) p
   LEFT JOIN categories c ON c.id = p.category_id
   LEFT JOIN authors a ON a.id = p.author_id
   ORDER BY changed_at DESC, p.id DESC`,
)).rows.map((r) => ({ ...r, path: publicPath(r.kind, r.slug) }));

// A preview of the latest saved version of any entry.
async function previewEntry(row) {
  const data = latestData(row);
  if (row.kind === 'article') return articleView(row, data);
  if (row.kind === 'page') return pageView(row, data);
  return { tool: row.slug, data };
}

module.exports = {
  SITE_NAME,
  resolvePath,
  loadSiteData,
  sitemapRows,
  previewEntry,
  toolPageContent,
  notFound,
  findMediaFile: store.findMediaFile,
};
