// War tables: the planning map on the table of an army's mobile headquarters (a tent in the field).
// Officers of the army's nation and of its allies place small iron pieces on it: one soldier stands for a squad;
// camps, forts, vehicles, roads, bridges, marches, enemy lines and occupied ground can be marked too.
// Each nation's pieces carry its flag colour. What is on a table is a prediction, never checked against the world,
// and it is private: it never reaches the public map. When the army is destroyed, disbanded or merged, its tent and the table go with it.
// No imports from the rest of the server, so sim.js can sweep tables without an import cycle.

export const KINDS = {
  squad: 'point', vehicle: 'point', camp: 'point', fort: 'point', city: 'point', bridge: 'point',
  road: 'line', march: 'line', front: 'line',
  occupation: 'area',
};
export const SIDES = ['own', 'enemy'];
export const LIMITS = { markers: 300, perNation: 120, points: 48, label: 40 };

export class TableError extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
const need = (ok, status, code, msg) => { if (!ok) throw new TableError(status, code, msg); };
const pair = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const mayUse = (w, f, army) => army.faction === f.id || !!w.alliances?.has(pair(f.id, army.faction));

export function sweepTables(w) { // a table outlives nothing: no army, no tent, no table
  if (!w.warTables) return 0;
  let n = 0; for (const id of [...w.warTables.keys()]) if (!w.armies.has(id)) { w.warTables.delete(id); n++; }
  return n;
}

function armyFor(w, f, armyId) {
  need(Number.isInteger(armyId), 400, 'bad_request', 'army must be an army id');
  const army = w.armies.get(armyId);
  need(army, 404, 'table_lost', 'no such army: its headquarters and war table are gone');
  need(mayUse(w, f, army), 403, 'not_allowed', 'only officers of the army\'s nation or its allies may stand at this table');
  return army;
}

export function tablesFor(w, f) {
  return [...w.armies.values()].filter((a) => mayUse(w, f, a)).map((a) => ({
    army: a.id, faction: a.faction, own: a.faction === f.id, site: a.site, troops: Math.round(a.troops),
    markers: w.warTables?.get(a.id)?.markers.length ?? 0, rev: w.warTables?.get(a.id)?.rev ?? 0,
  }));
}

export function tableView(w, f, armyId, colourOf = () => null) {
  const army = armyFor(w, f, armyId), t = w.warTables?.get(army.id);
  const nations = new Map();
  const markers = (t?.markers ?? []).map((m) => {
    if (!nations.has(m.faction)) { const n = w.factions.get(m.faction); nations.set(m.faction, { id: m.faction, name: n?.name ?? `#${m.faction}`, colour: colourOf(m.faction) }); }
    return { ...m, mine: m.faction === f.id };
  });
  return { army: army.id, faction: army.faction, site: army.site, size: w.size ?? 1000, day: w.tick, rev: t?.rev ?? 0, nations: [...nations.values()], markers };
}

const coord = (w, p) => {
  const s = w.size ?? 1000;
  need(Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= s), 400, 'bad_place', `points are [x, y] inside 0..${s}`);
  return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10];
};
function shape(w, kind, e) {
  const type = KINDS[kind];
  if (type === 'point') return { at: coord(w, e.at) };
  need(Array.isArray(e.path), 400, 'bad_place', `${kind} needs a path of points`);
  const min = type === 'area' ? 3 : 2;
  need(e.path.length >= min && e.path.length <= LIMITS.points, 400, 'bad_place', `${kind} needs ${min} to ${LIMITS.points} points`);
  return { path: e.path.map((p) => coord(w, p)) };
}
const label = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, LIMITS.label) : '');

// One change by one officer. e: { op: add|move|label|remove|clear, … }. Officers change only their own nation's pieces.
export function editTable(w, f, member, armyId, e, colourOf) {
  const army = armyFor(w, f, armyId);
  need(e && typeof e === 'object' && !Array.isArray(e), 400, 'bad_request', 'edit must be an object');
  w.warTables ||= new Map();
  let t = w.warTables.get(army.id);
  if (!t) w.warTables.set(army.id, t = { army: army.id, rev: 0, nextId: 1, markers: [] });
  const ours = (id) => { const m = t.markers.find((x) => x.id === id); need(m, 404, 'no_marker', 'no such piece on the table'); need(m.faction === f.id, 403, 'not_yours', 'that piece belongs to another nation'); return m; };

  if (e.op === 'add') {
    need(Object.hasOwn(KINDS, e.kind), 400, 'bad_kind', `kind must be one of ${Object.keys(KINDS).join(', ')}`);
    const side = e.side ?? 'own'; need(SIDES.includes(side), 400, 'bad_side', 'side must be own or enemy');
    need(t.markers.length < LIMITS.markers, 409, 'table_full', 'there is no room left on the table');
    need(t.markers.filter((m) => m.faction === f.id).length < LIMITS.perNation, 409, 'table_full', 'your nation has placed all its pieces');
    t.markers.push({ id: t.nextId++, kind: e.kind, side, faction: f.id, author: member.id, by: member.name ?? null, label: label(e.label), day: w.tick, ...shape(w, e.kind, e) });
  } else if (e.op === 'move') {
    const m = ours(e.id); delete m.at; delete m.path; Object.assign(m, shape(w, m.kind, e), { day: w.tick });
  } else if (e.op === 'label') {
    ours(e.id).label = label(e.label);
  } else if (e.op === 'remove') {
    ours(e.id); t.markers = t.markers.filter((m) => m.id !== e.id);
  } else if (e.op === 'clear') {
    t.markers = t.markers.filter((m) => m.faction !== f.id);
  } else need(false, 400, 'bad_op', 'op must be add, move, label, remove or clear');
  t.rev++;
  return tableView(w, f, army.id, colourOf);
}
