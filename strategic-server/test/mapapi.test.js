import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, recruitSpy, raiseArmy } from '../src/sim.js';
import { serialize } from '../src/persist.js';
import { factionStatus, mapDocument, query, regions, assets, startMapServer, colourOf, REGIONS, POWER_WEIGHTS } from '../src/mapapi.js';

const Q = (s = '') => new URLSearchParams(s);
const world = () => run(createWorld({ seed: 5, startFactions: 6, bots: 4 }), 400);

test('faction status: ruler, occupation and a bounded power score', () => {
  const w = world(), rows = factionStatus(w), max = Object.values(POWER_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.equal(rows.length, w.factions.size); assert.equal(max, 1000);
  for (const f of rows) {
    assert.ok(f.ruler.title && w.factions.get(f.id).leader.endsWith(f.ruler.name)); // the stored leader text may carry an older title
    assert.equal(Object.values(f.regions).reduce((a, b) => a + b, 0), f.places);
    assert.ok(f.score >= 0 && f.score <= max); assert.match(f.colour, /^#[0-9a-f]{6}$/);
    for (const a of f.allies) assert.ok(rows.find((g) => g.id === a).allies.includes(f.id), 'alliances are mutual');
  }
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].score >= rows[i].score, 'sorted by score');
});

test('more cats raise the economy part and nothing else', () => {
  const w = world(), f = factionStatus(w).find((x) => x.power.economy < POWER_WEIGHTS.economy / 2);
  w.factions.get(f.id).treasury = Math.max(...factionStatus(w).map((x) => x.cats));
  const g = factionStatus(w).find((x) => x.id === f.id);
  assert.equal(g.power.economy, POWER_WEIGHTS.economy);
  assert.deepEqual({ ...g.power, economy: 0 }, { ...f.power, economy: 0 });
});

test('regions partition the places, and slugs are unique', () => {
  const w = world();
  assert.equal(new Set(REGIONS.map((x) => x.slug)).size, 9);
  assert.equal(regions(w).reduce((a, x) => a + x.places, 0), w.sites.length);
});

test('the document hides spies and player positions, and reading it changes nothing', () => {
  const w = world(), [a, b] = [...w.factions.values()]; a.treasury = 9999; recruitSpy(w, a, b.id);
  w.accounts.set('kmp:X', { uid: 'kmp:X', name: 'X', faction: a.id, online: true, site: 4 });
  const before = JSON.stringify(serialize(w)), d = mapDocument(w, { events: 5000 });
  assert.equal(JSON.stringify(serialize(w)), before);
  assert.ok(w.events.some((e) => e.category === 'intrigue') && !d.events.some((e) => e.category === 'intrigue' || e.category === 'presence'));
  assert.deepEqual(d.players.find((p) => p.name === 'X'), { name: 'X', online: true, faction: a.id });
  assert.ok(!JSON.stringify(d).includes('kmp:X'));
});

test('a marching army is placed between the places it walks', () => {
  const w = createWorld({ seed: 3, startFactions: 3, bots: 0 }), f = [...w.factions.values()][0], s = w.sites.find((x) => x.owner === f.id), n = w.sites[s.neighbors[0]];
  f.treasury = 5000; s.garrison = 80; raiseArmy(w, f.id, { from: s.id, troops: 30 });
  const a = [...w.armies.values()].find((x) => x.faction === f.id); assert.ok(a);
  a.path = [n.id]; a.progress = 0.5; const o = assets(w).find((x) => x.id === `army-${a.id}`);
  const off = Math.hypot(o.x - s.x, o.y - s.y); assert.ok(off > 0 && off < Math.hypot(n.x - s.x, n.y - s.y));
});

test('event and asset filters', () => {
  const w = world(), all = query(w, '/v1/events', Q('limit=500'));
  assert.ok(all.events.length > 20 && all.events[0].id > all.events.at(-1).id, 'newest first');
  const day = all.events[10].day;
  assert.ok(query(w, '/v1/events', Q(`since=${day}`)).events.every((e) => e.day >= day));
  assert.ok(query(w, '/v1/events', Q(`until=${day}`)).events.every((e) => e.day <= day));
  assert.equal(query(w, '/v1/events', Q('limit=3&offset=2')).events[0].id, all.events[2].id);
  const reg = all.events.find((e) => e.region).region;
  assert.ok(query(w, '/v1/events', Q(`region=${reg}`)).events.every((e) => e.region === reg));
  assert.ok(query(w, '/v1/assets', Q('kind=army')).assets.every((a) => a.kind === 'army'));
  assert.ok(query(w, '/v1/assets', Q('bbox=0,0,500,500')).assets.every((a) => a.x <= 500 && a.y <= 500));
  for (const [p, q] of [['/v1/events', 'region=nowhere'], ['/v1/events', 'since=abc'], ['/v1/assets', 'bbox=1,2'], ['/v1/assets', 'kind=tank']]) assert.throws(() => query(w, p, Q(q)), q);
  assert.equal(query(w, '/v1/nothing', Q()), null);
});

test('http: serves the map, refuses writes, streams events and limits requests', async () => {
  const w = world(), srv = startMapServer({ getWorld: () => w, port: 0 }); await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`, status = async (p, o) => { const r = await fetch(base + p, o); await r.text(); return r.status; };
  try {
    const r = await fetch(`${base}/v1/map`); assert.equal(r.status, 200); assert.ok(r.headers.get('x-ratelimit-remaining')); assert.equal((await r.json()).sites.length, w.sites.length);
    const tag = r.headers.get('etag'); assert.equal(await status('/v1/map', { headers: { 'if-none-match': tag } }), 304);
    run(w, 1); assert.equal(await status('/v1/map', { headers: { 'if-none-match': tag } }), 200);
    assert.equal(await status('/v1/map', { method: 'POST' }), 405); assert.equal(await status('/v1/events?region=nowhere'), 400); assert.equal(await status('/api/control'), 404);
    const st = await fetch(`${base}/v1/stream`), rd = st.body.getReader(), dec = new TextDecoder(); let text = dec.decode((await rd.read()).value); assert.match(text, /event: hello/);
    run(w, 30); while (!/event: event/.test(text)) text += dec.decode((await rd.read()).value);
    await rd.cancel();
    let code = 0; for (let i = 0; i < 300 && code !== 429; i++) code = await status('/v1/nothing'); assert.equal(code, 429);
  } finally { srv.closeStreams(); srv.closeAllConnections?.(); srv.close(); }
});

test('colours differ between nations', () => { assert.equal(new Set(Array.from({ length: 60 }, (_, i) => colourOf(i + 1))).size, 60); });
