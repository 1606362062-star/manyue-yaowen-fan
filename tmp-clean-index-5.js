
(function () {
  var ua = navigator.userAgent || '';
  var IS_WECHAT = /MicroMessenger/i.test(ua);
  var IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);
  var tip = document.getElementById('openTip');
  var tipDesc = document.getElementById('openTipDesc');
  var tipCopy = document.getElementById('openTipCopy');
  var tipClose = document.getElementById('openTipClose');
  var tipDismiss = document.getElementById('openTipDismiss');
  var tipUrl = '';

  function weiboUrl(url) {
    return /^https?:\/\/(?:[\w-]+\.)*(?:weibo\.com|weibo\.cn)\//i.test(String(url || ''));
  }
  function blockedUrl(url) {
    return weiboUrl(url) || /^https?:\/\/(?:[\w-]+\.)*xiaohongshu\.com\//i.test(String(url || ''));
  }
  function showTip(url) {
    tipUrl = url || '';
    if (tipCopy) tipCopy.textContent = '复制链接';
    if (tip) tip.hidden = false;
  }
  function hideTip() {
    if (tip) tip.hidden = true;
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {});
    }
    var area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:-200px;left:0;opacity:0;';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(area);
    return Promise.resolve();
  }
  if (tip) {
    if (tipCopy) tipCopy.addEventListener('click', function () {
      copyText(tipUrl).then(function () {
        tipCopy.textContent = '已复制';
        window.setTimeout(function () {
          if (tipCopy) tipCopy.textContent = '复制链接';
        }, 1800);
      });
    });
    if (tipClose) tipClose.addEventListener('click', hideTip);
    if (tipDismiss) tipDismiss.addEventListener('click', hideTip);
    tip.addEventListener('click', function (event) {
      if (event.target === tip) hideTip();
    });
    document.addEventListener('keydown', function (event) {
      if ((event.key === 'Escape' || event.key === 'Esc') && !tip.hidden) hideTip();
    });
  }

  function schemeOf(link) {
    var app = String(link.getAttribute('data-app') || '').trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(app) && !/^https?:/i.test(app)) return app;
    var href = String(link.getAttribute('href') || '').trim();
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(href) && !/^https?:/i.test(href)) return href;
    return '';
  }
  function webOf(link) {
    var web = String(link.getAttribute('data-web') || link.getAttribute('data-weibo-web') || '').trim();
    if (!web) {
      var href = String(link.getAttribute('href') || '').trim();
      if (/^https?:/i.test(href)) web = href;
    }
    return web;
  }
  function tryScheme(scheme) {
    var frame = document.createElement('iframe');
    frame.style.cssText = 'display:none;width:0;height:0;border:0;';
    frame.setAttribute('aria-hidden', 'true');
    frame.src = scheme;
    document.body.appendChild(frame);
    window.setTimeout(function () {
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    }, 1500);
  }

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var link = event.target && event.target.closest ? event.target.closest('a') : null;
    if (!link) return;
    var scheme = schemeOf(link);
    var web = webOf(link);
    var wechatUrl = String(link.getAttribute('data-wechat') || '').trim();

    // 微信内置浏览器：不允许跳外部 App，微博/小红书网页也被拦；直接给复制提示。
    if (IS_WECHAT) {
      if (blockedUrl(web)) {
        event.preventDefault();
        showTip(web);
        return;
      }
      if (wechatUrl) {
        event.preventDefault();
        window.location.href = wechatUrl;
        return;
      }
      if (scheme && /^https?:/i.test(web)) {
        event.preventDefault();
        window.location.href = web;
        return;
      }
      return;
    }

    // 其他浏览器：先用隐藏 iframe 唤起 App，没起来就回落网页。
    if (!IS_MOBILE || !scheme) return;
    event.preventDefault();
    tryScheme(scheme);
    var started = Date.now();
    window.setTimeout(function () {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - started > 3000) return;
      if (web) window.location.href = web;
    }, 1100);
  });
})();
