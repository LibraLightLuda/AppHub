import {currentDownloadTotal, downloadHistory, mountStats} from './stats.js';
import {appStates, checkDue, compareInstalledVersion, compareVersions, DEFAULT_OWNER, HUB_WEB_URL, loadCatalog, loadHubRelease, loadPublishedCatalog, parseOwner, recentServices} from './catalog.js';

const $ = id => document.getElementById(id);
const native = window.AppHubAndroid;
const filters = [...document.querySelectorAll('[data-filter]')];
const serviceDate = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'short'});
const downloadNumber = new Intl.NumberFormat('ko-KR');
const checkTime = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'short', timeStyle: 'short'});
const platformTitles = {android: 'Android 앱', web: '웹 서비스', updates: '업데이트 가능'};
const state = {owner: DEFAULT_OWNER, filter: 'all', catalog: null, notice: '', sequence: 0, working: false};
const lastAttempts = new Map();
let lastHubAttempt = 0;
let checkingHub = false;
let hubUpdate = null;
let transfer = null;
let devices = new Map();
let allWorking = false;
const accountUpdates = new Map();

function checkInstalled(catalog) {
  if (!catalog) return new Map();
  const result = appStates(catalog.entries, installed, catalog.failures);
  accountUpdates.set(catalog.owner.toLowerCase(), [...result.values()].filter(device => device.order === 1).length);
  return result;
}

function setCatalog(catalog) {
  state.catalog = catalog;
  devices = checkInstalled(catalog);
}

function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(`app-hub:${key}`)) ?? fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(`app-hub:${key}`, JSON.stringify(value));
  } catch {
    // Catalog use can continue for this session if storage is unavailable.
  }
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(text, className, handler) {
  const control = node('button', className, text);
  control.type = 'button';
  control.addEventListener('click', handler);
  return control;
}

function anchor(text, url, className) {
  const link = node('a', className, text);
  const destination = new URL(url);
  if (!['http:', 'https:'].includes(destination.protocol) || destination.username || destination.password) {
    throw new TypeError('Invalid link');
  }
  link.href = destination.href;
  if (!native) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return link;
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'ui-icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `icons.svg#${name}`);
  svg.append(use);
  return svg;
}

function repositoryLinks(repositories) {
  const list = node('div', 'repo-list');
  for (const entry of repositories) {
    const row = node('div', 'repo-row');
    const link = anchor(`GitHub · ${entry.repo}`, entry.url, 'repo-link');
    link.append(icon('outbound'));
    link.title = entry.url;
    const copy = button('주소 복사', 'repo-copy', async () => {
      try {
        if (typeof native?.copyRepositoryAddress === 'function') {
          if (!native.copyRepositoryAddress(entry.url)) throw new Error('Clipboard unavailable');
        } else {
          await navigator.clipboard.writeText(entry.url);
        }
        copy.textContent = '복사됨';
        $('copy-status').textContent = `${entry.repo} 저장소 주소를 복사했습니다.`;
        window.setTimeout(() => { copy.textContent = '주소 복사'; }, 1600);
      } catch {
        const dialog = $('copy-dialog');
        const address = $('copy-address');
        address.value = entry.url;
        if (!dialog.open) dialog.showModal();
        address.focus();
        address.select();
      }
    });
    copy.setAttribute('aria-label', `${entry.owner}/${entry.repo} 저장소 주소 복사`);
    row.append(link, copy);
    list.append(row);
  }
  return list;
}

function installed(entry) {
  if (!native || !entry.mobile) return {};
  try {
    return JSON.parse(native.installed(entry.key, entry.packageId, JSON.stringify(entry.android?.assets.map(asset => asset.id) ?? [])));
  } catch {
    return {};
  }
}

function singleInstall(entry, asset, label, className) {
  if (!native) return anchor(label, asset.url, className);
  const control = button(label, className, () => {
    $('versions-dialog').close();
    transfer = {pending: true, message: `${entry.title} APK를 내려받는 중…`};
    render();
    native.download(entry.key, entry.packageId, asset.id, asset.url, asset.digest, Number(asset.size) || 0);
  });
  control.disabled = Boolean(transfer?.pending);
  return control;
}

function installAction(entry, label, className) {
  const assets = entry.android.assets;
  if (assets.length === 1) return singleInstall(entry, assets[0], label, className);
  const control = button(`${label} ▾`, className, () => {
    const list = $('version-list');
    list.replaceChildren(...assets.map(asset => singleInstall(entry, asset,
      `${asset.name} · ${new Intl.NumberFormat('ko-KR', {maximumFractionDigits: 1}).format(asset.size / 1048576)} MB`, 'secondary')));
    $('versions-dialog').showModal();
  });
  control.disabled = Boolean(transfer?.pending);
  return control;
}

function card({entry, repositories, android, website, updatedAt, updateSource}) {
  const element = node('article', 'card');
  const platforms = node('div', 'platforms');
  for (const [type, symbol] of [['android', 'phone'], ['web', 'globe']]) {
    if (type === 'android' ? !android : !website) continue;
    const platform = node('span', 'platform');
    platform.append(icon(symbol), platformTitles[type]);
    platforms.append(platform);
  }
  const name = node('div', 'card-name');
  const {current = {}, order, stale} = devices.get(android?.key) ?? {};
  const title = node('div', 'title-line');
  title.append(node('h3', '', entry.title));
  if (entry.category) title.append(node('span', 'category', entry.category));
  name.append(title, platforms);
  if (android?.android) {
    const tag = android.android.tag;
    const local = current.versionName || (current.versionCode && '빌드 ' + current.versionCode);
    const version = stale ? '저장된 버전 ' + tag + ' · 조회 실패'
      : order === 1 ? local + ' → ' + tag
      : order === 0 ? local + ' · 최신 버전'
      : order === -1 ? local + ' · 설치 버전이 더 높음'
      : local ? '설치 ' + local + ' · 배포 ' + tag + ' · 버전 비교 불가'
      : tag;
    if (order === 1) element.classList.add('has-update');
    name.append(node('span', 'version', version));
  }
  if (Number.isFinite(Date.parse(updatedAt))) {
    const date = node('time', 'meta update-date', `수정 ${serviceDate.format(new Date(updatedAt))}`);
    date.dateTime = updatedAt;
    date.title = `${updateSource} · ${checkTime.format(new Date(updatedAt))}`;
    name.append(date);
  }
  if (android?.android) {
    const {latestDownloads} = android.android;
    const format = value => Number.isSafeInteger(value) ? downloadNumber.format(value) + '회' : '집계 불가';
    const downloads = node('div', 'download-stats');
    downloads.title = 'GitHub 정식 릴리스의 APK 다운로드 횟수입니다. 재다운로드와 업데이트도 포함됩니다.';
    const total = button('누적 다운로드 ' + format(currentDownloadTotal(android)), 'download-detail',
      () => openStats(state.catalog, android.key));
    total.setAttribute('aria-label', android.title + ' ' + total.textContent + ' · 기간별 통계');
    total.setAttribute('aria-haspopup', 'dialog');
    total.prepend(icon('download'));
    downloads.append(total, node('span', '', '최신 버전 ' + format(latestDownloads)));
    name.append(downloads);
  } else if (website) {
    const stats = button('기간별 통계', 'download-detail', () => openStats(state.catalog, website.key));
    stats.setAttribute('aria-label', website.title + ' 기간별 통계');
    stats.setAttribute('aria-haspopup', 'dialog');
    stats.prepend(icon('chart'));
    name.append(stats);
  }
  if (entry.description) name.append(node('p', 'description', entry.description));

  const actions = node('div', 'card-actions');
  const launchers = node('div', 'launchers');
  const secondaryActions = node('div', 'secondary-actions');
  if (android) {
    if (android.android && (!native || !current.versionCode || order === 1 || (order === null && !stale))) {
      const label = !native ? 'APK 받기' : order === 1 ? '업데이트' : current.versionCode ? 'APK 받기' : '앱 설치';
      const action = installAction(android, label, 'primary');
      action.prepend(icon('download'));
      launchers.append(action);
    }
    if (current.launchable) {
      const open = button('앱 열기', launchers.childElementCount ? 'secondary' : 'primary', () => {
        if (!native.launch(current.packageId)) {
          transfer = {message: '앱을 열 수 없습니다. 설치 상태를 확인하세요.'};
          render();
        }
      });
      open.prepend(icon('phone'));
      launchers.append(open);
    }
    if (android.android) {
      secondaryActions.append(anchor('릴리스', android.android.url, 'secondary'));
    } else {
      secondaryActions.append(node('span', 'meta', '공개 설치 파일 없음'));
    }
    if (current.removable && typeof native?.requestUninstall === 'function') {
      const remove = button('앱 삭제', 'secondary uninstall', () => {
        if (!native.requestUninstall(android.key, android.packageId)) {
          transfer = {message: '앱 삭제 화면을 열 수 없습니다.'};
          render();
        }
      });
      remove.disabled = Boolean(transfer?.pending);
      remove.setAttribute('aria-label', `${android.title} 앱 삭제`);
      secondaryActions.append(remove);
    }
  }
  if (website) {
    const label = website.web === HUB_WEB_URL ? '허브 웹 열기' : '웹 열기';
    const open = anchor(label, website.web, launchers.childElementCount ? 'secondary' : 'primary');
    open.prepend(icon('globe'));
    launchers.append(open);
  }
  if (launchers.childElementCount) actions.append(launchers);
  if (secondaryActions.childElementCount) actions.append(secondaryActions);
  const controls = node('div', 'card-controls');
  controls.append(actions, repositoryLinks(repositories));
  element.append(name, controls);
  return element;
}

function render() {
  const catalog = state.catalog;
  const entries = catalog?.entries ?? [];
  const services = recentServices(entries);
  $('owner').textContent = catalog?.owner ?? state.owner;
  $('android-count').textContent = catalog ? services.filter(service => service.android).length : '–';
  $('web-count').textContent = catalog ? services.filter(service => service.website).length : '–';
  const updates = accountUpdates.get(state.owner.toLowerCase()) ?? 0;
  $('updates').hidden = !native;
  $('update-count').textContent = String(updates);
  $('accounts-button').disabled = allWorking;
  $('refresh').disabled = state.working || allWorking;
  $('refresh').querySelector('span').textContent = $('refresh').disabled ? '갱신 중' : '전체 새로고침';

  const summary = catalog && !state.working && `공개 저장소 ${catalog.scanned}개 · 마지막 확인 ${checkTime.format(new Date(catalog.checkedAt))}`;
  const incomplete = catalog?.failures.length
    ? `릴리스 조회 실패 ${catalog.failures.length}개${catalog.limited ? ' · GitHub 요청 한도' : ''}`
    : '';
  $('status').textContent = [state.notice, summary, incomplete, transfer?.message].filter(Boolean).join(' · ');
  const banner = $('hub-update');
  banner.hidden = !hubUpdate || compareInstalledVersion(hubUpdate.android, installed(hubUpdate)) !== 1;
  if (!banner.hidden) {
    banner.replaceChildren(node('span', '', `앱 허브 ${hubUpdate.android.tag} 업데이트 가능`),
      installAction(hubUpdate, '허브 업데이트', 'primary'));
  }

  const select = $('category');
  const categories = [...new Set(entries.map(entry => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (select.options.length !== categories.length + 1 || categories.some((item, index) => select.options[index + 1]?.value !== item)) {
    const selected = select.value;
    select.replaceChildren(new Option('모든 카테고리', ''), ...categories.map(item => new Option(item, item)));
    select.value = categories.includes(selected) ? selected : '';
  }
  select.hidden = categories.length === 0;
  const input = $('search').value.trim().toLowerCase();
  const items = (state.filter === 'all' || state.filter === 'updates' ? services : recentServices(entries, state.filter))
    .filter(({android}) => state.filter !== 'updates' || devices.get(android?.key)?.order === 1)
    .filter(({repositories}) => (!select.value || repositories.some(entry => entry.category === select.value))
      && repositories.some(entry => `${entry.title} ${entry.description} ${entry.category} ${entry.repo}`.toLowerCase().includes(input)));
  if (!items.length) {
    const message = (state.working && !catalog) ? '카탈로그를 불러오는 중…'
      : (!catalog ? '새로고침을 눌러 다시 불러오세요.' : state.filter === 'updates' ? '조건에 맞는 업데이트가 없습니다.' : '표시할 앱 또는 웹 서비스가 없습니다.');
    $('content').replaceChildren(node('p', 'empty', message));
    return;
  }
  const group = node('section', 'group');
  const header = node('div', 'group-heading');
  header.append(node('h2', '', platformTitles[state.filter] ?? '최근 업데이트'), node('span', '', `${items.length}개`));
  const stats = button('기간별 통계', 'secondary stats-open', () => openStats(catalog));
  stats.prepend(icon('chart'));
  header.append(stats);
  const grid = node('div', 'service-list');
  grid.append(...items.map(card));
  group.append(header, grid);
  $('content').replaceChildren(group);
}

let accounts = [DEFAULT_OWNER, ...read('accounts', []).filter(owner => typeof owner === 'string' && owner.toLowerCase() !== DEFAULT_OWNER.toLowerCase())];
const bundled = fetch('catalog-default.json').then(response => response.ok ? response.json() : null).catch(() => null);
const cacheKey = owner => `catalog:${owner.toLowerCase()}`;
const isDefault = owner => owner.toLowerCase() === DEFAULT_OWNER.toLowerCase();
const sameOwner = (a, b) => a.toLowerCase() === b.toLowerCase();
function openStats(catalog, repositoryKey) {
  const key = 'views:' + catalog.owner.toLowerCase();
  const dialog = $('stats-dialog');
  const defaultOwner = isDefault(catalog.owner);
  const analyticsKey = 'analytics:' + catalog.owner.toLowerCase();
  const initial = {...catalog, analytics: catalog.analytics ?? read(analyticsKey, {})};
  const merge = mountStats($('stats-panel'), initial, read(key, {}),
    defaultOwner ? undefined : views => save(key, views), repositoryKey);
  dialog.showModal();
  dialog.scrollTop = 0;
  // The local catalog can predate the latest shared observations.
  if (defaultOwner) {
    loadPublishedCatalog().then(published => {
      if (!published || !dialog.open || state.catalog !== catalog) return;
      catalog.history = downloadHistory(published, catalog);
      if (published.analytics) {
        catalog.analytics = published.analytics;
        save(analyticsKey, published.analytics);
      }
      save(cacheKey(catalog.owner), catalog);
      merge(catalog.history, catalog.analytics);
    });
  }
}
const forOwner = owner => bundled.then(data => {
  const saved = read(cacheKey(owner), null);
  if (!isDefault(owner) || !data) return saved;
  const latest = saved && saved.checkedAt > data.checkedAt ? saved : data;
  return {...latest, history: downloadHistory(saved, data)};
});

async function newerPublishedCatalog(owner, cached) {
  if (!isDefault(owner)) return null;
  const published = await loadPublishedCatalog();
  return published && (!cached || cached.failures.length || published.checkedAt > cached.checkedAt)
    ? {...published, history: downloadHistory(cached, published)} : null;
}

async function update(owner, force = false) {
  const sameCatalog = sameOwner(state.owner, owner);
  const sequence = ++state.sequence;
  state.owner = owner;
  if (!sameCatalog) setCatalog(null);
  state.notice = state.catalog ? '최신 버전을 확인하는 중…' : '공개 저장소를 불러오는 중…';
  state.working = true;
  save('active', owner);
  render();
  const cached = await forOwner(owner);
  if (state.sequence !== sequence) return;
  setCatalog(cached);
  if (cached) render();
  const hub = isDefault(owner) && cached?.entries.find(entry => entry.packageId === 'app.repositoryhub');
  const bundledBeforeRelease = hub && (!hub.android || compareVersions(hub.android.tag, installed(hub).versionName) === -1);
  const needsDates = cached?.entries.some(entry => entry.web && !('webUpdatedAt' in entry));
  const saved = read(cacheKey(owner), null);
  const needsDownloads = cached?.entries.some(entry => entry.android && !('totalDownloads' in entry.android));
  const recent = saved && !bundledBeforeRelease && !needsDates && !needsDownloads && !saved.failures.length
    && !checkDue(Date.parse(saved.checkedAt));
  try {
    if (force || !recent) {
      lastAttempts.set(cacheKey(owner), Date.now());
      const live = await loadCatalog(owner, {previous: cached, refreshAll: force, progress: (done, total) => {
        if (state.sequence === sequence) {
          $('status').textContent = `공개 저장소 확인 중 · ${done}/${total}`;
        }
      }});
      const published = live.limited ? await newerPublishedCatalog(owner, cached) : null;
      const catalog = published ?? live;
      save(cacheKey(owner), catalog);
      if (state.sequence === sequence) {
        setCatalog(catalog);
        state.notice = published ? 'GitHub 요청 한도 · 공개 배포 목록을 표시합니다.' : '';
      }
    } else if (state.sequence === sequence) {
      state.notice = '';
    }
  } catch (error) {
    const published = await newerPublishedCatalog(owner, cached);
    if (published) save(cacheKey(owner), published);
    if (state.sequence === sequence) {
      setCatalog(published ?? cached);
      const reason = error.status ? error.message : 'GitHub API에 연결할 수 없습니다.';
      const fallback = published ? ' 공개 배포 목록을 표시합니다.' : cached ? ' 저장된 목록을 표시합니다.' : '';
      state.notice = reason + fallback;
    }
  } finally {
    if (state.sequence === sequence) {
      state.working = false;
      render();
    }
  }
}

async function checkHub(force = false) {
  if (!native || checkingHub || (!force && !checkDue(lastHubAttempt))) return;
  checkingHub = true;
  lastHubAttempt = Date.now();
  try {
    const entry = (await bundled)?.entries.find(item => item.packageId === 'app.repositoryhub');
    if (!entry) return;
    const release = await loadHubRelease();
    if (release) {
      hubUpdate = {...entry, android: release};
      render();
    }
  } catch {
    // The current release remains visible from the last successful check.
  } finally {
    checkingHub = false;
  }
}

function checkWhileVisible() {
  if (document.hidden) return;
  if (state.working || allWorking) return;
  checkHub();
  const key = cacheKey(state.owner);
  const last = lastAttempts.get(key) ?? Date.parse(read(key, null)?.checkedAt);
  if (checkDue(last)) update(state.owner, true);
}

function showAccounts() {
  const list = $('account-list');
  list.replaceChildren();
  for (const owner of accounts) {
    const row = node('li');
    const select = button(owner, 'secondary account-choice', () => {
      $('accounts-dialog').close();
      update(owner);
    });
    const updates = accountUpdates.get(owner.toLowerCase());
    const info = [isDefault(owner) && '기본', updates && '업데이트 ' + updates + '개'].filter(Boolean);
    if (info.length) select.append(node('span', '', info.join(' · ')));
    if (sameOwner(state.owner, owner)) select.setAttribute('aria-current', 'true');
    row.append(select);
    if (!isDefault(owner)) {
      const remove = button('삭제', 'secondary', () => {
        accounts = accounts.filter(account => !sameOwner(account, owner));
        accountUpdates.delete(owner.toLowerCase());
        save('accounts', accounts.slice(1));
        try { localStorage.removeItem(`app-hub:${cacheKey(owner)}`); } catch {}
        try { localStorage.removeItem('app-hub:views:' + owner.toLowerCase()); } catch {}
        if (sameOwner(owner, state.owner)) update(DEFAULT_OWNER);
        showAccounts();
      });
      remove.setAttribute('aria-label', `${owner} 계정 삭제`);
      row.append(remove);
    }
    list.append(row);
  }
}

$('accounts-button').addEventListener('click', () => {
  showAccounts();
  $('accounts-dialog').showModal();
});
for (const control of document.querySelectorAll('[data-close]')) {
  control.addEventListener('click', () => $(control.dataset.close).close());
}
$('add-account').addEventListener('submit', async event => {
  event.preventDefault();
  const input = $('account-input');
  const submit = event.currentTarget.querySelector('button');
  try {
    const owner = parseOwner(input.value);
    if (accounts.some(account => sameOwner(account, owner))) {
      $('account-status').textContent = '이미 추가된 계정입니다.';
      return;
    }
    submit.disabled = true;
    input.disabled = true;
    $('account-status').textContent = '공개 계정을 확인하는 중…';
    lastAttempts.set(cacheKey(owner), Date.now());
    const catalog = await loadCatalog(owner);
    accounts.push(catalog.owner);
    save('accounts', accounts.slice(1));
    save(cacheKey(owner), catalog);
    $('account-status').textContent = '';
    input.value = '';
    $('accounts-dialog').close();
    ++state.sequence;
    state.owner = catalog.owner;
    setCatalog(catalog);
    state.working = false;
    state.notice = '';
    save('active', catalog.owner);
    render();
  } catch (error) {
    $('account-status').textContent = error.status || error instanceof Error && error.message.includes('입력하세요')
      ? error.message : 'GitHub에 연결할 수 없습니다.';
  } finally {
    submit.disabled = false;
    input.disabled = false;
  }
});

function renderFilterChange() {
  render();
  $('content').firstElementChild?.classList.add('catalog-change');
}

for (const filter of filters) {
  filter.addEventListener('click', () => {
    state.filter = filter.dataset.filter;
    for (const control of filters) control.setAttribute('aria-pressed', String(control === filter));
    renderFilterChange();
  });
}
$('search').addEventListener('input', render);
$('category').addEventListener('change', renderFilterChange);
$('refresh').addEventListener('click', async () => {
  if (state.working || allWorking) return;
  allWorking = true;
  const owner = state.owner;
  const others = accounts.filter(account => !sameOwner(owner, account));
  const failed = [];
  try {
    await update(owner, true);
    let otherUpdates = 0;
    for (const account of others) {
      if (!accounts.includes(account)) continue;
      const key = cacheKey(account);
      const cached = await forOwner(account);
      accountUpdates.delete(account.toLowerCase());
      $('status').textContent = account + ' · 공개 저장소 조회 중';
      lastAttempts.set(key, Date.now());
      try {
        const catalog = await loadCatalog(account, {previous: cached, refreshAll: true, progress: (done, total) => {
          $('status').textContent = account + ' · 저장소 ' + done + '/' + total;
        }});
        save(key, catalog);
        checkInstalled(catalog);
        otherUpdates += accountUpdates.get(account.toLowerCase()) ?? 0;
        if (catalog.failures.length) failed.push(account);
      } catch {
        const published = await newerPublishedCatalog(account, cached);
        if (published) {
          save(key, published);
          checkInstalled(published);
        }
        failed.push(account);
      }
    }
    const base = isDefault(owner) ? state.catalog : await forOwner(DEFAULT_OWNER);
    const hub = base?.entries.find(entry => entry.packageId === 'app.repositoryhub');
    if (hub?.android && !base.failures.includes(hub.repo)) {
      hubUpdate = hub;
      lastHubAttempt = Date.now();
    }
    if (failed.length) state.notice = [state.notice, '일부 조회 실패 · ' + failed.join(', ')].filter(Boolean).join(' ');
    else if (others.length && !state.notice && !state.catalog?.failures.length) state.notice = '계정 ' + accounts.length + '개 갱신 완료';
    if (otherUpdates) state.notice = [state.notice, '다른 계정 업데이트 ' + otherUpdates + '개'].filter(Boolean).join(' · ');
  } finally {
    allWorking = false;
    render();
  }
});
$('platform-note').textContent = native
  ? 'APK 설치는 Android 시스템 화면에서 확인합니다.'
  : 'Android에서는 APK를 받은 뒤 파일을 열어 설치하거나 업데이트하세요.';
if (!native) {
  $('project-link').target = '_blank';
  $('project-link').rel = 'noopener noreferrer';
}
if (native) {
  const hubLink = anchor('허브 웹 열기', HUB_WEB_URL, 'secondary hub-web-link');
  hubLink.append(icon('outbound'));
  $('intro-info').append(hubLink);
  window.appHubTransfer = (message, pending) => {
    transfer = {message, pending};
    if (!pending) setCatalog(state.catalog);
    render();
  };
  window.appHubResume = () => {
    setCatalog(state.catalog);
    render();
    checkWhileVisible();
  };
}
const active = read('active', DEFAULT_OWNER);
update(accounts.find(owner => sameOwner(owner, active)) ?? DEFAULT_OWNER);
checkHub();
document.addEventListener('visibilitychange', checkWhileVisible);
window.setInterval(checkWhileVisible, 60 * 1000);
