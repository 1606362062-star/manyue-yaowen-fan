#!/usr/bin/env node
/**
 * 诊断爱奇艺「选集」到底能从哪个公开入口拿到。
 *
 * 背景：站内热度是从节目页 HTML 解析的，一直正常；分集列表走 mesh 搜索 + base_info，
 * 最近整批拿不到，页面就只剩一条物料。这个脚本只读公开页面，把每个入口的可达性和
 * 能解析出的期数打出来，方便决定改用哪条路。
 *
 * 用法：node scripts/probe-iqiyi.mjs
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ALBUM_ID = '6206056351576301';
const ALBUM_PATH = 'a_1qa82m2hda9';
const SEARCH_KEY = '宇宙闪烁请注意第2季';
const log = (...parts) => console.log('[probe]', ...parts);

async function grab(url, headers) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...(headers || {}) }, redirect: 'follow' });
  const text = await res.text();
  return { status: res.status, len: text.length, text, finalUrl: res.url };
}
function show(label, res, extra) {
  log(label, 'HTTP', res.status, 'bytes', res.len, res.finalUrl !== undefined ? '-> ' + res.finalUrl.slice(0, 90) : '', extra || '');
}
function markers(label, text, list) {
  const hit = list.filter((m) => text.indexOf(m) >= 0);
  log(label, 'markers:', hit.join(', ') || '(none)');
}
function around(text, needle, span) {
  const i = text.indexOf(needle);
  if (i < 0) return '';
  return text.slice(Math.max(0, i - 40), i + span).replace(/\s+/g, ' ');
}
function episodeTitles(text) {
  const out = [];
  const re = /"(?:short_?[dD]isplay_?[nN]ame|title|name)"\s*:\s*"([^"]{2,60})"/g;
  let m;
  while ((m = re.exec(text)) && out.length < 40) {
    if (/第\s*\d+\s*期|抢鲜|花絮|纯享|发布会|陪看|预告/.test(m[1])) out.push(m[1]);
  }
  return out;
}
function tvidLinks(text) {
  const set = new Set();
  const re = /v_([a-z0-9]{8,})\.html/g;
  let m;
  while ((m = re.exec(text)) && set.size < 40) set.add(m[1]);
  return Array.from(set);
}

async function main() {
  log('runner time', new Date().toISOString());

  /* 1) 节目页 HTML（热度就是从这里解析的，先确认它仍然可达） */
  const desktop = await grab('https://www.iqiyi.com/' + ALBUM_PATH + '.html', {
    referer: 'https://www.iqiyi.com/', accept: 'text/html,application/xhtml+xml'
  });
  show('album desktop html', desktop);
  markers('album desktop html', desktop.text, ['entity_id', 'storeId', 'storefront', 'album-video-list', 'ivbar', 'playerData', 'window.__initial_state', 'data-player', '选集', '热度']);
  log('album desktop 第N期 命中', episodeTitles(desktop.text).slice(0, 12).join(' | ') || '(none)');
  log('album desktop entity_id 片段', around(desktop.text, 'entity_id', 160) || '(none)');
  log('album desktop albumId 片段', around(desktop.text, ALBUM_ID, 120) || '(none)');
  log('album desktop tvid 链接数', tvidLinks(desktop.text).length, tvidLinks(desktop.text).slice(0, 6).join(','));

  /* 2) 移动端节目页 */
  const mobile = await grab('https://m.iqiyi.com/a_' + ALBUM_PATH.replace(/^a_/, '') + '.html', {
    'User-Agent': MOBILE_UA, referer: 'https://m.iqiyi.com/'
  });
  show('album mobile html', mobile, '(mobile UA)');
  log('album mobile 第N期 命中', episodeTitles(mobile.text).slice(0, 12).join(' | ') || '(none)');
  log('album mobile tvid 链接数', tvidLinks(mobile.text).length);

  /* 3) mesh 搜索：现在脚本靠它拿 autoPlayVideo，看它到底通不通 */
  const searchUrl = 'https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?' + new URLSearchParams({
    key: SEARCH_KEY, pageSize: '25', pu: '', scale: '200', userVip: '0', osShortName: 'win10', src: 'pc'
  });
  try {
    const search = await grab(searchUrl, { origin: 'https://www.iqiyi.com', referer: 'https://www.iqiyi.com/' });
    show('mesh search', search);
    log('mesh search 片段', search.text.slice(0, 240).replace(/\s+/g, ' '));
    log('mesh search 命中 qipuId', (search.text.match(/"qipuId":"?\d+"?/g) || []).slice(0, 5).join(','));
    log('mesh search 命中 autoPlayVideo', search.text.indexOf('autoPlayVideo') >= 0 ? 'yes' : 'no');
  } catch (e) {
    log('mesh search FAILED', e.message);
  }

  /* 4) base_info：需要 entity_id，节目页里如果能扒到就用它试一次 */
  const ent = (desktop.text.match(/entity_id["'\s:=]+(\d{6,})/) || [])[1] || '';
  log('从节目页解析到 entity_id', ent || '(none)');
  if (ent) {
    try {
      const base = await grab('https://www.iqiyi.com/prelw/tvg/v2/lw/base_info?entity_id=' + ent, { referer: 'https://www.iqiyi.com/' });
      show('base_info (unsigned)', base);
      log('base_info 片段', base.text.slice(0, 200).replace(/\s+/g, ' '));
    } catch (e) {
      log('base_info FAILED', e.message);
    }
  }

  /* 5) 备用：站内专辑选集接口（无需签名，返回 JSON） */
  const alt = [
    'https://pcw.iqiyi.com/pcaja?name=getAlbumDetail&albumId=' + ALBUM_ID,
    'https://sj.iqiyi.com/d/albumDetail?albumId=' + ALBUM_ID,
    'https://pcd.qiyi.com/portal/lw/v3/album/' + ALBUM_ID
  ];
  for (const url of alt) {
    try {
      const res = await grab(url, { referer: 'https://www.iqiyi.com/' });
      show('alt ' + url.slice(8, 40), res);
      log('alt 片段', res.text.slice(0, 160).replace(/\s+/g, ' '));
    } catch (e) {
      log('alt ' + url.slice(8, 40) + ' FAILED', e.message);
    }
  }
}

main().catch((e) => { console.error('[probe] fatal', e && e.message ? e.message : e); process.exitCode = 1; });
