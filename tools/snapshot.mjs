import {readFile, writeFile} from 'node:fs/promises';
import {DEFAULT_OWNER, loadCatalog, loadPublishedCatalog} from '../web/catalog.js';
import {downloadHistory} from '../web/stats.js';
import {collectAnalytics} from './analytics.mjs';
import {installBeacon} from './install-beacon.mjs';

const output = new URL('../web/catalog-default.json', import.meta.url);
const previous = JSON.parse(await readFile(output, 'utf8'));
const published = await loadPublishedCatalog();
if (process.env.GITHUB_ACTIONS && !published) throw new Error('기존 배포 통계를 불러오지 못해 덮어쓰기를 중단했습니다.');
const catalog = await loadCatalog(DEFAULT_OWNER, {token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN});
if (catalog.failures.length || catalog.scanned === 0 || !catalog.entries.length) {
  throw new Error(`기본 목록을 갱신하지 못했습니다. ${catalog.failures.join(', ')}`);
}
catalog.history = downloadHistory(previous, published, catalog);
const allowlist = JSON.parse(await readFile(new URL('../analytics/services.json', import.meta.url), 'utf8'));
const collector = process.env.APPHUB_VISITS_URL;
catalog.analytics = await collectAnalytics(catalog.entries, published?.analytics ?? previous.analytics, {
  token: process.env.APPHUB_TRAFFIC_TOKEN, collector, allowlist
});
if (process.env.GITHUB_ACTIONS && collector) {
  await installBeacon(new URL('../web/index.html', import.meta.url), 'libralightluda/apphub', collector);
}
await writeFile(output, JSON.stringify(catalog, null, 2) + '\n');
console.log(`${catalog.owner}: ${catalog.scanned} repositories / ${catalog.entries.length} catalog entries`);
