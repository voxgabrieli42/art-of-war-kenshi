import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, step, snapshot, declareWar, makePeace, releaseVassal, lordOf, addPlayerFaction } from '../src/sim.js';
import { serialize, deserialize } from '../src/persist.js';

const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
function duel(seed = 1) {
  const w = createWorld({ seed, startFactions: 2, bots: 0 }); w.squads.clear();
  const [a, b] = [...w.factions.values()];
  for (const f of [a, b]) { f.ai = false; f.treasury = 1000; }
  return { w, a, b };
}
const warWith = (w, a, b, sa, sb, extra = {}) => { declareWar(w, a.id, b.id, extra); const war = w.wars.get(key(a.id, b.id)); war.score = { [a.id]: sa, [b.id]: sb }; return war; };

test('a war records its reason and score, and a greedy war costs the aggressor goodwill', () => {
  const { w, a, b } = duel(1);
  const c0 = a.cohesion; declareWar(w, a.id, b.id, { reason: 'conquest' });
  assert.equal(a.cohesion, c0 - 2); assert.equal(w.wars.get(key(a.id, b.id)).reason, 'conquest');
  assert.deepEqual(w.wars.get(key(a.id, b.id)).score, { [a.id]: 0, [b.id]: 0 });
  const d = duel(2); const c1 = d.a.cohesion; declareWar(d.w, d.a.id, d.b.id, { reason: 'revenge' });
  assert.equal(d.a.cohesion, c1, 'a war of revenge is not penalised');
  assert.match(d.w.events.at(-1).text, /avenge/); assert.match(w.events.at(-1).text, /seize its lands/);
});

test('conquering places raises the war score of the conqueror', () => {
  let proved = false, tried = 0;
  for (let seed = 1; seed <= 40 && !proved; seed++) {
    const { w, a, b } = duel(seed);
    const border = w.sites.some((s) => s.owner === a.id && s.neighbors.some((n) => w.sites[n].owner === b.id));
    if (!border) continue; // the two realms must actually touch
    tried++;
    declareWar(w, a.id, b.id);
    for (let i = 0; i < 80; i++) {
      for (const s of w.sites) { if (s.owner === a.id) s.garrison = Math.max(s.garrison, 400); if (s.owner === b.id) s.garrison = Math.min(s.garrison, 0.1); }
      step(w); const war = w.wars.get(key(a.id, b.id)); if (!war) break; if (war.score[a.id] >= 2) { proved = true; break; }
    }
  }
  assert.ok(tried > 0, 'found neighbouring realms to test'); assert.ok(proved, 'taking a place should score for the attacker');
});

test('peace terms scale with the war score: nothing, tribute, or vassalage', () => {
  // Close war: white peace.
  let d = duel(3); warWith(d.w, d.a, d.b, 1, 0); makePeace(d.w, d.a.id, d.b.id);
  assert.equal(d.w.vassals.size, 0); assert.ok(!d.w.events.some((e) => e.type === 'tribute'));
  // Clear win: tribute of at most 20% of the loser's gold (cap 400).
  d = duel(4); d.b.treasury = 1500; const win0 = d.a.treasury; warWith(d.w, d.a, d.b, 3, 0); makePeace(d.w, d.a.id, d.b.id);
  const ev = d.w.events.find((e) => e.type === 'tribute'); assert.ok(ev, 'tribute demanded');
  assert.equal(d.a.treasury, win0 + 300); assert.equal(d.b.treasury, 1200); assert.match(ev.text, /300 gold/);
  // Crushing win: sometimes vassalage, sometimes tribute, depending on the roll.
  const outcomes = { vassal: 0, tribute: 0 };
  for (let seed = 1; seed <= 40; seed++) { const x = duel(seed); warWith(x.w, x.a, x.b, 8, 0); makePeace(x.w, x.a.id, x.b.id); if (x.w.vassals.has(x.b.id)) outcomes.vassal++; else if (x.w.events.some((e) => e.type === 'tribute')) outcomes.tribute++; }
  assert.ok(outcomes.vassal > 8 && outcomes.tribute > 5, `both outcomes should occur: ${JSON.stringify(outcomes)}`);
  // The loser is the one with the lower score, whoever declared.
  const y = duel(5); warWith(y.w, y.a, y.b, 0, 9); for (let i = 0; i < 30; i++) { const z = duel(10 + i); warWith(z.w, z.a, z.b, 0, 9); makePeace(z.w, z.a.id, z.b.id); if (z.w.vassals.size) { assert.equal(lordOf(z.w, z.a.id), z.b.id); break; } }
});

test('civil wars and human players are never forced into terms', () => {
  const c = duel(6); warWith(c.w, c.a, c.b, 9, 0, { civil: true }); makePeace(c.w, c.a.id, c.b.id);
  assert.equal(c.w.vassals.size, 0); assert.ok(!c.w.events.some((e) => e.type === 'tribute'));
  const w = createWorld({ seed: 7, startFactions: 2, bots: 0 }); w.squads.clear();
  const [npc] = [...w.factions.values()]; const spot = w.sites.find((s) => s.owner == null);
  const human = addPlayerFaction(w, { siteId: spot.id, name: 'Human' }); human.treasury = 900;
  declareWar(w, npc.id, human.id); w.wars.get(key(npc.id, human.id)).score = { [npc.id]: 9, [human.id]: 0 };
  makePeace(w, npc.id, human.id);
  assert.equal(w.vassals.size, 0); assert.equal(human.treasury, 900, 'no tribute taken from a human');
});

test('vassals pay tribute every day, resent it, and are freed when the term ends', () => {
  const ctrl = duel(8), vas = duel(8);
  vas.w.vassals.set(vas.b.id, { lord: vas.a.id, since: 0, until: 5 });
  step(ctrl.w); step(vas.w);
  assert.ok(Math.abs((ctrl.b.cohesion - vas.b.cohesion) - 0.04) < 0.01, `resentment of 0.04 a day (diff ${(ctrl.b.cohesion - vas.b.cohesion).toFixed(3)})`);
  assert.ok(vas.a.treasury > ctrl.a.treasury, 'the lord is paid');
  assert.ok(vas.b.treasury < ctrl.b.treasury, 'and the vassal pays');
  assert.equal(vas.w.vassals.has(vas.b.id), true);
  for (let i = 0; i < 6; i++) step(vas.w);
  assert.equal(vas.w.vassals.has(vas.b.id), false, 'freed after the term');
  assert.ok(vas.w.events.some((e) => e.type === 'vassal' && /free again/.test(e.text)));
});

test('a lord can release a vassal, nobody else can, and a dead lord frees them', () => {
  const { w, a, b } = duel(9);
  w.vassals.set(b.id, { lord: a.id, since: 0, until: 999 });
  assert.equal(releaseVassal(w, b.id, a.id), false); assert.equal(releaseVassal(w, a.id, 999), false);
  assert.equal(releaseVassal(w, a.id, b.id), true); assert.equal(w.vassals.size, 0);
  w.vassals.set(b.id, { lord: a.id, since: 0, until: 999 });
  for (const s of w.sites) if (s.owner === a.id) s.owner = null;
  run(w, 3);
  assert.equal(w.vassals.size, 0, 'a destroyed lord leaves no vassals behind');
});

test('a weak lord faces revolt: the vassal rises in a war of liberation', () => {
  let proved = false;
  for (const seed of [1, 2, 3, 4, 5]) {
    const { w, a, b } = duel(seed);
    w.vassals.set(b.id, { lord: a.id, since: 0, until: 9999 });
    for (let i = 0; i < 600 && w.vassals.size; i++) { a.cohesion = 20; b.cohesion = 80; step(w); }
    if (!w.vassals.size && w.wars.has(key(a.id, b.id))) { assert.match(w.events.filter((e) => e.type === 'civil_war').at(-1).text, /yoke/); proved = true; break; }
  }
  assert.ok(proved, 'a strong vassal should revolt against a failing lord');
});

test('vassals fight for their lord and the AI never attacks its own lord or vassal', () => {
  let oaths = 0, betrayals = 0, worlds = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = createWorld({ seed, bots: 6 }); worlds++;
    for (let i = 0; i < 1800; i++) {
      step(w);
      for (const [vid, v] of w.vassals) if (w.wars.has(key(vid, v.lord)) && w.wars.get(key(vid, v.lord)).reason !== 'liberation' && !w.wars.get(key(vid, v.lord)).civil) betrayals++;
    }
    oaths += w.events.filter((e) => e.type === 'war' && /oath to their lord/.test(e.text)).length;
  }
  assert.ok(oaths >= 1, `vassals should answer the call to arms (saw ${oaths} across ${worlds} worlds)`);
  assert.equal(betrayals, 0, 'no ordinary war between a vassal and its lord');
});

test('treaties survive a save and are visible in the snapshot', () => {
  const { w, a, b } = duel(10); warWith(w, a, b, 3, 0); w.vassals.set(b.id, { lord: a.id, since: 3, until: 300 });
  const s = snapshot(w);
  assert.deepEqual(s.vassals, [{ vassal: b.id, lord: a.id, until: 300 }]);
  assert.equal(s.wars[0].reason, 'conquest'); assert.equal(s.wars[0].score[a.id], 3);
  const r = deserialize(serialize(w));
  assert.ok(r.vassals instanceof Map && r.vassals.get(b.id).lord === a.id);
  assert.deepEqual(snapshot(r), s);
});

test('declareWar refuses a war between a vassal and its lord unless it is a liberation', () => {
  const { w, a, b } = duel(11);
  w.vassals.set(b.id, { lord: a.id, since: 0, until: 999 });
  assert.equal(declareWar(w, a.id, b.id), false); assert.equal(declareWar(w, b.id, a.id, { reason: 'defence' }), false);
  assert.equal(w.wars.size, 0);
  assert.equal(declareWar(w, b.id, a.id, { reason: 'liberation' }), true);
});
