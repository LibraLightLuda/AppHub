import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import worker from '../analytics/worker.js';
import {periodCount} from '../web/stats.js';
import {collectAnalytics} from './analytics.mjs';

const key = 'libralightluda/apphub';
const site = 'https://libralightluda.github.io/AppHub/';
const today = '2026-12-16';

test('collector counts visits by service/day and rejects unknown sites', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('../analytics/migrations/0001_visits.sql', import.meta.url), 'utf8'));
  const DB = {prepare: sql => ({bind: (...parameters) => ({
    all: () => ({results: sqlite.prepare(sql).all(...parameters)}),
    run: () => sqlite.prepare(sql).run(...parameters)
  })})};
  const visit = (origin = new URL(site).origin, service = key) => worker.fetch(
    new Request('https://analytics.example/visit/' + service, {method: 'POST', headers: {Origin: origin}}),
    {DB}
  );
  assert.equal((await visit('https://another.example')).status, 403);
  assert.equal((await visit(new URL(site).origin, 'owner/unlisted')).status, 404);
  assert.equal((await visit()).headers.get('Access-Control-Allow-Origin'), new URL(site).origin);
  assert.equal((await visit()).status, 204);
  const {visits} = await (await worker.fetch(new Request('https://analytics.example/visits.json'), {DB})).json();
  assert.deepEqual(Object.values(visits[key]), [2]);
  sqlite.close();
});

test('automatic snapshots retain history and keep website visits distinct from GitHub traffic', async () => {
  const previous = {views: {[key]: {'2026-12-15': 3}}, visits: {[key]: {'2026-12-15': 7}}};
  const analytics = await collectAnalytics([{key, web: site}], previous, {
    token: 'test', collector: 'https://analytics.example', allowlist: {[key]: site}, now: new Date(today),
    fetcher: async url => String(url).includes('api.github.com')
      ? Response.json({views: [{timestamp: today + 'T00:00:00Z', count: 0}]})
      : Response.json({format: 'apphub-visits-1', checkedAt: today, visits: {[key]: {[today]: 4}, 'unknown/site': {[today]: 1}}})
  });
  assert.deepEqual(periodCount(analytics.views[key], '2026-12-15', today), {count: 3, days: 2});
  assert.deepEqual(periodCount(analytics.visits[key], '2026-12-15', today), {count: 11, days: 2});
  assert.equal(analytics.visits['unknown/site'], undefined);
  assert.deepEqual(periodCount(analytics.visits[key], '2026-12-14', '2026-12-14'), {count: null, days: 0});
  const retained = await collectAnalytics([{key, web: site}], analytics, {
    collector: 'https://analytics.example', allowlist: {[key]: site}, now: new Date(today),
    fetcher: async () => new Response(null, {status: 503})
  });
  assert.deepEqual(retained, analytics);
});
