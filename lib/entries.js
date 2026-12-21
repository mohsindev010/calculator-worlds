// Articles, pages and tool pages ("entries"): drafts, publishing, scheduling, redirects and history.
//
// The posts row holds the public version. While a published entry has unsaved-to-the-site edits,
// they sit in `draft` (JSON) and the public page doesn't change until they are published.
const { query, transaction } = require('./db');
const {
  SLUG_PATTERN, slugify, normalizeHtml, legacyToHtml, parseSchema,
} = require('./content');
const { toLocalInput, fromLocalInput } = require('./time');
const { allTools } = require('../data/tools');

const KINDS = ['article', 'page', 'tool'];
const UNIQUE_VIOLATION = '23505';

// Addresses the site already uses, so a page can't take them.
const RESERVED_PAGE_SLUGS = new Set([
  'admin', 'blogs', 'media', 'search', 'tools', 'tool', 'calculators', 'generators', 'converters',
  'css', 'js', 'img', 'api', 'admin', '404',
]);

class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const publicPath = (kind, slug) => {
  if (kind === 'article') return `/blogs/${slug}/`;
  if (kind === 'tool') return `/tool/${slug}/`;
  return `/${slug}/`;
};

const kindLabel = (kind) => ({ article: 'article', page: 'page', tool: 'tool page' }[kind] || 'entry');

// ---------- Editor data ----------

const toInt = (value) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const toTags = (value) => {
  const list = Array.isArray(value) ? value : String(value || '').split(',');
  const seen = new Set();
  return list.map((t) => String(t).trim().replace(/\s+/g, ' ')).filter((t) => {
    const key = t.toLowerCase();
    if (!t || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 20);
};

// Cleans what the editor sent into the values we store.
function cleanData(input, kind, fixedSlug) {
  const d = input || {};
  const imageUrl = String(d.image_url || '').trim();
  const related = Array.isArray(d.related_ids)
    ? [...new Set(d.related_ids.map(toInt).filter(Boolean))].slice(0, 3)
    : null;
  return {
    title: String(d.title || '').trim(),
    slug: kind === 'tool' ? fixedSlug : String(d.slug || '').trim().toLowerCase(),
    description: String(d.description || '').trim(),
    content: normalizeHtml(d.content),
    image_url: imageUrl || null,
    image_alt: imageUrl ? String(d.image_alt || '').trim() : '',
    image_width: imageUrl ? toInt(d.image_width) : null,
    image_height: imageUrl ? toInt(d.image_height) : null,
    publish_at: kind === 'article' ? String(d.publish_at || '') : '',
    category_id: kind === 'article' ? toInt(d.category_id) : null,
    author_id: kind === 'article' ? toInt(d.author_id) : null,
    tags: kind === 'article' ? toTags(d.tags) : [],
    related_ids: kind === 'article' ? related : null,
    seo_title: String(d.seo_title || '').trim(),
    canonical_url: String(d.canonical_url || '').trim(),
    noindex: Boolean(d.noindex),
    schema_json: String(d.schema_json || '').trim(),
    faqs: String(d.faqs || '').replace(/\r\n?/g, '\n').trim(),
  };
}

function validate(data, kind, { publishing }) {
  if (!data.title) throw new UserError('Please add a title.');
  if (!data.slug) data.slug = slugify(data.title);
  if (!SLUG_PATTERN.test(data.slug)) throw new UserError('The URL can only use lowercase letters, numbers and single hyphens.');
  if (kind === 'page' && RESERVED_PAGE_SLUGS.has(data.slug)) throw new UserError(`The site already uses /${data.slug}/. Choose another URL.`);
  if (data.canonical_url && !/^https?:\/\/\S+$/i.test(data.canonical_url)) throw new UserError('The canonical URL must start with https://');
  if (data.publish_at && !fromLocalInput(data.publish_at)) throw new UserError('The publish date is not a valid date and time.');
  if (publishing) {
    const { error } = parseSchema(data.schema_json);
    if (error) throw new UserError(`Fix the Schema tab before publishing. ${error}`);
  }
  return data;
}

// The stored columns as editor data.
function fromRow(row) {
  return {
    title: row.title,
    slug: row.slug,
    description: row.description,
    content: row.content_format === 'markdown' ? legacyToHtml(row.content) : row.content,
    image_url: row.image_url,
    image_alt: row.image_alt,
    image_width: row.image_width,
    image_height: row.image_height,
    publish_at: toLocalInput(row.published_at),
    category_id: row.category_id,
    author_id: row.author_id,
    tags: row.tags || [],
    related_ids: row.related_ids,
    seo_title: row.seo_title,
    canonical_url: row.canonical_url,
    noindex: row.noindex,
    schema_json: row.schema_json,
    faqs: row.faqs,
  };
}

// The latest saved version: the unpublished draft if there is one.
const latestData = (row) => ({ ...fromRow(row), ...(row.draft || {}) });

function stateOf(row) {
  const published = row.status === 'published';
  const scheduled = published && row.published_at && new Date(row.published_at) > new Date();
  const hasDraft = Boolean(row.draft);
  let badge = 'Draft';
  if (scheduled) badge = 'Scheduled';
  else if (published) badge = 'Published';
  if (published && hasDraft) badge += ' · unpublished changes';
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    published,
    scheduled: Boolean(scheduled),
    hasDraft,
    badge,
    publishedAt: row.published_at,
    updatedAt: row.updated_at,
    createdAt: row.created_at,
    livePath: published && !scheduled ? publicPath(row.kind, row.slug) : null,
    previewPath: `/admin/preview/${row.id}/`,
    editPath: `/admin/${row.kind === 'article' ? 'articles' : 'pages'}/${row.id}/`,
  };
}

// ---------- Reading ----------

const findById = async (id) => (await query('SELECT * FROM posts WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];

async function listEntries(kinds, search) {
  const params = [kinds];
  let filter = '';
  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    filter = 'AND (lower(title) LIKE $2 OR slug LIKE $2)';
  }
  const { rows } = await query(
    `SELECT * FROM posts WHERE kind = ANY($1) AND deleted_at IS NULL ${filter}
     ORDER BY created_at DESC, published_at DESC NULLS LAST, id DESC`,
    params,
  );
  return rows;
}

// For pickers (related stories, homepage): published articles by title or URL.
async function searchArticles(term, excludeId) {
  const like = `%${String(term || '').toLowerCase()}%`;
  const { rows } = await query(
    `SELECT id, title, slug, status, published_at FROM posts
     WHERE kind = 'article' AND deleted_at IS NULL AND status = 'published' AND id <> $2
       AND (lower(title) LIKE $1 OR slug LIKE $1)
     ORDER BY published_at DESC NULLS LAST LIMIT 12`,
    [like, excludeId || 0],
  );
  return rows.map((r) => ({ id: r.id, title: r.title, path: publicPath('article', r.slug) }));
}

async function titlesFor(ids) {
  if (!ids || !ids.length) return [];
  const { rows } = await query("SELECT id, title, slug FROM posts WHERE id = ANY($1) AND kind = 'article' AND deleted_at IS NULL", [ids]);
  const byId = new Map(rows.map((r) => [r.id, { id: r.id, title: r.title, path: publicPath('article', r.slug) }]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

async function listRevisions(postId) {
  const { rows } = await query(
    'SELECT id, action, created_at, data->>\'title\' AS title FROM revisions WHERE post_id = $1 ORDER BY created_at DESC, id DESC LIMIT 100',
    [postId],
  );
  return rows;
}

const findRevision = async (postId, revisionId) => (await query(
  'SELECT * FROM revisions WHERE post_id = $1 AND id = $2',
  [postId, revisionId],
)).rows[0];

// ---------- Writing ----------

const logActivity = (db, action, summary, link = '') => db.query(
  'INSERT INTO activity (action, summary, link) VALUES ($1, $2, $3)',
  [action, summary, link],
);

const addRevision = (db, postId, action, data) => db.query(
  'INSERT INTO revisions (post_id, action, data) VALUES ($1, $2, $3)',
  [postId, action, data],
);

const COLUMN_FIELDS = [
  'title', 'slug', 'description', 'content', 'image_url', 'image_alt', 'image_width', 'image_height',
  'category_id', 'author_id', 'tags', 'related_ids', 'seo_title', 'canonical_url', 'noindex', 'schema_json', 'faqs',
];

async function writeColumns(db, id, data, extraSql = '', extraParams = []) {
  const sets = COLUMN_FIELDS.map((f, i) => `${f} = $${i + 2}`);
  const params = [id, ...COLUMN_FIELDS.map((f) => data[f]), ...extraParams];
  const { rows } = await db.query(
    `UPDATE posts SET ${sets.join(', ')}, content_format = 'html', updated_at = NOW() ${extraSql}
     WHERE id = $1 RETURNING *`,
    params,
  );
  return rows[0];
}

async function lockRow(db, id) {
  const { rows } = await db.query('SELECT * FROM posts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id]);
  if (!rows[0]) throw new UserError('This entry no longer exists.', 404);
  return rows[0];
}

async function ensureSlugFree(db, row, slug) {
  const { rows } = await db.query(
    'SELECT title FROM posts WHERE kind = $1 AND slug = $2 AND id <> $3 AND deleted_at IS NULL',
    [row.kind, slug, row.id],
  );
  if (rows[0]) throw new UserError(`"${rows[0].title}" already uses the URL ${publicPath(row.kind, slug)}`);
}

function friendly(err) {
  if (err.code === UNIQUE_VIOLATION) return new UserError('Another entry already uses this URL.');
  return err;
}

const withTx = (fn) => transaction(fn).catch((err) => { throw friendly(err); });

async function createEntry(kind, input) {
  if (!['article', 'page'].includes(kind)) throw new UserError('Unknown entry type.');
  const data = validate(cleanData(input, kind), kind, { publishing: false });
  return withTx(async (db) => {
    await ensureSlugFree(db, { kind, id: 0 }, data.slug);
    const { rows } = await db.query(
      "INSERT INTO posts (kind, slug, title, content_format, status) VALUES ($1, $2, $3, 'html', 'draft') RETURNING id",
      [kind, data.slug, data.title],
    );
    return rows[0].id;
  });
}

async function saveDraft(id, input) {
  return withTx(async (db) => {
    const row = await lockRow(db, id);
    const data = validate(cleanData(input, row.kind, row.slug), row.kind, { publishing: false });
    await ensureSlugFree(db, row, data.slug);
    let saved;
    if (row.status === 'published') {
      // The public page stays as it is until "Publish changes".
      saved = (await db.query('UPDATE posts SET draft = $2, updated_at = NOW() WHERE id = $1 RETURNING *', [id, data])).rows[0];
    } else {
      const publishAt = fromLocalInput(data.publish_at);
      saved = await writeColumns(db, id, data, ', published_at = $19, draft = NULL', [publishAt]);
    }
    await addRevision(db, id, 'Saved draft', data);
    await logActivity(db, 'draft', `Saved a draft of the ${kindLabel(row.kind)} "${data.title}"`, stateOf(saved).editPath);
    return saved;
  });
}

async function addRedirect(db, fromPath, toPath) {
  if (fromPath === toPath) return;
  await db.query('DELETE FROM redirects WHERE from_path = $1', [toPath]);
  await db.query('UPDATE redirects SET to_path = $2 WHERE to_path = $1', [fromPath, toPath]);
  await db.query(
    `INSERT INTO redirects (from_path, to_path) VALUES ($1, $2)
     ON CONFLICT (from_path) DO UPDATE SET to_path = EXCLUDED.to_path, created_at = NOW()`,
    [fromPath, toPath],
  );
}

async function publish(id, input) {
  return withTx(async (db) => {
    const row = await lockRow(db, id);
    const data = validate(cleanData(input, row.kind, row.slug), row.kind, { publishing: true });
    await ensureSlugFree(db, row, data.slug);
    const chosen = fromLocalInput(data.publish_at);
    const publishAt = chosen || row.published_at || new Date();
    const wasLive = row.status === 'published' && row.published_at && new Date(row.published_at) <= new Date();
    if (wasLive && row.slug !== data.slug) {
      await addRedirect(db, publicPath(row.kind, row.slug), publicPath(row.kind, data.slug));
    }
    // A page published at an address that used to redirect takes the address back.
    await db.query('DELETE FROM redirects WHERE from_path = $1', [publicPath(row.kind, data.slug)]);
    const saved = await writeColumns(db, id, data, ", status = 'published', published_at = $19, draft = NULL", [publishAt]);
    const state = stateOf(saved);
    await addRevision(db, id, state.scheduled ? 'Scheduled' : 'Published', { ...data, publish_at: toLocalInput(publishAt) });
    await logActivity(
      db,
      state.scheduled ? 'scheduled' : 'published',
      `${state.scheduled ? 'Scheduled' : 'Published'} the ${kindLabel(row.kind)} "${data.title}"`,
      state.editPath,
    );
    return saved;
  });
}

async function unpublish(id) {
  return withTx(async (db) => {
    const row = await lockRow(db, id);
    if (row.status !== 'published') return row;
    // Any unpublished changes become the draft.
    const data = latestData(row);
    const saved = await writeColumns(db, id, data, ", status = 'draft', draft = NULL");
    await logActivity(db, 'unpublished', `Unpublished the ${kindLabel(row.kind)} "${row.title}"`, stateOf(saved).editPath);
    return saved;
  });
}

async function discardDraft(id) {
  return withTx(async (db) => {
    const row = await lockRow(db, id);
    if (!row.draft) return row;
    const saved = (await db.query('UPDATE posts SET draft = NULL, updated_at = NOW() WHERE id = $1 RETURNING *', [id])).rows[0];
    await logActivity(db, 'discarded', `Discarded unpublished changes to "${row.title}"`, stateOf(saved).editPath);
    return saved;
  });
}

async function removeEntry(id) {
  return withTx(async (db) => {
    const row = await lockRow(db, id);
    if (row.kind === 'tool') throw new UserError('Tool pages belong to a calculator and can only be unpublished.');
    await db.query('UPDATE posts SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1', [id]);
    await logActivity(db, 'deleted', `Deleted the ${kindLabel(row.kind)} "${row.title}"`);
    return row;
  });
}

// ---------- Overview ----------

async function overview() {
  const [drafts, scheduled, activity, counts] = await Promise.all([
    query(`SELECT * FROM posts WHERE deleted_at IS NULL AND (status = 'draft' OR draft IS NOT NULL)
           ORDER BY updated_at DESC LIMIT 20`),
    query(`SELECT * FROM posts WHERE deleted_at IS NULL AND status = 'published' AND published_at > NOW()
           ORDER BY published_at ASC LIMIT 20`),
    query('SELECT * FROM activity ORDER BY created_at DESC, id DESC LIMIT 15'),
    query(`SELECT kind, count(*)::int AS n FROM posts WHERE deleted_at IS NULL GROUP BY kind
           UNION ALL SELECT 'media', count(*)::int FROM media`),
  ]);
  return {
    drafts: drafts.rows,
    scheduled: scheduled.rows,
    activity: activity.rows,
    counts: Object.fromEntries(counts.rows.map((r) => [r.kind, r.n])),
  };
}

const toolName = (slug) => (allTools.find((t) => t.slug === slug) || {}).name || slug;

module.exports = {
  KINDS,
  UserError,
  publicPath,
  kindLabel,
  cleanData,
  fromRow,
  latestData,
  stateOf,
  findById,
  listEntries,
  searchArticles,
  titlesFor,
  listRevisions,
  findRevision,
  logActivity,
  createEntry,
  saveDraft,
  publish,
  unpublish,
  discardDraft,
  removeEntry,
  overview,
  toolName,
};
