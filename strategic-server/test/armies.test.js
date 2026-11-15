import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, step, snapshot, declareWar, issueOrder, raiseArmy, marchArmy, retreatArmy, disbandArmy, armiesOf, maxArmies, seasonOf, rulerOf } from '../src/sim.js';
import { hopCost, stepArmies } from '../src/armies.js';
import { getMods } from '../src/hierarchy.js';
import { serialize, deserialize } from '../src/persist.js';

const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// Two neighbouring AI-free nations at war, so every move is ours. Returns a place of each across the border.
function front(startSeed = 1) {
  for (let seed = startSeed; seed < startSeed + 60; seed++) {
    const w = createWorld({ seed, startFactions: 2, bots: 0 }); w.squads.clear();
    const [a, b] = [...w.factions.values()];
    for (const f of [a, b]) { f.ai = false; f.treasury = 5000; }
    for (const s of w.sites) for (const n of s.neighbors) if (s.owner === a.id && w.sites[n].owner === b.id) {
      declareWar(w, a.id, b.id);
      return { w, a, b, from: s, target: w.sites[n] };
    }
  }
  throw new Error('no bordering nations found');
}
const wipeSkirmish = (w) => { for (const s of w.sites) if (s.owner != null) s.garrison = Math.min(s.garrison, 0.3); };
const mkGeneral = (f, rank = 'marshal', skill = 1) => { const m = f.members.find((x) => x.rank !== 'ruler'); m.rank = rank; m.skill = skill; m.loyalty = 90; return m; };

test('raising an army: validation, cost, limits and the choice of general', () => {
  const { w, a, b, from } = front();
  from.garrison = 100;
  assert.equal(raiseArmy(w, 999, { from: from.id }).ok, false);
  assert.match(raiseArmy(w, a.id, { from: 99999 }).reason, /places/);
  assert.match(raiseArmy(w, b.id, { from: from.id }).reason, /places/);
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 3 }).reason, /few/);
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 95 }).reason, /spare/);
  a.treasury = 10; assert.match(raiseArmy(w, a.id, { from: from.id, troops: 50 }).reason, /gold/); a.treasury = 5000;
  const marshal = mkGeneral(a, 'marshal');
  const t = a.treasury;
  const r = raiseArmy(w, a.id, { from: from.id, troops: 50 });
  assert.equal(r.ok, true, r.reason);
  assert.equal(from.garrison, 50, 'the troops leave the garrison'); assert.equal(a.treasury, t - 100, 'equipping costs 2 gold each');
  assert.equal(w.armies.get(r.army).general, marshal.id, 'the marshal leads by default');
  assert.equal(raiseArmy(w, a.id, { from: from.id, troops: 5, general: marshal.id }).ok, false, 'a general leads one army at a time or the limit applies');
  assert.ok(w.events.some((e) => e.type === 'army_raised' && e.text.includes(marshal.name)));
});

test('the number of armies is limited by the size of the realm', () => {
  const { w, a, from } = front();
  from.garrison = 1000; const cap = maxArmies(w, a); assert.ok(cap >= 1);
  let ok = 0; for (let i = 0; i < cap + 3; i++) if (raiseArmy(w, a.id, { from: from.id, troops: 10 }).ok) ok++;
  assert.equal(ok, cap); assert.equal(armiesOf(w, a.id).length, cap);
});

test('generals must be capable, free and not jailed', () => {
  const { w, a, from } = front(); from.garrison = 200;
  const ms = a.members.filter((m) => m.rank !== 'ruler'); assert.ok(ms.length >= 2);
  ms[0].rank = 'recruit';
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 20, general: ms[0].id }).reason, /cannot lead/);
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 20, general: rulerOf(a).id }).reason, /cannot lead/);
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 20, general: 424242 }).reason, /unknown general/);
  ms[1].rank = 'officer'; ms[1].jail = { until: 1e9, offence: 'x' };
  assert.match(raiseArmy(w, a.id, { from: from.id, troops: 20, general: ms[1].id }).reason, /cannot lead/);
  ms[1].jail = null; assert.equal(raiseArmy(w, a.id, { from: from.id, troops: 20, general: ms[1].id }).ok, true);
});

test('marching takes days that depend on terrain and season, and respects who owns the land', () => {
  const { w, a, from, target } = front();
  from.garrison = 200; const r = raiseArmy(w, a.id, { from: from.id, troops: 60 }); const army = w.armies.get(r.army);
  assert.equal(marchArmy(w, 999, target.id).ok, false); assert.equal(marchArmy(w, army.id, 99999).ok, false); assert.equal(marchArmy(w, army.id, from.id).ok, false);
  const summer = (() => { w.tick = 100; return hopCost(w, from.id, target.id); })();
  const winter = (() => { w.tick = 300; return hopCost(w, from.id, target.id); })();
  assert.equal(seasonOf(100), 'summer'); assert.equal(seasonOf(300), 'winter');
  assert.ok(winter >= summer, 'winter is no faster than summer');
  let slower = 0; for (const s of w.sites) for (const n of s.neighbors) { w.tick = 100; const x = hopCost(w, s.id, n); w.tick = 300; if (hopCost(w, s.id, n) > x) slower++; }
  assert.ok(slower > 10, 'many routes really are slower in winter');
  w.tick = 100;
  const m = marchArmy(w, army.id, target.id);
  assert.equal(m.ok, true); assert.equal(army.mission, 'attack', 'marching on an enemy place is an attack');
  assert.ok(m.days >= 1);
  // Land belonging to a nation we are not at war with, and not allied to, bars the way.
  const w3 = createWorld({ seed: w.seed, startFactions: 3, bots: 0 }); w3.squads.clear();
  const [x, y, z] = [...w3.factions.values()]; for (const f of [x, y, z]) { f.ai = false; f.treasury = 5000; }
  const zSite = w3.sites.find((s) => s.owner === z.id), xSite = w3.sites.find((s) => s.owner === x.id); xSite.garrison = 200;
  const ar = w3.armies.get(raiseArmy(w3, x.id, { from: xSite.id, troops: 50 }).army);
  assert.match(marchArmy(w3, ar.id, zSite.id).reason, /passable/, 'a neutral nation\'s land is closed to us');
  declareWar(w3, x.id, z.id); assert.equal(marchArmy(w3, ar.id, zSite.id).ok, true, 'but open once we are at war with it');
});

test('an army reaches an enemy place, lays siege to it and takes it, earning the war score', () => {
  const { w, a, b, from, target } = front();
  from.garrison = 300; target.garrison = 0; target.pop = 20;
  const r = raiseArmy(w, a.id, { from: from.id, troops: 200 }); const army = w.armies.get(r.army);
  const m = marchArmy(w, army.id, target.id); assert.ok(m.ok);
  let arrived = false, took = false;
  for (let i = 0; i < 60; i++) { wipeSkirmish(w); if (w.sites[from.id].owner === a.id) from.garrison = 0.3; target.owner === b.id && (target.garrison = Math.min(target.garrison, 0.4)); step(w); if (w.events.some((e) => e.type === 'army_arrived')) arrived = true; if (target.owner === a.id) { took = true; break; } }
  assert.ok(arrived, 'the arrival was reported'); assert.ok(took, 'the place fell to the army');
  const war = w.wars.get(key(a.id, b.id)); assert.ok(!war || war.score[a.id] >= 2, 'taking a place scores');
  assert.ok(w.events.some((e) => e.type === 'captured' && e.site === target.id));
});

test('walls and forts make a siege far costlier for the attacker', () => {
  // Isolate the siege: the army starts at the gates and only the army step runs, so nothing else differs between trials.
  const lostIn = (seed, works) => {
    const { w, a, from, target } = front(seed);
    from.garrison = 400; target.garrison = 80; target.pop = 100; target.buildings.wall = works; target.buildings.fort = works;
    const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 300 }).army); const start = army.troops;
    army.site = target.id;
    for (let i = 0; i < 12 && w.armies.has(army.id) && target.owner !== a.id; i++) stepArmies(w);
    return start - (w.armies.get(army.id)?.troops ?? 0);
  };
  let worse = 0, open = 0, fort = 0;
  for (const seed of [1, 4, 8, 12, 16, 20]) { const o = lostIn(seed, 0), f = lostIn(seed, 3); open += o; fort += f; if (f > o) worse++; }
  assert.equal(worse, 6, 'in every trial the fortified place cost the besieger more men');
  assert.ok(fort > open * 1.3, `fortifications should cost much more (${fort.toFixed(0)} vs ${open.toFixed(0)} men)`);
});

test('a siege round costs the besieger exactly the defenders\' blows plus a toll for each wall and fort', () => {
  const lossWith = (wall, fort) => {
    const { w, a, b, from, target } = front(2);
    w.rng.range = () => 1; // fix the dice so the loss can be computed exactly
    from.garrison = 500; target.garrison = 300; target.pop = 100; target.buildings.wall = wall; target.buildings.fort = fort;
    const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 400 }).army); army.site = target.id;
    const T = army.troops, works = 1 + 0.35 * wall + 0.6 * fort;
    const D = (target.garrison + target.pop * 0.02) * target.defense * works * getMods(b).defense;
    stepArmies(w);
    return { lost: T - army.troops, blows: D * 0.1, toll: T * 0.008 * (wall + fort) };
  };
  for (const [wall, fort] of [[0, 0], [2, 0], [0, 2], [3, 1]]) {
    const r = lossWith(wall, fort);
    assert.ok(Math.abs(r.lost - (r.blows + r.toll)) < 1e-6, `wall ${wall}, fort ${fort}: lost ${r.lost.toFixed(4)} should be blows ${r.blows.toFixed(4)} + toll ${r.toll.toFixed(4)}`);
    if (wall + fort > 0) assert.ok(r.toll > 0);
  }
});

test('armies live off supply: it drains abroad, attrition follows, and it refills at home', () => {
  const { w, a, from } = front(); from.garrison = 200;
  const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 100 }).army);
  const foreign = w.sites.find((s) => s.owner == null);
  army.site = foreign.id; army.supply = 3; const t0 = army.troops;
  for (let i = 0; i < 3; i++) step(w);
  assert.ok(army.supply <= 0.5, `supply runs out abroad (${army.supply})`);
  const m0 = army.morale; step(w); step(w);
  assert.ok(army.troops < t0, 'starvation kills'); assert.ok(army.morale < m0 + 0.1, 'and shakes morale');
  army.site = from.id; const s0 = army.supply; step(w);
  assert.ok(army.supply > s0, 'supply is restored on home soil');
});

test('winter attrition is harsher than summer when supply has failed', () => {
  const lossIn = (tick) => {
    const { w, a, from } = front(); from.garrison = 500; w.tick = tick;
    const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 300 }).army);
    army.site = w.sites.find((s) => s.owner == null).id; army.supply = 0; army.morale = 100; const t0 = army.troops;
    for (let i = 0; i < 10; i++) { army.supply = 0; step(w); }
    return t0 - army.troops;
  };
  assert.ok(lossIn(290) > lossIn(100), 'a winter campaign without supply loses more men');
});

test('two armies of warring nations fight a field battle; the stronger one wins', () => {
  const { w, a, b, from, target } = front();
  from.garrison = 400; target.garrison = 400;
  const A = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 300 }).army), B = w.armies.get(raiseArmy(w, b.id, { from: target.id, troops: 100 }).army);
  B.site = from.id; B.supply = 20; // the weaker force wanders onto the stronger one
  const [a0, b0] = [A.troops, B.troops];
  for (let i = 0; i < 6; i++) { wipeSkirmish(w); step(w); }
  assert.ok(w.events.some((e) => e.type === 'army_battle'), 'the clash was reported');
  const a1 = w.armies.get(A.id)?.troops ?? 0, b1 = w.armies.get(B.id)?.troops ?? 0;
  assert.ok(a0 - a1 < b0 - b1 || b1 === 0, `the bigger army loses less than the smaller (A -${(a0 - a1).toFixed(0)}, B -${(b0 - b1).toFixed(0)})`);
});

test('a broken army flees home, loses men, and its general may be lost', () => {
  let generalsLost = 0, fled = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const { w, a, from } = front(seed); from.garrison = 300; mkGeneral(a, 'marshal');
    const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 100 }).army); const gid = army.general;
    army.site = w.sites.find((s) => s.owner == null)?.id ?? army.site; army.morale = 5; const t0 = army.troops;
    step(w);
    const x = w.armies.get(army.id);
    if (x) { fled++; assert.equal(x.mission, 'return'); assert.ok(x.troops < t0); assert.ok(x.morale >= 25); }
    if (!a.members.some((m) => m.id === gid)) generalsLost++;
  }
  assert.ok(fled > 20, `broken armies retreat (${fled})`); assert.ok(generalsLost >= 3 && generalsLost < 25, `a general is sometimes lost in the rout (${generalsLost}/40)`);
});

test('disbanding returns soldiers to a home garrison, but not abroad', () => {
  const { w, a, from } = front(); from.garrison = 200;
  const A = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 100 }).army);
  const g0 = from.garrison; const r = disbandArmy(w, A.id);
  assert.equal(r.ok, true); assert.equal(from.garrison, g0 + 100); assert.equal(w.armies.size, 0);
  const B = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 50 }).army); B.site = w.sites.find((s) => s.owner == null).id;
  assert.equal(disbandArmy(w, B.id).returned, 0); assert.equal(disbandArmy(w, 12345).ok, false);
  assert.equal(retreatArmy(w, 12345).ok, false);
});

test('armies cost upkeep every day, exactly 0.05 gold per soldier', () => {
  const { w, a, from } = front(); from.garrison = 400;
  const army = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: 200 }).army);
  const t = a.treasury, troops = army.troops;
  stepArmies(w); // the army step alone: nothing else touches the treasury
  assert.equal(Number((t - a.treasury).toFixed(6)), Number((troops * 0.05).toFixed(6)));
  a.treasury = -50; const m = army.morale; const n = army.troops; stepArmies(w);
  assert.ok(army.morale < m && army.troops < n, 'an army that cannot be paid loses morale and deserts');
});

test('army orders follow the chain of command through issueOrder', () => {
  const { w, a, from, target } = front(); from.garrison = 300;
  const [m1, m2] = a.members.filter((m) => m.rank !== 'ruler'); m1.rank = 'marshal'; m2.rank = 'steward';
  assert.match(issueOrder(w, a.id, { type: 'raise_army', actor: m2.id, from: from.id, amount: 50 }).reason, /ruler or a marshal/);
  const ok = issueOrder(w, a.id, { type: 'raise_army', actor: m1.id, from: from.id, amount: 50 });
  assert.equal(ok.ok, true, ok.reason);
  const id = ok.army;
  assert.equal(issueOrder(w, a.id, { type: 'march_army', army: id, to: target.id }).ok, true);
  assert.equal(w.armies.get(id).mission, 'attack');
  assert.equal(issueOrder(w, a.id, { type: 'march_army', army: 9999, to: target.id }).ok, false);
  assert.equal(issueOrder(w, a.id, { type: 'retreat_army', army: id }).ok, true); assert.equal(w.armies.get(id).mission, 'return');
  assert.equal(issueOrder(w, a.id, { type: 'disband_army', army: id }).ok, true); assert.equal(w.armies.size, 0);
  const other = front(5); other.from.garrison = 300; const oid = raiseArmy(other.w, other.a.id, { from: other.from.id, troops: 50 }).army;
  assert.match(issueOrder(w, a.id, { type: 'disband_army', army: oid }).reason, /not one of your/);
});

test('the AI commands armies: raises, marches, besieges and conquers across many worlds', () => {
  const tot = {}; let best = 0;
  for (const seed of [1, 2, 3, 4]) {
    const w = createWorld({ seed, bots: 6 });
    for (let i = 0; i < 1500; i++) {
      step(w);
      if (i % 100 === 0) for (const a of w.armies.values()) {
        assert.ok(w.factions.has(a.faction), 'an army always belongs to a living nation'); assert.ok(Number.isFinite(a.troops) && a.troops >= 3);
        assert.ok(a.morale >= 0 && a.morale <= 100 && a.supply <= 20); assert.ok(w.sites[a.site]);
      }
      best = Math.max(best, w.armies.size);
    }
    for (const [k, v] of Object.entries(w.stats.events)) tot[k] = (tot[k] || 0) + v;
    const gens = new Map(); for (const a of w.armies.values()) if (a.general != null) { const k = `${a.faction}:${a.general}`; assert.ok(!gens.has(k), 'one general, one army'); gens.set(k, 1); }
  }
  assert.ok(tot.army_raised > 50 && tot.army_arrived > 20, `armies campaign (raised ${tot.army_raised}, sieges ${tot.army_arrived})`);
  assert.ok(tot.army_battle >= 1, 'armies meet in battle'); assert.ok(best >= 3, 'several armies take the field at once');
  assert.ok(tot.secession >= 3 && tot.extinct >= 3, 'nations still rise and fall');
});

test('armies and seasons appear in the snapshot and survive a save', () => {
  const w = createWorld({ seed: 2, bots: 4 }); run(w, 500);
  const s = snapshot(w); assert.ok(['spring', 'summer', 'autumn', 'winter'].includes(s.season)); assert.ok(Array.isArray(s.armies));
  if (s.armies.length) assert.ok(s.armies.every((a) => a.troops > 0 && typeof a.mission === 'string' && s.sites[a.site]));
  const r = deserialize(serialize(w)); assert.ok(r.armies instanceof Map); assert.deepEqual(snapshot(r), s);
  run(w, 300); run(r, 300); assert.deepEqual(snapshot(r), snapshot(w), 'an army campaign resumes identically after a restart');
});
