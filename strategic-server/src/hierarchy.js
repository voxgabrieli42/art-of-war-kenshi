// Faction hierarchy and law: ranked members with jobs, a ruler who issues orders, a legal code with
// crime, police, trials and punishment. Imports from sim.js are only used inside functions (the two
// modules import each other), so nothing here may call them at load time.
import { log, sitesOf, atWar, SN, clamp, borderFactions, rankOf, BUILD } from './sim.js';
import { personName } from './names.js';
import { raiseArmy, marchArmy, retreatArmy, disbandArmy } from './armies.js';
import { applyGovernment, onSuccession, heirOf, clearCourt, minor, isSovereign, IMPERIAL } from './empire.js';
import { SECRETS } from './intrigue.js';
import { COLONIAL } from './colonies.js';
import { UNIT_COMMANDS, commands } from './units.js';
import { BATTLE_COMMANDS, setPanicLaw } from './battle.js';

export const RANK_LEVEL = { recruit: 0, member: 1, officer: 2, governor: 3, marshal: 3, steward: 3, ruler: 4 };
export const JOBS = ['unassigned', 'gatherer', 'builder', 'engineer', 'researcher', 'scientist', 'soldier', 'guard', 'merchant', 'police'];
// Offence -> seriousness (1 minor .. 5 grave). Punishments in increasing severity.
export const OFFENCES = { trespass: 1, theft: 2, smuggling: 2, assault: 3, desertion: 3, corruption: 4, sedition: 5 };
export const PUNISHMENTS = ['none', 'fine', 'jail', 'banish'];
const SEVERITY = { none: 0, fine: 1, jail: 2, banish: 3 };

const TITLES = {
  warmonger:   { gang: 'Warchief', band: 'Warlord', kingdom: 'Warlord-King', realm: 'High Warlord', empire: 'Warlord-Emperor' },
  builder:     { gang: 'Foreman', band: 'Steward-General', kingdom: 'King', realm: 'High King', empire: 'Emperor' },
  opportunist: { gang: 'Boss', band: 'Broker', kingdom: 'Lord Factor', realm: 'Grand Factor', empire: 'Autarch' },
};
const JOB_WEIGHTS = {
  warmonger:   { soldier: 0.28, guard: 0.1, engineer: 0.12, builder: 0.07, gatherer: 0.12, police: 0.1, researcher: 0.05, scientist: 0.03, merchant: 0.13 },
  builder:     { soldier: 0.1, guard: 0.08, engineer: 0.14, builder: 0.2, gatherer: 0.14, police: 0.08, researcher: 0.1, scientist: 0.06, merchant: 0.1 },
  opportunist: { soldier: 0.12, guard: 0.1, engineer: 0.06, builder: 0.08, gatherer: 0.12, police: 0.06, researcher: 0.06, scientist: 0.04, merchant: 0.36 },
};
const DEFAULT_LAWS = {
  warmonger:   { trespass: 'fine', theft: 'jail', smuggling: 'jail', assault: 'fine', desertion: 'banish', corruption: 'jail', sedition: 'banish' },
  builder:     { trespass: 'none', theft: 'fine', smuggling: 'fine', assault: 'jail', desertion: 'fine', corruption: 'jail', sedition: 'jail' },
  opportunist: { trespass: 'none', theft: 'jail', smuggling: 'none', assault: 'fine', desertion: 'fine', corruption: 'none', sedition: 'banish' }, // smuggling and graft are tolerated
};
const NO_MODS = { income: 1, buildDiscount: 0, recruit: 1, defense: 1, guards: 0, merchant: 1, police: 0, research: 0 };

const own = (w, f) => (w.bySite ? sitesOf(w, f) : w.sites.filter((s) => s.owner === f.id));
export const rulerOf = (f) => f.members.find((m) => m.rank === 'ruler');
export const memberOf = (f, id) => f.members.find((m) => m.id === id);
export const getMods = (f) => f._mods || NO_MODS;
export const titleOf = (f, nSites) => (f.empire ? 'Emperor' : TITLES[f.archetype][rankOf(nSites)]);

function pickJob(w, arch) {
  const wts = JOB_WEIGHTS[arch]; let r = w.rng.next() * Object.values(wts).reduce((a, b) => a + b, 0);
  for (const [j, v] of Object.entries(wts)) { if ((r -= v) <= 0) return j; }
  return 'gatherer';
}

function newMember(w, f, { rank = 'recruit', name, job = 'unassigned', site, loyalty, kind = 'npc' } = {}) {
  const sites = own(w, f);
  const m = {
    id: w.nextMemberId++, name: name || personName(w.rng), kind, rank, job, site: site ?? (sites.length ? w.rng.pick(sites).id : f.capital),
    skill: w.rng.range(0.25, 0.9), loyalty: loyalty ?? w.rng.range(55, 90), temper: w.rng.next(), joined: w.tick, jail: null, order: null, record: 0, rebel: false,
  };
  f.members.push(m);
  return m;
}

export const addMember = newMember;
export function refreshLeader(w, f) {
  const r = rulerOf(f);
  if (!r) return;
  f.leader = `${titleOf(f, own(w, f).length)} ${r.name}`;
  const c = w.chronicle.get(f.id); if (c) c.leader = f.leader;
}

export function initHierarchy(w, f, { members = true } = {}) {
  f.members = []; f.laws = { ...DEFAULT_LAWS[f.archetype] }; f.justice = 60; f.research = 0; f.tech = 0;
  f.crime = { committed: 0, caught: 0, unpunished: {}, byOffence: {} }; f._mods = null;
  if (!members) return;
  const rn = f.leader.split(' ').slice(-2).join(' ');
  const r = newMember(w, f, { rank: 'ruler', name: rn, site: f.capital, loyalty: 100 }); r.skill = 0.7;
  for (let i = 0; i < 2 + own(w, f).length; i++) newMember(w, f, { rank: 'member', job: pickJob(w, f.archetype) });
  refreshLeader(w, f);
}

export function recruitMembers(w, f, n) { for (let i = 0; i < n && f.members.length < memberCap(w, f); i++) newMember(w, f, { rank: 'recruit' }); }
export const memberCap = (w, f) => Math.min(40, 3 + 2 * own(w, f).length + (f.empire ? 12 : 0)); // an empire has a court as well

// ───────────── Job effects ─────────────
function computeMods(f) {
  const c = {};
  for (const m of f.members) if (!m.jail) c[m.job] = (c[m.job] || 0) + 0.5 + m.skill / 2;
  const g = (j) => c[j] || 0;
  f._mods = {
    income: 1 + Math.min(0.3, 0.025 * g('gatherer')) + 0.02 * f.tech,
    buildDiscount: Math.min(0.4, 0.02 * g('builder') + 0.03 * g('engineer')),
    recruit: 1 + 0.03 * g('soldier'), defense: 1 + 0.03 * f.tech, guards: g('guard'),
    merchant: 1 + Math.min(0.2, 0.04 * g('merchant')), police: g('police'), research: g('researcher') + 2 * g('scientist'),
  };
}
const detectP = (f) => clamp(0.15 + 0.12 * getMods(f).police, 0.15, 0.85);

// ───────────── Crime, trial and punishment ─────────────
function offenceFor(w, f, m) {
  const o = [['theft', 1], ['trespass', 0.6], ['assault', 0.3 + m.temper]];
  if (m.job === 'merchant') o.push(['smuggling', 1.4]);
  if (m.job === 'soldier' || m.job === 'guard') o.push(['desertion', m.loyalty < 50 ? 1.2 : 0.2]);
  if (m.loyalty < 35) o.push(['sedition', 1]);
  if (RANK_LEVEL[m.rank] >= 3 || m.office || m.colony) o.push(['corruption', m.loyalty < 55 ? 1.5 : 0.3]);
  let r = w.rng.next() * o.reduce((a, [, v]) => a + v, 0);
  for (const [k, v] of o) if ((r -= v) <= 0) return k;
  return 'theft';
}

export function commitCrime(w, f, m, off, { detect } = {}) {
  f.crime.committed++;
  const law = f.laws[off] || 'none';
  if (law === 'none') { if (off === 'smuggling' && m.job === 'merchant') f.treasury += 3; return { legal: true }; }
  const caught = detect ?? w.rng.chance(detectP(f));
  if (!caught) {
    f.justice = clamp(f.justice - 0.4, 0, 100);
    f.crime.unpunished[off] = (f.crime.unpunished[off] || 0) + 1;
    if (off === 'theft') f.treasury -= 6 + w.rng.int(10);
    if (off === 'corruption') { f.treasury -= 15 + w.rng.int(30); if (w.rng.chance(0.3)) log(w, 'rumour', `Whispers say ${m.name}, ${m.rank} of ${f.name}, is skimming the treasury`, { faction: f.id }); }
    return { caught: false };
  }
  f.crime.caught++; f.crime.byOffence[off] = (f.crime.byOffence[off] || 0) + 1;
  m.record++;
  return { caught: true, ...trial(w, f, m, off) };
}

function trial(w, f, m, off) {
  const ser = OFFENCES[off];
  let punish = f.laws[off] || 'none';
  // Senior, loyal members get leniency: one step down.
  if (RANK_LEVEL[m.rank] >= 3 && m.loyalty > 60 && SEVERITY[punish] > 1) punish = PUNISHMENTS[SEVERITY[punish] - 1];
  const expected = Math.ceil(ser / 2), inj = SEVERITY[punish] - expected;
  if (inj > 1) { f.justice = clamp(f.justice - 1.2, 0, 100); for (const x of f.members) x.loyalty = clamp(x.loyalty - 0.5, 0, 100); }
  else if (inj < -1) f.justice = clamp(f.justice - 0.6, 0, 100);
  else f.justice = clamp(f.justice + 0.8, 0, 100);
  const notable = RANK_LEVEL[m.rank] >= 2 || punish === 'banish' || w.rng.chance(0.2);
  if (punish === 'fine') {
    const amt = 10 + 8 * ser; f.treasury += amt; m.loyalty = clamp(m.loyalty - 3, 0, 100);
    if (notable) log(w, 'trial', `${f.name} fined ${m.name} ${amt} gold for ${off}`, { faction: f.id });
  } else if (punish === 'jail') {
    const days = 10 + 8 * ser; m.jail = { until: w.tick + days, offence: off }; m.order = null; m.loyalty = clamp(m.loyalty - 6, 0, 100);
    if (notable) log(w, 'trial', `${f.name} jailed ${m.rank} ${m.name} for ${off} (${days} days)`, { faction: f.id });
  } else if (punish === 'banish') {
    expelMember(w, f, m, `banished for ${off}`);
  }
  return { punishment: punish };
}

// Remove a member from the faction. Some defect to a neighbour and bring intelligence with them.
export function expelMember(w, f, m, why) {
  if (m.rank === 'ruler') return false;
  f.members.splice(f.members.indexOf(m), 1);
  let fate = 'wandered off';
  if (m.kind === 'npc' && w.rng.chance(0.4)) {
    const nb = borderFactions(w, f).map((id) => w.factions.get(id)).filter((g) => g && !atWar(w, f.id, g.id));
    if (nb.length) {
      const g = w.rng.pick(nb);
      if (g.members.length < memberCap(w, g)) {
        const d = newMember(w, g, { rank: 'recruit', name: m.name, loyalty: 35 }); d.skill = m.skill;
        g.spies[f.id] = Math.min(1, (g.spies[f.id] || 0) + 0.25);
        fate = `defected to ${g.name}`;
      }
    }
  }
  log(w, 'expelled', `${m.rank === 'recruit' ? '' : m.rank + ' '}${m.name} was cast out of ${f.name} (${why}) and ${fate}`, { faction: f.id });
  return true;
}

// ───────────── Succession ─────────────
const rankScore = (m) => RANK_LEVEL[m.rank] * 10 + m.loyalty * 0.3 + m.skill * 10;
function promoteBest(w, f) {
  const cands = f.members.filter((m) => m.rank !== 'ruler' && !m.jail && !minor(w, m)), heir = f.empire ? heirOf(f) : null;
  const best = heir ?? (cands.length ? cands.reduce((a, b) => (rankScore(b) > rankScore(a) ? b : a)) : null);
  const m = best || newMember(w, f, { rank: 'member' });
  m.rank = 'ruler'; m.job = 'unassigned'; m.loyalty = 100; m.order = null; m.jail = null; m.rebel = false;
  return m;
}
export function ensureRuler(w, f) { if (!rulerOf(f)) { promoteBest(w, f); refreshLeader(w, f); } }

// The ruler is gone (hunted, killed in a sack): the strongest officer takes over.
export function succeedRuler(w, f) {
  const old = rulerOf(f);
  if (old) f.members.splice(f.members.indexOf(old), 1);
  const heir = promoteBest(w, f);
  onSuccession(w, f, heir); refreshLeader(w, f);
  log(w, 'succession', `${f.leader} succeeded ${old ? old.name : 'the fallen ruler'} as head of ${f.name}`, { faction: f.id });
  return { old, heir };
}

// ───────────── Territory changes ─────────────
export function onSiteCaptured(w, loser, site) {
  const wasCapital = loser.capital === site.id;
  for (const m of [...loser.members]) {
    if (m.site !== site.id) continue;
    if (m.rank === 'ruler') { if (wasCapital && w.rng.chance(0.25)) { log(w, 'court', `${m.name} fell when ${SN(w, site.id)} was sacked`, { faction: loser.id }); succeedRuler(w, loser); } continue; }
    if (w.rng.chance(0.2)) {
      loser.members.splice(loser.members.indexOf(m), 1);
      if (RANK_LEVEL[m.rank] >= 3) log(w, 'court', `${m.rank} ${m.name} of ${loser.name} fell with ${SN(w, site.id)}`, { faction: loser.id });
    } else { m.site = loser.capital; m.order = null; }
  }
}

// A player whose member moved to another nation goes with them.
function relinkAccounts(w, f) {
  if (!w.accounts?.size) return;
  const ids = new Set(f.members.filter((m) => m.kind === 'player').map((m) => m.id)); if (!ids.size) return;
  for (const a of w.accounts.values()) { if (a.member != null && ids.has(a.member)) a.faction = f.id; for (const c of a.characters ?? []) if (c.member != null && ids.has(c.member)) c.faction = f.id; }
}

// Split a faction's members between its parts after a secession or collapse. Each part is {faction, sites:Set}.
export function distributeMembers(w, parent, parts, { rebel = null, rebelPart = null, capital = null } = {}) {
  const all = parent.members; parent.members = [];
  for (const p of parts) if (p.faction !== parent) p.faction.members = [];
  const fallback = parts.find((p) => p.sites.has(capital ?? parent.capital)) || parts[0];
  for (const m of all) { (parts.find((p) => p.sites.has(m.site)) || fallback).faction.members.push(m); }
  for (const p of parts) {
    const f = p.faction;
    if (rebel && p === rebelPart) { const rr = rulerOf(f); if (rr && rr !== rebel) rr.rank = 'officer'; rebel.rank = 'ruler'; rebel.rebel = false; rebel.loyalty = 90; }
    for (const m of f.members) { if (!p.sites.has(m.site)) m.site = f.capital; if (m.rank === 'governor' && m.site === f.capital) m.rank = 'officer'; }
    if (!f.members.some((m) => m.rank === 'ruler')) promoteBest(w, f);
    if (f.members.filter((m) => m.rank === 'ruler').length > 1) { let first = true; for (const m of f.members) if (m.rank === 'ruler') { if (first) first = false; else m.rank = 'officer'; } }
    f.laws = { ...(f.laws || DEFAULT_LAWS[f.archetype]) };
    if (f !== parent) for (const m of f.members) clearCourt(m);
    relinkAccounts(w, f); refreshLeader(w, f);
  }
}

export function pickRebelGovernor(w, f) {
  const gs = f.members.filter((m) => m.rank === 'governor' && m.site !== f.capital && w.sites[m.site]?.owner === f.id && (m.rebel || m.loyalty < 30));
  return gs.length ? gs.reduce((a, b) => (b.loyalty < a.loyalty ? b : a)) : null;
}
export const hasRebelGovernor = (f) => f.members.some((m) => m.rank === 'governor' && m.rebel);

// ───────────── Permissions and orders (used by the AI ruler and by human players) ─────────────
function allowed(w, f, actorM, action, target, args = {}) {
  const lv = RANK_LEVEL[actorM.rank];
  const tl = target ? RANK_LEVEL[target.rank] : -1;
  if (target && target.rank === 'ruler') return 'the ruler cannot be targeted';
  if (action === 'law') return actorM.rank === 'ruler' ? null : 'only the ruler writes law';
  if (action === 'expel') return actorM.rank === 'ruler' ? null : 'only the ruler may expel';
  if (target && tl >= lv && actorM.rank !== 'ruler') return 'cannot act on someone of equal or higher rank';
  if (action === 'job' || action === 'fire') {
    if (actorM.rank === 'ruler' || actorM.rank === 'steward') return null;
    if (actorM.rank === 'marshal') return ['soldier', 'guard', 'police', 'unassigned'].includes(target.job) && ['soldier', 'guard', 'police', 'unassigned'].includes(args.job ?? target.job) ? null : 'a marshal commands only soldiers, guards and police';
    if (actorM.rank === 'governor') return target.site === actorM.site ? null : 'a governor commands only their own province';
    return 'not permitted';
  }
  if (action === 'jail') return actorM.rank === 'ruler' || actorM.rank === 'marshal' || (actorM.job === 'police' && lv >= 2) ? null : 'only the ruler, marshal or police officers may jail';
  if (action === 'promote' || action === 'demote') {
    if (actorM.rank === 'ruler') return null;
    if (actorM.rank === 'steward' && args.rank && RANK_LEVEL[args.rank] <= 2) return null;
    return 'not permitted';
  }
  if (action === 'build') return ['ruler', 'steward'].includes(actorM.rank) || (actorM.rank === 'governor' && args.site === actorM.site) ? null : 'not permitted';
  if (action === 'reinforce') return ['ruler', 'marshal'].includes(actorM.rank) || actorM.office === 'field_commander' ? null : 'only the ruler or a marshal moves troops';
  if (action === 'recruit') return lv >= 3 ? null : 'not permitted';
  return 'unknown action';
}

const fail = (reason) => ({ ok: false, reason });

export function issueOrder(w, factionId, order = {}) {
  const f = w.factions.get(factionId);
  if (!f) return fail('unknown faction');
  const actorM = order.actor == null ? rulerOf(f) : memberOf(f, order.actor);
  if (!actorM) return fail('unknown actor');
  const target = order.member != null ? memberOf(f, order.member) : null;
  const need = (x, what) => (x ? null : `unknown ${what}`);
  const t = order.type;
  let err;
  if (['assign_job', 'fire', 'expel', 'jail', 'release', 'promote', 'demote'].includes(t) && (err = need(target, 'member'))) return fail(err);
  switch (t) {
    case 'assign_job': {
      if (!JOBS.includes(order.job)) return fail('unknown job');
      if ((err = allowed(w, f, actorM, 'job', target, { job: order.job }))) return fail(err);
      target.job = order.job; target.order = null; return { ok: true };
    }
    case 'fire': {
      if ((err = allowed(w, f, actorM, 'fire', target))) return fail(err);
      target.job = 'unassigned'; target.order = null; target.loyalty = clamp(target.loyalty - 8, 0, 100);
      if (RANK_LEVEL[target.rank] >= 2) log(w, 'fired', `${f.leader} dismissed ${target.rank} ${target.name} from their post`, { faction: f.id });
      return { ok: true };
    }
    case 'expel': {
      if ((err = allowed(w, f, actorM, 'expel', target))) return fail(err);
      return expelMember(w, f, target, 'expelled by order') ? { ok: true } : fail('cannot expel');
    }
    case 'jail': {
      if ((err = allowed(w, f, actorM, 'jail', target))) return fail(err);
      const days = clamp(Math.floor(order.days ?? 20), 1, 200);
      target.jail = { until: w.tick + days, offence: order.offence || 'detained' }; target.order = null; target.loyalty = clamp(target.loyalty - 6, 0, 100);
      log(w, 'trial', `${f.name} jailed ${target.rank} ${target.name} (${days} days)`, { faction: f.id });
      return { ok: true };
    }
    case 'release': { if (!target.jail) return fail('not jailed'); if (target.jail.by != null) return fail('another nation holds that person: pay the ransom'); if ((err = allowed(w, f, actorM, 'jail', target))) return fail(err); target.jail = null; return { ok: true }; }
    case 'promote': case 'demote': {
      const rank = order.rank; if (!(rank in RANK_LEVEL) || rank === 'ruler') return fail('invalid rank');
      if ((err = allowed(w, f, actorM, t, target, { rank }))) return fail(err);
      if (t === 'promote' && RANK_LEVEL[rank] <= RANK_LEVEL[target.rank]) return fail('that is not a promotion');
      if (t === 'demote' && RANK_LEVEL[rank] >= RANK_LEVEL[target.rank]) return fail('that is not a demotion');
      if (['marshal', 'steward'].includes(rank) && f.members.some((m) => m.rank === rank)) return fail(`there is already a ${rank}`);
      if (rank === 'governor') { const s = own(w, f).find((x) => x.id === order.site && x.id !== f.capital); if (!s) return fail('a governor needs one of your provinces'); target.site = s.id; }
      const was = target.rank; target.rank = rank;
      if (t === 'promote') target.loyalty = clamp(target.loyalty + 6, 0, 100); else target.loyalty = clamp(target.loyalty - 10, 0, 100);
      log(w, t === 'promote' ? 'promotion' : 'demotion', `${f.leader} ${t === 'promote' ? 'raised' : 'demoted'} ${target.name} from ${was} to ${rank}${rank === 'governor' ? ` of ${SN(w, target.site)}` : ''}`, { faction: f.id });
      return { ok: true };
    }
    case 'set_law': {
      if ((err = allowed(w, f, actorM, 'law'))) return fail(err);
      if (!(order.offence in OFFENCES) || !PUNISHMENTS.includes(order.punishment)) return fail('unknown offence or punishment');
      if (f.laws[order.offence] === order.punishment) return fail('already the law');
      const from = f.laws[order.offence]; f.laws[order.offence] = order.punishment;
      log(w, 'law_decree', `${f.leader} decreed that ${order.offence} in ${f.name} is now punished by ${order.punishment === 'none' ? 'nothing (legalised)' : order.punishment} (was ${from})`, { faction: f.id });
      return { ok: true };
    }
    case 'recruit': {
      if ((err = allowed(w, f, actorM, 'recruit'))) return fail(err);
      if (f.members.length >= memberCap(w, f)) return fail('the faction is at its member limit');
      const kind = order.kind === 'player' ? 'player' : 'npc';
      const m = newMember(w, f, { rank: 'member', name: order.name ? String(order.name).slice(0, 30) : undefined, kind, loyalty: 70, job: 'unassigned' });
      log(w, 'court', `${m.name} (${kind === 'player' ? 'a player' : 'a recruit'}) joined ${f.name}`, { faction: f.id });
      return { ok: true, member: m.id };
    }
    case 'build': {
      if (!(order.building in BUILD)) return fail('unknown building');
      const site = own(w, f).find((s) => s.id === order.site); if (!site) return fail('not one of your places');
      if ((err = allowed(w, f, actorM, 'build', null, { site: order.site }))) return fail(err);
      const ex = target || f.members.filter((m) => ['builder', 'engineer'].includes(m.job) && !m.jail && !m.order).sort((a, b) => b.skill - a.skill)[0];
      if (!ex) return fail('no free builder or engineer');
      if (ex.order) return fail('that member is busy');
      return assign(w, f, ex, { type: 'build', site: site.id, building: order.building, remaining: Math.max(2, Math.ceil(6 / (0.4 + ex.skill))) });
    }
    case 'reinforce': {
      const a = own(w, f).find((s) => s.id === order.from), b = own(w, f).find((s) => s.id === order.to);
      if (!a || !b || a === b) return fail('both places must be yours');
      if ((err = allowed(w, f, actorM, 'reinforce'))) return fail(err);
      const ex = target || f.members.filter((m) => ['soldier', 'guard'].includes(m.job) || m.rank === 'marshal').filter((m) => !m.jail && !m.order).sort((x, y) => y.skill - x.skill)[0];
      if (!ex) return fail('no free soldier to lead the march');
      return assign(w, f, ex, { type: 'reinforce', from: a.id, to: b.id, amount: Math.max(1, Math.floor(order.amount ?? a.garrison * 0.4)), remaining: Math.max(1, hops(w, a.id, b.id)) });
    }
    case 'raise_army': case 'march_army': case 'retreat_army': case 'disband_army': {
      const army = w.armies.get(order.army), mine = army?.faction === f.id;
      if ((err = allowed(w, f, actorM, 'reinforce')) && !(mine && commands(f, actorM, army))) return fail(err); // the ruler, a marshal, the high commanders, or the general for their own army
      if (t === 'raise_army') return raiseArmy(w, f.id, { from: order.from, troops: order.amount, general: order.general, escort: order.on === true, kit: order.kit ?? null, levy: order.levy === true });
      if (!mine) return fail('not one of your armies');
      if (t === 'march_army') return marchArmy(w, army.id, order.to);
      if (t === 'retreat_army') return retreatArmy(w, army.id);
      return disbandArmy(w, army.id);
    }
    default: {
      if (UNIT_COMMANDS[t]) return actorM.jail ? fail('you are locked up') : UNIT_COMMANDS[t](w, f, actorM, order);
      if (BATTLE_COMMANDS[t]) return actorM.jail ? fail('you are locked up') : BATTLE_COMMANDS[t](w, f, actorM, order);
      if (t === 'set_panic_law') return setPanicLaw(f, actorM, order.punishment);
      const d = IMPERIAL[t] ?? SECRETS[t] ?? COLONIAL[t]; if (!d) return fail('unknown order');
      if (!f.empire && !d.any) return fail('your nation is not an empire');
      if (actorM.jail) return fail('you are locked up');
      if (!d.all && !isSovereign(w, f, actorM) && !(f.empire && d.who?.includes(actorM.office))) return fail('your office does not decide that');
      return d.run(w, f, actorM, order);
    }
  }
}

// Members carry out orders on their own: the more loyal, the likelier they obey at all.
function assign(w, f, m, o) {
  if (!m.rebel && w.rng.chance((100 - m.loyalty) / 250)) {
    m.loyalty = clamp(m.loyalty - 2, 0, 100);
    log(w, 'refusal', `${m.rank} ${m.name} of ${f.name} ignored the order to ${o.type === 'build' ? 'build a ' + o.building : 'march troops'}`, { faction: f.id });
    return { ok: true, refused: true, member: m.id };
  }
  m.order = { ...o, issued: w.tick };
  return { ok: true, member: m.id, days: o.remaining };
}

function hops(w, a, b) {
  const seen = new Map([[a, 0]]), q = [a];
  while (q.length) { const c = q.shift(); if (c === b) return seen.get(c); for (const n of w.sites[c].neighbors) if (!seen.has(n)) { seen.set(n, seen.get(c) + 1); q.push(n); } }
  return 5;
}

function runOrder(w, f, m) {
  const o = m.order; if (!o) return;
  if (--o.remaining > 0) return;
  m.order = null;
  const s = w.sites[o.site ?? o.to];
  if (!s || s.owner !== f.id) return; // the place was lost while they travelled
  if (o.type === 'build') {
    const cost = Math.round(BUILD[o.building].cost * (1 - getMods(f).buildDiscount));
    if (f.treasury < cost) { log(w, 'court', `${m.name} could not afford the ${o.building} at ${SN(w, s.id)} for ${f.name}`, { faction: f.id }); return; }
    f.treasury -= cost; s.buildings[o.building]++; m.skill = Math.min(1, m.skill + 0.01);
    if (o.building === 'fort' || w.rng.chance(0.3)) log(w, 'court', `${m.name} finished a ${o.building} at ${SN(w, s.id)} for ${f.name}`, { faction: f.id, site: s.id });
  } else if (o.type === 'reinforce') {
    const from = w.sites[o.from]; if (!from || from.owner !== f.id) return;
    const n = Math.min(o.amount, from.garrison * 0.8); from.garrison -= n; s.garrison += n;
    if (n >= 5) log(w, 'court', `${m.name} marched ${Math.round(n)} troops from ${SN(w, from.id)} to ${SN(w, s.id)} for ${f.name}`, { faction: f.id, site: s.id });
  }
}

// ───────────── Per-tick behaviour ─────────────
export function stepHierarchy(w) {
  for (const f of w.factions.values()) {
    if (!f.members) continue;
    const sites = own(w, f);
    computeMods(f); applyGovernment(w, f);
    const cap = memberCap(w, f);
    const auto = f.ai || f.bot;
    const loyaltyTarget = 0.5 * f.cohesion + 0.5 * f.justice;
    const ownedIds = new Set(sites.map((s) => s.id));
    f.treasury -= 0.15 * f.members.length + 0.1 * f.members.filter((m) => m.jail).length;
    for (const m of [...f.members]) {
      if (!ownedIds.has(m.site)) m.site = f.capital;
      if (m.jail && w.tick >= m.jail.until) { m.jail = null; if (RANK_LEVEL[m.rank] >= 2) log(w, 'court', `${m.rank} ${m.name} was released from jail in ${f.name}`, { faction: f.id }); }
      const bonus = 5 * RANK_LEVEL[m.rank];
      m.loyalty = clamp(m.loyalty + (Math.min(100, loyaltyTarget + bonus) - m.loyalty) * 0.015 - (f.treasury < 0 ? 0.4 : 0) - (m.jail ? 0.1 : 0), 0, 100);
      if (m.rank === 'governor') m.rebel = m.loyalty < 25 && f.cohesion < 40;
      if (m.job !== 'unassigned' && !m.jail) m.skill = Math.min(1, m.skill + 0.0004);
      if (m.order && !m.jail) runOrder(w, f, m);
      if (m.kind === 'npc' && !m.jail && m.rank !== 'ruler' && !minor(w, m)) {
        const p = 0.0035 * (m.job === 'unassigned' ? 1.6 : 1) * (0.5 + m.temper) * (1.3 - m.loyalty / 100) * (1 + Math.max(0, 55 - f.justice) * 0.01);
        if (w.rng.chance(p)) commitCrime(w, f, m, offenceFor(w, f, m));
      }
    }
    // Recruitment
    if (f.members.length < cap && w.rng.chance(0.03 + 0.05 * (f.cohesion / 100))) newMember(w, f, { rank: 'recruit' });
    // Research
    const rp = getMods(f).research;
    if (rp > 0) { f.research += rp * 0.5; if (f.tech < 10 && f.research >= 150 * (1 + f.tech)) { f.tech++; log(w, 'growth', `Scholars of ${f.name} made a breakthrough (tech level ${f.tech})`, { faction: f.id }); } }
    if (auto && (w.tick + f.id) % 10 === 0) rule(w, f, sites);
    if ((w.tick + f.id) % 5 === 0) refreshLeader(w, f);
  }
}

// The AI ruler: staff the realm, assign work, give orders, and keep the law in step with how the realm is doing.
function rule(w, f, sites) {
  const nSites = sites.length;
  const serves = (m) => m.house || m.office || m.colony || m.warden != null || m.mission != null; // the court has other work for them
  const free = f.members.filter((m) => m.rank !== 'ruler' && !m.jail && !serves(m));
  // 1. Appoint officers: governors for big provinces, a marshal and a steward in larger states.
  const bestFor = (pred) => free.filter(pred).sort((a, b) => rankScore(b) - rankScore(a))[0];
  const govs = f.members.filter((m) => m.rank === 'governor');
  for (const m of govs) if (!w.sites[m.site] || w.sites[m.site].owner !== f.id || m.site === f.capital) { m.rank = 'officer'; }
  for (const s of sites.filter((x) => x.id !== f.capital && x.pop >= 50).slice(0, 6)) {
    if (f.members.some((m) => m.rank === 'governor' && m.site === s.id)) continue;
    const c = bestFor((m) => RANK_LEVEL[m.rank] <= 2 && m.loyalty > 45);
    if (c) { c.rank = 'governor'; c.site = s.id; c.job = 'unassigned'; log(w, 'promotion', `${f.leader} appointed ${c.name} governor of ${SN(w, s.id)}`, { faction: f.id, site: s.id }); }
  }
  if (nSites >= 3 && !f.members.some((m) => m.rank === 'marshal')) { const c = bestFor((m) => RANK_LEVEL[m.rank] <= 2 && ['soldier', 'guard', 'unassigned'].includes(m.job)); if (c) { c.rank = 'marshal'; c.job = 'unassigned'; log(w, 'promotion', `${f.leader} named ${c.name} marshal of ${f.name}`, { faction: f.id }); } }
  if (nSites >= 5 && !f.members.some((m) => m.rank === 'steward')) { const c = bestFor((m) => RANK_LEVEL[m.rank] <= 2 && m.rank !== 'governor'); if (c) { c.rank = 'steward'; c.job = 'unassigned'; log(w, 'promotion', `${f.leader} named ${c.name} steward of ${f.name}`, { faction: f.id }); } }
  for (const m of free) if (m.rank === 'recruit' && w.tick - m.joined > 60 && m.loyalty > 50) m.rank = 'member';
  for (const m of free) if (m.rank === 'member' && w.tick - m.joined > 200 && m.skill > 0.6 && m.loyalty > 60 && w.rng.chance(0.2)) m.rank = 'officer';
  // 2. Put idle people to work, in proportion to what this kind of ruler values.
  const workers = f.members.filter((m) => RANK_LEVEL[m.rank] <= 2 && !m.jail && !serves(m));
  const have = {}; for (const m of workers) have[m.job] = (have[m.job] || 0) + 1;
  const wts = { ...JOB_WEIGHTS[f.archetype] };
  const atWarNow = [...w.wars.values()].some((x) => x.a === f.id || x.b === f.id);
  if (atWarNow) { wts.soldier *= 1.6; wts.engineer *= 1.3; }
  if (f.justice < 45) wts.police *= 2;
  for (const m of workers.filter((x) => x.job === 'unassigned')) {
    let best = null, gap = -Infinity;
    for (const [j, v] of Object.entries(wts)) { const g = v * workers.length - (have[j] || 0); if (g > gap) { gap = g; best = j; } }
    m.job = best; have[best] = (have[best] || 0) + 1;
  }
  // 3. Dismiss the incorrigible, expel the seditious.
  for (const m of [...workers]) {
    if (m.record >= 3 && m.skill < 0.35 && m.job !== 'unassigned') { m.job = 'unassigned'; m.loyalty = clamp(m.loyalty - 8, 0, 100); log(w, 'fired', `${f.leader} dismissed ${m.name} after repeated offences`, { faction: f.id }); }
    else if (m.record >= 4 && m.loyalty < 25) expelMember(w, f, m, 'a record of crime and disloyalty');
  }
  // 4. Orders: forts on threatened borders, reinforcements from the interior, civic works.
  const threatened = sites.filter((s) => s.neighbors.some((n) => { const o = w.sites[n].owner; return o != null && o !== f.id && atWar(w, f.id, o); }));
  const fortChance = f.archetype === 'warmonger' ? 0.5 : 0.2;
  if (f.treasury > 150 && threatened.length && w.rng.chance(fortChance)) { const t = threatened.filter((s) => !s.buildings.fort).sort((a, b) => b.pop - a.pop)[0]; if (t) issueOrder(w, f.id, { type: 'build', site: t.id, building: 'fort' }); }
  if (threatened.length && sites.length > threatened.length && w.rng.chance(0.4)) {
    const weak = threatened.reduce((a, b) => (b.garrison < a.garrison ? b : a));
    const rich = sites.filter((s) => !threatened.includes(s)).reduce((a, b) => (b.garrison > a.garrison ? b : a));
    if (rich.garrison > weak.garrison * 1.5 + 4) issueOrder(w, f.id, { type: 'reinforce', from: rich.id, to: weak.id, amount: Math.floor(rich.garrison * 0.4) });
  }
  if (f.archetype !== 'warmonger' && f.treasury > 220 && w.rng.chance(0.2)) { const cp = w.sites[f.capital]; issueOrder(w, f.id, { type: 'build', site: f.capital, building: cp.buildings.market <= cp.buildings.temple ? 'market' : 'temple' }); }
  // 5. Law: tighten what goes unpunished when order breaks down; relax harsh minor laws when all is calm.
  if ((w.tick + f.id) % 50 === 0) {
    const worst = Object.entries(f.crime.unpunished).sort((a, b) => b[1] - a[1])[0];
    if (worst && worst[1] >= 5 && w.rng.chance(0.4)) {
      const cur = SEVERITY[f.laws[worst[0]] || 'none'];
      if (cur < 2) issueOrder(w, f.id, { type: 'set_law', offence: worst[0], punishment: PUNISHMENTS[cur + 1] });
    } else if (f.justice > 60 && w.rng.chance(0.15)) {
      const harsh = Object.entries(f.laws).filter(([o, p]) => OFFENCES[o] <= 2 && SEVERITY[p] >= 2);
      if (harsh.length) { const [o, p] = harsh[0]; issueOrder(w, f.id, { type: 'set_law', offence: o, punishment: PUNISHMENTS[SEVERITY[p] - 1] }); }
    }
    f.crime.unpunished = {};
  }
}

// ───────────── Views ─────────────
export function courtOf(w, f) {
  const jobs = {}; for (const m of f.members) jobs[m.job] = (jobs[m.job] || 0) + 1;
  return {
    id: f.id, name: f.name, leader: f.leader, title: titleOf(f, own(w, f).length), justice: Math.round(f.justice), tech: f.tech, research: Math.round(f.research),
    laws: f.laws, crime: { committed: f.crime.committed, caught: f.crime.caught, unpunished: f.crime.unpunished }, jobs, mods: f._mods || NO_MODS, memberCap: memberCap(w, f),
    members: [...f.members].sort((a, b) => RANK_LEVEL[b.rank] - RANK_LEVEL[a.rank] || b.loyalty - a.loyalty).map((m) => ({
      id: m.id, name: m.name, kind: m.kind, rank: m.rank, job: m.job, loyalty: Math.round(m.loyalty), skill: Number(m.skill.toFixed(2)), site: m.site, siteName: w.sites[m.site]?.name,
      jail: m.jail ? { until: m.jail.until, offence: m.jail.offence } : null, order: m.order ? { type: m.order.type, remaining: m.order.remaining } : null, record: m.record, rebel: m.rebel,
    })),
  };
}
