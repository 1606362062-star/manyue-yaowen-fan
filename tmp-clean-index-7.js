
(function () {
  /* 主屏幕 / 后台恢复时检查线上是否有新页面，避免一直停在旧版本。
     注意：GitHub Pages / Netlify 每次部署（包括每 5 分钟的数据快照）都会刷新
     index.html 的 Last-Modified，但文件内容并没有变；只看时间会让页面频繁自动
     刷新、跳回顶部。这里改为比较文件体积（Content-Range 总长度），只有页面
     本身真的换了新版本才刷新。 */
  var lastCheck = 0;
  var checking = false;
  var pageBytes = 0;
  try {
    var navEntry = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (navEntry && navEntry.decodedBodySize) pageBytes = navEntry.decodedBodySize;
  } catch (e) {}
  function busy() {
    var el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return true;
    return !!document.querySelector('dialog[open]');
  }
  function check() {
    if (checking || document.hidden) return;
    var now = Date.now();
    if (now - lastCheck < 60 * 1000) return;
    lastCheck = now;
    checking = true;
    fetch('./index.html?ts=' + now, { headers: { Range: 'bytes=0-0' }, cache: 'no-store' }).then(function (res) {
      checking = false;
      var total = 0;
      var range = /\/(\d+)\s*$/.exec(res.headers.get('content-range') || '');
      if (range) total = Number(range[1]);
      else if (res.status === 200 && !res.headers.get('content-encoding')) total = Number(res.headers.get('content-length') || 0);
      if (!total) return;
      if (!pageBytes) { pageBytes = total; return; }
      if (total === pageBytes) return;
      if (busy()) return;
      location.replace(location.pathname + '?v=' + Date.now());
    }, function () {
      checking = false;
    });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) check();
  });
  window.addEventListener('pageshow', function (event) {
    if (event.persisted) check();
  });
  setInterval(check, 10 * 60 * 1000);
  setTimeout(check, 2000);
})();
