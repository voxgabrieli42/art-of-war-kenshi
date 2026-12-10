import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBattlemapProxy, upstreamQuery, cleanBbox, loadKey } from '../src/battlemap.js';
import { eventFeature, assetFeature, rowsOf, feedLine } from '../web/normalize.js';

const KEY = 'test-key-123';
function upstream(handler) {
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push({ method: req.method, url: req.url, key: req.headers['x-api-key'] }); handler(req, res, seen); });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, seen, base: `http://127.0.0.1:${srv.address().port}` })));
}
function dashboard(proxy) {
  const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (!proxy.handle(req, res, url, { json, sameOrigin: (r) => !r.headers.origin || /^http:\/\/localhost/.test(r.headers.origin) })) { res.writeHead(404); res.end(); }
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok({ srv, url: `http://127.0.0.1:${srv.address().port}` })));
}

test('only documented parameters reach battlemap.online, within their limits', () => {
  const q = (s) => new URLSearchParams(s);
  assert.deepEqual(upstreamQuery('events', q('region=ukraine&since=1777593600&limit=500&evil=1')), ['/v1/events', { region: 'ukraine', since: 1777593600, until: undefined, limit: 500, offset: undefined }]);
  assert.throws(() => upstreamQuery('events', q('limit=501')), /limit/);
  assert.throws(() => upstreamQuery('events', q('region=../x')), /region/);
  assert.equal(upstreamQuery('assets', q('kind=aircraft,vessel&bbox=49,14,55,24'))[1].bbox, '49,14,55,24');
  assert.throws(() => upstreamQuery('assets', q('kind=tank')), /kind/);
  assert.throws(() => cleanBbox('55,14,49,24'), /range/);
  assert.equal(upstreamQuery('nope', q('')), null);
});

test('the key is read from the secrets file without exposing anything else', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bm-')), '.env.services');
  fs.writeFileSync(f, 'DATABASE_URL=postgres://x\nexport BATTLEMAP_API_KEY="abc=def"\n');
  assert.equal(loadKey({}, f), 'abc=def');
  assert.equal(loadKey({ BATTLEMAP_API_KEY: ' env ' }, f), 'env');
  assert.equal(loadKey({}, f + '.missing'), null);
});

test('proxy: forwards with the key, caches, and never returns the key', async () => {
  const up = await upstream((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json', 'x-ratelimit-limit': '60', 'x-ratelimit-remaining': '59', 'x-ratelimit-reset': '1777593660' });
    res.end(JSON.stringify({ events: [{ id: 7, lat: 50.4, lon: 30.5, title: 'Strike', time: 1777593600 }] }));
  });
  const proxy = createBattlemapProxy({ key: KEY, base: up.base });
  const d = await dashboard(proxy);
  try {
    const a = await fetch(`${d.url}/api/battlemap/events?region=ukraine&limit=10`).then((r) => r.json());
    const b = await fetch(`${d.url}/api/battlemap/events?region=ukraine&limit=10`).then((r) => r.json());
    assert.deepEqual(a, b);
    assert.equal(up.seen.length, 1, 'second identical request served from cache');
    assert.equal(up.seen[0].key, KEY);
    assert.match(up.seen[0].url, /^\/v1\/events\?region=ukraine&limit=10$/);
    const st = await fetch(`${d.url}/api/battlemap/status`).then((r) => r.text());
    assert.ok(!st.includes(KEY)); assert.equal(JSON.parse(st).rate.remaining, 59);
    assert.equal((await fetch(`${d.url}/api/battlemap/events?limit=9999`)).status, 400);
  } finally { up.srv.close(); d.srv.close(); }
});

test('proxy: 429 backs off without calling upstream again, and 401 is reported plainly', async () => {
  let code = 429;
  const up = await upstream((req, res) => { res.writeHead(code, { 'retry-after': '30' }); res.end('{}'); });
  let t = 1_000_000;
  const d = await dashboard(createBattlemapProxy({ key: KEY, base: up.base, now: () => t }));
  try {
    assert.equal((await fetch(`${d.url}/api/battlemap/regions`)).status, 429);
    assert.equal((await fetch(`${d.url}/api/battlemap/assets`)).status, 429);
    assert.equal(up.seen.length, 1, 'blocked locally during Retry-After');
    t += 31_000; code = 401;
    const r = await fetch(`${d.url}/api/battlemap/assets`);
    assert.equal(r.status, 401); assert.match((await r.json()).error, /key/);
  } finally { up.srv.close(); d.srv.close(); }
});

test('stream token: POST only, same origin only, and only a wss URL on the API host', async () => {
  let reply = { url: 'wss://HOST/v1/stream?token=one-time' };
  const up = await upstream((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(reply).replace('HOST', `127.0.0.1:${up.srv.address().port}`)); });
  const d = await dashboard(createBattlemapProxy({ key: KEY, base: up.base }));
  try {
    assert.equal((await fetch(`${d.url}/api/battlemap/stream-token`)).status, 403);
    assert.equal((await fetch(`${d.url}/api/battlemap/stream-token`, { method: 'POST', headers: { origin: 'http://evil.example' } })).status, 403);
    const ok = await fetch(`${d.url}/api/battlemap/stream-token?regions=ukraine,iran`, { method: 'POST' }).then((r) => r.json());
    assert.match(ok.url, /^wss:\/\/127\.0\.0\.1:\d+\/v1\/stream\?token=one-time&regions=ukraine%2Ciran$/);
    assert.ok(!ok.url.includes(KEY));
    assert.equal(up.seen.at(-1).method, 'POST');
    reply = { url: 'wss://attacker.example/x' };
    assert.equal((await fetch(`${d.url}/api/battlemap/stream-token`, { method: 'POST' })).status, 502);
  } finally { up.srv.close(); d.srv.close(); }
});

test('without a key the proxy says how to enable it', async () => {
  const d = await dashboard(createBattlemapProxy({ key: null, base: 'http://127.0.0.1:9' }));
  try {
    assert.equal((await fetch(`${d.url}/api/battlemap/status`).then((r) => r.json())).enabled, false);
    const r = await fetch(`${d.url}/api/battlemap/events`); assert.equal(r.status, 503); assert.match((await r.json()).error, /BATTLEMAP_API_KEY/);
  } finally { d.srv.close(); }
});

test('normalize: events and assets become GeoJSON; rows without coordinates are dropped', () => {
  const f = eventFeature({ id: 5, latitude: '50.1', longitude: '30.2', title: 'X', time: '2026-05-01T00:00:00Z', twitpic_url: 'http://t' }, 'ukraine');
  assert.deepEqual(f.geometry.coordinates, [30.2, 50.1]);
  assert.equal(f.properties.region, 'ukraine'); assert.equal(f.properties.field, 'twitpic'); assert.equal(f.properties.time, 1777593600);
  assert.equal(eventFeature({ id: 1, title: 'no place' }), null);
  assert.equal(eventFeature({ lat: 95, lon: 0 }), null);
  assert.deepEqual(eventFeature({ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { id: 3 } }).geometry.coordinates, [1, 2]);
  const a = assetFeature({ mmsi: 99, lat: 1, lon: 2, cog: 45 }, 'vessel');
  assert.equal(a.properties.kind, 'vessel'); assert.equal(a.properties.key, 'vessel:99'); assert.equal(a.properties.heading, 45);
  assert.deepEqual(rowsOf({ data: [1] }, 'events', 'data'), [1]);
  assert.equal(feedLine(f).category, 'world');
});
