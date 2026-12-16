import services from './services.json' with {type: 'json'};

const reportDays = 366;
const dayMs = 86400000;
const utcDay = date => date.toISOString().slice(0, 10);

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    if (request.method === 'GET' && pathname === '/visits.json') {
      const now = new Date();
      const since = utcDay(new Date(+now - (reportDays - 1) * dayMs));
      const {results} = await env.DB.prepare(
        'SELECT day, service, visits FROM web_visits WHERE day >= ? ORDER BY day'
      ).bind(since).all();
      const visits = {};
      for (const row of results) {
        if (Object.hasOwn(services, row.service)) (visits[row.service] ??= {})[row.day] = row.visits;
      }
      return Response.json({format: 'apphub-visits-1', checkedAt: now.toISOString(), visits}, {
        headers: {'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*'}
      });
    }
    const service = pathname.match(/^\/visit\/([a-z\d-]+\/[a-z\d_.-]+)$/)?.[1];
    if (request.method !== 'POST' || !service || !Object.hasOwn(services, service)) {
      return new Response(null, {status: 404});
    }
    const home = new URL(services[service]);
    if (request.headers.get('Origin') !== home.origin) return new Response(null, {status: 403});
    await env.DB.prepare(
      'INSERT INTO web_visits (day, service, visits) VALUES (?, ?, 1) ON CONFLICT(day, service) DO UPDATE SET visits = visits + 1'
    ).bind(utcDay(new Date()), service).run();
    return new Response(null, {status: 204, headers: {'Access-Control-Allow-Origin': home.origin, Vary: 'Origin'}});
  }
};
