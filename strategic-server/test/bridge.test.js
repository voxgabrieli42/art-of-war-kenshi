import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { createWorld, run, step, NEWCOMER_DAYS, declareWar, makePeace, placeBounty, recruitSpy, raiseArmy, disbandArmy, rulerOf } from '../src/sim.js';
import { Bridge, BridgeError, cleanOrder, parseMap, normalizeMap, suggestMap, proofFor, loadOrCreateKey, markEveryoneOffline, PROTOCOL } from '../src/bridge.js';
import { startBridgeServer } from '../src/bridge-tcp.js';
import { serialize, deserialize } from '../src/persist.js';

const KEY = 'ab'.repeat(32);
const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function setup({ seed = 3, bots = 0, maxSessions = 4 } = {}) {
  const w = createWorld({ seed, startFactions: 3, bots }); w.squads.clear();
  const [f1, f2, f3] = [...w.factions.values()]; for (const f of [f1, f2, f3]) { f.treasury = 5000; } // the world is not stepped in these tests, so nations stay put
  const clock = { t: 1_000_000 }; const now = () => clock.t;
  const ref = { w };
  const b = new Bridge({ getWorld: () => ref.w, key: KEY, now, maxSessions }); b.tick();
  return { w, b, f1, f2, f3, clock, ref };
}
function conn(b, remote = 'r1') {
  const c = { sent: [], closed: false }; const t = { send: (m) => c.sent.push(m), close: () => { c.closed = true; } };
  c.s = b.connect(t, remote); return c;
}
const login = (b, c, id = 'game1', extra = {}) => { b.receive(c.s, { t: 'auth', v: PROTOCOL, id, proof: proofFor(KEY, c.sent[0].nonce, id), ...extra }); return c; };
const open = (b, remote, id, extra) => login(b, conn(b, remote), id, extra);
const types = (c, t) => c.sent.filter((m) => m.t === t);
const last = (c) => c.sent[c.sent.length - 1];
let rid = 0;
const ask = (b, c, msg) => { const id = ++rid; b.receive(c.s, { ...msg, id }); return c.sent.find((m) => m.id === id); };
const at = (b, w, site) => b.toGame(w, site);
const join = (b, c, uid, name, site) => ask(b, c, { t: 'player_join', uid, name, ...(site ? at(b, c.w ?? b.getWorld(), site) : {}) });

test('the hello carries a fresh nonce and the protocol version', () => {
  const { b } = setup();
  const a = conn(b), z = conn(b);
  assert.equal(a.sent[0].t, 'hello'); assert.equal(a.sent[0].v, PROTOCOL); assert.match(a.sent[0].nonce, /^[0-9a-f]{32}$/);
  assert.notEqual(a.sent[0].nonce, z.sent[0].nonce, 'every connection gets its own nonce');
});

test('a correct proof opens the session and sends the ready message and a snapshot', () => {
  const { b, w } = setup(); const c = open(b, 'r1', 'game1');
  const ready = types(c, 'ready')[0];
  assert.ok(ready && ready.game === 'game1' && ready.day === w.tick && ready.map.calibrated === false && ready.gap === false);
  const snap = types(c, 'snapshot')[0];
  assert.ok(snap && snap.sites.length === w.sites.length && snap.factions.length === w.factions.size);
  assert.ok(snap.sites.every((s) => Number.isFinite(s.x) && Number.isFinite(s.z) && typeof s.name === 'string'));
  assert.equal(b.status().sessions.length, 1); assert.equal(c.closed, false);
});

test('bad proofs, replayed proofs, malformed auth and early messages are all refused and closed', () => {
  const { b } = setup();
  const bad = conn(b); b.receive(bad.s, { t: 'auth', v: 1, id: 'g', proof: '0'.repeat(64) });
  assert.equal(last(bad).code, 'auth_failed'); assert.ok(bad.closed); assert.equal(b.sessions.size, 0);
  const a = conn(b), z = conn(b, 'r2'); // a proof earned on one connection is worthless on another
  b.receive(z.s, { t: 'auth', v: 1, id: 'g', proof: proofFor(KEY, a.sent[0].nonce, 'g') });
  assert.equal(last(z).code, 'auth_failed');
  const wrongKey = conn(b, 'r3'); b.receive(wrongKey.s, { t: 'auth', v: 1, id: 'g', proof: proofFor('cd'.repeat(32), wrongKey.sent[0].nonce, 'g') });
  assert.equal(last(wrongKey).code, 'auth_failed');
  for (const m of [{ t: 'auth' }, { t: 'auth', v: 2, id: 'g', proof: 'x' }, { t: 'auth', v: 1, id: 'bad id!', proof: '0'.repeat(64) }, { t: 'auth', v: 1, id: 'g', proof: 'zz' }]) { const c = conn(b, 'r4'); b.receive(c.s, m); assert.equal(last(c).code, 'auth_failed'); assert.ok(c.closed); }
  const early = conn(b, 'r5'); b.receive(early.s, { t: 'player_join', uid: 'x' });
  assert.equal(last(early).code, 'auth_required'); assert.ok(early.closed);
});

test('five failed attempts lock an address out, even for the right proof', () => {
  const { b, clock } = setup();
  for (let i = 0; i < 5; i++) { const c = conn(b, 'evil'); b.receive(c.s, { t: 'auth', v: 1, id: 'g', proof: '0'.repeat(64) }); }
  const c = conn(b, 'evil'); login(b, c);
  assert.equal(last(c).code, 'locked'); assert.ok(c.closed);
  const other = open(b, 'friend', 'g2'); assert.ok(types(other, 'ready').length, 'other addresses are unaffected');
  clock.t += 61_000; const again = open(b, 'evil', 'g3'); assert.ok(types(again, 'ready').length, 'the lock expires after a minute');
});

test('a second connection with the same game id replaces the first; too many servers are turned away', () => {
  const { b } = setup({ maxSessions: 2 });
  const a = open(b, 'r1', 'game1'), z = open(b, 'r2', 'game1');
  assert.equal(types(a, 'error').at(-1).code, 'replaced'); assert.ok(a.closed); assert.equal(b.sessions.size, 1);
  open(b, 'r3', 'game2');
  const third = conn(b, 'r4'); assert.equal(third.s, null); assert.equal(third.sent[0].code, 'busy'); assert.ok(third.closed);
  assert.ok(types(z, 'ready').length);
});

test('message floods are rate limited and then cut off', () => {
  const { b } = setup(); const c = open(b, 'r1', 'game1');
  for (let i = 0; i < 700; i++) b.receive(c.s, { t: 'ping' });
  assert.ok(types(c, 'error').some((e) => e.code === 'rate_limited')); assert.ok(c.closed, 'three strikes and you are out');
});

test('silent connections time out: unauthenticated after 10 s, idle after 60 s', () => {
  const { b, clock } = setup();
  const lurker = conn(b, 'r1'), idle = open(b, 'r2', 'game1');
  clock.t += 11_000; b.tick(); assert.ok(lurker.closed && last(lurker).code === 'auth_timeout'); assert.ok(!idle.closed);
  clock.t += 50_000; b.tick(); assert.ok(idle.closed && last(idle).code === 'idle');
  const live = open(b, 'r3', 'g3'); clock.t += 30_000; b.receive(live.s, { t: 'ping' }); clock.t += 40_000; b.tick();
  assert.ok(!live.closed, 'traffic keeps a connection alive');
});

test('malformed messages get clear errors and never kill the session', () => {
  const { b } = setup(); const c = open(b, 'r1', 'game1');
  for (const m of [null, 42, 'hi', [], {}, { t: 7 }]) b.receive(c.s, m);
  assert.equal(types(c, 'error').filter((e) => e.code === 'bad_message').length, 6);
  const r = ask(b, c, { t: 'definitely_not_a_message' }); assert.equal(r.code, 'unknown_message'); assert.equal(r.t, 'error');
  assert.equal(ask(b, c, { t: 'ping', time: 5 }).time, 5); assert.ok(!c.closed);
});

test('players join with sanitised names and get their state back', () => {
  const { b } = setup(); const c = open(b, 'r1', 'game1');
  assert.equal(ask(b, c, { t: 'player_join', uid: 'bad uid!' }).code, 'bad_uid');
  assert.equal(ask(b, c, { t: 'player_join', uid: 'x'.repeat(65) }).code, 'bad_uid');
  const r = ask(b, c, { t: 'player_join', uid: 'steam:7656', name: '  <b>Ev\u0007il</b> ' + 'z'.repeat(60) });
  assert.equal(r.ok, true); assert.ok(r.player.name.length <= 30 && !/[<>\u0007]/.test(r.player.name));
  assert.equal(r.player.faction, null); assert.equal(r.player.online, true);
  assert.equal(ask(b, c, { t: 'player_join', uid: 'steam:9', name: '' }).player.name, 'steam:9', 'a blank name falls back to the uid');
});

test('players are told when they enter a place, once, with their relation to its owner', () => {
  const { b, w, f1, f2, f3 } = setup(); const c = open(b, 'r1', 'game1');
  const own = w.sites.find((s) => s.owner === f1.id), foe = w.sites.find((s) => s.owner === f2.id), friend = w.sites.find((s) => s.owner === f3.id), free = w.sites.find((s) => s.owner == null);
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'P1' });
  assert.equal(ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id }).ok, true);
  const go = (site) => { b.receive(c.s, { t: 'positions', list: [{ uid: 'p1', ...at(b, w, site) }] }); return types(c, 'territory_enter').at(-1); };
  const e1 = go(own); assert.equal(e1.relation, 'own'); assert.equal(e1.site.id, own.id); assert.equal(e1.owner.id, f1.id); assert.ok(e1.laws && e1.laws.theft);
  const n = types(c, 'territory_enter').length; go(own); assert.equal(types(c, 'territory_enter').length, n, 'standing still sends nothing');
  assert.equal(go(foe).relation, 'neutral'); go(own); declareWar(w, f1.id, f2.id); assert.equal(go(foe).relation, 'enemy');
  w.alliances.add(key(f1.id, f3.id)); assert.equal(go(friend).relation, 'ally');
  assert.equal(go(free).relation, 'unclaimed'); assert.equal(types(c, 'territory_enter').at(-1).owner, null);
  assert.equal(ask(b, c, { t: 'positions', list: new Array(201).fill({ uid: 'p1', x: 0, z: 0 }) }).code, 'bad_positions');
  const before = types(c, 'territory_enter').length; b.receive(c.s, { t: 'positions', list: [{ uid: 'stranger', ...at(b, w, own) }, { uid: 'p1', x: 'NaN', z: 1 }, null] });
  assert.equal(types(c, 'territory_enter').length, before, 'unknown players and junk coordinates are ignored');
});

test('a player can found a faction and rules it under their own name', () => {
  const { b, w } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Ada Wren' });
  const free = w.sites.find((s) => s.owner == null);
  assert.equal(ask(b, c, { t: 'found_faction', uid: 'p1', name: 'The Wren Concord' }).code, 'need_position');
  const r = ask(b, c, { t: 'found_faction', uid: 'p1', name: 'The Wren Concord', ...at(b, w, free) });
  assert.equal(r.ok, true, r.message);
  const f = w.factions.get(r.player.faction.id);
  assert.equal(f.kind, 'player'); assert.equal(f.ai, false); assert.equal(f.capital, free.id, 'founded on the nearest free place');
  assert.equal(rulerOf(f).name, 'Ada Wren'); assert.equal(rulerOf(f).kind, 'player'); assert.ok(f.leader.endsWith('Ada Wren'));
  assert.equal(r.player.member.rank, 'ruler');
  assert.equal(ask(b, c, { t: 'found_faction', uid: 'p1', ...at(b, w, free) }).code, 'already_member');
  ask(b, c, { t: 'player_join', uid: 'p2', name: 'Bo' });
  assert.equal(ask(b, c, { t: 'found_faction', uid: 'p2', name: 'The Wren Concord', ...at(b, w, free) }).code, 'name_taken');
  for (const s of w.sites) s.owner ??= w.factions.values().next().value.id;
  for (const f of w.factions.values()) f.ai = false; // a computer-led nation would give up a border place (players.test.js)
  assert.equal(ask(b, c, { t: 'found_faction', uid: 'p2', name: 'Elsewhere', x: 0, z: 0 }).code, 'no_land');
});

test('players can join non-player nations, but not player-led ones, and only while there is room', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Joiner' });
  const r = ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  assert.equal(r.ok, true); assert.equal(r.player.member.rank, 'member'); assert.equal(r.player.faction.id, f1.id);
  const m = f1.members.find((x) => x.id === r.player.member.id); assert.equal(m.kind, 'player'); assert.equal(m.name, 'Joiner');
  assert.equal(ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id }).code, 'already_member');
  ask(b, c, { t: 'player_join', uid: 'p2', name: 'Founder' }); const free = w.sites.find((s) => s.owner == null);
  const pf = ask(b, c, { t: 'found_faction', uid: 'p2', name: 'Closed Doors', ...at(b, w, free) }).player.faction.id;
  ask(b, c, { t: 'player_join', uid: 'p3', name: 'Hopeful' });
  assert.equal(ask(b, c, { t: 'join_faction', uid: 'p3', faction: pf }).code, 'closed');
  assert.equal(ask(b, c, { t: 'join_faction', uid: 'p3', faction: 99999 }).code, 'no_such_faction');
  let refused = null; for (let i = 0; i < 60 && !refused; i++) { const uid = `bulk${i}`; ask(b, c, { t: 'player_join', uid, name: uid }); const x = ask(b, c, { t: 'join_faction', uid, faction: f1.id }); if (x.t === 'error') refused = x; }
  assert.ok(refused && refused.code === 'refused' && /limit/.test(refused.message), 'a full nation turns recruits away');
});

test('members can leave, rulers cannot simply walk out', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Leaver' }); ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  const n = f1.members.length; const r = ask(b, c, { t: 'leave_faction', uid: 'p1' });
  assert.equal(r.ok, true); assert.equal(r.player.faction, null); assert.equal(f1.members.length, n - 1);
  assert.equal(ask(b, c, { t: 'leave_faction', uid: 'p1' }).code, 'no_faction');
  ask(b, c, { t: 'player_join', uid: 'p2', name: 'King' }); ask(b, c, { t: 'found_faction', uid: 'p2', name: 'Realm', ...at(b, w, w.sites.find((s) => s.owner == null)) });
  assert.equal(ask(b, c, { t: 'leave_faction', uid: 'p2' }).code, 'ruler');
});

test('commands from the game obey the chain of command', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'king', name: 'King' }); ask(b, c, { t: 'player_join', uid: 'peon', name: 'Peon' });
  const pf = w.factions.get(ask(b, c, { t: 'found_faction', uid: 'king', name: 'Crown', ...at(b, w, w.sites.find((s) => s.owner == null)) }).player.faction.id);
  const law = ask(b, c, { t: 'command', uid: 'king', order: { type: 'set_law', offence: 'theft', punishment: 'banish', evil: { deep: 1 } } });
  assert.equal(law.order.ok, true); assert.equal(pf.laws.theft, 'banish');
  ask(b, c, { t: 'join_faction', uid: 'peon', faction: f1.id });
  const denied = ask(b, c, { t: 'command', uid: 'peon', order: { type: 'set_law', offence: 'theft', punishment: 'none' } });
  assert.equal(denied.ok, true); assert.equal(denied.order.ok, false); assert.match(denied.order.reason, /ruler/); assert.notEqual(f1.laws.theft, 'none');
  assert.equal(ask(b, c, { t: 'command', uid: 'king', order: {} }).code, 'bad_order');
  assert.equal(ask(b, c, { t: 'command', uid: 'king' }).code, 'bad_order');
  ask(b, c, { t: 'player_join', uid: 'drifter', name: 'Drifter' });
  assert.equal(ask(b, c, { t: 'command', uid: 'drifter', order: { type: 'fire', member: 1 } }).code, 'no_faction');
  assert.equal(ask(b, c, { t: 'command', uid: 'nobody', order: { type: 'fire' } }).code, 'unknown_player');
});

test('another connection cannot act for a player it did not join', () => {
  const { b } = setup(); const a = open(b, 'r1', 'game1'), z = open(b, 'r2', 'game2');
  ask(b, a, { t: 'player_join', uid: 'p1', name: 'Mine' });
  assert.equal(ask(b, z, { t: 'command', uid: 'p1', order: { type: 'fire', member: 1 } }).code, 'unknown_player');
  assert.equal(ask(b, z, { t: 'found_faction', uid: 'p1', x: 0, z: 0 }).code, 'unknown_player');
});

test('crimes reported by the game go through the law, and jail is announced and lifted', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Thief' }); ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  f1.laws.theft = 'jail'; f1.members.forEach((m) => { if (m.kind === 'npc') m.job = 'police'; });
  assert.equal(ask(b, c, { t: 'crime', uid: 'p1', offence: 'arson' }).code, 'bad_offence');
  let caught = null; for (let i = 0; i < 400 && !caught; i++) { const r = ask(b, c, { t: 'crime', uid: 'p1', offence: 'theft' }); if (r.caught) caught = r; }
  assert.ok(caught, 'a thief is eventually caught'); assert.equal(caught.punishment, 'jail');
  const mem = f1.members.find((m) => m.name === 'Thief'); assert.ok(mem.jail);
  b.tick(); const jailMsg = types(c, 'jail').at(-1); assert.ok(jailMsg && jailMsg.uid === 'p1' && jailMsg.until === mem.jail.until && jailMsg.offence === 'theft');
  const n = types(c, 'jail').length; b.tick(); assert.equal(types(c, 'jail').length, n, 'announced once');
  mem.jail = null; b.tick(); assert.equal(types(c, 'release').at(-1).uid, 'p1');
  ask(b, c, { t: 'player_join', uid: 'p2', name: 'Loner' }); assert.equal(ask(b, c, { t: 'crime', uid: 'p2', offence: 'theft' }).code, 'no_faction');
});

test('kills score for the side at war, and killing a hunted ruler collects the bounty', () => {
  const { b, w, f1, f2, f3 } = setup(); const c = open(b, 'r1', 'game1');
  for (const [uid, f] of [['a', f1], ['d', f2], ['n', f3]]) { ask(b, c, { t: 'player_join', uid, name: uid }); ask(b, c, { t: 'join_faction', uid, faction: f.id }); }
  declareWar(w, f1.id, f2.id); const war = w.wars.get(key(f1.id, f2.id));
  const r = ask(b, c, { t: 'kill', killer: { uid: 'a' }, victim: { uid: 'd' } });
  assert.equal(r.warScore, true); assert.equal(war.score[f1.id], 0.25);
  assert.equal(ask(b, c, { t: 'kill', killer: { uid: 'a' }, victim: { uid: 'n' } }).warScore, false, 'no war, no score');
  assert.equal(ask(b, c, { t: 'kill', killer: { uid: 'a' }, victim: { faction: f1.id } }).warScore, false, 'friendly fire does not score');
  assert.equal(ask(b, c, { t: 'kill', killer: null, victim: 'oops' }).warScore, false);
  ask(b, c, { t: 'player_join', uid: 'king', name: 'Quarry' });
  const pf = w.factions.get(ask(b, c, { t: 'found_faction', uid: 'king', name: 'Hunted', ...at(b, w, w.sites.find((s) => s.owner == null)) }).player.faction.id);
  placeBounty(w, f1.id, pf.id, 150); const gold = f1.treasury;
  const k = ask(b, c, { t: 'kill', killer: { uid: 'a' }, victim: { uid: 'king' } });
  assert.equal(k.bounty, 150); assert.equal(f1.treasury, gold + 150); assert.equal(w.bounties.length, 0);
  assert.ok(w.events.some((e) => e.type === 'bounty_claimed' && /Quarry|Hunted/.test(e.text) || e.type === 'bounty_claimed'));
  assert.equal(ask(b, c, { t: 'kill', killer: { uid: 'a' }, victim: { uid: 'king' } }).bounty, null, 'a bounty pays out once');
});

test('presence: leaving or losing the connection puts a player ruler under protection; rejoining restores it', () => {
  const { b, w } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'k', name: 'K' });
  const f = w.factions.get(ask(b, c, { t: 'found_faction', uid: 'k', name: 'Sleepers', ...at(b, w, w.sites.find((s) => s.owner == null)) }).player.faction.id);
  assert.equal(f.online, true);
  ask(b, c, { t: 'player_leave', uid: 'k' }); assert.equal(f.online, false);
  ask(b, c, { t: 'player_join', uid: 'k', name: 'K' }); assert.equal(f.online, true);
  b.disconnect(c.s); assert.equal(f.online, false, 'a dropped game server means its players are offline');
  const c2 = open(b, 'r1', 'game1'); const back = ask(b, c2, { t: 'player_join', uid: 'k', name: 'K' });
  assert.equal(back.player.faction.id, f.id, 'the account remembers the faction'); assert.equal(f.online, true);
});

test('accounts survive a save, and after a restart everyone starts offline until their game server returns', () => {
  const { b, w } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'k', name: 'Kay' });
  const f = w.factions.get(ask(b, c, { t: 'found_faction', uid: 'k', name: 'Durable', ...at(b, w, w.sites.find((s) => s.owner == null)) }).player.faction.id);
  const text = serialize(w); assert.doesNotThrow(() => JSON.parse(text)); assert.ok(!/"session"/.test(text), 'no live connection is saved');
  const w2 = deserialize(text); markEveryoneOffline(w2);
  assert.ok(w2.accounts.get('k')); assert.equal(w2.accounts.get('k').online, false); assert.equal(w2.factions.get(f.id).online, false);
  const b2 = new Bridge({ getWorld: () => w2, key: KEY }); b2.tick(); const c2 = open(b2, 'r9', 'game1');
  const r = ask(b2, c2, { t: 'player_join', uid: 'k', name: 'Kay' });
  assert.equal(r.player.faction.id, f.id); assert.equal(r.player.member.rank, 'ruler'); assert.equal(w2.factions.get(f.id).online, true);
});

test('downlink: world events, relations, territory and armies are broadcast with rising sequence numbers', () => {
  const { b, w, f1, f2 } = setup(); const c = open(b, 'r1', 'game1'); c.sent.length = 0;
  declareWar(w, f1.id, f2.id); b.tick();
  const ev = types(c, 'world_event').at(-1); assert.equal(ev.type, 'war'); assert.equal(ev.category, 'war'); assert.ok(ev.text.includes(f1.name)); assert.equal(ev.a, f1.id);
  assert.deepEqual(types(c, 'relations').at(-1), { t: 'relations', a: f1.id, b: f2.id, status: 'war', seq: types(c, 'relations').at(-1).seq });
  makePeace(w, f1.id, f2.id); b.tick(); assert.equal(types(c, 'relations').at(-1).status, 'peace');
  w.alliances.add(key(f1.id, f2.id)); b.tick(); assert.equal(types(c, 'relations').at(-1).status, 'allied');
  w.alliances.delete(key(f1.id, f2.id)); b.tick(); assert.equal(types(c, 'relations').at(-1).status, 'neutral');
  w.vassals.set(f2.id, { lord: f1.id, since: 0, until: 99 }); b.tick(); assert.deepEqual([types(c, 'relations').at(-1).a, types(c, 'relations').at(-1).b, types(c, 'relations').at(-1).status], [f1.id, f2.id, 'vassal']);
  w.vassals.delete(f2.id); b.tick(); assert.equal(types(c, 'relations').at(-1).status, 'free');
  const site = w.sites.find((s) => s.owner === f1.id); site.owner = f2.id; b.tick();
  const t = types(c, 'territory').at(-1); assert.equal(t.site.id, site.id); assert.equal(t.owner.id, f2.id); assert.equal(typeof t.site.x, 'number');
  site.owner = null; b.tick(); assert.equal(types(c, 'territory').at(-1).owner, null);
  const own = w.sites.find((s) => s.owner === f1.id && s.id !== site.id); own.garrison = 200;
  const ar = raiseArmy(w, f1.id, { from: own.id, troops: 50 }); assert.ok(ar.ok); b.tick();
  const am = types(c, 'army').at(-1); assert.equal(am.op, 'raised'); assert.equal(am.faction, f1.id); assert.equal(am.troops, 50);
  disbandArmy(w, ar.army); b.tick(); assert.deepEqual(types(c, 'army').at(-1).op, 'gone');
  const seqs = c.sent.filter((m) => m.seq !== undefined).map((m) => m.seq); assert.ok(seqs.length > 8);
  assert.ok(seqs.every((s, i) => i === 0 || s === seqs[i - 1] + 1), 'sequence numbers rise by exactly one');
});

test('espionage never leaks across the bridge', () => {
  const { b, w, f1, f2 } = setup(); const c = open(b, 'r1', 'game1'); c.sent.length = 0;
  recruitSpy(w, f1, f2.id); assert.ok(w.events.some((e) => e.category === 'intrigue'), 'the spy event exists on the strategic side');
  b.tick(); assert.ok(!c.sent.some((m) => m.category === 'intrigue' || /agents/.test(m.text ?? '')));
});

test('a game server rebuilt only from the messages always matches the real world', () => {
  const w = createWorld({ seed: 5, bots: 6 }); const ref = { w };
  const b = new Bridge({ getWorld: () => ref.w, key: KEY }); b.tick(); const c = open(b, 'r1', 'game1');
  const snap = types(c, 'snapshot')[0];
  const owners = new Map(snap.sites.map((s) => [s.id, s.owner])), wars = new Set(snap.wars.map(([x, y]) => key(x, y))), allies = new Set(snap.alliances.map(([x, y]) => key(x, y))), vass = new Map(snap.vassals.map((v) => [v.vassal, v.lord]));
  let lastSeq = snap.seq, events = 0;
  for (let i = 0; i < 1200; i++) { step(w); b.tick(); }
  for (const m of c.sent) {
    if (m.seq !== undefined && !['ready', 'snapshot'].includes(m.t)) { assert.equal(m.seq, lastSeq + 1, 'broadcast messages arrive in order with no gaps'); lastSeq = m.seq; }
    if (m.t === 'territory') owners.set(m.site.id, m.owner ? m.owner.id : null);
    if (m.t === 'relations') { const k = key(m.a, m.b); if (m.status === 'war') wars.add(k); if (m.status === 'peace') wars.delete(k); if (m.status === 'allied') allies.add(k); if (m.status === 'neutral') allies.delete(k); if (m.status === 'vassal') vass.set(m.b, m.a); if (m.status === 'free') vass.delete(m.b); }
    if (m.t === 'world_event') { events++; assert.ok(!['intrigue', 'presence'].includes(m.category)); }
  }
  for (const s of w.sites) assert.equal(owners.get(s.id), s.owner, `site ${s.id} owner`);
  assert.deepEqual([...wars].sort(), [...w.wars.keys()].sort(), 'wars rebuilt from relations');
  assert.deepEqual([...allies].sort(), [...w.alliances].sort(), 'alliances rebuilt');
  assert.deepEqual([...vass.entries()].sort(), [...w.vassals.entries()].map(([k, v]) => [k, v.lord]).sort(), 'vassals rebuilt');
  assert.ok(events > 100, `a busy world produces plenty of events (${events})`);
});

test('after a dropped connection the game resumes exactly where it left off', () => {
  const w = createWorld({ seed: 6, bots: 5 }); const b = new Bridge({ getWorld: () => w, key: KEY }); b.tick();
  const steady = open(b, 'r1', 'steady'), flaky = open(b, 'r2', 'flaky');
  for (let i = 0; i < 300; i++) { step(w); b.tick(); }
  const stream = (c) => c.sent.filter((m) => m.seq !== undefined && !['ready', 'snapshot'].includes(m.t));
  const seen = stream(flaky).at(-1).seq; b.disconnect(flaky.s);
  for (let i = 0; i < 300; i++) { step(w); b.tick(); }
  const back = open(b, 'r2', 'flaky', { resume: seen, epoch: types(flaky, 'ready')[0].epoch });
  assert.equal(types(back, 'ready')[0].gap, false); assert.equal(types(back, 'snapshot').length, 0, 'no snapshot when nothing was lost');
  const replay = stream(back);
  const expect = stream(steady).filter((m) => m.seq > seen);
  assert.ok(replay.length > 20, `there were missed messages to replay (${replay.length})`);
  assert.deepEqual(replay, expect, 'the replay is exactly what was missed, in order, without duplicates');
});

test('if too much was missed the game gets a fresh snapshot instead of a partial replay', () => {
  const { b, w, f1 } = setup(); const site = w.sites.find((s) => s.owner === f1.id);
  for (let i = 0; i < 5200; i++) { site.owner = i % 2 ? f1.id : null; b.tick(); }
  assert.equal(b.buffer.length, 5000, 'the buffer is capped');
  const c = open(b, 'r1', 'late', { resume: 10, epoch: b.epoch });
  assert.equal(types(c, 'ready')[0].gap, true); assert.equal(types(c, 'snapshot').length, 1); assert.equal(c.sent.filter((m) => m.t === 'territory').length, 0);
});

test('when the world is replaced the game is told to start over', () => {
  const { b, ref } = setup(); const c = open(b, 'r1', 'game1'); c.sent.length = 0;
  ref.w = createWorld({ seed: 99, startFactions: 2, bots: 0 }); b.tick();
  const s = types(c, 'snapshot').at(-1); assert.ok(s && s.reset === true); assert.equal(s.sites.length, ref.w.sites.length); assert.equal(b.buffer.length, 0);
  const c2 = open(b, 'r2', 'game2', { resume: 5 }); assert.ok(types(c2, 'ready').length);
});

test('map coordinates convert both ways', () => {
  const { b, w } = setup();
  for (const s of w.sites) { const g = b.toGame(w, s); assert.equal(b.siteAt(w, g.x, g.z).id, s.id, `site ${s.id} round-trips`); }
  assert.equal(b.status().calibrated, false, 'the placeholder map is flagged as uncalibrated');
});

test('the shared key file is created private and reused; a damaged one is refused', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridgekey-')); const file = path.join(dir, 'sub', 'bridge.key');
  const k = loadOrCreateKey(file); assert.match(k, /^[0-9a-f]{64}$/); assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'readable by the owner only');
  assert.equal(loadOrCreateKey(file), k, 'the same key on the next start');
  fs.writeFileSync(file, 'not a key'); assert.throws(() => loadOrCreateKey(file), /64-character hex/);
  fs.rmSync(dir, { recursive: true });
});

// ───────────── Real sockets ─────────────
function tcpClient(port) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1'); sock.setEncoding('utf8'); const lines = []; let buf = ''; const waiters = []; let closed = false;
    const flush = () => { for (const w of [...waiters]) { const i = lines.findIndex(w.pred); if (i >= 0) { waiters.splice(waiters.indexOf(w), 1); w.res(lines[i]); } } };
    sock.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } flush(); });
    sock.on('close', () => { closed = true; for (const w of waiters) w.res(null); });
    sock.on('error', reject);
    sock.on('connect', () => resolve({
      sock, lines, send: (o) => sock.write(JSON.stringify(o) + '\n'), raw: (s) => sock.write(s),
      next: (pred = () => true, ms = 3000) => new Promise((res) => { const i = lines.findIndex(pred); if (i >= 0) return res(lines[i]); if (closed) return res(null); const w = { pred, res }; waiters.push(w); setTimeout(() => res(undefined), ms).unref(); }),
      closed: () => closed,
    }));
  });
}

test('over real TCP: handshake, requests, fragmented lines and server events', async () => {
  const { b, w, f1, f2 } = setup(); const srv = startBridgeServer(b, { host: '127.0.0.1', port: 0 }); await new Promise((r) => srv.once('listening', r));
  const port = srv.address().port; const c = await tcpClient(port);
  try {
    const hello = await c.next((m) => m.t === 'hello'); assert.ok(hello && hello.nonce);
    c.send({ t: 'auth', v: 1, id: 'tcp-game', proof: proofFor(KEY, hello.nonce, 'tcp-game') });
    assert.ok(await c.next((m) => m.t === 'ready')); assert.ok(await c.next((m) => m.t === 'snapshot'));
    const msg = JSON.stringify({ t: 'player_join', uid: 'p1', name: 'Zoë 名前', id: 77 }) + '\n'; // multi-byte characters, split across two writes
    c.raw(msg.slice(0, 25)); await new Promise((r) => setTimeout(r, 30)); c.raw(msg.slice(25));
    const res = await c.next((m) => m.id === 77); assert.equal(res.ok, true); assert.equal(res.player.name, 'Zoë 名前');
    declareWar(w, f1.id, f2.id); b.tick(); assert.ok(await c.next((m) => m.t === 'relations' && m.status === 'war'));
    c.send({ t: 'ping', time: 9, id: 5 }); assert.equal((await c.next((m) => m.id === 5)).time, 9);
  } finally { c.sock.destroy(); srv.close(); }
});

test('over real TCP: junk is survived briefly, then the connection is dropped; huge lines are refused', async () => {
  const { b } = setup(); const srv = startBridgeServer(b, { host: '127.0.0.1', port: 0 }); await new Promise((r) => srv.once('listening', r)); const port = srv.address().port;
  const c = await tcpClient(port);
  try {
    await c.next((m) => m.t === 'hello');
    for (let i = 0; i < 3; i++) c.raw('this is not json\n');
    assert.equal((await c.next((m) => m.code === 'bad_json'))?.code, 'bad_json'); assert.ok(!c.closed(), 'a few bad lines are tolerated');
    for (let i = 0; i < 6; i++) c.raw('{{{\n');
    await c.next((m) => m.code === 'bad_json' && c.lines.filter((x) => x.code === 'bad_json').length >= 6); await new Promise((r) => setTimeout(r, 200));
    assert.ok(c.closed(), 'too much junk ends the connection');
  } finally { c.sock.destroy(); }
  const big = await tcpClient(port);
  try { await big.next((m) => m.t === 'hello'); big.raw('x'.repeat(70 * 1024)); assert.equal((await big.next((m) => m.code === 'line_too_long'))?.code, 'line_too_long'); await new Promise((r) => setTimeout(r, 200)); assert.ok(big.closed()); }
  finally { big.sock.destroy(); srv.close(); }
});

test('over real TCP: a wrong proof is closed, and a full bridge says busy', async () => {
  const { b } = setup({ maxSessions: 1 }); const srv = startBridgeServer(b, { host: '127.0.0.1', port: 0 }); await new Promise((r) => srv.once('listening', r)); const port = srv.address().port;
  const a = await tcpClient(port), z = await tcpClient(port);
  try {
    assert.equal((await z.next((m) => m.t === 'error'))?.code, 'busy');
    await a.next((m) => m.t === 'hello'); a.send({ t: 'auth', v: 1, id: 'g', proof: '0'.repeat(64) });
    assert.equal((await a.next((m) => m.t === 'error'))?.code, 'auth_failed'); await new Promise((r) => setTimeout(r, 200)); assert.ok(a.closed());
  } finally { a.sock.destroy(); z.sock.destroy(); srv.close(); }
});

test('orders from the network are reduced to a small set of plain, bounded fields', () => {
  const o = cleanOrder(JSON.parse('{"type":"fire","member":7,"job":"' + 'j'.repeat(500) + '","amount":1e99,"days":"3","site":null,"evil":{"x":1},"__proto__":{"polluted":true},"constructor":"x","name":"' + 'n'.repeat(100) + '"}'));
  assert.deepEqual(Object.keys(o).sort(), ['job', 'member', 'name', 'type']);
  assert.equal(o.job.length, 40); assert.equal(o.name.length, 40); assert.equal(o.member, 7);
  assert.ok(!('amount' in o) && !('days' in o) && !('site' in o), 'huge, non-numeric and null numbers are dropped');
  assert.equal({}.polluted, undefined, 'the prototype was not touched'); assert.equal(Object.getPrototypeOf(o), Object.prototype);
  for (const bad of [null, undefined, 5, 'fire', [], { type: 5 }, {}]) assert.throws(() => cleanOrder(bad), (e) => e instanceof BridgeError && e.code === 'bad_order');
});

test('a founded faction is announced under the real player, even when their name has several words', () => {
  const { b, w } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'mas', name: 'Mary Ann Smith' });
  const r = ask(b, c, { t: 'found_faction', uid: 'mas', name: 'Smith & Daughters', ...at(b, w, w.sites.find((s) => s.owner == null)) });
  const f = w.factions.get(r.player.faction.id);
  assert.equal(rulerOf(f).name, 'Mary Ann Smith', 'the whole name is kept, not just the last two words'); assert.ok(f.leader.endsWith('Mary Ann Smith'));
  const ev = w.events.filter((e) => e.type === 'player_faction').at(-1);
  assert.ok(ev.text.includes('Mary Ann Smith'), `the founding is announced under the player (${ev.text})`);
  assert.equal(w.chronicle.get(f.id).leader, f.leader, 'the chronicle agrees');
});

test('map calibration is parsed strictly, and a calibrated map changes the conversion', () => {
  assert.deepEqual(parseMap('-60000, 60000,-45000,45000'), { minX: -60000, maxX: 60000, minZ: -45000, maxZ: 45000, calibrated: true });
  for (const bad of ['', '1,2,3', '1,2,3,4,5', 'a,b,c,d', '5,1,0,9', '0,9,5,5', '0,1e9,0,1', 'NaN,1,0,1']) assert.throws(() => parseMap(bad), /BRIDGE_MAP/, bad);
  const { w } = setup(); const small = new Bridge({ getWorld: () => w, key: KEY, map: parseMap('0,1000,0,1000') }); const site = w.sites[5];
  assert.deepEqual(small.toGame(w, site), { x: Math.round(site.x), z: Math.round(site.y) }, 'with bounds equal to the strategic map the conversion is the identity');
  assert.equal(small.status().calibrated, true); assert.equal(small.siteAt(w, site.x, site.y).id, site.id);
  const c = open(small, 'r1', 'g'); assert.equal(types(c, 'ready')[0].map.calibrated, true);
});

test('resume numbers from a previous server run or world are void: the game gets a snapshot, never a silent stale state', () => {
  const w = createWorld({ seed: 8, bots: 4 }); const b1 = new Bridge({ getWorld: () => w, key: KEY }); b1.tick();
  const c1 = open(b1, 'r1', 'game1'); for (let i = 0; i < 120; i++) { step(w); b1.tick(); }
  const epoch = types(c1, 'ready')[0].epoch, seen = c1.sent.filter((m) => m.seq !== undefined && !['ready', 'snapshot'].includes(m.t)).at(-1).seq; assert.ok(seen > 5);
  // The strategic server restarts: a new bridge starts numbering from 1 again.
  const b2 = new Bridge({ getWorld: () => w, key: KEY }); b2.tick(); assert.notEqual(b2.epoch, epoch);
  for (let i = 0; i < 40; i++) { step(w); b2.tick(); }
  const afterRestart = open(b2, 'r1', 'game1', { resume: seen, epoch });
  assert.equal(types(afterRestart, 'ready')[0].gap, true, 'the old numbering means nothing to the new run'); assert.equal(types(afterRestart, 'snapshot').length, 1);
  assert.equal(afterRestart.sent.filter((m) => m.t === 'world_event' || m.t === 'territory').length, 0, 'and nothing is replayed from the wrong numbering');
  // The world is replaced while the game server is away, with no new messages yet.
  const ref = { w }; const b3 = new Bridge({ getWorld: () => ref.w, key: KEY }); b3.tick();
  const c3 = open(b3, 'r2', 'game2'); for (let i = 0; i < 80; i++) { step(w); b3.tick(); } // it is genuinely mid-stream, with history behind it
  const e3 = types(c3, 'ready')[0].epoch, s3 = b3.seq; assert.ok(s3 > 5, 'the game server has seen messages'); b3.disconnect(c3.s);
  ref.w = createWorld({ seed: 77, startFactions: 2, bots: 0 }); b3.tick();
  const back = open(b3, 'r2', 'game2', { resume: s3, epoch: e3 });
  assert.notEqual(b3.epoch, e3); assert.equal(types(back, 'ready')[0].gap, true); assert.equal(types(back, 'snapshot')[0].sites.length, ref.w.sites.length);
  // Resuming with the right epoch and an up-to-date number needs no snapshot at all.
  const again = open(b3, 'r3', 'game3', { resume: b3.seq, epoch: b3.epoch }); assert.equal(types(again, 'ready')[0].gap, false); assert.equal(types(again, 'snapshot').length, 0);
});

test('players can ask where they stand', () => {
  const { b, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Asker' });
  assert.equal(ask(b, c, { t: 'player_state', uid: 'p1' }).player.faction, null);
  ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  const s = ask(b, c, { t: 'player_state', uid: 'p1' }).player; assert.equal(s.faction.id, f1.id); assert.equal(s.member.rank, 'member'); assert.ok(s.faction.laws.theft);
  assert.equal(ask(b, c, { t: 'player_state', uid: 'stranger' }).code, 'unknown_player');
});

test('calibration: bounds are suggested from observed positions, ignoring outliers, and refuse to guess from too little', () => {
  const rnd = (n) => { let a = 12345; return () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * n; };
  const r = rnd(1); const pts = Array.from({ length: 2000 }, () => ({ x: -60000 + r() * 120000, z: -45000 + r() * 90000 }));
  pts.push({ x: 9e6, z: -9e6 }, { x: 1e5, z: 1e5 }, { x: NaN, z: 0 }, null); // a glitchy teleport and junk
  const s = suggestMap(pts, { margin: 0.02 });
  assert.equal(s.ok, true); assert.equal(s.samples, 2002, 'junk is dropped but the one far-but-finite teleport stays in the sample');
  assert.ok(Math.abs(s.map.minX + 61200) < 1500 && Math.abs(s.map.maxX - 61200) < 2500, `x bounds near ±61200, got ${s.map.minX}..${s.map.maxX}`);
  assert.ok(Math.abs(s.map.minZ + 45900) < 1500 && Math.abs(s.map.maxZ - 45900) < 2500, `z bounds near ±45900, got ${s.map.minZ}..${s.map.maxZ}`);
  assert.match(s.env, /^BRIDGE_MAP=-?\d+,-?\d+,-?\d+,-?\d+$/); assert.deepEqual(parseMap(s.env.split('=')[1]).minX, s.map.minX, 'the suggestion is a valid BRIDGE_MAP');
  assert.equal(suggestMap(pts.slice(0, 50)).ok, false); assert.match(suggestMap([]).reason, /need at least/);
  const tiny = suggestMap(Array.from({ length: 300 }, () => ({ x: r() * 100, z: r() * 100 }))); assert.ok(tiny.warnings.some((x) => /tiny/.test(x)));
  const strip = suggestMap(Array.from({ length: 300 }, () => ({ x: r() * 90000, z: r() * 300 }))); assert.ok(strip.warnings.some((x) => /lopsided/.test(x)));
});

test('the bridge remembers where players have been, so the map can be calibrated from real play', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1'); ask(b, c, { t: 'player_join', uid: 'p1', name: 'Walker' }); ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  for (let batch = 0; batch < 3; batch++) b.receive(c.s, { t: 'positions', list: Array.from({ length: 100 }, (_, k) => { const i = batch * 100 + k; return { uid: 'p1', x: -50000 + i * 300, z: 20000 - i * 100 }; }) }); // batched, as a real plugin would send them
  assert.equal(b.status().samples >= 300, true);
  const e = b.extent(); assert.equal(e.ok, true); assert.ok(e.map.minX <= -49000 && e.map.maxX >= 39000);
});

test('new map bounds can be applied to a running bridge: game servers get the map and a fresh snapshot, and notices fire again', () => {
  const { b, w, f1 } = setup(); const c = open(b, 'r1', 'game1');
  ask(b, c, { t: 'player_join', uid: 'p1', name: 'Tester' }); ask(b, c, { t: 'join_faction', uid: 'p1', faction: f1.id });
  const site = w.sites[3]; const here = b.toGame(w, site);
  b.receive(c.s, { t: 'positions', list: [{ uid: 'p1', ...here }] }); const before = types(c, 'territory_enter').length; assert.ok(before >= 1);
  b.receive(c.s, { t: 'positions', list: [{ uid: 'p1', ...here }] }); assert.equal(types(c, 'territory_enter').length, before, 'standing still sends nothing');
  c.sent.length = 0; const m = b.setMap({ minX: 0, maxX: 2000, minZ: 0, maxZ: 2000 });
  assert.equal(m.calibrated, true); assert.equal(b.status().calibrated, true);
  assert.deepEqual(types(c, 'map').at(-1).map, m); assert.equal(types(c, 'snapshot').length, 1);
  assert.deepEqual(types(c, 'snapshot')[0].sites[3], { id: 3, name: site.name, owner: site.owner, tier: site.tier, x: Math.round(site.x * 2), z: Math.round(site.y * 2) }, 'places are re-expressed in the new coordinates');
  b.receive(c.s, { t: 'positions', list: [{ uid: 'p1', x: Math.round(site.x * 2), z: Math.round(site.y * 2) }] }); assert.equal(types(c, 'territory_enter').length, 1, 'territory notices fire again under the new map');
  assert.throws(() => b.setMap({ minX: 5, maxX: 1, minZ: 0, maxZ: 1 }), /minX < maxX/); assert.throws(() => b.setMap({ minX: 'a', maxX: 1, minZ: 0, maxZ: 1 }), /finite/); assert.throws(() => normalizeMap({ minX: 0, maxX: 1e9, minZ: 0, maxZ: 1 }), /finite/);
  assert.equal(b.map, m, 'a rejected map leaves the current one in place');
});

test('the candidate default map is flagged uncalibrated, and the coverage figure warns about a few-spots calibration', () => {
  const { b } = setup(); assert.equal(b.map.calibrated, false); assert.equal(b.map.maxX, 147456);
  const few = suggestMap([...Array.from({ length: 150 }, () => ({ x: -90000, z: -90000 })), ...Array.from({ length: 150 }, () => ({ x: 90000, z: 90000 }))]);
  assert.equal(few.ok, true); assert.ok(few.coverage < 0.05, `two clusters cover almost none of the box (${few.coverage})`); assert.ok(few.warnings.some((x) => /visited/.test(x)));
  let a = 7; const r = () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const wide = suggestMap(Array.from({ length: 4000 }, () => ({ x: -100000 + r() * 200000, z: -100000 + r() * 200000 }))); assert.ok(wide.coverage > 0.9, `widespread play covers the box (${wide.coverage})`); assert.ok(!wide.warnings.some((x) => /visited/.test(x)));
});

test('a nation founded from the game cannot be attacked at first, until the time runs out or it attacks someone', () => {
  const { b, w, f1, f2 } = setup(); const c = open(b, 'r1', 'game1'); join(b, c, 'p1', 'Cao Cao');
  const free = w.sites.find((s) => s.owner == null && s.neighbors.some((n) => w.sites[n].owner === f1.id));
  const st = ask(b, c, { t: 'found_faction', uid: 'p1', name: 'Newborn', ...at(b, w, free) }).player.faction;
  assert.equal(st.protectedDays, NEWCOMER_DAYS);
  const p = w.factions.get(st.id);
  assert.equal(declareWar(w, f1.id, p.id), false); assert.equal(w.wars.size, 0);
  const back = deserialize(serialize(w)); assert.equal(declareWar(back, f1.id, p.id), false, 'protection survives a save');
  assert.equal(declareWar(w, p.id, f2.id), true, 'it may attack');
  assert.equal(declareWar(w, f1.id, p.id), true, 'and then it can be attacked');
  back.tick = p.born + NEWCOMER_DAYS; assert.equal(declareWar(back, f1.id, p.id), true, 'protection runs out');
});

test('a newly founded nation is still standing after its protected days, surrounded by strong neighbours', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { b, w } = setup({ seed, bots: 6 }); run(w, 60); const c = open(b, 'r1', 'game1'); join(b, c, 'p1', 'Cao Cao');
    const free = w.sites.find((s) => s.owner == null && s.neighbors.some((n) => w.sites[n].owner != null));
    const id = ask(b, c, { t: 'found_faction', uid: 'p1', name: 'Newborn', ...at(b, w, free) }).player.faction.id;
    run(w, NEWCOMER_DAYS - 1);
    assert.ok(w.factions.has(id), `seed ${seed}`); assert.ok(![...w.wars.values()].some((x) => x.a === id || x.b === id), `seed ${seed}: at war`);
  }
});
