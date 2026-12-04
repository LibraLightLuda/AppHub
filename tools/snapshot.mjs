import {writeFile} from 'node:fs/promises';
import {DEFAULT_OWNER, loadCatalog} from '../web/catalog.mjs';

const catalog = await loadCatalog(DEFAULT_OWNER, {token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN});
if (catalog.failures.length || catalog.scanned === 0 || !catalog.entries.length) {
  throw new Error(`기본 목록을 갱신하지 못했습니다. ${catalog.failures.join(', ')}`);
}
await writeFile(new URL('../web/catalog-default.json', import.meta.url), JSON.stringify(catalog, null, 2) + '\n');
console.log(`${catalog.owner}: ${catalog.scanned} repositories / ${catalog.entries.length} catalog entries`);
