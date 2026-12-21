// Shared CMS helpers: API calls, toasts, confirmations, the media picker and the article picker.
(function () {
  'use strict';

  const esc = (value) => String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  async function api(url, options) {
    const opts = options || {};
    const init = { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers: { Accept: 'application/json' } };
    if (opts.raw) {
      init.body = opts.raw;
      Object.assign(init.headers, opts.headers || {});
    } else if (opts.body !== undefined) {
      init.body = JSON.stringify(opts.body);
      init.headers['Content-Type'] = 'application/json';
    }
    let res;
    try {
      res = await fetch(url, init);
    } catch (err) {
      throw new Error('Could not reach the server. Check that it is running, then try again.');
    }
    let data = null;
    try { data = await res.json(); } catch (err) { data = null; }
    if (!res.ok) throw new Error((data && data.error) || `The server answered ${res.status}.`);
    return data;
  }

  let toastTimer;
  function toast(message, type) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.className = `cms-toast${type ? ` cms-toast--${type}` : ''}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, type === 'error' ? 7000 : 3000);
  }

  // Forms with data-confirm ask first.
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-confirm]');
    if (form && !window.confirm(form.dataset.confirm)) e.preventDefault();
  });

  // Close open menus on an outside click or Escape.
  const closeMenus = (except) => document.querySelectorAll('details.menu[open]').forEach((d) => { if (d !== except) d.open = false; });
  document.addEventListener('click', (e) => closeMenus(e.target.closest('details.menu')));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(null); });

  // "Saved." notices fade, and the ?notice= is removed from the address.
  const notice = document.querySelector('[data-autohide]');
  if (notice) {
    setTimeout(() => notice.remove(), 4000);
    const url = new URL(window.location.href);
    url.searchParams.delete('notice');
    window.history.replaceState(null, '', url);
  }

  document.addEventListener('click', (e) => {
    const copy = e.target.closest('[data-copy]');
    if (!copy) return;
    navigator.clipboard.writeText(copy.dataset.copy).then(() => toast('Copied.'), () => toast(copy.dataset.copy));
  });

  // ---------- Uploading ----------

  function imageSize(file) {
    return new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
      img.onerror = () => { resolve({ width: 0, height: 0 }); URL.revokeObjectURL(url); };
      img.src = url;
    });
  }

  async function uploadFile(file, alt) {
    const size = await imageSize(file);
    return api('/admin/api/media', {
      method: 'POST',
      raw: file,
      headers: {
        'Content-Type': file.type,
        'X-File-Name': encodeURIComponent(file.name),
        'X-Image-Width': String(size.width || ''),
        'X-Image-Height': String(size.height || ''),
        'X-Image-Alt': encodeURIComponent(alt || ''),
      },
    });
  }

  // ---------- Modal ----------

  function modal(title, bodyHtml) {
    const wrap = document.createElement('div');
    wrap.className = 'modal';
    wrap.innerHTML = `<div class="modal__box" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal__head"><h2>${esc(title)}</h2><button type="button" class="btn btn--small" data-close>Close</button></div>
      <div class="modal__body">${bodyHtml}</div></div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) close(); });
    return { el: wrap, close };
  }

  // Lets the user pick an image from Media or upload one. Resolves with { path, width, height, alt } or null.
  function pickImage() {
    return new Promise((resolve) => {
      let done = false;
      const m = modal('Choose an image', `
        <div class="cms-actions picker-top">
          <label class="btn btn--primary">Upload new<input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" hidden /></label>
          <input type="search" placeholder="Filter by path" class="picker-filter" aria-label="Filter images" />
          <span class="save-status" data-status></span>
        </div>
        <div class="media-pick-grid" data-grid><p class="muted">Loading…</p></div>`);
      const finish = (value) => {
        if (done) return;
        done = true;
        m.close();
        resolve(value);
      };
      const observer = new MutationObserver(() => { if (!document.body.contains(m.el)) { observer.disconnect(); finish(null); } });
      observer.observe(document.body, { childList: true });
      const grid = m.el.querySelector('[data-grid]');
      let items = [];
      const draw = (filter) => {
        const shown = items.filter((i) => !filter || i.path.includes(filter.toLowerCase()));
        grid.innerHTML = shown.length
          ? shown.map((i) => `<button type="button" class="media-pick" data-path="${esc(i.path)}"><img src="${esc(i.path)}" alt="" loading="lazy" /><span>${esc(i.path.replace('/media/', ''))}</span></button>`).join('')
          : '<p class="muted">No images yet. Upload one.</p>';
      };
      api('/admin/api/media').then((list) => { items = list; draw(''); }).catch((err) => { grid.innerHTML = `<p class="cms-error">${esc(err.message)}</p>`; });
      m.el.querySelector('.picker-filter').addEventListener('input', (e) => draw(e.target.value.trim()));
      grid.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-path]');
        if (btn) finish(items.find((i) => i.path === btn.dataset.path));
      });
      m.el.querySelector('input[type=file]').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const status = m.el.querySelector('[data-status]');
        status.textContent = 'Uploading…';
        try {
          finish(await uploadFile(file));
        } catch (err) {
          status.textContent = err.message;
        }
      });
    });
  }

  // ---------- Article picker ----------

  // A search box that lists published articles. options: { exclude, isPicked(id), onPick(item) }
  function articlePicker(container, options) {
    container.innerHTML = `<input type="search" class="picker-search" placeholder="Search published stories by title or URL" aria-label="Search stories" />
      <ul class="picker-results" hidden></ul>`;
    const input = container.querySelector('input');
    const list = container.querySelector('ul');
    let timer;
    let last = [];
    const run = async () => {
      try {
        last = await api(`/admin/api/articles?q=${encodeURIComponent(input.value.trim())}&exclude=${options.exclude || 0}`);
      } catch (err) {
        toast(err.message, 'error');
        return;
      }
      list.hidden = false;
      list.innerHTML = last.length
        ? last.map((a) => `<li><button type="button" data-id="${a.id}" ${options.isPicked(a.id) ? 'disabled' : ''}>${esc(a.title)} <small>${esc(a.path)}</small></button></li>`).join('')
        : '<li class="muted">No published stories match.</li>';
    };
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 200); });
    input.addEventListener('focus', run);
    list.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-id]');
      if (!btn) return;
      const item = last.find((a) => a.id === Number(btn.dataset.id));
      if (item) options.onPick(item);
      list.hidden = true;
      input.value = '';
    });
    document.addEventListener('click', (e) => { if (!container.contains(e.target)) list.hidden = true; });
  }

  // A numbered list of picked stories with up, down and remove buttons.
  function renderPicked(listEl, items, onChange) {
    listEl.innerHTML = items.length
      ? items.map((a, i) => `<li><span>${esc(a.title)} <small>${esc(a.path)}</small></span>
          <span class="cms-actions">
            <button type="button" class="btn btn--small" data-move="-1" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button type="button" class="btn btn--small" data-move="1" data-i="${i}" ${i === items.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button type="button" class="btn btn--small" data-remove="${i}">Remove</button>
          </span></li>`).join('')
      : '<li class="muted">None chosen.</li>';
    listEl.onclick = (e) => {
      const move = e.target.closest('[data-move]');
      const remove = e.target.closest('[data-remove]');
      const next = items.slice();
      if (move) {
        const i = Number(move.dataset.i);
        const j = i + Number(move.dataset.move);
        [next[i], next[j]] = [next[j], next[i]];
        onChange(next);
      } else if (remove) {
        next.splice(Number(remove.dataset.remove), 1);
        onChange(next);
      }
    };
  }

  window.CMS = { esc, api, toast, modal, pickImage, uploadFile, articlePicker, renderPicked };
}());
