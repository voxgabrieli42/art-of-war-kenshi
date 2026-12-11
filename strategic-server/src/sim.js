import { generateWorld, TIERS } from './world.js';
import { factionName, leaderName, compass } from './names.js';
import { stepArmies, aiArmies, seasonOf, armiesOf } from './armies.js';
import { initHierarchy, stepHierarchy, rulerOf as rulerOfFaction, refreshLeader, getMods, succeedRuler, onSiteCaptured, recruitMembers, distributeMembers, pickRebelGovernor, hasRebelGovernor, titleOf } from './hierarchy.js';
import { stepEmpires, available, spend, note } from './empire.js';
import { stepColonies, militia, onColonyTaken } from './colonies.js';
import { stepIntrigue, heldBack } from './intrigue.js';
import { stepCommanders } from './units.js';
import { stepCaravans } from './trade.js';
export { raiseArmy, marchArmy, retreatArmy, disbandArmy, seasonOf, armiesOf, maxArmies } from './armies.js';
export { issueOrder, courtOf, commitCrime, rulerOf, JOBS, OFFENCES, PUNISHMENTS, RANK_LEVEL } from './hierarchy.js';

// ───────────── Tunables ─────────────
export const ARCHETYPES = {
  warmonger:   { aggr: 1.4, mil: 1.5, income: 0.9,  maxWars: 3, betray: 0.002 },
  builder:     { aggr: 0.4, mil: 0.8, income: 1.25, maxWars: 1, betray: 0.0 },
  opportunist: { aggr: 0.9, mil: 1.0, income: 1.0,  maxWars: 2, betray: 0.01 },
};
export const BUILD = {
  farm: { cost: 30 }, housing: { cost: 40 }, mine: { cost: 50 }, market: { cost: 60 },
  wall: { cost: 45 }, barracks: { cost: 55 }, temple: { cost: 50 }, fort: { cost: 80 }, // forts are built only on a ruler's orders
};
const CATEGORY = {
  war: 'war', civil_war: 'war', peace: 'diplomacy', alliance: 'diplomacy', alliance_broken: 'diplomacy',
  captured: 'conquest', razed: 'conquest',
  founded: 'growth', colony: 'growth', settlement: 'growth', player_faction: 'growth', growth: 'growth',
  secession: 'upheaval', collapse: 'upheaval', crisis: 'upheaval', extinct: 'upheaval', dissolved: 'upheaval',
  disaster: 'disaster', season_end: 'upheaval',
  trade: 'trade', route_cut: 'trade', raid: 'trade',
  bounty_placed: 'bounty', bounty_claimed: 'bounty', bounty_expired: 'bounty',
  spy: 'intrigue', spy_caught: 'intrigue',
  presence: 'presence',
  tribute: 'diplomacy', vassal: 'diplomacy',
  army_raised: 'war', army_arrived: 'war', army_battle: 'war', army_routed: 'war', parley: 'war', duel: 'war', terms_broken: 'war', war_cry: 'war', fright: 'war', battle_end: 'war',
  law_decree: 'law', trial: 'law', rumour: 'law', expelled: 'law',
  empire: 'court', empire_fell: 'upheaval', dynasty: 'upheaval', office: 'court', scandal: 'court', abduction: 'court', plot_found: 'court', command: 'war', defection: 'war',
  edict: 'edict', edict_abroad: 'diplomacy', envoy: 'diplomacy', gift: 'diplomacy', enlisted: 'growth', agro_colony: 'growth', // an edict is known abroad only when a messenger takes it there
  promotion: 'court', demotion: 'court', fired: 'court', succession: 'court', refusal: 'court', court: 'court',
};

// ───────────── Helpers ─────────────
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

export function log(w, type, text, extra = {}) {
  w.stats.events[type] = (w.stats.events[type] || 0) + 1;
  const ev = { seq: ++w.seq, tick: w.tick, type, category: CATEGORY[type] || 'other', text, ...extra };
  w.events.push(ev);
  if (w.events.length > 5000) w.events.splice(0, 1000);
  for (const id of new Set([extra.faction, extra.a, extra.b].filter((x) => x != null))) {
    const c = w.chronicle.get(id);
    if (!c) continue;
    c.events.push(ev);
    if (c.events.length > 120) c.events.shift();
  }
  return ev;
}
export const SN = (w, id) => w.sites[id].name;

export function rankOf(nSites) {
  if (nSites <= 1) return 'gang';
  if (nSites <= 3) return 'band';
  if (nSites <= 7) return 'kingdom';
  if (nSites <= 14) return 'realm';
  return 'empire';
}

export function reindex(w) {
  w.bySite = new Map();
  for (const f of w.factions.values()) w.bySite.set(f.id, []);
  for (const s of w.sites) if (s.owner != null) w.bySite.get(s.owner)?.push(s);
}
export const sitesOf = (w, f) => w.bySite.get(f.id) || [];

// BFS distance from capital through own territory only. Unreachable = cut off (broken supply line).
function ownDist(w, f) {
  const dist = new Map();
  const cap = f.capital;
  if (cap == null || w.sites[cap].owner !== f.id) return dist;
  dist.set(cap, 0);
  const q = [cap];
  while (q.length) {
    const c = q.shift();
    for (const n of w.sites[c].neighbors) {
      if (w.sites[n].owner === f.id && !dist.has(n)) { dist.set(n, dist.get(c) + 1); q.push(n); }
    }
  }
  return dist;
}

const troopsOf = (w, f) => sitesOf(w, f).reduce((a, s) => a + s.garrison, 0);
export const popOf = (w, f) => sitesOf(w, f).reduce((a, s) => a + s.pop, 0);
export const powerOf = (w, f) => troopsOf(w, f) * (0.5 + f.cohesion / 200);
export const atWar = (w, a, b) => w.wars.has(key(a, b));
export const allied = (w, a, b) => w.alliances.has(key(a, b));
const warsOf = (w, f) => [...w.wars.values()].filter((x) => x.a === f.id || x.b === f.id);

// ───────────── Creation ─────────────
export function createFaction(w, { siteId, kind = 'npc', archetype, name, parent = null, pop = 25, troops = 6, treasury = 120, cohesion = 70, origin = 'start', parentName = null, direction = null, leader = null, bot = false, initMembers = true }) {
  const arch = archetype || w.rng.pick(Object.keys(ARCHETYPES));
  const s = w.sites[siteId];
  const leaderN = leader || leaderName(w.rng, arch);
  const f = {
    id: w.nextFactionId++, kind, ai: kind === 'npc', bot, archetype: arch, leader: leaderN,
    name: name || factionName(w, { archetype: arch, terrain: s.terrain, origin, parentName, direction, leader: leaderN }),
    capital: siteId, treasury, cohesion, parent, born: w.tick, peakSites: 1, momentum: 0,
    online: true, offlineLosses: 0, spies: {}, grudge: {},
  };
  if (name) w.usedNames.add(name);
  w.factions.set(f.id, f);
  w.chronicle.set(f.id, { id: f.id, name: f.name, leader: f.leader, archetype: arch, kind, born: w.tick, died: null, cause: null, parent, events: [] });
  s.owner = f.id; s.pop = Math.max(s.pop, pop); s.garrison = Math.max(s.garrison, troops);
  initHierarchy(w, f, { members: initMembers });
  return f;
}

export function addPlayerFaction(w, { siteId, name, ruler = null }) {
  const f = createFaction(w, { siteId, kind: 'player', name, archetype: 'builder', pop: 30, troops: 8, treasury: 200 });
  if (ruler) { const r = rulerOfFaction(f); r.name = ruler; r.kind = 'player'; r.loyalty = 100; } // a real person rules: never announce a made-up name
  reindex(w);
  if (ruler) refreshLeader(w, f);
  log(w, 'player_faction', `Player faction ${f.name} (${f.leader}) was founded at ${SN(w, siteId)}`, { faction: f.id });
  return f;
}

// A grown world has no free land half of the time, and a player who founds a nation needs some: the nearest small border
// place of a big computer-led nation leaves it. Never a capital, a town, or a place where armies stand or are heading.
export function breakaway(w, x, y) {
  const busy = new Set([...w.armies.values()].flatMap((a) => [a.site, a.target])); let best = null, bd = Infinity;
  for (const s of w.sites) {
    const f = s.owner != null ? w.factions.get(s.owner) : null; if (!f?.ai || s.id === f.capital || s.tier > 2 || busy.has(s.id) || sitesOf(w, f).length < 3) continue;
    const d = (s.x - x) ** 2 + (s.y - y) ** 2; if (d < bd) { bd = d; best = s; }
  }
  if (!best) return null;
  const f = w.factions.get(best.owner); best.owner = null; best.garrison = 0; reindex(w);
  log(w, 'secession', `${best.name} broke away from ${f.name} to follow a new leader`, { faction: f.id, site: best.id });
  return best;
}

// Scripted stand-ins for human players: same Faction type (kind 'player'), driven by the AI
// diplomacy/expansion rules, never split by AI secession rules, and respawned when destroyed.
export function addBotPlayer(w) {
  const free = w.sites.filter((s) => s.owner == null);
  if (!free.length) return null;
  const site = w.rng.pick(free);
  const f = createFaction(w, { siteId: site.id, kind: 'player', bot: true, pop: 30, troops: 8, treasury: 160, origin: 'band' });
  f.ai = false;
  log(w, 'player_faction', `Player ${f.name} (bot) arrived and claimed ${SN(w, site.id)}, led by ${f.leader}`, { faction: f.id });
  reindex(w);
  return f;
}

function stepBots(w) {
  w.botQueue = (w.botQueue || []).filter((t) => { if (t > w.tick) return true; addBotPlayer(w); return false; });
}

export function createWorld(opts = {}) {
  const w = generateWorld(opts);
  const nStart = opts.startFactions ?? 6;
  const free = w.rng.shuffle(w.sites.map((s) => s.id));
  for (let i = 0; i < nStart && free.length; i++) {
    const sid = free.pop();
    if (w.sites[sid].owner != null) { i--; continue; }
    const f = createFaction(w, { siteId: sid, pop: 60, troops: 12, treasury: 200 });
    log(w, 'founded', `${f.name} rose around ${SN(w, sid)}, led by ${f.leader}`, { faction: f.id });
    for (const n of w.rng.shuffle([...w.sites[sid].neighbors]).slice(0, 2)) {
      if (w.sites[n].owner == null) { const s = w.sites[n]; s.owner = f.id; s.pop = 20; s.garrison = 4; }
    }
  }
  // wandering bands with no base
  for (let i = 0; i < Math.max(4, Math.floor(w.sites.length * 0.06)); i++) spawnSquad(w);
  reindex(w);
  for (let i = 0; i < (opts.bots ?? 0); i++) addBotPlayer(w);
  return w;
}

function spawnSquad(w, size) {
  const free = w.sites.filter((s) => s.owner == null);
  if (!free.length) return null;
  const q = { id: w.nextSquadId++, size: size ?? 3 + w.rng.int(6), site: w.rng.pick(free).id, born: w.tick };
  w.squads.set(q.id, q);
  return q;
}

// ───────────── Diplomacy primitives ─────────────
// A nation founded by a real person cannot be attacked for its first days (an hour of play at SPEED=0.1).
export const NEWCOMER_DAYS = 360;
export const newcomer = (w, f) => (f?.protectedUntil ?? 0) > w.tick;
const REASON = { conquest: 'to seize its lands', revenge: 'to avenge old wrongs', liberation: 'to throw off its yoke', oath: 'honouring an oath to their lord', defence: 'in defence of an ally' };
export function declareWar(w, a, b, { civil = false, reason = 'conquest' } = {}) {
  if (a === b || atWar(w, a, b)) return false;
  if (bound(w, a, b) && reason !== 'liberation') return false; // a vassal and its lord only fight in a war of liberation
  if (newcomer(w, w.factions.get(b))) return false;
  if (!civil && reason !== 'liberation' && heldBack(w, a, b)) return false; // the one who would sign it serves the other side
  if (newcomer(w, w.factions.get(a))) w.factions.get(a).protectedUntil = w.tick; // attacking someone gives up your own protection
  w.alliances.delete(key(a, b));
  w.wars.set(key(a, b), { a, b, start: w.tick, exh: { [a]: 0, [b]: 0 }, score: { [a]: 0, [b]: 0 }, civil, reason });
  const fa = w.factions.get(a), fb = w.factions.get(b);
  if (reason === 'conquest' && !civil) fa.cohesion -= 2; // a war of pure greed costs the aggressor goodwill at home
  log(w, civil ? 'civil_war' : 'war', `${fa.name} declared war on ${fb.name}${civil ? ' (civil war)' : ''} ${REASON[reason] || ''}`.trim(), { a, b });
  return true;
}

// ───────────── Peace terms, tribute and vassalage ─────────────
export const lordOf = (w, id) => w.vassals.get(id)?.lord ?? null;
const bound = (w, a, b) => lordOf(w, a) === b || lordOf(w, b) === a;

function peaceTerms(w, war) {
  const sa = war.score?.[war.a] || 0, sb = war.score?.[war.b] || 0, diff = Math.abs(sa - sb);
  if (diff < 2 || war.civil) return null;
  const win = w.factions.get(sa >= sb ? war.a : war.b), lose = w.factions.get(sa >= sb ? war.b : war.a);
  if (!win || !lose || (lose.kind === 'player' && !lose.bot)) return null; // humans are never forced by AI terms
  if (diff >= 5 && !w.vassals.has(lose.id) && !w.vassals.has(win.id) && ![...w.vassals.values()].some((v) => v.lord === lose.id) && w.rng.chance(0.6)) return { type: 'vassal', win, lose };
  return { type: 'tribute', win, lose, amount: Math.round(Math.min(Math.max(0, lose.treasury) * 0.2, 400)) };
}

export function makePeace(w, a, b, truce = 40) {
  const war = w.wars.get(key(a, b));
  if (!war) return;
  const terms = peaceTerms(w, war);
  w.wars.delete(key(a, b));
  w.truces.set(key(a, b), w.tick + (terms ? 60 : truce));
  log(w, 'peace', `${w.factions.get(a)?.name} and ${w.factions.get(b)?.name} made peace`, { a, b });
  if (!terms) return;
  if (terms.type === 'tribute') {
    terms.lose.treasury -= terms.amount; terms.win.treasury += terms.amount;
    log(w, 'tribute', `${terms.lose.name} paid ${terms.amount} gold in tribute to ${terms.win.name} to end the war`, { a: terms.win.id, b: terms.lose.id });
  } else {
    w.vassals.set(terms.lose.id, { lord: terms.win.id, since: w.tick, until: w.tick + 200 });
    log(w, 'vassal', `${terms.lose.name} bent the knee and became a vassal of ${terms.win.name} for 200 days`, { a: terms.win.id, b: terms.lose.id });
  }
}

export function makeVassal(w, lord, id, days) {
  const L = w.factions.get(lord), V = w.factions.get(id); if (!L || !V || lord === id || atWar(w, lord, id) || w.vassals.has(id) || w.vassals.has(lord) || [...w.vassals.values()].some((v) => v.lord === id)) return false;
  w.alliances.delete(key(lord, id)); w.vassals.set(id, { lord, since: w.tick, until: w.tick + days });
  log(w, 'vassal', `${V.name} entered the service of ${L.name} for ${days} days`, { a: lord, b: id }); return true;
}

export function releaseVassal(w, lordId, vassalId) {
  const v = w.vassals.get(vassalId);
  if (!v || v.lord !== lordId) return false;
  w.vassals.delete(vassalId);
  log(w, 'vassal', `${w.factions.get(lordId)?.name} released ${w.factions.get(vassalId)?.name} from vassalage`, { a: lordId, b: vassalId });
  return true;
}

function stepVassals(w) {
  for (const [vid, v] of [...w.vassals.entries()]) {
    const V = w.factions.get(vid), L = w.factions.get(v.lord);
    if (!V || !L || atWar(w, vid, v.lord)) { w.vassals.delete(vid); continue; }
    if (w.tick >= v.until) { w.vassals.delete(vid); log(w, 'vassal', `${V.name} served out its vassalage to ${L.name} and is free again`, { a: L.id, b: V.id }); continue; }
    const tribute = Math.max(0, V.treasury) * 0.003 + 0.2 * sitesOf(w, V).length;
    V.treasury -= tribute; L.treasury += tribute; V.cohesion -= 0.04;
    if (L.cohesion < 30 && V.cohesion > 50 && w.rng.chance(0.01)) { w.vassals.delete(vid); declareWar(w, vid, v.lord, { civil: true, reason: 'liberation' }); }
  }
}

export function formAlliance(w, a, b) {
  if (allied(w, a, b) || atWar(w, a, b)) return;
  w.alliances.add(key(a, b));
  log(w, 'alliance', `${w.factions.get(a).name} allied with ${w.factions.get(b).name}`, { a, b });
}

function breakAlliance(w, a, b, why) {
  if (!w.alliances.delete(key(a, b))) return;
  log(w, 'alliance_broken', `${w.factions.get(a)?.name} broke alliance with ${w.factions.get(b)?.name} (${why})`, { a, b });
}

// ───────────── Squads: homeless bands that found camps and grow into towns ─────────────
function stepSquads(w) {
  const target = Math.max(4, Math.floor(w.sites.length * 0.06));
  if (w.squads.size < target && w.rng.chance(0.08)) spawnSquad(w);
  for (const q of [...w.squads.values()]) {
    const here = w.sites[q.site];
    if (q.size < 2) { w.squads.delete(q.id); continue; }
    if (here.owner == null && q.size >= 4 && w.rng.chance(0.18)) {
      const f = createFaction(w, { siteId: here.id, pop: q.size, troops: Math.max(1, q.size * 0.4), treasury: 40 + q.size * 5, cohesion: 80, origin: 'band' });
      w.squads.delete(q.id);
      log(w, 'founded', `${q.size} wanderers settled ${SN(w, here.id)} and became ${f.name}, led by ${f.leader}`, { faction: f.id });
      continue;
    }
    if (w.tick % 3 !== 0) continue;
    // Peaceful owned neighbour may absorb the band as recruits.
    const host = here.owner != null ? w.factions.get(here.owner) : null;
    if (host && w.rng.chance(0.3)) { here.pop += q.size; here.garrison += q.size * 0.3; recruitMembers(w, host, Math.min(3, Math.floor(q.size / 2))); w.squads.delete(q.id); continue; }
    const opts = here.neighbors.filter((n) => w.sites[n].owner == null);
    const to = opts.length ? opts.reduce((b, n) => (w.sites[n].fertility > w.sites[b].fertility ? n : b), opts[0]) : w.rng.pick(here.neighbors);
    q.site = w.rng.chance(0.7) ? to : q.site;
    q.size -= w.rng.chance(0.04) ? 1 : 0; // attrition while homeless
    q.size += w.rng.chance(0.03) ? 1 : 0; // drifters join
  }
}

// ───────────── Economy, growth, automatic building ─────────────
function capOf(s) { return 30 + 220 * s.fertility + s.buildings.farm * 25 + s.buildings.housing * 20 + 20 * (s.expanded || 0); }

function chooseBuilding(w, s, f, threatened) {
  const b = s.buildings;
  const score = {
    farm: s.pop > capOf(s) * 0.85 ? 3 : 0.5,
    housing: s.pop > capOf(s) * 0.9 ? 2.5 : 0.4,
    mine: 1.2 * s.ore / (1 + b.mine),
    market: 0.9 * (s.pop / 100) / (1 + b.market),
    wall: (threatened ? 3 : 0.3) / (1 + b.wall),
    barracks: (threatened ? 2.2 : 0.3) * ARCHETYPES[f.archetype].mil / (1 + b.barracks),
    temple: (f.cohesion < 60 ? 2.5 : 0.5) / (1 + b.temple),
  };
  let best = null;
  for (const [k, v] of Object.entries(score)) if (!best || v > score[best]) best = k;
  return best;
}

function stepEconomy(w) {
  for (const f of w.factions.values()) {
    const arch = ARCHETYPES[f.archetype];
    const own = sitesOf(w, f);
    const dist = ownDist(w, f);
    const wars = warsOf(w, f).length;
    let income = 0, upkeep = 0;
    for (const s of own) {
      const cap = capOf(s);
      const r = 0.015 + 0.015 * s.fertility;
      s.pop = clamp(s.pop + s.pop * r * (1 - s.pop / cap) + (s.pop < cap ? 0.03 : -0.1), 1, cap * 1.05);
      s.tier = TIERS.reduce((t, T, i) => (s.pop >= T.minPop ? i : t), 0);
      // Recruitment toward a garrison target
      const targetG = s.pop * (0.1 + 0.12 * arch.mil) * (1 + 0.5 * s.buildings.barracks) * (wars ? 1.5 : 1) * getMods(f).recruit;
      if (s.garrison < targetG && f.treasury > 0) { const add = Math.min((targetG - s.garrison) * 0.05, s.pop * 0.02); s.garrison += add; s.pop -= add * 0.5; }
      income += (s.pop * 0.012 + s.ore * s.buildings.mine * 1.3 + s.buildings.market * s.pop * 0.009) * arch.income * getMods(f).income;
      upkeep += s.garrison * 0.03;
    }
    f.treasury += income - upkeep; note(f, 'taxes', income); if (f.empire) f.empire.revenue += (income - f.empire.revenue) * (f.empire.revenue ? 0.05 : 1); note(f, 'garrisons', -upkeep);
    if (f.treasury < 0) { for (const s of own) s.garrison *= 0.97; f.cohesion -= 0.8; }
    f.peakSites = Math.max(f.peakSites, own.length);
    w.stats.peakEver = Math.max(w.stats.peakEver || 0, own.length);
    // Automatic building (every site every 3 ticks) — grows camps into towns and cities
    if (w.tick % 3 === 0) {
      for (const s of own) {
        const used = Object.values(s.buildings).reduce((a, b) => a + b, 0);
        if (used >= TIERS[s.tier].slots + (s.expanded || 0)) continue;
        const threatened = s.neighbors.some((n) => { const o = w.sites[n].owner; return o != null && o !== f.id && atWar(w, f.id, o); });
        const pick = chooseBuilding(w, s, f, threatened);
        const cost = Math.round(BUILD[pick].cost * (1 - getMods(f).buildDiscount));
        if (available(f, 'cities') >= cost + 20) { spend(f, 'cities', cost); s.buildings[pick]++; }
      }
    }
    // tier-up announcements for big settlements
    for (const s of own) {
      if (s.tier > (s._announced || 0) && s.tier >= 3) { log(w, 'settlement', `${SN(w, s.id)} of ${f.name} grew into a ${TIERS[s.tier].name}`, { faction: f.id, site: s.id }); }
      s._announced = Math.max(s._announced || 0, s.tier);
    }
    f._dist = dist;
  }
}

// ───────────── Combat along borders (supply lines matter) ─────────────
function supply(f, s) {
  const d = f._dist?.get(s.id);
  return d === undefined ? 0.35 : Math.max(0.5, 1 - 0.07 * d);
}

function stepCombat(w) {
  if (!w.wars.size) return;
  const order = w.rng.shuffle(w.sites.map((s) => s.id));
  for (const id of order) {
    const a = w.sites[id];
    if (a.owner == null) continue;
    const fa = w.factions.get(a.owner);
    for (const nid of a.neighbors) {
      const b = w.sites[nid];
      if (b.owner == null || b.owner === a.owner || !atWar(w, a.owner, b.owner)) continue;
      const fb = w.factions.get(b.owner);
      const war = w.wars.get(key(fa.id, fb.id));
      const send = a.garrison * 0.35 * supply(fa, a) * (0.7 + fa.cohesion / 300) * (1 + 0.025 * Math.min(fa.momentum, 16));
      if (send < 0.5) continue;
      const people = b.pop * 0.02 + militia(b);
      const def = (b.garrison + people) * b.defense * (1 + 0.35 * b.buildings.wall + 0.6 * b.buildings.fort) * getMods(fb).defense * supply(fb, b);
      const rnd = w.rng.range(0.8, 1.2);
      const dmgToDef = ((send * 0.3 * rnd) / (b.defense * (1 + 0.6 * b.buildings.fort))) * (shielded(fb) ? 0.35 : 1);
      const dmgToAtk = def * 0.12 * w.rng.range(0.8, 1.2);
      b.garrison = Math.max(0, b.garrison - shareLoss(b, dmgToDef));
      if (b.garrison === 0) b.pop = Math.max(1, b.pop - dmgToDef * 0.1);
      a.garrison = Math.max(0, a.garrison - dmgToAtk);
      war.exh[fa.id] += dmgToAtk * 0.02;
      war.exh[fb.id] += dmgToDef * 0.02;
      if (b.garrison < 0.5 && send > 3) {
        // Offline protection: a sleeping player's capital cannot fall, and they lose at most 2 places per absence.
        if (shielded(fb) && (fb.capital === b.id || fb.offlineLosses >= 2)) b.garrison = 0.6;
        else { if (shielded(fb)) fb.offlineLosses++; capture(w, a, b, fa, fb, send); }
      }
    }
  }
}

export function shareLoss(s, n) { // the soldiers of a colony take their part of the losses
  const m = militia(s); if (m <= 0) return n; const part = n * m / (m + s.garrison + 0.01), c = s.colony;
  if (c.kind === 'military') c.men = Math.max(0, c.men - part); else c.quartered = Math.max(0, c.quartered - part);
  return n - part;
}

export function capture(w, a, b, fa, fb, send) {
  const wasCap = fb.capital === b.id;
  b.owner = fa.id; b.conquered = w.tick; onColonyTaken(b);
  const move = Math.min(a.garrison * 0.5, send * 0.6);
  a.garrison -= move; b.garrison = move;
  b.pop *= 0.85;
  for (const k of Object.keys(b.buildings)) b.buildings[k] = Math.floor(b.buildings[k] * 0.7);
  b.buildings.wall = 0;
  const spoils = Math.max(0, fb.treasury * 0.08);
  fb.treasury -= spoils; fa.treasury += spoils;
  fa.cohesion = clamp(fa.cohesion + 3, 0, 100);
  fa.momentum += 1; fb.momentum = Math.max(0, fb.momentum - 1);
  fb.cohesion -= 4;
  log(w, 'captured', `${fa.name} took ${SN(w, b.id)} from ${fb.name}${wasCap ? ' — the capital fell' : ''}`, { a: fa.id, b: fb.id, site: b.id });
  onSiteCaptured(w, fb, b);
  { const war = w.wars.get(key(fa.id, fb.id)); if (war?.score) war.score[fa.id] += wasCap ? 4 : 2; }
  if (!wasCap && w.rng.chance(fa.archetype === 'warmonger' ? 0.2 : 0.05)) {
    b.owner = null; b.pop *= 0.3; b.garrison = 0; delete b.colony; delete b.expanded; delete b.conquered; for (const k of Object.keys(b.buildings)) b.buildings[k] = 0;
    log(w, 'razed', `${fa.name} razed ${SN(w, b.id)} to the ground`, { a: fa.id, site: b.id });
    return;
  }
  if (wasCap) {
    fb.cohesion -= 25;
    const rest = w.sites.filter((s) => s.owner === fb.id);
    if (rest.length) fb.capital = rest.reduce((m, s) => (s.pop > m.pop ? s : m), rest[0]).id;
  }
}

// ───────────── AI diplomacy and expansion ─────────────
export function borderFactions(w, f) {
  const out = new Set();
  for (const s of sitesOf(w, f)) for (const n of s.neighbors) { const o = w.sites[n].owner; if (o != null && o !== f.id) out.add(o); }
  return [...out];
}

function stepAI(w) {
  for (const f of [...w.factions.values()]) {
    if (!(f.ai || f.bot) || (w.tick + f.id) % 4 !== 0 || !w.factions.has(f.id)) continue;
    const arch = ARCHETYPES[f.archetype];
    const nb = borderFactions(w, f).map((id) => w.factions.get(id));
    const myPower = powerOf(w, f);
    // Peace
    for (const war of warsOf(w, f)) {
      const other = w.factions.get(war.a === f.id ? war.b : war.a);
      const ratio = myPower / (powerOf(w, other) + 1);
      const tired = war.exh[f.id] > (f.archetype === 'warmonger' ? 25 : 12);
      if ((tired || ratio < 0.4 || w.tick - war.start > 250) && w.rng.chance(0.35)) {
        if (war.exh[other.id] > 6 || ratio < 0.4 || w.rng.chance(0.4)) makePeace(w, f.id, other.id, 40);
      }
    }
    // War declaration
    if (warsOf(w, f).length < arch.maxWars && w.tick > 40) {
      for (const g of w.rng.shuffle(nb)) {
        if (atWar(w, f.id, g.id) || allied(w, f.id, g.id) || bound(w, f.id, g.id) || (w.truces.get(key(f.id, g.id)) ?? 0) > w.tick || newcomer(w, g)) continue;
        const ratio = myPower / (estPower(w, f, g) + 1);
        const incentive = arch.aggr * (ratio - 0.9) + (g.cohesion < 40 ? 0.4 : 0) + (g.kind === 'player' ? -0.2 : 0) + (shielded(g) ? -0.4 : 0) + 0.3 * (f.grudge[g.id] || 0);
        if (incentive > 0.3 && w.rng.chance(0.12 * arch.aggr * w.activity)) {
          declareWar(w, f.id, g.id, { reason: (f.grudge[g.id] || 0) > 0.5 ? 'revenge' : 'conquest' });
          for (const [vid, v] of [...w.vassals.entries()]) { // vassals answer their lord's call to arms, and defend their lord
            if (v.lord === f.id && vid !== g.id && !atWar(w, vid, g.id) && !allied(w, vid, g.id) && w.rng.chance(0.7)) declareWar(w, vid, g.id, { reason: 'oath' });
            if (v.lord === g.id && vid !== f.id && !atWar(w, vid, f.id) && !allied(w, vid, f.id) && w.rng.chance(0.7)) declareWar(w, vid, f.id, { reason: 'oath' });
          }
          for (const k of [...w.alliances]) {
            const [p, q] = k.split('-').map(Number);
            const callTarget = p === g.id ? q : q === g.id ? p : null;
            const callMine = p === f.id ? q : q === f.id ? p : null;
            if (callTarget != null && callTarget !== f.id && w.factions.get(callTarget)?.ai && !allied(w, callTarget, f.id) && w.rng.chance(0.35)) declareWar(w, callTarget, f.id, { reason: 'defence' });
            if (callMine != null && callMine !== g.id && w.factions.get(callMine)?.ai && !allied(w, callMine, g.id) && w.rng.chance(0.35)) declareWar(w, callMine, g.id, { reason: 'defence' });
          }
          break;
        }
      }
    }
    // Alliances: common enemy or common fear of a hegemon
    const myAllies = [...w.alliances].filter((k) => k.split('-').map(Number).includes(f.id)).length;
    if (myAllies < 2) {
      const enemies = new Set(warsOf(w, f).map((x) => (x.a === f.id ? x.b : x.a)));
      const biggest = [...w.factions.values()].reduce((m, x) => (sitesOf(w, x).length > sitesOf(w, m).length ? x : m), f);
      for (const g of nb) {
        if (!g.ai || allied(w, f.id, g.id) || atWar(w, f.id, g.id)) continue;
        const shared = warsOf(w, g).some((x) => enemies.has(x.a === g.id ? x.b : x.a));
        const fear = biggest.id !== f.id && biggest.id !== g.id && sitesOf(w, biggest).length > 2 * sitesOf(w, f).length;
        if ((shared && w.rng.chance(0.3)) || (fear && w.rng.chance(0.04))) { formAlliance(w, f.id, g.id); break; }
      }
    }
    // Betrayal / strain
    for (const k of [...w.alliances]) {
      const [p, q] = k.split('-').map(Number);
      if (p !== f.id && q !== f.id) continue;
      const other = w.factions.get(p === f.id ? q : p);
      if (!other) continue;
      if (f.cohesion < 30) breakAlliance(w, f.id, other.id, 'internal crisis');
      else if (w.rng.chance(arch.betray) && myPower > 2 * powerOf(w, other)) { breakAlliance(w, f.id, other.id, 'betrayal'); declareWar(w, f.id, other.id); }
    }
    // Colonise free neighbouring land
    if (f.treasury > 90 && w.rng.chance(0.5)) {
      for (const s of w.rng.shuffle([...sitesOf(w, f)])) {
        if (s.pop < 35) continue;
        const free = s.neighbors.filter((n) => w.sites[n].owner == null);
        if (!free.length) continue;
        const t = w.sites[free.reduce((b, n) => (w.sites[n].fertility > w.sites[b].fertility ? n : b), free[0])];
        t.owner = f.id; t.pop = 8; t.garrison = 2; s.pop -= 8; f.treasury -= 60;
        log(w, 'colony', `${f.name} founded a colony at ${SN(w, t.id)}`, { faction: f.id, site: t.id });
        break;
      }
    }
    aiExtras(w, f, nb);
    aiArmies(w, f);
  }
}

// ───────────── Rise and fall: cohesion, secession, collapse, extinction ─────────────
function stepCohesion(w) {
  for (const f of w.factions.values()) {
    const own = sitesOf(w, f);
    const n = own.length;
    if (!n) continue;
    const dist = f._dist || new Map();
    let sum = 0;
    for (const s of own) sum += dist.get(s.id) ?? 6;
    const avgDist = sum / n;
    const temples = Math.min(8, own.reduce((a, s) => a + s.buildings.temple, 0));
    const exh = warsOf(w, f).reduce((a, x) => a + x.exh[f.id], 0);
    const delta = 0.25 + 0.08 * temples + (f.archetype === 'builder' ? 0.1 : 0)
      - 0.07 * Math.max(0, n - 8) - 0.25 * Math.max(0, avgDist - 3) - 0.05 * exh
      + 0.004 * ((f.justice ?? 50) - 50);
    f.cohesion = clamp(f.cohesion + delta, -20, 100);
    // Succession crises hit large states at random
    if (n >= 8 && w.rng.chance(0.002 * (n - 7))) { f.cohesion -= 20; log(w, 'crisis', `${f.name} is shaken by a succession crisis`, { faction: f.id }); }
  }
  for (const f of [...w.factions.values()]) {
    if (!f.ai || !w.factions.has(f.id)) continue;
    const n = sitesOf(w, f).length;
    if (n >= 3 && f.cohesion < 8) collapse(w, f);
    else if (n >= 3 && f.cohesion < 25 && w.rng.chance(0.12)) secede(w, f);
    else if (n >= 3 && f.cohesion < 45 && hasRebelGovernor(f) && w.rng.chance(0.05)) secede(w, f); // a disloyal governor raises the standard of revolt early
  }
}

// A conspiracy brings its own leader, its share of the land, and war; a player who leads one rules what they take.
export function secede(w, f, { rebel: chief = null, share: part = null, war = false, player = false } = {}) {
  const own = sitesOf(w, f);
  const dist = f._dist || new Map();
  const cands = own.filter((s) => s.id !== f.capital).sort((a, b) => (dist.get(b.id) ?? 9) - (dist.get(a.id) ?? 9));
  if (!cands.length) return null;
  const rebel = chief ?? pickRebelGovernor(w, f);
  const seed = rebel ? w.sites[rebel.site] : w.rng.pick(cands.slice(0, 3));
  const limit = Math.max(1, Math.floor(own.length * (part ?? w.rng.range(0.25, 0.45))));
  const region = [seed.id];
  const seen = new Set(region);
  for (let i = 0; i < region.length && region.length < limit; i++) {
    for (const nb of w.sites[region[i]].neighbors) {
      const s = w.sites[nb];
      if (s.owner === f.id && s.id !== f.capital && !seen.has(s.id) && region.length < limit) { seen.add(s.id); region.push(s.id); }
    }
  }
  const share = region.length / own.length;
  const cap = region.reduce((m, id) => (w.sites[id].pop > w.sites[m].pop ? id : m), region[0]);
  const g = createFaction(w, { siteId: cap, parent: f.id, treasury: Math.max(0, f.treasury * share), cohesion: 65, origin: 'secession', parentName: f.name, initMembers: false, ...(rebel ? { leader: rebel.name } : {}), ...(player ? { kind: 'player', archetype: 'builder' } : {}) });
  f.treasury -= Math.max(0, f.treasury * share);
  for (const id of region) w.sites[id].owner = g.id;
  f.cohesion = Math.min(100, f.cohesion + 18);
  reindex(w);
  const regionSet = new Set(region), restSet = new Set(own.filter((x) => !regionSet.has(x.id)).map((x) => x.id));
  const parts = [{ faction: f, sites: restSet }, { faction: g, sites: regionSet }];
  distributeMembers(w, f, parts, { rebel, rebelPart: parts[1] });
  log(w, 'secession', `${g.name} broke away from ${f.name}, taking ${region.length} place${region.length > 1 ? 's' : ''} led by ${g.leader}${chief ? ' — a conspiracy had prepared it in secret' : rebel ? ' — the governor raised the banner of revolt' : ''}`, { a: g.id, b: f.id });
  const roll = w.rng.next();
  if (war || roll < 0.45) declareWar(w, g.id, f.id, { civil: true });
  else if (roll < 0.65) formAlliance(w, g.id, f.id);
  else w.truces.set(key(g.id, f.id), w.tick + 30);
  return g;
}

function collapse(w, f) {
  const own = [...sitesOf(w, f)];
  const oldCapital = f.capital;
  const k = Math.min(own.length, 2 + w.rng.int(3));
  const seeds = [own.reduce((m, s) => (s.pop > m.pop ? s : m), own[0])];
  while (seeds.length < k) { // farthest-first so successors are geographically distinct
    let best = null, bd = -1;
    for (const s of own) {
      const dmin = Math.min(...seeds.map((t) => Math.hypot(t.x - s.x, t.y - s.y)));
      if (dmin > bd) { bd = dmin; best = s; }
    }
    seeds.push(best);
  }
  const groups = seeds.map(() => []);
  for (const s of own) {
    let bi = 0, bd = Infinity;
    seeds.forEach((t, i) => { const d = Math.hypot(t.x - s.x, t.y - s.y); if (d < bd) { bd = d; bi = i; } });
    groups[bi].push(s);
  }
  const treasury = f.treasury;
  const made = [], parts = [];
  groups.forEach((grp, i) => {
    if (!grp.length) return;
    const cap = grp.reduce((m, s) => (s.pop > m.pop ? s : m), grp[0]);
    if (i === 0) { f.capital = cap.id; f.cohesion = 55; f.treasury = treasury * grp.length / own.length; made.push(f); parts.push({ faction: f, sites: new Set(grp.map((x) => x.id)) }); return; }
    const g = createFaction(w, { siteId: cap.id, parent: f.id, treasury: treasury * grp.length / own.length, cohesion: 60, origin: 'successor', parentName: f.name, direction: compass(seeds[0], seeds[i]), initMembers: false });
    for (const s of grp) s.owner = g.id;
    made.push(g); parts.push({ faction: g, sites: new Set(grp.map((x) => x.id)) });
  });
  reindex(w);
  distributeMembers(w, f, parts, { capital: oldCapital });
  log(w, 'collapse', `${f.name} collapsed into ${made.length} successor states: ${made.map((m) => m.name).join(', ')}`, { faction: f.id });
  for (const m of made) if (m.id !== f.id) w.chronicle.get(m.id)?.events.push(w.events[w.events.length - 1]);
  reindex(w);
  for (let i = 0; i < made.length; i++) for (let j = i + 1; j < made.length; j++) {
    const r = w.rng.next();
    if (r < 0.35) declareWar(w, made[i].id, made[j].id, { civil: true });
    else if (r < 0.55) formAlliance(w, made[i].id, made[j].id);
    else w.truces.set(key(made[i].id, made[j].id), w.tick + 30);
  }
}

function cleanup(w) {
  reindex(w);
  for (const f of [...w.factions.values()]) {
    const own = sitesOf(w, f);
    if (own.length) { if (w.sites[f.capital].owner !== f.id) f.capital = own.reduce((m, s) => (s.pop > m.pop ? s : m), own[0]).id; continue; }
    // Extinct: remnants become wandering bands, restarting the cycle
    w.factions.delete(f.id);
    for (const k of [...w.wars.keys()]) { const x = w.wars.get(k); if (x.a === f.id || x.b === f.id) w.wars.delete(k); }
    for (const k of [...w.alliances]) if (k.split('-').map(Number).includes(f.id)) w.alliances.delete(k);
    { const c = w.chronicle.get(f.id); if (c) { c.died = w.tick; c.cause = 'destroyed'; } if (f.bot) (w.botQueue ||= []).push(w.tick + 40); }
    dropFactionLinks(w, f);
    log(w, 'extinct', `${f.name} was wiped from the map after ${w.tick - f.born} days (peak ${f.peakSites} places)`, { faction: f.id });
    const survivors = Math.floor(f.treasury > 0 ? 4 + w.rng.int(6) : 0);
    if (survivors >= 4) { const q = spawnSquad(w, survivors); if (q) q.born = w.tick; }
  }
  // Dissolve hopelessly weak, cut-off micro-states back into bands
  for (const f of [...w.factions.values()]) {
    if (!f.ai) continue;
    const own = sitesOf(w, f);
    if (own.length === 1 && own[0].pop < 6 && f.treasury < 0) {
      own[0].owner = null; own[0].garrison = 0;
      { const c = w.chronicle.get(f.id); if (c) { c.died = w.tick; c.cause = 'dissolved'; } }
      log(w, 'dissolved', `${f.name} dissolved as its last settlement starved`, { faction: f.id });
      w.factions.delete(f.id);
      for (const k of [...w.wars.keys()]) { const x = w.wars.get(k); if (x.a === f.id || x.b === f.id) w.wars.delete(k); }
      for (const k of [...w.alliances]) if (k.split('-').map(Number).includes(f.id)) w.alliances.delete(k);
      dropFactionLinks(w, f);
    }
  }
  reindex(w);
}

// ───────────── Disasters free up land so new bands can settle ─────────────
function stepDisasters(w) {
  for (const f of w.factions.values()) f.momentum *= 0.98;
  if (w.tick % 20 !== 0 || !w.rng.chance(0.5)) return;
  const kinds = ['plague', 'famine', 'drought'];
  const kind = w.rng.pick(kinds);
  const centre = w.rng.pick(w.sites).id;
  const region = new Set([centre]);
  let frontier = [centre];
  for (let d = 0; d < 2; d++) { const nxt = []; for (const c of frontier) for (const n of w.sites[c].neighbors) if (!region.has(n)) { region.add(n); nxt.push(n); } frontier = nxt; }
  let freed = 0;
  for (const id of region) {
    const s = w.sites[id];
    s.pop *= 0.55; s.garrison *= 0.7;
    const isCap = s.owner != null && w.factions.get(s.owner)?.capital === id;
    if (s.owner != null && !isCap && s.pop < 9) { s.owner = null; s.garrison = 0; for (const k of Object.keys(s.buildings)) s.buildings[k] = Math.floor(s.buildings[k] / 2); freed++; }
  }
  log(w, 'disaster', `A ${kind} struck near ${SN(w, centre)} (${region.size} places hit, ${freed} abandoned)`, { site: centre });
}


// ═════════════ Features: trade routes, bounties, espionage, offline protection ═════════════
export const shielded = (f) => f.kind === 'player' && !f.online;

// ── Presence and offline protection ──
export function setPlayerOnline(w, factionId, online) {
  const f = w.factions.get(factionId);
  if (!f || f.kind !== 'player' || f.online === online) return false;
  f.online = online;
  if (!online) f.offlineLosses = 0;
  log(w, 'presence', online ? `${f.leader} of ${f.name} woke and returned to the wasteland` : `${f.leader} of ${f.name} went to sleep in their bed; ${f.name} is under protection`, { faction: f.id });
  return true;
}

function stepPresence(w) {
  for (const f of [...w.factions.values()]) {
    if (!f.bot) continue; // scripted players come and go like real ones; humans call setPlayerOnline
    if (f.online ? w.rng.chance(0.004) : w.rng.chance(0.01)) setPlayerOnline(w, f.id, !f.online);
  }
  w.onlinePlayers = [...w.factions.values()].filter((f) => f.kind === 'player' && f.online).length;
  // Fewer players online -> a busier NPC world, so empty servers do not freeze; many players -> calmer NPCs.
  w.activity = clamp(1.3 - 0.04 * w.onlinePlayers, 0.6, 1.3);
}

// ── Espionage and fog of war ──
export function recruitSpy(w, f, targetId) {
  const g = w.factions.get(targetId);
  if (!g || g.id === f.id || f.treasury < 25) return false;
  f.treasury -= 25;
  const before = f.spies[targetId] || 0;
  f.spies[targetId] = Math.min(1, before + 0.25);
  f._spyLog ||= {};
  if (!before && w.tick - (f._spyLog[targetId] ?? -999) > 150) { f._spyLog[targetId] = w.tick; log(w, 'spy', `${f.name} planted agents in ${g.name}`, { a: f.id, b: g.id }); }
  if (w.rng.chance(0.1)) {
    f.treasury -= 10; f.spies[targetId] = Math.max(0, f.spies[targetId] - 0.25);
    g.grudge[f.id] = (g.grudge[f.id] || 0) + 1;
    log(w, 'spy_caught', `${g.name} caught ${f.name}'s agents at court and holds a grudge`, { a: g.id, b: f.id });
  }
  return true;
}

// What faction f believes about g's strength: exact with a full spy network, up to +/-50% with none.
export function estPower(w, f, g) {
  const real = powerOf(w, g);
  const lvl = f.spies[g.id] || 0;
  const err = 0.5 * (1 - lvl);
  return err === 0 ? real : real * (1 + w.rng.range(-err, err));
}

function stepIntel(w) {
  for (const f of w.factions.values()) {
    for (const [id, v] of Object.entries(f.spies)) { const nv = v * 0.997; if (nv < 0.02 || !w.factions.has(Number(id))) delete f.spies[id]; else f.spies[id] = nv; }
    for (const [id, v] of Object.entries(f.grudge)) { const nv = v * 0.995; if (nv < 0.05 || !w.factions.has(Number(id))) delete f.grudge[id]; else f.grudge[id] = nv; }
  }
}

// ── Trade routes and caravans ──
function routePath(w, a, b) {
  const fa = w.factions.get(a), fb = w.factions.get(b);
  const ok = (s) => { if (s.owner == null || s.owner === a || s.owner === b) return true; return !atWar(w, s.owner, a) && !atWar(w, s.owner, b); };
  const from = fa.capital, to = fb.capital, prev = new Map([[from, null]]), q = [from];
  while (q.length) {
    const c = q.shift();
    if (c === to) break;
    for (const n of w.sites[c].neighbors) if (!prev.has(n) && ok(w.sites[n])) { prev.set(n, c); q.push(n); }
  }
  if (!prev.has(to)) return null;
  const path = []; for (let c = to; c != null; c = prev.get(c)) path.unshift(c);
  return path.length <= 11 ? path : null;
}

const routesOf = (w, id) => [...w.routes.values()].filter((r) => r.a === id || r.b === id);

export function establishRoute(w, a, b) {
  const fa = w.factions.get(a), fb = w.factions.get(b);
  if (!fa || !fb || a === b || atWar(w, a, b) || w.routes.has(key(a, b)) || fa.treasury < 30) return null;
  if (routesOf(w, a).length >= 3 || routesOf(w, b).length >= 3) return null;
  const path = routePath(w, a, b);
  if (!path) return null;
  fa.treasury -= 30;
  const r = { a: Math.min(a, b), b: Math.max(a, b), path, since: w.tick, volume: 0, guard: false, raided: 0, caravans: 0 };
  w.routes.set(key(a, b), r);
  log(w, 'trade', `${fa.name} and ${fb.name} opened a caravan route from ${SN(w, path[0])} to ${SN(w, path[path.length - 1])} (${path.length - 1} days' travel)`, { a, b });
  return r;
}

export function guardRoute(w, a, b, on = true) {
  const r = w.routes.get(key(a, b));
  if (!r) return false;
  r.guard = on;
  return true;
}

function cutRoute(w, r, why) {
  w.routes.delete(key(r.a, r.b));
  log(w, 'route_cut', `The caravan route between ${w.factions.get(r.a)?.name} and ${w.factions.get(r.b)?.name} was cut (${why})`, { a: r.a, b: r.b });
}

function stepTrade(w) {
  for (const r of [...w.routes.values()]) {
    const fa = w.factions.get(r.a), fb = w.factions.get(r.b);
    if (!fa || !fb) { w.routes.delete(key(r.a, r.b)); continue; }
    if (atWar(w, r.a, r.b)) { cutRoute(w, r, 'war'); continue; }
    const ca = w.sites[fa.capital], cb = w.sites[fb.capital];
    const value = Math.sqrt(ca.pop * cb.pop) * 0.012 + 0.8 * (ca.buildings.market + cb.buildings.market);
    fa.treasury += value * ARCHETYPES[fa.archetype].income * getMods(fa).merchant; fb.treasury += value * ARCHETYPES[fb.archetype].income * getMods(fb).merchant;
    fa.cohesion = Math.min(100, fa.cohesion + 0.05); fb.cohesion = Math.min(100, fb.cohesion + 0.05);
    r.volume += value;
    if (r.guard) fa.treasury -= 0.4; // caravan guards cost upkeep, paid by the founder
    if (w.tick % 60 === 0 && w.rng.chance(0.4)) { r.caravans++; log(w, 'trade', `A caravan of ${fa.name} and ${fb.name} arrived safely from ${SN(w, r.path[0])} to ${SN(w, r.path[r.path.length - 1])}`, { a: r.a, b: r.b }); }
    // Raiders: enemies holding ground on the road, and bandits in unclaimed country.
    for (const sid of r.path) {
      const s = w.sites[sid];
      const hostile = s.owner != null && s.owner !== r.a && s.owner !== r.b && (atWar(w, s.owner, r.a) || atWar(w, s.owner, r.b));
      const p = (hostile ? 0.04 : s.owner == null ? 0.008 : 0) * (r.guard || getMods(fa).guards >= 1 ? 0.3 : 1);
      if (p && w.rng.chance(p)) {
        const loot = 8 + r.volume * 0.02;
        fa.treasury = Math.max(0, fa.treasury - loot / 2); fb.treasury = Math.max(0, fb.treasury - loot / 2);
        const thief = hostile ? w.factions.get(s.owner) : null;
        if (thief) thief.treasury += loot;
        r.raided++;
        log(w, 'raid', `${thief ? thief.name : 'Bandits'} raided a caravan of ${fa.name} and ${fb.name} near ${SN(w, sid)}, taking ${Math.round(loot)} gold`, { a: r.a, b: r.b, ...(thief ? { faction: thief.id } : {}) });
        if (r.raided >= 3 && !r.guard) { cutRoute(w, r, 'too many raids'); break; }
        break;
      }
    }
  }
}

// ── Bounties and hunters ──
export function placeBounty(w, issuerId, targetId, amount) {
  const f = w.factions.get(issuerId), t = w.factions.get(targetId);
  amount = Math.floor(amount);
  if (!f || !t || issuerId === targetId || amount < 20 || f.treasury < amount) return null;
  if (w.bounties.some((b) => b.issuer === issuerId && b.target === targetId)) return null;
  f.treasury -= amount; // held in escrow until claimed or expired
  const b = { id: w.nextBountyId++, issuer: issuerId, target: targetId, amount, placed: w.tick, expires: w.tick + 300 };
  w.bounties.push(b);
  log(w, 'bounty_placed', `${f.name} posted a bounty of ${amount} gold on ${t.leader} of ${t.name}`, { a: issuerId, b: targetId });
  return b;
}

function stepBounties(w) {
  for (const b of [...w.bounties]) {
    const issuer = w.factions.get(b.issuer), target = w.factions.get(b.target);
    const drop = () => { w.bounties.splice(w.bounties.indexOf(b), 1); };
    if (!target) { if (issuer) issuer.treasury += b.amount * 0.7; drop(); continue; }
    if (w.tick >= b.expires) {
      if (issuer) issuer.treasury += b.amount * 0.5;
      log(w, 'bounty_expired', `The bounty on ${target.leader} of ${target.name} expired unclaimed`, { a: b.issuer, b: b.target });
      drop(); continue;
    }
    const guard = w.sites[target.capital]?.garrison ?? 0;
    const p = Math.min(0.05, 0.006 * (b.amount / 50)) * (1 + 0.04 * w.squads.size) / (1 + guard / 25);
    if (!w.rng.chance(p)) continue;
    const hunters = [...w.squads.values()];
    const squad = hunters.length ? w.rng.pick(hunters) : null;
    if (squad) squad.size += Math.max(1, Math.floor(b.amount / 40)); // paid hunters recruit more of their kind
    const old = target.leader;
    if (target.kind !== 'player') succeedRuler(w, target); // the strongest officer takes command
    if (target.kind === 'player') {
      log(w, 'bounty_claimed', `${squad ? 'A hunting party' : 'A lone hunter'} collected ${b.amount} gold for ${old} of ${target.name}, who respawned at their bed`, { a: b.issuer, b: b.target });
    } else {
      target.cohesion -= 12; target.momentum = 0;
      log(w, 'bounty_claimed', `${squad ? 'A hunting party' : 'A lone hunter'} collected ${b.amount} gold for the head of ${old} of ${target.name}; ${target.leader} took command`, { a: b.issuer, b: b.target });
    }
    drop();
  }
}

// ── AI use of the new systems ──
function aiExtras(w, f, nb) {
  const arch = ARCHETYPES[f.archetype];
  // Open trade with peaceful neighbours (builders and opportunists love it, warmongers rarely bother).
  if (routesOf(w, f.id).length < 2 && f.treasury > 80 && w.rng.chance(f.archetype === 'warmonger' ? 0.02 : 0.12)) {
    const cands = nb.filter((g) => !atWar(w, f.id, g.id) && !w.routes.has(key(f.id, g.id))).sort((x, y) => popOf(w, y) - popOf(w, x));
    for (const g of cands) if (establishRoute(w, f.id, g.id)) break;
  }
  // The founder of a route (lower id) pays for caravan guards once it is rich enough.
  if (f.treasury > 220) for (const r of routesOf(w, f.id)) if (r.a === f.id && !r.guard && w.rng.chance(0.2)) r.guard = true;
  // Bounties on the leaders of enemies we are fighting.
  if (f.treasury > 150 && w.rng.chance(0.03)) {
    for (const war of warsOf(w, f)) { const o = war.a === f.id ? war.b : war.a; if (placeBounty(w, f.id, o, 40 + w.rng.int(61))) break; }
  }
  // Intelligence on the neighbours we might fight or fear.
  if (f.treasury > 120 && w.rng.chance(arch.aggr > 1 ? 0.25 : 0.12)) {
    const t = nb.filter((g) => (f.spies[g.id] || 0) < 0.6);
    if (t.length) recruitSpy(w, f, w.rng.pick(t).id);
  }
}

function dropFactionLinks(w, f) {
  for (const a of armiesOf(w, f.id)) w.armies.delete(a.id);
  // Bounties on a dead target are refunded at once (70%); bounties it had posted simply lapse.
  for (const b of [...w.bounties]) {
    if (b.target === f.id) { const iss = w.factions.get(b.issuer); if (iss) iss.treasury += b.amount * 0.7; w.bounties.splice(w.bounties.indexOf(b), 1); }
    else if (b.issuer === f.id) w.bounties.splice(w.bounties.indexOf(b), 1);
  }
  w.vassals.delete(f.id);
  for (const [vid, v] of [...w.vassals.entries()]) if (v.lord === f.id) w.vassals.delete(vid);
  for (const r of [...w.routes.values()]) if (r.a === f.id || r.b === f.id) w.routes.delete(key(r.a, r.b));
}

// ───────────── Tick ─────────────
export function step(w) {
  w.tick++;
  if (!w.bySite) reindex(w);
  stepSquads(w);
  stepBots(w);
  stepPresence(w);
  stepHierarchy(w);
  stepEconomy(w);
  stepEmpires(w);
  stepColonies(w);
  stepIntrigue(w);
  stepTrade(w);
  stepCaravans(w);
  stepVassals(w);
  stepIntel(w);
  stepAI(w);
  stepCommanders(w);
  stepArmies(w);
  stepBounties(w);
  stepCombat(w);
  stepDisasters(w);
  cleanup(w);
  stepCohesion(w);
  cleanup(w);
  if (w.tick % 25 === 0) record(w);
}

export function summarize(w) {
  const facs = [...w.factions.values()].map((f) => ({ f, n: sitesOf(w, f).length })).sort((a, b) => b.n - a.n);
  return {
    tick: w.tick,
    factions: w.factions.size,
    ownedSites: w.sites.filter((s) => s.owner != null).length,
    totalSites: w.sites.length,
    squads: w.squads.size,
    wars: w.wars.size,
    alliances: w.alliances.size,
    cities: w.sites.filter((s) => s.tier === 4).length,
    towns: w.sites.filter((s) => s.tier === 3).length,
    top: facs[0] ? `${facs[0].f.name} (${rankOf(facs[0].n)}, ${facs[0].n})` : '-',
    topSites: facs[0]?.n ?? 0,
  };
}

function record(w) { w.history.push(summarize(w)); }

export function snapshot(w) {
  return {
    tick: w.tick,
    sites: w.sites.map((s) => ({ id: s.id, name: s.name, x: s.x, y: s.y, owner: s.owner, tier: s.tier, pop: Math.round(s.pop), garrison: Math.round(s.garrison), colony: s.colony?.kind ?? null, terrain: s.terrain, neighbors: s.neighbors })),
    factions: [...w.factions.values()].map((f) => ({ id: f.id, name: f.name, leader: f.leader, bot: !!f.bot, born: f.born, kind: f.kind, archetype: f.archetype, parent: f.parent, sites: sitesOf(w, f).length, rank: rankOf(sitesOf(w, f).length), cohesion: Math.round(f.cohesion), treasury: Math.round(f.treasury), troops: Math.round(troopsOf(w, f)), pop: Math.round(popOf(w, f)), title: titleOf(f, sitesOf(w, f).length), members: f.members.length, jailed: f.members.filter((m) => m.jail).length, justice: Math.round(f.justice), tech: f.tech, dynasty: f.empire?.dynasty ?? null, online: f.online, intel: Math.round(100 * Object.values(f.spies).reduce((a, v) => a + v, 0) / Math.max(1, Object.keys(f.spies).length)) })),
    wars: [...w.wars.values()].map((x) => ({ a: x.a, b: x.b, start: x.start, civil: x.civil, reason: x.reason, score: x.score })),
    alliances: [...w.alliances].map((k) => k.split('-').map(Number)),
    squads: [...w.squads.values()].map((q) => ({ id: q.id, site: q.site, size: q.size })),
    routes: [...w.routes.values()].map((r) => ({ a: r.a, b: r.b, path: r.path, volume: Math.round(r.volume), guard: r.guard, raided: r.raided })),
    bounties: w.bounties.map((b) => ({ id: b.id, issuer: b.issuer, target: b.target, amount: b.amount, expires: b.expires })),
    season: seasonOf(w.tick),
    armies: [...w.armies.values()].map((a) => { const f = w.factions.get(a.faction); const g = a.general != null && f ? f.members.find((m) => m.id === a.general) : null; return { id: a.id, faction: a.faction, troops: Math.round(a.troops), morale: Math.round(a.morale), supply: Math.round(a.supply), site: a.site, path: a.path, mission: a.mission, target: a.target, general: g ? g.name : null }; }),
    vassals: [...w.vassals.entries()].map(([vassal, v]) => ({ vassal, lord: v.lord, until: v.until })),
    activity: Number(w.activity.toFixed(2)), onlinePlayers: w.onlinePlayers,
  };
}

export function run(w, ticks) { for (let i = 0; i < ticks; i++) step(w); return w; }
