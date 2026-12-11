import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, step, key } from '../src/sim.js';
import { serialize, deserialize } from '../src/persist.js';
import { Bridge, PROTOCOL, proofFor } from '../src/bridge.js';
import { startMapServer, mapDocument } from '../src/mapapi.js';
import { raiseArmy, disbandArmy } from '../src/armies.js';
import { Players, ensureSeason } from '../src/players.js';
import { editTable, tableView, tablesFor, sweepTables, LIMITS } from '../src/wartable.js';

const KEY = 'ab'.repeat(32), T1 = '1'.repeat(64), T2 = '2'.repeat(64), T3 = '3'.repeat(64);

function setup() {
  const ref = { w: createWorld({ seed: 3, startFactions: 3, bots: 0 }) }, now = () => 1_700_000_000_000;
  ensureSeason(ref.w, { now: now() });
  const bridge = new Bridge({ getWorld: () => ref.w, key: KEY, now }), sent = [];
  const s = bridge.connect({ send: (m) => sent.push(m), close: () => {} });
  bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(KEY, sent[0].nonce, 'g') });
  const join = (name) => bridge.receive(s, { t: 'player_join', uid: `kmp:${name}`, name, x: 0, z: 0, id: 1 });
  const players = new Players({ getWorld: () => ref.w, bridge, now });
  const found = (name, token, nation) => { join(name); return ref.w.factions.get(players.play(token, { name, newName: name, faction: { choice: 'found', name: nation } }).character.faction.id); };
  return { ref, players, found };
}
const code = (c) => (e) => e.code === c;
function armyOf(w, f) { // a small army in the field, so the tent and its table exist
  const s = w.sites[f.capital]; s.garrison = Math.max(s.garrison, 40); f.treasury = Math.max(f.treasury ?? 0, 1000);
  const r = raiseArmy(w, f.id, { from: f.capital, troops: 10 });
  assert.ok(r.ok, `raise an army: ${r.reason ?? r.error ?? JSON.stringify(r)}`);
  return w.armies.get(r.army);
}

test('officers place, move and remove their own pieces; allies plan in their own colour', () => {
  const { ref, players, found } = setup(), w = ref.w;
  const shu = found('Liu', T1, 'Shu'), wu = found('Sun', T2, 'Wu'), wei = found('Cao', T3, 'Wei');
  const army = armyOf(w, shu); assert.ok(army, 'Shu raised an army');
  w.alliances.add(key(shu.id, wu.id));

  let t = players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'add', kind: 'squad', at: [100, 200], label: 'Guan Yu' } });
  assert.equal(t.markers.length, 1); assert.equal(t.markers[0].faction, shu.id); assert.equal(t.markers[0].mine, true);
  assert.match(t.nations[0].colour, /^#[0-9a-f]{6}$/);
  t = players.editTable(T2, { name: 'Sun', army: army.id, edit: { op: 'add', kind: 'front', side: 'enemy', path: [[10, 10], [50, 60], [90, 80]] } });
  assert.equal(t.markers.length, 2); assert.equal(t.nations.length, 2, 'each nation keeps its own colour');
  assert.notEqual(t.nations[0].colour, t.nations[1].colour);

  assert.throws(() => players.table('Cao', T3, army.id), code('not_allowed'), 'an enemy cannot see the table');
  assert.equal(players.table('Cao', T3).tables.length, w.armies.size - [...w.armies.values()].filter((a) => a.faction !== wei.id).length);
  assert.ok(players.table('Sun', T2).tables.some((x) => x.army === army.id && !x.own));

  const theirs = t.markers.find((m) => m.faction === wu.id).id;
  assert.throws(() => players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'remove', id: theirs } }), code('not_yours'));
  t = players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'move', id: 1, at: [120, 210] } });
  assert.deepEqual(t.markers.find((m) => m.id === 1).at, [120, 210]);
  t = players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'clear' } });
  assert.deepEqual(t.markers.map((m) => m.faction), [wu.id], 'clear removes only your nation\'s pieces');
  assert.equal(t.rev, 4);
});

test('bad pieces are refused, and a table has room for only so many', () => {
  const { ref, players, found } = setup(), w = ref.w, shu = found('Liu', T1, 'Shu'), army = armyOf(w, shu);
  const add = (edit) => () => players.editTable(T1, { name: 'Liu', army: army.id, edit });
  assert.throws(add({ op: 'add', kind: 'dragon', at: [1, 1] }), code('bad_kind'));
  assert.throws(add({ op: 'add', kind: 'squad', at: [1, 99999] }), code('bad_place'));
  assert.throws(add({ op: 'add', kind: 'road', path: [[1, 1]] }), code('bad_place'));
  assert.throws(add({ op: 'add', kind: 'occupation', path: [[1, 1], [2, 2]] }), code('bad_place'));
  assert.throws(add({ op: 'add', kind: 'squad', side: 'neutral', at: [1, 1] }), code('bad_side'));
  assert.throws(add({ op: 'fly' }), code('bad_op'));
  const t = players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'add', kind: 'camp', at: [5, 5], label: 'x\u0000y'.repeat(30) } });
  assert.equal(t.markers[0].label.length, LIMITS.label); assert.ok(!t.markers[0].label.includes('\u0000'));
  for (let i = 1; i < LIMITS.perNation; i++) add({ op: 'add', kind: 'squad', at: [i % 900, 5] })();
  assert.throws(add({ op: 'add', kind: 'squad', at: [1, 1] }), code('table_full'));
});

test('the table is lost with its headquarters, survives a save, and stays off the public map', () => {
  const { ref, players, found } = setup(), w = ref.w, shu = found('Liu', T1, 'Shu'), army = armyOf(w, shu);
  players.editTable(T1, { name: 'Liu', army: army.id, edit: { op: 'add', kind: 'fort', at: [300, 300], label: 'SECRET-PLAN' } });
  assert.ok(!JSON.stringify(mapDocument(w)).includes('SECRET-PLAN'));

  const back = deserialize(serialize(w));
  assert.equal(tableView(back, back.factions.get(shu.id), army.id).markers[0].label, 'SECRET-PLAN');

  disbandArmy(w, army.id); step(w);
  assert.equal(w.warTables.has(army.id), false, 'the simulation sweeps the table of a vanished army');
  assert.throws(() => players.table('Liu', T1, army.id), code('table_lost'));
  assert.throws(() => editTable(w, shu, shu.members[0], army.id, { op: 'add', kind: 'squad', at: [1, 1] }), code('table_lost'));
  assert.equal(sweepTables(w), 0); assert.deepEqual(tablesFor(w, shu).filter((x) => x.army === army.id), []);
});

test('over the map API: GET and POST /v1/table need the player\'s key', async () => {
  const { ref, players, found } = setup(), w = ref.w, shu = found('Liu', T1, 'Shu'), army = armyOf(w, shu);
  const srv = startMapServer({ getWorld: () => w, players, port: 0 });
  await new Promise((ok) => srv.once('listening', ok));
  const base = `http://127.0.0.1:${srv.address().port}`, auth = { authorization: `Bearer ${T1}`, 'content-type': 'application/json' };
  try {
    const add = await fetch(`${base}/v1/table`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Liu', army: army.id, edit: { op: 'add', kind: 'march', path: [[1, 1], [40, 40]] } }) });
    assert.equal(add.status, 200); assert.equal((await add.json()).markers[0].kind, 'march');
    const view = await fetch(`${base}/v1/table?name=Liu&army=${army.id}`, { headers: auth }).then((r) => r.json());
    assert.equal(view.markers.length, 1);
    const stranger = await fetch(`${base}/v1/table?name=Liu&army=${army.id}`, { headers: { authorization: `Bearer ${T2}` } });
    assert.ok(stranger.status >= 400 && stranger.status < 500, 'another key does not open the table');
    const bad = await fetch(`${base}/v1/table`, { method: 'POST', headers: auth, body: JSON.stringify({ name: 'Liu', army: 999999, edit: { op: 'clear' } }) });
    assert.equal(bad.status, 404); assert.equal((await bad.json()).code, 'table_lost');
  } finally { srv.close(); }
});
