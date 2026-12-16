import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appStates, checkDue, compareInstalledVersion, compareVersions, createEntry, DEFAULT_OWNER, HUB_WEB_URL, loadCatalog, loadHubRelease, parseOwner, pickRelease, publicUrl, recentServices} from '../web/catalog.js';

const repo = (name, options = {}) => ({
  name, owner: {login: 'sample-owner'}, full_name: `sample-owner/${name}`, private: false, ...options
});
const apk = (name = 'sample-universal.apk') => ({
  id: 6, name, state: 'uploaded', size: 42,
  browser_download_url: `https://github.com/sample-owner/mobile/releases/download/v1.2/${name}`,
  digest: `sha256:${'a'.repeat(64)}`
});
const release = (assets, options = {}) => ({tag_name: 'v1.2', published_at: '2026-12-01', assets, ...options});
const reply = (data, {status = 200, link = ''} = {}) => new Response(JSON.stringify(data), {
  status, headers: {link}
});

test('profile URL, GitHub name, numeric versions and safe homepage links', () => {
  assert.equal(parseOwner(' https://github.com/LibraLightLuda/ '), 'LibraLightLuda');
  assert.equal(parseOwner('github.com/sample-owner'), 'sample-owner');
  assert.throws(() => parseOwner('https://github.com/sample-owner/repository'));
  assert.throws(() => parseOwner('github.com@elsewhere.test/sample-owner'));
  assert.equal(compareVersions('v1.10.2', '1.9.9'), 1);
  assert.equal(compareVersions('1.2.0', 'v1.2'), 0);
  assert.equal(compareVersions('app-v1', '1'), null);
  assert.equal(publicUrl('javascript:alert(1)'), '');
  assert.equal(publicUrl('demo.example.net/app'), 'https://demo.example.net/app');
});

test('release scanning uses a stable uploaded installable APK, including older APK releases', () => {
  const chosen = pickRelease([
    release([apk()], {tag_name: 'v2', prerelease: true}),
    release([apk('mobile-unsigned.apk')], {tag_name: 'v1.3'}),
    release([apk('mobile-arm64.apk'), apk(), apk('mobile-androidTest.apk')])
  ], repo('mobile'));
  assert.equal(chosen.tag, 'v1.2');
  assert.deepEqual(chosen.assets.map(asset => asset.name), ['sample-universal.apk', 'mobile-arm64.apk']);
  assert.equal(chosen.assets[0].digest, apk().digest);
  const spoofed = {...apk(), browser_download_url: 'https://github.com/elsewhere/mobile/releases/download/v1/sample.apk'};
  assert.equal(pickRelease([release([spoofed])], repo('mobile')), null);
});

test('automatic checks are due after 30 minutes and installed APK codes take precedence', () => {
  const start = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(checkDue(NaN, start), true);
  assert.equal(checkDue(start, start + 29 * 60 * 1000), false);
  assert.equal(checkDue(start, start + 30 * 60 * 1000), true);
  const latest = {tag: 'v1.10.0'};
  assert.equal(compareInstalledVersion(latest, {versionCode: 10, versionName: '1.9.0'}), 1);
  assert.equal(compareInstalledVersion(latest, {versionCode: 10, latestVersionCode: 10, versionName: '1.9.0'}), 0);
  assert.equal(compareInstalledVersion(latest, {versionCode: 10, latestVersionCode: 9, versionName: '1.9.0'}), -1);
  assert.equal(compareInstalledVersion({tag: 'stable'}, {versionCode: 10, versionName: '2026.12'}), null);
});

test('hub update detection reads the public Pages catalog when GitHub API is rate limited', async () => {
  const release = await loadHubRelease(async address => {
    if (new URL(address).host === 'api.github.com') return reply({}, {status: 403});
    assert.equal(address, 'https://libralightluda.github.io/AppHub/catalog-default.json');
    return reply({owner: DEFAULT_OWNER, checkedAt: '2026-12-04T12:00:00Z', failures: [],
      entries: [{key: 'libralightluda/apphub', android: {tag: 'v1.0.3'}}]});
  });
  assert.equal(release.tag, 'v1.0.3');
});

test('web service detection prefers a deployment URL and preserves GitHub Pages path case', () => {
  assert.equal(createEntry(repo('DrawKit', {has_pages: true}), null).web, 'https://sample-owner.github.io/DrawKit/');
  assert.equal(createEntry(repo('sample-owner.github.io', {has_pages: true}), null).web, 'https://sample-owner.github.io/');
  assert.equal(createEntry(repo('site', {has_pages: true, homepage: 'https://custom.example.net/'}), null).web, 'https://custom.example.net/');
  assert.equal(createEntry(repo('library', {homepage: 'https://github.com/sample-owner/library'}), null), null);
  assert.equal(createEntry(repo('source', {topics: ['android']}), null).mobile, true);
});

test('catalog groups both platforms in one card and sorts by the latest visible update', () => {
  const android = pickRelease([release([apk()])], repo('mobile'));
  const entries = [
    createEntry(repo('undated', {has_pages: true}), null),
    createEntry(repo('mobile', {has_pages: true, pushed_at: '2026-12-02T12:00:00Z'}), android),
    createEntry(repo('older', {has_pages: true, pushed_at: '2026-11-30T12:00:00Z'}), null)
  ];
  const [both, older, undated] = recentServices(entries);
  assert.equal(both.android.repo, 'mobile');
  assert.equal(both.website.repo, 'mobile');
  assert.deepEqual(both.repositories.map(entry => entry.repo), ['mobile']);
  assert.equal(both.updatedAt, '2026-12-02T12:00:00Z');
  assert.equal(both.updateSource, '저장소 푸시');
  assert.deepEqual([older.entry.repo, undated.entry.repo], ['older', 'undated']);
  const [appOnly] = recentServices(entries, 'android');
  assert.equal(appOnly.website, null);
  assert.equal(appOnly.updatedAt, android.publishedAt);
  assert.equal(appOnly.updateSource, 'APK 게시');
  assert.equal(recentServices(entries, 'web').every(service => !service.android), true);
});

test('the official hub is a web service even if repository website metadata is unavailable', () => {
  const hub = createEntry(repo('AppHub', {owner: {login: DEFAULT_OWNER}, full_name: `${DEFAULT_OWNER}/AppHub`}), null);
  assert.equal(hub.web, HUB_WEB_URL);
  assert.equal(recentServices([hub], 'all').length, 1);
  assert.equal(recentServices([hub], 'web')[0].website, hub);
  assert.equal(createEntry(repo('AppHub'), null), null);
});

test('cross-repository pairing is limited to one Android app and an identical public URL under the same owner', () => {
  const homepage = 'https://demo.example.org/';
  const website = createEntry(repo('website', {homepage, pushed_at: '2026-12-02T12:00:00Z'}), null);
  const app = createEntry(repo('mobile', {homepage}), pickRelease([release([apk()])], repo('mobile')));
  const unrelated = createEntry(repo('other', {homepage, owner: {login: 'other-owner'}, full_name: 'other-owner/other'}), null);
  const [paired, separate] = recentServices([website, app, unrelated]);
  assert.deepEqual(paired.repositories.map(entry => entry.repo), ['website', 'mobile']);
  assert.equal(paired.website.repo, 'website');
  assert.equal(paired.android.repo, 'mobile');
  assert.equal(separate.entry.repo, 'other');
  assert.equal(recentServices([website, app, {...app, key: 'sample-owner/second-app'}]).length, 3);
});

test('Paginates repositories and releases, excludes private repos and retains web on APK rate limit', async () => {
  const requests = [];
  const catalog = await loadCatalog('sample-owner', {fetcher: async address => {
    const url = new URL(address);
    const page = url.searchParams.get('page');
    requests.push(`${url.pathname}#${page}`);
    if (url.pathname === '/users/sample-owner/repos') {
      return page === '1'
        ? reply([repo('mobile'), repo('secret', {private: true})], {link: '<next>; rel="next"'})
        : reply([repo('PublicSite', {has_pages: true})]);
    }
    if (url.pathname.includes('/mobile/')) {
      return page === '1' ? reply([release([], {})], {link: '<next>; rel="next"'}) : reply([release([apk()])]);
    }
    return reply({}, {status: 403});
  }});
  assert.equal(catalog.scanned, 2);
  assert.deepEqual(catalog.failures, ['PublicSite']);
  assert.equal(catalog.limited, true);
  assert.equal(catalog.entries.find(entry => entry.repo === 'mobile').android.assets.length, 1);
  assert.equal(catalog.entries.find(entry => entry.repo === 'PublicSite').web, 'https://sample-owner.github.io/PublicSite/');
  assert.ok(requests.includes('/repos/sample-owner/mobile/releases#2'));
  assert.ok(requests.every(address => !address.includes('secret')));
  const retry = await loadCatalog('sample-owner', {previous: catalog, fetcher: async address => {
    if (address.includes('/users/')) return reply([repo('mobile'), repo('PublicSite', {has_pages: true})]);
    assert.ok(address.includes('/PublicSite/'));
    return reply([]);
  }});
  assert.deepEqual(retry.failures, []);
  assert.equal(retry.entries.find(entry => entry.repo === 'mobile').android.assets.length, 1);
});

test('manual refresh checks previously completed apps after an incomplete scan', async () => {
  const previous = {failures: ['other'], completed: ['mobile'], entries: []};
  const calls = [];
  const progress = [];
  const catalog = await loadCatalog('sample-owner', {previous, refreshAll: true, progress: (...args) => progress.push(args),
    fetcher: async url => {
      if (url.includes('/users/')) return reply([repo('other'), repo('mobile')]);
      calls.push(url);
      return reply(url.includes('/mobile/') ? [release([apk()])] : []);
    }});
  assert.equal(calls.length, 2);
  assert.equal(catalog.entries[0].android.tag, 'v1.2');
  assert.deepEqual(progress, [[1, 2], [2, 2]]);
});

const counted = (id, download_count, name) => ({...apk(name), id, download_count});
async function downloadCatalog(first, second = null) {
  const catalog = await loadCatalog('sample-owner', {fetcher: async url => {
    if (url.includes('/users/')) return reply([repo('mobile')]);
    if (url.endsWith('page=2')) return second;
    return reply(first, second ? {link: '<next>; rel="next"'} : {});
  }});
  return catalog.entries[0].android;
}

test('download counts span stable APK releases, variants and pages without double counting', async () => {
  const latest = release([counted(1, 1000), counted(2, 24, 'arm64.apk'), counted(3, 70, 'web.zip'),
    counted(4, 20, 'build-unsigned.apk')], {tag_name: 'v2'});
  const android = await downloadCatalog([
    release([counted(5, 99)], {draft: true}), release([counted(6, 87)], {prerelease: true}), latest
  ], reply([latest, release([counted(7, 53)])]));
  assert.equal(android.latestDownloads, 1024);
  assert.equal(android.totalDownloads, 1077);
  assert.equal(android.tag, 'v2');
  assert.deepEqual(android.assets.map(asset => asset.id), ['1', '2']);
});

test('zero downloads, missing counts and unavailable history are distinct', async () => {
  const zero = await downloadCatalog([release([counted(1, 0)])]);
  assert.equal(zero.totalDownloads, 0);
  assert.equal(zero.latestDownloads, 0);
  const missing = await downloadCatalog([release([apk()])]);
  assert.equal(missing.totalDownloads, null);
  assert.equal(missing.latestDownloads, null);
  const partial = await downloadCatalog([release([counted(1, 13)])], reply({}, {status: 429}));
  assert.equal(partial.latestDownloads, 13);
  assert.equal(partial.totalDownloads, null);
  assert.equal(partial.assets[0].id, '1');
});

test('every app is checked regardless of view, leaving failed and unknown versions undecided', () => {
  const entries = ['android-v2.0', 'v1', 'stable', 'v3'].map((tag, index) =>
    ({mobile: true, key: String(index), repo: 'app' + index, android: {tag}}));
  entries.push({mobile: false, key: 'site'});
  const checked = [];
  const states = appStates(entries, entry => {
    checked.push(entry.key);
    return {versionName: '1.0', versionCode: 1};
  }, ['app3']);
  assert.deepEqual(checked, ['0', '1', '2', '3']);
  assert.deepEqual([...states.values()].map(s => s.order), [1, 0, null, null]);
  assert.equal(states.get('3').stale, true);
});
