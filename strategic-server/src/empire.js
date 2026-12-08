// The government of the great empires: the emperor and the imperial house, the offices of state, pay and recruitment of
// officials, the state's budget, edicts, and the messengers that carry edicts, envoys and supplies across the map.
// Who holds what is written on the member (house, office, fief), so a court never points at somebody who is gone.
// Imports from sim.js and the other modules are only used inside functions: they import each other.
import { log, sitesOf, SN, clamp, atWar, allied, key, declareWar, makePeace, establishRoute, formAlliance, powerOf, makeVassal, newcomer, shielded } from './sim.js';
import { rulerOf, memberOf, addMember, refreshLeader, succeedRuler, RANK_LEVEL, memberCap } from './hierarchy.js';
import { hopCost, armiesOf } from './armies.js';
import { personName } from './names.js';

export const EMPIRE_AT = 8, PROCLAIM_AT = 4, FALLS_AT = 2; // places: an empire by itself, the least a ruler may proclaim one with, and when it ends
export const LIFE_YEAR = 60, ADULT = 15;                   // days that age a person by a year: the world is fast, and a dynasty should live through it
const HOUSE_MAX = 9, HOP_DAYS = 2;                         // an edict needs this many days for each place between the capital and the reader

// grade: 1 is the highest; it sets the pay. does: what the office decides, shown to players.
export const OFFICES = {
  chancellor:          { name: 'Counsellor-in-chief', grade: 1, does: 'holds the realm together and rules while the emperor cannot' },
  palace_secretary:    { name: 'Head of the Palace Secretariat', grade: 2, does: 'drafts the edicts: without one they take much longer' },
  chancellery:         { name: 'Head of the Chancellery', grade: 2, does: 'reviews the edicts and sends back the ones that would do harm' },
  imperial_secretary:  { name: 'Head of the Imperial Secretariat', grade: 2, does: 'carries the edicts out: they have more effect, and building is cheaper' },
  censor:              { name: 'Censor-in-chief', grade: 2, does: 'watches the officials: finds bribes, corruption and plots' },
  treasurer:           { name: 'Chamberlain of the National Treasury', grade: 3, does: 'collects the taxes and oversees the colonies' },
  guard_chamberlain:   { name: 'Chamberlain of the Palace Guard', grade: 3, does: 'commands the capital army and protects the house' },
  justice_chamberlain: { name: 'Chamberlain of Justice', grade: 3, does: 'enforces the law' },
  envoy_chamberlain:   { name: 'Chamberlain of Dependencies', grade: 3, does: 'deals with other nations, bandits and barbarians' },
  field_commander:     { name: 'High Field Commander', grade: 2, does: 'goes from army to army to take command' },
  cavalry_general:     { name: 'General of Cavalry', grade: 2, does: 'takes command of an army and makes it march faster' },
};
const PAY = { 1: 0.8, 2: 0.5, 3: 0.35 };
export const RECRUITMENT = { // how officials enter the service
  recommendation: { cost: 0, skill: [0.3, 0.8], loyalty: [55, 80] },
  examination:    { cost: 12, skill: [0.55, 0.95], loyalty: [50, 70] },
  patronage:      { cost: 0, skill: [0.2, 0.6], loyalty: [70, 92] },
};
export const EDICTS = { // days it lasts, gold it costs, and whether the Chancellery frowns on it when the realm is unhappy
  proclamation:   { days: 1, cost: 0, title: 'a proclamation' },
  tax_relief:     { days: 90, cost: 0, title: 'tax relief' },
  heavy_tax:      { days: 60, cost: 0, harsh: true, title: 'a heavy tax' },
  war_levy:       { days: 60, cost: 0, harsh: true, title: 'a levy for war' },
  austerity:      { days: 60, cost: 0, harsh: true, title: 'austerity in the offices of state' },
  open_granaries: { days: 1, cost: 60, title: 'the opening of the granaries' },
  amnesty:        { days: 1, cost: 0, title: 'an amnesty' },
  public_works:   { days: 90, cost: 80, title: 'public works' },
  condemn:        { days: 1, cost: 0, title: 'a condemnation' },
};
export const FUNDS = ['war', 'cities', 'politics'];
export const MOVEMENTS = ['loyalist', 'reform', 'war_party'];
export const PROPOSALS = ['peace', 'alliance', 'vassalage', 'trade'];

const fail = (reason) => ({ ok: false, reason });
const surname = (n) => n.split(' ').pop();
export const ageOf = (w, m) => (m.born == null ? 30 : Math.floor((w.tick - m.born) / LIFE_YEAR));
export const minor = (w, m) => m.born != null && ageOf(w, m) < ADULT;
export const automatic = (f) => f.ai || f.bot;
const free = (w, m) => !m.jail && !minor(w, m);

// ───────────── Who holds what ─────────────
export const controlled = (m) => !!m?.sway && m.sway.s >= 0.6;
export const holder = (w, f, office) => f.members.find((m) => m.office === office && free(w, m)) ?? null;
export const heirOf = (f) => f.members.find((m) => m.house === 'heir' && !m.jail) ?? null;
export function weight(w, f, office) { // how well an office is run, 0..1: an empty chair does nothing, a bought one little
  const m = f.empire ? holder(w, f, office) : null;
  return m ? (0.4 + 0.6 * m.skill) * (0.4 + 0.006 * m.loyalty) * (controlled(m) ? 0.3 : 1) : 0;
}
// While the emperor is a child, a captive or somebody's puppet, the counsellor-in-chief signs in their name.
export function regentOf(w, f) {
  const r = rulerOf(f); if (!f.empire || !r || (r.kind === 'player' && !r.jail)) return null;
  return r.jail || minor(w, r) || controlled(r) ? holder(w, f, 'chancellor') : null;
}
export const isSovereign = (w, f, m) => m.rank === 'ruler' || regentOf(w, f) === m;
export const styleOf = (w, f, m) => (m.house === 'emperor' ? 'Emperor' : m.house === 'empress' ? 'Empress' : m.house === 'heir' ? 'Heir apparent' : m.fief != null && w.sites[m.fief] ? `${m.house ? 'Prince' : 'Duke'} of ${SN(w, m.fief)}` : m.house === 'prince' ? 'Prince' : m.house === 'kin' ? 'Kinsman of the emperor' : m.house === 'eunuch' ? 'Palace eunuch' : m.office ? OFFICES[m.office].name : m.rank);
// Birth and land, apart from the work somebody does: null for a commoner.
export const nobleStyle = (w, f, m) => (['emperor', 'empress', 'heir', 'prince', 'kin'].includes(m.house) || (m.fief != null && w.sites[m.fief]) ? styleOf(w, f, m) : null);
export function clearCourt(m) { for (const k of ['house', 'office', 'fief', 'guard', 'warden', 'mission', 'colony']) delete m[k]; }

// ───────────── Money ─────────────
export const available = (f, fund) => f.treasury + (f.empire?.funds[fund] ?? 0);
export function spend(f, fund, amount) { // from the fund that is meant for it, and the rest from the treasury
  const fromFund = f.empire ? Math.min(Math.max(0, f.empire.funds[fund]), amount) : 0;
  if (fromFund) f.empire.funds[fund] -= fromFund;
  f.treasury -= amount - fromFund; note(f, fund, -amount);
}
// Prices grow with what the state earns: in a rich empire everybody asks for more.
export const priceLevel = (f) => Math.max(1, (f.empire?.revenue ?? 0) / 40);
export const edictCost = (f, type) => Math.round(EDICTS[type].cost * priceLevel(f));
export function note(f, what, amount) { if (f.empire) f.empire.ledger.now[what] = (f.empire.ledger.now[what] || 0) + amount; }

// ───────────── The birth and the end of an empire ─────────────
function relative(w, f, role, age, name) {
  const m = addMember(w, f, { rank: 'member', name: name ?? `${personName(w.rng).split(' ')[0]} ${surname(rulerOf(f).name)}`, site: f.capital, loyalty: w.rng.range(60, 92) });
  m.house = role; m.born = w.tick - Math.round(age * LIFE_YEAR); m.ambition = w.rng.next(); return m;
}
function foundHouse(w, f) { // whoever was of the old house is a commoner now, and does not forget it
  for (const m of f.members) if (m.house) { if (m.rank !== 'ruler') m.loyalty = clamp(m.loyalty - 20, 0, 100); delete m.house; }
  const r = rulerOf(f); r.house = 'emperor'; r.born ??= w.tick - Math.round(w.rng.range(24, 45) * LIFE_YEAR); f.empire.dynasty = surname(r.name);
  const room = () => f.members.length < memberCap(w, f);
  if (room()) relative(w, f, 'empress', w.rng.range(20, 36), personName(w.rng));
  if (room()) relative(w, f, 'heir', w.rng.range(6, 19));
  if (room()) relative(w, f, 'prince', w.rng.range(3, 17));
  if (room()) relative(w, f, 'kin', w.rng.range(25, 50));
  if (room()) relative(w, f, 'eunuch', w.rng.range(22, 50), personName(w.rng));
}
export function proclaim(w, f) {
  f.empire = { since: w.tick, dynasty: '', method: 'recommendation', pay: 1, budget: { war: 0.25, cities: 0.25, politics: 0.15 }, funds: { war: 0, cities: 0, politics: 0 }, grain: 0, guard: 0, edicts: [], nextEdict: 1, movements: {}, reach: 1, delegate: true, ledger: { now: {}, last: {} }, revenue: 0 };
  foundHouse(w, f); refreshLeader(w, f);
  log(w, 'empire', `${rulerOf(f).name} proclaimed the empire of ${f.name} and founded the ${f.empire.dynasty} dynasty`, { faction: f.id, site: f.capital });
}
function dissolve(w, f) {
  const d = f.empire.dynasty; f.treasury += FUNDS.reduce((a, k) => a + f.empire.funds[k], 0); if (w.sites[f.capital]?.owner === f.id) w.sites[f.capital].garrison += f.empire.guard;
  for (const m of f.members) { if (m.guard) w.sites[f.capital].garrison += m.guard; clearCourt(m); }
  f.empire = null; refreshLeader(w, f);
  log(w, 'empire_fell', `The ${d} dynasty of ${f.name} lost its empire`, { faction: f.id });
}
// Called when somebody new sits on the throne. A ruler from the house keeps the dynasty; anybody else starts their own.
export function onSuccession(w, f, next) {
  if (!f.empire) return;
  for (const m of f.members) if (m !== next && m.house === 'emperor') m.house = 'kin';
  delete next.office; next.sway = next.sway && next.sway.s >= 0.6 ? next.sway : undefined;
  if (next.house && next.house !== 'eunuch') {
    next.house = 'emperor'; const spouse = f.members.find((m) => m.house === 'empress'); if (spouse) spouse.house = 'kin';
    pickHeir(w, f);
  } else {
    const old = f.empire.dynasty; foundHouse(w, f); f.cohesion -= 8;
    log(w, 'dynasty', `The ${old} dynasty of ${f.name} ended; the ${f.empire.dynasty} dynasty began with ${next.name}`, { faction: f.id });
  }
}
function pickHeir(w, f) {
  if (f.members.some((m) => m.house === 'heir')) return;
  const p = f.members.filter((m) => m.house === 'prince').sort((a, b) => (a.born ?? 0) - (b.born ?? 0))[0]; if (!p) return;
  p.house = 'heir'; log(w, 'court', `${p.name} was named heir apparent of ${f.name}`, { faction: f.id });
}

// ───────────── What the government changes, every day ─────────────
const edictPower = (w, f, type) => (f.empire.edicts.some((e) => e.type === type && e.stage === 'in force') ? f.empire.reach * (0.6 + 0.4 * weight(w, f, 'imperial_secretary')) : 0);
export function applyGovernment(w, f) { // on top of what the members' jobs give; called right after those are worked out
  const e = f.empire, m = f._mods; if (!e) return;
  const W = (o) => weight(w, f, o), E = (t) => edictPower(w, f, t), provinces = sitesOf(w, f).length - 1;
  const run = provinces > 0 ? Math.min(1, f.members.filter((x) => x.rank === 'governor' && free(w, x) && !controlled(x)).length / Math.min(6, provinces)) : 1; // local administration
  m.income *= (0.92 + 0.18 * W('treasurer') + 0.08 * run) * (1 - 0.12 * E('tax_relief')) * (1 + 0.2 * E('heavy_tax')) * (1 - 0.05 * E('war_levy'));
  m.buildDiscount = Math.min(0.5, m.buildDiscount + 0.06 * W('imperial_secretary') + 0.15 * E('public_works'));
  m.recruit *= (1 + 0.1 * W('field_commander')) * (1 + 0.35 * E('war_levy')) * (1 + 0.1 * (e.movements.war_party || 0));
  m.police += 1.5 * W('justice_chamberlain') + 1.5 * W('censor');
}

function payday(w, f) {
  const e = f.empire, auster = edictPower(w, f, 'austerity'), price = priceLevel(f); let wages = 0;
  // Money that lies idle finds its way into other people's pockets. The Censorate slows it down.
  const idle = f.treasury + e.funds.war + e.funds.cities + e.funds.politics - 60 * (e.revenue || 0) - 400;
  if (idle > 0) { const k = Math.min(0.5, (0.03 - 0.015 * weight(w, f, 'censor')) * idle / (idle + 60 * (e.revenue || 0) + 400)), was = f.treasury + FUNDS.reduce((a, x) => a + e.funds[x], 0); f.treasury *= f.treasury > 0 ? 1 - k : 1; for (const x of FUNDS) e.funds[x] *= 1 - k; note(f, 'embezzled', f.treasury + FUNDS.reduce((a, x) => a + e.funds[x], 0) - was); }
  for (const m of f.members) {
    if (m.office) wages += PAY[OFFICES[m.office].grade] * price * e.pay * (1 - 0.4 * auster);
    else if (m.house && m.house !== 'emperor') wages += 0.1 * price;
    if (m.rank !== 'ruler' && m.kind !== 'player' && (m.office || m.fief != null || (m.house && m.house !== 'empress'))) m.loyalty = clamp(m.loyalty - 0.55 * Math.max(0, (m.ambition ?? 0) - 0.15), 0, 100); // who stands near the throne looks at it
    if (m.office || m.rank === 'governor') m.loyalty = clamp(m.loyalty + 0.12 * (e.pay * (1 - 0.4 * auster) - 1) - (f.treasury < 0 ? 0.2 : 0), 0, 100); // unpaid officials are for sale
  }
  f.treasury -= wages; note(f, 'officials', -wages);
  if (f.treasury < 0) for (const k of ['politics', 'cities', 'war']) { const x = Math.min(e.funds[k], -f.treasury); if (x > 0) { e.funds[k] -= x; f.treasury += x; } }
  if ((w.tick + f.id) % 10 === 0) { const spare = Math.max(0, f.treasury - 100); for (const k of FUNDS) { const x = spare * 0.3 * e.budget[k]; e.funds[k] += x; f.treasury -= x; } }
  if ((w.tick + f.id) % 30 === 0) e.ledger = { now: {}, last: e.ledger.now };
}

// ───────────── The house: births, ages, deaths, princedoms ─────────────
function houseDay(w, f) {
  const e = f.empire, ruler = rulerOf(f);
  for (const m of [...f.members]) {
    if (!m.house || m.born == null || m.kind === 'player') continue;
    const age = ageOf(w, m); if (age < 45 || !w.rng.chance(0.00012 * 1.1 ** (age - 45) * (60 / LIFE_YEAR))) continue;
    if (m === ruler) { log(w, 'court', `Emperor ${m.name} of ${f.name} died at ${age}`, { faction: f.id }); succeedRuler(w, f); return; }
    f.members.splice(f.members.indexOf(m), 1); if (m.house !== 'eunuch') log(w, 'court', `${m.name} of the house of ${e.dynasty} died at ${age}`, { faction: f.id });
  }
  const house = f.members.filter((m) => m.house), mother = house.find((m) => m.house === 'empress');
  if (mother && !ruler.jail && !minor(w, ruler) && ageOf(w, mother) < 42 && house.length < HOUSE_MAX && f.members.length < memberCap(w, f) && w.rng.chance(1 / (5 * LIFE_YEAR))) {
    const c = relative(w, f, 'prince', 0); log(w, 'court', `${c.name} was born to the emperor and empress of ${f.name}`, { faction: f.id });
  }
  if (!mother && !minor(w, ruler) && !ruler.jail && f.members.length < memberCap(w, f) && w.rng.chance(0.01)) { const c = relative(w, f, 'empress', w.rng.range(18, 30), personName(w.rng)); log(w, 'court', `${ruler.name} of ${f.name} married ${c.name}, the new empress`, { faction: f.id }); }
  pickHeir(w, f);
  // A prince or duke lives off an estate and keeps troops there. The warden of the princedom answers for them.
  for (const m of f.members) {
    if (m.fief == null) continue;
    const s = w.sites[m.fief]; if (!s || s.owner !== f.id || m.fief === f.capital) { if (m.guard && w.sites[f.capital].owner === f.id) w.sites[f.capital].garrison += m.guard; delete m.fief; delete m.guard; continue; }
    const warden = f.members.find((x) => x.warden === m.fief && free(w, x) && !controlled(x)), rent = s.pop * 0.003, most = s.pop * (warden ? 0.08 : 0.16);
    f.treasury -= rent; note(f, 'estates', -rent);
    m.guard = (m.guard || 0) > most ? m.guard * 0.99 : Math.min(most, (m.guard || 0) + rent * 0.5);
    m.ambition = clamp((m.ambition ?? 0.5) + (warden ? -0.0006 : 0.0005), 0, 1); m.loyalty = clamp(m.loyalty + (warden ? 0 : 0.05), 0, 100);
  }
  for (const m of f.members) if (m.warden != null && !f.members.some((x) => x.fief === m.warden)) delete m.warden;
}

function capitalArmy(w, f) { // elite troops at the palace: paid from the war fund, and on the walls when the capital is in danger
  const e = f.empire, cap = w.sites[f.capital], most = Math.min(80, 10 + 3 * sitesOf(w, f).length);
  const cost = e.guard * 0.06; f.treasury -= cost; note(f, 'capital army', -cost);
  if (e.guard < most && cap.pop > 30 && available(f, 'war') > 60) { const n = 0.15 + 0.25 * weight(w, f, 'guard_chamberlain'); e.guard += n; spend(f, 'war', n * 4 * priceLevel(f)); cap.pop -= n * 0.5; }
  if (cap.garrison < 5 && e.guard >= 1) { const n = Math.min(e.guard, 6); e.guard -= n; cap.garrison += n * 1.6; }
}

// ───────────── Edicts ─────────────
export function issueEdict(w, f, by, { edict: type, text = '', target = null, force = false } = {}) {
  const d = EDICTS[type], e = f.empire; if (!d) return fail('unknown edict');
  if (e.edicts.some((x) => x.type === type && type !== 'proclamation' && x.stage !== 'sent back' && x.stage !== 'done')) return fail('that edict is already under way or in force');
  if (e.edicts.filter((x) => x.stage === 'draft' || x.stage === 'review').length >= 3) return fail('the secretariats are still busy with three edicts');
  if (type === 'proclamation' && !text) return fail('a proclamation needs a text');
  if (type === 'condemn' && (!w.factions.has(target) || target === f.id)) return fail('whom do you condemn?');
  if (edictCost(f, type) > available(f, 'politics')) return fail(`that edict costs ${edictCost(f, type)} gold`);
  const x = { id: e.nextEdict++, type, text: String(text).slice(0, 160), target, by: by.name, issued: w.tick, stage: 'draft', at: w.tick + Math.round(1 + 6 * (1 - weight(w, f, 'palace_secretary'))), force: !!force };
  e.edicts.push(x); if (e.edicts.length > 24) e.edicts.splice(e.edicts.findIndex((q) => q.stage === 'done' || q.stage === 'sent back' || q === x), 1);
  return { ok: true, edict: x.id, days: x.at - w.tick + 1 };
}
export const wording = (w, x) => x.text || `${EDICTS[x.type].title}${x.target != null ? ` of ${w.factions.get(x.target)?.name ?? 'a fallen nation'}` : ''}`;

function stepEdicts(w, f) {
  const e = f.empire;
  for (const x of e.edicts) {
    if (x.stage === 'in force' && w.tick >= x.until) x.stage = 'done';
    if ((x.stage !== 'draft' && x.stage !== 'review') || w.tick < x.at) continue;
    const d = EDICTS[x.type], head = holder(w, f, 'chancellery');
    if (x.stage === 'draft') { x.stage = 'review'; x.at = w.tick + 1; continue; }
    if (d.harsh && head && !controlled(head) && f.cohesion < 50 && !x.force && w.rng.chance(0.3 + 0.6 * head.skill)) { x.stage = 'sent back'; log(w, 'edict', `The Chancellery sent back ${d.title}: ${f.name} would not bear it now`, { faction: f.id }); continue; }
    if (edictCost(f, x.type) > available(f, 'politics')) { x.stage = 'sent back'; log(w, 'edict', `There was no money for ${d.title} in ${f.name}`, { faction: f.id }); continue; }
    if (d.harsh && x.force) f.cohesion -= 4; // over the heads of the Chancellery
    x.stage = 'in force'; x.sent = w.tick; x.until = w.tick + d.days + HOP_DAYS * 4; spend(f, 'politics', edictCost(f, x.type));
    log(w, 'edict', `${f.leader} decreed ${wording(w, x)} in ${f.name}`, { faction: f.id });
    if (x.type === 'open_granaries') { f.cohesion = clamp(f.cohesion + 5, 0, 100); for (const s of sitesOf(w, f)) s.pop *= 1.02; e.grain = Math.max(0, e.grain * 0.7); }
    if (x.type === 'amnesty') { for (const m of f.members) if (m.jail && m.jail.by == null) { m.jail = null; m.loyalty = clamp(m.loyalty + 12, 0, 100); } f.justice = clamp(f.justice - 4, 0, 100); }
    if (x.type === 'condemn') { const g = w.factions.get(x.target); if (g) f.grudge[g.id] = (f.grudge[g.id] || 0) + 0.5; }
  }
  // How much of the realm the newest edict in force has reached: what is cut off from the capital hears nothing.
  const last = e.edicts.filter((x) => x.stage === 'in force').reduce((a, x) => Math.max(a, x.sent), -1), own = sitesOf(w, f);
  e.reach = last < 0 ? 1 : own.filter((s) => { const d = f._dist?.get(s.id); return d !== undefined && d * HOP_DAYS <= w.tick - last; }).length / Math.max(1, own.length);
  f.cohesion = clamp(f.cohesion + 0.1 * edictPower(w, f, 'tax_relief') - 0.16 * edictPower(w, f, 'heavy_tax') - 0.08 * edictPower(w, f, 'war_levy'), -20, 100);
}

// ───────────── Messengers: edicts abroad, envoys and convoys travel the map and can be caught ─────────────
export function pathBetween(w, from, to, ok = () => true) {
  const prev = new Map([[from, null]]), q = [from];
  while (q.length) { const c = q.shift(); if (c === to) break; for (const n of w.sites[c].neighbors) if (!prev.has(n) && ok(w.sites[n])) { prev.set(n, c); q.push(n); } }
  if (!prev.has(to)) return null;
  const path = []; for (let c = to; c !== from; c = prev.get(c)) path.unshift(c);
  return path;
}
export function dispatch(w, f, { kind, from = f.capital, to, toFaction = null, load = {}, member = null }) {
  const calm = (s) => s.owner == null || !atWar(w, f.id, s.owner) || s.id === to, path = pathBetween(w, from, to, calm) ?? pathBetween(w, from, to); // round the enemy if there is a way
  if (!path) return null;
  const m = { id: w.nextMessengerId++, kind, faction: f.id, site: from, to, toFaction, path, progress: 0, load, member: member?.id ?? null, left: w.tick };
  if (member) member.mission = m.id;
  w.messengers.set(m.id, m);
  return { id: m.id, days: path.reduce((a, id, i) => a + Math.max(1, Math.round(hopCost(w, i ? path[i - 1] : from, id) / 2)), 0) };
}
function stepMessengers(w) {
  for (const m of [...w.messengers.values()]) {
    const f = w.factions.get(m.faction), who = f && m.member != null ? memberOf(f, m.member) : null, end = () => { w.messengers.delete(m.id); if (who) delete who.mission; };
    if (!f || (m.toFaction != null && !w.factions.has(m.toFaction)) || (m.member != null && (!who || who.jail))) { end(); continue; }
    if (m.path.length) {
      if (++m.progress < Math.max(1, Math.round(hopCost(w, m.site, m.path[0]) / 2))) continue;
      m.progress = 0; m.site = m.path.shift(); const s = w.sites[m.site], o = s.owner != null ? w.factions.get(s.owner) : null;
      if (o && atWar(w, f.id, o.id) && m.kind !== 'envoy' && w.rng.chance(0.3)) {
        end(); if (m.kind === 'convoy') { o.treasury += (m.load.cats || 0) + (m.load.grain || 0) * 0.05; if (o.empire) o.empire.grain += m.load.grain || 0; }
        log(w, m.kind === 'convoy' ? 'raid' : 'edict', `${o.name} caught ${m.kind === 'convoy' ? 'a supply convoy' : 'a messenger'} of ${f.name} near ${s.name}`, { a: o.id, b: f.id, site: s.id }); continue;
      }
      if (m.path.length) continue;
    }
    end();
    if (m.kind === 'edict') readAbroad(w, f, w.factions.get(m.toFaction), m.load);
    else if (m.kind === 'envoy') hearEnvoy(w, f, w.factions.get(m.toFaction), who, m.load.proposal);
    else if (m.kind === 'convoy') unload(w, f, m);
  }
}
function unload(w, f, m) {
  const s = w.sites[m.to];
  if (s.owner !== f.id) return; // the place was lost on the way, and the load with it
  if (m.load.home) { f.treasury += m.load.cats || 0; note(f, 'colonies', m.load.cats || 0); if (f.empire) f.empire.grain += m.load.grain || 0; }
  else if (s.colony) { s.colony.granary += m.load.grain || 0; s.colony.weapons += m.load.weapons || 0; }
}
export const likes = (g, id) => g.favour?.[id] || 0;
export function please(g, id, by) { (g.favour ||= {})[id] = clamp(likes(g, id) + by, 0, 1); }

function readAbroad(w, f, g, x) {
  log(w, 'edict_abroad', `The edict of ${f.name} was read at the court of ${g.name}: ${wording(w, x)}`, { a: f.id, b: g.id, site: g.capital });
  if (x.type === 'condemn') { if (x.target === g.id) { g.cohesion -= 3; g.grudge[f.id] = (g.grudge[f.id] || 0) + 0.6; } else if (atWar(w, g.id, x.target)) please(g, f.id, 0.1); return; }
  please(g, f.id, 0.06); if (g.grudge[f.id]) g.grudge[f.id] *= 0.7;
}
export function acceptProposal(w, f, g, what) { // f asked, g said yes
  if (what === 'peace') { if (!atWar(w, f.id, g.id)) return false; makePeace(w, f.id, g.id, 60); return true; }
  if (what === 'alliance') { if (atWar(w, f.id, g.id) || allied(w, f.id, g.id)) return false; formAlliance(w, f.id, g.id); return true; }
  if (what === 'trade') return !!establishRoute(w, f.id, g.id);
  if (what === 'vassalage') return makeVassal(w, f.id, g.id, 300);
  return false;
}
function hearEnvoy(w, f, g, who, what) {
  if (g.kind === 'player' && !g.bot) { // a person decides for themselves
    (g.proposals ||= []).push({ id: (g.nextProposal = (g.nextProposal || 0) + 1), from: f.id, what, until: w.tick + 180 }); if (g.proposals.length > 12) g.proposals.shift();
    log(w, 'envoy', `${who.name}, envoy of ${f.name}, asks ${g.name} for ${what}`, { a: f.id, b: g.id, site: g.capital }); return;
  }
  const ratio = powerOf(w, f) / (powerOf(w, g) + 1), war = [...w.wars.values()].find((x) => (x.a === f.id && x.b === g.id) || (x.b === f.id && x.a === g.id)), mood = 0.35 * who.skill + likes(g, f.id) - 0.3 * (g.grudge[f.id] || 0) + 0.15 * weight(w, f, 'envoy_chamberlain') + (controlled(rulerOf(g)) && rulerOf(g).sway.by === f.id ? 1 : 0);
  const enemies = (id) => [...w.wars.values()].flatMap((x) => (x.a === id ? [x.b] : x.b === id ? [x.a] : [])), shared = enemies(f.id).some((x) => enemies(g.id).includes(x));
  const p = what === 'peace' ? mood + (war ? war.exh[g.id] * 0.04 : 0) + 0.2 * (ratio - 1) : what === 'trade' ? 0.4 + mood : what === 'alliance' ? mood + (shared ? 0.4 : 0) - 0.1 : sitesOf(w, g).length <= 3 ? mood + 0.12 * (ratio - 3) : 0;
  const yes = w.rng.chance(clamp(p, 0, 0.95)) && acceptProposal(w, f, g, what); who.skill = Math.min(1, who.skill + 0.01);
  if (!yes) please(g, f.id, 0.03);
  log(w, 'envoy', `${who.name}, envoy of ${f.name}, asked ${g.name} for ${what} and was ${yes ? 'heard' : 'turned away'}`, { a: f.id, b: g.id, site: g.capital });
}

// ───────────── Officials ─────────────
export function canServe(w, f, m) { return m && m.rank !== 'ruler' && m.house !== 'empress' && free(w, m) && m.mission == null; }
export function appoint(w, f, m, office) {
  const old = f.members.find((x) => x.office === office); if (old) { delete old.office; old.loyalty = clamp(old.loyalty - 8, 0, 100); }
  m.office = office; m.job = 'unassigned'; m.order = null; m.ambition ??= w.rng.next(); if (RANK_LEVEL[m.rank] < 2) m.rank = 'officer'; m.loyalty = clamp(m.loyalty + 8, 0, 100);
  log(w, 'office', `${m.name} became ${OFFICES[office].name} of ${f.name}`, { faction: f.id });
}
function recruitOfficial(w, f) {
  const r = RECRUITMENT[f.empire.method]; if (f.members.length >= memberCap(w, f) || available(f, 'politics') < r.cost + 20) return null;
  const m = addMember(w, f, { rank: 'member', site: f.capital, loyalty: w.rng.range(...r.loyalty) }); m.skill = w.rng.range(...r.skill); m.ambition = w.rng.next(); spend(f, 'politics', r.cost); return m;
}
function staff(w, f) { // fill the empty chairs, one a day at most, the highest first
  const open = Object.keys(OFFICES).filter((o) => !f.members.some((m) => m.office === o)).sort((a, b) => OFFICES[a].grade - OFFICES[b].grade)[0]; if (!open) return;
  const soldierly = ['guard_chamberlain', 'field_commander', 'cavalry_general'].includes(open), leading = new Set(armiesOf(w, f.id).map((a) => a.general));
  const fit = (m) => m.skill * 40 + m.loyalty * 0.4 + (m.house === 'prince' || m.house === 'kin' ? 6 : 0) + (soldierly && m.job === 'soldier' ? 10 : 0) + (RANK_LEVEL[m.rank] === 2 ? 5 : 0);
  const best = f.members.filter((m) => canServe(w, f, m) && !m.office && m.kind !== 'player' && m.house !== 'heir' && RANK_LEVEL[m.rank] <= 2 && !leading.has(m.id) && m.loyalty > 35).sort((a, b) => fit(b) - fit(a))[0] ?? recruitOfficial(w, f);
  if (best) appoint(w, f, best, open);
}

export function enfeoff(w, f, m, site) {
  m.fief = site; m.guard ??= 0; m.ambition ??= w.rng.next(); m.loyalty = clamp(m.loyalty + 10, 0, 100); if (!m.office) m.site = site;
  log(w, 'office', `${m.name} received the ${m.house ? 'princedom' : 'duchy'} of ${SN(w, site)} in ${f.name}`, { faction: f.id, site });
}
const fiefs = (f) => new Set(f.members.filter((m) => m.fief != null).map((m) => m.fief));

// ───────────── The emperor of a nation led by the computer ─────────────
function govern(w, f) {
  const e = f.empire, own = sitesOf(w, f), war = [...w.wars.values()].some((x) => x.a === f.id || x.b === f.id);
  e.budget = war ? { war: 0.45, cities: 0.15, politics: 0.15 } : f.archetype === 'builder' ? { war: 0.15, cities: 0.45, politics: 0.15 } : f.archetype === 'opportunist' ? { war: 0.2, cities: 0.25, politics: 0.3 } : { war: 0.4, cities: 0.2, politics: 0.15 };
  e.pay = f.treasury > 400 ? 1.3 : f.treasury < 40 ? 0.7 : 1; e.method = f.treasury > 200 && f.archetype === 'builder' ? 'examination' : f.archetype === 'warmonger' ? 'patronage' : 'recommendation';
  const decree = (edict, more = {}) => issueEdict(w, f, rulerOf(f), { edict, ...more });
  if (w.rng.chance(0.3)) {
    if (f.cohesion < 35 && available(f, 'politics') > 2 * edictCost(f, 'open_granaries')) decree('open_granaries');
    else if (f.cohesion < 50 && f.treasury > 150) decree('tax_relief');
    else if (war && f.cohesion > 55) decree('war_levy');
    else if (f.treasury < 0) decree('austerity');
    else if (f.treasury < 60 && f.cohesion > 65) decree('heavy_tax');
    else if (available(f, 'politics') > 3 * edictCost(f, 'public_works')) decree('public_works');
  }
  const taken = fiefs(f), prince = f.members.find((m) => (m.house === 'prince' || m.house === 'kin') && m.fief == null && free(w, m) && m.kind !== 'player');
  if (prince && taken.size < Math.floor(own.length / 5) && w.rng.chance(0.15)) { const s = own.filter((x) => x.id !== f.capital && !taken.has(x.id) && !x.colony).sort((a, b) => b.pop - a.pop)[1]; if (s) enfeoff(w, f, prince, s.id); }
  for (const id of taken) if (!f.members.some((m) => m.warden === id) && w.rng.chance(0.1)) { const c = f.members.find((m) => canServe(w, f, m) && !m.office && !m.house && m.warden == null && m.kind !== 'player' && RANK_LEVEL[m.rank] <= 2 && m.loyalty > 55); if (c) c.warden = id; }
  if (e.funds.politics > 60 && w.rng.chance(0.2)) sponsor(w, f, f.cohesion < 60 ? 'loyalist' : f.justice < 55 ? 'reform' : 'war_party', Math.round(Math.min(40 * priceLevel(f), e.funds.politics * 0.3)));
  if (w.messengers.size < 60 && w.rng.chance(0.12)) aiEnvoy(w, f, own);
  if (w.rng.chance(0.1)) { const s = own.filter((x) => (x.expanded || 0) < 4 && x.tier >= 2).sort((a, b) => b.pop - a.pop)[0]; if (s && e.funds.cities > expandCost(f, s)) expandCity(w, f, s); }
}
function aiEnvoy(w, f, own) {
  const who = f.members.filter((m) => canServe(w, f, m) && m.kind !== 'player' && (m.office === 'envoy_chamberlain' || m.house === 'prince' || m.house === 'kin') && m.fief == null).sort((a, b) => b.skill - a.skill)[0]; if (!who) return;
  const wars = [...w.wars.values()].filter((x) => x.a === f.id || x.b === f.id), tired = wars.find((x) => x.exh[f.id] > 8);
  const near = new Set(own.flatMap((s) => s.neighbors.map((n) => w.sites[n].owner)).filter((o) => o != null && o !== f.id && !atWar(w, f.id, o) && !allied(w, f.id, o)));
  const g = tired ? w.factions.get(tired.a === f.id ? tired.b : tired.a) : w.factions.get(w.rng.pick([...near])); if (!g || newcomer(w, g) || shielded(g)) return;
  const what = tired ? 'peace' : sitesOf(w, g).length <= 3 && !w.vassals.has(g.id) && powerOf(w, f) > 4 * powerOf(w, g) ? 'vassalage' : wars.length ? 'alliance' : 'trade';
  dispatch(w, f, { kind: 'envoy', to: g.capital, toFaction: g.id, member: who, load: { proposal: what } });
}
export function sponsor(w, f, movement, amount) { spend(f, 'politics', amount); f.empire.movements[movement] = clamp((f.empire.movements[movement] || 0) + amount / (100 * priceLevel(f)), 0, 2); }
export const expandCost = (f, s) => Math.round((80 + 60 * (s.expanded || 0)) * priceLevel(f));
export function expandCity(w, f, s) {
  spend(f, 'cities', expandCost(f, s)); s.expanded = (s.expanded || 0) + 1;
  log(w, 'growth', `${f.name} expanded ${s.name} with new quarters`, { faction: f.id, site: s.id });
}

export function stepEmpires(w) {
  for (const f of [...w.factions.values()]) {
    const n = sitesOf(w, f).length;
    if (f.favour) for (const [id, v] of Object.entries(f.favour)) { const nv = v * 0.9985; if (nv < 0.02 || !w.factions.has(Number(id))) delete f.favour[id]; else f.favour[id] = nv; }
    if (f.proposals) f.proposals = f.proposals.filter((p) => p.until > w.tick && w.factions.has(p.from));
    if (!f.empire) { if (automatic(f) && n >= EMPIRE_AT) proclaim(w, f); continue; }
    if (n <= FALLS_AT) { dissolve(w, f); continue; }
    const e = f.empire; if (rulerOf(f).house !== 'emperor') onSuccession(w, f, rulerOf(f)); // the realm split and somebody else was left on the throne
    payday(w, f); houseDay(w, f); capitalArmy(w, f); stepEdicts(w, f);
    for (const [k, v] of Object.entries(e.movements)) { if (v < 0.02) delete e.movements[k]; else e.movements[k] = v * 0.99; }
    const r = rulerOf(f); f.cohesion = clamp(f.cohesion + 0.08 * weight(w, f, 'chancellor') + 0.04 * (e.movements.loyalist || 0) - (r.jail ? 0.15 : 0) - (heirOf(f) ? 0 : 0.03), -20, 100);
    f.justice = clamp(f.justice + 0.1 * (e.movements.reform || 0), 0, 100);
    if (automatic(f) || e.delegate) { if ((w.tick + f.id) % 3 === 0) staff(w, f); }
    if (automatic(f) && (w.tick + f.id) % 10 === 0) govern(w, f);
  }
  stepMessengers(w);
}

// ───────────── Orders a player can give ─────────────
// who: the offices that may give the order besides the sovereign.
export const IMPERIAL = {
  proclaim_empire: { run: (w, f, m) => { if (f.empire) return fail('it already is an empire'); if (m.rank !== 'ruler') return fail('only the ruler may do that'); if (sitesOf(w, f).length < PROCLAIM_AT) return fail(`an empire needs at least ${PROCLAIM_AT} places`); proclaim(w, f); return { ok: true }; }, any: true },
  appoint_office: { who: ['chancellor'], run: (w, f, m, o) => {
    const t = memberOf(f, o.member); if (!OFFICES[o.office]) return fail(`unknown office; one of ${Object.keys(OFFICES).join(', ')}`);
    if (!canServe(w, f, t)) return fail('that person cannot serve now'); if (t.office === o.office) return fail('they already hold it');
    if (m.rank !== 'ruler' && regentOf(w, f) !== m && OFFICES[o.office].grade < 3) return fail('only the emperor fills the great offices'); appoint(w, f, t, o.office); return { ok: true };
  } },
  dismiss_office: { run: (w, f, m, o) => { const t = memberOf(f, o.member); if (!t?.office) return fail('they hold no office'); const was = t.office; delete t.office; t.loyalty = clamp(t.loyalty - 12, 0, 100); log(w, 'office', `${t.name} was dismissed as ${OFFICES[was].name} of ${f.name}`, { faction: f.id }); return { ok: true }; } },
  name_heir: { run: (w, f, m, o) => { const t = memberOf(f, o.member); if (!t || !['prince', 'kin'].includes(t.house)) return fail('the heir must be a prince or kinsman of the house'); const old = f.members.find((x) => x.house === 'heir'); if (old) { old.house = 'prince'; old.loyalty = clamp(old.loyalty - 25, 0, 100); old.ambition = clamp((old.ambition ?? 0.5) + 0.3, 0, 1); } t.house = 'heir'; log(w, 'court', `${t.name} was named heir apparent of ${f.name}`, { faction: f.id }); return { ok: true }; } },
  adopt: { run: (w, f, m, o) => { const t = memberOf(f, o.member); if (!t || t.rank === 'ruler' || t.house) return fail('choose somebody outside the house'); if (f.members.filter((x) => x.house).length >= HOUSE_MAX) return fail('the house is full'); t.house = 'prince'; t.loyalty = clamp(t.loyalty + 15, 0, 100); log(w, 'court', `${t.name} was adopted into the house of ${f.empire.dynasty}`, { faction: f.id }); return { ok: true }; } },
  enfeoff: { run: (w, f, m, o) => { const t = memberOf(f, o.member), s = w.sites[o.site]; if (!t || t.rank === 'ruler' || minor(w, t) || t.jail) return fail('that person cannot hold an estate'); if (!s || s.owner !== f.id || s.id === f.capital) return fail('an estate is one of your places, not the capital'); if (fiefs(f).has(s.id)) return fail('that estate is taken'); if (t.fief != null) return fail('they already hold one'); enfeoff(w, f, t, s.id); return { ok: true }; } },
  revoke_fief: { run: (w, f, m, o) => { const t = memberOf(f, o.member); if (t?.fief == null) return fail('they hold no estate'); w.sites[t.fief].garrison += (t.guard || 0) * 0.5; t.ambition = clamp((t.ambition ?? 0.5) + 0.3, 0, 1); t.loyalty = clamp(t.loyalty - 30, 0, 100); delete t.fief; delete t.guard; log(w, 'office', `${f.leader} took the estate of ${t.name} away`, { faction: f.id }); return { ok: true }; } },
  assign_warden: { who: ['chancellor', 'censor'], run: (w, f, m, o) => { const t = memberOf(f, o.member); if (!canServe(w, f, t) || t.fief != null) return fail('that person cannot serve now'); if (!fiefs(f).has(o.site)) return fail('nobody holds that place as an estate'); for (const x of f.members) if (x.warden === o.site) delete x.warden; t.warden = o.site; return { ok: true }; } },
  call_banners: { who: ['field_commander'], run: (w, f, m, o) => { let n = 0; for (const x of f.members) if (x.fief != null && x.guard >= 1 && (o.member == null || x.id === o.member)) { if (x.loyalty < 40) { x.ambition = clamp((x.ambition ?? 0.5) + 0.1, 0, 1); continue; } const k = x.guard * 0.8; w.sites[x.fief].garrison += k; x.guard -= k; x.loyalty = clamp(x.loyalty - 5, 0, 100); n += k; } return n ? { ok: true, troops: Math.round(n) } : fail('no prince or duke answered'); } },
  set_budget: { who: ['chancellor', 'treasurer'], run: (w, f, m, o) => { const b = {}; for (const k of FUNDS) { const v = o[k] ?? f.empire.budget[k] * 100; if (!(v >= 0 && v <= 100)) return fail('shares go from 0 to 100'); b[k] = v / 100; } if (b.war + b.cities + b.politics > 1.0001) return fail('the shares add up to more than 100'); f.empire.budget = b; return { ok: true }; } },
  set_pay: { who: ['chancellor', 'treasurer'], run: (w, f, m, o) => { if (!(o.amount >= 0 && o.amount <= 300)) return fail('pay goes from 0 to 300 percent'); f.empire.pay = o.amount / 100; return { ok: true }; } },
  set_recruitment: { who: ['chancellor'], run: (w, f, m, o) => { if (!RECRUITMENT[o.method]) return fail(`method: ${Object.keys(RECRUITMENT).join(', ')}`); f.empire.method = o.method; return { ok: true }; } },
  recruit_official: { who: ['chancellor'], run: (w, f) => { const t = recruitOfficial(w, f); return t ? { ok: true, member: t.id } : fail('no room at court, or no money'); } },
  delegate: { run: (w, f, m, o) => { f.empire.delegate = o.on !== false; return { ok: true, delegate: f.empire.delegate }; } },
  issue_edict: { run: (w, f, m, o) => issueEdict(w, f, m, o) },
  send_edict: { who: ['envoy_chamberlain', 'chancellor'], run: (w, f, m, o) => {
    const x = f.empire.edicts.find((e) => e.id === o.id), g = w.factions.get(o.faction); if (!x?.sent) return fail('no such edict, or it has not been published yet'); if (!g || g === f) return fail('unknown nation');
    if (available(f, 'politics') < 5) return fail('no money for a messenger'); const r = dispatch(w, f, { kind: 'edict', to: g.capital, toFaction: g.id, load: { type: x.type, text: x.text, target: x.target } }); if (!r) return fail('no way there'); spend(f, 'politics', 5); return { ok: true, ...r };
  } },
  send_envoy: { who: ['envoy_chamberlain', 'chancellor'], run: (w, f, m, o) => {
    const t = memberOf(f, o.member), g = w.factions.get(o.faction); if (!PROPOSALS.includes(o.proposal)) return fail(`proposal: ${PROPOSALS.join(', ')}`); if (!g || g === f) return fail('unknown nation'); if (!canServe(w, f, t)) return fail('that person cannot go now');
    if (armiesOf(w, f.id).some((a) => a.general === t.id)) return fail('they lead an army'); const r = dispatch(w, f, { kind: 'envoy', to: g.capital, toFaction: g.id, member: t, load: { proposal: o.proposal } }); return r ? { ok: true, ...r } : fail('no way there');
  } },
  declare_war: { any: true, run: (w, f, m, o) => {
    const g = w.factions.get(o.faction); if (!g || g === f) return fail('unknown nation'); if (atWar(w, f.id, g.id)) return fail('you are already at war with them');
    if (newcomer(w, g) || shielded(g)) return fail('that nation is under protection'); const until = w.truces.get(key(f.id, g.id)); if (until > w.tick) return fail(`there is a truce for ${until - w.tick} more days`);
    return declareWar(w, f.id, g.id) ? { ok: true } : fail('a vassal and its lord cannot fight each other');
  } },
  answer_proposal: { any: true, who: ['envoy_chamberlain'], run: (w, f, m, o) => { const i = (f.proposals || []).findIndex((p) => p.id === o.id); if (i < 0) return fail('no such proposal'); const p = f.proposals[i], g = w.factions.get(p.from); f.proposals.splice(i, 1); if (o.on === false) { log(w, 'envoy', `${f.name} turned the envoy of ${g.name} away`, { a: f.id, b: g.id }); return { ok: true }; } return acceptProposal(w, g, f, p.what) ? { ok: true } : fail('it is no longer possible'); } },
  expand_city: { who: ['chancellor', 'treasurer', 'imperial_secretary'], run: (w, f, m, o) => { const s = w.sites[o.site]; if (!s || s.owner !== f.id) return fail('not one of your places'); if ((s.expanded || 0) >= 4) return fail('it cannot grow any further'); if (available(f, 'cities') < expandCost(f, s)) return fail(`that costs ${expandCost(f, s)} gold`); expandCity(w, f, s); return { ok: true }; } },
  sponsor_movement: { who: ['chancellor'], run: (w, f, m, o) => { if (!MOVEMENTS.includes(o.movement)) return fail(`movement: ${MOVEMENTS.join(', ')}`); if (!(o.amount >= 10 && o.amount <= 5000)) return fail('from 10 to 5000 gold'); if (available(f, 'politics') < o.amount) return fail('not enough gold'); sponsor(w, f, o.movement, o.amount); return { ok: true }; } },
};
