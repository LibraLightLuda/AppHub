import {test} from 'node:test';
import assert from 'node:assert/strict';
import {downloadHistory, parseTraffic, periodStats} from '../web/stats.js';

const snap = (time, count, failures = []) => ({
  checkedAt: '2026-12-' + time + ':00.000Z', entries: [{key:'owner/app',repo:'app',android:{totalDownloads:count}}], failures
});
const first = snap('03T01:00', 10);
const last = snap('03T16:00', 14);
const next = snap('04T03:00', 18);
const interval = ['2026-12-03','2026-12-04'];

test('daily observations skip stale counters, compact duplicates, and never count the initial total', () => {
  const series = downloadHistory(next, snap('03T04:00', 13), first, last, last, snap('03T18:00', 44, ['app']), snap('04T04:00', null))['owner/app'];
  assert.deepEqual(series.map(s=>s[1]), [10,14,18]);
  assert.equal(periodStats(series, {}, ...interval).downloads, 8);
  assert.equal(periodStats(series, {}, interval[0],interval[0]).downloads, 4);
  assert.equal(periodStats(series, {}, interval[1],interval[1]).downloads, null);
  assert.equal(periodStats(downloadHistory(first, snap('03T03:00',10))['owner/app'], {}, ...interval).downloads, 0);
});

test('counter decreases invalidate a range even if the final count recovers', () => {
  const history = downloadHistory(first, snap('03T06:00',12), snap('03T07:00',11), last);
  const stats = periodStats(downloadHistory({history},next)['owner/app'], {}, ...interval);
  assert.equal(stats.reset, true);
  assert.equal(stats.downloads, null);
});

test('zero view days count toward coverage, missing dates stay unknown', () => {
  const views = {'2026-12-02':20, '2026-12-03':0};
  const result = periodStats([],views,...interval);
  assert.equal(result.views,0);
  assert.equal(result.days,1);
  assert.equal(periodStats([],{},...interval).views,null);
});

test('traffic imports require matching owner, repository, date and nonnegative integers', () => {
  const catalog = {owner:'Owner', entries:first.entries};
  const report = {format:'apphub-views-1', owner:'owner', views:{'owner/app':{'2026-12-04':9}, 'other/site':{'2026-12-04':5}}};
  assert.deepEqual(parseTraffic(report,catalog),{'owner/app':{'2026-12-04':9}});
  assert.throws(()=>parseTraffic({...report,owner:'other'},catalog));
  for (const days of [{'2026-02-30':1},{'2026-02-01':-1}]) assert.throws(()=>parseTraffic({...report,views:{'owner/app':days}},catalog));
});
