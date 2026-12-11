import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFrontline, cleanDay, dayOfFile } from '../src/frontline.js';
import { changes } from '../web/frontline.js';

const sq = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const day = (...polys) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: polys } }] });

function github(files) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push(req.url);
    if (req.url === '/repos/cyterat/deepstate-map-data/contents/data') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(Object.keys(files).map((name) => ({ name, type: 'file' })).concat({ name: 'README.md', type: 'file' }))); }
    const name = req.url.split('/').pop();
    if (files[name]) { res.writeHead(200); return res.end(JSON.stringify(files[name])); }
    res.writeHead(404); res.end();
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, seen, base: `http://127.0.0.1:${srv.address().port}` })));
}
async function dashboard(front) {
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const srv = http.createServer((req, res) => { if (!front.handle(req, res, new URL(req.url, 'http://localhost'), { json })) { res.writeHead(404); res.end(); } });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return { srv, url: `http://127.0.0.1:${srv.address().port}` };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'front-'));

test('file names map to days; malformed geometry is refused', () => {
  assert.equal(dayOfFile('deepstatemap_data_20261210.geojson'), '2026-12-10');
  assert.equal(dayOfFile('README.md'), null);
  const fc = cleanDay(day(sq(30, 47, 31, 48)), '2026-12-10');
  assert.equal(fc.features.length, 1); assert.deepEqual(fc.features[0].properties, { date: '2026-12-10', side: 'occupied', source: 'DeepStateMap' });
  assert.throws(() => cleanDay({ type: 'FeatureCollection', features: [] }, 'x'), /polygon/);
  assert.throws(() => cleanDay(day([[[0, 0], [500, 0], [0, 1], [0, 0]]]), 'x'), /polygon/);
});

test('days are fetched once, kept on disk, and served after GitHub goes away', async () => {
  const gh = await github({ 'deepstatemap_data_20261209.geojson': day(sq(30, 47, 31, 48)), 'deepstatemap_data_20261210.geojson': day(sq(30, 47, 31.5, 48)) });
  const dir = tmp();
  let f = createFrontline({ dir, api: gh.base, raw: gh.base });
  let d = await dashboard(f);
  try {
    const list = await fetch(`${d.url}/api/frontline/dates`).then((r) => r.json());
    assert.deepEqual(list.dates, ['2026-12-09', '2026-12-10']); assert.equal(list.latest, '2026-12-10'); assert.match(list.attribution, /DeepStateMap/);
    const latest = await fetch(`${d.url}/api/frontline`).then((r) => r.json());
    assert.equal(latest.features[0].properties.date, '2026-12-10');
    await fetch(`${d.url}/api/frontline?date=2026-12-10`);
    assert.equal(gh.seen.filter((u) => u.endsWith('20261210.geojson')).length, 1, 'second read comes from memory');
    assert.equal((await fetch(`${d.url}/api/frontline?date=2020-01-01`)).status, 400);
    assert.equal((await fetch(`${d.url}/api/frontline?date=../../etc`)).status, 400);
    assert.ok(fs.existsSync(path.join(dir, '2026-12-10.json')));
  } finally { gh.srv.close(); d.srv.close(); }

  f = createFrontline({ dir, api: 'http://127.0.0.1:9', raw: 'http://127.0.0.1:9' }); // GitHub unreachable
  d = await dashboard(f);
  try {
    const list = await fetch(`${d.url}/api/frontline/dates`).then((r) => r.json());
    assert.deepEqual(list.dates, ['2026-12-10']); assert.match(list.error, /list/);
    assert.equal((await fetch(`${d.url}/api/frontline`).then((r) => r.json())).features[0].properties.date, '2026-12-10');
  } finally { d.srv.close(); }
});

test('changes: advance is land taken since the earlier day, retreat is land retaken', () => {
  const then = cleanDay(day(sq(30, 47, 31, 48)), 'a'), now = cleanDay(day(sq(30.5, 47, 31.5, 48)), 'b');
  const c = changes(then, now);
  const kinds = c.features.map((f) => f.properties.kind).sort();
  assert.deepEqual(kinds, ['advance', 'retreat']);
  const xs = (k) => c.features.find((f) => f.properties.kind === k).geometry.coordinates.flat(3).filter((_, i) => i % 2 === 0);
  assert.ok(Math.min(...xs('advance')) >= 31 - 1e-9, 'advance lies east of the old line');
  assert.ok(Math.max(...xs('retreat')) <= 30.5 + 1e-9, 'retreat lies west of the new line');
  assert.equal(changes(now, now).features.length, 0);
  assert.equal(changes(null, now).features.length, 0);
});
