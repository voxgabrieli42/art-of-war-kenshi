// Agricultural colonies of an empire. Military ones are given to troops on newly conquered land: they farm, hold the region and
// are fed from the capital until they can feed themselves. Inland ones are worked by peasants with livestock of the state.
// The people of a colony marry, have children and build houses. At harvest the state takes its 60%; a tax governor and a tax
// magistrate collect it under the Chamberlain of the National Treasury.
import { log, sitesOf, clamp, atWar } from './sim.js';
import { memberOf } from './hierarchy.js';
import { priceLevel, available, spend, weight, controlled, canServe, dispatch, automatic, minor, LIFE_YEAR, ADULT } from './empire.js';

export const STATE_SHARE = 0.6, CONQUEST_DAYS = 720; // how long taken land counts as newly conquered
const EATS = 0.5, GRAIN_PRICE = 0.05, LIVESTOCK_PRICE = 3, HARVEST_DAY = 269; // grain per person and day; cats for a measure of grain; the last day of autumn
const fail = (reason) => ({ ok: false, reason });
export const newlyTaken = (w, s) => s.conquered != null && w.tick - s.conquered < CONQUEST_DAYS;
const inland = (w, s) => s.neighbors.every((n) => w.sites[n].owner == null || w.sites[n].owner === s.owner);
export const peopleOf = (c) => c.men + c.women + c.children;
const maxColonies = (w, f) => Math.max(1, Math.floor(sitesOf(w, f).length / 4));
export const coloniesOf = (w, f) => sitesOf(w, f).filter((s) => s.colony);
// Soldiers who farm still fight for their land, and so do the troops quartered in a village.
export const militia = (s) => (s.colony ? (s.colony.kind === 'military' ? s.colony.men * 0.7 * (s.colony.weapons >= s.colony.men * 0.3 ? 1 : 0.6) : s.colony.quartered) : 0);

export function foundColony(w, f, s, kind, n) {
  if (!s || s.owner !== f.id || s.id === f.capital) return fail('a colony goes to one of your places, not the capital');
  if (s.colony) return fail('there is a colony already');
  if (!['military', 'farm'].includes(kind)) return fail('kind: military or farm');
  if (f.members.some((m) => m.fief === s.id)) return fail('that place is the estate of a prince or duke');
  if (coloniesOf(w, f).length >= maxColonies(w, f)) return fail('one colony for every four places at most');
  n = Math.floor(n ?? (kind === 'military' ? s.garrison * 0.5 : 12)); if (!(n >= 4 && n <= 200)) return fail('from 4 to 200 settlers');
  if (kind === 'military') { if (!newlyTaken(w, s)) return fail('troops are only granted land where you conquered it lately'); if (n > s.garrison * 0.8) return fail('the garrison cannot spare that many'); }
  else { if (!inland(w, s)) return fail('a farming colony goes inland, away from other nations'); if (n > s.pop * 0.4) return fail('too few people live there'); }
  const herd = Math.ceil(n / 2), cost = Math.round((30 + herd * LIVESTOCK_PRICE) * priceLevel(f) ** 0.5); if (available(f, 'cities') < cost) return fail(`that costs ${cost} gold`);
  spend(f, 'cities', cost); if (kind === 'military') s.garrison -= n; else s.pop -= n;
  s.colony = { kind, since: w.tick, men: kind === 'military' ? n : n / 2, women: kind === 'military' ? 0 : n / 2, children: 0, houses: Math.ceil(n / 4), livestock: herd, granary: n * EATS * 30, weapons: kind === 'military' ? n : 0, quartered: 0, remit: true, selfSufficient: false, harvest: 0, sent: 0 };
  log(w, 'agro_colony', kind === 'military' ? `${f.name} gave ${n} soldiers land to farm and hold at ${s.name}` : `${f.name} settled ${n} peasants with livestock of the state at ${s.name}`, { faction: f.id, site: s.id });
  return { ok: true, cost };
}

export const officer = (f, s, role) => f.members.find((m) => m.colony?.site === s.id && m.colony.role === role && !m.jail) ?? null;
// What sticks to somebody's fingers on the way to the treasury, as a share.
export function leak(w, f, s) {
  const k = (m) => (m && !controlled(m) ? (0.4 + 0.6 * m.skill) * (m.loyalty / 100) : 0);
  return clamp(0.42 - 0.16 * k(officer(f, s, 'governor')) - 0.12 * k(officer(f, s, 'magistrate')) - 0.12 * weight(w, f, 'treasurer'), 0.02, 0.5);
}

function live(s) {
  const c = s.colony, adults = c.men + c.women, hungry = c.kind === 'military' && c.granary <= 0;
  if (c.kind === 'military' && c.women < c.men * 0.9) { const come = Math.min(0.02 + 0.006 * c.men, s.pop * 0.002); c.women += come; s.pop = Math.max(1, s.pop - come); } // the soldiers find wives in the region
  if (!hungry && peopleOf(c) < c.houses * 5) c.children += (Math.min(c.men, c.women) * 0.3) / LIFE_YEAR; // a child every three years or so for each couple
  const grown = c.children / (ADULT * LIFE_YEAR); c.children -= grown; c.men += grown / 2; c.women += grown / 2;
  const die = 0.012 / LIFE_YEAR + (hungry ? 0.004 : 0); c.men *= 1 - die; c.women *= 1 - die; if (hungry) c.children *= 0.994;
  if (c.houses * 5 < peopleOf(c) * 1.15 + 2 && peopleOf(c) < 60 + 140 * s.fertility) c.houses += 0.004 * adults * (c.kind === 'farm' ? 1 : 0.7);
  c.livestock = Math.max(c.livestock, Math.min(adults, c.livestock * (1 + 0.15 / LIFE_YEAR))); c.weapons *= 0.9995;
  c.granary = Math.max(0, c.granary - ((c.kind === 'military' ? c.men : 0) + c.quartered) * EATS); // the state feeds its soldiers; everybody else lives off their own share
}

// Reaped once a year. Good land and livestock decide how much there is; soldiers in a village get in the way.
export function reap(w, f, s) {
  const c = s.colony, adults = c.men + c.women, beasts = Math.min(1, c.livestock / Math.max(1, adults * 0.5));
  const got = adults * (260 + 620 * s.fertility) * (0.6 + 0.4 * beasts) * (c.quartered > 1 ? 0.75 : 1) * w.rng.range(0.8, 1.15);
  const state = got * STATE_SHARE, lost = state * leak(w, f, s), kept = got - state, need = (c.women + c.children * 0.5 + (c.kind === 'farm' ? c.men : 0)) * EATS * 160; // gardens and animals give the rest
  if (kept < need) { const short = 1 - kept / need; c.children *= 1 - 0.3 * short; c.women *= 1 - 0.1 * short; if (c.kind === 'farm') c.men *= 1 - 0.1 * short; }
  for (const m of [officer(f, s, 'governor'), officer(f, s, 'magistrate')]) if (m) { m.wealth = (m.wealth || 0) + lost * GRAIN_PRICE * 0.5; m.skill = Math.min(1, m.skill + 0.01); }
  c.granary += state - lost; c.harvest = Math.round(got);
  const year = ((c.kind === 'military' ? c.men : 0) + c.quartered) * EATS * 360, was = c.selfSufficient; c.selfSufficient = c.granary >= year;
  if (c.selfSufficient && !was && c.kind === 'military') log(w, 'growth', `The military colony of ${f.name} at ${s.name} feeds itself now`, { faction: f.id, site: s.id });
  const spare = c.granary - year * 1.15; c.sent = 0; if (!c.remit || spare < 20) return;
  const load = { home: true, grain: spare * 0.5, cats: spare * 0.5 * GRAIN_PRICE };
  if (dispatch(w, f, { kind: 'convoy', from: s.id, to: f.capital, load })) { c.granary -= spare; c.sent = Math.round(load.cats); }
}
function provision(w, f, s) { // grain and weapons for soldiers on foreign soil, from the state's grain and the war fund
  const c = s.colony; if (c.kind !== 'military') return;
  const need = c.men * EATS * 60, arms = Math.max(0, c.men - c.weapons);
  if ((c.granary > need && arms < 5) || [...w.messengers.values()].some((m) => m.kind === 'convoy' && m.to === s.id && m.faction === f.id)) return;
  const grain = Math.max(0, need * 2 - c.granary), stock = Math.min(f.empire.grain, grain), cost = (grain - stock) * GRAIN_PRICE + arms; if (available(f, 'war') < cost + 10) return;
  if (dispatch(w, f, { kind: 'convoy', to: s.id, load: { grain, weapons: arms } })) { f.empire.grain -= stock; spend(f, 'war', cost); }
}
function appointTo(f, s, m, role) { for (const x of f.members) if (x.colony?.site === s.id && x.colony.role === role) delete x.colony; m.colony = { site: s.id, role }; m.job = 'unassigned'; }
export function quarter(s, n) { s.garrison += s.colony.quartered - n; s.colony.quartered = n; }

function staffColonies(w, f) {
  for (const s of coloniesOf(w, f)) for (const role of ['governor', 'magistrate']) {
    if (officer(f, s, role)) continue;
    const m = f.members.filter((x) => canServe(w, f, x) && !x.office && !x.house && x.warden == null && !x.colony && x.fief == null && x.kind !== 'player' && !['governor', 'marshal', 'steward'].includes(x.rank)).sort((a, b) => b.skill * b.loyalty - a.skill * a.loyalty)[0];
    if (m) appointTo(f, s, m, role);
  }
}
function aiColonies(w, f) {
  const own = sitesOf(w, f), war = [...w.wars.values()].some((x) => x.a === f.id || x.b === f.id);
  if (coloniesOf(w, f).length < maxColonies(w, f) && available(f, 'cities') > 120) {
    const ok = (s) => !s.colony && s.id !== f.capital && !f.members.some((m) => m.fief === s.id), best = (l) => l.sort((a, b) => b.fertility - a.fertility)[0];
    const taken = best(own.filter((s) => ok(s) && newlyTaken(w, s) && s.garrison >= 14)), quiet = best(own.filter((s) => ok(s) && s.pop > 60 && s.fertility > 0.35 && inland(w, s)));
    if (taken) foundColony(w, f, taken, 'military', Math.min(30, Math.floor(taken.garrison * 0.45))); else if (quiet) foundColony(w, f, quiet, 'farm', 16);
  }
  const enemyNear = (s) => s.neighbors.some((n) => w.sites[n].neighbors.some((k) => w.sites[k].owner != null && atWar(w, f.id, w.sites[k].owner)));
  for (const s of coloniesOf(w, f)) if (s.colony.kind === 'farm') { if (war && !s.colony.quartered && s.garrison > 12 && enemyNear(s)) quarter(s, Math.floor(s.garrison * 0.4)); else if (!war && s.colony.quartered) quarter(s, 0); }
}

export function stepColonies(w) {
  for (const s of w.sites) {
    const c = s.colony; if (!c) continue;
    const f = s.owner != null ? w.factions.get(s.owner) : null;
    if (!f?.empire || peopleOf(c) < 3) { s.pop += peopleOf(c); if (f) s.garrison += c.quartered; delete s.colony; continue; } // no empire to run it: an ordinary village from now on
    live(s); if (w.tick % 360 === HARVEST_DAY) reap(w, f, s); if ((w.tick + s.id) % 10 === 0) provision(w, f, s);
    if (c.kind === 'military' && newlyTaken(w, s)) f.cohesion = clamp(f.cohesion + 0.01, -20, 100); // the region stays quiet
  }
  for (const f of w.factions.values()) {
    for (const m of f.members) if (m.colony && (w.sites[m.colony.site]?.owner !== f.id || !w.sites[m.colony.site].colony)) delete m.colony;
    if (!f.empire) continue;
    const e = f.empire; e.grain *= 0.9995; // mice and damp
    for (const a of w.armies.values()) if (a.faction === f.id && e.grain > a.troops * EATS) { e.grain -= a.troops * EATS * 0.5; f.treasury += a.troops * 0.02; } // the state's grain feeds its armies
    if ((automatic(f) || e.delegate) && (w.tick + f.id) % 10 === 0) staffColonies(w, f);
    if (automatic(f) && (w.tick + f.id) % 10 === 5) aiColonies(w, f);
  }
}
// A conquered colony is a village of farmers without its soldiers.
export function onColonyTaken(s) {
  const c = s.colony; if (!c) return;
  for (const k of ['men', 'women', 'children', 'livestock', 'granary', 'weapons', 'houses']) c[k] *= 0.6;
  if (c.kind === 'military') c.men *= 0.5;
  c.quartered = 0; c.kind = 'farm'; c.selfSufficient = false;
}

const RUN = ['chancellor', 'treasurer'], at = (w, f, o) => { const s = w.sites[o.site]; return s && s.owner === f.id && s.colony ? s : null; }, NONE = 'there is no colony of yours';
export const COLONIAL = {
  found_colony: { who: RUN, run: (w, f, m, o) => foundColony(w, f, w.sites[o.site], o.kind, o.amount) },
  appoint_colony: { who: RUN, run: (w, f, m, o) => { const s = at(w, f, o), t = memberOf(f, o.member); if (!s) return fail(NONE); if (!['governor', 'magistrate'].includes(o.role)) return fail('role: governor or magistrate'); if (!canServe(w, f, t) || minor(w, t)) return fail('that person cannot serve now'); appointTo(f, s, t, o.role); return { ok: true }; } },
  quarter_troops: { who: ['field_commander'], run: (w, f, m, o) => { const s = at(w, f, o), n = Math.floor(o.amount); if (!s || s.colony.kind !== 'farm') return fail('troops are quartered in farming colonies'); if (!(n >= 0) || n > s.garrison + s.colony.quartered) return fail('there are not that many troops'); if (n > 0 && ![...w.wars.values()].some((x) => x.a === f.id || x.b === f.id)) return fail('only in wartime'); quarter(s, n); return { ok: true }; } },
  set_remittance: { who: RUN, run: (w, f, m, o) => { const s = at(w, f, o); if (!s) return fail(NONE); s.colony.remit = o.on !== false; return { ok: true }; } },
  give_livestock: { who: RUN, run: (w, f, m, o) => { const s = at(w, f, o), n = Math.floor(o.amount); if (!s) return fail(NONE); if (!(n >= 1 && n <= 200)) return fail('from 1 to 200 animals'); if (available(f, 'cities') < n * LIVESTOCK_PRICE) return fail(`that costs ${n * LIVESTOCK_PRICE} gold`); spend(f, 'cities', n * LIVESTOCK_PRICE); s.colony.livestock += n; return { ok: true }; } },
};
