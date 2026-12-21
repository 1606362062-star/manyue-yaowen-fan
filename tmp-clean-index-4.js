
(function () {
  var viewer = document.getElementById('routineViewer');
  if (!viewer) return;
  var title = document.getElementById('routineViewerTitle');
  var open = document.getElementById('routineViewerOpen');
  var close = document.getElementById('routineViewerClose');
  var body = document.getElementById('routineViewerBody');
  var lastFocus = null;

  function escHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function readImages(btn) {
    var raw = btn.getAttribute('data-routine-images');
    if (raw) {
      try {
        var list = JSON.parse(raw);
        if (Array.isArray(list)) {
          return list.filter(function (item) {
            return item && /^(https?:|\/|\.\/|\.\.\/)/i.test(String(item.src || ''));
          });
        }
      } catch (e) {}
    }
    var src = btn.getAttribute('data-routine-src');
    return src ? [{ src: src, alt: btn.getAttribute('data-routine-title') || '教程大图' }] : [];
  }

  function openViewer(images, name) {
    if (!images || !images.length) return;
    lastFocus = document.activeElement;
    title.textContent = name || '教程';
    open.href = images[0].src;
    body.innerHTML = images.map(function (item) {
      var label = item.label ? '<figcaption>' + escHtml(item.label) + '</figcaption>' : '';
      return '<figure class="routine-viewer-item">' +
        '<a href="' + escHtml(item.src) + '" target="_blank" rel="noopener">' +
        '<img src="' + escHtml(item.src) + '" alt="' + escHtml(item.alt || name || '教程大图') + '" />' +
        '</a>' + label + '</figure>';
    }).join('');
    viewer.hidden = false;
    document.body.classList.add('routine-viewer-open');
    body.scrollTop = 0;
    close.focus();
  }

  function closeViewer() {
    if (viewer.hidden) return;
    viewer.hidden = true;
    document.body.classList.remove('routine-viewer-open');
    body.innerHTML = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  document.addEventListener('click', function (event) {
    var btn = event.target.closest ? event.target.closest('[data-routine-images], [data-routine-src]') : null;
    if (!btn) return;
    openViewer(readImages(btn), btn.getAttribute('data-routine-title'));
  });
  close.addEventListener('click', closeViewer);
  viewer.addEventListener('click', function (event) {
    if (event.target === viewer) closeViewer();
  });
  document.addEventListener('keydown', function (event) {
    if ((event.key === 'Escape' || event.key === 'Esc') && !viewer.hidden) closeViewer();
  });
})();
