
(function () {
  var list = document.getElementById('routineList');
  if (!list) return;
  var KEY = 'manyue.routine.tasks.v1';
  var DAY_KEY = KEY + '.date';
  function todayStamp() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function entryDay(entry) {
    if (!entry || entry === 1 || entry === true) return '';
    return String(entry.d || '');
  }
  function isChecked(item, key, map) {
    var entry = map[key];
    if (!entry) return false;
    var day = entryDay(entry);
    var start = item.getAttribute('data-reset-start') || '';
    var end = item.getAttribute('data-reset-end') || '';
    var today = todayStamp();
    if (!start && !end) return day === today;
    var inRange = (!start || today >= start) && (!end || today <= end);
    return inRange ? day === today : true;
  }
  function load() {
    try {
      var map = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      var storedDay = localStorage.getItem(DAY_KEY) || todayStamp();
      var changed = false;
      Object.keys(map).forEach(function (key) {
        if (map[key] === 1 || map[key] === true) {
          map[key] = { d: storedDay };
          changed = true;
        }
      });
      if (localStorage.getItem(DAY_KEY) !== todayStamp()) localStorage.setItem(DAY_KEY, todayStamp());
      if (changed) save(map);
      return map;
    } catch (e) { return {}; }
  }
  function save(map) {
    try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) {}
  }
  function sync() {
    var map = load();
    Array.prototype.forEach.call(list.querySelectorAll('.routine-item'), function (item) {
      var btn = item.querySelector('[data-routine-check]');
      if (!btn) return;
      var on = isChecked(item, btn.getAttribute('data-routine-check'), map);
      item.classList.toggle('is-done', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  document.addEventListener('click', function (event) {
    var item = event.target.closest ? event.target.closest('.routine-item') : null;
    if (!item || !list.contains(item)) return;
    var name = event.target.closest('.routine-name');
    var dot = event.target.closest('[data-routine-check]');
    if (!dot && !name) return;
    var btn = dot || item.querySelector('[data-routine-check]');
    if (!btn) return;
    event.preventDefault();
    var key = btn.getAttribute('data-routine-check');
    var map = load();
    var on = isChecked(item, key, map);
    if (on) delete map[key];
    else map[key] = { d: todayStamp() };
    save(map);
    sync();
    try {
      document.dispatchEvent(new CustomEvent('manyue:task-checkin', { detail: { key: key, on: !on } }));
    } catch (e) {}
  });
  new MutationObserver(sync).observe(list, { childList: true, subtree: true });
  sync();
})();
