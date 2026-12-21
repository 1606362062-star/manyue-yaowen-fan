
/* 同一份 JSON 在首屏会被多个模块同时请求；合并同路径的并发 GET，避免重复下载。
   同时统一过滤：任何数据只要带有指定成员姓名，就从接口结果里移除，页面不渲染。 */
(function () {
  if (!window.fetch || window.__manyueJsonDedupe) return;
  var NAMES = ['宋亚轩', '丁程鑫', '马嘉祺', '张真源', '贺峻霖'];
  var HIDDEN_CLASS = 'is-member-hidden';
  function nameHit(text) {
    var value = String(text == null ? '' : text);
    for (var i = 0; i < NAMES.length; i++) {
      if (value.indexOf(NAMES[i]) >= 0) return true;
    }
    return false;
  }
  window.manyueNameHit = nameHit;
  function payloadHit(value, depth) {
    if (value == null || depth > 6) return false;
    if (typeof value === 'string') return nameHit(value);
    if (typeof value !== 'object') return false;
    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i++) {
        if (payloadHit(value[i], depth + 1)) return true;
      }
      return false;
    }
    for (var key in value) {
      if (Object.prototype.hasOwnProperty.call(value, key) && payloadHit(value[key], depth + 1)) return true;
    }
    return false;
  }
  function filterPayload(value, depth) {
    if (Array.isArray(value)) {
      var list = [];
      for (var i = 0; i < value.length; i++) {
        if (payloadHit(value[i], depth + 1)) continue;
        list.push(filterPayload(value[i], depth + 1));
      }
      return list;
    }
    if (value && typeof value === 'object') {
      var copy = {};
      for (var key in value) {
        if (Object.prototype.hasOwnProperty.call(value, key)) copy[key] = filterPayload(value[key], depth + 1);
      }
      return copy;
    }
    return value;
  }
  function sanitizeResponse(res) {
    if (!res || !res.ok || res.status === 204 || res.status === 205) return res;
    var type = '';
    try { type = String(res.headers.get('content-type') || '').toLowerCase(); } catch (e) {}
    if (type.indexOf('json') < 0) return res;
    return res.clone().json().then(function (data) {
      return new Response(JSON.stringify(filterPayload(data, 0)), {
        status: res.status,
        statusText: res.statusText,
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
    }).catch(function () { return res; });
  }

  var nativeFetch = window.fetch.bind(window);
  var inflight = {};
  var recent = {};
  var TTL = 5000;
  function fetchFiltered(input, init) {
    return nativeFetch(input, init).then(sanitizeResponse);
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    var method = String((init && init.method) || 'GET').toUpperCase();
    if (!url || method !== 'GET' || (init && init.signal) || location.protocol === 'file:') return fetchFiltered(input, init);
    if (!/\.json(?:[?#]|$)/i.test(url)) return fetchFiltered(input, init);
    var key;
    try { key = new URL(url, location.href).pathname; } catch (e) { return fetchFiltered(input, init); }
    if (inflight[key]) return inflight[key].then(function (res) { return res.clone(); });
    var hit = recent[key];
    if (hit && Date.now() - hit.at < TTL) return Promise.resolve(hit.res.clone());
    var pending = fetchFiltered(input, init).then(function (res) {
      recent[key] = { at: Date.now(), res: res.clone() };
      delete inflight[key];
      return res;
    }, function (err) {
      delete inflight[key];
      throw err;
    });
    inflight[key] = pending;
    return pending.then(function (res) { return res.clone(); });
  };
  window.__manyueJsonDedupe = true;

  /* 兜底：接口以外的静态/内联文本如果仍带姓名，直接隐藏它所在的最小条目。 */
  var UNIT_SELECTOR = 'li, tr, article, .card, .anti-item, .goal-admin-item, .goal-task, .routine-item, .unfinished-item, .topic-row, .board-row, .tb-item, .spot-post, .focus-post, .variety-row, .tp-row, .mev-topic, .lyw-hot-item, .hotrise-item, .task-progress-item';
  function hideBlockedText(root) {
    if (!root || root.nodeType !== 1 || !root.isConnected) return;
    if (!nameHit(root.textContent)) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [];
    var node;
    while ((node = walker.nextNode())) {
      if (nameHit(node.nodeValue)) nodes.push(node);
    }
    nodes.forEach(function (textNode) {
      var el = textNode.parentElement;
      if (!el) return;
      if (el.closest('script, style, input, textarea, select, option, [contenteditable="true"]')) return;
      var unit = el.closest(UNIT_SELECTOR);
      if (!unit || unit === document.body || unit === document.documentElement) unit = el;
      unit.classList.add(HIDDEN_CLASS);
    });
  }
  function bootMemberGuard() {
    hideBlockedText(document.body);
    if (!window.MutationObserver) return;
    var queue = [];
    var timer = 0;
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        Array.prototype.forEach.call(record.addedNodes || [], function (added) {
          if (added.nodeType === 1) queue.push(added);
          else if (added.nodeType === 3 && added.parentElement) queue.push(added.parentElement);
        });
      });
      if (!queue.length || timer) return;
      timer = setTimeout(function () {
        timer = 0;
        var list = queue;
        queue = [];
        list.forEach(hideBlockedText);
      }, 120);
    }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootMemberGuard);
  else bootMemberGuard();
})();
