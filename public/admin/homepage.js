// Homepage: Spotlight and up to four Editor's Picks.
(function () {
  'use strict';

  const { api, toast, articlePicker, renderPicked } = window.CMS;
  const initial = JSON.parse(document.getElementById('initial').textContent);
  let spotlight = initial.spotlight ? [initial.spotlight] : [];
  let picks = initial.picks || [];

  function draw() {
    renderPicked(document.getElementById('spotlightList'), spotlight, (next) => { spotlight = next; draw(); });
    renderPicked(document.getElementById('picksList'), picks, (next) => { picks = next; draw(); });
  }

  articlePicker(document.querySelector('[data-picker=spotlight]'), {
    isPicked: (id) => spotlight.some((s) => s.id === id),
    onPick: (item) => { spotlight = [item]; draw(); },
  });
  articlePicker(document.querySelector('[data-picker=picks]'), {
    isPicked: (id) => picks.some((s) => s.id === id),
    onPick: (item) => {
      if (picks.length >= 4) { toast('Choose up to four Editor\'s Picks.', 'error'); return; }
      picks.push(item);
      draw();
    },
  });

  document.getElementById('homeSave').addEventListener('click', async () => {
    try {
      await api('/admin/api/homepage', { body: { picks: picks.map((p) => p.id), spotlight: spotlight[0] ? spotlight[0].id : null } });
      toast(initial.rebuildConfigured ? 'Saved. The live site is rebuilding.' : 'Saved. Live locally now; on the live site at its next deploy.');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  draw();
}());
