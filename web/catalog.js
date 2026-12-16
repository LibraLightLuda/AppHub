import {downloadHistory} from './stats.js';

export const DEFAULT_OWNER = 'LibraLightLuda';
export const HUB_WEB_URL = 'https://libralightluda.github.io/AppHub/';
const CHECK_INTERVAL = 30 * 60 * 1000;
const API = 'https://api.github.com';
const PUBLISHED_CATALOG = `${HUB_WEB_URL}catalog-default.json`;
const OWNER = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPOSITORY = /^[a-z\d_.-]+$/i;

const presets = {
  lifetrace: {packageId: 'app.lifetrace'},
  tracelens: {packageId: 'io.github.libralightluda.tracelens'},
  fullauto100: {packageId: 'dev.fullauto.mobile'},
  audioflow: {title: 'AudioFlow', description: '음악과 오디오를 듣고 정리하는 플레이어.', category: '오디오', packageId: 'app.audioflow', icon: '♪', tone: 'lilac'},
  voicearchive: {title: '소리책', description: '개인 음성 기록, 온디바이스 전사, 자막 편집.', category: '기록', packageId: 'app.voicearchive', icon: '≋', tone: 'lime'},
  productlens: {title: '제품렌즈', description: '바코드와 한국어 OCR로 제품 이미지를 정리.', category: '생활 도구', packageId: 'app.productlens', icon: '⊡', tone: 'peach'},
  apphub: {title: '앱 허브', description: 'GitHub 공개 앱과 웹 서비스를 한곳에서 실행.', category: '생활 도구', packageId: 'app.repositoryhub', web: HUB_WEB_URL, icon: '✦', tone: 'lilac'},
  'loa-gem-roster': {title: '로스트아크 보석 계산기', description: '원정대의 거래 가능 보석과 11개 슬롯을 계산.', category: '게임 도구', web: 'https://roster-gem-planner.pages.dev/', icon: '◇', tone: 'lilac'},
  painter: {title: '손끝 · Painter', description: '브라우저에서 열어 바로 그리는 그림 도구.', category: '창작', icon: '✎', tone: 'stone'},
  fileshare: {title: 'FileShare', description: '브라우저에서 사용하는 파일 공유 도구.', category: '생활 도구', icon: '↗', tone: 'blue'},
  'orbit-breaker': {title: 'Orbit Breaker', description: '업적, 랭킹과 고스트 리플레이가 있는 생존 게임.', category: '게임', icon: '◉', tone: 'lime'},
  quizquiz: {title: 'NumberCal', description: '브라우저에서 즐기는 숫자 퀴즈와 학습 도구.', category: '게임', icon: '?', tone: 'peach'}
};

export function parseOwner(input) {
  let value = input.trim();
  if (/^(https?:\/\/)?(?:www\.)?github\.com\//i.test(value)) {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    if (!['github.com', 'www.github.com'].includes(url.hostname.toLowerCase()) || url.username || url.password || url.port) {
      throw new Error('GitHub 프로필 주소를 입력하세요.');
    }
    value = url.pathname.replace(/^\/|\/$/g, '');
  }
  if (!OWNER.test(value)) throw new Error('GitHub 사용자 이름 또는 프로필 주소를 입력하세요.');
  return value.toLowerCase() === DEFAULT_OWNER.toLowerCase() ? DEFAULT_OWNER : value;
}

export function publicUrl(value) {
  if (!value || typeof value !== 'string') return '';
  try {
    const url = new URL(/^[\w.-]+\.[a-z]{2,}(?:\/|$)/i.test(value) ? `https://${value}` : value);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

function webUrl(repo, preset) {
  if (preset?.web) return preset.web;
  const homepage = publicUrl(repo.homepage);
  if (homepage) {
    const host = new URL(homepage).hostname.toLowerCase();
    if (!['github.com', 'www.github.com', 'youtu.be', 'youtube.com', 'www.youtube.com', 'discord.gg', 'discord.com', 'play.google.com', 'apps.apple.com', 'npmjs.com', 'www.npmjs.com'].includes(host)) return homepage;
  }
  if (!repo.has_pages) return '';
  const owner = repo.owner.login.toLowerCase();
  return `https://${owner}.github.io/${repo.name.toLowerCase() === `${owner}.github.io` ? '' : `${encodeURIComponent(repo.name)}/`}`;
}

function* apkReleases(releases, repo) {
  const prefix = `https://github.com/${repo.full_name.toLowerCase()}/releases/download/`;
  for (const release of releases) {
    if (release.draft || release.prerelease) continue;
    const assets = (release.assets ?? []).filter(asset =>
      asset.state === 'uploaded' && /\.apk$/i.test(asset.name)
      && !/(?:^|[-_.])(?:androidtest|test-only|unsigned)(?:[-_.]|$)/i.test(asset.name)
      && typeof asset.browser_download_url === 'string'
      && asset.browser_download_url.toLowerCase().startsWith(prefix)
      && publicUrl(asset.browser_download_url) === asset.browser_download_url
    ).map(asset => ({
      id: String(asset.id), name: asset.name, url: asset.browser_download_url, size: asset.size,
      downloadCount: Number.isSafeInteger(asset.download_count) && asset.download_count >= 0 ? asset.download_count : null,
      digest: /^sha256:[a-f\d]{64}$/i.test(asset.digest ?? '') ? asset.digest.toLowerCase() : ''
    }));
    if (assets.length) {
      assets.sort((a, b) => Number(/universal/i.test(b.name)) - Number(/universal/i.test(a.name)));
      yield {tag: release.tag_name, publishedAt: release.published_at, assets,
        url: `https://github.com/${repo.full_name}/releases/tag/${encodeURIComponent(release.tag_name)}`};
    }
  }
}

export function pickRelease(releases, repo) {
  return apkReleases(releases, repo).next().value ?? null;
}

function sumDownloads(counts) {
  let sum = 0;
  for (const count of counts) {
    if (count === null) return null;
    sum += count;
  }
  return sum;
}

export function compareVersions(left, right) {
  const numeric = value => String(value).trim().match(/^v?(\d+(?:\.\d+){0,3})(?:\+[a-z\d.-]+)?$/i)?.[1].split('.').map(Number);
  const a = numeric(left);
  const b = numeric(right);
  if (!a || !b) return null;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

export function compareInstalledVersion(release, current) {
  if (!current.versionCode) return null;
  if (current.latestVersionCode) return Math.sign(current.latestVersionCode - current.versionCode);
  return compareVersions(release.tag.replace(/^android[-_]/i, ''), current.versionName);
}

export function appStates(entries, installed, failures = []) {
  const states = new Map();
  for (const entry of entries) {
    if (!entry.mobile) continue;
    const current = installed(entry);
    const stale = failures.includes(entry.repo);
    const order = entry.android && !stale ? compareInstalledVersion(entry.android, current) : null;
    states.set(entry.key, {current, order, stale});
  }
  return states;
}

export function checkDue(value, now = Date.now()) {
  return !value || now - value >= CHECK_INTERVAL;
}

let publishedRequest;
export function loadPublishedCatalog(fetcher = fetch) {
  publishedRequest ??= fetcher(PUBLISHED_CATALOG, {cache: 'no-cache', signal: AbortSignal.timeout(10000)})
    .then(async response => {
      if (!response.ok) return null;
      const catalog = await response.json();
      return catalog.owner === DEFAULT_OWNER && Array.isArray(catalog.entries)
        && Array.isArray(catalog.failures) && Number.isFinite(Date.parse(catalog.checkedAt)) ? catalog : null;
    }).catch(() => null).finally(() => { publishedRequest = null; });
  return publishedRequest;
}

export async function loadHubRelease(fetcher = fetch) {
  const full_name = `${DEFAULT_OWNER}/AppHub`;
  try {
    const response = await fetcher(`${API}/repos/${full_name}/releases/latest`, {
      cache: 'no-cache', signal: AbortSignal.timeout(25000)
    });
    const release = response.ok && pickRelease([await response.json()], {full_name});
    if (release) return release;
  } catch {
    // The default catalog is also published as a static Pages asset.
  }
  const catalog = await loadPublishedCatalog(fetcher);
  return catalog?.entries.find(entry => entry.key === full_name.toLowerCase())?.android ?? null;
}

export function createEntry(repo, android) {
  const isDefaultOwner = repo.owner.login.toLowerCase() === DEFAULT_OWNER.toLowerCase();
  const preset = isDefaultOwner ? presets[repo.name.toLowerCase()] : null;
  const web = isDefaultOwner && repo.name.toLowerCase() === 'libralightluda.github.io' ? '' : webUrl(repo, preset);
  const topics = repo.topics ?? [];
  const mobile = Boolean(android || preset?.packageId || topics.some(topic => /^android(-app|-application)?$/.test(topic)));
  if (!web && !mobile) return null;
  return {
    key: repo.full_name.toLowerCase(), repo: repo.name, owner: repo.owner.login,
    url: `https://github.com/${repo.full_name}`,
    title: preset?.title ?? repo.name,
    description: preset?.description ?? repo.description ?? '',
    category: preset?.category ?? (topics.some(topic => /^(game|games|gaming)$/.test(topic)) ? '게임' : ''),
    icon: preset?.icon ?? Array.from(repo.name).slice(0, 1).join('').toUpperCase(),
    tone: preset?.tone ?? (mobile ? 'lilac' : 'stone'),
    packageId: preset?.packageId ?? '', mobile, android, web,
    webUpdatedAt: repo.pushed_at ?? ''
  };
}

export function recentServices(entries, filter = 'all') {
  const byWebsite = new Map();
  for (const entry of entries) {
    if (!entry.web) continue;
    const key = `${entry.owner.toLowerCase()}:${entry.web}`;
    if (!byWebsite.has(key)) byWebsite.set(key, []);
    byWebsite.get(key).push(entry);
  }
  const timestamp = value => Date.parse(value) || 0;
  const services = [];
  for (const entry of entries) {
    const shared = entry.web && byWebsite.get(`${entry.owner.toLowerCase()}:${entry.web}`);
    const repositories = shared && shared.filter(repo => repo.mobile).length === 1 ? shared : [entry];
    if (repositories[0] !== entry) continue;
    const app = repositories.find(repo => repo.mobile);
    const site = repositories.find(repo => repo.web && !repo.mobile) ?? repositories.find(repo => repo.web);
    const android = filter === 'web' ? null : app;
    const website = filter === 'android' ? null : site;
    if (!android && !website) continue;
    const appDate = android?.android?.publishedAt || android?.webUpdatedAt || '';
    const webDate = website?.webUpdatedAt ?? '';
    const appIsNewer = timestamp(appDate) >= timestamp(webDate);
    services.push({
      entry: app ?? site, repositories, android, website,
      updatedAt: appIsNewer ? appDate : webDate,
      updateSource: appIsNewer && android?.android?.publishedAt ? 'APK 게시' : '저장소 푸시'
    });
  }
  return services.sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt)
    || a.entry.title.localeCompare(b.entry.title, 'ko'));
}

export class CatalogError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function loadCatalog(owner, {fetcher = fetch, token = '', previous = null, refreshAll = false, progress = () => {}} = {}) {
  owner = parseOwner(owner);
  const headers = {Accept: 'application/vnd.github+json'};
  if (token) headers.Authorization = `Bearer ${token}`;
  async function page(path, n) {
    const response = await fetcher(`${API}${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${n}`, {
      headers, cache: 'no-cache', signal: AbortSignal.timeout(25000)
    });
    if (response.status === 429 || response.status === 403) {
      throw new CatalogError('GitHub 요청 한도에 도달했거나 조회가 제한됐습니다. 잠시 뒤 다시 시도하세요.', response.status);
    }
    if (!response.ok) throw new CatalogError(response.status === 404 ? '공개 GitHub 계정을 찾을 수 없습니다.' : `GitHub 조회에 실패했습니다. (${response.status})`, response.status);
    return {items: await response.json(), more: /rel="next"/.test(response.headers.get('link') ?? '')};
  }

  const repositories = [];
  let more = true;
  for (let n = 1; more; n++) {
    const result = await page(`/users/${owner}/repos?type=owner&sort=full_name`, n);
    repositories.push(...result.items.filter(repo => repo.private === false
      && repo.owner.login.toLowerCase() === owner.toLowerCase() && REPOSITORY.test(repo.name)));
    more = result.more;
  }
  const oldEntries = new Map(previous?.entries.map(entry => [entry.key, entry]) ?? []);
  const completedBefore = new Set(!refreshAll && previous?.failures.length ? previous.completed : []);
  let done = 0;
  let limited = false;
  const entries = [];
  const failures = [];
  const completed = [];
  async function scan(repo) {
    let android = oldEntries.get(repo.full_name.toLowerCase())?.android ?? null;
    try {
      if (completedBefore.has(repo.name)) {
        completed.push(repo.name);
      } else if (limited) {
        failures.push(repo.name);
      } else {
        let next = true;
        let latest = null;
        const counts = new Map();
        for (let n = 1; next; n++) {
          let result;
          try {
            result = await page(`/repos/${repo.full_name}/releases`, n);
          } catch (error) {
            // An older page can fail after a usable latest release was found.
            if (!latest) throw error;
            if ([403, 429].includes(error.status)) limited = true;
            break;
          }
          for (const release of apkReleases(result.items, repo)) {
            latest ??= release;
            for (const asset of release.assets) counts.set(asset.id, asset.downloadCount);
          }
          next = result.more;
        }
        if (latest) {
          latest.latestDownloads = sumDownloads(latest.assets.map(asset => asset.downloadCount));
          latest.totalDownloads = next ? null : sumDownloads(counts.values());
        }
        android = latest;
        completed.push(repo.name);
      }
    } catch (error) {
      if ([403, 429].includes(error.status)) limited = true;
      if (error.status !== 404) failures.push(repo.name);
      else {
        android = null;
        completed.push(repo.name);
      }
    }
    const entry = createEntry(repo, android);
    if (entry) entries.push(entry);
    progress(++done, repositories.length);
  }
  // Use limited anonymous requests on known apps before scanning other repositories.
  const priority = repo => {
    const key = repo.full_name.toLowerCase();
    if (key === `${DEFAULT_OWNER.toLowerCase()}/apphub`) return 0;
    if (oldEntries.get(key)?.mobile || (owner.toLowerCase() === DEFAULT_OWNER.toLowerCase()
        && presets[repo.name.toLowerCase()]?.packageId)) return 1;
    return 2;
  };
  const queue = [...repositories].sort((a, b) => priority(a) - priority(b));
  await Promise.all(Array.from({length: Math.min(4, queue.length)}, async () => {
    while (queue.length) await scan(queue.shift());
  }));
  entries.sort((a, b) => a.title.localeCompare(b.title, 'ko'));
  const catalog = {owner: repositories[0]?.owner.login ?? owner, checkedAt: new Date().toISOString(),
    scanned: repositories.length, failures, completed, limited, entries};
  catalog.history = downloadHistory(previous, catalog);
  return catalog;
}
