// Armies: mobile forces raised from garrisons, led by a general from the court, that march across the
// map, live off supply, besiege places and fight field battles. Imports from sim.js and hierarchy.js
// are used only inside functions (the modules import each other).
import { log, sitesOf, atWar, allied, SN, clamp, key, capture, shareLoss } from './sim.js';
import { getMods, memberOf, RANK_LEVEL, rulerOf, succeedRuler } from './hierarchy.js';
import { available, spend, minor } from './empire.js';
import { militia } from './colonies.js';
import { tactics, settleUnits, eliteFactor, commandBonus, marchFactor, aiCommanders, inPerson } from './units.js';
import { joinBattle, ready, fighting, casualties, garrisonLoss, kitEffect, wearKit, cleanKit, stepBattles } from './battle.js';

const TERRAIN_MOVE = { plains: 1, forest: 1.3, desert: 1.2, hills: 1.5, swamp: 1.8, mountain: 2.2 };
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const SEASON = { spring: { move: 1.1, attr: 1 }, summer: { move: 1, attr: 1 }, autumn: { move: 1, attr: 1 }, winter: { move: 1.5, attr: 1.6 } };
export const seasonOf = (tick) => SEASONS[Math.floor((tick % 360) / 90)];

const fail = (reason) => ({ ok: false, reason });
export const armiesOf = (w, fid) => [...w.armies.values()].filter((a) => a.faction === fid);
export const maxArmies = (w, f) => 1 + Math.floor(sitesOf(w, f).length / 3);

export function hopCost(w, from, to) {
  const a = w.sites[from], b = w.sites[to];
  return Math.max(1, Math.round((Math.hypot(a.x - b.x, a.y - b.y) / 100) * TERRAIN_MOVE[b.terrain] * SEASON[seasonOf(w.tick)].move));
}

// An army may enter its own land, allied land, empty land and the land of enemies it is at war with.
const passable = (w, army, id) => { const o = w.sites[id].owner; return o == null || o === army.faction || allied(w, army.faction, o) || atWar(w, army.faction, o); };

function findPath(w, army, target) {
  const prev = new Map([[army.site, null]]), q = [army.site];
  while (q.length) {
    const c = q.shift();
    if (c === target) break;
    for (const n of w.sites[c].neighbors) if (!prev.has(n) && passable(w, army, n)) { prev.set(n, c); q.push(n); }
  }
  if (!prev.has(target)) return null;
  const path = []; for (let c = target; c !== army.site; c = prev.get(c)) path.unshift(c);
  return path;
}

const generalFactor = (w, f, army) => { const m = army.general != null ? memberOf(f, army.general) : null; return (m ? 0.8 + 0.4 * m.skill : 0.8) * commandBonus(f, army) * eliteFactor(army); };
const busyGenerals = (w, fid) => new Set(armiesOf(w, fid).map((a) => a.general).filter((g) => g != null));

function chooseGeneral(w, f, wanted) {
  const busy = busyGenerals(w, f.id);
  if (wanted != null) {
    const m = memberOf(f, wanted);
    if (!m) return { err: 'unknown general' };
    if (m.jail || busy.has(m.id) || RANK_LEVEL[m.rank] < 2 || (m.rank === 'ruler' && !inPerson(w, f)) || minor(w, m) || m.mission != null) return { err: 'that member cannot lead an army right now' };
    return { id: m.id };
  }
  const pool = f.members.filter((m) => !m.jail && !busy.has(m.id) && m.rank !== 'ruler' && RANK_LEVEL[m.rank] >= 2 && !minor(w, m) && m.mission == null && (!m.office || m.office === 'field_commander' || m.office === 'cavalry_general'));
  const score = (m) => (m.rank === 'marshal' ? 3 : m.job === 'soldier' ? 2 : 1) * 10 + m.skill * 5 + m.loyalty * 0.05;
  const best = pool.sort((a, b) => score(b) - score(a))[0];
  return { id: best ? best.id : null };
}

// kit: what it takes along (battle.js, KIT). levy: fresh recruits, half the price, and quicker to panic.
export function raiseArmy(w, factionId, { from, troops, general, escort = false, kit = null, levy = false } = {}) {
  const f = w.factions.get(factionId), s = w.sites[from];
  if (!f) return fail('unknown faction');
  if (!s || s.owner !== factionId) return fail('not one of your places');
  if (armiesOf(w, factionId).filter((a) => !a.detached).length >= maxArmies(w, f)) return fail('you cannot field more armies');
  const n = Math.floor(troops ?? s.garrison * 0.6);
  if (n < 5) return fail('too few troops to form an army');
  if (n > s.garrison * 0.8) return fail('the garrison cannot spare that many');
  const gear = cleanKit(kit, n); if (gear.err) return fail(gear.err); const price = (levy ? 1 : 2) * n + gear.cost;
  if (available(f, 'war') < price) return fail(gear.cost ? `not enough gold to equip them (${price})` : 'not enough gold to equip them');
  const g = chooseGeneral(w, f, general);
  if (g.err) return fail(g.err);
  const leader = g.id != null ? memberOf(f, g.id) : null, elite = escort && leader?.rank === 'ruler' && f.empire && from === f.capital ? Math.floor(f.empire.guard * 0.8) : 0; // the capital army goes with the emperor
  s.garrison -= n; spend(f, 'war', price); if (elite) f.empire.guard -= elite;
  const army = { id: w.nextArmyId++, faction: factionId, general: g.id, troops: n + elite, ...(elite ? { elite } : {}), morale: leader?.rank === 'ruler' ? 92 : 80, supply: 20, site: from, path: [], progress: 0, mission: 'idle', target: null, born: w.tick, idleSince: w.tick, fought: 0, ...(gear.kit ? { kit: gear.kit } : {}), ...(levy ? { levy: true } : {}) };
  w.armies.set(army.id, army);
  const gm = g.id != null ? memberOf(f, g.id) : null;
  if (n >= 20 || !(f.ai || f.bot)) log(w, 'army_raised', `${f.name} raised an army of ${n + elite} at ${SN(w, from)}${gm ? ` under ${gm.rank} ${gm.name}${gm.rank === 'ruler' ? ' in person' : ''}` : ' with no appointed general'}`, { faction: factionId, site: from }); // small raids are not news
  return { ok: true, army: army.id, general: g.id };
}

export function marchArmy(w, armyId, target) {
  const army = w.armies.get(armyId);
  if (!army) return fail('unknown army');
  if (!w.sites[target]) return fail('unknown place');
  if (target === army.site) return fail('already there');
  const path = findPath(w, army, target);
  if (!path) return fail('no passable route there');
  army.path = path; army.target = target; army.progress = 0;
  const o = w.sites[target].owner;
  army.mission = o != null && o !== army.faction && atWar(w, army.faction, o) ? 'attack' : 'march';
  return { ok: true, days: path.reduce((a, id, i) => a + hopCost(w, i ? path[i - 1] : army.site, id), 0), hops: path.length };
}

export function retreatArmy(w, armyId) {
  const army = w.armies.get(armyId);
  if (!army) return fail('unknown army');
  const own = new Set(sitesOf(w, w.factions.get(army.faction)).map((s) => s.id));
  if (!own.size) return fail('nowhere to retreat to');
  const prev = new Map([[army.site, null]]), q = [army.site]; let goal = own.has(army.site) ? army.site : null;
  while (q.length && goal == null) { const c = q.shift(); for (const n of w.sites[c].neighbors) if (!prev.has(n) && passable(w, army, n)) { prev.set(n, c); if (own.has(n)) { goal = n; break; } q.push(n); } }
  if (goal == null) return fail('cut off');
  const path = []; for (let c = goal; c !== army.site; c = prev.get(c)) path.unshift(c);
  army.path = path; army.target = goal; army.mission = 'return'; army.progress = 0;
  return { ok: true };
}

export function disbandArmy(w, armyId) {
  const army = w.armies.get(armyId);
  if (!army) return fail('unknown army');
  const s = w.sites[army.site];
  w.armies.delete(armyId);
  if (s.owner === army.faction) sendHome(w, army, s); // the soldiers go back to the garrison
  return { ok: true, returned: s.owner === army.faction ? Math.round(army.troops) : 0 };
}

function sendHome(w, army, s) { // what is left of the capital army goes back to the palace
  const f = w.factions.get(army.faction), elite = f.empire ? Math.min(army.elite || 0, army.troops) : 0;
  if (elite) f.empire.guard += elite;
  s.garrison += army.troops - elite + (army.wounded || 0); // the wounded come home too
}

// ───────────── Per-day simulation ─────────────
function rout(w, army, f) {
  const gm = army.general != null ? memberOf(f, army.general) : null;
  army.troops *= 0.7; army.morale = 30; f.armyCooldown = w.tick + 25; // a beaten nation needs time to recover
  let lost = '';
  if (gm?.rank === 'ruler') { if (gm.kind !== 'player' && w.rng.chance(0.12)) { army.general = null; lost = `; ${gm.name} fell at the head of the troops`; succeedRuler(w, f); } }
  else if (gm && w.rng.chance(0.25)) { f.members.splice(f.members.indexOf(gm), 1); army.general = null; lost = `; general ${gm.name} was lost in the rout`; }
  log(w, 'army_routed', `The army of ${f.name} broke and fled from ${SN(w, army.site)}${lost}`, { faction: f.id, site: army.site });
  if (army.troops < 3) { w.armies.delete(army.id); return; }
  retreatArmy(w, army.id);
}

function fieldBattle(w, A, B, b = null) {
  const fa = w.factions.get(A.faction), fb = w.factions.get(B.faction), site = w.sites[A.site];
  const pow = (x, f) => x.troops * (0.5 + x.morale / 200) * generalFactor(w, f, x) * kitEffect(x).attack * (site.owner === x.faction ? 1.2 * site.defense : 1);
  const ta = tactics(fa, A), tb = tactics(fb, B), pa = pow(A, fa) * (ta.attack + ta.defence) / 2, pb = pow(B, fb) * (tb.attack + tb.defence) / 2;
  const la = (pow(B, fb) * tb.attack * 0.15 * ta.loss / ta.defence) * w.rng.range(0.8, 1.2), lb = (pow(A, fa) * ta.attack * 0.15 * tb.loss / tb.defence) * w.rng.range(0.8, 1.2);
  const [a0, b0] = [A.troops, B.troops]; A.troops = Math.max(0, A.troops - la); B.troops = Math.max(0, B.troops - lb);
  casualties(w, b, A, a0 - A.troops, B); casualties(w, b, B, b0 - B.troops, A); wearKit(A, a0); wearKit(B, b0);
  A.morale = clamp(A.morale + (pa >= pb ? -1 : -6), 0, 100); B.morale = clamp(B.morale + (pb > pa ? -1 : -6), 0, 100);
  const war = w.wars.get(key(A.faction, B.faction));
  if (war) { war.exh[A.faction] += la * 0.02; war.exh[B.faction] += lb * 0.02; if (war.score && A.fought % 5 === 0) war.score[pa >= pb ? A.faction : B.faction] += 0.5; }
  A.fought++; B.fought++;
  if (A.fought === 1) log(w, 'army_battle', `The armies of ${fa.name} and ${fb.name} clashed at ${SN(w, A.site)}`, { a: A.faction, b: B.faction, site: A.site });
}

function siegeRound(w, army, f, here, b = null) {
  const def = w.factions.get(here.owner), tac = tactics(f, army), kit = kitEffect(army);
  const A = tac.attack * army.troops * (0.5 + army.morale / 200) * generalFactor(w, f, army) * (army.supply > 0 ? 1 : 0.6) * kit.attack;
  const works = 1 + (0.35 * here.buildings.wall + 0.6 * here.buildings.fort) * Math.max(0, 1 - tac.works - kit.works); // ladders and trebuchets
  const D = (here.garrison + here.pop * 0.02 + militia(here)) * here.defense * works * getMods(def).defense;
  const dmgDef = (A * 0.12 * w.rng.range(0.8, 1.2)) / (works * here.defense);
  const dmgAtk = (D * 0.1 * tac.loss / tac.defence) * w.rng.range(0.8, 1.2) + army.troops * 0.008 * (here.buildings.wall + here.buildings.fort) * kit.toll; // storming walls is costly; ladders help
  const g0 = here.garrison; here.garrison = Math.max(0, here.garrison - shareLoss(here, dmgDef)); garrisonLoss(w, b, g0 - here.garrison, army);
  if (here.garrison === 0) here.pop = Math.max(1, here.pop - dmgDef * 0.1);
  const t0 = army.troops; army.troops = Math.max(0, army.troops - dmgAtk); casualties(w, b, army, t0 - army.troops, null, true); wearKit(army, t0);
  army.morale = clamp(army.morale + (dmgDef > dmgAtk ? 2 : -2) - 0.4, 0, 100); // a long siege wears morale down
  const war = w.wars.get(key(f.id, def.id));
  if (war) { war.exh[f.id] += dmgAtk * 0.02; war.exh[def.id] += dmgDef * 0.02; }
  if (here.garrison < 0.5 && army.troops > 3) {
    const adapter = { garrison: army.troops };
    capture(w, adapter, here, f, def, army.troops);
    army.troops = adapter.garrison; army.morale = clamp(army.morale + 10, 0, 100); army.supply = Math.min(20, army.supply + 5);
    army.mission = 'idle'; army.idleSince = w.tick; army.path = [];
  }
}

export function stepArmies(w) {
  if (!w.armies.size) { if (w.battles?.size) stepBattles(w); return; }
  const season = SEASON[seasonOf(w.tick)];
  for (const army of [...w.armies.values()]) {
    const f = w.factions.get(army.faction);
    if (!f || !w.armies.has(army.id)) { w.armies.delete(army.id); continue; }
    if (army.general != null) { const m = memberOf(f, army.general); if (!m || m.jail) army.general = null; }
    spend(f, 'war', army.troops * 0.05); settleUnits(army); const tac = tactics(f, army); if (army.elite) army.elite = Math.min(army.elite, army.troops);
    if (f.treasury < 0) { army.morale = clamp(army.morale - 1.5, 0, 100); army.troops *= 0.99; }
    let here = w.sites[army.site];
    const friendly = here.owner === f.id || (here.owner != null && allied(w, f.id, here.owner));
    if (friendly) army.supply = Math.min(20, army.supply + 3);
    else { army.supply = Math.min(20, army.supply - (season.attr > 1 ? 1.5 : 1) + tac.supply); if (army.supply <= 0) { army.troops *= 1 - 0.03 * season.attr; army.morale = clamp(army.morale - 2, 0, 100); } }
    if (tac.morale) army.morale = clamp(army.morale + tac.morale, 0, 90);
    // Armies of warring nations at the same place fight a field battle first.
    let engaged = false;
    for (const other of w.armies.values()) {
      if (other.id === army.id || other.site !== army.site || !atWar(w, f.id, other.faction)) continue;
      engaged = true; if (army.id < other.id) { const b = joinBattle(w, army, other.faction); joinBattle(w, other, army.faction); ready(w, b); if (fighting(b)) fieldBattle(w, army, other, b); } // a battle may begin with a parley
    }
    if (!engaged) army.fought = 0;
    const hostileHere = here.owner != null && here.owner !== f.id && atWar(w, f.id, here.owner);
    if (!engaged) {
      if (hostileHere) { army.mission = 'siege'; army.path = []; const b = ready(w, joinBattle(w, army, here.owner), true); if (fighting(b)) siegeRound(w, army, f, here, b); }
      else if (army.path.length) {
        const next = army.path[0];
        if (!passable(w, army, next)) { army.path = []; army.mission = 'idle'; army.idleSince = w.tick; }
        else if (++army.progress >= Math.max(1, Math.round(hopCost(w, army.site, next) * marchFactor(f, army)))) {
          army.progress = 0; army.site = army.path.shift(); here = w.sites[army.site];
          const o = here.owner;
          if (o != null && o !== f.id && atWar(w, f.id, o)) { army.path = []; army.mission = 'siege'; log(w, 'army_arrived', `${f.name}'s army reached ${SN(w, army.site)} and laid siege to it`, { a: f.id, b: o, site: army.site }); }
          else if (!army.path.length) { army.mission = 'idle'; army.idleSince = w.tick; }
        }
      } else if (army.mission !== 'idle') { army.mission = 'idle'; army.idleSince = w.tick; }
    }
    if (!w.armies.has(army.id)) continue;
    if (army.troops < 3) {
      w.armies.delete(army.id);
      if (w.sites[army.site].owner === f.id) sendHome(w, army, w.sites[army.site]); // a spent force simply rejoins the garrison
      else log(w, 'army_routed', `The army of ${f.name} was destroyed at ${SN(w, army.site)}`, { faction: f.id, site: army.site });
      continue;
    }
    if (army.morale < 15 && army.mission !== 'return') rout(w, army, f);
  }
  stepBattles(w);
}

// ───────────── The AI as commander ─────────────
function pickTarget(w, f, army) {
  const dist = new Map([[army.site, 0]]), q = [army.site]; let best = null;
  const power = army.troops * (0.5 + army.morale / 200) * generalFactor(w, f, army);
  while (q.length) {
    const c = q.shift(); const d = dist.get(c);
    if (d >= 7) continue;
    for (const n of w.sites[c].neighbors) {
      if (dist.has(n) || !passable(w, army, n)) continue;
      dist.set(n, d + 1); q.push(n);
      const s = w.sites[n];
      if (s.owner == null || s.owner === f.id || !atWar(w, f.id, s.owner)) continue;
      const lvl = f.spies[s.owner] || 0, err = 0.5 * (1 - lvl); // fog of war: spies sharpen the estimate
      const est = (s.garrison + s.pop * 0.02) * s.defense * (1 + 0.35 * s.buildings.wall + 0.6 * s.buildings.fort) * (1 + w.rng.range(-err, err));
      if (power / (est + 1) < 1.7) continue; // only attack when clearly stronger
      const value = (1 + s.pop * 0.02 + (w.factions.get(s.owner)?.capital === n ? 3 : 0)) / (est + 1) / (1 + 0.15 * (d + 1));
      if (!best || value > best.value) best = { id: n, value };
    }
  }
  return best ? best.id : null;
}

export function aiArmies(w, f) {
  if ((w.tick + f.id) % 8 !== 0) return;
  const ownIds = new Set(sitesOf(w, f).map((s) => s.id));
  const atWarNow = [...w.wars.values()].some((x) => x.a === f.id || x.b === f.id);
  for (const a of armiesOf(w, f.id)) {
    if (a.mission === 'return') { if (ownIds.has(a.site) && !a.path.length) { if (!atWarNow || a.troops < 8) disbandArmy(w, a.id); else { a.mission = 'idle'; a.morale = Math.max(a.morale, 50); } } continue; }
    if (a.morale < 30 || a.troops < 5) { retreatArmy(w, a.id); continue; }
    if (a.mission === 'idle') {
      const t = atWarNow ? pickTarget(w, f, a) : null;
      if (t != null) marchArmy(w, a.id, t);
      else if (ownIds.has(a.site) && w.tick - a.idleSince > 30) disbandArmy(w, a.id);
      else if (!ownIds.has(a.site) && w.tick - a.idleSince > 10) retreatArmy(w, a.id);
    }
  }
  if (f.empire) aiCommanders(w, f);
  if (atWarNow && available(f, 'war') > 150 && (f.armyCooldown || 0) <= w.tick && armiesOf(w, f.id).filter((a) => !a.detached).length < maxArmies(w, f)) {
    const src = sitesOf(w, f).filter((s) => s.garrison >= 14).sort((a, b) => b.garrison - a.garrison)[0];
    if (src) {
      const r0 = rulerOf(f), self = f.empire && src.id === f.capital && !r0.jail && !minor(w, r0) && !armiesOf(w, f.id).some((a) => a.general === r0.id) && w.rng.chance(f.archetype === 'warmonger' ? 0.5 : 0.1); // the emperor rides out
      const r = raiseArmy(w, f.id, { from: src.id, troops: Math.floor(src.garrison * 0.6), ...(self ? { general: r0.id, escort: true } : {}) });
      if (r.ok) { const t = pickTarget(w, f, w.armies.get(r.army)); if (t != null) marchArmy(w, r.army, t); else disbandArmy(w, r.army); }
    }
  }
}
