// How an army is organised and led. Sizes, from the largest: brigade, regiment, battalion, platoon, squad, section. An army is
// made of units one step smaller, each with its leader and its own order, so a commander can direct them like in a strategy game.
// What the units do changes how the army attacks, defends and lives. With every unit in line, nothing changes.
import { clamp, log, SN, sitesOf } from './sim.js';
import { memberOf } from './hierarchy.js';
import { armiesOf, hopCost } from './armies.js';
import { pathBetween, minor } from './empire.js';
import { personName } from './names.js';
import { makeRng } from './rng.js';

export const SIZES = [ // least troops, who leads it, who stands in
  { type: 'brigade', from: 150, lead: 'General', second: 'Vice-general' },
  { type: 'regiment', from: 100, lead: 'General', second: 'Assistant general' },
  { type: 'battalion', from: 35, lead: 'Major' },
  { type: 'platoon', from: 15, lead: 'Sergeant' },
  { type: 'squad', from: 6, lead: 'Squad leader' },
  { type: 'section', from: 2, lead: 'Head of section' },
];
export const sizeOf = (n) => SIZES.find((s) => Math.round(n) >= s.from) ?? SIZES[SIZES.length - 1];
const PART = { brigade: 50, regiment: 36, battalion: 17, platoon: 8, squad: 3, section: 1000 }; // troops in each unit of an army that size
export const MAX_UNITS = 12, MAX_DETACHED = 4;

// attack and defence: share added or taken; loss: how much of the casualties falls on them; supply: days of food found each day
export const UNIT_ORDERS = {
  line:     { attack: 0, defence: 0, loss: 1 },
  assault:  { attack: 0.4, defence: -0.2, loss: 1.6 },
  hold:     { attack: -0.35, defence: 0.4, loss: 0.7 },
  flank:    { attack: 0.5, defence: -0.1, loss: 1.3 },      // only works while others hold the enemy in front
  skirmish: { attack: 0.05, defence: 0.15, loss: 0.8 },
  forage:   { attack: -0.7, defence: -0.4, loss: 0.5, supply: 2.5 },
  reserve:  { attack: -0.6, defence: 0, loss: 0.2, morale: 1.2 },
  sabotage: { attack: -0.5, defence: -0.5, loss: 1.1, works: 1 }, // special forces against walls and forts
};

function newUnit(army, n, i, rng) { const u = { id: army.nextUnit = (army.nextUnit || 0) + 1, name: '', n, order: 'line', leader: { name: personName(rng), skill: rng.range(0.3, 0.8), member: null }, special: false }; u.name = `${i + 1}`; return u; }
export function unitsOf(army) { // made when first needed, always the same way for the same army
  if (!army.units?.length) {
    const rng = makeRng(army.id * 7919 + army.born), k = clamp(Math.floor(army.troops / PART[sizeOf(army.troops).type]), 1, MAX_UNITS);
    army.units = Array.from({ length: k }, (_, i) => newUnit(army, army.troops / k, i, rng));
  }
  return army.units;
}
// After losses or reinforcements: losses fall on the units by what they were doing, newcomers are shared out. Units of one person join another.
export function settleUnits(army) {
  if (!army.units) return;
  let have = army.units.reduce((a, u) => a + u.n, 0), diff = army.troops - have;
  if (diff < 0) {
    const w = army.units.map((u) => u.n * UNIT_ORDERS[u.order].loss), t = w.reduce((a, b) => a + b, 0) || 1;
    army.units.forEach((u, i) => { u.n = Math.max(0, u.n + (diff * w[i]) / t); }); have = army.units.reduce((a, u) => a + u.n, 0);
  }
  const k = have > 0 ? army.troops / have : 1; for (const u of army.units) u.n *= k;
  while (army.units.length > 1) { const i = army.units.findIndex((u) => u.n < 2); if (i < 0) break; const [u] = army.units.splice(i, 1), to = army.units.reduce((a, b) => (b.n < a.n ? b : a)); to.n += u.n; takeIn(to, u.men); }
}
// Members who serve in a unit without leading it: men, a list of member ids. The troops are counted apart.
function takeIn(u, men) { if (men?.length) u.men = [...new Set([...(u.men ?? []), ...men])]; }
const leave = (w, f, id) => { for (const a of armiesOf(w, f.id)) for (const u of a.units ?? []) if (u.men?.includes(id)) u.men = u.men.filter((x) => x !== id); };
// Where somebody serves: the army they lead, the unit they lead, or the unit they are in. null: nowhere.
export function postOf(w, f, m) {
  const show = (as, a, u) => ({ as, army: a.id, armyName: a.name ?? null, unit: u?.id ?? null, name: u ? u.name : a.name ?? null, type: sizeOf(u ? u.n : a.troops).type, troops: Math.round(u ? u.n : a.troops), site: a.site });
  const all = armiesOf(w, f.id), led = all.find((a) => a.general === m.id); if (led) return show('general', led);
  for (const as of ['leader', 'soldier']) for (const a of all) { const u = a.units?.find((x) => (as === 'leader' ? x.leader.member === m.id : x.men?.includes(m.id))); if (u) return show(as, a, u); }
  return null;
}
const skillOf = (f, u) => { const m = u.leader.member != null ? memberOf(f, u.leader.member) : null; return m && !m.jail ? m.skill : u.leader.skill; };
// How well trained a unit is: how much it is worth, and how easily it panics (battle.js). Battles teach, up to crack troops.
export const TRAINING = { recruit: { power: 0.85, fear: 2.2 }, trained: { power: 1, fear: 1 }, veteran: { power: 1.1, fear: 0.6 }, crack: { power: 1.2, fear: 0.35 }, special: { power: 1.3, fear: 0.2 } };
export const TRAIN_LADDER = ['recruit', 'trained', 'veteran', 'crack'];
export const trainOf = (army, u) => u.train ?? (u.special ? 'special' : army.levy ? 'recruit' : army.elite ? 'crack' : 'trained');
const PANIC = { attack: -0.9, defence: -0.6, loss: 1.6 }; // a unit in panic for a day: it obeys no order
export function tactics(f, army) {
  const out = { attack: 1, defence: 1, loss: 1, supply: 0, morale: 0, works: 0 }; if (!army.units || army.units.every((u) => u.order === 'line' && !u.panic && trainOf(army, u) === 'trained')) return out;
  const total = army.units.reduce((a, u) => a + u.n, 0) || 1, pinned = army.units.filter((u) => ['hold', 'line', 'assault'].includes(u.order)).reduce((a, u) => a + u.n, 0) / total >= 0.35; out.loss = 0;
  for (const u of army.units) {
    const o = u.panic ? PANIC : UNIT_ORDERS[u.order], share = u.n / total, k = (0.7 + 0.6 * skillOf(f, u) + (u.special ? 0.3 : 0)) * TRAINING[trainOf(army, u)].power, good = (v) => (v > 0 ? v * k : v);
    if (u.order === 'line' && !u.panic) { out.attack += share * (TRAINING[trainOf(army, u)].power - 1); out.defence += share * (TRAINING[trainOf(army, u)].power - 1); }
    out.attack += share * (u.order === 'flank' && !pinned ? -0.2 : good(o.attack)); out.defence += share * good(o.defence); out.loss += share * (1 + (o.loss - 1) * 0.5);
    out.supply += share * (o.supply || 0); out.morale += share * (o.morale || 0); out.works += (o.works || 0) * (u.special ? 1 : 0.3) * Math.min(1, u.n / 4) * k;
  }
  out.works = Math.min(0.5, out.works * 0.12); return out;
}
export const eliteFactor = (army) => 1 + 0.5 * Math.min(1, (army.elite || 0) / Math.max(1, army.troops));

// High commanders travel to an army and take over when they arrive.
export function stepCommanders(w) {
  for (const a of w.armies.values()) {
    if (!a.incoming || w.tick < a.incoming.at) continue;
    const f = w.factions.get(a.faction), m = f && memberOf(f, a.incoming.member); delete a.incoming; if (!m || m.jail) continue;
    for (const b of armiesOf(w, f.id)) if (b.general === m.id) b.general = null;
    a.general = m.id; a.morale = clamp(a.morale + 8, 0, 100); log(w, 'command', `${m.name} took command of the army of ${f.name} at ${SN(w, a.site)}`, { faction: f.id, site: a.site });
  }
}
export const commandBonus = (f, army) => { const m = army.general != null ? memberOf(f, army.general) : null; return m ? (m.office === 'field_commander' ? 1.15 : m.office === 'cavalry_general' ? 1.1 : 1) * (m.rank === 'ruler' ? 1.15 : 1) : 1; };
export const marchFactor = (f, army) => { const m = army.general != null ? memberOf(f, army.general) : null; return m?.office === 'cavalry_general' ? 0.7 : 1; };
export function dispatchCommander(w, f, m, army) {
  const now = armiesOf(w, f.id).find((a) => a.general === m.id), from = now ? now.site : m.site; if (now === army) return { ok: false, reason: 'they already lead it' };
  const path = from === army.site ? [] : pathBetween(w, from, army.site, (s) => s.owner == null || s.owner === f.id || s.id === army.site) ?? pathBetween(w, from, army.site);
  const days = path.reduce((a, id, i) => a + Math.max(1, Math.round(hopCost(w, i ? path[i - 1] : from, id) / 2)), 0); army.incoming = { member: m.id, at: w.tick + Math.max(1, days) }; return { ok: true, days: Math.max(1, days) };
}

// Whole numbers for people to read, that still add up to the army.
export function showUnits(f, army) {
  const list = unitsOf(army), total = Math.round(army.troops), n = list.map((u) => Math.floor(u.n)); let left = total - n.reduce((a, b) => a + b, 0); for (let i = 0; left > 0 && n.length; i = (i + 1) % n.length, left--) n[i]++;
  return list.map((u, i) => { const z = sizeOf(n[i]), m = u.leader.member != null ? memberOf(f, u.leader.member) : null; return { id: u.id, name: u.name, type: z.type, troops: n[i], order: u.order, special: u.special, train: trainOf(army, u), panic: !!u.panic, leader: { title: z.lead, name: m ? m.name : u.leader.name, member: m ? m.id : null }, men: (u.men ?? []).map((id) => memberOf(f, id)).filter(Boolean).map((x) => ({ id: x.id, name: x.name })) }; });
}

// ───────────── Orders ─────────────
const fail = (reason) => ({ ok: false, reason });
// Who may direct an army: the ruler, a marshal, the high commanders and the general who leads it.
export const commands = (f, m, army) => m.rank === 'ruler' || m.rank === 'marshal' || m.office === 'field_commander' || m.office === 'cavalry_general' || army?.general === m.id;
const own = (w, f, id) => { const a = w.armies.get(id); return a && a.faction === f.id ? a : null; };
const withUnit = (fn) => (w, f, m, o) => { const a = own(w, f, o.army); if (!a) return fail('not one of your armies'); if (!commands(f, m, a)) return fail('you do not command that army'); unitsOf(a); settleUnits(a); const u = a.units.find((x) => x.id === o.unit); return u || o.unit == null ? fn(w, f, m, o, a, u) : fail('no such unit'); };
const needUnit = (fn) => withUnit((w, f, m, o, a, u) => (u ? fn(w, f, m, o, a, u) : fail('which unit?')));
export const UNIT_COMMANDS = {
  unit_order: withUnit((w, f, m, o, a, u) => { // without a unit: the whole army
    if (!UNIT_ORDERS[o.order]) return fail(`order: ${Object.keys(UNIT_ORDERS).join(', ')}`); for (const x of u ? [u] : a.units) x.order = o.order; return { ok: true };
  }),
  name_unit: needUnit((w, f, m, o, a, u) => { if (!o.name) return fail('what name?'); u.name = String(o.name).slice(0, 30); return { ok: true }; }),
  lead_unit: needUnit((w, f, m, o, a, u) => { const t = memberOf(f, o.member); if (!t || t.jail || t.rank === 'ruler' || t.mission != null || minor(w, t)) return fail('that person cannot lead a unit'); if (armiesOf(w, f.id).some((x) => x.general === t.id || x.units?.some((y) => y.leader.member === t.id))) return fail('they already lead troops'); u.leader = { ...u.leader, member: t.id }; leave(w, f, t.id); return { ok: true }; }),
  // Serve in a unit. Anybody may join one or leave it themselves; a commander also places others. Without a unit: the smallest one.
  serve_unit: (w, f, m, o) => {
    const t = o.member == null ? m : memberOf(f, o.member); if (!t) return fail('unknown person');
    if (o.on === false) { const p = postOf(w, f, t); if (p?.as !== 'soldier') return fail('they serve in no unit'); if (t !== m && !commands(f, m, w.armies.get(p.army))) return fail('you do not command that army'); leave(w, f, t.id); return { ok: true }; }
    const a = own(w, f, o.army); if (!a) return fail('not one of your armies'); if (t !== m && !commands(f, m, a)) return fail('you do not command that army');
    if (t.jail || t.rank === 'ruler' || t.house === 'empress' || t.mission != null || minor(w, t)) return fail('that person cannot serve now');
    if (['general', 'leader'].includes(postOf(w, f, t)?.as)) return fail('they already lead troops');
    unitsOf(a); settleUnits(a); const u = o.unit == null ? a.units.reduce((x, y) => (y.n < x.n ? y : x)) : a.units.find((x) => x.id === o.unit); if (!u) return fail('no such unit');
    leave(w, f, t.id); takeIn(u, [t.id]); return { ok: true, unit: u.id };
  },
  special_unit: needUnit((w, f, m, o, a, u) => { if (u.n >= 6) return fail('special forces are sections of 2 to 5: split the unit first'); if (o.on !== false && a.units.filter((x) => x.special).length >= 2) return fail('two sections of special forces at most'); u.special = o.on !== false; return { ok: true }; }),
  split_unit: needUnit((w, f, m, o, a, u) => {
    const n = Math.floor(o.amount ?? u.n / 2); if (a.units.length >= MAX_UNITS) return fail(`at most ${MAX_UNITS} units`); if (!(n >= 2) || u.n - n < 2) return fail('both parts need at least 2 troops');
    const x = newUnit(a, n, a.units.length, makeRng(a.id * 104729 + (a.nextUnit || 0))); x.order = u.order; u.n -= n; a.units.push(x); return { ok: true, unit: x.id };
  }),
  merge_units: needUnit((w, f, m, o, a, u) => { const v = a.units.find((x) => x.id === o.with); if (!v || v === u) return fail('with which unit?'); u.n += v.n; takeIn(u, v.men); u.special = u.special && u.n < 6; a.units.splice(a.units.indexOf(v), 1); return { ok: true }; }),
  detach_unit: needUnit((w, f, m, o, a, u) => { // the unit marches on its own from here
    if (a.units.length < 2) return fail('it is the whole army'); if (u.n < 3) return fail('too few to march alone'); if (armiesOf(w, f.id).filter((x) => x.detached).length >= MAX_DETACHED) return fail(`at most ${MAX_DETACHED} detachments`);
    const n = u.n, share = n / a.troops, elite = (a.elite || 0) * share; a.units.splice(a.units.indexOf(u), 1); a.troops -= n; if (a.elite) a.elite -= elite;
    const t = u.leader.member, b = { id: w.nextArmyId++, faction: f.id, general: t, troops: n, morale: a.morale, supply: Math.min(a.supply, 12), site: a.site, path: [], progress: 0, mission: 'idle', target: null, born: w.tick, idleSince: w.tick, fought: 0, detached: true, name: u.name, ...(elite ? { elite } : {}) }; w.armies.set(b.id, b); if (u.men?.length) takeIn(unitsOf(b)[0], u.men); return { ok: true, army: b.id };
  }),
  join_armies: (w, f, m, o) => { const a = own(w, f, o.army), b = own(w, f, o.with); if (!a || !b || a === b) return fail('two of your armies'); if (a.site !== b.site || a.path.length || b.path.length) return fail('both must stand at the same place'); if (!commands(f, m, a)) return fail('you do not command that army'); const t = a.troops + b.troops; a.morale = (a.morale * a.troops + b.morale * b.troops) / t; a.supply = (a.supply * a.troops + b.supply * b.troops) / t; a.troops = t; if (b.elite) a.elite = (a.elite || 0) + b.elite; const men = [a, b].flatMap((x) => (x.units ?? []).flatMap((u) => u.men ?? [])); a.units = null; if (a.general == null) a.general = b.general; if (men.length) takeIn(unitsOf(a)[0], men); w.armies.delete(b.id); return { ok: true, troops: Math.round(t) }; },
  send_commander: (w, f, m, o) => { const a = own(w, f, o.army), t = memberOf(f, o.member); if (!a) return fail('not one of your armies'); if (m.rank !== 'ruler' && m !== t) return fail('only the emperor sends the high commanders'); if (!t || !['field_commander', 'cavalry_general'].includes(t.office) || t.jail) return fail('only the High Field Commander or the General of Cavalry go between armies'); return dispatchCommander(w, f, t, a); },
};
export const aiCommanders = (w, f) => { // the emperor sends the high commanders where the fighting is
  for (const office of ['field_commander', 'cavalry_general']) { const m = f.members.find((x) => x.office === office && !x.jail && x.kind !== 'player'); if (!m || armiesOf(w, f.id).some((a) => a.general === m.id || a.incoming?.member === m.id)) continue; const a = armiesOf(w, f.id).filter((x) => !x.incoming && x.troops >= 60 && memberOf(f, x.general)?.rank !== 'ruler').sort((x, y) => y.troops - x.troops)[0]; if (a) dispatchCommander(w, f, m, a); }
  for (const a of armiesOf(w, f.id)) { unitsOf(a); const siege = a.mission === 'siege', n = a.units.length; a.units.forEach((u, i) => { u.order = a.supply < 6 && i === n - 1 && n > 2 ? 'forage' : siege && a.morale > 50 && i < n / 3 ? 'assault' : a.morale < 45 && i >= n - Math.ceil(n / 4) && n > 2 ? 'reserve' : 'line'; }); }
};
export const inPerson = (w, f) => !!f.empire || (f.archetype === 'warmonger' && sitesOf(w, f).length >= 4); // emperors and warlords may lead a campaign themselves
