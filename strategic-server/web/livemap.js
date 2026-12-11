import { Map as MLMap, Popup, NavigationControl, ScaleControl, FullscreenControl, getVersion, setWorkerUrl } from 'maplibre-gl';
import { rowsOf, eventFeature, assetFeature, feedLine } from './normalize.js';
import { initFrontline } from './frontline.js';

setWorkerUrl(new URL(`./maplibre-gl-worker.mjs?v=${getVersion()}`, import.meta.url).toString());

const box = document.getElementById('livemap');
const say = (t) => { const s = document.getElementById('livemap-status'); if (s) s.textContent = t; };
const EMPTY = () => ({ type: 'FeatureCollection', features: [] });
const MAX_EVENTS = 3000;
const state = { region: 'all', events: new Map(), assets: new Map(), show: { events: true, aircraft: true, vessel: true }, ws: null, retry: 0, live: false };

const map = new MLMap({
  container: box,
  style: box.dataset.style || 'https://demotiles.maplibre.org/style.json',
  center: [32, 48.5], zoom: 4, attributionControl: { compact: true },
});
map.addControl(new NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new FullscreenControl(), 'top-right');
map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');

const get = (p) => fetch(p).then(async (r) => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(b.error || r.statusText); return b; });
const bboxNow = () => { const b = map.getBounds(); const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v)); return [c(b.getSouth(), -90, 90), c(b.getWest(), -180, 180), c(b.getNorth(), -90, 90), c(b.getEast(), -180, 180)].map((x) => +x.toFixed(3)); };
const kinds = () => ['aircraft', 'vessel'].filter((k) => state.show[k]);

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

// Layer toggles and region picker as one MapLibre control.
class LayersControl {
  onAdd() {
    const c = el('div', 'maplibregl-ctrl bm-ctrl'); this.box = c;
    this.select = el('select', 'bm-pill'); this.select.title = 'Region'; this.select.append(new Option('All regions', 'all'));
    this.select.addEventListener('change', () => { state.region = this.select.value; state.events.clear(); loadEvents(); resubscribe(); });
    c.append(this.select);
    for (const [k, label] of [['events', 'Events'], ['aircraft', 'Aircraft'], ['vessel', 'Vessels']]) {
      const b = el('button', 'bm-pill on', label); b.type = 'button'; b.setAttribute('aria-pressed', 'true');
      b.addEventListener('click', () => { state.show[k] = !state.show[k]; b.classList.toggle('on', state.show[k]); b.setAttribute('aria-pressed', String(state.show[k])); applyVisibility(); if (k !== 'events') { resubscribe(); loadAssets(); } });
      c.append(b);
    }
    return c;
  }
  setRegions(list) { for (const r of list) if (r.slug) this.select.append(new Option(`${r.name || r.slug}${r.events != null ? ` (${r.events})` : ''}`, r.slug)); }
  onRemove() {}
}
const layers = new LayersControl();
map.addControl(layers, 'top-left');

function setData(id, features) { map.getSource(id)?.setData({ type: 'FeatureCollection', features }); }
const pushEvents = () => setData('bm-events', [...state.events.values()]);
const pushAssets = () => { const all = [...state.assets.values()]; for (const k of ['aircraft', 'vessel']) setData(`bm-${k}`, all.filter((f) => f.properties.kind === k)); };

function addEvent(f, live) {
  if (!f) return;
  const k = f.properties.id || f.geometry.coordinates.join(',') + f.properties.title;
  if (state.events.has(k)) return;
  state.events.set(k, f);
  if (state.events.size > MAX_EVENTS) state.events.delete(state.events.keys().next().value);
  if (live) window.dispatchEvent(new CustomEvent('battlemap:event', { detail: feedLine(f) }));
}

async function loadEvents() {
  try {
    const since = Math.floor(Date.now() / 1000) - 7 * 86400;
    const r = await get(`/api/battlemap/events?region=${encodeURIComponent(state.region)}&since=${since}&limit=500`);
    const rows = rowsOf(r, 'events', 'data', 'items', 'features');
    for (const e of rows) addEvent(eventFeature(e, state.region === 'all' ? '' : state.region), false);
    pushEvents(); say(`${state.events.size} events · last 7 days${state.live ? ' · live' : ''}`);
  } catch (e) { say(`events: ${e.message}`); }
}

async function loadAssets() {
  if (!kinds().length) { state.assets.clear(); return pushAssets(); }
  try {
    const r = await get(`/api/battlemap/assets?kind=${kinds().join(',')}&bbox=${bboxNow().join(',')}&since_min=60&limit=5000`);
    state.assets.clear();
    for (const a of rowsOf(r, 'assets', 'data', 'items', 'aircraft', 'vessels')) { const f = assetFeature(a); if (f) state.assets.set(f.properties.key, f); }
    pushAssets();
  } catch (e) { say(`assets: ${e.message}`); }
}

function onStream(msg) {
  if (msg.type === 'event') { addEvent(eventFeature(msg.event || {}, msg.region || ''), true); pushEvents(); }
  else if (msg.type === 'assets') { for (const a of rowsOf(msg, 'assets', 'positions', 'items', 'data')) { const f = assetFeature(a, msg.kind); if (f) state.assets.set(f.properties.key, f); } pushAssets(); }
}

function resubscribe() {
  if (state.ws?.readyState !== WebSocket.OPEN) return;
  state.ws.send(JSON.stringify({ type: 'subscribe', regions: state.region === 'all' ? [] : [state.region], assets: kinds(), bbox: bboxNow() }));
}

async function connect() {
  try {
    const regions = state.region === 'all' ? '' : `?regions=${encodeURIComponent(state.region)}`;
    const { url } = await fetch(`/api/battlemap/stream-token${regions}`, { method: 'POST' }).then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); return b; });
    const ws = new WebSocket(url); state.ws = ws;
    ws.onopen = () => { state.retry = 0; state.live = true; resubscribe(); say(`${state.events.size} events · live`); };
    ws.onmessage = (m) => { try { onStream(JSON.parse(m.data)); } catch { /* ignore malformed frames */ } };
    ws.onclose = (e) => {
      state.live = false; state.ws = null;
      if ([4401, 4402].includes(e.code)) return say(e.code === 4401 ? 'stream: key rejected' : 'stream: this key has no stream access');
      const wait = Math.min(60, 2 ** state.retry++) * 1000; say(`stream closed (${e.code}), retrying in ${wait / 1000}s`); setTimeout(connect, wait);
    };
  } catch (e) { const wait = Math.min(60, 2 ** state.retry++) * 1000; say(`stream: ${e.message}`); setTimeout(connect, wait); }
}

function applyVisibility() {
  const v = (on) => (on ? 'visible' : 'none');
  for (const id of ['bm-clusters', 'bm-cluster-count', 'bm-event-points']) map.setLayoutProperty(id, 'visibility', v(state.show.events));
  map.setLayoutProperty('bm-aircraft-dots', 'visibility', v(state.show.aircraft));
  map.setLayoutProperty('bm-vessel-dots', 'visibility', v(state.show.vessel));
}

function popupFor(f) {
  const p = f.properties, d = el('div', 'bm-pop');
  d.append(el('strong', null, p.title || p.name || p.kind));
  const sub = [p.region, p.time ? new Date(p.time * 1000).toLocaleString() : '', p.kind && p.kind !== 'event' ? p.kind : '', p.speed != null ? `${Math.round(p.speed)} kn` : '', p.alt != null ? `${Math.round(p.alt)} ft` : ''].filter(Boolean).join(' · ');
  if (sub) d.append(el('div', 'bm-sub', sub));
  if (p.picture && p.id) { const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.src = `/api/battlemap/image/${encodeURIComponent(p.id)}?field=${p.field}${p.region ? `&region=${encodeURIComponent(p.region)}` : ''}`; d.append(img); }
  return d;
}

map.on('load', async () => {
  map.addSource('bm-events', { type: 'geojson', data: EMPTY(), cluster: true, clusterRadius: 40, clusterMaxZoom: 11 });
  map.addSource('bm-aircraft', { type: 'geojson', data: EMPTY() });
  map.addSource('bm-vessel', { type: 'geojson', data: EMPTY() });
  map.addLayer({ id: 'bm-clusters', type: 'circle', source: 'bm-events', filter: ['has', 'point_count'], paint: { 'circle-color': '#ff5a52', 'circle-opacity': 0.75, 'circle-radius': ['step', ['get', 'point_count'], 14, 20, 20, 100, 28], 'circle-stroke-width': 2, 'circle-stroke-color': '#14161a' } });
  map.addLayer({ id: 'bm-cluster-count', type: 'symbol', source: 'bm-events', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Open Sans Semibold'], 'text-size': 12 }, paint: { 'text-color': '#fff' } });
  map.addLayer({ id: 'bm-event-points', type: 'circle', source: 'bm-events', filter: ['!', ['has', 'point_count']], paint: { 'circle-color': '#ff5a52', 'circle-radius': 6, 'circle-stroke-width': 1.5, 'circle-stroke-color': '#fff' } });
  map.addLayer({ id: 'bm-aircraft-dots', type: 'circle', source: 'bm-aircraft', paint: { 'circle-color': '#4dc3ff', 'circle-radius': 3.5, 'circle-stroke-width': 1, 'circle-stroke-color': '#14161a' } });
  map.addLayer({ id: 'bm-vessel-dots', type: 'circle', source: 'bm-vessel', paint: { 'circle-color': '#6fd47a', 'circle-radius': 4, 'circle-stroke-width': 1, 'circle-stroke-color': '#14161a' } });

  map.on('click', 'bm-clusters', async (e) => {
    const f = e.features[0]; const zoom = await map.getSource('bm-events').getClusterExpansionZoom(f.properties.cluster_id);
    map.easeTo({ center: f.geometry.coordinates, zoom });
  });
  for (const id of ['bm-event-points', 'bm-aircraft-dots', 'bm-vessel-dots']) {
    map.on('click', id, (e) => new Popup({ maxWidth: '320px' }).setLngLat(e.features[0].geometry.coordinates).setDOMContent(popupFor(e.features[0])).addTo(map));
    map.on('mouseenter', id, () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', id, () => { map.getCanvas().style.cursor = ''; });
  }
  map.on('mouseenter', 'bm-clusters', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'bm-clusters', () => { map.getCanvas().style.cursor = ''; });
  let t; map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => { resubscribe(); if (!state.live) loadAssets(); }, 400); });

  initFrontline(map, { el: layers.box, before: 'bm-clusters', say }).catch((e) => say(`front line: ${e.message}`));
  const st = await get('/api/battlemap/status').catch(() => ({ enabled: false }));
  if (!st.enabled) return say('battlemap.online off: set BATTLEMAP_API_KEY in ~/.env.services and restart the server');
  get('/api/battlemap/regions').then((r) => layers.setRegions(rowsOf(r, 'regions', 'data'))).catch(() => {});
  await Promise.all([loadEvents(), loadAssets()]);
  connect();
  setInterval(() => { if (!state.live) loadAssets(); }, 60_000); // REST fallback while the stream is down
});
