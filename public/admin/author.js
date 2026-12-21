// Author photo picker.
(function () {
  'use strict';

  const { pickImage } = window.CMS;
  const preview = document.getElementById('photoPreview');
  const input = document.getElementById('photoUrl');
  const remove = document.getElementById('photoRemove');

  document.getElementById('photoChoose').addEventListener('click', async () => {
    const picked = await pickImage();
    if (!picked) return;
    input.value = picked.path;
    preview.src = picked.path;
    preview.hidden = false;
    remove.hidden = false;
  });
  remove.addEventListener('click', () => {
    input.value = '';
    preview.hidden = true;
    remove.hidden = true;
  });
}());
