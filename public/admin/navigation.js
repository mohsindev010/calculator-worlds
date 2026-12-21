// Header & footer: main menu (with dropdowns), top bar, footer columns, bottom links, contact and social.
(function () {
  'use strict';

  const { esc, api, toast } = window.CMS;
  const initial = JSON.parse(document.getElementById('initial').textContent);
  const root = document.getElementById('navEditor');
  let nav = initial.nav;
  let hasDraft = initial.hasDraft;
  let dirty = false;

  const blank = () => ({ label: '', href: '' });

  // One editable list of links. `children` adds a nested list under each link (dropdowns).
  function linkList(links, options) {
    const { children, onChange } = options;
    const wrap = document.createElement('div');
    wrap.className = 'link-rows';
    const draw = () => {
      wrap.innerHTML = '';
      links.forEach((link, i) => {
        const row = document.createElement('div');
        row.className = 'link-row';
        row.innerHTML = `
          <input type="text" placeholder="Label" value="${esc(link.label)}" data-k="label" aria-label="Label" />
          <input type="text" placeholder="/address/ or https://" value="${esc(link.href)}" data-k="href" aria-label="Address" />
          <span class="cms-actions">
            <button type="button" class="btn btn--small" data-up ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button type="button" class="btn btn--small" data-down ${i === links.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button type="button" class="btn btn--small" data-del aria-label="Remove">✕</button>
          </span>`;
        row.addEventListener('input', (e) => { link[e.target.dataset.k] = e.target.value; onChange(); });
        row.querySelector('[data-up]').onclick = () => { [links[i - 1], links[i]] = [links[i], links[i - 1]]; draw(); onChange(); };
        row.querySelector('[data-down]').onclick = () => { [links[i + 1], links[i]] = [links[i], links[i + 1]]; draw(); onChange(); };
        row.querySelector('[data-del]').onclick = () => { links.splice(i, 1); draw(); onChange(); };
        wrap.appendChild(row);
        if (children) {
          link.children = link.children || [];
          const sub = linkList(link.children, { onChange, sub: true });
          sub.classList.add('link-rows--sub');
          wrap.appendChild(sub);
        }
      });
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn btn--small';
      add.textContent = options.sub ? 'Add dropdown link' : 'Add link';
      add.onclick = () => { links.push(children ? { ...blank(), children: [] } : blank()); draw(); onChange(); };
      wrap.appendChild(add);
    };
    draw();
    return wrap;
  }

  function changed() {
    dirty = true;
    updateBadge();
  }

  function drawColumns() {
    const box = document.getElementById('footerColumns');
    box.innerHTML = '';
    nav.footerColumns.forEach((col, i) => {
      const el = document.createElement('div');
      el.className = 'footer-col-edit';
      el.innerHTML = `<div class="cms-actions">
          <input type="text" placeholder="Column heading" value="${esc(col.heading)}" aria-label="Column heading" />
          <button type="button" class="btn btn--small" data-del>Remove column</button>
        </div>`;
      el.querySelector('input').addEventListener('input', (e) => { col.heading = e.target.value; changed(); });
      el.querySelector('[data-del]').onclick = () => {
        if (!window.confirm(`Remove the column "${col.heading || 'untitled'}"?`)) return;
        nav.footerColumns.splice(i, 1);
        drawColumns();
        changed();
      };
      el.appendChild(linkList(col.links, { onChange: changed }));
      box.appendChild(el);
    });
    document.getElementById('addColumn').hidden = nav.footerColumns.length >= 4;
  }

  function draw() {
    root.querySelectorAll('[data-list]').forEach((box) => {
      const key = box.dataset.list;
      nav[key] = nav[key] || [];
      box.innerHTML = '';
      box.appendChild(linkList(nav[key], { children: box.dataset.children === 'true', onChange: changed }));
    });
    drawColumns();
    root.querySelectorAll('[data-field]').forEach((input) => { input.value = nav[input.dataset.field] || ''; });
    root.querySelectorAll('[data-social]').forEach((input) => { input.value = (nav.social || {})[input.dataset.social] || ''; });
    updateBadge();
  }

  root.addEventListener('input', (e) => {
    if (e.target.dataset.field) { nav[e.target.dataset.field] = e.target.value; changed(); }
    if (e.target.dataset.social) { nav.social = nav.social || {}; nav.social[e.target.dataset.social] = e.target.value; changed(); }
  });

  document.getElementById('addColumn').addEventListener('click', () => {
    nav.footerColumns.push({ heading: '', links: [] });
    drawColumns();
    changed();
  });

  function updateBadge() {
    const badge = document.getElementById('navBadge');
    if (dirty) { badge.textContent = 'Unsaved changes'; badge.className = 'badge badge--changes'; } else if (hasDraft) { badge.textContent = 'Draft · not published'; badge.className = 'badge badge--changes'; } else { badge.textContent = 'Published'; badge.className = 'badge badge--published'; }
    document.getElementById('navDiscard').hidden = !hasDraft;
  }

  async function send(url, message) {
    try {
      const result = await api(url, { body: { nav } });
      nav = result.nav;
      hasDraft = result.hasDraft;
      dirty = false;
      draw();
      toast(message);
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  document.getElementById('navDraft').addEventListener('click', () => send('/admin/api/navigation/draft', 'Draft saved. The site is unchanged until you publish.'));
  document.getElementById('navPublish').addEventListener('click', () => send(
    '/admin/api/navigation/publish',
    initial.rebuildConfigured ? 'Published. The live site is rebuilding.' : 'Published. Live locally now; on the live site at its next deploy.',
  ));
  document.getElementById('navDiscard').addEventListener('click', () => {
    if (!window.confirm('Throw away the draft and go back to the published header & footer?')) return;
    send('/admin/api/navigation/discard', 'Draft discarded.');
  });

  window.addEventListener('beforeunload', (e) => {
    if (!dirty) return;
    e.preventDefault();
    e.returnValue = '';
  });

  draw();
}());
