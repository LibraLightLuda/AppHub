import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export async function installBeacon(index, key, collector) {
  const origin = new URL(collector).origin;
  if (!collector.startsWith('https://') || collector.replace(/\/$/, '') !== origin) {
    throw new Error('HTTPS 수집기 주소의 호스트까지만 입력하세요.');
  }
  const sites = JSON.parse(await readFile(new URL('../analytics/services.json', import.meta.url), 'utf8'));
  if (!Object.hasOwn(sites, key)) throw new Error('수집 대상에 등록된 공개 서비스가 아닙니다.');
  const script = (await readFile(new URL('../analytics/visit.js', import.meta.url), 'utf8'))
    .replace('__COLLECTOR_ORIGIN__', origin)
    .replace('__SERVICE_KEY__', key)
    .replace('__SITE_URL__', sites[key]);
  let html = await readFile(index, 'utf8');
  const tag = '<script type="module" src="./apphub-visits.js"></script>';
  if (!html.includes(tag)) {
    if (!/<\/body>/i.test(html)) throw new Error('서비스의 HTML 엔트리에서 body 종료 태그를 찾을 수 없습니다.');
    html = html.replace(/<\/body>/i, '  ' + tag + '\n$&');
  }
  html = html.replace(/(<meta\b[^>]*http-equiv="Content-Security-Policy"[^>]*content=")([^"]*)"/gi,
    (_, prefix, policy) => {
      if (policy.includes(origin)) return prefix + policy + '"';
      const updated = /(?:^|;)\s*connect-src\s/.test(policy)
        ? policy.replace(/(connect-src\s+[^;]*)/, '$1 ' + origin)
        : policy + '; connect-src \'self\' ' + origin;
      return prefix + updated + '"';
    });
  await writeFile(new URL('apphub-visits.js', index), script);
  await writeFile(index, html);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [key, file, collector] = process.argv.slice(2);
  if (!key || !file || !collector) {
    throw new Error('node tools/install-beacon.mjs owner/repository path/to/index.html https://collector.example.com');
  }
  await installBeacon(pathToFileURL(resolve(file)), key, collector);
}
