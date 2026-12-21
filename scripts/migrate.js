// `npm run db:migrate`: adds the CMS tables and columns. Safe to run more than once.
// Existing posts keep their content; the site's info pages and tool page texts are copied in once.
const { query, transaction, close } = require('../lib/db');
const { seedPages } = require('../lib/seed');

const STEPS = `
  CREATE TABLE IF NOT EXISTS posts (
    id           SERIAL PRIMARY KEY,
    slug         TEXT NOT NULL,
    title        TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    content      TEXT NOT NULL DEFAULT '',
    image_url    TEXT,
    image_alt    TEXT NOT NULL DEFAULT '',
    image_width  INTEGER,
    image_height INTEGER,
    status       TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    published_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS login_attempts (
    ip              TEXT PRIMARY KEY,
    failures        INTEGER NOT NULL,
    first_failed_at TIMESTAMPTZ NOT NULL
  );

  CREATE TABLE IF NOT EXISTS categories (
    id              SERIAL PRIMARY KEY,
    slug            TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    seo_title       TEXT NOT NULL DEFAULT '',
    seo_description TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS authors (
    id         SERIAL PRIMARY KEY,
    slug       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    role       TEXT NOT NULL DEFAULT '',
    bio        TEXT NOT NULL DEFAULT '',
    photo_url  TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  ALTER TABLE posts ADD COLUMN IF NOT EXISTS kind           TEXT NOT NULL DEFAULT 'article';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS content_format TEXT NOT NULL DEFAULT 'markdown';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS seo_title      TEXT NOT NULL DEFAULT '';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS canonical_url  TEXT NOT NULL DEFAULT '';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS noindex        BOOLEAN NOT NULL DEFAULT FALSE;
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS schema_json    TEXT NOT NULL DEFAULT '';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS faqs           TEXT NOT NULL DEFAULT '';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS related_ids    INTEGER[];
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags           TEXT[] NOT NULL DEFAULT '{}';
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS category_id    INTEGER REFERENCES categories(id) ON DELETE SET NULL;
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS author_id      INTEGER REFERENCES authors(id) ON DELETE SET NULL;
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS draft          JSONB;
  ALTER TABLE posts ADD COLUMN IF NOT EXISTS deleted_at     TIMESTAMPTZ;

  -- A deleted entry's address can be reused, and articles and pages have separate addresses.
  ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_slug_key;
  CREATE UNIQUE INDEX IF NOT EXISTS posts_kind_slug_live ON posts (kind, slug) WHERE deleted_at IS NULL;
  CREATE INDEX IF NOT EXISTS posts_public ON posts (kind, status, published_at DESC) WHERE deleted_at IS NULL;

  CREATE TABLE IF NOT EXISTS revisions (
    id         SERIAL PRIMARY KEY,
    post_id    INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    action     TEXT NOT NULL,
    data       JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS revisions_post ON revisions (post_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS media (
    id         SERIAL PRIMARY KEY,
    mime       TEXT NOT NULL,
    bytes      BYTEA NOT NULL,
    size       INTEGER NOT NULL,
    width      INTEGER,
    height     INTEGER,
    alt        TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS media_paths (
    path       TEXT PRIMARY KEY,
    media_id   INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
  );
  CREATE INDEX IF NOT EXISTS media_paths_media ON media_paths (media_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS redirects (
    from_path  TEXT PRIMARY KEY,
    to_path    TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  CREATE TABLE IF NOT EXISTS activity (
    id         SERIAL PRIMARY KEY,
    action     TEXT NOT NULL,
    summary    TEXT NOT NULL,
    link       TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
`;

async function main() {
  await query(STEPS);
  const seeded = await transaction(seedPages);
  console.log('CMS tables are ready.');
  if (seeded) console.log(`Added ${seeded} site pages to the CMS.`);
}

main()
  .catch((err) => {
    console.error(`Migration failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(close);
