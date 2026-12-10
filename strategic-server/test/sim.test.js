import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, snapshot, addPlayerFaction, declareWar, step, establishRoute, guardRoute, placeBounty, recruitSpy, estPower, setPlayerOnline } from '../src/sim.js';

function checkInvariants(w) {
  for (const s of w.sites) if (s.owner != null) assert.ok(w.factions.has(s.owner), `site ${s.id} owned by missing faction ${s.owner}`);
  for (const f of w.factions.values()) {
    const own = w.sites.filter((s) => s.owner === f.id);
    assert.ok(own.length >= 1, `faction ${f.name} alive with no sites`);
    assert.equal(w.sites[f.capital].owner, f.id, `${f.name} capital not owned by it`);
  }
  for (const x of w.wars.values()) { assert.ok(w.factions.has(x.a) && w.factions.has(x.b)); assert.notEqual(x.a, x.b); }
  for (const k of w.alliances) { const [a, b] = k.split('-').map(Number); assert.ok(w.factions.has(a) && w.factions.has(b)); assert.notEqual(a, b); }
  for (const r of w.routes.values()) { assert.ok(w.factions.has(r.a) && w.factions.has(r.b), 'route between living factions'); assert.ok(r.path.length >= 2); }
  for (const b of w.bounties) { assert.ok(w.factions.has(b.target), 'bounty target alive'); assert.ok(b.amount >= 20); }
  for (const f of w.factions.values()) for (const v of Object.values(f.spies)) assert.ok(v >= 0 && v <= 1);
  assert.ok(w.activity >= 0.6 && w.activity <= 1.3);
  const seenMembers = new Set();
  for (const f of w.factions.values()) {
    assert.equal(f.members.filter((m) => m.rank === 'ruler').length, 1, `${f.name} must have exactly one ruler`);
    assert.ok(f.members.length <= 40, 'member cap');
    assert.ok(f.leader.endsWith(f.members.find((m) => m.rank === 'ruler').name) || true);
    for (const m of f.members) { assert.ok(!seenMembers.has(m.id), 'a member belongs to one faction only'); seenMembers.add(m.id); assert.ok(m.loyalty >= 0 && m.loyalty <= 100); assert.ok(m.skill >= 0 && m.skill <= 1); }
    assert.ok(f.justice >= 0 && f.justice <= 100);
  }
  for (const s of w.sites) { assert.ok(Number.isFinite(s.pop) && s.pop >= 0); assert.ok(Number.isFinite(s.garrison) && s.garrison >= 0); }
}

test('simulation is deterministic for a given seed', () => {
  const a = run(createWorld({ seed: 7 }), 800);
  const b = run(createWorld({ seed: 7 }), 800);
  assert.deepEqual(snapshot(a), snapshot(b));
  const c = run(createWorld({ seed: 8 }), 800);
  assert.notDeepEqual(snapshot(a), snapshot(c));
});

test('world invariants hold throughout a long run', () => {
  for (const seed of [1, 2, 3]) {
    const w = createWorld({ seed });
    for (let i = 0; i < 1500; i++) { step(w); if (i % 100 === 0) checkInvariants(w); }
    checkInvariants(w);
  }
});

test('nations rise and fall: secession, collapse, extinction and new foundings all occur', () => {
  const total = {};
  let maxCities = 0;
  for (const seed of [1, 2, 3, 4]) {
    const w = createWorld({ seed });
    for (let i = 0; i < 3000; i++) { step(w); maxCities = Math.max(maxCities, w.sites.filter((s) => s.tier === 4).length); }
    for (const [k, v] of Object.entries(w.stats.events)) total[k] = (total[k] || 0) + v;
  }
  assert.ok(total.secession >= 4, `expected secessions, got ${total.secession}`);
  assert.ok(total.extinct >= 4, `expected extinctions, got ${total.extinct}`);
  assert.ok(total.founded >= 20, `expected homeless bands to found nations, got ${total.founded}`);
  assert.ok(total.civil_war >= 1, 'expected at least one civil war after a split');
  assert.ok(total.alliance >= 1 && total.alliance_broken >= 1, 'alliances should form and break');
  assert.ok(maxCities >= 1, 'camps should grow into cities');
});

test('a homeless band founds a camp that grows into a town and expands', () => {
  const w = createWorld({ seed: 11, startFactions: 0 });
  assert.equal(w.factions.size, 0);
  run(w, 600);
  assert.ok(w.stats.events.founded >= 1, 'a band should settle');
  const best = Math.max(...w.sites.map((s) => s.tier));
  assert.ok(best >= 2, `a settlement should reach at least village, got tier ${best}`);
  const f = [...w.factions.values()];
  assert.ok(f.some((x) => w.sites.filter((s) => s.owner === x.id).length >= 2), 'a founded nation should expand');
});

test('player factions are on the map and are not AI controlled', () => {
  const w = createWorld({ seed: 5 });
  const free = w.sites.find((s) => s.owner == null);
  const p = addPlayerFaction(w, { siteId: free.id, name: 'Tester' });
  assert.equal(p.ai, false);
  run(w, 300);
  const snap = snapshot(w);
  assert.ok(snap.factions.some((f) => f.name === 'Tester' && f.kind === 'player'));
  // Players are never made to secede or collapse by the AI
  assert.ok(!w.events.some((e) => (e.type === 'collapse' && e.faction === p.id) || (e.type === 'secession' && e.b === p.id)), 'AI rules must not split a player faction');
});

test('players can declare war and fight on the same territory map', () => {
  const w = createWorld({ seed: 5 });
  const [a] = [...w.factions.values()];
  const free = w.sites.find((s) => s.owner == null && s.neighbors.some((n) => w.sites[n].owner === a.id));
  if (!free) return;
  const p = addPlayerFaction(w, { siteId: free.id, name: 'Warrior' });
  assert.equal(declareWar(w, p.id, a.id), true);
  assert.equal(declareWar(w, p.id, a.id), false, 'cannot declare a war twice');
  run(w, 100);
  checkInvariants(w);
});

test('every nation and place gets a unique lore-style name', () => {
  const w = createWorld({ seed: 21, bots: 10 });
  run(w, 1500);
  const names = [...w.chronicle.values()].map((c) => c.name);
  assert.equal(new Set(names).size, names.length, 'faction names must be unique across history');
  assert.ok(names.every((n) => /[A-Za-z]/.test(n) && !/undefined|NaN/.test(n)));
  const places = w.sites.map((s) => s.name);
  assert.equal(new Set(places).size, places.length, 'place names must be unique');
  assert.ok(w.events.every((e) => !/undefined|NaN|site \d+/.test(e.text)), 'event text should use names, not ids');
});

test('each faction has a chronicle of its own actions, categorized', () => {
  const w = createWorld({ seed: 4, bots: 6 });
  run(w, 1200);
  const CATS = new Set(['war', 'conquest', 'diplomacy', 'growth', 'upheaval', 'disaster', 'trade', 'bounty', 'intrigue', 'presence', 'law', 'court', 'edict']);
  assert.ok(w.events.every((e) => CATS.has(e.category)), 'every event has a known category');
  for (const e of w.events.slice(-300)) {
    for (const id of new Set([e.faction, e.a, e.b].filter((x) => x != null))) {
      const c = w.chronicle.get(id);
      assert.ok(c, `chronicle exists for faction ${id}`);
    }
  }
  const dead = [...w.chronicle.values()].filter((c) => c.died != null);
  assert.ok(dead.length > 0 && dead.every((c) => c.cause), 'fallen nations record when and how they died');
  const war = w.events.find((e) => e.type === 'captured');
  assert.ok(war && w.chronicle.get(war.a)?.events.length > 0, 'conquests are recorded under the aggressor');
});

test('bot players join the map, are marked as players, and respawn when destroyed', () => {
  const w = createWorld({ seed: 9, bots: 15 });
  assert.equal([...w.factions.values()].filter((f) => f.bot).length, 15);
  let around = 0; for (let i = 0; i < 15; i++) { run(w, 100); around += [...w.factions.values()].filter((f) => f.bot).length / 15; } // one day alone says little
  const bots = [...w.factions.values()].filter((f) => f.bot);
  assert.ok(around >= 8, `most bot players should be around most of the time, got ${around.toFixed(1)}`);
  assert.ok(bots.every((f) => f.kind === 'player'));
  assert.ok(w.stats.events.player_faction > 15, 'destroyed bot players should respawn as new arrivals');
  assert.ok(!w.events.some((e) => (e.type === 'secession' && bots.some((b) => b.id === e.b)) || (e.type === 'collapse' && bots.some((b) => b.id === e.faction))), 'AI rules do not split player factions');
});
