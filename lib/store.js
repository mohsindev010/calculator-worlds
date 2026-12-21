// Categories, authors, media, redirects and site settings (homepage, navigation).
const { query, transaction } = require('./db');
const { slugify, SLUG_PATTERN } = require('./content');
const { UserError, logActivity } = require('./entries');
const { navLinks } = require('../data/tools');

const UNIQUE_VIOLATION = '23505';
const rethrow = (what) => (err) => {
  if (err.code === UNIQUE_VIOLATION) throw new UserError(`Another ${what} already uses this URL.`);
  throw err;
};

// ---------- Categories ----------

const listCategories = async () => (await query(
  `SELECT c.*, (SELECT count(*)::int FROM posts p WHERE p.category_id = c.id AND p.deleted_at IS NULL) AS articles
   FROM categories c ORDER BY lower(c.name)`,
)).rows;

const findCategory = async (id) => (await query('SELECT * FROM categories WHERE id = $1', [id])).rows[0];

function cleanCategory(body) {
  const c = {
    name: String(body.name || '').trim(),
    slug: String(body.slug || '').trim().toLowerCase(),
    description: String(body.description || '').trim(),
    seo_title: String(body.seo_title || '').trim(),
    seo_description: String(body.seo_description || '').trim(),
  };
  if (!c.name) throw new UserError('Please add a name.');
  if (!c.slug) c.slug = slugify(c.name);
  if (!SLUG_PATTERN.test(c.slug)) throw new UserError('The URL can only use lowercase letters, numbers and single hyphens.');
  return c;
}

async function saveCategory(id, body) {
  const c = cleanCategory(body);
  const params = [c.name, c.slug, c.description, c.seo_title, c.seo_description];
  const row = id
    ? (await query(
      'UPDATE categories SET name=$1, slug=$2, description=$3, seo_title=$4, seo_description=$5 WHERE id=$6 RETURNING *',
      [...params, id],
    ).catch(rethrow('category'))).rows[0]
    : (await query(
      'INSERT INTO categories (name, slug, description, seo_title, seo_description) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      params,
    ).catch(rethrow('category'))).rows[0];
  await logActivity({ query }, 'category', `Saved the category "${c.name}"`, `/admin/categories/${row.id}/`);
  return row;
}

async function deleteCategory(id) {
  const row = await findCategory(id);
  if (!row) return;
  await query('DELETE FROM categories WHERE id = $1', [id]);
  await logActivity({ query }, 'category', `Deleted the category "${row.name}"`);
}

// ---------- Authors ----------

const listAuthors = async () => (await query(
  `SELECT a.*, (SELECT count(*)::int FROM posts p WHERE p.author_id = a.id AND p.deleted_at IS NULL) AS articles
   FROM authors a ORDER BY lower(a.name)`,
)).rows;

const findAuthor = async (id) => (await query('SELECT * FROM authors WHERE id = $1', [id])).rows[0];

async function saveAuthor(id, body) {
  const a = {
    name: String(body.name || '').trim(),
    slug: String(body.slug || '').trim().toLowerCase(),
    role: String(body.role || '').trim(),
    bio: String(body.bio || '').trim(),
    photo_url: String(body.photo_url || '').trim(),
  };
  if (!a.name) throw new UserError('Please add a name.');
  if (!a.slug) a.slug = slugify(a.name);
  if (!SLUG_PATTERN.test(a.slug)) throw new UserError('The URL can only use lowercase letters, numbers and single hyphens.');
  const params = [a.name, a.slug, a.role, a.bio, a.photo_url];
  const row = id
    ? (await query('UPDATE authors SET name=$1, slug=$2, role=$3, bio=$4, photo_url=$5 WHERE id=$6 RETURNING *', [...params, id])
      .catch(rethrow('author'))).rows[0]
    : (await query('INSERT INTO authors (name, slug, role, bio, photo_url) VALUES ($1,$2,$3,$4,$5) RETURNING *', params)
      .catch(rethrow('author'))).rows[0];
  await logActivity({ query }, 'author', `Saved the author "${a.name}"`, `/admin/authors/${row.id}/`);
  return row;
}

async function deleteAuthor(id) {
  const row = await findAuthor(id);
  if (!row) return;
  await query('DELETE FROM authors WHERE id = $1', [id]);
  await logActivity({ query }, 'author', `Deleted the author "${row.name}"`);
}

// ---------- Media ----------

const MEDIA_TYPES = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif',
};
// Vercel functions can't send responses over 4.5 MB.
const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
const MEDIA_NAME = /^[a-z0-9]+(?:[-_.][a-z0-9]+)*$/;

async function uniqueMediaPath(db, name, ext) {
  const base = slugify(name.replace(/\.[a-z0-9]+$/i, '')) || 'image';
  for (let i = 1; i < 1000; i += 1) {
    const candidate = `/media/${base}${i > 1 ? `-${i}` : ''}.${ext}`;
    const { rows } = await db.query('SELECT 1 FROM media_paths WHERE path = $1', [candidate]);
    if (!rows.length) return candidate;
  }
  throw new UserError('Could not find a free file name.');
}

async function uploadMedia({ bytes, mime, name, width, height, alt }) {
  const ext = MEDIA_TYPES[mime];
  if (!ext) throw new UserError('Upload a JPG, PNG, WebP, GIF or AVIF image.');
  if (!bytes || !bytes.length) throw new UserError('The file is empty.');
  if (bytes.length > MAX_MEDIA_BYTES) throw new UserError('Images can be up to 4 MB.');
  return transaction(async (db) => {
    const { rows } = await db.query(
      'INSERT INTO media (mime, bytes, size, width, height, alt) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, mime, size, width, height, alt, created_at',
      [mime, bytes, bytes.length, width || null, height || null, alt || ''],
    );
    const item = rows[0];
    item.path = await uniqueMediaPath(db, name || 'image', ext);
    await db.query('INSERT INTO media_paths (path, media_id) VALUES ($1, $2)', [item.path, item.id]);
    await logActivity(db, 'media', `Uploaded the image ${item.path}`, '/admin/media/');
    return item;
  });
}

async function listMedia() {
  const { rows } = await query(
    `SELECT m.id, m.mime, m.size, m.width, m.height, m.alt, m.created_at,
            array_agg(p.path ORDER BY p.created_at DESC) AS paths
     FROM media m JOIN media_paths p ON p.media_id = m.id
     GROUP BY m.id ORDER BY m.created_at DESC, m.id DESC`,
  );
  return rows.map((r) => ({ ...r, path: r.paths[0], oldPaths: r.paths.slice(1) }));
}

async function findMediaFile(path) {
  const { rows } = await query(
    'SELECT m.mime, m.bytes FROM media_paths p JOIN media m ON m.id = p.media_id WHERE p.path = $1',
    [path],
  );
  return rows[0];
}

async function renameMedia(id, newPath) {
  const path = String(newPath || '').trim().toLowerCase();
  const name = path.replace(/^\/media\//, '');
  if (!path.startsWith('/media/') || !MEDIA_NAME.test(name)) {
    throw new UserError('The path must look like /media/my-image.jpg (lowercase letters, numbers, hyphens).');
  }
  return transaction(async (db) => {
    const owner = (await db.query('SELECT media_id FROM media_paths WHERE path = $1', [path])).rows[0];
    if (owner && owner.media_id !== Number(id)) throw new UserError('Another image already uses this path.');
    // Earlier paths keep working; the newest one is the image's main path.
    await db.query(
      `INSERT INTO media_paths (path, media_id) VALUES ($1, $2)
       ON CONFLICT (path) DO UPDATE SET created_at = clock_timestamp()`,
      [path, id],
    );
    await logActivity(db, 'media', `Renamed an image to ${path}`, '/admin/media/');
    return path;
  });
}

// Where an image is used: articles, pages, drafts, authors and the homepage.
async function mediaUsage(id) {
  const paths = (await query('SELECT path FROM media_paths WHERE media_id = $1', [id])).rows.map((r) => r.path);
  if (!paths.length) return [];
  const likes = paths.map((p) => `%${p}%`);
  const posts = (await query(
    `SELECT id, kind, title FROM posts
     WHERE deleted_at IS NULL AND (image_url = ANY($1) OR content LIKE ANY($2) OR draft::text LIKE ANY($2))
     ORDER BY title`,
    [paths, likes],
  )).rows.map((r) => ({ label: r.title, type: r.kind, link: `/admin/${r.kind === 'article' ? 'articles' : 'pages'}/${r.id}/` }));
  const authors = (await query('SELECT id, name FROM authors WHERE photo_url = ANY($1)', [paths])).rows
    .map((r) => ({ label: r.name, type: 'author', link: `/admin/authors/${r.id}/` }));
  return [...posts, ...authors];
}

async function deleteMedia(id) {
  const { rows } = await query('DELETE FROM media WHERE id = $1 RETURNING id', [id]);
  if (rows.length) await logActivity({ query }, 'media', 'Deleted an image and all its paths', '/admin/media/');
}

// ---------- Redirects ----------

const findRedirect = async (path) => (await query('SELECT to_path FROM redirects WHERE from_path = $1', [path])).rows[0];

const listRedirects = async () => (await query('SELECT * FROM redirects ORDER BY created_at DESC')).rows;

// ---------- Settings ----------

async function getSetting(key, fallback) {
  const { rows } = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows.length ? rows[0].value : fallback;
}

const setSetting = (key, value) => query(
  `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW())
   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
  [key, JSON.stringify(value)],
);

const deleteSetting = (key) => query('DELETE FROM settings WHERE key = $1', [key]);

// ---------- Homepage ----------

const DEFAULT_HOMEPAGE = { picks: [], spotlight: null };

async function saveHomepage(body) {
  const toId = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const picks = [...new Set((body.picks || []).map(toId).filter(Boolean))].slice(0, 4);
  const value = { picks, spotlight: toId(body.spotlight) };
  await setSetting('homepage', value);
  await logActivity({ query }, 'homepage', 'Updated the homepage stories', '/admin/homepage/');
  return value;
}

// ---------- Header & footer ----------

const DEFAULT_NAVIGATION = {
  menu: navLinks.map((l) => ({ label: l.label, href: l.href, children: (l.children || []).map((c) => ({ label: c.label, href: c.href })) })),
  topbar: [],
  footerColumns: [
    {
      heading: 'Company',
      links: [
        { label: 'About Us', href: '/about/' },
        { label: 'Contact Us', href: '/contact/' },
        { label: 'Terms and Conditions', href: '/terms/' },
        { label: 'Privacy Policy', href: '/privacy/' },
      ],
    },
    {
      heading: 'Help Desk',
      links: [
        { label: 'How to Use Calculators', href: '/how-to-use/' },
        { label: 'FAQs', href: '/faqs/' },
        { label: 'Blogs', href: '/blogs/' },
      ],
    },
  ],
  bottomLinks: [
    { label: 'Privacy Policy', href: '/privacy/' },
    { label: 'Terms & Conditions', href: '/terms/' },
    { label: 'Contact Us', href: '/contact/' },
  ],
  email: 'sales@calculatorworlds.com',
  address: '',
  tagline: 'Calculator Worlds offers free online calculators, converters, & generators to simplify everyday tasks. Get fast, accurate, & reliable results with easy-to-use tools designed for students, professionals, businesses, & everyone.',
  social: { facebook: '#', twitter: '#', instagram: '#', linkedin: '#' },
};

const SOCIAL_NETWORKS = ['facebook', 'twitter', 'instagram', 'linkedin'];

function cleanNavigation(input) {
  const text = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
  const link = (l) => ({ label: text(l && l.label, 80), href: text(l && l.href, 500) });
  const links = (list) => (Array.isArray(list) ? list : []).map(link).filter((l) => l.label && l.href).slice(0, 30);
  const nav = input || {};
  const social = {};
  SOCIAL_NETWORKS.forEach((n) => { social[n] = text(nav.social && nav.social[n], 500); });
  return {
    menu: (Array.isArray(nav.menu) ? nav.menu : []).map((item) => ({ ...link(item), children: links(item && item.children) }))
      .filter((l) => l.label && l.href).slice(0, 12),
    topbar: links(nav.topbar),
    footerColumns: (Array.isArray(nav.footerColumns) ? nav.footerColumns : [])
      .map((c) => ({ heading: text(c && c.heading, 80), links: links(c && c.links) }))
      .filter((c) => c.heading || c.links.length).slice(0, 4),
    bottomLinks: links(nav.bottomLinks),
    email: text(nav.email, 200),
    address: text(nav.address, 500),
    tagline: text(nav.tagline, 600),
    social,
  };
}

const getNavigation = () => getSetting('navigation', DEFAULT_NAVIGATION);
const getNavigationDraft = async () => getSetting('navigation_draft', null);

async function saveNavigationDraft(input) {
  const nav = cleanNavigation(input);
  await setSetting('navigation_draft', nav);
  await logActivity({ query }, 'navigation', 'Saved a draft of the header & footer', '/admin/navigation/');
  return nav;
}

async function publishNavigation(input) {
  const nav = cleanNavigation(input);
  await setSetting('navigation', nav);
  await deleteSetting('navigation_draft');
  await logActivity({ query }, 'navigation', 'Published the header & footer', '/admin/navigation/');
  return nav;
}

async function discardNavigationDraft() {
  await deleteSetting('navigation_draft');
  await logActivity({ query }, 'navigation', 'Discarded unpublished header & footer changes', '/admin/navigation/');
}

module.exports = {
  discardNavigationDraft,
  listCategories,
  findCategory,
  saveCategory,
  deleteCategory,
  listAuthors,
  findAuthor,
  saveAuthor,
  deleteAuthor,
  MEDIA_TYPES,
  MAX_MEDIA_BYTES,
  uploadMedia,
  listMedia,
  findMediaFile,
  renameMedia,
  mediaUsage,
  deleteMedia,
  findRedirect,
  listRedirects,
  getSetting,
  DEFAULT_HOMEPAGE,
  saveHomepage,
  DEFAULT_NAVIGATION,
  SOCIAL_NETWORKS,
  getNavigation,
  getNavigationDraft,
  saveNavigationDraft,
  publishNavigation,
};
