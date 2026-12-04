import {compareVersions, DEFAULT_OWNER, loadCatalog, parseOwner, recentServices} from './catalog.js';

const $ = id => document.getElementById(id);
const native = window.AppHubAndroid;
const filters = [...document.querySelectorAll('[data-filter]')];
const serviceDate = new Intl.DateTimeFormat('ko-KR', {dateStyle: 'medium'});
const platformTitles = {android: 'Android 앱', web: '웹 서비스'};
const state = {owner: DEFAULT_OWNER, filter: 'all', catalog: null, notice: '', sequence: 0, working: false};
let transfer = null;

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

function installed(entry) {
  if (!native || !entry.mobile) return {};
  try {
    return JSON.parse(native.installed(entry.key, entry.packageId, JSON.stringify(entry.android?.assets.map(asset => asset.id) ?? [])));
  } catch {
    return {};
  }
}

function needsUpdate(release, current) {
  if (!current.versionCode) return false;
  if (current.latestVersionCode) return current.latestVersionCode > current.versionCode;
  return compareVersions(release.tag, current.versionName) === 1;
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

function card({entry, platform, updatedAt}) {
  const element = node('article', 'card');
  const head = node('div', 'card-head');
  const mark = node('span', `app-mark ${entry.tone}`, entry.icon);
  mark.setAttribute('aria-hidden', 'true');
  const name = node('div', 'card-name');
  const current = platform === 'android' ? installed(entry) : {};
  const metadata = [
    state.filter === 'all' ? platformTitles[platform] : '',
    entry.category,
    platform === 'android' && entry.android ? entry.android.tag : '',
    current.versionName ? `설치됨 ${current.versionName}` : ''
  ].filter(Boolean);
  name.append(node('h3', '', entry.title));
  if (metadata.length) name.append(node('p', 'meta', metadata.join(' · ')));
  if (Number.isFinite(Date.parse(updatedAt))) {
    const label = platform === 'android' ? 'APK 게시' : '저장소 푸시';
    const date = node('time', 'meta update-date', `${label} ${serviceDate.format(new Date(updatedAt))}`);
    date.dateTime = updatedAt;
    name.append(date);
  }
  const repo = anchor('↗', entry.url, 'repo');
  repo.setAttribute('aria-label', `${entry.title} GitHub 저장소`);
  repo.title = 'GitHub 저장소';
  head.append(mark, name, repo);
  element.append(head, node('p', 'description', entry.description));

  const actions = node('div', 'card-actions');
  if (platform === 'web') {
    actions.append(anchor('웹 열기 ↗', entry.web, 'primary'));
  } else {
    if (current.launchable) {
      actions.append(button('앱 열기', 'primary', () => {
        if (!native.launch(current.packageId)) {
          transfer = {message: '앱을 열 수 없습니다. 설치 상태를 확인하세요.'};
          render();
        }
      }));
    }
    if (entry.android) {
      const label = native
        ? (needsUpdate(entry.android, current) ? '업데이트' : (current.versionCode ? '최신 APK 확인' : 'APK 설치'))
        : '최신 APK 받기';
      actions.append(installAction(entry, label, current.launchable ? 'secondary' : 'primary'),
        anchor('릴리스', entry.android.url, 'secondary'));
    } else {
      actions.append(node('span', 'meta', '공개 설치 파일 없음'));
    }
  }
  element.append(actions);
  return element;
}

function render() {
  const catalog = state.catalog;
  const entries = catalog?.entries ?? [];
  $('owner').textContent = catalog?.owner ?? state.owner;
  $('android-count').textContent = catalog ? entries.filter(entry => entry.mobile).length : '–';
  $('web-count').textContent = catalog ? entries.filter(entry => entry.web).length : '–';
  $('refresh').disabled = state.working;

  const summary = catalog && `공개 저장소 ${catalog.scanned}개 확인 · ${new Intl.DateTimeFormat('ko-KR', {dateStyle: 'short', timeStyle: 'short'}).format(new Date(catalog.checkedAt))}`;
  const incomplete = catalog?.failures.length
    ? `APK 확인 대기 ${catalog.failures.length}개${catalog.limited ? ' · GitHub 요청 한도' : ''}`
    : '';
  $('status').textContent = [state.notice || summary, incomplete, transfer?.message].filter(Boolean).join(' · ');

  const select = $('category');
  const categories = [...new Set(entries.map(entry => entry.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  if (select.options.length !== categories.length + 1 || categories.some((item, index) => select.options[index + 1]?.value !== item)) {
    const selected = select.value;
    select.replaceChildren(new Option('모든 카테고리', ''), ...categories.map(item => new Option(item, item)));
    select.value = categories.includes(selected) ? selected : '';
  }
  select.hidden = categories.length === 0;
  const input = $('search').value.trim().toLowerCase();
  const matching = entries.filter(entry => (!select.value || entry.category === select.value)
    && `${entry.title} ${entry.description} ${entry.category} ${entry.repo}`.toLowerCase().includes(input));
  const items = recentServices(matching, state.filter);
  if (!items.length) {
    const message = (state.working && !catalog) ? '카탈로그를 불러오는 중…'
      : (!catalog ? '새로고침을 눌러 다시 불러오세요.' : '표시할 앱 또는 웹 서비스가 없습니다.');
    $('content').replaceChildren(node('p', 'empty', message));
    return;
  }
  const group = node('section', 'group');
  const header = node('div', 'group-heading');
  header.append(node('h2', '', platformTitles[state.filter] ?? '최근 업데이트'), node('span', '', `${items.length}개`));
  const grid = node('div', 'grid');
  grid.append(...items.map(card));
  group.append(header, grid);
  $('content').replaceChildren(group);
}

let accounts = [DEFAULT_OWNER, ...read('accounts', []).filter(owner => typeof owner === 'string' && owner.toLowerCase() !== DEFAULT_OWNER.toLowerCase())];
const bundled = fetch('catalog-default.json').then(response => response.ok ? response.json() : null).catch(() => null);
const cacheKey = owner => `catalog:${owner.toLowerCase()}`;
const isDefault = owner => owner.toLowerCase() === DEFAULT_OWNER.toLowerCase();
const sameOwner = (a, b) => a.toLowerCase() === b.toLowerCase();
const forOwner = owner => bundled.then(data => {
  const saved = read(cacheKey(owner), null);
  if (!isDefault(owner) || !data) return saved;
  return saved && saved.checkedAt > data.checkedAt ? saved : data;
});

async function update(owner, force = false) {
  const sequence = ++state.sequence;
  state.owner = owner;
  state.catalog = null;
  state.notice = '공개 저장소를 불러오는 중…';
  state.working = true;
  save('active', owner);
  render();
  const cached = await forOwner(owner);
  if (state.sequence !== sequence) return;
  state.catalog = cached;
  if (cached) render();
  const hub = isDefault(owner) && cached?.entries.find(entry => entry.packageId === 'app.repositoryhub');
  const bundledBeforeRelease = hub && (!hub.android || compareVersions(hub.android.tag, installed(hub).versionName) === -1);
  const needsDates = cached?.entries.some(entry => entry.web && !('webUpdatedAt' in entry));
  const recent = cached && !bundledBeforeRelease && !needsDates && !cached.failures.length
    && Date.now() - Date.parse(cached.checkedAt) < 6 * 60 * 60 * 1000;
  try {
    if (force || !recent) {
      const catalog = await loadCatalog(owner, {previous: cached, progress: (done, total) => {
        if (state.sequence === sequence) {
          $('status').textContent = `공개 저장소 확인 중 · ${done}/${total}`;
        }
      }});
      save(cacheKey(owner), catalog);
      if (state.sequence === sequence) state.catalog = catalog;
    }
    if (state.sequence === sequence) state.notice = '';
  } catch (error) {
    if (state.sequence === sequence) {
      state.notice = `${error.status ? error.message : 'GitHub에 연결할 수 없습니다.'}${cached ? ' 저장된 목록을 표시합니다.' : ''}`;
    }
  } finally {
    if (state.sequence === sequence) {
      state.working = false;
      render();
    }
  }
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
    if (isDefault(owner)) select.append(node('span', '', '기본'));
    if (sameOwner(state.owner, owner)) select.setAttribute('aria-current', 'true');
    row.append(select);
    if (!isDefault(owner)) {
      const remove = button('삭제', 'secondary', () => {
        accounts = accounts.filter(account => !sameOwner(account, owner));
        save('accounts', accounts.slice(1));
        try { localStorage.removeItem(`app-hub:${cacheKey(owner)}`); } catch {}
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
    const catalog = await loadCatalog(owner);
    accounts.push(catalog.owner);
    save('accounts', accounts.slice(1));
    save(cacheKey(owner), catalog);
    $('account-status').textContent = '';
    input.value = '';
    $('accounts-dialog').close();
    ++state.sequence;
    state.owner = catalog.owner;
    state.catalog = catalog;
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

for (const filter of filters) {
  filter.addEventListener('click', () => {
    state.filter = filter.dataset.filter;
    for (const control of filters) control.setAttribute('aria-pressed', String(control === filter));
    render();
  });
}
$('search').addEventListener('input', render);
$('category').addEventListener('change', render);
$('refresh').addEventListener('click', () => update(state.owner, true));
$('platform-note').textContent = native
  ? 'APK 설치는 Android 시스템 화면에서 확인합니다.'
  : 'Android에서는 APK를 받은 뒤 파일을 열어 설치하거나 업데이트하세요.';
if (!native) {
  $('project-link').target = '_blank';
  $('project-link').rel = 'noopener noreferrer';
}
if (native) {
  window.appHubTransfer = (message, pending) => {
    transfer = {message, pending};
    render();
  };
  window.appHubResume = render;
}
const active = read('active', DEFAULT_OWNER);
update(accounts.find(owner => sameOwner(owner, active)) ?? DEFAULT_OWNER);
