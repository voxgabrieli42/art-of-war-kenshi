// DeepStateMap front line (Russian-occupied Ukraine), one MultiPolygon per day, from the public mirror
// github.com/cyterat/deepstate-map-data (GPL-3.0, updated daily ~03:00 UTC). Credit: © DeepStateMap, deepstatemap.live.
// Days are kept under DATA_DIR/frontline so a restart or a GitHub outage does not empty the map.
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'cyterat/deepstate-map-data';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILE = /^deepstatemap_data_(\d{4})(\d{2})(\d{2})\.geojson$/;
export const ATTRIBUTION = '© <a href="https://deepstatemap.live" target="_blank" rel="noopener">DeepStateMap</a> · data <a href="https://github.com/cyterat/deepstate-map-data" target="_blank" rel="noopener">cyterat/deepstate-map-data</a> (GPL-3.0)';

export class BadRequest extends Error {}

export function dayOfFile(name) { const m = FILE.exec(name); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; }

// Keeps only what the map draws: polygon geometry and the day. Anything else in the file is dropped.
export function cleanDay(doc, date) {
  const polys = [];
  for (const f of doc?.type === 'FeatureCollection' ? doc.features : [doc]) {
    const g = f?.type === 'Feature' ? f.geometry : f;
    if (g?.type === 'Polygon') polys.push(g.coordinates);
    else if (g?.type === 'MultiPolygon') polys.push(...g.coordinates);
  }
  const ok = (p) => Array.isArray(p) && p.every((ring) => Array.isArray(ring) && ring.length >= 4 && ring.every((c) => Array.isArray(c) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90));
  if (!polys.length || !polys.every(ok)) throw new Error('not a polygon GeoJSON');
  return { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { date, side: 'occupied', source: 'DeepStateMap' }, geometry: { type: 'MultiPolygon', coordinates: polys } }] };
}

export function createFrontline({ dir, fetchImpl = globalThis.fetch, now = Date.now, api = 'https://api.github.com', raw = 'https://raw.githubusercontent.com', listTtl = 6 * 3600_000 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const memo = new Map(); // date -> cleaned FeatureCollection
  let listed = { at: 0, files: new Map() }, status = { latest: null, checkedAt: null, error: null };
  const onDisk = () => fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => n.slice(0, 10)).sort();

  async function list() {
    if (now() - listed.at < listTtl && listed.files.size) return listed.files;
    try {
      const r = await fetchImpl(`${api}/repos/${REPO}/contents/data`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'aow-strategic-server' }, signal: AbortSignal.timeout(20_000) });
      if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
      const files = new Map();
      for (const e of await r.json()) { const d = dayOfFile(e?.name ?? ''); if (d && e.type === 'file') files.set(d, e.name); }
      if (!files.size) throw new Error('no daily files listed');
      listed = { at: now(), files }; status.error = null;
    } catch (e) { status.error = `list: ${e.message}`; if (!listed.files.size) for (const d of onDisk()) listed.files.set(d, null); }
    status.checkedAt = now();
    return listed.files;
  }

  async function dates() { const all = new Set([...(await list()).keys(), ...onDisk()]); const out = [...all].sort(); status.latest = out.at(-1) ?? null; return out; }

  async function day(date) {
    if (!DAY.test(date ?? '')) throw new BadRequest('date must be YYYY-MM-DD');
    if (memo.has(date)) return memo.get(date);
    const file = path.join(dir, `${date}.json`);
    if (fs.existsSync(file)) { const fc = JSON.parse(fs.readFileSync(file, 'utf8')); remember(date, fc); return fc; }
    const name = (await list()).get(date);
    if (!name) throw new BadRequest('no front line for that day; see /api/frontline/dates');
    const r = await fetchImpl(`${raw}/${REPO}/main/data/${name}`, { headers: { 'user-agent': 'aow-strategic-server' }, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
    const text = await r.text(); if (text.length > 20 * 1024 * 1024) throw new Error('file too large');
    const fc = cleanDay(JSON.parse(text), date);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(fc)); fs.renameSync(`${file}.tmp`, file);
    remember(date, fc); return fc;
  }
  function remember(date, fc) { memo.set(date, fc); if (memo.size > 40) memo.delete(memo.keys().next().value); }

  async function refresh() { try { const d = await dates(); if (d.length) await day(d.at(-1)); } catch (e) { status.error = e.message; } }

  // Returns true when the request was for /api/frontline*.
  function handle(req, res, url, { json }) {
    if (url.pathname !== '/api/frontline' && url.pathname !== '/api/frontline/dates') return false;
    if (req.method !== 'GET') { json(res, 405, { error: 'GET only' }); return true; }
    const fail = (e) => json(res, e instanceof BadRequest ? 400 : 502, { error: e instanceof BadRequest ? e.message : 'front line unavailable', detail: e instanceof BadRequest ? undefined : e.message });
    if (url.pathname === '/api/frontline/dates') { dates().then((d) => json(res, 200, { dates: d, latest: d.at(-1) ?? null, attribution: ATTRIBUTION, ...status }), fail); return true; }
    (async () => { const d = url.searchParams.get('date') || (await dates()).at(-1); return day(d); })().then((fc) => json(res, 200, fc), fail);
    return true;
  }

  return { dates, day, refresh, handle, status: () => ({ ...status }) };
}
