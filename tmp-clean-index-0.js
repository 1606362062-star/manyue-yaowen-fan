
  (function () {
    var root = document.documentElement;
    root.classList.add('cfg-pending');
    setTimeout(function () { root.classList.remove('cfg-pending'); }, 2200);
  })();
