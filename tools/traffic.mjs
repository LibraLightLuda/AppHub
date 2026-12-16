import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {DEFAULT_OWNER, loadCatalog, loadPublishedCatalog, parseOwner} from '../web/catalog.js';
import {downloadHistory} from '../web/stats.js';

const owner = parseOwner(process.argv[2] ?? DEFAULT_OWNER);
const dir = new URL('../dist/', import.meta.url);
await mkdir(dir, {recursive: true});
const path = name => new URL(owner + '-' + name, dir);
const read = name => readFile(new URL('../web/' + name, import.meta.url), 'utf8');
async function previous(name, fallback) {
  try { return JSON.parse(await readFile(path(name), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return fallback; }
}
const token = execFileSync('gh', ['auth', 'token'], {encoding: 'utf8'}).trim();
const catalog = await loadCatalog(owner, {token});
if (catalog.failures.length || !catalog.entries.length) throw new Error('저장소 목록을 확인할 수 없습니다.');
const isDefault = owner.toLowerCase() === DEFAULT_OWNER.toLowerCase();
const bundled = isDefault ? JSON.parse(await read('catalog-default.json')) : null;
const published = isDefault ? await loadPublishedCatalog() : null;
catalog.history = downloadHistory(bundled, published, {history: await previous('history.json', {})}, catalog);
catalog.analytics = published?.analytics;
const report = await previous('views.json', {owner, format: 'apphub-views-1', views: {}});
let updated = 0;
for (const entry of catalog.entries) {
  const res = await fetch('https://api.github.com/repos/' + entry.key + '/traffic/views?per=day', {
    headers: {Authorization: 'Bearer ' + token}, signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) { console.warn(entry.repo, res.status); continue; }
  const daily = report.views[entry.key] ??= {};
  for (const {timestamp, count} of (await res.json()).views) daily[timestamp.slice(0,10)] = count;
  updated++;
}
if (!updated) throw new Error('저장소 조회 통계를 읽을 권한이 없습니다.');
const css = (await read('style.css')).replace(/@font-face[^}]*}/g, '');
const script = await read('stats.js');
const payload = JSON.stringify([catalog, report.views]).replaceAll('<', '\\u003c');
const html = '<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>앱 허브 · 기간별 통계</title><style>' + css +
  '</style><main class="stats-report"><h1>기간별 통계</h1><div class="stats-panel"></div></main><script type="module">' +
  script + '\nmountStats(document.querySelector(".stats-panel"), ...' + payload + ');</script></html>';
await writeFile(path('history.json'), JSON.stringify(catalog.history));
await writeFile(path('views.json'), JSON.stringify(report));
await writeFile(path('stats.html'), html);
console.log(owner, updated + '/' + catalog.entries.length, 'dist/' + owner + '-stats.html');
