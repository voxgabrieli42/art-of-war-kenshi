import { makeRng } from './rng.js';
import { placeName } from './names.js';

export const TERRAINS = [
  { name: 'plains',   defense: 1.0, fertility: [0.5, 0.9],  ore: [0, 0.3] },
  { name: 'forest',   defense: 1.2, fertility: [0.4, 0.7],  ore: [0, 0.3] },
  { name: 'desert',   defense: 1.0, fertility: [0.05, 0.3], ore: [0.1, 0.5] },
  { name: 'hills',    defense: 1.4, fertility: [0.2, 0.5],  ore: [0.3, 0.8] },
  { name: 'swamp',    defense: 1.1, fertility: [0.2, 0.5],  ore: [0, 0.2] },
  { name: 'mountain', defense: 1.6, fertility: [0.05, 0.25], ore: [0.5, 1.0] },
];

export const TIERS = [
  { name: 'camp',    minPop: 0,   slots: 2 },
  { name: 'outpost', minPop: 20,  slots: 4 },
  { name: 'village', minPop: 50,  slots: 6 },
  { name: 'town',    minPop: 110, slots: 9 },
  { name: 'city',    minPop: 240, slots: 13 },
];

export function generateWorld({ seed = 1, sites = 120, size = 1000 } = {}) {
  const rng = makeRng(seed);
  const pts = [];
  const minDist = (size * 0.7) / Math.sqrt(sites);
  for (let tries = 0; pts.length < sites && tries < sites * 80; tries++) {
    const x = rng.range(0, size), y = rng.range(0, size);
    if (pts.every((p) => Math.hypot(p.x - x, p.y - y) >= minDist)) pts.push({ x, y });
  }
  const list = pts.map((p, id) => {
    const t = rng.pick(TERRAINS);
    return {
      id, x: p.x, y: p.y, terrain: t.name, defense: t.defense,
      fertility: rng.range(...t.fertility), ore: rng.range(...t.ore),
      name: null, neighbors: [], owner: null, pop: 0, tier: 0, garrison: 0,
      buildings: { farm: 0, housing: 0, mine: 0, market: 0, wall: 0, barracks: 0, temple: 0, fort: 0 },
    };
  });
  const used = new Set();
  for (const st of list) { for (let k = 0; k < 20; k++) { const n = placeName(rng, st.terrain); if (!used.has(n)) { used.add(n); st.name = n; break; } } st.name ||= `Site ${st.id}`; }
  const link = (a, b) => {
    if (a !== b && !list[a].neighbors.includes(b)) { list[a].neighbors.push(b); list[b].neighbors.push(a); }
  };
  const d = (a, b) => Math.hypot(list[a].x - list[b].x, list[a].y - list[b].y);
  for (const s of list) {
    list.map((o) => o.id).filter((i) => i !== s.id).sort((a, b) => d(s.id, a) - d(s.id, b)).slice(0, 3)
      .forEach((n) => link(s.id, n));
  }
  // Join any disconnected components by their closest pair.
  for (;;) {
    const comp = new Array(list.length).fill(-1);
    let nc = 0;
    for (const s of list) {
      if (comp[s.id] !== -1) continue;
      const stack = [s.id]; comp[s.id] = nc;
      while (stack.length) for (const n of list[stack.pop()].neighbors) if (comp[n] === -1) { comp[n] = nc; stack.push(n); }
      nc++;
    }
    if (nc === 1) break;
    let best = null;
    for (const a of list) for (const b of list) {
      if (comp[a.id] < comp[b.id]) { const dd = d(a.id, b.id); if (!best || dd < best.dd) best = { a: a.id, b: b.id, dd }; }
    }
    link(best.a, best.b);
  }
  return {
    seed, size, rng, tick: 0, sites: list,
    factions: new Map(), squads: new Map(), wars: new Map(), alliances: new Set(), truces: new Map(),
    events: [], stats: { events: {} }, history: [],
    seq: 0, nextFactionId: 1, nextSquadId: 1, usedNames: new Set(used), chronicle: new Map(), bots: [], routes: new Map(), vassals: new Map(), accounts: new Map(), armies: new Map(), nextArmyId: 1, messengers: new Map(), nextMessengerId: 1, plots: new Map(), nextPlotId: 1, bounties: [], nextBountyId: 1, nextMemberId: 1, activity: 1, onlinePlayers: 0,
  };
}
