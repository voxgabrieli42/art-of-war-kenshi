// Proxy to the private battlemap.online API (https://battlemap.online/v1): conflict events, aircraft, vessels.
// The key stays on this server; the dashboard only ever sees /api/battlemap/* and a single-use stream token.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const KINDS = new Set(['aircraft', 'vessel', 'satellite']);
const SLUG = /^(all|[a-z0-9-]{1,40})(,[a-z0-9-]{1,40}){0,9}$/;
const TTL = { '/v1/regions': 300_000, '/v1/events': 30_000, '/v1/assets': 15_000 };

export class BadRequest extends Error {}

// Reads only BATTLEMAP_API_KEY from the environment or from the host's secrets file; nothing else in that file is kept.
export function loadKey(env = process.env, file = env.BATTLEMAP_ENV_FILE || path.join(os.homedir(), '.env.services')) {
  if (env.BATTLEMAP_API_KEY) return env.BATTLEMAP_API_KEY.trim();
  try {
    const line = fs.readFileSync(file, 'utf8').split('\n').find((l) => /^\s*(export\s+)?BATTLEMAP_API_KEY\s*=/.test(l));
    return line ? line.split('=').slice(1).join('=').trim().replace(/^(['"])(.*)\1$/, '$2') || null : null;
  } catch { return null; }
}

const int = (q, k, lo, hi) => {
  const v = q.get(k); if (v == null || v === '') return undefined;
  const n = Number(v); if (!Number.isInteger(n) || n < lo || n > hi) throw new BadRequest(`${k} must be an integer in ${lo}..${hi}`);
  return n;
};
export function cleanBbox(v) {
  if (v == null || v === '') return undefined;
  const p = String(v).split(',').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isFinite(x))) throw new BadRequest('bbox must be lat_min,lon_min,lat_max,lon_max');
  const [a, b, c, d] = p;
  if (a < -90 || c > 90 || a > c || b < -180 || d > 180 || b > d) throw new BadRequest('bbox out of range');
  return p.map((x) => +x.toFixed(4)).join(',');
}
const region = (q, fallback) => { const r = q.get('region') ?? fallback; if (r != null && !SLUG.test(r)) throw new BadRequest('bad region slug'); return r; };

// Turns a dashboard query into the exact upstream query, allowing only documented parameters.
export function upstreamQuery(route, q) {
  if (route === 'regions') return ['/v1/regions', {}];
  if (route === 'events') {
    return ['/v1/events', { region: region(q, 'all'), since: int(q, 'since', 0, 4e9), until: int(q, 'until', 0, 4e9), limit: int(q, 'limit', 1, 500) ?? 200, offset: int(q, 'offset', 0, 1e7) }];
  }
  if (route === 'assets') {
    const kind = (q.get('kind') || 'aircraft,vessel').split(',').filter(Boolean);
    if (!kind.length || kind.some((k) => !KINDS.has(k))) throw new BadRequest('kind must be a CSV of aircraft, vessel, satellite');
    return ['/v1/assets', { kind: kind.join(','), bbox: cleanBbox(q.get('bbox')), since_min: int(q, 'since_min', 1, 1440) ?? 60, limit: int(q, 'limit', 1, 20000) ?? 5000 }];
  }
  return null;
}

export function createBattlemapProxy({ key = loadKey(), base = process.env.BATTLEMAP_BASE || 'https://battlemap.online', fetchImpl = globalThis.fetch, now = Date.now } = {}) {
  const cache = new Map();
  const rate = { limit: null, remaining: null, reset: null, blockedUntil: 0, lastError: null };
  const baseUrl = new URL(base);

  async function call(pathname, params, init = {}) {
    if (now() < rate.blockedUntil) return { status: 429, body: { error: 'rate limited by battlemap.online', retryAfter: Math.ceil((rate.blockedUntil - now()) / 1000) } };
    const u = new URL(pathname, baseUrl);
    for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, String(v));
    let r;
    try { r = await fetchImpl(u, { ...init, headers: { 'X-API-Key': key, accept: 'application/json', ...(init.headers || {}) }, signal: AbortSignal.timeout(15_000) }); }
    catch (e) { rate.lastError = `unreachable: ${e.message}`; return { status: 502, body: { error: 'battlemap.online unreachable' } }; }
    for (const [h, k] of [['x-ratelimit-limit', 'limit'], ['x-ratelimit-remaining', 'remaining'], ['x-ratelimit-reset', 'reset']]) { const v = r.headers.get(h); if (v != null) rate[k] = Number(v); }
    if (r.status === 429) rate.blockedUntil = now() + 1000 * (Number(r.headers.get('retry-after')) || 60);
    if (!r.ok) {
      const error = { 401: 'battlemap.online rejected the API key', 402: 'this API key has no access to that feature', 429: 'rate limited by battlemap.online' }[r.status] || `battlemap.online answered ${r.status}`;
      rate.lastError = error;
      return { status: r.status === 401 || r.status === 402 || r.status === 429 ? r.status : 502, body: { error } };
    }
    rate.lastError = null;
    return { status: 200, response: r };
  }

  async function getJson(pathname, params) {
    const k = pathname + '?' + new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();
    const hit = cache.get(k);
    if (hit && now() - hit.at < (TTL[pathname] ?? 15_000)) return { status: 200, body: hit.body };
    const out = await call(pathname, params);
    if (!out.response) return out;
    const body = await out.response.json();
    cache.set(k, { at: now(), body }); if (cache.size > 200) cache.delete(cache.keys().next().value);
    return { status: 200, body };
  }

  async function streamToken(regions) {
    const out = await call('/v1/stream/token', {}, { method: 'POST' });
    if (!out.response) return out;
    const { url } = await out.response.json();
    const u = new URL(url);
    if (u.protocol !== 'wss:' || u.host !== baseUrl.host) return { status: 502, body: { error: 'unexpected stream URL from battlemap.online' } };
    if (regions) u.searchParams.set('regions', regions);
    return { status: 200, body: { url: u.toString() } };
  }

  async function image(id, q) {
    const field = q.get('field') || 'picture';
    if (!/^\d{1,12}$/.test(id) || !['picture', 'twitpic'].includes(field)) throw new BadRequest('bad image request');
    const out = await call(`/v1/events/${id}/image`, { field, region: region(q) });
    if (!out.response) return out;
    const type = out.response.headers.get('content-type') || '';
    if (!/^image\/(jpeg|png|gif|webp)$/.test(type.split(';')[0])) return { status: 502, body: { error: 'not an image' } };
    return { status: 200, type, bytes: Buffer.from(await out.response.arrayBuffer()) };
  }

  const status = () => ({ enabled: !!key, rate: { limit: rate.limit, remaining: rate.remaining, reset: rate.reset }, lastError: rate.lastError });

  // Returns true when the request was for /api/battlemap/*.
  function handle(req, res, url, { json, sameOrigin }) {
    const m = url.pathname.match(/^\/api\/battlemap\/(status|regions|events|assets|stream-token|image\/(\d+))$/);
    if (!m) return false;
    const route = m[1].startsWith('image/') ? 'image' : m[1];
    if (route === 'status') { json(res, 200, status()); return true; }
    if (!key) { json(res, 503, { error: 'no battlemap.online key: set BATTLEMAP_API_KEY in ~/.env.services and restart' }); return true; }
    const done = (p) => p.then((out) => {
      if (out.bytes) { res.writeHead(200, { 'content-type': out.type, 'cache-control': 'private, no-store' }); res.end(out.bytes); }
      else json(res, out.status, out.body);
    }, (e) => json(res, e instanceof BadRequest ? 400 : 500, { error: e instanceof BadRequest ? e.message : 'proxy failure' }));
    try {
      if (route === 'stream-token') {
        if (req.method !== 'POST' || !sameOrigin(req)) { json(res, 403, { error: 'forbidden' }); return true; }
        const regions = url.searchParams.get('regions'); if (regions != null && !SLUG.test(regions)) throw new BadRequest('bad regions');
        done(streamToken(regions)); return true;
      }
      if (req.method !== 'GET') { json(res, 405, { error: 'GET only' }); return true; }
      if (route === 'image') { done(image(m[2], url.searchParams)); return true; }
      const [p, params] = upstreamQuery(route, url.searchParams);
      done(getJson(p, params));
    } catch (e) { json(res, e instanceof BadRequest ? 400 : 500, { error: e instanceof BadRequest ? e.message : 'proxy failure' }); }
    return true;
  }

  return { enabled: !!key, status, handle };
}
