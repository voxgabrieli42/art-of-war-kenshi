import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWorld, run, step, snapshot, placeBounty, establishRoute } from '../src/sim.js';
import { serialize, deserialize, saveToFile, loadFromFile } from '../src/persist.js';

const rich = (seed = 1) => { const w = createWorld({ seed, bots: 8 }); run(w, 400); return w; };

test('a saved world restores to an identical state', () => {
  const w = rich(1);
  const r = deserialize(serialize(w));
  assert.deepEqual(snapshot(r), snapshot(w));
  assert.equal(r.tick, w.tick);
  assert.ok(r.factions instanceof Map && r.wars instanceof Map && r.alliances instanceof Set && r.routes instanceof Map && r.chronicle instanceof Map);
  assert.equal(r.factions.size, w.factions.size);
  for (const f of w.factions.values()) { const g = r.factions.get(f.id); assert.equal(g.members.length, f.members.length); assert.deepEqual(g.laws, f.laws); assert.equal(g.leader, f.leader); }
  assert.equal(r.events.length, w.events.length);
  assert.equal(r.chronicle.size, w.chronicle.size);
});

test('a restored world continues exactly as the original would have', () => {
  const a = rich(2);
  const b = deserialize(serialize(a));
  run(a, 500); run(b, 500);
  assert.deepEqual(snapshot(b), snapshot(a), 'same future after a save and load');
  assert.deepEqual(b.stats.events, a.stats.events);
  assert.equal(b.seq, a.seq);
  assert.equal(b.rng.getState(), a.rng.getState());
});

test('save, load and save again is stable (no drift or duplication)', () => {
  const w = rich(3);
  const once = serialize(w), twice = serialize(deserialize(once));
  assert.equal(twice, once);
});

test('bounties, routes, bot respawn queues and hierarchy survive a restart', () => {
  const w = createWorld({ seed: 4, startFactions: 3, bots: 0 }); w.squads.clear();
  const [a, b] = [...w.factions.values()]; a.treasury = 900; b.treasury = 900;
  establishRoute(w, a.id, b.id); placeBounty(w, a.id, b.id, 100);
  const bot = createWorld({ seed: 4, bots: 3 }); run(bot, 30);
  const r = deserialize(serialize(w));
  assert.equal(r.routes.size, w.routes.size); assert.equal(r.bounties.length, 1);
  const ra = r.factions.get(a.id); assert.ok(ra.members.some((m) => m.rank === 'ruler'));
  assert.ok(Object.keys(ra.laws).length === 7);
  const rb = deserialize(serialize(bot)); assert.deepEqual(snapshot(rb), snapshot(bot));
});

test('file save is atomic, reloadable, and bad files are rejected clearly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worldsave-'));
  const file = path.join(dir, 'sub', 'world.json');
  const w = rich(5);
  const size = saveToFile(w, file);
  assert.ok(size > 10000 && fs.existsSync(file) && !fs.existsSync(file + '.tmp'), 'written, no temp file left');
  const r = loadFromFile(file);
  assert.deepEqual(snapshot(r), snapshot(w));
  assert.equal(loadFromFile(path.join(dir, 'missing.json')), null, 'a missing file means a fresh world');
  fs.writeFileSync(path.join(dir, 'bad.json'), '{"version":1,"world":'); assert.throws(() => loadFromFile(path.join(dir, 'bad.json')));
  fs.writeFileSync(path.join(dir, 'old.json'), JSON.stringify({ version: 99, world: { sites: [] } })); assert.throws(() => loadFromFile(path.join(dir, 'old.json')), /recognised/);
  fs.writeFileSync(path.join(dir, 'junk.json'), JSON.stringify({ hello: 'world' })); assert.throws(() => loadFromFile(path.join(dir, 'junk.json')), /recognised/);
  fs.rmSync(dir, { recursive: true });
});

test('a world can be saved mid-way and the run resumed many times without changing its course', () => {
  const straight = createWorld({ seed: 6, bots: 6 }); run(straight, 900);
  let hopped = createWorld({ seed: 6, bots: 6 });
  for (let i = 0; i < 9; i++) { run(hopped, 100); hopped = deserialize(serialize(hopped)); }
  assert.deepEqual(snapshot(hopped), snapshot(straight));
});

test('saves written before newer features existed still load and keep running', () => {
  const w = createWorld({ seed: 7, bots: 6 }); run(w, 300);
  const d = JSON.parse(serialize(w));
  // Age the save: strip everything diplomacy, armies, forts and the court added after the first version.
  for (const k of ['vassals', 'armies', 'nextArmyId', 'routes', 'bounties', 'nextBountyId', 'nextMemberId', 'activity', 'onlinePlayers']) delete d.world[k];
  for (const [, war] of d.world.wars.__map) { delete war.score; delete war.reason; }
  for (const s of d.world.sites) delete s.buildings.fort;
  for (const [, f] of d.world.factions.__map) { delete f.members; delete f.laws; delete f.justice; delete f.spies; delete f.grudge; }
  const r = deserialize(JSON.stringify(d));
  assert.ok(r.vassals instanceof Map && r.armies instanceof Map && r.routes instanceof Map);
  for (const war of r.wars.values()) assert.ok(war.score && war.reason);
  assert.doesNotThrow(() => run(r, 400), 'an old save keeps running');
  for (const f of r.factions.values()) { assert.equal(f.members.filter((m) => m.rank === 'ruler').length, 1); assert.ok(Number.isFinite(f.treasury) && Number.isFinite(f.cohesion) && Number.isFinite(f.justice)); }
  for (const s of r.sites) { assert.ok(Number.isFinite(s.garrison) && Number.isFinite(s.pop) && s.buildings.fort >= 0); }
});

test('the real saved world from before the diplomacy and army features loads, if it is present', () => {
  const file = new URL('../data/world.json', import.meta.url).pathname;
  if (!fs.existsSync(file)) return;
  const r = loadFromFile(file);
  assert.ok(r && r.vassals instanceof Map && r.armies instanceof Map);
  assert.doesNotThrow(() => run(r, 50));
});
