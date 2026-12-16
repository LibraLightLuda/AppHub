const dayMs = 86400000;
const validCount = n => Number.isSafeInteger(n) && n >= 0;
const isoDate = ms => new Date(ms).toISOString().slice(0, 10);
const validDate = day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && isoDate(day) === day;

// Keep the first and last successful observation per UTC day, including counter drops.
export function downloadHistory(...catalogs) {
  const points = new Map();
  function add(key, time, count) {
    if (!validCount(count) || !Number.isFinite(Date.parse(time))) return;
    if (!points.has(key)) points.set(key, new Map());
    points.get(key).set(new Date(time).toISOString(), count);
  }
  for (const catalog of catalogs) {
    if (!catalog) continue;
    for (const [key, series] of Object.entries(catalog.history ?? {})) {
      for (const [time, count] of series) add(key, time, count);
    }
    for (const entry of catalog.entries ?? []) {
      if (!catalog.failures?.includes(entry.repo)) add(entry.key, catalog.checkedAt, entry.android?.totalDownloads);
    }
  }
  const history = {};
  for (const [key, samples] of points) {
    const sorted = [...samples].sort(([a], [b]) => a.localeCompare(b));
    const oldest = isoDate(Date.parse(sorted.at(-1)[0]) - 365 * dayMs);
    history[key] = sorted.filter(([time, n], i) => {
      const day = time.slice(0, 10);
      return day >= oldest && (sorted[i-1]?.[0].slice(0, 10) !== day || sorted[i+1]?.[0].slice(0, 10) !== day
        || n < sorted[i-1]?.[1] || n > sorted[i+1]?.[1]);
    });
  }
  return history;
}

export function periodStats(series = [], views = {}, start, end) {
  const points = series.filter(([time]) => time.slice(0, 10) >= start && time.slice(0, 10) <= end);
  const previousDay = isoDate(Date.parse(start) - dayMs);
  const previous = series.findLast(([time]) => time.slice(0, 10) === previousDay);
  const observations = previous && points.length ? [previous, ...points] : points;
  const first = observations[0];
  const last = observations.at(-1);
  const reset = observations.some(([, count], i) => i && count < observations[i - 1][1]);
  const downloads = first === last || reset ? null : last[1] - first[1];
  const daily = periodCount(views, start, end);
  return {downloads, reset, first: first?.[0], last: last?.[0], startTotal: first?.[1] ?? null, endTotal: last?.[1] ?? null, points,
    views: daily.count, days: daily.days};
}

export function periodCount(byDay = {}, start, end) {
  const days = Object.entries(byDay).filter(([day, count]) => validDate(day) && day >= start && day <= end && validCount(count));
  return {count: days.length ? days.reduce((sum, [, count]) => sum + count, 0) : null, days: days.length};
}

export function currentDownloadTotal(entry) {
  const count = entry.android?.totalDownloads;
  return validCount(count) ? count : null;
}

export function parseTraffic(data, catalog) {
  if (data?.format !== 'apphub-views-1' || data.owner?.toLowerCase() !== catalog.owner.toLowerCase()) {
    throw new Error('현재 계정의 조회수 JSON 파일을 선택하세요.');
  }
  const views = {};
  for (const {key} of catalog.entries) {
    const rows = Object.entries(data.views?.[key] ?? {});
    if (!rows.length) continue;
    if (rows.some(([day, count]) => !validDate(day) || !validCount(count))) {
      throw new Error('날짜 또는 조회수가 올바르지 않습니다.');
    }
    views[key] = Object.fromEntries(rows);
  }
  if (!Object.keys(views).length) throw new Error('이 계정의 조회 기록이 없습니다.');
  return views;
}

const number = new Intl.NumberFormat('ko-KR');
const display = n => n === null ? '—' : number.format(n) + '회';
const shortTime = time => time.slice(5, 16).replace('T', ' ');
function el(tag, text, cls) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (cls) item.className = cls;
  return item;
}

function drawDownloadTrend(container, stats, from, to) {
  if (!stats.points.length) return;
  const heading = el('h3', '누적 다운로드 추이');
  const plot = el('canvas', undefined, 'stat-chart');
  plot.width = 800;
  plot.height = 184;
  plot.setAttribute('aria-hidden', 'true');
  const summary = el('p', '관측 ' + shortTime(stats.first) + ' ~ ' + shortTime(stats.last) + ' UTC', 'stat-note');
  const values = stats.points.slice();
  if (stats.first !== values[0][0]) values.unshift([stats.first, stats.startTotal]);
  const ctx = plot.getContext('2d');
  if (!ctx) return;
  const maximum = Math.max(1, ...values.map(([, total]) => total));
  const left = Date.parse(from);
  const right = Date.parse(to) + dayMs;
  ctx.font = '22px system-ui';
  ctx.fillStyle = '#a1a9b5';
  ctx.strokeStyle = '#363c46';
  ctx.lineWidth = 2;
  const margin = Math.max(42, ctx.measureText(number.format(maximum)).width + 14);
  for (const [y, label] of [[20, number.format(maximum)], [160, '0']]) {
    ctx.fillText(label, 4, y + 8);
    ctx.beginPath();
    ctx.moveTo(margin, y);
    ctx.lineTo(786, y);
    ctx.stroke();
  }
  const coords = values.map(([time, total]) => [
    margin + (786 - margin) * Math.max(0, Date.parse(time) - left) / (right - left),
    160 - 140 * total / maximum
  ]);
  ctx.strokeStyle = '#a9c8f6';
  ctx.fillStyle = '#a9c8f6';
  ctx.lineWidth = 3;
  ctx.setLineDash([7, 6]);
  ctx.beginPath();
  coords.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.stroke();
  coords.forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  });
  container.append(heading, plot, summary);
}

export function mountStats(root, catalog, views = {}, saveViews, initialKey = '') {
  const today = isoDate(Date.now());
  const entries = catalog.entries;
  let history = downloadHistory(catalog);
  let analytics = catalog.analytics ?? {};
  const period = el('div', undefined, 'stat-ranges');
  const dates = el('div', undefined, 'stat-dates');
  const select = el('select');
  select.setAttribute('aria-label', '저장소 선택');
  select.append(new Option('전체 저장소 · ' + catalog.owner, ''));
  for (const entry of entries) select.append(new Option(entry.title + ' · ' + entry.repo, entry.key));
  select.value = initialKey;
  const [start, end] = ['시작일', '종료일'].map(label => {
    const input = el('input');
    input.type = 'date';
    input.max = today;
    input.setAttribute('aria-label', label);
    input.onchange = () => draw();
    dates.append(input);
    return input;
  });
  const results = el('div');
  const note = el('p', 'UTC 기준 · 웹 방문은 서비스 페이지가 표시된 횟수입니다. 저장소 조회는 GitHub 집계입니다. — 는 기록이 없는 구간입니다.', 'stat-note');
  const lastSync = el('p', '', 'stat-note');
  const help = el('p', '증가량은 기간 시작 전날의 마지막 기록부터 계산합니다. 전날 자료가 없으면 기간 내 첫 기록을 기준으로 삼습니다. 누적 수가 감소한 구간은 증가량을 표시하지 않습니다.', 'stat-note');
  const status = el('p', '', 'stat-note');
  status.setAttribute('role', 'status');
  root.replaceChildren(period, dates, select, note, lastSync, results, help);
  if (saveViews) {
    const picker = el('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.hidden = true;
    const choose = el('button', '조회수 파일 불러오기', 'secondary');
    choose.onclick = () => picker.click();
    const clear = el('button', '조회 기록 지우기', 'secondary');
    clear.hidden = !Object.keys(views).length;
    clear.onclick = () => {
      views = {};
      saveViews(null);
      status.textContent = '이 기기에서 조회 기록을 지웠습니다.';
      clear.hidden = true;
      draw();
    };
    picker.onchange = async () => {
      const file = picker.files[0];
      if (!file) return;
      try {
        if (file.size > 5000000) throw new Error('5MB 이하의 JSON 파일을 선택하세요.');
        const data = JSON.parse(await file.text());
        const incoming = parseTraffic(data, catalog);
        for (const [key, days] of Object.entries(incoming)) views[key] = {...views[key], ...days};
        saveViews(views);
        clear.hidden = false;
        status.textContent = '조회 기록을 불러왔습니다.';
        draw();
      } catch (error) {
        status.textContent = error instanceof SyntaxError ? 'JSON 파일을 읽을 수 없습니다.' : error.message;
      } finally { picker.value = ''; }
    };
    const controls = el('div', undefined, 'stat-files');
    controls.append(picker, choose, clear);
    root.insertBefore(controls, results);
    root.insertBefore(status, results);
    root.append(el('p', '소유자용 JSON 파일의 조회 기록은 이 기기에만 저장합니다.', 'stat-note'));
  }
  function draw() {
    const from = start.value;
    const to = end.value;
    for (const button of period.children) {
      button.setAttribute('aria-pressed', String(to === today && from === isoDate(Date.now() - (Number(button.value)-1)*dayMs)));
    }
    results.replaceChildren();
    const updates = [];
    if (analytics.webCheckedAt) updates.push('웹 방문 ' + shortTime(analytics.webCheckedAt));
    if (analytics.viewsCheckedAt) updates.push('저장소 조회 ' + shortTime(analytics.viewsCheckedAt));
    lastSync.textContent = updates.length ? '자동 갱신 · ' + updates.join(' · ') + ' UTC' : '';
    lastSync.hidden = !updates.length;
    if (!validDate(from) || !validDate(to) || from > to || to > today) {
      results.append(el('p', '시작일부터 오늘까지의 날짜를 순서대로 선택하세요.'));
      return;
    }
    const days = 1 + Math.round((Date.parse(to) - Date.parse(from)) / dayMs);
    if (days > 366) {
      results.append(el('p', '한 번에 최대 366일까지 조회할 수 있습니다.'));
      return;
    }
    const table = el('table');
    const head = table.createTHead().insertRow();
    for (const label of [select.value ? '날짜' : '저장소', '마지막 누적', '기간 증가', '웹 방문', '저장소 조회']) {
      const th = el('th', label);
      th.scope = 'col';
      head.append(th);
    }
    const body = table.createTBody();
    function row(entry, label, a, b, summary = false) {
      const series = history[entry.key]?.filter(([time]) => time <= catalog.checkedAt);
      const stats = periodStats(series, {...views[entry.key], ...analytics.views?.[entry.key]}, a, b);
      const tr = body.insertRow();
      const title = tr.insertCell();
      if (!select.value) {
        const detail = el('button', label, 'stat-detail');
        detail.setAttribute('aria-label', entry.repo + ' 일별 통계');
        detail.onclick = () => { select.value = entry.key; draw(); select.focus(); };
        title.append(detail);
      } else title.textContent = label;
      if (summary) tr.className = 'stat-summary';
      const cumulative = tr.insertCell();
      cumulative.textContent = display(stats.endTotal);
      if (stats.first && stats.last !== stats.first) {
        cumulative.append(el('small', '기준 ' + display(stats.startTotal)));
      }
      const growth = tr.insertCell();
      growth.textContent = stats.downloads > 0 ? '+' + display(stats.downloads) : display(stats.downloads);
      if (stats.reset) growth.append(el('small', '누적 감소'));
      else if (stats.first && stats.downloads === null) growth.append(el('small', '첫 기록'));
      if (!select.value && entry.mobile) {
        const current = currentDownloadTotal(entry);
        title.append(el('small', '현재 누적 ' + display(current)));
        if (stats.last && stats.last.slice(0, 10) !== b) cumulative.append(el('small', stats.last.slice(0,10) + ' 기준'));
      }
      const web = tr.insertCell();
      const visits = periodCount(analytics.visits?.[entry.key], a, b);
      web.textContent = display(visits.count);
      if (visits.days && a !== b) web.append(el('small', visits.days + '/' + days + '일 기록'));
      else if (visits.count === null && entry.web && (!select.value || summary)) web.append(el('small', '기록 없음'));
      const hits = tr.insertCell();
      hits.textContent = display(stats.views);
      if (stats.days && a !== b) hits.append(el('small', stats.days + '/' + days + '일'));
      return stats;
    }
    const entry = entries.find(item => item.key === select.value);
    if (entry) {
      const total = row(entry, '기간 합계', from, to, true);
      if (entry.mobile) {
        const current = currentDownloadTotal(entry);
        results.append(el('p', '현재 누적 다운로드 ' + display(current), 'stat-current'));
        drawDownloadTrend(results, total, from, to);
      }
      for (let i = 0; i < days; i++) {
        const day = isoDate(Date.parse(to) - i * dayMs);
        row(entry, day, day, day);
      }
    } else {
      for (const item of entries) row(item, item.title, from, to);
    }
    results.append(table);
  }
  select.onchange = draw;
  for (const n of [1, 7, 14, 30, 90]) {
    const button = el('button', n === 1 ? '오늘' : n + '일');
    button.value = String(n);
    button.onclick = () => {
      end.value = today;
      start.value = isoDate(Date.now() - (n-1)*dayMs);
      draw();
    };
    period.append(button);
  }
  period.children[2].click();
  return (updatedHistory, updatedAnalytics) => {
    history = updatedHistory;
    if (updatedAnalytics) analytics = updatedAnalytics;
    draw();
  };
}
