
(function () {
  var SESSION_KEY = 'manyue.anti.session.v1';
  var LAST_KEY = 'manyue.wbTool.last.v1';
  var CFG = {
    url: String(window.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    key: String(window.SUPABASE_ANON_KEY || '').trim()
  };
  var pollTimer = null;
  var currentRequest = null;
  var currentResult = null;

  function $(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function safeUrl(value) {
    var text = String(value || '');
    return /^(?:https?:\/\/|sinaweibo:\/\/)/i.test(text) ? text : '#';
  }
  function readSession() {
    try {
      var session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!session || !session.access_token || Number(session.expires_at) < Date.now() + 30000) return null;
      return session;
    } catch (e) { return null; }
  }
  function setAuthTag() {
    var tag = $('wbToolAuth');
    if (!tag) return;
    tag.textContent = '无需登录';
  }
  function setStatus(message, kind) {
    var el = $('wbToolStatus');
    if (!el) return;
    el.textContent = message || '';
    el.className = 'wb-status' + (kind ? ' is-' + kind : '');
  }
  function fmtWhen(value) {
    var text = String(value || '');
    if (!text) return '';
    var t = Date.parse(text);
    if (!isFinite(t)) return text;
    var d = new Date(t);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function api(path, options) {
    options = options || {};
    var headers = { apikey: CFG.key };
    if (options.token) headers.Authorization = 'Bearer ' + options.token;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.prefer) headers.Prefer = options.prefer;
    return fetch(CFG.url + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      cache: 'no-store'
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) {}
        if (!res.ok) {
          var err = new Error('HTTP ' + res.status);
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }
  function normalizeTriggerQueue(value) {
    if (!value || typeof value !== 'object') return [];
    if (Array.isArray(value.requests)) {
      return value.requests.filter(function (item) { return item && item.id && item.workflow; });
    }
    if (value.id && value.workflow) return [value];
    return [];
  }
  function sanitizeQueueItems(queue) {
    return (Array.isArray(queue) ? queue : []).map(function (item) {
      if (!item || typeof item !== 'object') return item;
      if (!('by' in item) && !('email' in item)) return item;
      var copy = Object.assign({}, item);
      delete copy.by;
      delete copy.email;
      return copy;
    });
  }
  function writeQueue(request, attempt) {
    var session = readSession();
    if (!session) {
      var noSession = new Error('请先登录管理员');
      noSession.notAdmin = true;
      return Promise.reject(noSession);
    }
    if (!CFG.url || !CFG.key) return Promise.reject(new Error('缺少 Supabase 配置'));
    return api('/rest/v1/site_config?select=key,value,updated_at&key=eq.weibo_comments_task', { token: session.access_token })
      .then(function (rows) {
        var row = rows && rows[0];
        var queue = sanitizeQueueItems(normalizeTriggerQueue(row && row.value));
        if (!queue.some(function (item) { return String(item.id) === request.id; })) queue.push(request);
        queue = queue.slice(-20);
        if (row) {
          return api('/rest/v1/site_config?key=eq.weibo_comments_task&updated_at=eq.' + encodeURIComponent(row.updated_at), {
            method: 'PATCH',
            token: session.access_token,
            body: { value: { requests: queue }, updated_at: new Date().toISOString() },
            prefer: 'return=representation'
          }).then(function (updatedRows) {
            if (!Array.isArray(updatedRows) || !updatedRows.length) {
              var conflict = new Error('队列更新冲突');
              conflict.conflict = true;
              throw conflict;
            }
            return updatedRows;
          });
        }
        return api('/rest/v1/site_config', {
          method: 'POST',
          token: session.access_token,
          body: { key: 'weibo_comments_task', value: { requests: queue } },
          prefer: 'return=representation'
        });
      })
      .catch(function (err) {
        if (err && err.conflict && attempt < 2) return writeQueue(request, attempt + 1);
        throw err;
      });
  }
  function submitRequest(request) {
    return api('/rest/v1/rpc/submit_weibo_comment_request', {
      method: 'POST',
      body: {
        p_id: request.id,
        p_url: request.inputs.url,
        p_keywords: request.inputs.keywords,
        p_max: Number(request.inputs.max) || 20
      }
    });
  }
  function readLast() {
    try {
      var last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null');
      if (!last || !last.id) return null;
      if (last.at && Date.now() - Date.parse(last.at) > 24 * 60 * 60 * 1000) return null;
      return last;
    } catch (e) { return null; }
  }
  function sanitizeExistingQueue() {
    var session = readSession();
    if (!session || !CFG.url || !CFG.key) return;
    api('/rest/v1/site_config?select=key,value,updated_at&key=eq.data_trigger', { token: session.access_token })
      .then(function (rows) {
        var row = rows && rows[0];
        if (!row) return null;
        var original = normalizeTriggerQueue(row.value);
        var queue = sanitizeQueueItems(original);
        if (JSON.stringify(queue) === JSON.stringify(original)) return null;
        return api('/rest/v1/site_config?key=eq.data_trigger&updated_at=eq.' + encodeURIComponent(row.updated_at), {
          method: 'PATCH',
          token: session.access_token,
          body: { value: { requests: queue }, updated_at: new Date().toISOString() },
          prefer: 'return=representation'
        }).catch(function () {});
      })
      .catch(function () {});
  }
  function saveLast(request) {
    try { localStorage.setItem(LAST_KEY, JSON.stringify(request)); } catch (e) {}
  }
  function clearLast() {
    try { localStorage.removeItem(LAST_KEY); } catch (e) {}
  }
  function fetchJson(url) {
    return fetch(url + (url.indexOf('?') >= 0 ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null; })
      .catch(function () { return null; });
  }
  function poll(request) {
    clearTimeout(pollTimer);
    var startedAt = Date.now();
    function tick() {
      fetchJson('./weibo-comments.json').then(function (file) {
        var result = file && file.results && file.results[request.id];
        if (result) {
          renderResult(result);
          return;
        }
        if (Date.now() - startedAt > 5 * 60 * 1000) {
          setStatus('专用任务 5 分钟内没有返回结果，请稍后刷新页面或重新提交。', 'err');
          return;
        }
        setStatus('已提交给专用提取任务，正在抓取评论…', 'ok');
        pollTimer = setTimeout(tick, 2000);
      });
    }
    tick();
  }
  function commentWebUrl(post, item) {
    var postMid = post && post.mid;
    if (!postMid) return (item && item.link) || '';
    var cid = item.isReply ? (item.rootId || item.id) : item.id;
    var url = 'https://m.weibo.cn/detail/' + encodeURIComponent(postMid) + '?cid=' + encodeURIComponent(cid);
    if (item.isReply) url += '&rid=' + encodeURIComponent(item.id);
    return url;
  }
  function commentAppUrl(item) {
    var scheme;
    if (item.isReply) {
      scheme = 'sinaweibo://detailbulletincomment?is_show_bulletin=2&comment_id=' +
        encodeURIComponent(item.id) + '&anchor_id=' + encodeURIComponent(item.rootId || item.id);
    } else {
      scheme = 'sinaweibo://detailbulletincomment?is_show_bulletin=3&comment_id=' +
        encodeURIComponent(item.id);
    }
    return scheme;
  }
  function commentAppShareUrl(item) {
    return 'https://weibo.cn/sinaurl?goto=' + encodeURIComponent(commentAppUrl(item));
  }
  function preferAppLink() {
    return /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(navigator.userAgent || '');
  }
  function renderResult(result) {
    var wrap = $('wbToolResults');
    var actions = $('wbToolActions');
    if (!wrap) return;
    if (!result || result.status !== 'ok') {
      wrap.innerHTML = '<p class="wb-empty">提取失败：' + esc(result && result.error ? result.error : '未知错误') + '</p>';
      if (actions) actions.hidden = true;
      setStatus('提取失败：' + (result && result.error ? result.error : '未知错误'), 'err');
      return;
    }
    var comments = Array.isArray(result.comments) ? result.comments : [];
    var post = result.post || {};
    var fetched = result.fetched != null ? Number(result.fetched) : 0;
    var total = result.totalReported != null ? Number(result.totalReported) : null;
    var coverage = '';
    if (result.note || result.truncated || result.loginRequired) {
      coverage = '<p class="wb-coverage">' +
        esc(result.note || '游客访问只能获取部分评论，更多评论需要登录微博后翻页。') +
        (total != null ? '（已抓取 ' + fetched + ' / 共 ' + total + ' 条）' : '') +
        '</p>';
    }
    var postHtml = '<div class="wb-post">' +
      '<div class="wb-post-title">' + (post.author ? esc(post.author) + ' · ' : '') +
      '<a href="' + esc(safeUrl(post.url)) + '" target="_blank" rel="noopener">打开原微博</a></div>' +
      (post.text ? '<p class="wb-post-text">' + esc(post.text) + '</p>' : '') +
      '</div>';
    var listHtml = '';
    if (!comments.length) {
      listHtml = '<p class="wb-empty">没有命中关键词的评论。' +
        (result.keywords && result.keywords.length ? '（关键词：' + esc(result.keywords.join('、')) + '）' : '') + '</p>';
    } else {
      listHtml = '<div class="wb-results">' + comments.map(function (item) {
        var meta = [];
        if (item.likes != null) meta.push('赞 ' + Number(item.likes));
        if (item.createdAt) meta.push(fmtWhen(item.createdAt));
        if (item.picCount) meta.push('含图 ' + Number(item.picCount));
        if (item.isReply) meta.push('回复');
        var webUrl = commentWebUrl(post, item);
        var appUrl = commentAppUrl(item);
        var webLink = '<a class="wb-comment-link" href="' + esc(safeUrl(webUrl)) +
          '" target="_blank" rel="noopener">网页查看</a>';
    var appLink = '<a class="wb-comment-link" href="' + esc(safeUrl(commentAppShareUrl(item))) +
      '" data-app-scheme="' + esc(appUrl) + '" data-web-fallback="' + esc(safeUrl(webUrl)) +
      '" title="需安装微博 App">手机 App 直达</a>';
        return '<article class="wb-comment">' +
          '<div class="wb-comment-head"><b>' + esc(item.author || '未知用户') + '</b><span>' + esc(meta.join(' · ')) + '</span></div>' +
          '<p class="wb-comment-text">' + esc(item.text) + '</p>' +
          '<div class="wb-comment-actions">' +
          (preferAppLink() ? appLink + webLink : webLink + appLink) +
          (item.isReply ? '<span class="wb-comment-tag">回复</span>' : '') +
          '</div></article>';
      }).join('') + '</div>';
    }
    wrap.innerHTML = postHtml + coverage +
      '<p class="wb-result-count">命中 ' + comments.length + ' 条 / 已抓取 ' + fetched + ' 条' +
      (result.matched != null && Number(result.matched) !== comments.length ? ' / 匹配 ' + Number(result.matched) + ' 条' : '') +
      (result.keywords && result.keywords.length ? ' · 关键词：' + esc(result.keywords.join('、')) : '') + '</p>' +
      listHtml;
    if (actions) actions.hidden = comments.length === 0;
    currentResult = result;
    setStatus('提取完成：找到 ' + comments.length + ' 条命中关键词的评论。' + (result.truncated ? '（游客可见范围有限）' : ''), 'ok');
  }
  function copyFallback(text, done) {
    var area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(area);
    done(ok);
  }
  function copyLinks(kind) {
    if (!currentResult || !currentResult.comments || !currentResult.comments.length) {
      setStatus('还没有可复制的评论链接。', 'err');
      return;
    }
    var post = currentResult.post || {};
    var web = kind === 'web';
    var links = currentResult.comments.map(function (item) {
    return web ? commentWebUrl(post, item) : commentAppShareUrl(item);
    }).filter(Boolean).join('\n');
    if (!links) {
      setStatus('还没有可复制的评论链接。', 'err');
      return;
    }
    function done(ok) {
      setStatus(ok ? '已复制 ' + currentResult.comments.length + ' 条' + (web ? '网页' : '手机直达') + '链接。' : '复制失败，请手动复制。', ok ? 'ok' : 'err');
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(links).then(function () { done(true); }, function () { copyFallback(links, done); });
    } else {
      copyFallback(links, done);
    }
  }
  function clearAll() {
    clearTimeout(pollTimer);
    currentRequest = null;
    currentResult = null;
    clearLast();
    var wrap = $('wbToolResults');
    var actions = $('wbToolActions');
    if (wrap) wrap.innerHTML = '';
    if (actions) actions.hidden = true;
    setStatus('已清空。');
  }
  function onSubmit(event) {
    event.preventDefault();
    var url = String(($('wbToolUrl') || {}).value || '').trim();
    var keywordsRaw = String(($('wbToolKeywords') || {}).value || '').trim();
    var max = Math.max(1, Math.min(20, Number(($('wbToolMax') || {}).value) || 20));
    if (!url) {
      setStatus('请粘贴一条微博链接。', 'err');
      return;
    }
    var keywords = keywordsRaw.split(/[\s,，、;；|]+/).filter(Boolean).slice(0, 20);
    var id = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8);
    var request = {
      id: id,
      workflow: 'weibo-comments.yml',
      inputs: {
        request_id: id,
        url: url,
        keywords: keywords.join(' '),
        max: String(max)
      },
      label: '微博评论提取',
      source: '',
      at: new Date().toISOString()
    };
    var button = $('wbToolSubmit');
    if (button) { button.disabled = true; button.textContent = '提交中…'; }
    setStatus('正在提交提取请求…');
    submitRequest(request).then(function () {
      saveLast({ id: id, url: url, keywords: keywordsRaw, max: max, at: request.at });
      currentRequest = request;
      var wrap = $('wbToolResults');
      var actions = $('wbToolActions');
      if (wrap) wrap.innerHTML = '';
      if (actions) actions.hidden = true;
      setStatus('已提交给专用提取任务，通常 30~60 秒内出结果。', 'ok');
      poll(request);
    }).catch(function (err) {
      if (err && (err.status === 404 || (err.data && String(err.data.code) === 'PGRST202'))) {
        setStatus('免登录提交尚未启用：请先在 Supabase SQL Editor 执行 20261214170000_weibo_comment_public_queue.sql，再重试。', 'err');
      }
      else setStatus('提交失败：' + (err && err.message ? err.message : '未知错误'), 'err');
    }).then(function () {
      if (button) { button.disabled = false; button.textContent = '提取评论'; }
    });
  }
  function init() {
    if (!$('wbToolForm')) return;
    document.addEventListener('click', function (event) {
      var link = event.target && event.target.closest ? event.target.closest('[data-app-scheme]') : null;
      if (!link) return;
      var scheme = link.getAttribute('data-app-scheme') || '';
      var fallback = link.getAttribute('data-web-fallback') || '';
      if (!scheme) return;
      event.preventDefault();
      try { window.location.href = scheme; } catch (e) {}
      var started = Date.now();
      setTimeout(function () {
        if (!document.hidden && document.hasFocus && document.hasFocus() && Date.now() - started < 6000) {
          window.location.href = fallback;
        }
      }, 2200);
    });
    $('wbToolForm').addEventListener('submit', onSubmit);
    $('wbToolCopy').addEventListener('click', function () { copyLinks('app'); });
    if ($('wbToolCopyWeb')) $('wbToolCopyWeb').addEventListener('click', function () { copyLinks('web'); });
    $('wbToolClear').addEventListener('click', clearAll);
    setAuthTag();
    sanitizeExistingQueue();
    setInterval(setAuthTag, 3000);
    var last = readLast();
    if (last) {
      if (last.url) $('wbToolUrl').value = last.url;
      if (last.keywords) $('wbToolKeywords').value = last.keywords;
      if (last.max) $('wbToolMax').value = Math.max(1, Math.min(20, Number(last.max) || 20));
      currentRequest = { id: last.id };
      setStatus('正在查看上次提交的提取结果…');
      poll(last);
    } else {
      setStatus('粘贴微博链接和关键词，点击「提取评论」。');
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
