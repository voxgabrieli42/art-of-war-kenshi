import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, run, step, snapshot, addPlayerFaction, placeBounty, issueOrder, courtOf, commitCrime, rulerOf } from '../src/sim.js';
import { getMods, refreshLeader, RANK_LEVEL, JOBS, OFFENCES, PUNISHMENTS, titleOf } from '../src/hierarchy.js';

// A quiet single-nation arena so orders and crimes can be checked in isolation.
function realm(seed = 1, { sites = 1, members = 0 } = {}) {
  const w = createWorld({ seed, startFactions: 1, bots: 0 });
  w.squads.clear();
  const f = [...w.factions.values()][0];
  f.ai = false; f.treasury = 2000;
  for (let i = 0; i < members; i++) issueOrder(w, f.id, { type: 'recruit', name: `Recruit ${i}` });
  return { w, f };
}
const byName = (f, n) => f.members.find((m) => m.name === n);

test('every faction starts with a ruler, named members and a legal code', () => {
  const w = createWorld({ seed: 3, bots: 6 });
  assert.ok(w.factions.size > 5);
  for (const f of w.factions.values()) {
    assert.equal(f.members.filter((m) => m.rank === 'ruler').length, 1);
    assert.ok(f.members.length >= 3, 'a ruler and a few followers');
    assert.ok(f.leader.includes(rulerOf(f).name), 'the leader title carries the ruler\'s name');
    assert.ok(Object.keys(OFFENCES).every((o) => PUNISHMENTS.includes(f.laws[o])), 'a punishment for every offence');
    assert.ok(f.members.every((m) => JOBS.includes(m.job) && m.name && Number.isFinite(m.skill)));
  }
});

test('the ruler\'s title grows with the realm, and differs by temperament', () => {
  const w = createWorld({ seed: 4, bots: 0 });
  const f = [...w.factions.values()][0];
  const titles = [1, 3, 6, 12, 20].map((n) => titleOf(f, n));
  assert.equal(new Set(titles).size, 5, 'five sizes, five titles');
  const other = { archetype: f.archetype === 'warmonger' ? 'builder' : 'warmonger' };
  assert.notEqual(titleOf(f, 20), titleOf(other, 20));
});

test('jobs have effects: builders and engineers cut costs, gatherers raise income, police raise detection', () => {
  const { w, f } = realm(5);
  for (const m of f.members) if (m.rank !== 'ruler') m.job = 'unassigned';
  step(w); const base = { ...getMods(f) };
  for (let i = 0; i < 8; i++) issueOrder(w, f.id, { type: 'recruit' });
  const staff = f.members.filter((m) => m.rank !== 'ruler');
  const set = (job, n) => staff.slice(0, n).forEach((m) => { m.job = job; });
  set('builder', 3); staff.slice(3, 5).forEach((m) => { m.job = 'engineer'; }); staff.slice(5, 8).forEach((m) => { m.job = 'gatherer'; });
  f.members.slice(-1)[0].job = 'police';
  step(w);
  const m = getMods(f);
  assert.ok(m.buildDiscount > base.buildDiscount, 'builders and engineers make building cheaper');
  assert.ok(m.income > base.income, 'gatherers raise income');
  assert.ok(m.police > 0, 'police count');
  // Jailed workers do not count.
  const before = getMods(f).buildDiscount;
  staff.slice(0, 5).forEach((x) => { x.jail = { until: 1e9, offence: 'x' }; });
  step(w);
  assert.ok(getMods(f).buildDiscount < before, 'jailed builders contribute nothing');
});

test('scholars research and the realm advances in tech, which helps income and defence', () => {
  const { w, f } = realm(6);
  for (let i = 0; i < 6; i++) issueOrder(w, f.id, { type: 'recruit' });
  f.members.filter((m) => m.rank !== 'ruler').forEach((m, i) => { m.job = i % 2 ? 'scientist' : 'researcher'; m.skill = 1; });
  const m0 = getMods(f).income;
  for (let i = 0; i < 400 && f.tech < 2; i++) { f.members.filter((m) => m.rank !== 'ruler').forEach((m) => { m.jail = null; }); step(w); }
  assert.ok(f.tech >= 1, 'research should reach a tech level');
  assert.ok(getMods(f).income >= m0 && getMods(f).defense > 1);
  assert.ok(w.events.some((e) => e.type === 'growth' && /breakthrough/.test(e.text)));
});

test('orders obey the chain of command', () => {
  const { w, f } = realm(7, { members: 5 });
  const [a, b, c, d, e] = f.members.filter((m) => m.rank !== 'ruler');
  const ruler = rulerOf(f);
  b.rank = 'steward'; c.rank = 'marshal'; d.rank = 'governor'; d.site = f.capital; a.job = 'soldier'; e.job = 'gatherer';
  const ok = (r) => assert.equal(r.ok, true, r.reason), no = (r, re) => { assert.equal(r.ok, false); if (re) assert.match(r.reason, re); };
  ok(issueOrder(w, f.id, { type: 'assign_job', member: e.id, job: 'builder' }));                       // ruler: anyone
  assert.equal(e.job, 'builder');
  no(issueOrder(w, f.id, { type: 'assign_job', member: ruler.id, job: 'guard' }), /ruler/);            // nobody targets the ruler
  no(issueOrder(w, f.id, { type: 'assign_job', member: e.id, job: 'wizard' }), /job/);
  no(issueOrder(w, f.id, { type: 'assign_job', member: 99999, job: 'guard' }), /member/);
  ok(issueOrder(w, f.id, { type: 'assign_job', actor: c.id, member: a.id, job: 'guard' }));             // marshal commands soldiers
  no(issueOrder(w, f.id, { type: 'assign_job', actor: c.id, member: e.id, job: 'guard' }), /marshal/);  // ...but not builders
  ok(issueOrder(w, f.id, { type: 'assign_job', actor: b.id, member: e.id, job: 'merchant' }));          // steward commands anyone below
  no(issueOrder(w, f.id, { type: 'expel', actor: b.id, member: e.id }), /only the ruler/);              // expel is the ruler's alone
  no(issueOrder(w, f.id, { type: 'set_law', actor: b.id, offence: 'theft', punishment: 'banish' }), /ruler/);
  no(issueOrder(w, f.id, { type: 'assign_job', actor: e.id, member: a.id, job: 'guard' }), /equal or higher|not permitted/); // juniors cannot command
  no(issueOrder(w, 9999, { type: 'fire', member: a.id }), /faction/);
  no(issueOrder(w, f.id, { type: 'dance', member: a.id }), /unknown/);
});

test('fire, jail, release and expel', () => {
  const { w, f } = realm(8, { members: 4 });
  const [a, b, c] = f.members.filter((m) => m.rank !== 'ruler');
  a.job = 'builder'; a.loyalty = 80;
  assert.equal(issueOrder(w, f.id, { type: 'fire', member: a.id }).ok, true);
  assert.equal(a.job, 'unassigned'); assert.ok(a.loyalty < 80, 'being dismissed hurts loyalty');
  assert.equal(issueOrder(w, f.id, { type: 'jail', member: b.id, days: 10, offence: 'theft' }).ok, true);
  assert.ok(b.jail && b.jail.until === w.tick + 10);
  assert.equal(issueOrder(w, f.id, { type: 'release', member: c.id }).ok, false, 'cannot release someone who is not jailed');
  assert.equal(issueOrder(w, f.id, { type: 'release', member: b.id }).ok, true); assert.equal(b.jail, null);
  issueOrder(w, f.id, { type: 'jail', member: b.id, days: 3 });
  for (let i = 0; i < 4; i++) step(w);
  assert.equal(b.jail, null, 'sentences end on their own');
  const n = f.members.length;
  assert.equal(issueOrder(w, f.id, { type: 'expel', member: c.id }).ok, true);
  assert.equal(f.members.length, n - 1); assert.ok(!f.members.includes(c));
  assert.ok(w.events.some((e) => e.type === 'expelled' && e.text.includes(c.name)));
});

test('promotion rules: governors need a province, one marshal, no demotion by promotion', () => {
  const { w, f } = realm(9, { members: 4 });
  const [a, b] = f.members.filter((m) => m.rank !== 'ruler');
  assert.equal(issueOrder(w, f.id, { type: 'promote', member: a.id, rank: 'governor' }).ok, false, 'a governor needs a province');
  assert.equal(issueOrder(w, f.id, { type: 'promote', member: a.id, rank: 'ruler' }).ok, false, 'no promotion to ruler');
  assert.equal(issueOrder(w, f.id, { type: 'promote', member: a.id, rank: 'marshal' }).ok, true); assert.equal(a.rank, 'marshal');
  assert.equal(issueOrder(w, f.id, { type: 'promote', member: b.id, rank: 'marshal' }).ok, false, 'only one marshal');
  assert.equal(issueOrder(w, f.id, { type: 'promote', member: b.id, rank: 'recruit' }).ok, false, 'that is not a promotion');
  assert.equal(issueOrder(w, f.id, { type: 'demote', member: a.id, rank: 'officer' }).ok, true); assert.equal(a.rank, 'officer');
  assert.equal(issueOrder(w, f.id, { type: 'demote', member: a.id, rank: 'marshal' }).ok, false);
  assert.ok(w.events.some((e) => e.type === 'promotion') && w.events.some((e) => e.type === 'demotion'));
});

test('laws: only the ruler writes them, and a decree changes how crime is treated', () => {
  const { w, f } = realm(10, { members: 3 });
  const m = f.members.find((x) => x.rank !== 'ruler'); m.loyalty = 50; m.rank = 'member';
  assert.equal(issueOrder(w, f.id, { type: 'set_law', offence: 'theft', punishment: 'banana' }).ok, false);
  assert.equal(issueOrder(w, f.id, { type: 'set_law', offence: 'arson', punishment: 'jail' }).ok, false);
  issueOrder(w, f.id, { type: 'set_law', offence: 'theft', punishment: 'none' });
  assert.equal(f.laws.theft, 'none');
  assert.equal(issueOrder(w, f.id, { type: 'set_law', offence: 'theft', punishment: 'none' }).ok, false, 'no change');
  const t = f.treasury;
  assert.equal(commitCrime(w, f, m, 'theft', { detect: true }).legal, true, 'a legal act is no crime');
  assert.equal(m.jail, null); assert.ok(f.treasury >= t);
  issueOrder(w, f.id, { type: 'set_law', offence: 'theft', punishment: 'jail' });
  const r = commitCrime(w, f, m, 'theft', { detect: true });
  assert.equal(r.caught, true); assert.equal(r.punishment, 'jail'); assert.ok(m.jail, 'the thief is in jail');
  assert.ok(w.events.filter((e) => e.type === 'law_decree').length >= 2);
});

test('punishments: fines fill the treasury, banishment removes the member, graft hurts when unseen', () => {
  const { w, f } = realm(11, { members: 6 });
  const [a, b, c] = f.members.filter((m) => m.rank !== 'ruler').map((m) => Object.assign(m, { rank: 'member', loyalty: 50 }));
  f.laws.assault = 'fine'; f.laws.sedition = 'banish'; f.laws.corruption = 'jail';
  let t = f.treasury; commitCrime(w, f, a, 'assault', { detect: true });
  assert.ok(f.treasury > t, 'fine paid'); assert.ok(a.loyalty < 50);
  const n = f.members.length; commitCrime(w, f, b, 'sedition', { detect: true });
  assert.equal(f.members.length, n - 1); assert.ok(!f.members.includes(b));
  t = f.treasury; const j = f.justice;
  commitCrime(w, f, c, 'corruption', { detect: false });
  assert.ok(f.treasury < t, 'undetected graft costs the treasury'); assert.ok(f.justice < j, 'unpunished crime erodes justice');
  assert.ok(f.crime.unpunished.corruption === 1 && f.crime.committed === 3 && f.crime.caught === 2);
});

test('justice follows proportionality: harsh penalties for petty crimes breed resentment', () => {
  const { w, f } = realm(12, { members: 8 });
  const ms = f.members.filter((m) => m.rank !== 'ruler').map((m) => Object.assign(m, { rank: 'member', loyalty: 60 }));
  f.justice = 60; f.laws.trespass = 'banish';
  const L0 = ms.map((m) => m.loyalty);
  commitCrime(w, f, ms[0], 'trespass', { detect: true });
  assert.ok(f.justice < 60, 'banishing for trespass is unjust');
  assert.ok(ms.slice(1).some((m, i) => m.loyalty < L0[i + 1]), 'the others notice');
  f.justice = 60; f.laws.theft = 'fine';
  commitCrime(w, f, ms[2], 'theft', { detect: true });
  assert.ok(f.justice > 60, 'a proportionate fine for theft restores faith');
});

test('seniority earns leniency, and a loyal governor is spared the harshest sentence', () => {
  const { w, f } = realm(13, { members: 3 });
  const m = f.members.find((x) => x.rank !== 'ruler'); m.rank = 'governor'; m.site = f.capital; m.loyalty = 90;
  f.laws.corruption = 'banish';
  const r = commitCrime(w, f, m, 'corruption', { detect: true });
  assert.equal(r.punishment, 'jail'); assert.ok(f.members.includes(m), 'a loyal governor is jailed, not banished');
});

test('members carry out build orders over time, even beyond normal building slots', () => {
  const { w, f } = realm(14, { members: 4 });
  const builder = f.members.find((m) => m.rank !== 'ruler'); builder.job = 'builder'; builder.loyalty = 100; builder.skill = 1;
  const site = w.sites[f.capital]; const forts = site.buildings.fort; const t = f.treasury;
  const r = issueOrder(w, f.id, { type: 'build', site: site.id, building: 'fort' });
  assert.equal(r.ok, true, r.reason); assert.ok(r.days >= 2, 'it takes days');
  assert.ok(builder.order && builder.order.type === 'build');
  assert.equal(site.buildings.fort, forts, 'not instant');
  for (let i = 0; i < 12 && builder.order; i++) step(w);
  assert.equal(site.buildings.fort, forts + 1, 'the fort was built');
  assert.ok(f.treasury < t, 'and paid for');
  assert.equal(issueOrder(w, f.id, { type: 'build', site: site.id, building: 'castle' }).ok, false);
  assert.equal(issueOrder(w, f.id, { type: 'build', site: 9999, building: 'fort' }).ok, false);
  f.members.forEach((m) => { m.job = 'gatherer'; });
  assert.match(issueOrder(w, f.id, { type: 'build', site: site.id, building: 'wall' }).reason, /builder|engineer/);
});

test('low loyalty members sometimes refuse orders', () => {
  const { w, f } = realm(15, { members: 4 });
  const m = f.members.find((x) => x.rank !== 'ruler'); m.job = 'builder';
  let refused = 0, tries = 200;
  for (let i = 0; i < tries; i++) { m.loyalty = 0; m.order = null; if (issueOrder(w, f.id, { type: 'build', site: f.capital, building: 'farm' }).refused) refused++; }
  assert.ok(refused > tries * 0.2 && refused < tries * 0.6, `a disloyal builder should refuse about 40% of orders, refused ${refused}/${tries}`);
  m.loyalty = 100; let obeyed = 0;
  for (let i = 0; i < 50; i++) { m.order = null; if (!issueOrder(w, f.id, { type: 'build', site: f.capital, building: 'farm' }).refused) obeyed++; }
  assert.equal(obeyed, 50, 'a fully loyal member never refuses');
  assert.ok(w.events.some((e) => e.type === 'refusal'));
});

test('reinforce orders move troops between your own places', () => {
  const w = createWorld({ seed: 16, startFactions: 1, bots: 0 }); w.squads.clear();
  const f = [...w.factions.values()][0]; f.ai = false; f.treasury = 1000;
  const own = w.sites.filter((s) => s.owner === f.id); assert.ok(own.length >= 2);
  const [a, b] = own; a.garrison = 100; b.garrison = 1;
  for (let i = 0; i < 3; i++) issueOrder(w, f.id, { type: 'recruit' });
  const lead = f.members.find((m) => m.rank !== 'ruler'); lead.job = 'soldier'; lead.loyalty = 100;
  const r = issueOrder(w, f.id, { type: 'reinforce', from: a.id, to: b.id, amount: 40, member: lead.id });
  assert.equal(r.ok, true, r.reason);
  const total0 = a.garrison + b.garrison;
  for (let i = 0; i < 10 && lead.order; i++) step(w);
  assert.ok(b.garrison > 20, `reinforcements should arrive (garrison ${b.garrison})`);
  assert.ok(Math.abs(a.garrison + b.garrison - total0) < total0 * 0.5, 'troops are moved, not created');
  assert.equal(issueOrder(w, f.id, { type: 'reinforce', from: a.id, to: 9999 }).ok, false);
  assert.equal(issueOrder(w, f.id, { type: 'reinforce', from: a.id, to: a.id }).ok, false);
});

test('players can join a faction as members, and are not subject to automatic crime', () => {
  const { w, f } = realm(17, { members: 2 });
  const r = issueOrder(w, f.id, { type: 'recruit', name: 'Real Person', kind: 'player' });
  assert.equal(r.ok, true);
  const p = byName(f, 'Real Person'); assert.equal(p.kind, 'player'); assert.equal(p.rank, 'member');
  p.temper = 1; p.loyalty = 0;
  run(w, 600);
  assert.equal(p.record, 0, 'human players are never convicted by the simulation');
  assert.equal(issueOrder(w, f.id, { type: 'jail', member: p.id, days: 5 }).ok, true, 'but the ruler can jail them');
  assert.ok(courtOf(w, f).members.some((m) => m.kind === 'player'));
});

test('a ruler killed by a hunter is succeeded by the strongest officer, not a stranger', () => {
  const w = createWorld({ seed: 18, startFactions: 2, bots: 0 }); w.squads.clear();
  const [a, b] = [...w.factions.values()]; a.treasury = 800; a.ai = false; b.ai = false;
  const officer = b.members.find((m) => m.rank !== 'ruler'); officer.rank = 'officer'; officer.loyalty = 95; officer.skill = 0.9;
  const old = rulerOf(b); const oldName = old.name; const ids = new Set(b.members.map((m) => m.id));
  placeBounty(w, a.id, b.id, 600); w.sites[b.capital].garrison = 0;
  for (let i = 0; i < 300 && w.bounties.length; i++) step(w);
  if (!w.events.some((e) => e.type === 'bounty_claimed')) return; // expired instead: nothing to check
  const heir = rulerOf(b);
  assert.notEqual(heir.name, oldName, 'the ruler changed');
  assert.ok(ids.has(heir.id) || heir.joined > 0, 'the heir comes from the court');
  assert.ok(!b.members.some((m) => m.name === oldName && m.rank === 'ruler'));
  assert.ok(b.leader.endsWith(heir.name));
  assert.ok(w.events.some((e) => e.type === 'succession' && e.faction === b.id));
});

test('a disloyal governor leads a province out in revolt and becomes the new ruler', () => {
  let proved = false;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const w = createWorld({ seed, bots: 0 });
    run(w, 350);
    const f = [...w.factions.values()].filter((x) => x.ai && w.sites.filter((s) => s.owner === x.id).length >= 4).sort((a, b) => b.members.length - a.members.length)[0];
    if (!f) continue;
    const prov = w.sites.find((s) => s.owner === f.id && s.id !== f.capital);
    const gov = f.members.find((m) => m.rank !== 'ruler'); if (!gov) continue;
    gov.rank = 'governor'; gov.site = prov.id; const govName = gov.name, govId = gov.id;
    for (let i = 0; i < 500 && w.factions.has(f.id); i++) {
      const g = f.members.find((m) => m.id === govId); if (!g) break;
      g.loyalty = 0; g.rebel = true; f.cohesion = Math.min(f.cohesion, 38);
      const before = w.events.length; step(w);
      const sec = w.events.slice(before).find((e) => e.type === 'secession' && e.b === f.id);
      if (sec) {
        const nf = w.factions.get(sec.a);
        if (nf && rulerOf(nf) && rulerOf(nf).id === govId) { assert.ok(!f.members.some((m) => m.id === govId), 'the governor left the old court'); assert.match(sec.text, /banner of revolt/); assert.ok(nf.leader.endsWith(govName)); proved = true; }
        break;
      }
    }
    if (proved) break;
  }
  assert.ok(proved, 'a rebel governor should be able to raise a revolt and rule the new state');
});

test('hierarchy survives secession, collapse, conquest and extinction across many worlds', () => {
  let secs = 0, cols = 0;
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = createWorld({ seed, bots: 6 });
    for (let i = 0; i < 1500; i++) {
      step(w);
      if (i % 100 === 0) {
        const seen = new Set();
        for (const f of w.factions.values()) {
          assert.equal(f.members.filter((m) => m.rank === 'ruler').length, 1, `${f.name} needs exactly one ruler`);
          assert.ok(f.members.length >= 1 && f.members.length <= 40);
          for (const m of f.members) { assert.ok(!seen.has(m.id)); seen.add(m.id); assert.ok(m.loyalty >= 0 && m.loyalty <= 100); }
        }
      }
    }
    secs += w.stats.events.secession || 0; cols += w.stats.events.collapse || 0;
  }
  assert.ok(secs >= 5, `secessions still occur (${secs})`); assert.ok(cols >= 1, `collapses still occur (${cols})`);
});

test('justice feeds cohesion: a lawless realm frays faster than a just one', () => {
  const mk = (j) => { const w = createWorld({ seed: 19, startFactions: 1, bots: 0 }); w.squads.clear(); const f = [...w.factions.values()][0]; f.ai = false; f.cohesion = 60; f.justice = j; f.members.forEach((m) => { m.kind = 'player'; }); return { w, f }; };
  const hi = mk(100), lo = mk(0);
  for (let i = 0; i < 20; i++) { hi.f.justice = 100; lo.f.justice = 0; step(hi.w); step(lo.w); }
  assert.ok(hi.f.cohesion > lo.f.cohesion + 3, `just ${hi.f.cohesion.toFixed(1)} vs lawless ${lo.f.cohesion.toFixed(1)}`);
});

test('crime is real: AI realms see offences, trials and changing laws over time', () => {
  const total = { committed: 0, caught: 0 };
  const ev = {};
  for (const seed of [2, 3]) {
    const w = createWorld({ seed, bots: 6 }); run(w, 1500);
    for (const f of w.factions.values()) { total.committed += f.crime.committed; total.caught += f.crime.caught; }
    for (const [k, v] of Object.entries(w.stats.events)) ev[k] = (ev[k] || 0) + v;
  }
  assert.ok(total.committed > 200, `crimes happen (${total.committed})`);
  assert.ok(total.caught > 20 && total.caught < total.committed, 'some, but not all, are caught');
  assert.ok(ev.trial > 20, 'trials are reported'); assert.ok(ev.law_decree >= 1, 'rulers rewrite laws'); assert.ok(ev.promotion > 10 && ev.succession >= 1);
});

test('the snapshot and court view expose the hierarchy', () => {
  const w = createWorld({ seed: 20, bots: 4 }); run(w, 300);
  const s = snapshot(w);
  assert.ok(s.factions.every((f) => f.title && f.members >= 1 && typeof f.justice === 'number' && typeof f.jailed === 'number'));
  const f = [...w.factions.values()][0]; const c = courtOf(w, f);
  assert.equal(c.members[0].rank, 'ruler'); assert.ok(c.members.every((m, i, a) => i === 0 || RANK_LEVEL[a[i - 1].rank] >= RANK_LEVEL[m.rank]), 'sorted by rank');
  assert.ok(c.laws.theft && c.mods && c.memberCap >= 3);
  assert.doesNotThrow(() => JSON.stringify(c));
  assert.ok(Object.keys(c.jobs).every((j) => JOBS.includes(j)));
});
