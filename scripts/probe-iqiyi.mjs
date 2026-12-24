#!/usr/bin/env node
/**
 * 只读探测 v2：定位「正片期数整批拿不到」断在哪一环。
 *
 *   1) mesh 搜索：album 是否带 autoPlayVideo，pageUrl / playUrl 长什么样，prevues 多少条
 *   2) 节目页 HTML：v_xxx.html 与 tvId/tvid，以及「第N期」标题是否被 \uXXXX 转义
 *   3) base_info：分别用上面拿到的 id 换算 entity_id 直接请求，看能解析出几行分集
 *
 * 只读公开页面与公开接口，不写任何数据文件。
 * 用法：node scripts/probe-iqiyi.mjs
 */
import crypto from 'node:crypto';

const ALBUM_ID = '6206056351576301';
const ALBUM_URL = 'https://www.iqiyi.com/a_1qa82m2hda9.html';
const SEARCH_KEY = '宇宙闪烁请注意第2季';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const log = (...parts) => console.log('[probe]', ...parts);

function md5Upper(text) {
  return crypto.createHash('md5').update(text).digest('hex').toUpperCase();
}
function createSign(params) {
  const clean = Object.keys(params).filter((k) => k !== 'sign').sort();
  const text = clean.map((k) => k + '=' + (params[k] === null || params[k] === undefined ? '' : params[k])).join('&');
  return md5Upper(text + '&secret_key=howcuteitis');
}
function xorOperation(num) {
  const XOR_KEY = 0x75706971676c;
  const n = num.toString(2).split('').reverse();
  const k = XOR_KEY.toString(2).split('').reverse();
  const out = [];
  for (let i = 0; i < Math.max(n.length, k.length); i++) {
    const a = n[i] || '0';
    const b = k[i] || '0';
    out.push(a === '1' && b === '1' ? '0' : (a === '1' || b === '1' ? '1' : '0'));
  }
  const bin = out.reverse().join('');
  return bin ? parseInt(bin, 2) : 0;
}
function entityFromDecoded(decoded) {
  const x = xorOperation(decoded);
  return String(x < 900000 ? 100 * (x + 900000) : x);
}
function entityFromVid(videoId) {
  const decoded = parseInt(String(videoId), 36);
  return Number.isFinite(decoded) ? entityFromDecoded(decoded) : '';
}
function entityFromTvid(tvid) {
  const n = Number(tvid);
  return Number.isFinite(n) && n > 0 ? entityFromDecoded(n) : '';
}

async function grab(url, headers) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, accept: '*/*', 'accept-language': 'zh-CN,zh;q=0.9', ...(headers || {}) }, redirect: 'follow' });
  const text = await res.text();
  return { status: res.status, len: text.length, text, finalUrl: res.url };
}

function searchUrl(key) {
  const params = {
    key, current_page: '1', mode: '1', source: 'input', suggest: '',
    pcv: '13.074.22699', version: '13.074.22699', pageNum: '1', pageSize: '25',
    pu: '', u: 'f6440fc5d919dca1aea12b6aff56e1c7', scale: '200', token: '',
    userVip: '0', conduit: '', vipType: '-1', os: '', osShortName: 'win10',
    dataType: '', appMode: '',
    ad: JSON.stringify({ lm: 3, azd: 1000000000951, azt: 733, position: 'feed' }),
    adExt: JSON.stringify({ r: '2.1.5-ares6-pure' })
  };
  return 'https://mesh.if.iqiyi.com/portal/lw/search/homePageV3?' +
    Object.keys(params).map((k) => k + '=' + encodeURIComponent(params[k])).join('&');
}

function baseInfoUrl(entityId) {
  const params = {
    entity_id: String(entityId),
    device_id: 'qd5fwuaj4hunxxdgzwkcqmefeb3ww5hx',
    auth_cookie: '', user_id: '0', vip_type: '-1', vip_status: '0',
    conduit_id: '', pcv: '13.082.22866', app_version: '13.082.22866',
    ext: '', app_mode: 'standard', scale: '100', timestamp: String(Date.now()),
    src: 'pca_tvg', os: '', ad_ext: '{"r":"2.2.0-ares6-pure"}'
  };
  params.sign = createSign(params);
  return 'https://www.iqiyi.com/prelw/tvg/v2/lw/base_info?' +
    Object.keys(params).map((k) => k + '=' + encodeURIComponent(params[k])).join('&');
}

function rowsOf(data) {
  const rows = [];
  const tabs = (data && data.data && data.data.template && data.data.template.tabs) || [];
  for (const tab of tabs) {
    for (const block of tab.blocks || []) {
      const groups = block.data && block.data.data;
      if (!Array.isArray(groups)) continue;
      for (const group of groups) {
        for (const vg of group.videos || []) {
          for (const ep of vg.data || []) {
            const tvid = ((ep.play_url || '').match(/tvid=(\d+)/) || [])[1] || '';
            rows.push({
              tvid,
              title: ep.short_display_name || ep.title || '',
              order: Number(ep.album_order) || 0,
              contentType: Number(ep.content_type)
            });
          }
        }
      }
    }
  }
  return rows;
}

async function probeBaseInfo(entity, tag) {
  if (!entity) { log('base_info', tag, '-> no entity id'); return; }
  try {
    const res = await grab(baseInfoUrl(entity), { referer: 'https://www.iqiyi.com/' });
    let json = null;
    try { json = JSON.parse(res.text); } catch (e) { /* html/风控页 */ }
    const rows = json ? rowsOf(json) : [];
    const byType = {};
    rows.forEach((r) => { byType[r.contentType] = (byType[r.contentType] || 0) + 1; });
    log('base_info', tag, 'entity', entity, 'HTTP', res.status, 'bytes', res.len,
      'code', json && (json.code !== undefined ? json.code : json.retCode),
      'msg', String((json && (json.msg || json.message)) || '').slice(0, 50),
      'rows', rows.length, JSON.stringify(byType));
    rows.slice(0, 12).forEach((r, i) => log('base_info', tag, '#' + i,
      'order', r.order, 'type', r.contentType, 'tvid', r.tvid, String(r.title).slice(0, 40)));
  } catch (e) {
    log('base_info', tag, 'FAILED', e.message);
  }
}

log('runner time', new Date().toISOString());

/* ---------- 1) mesh 搜索 ---------- */
try {
  const res = await grab(searchUrl(SEARCH_KEY), { origin: 'https://www.iqiyi.com', referer: 'https://www.iqiyi.com/' });
  const data = JSON.parse(res.text);
  const templates = (data && data.data && data.data.templates) || [];
  const albums = [];
  templates.forEach((tpl) => { if (tpl && tpl.albumInfo) albums.push(tpl.albumInfo); });
  log('search HTTP', res.status, 'templates', templates.length, 'albums', albums.length);
  const album = albums.find((a) => String(a.qipuId || '') === ALBUM_ID) || albums[0];
  if (album) {
    log('album keys', Object.keys(album).join(','));
    log('album qipuId / title', album.qipuId, '/', album.title);
    const auto = album.autoPlayVideo || null;
    log('autoPlayVideo present', !!auto);
    if (auto) {
      log('autoPlayVideo keys', Object.keys(auto).join(','));
      const pageUrl = String(auto.pageUrl || '');
      const playUrl = String(auto.playUrl || auto.play_url || '');
      log('autoPlayVideo pageUrl', pageUrl || '(empty)');
      log('autoPlayVideo playUrl', playUrl || '(empty)');
      log('autoPlayVideo title', String(auto.title || auto.name || auto.shortTitle || '(empty)').slice(0, 40));
      const vid = ((pageUrl + ' ' + playUrl).match(/v_([a-z0-9]+)\.html/i) || [])[1] || '';
      const tvid = ((playUrl + ' ' + pageUrl).match(/tvid=(\d+)/) || [])[1] || '';
      log('autoPlayVideo vid / tvid', vid || '(none)', '/', tvid || '(none)');
      if (vid) await probeBaseInfo(entityFromVid(vid), 'via-autoVid');
      else if (tvid) await probeBaseInfo(entityFromTvid(tvid), 'via-autoTvid');
      else log('base_info via-auto', 'skipped, pageUrl 里没有 v_xxx.html 也没有 tvid');
    }
    const pv = album.prevues || [];
    log('prevues count', pv.length);
    pv.slice(0, 6).forEach((p, i) => log('prevue #' + i, String(p.title || '').slice(0, 26), '|',
      String(p.playUrl || p.pageUrl || '').slice(0, 90)));
  } else {
    log('search album', 'not found');
  }
} catch (e) {
  log('search FAILED', e.message);
}

/* ---------- 2) 节目页 HTML ---------- */
let html = '';
try {
  const res = await grab(ALBUM_URL, { referer: 'https://www.iqiyi.com/' });
  html = res.text;
  log('album html HTTP', res.status, 'bytes', res.len);
} catch (e) {
  log('album html FAILED', e.message);
}

if (html) {
  const vids = Array.from(new Set(Array.from(html.matchAll(/v_([a-z0-9]{8,})\.html/g)).map((m) => m[1])));
  log('album vids', vids.length, vids.slice(0, 8).join(','));
  const tvIds = Array.from(new Set(Array.from(html.matchAll(/tvId\\?["']?\s*[:=]\s*\\?["']?(\d{10,})/g)).map((m) => m[1])));
  const tvids = Array.from(new Set(Array.from(html.matchAll(/tvid\\?["']?\s*[:=]\s*\\?["']?(\d{10,})/g)).map((m) => m[1])));
  log('album tvId nums', tvIds.length, tvIds.slice(0, 6).join(','));
  log('album tvid nums', tvids.length, tvids.slice(0, 6).join(','));

  /* 选集标题可能是 \uXXXX 转义，解码后再找「第N期」 */
  const decoded = html.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const hits = Array.from(new Set(Array.from(decoded.matchAll(/第\s*\d+\s*期[^"',<>\\]{0,22}/g)).map((m) => m[0].trim())));
  log('album 第N期(decoded)', hits.length, hits.slice(0, 14).join(' | '));

  for (let i = 0; i < Math.min(3, vids.length); i++) {
    const at = html.indexOf('v_' + vids[i] + '.html');
    if (at < 0) continue;
    log('ctx vid#' + i, html.slice(Math.max(0, at - 200), at + 200).replace(/\s+/g, ' ').slice(0, 400));
  }

  /* ---------- 3) base_info ---------- */
  if (vids.length) await probeBaseInfo(entityFromVid(vids[0]), 'via-pageVid');
  else if (tvIds.length) await probeBaseInfo(entityFromTvid(tvIds[0]), 'via-pageTvId');
  else if (tvids.length) await probeBaseInfo(entityFromTvid(tvids[0]), 'via-pageTvid');
  else log('base_info via-page', 'skipped, 页面里没有可用 id');
}
