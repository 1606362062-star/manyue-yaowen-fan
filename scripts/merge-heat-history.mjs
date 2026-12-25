/* 并回 main 上的 heatHistory：采集产物整份覆盖时，会把补采/手工并回的密集采样点抹掉 */
import fs from 'node:fs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = /^--([^=]+)(?:=(.*))?$/.exec(a) || [];
  return [m[1], m[2]];
}));
const NEW = args.new;
const BASE = args.base;
const MAX_KEEP = Number(args.keep) || 9000;

function fail(msg) {
  console.log('[merge-heat] ' + msg);
  process.exit(0); /* 合并失败不能拖垮数据提交 */
}

if (!NEW || !fs.existsSync(NEW)) fail('missing new file: ' + NEW);
if (!BASE || !fs.existsSync(BASE)) fail('missing base file: ' + BASE);

let newDoc;
let baseDoc;
try {
  newDoc = JSON.parse(fs.readFileSync(NEW, 'utf8'));
  baseDoc = JSON.parse(fs.readFileSync(BASE, 'utf8'));
} catch (e) {
  fail('不是可解析的 JSON，跳过合并：' + e.message);
}
if (!newDoc || typeof newDoc !== 'object' || !newDoc.items || typeof newDoc.items !== 'object') fail('没有 items 结构，跳过');
if (!baseDoc || typeof baseDoc !== 'object' || !baseDoc.items || typeof baseDoc.items !== 'object') fail('基准没有 items 结构，跳过');

const keyOf = (p) => String((p && p.t) || '').trim();
const timeOf = (p) => { const n = Date.parse(keyOf(p)); return isFinite(n) ? n : 0; };

let touched = 0;
let borrowed = 0;
for (const k of Object.keys(newDoc.items)) {
  const list = newDoc.items[k] && newDoc.items[k].heatHistory;
  if (!Array.isArray(list)) continue;
  const oldList = baseDoc.items[k] && baseDoc.items[k].heatHistory;
  if (!Array.isArray(oldList) || !oldList.length) continue;
  const map = new Map();
  for (const p of list) { const t = keyOf(p); if (t) map.set(t, p); }
  let add = 0;
  for (const p of oldList) { const t = keyOf(p); if (t && !map.has(t)) { map.set(t, p); add++; } }
  if (!add) continue;
  const merged = [...map.values()].sort((a, b) => timeOf(a) - timeOf(b));
  const trimmed = merged.length > MAX_KEEP ? merged.slice(merged.length - MAX_KEEP) : merged;
  newDoc.items[k].heatHistory = trimmed;
  touched++;
  borrowed += add;
  console.log(`[merge-heat] ${k}: 采集 ${list.length} + 沿用 main ${add} -> ${trimmed.length}${trimmed.length !== merged.length ? '（截到最近 ' + MAX_KEEP + ' 点）' : ''}`);
}

if (!touched) fail('这份文件没有 heatHistory 需要合并');
try {
  fs.writeFileSync(NEW, JSON.stringify(newDoc, null, 2) + '\n');
} catch (e) {
  fail('写回失败：' + e.message);
}
console.log(`[merge-heat] 完成：${touched} 个对象，从 main 侧保回 ${borrowed} 个采样点`);
