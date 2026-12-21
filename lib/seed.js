// Copies the site's info pages and tool page texts into the CMS, once.
const { escapeHtml } = require('./content');
const { EMAIL, infoPages, toolContent } = require('../data/content');
const { terms, privacy } = require('../data/legal');
const { allTools } = require('../data/tools');

const withEmail = (text) => escapeHtml(text).split(EMAIL).join(`<a href="mailto:${EMAIL}">${EMAIL}</a>`);

function infoPageHtml(page) {
  const parts = [];
  if (page.updated) parts.push(`<p><em>Last updated: ${escapeHtml(page.updated)}</em></p>`);
  parts.push(`<p>${withEmail(page.body)}</p>`);
  (page.sections || []).forEach((section) => {
    parts.push(`<h2>${escapeHtml(section.heading)}</h2>`);
    (section.paragraphs || []).forEach((p) => parts.push(`<p>${withEmail(p)}</p>`));
    if (section.items) parts.push(`<ul>${section.items.map((i) => `<li>${withEmail(i)}</li>`).join('')}</ul>`);
    if (section.links) {
      parts.push(`<ul>${section.links.map((l) => `<li><a href="${escapeHtml(l.href)}" target="_blank" rel="noopener">${escapeHtml(l.label)}</a></li>`).join('')}</ul>`);
    }
  });
  return parts.join('\n');
}

const toolPageHtml = (info) => [
  '<h2>How it works</h2>',
  `<p>${escapeHtml(info.howItWorks)}</p>`,
  '<h2>Key features</h2>',
  `<ul>${info.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>`,
].join('\n');

function seedEntries() {
  const pages = {
    about: infoPages.about,
    contact: infoPages.contact,
    terms,
    privacy,
    faqs: infoPages.faqs,
    'how-to-use': infoPages['how-to-use'],
  };
  const entries = Object.keys(pages).map((slug) => ({
    kind: 'page', slug, title: pages[slug].title, content: infoPageHtml(pages[slug]),
  }));
  allTools.forEach((tool) => {
    if (toolContent[tool.slug]) {
      entries.push({ kind: 'tool', slug: tool.slug, title: tool.name, content: toolPageHtml(toolContent[tool.slug]) });
    }
  });
  return entries;
}

async function seedPages(client) {
  const done = await client.query("SELECT 1 FROM settings WHERE key = 'pages_seeded'");
  if (done.rows.length) return 0;
  let added = 0;
  for (const e of seedEntries()) {
    const { rowCount } = await client.query(
      `INSERT INTO posts (kind, slug, title, content, content_format, status, published_at)
       SELECT $1::text, $2::text, $3, $4, 'html', 'published', NOW()
       WHERE NOT EXISTS (SELECT 1 FROM posts WHERE kind = $1::text AND slug = $2::text AND deleted_at IS NULL)`,
      [e.kind, e.slug, e.title, e.content],
    );
    added += rowCount;
  }
  await client.query("INSERT INTO settings (key, value) VALUES ('pages_seeded', 'true')");
  return added;
}

module.exports = { seedPages };
