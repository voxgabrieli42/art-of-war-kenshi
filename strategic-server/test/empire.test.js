import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, step, snapshot, declareWar, issueOrder, raiseArmy, armiesOf, rulerOf, atWar, sitesOf, addPlayerFaction, capture, reindex } from '../src/sim.js';
import { succeedRuler, memberOf, addMember, getMods, memberCap } from '../src/hierarchy.js';
import { proclaim, OFFICES, EDICTS, heirOf, regentOf, weight, controlled, available, spend, dispatch, LIFE_YEAR, minor, edictCost, stepEmpires, applyGovernment } from '../src/empire.js';
import { stepIntrigue, conspire, rise, bandsNear, heldBack, plotOf } from '../src/intrigue.js';
import { foundColony, reap, militia, peopleOf, STATE_SHARE, stepColonies, leak } from '../src/colonies.js';
import { SIZES, sizeOf, unitsOf, settleUnits, tactics, UNIT_ORDERS, stepCommanders } from '../src/units.js';
import { realmOf, mayGive } from '../src/realm.js';
import { serialize, deserialize } from '../src/persist.js';

// Two nations led by nobody, so every move is ours. The first holds n connected places and is an empire.
function realm({ n = 9, seed = 1, empire = true } = {}) {
  const w = createWorld({ seed, startFactions: 2, bots: 0 }); w.squads.clear();
  const [f, g] = [...w.factions.values()]; for (const x of [f, g]) { x.ai = false; x.treasury = 5000; }
  for (const x of [f, g]) { for (const s of sitesOf(w, x)) if (s.id !== x.capital) s.owner = null; for (const m of x.members) m.site = x.capital; } reindex(w); let have = 1;
  const q = [f.capital], seen = new Set(q);
  while (q.length && have < n) { const s = w.sites[q.shift()]; if (s.owner == null) { s.owner = f.id; have++; s.pop = 80; s.garrison = 30; } if (s.owner === f.id) for (const k of s.neighbors) if (!seen.has(k) && w.sites[k].owner !== g.id) { seen.add(k); q.push(k); } }
  reindex(w); assert.equal(sitesOf(w, f).length, n); if (empire) proclaim(w, f);
  const order = (o, by) => issueOrder(w, f.id, { ...o, ...(by ? { actor: by.id } : {}) });
  return { w, f, g, order, e: f.empire };
}
const full = (w, f) => { for (let i = 0; i < 60; i++) stepEmpires(w), w.tick++; };
const person = (w, f, more = {}) => Object.assign(addMember(w, f, { rank: 'officer', site: f.capital, loyalty: 80 }), more);
const other = (w, f) => sitesOf(w, f).find((s) => s.id !== f.capital);

test('an empire is proclaimed: by a ruler with four places, by itself with eight, and it ends with two', () => {
  const { w, f, order } = realm({ n: 3, empire: false });
  assert.match(order({ type: 'proclaim_empire' }).reason, /at least 4/);
  assert.match(order({ type: 'issue_edict', edict: 'amnesty' }).reason, /not an empire/);
  const b = realm({ n: 4, empire: false }); const clerk = person(b.w, b.f);
  assert.equal(b.order({ type: 'proclaim_empire' }, clerk).ok, false, 'only the ruler');
  assert.ok(b.order({ type: 'proclaim_empire' }).ok); assert.ok(b.f.empire); assert.match(b.f.leader, /^Emperor /);
  assert.deepEqual(b.f.members.filter((m) => m.house).map((m) => m.house).sort(), ['emperor', 'empress', 'eunuch', 'heir', 'kin', 'prince'], 'the whole imperial house');
  assert.equal(b.order({ type: 'proclaim_empire' }).ok, false, 'once is enough');
  const c = realm({ n: 8, empire: false }); stepEmpires(c.w); assert.equal(c.f.empire, undefined, 'a nation led by a person decides for itself');
  c.f.ai = true; stepEmpires(c.w); assert.ok(c.f.empire);
  const troops = c.f.empire.guard = 20; const cap = c.w.sites[c.f.capital], had = cap.garrison;
  for (const s of sitesOf(c.w, c.f).filter((x) => x.id !== c.f.capital).slice(1)) s.owner = null; reindex(c.w);
  stepEmpires(c.w); assert.equal(c.f.empire, null); assert.ok(cap.garrison >= had + troops - 0.01, 'the palace guard joins the garrison'); assert.ok(c.f.members.every((m) => !m.house && !m.office));
  assert.ok(w.tick === 0 && f);
});

test('the heir apparent replaces the emperor; a child on the throne has the counsellor-in-chief as regent; without a house a new dynasty begins', () => {
  const { w, f, order, e } = realm(); full(w, f);
  const heir = heirOf(f), dynasty = e.dynasty; heir.born = w.tick - 8 * LIFE_YEAR; heir.sway = undefined; assert.ok(minor(w, heir));
  succeedRuler(w, f); assert.equal(rulerOf(f), heir); assert.equal(heir.house, 'emperor'); assert.equal(f.empire.dynasty, dynasty); assert.ok(heirOf(f) && heirOf(f) !== heir, 'the next prince is heir');
  const regent = regentOf(w, f); assert.ok(regent && regent.office === 'chancellor');
  assert.ok(order({ type: 'issue_edict', edict: 'amnesty' }, regent).ok, 'the regent signs');
  heir.born = w.tick - 30 * LIFE_YEAR; assert.equal(regentOf(w, f), null); assert.match(order({ type: 'issue_edict', edict: 'tax_relief' }, regent).reason, /does not decide/);
  f.members = f.members.filter((m) => !m.house || m.rank === 'ruler'); const coh = f.cohesion; succeedRuler(w, f);
  assert.notEqual(f.empire.dynasty, dynasty); assert.ok(f.cohesion < coh); assert.equal(rulerOf(f).house, 'emperor'); assert.ok(f.members.length <= memberCap(w, f));
});

test('the offices fill themselves, each is paid, and each does its work', () => {
  const { w, f, order, e } = realm(); for (let i = 0; i < 200; i++) { stepEmpires(w); w.tick++; }
  for (const o of Object.keys(OFFICES)) assert.equal(f.members.filter((m) => m.office === o).length, 1, o);
  e.pay = 1; for (const m of f.members) { m.sway = undefined; m.loyalty = 90; m.skill = 0.9; }
  const mods = () => { f._mods = { income: 1, buildDiscount: 0, recruit: 1, police: 0 }; applyGovernment(w, f); return f._mods; }, all = mods();
  for (const [o, k] of [['treasurer', 'income'], ['imperial_secretary', 'buildDiscount'], ['field_commander', 'recruit'], ['censor', 'police'], ['justice_chamberlain', 'police']]) {
    const m = f.members.find((x) => x.office === o); delete m.office; assert.ok(mods()[k] < all[k], `${o} matters for ${k}`); m.office = o;
    m.sway = { by: 99, s: 0.9, how: 'bribed' }; assert.ok(mods()[k] < all[k], `a bought ${o} does little`); delete m.sway;
  }
  // Only the emperor fills the great offices; the counsellor-in-chief fills the small ones.
  const boss = f.members.find((m) => m.office === 'chancellor'), x = person(w, f);
  assert.match(order({ type: 'appoint_office', office: 'censor', member: x.id }, boss).reason, /only the emperor/); assert.ok(order({ type: 'appoint_office', office: 'treasurer', member: x.id }, boss).ok); assert.equal(x.office, 'treasurer');
  assert.ok(order({ type: 'dismiss_office', member: x.id }).ok); assert.equal(x.office, undefined); assert.equal(order({ type: 'appoint_office', office: 'cook', member: x.id }).ok, false);
  // Without delegation the empty chairs wait for the emperor.
  assert.ok(order({ type: 'delegate', on: false }).ok); for (let i = 0; i < 30; i++) { stepEmpires(w); w.tick++; } assert.ok(!f.members.some((m) => m.office === 'treasurer'));
});

test('how officials are recruited and paid changes who serves and how loyal they are', () => {
  const skill = (method) => { const { w, f, order } = realm(); assert.ok(order({ type: 'set_recruitment', method }).ok); const l = []; for (let i = 0; i < 8; i++) { const r = order({ type: 'recruit_official' }); assert.ok(r.ok, r.reason); l.push(memberOf(f, r.member)); } return { s: l.reduce((a, m) => a + m.skill, 0) / 8, l: l.reduce((a, m) => a + m.loyalty, 0) / 8, gold: f.treasury, w }; };
  const ex = skill('examination'), pa = skill('patronage'); assert.ok(ex.s > pa.s + 0.15); assert.ok(pa.l > ex.l + 8); assert.ok(ex.gold < pa.gold, 'examinations cost money');
  const loyal = (pay) => { const { w, f, order } = realm(); full(w, f); assert.ok(order({ type: 'set_pay', amount: pay }).ok); for (const m of f.members) { m.loyalty = 60; m.ambition = 0; } for (let i = 0; i < 40; i++) { stepEmpires(w); w.tick++; } return f.members.find((m) => m.office === 'censor').loyalty; };
  assert.ok(loyal(200) > loyal(0) + 4); assert.equal(realm().order({ type: 'set_pay', amount: 900 }).ok, false);
});

test('state finance: the budget fills the funds, each expense uses its own fund first, and idle money seeps away', () => {
  const { w, f, order, e } = realm(); f.treasury = 1000; assert.match(order({ type: 'set_budget', war: 60, cities: 30, politics: 20 }).reason, /more than 100/);
  assert.ok(order({ type: 'set_budget', war: 50, cities: 30, politics: 10 }).ok); for (let i = 0; i < 12; i++) { stepEmpires(w); w.tick++; }
  assert.ok(e.funds.war > e.funds.cities && e.funds.cities > e.funds.politics && e.funds.politics > 0);
  e.funds.war = 50; f.treasury = 100; spend(f, 'war', 80); assert.equal(e.funds.war, 0); assert.equal(f.treasury, 70); assert.equal(available(f, 'war'), 70);
  f.treasury = 100000; stepEmpires(w); const lost = -e.ledger.now.embezzled; assert.ok(lost > 1000, 'a hoard is robbed'); assert.ok(Number.isFinite(f.treasury));
  const s = other(w, f); e.revenue = 0; const gold = available(f, 'cities'); assert.ok(order({ type: 'expand_city', site: s.id }).ok); assert.equal(s.expanded, 1); assert.ok(available(f, 'cities') < gold); assert.equal(order({ type: 'expand_city', site: 99999 }).ok, false);
  assert.ok(order({ type: 'sponsor_movement', movement: 'loyalist', amount: 50 }).ok); assert.ok(e.movements.loyalist > 0);
});

test('an edict is drafted, reviewed, published, and reaches the provinces one after another', () => {
  const { w, f, order, e } = realm({ n: 12 }); full(w, f); for (const m of f.members) { m.sway = undefined; } f.cohesion = 80; e.delegate = false;
  f._dist = new Map(sitesOf(w, f).map((s, i) => [s.id, i % 4])); w.tick = 1000;
  const r = order({ type: 'issue_edict', edict: 'tax_relief' }); assert.ok(r.ok, r.reason); const x = e.edicts.at(-1); assert.equal(x.stage, 'draft'); assert.equal(order({ type: 'issue_edict', edict: 'tax_relief' }).ok, false, 'one at a time');
  let guard = 0; while (x.stage !== 'in force' && guard++ < 20) { stepEmpires(w); w.tick++; } assert.equal(x.stage, 'in force');
  const first = e.reach; for (let i = 0; i < 8; i++) { stepEmpires(w); w.tick++; } assert.ok(first < 1 && e.reach === 1, `spreads: ${first} then ${e.reach}`);
  w.tick = x.until; stepEmpires(w); assert.equal(x.stage, 'done');
  // The same edict takes longer without a secretariat.
  const days = (has) => { const y = realm(); full(y.w, y.f); if (!has) { y.e.delegate = false; delete y.f.members.find((m) => m.office === 'palace_secretary').office; } return y.order({ type: 'issue_edict', edict: 'amnesty' }).days; }; assert.ok(days(false) > days(true));
  assert.equal(order({ type: 'issue_edict', edict: 'proclamation' }).ok, false, 'needs a text'); assert.equal(order({ type: 'issue_edict', edict: 'nonsense' }).ok, false);
});

test('the Chancellery sends back a harsh edict when the realm would not bear it, unless the emperor insists', () => {
  const tried = (force) => { let back = 0; for (let seed = 1; seed <= 8; seed++) { const { w, f, order, e } = realm({ seed }); full(w, f); e.delegate = false; const c = f.members.find((m) => m.office === 'chancellery'); c.skill = 1; delete c.sway; f.cohesion = 35; assert.ok(order({ type: 'issue_edict', edict: 'heavy_tax', force }).ok); for (let i = 0; i < 12; i++) { f.cohesion = 35; stepEmpires(w); w.tick++; } if (e.edicts.at(-1).stage === 'sent back') back++; else assert.equal(e.edicts.at(-1).stage, 'in force'); } return back; };
  assert.ok(tried(false) >= 5); assert.equal(tried(true), 0);
});

test('an edict stays at home until a messenger takes it abroad, and an envoy brings a proposal', () => {
  const { w, f, g, order, e } = realm(); full(w, f); e.delegate = false; assert.ok(order({ type: 'issue_edict', edict: 'proclamation', text: 'The roads are safe again' }).ok); const x = e.edicts.at(-1);
  assert.equal(order({ type: 'send_edict', id: x.id, faction: g.id }).ok, false, 'not published yet'); for (let i = 0; i < 12; i++) { stepEmpires(w); w.tick++; }
  assert.ok(w.events.some((v) => v.category === 'edict' && /roads are safe/.test(v.text))); assert.ok(!w.events.some((v) => v.type === 'edict_abroad'));
  const r = order({ type: 'send_edict', id: x.id, faction: g.id }); assert.ok(r.ok, r.reason); assert.equal(w.messengers.size, 1); for (let i = 0; i < r.days + 2; i++) { stepEmpires(w); w.tick++; }
  assert.ok(w.events.some((v) => v.type === 'edict_abroad' && /roads are safe/.test(v.text))); assert.ok(g.favour[f.id] > 0);
  // A prince goes as a diplomat. The other nation is led by a person, so it waits for their answer.
  declareWar(w, f.id, g.id); g.kind = 'player'; const prince = f.members.find((m) => m.house === 'kin'); prince.born = w.tick - 30 * LIFE_YEAR; delete prince.office;
  const v = order({ type: 'send_envoy', member: prince.id, faction: g.id, proposal: 'peace' }); assert.ok(v.ok, v.reason); assert.equal(order({ type: 'send_envoy', member: prince.id, faction: g.id, proposal: 'peace' }).ok, false, 'already on the way');
  for (let i = 0; i < v.days + 2; i++) { stepEmpires(w); w.tick++; } assert.equal(prince.mission, undefined); assert.equal(g.proposals.length, 1); assert.ok(atWar(w, f.id, g.id));
  assert.ok(issueOrder(w, g.id, { type: 'answer_proposal', id: g.proposals[0].id }).ok); assert.equal(atWar(w, f.id, g.id), false); assert.equal(g.proposals.length, 0);
});

test('messengers and convoys can be caught on enemy land', () => {
  let caught = 0; for (let seed = 1; seed <= 12; seed++) {
    const { w, f, g } = realm({ seed }); full(w, f); declareWar(w, f.id, g.id); const gold = g.treasury; const r = dispatch(w, f, { kind: 'convoy', to: g.capital, load: { cats: 100 } }); assert.ok(r); for (let i = 0; i < r.days + 2; i++) { stepEmpires(w); w.tick++; } assert.equal(w.messengers.size, 0); if (g.treasury > gold) caught++;
  } assert.ok(caught >= 2 && caught <= 12);
});

test('princes hold estates with their own troops; a warden keeps them small; the emperor can call them up or take them away', () => {
  const { w, f, order } = realm(); full(w, f); f.empire.delegate = false; const [s1, s2] = sitesOf(w, f).filter((s) => s.id !== f.capital), kin = f.members.find((m) => m.house === 'kin') ?? Object.assign(person(w, f), { house: 'kin' }); kin.born = w.tick - 30 * LIFE_YEAR; kin.loyalty = 80; kin.ambition = 0.2; const duke = person(w, f);
  assert.equal(order({ type: 'enfeoff', member: kin.id, site: f.capital }).ok, false); assert.ok(order({ type: 'enfeoff', member: kin.id, site: s1.id }).ok); assert.equal(order({ type: 'enfeoff', member: duke.id, site: s1.id }).ok, false, 'taken'); assert.ok(order({ type: 'enfeoff', member: duke.id, site: s2.id }).ok); s1.pop = s2.pop = 200;
  const warden = person(w, f); assert.ok(order({ type: 'assign_warden', member: warden.id, site: s2.id }).ok); for (let i = 0; i < 200; i++) { kin.loyalty = duke.loyalty = 80; stepEmpires(w); w.tick++; if (!f.members.includes(kin)) return; }
  assert.ok(kin.guard > duke.guard * 1.5 && duke.guard > 5, `${kin.guard} against ${duke.guard}`); assert.ok(duke.ambition < kin.ambition + 1);
  const had = s1.garrison, r = order({ type: 'call_banners', member: kin.id }); assert.ok(r.ok); assert.ok(s1.garrison > had && kin.guard < 10);
  assert.ok(order({ type: 'revoke_fief', member: kin.id }).ok); assert.equal(kin.fief, undefined); assert.ok(kin.loyalty < 60);
});

test('powerful people can be bribed and threatened until they serve another nation, and never a player', () => {
  const { w, f, g } = realm(); full(w, f); f.empire.delegate = false; const t = f.members.find((m) => m.office === 'treasurer'); t.loyalty = 40; const c = f.members.find((m) => m.office === 'censor'); delete c.office; g.treasury = 1e5;
  const act = (o) => issueOrder(w, g.id, { ...o, faction: f.id, member: t.id }); let hold = 0; for (let i = 0; i < 30 && !controlled(t); i++) { const r = act({ type: 'bribe', amount: 300 }); assert.ok(r.ok, r.reason); hold = r.hold ?? hold; } assert.ok(controlled(t) && t.sway.by === g.id && hold >= 60);
  const before = g.treasury; f.treasury = 50000; stepIntrigue(w); assert.ok(g.treasury > before, 'the bought treasurer sends money'); assert.ok(g.spies[f.id] > 0.3, 'and secrets');
  f.ai = true; const boss = f.members.find((m) => m.office === 'chancellor'); delete boss.sway; assert.equal(heldBack(w, f.id, g.id), false); boss.sway = { by: g.id, s: 0.9, how: 'bribed' }; assert.ok(heldBack(w, f.id, g.id)); w.truces.clear(); assert.equal(declareWar(w, f.id, g.id), false, 'a bought counsellor-in-chief stops a war against their master');
  t.kind = 'player'; assert.match(act({ type: 'bribe', amount: 100 }).reason, /player decides/); assert.match(act({ type: 'threaten' }).reason, /player decides/); t.kind = 'npc';
  f.protectedUntil = null; for (const s of sitesOf(w, g)) s.garrison = 0; assert.match(act({ type: 'threaten' }).reason, /nobody there fears you/); for (const s of sitesOf(w, g)) s.garrison = 5000; delete t.sway; assert.ok(act({ type: 'threaten' }).ok); assert.match(act({ type: 'threaten' }).reason, /short while ago/);
});

test('an emperor can be abducted and sent home as a puppet; the counsellor-in-chief rules meanwhile', () => {
  const { w, f, g, order } = realm(); full(w, f); f.empire.delegate = false; f.empire.guard = 0; w.sites[f.capital].garrison = 0; const r = rulerOf(f); g.treasury = 1e5; const act = (o) => issueOrder(w, g.id, { ...o, faction: f.id, member: r.id });
  assert.match(act({ type: 'abduct' }).reason, /spy network/); for (let i = 0; i < 80 && !r.jail; i++) { g.spies[f.id] = 1; assert.ok(act({ type: 'abduct' }).ok); } assert.equal(r.jail.by, g.id);
  assert.equal(regentOf(w, f)?.office, 'chancellor'); assert.match(order({ type: 'delegate', on: true }).reason, /locked up/); assert.match(order({ type: 'release', member: r.id }, regentOf(w, f)).reason, /ransom|permitted|may|ruler/);
  assert.ok(act({ type: 'release_captive', as: 'puppet' }).ok); assert.equal(r.jail, null); assert.ok(controlled(r) && r.sway.how === 'controlled'); assert.equal(rulerOf(f), r);
  const p = f.members.find((m) => m.house === 'heir'); p.born = w.tick - 20 * LIFE_YEAR; p.jail = { until: w.tick + 50, offence: 'held', by: g.id }; const gold = g.treasury; assert.ok(order({ type: 'ransom', member: p.id }).ok); assert.equal(p.jail, null); assert.ok(g.treasury > gold);
});

test('a secret rebellion gathers support and breaks away with its leader; foreign gold helps; the Censorate can uncover it', () => {
  const { w, f, g, order } = realm(); full(w, f); f.empire.delegate = false; const seat = other(w, f), m = person(w, f, { kind: 'player', site: seat.id, skill: 1 });
  w.accounts.set('u', { uid: 'u', name: 'Ana', faction: f.id, member: m.id, characters: [{ id: 1, faction: f.id, member: m.id }], character: 1, online: true });
  assert.ok(order({ type: 'conspire' }, m).ok); const p = plotOf(w, f, m); assert.match(order({ type: 'rise' }, m).reason, /too few/); assert.equal(order({ type: 'conspire' }).ok, false, 'not the ruler');
  const friend = person(w, f); assert.ok(order({ type: 'join_plot', id: p.id }, friend).ok); assert.ok(p.people.includes(friend.id)); const was = p.support; assert.ok(issueOrder(w, g.id, { type: 'agitate', faction: f.id, amount: 200 }).ok); assert.ok(p.support > was && p.backers[g.id]);
  p.support = 0.8; const n = sitesOf(w, f).length, r = order({ type: 'rise' }, m); assert.ok(r.ok, r.reason); const b = w.factions.get(r.faction); assert.equal(rulerOf(b), m); assert.equal(b.kind, 'player'); assert.ok(atWar(w, f.id, b.id)); assert.ok(sitesOf(w, b).length >= 1 && sitesOf(w, f).length < n); assert.equal(w.plots.size, 0);
  const a = w.accounts.get('u'); assert.equal(a.faction, b.id, 'the player goes with their member'); assert.equal(a.characters[0].faction, b.id); assert.ok(b.favour[g.id] > 0);
  let found = 0; for (let seed = 1; seed <= 6; seed++) { const y = realm({ seed }); full(y.w, y.f); const c = y.f.members.find((q) => q.office === 'censor'); c.skill = 1; c.loyalty = 100; delete c.sway; const t = person(y.w, y.f, { loyalty: 10 }); conspire(y.w, y.f, t); const k = plotOf(y.w, y.f, t); for (let i = 0; i < 400 && y.w.plots.has(k.id); i++) { k.support = 0.4; c.jail = null; stepIntrigue(y.w); y.w.tick++; } if (!y.w.plots.has(k.id) && y.w.events.some((v) => v.type === 'plot_found')) { found++; assert.ok(t.jail); } } assert.ok(found >= 4, `${found} of 6 plots found`);
  assert.equal(rise(w, { id: 1, faction: f.id, leader: rulerOf(f).id, people: [], support: 0.1, backers: {} }).ok, false);
});

test('bandits and small peoples are enlisted by force, by gold or by good will', () => {
  const { w, f, g, order } = realm(); full(w, f); f.treasury = 5000; const s = other(w, f), band = (id, size) => { w.squads.set(id, { id, size, site: s.id }); return w.squads.get(id); };
  band(901, 5); for (const x of sitesOf(w, f)) x.garrison = 4; assert.match(order({ type: 'enlist', band: 901, means: 'force' }).reason, /troops/); for (const x of sitesOf(w, f)) x.garrison = 40; assert.ok(order({ type: 'enlist', band: 901, means: 'force' }).ok); assert.ok(!w.squads.has(901));
  band(902, 5); const gold = available(f, 'politics'); assert.ok(order({ type: 'enlist', band: 902, means: 'gold' }).ok); assert.ok(available(f, 'politics') < gold);
  band(903, 5); assert.match(order({ type: 'enlist', band: 903, means: 'goodwill' }).reason, /trust/); assert.ok(order({ type: 'gift', band: 903, amount: 200 }).ok); assert.ok(order({ type: 'enlist', band: 903, means: 'goodwill' }).ok); assert.equal(bandsNear(w, f).length, 0);
  // A small nation on the border becomes a vassal.
  g.ai = true; for (const x of sitesOf(w, g)) if (x.id !== g.capital) x.owner = null; const edge = sitesOf(w, f).flatMap((x) => x.neighbors).find((id) => w.sites[id].owner == null); w.sites[edge].owner = g.id; w.sites[edge].garrison = 3; w.sites[edge].pop = 20; reindex(w);
  assert.match(order({ type: 'enlist', faction: g.id, means: 'goodwill' }).reason, /trust/); const gift = order({ type: 'gift', faction: g.id, amount: 400 }); assert.ok(gift.ok, gift.reason); const en = order({ type: 'enlist', faction: g.id, means: 'goodwill' }); assert.ok(en.ok, en.reason + gift.favour); assert.equal(w.vassals.get(g.id).lord, f.id);
  g.ai = false; w.vassals.clear(); assert.match(order({ type: 'enlist', faction: g.id, means: 'gold' }).reason, /led by a player/);
});

test('troops get land to farm where they conquered; it is supplied from the capital, gives 60% to the state, and feeds itself one day', () => {
  const { w, f, order } = realm(); full(w, f); const s = other(w, f); s.garrison = 60; s.pop = 200; s.fertility = 0.6; const found = { type: 'found_colony', site: s.id, kind: 'military', amount: 30 };
  assert.match(order(found).reason, /conquered it lately/); s.conquered = w.tick; assert.match(order({ ...found, amount: 55 }).reason, /cannot spare/); assert.ok(order(found).ok); const c = s.colony; assert.equal(s.garrison, 30); assert.equal(c.men, 30); assert.ok(militia(s) > 15, 'they defend the land'); assert.match(order(found).reason, /already/);
  c.granary = 0; c.weapons = 0; w.tick = Math.ceil(w.tick / 10) * 10 - (s.id % 10) + 10; const war = available(f, 'war'); stepColonies(w); const m = [...w.messengers.values()].find((x) => x.to === s.id); assert.ok(m && m.load.grain > 0 && m.load.weapons > 0, 'grain and weapons are on the way'); assert.ok(available(f, 'war') < war);
  for (let i = 0; i < 60 && w.messengers.has(m.id); i++) { stepEmpires(w); w.tick++; } assert.ok(c.granary > 0 && c.weapons > 0);
  const gov = person(w, f, { skill: 1, loyalty: 100 }), mag = person(w, f, { skill: 1, loyalty: 100 }), before = leak(w, f, s); assert.ok(order({ type: 'appoint_colony', site: s.id, role: 'governor', member: gov.id }).ok && order({ type: 'appoint_colony', site: s.id, role: 'magistrate', member: mag.id }).ok); assert.ok(leak(w, f, s) < before, 'honest tax officials lose less');
  c.women = 25; c.livestock = 40; c.granary = 0; c.remit = false; reap(w, f, s); assert.ok(Math.abs(c.granary - c.harvest * STATE_SHARE * (1 - leak(w, f, s))) < c.harvest * 0.01, 'sixty in a hundred, less what is stolen'); assert.ok(c.selfSufficient);
  c.granary = 60000; assert.ok(order({ type: 'set_remittance', site: s.id, on: true }).ok); reap(w, f, s); const home = [...w.messengers.values()].find((x) => x.load.home); assert.ok(home && home.load.cats > 100 && home.load.grain > 100); const grain = f.empire.grain; for (let i = 0; i < 80 && w.messengers.has(home.id); i++) { stepEmpires(w); w.tick++; } assert.ok(f.empire.grain > grain, 'grain came back to the empire');
});

test('the people of a colony marry, have children and build houses; peasants get livestock; soldiers are quartered only in wartime', () => {
  const { w, f, g, order } = realm({ n: 10 }); const s = sitesOf(w, f).find((x) => x.id !== f.capital && x.neighbors.every((n) => w.sites[n].owner == null || w.sites[n].owner === f.id)); assert.ok(s); s.pop = 100; s.fertility = 0.7;
  const r = foundColony(w, f, s, 'farm', 20); assert.ok(r.ok, r.reason); const c = s.colony; assert.equal(s.pop, 80); assert.equal(c.men, 10); assert.equal(c.women, 10); assert.equal(c.livestock, 10, 'animals of the state');
  const people = peopleOf(c), houses = c.houses; for (let i = 0; i < 1440; i++) { w.tick++; stepColonies(w); } assert.ok(peopleOf(c) > people * 1.4, `${people} grew to ${peopleOf(c)}`); assert.ok(c.children > 3 && c.houses > houses);
  s.garrison = 30; assert.match(order({ type: 'quarter_troops', site: s.id, amount: 20 }).reason, /wartime/); w.truces.clear(); declareWar(w, f.id, g.id); assert.ok(order({ type: 'quarter_troops', site: s.id, amount: 20 }).ok); assert.equal(s.garrison, 10); assert.equal(militia(s), 20); assert.ok(order({ type: 'quarter_troops', site: s.id, amount: 0 }).ok); assert.equal(s.garrison, 30);
  const all = peopleOf(c), big = addPlayerFaction(w, { siteId: w.sites.find((x) => x.owner == null).id, name: 'Big', ruler: 'Bo' }); capture(w, w.sites[big.capital], s, big, f, 3); if (s.colony) assert.ok(peopleOf(s.colony) < all); stepColonies(w); assert.equal(s.colony, undefined, 'without an empire it is an ordinary village');
});

test('units have the sizes and leaders of the order of battle', () => {
  const t = (n) => sizeOf(n).type; assert.deepEqual([150, 149, 100, 99, 35, 34, 15, 14, 6, 5, 2].map(t), ['brigade', 'regiment', 'regiment', 'battalion', 'battalion', 'platoon', 'platoon', 'squad', 'squad', 'section', 'section']);
  assert.equal(sizeOf(200).lead, 'General'); assert.equal(sizeOf(200).second, 'Vice-general'); assert.equal(sizeOf(120).second, 'Assistant general'); assert.equal(sizeOf(50).lead, 'Major'); assert.equal(sizeOf(20).lead, 'Sergeant'); assert.equal(sizeOf(10).lead, 'Squad leader'); assert.equal(SIZES.length, 6);
  for (const n of [3, 8, 20, 60, 120, 200, 900]) { const a = { id: 1, born: 0, troops: n }, u = unitsOf(a); assert.ok(u.length <= 12 && Math.abs(u.reduce((x, y) => x + y.n, 0) - n) < 1e-6); a.troops = n * 0.4; settleUnits(a); assert.ok(Math.abs(a.units.reduce((x, y) => x + y.n, 0) - n * 0.4) < 1e-6); assert.ok(a.units.length === 1 || a.units.every((y) => y.n >= 2)); }
});

test('a commander directs the units: orders, names, leaders, splitting, joining, special forces and detachments', () => {
  const { w, f, order } = realm(); const s = w.sites[f.capital]; s.garrison = 200; const g = person(w, f), r = raiseArmy(w, f.id, { from: s.id, troops: 150, general: g.id }); assert.ok(r.ok, r.reason); const a = armiesOf(w, f.id)[0]; const u = () => unitsOf(a);
  assert.equal(u().length, 3); assert.deepEqual(tactics(f, a), { attack: 1, defence: 1, loss: 1, supply: 0, morale: 0, works: 0 }, 'in line nothing changes'); const id = u()[0].id, o = (x, by) => order({ army: a.id, ...x }, by);
  const stranger = person(w, f); assert.match(o({ type: 'unit_order', unit: id, order: 'assault' }, stranger).reason, /do not command/); assert.ok(o({ type: 'unit_order', unit: id, order: 'assault' }, g).ok, 'the general directs their own army'); assert.ok(tactics(f, a).attack > 1 && tactics(f, a).defence < 1);
  assert.ok(o({ type: 'unit_order', order: 'hold' }).ok); assert.ok(u().every((x) => x.order === 'hold')); assert.ok(tactics(f, a).defence > 1.2); assert.ok(o({ type: 'unit_order', order: 'flank' }).ok); assert.ok(tactics(f, a).attack < 1, 'a flank needs somebody in front'); assert.equal(o({ type: 'unit_order', order: 'dance' }).ok, false);
  assert.ok(o({ type: 'name_unit', unit: id, name: 'Black Tigers' }).ok); assert.equal(u()[0].name, 'Black Tigers'); assert.ok(o({ type: 'lead_unit', unit: id, member: stranger.id }).ok); assert.equal(realmOf(w, f, rulerOf(f)).armies[0].units[0].leader.name, stranger.name); assert.equal(o({ type: 'lead_unit', unit: u()[1].id, member: stranger.id }).ok, false, 'one unit each');
  assert.match(o({ type: 'special_unit', unit: id }).reason, /sections/); const sp = o({ type: 'split_unit', unit: id, amount: 4 }); assert.ok(sp.ok); assert.ok(o({ type: 'special_unit', unit: sp.unit }).ok); assert.ok(o({ type: 'unit_order', unit: sp.unit, order: 'sabotage' }).ok); assert.ok(tactics(f, a).works > 0);
  const n = a.troops, d = o({ type: 'detach_unit', unit: id }); assert.ok(d.ok, d.reason); const b = w.armies.get(d.army); assert.ok(Math.abs(a.troops + b.troops - n) < 1e-6); assert.equal(b.name, 'Black Tigers'); assert.equal(b.general, stranger.id); assert.ok(order({ type: 'march_army', army: b.id, to: s.neighbors.find((x) => w.sites[x].owner === f.id) }).ok, 'it marches alone');
  b.path = []; b.site = a.site; assert.ok(order({ type: 'join_armies', army: a.id, with: b.id }).ok); assert.ok(Math.abs(a.troops - n) < 1e-6); assert.ok(!w.armies.has(b.id)); const [x, y] = u(); assert.ok(o({ type: 'merge_units', unit: x.id, with: y.id }).ok); assert.ok(Object.keys(UNIT_ORDERS).length >= 6);
});

test('high commanders go from army to army, and the emperor campaigns in person with the capital army', () => {
  const { w, f, order } = realm(); full(w, f); f.empire.delegate = false; const cap = w.sites[f.capital]; cap.garrison = 300; f.treasury = 1e4; const r = rulerOf(f), hc = f.members.find((m) => m.office === 'field_commander'); r.born = w.tick - 30 * LIFE_YEAR; f.empire.guard = 50;
  const one = raiseArmy(w, f.id, { from: cap.id, troops: 60 }); assert.ok(one.ok, one.reason); const a = armiesOf(w, f.id)[0], old = a.general === hc.id ? (a.general = person(w, f).id) : a.general; assert.ok(old);
  const c = order({ type: 'send_commander', army: a.id, member: hc.id }); assert.ok(c.ok, c.reason); assert.ok(c.days >= 1); assert.equal(a.general, old, 'not there yet'); w.tick += c.days; stepCommanders(w); assert.equal(a.general, hc.id); assert.match(order({ type: 'send_commander', army: a.id, member: r.id }).reason, /only the High Field Commander/);
  const two = order({ type: 'raise_army', from: cap.id, amount: 100, general: r.id, on: true }); assert.ok(two.ok, two.reason); const b = armiesOf(w, f.id).find((x) => x.general === r.id); assert.equal(b.elite, 40); assert.equal(b.troops, 140); assert.equal(Math.round(f.empire.guard), 10); assert.ok(b.morale > 90);
  assert.ok(order({ type: 'disband_army', army: b.id }).ok); assert.ok(f.empire.guard > 49, 'the guard is back at the palace');
});

test('each person sees and may order only what belongs to them', () => {
  const { w, f, g } = realm(); full(w, f); const r = rulerOf(f), low = person(w, f, { rank: 'member', kind: 'player' }), t = f.members.find((m) => m.office === 'treasurer'); t.sway = { by: g.id, s: 0.9, how: 'bribed' }; f.spies[g.id] = 0;
  const top = realmOf(w, f, r), small = realmOf(w, f, low); assert.ok(!JSON.stringify(top.people).includes('sway') && !JSON.stringify(top).includes('"hold":90'), 'nobody is told who is bought'); assert.ok(top.you.may.includes('issue_edict') && top.you.may.includes('bribe') && !top.you.may.includes('conspire'));
  assert.ok(!small.you.may.includes('issue_edict') && small.you.may.includes('conspire')); assert.ok(small.abroad.every((x) => !('people' in x) && !('spies' in x))); assert.ok(mayGive(w, f, t).includes('set_budget') && !mayGive(w, f, t).includes('issue_edict'));
  const theirs = realmOf(w, g, rulerOf(g)); if (g.id) assert.ok(theirs.abroad.find((x) => x.id === f.id)?.people.some((x) => x.id === t.id && x.hold === 90), 'the master knows'); conspire(w, f, low); assert.ok(realmOf(w, f, low).plot); assert.equal(realmOf(w, f, r).plot, null); assert.equal(top.empire.offices.length, Object.keys(OFFICES).length); assert.equal(Object.keys(top.empire.prices).length, Object.keys(EDICTS).length); assert.equal(top.empire.prices.amnesty, edictCost(f, 'amnesty'));
  low.jail = { until: w.tick + 5, offence: 'theft' }; assert.deepEqual(mayGive(w, f, low), []); assert.match(issueOrder(w, f.id, { type: 'conspire', actor: low.id }).reason, /locked up/);
});

test('in living worlds the great empires do all of it by themselves, and every rule holds', () => {
  const seen = {}, facts = { colonies: 0, fiefs: 0, plots: 0, empires: 0, guard: 0 };
  for (const seed of [1, 2, 3]) {
    const w = createWorld({ seed, bots: 5 });
    for (let i = 0; i < 2000; i++) {
      step(w); if (i % 20) continue;
      for (const f of w.factions.values()) {
        assert.ok(f.members.length <= 40); const e = f.empire; if (!e) { assert.ok(f.members.every((m) => !m.house && !m.office && m.fief == null), `${f.name} is no empire`); continue; } facts.empires++; facts.guard += e.guard; facts.fiefs += f.members.filter((m) => m.fief != null).length;
        assert.equal(f.members.filter((m) => m.house === 'emperor').length, 1); assert.equal(rulerOf(f).house, 'emperor'); for (const o of [...Object.keys(OFFICES)]) assert.ok(f.members.filter((m) => m.office === o).length <= 1); assert.ok(f.members.filter((m) => m.house === 'heir').length <= 1);
        for (const v of [f.treasury, e.grain, e.guard, e.revenue, ...Object.values(e.funds)]) assert.ok(Number.isFinite(v)); for (const v of [e.grain, e.guard, ...Object.values(e.funds)]) assert.ok(v >= -1e-6);
        for (const m of f.members) if (m.sway) assert.ok(m.kind !== 'player' && m.sway.s <= 1 && m.sway.by !== f.id, JSON.stringify([m, f.id, f.kind]));
      }
      for (const s of w.sites) if (s.colony) { facts.colonies++; for (const v of Object.values(s.colony)) if (typeof v === 'number') assert.ok(Number.isFinite(v) && v >= 0); }
      for (const a of w.armies.values()) if (a.units) { assert.ok(a.units.length <= 12); assert.ok(a.troops > 0); } facts.plots += w.plots.size;
      for (const m of w.messengers.values()) assert.ok(w.factions.has(m.faction)); for (const p of w.plots.values()) assert.ok(w.factions.has(p.faction));
    }
    for (const [k, v] of Object.entries(w.stats.events)) seen[k] = (seen[k] || 0) + v;
  }
  for (const k of ['empire', 'office', 'edict', 'envoy', 'agro_colony', 'enlisted', 'gift', 'scandal', 'plot_found', 'command', 'dynasty', 'abduction', 'raid']) assert.ok(seen[k] > 0, `${k} never happened`); for (const [k, v] of Object.entries(facts)) assert.ok(v > 0, k);
});

test('governments survive a save exactly, and a world saved before empires existed goes on', () => {
  const a = createWorld({ seed: 6, bots: 4 }); run(a, 1300); assert.ok([...a.factions.values()].some((f) => f.empire)); const b = deserialize(serialize(a)); assert.equal(b.messengers.size, a.messengers.size); run(a, 300); run(b, 300); assert.deepEqual(snapshot(a), snapshot(b));
  const old = createWorld({ seed: 3 }); run(old, 100); delete old.messengers; delete old.plots; delete old.nextMessengerId; delete old.nextPlotId; const c = deserialize(serialize(old)); run(c, 900); assert.ok([...c.factions.values()].some((f) => f.empire), 'empires arise in the old world');
  assert.ok(getMods([...c.factions.values()][0]));
});

test('a ruler declares war and sends spies, but not against a truce, a newcomer or a sleeping player', () => {
  const { w, f, g, order } = realm({ empire: false }), clerk = person(w, f); assert.equal(order({ type: 'declare_war', faction: g.id }, clerk).ok, false);
  w.truces.set(f.id < g.id ? `${f.id}-${g.id}` : `${g.id}-${f.id}`, w.tick + 10); assert.match(order({ type: 'declare_war', faction: g.id }).reason, /truce for 10/); w.truces.clear();
  g.protectedUntil = w.tick + 5; assert.match(order({ type: 'declare_war', faction: g.id }).reason, /protection/); assert.match(order({ type: 'send_spies', faction: g.id }).reason, /protection/); g.protectedUntil = null;
  assert.ok(order({ type: 'send_spies', faction: g.id }).ok); assert.match(order({ type: 'send_spies', faction: g.id }).reason, /wait a few days/); assert.ok(order({ type: 'declare_war', faction: g.id }).ok); assert.ok(atWar(w, f.id, g.id)); assert.match(order({ type: 'declare_war', faction: g.id }).reason, /already/);
});
