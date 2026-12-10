// Turns battlemap.online rows into GeoJSON and feed lines. Field names are read defensively: the API documents
// what each endpoint returns but not every column, so a row without usable coordinates is dropped, never guessed.
const num = (...v) => { for (const x of v) { const n = typeof x === 'string' ? Number(x) : x; if (Number.isFinite(n)) return n; } return null; };
const str = (...v) => { for (const x of v) if (typeof x === 'string' && x.trim()) return x.trim(); return ''; };

export const rowsOf = (r, ...keys) => (Array.isArray(r) ? r : keys.map((k) => r?.[k]).find(Array.isArray) ?? []);

function lngLat(o) {
  const g = o.geometry?.type === 'Point' ? o.geometry.coordinates : o.coordinates ?? o.location;
  const lon = num(o.lon, o.lng, o.longitude, Array.isArray(g) ? g[0] : g?.lon), lat = num(o.lat, o.latitude, Array.isArray(g) ? g[1] : g?.lat);
  return lon == null || lat == null || Math.abs(lat) > 90 || Math.abs(lon) > 180 ? null : [lon, lat];
}
const seconds = (t) => { const n = num(t); if (n != null) return n > 1e12 ? Math.floor(n / 1000) : n; const d = Date.parse(t); return Number.isFinite(d) ? Math.floor(d / 1000) : null; };

export function eventFeature(e, region = '') {
  const p = e.properties ? { ...e.properties, geometry: e.geometry } : e;
  const c = lngLat(p); if (!c) return null;
  return {
    type: 'Feature', id: num(p.id) ?? undefined, geometry: { type: 'Point', coordinates: c },
    properties: {
      id: String(p.id ?? ''), region: str(p.region, region), title: str(p.title, p.name, p.description, p.text) || 'Untitled event',
      time: seconds(p.time ?? p.timestamp ?? p.date ?? p.created_at), source: str(p.source, p.url, p.link),
      picture: !!(p.picture || p.image_url || p.twitpic_url || p.twitpic), field: p.twitpic_url || p.twitpic ? 'twitpic' : 'picture',
    },
  };
}

export function assetFeature(a, kindHint = '') {
  const c = lngLat(a); if (!c) return null;
  const kind = str(a.kind, a.type, kindHint).toLowerCase();
  return {
    type: 'Feature', geometry: { type: 'Point', coordinates: c },
    properties: {
      key: `${kind}:${a.id ?? a.icao ?? a.hex ?? a.mmsi ?? a.norad ?? c.join(',')}`, kind: kind.startsWith('vessel') || kind === 'ship' ? 'vessel' : kind.startsWith('sat') ? 'satellite' : 'aircraft',
      name: str(a.callsign, a.name, a.flight, a.registration, String(a.id ?? '')), heading: num(a.heading, a.track, a.course, a.cog) ?? 0,
      speed: num(a.speed, a.gs, a.sog), alt: num(a.alt, a.altitude, a.alt_baro), seen: seconds(a.time ?? a.ts ?? a.seen ?? a.updated_at),
    },
  };
}

export const feedLine = (f) => ({
  category: 'world', tick: null, when: f.properties.time ? new Date(f.properties.time * 1000).toLocaleString() : 'now',
  text: `${f.properties.region ? f.properties.region + ': ' : ''}${f.properties.title}`,
});
