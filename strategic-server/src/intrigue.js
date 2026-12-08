// What happens behind the throne: people of other courts are bribed, threatened or abducted until they serve another nation;
// conspirators prepare a rebellion in secret; and bandits and small peoples are won over by force, gold or good will.
// A person behind a character decides for themselves: nothing here ever controls, bribes or abducts a player.
import { log, sitesOf, SN, clamp, atWar, powerOf, borderFactions, secede, makeVassal, newcomer, shielded, recruitSpy } from './sim.js';
import { rulerOf, memberOf, RANK_LEVEL, memberCap, succeedRuler } from './hierarchy.js';
import { available, spend, weight, priceLevel, controlled, holder, automatic, minor, clearCourt, OFFICES, likes, please, styleOf } from './empire.js';
import { armiesOf, retreatArmy } from './armies.js';

const fail = (reason) => ({ ok: false, reason });
const CAPTIVE_DAYS = 120;
const worth = (m) => (m.rank === 'ruler' ? 4 : m.office ? 4 - OFFICES[m.office].grade : m.house ? 1.5 : RANK_LEVEL[m.rank] >= 3 ? 1.5 : 0.7); // how hard, and how useful, somebody is to turn
const watch = (w, g) => clamp(0.12 + 0.4 * weight(w, g, 'censor') + 0.1 * weight(w, g, 'guard_chamberlain'), 0, 0.7);

// The target of a secret move: a nation and one of its people. Returns an error text, or null.
function forbidden(w, f, g, t) {
  if (!g || g === f) return 'unknown nation';
  if (!t) return 'unknown person';
  if (t.kind === 'player') return 'a player decides for themselves';
  if (newcomer(w, g) || shielded(g)) return 'that nation is under protection';
  if (minor(w, t)) return 'that is a child';
  if (t.jail) return 'that person is locked up';
  return null;
}
function turn(m, f, by, how) {
  if (m.sway && m.sway.by !== f.id) { m.sway.s -= by; if (m.sway.s > 0) return m.sway.s; m.sway = { by: f.id, s: Math.min(1, -m.sway.s), how }; } // first the hold of the other master must break
  else m.sway = { by: f.id, s: clamp((m.sway?.s || 0) + by, 0, 1), how };
  return m.sway.s;
}
function caught(w, f, g, t, what) {
  g.grudge[f.id] = (g.grudge[f.id] || 0) + 0.8; f.spies[g.id] = Math.max(0, (f.spies[g.id] || 0) - 0.25);
  log(w, 'scandal', `${g.name} uncovered an attempt by ${f.name} to ${what} ${t.name}`, { a: g.id, b: f.id, site: g.capital });
}

export function bribe(w, f, g, t, amount) {
  const no = forbidden(w, f, g, t); if (no) return fail(no);
  if (!(amount >= 10 && amount <= 20000)) return fail('from 10 to 20000 gold'); if (available(f, 'politics') < amount) return fail('not enough gold');
  spend(f, 'politics', amount);
  if (w.rng.chance(watch(w, g) * (0.3 + t.loyalty / 130))) { caught(w, f, g, t, 'bribe'); return { ok: true, caught: true }; }
  t.wealth = (t.wealth || 0) + amount; // they ask for what their own state could pay
  return { ok: true, hold: Math.round(100 * Math.max(0, turn(t, f, (amount / (70 * worth(t) * priceLevel(g))) * (1.25 - t.loyalty / 100) * (0.6 + (t.ambition ?? 0.5)), 'bribed'))) };
}
export function threaten(w, f, g, t) {
  const no = forbidden(w, f, g, t); if (no) return fail(no);
  const ratio = powerOf(w, f) / (powerOf(w, g) + 1), near = armiesOf(w, f.id).some((a) => a.site === t.site || w.sites[a.site].neighbors.includes(t.site));
  if (ratio < 1.3 && !near) return fail('nobody there fears you: be much stronger, or bring an army close');
  if (t.threatened > w.tick) return fail('they were threatened a short while ago'); t.threatened = w.tick + 20;
  if (w.rng.chance(watch(w, g) * 0.8)) { caught(w, f, g, t, 'intimidate'); t.loyalty = clamp(t.loyalty + 5, 0, 100); return { ok: true, caught: true }; }
  return { ok: true, hold: Math.round(100 * Math.max(0, turn(t, f, (0.12 + 0.1 * Math.min(3, ratio) + (near ? 0.15 : 0)) * (1.2 - 0.6 * t.temper) / Math.max(1, worth(t) / 2), 'intimidated'))) };
}
export function abduct(w, f, g, t) {
  const no = forbidden(w, f, g, t); if (no) return fail(no);
  if ((f.spies[g.id] || 0) < 0.4) return fail('you need a spy network there first (40%)'); if (available(f, 'politics') < 60) return fail('the kidnappers want 60 gold');
  spend(f, 'politics', 60); const guarded = t.rank === 'ruler' ? 3 : t.house ? 1.8 : 1, at = w.sites[t.site];
  const p = clamp((0.2 + 0.5 * f.spies[g.id]) / (guarded * (1 + (g.empire?.guard || 0) * (t.site === g.capital ? 0.02 : 0) + at.garrison * 0.005)), 0.02, 0.8);
  if (!w.rng.chance(p)) { caught(w, f, g, t, 'abduct'); return { ok: true, caught: true }; }
  t.jail = { until: w.tick + CAPTIVE_DAYS, offence: `held by ${f.name}`, by: f.id }; t.order = null; g.cohesion -= t.rank === 'ruler' ? 12 : t.house === 'heir' ? 6 : 2; g.grudge[f.id] = (g.grudge[f.id] || 0) + 1;
  log(w, 'abduction', `${styleOf(w, g, t)} ${t.name} of ${g.name} was carried off from ${SN(w, t.site)}`, { b: g.id, site: t.site }); // nobody knows by whom
  return { ok: true, captive: t.id };
}
const captiveOf = (w, f, o) => { const g = w.factions.get(o.faction), t = g && memberOf(g, o.member); return t?.jail?.by === f.id ? { g, t } : null; };
function letGo(w, f, g, t, how) {
  t.jail = null;
  if (how === 'puppet') { t.sway = { by: f.id, s: Math.min(1, Math.max(t.sway?.by === f.id ? t.sway.s : 0, 0.45) + 0.3), how: 'controlled' }; log(w, 'spy', `${t.name} of ${g.name} went home as a servant of ${f.name}`, { a: f.id, b: g.id }); }
  log(w, 'court', `${t.name} came home to ${g.name}`, { faction: g.id });
}

// ───────────── What a controlled person does for the one who holds them ─────────────
export function heldBack(w, a, b) { // no emperor or counsellor-in-chief signs a war against their own master
  const f = w.factions.get(a); if (!f || !automatic(f)) return false;
  return [rulerOf(f), f.empire ? holder(w, f, 'chancellor') : null].some((m) => controlled(m) && m.sway.by === b);
}
function serveMaster(w, f, m) {
  const g = w.factions.get(m.sway.by); if (!g || g === f || m.sway.s <= 0) { delete m.sway; return; }
  m.sway.s -= 0.0016; if (!controlled(m)) return;
  g.spies[f.id] = Math.min(1, Math.max(g.spies[f.id] || 0, 0.35 + 0.12 * worth(m)));
  if (m.office === 'treasurer' || m.rank === 'ruler') { const x = Math.max(0, f.treasury) * (m.rank === 'ruler' ? 0.002 : 0.001); f.treasury -= x; g.treasury += x; }
  if (m.office === 'guard_chamberlain' && f.empire.guard > 2) f.empire.guard *= 0.995;
  if (m.rank === 'ruler' && m.sway.s > 0.85 && !w.vassals.has(f.id) && !atWar(w, f.id, g.id) && automatic(f) && sitesOf(w, g).length >= sitesOf(w, f).length / 2 && w.rng.chance(0.004)) makeVassal(w, g.id, f.id, 300);
  const army = atWar(w, f.id, g.id) ? armiesOf(w, f.id).find((a) => a.general === m.id) : null;
  if (army && army.mission !== 'return' && w.rng.chance(0.03)) { // the general's price
    if (m.sway.s > 0.85 && g.members.length < memberCap(w, g)) {
      f.members.splice(f.members.indexOf(m), 1); clearCourt(m); delete m.sway; m.rank = 'officer'; m.site = g.capital; m.loyalty = 55; g.members.push(m); army.faction = g.id; army.path = []; army.mission = 'idle'; army.idleSince = w.tick;
      log(w, 'defection', `${m.name} went over to ${g.name} with the army of ${f.name} at ${SN(w, army.site)}`, { a: g.id, b: f.id, site: army.site }); return;
    }
    retreatArmy(w, army.id);
  }
  if (w.rng.chance(0.012 * watch(w, f) * (2 - m.sway.s))) { // the Censorate at work
    const by = g.name; delete m.sway; f.grudge[g.id] = (f.grudge[g.id] || 0) + 0.8;
    if (m.rank !== 'ruler') { m.jail = { until: w.tick + 60, offence: 'corruption' }; delete m.office; m.loyalty = clamp(m.loyalty - 10, 0, 100); }
    log(w, 'scandal', `The Censorate of ${f.name} proved that ${m.name} served ${by}`, { a: f.id, b: g.id, site: f.capital });
  }
}

// ───────────── Secret rebellions ─────────────
export const plotOf = (w, f, m) => [...w.plots.values()].find((p) => p.faction === f.id && p.people.includes(m.id)) ?? null;
export function conspire(w, f, m) {
  if (m.rank === 'ruler') return fail('the ruler cannot plot against themselves'); if (m.jail || minor(w, m)) return fail('not now'); if (plotOf(w, f, m)) return fail('you are already in a plot'); if (sitesOf(w, f).length < 3) return fail('the nation is too small to split');
  const p = { id: w.nextPlotId++ * 10000 + w.rng.int(10000), faction: f.id, leader: m.id, people: [m.id], support: 0.05, secrecy: 1, backers: {}, born: w.tick }; w.plots.set(p.id, p); return { ok: true, plot: p.id };
}
export const seatOf = (w, f, m) => (m.fief != null && m.fief !== f.capital ? m.fief : m.site !== f.capital && w.sites[m.site]?.owner === f.id ? m.site : null);
export function rise(w, p) {
  const f = w.factions.get(p.faction), m = memberOf(f, p.leader); if (p.support < 0.5) return fail('too few would follow you yet (50% needed)'); if (sitesOf(w, f).length < 3) return fail('the nation is too small to split'); if (m.jail) return fail('you are locked up');
  if (m.kind !== 'player' && !f.ai) return fail('only a nation led by the computer splits by itself'); if (shielded(f)) return fail('that nation is asleep and under protection');
  const at = seatOf(w, f, m), seat = at ?? sitesOf(w, f).filter((s) => s.id !== f.capital).sort((a, b) => a.garrison - b.garrison)[0].id; w.plots.delete(p.id);
  const troops = p.people.reduce((a, id) => a + (memberOf(f, id)?.guard || 0), 0), friends = p.people.map((id) => memberOf(f, id)).filter((x) => x && x.rank !== 'ruler'); for (const x of friends) { x.site = seat; clearCourt(x); }
  const g = secede(w, f, { rebel: m, share: clamp(0.15 + 0.4 * p.support, 0.15, 0.55), war: true, player: m.kind === 'player' }); if (!g) return fail('it failed');
  w.sites[g.capital].garrison += troops + 10 * p.support; for (const [id, gold] of Object.entries(p.backers)) if (w.factions.has(Number(id))) please(g, Number(id), clamp(0.3 + gold / 300, 0, 1));
  return { ok: true, faction: g.id };
}
function plotDay(w, p) {
  const f = w.factions.get(p.faction); if (!f) { w.plots.delete(p.id); return; }
  p.people = p.people.filter((id) => { const m = memberOf(f, id); return m && m.rank !== 'ruler'; }); if (!p.people.length) { w.plots.delete(p.id); return; }
  if (!p.people.includes(p.leader)) p.leader = p.people[0];
  const anger = (60 - f.cohesion) * 0.00012 + (50 - f.justice) * 0.00006, lead = memberOf(f, p.leader);
  p.support = clamp(p.support + (0.0015 + anger + 0.0006 * p.people.length) * (0.5 + lead.skill) + (lead.guard || 0) * 0.00003, 0, 1);
  const joins = f.members.find((m) => m.kind !== 'player' && m.rank !== 'ruler' && !m.jail && !minor(w, m) && m.loyalty < 35 && !plotOf(w, f, m)); if (joins && w.rng.chance(0.01)) p.people.push(joins.id);
  if (w.rng.chance((0.0006 + 0.005 * weight(w, f, 'censor') + 0.002 * weight(w, f, 'justice_chamberlain')) * (0.6 + 0.2 * p.people.length) * (0.5 + p.support))) {
    w.plots.delete(p.id); const names = []; for (const id of p.people) { const m = memberOf(f, id); names.push(m.name); if (!m.jail) m.jail = { until: w.tick + 70, offence: 'sedition' }; delete m.office; m.order = null; }
    f.cohesion = clamp(f.cohesion + 2, -20, 100); for (const id of Object.keys(p.backers)) if (w.factions.has(Number(id))) f.grudge[id] = (f.grudge[id] || 0) + 1;
    log(w, 'plot_found', `A conspiracy in ${f.name} was uncovered: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and others' : ''} were arrested`, { faction: f.id, site: f.capital }); return;
  }
  if (lead.kind !== 'player' && f.ai && p.support > 0.55 && !lead.jail && f.cohesion < 85 && w.rng.chance(0.02)) rise(w, p);
}

// ───────────── Bandits and barbarians ─────────────
export const bandsNear = (w, f) => { const ids = new Set(sitesOf(w, f).flatMap((s) => [s.id, ...s.neighbors, ...s.neighbors.flatMap((n) => w.sites[n].neighbors)])); return [...w.squads.values()].filter((q) => ids.has(q.site)); };
const placeFor = (w, f, q) => sitesOf(w, f).reduce((b, s) => { const d = (s.x - w.sites[q.site].x) ** 2 + (s.y - w.sites[q.site].y) ** 2; return !b || d < b.d ? { s, d } : b; }, null).s;
export const bandPrice = (w, f, q) => Math.round(8 * q.size * priceLevel(f) ** 0.5 * (1 - 0.3 * weight(w, f, 'envoy_chamberlain')) * (1 - 0.6 * (q.favour?.[f.id] || 0)));
export function enlistBand(w, f, q, means) {
  const s = placeFor(w, f, q);
  if (means === 'gold') { const c = bandPrice(w, f, q); if (available(f, 'politics') < c) return fail(`they want ${c} gold`); spend(f, 'politics', c); }
  else if (means === 'force') { if (s.garrison < 3 * q.size) return fail(`you need ${3 * q.size} troops at ${s.name}`); s.garrison -= q.size * 0.3; q.size = Math.max(1, Math.round(q.size * 0.6)); f.cohesion -= 0.5; }
  else if (means === 'goodwill') { if ((q.favour?.[f.id] || 0) < 0.6) return fail('they do not trust you enough yet: send them gifts'); }
  else return fail('means: force, gold or goodwill');
  w.squads.delete(q.id); s.garrison += q.size * (means === 'goodwill' ? 1.6 : 1.2); log(w, 'enlisted', `A band of ${q.size} took service with ${f.name} at ${s.name}`, { faction: f.id, site: s.id }); return { ok: true, troops: q.size };
}
export const tribePrice = (w, f, g) => Math.round(priceLevel(f) ** 0.5 * (50 * sitesOf(w, g).length + 1.5 * sitesOf(w, g).reduce((a, s) => a + s.garrison, 0)) * (1 - 0.3 * weight(w, f, 'envoy_chamberlain')) * (1 - 0.6 * likes(g, f.id)));
export function enlistTribe(w, f, g, means) {
  if (!g || g === f) return fail('unknown nation'); if (!g.ai) return fail('that nation is led by a player'); if (sitesOf(w, g).length > 3) return fail('only small nations (up to 3 places) can be enlisted'); if (atWar(w, f.id, g.id)) return fail('you are at war with them');
  if (!borderFactions(w, f).includes(g.id)) return fail('they are too far away'); if (w.vassals.has(g.id) || w.vassals.has(f.id)) return fail('one of you already has a lord');
  if (means === 'gold') { const c = tribePrice(w, f, g); if (available(f, 'politics') < c) return fail(`they want ${c} gold`); spend(f, 'politics', c); g.treasury += c; }
  else if (means === 'force') { if (powerOf(w, f) < 4 * powerOf(w, g)) return fail('they do not fear you enough: be four times as strong'); g.grudge[f.id] = (g.grudge[f.id] || 0) + 1; g.cohesion -= 8; }
  else if (means === 'goodwill') { if (likes(g, f.id) < 0.6) return fail('they do not trust you enough yet: send them gifts'); g.cohesion = clamp(g.cohesion + 5, 0, 100); }
  else return fail('means: force, gold or goodwill');
  return makeVassal(w, f.id, g.id, means === 'goodwill' ? 600 : means === 'gold' ? 360 : 200) ? { ok: true } : fail('it is not possible now');
}
export function gift(w, f, o) {
  const amount = o.amount; if (!(amount >= 5 && amount <= 20000)) return fail('from 5 to 20000 gold'); if (available(f, 'politics') < amount) return fail('not enough gold');
  const k = 1 + 0.4 * weight(w, f, 'envoy_chamberlain');
  if (o.band != null) { const q = w.squads.get(o.band); if (!q) return fail('unknown band'); spend(f, 'politics', amount); (q.favour ||= {})[f.id] = clamp((q.favour[f.id] || 0) + (k * amount) / (12 * q.size * priceLevel(f) ** 0.5), 0, 1); return { ok: true, favour: Math.round(100 * q.favour[f.id]) }; }
  const g = w.factions.get(o.faction); if (!g || g === f) return fail('unknown nation'); spend(f, 'politics', amount); g.treasury += amount; please(g, f.id, (k * amount) / ((60 + 50 * sitesOf(w, g).length) * Math.max(1, priceLevel(f) ** 0.5))); if (g.grudge[f.id]) g.grudge[f.id] *= 0.8;
  log(w, 'gift', `${f.name} sent gifts to ${g.name}`, { a: f.id, b: g.id, site: g.capital }); return { ok: true, favour: Math.round(100 * likes(g, f.id)) };
}
export function agitate(w, f, g, amount) { // money for the enemies of another government
  if (!g || g === f) return fail('unknown nation'); if (newcomer(w, g) || shielded(g)) return fail('that nation is under protection'); if (!(amount >= 20 && amount <= 20000)) return fail('from 20 to 20000 gold'); const k = amount / priceLevel(g); if (available(f, 'politics') < amount) return fail('not enough gold');
  spend(f, 'politics', amount); if (g.agitated > w.tick) return fail('your agitators are still at work there'); g.agitated = w.tick + 20; g.cohesion -= Math.min(5, k / 50); const p = [...w.plots.values()].find((x) => x.faction === g.id); if (p) { p.support = clamp(p.support + k / 800, 0, 1); p.backers[f.id] = (p.backers[f.id] || 0) + amount; }
  if (w.rng.chance(watch(w, g))) { g.grudge[f.id] = (g.grudge[f.id] || 0) + 1; log(w, 'scandal', `${g.name} found gold of ${f.name} among its agitators`, { a: g.id, b: f.id, site: g.capital }); return { ok: true, caught: true }; }
  return { ok: true, plot: !!p };
}

// ───────────── Every day ─────────────
export function stepIntrigue(w) {
  for (const f of [...w.factions.values()]) {
    for (const m of [...f.members]) {
      if (m.sway) serveMaster(w, f, m);
      if (m.jail?.by != null && !w.factions.has(m.jail.by)) m.jail = null; // the captor is gone; a captive whose time is up is let go with the other prisoners
    }
    const r = rulerOf(f); if (r?.jail?.by != null && r.jail.until - w.tick < CAPTIVE_DAYS - 60 && automatic(f)) { log(w, 'court', `${f.name} gave its captive ruler ${r.name} up for lost`, { faction: f.id }); succeedRuler(w, f); }
    if (f.empire && f.ai && (w.tick + f.id) % 6 === 0) { // discontent looks for a leader
      const m = f.members.find((x) => x.rank !== 'ruler' && x.kind !== 'player' && !x.jail && !minor(w, x) && x.loyalty < 25 + 40 * (x.ambition ?? 0.3) && (x.office || x.house || x.fief != null || x.rank === 'governor') && !plotOf(w, f, x)); if (m && w.rng.chance(0.05)) conspire(w, f, m);
    }
    if (automatic(f) && (w.tick + f.id) % 12 === 0) scheme(w, f);
  }
  for (const p of [...w.plots.values()]) plotDay(w, p);
}
function scheme(w, f) { // the computer's own secret service
  if (available(f, 'politics') < 90 || !(f.empire ? w.rng.chance(0.5) : w.rng.chance(0.08))) return;
  const near = borderFactions(w, f).map((id) => w.factions.get(id)).filter((g) => g && !newcomer(w, g) && !shielded(g)), bands = bandsNear(w, f);
  if (f.empire && bands.length && w.rng.chance(0.35)) { const q = w.rng.pick(bands); if (!enlistBand(w, f, q, 'force').ok && bandPrice(w, f, q) < available(f, 'politics') * 0.5) enlistBand(w, f, q, 'gold'); return; }
  const small = near.filter((g) => g.ai && sitesOf(w, g).length <= 3 && !w.vassals.has(g.id) && !atWar(w, f.id, g.id));
  if (f.empire && small.length && w.rng.chance(0.4)) { const g = w.rng.pick(small); if (likes(g, f.id) >= 0.6) enlistTribe(w, f, g, 'goodwill'); else if (f.archetype === 'warmonger' && powerOf(w, f) > 6 * powerOf(w, g)) enlistTribe(w, f, g, 'force'); else gift(w, f, { faction: g.id, amount: Math.round(Math.min(30 * priceLevel(f), available(f, 'politics') * 0.3)) }); return; }
  const big = near.filter((g) => g.empire); if (!big.length) return;
  const g = w.rng.pick(big), t = w.rng.pick(g.members.filter((m) => m.office || m.house || m.rank === 'ruler')); if (!t) return;
  const hostile = atWar(w, f.id, g.id) || (f.grudge[g.id] || 0) > 0.5;
  if (hostile && (f.spies[g.id] || 0) >= 0.4 && w.rng.chance(0.15)) abduct(w, f, g, t); else if (hostile && w.rng.chance(0.2)) agitate(w, f, g, Math.round(Math.min(100 * priceLevel(g), available(f, 'politics') * 0.3))); else if (hostile || f.archetype === 'opportunist') bribe(w, f, g, t, Math.round(Math.min(90 * priceLevel(g) * worth(t) ** 0.5, available(f, 'politics') * 0.3, 20000)));
}

// ───────────── Orders ─────────────
const SECRET = ['chancellor', 'envoy_chamberlain', 'censor'], person = (w, o) => { const g = w.factions.get(o.faction); return [g, g ? memberOf(g, o.member) : null]; };
export const SECRETS = { // any: also for nations that are no empire
  send_spies: { any: true, who: SECRET, run: (w, f, m, o) => { const g = w.factions.get(o.faction); if (!g || g === f) return fail('unknown nation'); if (newcomer(w, g) || shielded(g)) return fail('that nation is under protection'); if (f.spied > w.tick) return fail('your agents are still on their way: wait a few days'); if (!recruitSpy(w, f, g.id)) return fail('that costs 25 gold'); f.spied = w.tick + 5; return { ok: true, spies: Math.round(100 * (f.spies[g.id] || 0)) }; } },
  bribe: { any: true, who: SECRET, run: (w, f, m, o) => bribe(w, f, ...person(w, o), o.amount) },
  threaten: { any: true, who: SECRET, run: (w, f, m, o) => threaten(w, f, ...person(w, o)) },
  abduct: { any: true, who: SECRET, run: (w, f, m, o) => abduct(w, f, ...person(w, o)) },
  ransom: { any: true, who: SECRET, run: (w, f, m, o) => { // buy one of your own people back
    const t = memberOf(f, o.member), g = t?.jail?.by != null ? w.factions.get(t.jail.by) : null; if (!g) return fail('nobody holds that person'); const c = Math.round(60 * worth(t) * priceLevel(f)); if (available(f, 'politics') < c) return fail(`the ransom is ${c} gold`); spend(f, 'politics', c); g.treasury += c; letGo(w, g, f, t, 'free'); return { ok: true, cost: c };
  } },
  release_captive: { any: true, who: SECRET, run: (w, f, m, o) => { const c = captiveOf(w, f, o); if (!c) return fail('you do not hold that person'); letGo(w, f, c.g, c.t, o.as === 'puppet' ? 'puppet' : 'free'); if (o.as !== 'puppet') please(c.g, f.id, 0.15); return { ok: true }; } },
  agitate: { any: true, who: SECRET, run: (w, f, m, o) => agitate(w, f, w.factions.get(o.faction), o.amount) },
  gift: { any: true, who: ['chancellor', 'envoy_chamberlain'], run: (w, f, m, o) => gift(w, f, o) },
  enlist: { any: true, who: ['envoy_chamberlain', 'field_commander'], run: (w, f, m, o) => { if (o.band == null) return enlistTribe(w, f, w.factions.get(o.faction), o.means); const q = bandsNear(w, f).find((x) => x.id === o.band); return q ? enlistBand(w, f, q, o.means) : fail('no such band near your borders'); } },
  conspire: { any: true, all: true, run: (w, f, m) => conspire(w, f, m) },
  join_plot: { any: true, all: true, run: (w, f, m, o) => { const p = w.plots.get(o.id), lead = p && p.faction === f.id ? memberOf(f, p.leader) : null; if (!lead) return fail('no such plot'); if (m.rank === 'ruler') return fail('not you'); if (plotOf(w, f, m)) return fail('you are already in a plot'); p.people.push(m.id); p.support = clamp(p.support + 0.04 * Math.max(1, worth(m)), 0, 1); return { ok: true }; } },
  fund_plot: { any: true, all: true, run: (w, f, m) => { const p = plotOf(w, f, m); if (!p) return fail('you are in no plot'); if (p.stirred > w.tick) return fail('wait a few days: too many questions are being asked'); p.stirred = w.tick + 10; p.support = clamp(p.support + 0.03 + 0.04 * m.skill, 0, 1); if (w.rng.chance(0.06 + 0.2 * weight(w, f, 'censor'))) { m.jail = { until: w.tick + 40, offence: 'sedition' }; return { ok: true, caught: true }; } return { ok: true, support: Math.round(100 * p.support) }; } },
  rise: { any: true, all: true, run: (w, f, m) => { const p = plotOf(w, f, m); return !p ? fail('you are in no plot') : p.leader !== m.id ? fail('only the leader calls the rising') : rise(w, p); } },
  leave_plot: { any: true, all: true, run: (w, f, m) => { const p = plotOf(w, f, m); if (!p) return fail('you are in no plot'); p.people = p.people.filter((x) => x !== m.id); if (!p.people.length) w.plots.delete(p.id); return { ok: true }; } },
};
