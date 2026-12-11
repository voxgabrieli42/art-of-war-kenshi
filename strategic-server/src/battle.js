// Battles as events (docs/BATTLES.md): who fights over which place, the parley and the minutes for orders before the fight,
// duels and whether their terms are kept, war cries, fear and the law that punishes it, the equipment an army took along,
// the dead by cause, the named wounded and fallen, the wounded who recover at home, and how a battle ends.
// The blows themselves are still those of armies.js; this module decides when they fall and what follows them.
// Imports from sim.js, hierarchy.js and armies.js are used only inside functions (the modules import each other).
import { log, SN, clamp, key } from './sim.js';
import { memberOf } from './hierarchy.js';
import { retreatArmy } from './armies.js';
import { unitsOf, TRAINING, trainOf, TRAIN_LADDER } from './units.js';
import { personName } from './names.js';

const fail = (reason) => ({ ok: false, reason });
const R1 = (v) => Math.round(v * 10) / 10;

// ── what an army takes along (chosen when it is raised) ──
export const KIT = {
  ladders:     { price: 3,   most: (n) => Math.ceil(n / 4) },   // to climb walls
  trebuchets:  { price: 60,  most: () => 4 },                   // built from scrap, against walls and forts
  fire_arrows: { price: 0.5, most: () => 1, perMan: true },     // a stock for the archers; burns too
  medicine:    { price: 0.4, most: () => 1, perMan: true },     // medics and bandages: more wounded live
  dogs:        { price: 8,   most: (n) => Math.floor(n / 5),  power: 1 },
  bulls:       { price: 25,  most: (n) => Math.floor(n / 15), power: 4 },
  elephants:   { price: 120, most: (n) => Math.floor(n / 40), power: 12 },
};
const BEASTS = ['dogs', 'bulls', 'elephants'];
export function cleanKit(raw, troops) {
  if (raw == null) return { kit: null, cost: 0 };
  if (typeof raw !== 'object') return { err: 'the equipment must be a list of things and amounts' };
  const kit = {}; let cost = 0;
  for (const [k, v] of Object.entries(raw)) {
    const d = KIT[k]; if (!d) return { err: `unknown equipment: ${String(k).slice(0, 20)}` };
    const n = d.most(troops) === 1 && typeof v === 'boolean' ? Number(v) : Math.floor(Number(v));
    if (!Number.isFinite(n) || n < 0) return { err: `bad amount of ${k}` }; if (!n) continue;
    if (n > d.most(troops)) return { err: `an army of ${Math.floor(troops)} can take at most ${d.most(troops)} ${k.replace('_', ' ')}` };
    kit[k] = n; cost += d.perMan ? d.price * troops : d.price * n;
  }
  return { kit: Object.keys(kit).length ? kit : null, cost: Math.ceil(cost) };
}
// What the equipment does. Without any it changes nothing, so battles without it are the same as before.
export function kitEffect(army) {
  const k = army.kit, out = { attack: 1, works: 0, toll: 1, fear: 1, wounded: 0.4, heal: 1 }; if (!k) return out;
  const n = Math.max(1, army.troops), beasts = BEASTS.reduce((a, b) => a + (k[b] || 0) * KIT[b].power, 0);
  out.attack = (k.fire_arrows ? 1.12 : 1) * (1 + Math.min(0.4, beasts / n));
  const ladders = Math.min(1, ((k.ladders || 0) * 4) / n); out.works = Math.min(0.5, 0.12 * (k.trebuchets || 0) + 0.25 * ladders); out.toll = 1 - 0.5 * ladders;
  out.fear = 1 + Math.min(0.6, (beasts / n) * 2); // beasts frighten the other side
  if (k.medicine) { out.wounded = 0.5; out.heal = 1.5; }
  return out;
}
// Beasts and ladders are lost with the men.
export function wearKit(army, before) {
  if (!army.kit || before <= 0) return; const left = Math.max(0, army.troops / before);
  for (const b of [...BEASTS, 'ladders']) if (army.kit[b]) army.kit[b] = Math.floor(army.kit[b] * left + 0.5);
}

// ── fear, and the law that answers it ──
export const PANIC_LAWS = ['forgive', 'fine', 'expel', 'execute'];
const PANIC_LAW = { warmonger: 'execute', builder: 'fine', opportunist: 'forgive' };
export const panicLawOf = (f) => f.panicLaw ?? PANIC_LAW[f.archetype] ?? 'fine';
const HONOUR = { builder: 0.95, warmonger: 0.85, opportunist: 0.4 }; // the chance that a beaten side keeps a duel's terms
const legendOf = (m) => (m ? clamp((m.skill - 0.8) / 0.2, 0, 1) : 0); // 0 to 1: how fierce and famous a fighter is
const HORSES = ['Red Hare', 'Shadow Runner', 'Dilu', 'Jueying', 'Ash Wind', 'Iron Hoof', 'Night Lantern', 'Swift Cloud', 'Dust Dragon', 'White Dew'];
export const CAUSES = ['cut', 'blunt', 'arrow', 'fire', 'fall', 'fright', 'executed', 'wounds'];

// ── the battle ──
const open = (w) => { w.battles ||= new Map(); w.nextBattleId ||= 1; return w.battles; };
export const battleAt = (w, site) => [...open(w).values()].find((b) => b.site === site && !b.result) ?? null;
export const sideOf = (b, fid) => b.sides.findIndex((s) => s.faction === fid);
const armiesIn = (w, b, i) => b.sides[i].armies.map((id) => w.armies.get(id)).filter((a) => a && a.site === b.site && a.mission !== 'return');
const leaderOf = (w, b, i) => { const a = armiesIn(w, b, i).sort((x, y) => y.troops - x.troops)[0], f = w.factions.get(b.sides[i].faction); return a && f && a.general != null ? memberOf(f, a.general) : null; };
const playerSide = (w, b, i) => { const f = w.factions.get(b.sides[i].faction); return !!f && (!f.ai || armiesIn(w, b, i).some((a) => { const m = a.general != null ? memberOf(f, a.general) : null; return m?.kind === 'player'; })); };
const note = (w, b, text) => { b.notes.push({ day: w.tick, text }); if (b.notes.length > 60) b.notes.splice(0, b.notes.length - 60); };
const newSide = (faction) => ({ faction, armies: [], dead: Object.fromEntries(CAUSES.map((c) => [c, 0])), wounded: 0, panics: 0, punished: 0, cried: false });

// Called when armies meet at a place, or an army besieges it. Returns the battle, made if needed.
export function joinBattle(w, army, otherFaction) {
  let b = battleAt(w, army.site); const site = w.sites[army.site];
  if (!b) {
    const attacker = army.faction !== site.owner ? army.faction : otherFaction, defender = attacker === army.faction ? otherFaction : army.faction;
    b = { id: w.nextBattleId++, site: army.site, start: w.tick, sides: [newSide(attacker), newSide(defender)], stage: 'fight', until: w.tick, notes: [], fallen: [], duel: null, result: null };
    open(w).set(b.id, b);
  }
  const i = sideOf(b, army.faction); if (i < 0) return b; // a third nation's army waits its turn
  if (!b.sides[i].armies.includes(army.id)) b.sides[i].armies.push(army.id);
  return b;
}
// Once both sides of a new battle have joined. A siege starts at once: its army has had the march to prepare.
export function ready(w, b, siege = false) { if (b && !b.begun) begin(w, b, siege); return b; }
export const fighting = (b) => !b || b.stage === 'fight';

// The day a battle starts: who leads, the parley when both sides have a leader, and minutes for the orders when a player commands.
function begin(w, b, siege) {
  b.begun = true; const site = w.sites[b.site], L = [0, 1].map((i) => leaderOf(w, b, i));
  for (const i of [0, 1]) { const m = L[i], f = w.factions.get(b.sides[i].faction); if (!m || !f) continue; b.sides[i].leader = { id: m.id, name: m.name, rank: m.rank, player: m.kind === 'player', legend: R1(legendOf(m)) };
    if (m.rank === 'ruler') { m.horse ||= w.rng.pick(HORSES); Object.assign(b.sides[i].leader, { horse: m.horse, umbrella: true, guard: Math.round(armiesIn(w, b, i).reduce((a, x) => a + (x.elite || 0), 0)) }); } }
  b.orders = !siege && [0, 1].some((i) => playerSide(w, b, i)) ? 3 : 0; // days for a player to give orders
  if (!siege && L[0] && L[1] && b.sides[1].armies.length) {
    b.stage = 'parley'; b.until = w.tick + 1; for (const i of [0, 1]) for (const a of armiesIn(w, b, i)) a.morale = clamp(a.morale + 3, 0, 100); // chants and the thump of weapons
    note(w, b, `${L[0].name} and ${L[1].name} rode out to speak before the lines; behind them the troops chanted and beat their weapons`);
    log(w, 'parley', `Before the battle of ${site.name}, ${L[0].name} and ${L[1].name} spoke between the lines`, { a: b.sides[0].faction, b: b.sides[1].faction, site: b.site });
    for (const i of [0, 1]) if (!b.duel && !L[i].player && L[i].skill >= 0.7 && w.rng.chance(w.factions.get(b.sides[i].faction)?.archetype === 'warmonger' ? 0.5 : 0.25)) challenge(w, b, i);
  } else if (b.orders) { b.stage = 'orders'; b.until = w.tick + b.orders; b.orders = 0; }
  note(w, b, b.stage === 'fight' ? `The fight for ${site.name} began at once` : `The armies faced each other at ${site.name}`);
  if (b.stage === 'fight') opening(w, b);
}
// The moment the fight begins: the duel agreed in the parley, and the war cries of the fiercest leaders.
function opening(w, b) { duel(w, b); for (const i of [0, 1]) { const m = leaderOf(w, b, i); if (m && legendOf(m) > 0.25) cry(w, b, i, m); } }

function challenge(w, b, i) {
  const j = 1 - i, them = leaderOf(w, b, j), me = leaderOf(w, b, i); if (!me || !them) return fail('there is nobody to duel');
  b.duel = { by: i, from: me.id, to: them.id, answer: null, day: w.tick };
  note(w, b, `${me.name} challenged ${them.name} to single combat: the army of whoever falls withdraws`);
  if (them.kind !== 'player') answer(w, b, them.skill >= 0.5 || w.rng.chance(0.3)); // a nation without a player answers at once
  return { ok: true };
}
function answer(w, b, yes) {
  const d = b.duel, f = w.factions.get(b.sides[1 - d.by].faction), m = f && memberOf(f, d.to); d.answer = yes;
  if (yes) note(w, b, `${m?.name ?? 'The other side'} accepted`);
  else { note(w, b, `${m?.name ?? 'The other side'} refused; their own troops saw it`); for (const a of armiesIn(w, b, 1 - d.by)) a.morale = clamp(a.morale - 3, 0, 100); }
}
function duel(w, b) {
  const d = b.duel; if (!d?.answer) return; d.answer = 'fought';
  const fs = [b.sides[d.by], b.sides[1 - d.by]].map((s) => w.factions.get(s.faction)), ms = [memberOf(fs[0], d.from), memberOf(fs[1], d.to)];
  if (!ms[0] || !ms[1]) return;
  const roll = (m) => m.skill + 0.15 * legendOf(m) + w.rng.range(0, 0.5), win = roll(ms[0]) >= roll(ms[1]) ? 0 : 1, lose = 1 - win, loser = ms[lose], side = lose === 0 ? d.by : 1 - d.by;
  const dies = loser.kind !== 'player' && loser.rank !== 'ruler' && w.rng.chance(0.6);
  d.winner = ms[win].id; d.loser = loser.id; d.fate = dies ? 'killed' : 'maimed';
  fallen(w, b, side, loser, ['cut', 'cut', 'blunt'], dies ? 'dead' : 'maimed');
  if (dies) removeMember(w, fs[lose], loser); else loser.skill = Math.max(0.1, loser.skill * 0.7);
  const keeps = w.rng.chance(HONOUR[fs[lose].archetype] ?? 0.8);
  log(w, 'duel', `At ${SN(w, b.site)}, ${ms[win].name} ${dies ? 'killed' : 'maimed'} ${loser.name} in single combat${keeps ? `; ${fs[lose].name} withdrew as agreed` : `; ${fs[lose].name} broke the terms and fought on`}`, { a: fs[win].id, b: fs[lose].id, site: b.site });
  note(w, b, `${ms[win].name} beat ${loser.name}, who was ${d.fate}`);
  if (keeps) { d.kept = true; for (const a of armiesIn(w, b, side)) retreatArmy(w, a.id); return; }
  d.kept = false; fs[lose].cohesion = clamp(fs[lose].cohesion - 8, 0, 100); for (const a of armiesIn(w, b, 1 - side)) a.morale = clamp(a.morale + 5, 0, 100);
  const war = w.wars.get(key(fs[0].id, fs[1].id)); if (war?.score) war.score[fs[win].id] += 3;
  log(w, 'terms_broken', `${fs[lose].name} broke the terms of the duel at ${SN(w, b.site)}`, { faction: fs[lose].id, site: b.site });
}

// A war cry: once per battle, from a fierce general or when a commander orders it. The more legendary, the more it breaks the enemy.
function cry(w, b, i, m, ordered = false) {
  const s = b.sides[i]; if (s.cried || !m) return false; const hit = 2 + 6 * (ordered ? m.skill : legendOf(m)) + 4 * legendOf(m); if (hit < 3) return false;
  s.cried = true; s.criedOn = w.tick; for (const a of armiesIn(w, b, 1 - i)) a.morale = clamp(a.morale - hit, 0, 100);
  note(w, b, `${m.name} let out a war cry; the enemy lines wavered`);
  if (legendOf(m) > 0.5) log(w, 'war_cry', `${m.name}'s war cry shook the enemy at ${SN(w, b.site)}`, { faction: s.faction, site: b.site });
  return true;
}

// ── the wounded and the dead ──
const MIX = { field: { cut: 0.45, blunt: 0.2, arrow: 0.3, fall: 0.05 }, siege: { cut: 0.25, blunt: 0.2, arrow: 0.35, fall: 0.2 } };
function causesFor(b, enemy, siege) { const m = { ...MIX[siege ? 'siege' : 'field'] }; if (enemy?.kit?.fire_arrows) { m.fire = 0.15; m.arrow -= 0.1; } if (enemy?.kit?.trebuchets && !siege) m.blunt += 0.05; return m; }
const pick = (w, mix) => { let r = w.rng.range(0, Object.values(mix).reduce((a, b) => a + b, 0)); for (const [k, v] of Object.entries(mix)) if ((r -= v) <= 0) return k; return 'cut'; };

// Men lost in a day: some wounded, the rest dead by cause. Named people serving there may be hurt, and fall after enough wounds.
export function casualties(w, b, army, lost, enemy, siege = false) {
  if (!b || !(lost > 0)) return; const i = sideOf(b, army.faction); if (i < 0) return; const s = b.sides[i], k = kitEffect(army), mix = causesFor(b, enemy, siege), sum = Object.values(mix).reduce((a, x) => a + x, 0);
  const hurt = lost * k.wounded; army.wounded = (army.wounded || 0) + hurt; s.wounded += hurt;
  for (const [c, v] of Object.entries(mix)) s.dead[c] += ((lost - hurt) * v) / sum;
  const f = w.factions.get(army.faction), share = lost / Math.max(1, army.troops + lost); if (!f) return;
  for (const m of peopleIn(f, army)) if (w.rng.chance(Math.min(0.5, share * 1.5))) {
    const r = record(w, b, i, m); r.wounds.push({ day: w.tick, type: pick(w, mix) });
    if (r.wounds.length >= 3 || (r.wounds.length === 2 && w.rng.chance(0.3))) {
      if (m.kind === 'player' || m.rank === 'ruler') { r.state = 'down'; r.since = w.tick; } // a player or a ruler is carried off, to be revived
      else { r.state = 'dead'; r.died = w.tick; r.cause = r.wounds.at(-1).type; removeMember(w, f, m); note(w, b, `${m.name} of ${f.name} fell (${r.cause})`); }
    }
  }
}
export function garrisonLoss(w, b, lost, enemy) {
  if (!b || !(lost > 0)) return; const s = b.sides[1], mix = causesFor(b, enemy, true), sum = Object.values(mix).reduce((a, x) => a + x, 0), hurt = lost * 0.3; s.wounded += hurt;
  for (const [c, v] of Object.entries(mix)) s.dead[c] += ((lost - hurt) * v) / sum;
}
const peopleIn = (f, army) => { const ids = new Set([army.general, ...(army.units ?? []).flatMap((u) => [u.leader?.member, ...(u.men ?? [])])].filter((x) => x != null)); return [...ids].map((id) => memberOf(f, id)).filter(Boolean); };
function record(w, b, i, m) { let r = b.fallen.find((x) => x.id === m.id && x.faction === b.sides[i].faction); if (!r) { r = { id: m.id, name: m.name, faction: b.sides[i].faction, player: m.kind === 'player', rank: m.rank, wounds: [], first: w.tick, state: 'wounded' }; b.fallen.push(r); } return r; }
function fallen(w, b, i, m, types, state) { const r = record(w, b, i, m); for (const t of types) r.wounds.push({ day: w.tick, type: t }); r.state = state; if (state === 'dead') { r.died = w.tick; r.cause = types.at(-1); } }
function removeMember(w, f, m) {
  const at = f.members.indexOf(m); if (at >= 0) f.members.splice(at, 1);
  for (const a of w.armies.values()) { if (a.faction !== f.id) continue; if (a.general === m.id) a.general = null; for (const u of a.units ?? []) { if (u.leader?.member === m.id) u.leader = { ...u.leader, member: null, name: m.name }; if (u.men) u.men = u.men.filter((x) => x !== m.id); } }
}

// Fear, after the day's blows. Each unit may panic: for a day or two it obeys no order, and some of its men run.
// What happens to them is the nation's law. Rarely a recruit in a hopeless place dies of fright.
function fear(w, b, i) {
  const s = b.sides[i], f = w.factions.get(s.faction); if (!f) return;
  const enemy = armiesIn(w, b, 1 - i), scare = Math.max(1, ...enemy.map((a) => kitEffect(a).fear)) * (b.sides[1 - i].criedOn === w.tick ? 1.6 : 1), law = panicLawOf(f);
  for (const a of armiesIn(w, b, i)) {
    const calm = a.discipline > w.tick ? 0.6 : 1;
    for (const u of unitsOf(a)) {
      if (u.panic && u.panic <= w.tick) u.panic = 0; if (u.panic || u.n < 1) continue;
      const t = TRAINING[trainOf(a, u)], p = Math.min(0.5, 0.03 * t.fear * Math.max(0.1, 1.3 - a.morale / 100) * scare * calm);
      if (!w.rng.chance(p)) continue;
      u.panic = w.tick + (w.rng.chance(0.5) ? 2 : 1); s.panics++;
      const ran = Math.min(u.n - 0.5, u.n * w.rng.range(0.05, 0.2)); u.n -= ran; a.troops -= ran; punish(w, b, s, f, a, ran, law);
      if (trainOf(a, u) === 'recruit' && w.rng.chance(0.04) && u.n >= 2) { u.n -= 1; a.troops -= 1; s.dead.fright++; const who = personName(w.rng); note(w, b, `${who}, a recruit of ${f.name}, died of fright`); log(w, 'fright', `${who}, a recruit of ${f.name}, died of fright at ${SN(w, b.site)}`, { faction: f.id, site: b.site }); }
    }
  }
}
function punish(w, b, s, f, a, men, law) {
  s.punished += men; const home = w.sites[f.capital];
  if (law === 'execute') { s.dead.executed += men; a.discipline = w.tick + 10; a.morale = clamp(a.morale - 1, 0, 100); f.cohesion = clamp(f.cohesion - 0.3, 0, 100); }
  else if (law === 'expel') f.cohesion = clamp(f.cohesion - 0.1, 0, 100);
  else { if (home?.owner === f.id) home.garrison += men * 0.5; if (law === 'fine') f.treasury += men; } // half find their way home
  if (men >= 3) note(w, b, `${Math.round(men)} men of ${f.name} broke and ran; ${{ execute: 'they were executed', expel: 'they were expelled from the army', fine: 'they were fined', forgive: 'they were forgiven' }[law]}`);
}

// ── every day, after the armies have moved and fought ──
export function stepBattles(w) {
  for (const b of open(w).values()) {
    if (b.result) { if (w.tick - b.result.day > 120) w.battles.delete(b.id); continue; }
    const site = w.sites[b.site], here = [0, 1].map((i) => armiesIn(w, b, i));
    const atk = here[0].length > 0, def = here[1].length > 0, held = site.owner === b.sides[1].faction;
    if (!atk) { end(w, b, def || held ? 1 : null, here); continue; } // the attackers left or fell
    if (!def && !held) { end(w, b, 0, here); continue; } // nobody defends it any more; a place still held is a siege that goes on
    if (b.stage !== 'fight') {
      if (w.tick < b.until) continue; // a stage lasts until the day it ends
      if (b.stage === 'parley' && b.orders) { b.stage = 'orders'; b.until = w.tick + b.orders; b.orders = 0; note(w, b, 'The leaders went back to their lines to give their orders'); continue; }
      b.stage = 'fight'; note(w, b, 'The fight began'); opening(w, b);
      continue;
    }
    for (const i of [0, 1]) fear(w, b, i);
  }
  // The wounded: they slowly come back to the ranks at home, and some die of their wounds on the road.
  for (const a of w.armies.values()) {
    if (!a.wounded) continue; const f = w.factions.get(a.faction), s = w.sites[a.site];
    if (s.owner === a.faction) { const back = a.wounded * 0.12 * kitEffect(a).heal; a.wounded -= back; a.troops += back; }
    else { const lost = a.wounded * (a.kit?.medicine ? 0.01 : 0.025); a.wounded -= lost; const b = battleAt(w, a.site); const i = b ? sideOf(b, a.faction) : -1; if (i >= 0) b.sides[i].dead.wounds += lost; }
    if (a.wounded < 0.05) a.wounded = 0; if (!f) a.wounded = 0;
  }
}

function end(w, b, winner, here) {
  const site = w.sites[b.site], names = b.sides.map((s) => w.factions.get(s.faction)?.name ?? 'a fallen nation');
  b.stage = 'over'; b.result = { winner: winner == null ? null : b.sides[winner].faction, day: w.tick, how: winner == null ? 'both sides left the field' : winner === 0 ? (site.owner === b.sides[0].faction ? 'took the place' : 'held the field') : (here[1].length ? 'held the field' : 'held the place') };
  for (const r of b.fallen) if (r.state === 'down') { r.state = 'revived'; r.revived = w.tick; }
  for (const i of [0, 1]) for (const a of b.sides[i].armies.map((id) => w.armies.get(id)).filter(Boolean)) for (const u of a.units ?? []) { // battles teach
    u.panic = 0; u.xp = (u.xp || 0) + (winner === i ? 2 : 1); const t = trainOf(a, u), at = TRAIN_LADDER.indexOf(t);
    if (at >= 0 && at < TRAIN_LADDER.length - 1 && u.xp >= 3) { u.train = TRAIN_LADDER[at + 1]; u.xp = 0; }
  }
  const dead = b.sides.map((s) => Math.round(Object.values(s.dead).reduce((x, y) => x + y, 0)));
  const text = winner == null ? `The battle of ${site.name} ended with neither side on the field` : `${names[winner]} won the battle of ${site.name} against ${names[1 - winner]}`;
  note(w, b, `${text}. Dead: ${dead[0]} and ${dead[1]}`);
  log(w, 'battle_end', `${text} (dead: ${dead[0]} and ${dead[1]})`, { a: b.sides[0].faction, b: b.sides[1].faction, site: b.site });
}

// ── orders a commander gives in a battle ──
const ownArmy = (w, f, id) => { const a = w.armies.get(id); return a && a.faction === f.id ? a : null; };
export const BATTLE_COMMANDS = {
  duel: (w, f, m, o) => {
    const a = ownArmy(w, f, o.army); if (!a) return fail('not one of your armies'); const b = battleAt(w, a.site); if (!b) return fail('that army is in no battle');
    if (b.stage === 'fight' || b.stage === 'over') return fail('it is too late: the fight has begun'); if (b.duel) return fail('a duel has already been offered');
    const i = sideOf(b, f.id); if (leaderOf(w, b, i)?.id !== m.id) return fail('only the one who leads the army may challenge');
    return challenge(w, b, i);
  },
  answer_duel: (w, f, m, o) => {
    const a = ownArmy(w, f, o.army); const b = a && battleAt(w, a.site); if (!b?.duel || b.duel.answer != null) return fail('nobody has challenged you');
    if (b.duel.to !== m.id) return fail('the challenge is not for you'); answer(w, b, o.on === true); return { ok: true };
  },
  war_cry: (w, f, m, o) => {
    const a = ownArmy(w, f, o.army); const b = a && battleAt(w, a.site); if (!b || b.stage !== 'fight') return fail('there is no fight here');
    const i = sideOf(b, f.id), g = a.general != null ? memberOf(f, a.general) : null; if (!g || (g.id !== m.id && m.rank !== 'ruler')) return fail('only the army\'s general gives its war cry');
    return cry(w, b, i, g, true) ? { ok: true } : fail('the war cry has been given already, or the general has no voice for it');
  },
};
export function setPanicLaw(f, m, law) { if (m.rank !== 'ruler') return fail('only the ruler writes law'); if (!PANIC_LAWS.includes(law)) return fail('unknown law'); f.panicLaw = law; return { ok: true }; }

// ── what is shown ──
export function showBattle(w, b) {
  const site = w.sites[b.site];
  return {
    id: b.id, site: b.site, name: `Battle of ${site.name}`, start: b.start, days: (b.result?.day ?? w.tick) - b.start, stage: b.stage, until: b.stage === 'fight' || b.result ? null : b.until,
    sides: b.sides.map((s, i) => ({ faction: s.faction, name: w.factions.get(s.faction)?.name ?? null, attacker: i === 0, leader: s.leader ?? null, armies: armiesIn(w, b, i).length, troops: Math.round(armiesIn(w, b, i).reduce((a, x) => a + x.troops, 0)),
      dead: Object.fromEntries(Object.entries(s.dead).map(([k, v]) => [k, Math.round(v)])), wounded: Math.round(s.wounded), panics: s.panics, punished: Math.round(s.punished), cried: s.cried })),
    duel: b.duel ? { by: b.sides[b.duel.by].faction, from: b.duel.from, to: b.duel.to, answer: b.duel.answer, winner: b.duel.winner ?? null, fate: b.duel.fate ?? null, kept: b.duel.kept ?? null } : null,
    result: b.result, fallen: b.fallen.slice(-40).map((r) => ({ ...r, wounds: r.wounds.slice(0, 12) })), notes: b.notes.slice(-20),
  };
}
export const battlesShown = (w, fid = null) => [...open(w).values()].filter((b) => fid == null || b.sides.some((s) => s.faction === fid)).sort((x, y) => y.start - x.start).slice(0, 20).map((b) => showBattle(w, b));
