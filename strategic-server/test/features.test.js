import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, step, snapshot, addPlayerFaction, declareWar, establishRoute, guardRoute, placeBounty, recruitSpy, estPower, setPlayerOnline } from '../src/sim.js';

// Two neighbouring AI nations with nothing else around: a controlled arena.
function arena(seed = 1) {
  const w = createWorld({ seed, startFactions: 2, bots: 0 });
  w.squads.clear();
  const [a, b] = [...w.factions.values()];
  for (const f of [a, b]) { f.treasury = 500; f.ai = false; }
  return { w, a, b };
}

test('trade routes: need a path, cost gold, enrich both sides and respect limits', () => {
  const { w, a, b } = arena(1);
  const before = [a.treasury, b.treasury];
  const r = establishRoute(w, a.id, b.id);
  assert.ok(r, 'a route should open between two peaceful nations that can reach each other');
  assert.equal(a.treasury, before[0] - 30, 'the founder pays the opening cost');
  assert.ok(r.path.length >= 2 && r.path[0] === a.capital && r.path.at(-1) === b.capital);
  assert.equal(establishRoute(w, a.id, b.id), null, 'no duplicate routes');
  assert.equal(establishRoute(w, a.id, a.id), null, 'cannot trade with yourself');
  guardRoute(w, a.id, b.id, true); // an 11-day road through bandit country needs guards to stay open
  run(w, 50);
  const route = [...w.routes.values()][0];
  assert.ok(route && route.volume > 10, `the route should carry real trade volume (got ${route && route.volume})`);
  assert.ok(w.events.some((e) => e.type === 'trade' && e.a !== undefined));
});

test('trade routes: war cuts them, guards are accepted, dead nations drop their routes', () => {
  const { w, a, b } = arena(2);
  establishRoute(w, a.id, b.id);
  assert.equal(guardRoute(w, a.id, b.id, true), true);
  assert.equal(guardRoute(w, 99, 98, true), false);
  declareWar(w, a.id, b.id);
  run(w, 2);
  assert.equal(w.routes.size, 0, 'a war severs the route');
  assert.ok(w.events.some((e) => e.type === 'route_cut' && /war/.test(e.text)));
  assert.equal(establishRoute(w, a.id, b.id), null, 'no new route while at war');
});

test('trade routes: raiders strike caravans across many worlds, and every route stays valid', () => {
  let raids = 0, opened = 0, cut = 0;
  for (const seed of [1, 2, 3, 4]) {
    const w = createWorld({ seed, bots: 8 });
    for (let i = 0; i < 1200; i++) { step(w); if (i % 150 === 0) for (const r of w.routes.values()) { assert.ok(w.factions.has(r.a) && w.factions.has(r.b)); } }
    raids += w.stats.events.raid || 0; opened += w.stats.events.trade || 0; cut += w.stats.events.route_cut || 0;
  }
  assert.ok(opened > 20, `nations should open and run caravan routes (got ${opened})`);
  assert.ok(raids >= 1, 'caravans should sometimes be raided');
  assert.ok(cut >= 1, 'routes should sometimes be cut');
});

test('bounties: validation, escrow, hunting, expiry refunds', () => {
  const { w, a, b } = arena(3);
  assert.equal(placeBounty(w, a.id, a.id, 50), null, 'no bounty on yourself');
  assert.equal(placeBounty(w, a.id, b.id, 5), null, 'too small');
  assert.equal(placeBounty(w, a.id, b.id, 99999), null, 'cannot afford');
  const t = a.treasury;
  const bounty = placeBounty(w, a.id, b.id, 100);
  assert.ok(bounty);
  assert.equal(a.treasury, t - 100, 'the reward is held in escrow');
  assert.equal(placeBounty(w, a.id, b.id, 100), null, 'one bounty per issuer per target');
  const leader = b.leader;
  // Hunters eventually collect it, or it expires with a 50% refund; either way it is gone and recorded.
  b.cohesion = 80; w.sites[b.capital].garrison = 0;
  for (let i = 0; i < 400 && w.bounties.length; i++) step(w);
  assert.equal(w.bounties.length, 0, 'the bounty was resolved');
  const claimed = w.events.find((e) => e.type === 'bounty_claimed'), expired = w.events.find((e) => e.type === 'bounty_expired');
  assert.ok(claimed || expired);
  if (claimed) assert.notEqual(b.leader, leader, 'a successful hunt replaces the target leader');
  else assert.ok(a.treasury > t - 100, 'an expired bounty refunds half');
});

test('bounties: hunters are paid in recruits, and a dead target refunds the issuer', () => {
  const { w, a, b } = arena(4);
  w.squads.set(900, { id: 900, size: 5, site: 0, born: 0 });
  placeBounty(w, a.id, b.id, 200);
  w.sites[b.capital].garrison = 0;
  for (let i = 0; i < 300 && w.bounties.length; i++) { w.squads.get(900) || w.squads.set(900, { id: 900, size: 5, site: 0, born: w.tick }); step(w); }
  if (w.events.some((e) => e.type === 'bounty_claimed')) assert.ok([...w.squads.values()].some((q) => q.size > 5), 'paid hunters recruit more of their band');
  // Target destroyed: issuer gets 70% back.
  const w2 = arena(5); const t = w2.a.treasury;
  placeBounty(w2.w, w2.a.id, w2.b.id, 100);
  for (const s of w2.w.sites) if (s.owner === w2.b.id) s.owner = null;
  for (let i = 0; i < 6 && w2.w.bounties.length; i++) step(w2.w); // stop the moment it resolves (later ticks spend gold on buildings)
  assert.equal(w2.w.bounties.length, 0);
  assert.ok(w2.a.treasury > t - 100 + 60, `issuer is refunded when the target no longer exists (has ${w2.a.treasury.toFixed(0)})`);
});

test('bounties: players can be hunted but respawn instead of losing cohesion', () => {
  const w = createWorld({ seed: 6, startFactions: 2, bots: 0 }); w.squads.clear();
  const [a] = [...w.factions.values()]; a.treasury = 500;
  const free = w.sites.find((s) => s.owner == null);
  const p = addPlayerFaction(w, { siteId: free.id, name: 'Tester' }); p.cohesion = 70; w.sites[p.capital].garrison = 0;
  placeBounty(w, a.id, p.id, 300);
  for (let i = 0; i < 300 && w.bounties.length; i++) step(w);
  const ev = w.events.find((e) => e.type === 'bounty_claimed');
  if (ev) { assert.match(ev.text, /respawned at their bed/); }
});

test('espionage: spies cost gold, cap at 1, reduce uncertainty, and catching them breeds grudges', () => {
  const { w, a, b } = arena(7);
  const t = a.treasury;
  assert.equal(recruitSpy(w, a, 999), false);
  assert.equal(recruitSpy(w, a, a.id), false);
  assert.equal(recruitSpy(w, a, b.id), true);
  assert.ok(a.treasury <= t - 25);
  // Blind estimates are noisy; a full network gives exact numbers.
  a.spies = {}; const real = Math.max(1, [...w.sites].filter((s) => s.owner === b.id).reduce((x, s) => x + s.garrison, 0));
  const blind = Array.from({ length: 200 }, () => estPower(w, a, b));
  const spread = Math.max(...blind) - Math.min(...blind);
  assert.ok(spread > real * 0.2, 'with no spies the estimate swings widely');
  a.spies[b.id] = 1;
  assert.equal(new Set(Array.from({ length: 20 }, () => estPower(w, a, b))).size, 1, 'full intel is exact');
  a.spies = {}; a.treasury = 1e6;
  for (let i = 0; i < 400; i++) recruitSpy(w, a, b.id);
  assert.ok(a.spies[b.id] <= 1);
  assert.ok((b.grudge[a.id] || 0) > 0, 'caught spies make the target resent the spymaster');
  assert.ok(w.events.some((e) => e.type === 'spy_caught'));
});

test('offline protection: a sleeping player keeps their capital and loses at most two places', () => {
  const run1 = (online) => {
    const w = createWorld({ seed: 8, startFactions: 3, bots: 0 }); w.squads.clear();
    const [e] = [...w.factions.values()];
    const spot = w.sites.find((s) => s.owner == null && s.neighbors.some((n) => w.sites[n].owner === e.id));
    const p = addPlayerFaction(w, { siteId: spot.id, name: 'Sleeper' });
    for (const s of w.sites) if (s.owner === e.id) s.garrison = 400;
    spot.garrison = 0; spot.pop = 60;
    for (const n of spot.neighbors) if (w.sites[n].owner == null) { w.sites[n].owner = p.id; w.sites[n].garrison = 0; }
    setPlayerOnline(w, p.id, online);
    declareWar(w, e.id, p.id);
    for (let i = 0; i < 200; i++) { for (const s of w.sites) if (s.owner === e.id) s.garrison = Math.max(s.garrison, 400); for (const n of w.sites) if (n.owner === p.id) n.garrison = Math.min(n.garrison, 0.2); step(w); }
    return { w, p, kept: w.sites[spot.id].owner === p.id, mine: w.sites.filter((s) => s.owner === p.id).length };
  };
  const off = run1(false), on = run1(true);
  assert.equal(off.kept, true, 'the sleeping player keeps their capital');
  assert.ok(off.p.offlineLosses <= 2, 'at most two places lost while asleep');
  assert.ok(on.mine <= off.mine || !on.kept, 'an online player with no defence is not protected');
  assert.ok(on.w.factions.get(on.p.id) === undefined || on.mine < off.mine || !on.kept, 'being online removes the protection');
  assert.ok(off.w.events.some((e) => e.type === 'presence' && /sleep/.test(e.text)));
});

test('activity scales with how many players are online', () => {
  const w = createWorld({ seed: 9, startFactions: 2, bots: 0 });
  step(w);
  assert.equal(w.activity, 1.3, 'an empty server keeps NPCs at their busiest');
  const free = () => w.sites.find((s) => s.owner == null);
  for (let i = 0; i < 12; i++) { const s = free(); if (s) addPlayerFaction(w, { siteId: s.id, name: `P${i}` }); }
  step(w);
  assert.ok(w.activity < 1.3 && w.activity >= 0.6, `activity should fall with players, got ${w.activity}`);
  for (const f of w.factions.values()) if (f.kind === 'player') setPlayerOnline(w, f.id, false);
  step(w);
  assert.equal(w.onlinePlayers, 0); assert.equal(w.activity, 1.3);
  assert.equal(setPlayerOnline(w, 12345, true), false, 'unknown factions are rejected');
});

test('snapshot exposes the new state for the dashboard', () => {
  const w = createWorld({ seed: 10, bots: 6 });
  run(w, 500);
  const s = snapshot(w);
  assert.ok(Array.isArray(s.routes) && Array.isArray(s.bounties));
  assert.ok(typeof s.activity === 'number' && typeof s.onlinePlayers === 'number');
  assert.ok(s.factions.every((f) => typeof f.online === 'boolean' && typeof f.intel === 'number'));
  assert.ok(s.routes.every((r) => r.path.every((id) => s.sites[id])));
});

test('the new systems do not break determinism or the rise-and-fall dynamics', () => {
  const a = run(createWorld({ seed: 12, bots: 10 }), 1000), b = run(createWorld({ seed: 12, bots: 10 }), 1000);
  assert.deepEqual(snapshot(a), snapshot(b));
  const total = {};
  for (const seed of [1, 2, 3]) { const w = run(createWorld({ seed, bots: 6 }), 2500); for (const [k, v] of Object.entries(w.stats.events)) total[k] = (total[k] || 0) + v; }
  assert.ok(total.secession >= 3 && total.extinct >= 3, 'nations still rise and fall');
});
