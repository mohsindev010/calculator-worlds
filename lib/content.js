// Turns stored content into what the public pages show: HTML clean-up, FAQs, schema and JSON-LD.
const { renderBlocks } = require('./blocks');
const { markdownToBlocks } = require('./markdown');

const escapeHtml = (value) => String(value == null ? '' : value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const slugify = (text) => String(text || '')
  .toLowerCase()
  .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// The title is the page's H1, so headings in the body run from H2 to H4.
// Also drops scripts, styles and inline event handlers that can arrive with pasted HTML.
function normalizeHtml(html) {
  return String(html || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?(script|style|meta|link)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*javascript:[^"']*\2/gi, '$1="#"')
    .replace(/<(\/?)h1(\s[^>]*)?>/gi, '<$1h2$2>')
    .replace(/<(\/?)h[56](\s[^>]*)?>/gi, '<$1h4$2>')
    .trim();
}

// Older posts were written in Markdown; newer ones are HTML.
const legacyToHtml = (markdown) => renderBlocks(markdownToBlocks(markdown || ''));

const contentToHtml = (content, format) => (format === 'markdown' ? legacyToHtml(content) : String(content || ''));

// Adds the public page's own touches to stored HTML.
function decorateHtml(html) {
  return String(html || '')
    // A paragraph that is only bold text right before a heading becomes a small section label.
    .replace(/<p>\s*<(strong|b)>([^<]+)<\/\1>\s*<\/p>(\s*<h[2-4][\s>])/gi, '<p class="section-label">$2</p>$3')
    .replace(/<table\b/gi, '<div class="table-wrap"><table')
    .replace(/<\/table>/gi, '</table></div>')
    .replace(/<img\b(?![^>]*\bloading=)/gi, '<img loading="lazy"');
}

const plainText = (html) => html
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ')
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;|&apos;/g, "'")
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

// Takes an article's opening paragraph out of the body, to be shown under the headline instead.
// An article that opens with anything else (a heading, image or list) keeps its whole body.
function splitIntro(html) {
  const match = html.match(/^\s*<p(?:\s[^>]*)?>([\s\S]*?)<\/p>/i);
  if (!match || /^\s*<p[^>]*section-label|<(img|iframe)\b/i.test(match[0]) || !plainText(match[1])) return { intro: '', html };
  return { intro: match[1].trim(), html: html.slice(match[0].length).trimStart() };
}

// Gives every H2 and H3 an id and lists them for an article's "Jump To Section" box.
function outlineHtml(html) {
  const toc = [];
  const used = new Set();
  const withIds = html.replace(/<h([23])\b([^>]*)>([\s\S]*?)<\/h\1>/gi, (whole, level, attrs, inner) => {
    const text = plainText(inner);
    if (!text) return whole;
    const existing = (attrs.match(/\sid\s*=\s*["']([^"']+)["']/i) || [])[1];
    const stem = existing || slugify(text) || 'section';
    let id = stem;
    for (let n = 2; !existing && used.has(id); n += 1) id = `${stem}-${n}`;
    used.add(id);
    const entry = { id, text, children: [] };
    if (level === '3' && toc.length) toc[toc.length - 1].children.push(entry);
    else toc.push(entry);
    return existing ? whole : `<h${level}${attrs} id="${id}">${inner}</h${level}>`;
  });
  return { html: withIds, toc };
}

// FAQs: a question on its own line, the answer underneath, a blank line between pairs.
function parseFaqs(text) {
  const items = [];
  const problems = [];
  String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach((chunk) => {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    const question = lines[0];
    const answer = lines.slice(1).join('\n');
    if (!answer) problems.push(`"${question}" has no answer.`);
    else items.push({ question, answer });
  });
  return { items, problems };
}

const faqAnswerHtml = (answer) => answer.split('\n').map((line) => `<p>${escapeHtml(line)}</p>`).join('');

// Schema: JSON-LD pasted as JSON, or as a whole <script type="application/ld+json"> tag.
function parseSchema(text) {
  const raw = String(text || '').trim();
  if (!raw) return { items: [], error: null };
  const inner = raw.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>\s*$/i, '').trim();
  try {
    const value = JSON.parse(inner);
    const items = Array.isArray(value) ? value : [value];
    if (!items.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      return { items: [], error: 'Each schema item must be a JSON object.' };
    }
    return { items, error: null };
  } catch (err) {
    return { items: [], error: `The schema is not valid JSON: ${err.message}` };
  }
}

const hasType = (item, type) => {
  const types = [].concat(item['@type'] || []);
  if (types.includes(type)) return true;
  return [].concat(item['@graph'] || []).some((node) => node && hasType(node, type));
};

// <script> tags for JSON-LD, safe to place in the page.
const jsonLdTags = (items) => items.map((item) => (
  `<script type="application/ld+json">${JSON.stringify(item).replace(/</g, '\\u003c')}</script>`
)).join('\n');

module.exports = {
  escapeHtml,
  slugify,
  SLUG_PATTERN,
  normalizeHtml,
  legacyToHtml,
  contentToHtml,
  decorateHtml,
  outlineHtml,
  splitIntro,
  parseFaqs,
  faqAnswerHtml,
  parseSchema,
  hasType,
  jsonLdTags,
};
