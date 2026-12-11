// DeepStateMap front line on the live map: the occupied area for one day, and what changed since an earlier day.
import difference from '@turf/difference';
import { featureCollection } from '@turf/helpers';

const EMPTY = () => ({ type: 'FeatureCollection', features: [] });
const COMPARE = [['1', '1 day'], ['7', '7 days'], ['30', '30 days'], ['0', 'no change']];

// Areas occupied on `now` but not on `then` (advance), and the reverse (retreat).
export function changes(then, now) {
  const a = then?.features?.[0], b = now?.features?.[0];
  if (!a || !b) return EMPTY();
  const out = [];
  const add = (f, kind) => { if (f) { f.properties = { kind }; out.push(f); } };
  try { add(difference(featureCollection([b, a])), 'advance'); add(difference(featureCollection([a, b])), 'retreat'); } catch { /* invalid geometry from upstream: show no change rather than break the map */ }
  return { type: 'FeatureCollection', features: out };
}

export async function initFrontline(map, { el, before, say }) {
  const info = await fetch('/api/frontline/dates').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!info?.dates?.length) return say?.('front line unavailable');
  const dates = info.dates, cache = new Map();
  const get = async (d) => { if (!cache.has(d)) cache.set(d, fetch(`/api/frontline?date=${d}`).then((r) => (r.ok ? r.json() : EMPTY()))); return cache.get(d); };
  const ui = { on: true, i: dates.length - 1, back: 7 };

  map.addSource('ds-front', { type: 'geojson', data: EMPTY(), attribution: info.attribution });
  map.addSource('ds-change', { type: 'geojson', data: EMPTY() });
  map.addLayer({ id: 'ds-front-fill', type: 'fill', source: 'ds-front', paint: { 'fill-color': '#c8372f', 'fill-opacity': 0.22 } }, before);
  map.addLayer({ id: 'ds-change-fill', type: 'fill', source: 'ds-change', paint: { 'fill-color': ['match', ['get', 'kind'], 'advance', '#ff5a52', '#4dc3ff'], 'fill-opacity': 0.65 } }, before);
  map.addLayer({ id: 'ds-front-line', type: 'line', source: 'ds-front', paint: { 'line-color': '#ff5a52', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 9, 2.5] } }, before);

  const c = document.createElement('div'); c.className = 'maplibregl-ctrl bm-ctrl bm-front';
  const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'bm-pill on', textContent: 'Front' });
  const slider = Object.assign(document.createElement('input'), { type: 'range', min: 0, max: dates.length - 1, value: ui.i, className: 'bm-range', title: 'Day' });
  const label = Object.assign(document.createElement('span'), { className: 'bm-pill bm-date' });
  const cmp = Object.assign(document.createElement('select'), { className: 'bm-pill', title: 'Compare with' });
  for (const [v, t] of COMPARE) cmp.append(new Option(`Δ ${t}`, v)); cmp.value = String(ui.back);
  c.append(toggle, slider, label, cmp); el.append(c);

  let seq = 0;
  async function draw() {
    const n = ++seq, d = dates[ui.i]; label.textContent = d;
    const now = await get(d); if (n !== seq) return;
    map.getSource('ds-front').setData(now);
    const j = Math.max(0, ui.i - ui.back);
    const delta = ui.back && j !== ui.i ? changes(await get(dates[j]), now) : EMPTY(); if (n !== seq) return;
    map.getSource('ds-change').setData(delta);
    label.title = ui.back ? `red: advanced since ${dates[j]} · blue: retaken` : '';
  }
  let t;
  slider.addEventListener('input', () => { ui.i = Number(slider.value); label.textContent = dates[ui.i]; clearTimeout(t); t = setTimeout(draw, 150); });
  cmp.addEventListener('change', () => { ui.back = Number(cmp.value); draw(); });
  toggle.addEventListener('click', () => {
    ui.on = !ui.on; toggle.classList.toggle('on', ui.on);
    for (const id of ['ds-front-fill', 'ds-change-fill', 'ds-front-line']) map.setLayoutProperty(id, 'visibility', ui.on ? 'visible' : 'none');
  });
  await draw();
}
