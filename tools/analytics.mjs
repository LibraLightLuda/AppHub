const dayMs = 86400000;
const isoDay = date => date.toISOString().slice(0, 10);

export function mergeDaily(keys, since, ...reports) {
  const result = {};
  for (const key of keys) {
    const daily = {};
    for (const report of reports) {
      for (const [day, count] of Object.entries(report?.[key] ?? {})) {
        const time = Date.parse(day);
        if (Number.isFinite(time) && isoDay(new Date(time)) === day && day >= since
            && Number.isSafeInteger(count) && count >= 0) daily[day] = count;
      }
    }
    if (Object.keys(daily).length) result[key] = daily;
  }
  return result;
}

export async function collectRepoViews(keys, token, fetcher = fetch) {
  const views = {};
  if (!token) return views;
  await Promise.all(keys.map(async key => {
    try {
      const response = await fetcher('https://api.github.com/repos/' + key + '/traffic/views?per=day', {
        headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'},
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) {
        console.warn(key, 'GitHub traffic HTTP', response.status);
        return;
      }
      const data = await response.json();
      if (Array.isArray(data.views)) {
        views[key] = Object.fromEntries(data.views.map(({timestamp, count}) => [timestamp.slice(0, 10), count]));
      }
    } catch {
      console.warn(key, 'GitHub traffic unavailable');
    }
  }));
  return views;
}

export async function collectAnalytics(entries, previous, {token, collector, allowlist, now = new Date(), fetcher = fetch}) {
  const since = isoDay(new Date(+now - 365 * dayMs));
  const keys = entries.map(entry => entry.key);
  const websiteKeys = entries.filter(entry => entry.web && allowlist[entry.key] === entry.web).map(entry => entry.key);
  const views = await collectRepoViews(keys, token, fetcher);
  let incoming = {};
  let webCheckedAt = previous?.webCheckedAt;
  if (collector) {
    try {
      const response = await fetcher(new URL('/visits.json', collector), {signal: AbortSignal.timeout(15000)});
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const report = await response.json();
      if (report.format !== 'apphub-visits-1' || !Number.isFinite(Date.parse(report.checkedAt))) {
        throw new Error('Unexpected format');
      }
      incoming = report.visits;
      webCheckedAt = report.checkedAt;
    } catch {
      console.warn('Web visits unavailable. Existing observations retained.');
    }
  }
  return {
    views: mergeDaily(keys, since, previous?.views, views),
    visits: mergeDaily(websiteKeys, since, previous?.visits, incoming),
    viewsCheckedAt: Object.keys(views).length ? now.toISOString() : previous?.viewsCheckedAt,
    webCheckedAt
  };
}
