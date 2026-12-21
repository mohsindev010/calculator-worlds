// Media: upload, rename (Save path), see where an image is used, delete.
(function () {
  'use strict';

  const { esc, api, toast, uploadFile } = window.CMS;
  const grid = document.getElementById('mediaGrid');
  const status = document.getElementById('uploadStatus');

  document.getElementById('mediaUpload').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    let done = 0;
    for (const file of files) {
      status.textContent = `Uploading ${file.name}…`;
      try {
        await uploadFile(file);
        done += 1;
      } catch (err) {
        toast(`${file.name}: ${err.message}`, 'error');
      }
    }
    if (done) window.location.href = '/admin/media/?notice=saved';
    else status.textContent = '';
  });

  async function loadUsage(card) {
    const box = card.querySelector('.usage__list');
    try {
      const uses = await api(`/admin/api/media/${card.dataset.id}/usage`);
      box.innerHTML = uses.length
        ? `<ul>${uses.map((u) => `<li><a href="${esc(u.link)}">${esc(u.label)}</a> <small>${esc(u.type)}</small></li>`).join('')}</ul>`
        : '<p class="muted small">Not used anywhere.</p>';
      return uses;
    } catch (err) {
      box.textContent = err.message;
      return null;
    }
  }

  grid.addEventListener('toggle', (e) => {
    const details = e.target.closest('[data-usage]');
    if (details && details.open) loadUsage(details.closest('.media-card'));
  }, true);

  grid.addEventListener('click', async (e) => {
    const card = e.target.closest('.media-card');
    if (!card) return;
    if (e.target.closest('[data-save-path]')) {
      const input = card.querySelector('[data-path]');
      try {
        const result = await api(`/admin/api/media/${card.dataset.id}/path`, { body: { path: input.value } });
        input.value = result.path;
        window.location.href = '/admin/media/?notice=saved';
      } catch (err) {
        toast(err.message, 'error');
      }
    }
    if (e.target.closest('[data-delete]')) {
      const uses = await loadUsage(card);
      const usedIn = uses && uses.length ? `\n\nIt is used in:\n${uses.map((u) => `• ${u.label} (${u.type})`).join('\n')}\n\nThose pages will show a broken image.` : '';
      if (!window.confirm(`Delete this image and all its paths?${usedIn}`)) return;
      try {
        await api(`/admin/api/media/${card.dataset.id}/delete`, { body: {} });
        card.remove();
        toast('Image deleted.');
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  });
}());
