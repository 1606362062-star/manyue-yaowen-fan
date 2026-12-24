(function () {
  'use strict';

  function trim(value) { return String(value == null ? '' : value).trim(); }
  function enc(value) { return encodeURIComponent(String(value || '')); }
  function platformKey(value) {
    var p = trim(value);
    if (/^b站$/i.test(p)) return 'b站';
    return p;
  }
  function douyinReport(type, id) {
    var url = 'https://aweme.snssdk.com/falcon/douyin_falcon/report/?report_type=' + type +
      '&object_id=' + enc(id);
    if (type === 'user') {
      url += '&sec_object_id=' + enc(id) + '&owner_id=' + enc(id) + '&sec_owner_id=' + enc(id);
    }
    return url + '&enter_from=aweme_reflow&hide_nav_bar=1&should_full_screen=1';
  }
  function weiboReport(id, type) {
    return 'https://service.account.weibo.com/reportspamobile?rid=' + enc(id) +
      '&type=' + type + '&from=40000&luicode=10000001';
  }
  function isReportUrl(url) {
    return /aweme\.snssdk\.com\/falcon\/douyin_falcon\/report/i.test(url) ||
      /service\.account\.weibo\.com\/reportspamobile/i.test(url) ||
      /^xhsdiscover:\/\/report/i.test(url);
  }
  function isShortLink(value) {
    var u = extractUrl(value);
    return /^(?:https?:\/\/)?(?:v\.douyin\.com|t\.cn|xhslink\.(?:cn|com)|b23\.tv|douc\.cc)\//i.test(u);
  }
  function resolveShortLink(value) {
    var u = extractUrl(value);
    if (!u || !isShortLink(u) || typeof fetch !== 'function') return Promise.resolve('');
    var cacheKey = 'guard_short_links_v1';
    var cache = {};
    try { cache = JSON.parse(localStorage.getItem(cacheKey) || '{}') || {}; } catch (e) {}
    if (cache[u]) return Promise.resolve(cache[u]);
    return fetch('https://api.microlink.io/?url=' + encodeURIComponent(u), {
      headers: { Accept: 'application/json' }
    }).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (data) {
      var finalUrl = data && data.data && data.data.url;
      if (!finalUrl) return '';
      try {
        cache[u] = finalUrl;
        localStorage.setItem(cacheKey, JSON.stringify(cache));
      } catch (e) {}
      return finalUrl;
    }).catch(function () { return ''; });
  }
  function extractUrl(value) {
    var s = trim(value);
    if (!s) return '';
    var m = s.match(/https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/i);
    if (m) return m[0].replace(/[),.;!?，。；、）】]+$/g, '');
    if (/^(xhsdiscover|sinaweibo|bilibili|bili|douban):/i.test(s)) return s;
    return '';
  }

  function build(platform, category, contentUrl) {
    var p = platformKey(platform);
    var c = trim(category) || 'note';
    var u = extractUrl(contentUrl);

    if (!u) return { url: '', kind: 'none', message: '未识别到 http(s) 链接，请粘贴内容链接或完整分享文案' };
    if (isReportUrl(u)) return { url: u, kind: 'report', message: '内容链接已经是官方举报链接' };

    if (p === '抖音') {
      var m;
      if (/v\.douyin\.com/i.test(u)) {
        return { url: '', kind: 'none', message: '抖音短链无法直接解析，请先打开短链获取完整视频/图文链接，或手动填写守护链接' };
      }
      m = u.match(/(?:douyin|iesdouyin)\.com\/(?:share\/)?user\/([A-Za-z0-9_-]+)/i) ||
        u.match(/[?&]sec_uid=([A-Za-z0-9_-]+)/i);
      if (m) return { url: douyinReport('user', decodeURIComponent(m[1])), kind: 'report', category: 'account', message: '已生成抖音账号举报链接' };
      m = u.match(/(?:douyin|iesdouyin)\.com\/(?:share\/)?video\/(\d+)/i) || u.match(/[?&]modal_id=(\d+)/i);
      if (m) return { url: douyinReport('video', m[1]), kind: 'report', category: 'note', message: '已生成抖音视频举报链接' };
      m = u.match(/(?:douyin|iesdouyin)\.com\/(?:share\/)?(?:note|slides?|images?)\/(\d+)/i);
      if (m) return { url: douyinReport('images', m[1]), kind: 'report', category: 'note', message: '已生成抖音图文举报链接' };
      return { url: '', kind: 'none', message: '未识别出抖音视频/图文 ID，请手动填写守护链接' };
    }

    if (p === '微博') {
      var w;
      w = u.match(/weibo\.(?:com|cn)\/status\/([A-Za-z0-9]+)/i) ||
        u.match(/weibo\.(?:com|cn)\/detail\/([A-Za-z0-9]+)/i) ||
        u.match(/m\.weibo\.cn\/detail\/([A-Za-z0-9]+)/i) ||
        u.match(/weibo\.(?:com|cn)\/n\/[^/]+\/([A-Za-z0-9]+)/i) ||
        u.match(/weibo\.(?:com|cn)\/\d{3,}\/([A-Za-z0-9]{4,})/i) ||
        u.match(/weibo\.(?:com|cn)\/tv\/show\/\d+:([A-Za-z0-9]+)/i);
      if (w) return { url: weiboReport(w[1], 1), kind: 'report', category: 'note', message: '已生成微博内容举报链接' };
      w = u.match(/weibo\.(?:com|cn)\/u\/(\d+)/i) ||
        u.match(/m\.weibo\.cn\/u\/(\d+)/i) ||
        u.match(/weibo\.(?:com|cn)\/profile\/(\d+)/i) ||
        u.match(/weibo\.(?:com|cn)\/(\d{5,})(?:[/?#]|$)/i);
      if (w) return { url: weiboReport(w[1], 3), kind: 'report', category: 'account', message: '已生成微博账号举报链接' };
      return { url: '', kind: 'none', message: '未识别出微博内容 ID，请手动填写守护链接' };
    }

    if (p === '小红书') {
      var x;
      x = u.match(/(?:xiaohongshu|rednote)\.com\/user\/profile\/([A-Za-z0-9]+)/i) ||
        u.match(/(?:xiaohongshu|rednote)\.com\/user\/([A-Za-z0-9]+)/i);
      if (x) return { url: 'xhsdiscover://report?type=user&id=' + enc(x[1]) + '&source=profile', kind: 'report', category: 'account', message: '已生成小红书账号举报 scheme' };
      x = u.match(/(?:xiaohongshu|rednote)\.com\/(?:explore|discovery\/item)\/([0-9a-f]{24})/i) ||
        u.match(/[?&]note_id=([0-9a-f]{24})/i);
      if (x) return { url: 'xhsdiscover://report?type=note&id=' + enc(x[1]), kind: 'report', category: 'note', message: '已生成小红书笔记举报 scheme' };
      return { url: '', kind: 'none', message: '未识别出小红书笔记 ID，请手动填写守护链接' };
    }

    if (p === 'b站') {
      var b;
      if (/b23\.tv/i.test(u)) {
        return { url: 'bilibili://forward?-Btarget=' + enc(u), kind: 'content', message: 'B站短链已生成 App 跳转；如需举报请在 App 内操作' };
      }
      b = u.match(/space\.bilibili\.com\/(\d+)/i);
      if (b) return { url: 'bilibili://space/' + b[1], kind: 'content', category: 'account', message: '已生成 B站主页 App 链接；B站没有公开直达举报页' };
      b = u.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]+)/i);
      if (b) return { url: 'bilibili://video/' + b[1], kind: 'content', category: 'note', message: '已生成 B站视频 App 链接；B站没有公开直达举报页' };
      b = u.match(/bilibili\.com\/video\/av(\d+)/i);
      if (b) return { url: 'bilibili://video/av' + b[1], kind: 'content', category: 'note', message: '已生成 B站视频 App 链接；B站没有公开直达举报页' };
      b = u.match(/bilibili\.com\/read\/cv(\d+)/i);
      if (b) return { url: 'bilibili://article/' + b[1], kind: 'content', category: 'note', message: '已生成 B站专栏 App 链接；B站没有公开直达举报页' };
      b = u.match(/bilibili\.com\/bangumi\/play\/ep(\d+)/i);
      if (b) return { url: 'bilibili://bangumi/episode/' + b[1], kind: 'content', category: 'note', message: '已生成 B站番剧 App 链接；B站没有公开直达举报页' };
      if (/bilibili\.com\//i.test(u)) {
        return { url: 'bilibili://forward?-Btarget=' + enc(u), kind: 'content', message: '已生成 B站官方页面跳转；B站没有公开直达举报页' };
      }
      return { url: '', kind: 'none', message: '未识别出 B站内容 ID，请手动填写守护链接' };
    }

    if (p === '豆瓣') {
      var d;
      var dd = u;
      var dispatch = u.match(/douban\.com\/doubanapp\/dispatch[^#]*?[?&]uri=([^&#]+)/i);
      if (dispatch) {
        try {
          var dispatchPath = decodeURIComponent(dispatch[1]);
          if (dispatchPath.charAt(0) === '/') dispatchPath = dispatchPath.slice(1);
          if (dispatchPath) dd = 'https://www.douban.com/' + dispatchPath;
        } catch (e) {}
      }
      d = dd.match(/douban\.com\/people\/([^/?#]+)/i);
      if (d) return { url: 'douban://douban.com/people/' + enc(d[1]), kind: 'content', category: 'account', message: '已生成豆瓣主页 App 链接；豆瓣没有公开直达举报页' };
      d = dd.match(/douban\.com\/group\/topic\/(\d+)/i);
      if (d) return { url: 'douban://douban.com/group/topic/' + d[1], kind: 'content', category: 'note', message: '已生成豆瓣帖子 App 链接；豆瓣没有公开直达举报页' };
      d = dd.match(/douban\.com\/status\/(\d+)/i);
      if (d) return { url: 'douban://douban.com/status/' + d[1], kind: 'content', category: 'note', message: '已生成豆瓣广播 App 链接；豆瓣没有公开直达举报页' };
      d = dd.match(/douban\.com\/note\/(\d+)/i);
      if (d) return { url: 'douban://douban.com/note/' + d[1], kind: 'content', category: 'note', message: '已生成豆瓣日记 App 链接；豆瓣没有公开直达举报页' };
      d = dd.match(/douban\.com\/review\/(\d+)/i);
      if (d) return { url: 'douban://douban.com/review/' + d[1], kind: 'content', category: 'note', message: '已生成豆瓣影评 App 链接；豆瓣没有公开直达举报页' };
      if (/douban\.com\//i.test(dd)) {
        return { url: dd, kind: 'content', message: '已使用豆瓣官方页面链接；豆瓣没有公开直达举报页' };
      }
      return { url: '', kind: 'none', message: '未识别出豆瓣内容 ID，请手动填写守护链接' };
    }

    return { url: '', kind: 'none', message: '当前平台暂不支持自动生成，请手动填写守护链接' };
  }

  window.GuardLinks = { build: build, extractUrl: extractUrl, isShortLink: isShortLink, resolveShortLink: resolveShortLink };
})();
