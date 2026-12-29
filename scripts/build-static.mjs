#!/usr/bin/env node
/**
 * 生成可部署到 Cloudflare Pages / 任意静态托管的 dist 目录。
 * 只包含页面、数据快照和前端资源，不带 scripts、supabase、.github、*.sql。
 *
 * 用法：
 *   node scripts/build-static.mjs [输出目录]
 *
 * 默认输出 ./dist。部署前会自检：一旦出现采集脚本、SQL 或工作流文件就直接失败，
 * 免得哪天新加的文件被兜底规则顺手上到公网。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.resolve(ROOT, process.argv[2] || 'dist');

/* 页面白名单：只有这几个 html 需要出网 */
const PAGES = ['index.html', 'admin.html', 'guard-admin.html'];
/* 目录白名单 */
const DIRS = ['assets'];
/* 顶层文件按扩展名兜底（数据快照、前端配置、图片） */
const TOP_LEVEL = /\.(json|csv|js|css|png|jpg|jpeg|webp|svg|ico|txt|webmanifest)$/i;
/* 无论命中上面哪条都不能进 dist */
const DENY = [/(^|\/)scripts\//, /(^|\/)supabase\//, /(^|\/)\.github\//, /(^|\/)node_modules\//, /\.sql$/i, /(^|\/)\.env/, /(^|\/)dist\//];

const blocked = (rel) => DENY.some((re) => re.test(rel));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const picked = [];
function copy(rel) {
  if (blocked(rel)) { console.log('[static] 拒绝打包：' + rel); return; }
  const src = path.resolve(ROOT, rel);
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, path.resolve(OUT, rel), { recursive: true });
  if (fs.statSync(path.resolve(OUT, rel)).isFile()) picked.push(rel);
}

for (const name of PAGES) copy(name);
for (const name of DIRS) copy(name);

for (const name of fs.readdirSync(ROOT)) {
  const src = path.resolve(ROOT, name);
  if (!fs.statSync(src).isFile()) continue;
  if (!TOP_LEVEL.test(name)) continue;
  copy(name);
}

/* 自检：dist 里不该有任何后端代码 */
function walk(rel, out) {
  for (const e of fs.readdirSync(path.join(OUT, rel), { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(r, out);
    else out.push(r);
  }
  return out;
}
const all = walk('', []);
const leaks = all.filter(blocked);
if (leaks.length) {
  console.error('[static] dist 混入了不该发布的东西：' + leaks.join(', '));
  process.exit(1);
}
const missing = PAGES.filter((p) => !all.includes(p));
if (missing.length) {
  console.error('[static] 缺页面：' + missing.join(', '));
  process.exit(1);
}
console.log('[static] dist 共 ' + all.length + ' 个文件，已排除 scripts / *.sql / supabase / .github');
if (process.env.STATIC_LIST) console.log(all.join('\n'));
