// Article pages: the "Jump To Section" box and the copy buttons.
(function () {
  // Collapsed to start with on tablets and phones, where it sits above the article.
  var toc = document.getElementById('articleToc');
  if (toc && window.matchMedia('(max-width: 1024px)').matches) toc.open = false;

  // Highlight the section being read and keep it in view inside the list.
  if (toc) {
    var list = toc.querySelector('.article-toc__body');
    var sections = Array.prototype.map.call(list.querySelectorAll('a'), function (link) {
      return { link: link, heading: document.getElementById(link.getAttribute('href').slice(1)) };
    }).filter(function (s) { return s.heading; });
    var current = null;
    var queued = false;

    var showCurrent = function () {
      if (!current) { list.scrollTop = 0; return; }
      // Scroll only the list; scrollIntoView would move the page as well.
      var offset = current.link.getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTo({ top: list.scrollTop + offset - list.clientHeight * 0.25, behavior: 'smooth' });
    };
    var update = function () {
      queued = false;
      var next = null;
      sections.forEach(function (s) {
        if (s.heading.getBoundingClientRect().top <= 130) next = s; // just below the site header
      });
      if (next === current) return;
      if (current) current.link.removeAttribute('aria-current');
      if (next) next.link.setAttribute('aria-current', 'true');
      current = next;
      showCurrent();
    };
    var queue = function () {
      if (!queued) { queued = true; requestAnimationFrame(update); }
    };
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', queue);
    toc.addEventListener('toggle', function () { if (toc.open) showCurrent(); });
    update();
  }

  function copy(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise(function (resolve, reject) {
      var field = document.createElement('textarea');
      field.value = text;
      field.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(field);
      field.select();
      var ok = document.execCommand('copy');
      field.remove();
      if (ok) resolve(); else reject(new Error('Copy failed'));
    });
  }

  var status = document.getElementById('copyStatus');
  document.querySelectorAll('[data-copy]').forEach(function (button) {
    var label = button.dataset.copiedLabel ? button.querySelector('span') : null;
    var original = label && label.textContent;
    var timer;
    button.addEventListener('click', function () {
      copy(button.dataset.copy).then(function () {
        button.classList.add('is-copied');
        if (label) label.textContent = button.dataset.copiedLabel;
        if (status) status.textContent = 'Copied to clipboard';
        clearTimeout(timer);
        timer = setTimeout(function () {
          button.classList.remove('is-copied');
          if (label) label.textContent = original;
          if (status) status.textContent = '';
        }, 2000);
      }).catch(function () {
        if (status) status.textContent = 'Could not copy';
      });
    });
  });
})();
