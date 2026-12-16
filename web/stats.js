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
  const reset = points.some(([, count], i) => i && count < points[i-1][1]);
  const downloads = points.length < 2 || reset ? null : points.at(-1)[1] - points[0][1];
  const daily = Object.entries(views).filter(([day, count]) => validDate(day) && day >= start && day <= end && validCount(count));
  return {downloads, reset, first: points[0]?.[0], last: points.at(-1)?.[0],
    views: daily.length ? daily.reduce((sum, [, count]) => sum + count, 0) : null, days: daily.length};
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

export function mountStats(root, catalog, views = {}, saveViews) {
  const today = isoDate(Date.now());
  const entries = catalog.entries;
  let history = downloadHistory(catalog);
  const period = el('div', undefined, 'stat-ranges');
  const dates = el('div', undefined, 'stat-dates');
  const select = el('select');
  select.setAttribute('aria-label', '저장소 선택');
  select.append(new Option('전체 저장소 · ' + catalog.owner, ''));
  for (const entry of entries) select.append(new Option(entry.title + ' · ' + entry.repo, entry.key));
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
  const note = el('p', 'UTC 기준 · 다운로드는 기간 안의 첫 기록과 마지막 기록 사이의 증가분입니다. 조회는 GitHub 저장소 페이지 기준입니다.', 'stat-note');
  const help = el('p', '— 는 기록 부족 또는 해당 없음입니다. 일별 증가는 그날 안에서 확인한 변화만 포함합니다.', 'stat-note');
  const status = el('p', '', 'stat-note');
  status.setAttribute('role', 'status');
  root.replaceChildren(period, dates, select, note, results, help);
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
    for (const label of [select.value ? '날짜' : '저장소', 'APK 증가', '조회']) head.append(el('th', label));
    const body = table.createTBody();
    function row(entry, label, a, b, summary = false) {
      const stats = periodStats(history[entry.key], views[entry.key], a, b);
      const tr = body.insertRow();
      const title = tr.insertCell();
      if (!select.value) {
        const detail = el('button', label, 'stat-detail');
        detail.setAttribute('aria-label', entry.repo + ' 일별 통계');
        detail.onclick = () => { select.value = entry.key; draw(); select.focus(); };
        title.append(detail);
      } else title.textContent = label;
      if (summary) tr.className = 'stat-summary';
      const apk = tr.insertCell();
      apk.textContent = display(stats.downloads);
      if (stats.reset) apk.append(el('small', '누적 감소'));
      else if (stats.first && stats.downloads === null) apk.append(el('small', '첫 기록'));
      else if (stats.first && a !== b) {
        const first = stats.first.slice(5,10);
        const last = stats.last.slice(5,10);
        apk.append(el('small', first === last ? first + ' 하루' : first + ' ~ ' + last));
      }
      const hits = tr.insertCell();
      hits.textContent = display(stats.views);
      if (stats.days && a !== b) hits.append(el('small', stats.days + '/' + days + '일'));
      return stats;
    }
    const entry = entries.find(item => item.key === select.value);
    if (entry) {
      const total = row(entry, '기간 합계', from, to, true);
      for (let i = 0; i < days; i++) {
        const day = isoDate(Date.parse(to) - i * dayMs);
        row(entry, day, day, day);
      }
      if (total.first) {
        const message = total.first === total.last ? '다운로드 기준 기록 · ' + shortTime(total.first)
          : '다운로드 관측 · ' + shortTime(total.first) + ' ~ ' + shortTime(total.last);
        results.append(el('p', message + ' UTC', 'stat-note'));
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
  return updated => { history = updated; draw(); };
}
