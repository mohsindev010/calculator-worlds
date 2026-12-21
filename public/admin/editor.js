// The article / page editor.
(function () {
  'use strict';

  const { esc, api, toast, pickImage, articlePicker, renderPicked } = window.CMS;
  const initial = JSON.parse(document.getElementById('initial').textContent);
  const form = document.getElementById('editor');
  const $ = (sel) => form.querySelector(sel);
  const field = (name) => form.elements[name];

  let id = initial.id;
  const { kind } = initial;
  let state = initial.state;
  let image = { url: null, width: null, height: null };
  let related = initial.related || [];
  let relatedMode = 'auto';
  let dirty = false;
  let busy = false;

  // ---------- The visual editor ----------

  const visual = document.getElementById('visual');
  const source = document.getElementById('source');
  const htmlToggle = document.getElementById('htmlToggle');
  const toolbar = document.getElementById('toolbar');
  let htmlMode = false;

  // What the visual editor can show without losing anything.
  const ALLOWED = {
    P: [], H2: [], H3: [], H4: [], STRONG: [], B: [], EM: [], I: [], U: [], S: [], STRIKE: [], BR: [], HR: [],
    A: ['href', 'target', 'rel', 'title'],
    UL: [], OL: ['start'], LI: [], BLOCKQUOTE: [],
    TABLE: [], THEAD: [], TBODY: [], TR: [], TH: ['colspan', 'rowspan'], TD: ['colspan', 'rowspan'],
    IMG: ['src', 'alt', 'width', 'height', 'loading', 'title'],
    FIGURE: [], FIGCAPTION: [],
    DIV: ['class', 'contenteditable'],
    IFRAME: ['src', 'width', 'height', 'allow', 'allowfullscreen', 'loading', 'title', 'referrerpolicy', 'frameborder'],
  };

  const parse = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html;
    return t.content;
  };

  function canShowVisually(html) {
    const root = parse(html);
    return [...root.querySelectorAll('*')].every((el) => {
      const allowed = ALLOWED[el.tagName];
      if (!allowed) return false;
      if (el.tagName === 'DIV' && el.className !== 'embed') return false;
      if (el.tagName === 'IFRAME' && !(el.parentElement && el.parentElement.className === 'embed')) return false;
      return [...el.attributes].every((a) => allowed.includes(a.name));
    });
  }

  const RENAME = { B: 'strong', I: 'em', STRIKE: 's', H1: 'h2', H5: 'h4', H6: 'h4' };

  function renameTag(el, tag) {
    const next = document.createElement(tag);
    [...el.attributes].forEach((a) => next.setAttribute(a.name, a.value));
    while (el.firstChild) next.appendChild(el.firstChild);
    el.replaceWith(next);
    return next;
  }

  // Tidies HTML coming out of the editor (or pasted in): standard tags, no styling or editor-only attributes.
  function tidy(html, { strict } = {}) {
    const root = parse(html);
    root.querySelectorAll('script,style,meta,link,title,o\\:p').forEach((el) => el.remove());
    [...root.querySelectorAll('*')].reverse().forEach((el) => {
      let node = el;
      if (RENAME[node.tagName]) node = renameTag(node, RENAME[node.tagName]);
      node.removeAttribute('contenteditable');
      node.removeAttribute('style');
      if (!strict) return;
      const allowed = ALLOWED[node.tagName];
      if (!allowed || (node.tagName === 'DIV' && node.className !== 'embed')) {
        // Unknown wrappers (span, font, div...) are dropped but their text is kept.
        const block = /^(DIV|SECTION|ARTICLE|HEADER|FOOTER|MAIN)$/.test(node.tagName);
        if (block && node.textContent.trim()) {
          const p = document.createElement('p');
          while (node.firstChild) p.appendChild(node.firstChild);
          node.replaceWith(p);
        } else {
          node.replaceWith(...node.childNodes);
        }
        return;
      }
      [...node.attributes].forEach((a) => { if (!allowed.includes(a.name)) node.removeAttribute(a.name); });
    });
    // Paragraphs nested inside paragraphs after unwrapping are flattened.
    root.querySelectorAll('p p').forEach((p) => p.replaceWith(...p.childNodes));
    const div = document.createElement('div');
    div.appendChild(root);
    return div.innerHTML
      .replace(/<p>(\s|&nbsp;|<br>)*<\/p>/g, '')
      // Browsers leave non-breaking spaces where formatting was switched on or off.
      .replace(/&nbsp;(?=[^\s<&])|(?<=[^\s>;])&nbsp;/g, ' ')
      .replace(/(<\/(p|h2|h3|h4|ul|ol|blockquote|table|figure|div)>)(?!\n)/g, '$1\n')
      .replace(/(<hr>)(?!\n)/g, '$1\n')
      .trim();
  }

  const markEmbeds = () => visual.querySelectorAll('.embed').forEach((d) => d.setAttribute('contenteditable', 'false'));

  function setContent(html, { forceHtml } = {}) {
    const value = html || '';
    const visualOk = canShowVisually(value);
    document.getElementById('htmlNotice').hidden = visualOk || !value;
    if (forceHtml || !visualOk) {
      setHtmlMode(true, value);
    } else {
      setHtmlMode(false);
      visual.innerHTML = value || '<p><br></p>';
      markEmbeds();
    }
  }

  const getContent = () => (htmlMode ? source.value.trim() : tidy(visual.innerHTML));

  function setHtmlMode(on, value) {
    htmlMode = on;
    if (on) source.value = value !== undefined ? value : tidy(visual.innerHTML);
    source.hidden = !on;
    visual.hidden = on;
    htmlToggle.setAttribute('aria-pressed', String(on));
    toolbar.querySelectorAll('button:not(#htmlToggle), select').forEach((b) => { b.disabled = on; });
  }

  htmlToggle.addEventListener('click', () => {
    if (!htmlMode) return setHtmlMode(true);
    const html = source.value.trim();
    if (!canShowVisually(html)) {
      toast("This HTML has formatting the visual editor can't show. Keep editing it here, or remove that formatting first.", 'error');
      return undefined;
    }
    document.getElementById('htmlNotice').hidden = true;
    setHtmlMode(false);
    visual.innerHTML = html || '<p><br></p>';
    markEmbeds();
    return undefined;
  });

  document.execCommand('defaultParagraphSeparator', false, 'p');

  function embedFor(url) {
    const raw = url.trim();
    const iframeSrc = raw.match(/<iframe[^>]+src=["']([^"']+)["']/i);
    const u = iframeSrc ? iframeSrc[1] : raw;
    let m = u.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/);
    if (m) return { src: `https://www.youtube-nocookie.com/embed/${m[1]}`, title: 'YouTube video' };
    m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return { src: `https://player.vimeo.com/video/${m[1]}`, title: 'Vimeo video' };
    if (/google\.[a-z.]+\/maps\/embed/.test(u)) return { src: u, title: 'Google Map' };
    if (/google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/.test(u)) {
      let q = '';
      try {
        const parsed = new URL(u);
        q = parsed.searchParams.get('q') || '';
        if (!q) {
          const place = parsed.pathname.match(/\/place\/([^/]+)/);
          const at = parsed.pathname.match(/@(-?[\d.]+,-?[\d.]+)/);
          q = place ? decodeURIComponent(place[1].replace(/\+/g, ' ')) : (at ? at[1] : '');
        }
      } catch (err) { q = ''; }
      if (q) return { src: `https://maps.google.com/maps?q=${encodeURIComponent(q)}&output=embed`, title: 'Google Map' };
      return null;
    }
    return null;
  }

  function insertHtml(html) {
    visual.focus();
    document.execCommand('insertHTML', false, html);
    markEmbeds();
    setDirty();
  }

  let savedRange = null;
  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel.rangeCount && visual.contains(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange();
  };
  const restoreSelection = () => {
    visual.focus();
    if (!savedRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  };
  visual.addEventListener('keyup', saveSelection);
  visual.addEventListener('mouseup', saveSelection);
  visual.addEventListener('blur', saveSelection);

  async function runCommand(cmd, value) {
    if (htmlMode) return;
    restoreSelection();
    switch (cmd) {
      case 'formatBlock': {
        const current = (document.queryCommandValue('formatBlock') || '').toLowerCase();
        document.execCommand('formatBlock', false, current === value ? 'p' : value);
        break;
      }
      case 'link': {
        const existing = window.getSelection().anchorNode && window.getSelection().anchorNode.parentElement.closest('a');
        const url = window.prompt('Link address (leave empty to remove the link):', existing ? existing.getAttribute('href') : 'https://');
        if (url === null) return;
        restoreSelection();
        if (!url.trim()) {
          document.execCommand('unlink');
        } else if (window.getSelection().isCollapsed && !existing) {
          insertHtml(`<a href="${esc(url.trim())}">${esc(url.trim())}</a>`);
        } else {
          document.execCommand('createLink', false, url.trim());
        }
        break;
      }
      case 'table': {
        const cols = 3;
        const head = `<tr>${'<th>Heading</th>'.repeat(cols)}</tr>`;
        const row = `<tr>${'<td><br></td>'.repeat(cols)}</tr>`;
        insertHtml(`<table><thead>${head}</thead><tbody>${row}${row}</tbody></table><p><br></p>`);
        break;
      }
      case 'image': {
        const picked = await pickImage();
        if (!picked) return;
        const alt = window.prompt('Alt text (describe the image for screen readers):', picked.alt || '');
        restoreSelection();
        const size = picked.width && picked.height ? ` width="${picked.width}" height="${picked.height}"` : '';
        insertHtml(`<img src="${esc(picked.path)}" alt="${esc(alt || '')}"${size}><p><br></p>`);
        break;
      }
      case 'embed': {
        const url = window.prompt('Paste a YouTube, Vimeo or Google Maps link (or its embed code):');
        if (!url) return;
        const embed = embedFor(url);
        if (!embed) {
          toast('That link is not from YouTube, Vimeo or Google Maps.', 'error');
          return;
        }
        restoreSelection();
        insertHtml(`<div class="embed"><iframe src="${esc(embed.src)}" title="${embed.title}" loading="lazy" allowfullscreen allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin"></iframe></div><p><br></p>`);
        break;
      }
      default:
        document.execCommand(cmd, false, value || null);
    }
    setDirty();
    updateToolbar();
  }

  toolbar.addEventListener('mousedown', (e) => {
    // Keep the text selection when pressing a toolbar button.
    if (e.target.closest('button')) e.preventDefault();
  });
  toolbar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cmd]');
    if (btn) runCommand(btn.dataset.cmd, btn.dataset.value);
  });
  const blockSelect = toolbar.querySelector('[data-block]');
  blockSelect.addEventListener('change', () => {
    restoreSelection();
    document.execCommand('formatBlock', false, blockSelect.value);
    setDirty();
  });

  function updateToolbar() {
    if (htmlMode || !visual.contains(document.getSelection().anchorNode)) return;
    const block = (document.queryCommandValue('formatBlock') || 'p').toLowerCase();
    blockSelect.value = ['h2', 'h3', 'h4'].includes(block) ? block : 'p';
    toolbar.querySelectorAll('button[data-cmd]').forEach((b) => {
      let on = false;
      if (b.dataset.cmd === 'formatBlock') on = block === b.dataset.value;
      else if (['bold', 'italic', 'underline', 'strikeThrough', 'insertUnorderedList', 'insertOrderedList'].includes(b.dataset.cmd)) {
        try { on = document.queryCommandState(b.dataset.cmd); } catch (err) { on = false; }
      }
      b.classList.toggle('is-on', on);
    });
  }
  document.addEventListener('selectionchange', updateToolbar);

  // Pasted content: keep the structure, drop the styling. A pasted H1 becomes H2; H5/H6 become H4.
  visual.addEventListener('paste', (e) => {
    const html = e.clipboardData.getData('text/html');
    const text = e.clipboardData.getData('text/plain');
    e.preventDefault();
    if (html) {
      insertHtml(tidy(html.replace(/<!--[\s\S]*?-->/g, ''), { strict: true }));
    } else if (text) {
      const paras = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
      insertHtml(paras);
    }
  });

  visual.addEventListener('input', setDirty);
  source.addEventListener('input', setDirty);

  // ---------- Tabs ----------

  const tabs = form.querySelectorAll('[role=tab]');
  tabs.forEach((tab) => tab.addEventListener('click', () => {
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
    form.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== tab.dataset.tab; });
    if (tab.dataset.tab === 'history') loadHistory();
  }));

  // ---------- Fields ----------

  if (field('category_id')) {
    initial.categories.forEach((c) => field('category_id').insertAdjacentHTML('beforeend', `<option value="${c.id}">${esc(c.name)}</option>`));
    initial.authors.forEach((a) => field('author_id').insertAdjacentHTML('beforeend', `<option value="${a.id}">${esc(a.name)}</option>`));
  }

  function setImage(next) {
    image = next;
    const preview = document.getElementById('imagePreview');
    if (!preview) return;
    preview.hidden = !image.url;
    if (image.url) preview.src = image.url;
    document.getElementById('imageRemove').hidden = !image.url;
  }

  function fill(data, relatedItems) {
    field('title').value = data.title || '';
    field('slug').value = data.slug || '';
    field('description').value = data.description || '';
    field('seo_title').value = data.seo_title || '';
    field('canonical_url').value = data.canonical_url || '';
    field('noindex').checked = Boolean(data.noindex);
    field('schema_json').value = data.schema_json || '';
    field('faqs').value = data.faqs || '';
    if (field('image_alt')) field('image_alt').value = data.image_alt || '';
    setImage({ url: data.image_url || null, width: data.image_width || null, height: data.image_height || null });
    if (kind === 'article') {
      field('publish_at').value = data.publish_at || '';
      field('category_id').value = data.category_id || '';
      field('author_id').value = data.author_id || '';
      field('tags').value = (data.tags || []).join(', ');
      relatedMode = Array.isArray(data.related_ids) ? 'manual' : 'auto';
      related = relatedItems || [];
      form.querySelector(`[name=related_mode][value=${relatedMode}]`).checked = true;
      drawRelated();
    }
    setContent(data.content || '');
    refreshChecks();
  }

  function collect() {
    const data = {
      title: field('title').value,
      slug: field('slug').value,
      description: field('description').value,
      content: getContent(),
      seo_title: field('seo_title').value,
      canonical_url: field('canonical_url').value,
      noindex: field('noindex').checked,
      schema_json: field('schema_json').value,
      faqs: field('faqs').value,
      image_url: image.url,
      image_width: image.width,
      image_height: image.height,
      image_alt: field('image_alt') ? field('image_alt').value : '',
    };
    if (kind === 'article') {
      Object.assign(data, {
        publish_at: field('publish_at').value,
        category_id: field('category_id').value || null,
        author_id: field('author_id').value || null,
        tags: field('tags').value,
        related_ids: relatedMode === 'manual' ? related.map((r) => r.id) : null,
      });
    }
    return data;
  }

  const imageChoose = document.getElementById('imageChoose');
  if (imageChoose) {
    imageChoose.addEventListener('click', async () => {
      const picked = await pickImage();
      if (!picked) return;
      setImage({ url: picked.path, width: picked.width, height: picked.height });
      if (!field('image_alt').value && picked.alt) field('image_alt').value = picked.alt;
      setDirty();
    });
    document.getElementById('imageRemove').addEventListener('click', () => { setImage({ url: null }); setDirty(); });
  }

  // ---------- Checks: counters, Google preview, schema, FAQs ----------

  const counters = form.querySelectorAll('[data-count]');
  function refreshChecks() {
    counters.forEach((c) => { c.textContent = field(c.dataset.count).value.length; });
    const slug = field('slug').value.trim() || slugify(field('title').value);
    const path = kind === 'article' ? `/blogs/${slug}/` : (kind === 'tool' ? `/tool/${slug}/` : `/${slug}/`);
    document.getElementById('serpUrl').textContent = `${window.location.host}${path}`;
    document.getElementById('serpTitle').textContent = field('seo_title').value.trim() || `${field('title').value.trim() || 'Title'} | Calculator Worlds`;
    document.getElementById('serpDesc').textContent = field('description').value.trim() || 'Add a meta description in this tab.';
    checkSchema();
    checkFaqs();
  }

  function checkSchema() {
    const status = document.getElementById('schemaStatus');
    const raw = field('schema_json').value.trim();
    if (!raw) { status.textContent = 'No custom schema.'; status.className = 'check-line'; return; }
    const inner = raw.replace(/^<script\b[^>]*>/i, '').replace(/<\/script>\s*$/i, '').trim();
    try {
      const value = JSON.parse(inner);
      const items = Array.isArray(value) ? value : [value];
      if (!items.every((i) => i && typeof i === 'object' && !Array.isArray(i))) throw new Error('Each item must be a JSON object.');
      const types = items.map((i) => [].concat(i['@type'] || (i['@graph'] ? '@graph' : '?')).join('/')).join(', ');
      status.textContent = `Valid JSON-LD: ${types}`;
      status.className = 'check-line check-line--ok';
    } catch (err) {
      status.textContent = `Not valid JSON yet: ${err.message}`;
      status.className = 'check-line check-line--bad';
    }
  }

  function checkFaqs() {
    const items = [];
    const problems = [];
    field('faqs').value.replace(/\r\n?/g, '\n').split(/\n\s*\n/).forEach((chunk) => {
      const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return;
      if (lines.length < 2) problems.push(`“${lines[0]}” has no answer. Put the answer on the next line.`);
      else items.push({ q: lines[0], a: lines.slice(1) });
    });
    document.getElementById('faqWarnings').innerHTML = problems.map((p) => `<p class="cms-warning">${esc(p)}</p>`).join('');
    document.getElementById('faqPreview').innerHTML = items.length
      ? `<p class="muted small">${items.length} question${items.length === 1 ? '' : 's'} found.</p>${items.map((i) => `<details open><summary>${esc(i.q)}</summary>${i.a.map((l) => `<p>${esc(l)}</p>`).join('')}</details>`).join('')}`
      : '<p class="muted small">No FAQs. They appear under the content and as FAQPage schema.</p>';
  }

  function slugify(text) {
    return String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  form.addEventListener('input', (e) => {
    if (e.target.name) setDirty();
    refreshChecks();
    if (e.target.name === 'publish_at') updateButtons();
  });
  form.addEventListener('change', (e) => {
    if (e.target.name === 'related_mode') {
      relatedMode = e.target.value;
      drawRelated();
    }
    if (e.target.name) setDirty();
  });

  // ---------- Related stories ----------

  function drawRelated() {
    if (kind !== 'article') return;
    document.getElementById('relatedManual').hidden = relatedMode !== 'manual';
    renderPicked(document.getElementById('relatedList'), related, (next) => { related = next; drawRelated(); setDirty(); });
  }
  if (kind === 'article') {
    articlePicker(form.querySelector('[data-picker=related]'), {
      exclude: id,
      isPicked: (rid) => related.some((r) => r.id === rid),
      onPick: (item) => {
        if (related.length >= 3) { toast('You can choose up to three stories.', 'error'); return; }
        related.push(item);
        drawRelated();
        setDirty();
      },
    });
  }

  // ---------- History ----------

  async function loadHistory() {
    const list = document.getElementById('history');
    if (!id) return;
    list.innerHTML = '<li class="muted">Loading…</li>';
    try {
      const revisions = await api(`/admin/api/entries/${id}/revisions`);
      list.innerHTML = revisions.length
        ? revisions.map((r) => `<li><span><strong>${esc(r.action)}</strong> · ${esc(r.at)}<small>${esc(r.title || '')}</small></span>
            <button type="button" class="btn btn--small" data-revision="${r.id}">Load into editor</button></li>`).join('')
        : '<li class="muted">No saved versions yet.</li>';
    } catch (err) {
      list.innerHTML = `<li class="cms-error">${esc(err.message)}</li>`;
    }
  }
  document.getElementById('history').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-revision]');
    if (!btn) return;
    if (dirty && !window.confirm('Replace your unsaved edits with this version?')) return;
    try {
      const rev = await api(`/admin/api/entries/${id}/revisions/${btn.dataset.revision}`);
      fill(rev.data, rev.related);
      setDirty();
      toast('Older version loaded. Save or publish to keep it.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // ---------- Status, buttons and saving ----------

  const badge = document.getElementById('badge');
  const saveStatus = document.getElementById('saveStatus');
  const publishBtn = document.getElementById('publishBtn');
  const saveBtn = document.getElementById('saveBtn');

  function nowInSiteZone() {
    const p = {};
    new Intl.DateTimeFormat('en-US', {
      timeZone: document.body.dataset.tz || undefined, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(new Date()).forEach((x) => { p[x.type] = x.value; });
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }

  function setDirty() {
    if (!dirty) {
      dirty = true;
      saveStatus.textContent = 'Unsaved changes';
    }
    updateButtons();
  }

  function updateButtons() {
    const published = state && state.published;
    const future = kind === 'article' && field('publish_at').value && field('publish_at').value > nowInSiteZone();
    if (future) publishBtn.textContent = published ? 'Update schedule' : 'Schedule';
    else publishBtn.textContent = published ? 'Publish changes' : 'Publish';
    badge.textContent = state ? state.badge : 'New';
    badge.className = `badge badge--${!state ? 'draft' : state.hasDraft ? 'changes' : state.scheduled ? 'scheduled' : state.published ? 'published' : 'draft'}`;
    document.getElementById('previewBtn').hidden = !id;
    if (id) document.getElementById('previewBtn').href = `/admin/preview/${id}/`;
    document.getElementById('moreMenu').hidden = !id;
    const viewLink = document.getElementById('viewLink');
    viewLink.hidden = !(state && state.livePath);
    if (state && state.livePath) viewLink.href = state.livePath;
    form.querySelector('[data-action=unpublish]').hidden = !(state && state.published);
    form.querySelector('[data-action=discard]').hidden = !(state && state.hasDraft);
  }

  function applyResult(result, message) {
    state = result.state;
    dirty = false;
    if (!id) {
      id = state.id;
      window.history.replaceState(null, '', state.editPath);
    }
    // Keep what is on screen; only the URL may have been filled in from the title.
    field('slug').value = result.data.slug;
    if (kind === 'article') field('publish_at').value = result.data.publish_at || '';
    saveStatus.textContent = message;
    updateButtons();
    refreshChecks();
    if (!document.querySelector('[data-panel=history]').hidden) loadHistory();
  }

  async function save(action) {
    if (busy) return;
    const data = collect();
    if (!data.title.trim()) {
      tabs[0].click();
      field('title').focus();
      toast('Please add a title.', 'error');
      return;
    }
    busy = true;
    saveStatus.textContent = action === 'publish' ? 'Publishing…' : 'Saving…';
    try {
      const result = id
        ? await api(`/admin/api/entries/${id}/${action === 'publish' ? 'publish' : 'save'}`, { body: { data } })
        : await api('/admin/api/entries', { body: { kind, data, action } });
      let message = 'Draft saved';
      if (action === 'publish') message = result.state.scheduled ? 'Scheduled' : 'Published';
      else if (result.state.published) message = 'Draft saved. The public page is unchanged until you publish.';
      applyResult(result, message);
      if (action === 'publish' && kind !== 'article' && !initial.rebuildConfigured) {
        toast('Published. It shows locally now, and on the live site at its next deploy.');
      } else {
        toast(message === 'Draft saved' ? 'Draft saved.' : `${message}.`);
      }
    } catch (err) {
      saveStatus.textContent = 'Not saved';
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  }

  saveBtn.addEventListener('click', () => save('draft'));
  publishBtn.addEventListener('click', () => save('publish'));
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      save('draft');
    }
  });
  document.getElementById('previewBtn').addEventListener('click', () => {
    if (dirty) toast('Preview shows the last saved version. Save a draft to include your latest edits.');
  });

  const CONFIRM = {
    unpublish: 'Take this off the site? It stays here as a draft.',
    discard: 'Throw away the unpublished changes? The editor goes back to the published version.',
    delete: 'Delete this? It will be removed from the site.',
  };
  form.querySelectorAll('[data-action]').forEach((btn) => btn.addEventListener('click', async () => {
    const { action } = btn.dataset;
    document.getElementById('moreMenu').open = false;
    if (!window.confirm(CONFIRM[action])) return;
    try {
      const result = await api(`/admin/api/entries/${id}/${action}`, { body: {} });
      if (result.deleted) {
        dirty = false;
        window.location.href = `${kind === 'article' ? '/admin/articles/' : '/admin/pages/'}?notice=deleted`;
        return;
      }
      fill(result.data, result.related);
      applyResult(result, action === 'unpublish' ? 'Unpublished' : 'Unpublished changes discarded');
      toast(action === 'unpublish' ? 'Unpublished. It is now a draft.' : 'Unpublished changes discarded.');
    } catch (err) {
      toast(err.message, 'error');
    }
  }));

  window.addEventListener('beforeunload', (e) => {
    if (!dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });

  // ---------- Start ----------

  fill(initial.data, initial.related);
  dirty = false;
  saveStatus.textContent = '';
  updateButtons();
  if (!id) field('title').focus();
}());
