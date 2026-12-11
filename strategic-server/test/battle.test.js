import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, declareWar, issueOrder, raiseArmy, retreatArmy, disbandArmy, rulerOf } from '../src/sim.js';
import { stepArmies } from '../src/armies.js';
import { addMember } from '../src/hierarchy.js';
import { battleAt, cleanKit, kitEffect, CAUSES, battlesShown } from '../src/battle.js';
import { unitsOf, trainOf } from '../src/units.js';
import { realmOf } from '../src/realm.js';
import { mapDocument } from '../src/mapapi.js';
import { cleanOrder } from '../src/bridge.js';
import { serialize, deserialize } from '../src/persist.js';

// Two neighbouring nations at war, as in armies.test.js. ai: whether nobody plays them.
function front(seed0 = 1, ai = false) {
  for (let seed = seed0; seed < seed0 + 60; seed++) {
    const w = createWorld({ seed, startFactions: 2, bots: 0 }); w.squads.clear();
    const [a, b] = [...w.factions.values()];
    for (const f of [a, b]) { f.ai = ai; f.treasury = 9000; }
    for (const s of w.sites) for (const n of s.neighbors) if (s.owner === a.id && w.sites[n].owner === b.id) { declareWar(w, a.id, b.id); return { w, a, b, from: s, target: w.sites[n] }; }
  }
  throw new Error('no bordering nations found');
}
const general = (w, f, skill = 0.6) => Object.assign(addMember(w, f, { rank: 'marshal', site: f.capital, loyalty: 90 }), { skill });
const day = (w) => { stepArmies(w); w.tick++; };
// Army A of the first nation meets army B of the second at A's border place.
function clash({ seed = 1, ai = false, ga = null, gb = null, na = 200, nb = 160, a: ka = {}, b: kb = {} } = {}) {
  const t = front(seed, ai), { w, a, b, from, target } = t; from.garrison = na * 2; target.garrison = nb * 2;
  const A = w.armies.get(raiseArmy(w, a.id, { from: from.id, troops: na, general: ga ? general(w, a, ga).id : undefined, ...ka }).army);
  const B = w.armies.get(raiseArmy(w, b.id, { from: target.id, troops: nb, general: gb ? general(w, b, gb).id : undefined, ...kb }).army);
  if (!ga) A.general = null; if (!gb) B.general = null; B.site = from.id; B.supply = 20;
  return { ...t, A, B };
}
const totalDead = (s) => Object.values(s.dead).reduce((x, y) => x + y, 0);

test('two led armies: they parley, players get days for their orders, then they fight; the end is written down', () => {
  const { w, a, b, A, B, from } = clash({ ga: 0.6, gb: 0.6 }); const m0 = A.morale, t0 = [A.troops, B.troops];
  day(w); const bt = battleAt(w, from.id); assert.ok(bt); assert.equal(bt.stage, 'parley'); assert.equal(A.morale, m0 + 3, 'the troops chant');
  assert.ok(w.events.some((e) => e.type === 'parley')); assert.deepEqual([bt.sides[0].faction, bt.sides[1].faction], [b.id, a.id], 'the army that came is the attacker');
  day(w); assert.equal(bt.stage, 'orders', 'a player commands: time to give orders');
  while (bt.stage !== 'fight') { assert.deepEqual([A.troops, B.troops], t0, 'nobody is hurt before the fight'); day(w); }
  for (let i = 0; i < 80 && !bt.result; i++) day(w);
  assert.ok(bt.result, 'the battle ended'); assert.ok(w.events.some((e) => e.type === 'battle_end'));
  for (const s of bt.sides) for (const c of Object.keys(s.dead)) assert.ok(CAUSES.includes(c) && s.dead[c] >= 0);
  assert.ok(totalDead(bt.sides[0]) + totalDead(bt.sides[1]) > 5 && bt.sides[0].wounded + bt.sides[1].wounded > 1, 'dead by cause, and wounded');
  const shown = mapDocument(w).battles.find((x) => x.id === bt.id); assert.equal(shown.name, `Battle of ${from.name}`); assert.equal(shown.result.winner, bt.result.winner);
  assert.equal(realmOf(w, a, rulerOf(a)).battles[0].id, bt.id); assert.ok(!JSON.stringify(shown).includes('NaN'));
});

test('without leaders or players the fight begins at once, as it always did', () => {
  const { w, A, B, from } = clash({ ai: true }); const t0 = A.troops + B.troops;
  day(w); assert.equal(battleAt(w, from.id).stage, 'fight'); assert.ok(A.troops + B.troops < t0);
});

test('equipment: checked, paid for, and it changes a siege', () => {
  assert.match(cleanKit({ elephants: 5 }, 100).err, /at most 2 elephants/); assert.match(cleanKit({ cannons: 1 }, 100).err, /unknown/); assert.match(cleanKit({ ladders: -1 }, 100).err, /bad amount/);
  assert.deepEqual(cleanKit({ ladders: 10, medicine: true, dogs: 0 }, 100), { kit: { ladders: 10, medicine: 1 }, cost: 70 });
  assert.equal(kitEffect({ troops: 100 }).attack, 1, 'nothing taken along changes nothing');
  const { w, a, from } = front(3); from.garrison = 400; const before = a.treasury;
  const r = raiseArmy(w, a.id, { from: from.id, troops: 100, kit: { trebuchets: 2, fire_arrows: true } }); assert.ok(r.ok, r.reason); assert.equal(before - a.treasury, 200 + 120 + 50);
  assert.equal(raiseArmy(w, a.id, { from: from.id, troops: 60, kit: { trebuchets: 9 } }).ok, false);
  const lost = (seed, kit) => { const t = front(seed); t.from.garrison = 600; Object.assign(t.target, { garrison: 80, pop: 100 }); t.target.buildings.wall = 3; t.target.buildings.fort = 2;
    const A = t.w.armies.get(raiseArmy(t.w, t.a.id, { from: t.from.id, troops: 300, kit }).army); A.site = t.target.id; const t0 = A.troops; for (let i = 0; i < 10 && t.w.armies.has(A.id) && t.target.owner !== t.a.id; i++) day(t.w); return t0 - (t.w.armies.get(A.id)?.troops ?? 0) - (t.w.armies.get(A.id)?.wounded ?? 0) * 0; };
  let better = 0; for (const seed of [1, 4, 8, 12]) if (lost(seed, { ladders: 70, trebuchets: 4 }) < lost(seed, null)) better++;
  assert.equal(better, 4, 'ladders and trebuchets make walls cost fewer men');
});

test('fear: recruits panic more than crack troops, and the law decides what happens to those who run', () => {
  const panics = { recruit: 0, crack: 0 }, by = { execute: 0, forgive: 0 }; let executed = 0, cameHome = 0;
  for (let seed = 1; seed <= 14; seed++) for (const law of ['execute', 'forgive']) {
    const { w, a, A, B } = clash({ seed, ai: true, na: 240, nb: 240, a: { levy: true } }); a.panicLaw = law; const home = w.sites[a.capital], g0 = home.garrison;
    for (const u of unitsOf(B)) u.train = 'crack'; assert.equal(trainOf(A, unitsOf(A)[0]), 'recruit');
    for (let i = 0; i < 12; i++) { A.morale = B.morale = 40; day(w); } const bt = [...w.battles.values()][0];
    panics.recruit += bt.sides.find((s) => s.faction === a.id).panics; panics.crack += bt.sides.find((s) => s.faction !== a.id).panics; by[law] += bt.sides.find((s) => s.faction === a.id).punished;
    if (law === 'execute') executed += bt.sides.find((s) => s.faction === a.id).dead.executed; else cameHome += home.garrison - g0;
  }
  assert.ok(panics.recruit > panics.crack * 2, `recruits ${panics.recruit}, crack troops ${panics.crack}`);
  assert.ok(executed > 0 && Math.abs(executed - by.execute) < 1e-6, 'under a harsh law the men who ran are executed');
  assert.ok(cameHome > 0, 'when they are forgiven, some come home');
});

test('a duel: the challenged side answers, the loser falls or is maimed, and honour decides if the terms are kept', () => {
  let kept = 0, broken = 0, fought = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const { w, a, b, A, B, from } = clash({ seed, ga: 0.95, gb: 0.6 }); b.archetype = seed % 2 ? 'builder' : 'opportunist';
    day(w); const bt = battleAt(w, from.id), ga = w.factions.get(a.id).members.find((m) => m.id === A.general);
    assert.equal(issueOrder(w, b.id, { type: 'duel', army: B.id, actor: ga.id }).ok, false, 'not another nation\'s army');
    const r = issueOrder(w, a.id, { type: 'duel', army: A.id, actor: ga.id }); if (!r.ok) { assert.match(r.reason, /already been offered/); continue; } // the other side challenged first
    assert.equal(bt.duel.answer, true, 'a general without a player answers at once');
    while (bt.stage !== 'fight') day(w); const d = bt.duel; if (d.answer !== 'fought') continue; fought++;
    const loser = bt.fallen.find((x) => x.id === d.loser); assert.ok(loser && loser.wounds.length >= 3); assert.equal(loser.state, d.fate === 'killed' ? 'dead' : 'maimed');
    const losing = d.loser === ga.id ? A : B; if (d.kept) { kept++; assert.equal(losing.mission, 'return', 'the loser\'s army withdraws'); } else { broken++; assert.ok(w.events.some((e) => e.type === 'terms_broken')); }
  }
  assert.ok(fought >= 10, `duels fought: ${fought}`); assert.ok(kept > 0 && broken > 0, `kept ${kept}, broken ${broken}`);
});

test('a war cry: a general gives it once, and it shakes the enemy', () => {
  const { w, a, A, B, from } = clash({ ga: 0.9, gb: 0.3 }); const g = w.factions.get(a.id).members.find((m) => m.id === A.general);
  assert.match(issueOrder(w, a.id, { type: 'war_cry', army: A.id, actor: g.id }).reason, /no fight/); day(w);
  const bt = battleAt(w, from.id); while (bt.stage !== 'fight') day(w);
  if (!bt.sides.find((s) => s.faction === a.id).cried) { const m = B.morale; assert.ok(issueOrder(w, a.id, { type: 'war_cry', army: A.id, actor: g.id }).ok); assert.ok(B.morale < m); }
  assert.equal(issueOrder(w, a.id, { type: 'war_cry', army: A.id, actor: g.id }).ok, false, 'only once');
});

test('the wounded: kept apart, they heal at home, and come back to the garrison when the army is disbanded', () => {
  const { w, a, A, from } = clash({ ai: true, na: 300, nb: 120 }); for (let i = 0; i < 4; i++) day(w);
  assert.ok(A.wounded > 0); const hurt = A.wounded, t = A.troops; w.armies.forEach((x) => { if (x.faction !== a.id) w.armies.delete(x.id); });
  day(w); assert.ok(A.wounded < hurt && A.troops > t, 'at home some go back to the ranks');
  const g0 = from.garrison, all = A.troops + A.wounded; disbandArmy(w, A.id); assert.ok(Math.abs(from.garrison - g0 - all) < 1e-6);
});

test('named people are hurt and fall with a cause; players are only carried off, and revived when the battle ends', () => {
  let named = 0, dead = 0;
  for (const [seed, na] of [[1, 200], [9, 180], [20, 240], [33, 210], [47, 190], [60, 230]]) { // different worlds and sizes
    const { w, a, b, A, B } = clash({ seed, ai: true, na, nb: 220 });
    for (const [f, x] of [[a, A], [b, B]]) { const ps = Array.from({ length: 8 }, () => addMember(w, f, { rank: 'member', site: f.capital, loyalty: 70 })); ps[0].kind = 'player'; unitsOf(x)[0].men = ps.map((m) => m.id); }
    for (let i = 0; i < 30 && ![...(w.battles?.values() ?? [])][0]?.result; i++) day(w);
    const bt = [...w.battles.values()][0]; for (const r of bt.fallen) { named++; assert.ok(r.wounds.every((x) => CAUSES.includes(x.type))); if (r.state === 'dead') { dead++; assert.ok(r.cause && r.died >= r.first); assert.ok(!w.factions.get(r.faction).members.some((m) => m.id === r.id)); } if (r.player) assert.notEqual(r.state, 'dead'); if (bt.result && r.player) assert.notEqual(r.state, 'down'); }
  }
  assert.ok(named > 0 && dead > 0, `hurt ${named}, fallen ${dead}`);
});

test('orders over the network keep only what is safe, and battles survive saving', () => {
  assert.deepEqual(cleanOrder({ type: 'raise_army', levy: true, kit: { ladders: 4, medicine: true, '__proto__x': 1, evil: 'x', ['a'.repeat(30)]: 1 } }), { type: 'raise_army', levy: true, kit: { ladders: 4, medicine: true } });
  const { w, from } = clash({ ga: 0.7, gb: 0.7 }); for (let i = 0; i < 7; i++) day(w);
  const copy = deserialize(serialize(w)); for (let i = 0; i < 10; i++) { day(w); day(copy); }
  assert.deepEqual(battlesShown(copy), battlesShown(w)); assert.ok(battleAt(copy, from.id) || [...copy.battles.values()][0].result);
});

test('a long world: battles begin and end, and none is left broken', () => {
  const w = run(createWorld({ seed: 5, startFactions: 8, bots: 4 }), 1500), all = [...(w.battles?.values() ?? [])];
  assert.ok(w.events.some((e) => e.type === 'battle_end') || all.some((b) => b.result), 'some battle ended');
  for (const b of all) { assert.ok(['parley', 'orders', 'fight', 'over'].includes(b.stage)); if (!b.result) assert.ok(w.tick - b.start < 600, 'no battle goes on for ever'); }
  for (const x of w.armies.values()) assert.ok(Number.isFinite(x.troops) && Number.isFinite(x.wounded ?? 0) && x.troops >= 0);
  assert.ok(!JSON.stringify(mapDocument(w).battles).includes('NaN'));
});
