// The CMS at /admin/: sign-in, Overview, Articles, Pages, Media, Homepage, Header & footer,
// Categories and Authors. Pages are rendered on the server; the editors save through /admin/api/.
const express = require('express');
const auth = require('./auth');
const entries = require('./entries');
const store = require('./store');
const { previewEntry, toolPageContent } = require('./public');
const { formatDateTime, SITE_TIME_ZONE } = require('./time');
const { triggerRebuild, rebuildConfigured } = require('./deploy');
const { allTools } = require('../data/tools');

const { UserError } = entries;

// Rejects posts sent from other websites.
function sameOriginOnly(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  let originHost = null;
  try {
    originHost = req.headers.origin ? new URL(req.headers.origin).host : null;
  } catch (err) {
    originHost = null;
  }
  if (originHost !== host) return res.status(403).send('Request blocked.');
  return next();
}

const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const idParam = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new UserError('Not found.', 404);
  return id;
};

const SECTIONS = [
  ['overview', 'Overview', '/admin/'],
  ['articles', 'Articles', '/admin/articles/'],
  ['pages', 'Pages', '/admin/pages/'],
  ['media', 'Media', '/admin/media/'],
  ['homepage', 'Homepage', '/admin/homepage/'],
  ['navigation', 'Header & footer', '/admin/navigation/'],
  ['categories', 'Categories', '/admin/categories/'],
  ['authors', 'Authors', '/admin/authors/'],
];

// JSON for a <script type="application/json"> tag.
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

const isPublicKind = (kind) => kind === 'page' || kind === 'tool';

function createRouter() {
  const router = express.Router();

  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'SAMEORIGIN' });
    Object.assign(res.locals, {
      sections: SECTIONS, formatDateTime, jsonForScript, timeZone: SITE_TIME_ZONE, notice: req.query.notice || '',
    });
    next();
  });
  router.use(sameOriginOnly);
  router.use(express.urlencoded({ extended: false, limit: '1mb' }));
  router.use('/api', express.json({ limit: '5mb' }));

  // ---------- Sign-in ----------

  const renderLogin = (res, error, status = 200) => res.status(status).render('admin/login', {
    title: 'Sign in | CMS',
    problems: auth.configProblems(),
    error,
  });

  router.get('/login', (req, res) => {
    if (auth.hasValidSession(req)) return res.redirect('/admin/');
    return renderLogin(res, null);
  });

  router.post('/login', wrap(async (req, res) => {
    if (!auth.isConfigured()) return renderLogin(res, null, 503);
    const ip = auth.clientIp(req);
    if (await auth.isLockedOut(ip)) {
      return renderLogin(res, `Too many wrong passwords. Sign-in is paused for ${auth.LOCK_MINUTES} minutes.`, 429);
    }
    if (!auth.checkPassword(req.body.password)) {
      await auth.recordFailure(ip);
      return renderLogin(res, 'That password is not right.', 401);
    }
    await auth.clearFailures(ip);
    auth.startSession(res);
    return res.redirect('/admin/');
  }));

  router.post('/logout', (req, res) => {
    auth.endSession(res);
    res.redirect('/admin/login');
  });

  router.use((req, res, next) => {
    if (auth.hasValidSession(req)) return next();
    if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'You are signed out. Sign in again in another tab, then retry.' });
    return res.redirect('/admin/login');
  });

  const page = (res, view, section, locals) => res.render(`admin/${view}`, { section, ...locals });

  // ---------- Overview ----------

  router.get('/', wrap(async (req, res) => {
    const data = await entries.overview();
    page(res, 'overview', 'overview', {
      title: 'Overview | CMS',
      ...data,
      stateOf: entries.stateOf,
      kindLabel: entries.kindLabel,
      rebuildConfigured: rebuildConfigured(),
    });
  }));

  // ---------- Articles & pages ----------

  const listView = (section, kinds, heading) => wrap(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const rows = await entries.listEntries(kinds, q);
    page(res, 'list', section, {
      title: `${heading} | CMS`,
      heading,
      q,
      rows,
      newKind: section === 'articles' ? 'article' : 'page',
      stateOf: entries.stateOf,
      publicPath: entries.publicPath,
    });
  });
  router.get('/articles', listView('articles', ['article'], 'Articles'));
  router.get('/pages', listView('pages', ['page', 'tool'], 'Pages'));

  async function renderEditor(res, kind, row) {
    const section = kind === 'article' ? 'articles' : 'pages';
    const data = row ? entries.latestData(row) : entries.cleanData({}, kind);
    const [categories, authors, related] = await Promise.all([
      kind === 'article' ? store.listCategories() : [],
      kind === 'article' ? store.listAuthors() : [],
      entries.titlesFor(data.related_ids || []),
    ]);
    const tool = kind === 'tool' ? allTools.find((t) => t.slug === row.slug) : null;
    page(res, 'editor', section, {
      title: `${row ? row.title : `New ${entries.kindLabel(kind)}`} | CMS`,
      kind,
      tool,
      initial: {
        id: row ? row.id : null,
        kind,
        state: row ? entries.stateOf(row) : null,
        data,
        related,
        categories: categories.map((c) => ({ id: c.id, name: c.name })),
        authors: authors.map((a) => ({ id: a.id, name: a.name })),
        rebuildConfigured: rebuildConfigured(),
      },
    });
  }

  router.get('/articles/new', wrap((req, res) => renderEditor(res, 'article', null)));
  router.get('/pages/new', wrap((req, res) => renderEditor(res, 'page', null)));
  router.get(['/articles/:id', '/pages/:id'], wrap(async (req, res, next) => {
    const row = await entries.findById(idParam(req));
    const wantArticle = req.path.startsWith('/articles/');
    if (!row || (row.kind === 'article') !== wantArticle) return next();
    return renderEditor(res, row.kind, row);
  }));

  // The latest saved version in the real site template.
  router.get('/preview/:id', wrap(async (req, res, next) => {
    const row = await entries.findById(idParam(req));
    if (!row) return next();
    const view = await previewEntry(row);
    const banner = {
      preview: { editPath: entries.stateOf(row).editPath, badge: entries.stateOf(row).badge },
      nav: await store.getNavigation(),
      noindex: true,
    };
    if (view.tool) {
      const tool = allTools.find((t) => t.slug === view.tool);
      return res.render('tool', {
        title: `${tool.name} | Calculator Worlds`, tool, toolInfo: null, ...toolPageContent(view.data, tool), ...banner, currentPath: '/',
      });
    }
    return res.render(view.view, { ...view.locals, ...banner, currentPath: view.url });
  }));

  // Actions from the lists (plain forms) and the editor (JSON).
  const respond = async (req, res, row, notice) => {
    if (row && isPublicKind(row.kind) && ['published', 'unpublished', 'deleted'].includes(notice)) {
      await triggerRebuild(`${row.kind} ${notice}`);
    }
    if (req.path.startsWith('/api/')) {
      const fresh = row && await entries.findById(row.id);
      return res.json(fresh
        ? { state: entries.stateOf(fresh), data: entries.latestData(fresh), related: await entries.titlesFor(entries.latestData(fresh).related_ids || []) }
        : { deleted: true });
    }
    const back = req.get('referer') && new URL(req.get('referer')).pathname.startsWith('/admin/') ? new URL(req.get('referer')).pathname : '/admin/';
    return res.redirect(`${back}?notice=${encodeURIComponent(notice)}`);
  };

  router.post('/api/entries', wrap(async (req, res) => {
    const { kind, data, action } = req.body || {};
    const id = await entries.createEntry(kind, data);
    const row = action === 'publish' ? await entries.publish(id, data) : await entries.saveDraft(id, data);
    return respond(req, res, row, action === 'publish' ? 'published' : 'saved');
  }));
  router.post('/api/entries/:id/save', wrap(async (req, res) => respond(req, res, await entries.saveDraft(idParam(req), req.body.data), 'saved')));
  router.post('/api/entries/:id/publish', wrap(async (req, res) => respond(req, res, await entries.publish(idParam(req), req.body.data), 'published')));

  const simpleActions = {
    unpublish: [entries.unpublish, 'unpublished'],
    discard: [entries.discardDraft, 'discarded'],
    delete: [entries.removeEntry, 'deleted'],
  };
  Object.keys(simpleActions).forEach((action) => {
    const [fn, notice] = simpleActions[action];
    router.post([`/api/entries/:id/${action}`, `/entries/:id/${action}`], wrap(async (req, res) => {
      const row = await fn(idParam(req));
      if (action === 'delete') {
        if (isPublicKind(row.kind)) await triggerRebuild(`${row.kind} deleted`);
        return req.path.startsWith('/api/') ? res.json({ deleted: true }) : res.redirect(`/admin/${row.kind === 'article' ? 'articles' : 'pages'}/?notice=deleted`);
      }
      return respond(req, res, row, notice);
    }));
  });

  router.get('/api/entries/:id/revisions', wrap(async (req, res) => {
    const rows = await entries.listRevisions(idParam(req));
    res.json(rows.map((r) => ({ id: r.id, action: r.action, title: r.title, at: formatDateTime(r.created_at) })));
  }));
  router.get('/api/entries/:id/revisions/:rid', wrap(async (req, res) => {
    const rev = await entries.findRevision(idParam(req), Number(req.params.rid));
    if (!rev) throw new UserError('That version no longer exists.', 404);
    res.json({ data: rev.data, related: await entries.titlesFor(rev.data.related_ids || []) });
  }));
  router.get('/api/articles', wrap(async (req, res) => {
    res.json(await entries.searchArticles(req.query.q, Number(req.query.exclude) || 0));
  }));

  // ---------- Media ----------

  router.get('/media', wrap(async (req, res) => {
    page(res, 'media', 'media', { title: 'Media | CMS', items: await store.listMedia(), maxBytes: store.MAX_MEDIA_BYTES });
  }));
  router.get('/api/media', wrap(async (req, res) => {
    res.json((await store.listMedia()).map((m) => ({
      id: m.id, path: m.path, width: m.width, height: m.height, alt: m.alt, size: m.size,
    })));
  }));
  router.post(
    '/api/media',
    express.raw({ type: Object.keys(store.MEDIA_TYPES), limit: store.MAX_MEDIA_BYTES }),
    wrap(async (req, res) => {
      const item = await store.uploadMedia({
        bytes: Buffer.isBuffer(req.body) ? req.body : null,
        mime: String(req.headers['content-type'] || '').split(';')[0],
        name: decodeURIComponent(String(req.headers['x-file-name'] || 'image')),
        width: Number(req.headers['x-image-width']) || null,
        height: Number(req.headers['x-image-height']) || null,
        alt: decodeURIComponent(String(req.headers['x-image-alt'] || '')),
      });
      res.json({ id: item.id, path: item.path, width: item.width, height: item.height, alt: item.alt });
    }),
  );
  router.post('/api/media/:id/path', wrap(async (req, res) => {
    res.json({ path: await store.renameMedia(idParam(req), req.body.path) });
  }));
  router.get('/api/media/:id/usage', wrap(async (req, res) => res.json(await store.mediaUsage(idParam(req)))));
  router.post('/api/media/:id/delete', wrap(async (req, res) => {
    await store.deleteMedia(idParam(req));
    res.json({ deleted: true });
  }));

  // ---------- Homepage ----------

  router.get('/homepage', wrap(async (req, res) => {
    const value = await store.getSetting('homepage', store.DEFAULT_HOMEPAGE);
    page(res, 'homepage', 'homepage', {
      title: 'Homepage | CMS',
      initial: {
        picks: await entries.titlesFor(value.picks || []),
        spotlight: (await entries.titlesFor(value.spotlight ? [value.spotlight] : []))[0] || null,
        rebuildConfigured: rebuildConfigured(),
      },
    });
  }));
  router.post('/api/homepage', wrap(async (req, res) => {
    const value = await store.saveHomepage(req.body || {});
    await triggerRebuild('homepage saved');
    res.json(value);
  }));

  // ---------- Header & footer ----------

  router.get('/navigation', wrap(async (req, res) => {
    const [published, draft] = await Promise.all([store.getNavigation(), store.getNavigationDraft()]);
    page(res, 'navigation', 'navigation', {
      title: 'Header & footer | CMS',
      initial: { nav: draft || published, hasDraft: Boolean(draft), networks: store.SOCIAL_NETWORKS, rebuildConfigured: rebuildConfigured() },
    });
  }));
  router.post('/api/navigation/draft', wrap(async (req, res) => {
    res.json({ nav: await store.saveNavigationDraft(req.body.nav), hasDraft: true });
  }));
  router.post('/api/navigation/publish', wrap(async (req, res) => {
    const nav = await store.publishNavigation(req.body.nav);
    await triggerRebuild('navigation published');
    res.json({ nav, hasDraft: false });
  }));
  router.post('/api/navigation/discard', wrap(async (req, res) => {
    await store.discardNavigationDraft();
    res.json({ nav: await store.getNavigation(), hasDraft: false });
  }));

  // ---------- Categories & authors ----------

  const simpleEditor = ({ section, label, list, find, save, remove, view }) => {
    router.get(`/${section}`, wrap(async (req, res) => {
      page(res, `${view}-list`, section, { title: `${label} | CMS`, rows: await list() });
    }));
    router.get([`/${section}/new`, `/${section}/:id`], wrap(async (req, res, next) => {
      const item = req.params.id ? await find(idParam(req)) : {};
      if (!item) return next();
      return page(res, view, section, { title: `${item.name || `New ${label.toLowerCase().replace(/ies$/, 'y').replace(/s$/, '')}`} | CMS`, item, error: null });
    }));
    router.post([`/${section}/new`, `/${section}/:id`], wrap(async (req, res) => {
      const id = req.params.id ? idParam(req) : null;
      try {
        const saved = await save(id, req.body);
        res.redirect(`/admin/${section}/${saved.id}/?notice=saved`);
      } catch (err) {
        if (!(err instanceof UserError)) throw err;
        res.status(400);
        page(res, view, section, { title: `${label} | CMS`, item: { ...req.body, id }, error: err.message });
      }
    }));
    router.post(`/${section}/:id/delete`, wrap(async (req, res) => {
      await remove(idParam(req));
      res.redirect(`/admin/${section}/?notice=deleted`);
    }));
  };
  simpleEditor({
    section: 'categories', label: 'Categories', list: store.listCategories, find: store.findCategory, save: store.saveCategory, remove: store.deleteCategory, view: 'category',
  });
  simpleEditor({
    section: 'authors', label: 'Authors', list: store.listAuthors, find: store.findAuthor, save: store.saveAuthor, remove: store.deleteAuthor, view: 'author',
  });

  // ---------- Errors ----------

  router.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found.' });
    return res.status(404).render('admin/message', { title: 'Not found | CMS', section: '', heading: 'Not found', message: 'This item does not exist or was deleted.' });
  });

  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    const status = err instanceof UserError ? err.status : (err.status || err.statusCode || 500);
    let message = err instanceof UserError ? err.message : 'Something went wrong. Please try again.';
    if (err.type === 'entity.too.large') message = 'That file or text is too large.';
    if (status >= 500) console.error(err);
    if (req.path.startsWith('/api/')) return res.status(status).json({ error: message });
    return res.status(status).render('admin/message', { title: 'Problem | CMS', section: '', heading: 'Something went wrong', message });
  });

  return router;
}

module.exports = { createRouter };
