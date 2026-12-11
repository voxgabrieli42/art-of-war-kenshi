// The public live-map API: no controls and no secrets. All of it is read-only except /v1/play, where a player picks a character, and /v1/order, where they command their nation (players.js). The in-game Battle Map (client/battlemap) reads it.
// It runs on its own port because the dashboard port has controls and must stay on this machine.
// Times are strategic days. Positions are map units (0..size); `game` in /v1/map gives the matching Kenshi world bounds.
import http from 'node:http';
import crypto from 'node:crypto';
import { sitesOf, popOf, rankOf, allied } from './sim.js';
import { hopCost, armiesOf, seasonOf } from './armies.js';
import { rulerOf, titleOf } from './hierarchy.js';
import { sizeOf } from './units.js';
import { BridgeError, HIDDEN } from './bridge.js';
import { TableError } from './wartable.js'; // the same fog of war as the bridge

const ROWS = ['North', 'Central', 'South'], COLS = ['West', '', 'East'];
export const REGIONS = ROWS.flatMap((r) => COLS.map((c) => {
  const name = r === 'Central' ? (c ? `${c}ern Marches` : 'Heartland') : c ? `${r}-${c}` : `${r}lands`;
  return { slug: name.toLowerCase().replace(/ /g, '-'), name };
}));
export const regionOf = (w, s) => Math.min(2, Math.floor((s.y / w.size) * 3)) * 3 + Math.min(2, Math.floor((s.x / w.size) * 3));

export function colourOf(id) { // golden-angle hues keep neighbours in the list far apart
  const h = (id * 137.508) % 360, s = 0.55 + 0.12 * (id % 3), l = 0.5 + 0.07 * ((id >> 1) % 3), a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}

// Each part is measured against the strongest nation of the moment, so the score says how a nation compares today.
export const POWER_WEIGHTS = { military: 300, territory: 250, economy: 200, diplomacy: 150, trade: 100 };
const PARTS = {
  military: (f) => f.troops * (0.5 + f.cohesion / 200), territory: (f) => f.places + f.towns + 2 * f.cities,
  economy: (f) => Math.max(0, f.cats), diplomacy: (f) => f.influence, trade: (f) => f.routes,
};

export function factionStatus(w) {
  const rows = [...w.factions.values()].map((f) => {
    const sites = sitesOf(w, f), armies = armiesOf(w, f.id), ruler = rulerOf(f), regions = {};
    for (const s of sites) { const r = REGIONS[regionOf(w, s)].slug; regions[r] = (regions[r] || 0) + 1; }
    const routes = [...w.routes.values()].filter((r) => r.a === f.id || r.b === f.id);
    const allies = [...w.factions.keys()].filter((g) => g !== f.id && allied(w, f.id, g));
    const wars = [...w.wars.values()].filter((x) => x.a === f.id || x.b === f.id).map((x) => (x.a === f.id ? x.b : x.a));
    const vassals = [...w.vassals.entries()].filter(([, v]) => v.lord === f.id).map(([id]) => id), lord = w.vassals.get(f.id)?.lord ?? null;
    const garrison = sites.reduce((a, s) => a + s.garrison, 0), field = armies.reduce((a, x) => a + x.troops, 0);
    return {
      id: f.id, name: f.name, colour: colourOf(f.id), kind: f.kind, rank: rankOf(sites.length),
      ruler: { title: titleOf(f, sites.length), name: ruler ? ruler.name : null },
      places: sites.length, cities: sites.filter((s) => s.tier === 4).length, towns: sites.filter((s) => s.tier === 3).length,
      occupation: Number((100 * sites.length / w.sites.length).toFixed(1)), regions,
      armies: armies.length, troops: Math.round(garrison + field), fieldTroops: Math.round(field), population: Math.round(popOf(w, f)),
      cats: Math.round(f.treasury), routes: routes.length, tradeVolume: Math.round(routes.reduce((a, r) => a + r.volume, 0)),
      allies, wars, vassals, lord,
      influence: Math.max(0, 3 * allies.length + 4 * vassals.length + routes.length - (lord != null ? 3 : 0)),
      cohesion: Math.round(f.cohesion), capital: f.capital ?? null, open: !!f.ai, // open: takes in players who ask
    };
  });
  const best = Object.fromEntries(Object.entries(PARTS).map(([k, v]) => [k, Math.max(0, ...rows.map(v))]));
  for (const f of rows) {
    f.power = Object.fromEntries(Object.entries(PARTS).map(([k, v]) => [k, best[k] > 0 ? Math.round(POWER_WEIGHTS[k] * v(f) / best[k]) : 0]));
    f.score = Object.values(f.power).reduce((a, b) => a + b, 0);
  }
  return rows.sort((a, b) => b.score - a.score || a.id - b.id);
}

export function assets(w) { // what moves on the map: armies in the field and caravans
  const out = [], at = (v) => Number(v.toFixed(1));
  for (const a of w.armies.values()) {
    const s = w.sites[a.site], n = a.path.length ? w.sites[a.path[0]] : null, f = w.factions.get(a.faction);
    const k = n ? Math.min(1, a.progress / Math.max(1, hopCost(w, a.site, a.path[0]))) : 0, g = a.general != null ? f?.members.find((m) => m.id === a.general) : null;
    out.push({ kind: 'army', id: `army-${a.id}`, faction: a.faction, x: at(s.x + (n ? (n.x - s.x) * k : 0)), y: at(s.y + (n ? (n.y - s.y) * k : 0)), site: a.site, target: a.target, mission: a.mission, unit: sizeOf(a.troops).type, troops: Math.round(a.troops), morale: Math.round(a.morale), general: g ? g.name : null });
  }
  for (const r of w.routes.values()) { // a caravan walks the route and back, one place a day
    const n = r.path.length - 1, t = n > 0 ? w.tick % (2 * n) : 0, s = w.sites[r.path[t <= n ? t : 2 * n - t]];
    out.push({ kind: 'caravan', id: `caravan-${r.a}-${r.b}`, faction: r.a, partner: r.b, x: at(s.x), y: at(s.y), site: s.id, guard: !!r.guard, path: r.path });
  }
  return out;
}

export function publicEvent(w, e) {
  const s = e.site != null ? w.sites[e.site] : null;
  return { id: e.seq, day: e.tick, type: e.type, category: e.category, title: e.text, region: s ? REGIONS[regionOf(w, s)].slug : null, site: s ? s.id : null, x: s ? Number(s.x.toFixed(1)) : null, y: s ? Number(s.y.toFixed(1)) : null, factions: [...new Set([e.a, e.b, e.faction].filter((v) => v != null))] };
}
export const visibleEvents = (w) => w.events.filter((e) => !HIDDEN.has(e.category));

export function regions(w) {
  const seen = visibleEvents(w);
  return REGIONS.map((r, i) => {
    const here = w.sites.filter((s) => regionOf(w, s) === i), ids = new Set(here.map((s) => s.id)), held = new Map();
    for (const s of here) if (s.owner != null) held.set(s.owner, (held.get(s.owner) || 0) + 1);
    const ev = seen.filter((e) => ids.has(e.site));
    const sides = [...held].map(([faction, places]) => ({ faction, name: w.factions.get(faction)?.name ?? null, places })).sort((a, b) => b.places - a.places);
    return { ...r, places: here.length, sides, events: ev.length, lastEvent: ev.length ? ev[ev.length - 1].tick : null };
  });
}

// One document with all the game client draws.
export function mapDocument(w, { map = null, speed = null, events = 300 } = {}) {
  return {
    v: 1, day: w.tick, season: seasonOf(w.tick), size: w.size, seq: w.seq, daysPerSecond: speed,
    game: map ? { minX: map.minX, maxX: map.maxX, minZ: map.minZ, maxZ: map.maxZ } : null, regions: REGIONS,
    sites: w.sites.map((s) => ({ id: s.id, name: s.name, x: Number(s.x.toFixed(1)), y: Number(s.y.toFixed(1)), owner: s.owner, tier: s.tier, terrain: s.terrain, garrison: Math.round(s.garrison), region: regionOf(w, s) })),
    factions: factionStatus(w), assets: assets(w),
    wars: [...w.wars.values()].map((x) => ({ a: x.a, b: x.b, since: x.start, civil: !!x.civil })), alliances: [...w.alliances].map((k) => k.split('-').map(Number)),
    events: visibleEvents(w).slice(-events).map((e) => publicEvent(w, e)).reverse(),
    players: [...(w.accounts?.values() ?? [])].map((a) => ({ name: a.name, online: !!a.online, faction: a.faction ?? null })), // never where they are
  };
}

class BadRequest extends Error {}
const int = (q, k, dflt, lo, hi) => {
  if (!q.has(k)) return dflt;
  const v = q.get(k); if (!/^-?\d{1,12}$/.test(v)) throw new BadRequest(`${k} must be a whole number`);
  return Math.max(lo, Math.min(hi, Number(v)));
};
const regionArg = (q) => {
  const r = q.get('region'); if (!r || r === 'all') return null;
  if (!REGIONS.some((x) => x.slug === r)) throw new BadRequest('unknown region; see /v1/regions');
  return r;
};

export function query(w, pathname, q, opts = {}) {
  if (pathname === '/v1/map') return mapDocument(w, opts);
  if (pathname === '/v1/regions') return { day: w.tick, regions: regions(w) };
  if (pathname === '/v1/factions') return { day: w.tick, weights: POWER_WEIGHTS, factions: factionStatus(w) };
  if (pathname === '/v1/events') {
    const region = regionArg(q), since = int(q, 'since', -Infinity, 0, 1e12), until = int(q, 'until', Infinity, 0, 1e12), limit = int(q, 'limit', 100, 1, 500), offset = int(q, 'offset', 0, 0, 1e6);
    const all = visibleEvents(w).filter((e) => e.tick >= since && e.tick <= until).map((e) => publicEvent(w, e)).filter((e) => !region || e.region === region).reverse();
    return { day: w.tick, total: all.length, events: all.slice(offset, offset + limit) };
  }
  if (pathname === '/v1/assets') {
    const kinds = q.has('kind') ? q.get('kind').split(',') : null, limit = int(q, 'limit', 5000, 1, 5000);
    if (kinds?.some((k) => !['army', 'caravan'].includes(k))) throw new BadRequest('kind: army, caravan');
    let box = null;
    if (q.has('bbox')) { box = q.get('bbox').split(',').map(Number); if (box.length !== 4 || !box.every(Number.isFinite)) throw new BadRequest('bbox: x_min,y_min,x_max,y_max'); }
    return { day: w.tick, assets: assets(w).filter((a) => (!kinds || kinds.includes(a.kind)) && (!box || (a.x >= box[0] && a.y >= box[1] && a.x <= box[2] && a.y <= box[3]))).slice(0, limit) };
  }
  return null;
}

const PER_MINUTE = 600, MAX_STREAMS = 32;

// What a refused request means in HTTP terms; anything else is a 409: the world does not allow it right now.
const STATUS = { bad_key: 401, name_owned: 403, bad_name: 400, bad_request: 400, bad_choice: 400, no_character: 404, no_such_faction: 404, unknown: 404, no_cats: 409 };

export function startMapServer({ getWorld, getOptions = () => ({}), players = null, caravan = null, host = '127.0.0.1', port = 4043, now = Date.now } = {}) {
  const hits = new Map(), streams = new Set();
  let cache = { world: null, body: '' };
  const send = (res, code, body, extra) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  const document = () => { // every player polls this: build it once per change
    const w = getWorld();
    if (cache.world !== w || cache.tick !== w.tick || cache.seq !== w.seq || now() - cache.at > 5000) cache = { world: w, tick: w.tick, seq: w.seq, at: now(), body: JSON.stringify(mapDocument(w, getOptions())) };
    cache.tag ??= `"${crypto.createHash('sha1').update(cache.body).digest('base64url')}"`;
    return cache.body;
  };
  const server = http.createServer((req, res) => {
    const who = req.socket.remoteAddress, t = now(); let h = hits.get(who);
    if (!h || t - h.start >= 60000) hits.set(who, h = { start: t, n: 0 });
    h.n++;
    const limit = { 'x-ratelimit-limit': PER_MINUTE, 'x-ratelimit-remaining': Math.max(0, PER_MINUTE - h.n), 'x-ratelimit-reset': Math.ceil((h.start + 60000) / 1000) };
    if (h.n > PER_MINUTE) return send(res, 429, { error: 'too many requests' }, { ...limit, 'retry-after': Math.ceil((h.start + 60000 - t) / 1000) });
    const refuse = (e) => {
      if (e instanceof TableError) return send(res, e.status, { error: e.message, code: e.code }, limit);
      if (e instanceof BridgeError) return send(res, STATUS[e.code] ?? 409, { error: e.message, code: e.code }, limit);
      if (e instanceof BadRequest || e.code === 'ERR_INVALID_URL') return send(res, 400, { error: e.message }, limit);
      console.error('map api:', e); return send(res, 500, { error: 'internal error' }, limit);
    };
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? '')?.[1];
    const trades = caravan && req.url === '/v1/trade';
    if (players && req.method === 'POST' && (req.url === '/v1/play' || req.url === '/v1/order' || req.url === '/v1/table' || trades)) { // the only requests that change anything: a player picks a character and a nation, gives an order, or trades
      const parts = [], most = trades ? 1 << 20 : 4096; let size = 0; // the list of everything a character owns is long
      req.on('data', (d) => { size += d.length; if (size <= most) parts.push(d); });
      req.on('end', () => {
        try {
          if (size > most) throw new BadRequest('too long');
          let body; try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new BadRequest('bad JSON'); }
          if (trades) return send(res, 200, caravan.act(token, body), limit); // nothing of it is on the public map
          if (req.url === '/v1/table') return send(res, 200, players.editTable(token, body), limit); // private: the public map document does not change
          send(res, 200, req.url === '/v1/play' ? players.play(token, body) : players.order(token, body), limit); cache = { world: null, body: '' };
        } catch (e) { refuse(e); }
      });
      return;
    }
    if (req.method !== 'GET') return send(res, 405, { error: 'read-only' }, { ...limit, allow: 'GET' });
    try {
      const url = new URL(req.url, 'http://map');
      if (players && url.pathname === '/v1/me') return send(res, 200, players.me(url.searchParams.get('name'), token), limit);
      if (players && url.pathname === '/v1/table') return send(res, 200, players.table(url.searchParams.get('name'), token, url.searchParams.get('army')), limit);
      if (players && url.pathname === '/v1/realm') return send(res, 200, players.realm(url.searchParams.get('name'), token), limit);
      if (caravan && url.pathname === '/v1/trade') return send(res, 200, caravan.view(url.searchParams.get('name'), token), limit);
      if (caravan && url.pathname === '/v1/goods') return send(res, 200, caravan.goods(url.searchParams.get('name'), token), limit);
      if (players && url.pathname === '/v1/season') return send(res, 200, players.season(), limit);
      if (url.pathname === '/v1/stream') {
        if (streams.size >= MAX_STREAMS) return send(res, 503, { error: 'too many streams' }, limit);
        const region = regionArg(url.searchParams), w = getWorld(), c = { res, region, seq: w.seq, world: w };
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...limit });
        res.write(`event: hello\ndata: ${JSON.stringify({ day: w.tick, region: region ?? 'all' })}\n\n`);
        streams.add(c); res.on('close', () => streams.delete(c)); return;
      }
      if (url.pathname === '/v1/map') {
        const body = document(); // the tag lets a client that already has this version get an empty answer
        if (req.headers['if-none-match'] === cache.tag) { res.writeHead(304, { etag: cache.tag, ...limit }); return res.end(); }
        return send(res, 200, body, { etag: cache.tag, ...limit });
      }
      const out = query(getWorld(), url.pathname, url.searchParams, getOptions());
      return out ? send(res, 200, out, limit) : send(res, 404, { error: 'not found' }, limit);
    } catch (e) { refuse(e); }
  });
  const pump = setInterval(() => {
    const w = getWorld();
    for (const [k, h] of hits) if (now() - h.start >= 60000) hits.delete(k);
    for (const c of streams) {
      if (c.res.writableLength > 1 << 20) { c.res.destroy(); streams.delete(c); continue; } // a reader this slow is gone
      if (c.world !== w) { c.world = w; c.seq = 0; }
      if (c.seq === w.seq) continue;
      for (const e of visibleEvents(w)) if (e.seq > c.seq) { const p = publicEvent(w, e); if (!c.region || p.region === c.region) c.res.write(`event: event\ndata: ${JSON.stringify(p)}\n\n`); }
      c.seq = w.seq;
    }
  }, 500);
  const beat = setInterval(() => { for (const c of streams) c.res.write(`event: heartbeat\ndata: {"day":${getWorld().tick}}\n\n`); }, 20000);
  pump.unref(); beat.unref();
  server.on('close', () => { clearInterval(pump); clearInterval(beat); });
  server.closeStreams = () => { for (const c of streams) c.res.destroy(); streams.clear(); };
  return server.listen(port, host);
}
