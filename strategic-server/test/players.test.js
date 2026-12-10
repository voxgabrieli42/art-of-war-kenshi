import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWorld, run, reindex, rulerOf, issueOrder } from '../src/sim.js';
import { serialize, deserialize } from '../src/persist.js';
import { Bridge, PROTOCOL, proofFor } from '../src/bridge.js';
import { startMapServer, mapDocument } from '../src/mapapi.js';
import { raiseArmy, armiesOf } from '../src/armies.js';
import { proclaim } from '../src/empire.js';
import { postOf } from '../src/units.js';
import { Players, discordFrom, ensureSeason, carryPlayers, announceEnd, SEASON_DAYS, MAX_CHARACTERS, START } from '../src/players.js';
import { BANNERS, cleanBanner } from '../src/banners.js';
import { reportStock } from '../src/trade.js';

const KEY = 'ab'.repeat(32), T1 = '1'.repeat(64), T2 = '2'.repeat(64), DAY = 86400000;

function setup() {
  const ref = { w: createWorld({ seed: 3, startFactions: 3, bots: 0 }) }, clock = { t: 1_700_000_000_000 }, now = () => clock.t;
  ensureSeason(ref.w, { now: now() });
  const bridge = new Bridge({ getWorld: () => ref.w, key: KEY, now }), sent = [];
  const s = bridge.connect({ send: (m) => sent.push(m), close: () => {} });
  bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(KEY, sent[0].nonce, 'g') });
  const say = (m) => { bridge.receive(s, { ...m, id: 1 }); return sent[sent.length - 1]; };
  const join = (name) => say({ t: 'player_join', uid: `kmp:${name}`, name, x: 0, z: 0 });
  return { ref, clock, bridge, say, join, sent, players: new Players({ getWorld: () => ref.w, bridge, now, founding: null }) };
}
const code = (c) => (e) => e.code === c;

test('a player makes a character without a nation, and sees it later', () => {
  const { players, join } = setup();
  assert.deepEqual(players.me('Cao', T1).characters, []); assert.equal(players.me('Cao', T1).player.online, false);
  assert.throws(() => players.play(T1, { name: 'Cao', newName: 'Zhao Yun' }), code('offline'));
  join('Cao');
  const r = players.play(T1, { name: 'Cao', newName: 'José Ñandú', faction: { choice: 'none' } });
  assert.equal(r.created, true); assert.equal(r.character.faction, null);
  assert.match(r.character.save, /^AoW-[0-9a-f]{6}-1-Jose-Nandu$/);
  const me = players.me('Cao', T1); assert.equal(me.character, r.character.id); assert.equal(me.characters[0].name, 'José Ñandú');
});

test('founding and joining a nation use the character name', () => {
  const { players, join, ref } = setup(); join('Cao');
  const a = players.play(T1, { name: 'Cao', newName: 'Liu Bei', faction: { choice: 'found', name: 'Shu' } });
  const f = ref.w.factions.get(a.character.faction.id);
  assert.equal(f.name, 'Shu'); assert.equal(rulerOf(f).name, 'Liu Bei'); assert.equal(a.character.rank, 'ruler'); assert.ok(a.character.title); assert.ok(f.online && f.protectedUntil > ref.w.tick);
  const open = mapDocument(ref.w).factions.find((x) => x.open); assert.notEqual(open.id, f.id, 'a nation ruled by a player is not open');
  ref.w.factions.get(open.id).members.length = 1;
  const b = players.play(T1, { name: 'Cao', newName: 'Lu Bu', faction: { choice: 'join', id: open.id } });
  assert.equal(b.character.faction.id, open.id); assert.ok(ref.w.factions.get(open.id).members.some((m) => m.name === 'Lu Bu' && m.kind === 'player'));
  assert.equal(f.online, false, 'the nation of the character left behind is protected');
  players.play(T1, { name: 'Cao', character: a.character.id });
  assert.equal(f.online, true); assert.equal(ref.w.accounts.get('kmp:Cao').faction, f.id);
  assert.throws(() => players.play(T1, { name: 'Cao', character: a.character.id, faction: { choice: 'join', id: open.id } }), code('already_member'));
});

test('with no free land left, a border place of a big nation follows the player; never a capital, a town, a busy place or a player\'s', () => {
  const { players, join, ref } = setup(), w = ref.w; join('Cao'); const [a, b, c] = [...w.factions.values()];
  for (const s of w.sites) if (s.owner == null) s.owner = a.id; for (const f of [b, c]) { f.ai = false; f.kind = 'player'; } reindex(w);
  const small = w.sites.filter((s) => s.owner === a.id && s.id !== a.capital); small.forEach((s, i) => { s.tier = i < 3 ? 1 : 3; });
  w.armies.set(1, { id: 1, faction: c.id, site: small[0].id, target: small[1].id, path: [], troops: 5 });
  const r = players.play(T1, { name: 'Cao', newName: 'Liu Bei', faction: { choice: 'found', name: 'Shu' } });
  assert.equal(small[2].owner, r.character.faction.id, 'the only place allowed'); assert.equal(w.factions.get(r.character.faction.id).capital, small[2].id);
  assert.throws(() => players.play(T1, { name: 'Cao', newName: 'Late', faction: { choice: 'found', name: 'Late' } }), code('no_land'));
  w.armies.clear(); run(w, 200);
});

test('a refused nation leaves everything as it was', () => {
  const { players, join, ref } = setup(); join('Cao');
  players.play(T1, { name: 'Cao', newName: 'One', faction: { choice: 'found', name: 'Wei' } });
  const before = JSON.stringify([...ref.w.accounts.values()].map(({ session, ...a }) => a)), nations = ref.w.factions.size;
  for (const [faction, c] of [[{ choice: 'found', name: 'Wei' }, 'name_taken'], [{ choice: 'join', id: 9999 }, 'no_such_faction'], [{ choice: 'steal' }, 'bad_choice']]) assert.throws(() => players.play(T1, { name: 'Cao', newName: 'Two', faction }), code(c));
  assert.equal(JSON.stringify([...ref.w.accounts.values()].map(({ session, ...a }) => a)), before); assert.equal(ref.w.factions.size, nations);
});

test('names: too short, taken by anybody, and a limit per player', () => {
  const { players, join } = setup(); join('Cao'); join('Sun');
  players.play(T1, { name: 'Cao', newName: 'Guan Yu' });
  assert.throws(() => players.play(T2, { name: 'Sun', newName: 'guan yu' }), code('name_taken'));
  for (const bad of ['', 'x', '<>', null, 5, {}]) assert.throws(() => players.play(T2, { name: 'Sun', newName: bad }), code('bad_name'));
  for (let i = 1; i < MAX_CHARACTERS; i++) players.play(T1, { name: 'Cao', newName: `Extra ${i}` });
  assert.throws(() => players.play(T1, { name: 'Cao', newName: 'One more' }), code('too_many'));
});

test('a player name belongs to the first key that plays with it, until the admin forgets it', () => {
  const { players, join } = setup(); join('Cao');
  players.play(T1, { name: 'Cao', newName: 'Mine' });
  assert.throws(() => players.me('Cao', T2), code('name_owned')); assert.throws(() => players.play(T2, { name: 'Cao', newName: 'Thief' }), code('name_owned'));
  for (const bad of [undefined, '', 'zz', T1.toUpperCase().replace(/1/g, 'G')]) assert.throws(() => players.me('Cao', bad), code('bad_key'));
  assert.ok(players.forget('kmp:Cao')); assert.equal(players.forget('kmp:Nobody'), false);
  assert.equal(players.play(T2, { name: 'Cao', character: 1 }).character.name, 'Mine');
});

test('an account from before characters becomes one character, and chat commands keep working', () => {
  const { players, join, say, ref } = setup(); join('Cao');
  say({ t: 'found_faction', uid: 'kmp:Cao', name: 'Old Banner', x: 0, z: 0 });
  const me = players.me('Cao', T1); assert.equal(me.characters.length, 1); assert.equal(me.characters[0].name, 'Cao'); assert.equal(me.characters[0].faction.name, 'Old Banner');
  const b = players.play(T1, { name: 'Cao', newName: 'Fresh' }); assert.equal(b.character.faction, null);
  say({ t: 'found_faction', uid: 'kmp:Cao', name: 'New Banner', x: 0, z: 0 }); // now with the second character
  assert.deepEqual(players.me('Cao', T1).characters.map((c) => c.faction.name), ['Old Banner', 'New Banner']);
  assert.equal(rulerOf([...ref.w.factions.values()].find((f) => f.name === 'New Banner')).name, 'Fresh');
});

test('a nation that falls frees its character', () => {
  const { players, join, ref } = setup(); join('Cao');
  const id = players.play(T1, { name: 'Cao', newName: 'Dong Zhuo', faction: { choice: 'found', name: 'Doomed' } }).character.faction.id;
  ref.w.factions.delete(id); assert.equal(players.me('Cao', T1).characters[0].faction, null); assert.equal(ref.w.accounts.get('kmp:Cao').faction, null);
});

test('characters, keys and the season survive saving and loading', () => {
  const { players, join, ref, bridge } = setup(); join('Cao');
  const made = players.play(T1, { name: 'Cao', newName: 'Kept', faction: { choice: 'found', name: 'Kept Realm' } }), season = players.season();
  run(ref.w, 30); ref.w = deserialize(serialize(ref.w));
  const again = new Players({ getWorld: () => ref.w, bridge, now: () => 1_700_000_000_000, founding: null });
  assert.deepEqual(again.season(), season); assert.equal(again.me('Cao', T1).characters[0].save, made.character.save); assert.throws(() => again.me('Cao', T2), code('name_owned'));
});

test('seasons: nine weeks, an old world gets its first one, notices come once, and the next season starts clean', () => {
  const { players, join, ref, clock } = setup(); join('Cao'); assert.equal(SEASON_DAYS, 63);
  const old = ref.w, made = players.play(T1, { name: 'Cao', newName: 'Past', faction: { choice: 'found', name: 'Past Realm' } });
  assert.equal(players.season().secondsLeft, 63 * 86400); assert.equal(announceEnd(old, clock.t), null);
  clock.t += 62.5 * DAY; assert.match(announceEnd(old, clock.t).text, /24 hours/); assert.equal(announceEnd(old, clock.t), null);
  clock.t += 0.5 * DAY - 60000; assert.match(announceEnd(old, clock.t).text, /10 minutes/); assert.equal(announceEnd(old, clock.t), null);
  ref.w = carryPlayers(old, createWorld({ seed: 4, startFactions: 3, bots: 0 }), { now: clock.t });
  const s = players.season(); assert.equal(s.n, 2); assert.notEqual(s.id, old.era.id); assert.equal(s.secondsLeft, 63 * 86400);
  assert.deepEqual(players.me('Cao', T1).characters, []); assert.equal(players.me('Cao', T1).player.online, true); assert.throws(() => players.me('Cao', T2), code('name_owned'), 'the name is still theirs');
  const next = players.play(T1, { name: 'Cao', newName: 'Past', faction: { choice: 'none' } }); assert.notEqual(next.character.save, made.character.save, 'a save of the old season is never reused');
  const w = {}; ensureSeason(w, { now: 5 }); assert.equal(w.era.end, 5 + 63 * DAY); ensureSeason(w, { now: 9 }); assert.equal(w.era.start, 5); ensureSeason(w, { now: 9, days: 1 }); assert.equal(w.era.end, 5 + DAY);
});

test('over HTTP: the key goes in a header, errors have codes, and nothing else can be changed', async () => {
  const { players, join, ref } = setup(); join('Cao');
  const server = startMapServer({ getWorld: () => ref.w, players, port: 0 }); await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`, auth = { authorization: `Bearer ${T1}` };
  const post = (body, headers = auth, p = '/v1/play') => fetch(url + p, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    assert.equal((await fetch(`${url}/v1/me?name=Cao`)).status, 401);
    assert.equal((await (await fetch(`${url}/v1/season`)).json()).n, 1);
    const tag = (await fetch(`${url}/v1/map`)).headers.get('etag');
    const r = await post({ name: 'Cao', newName: 'Web', faction: { choice: 'found', name: 'Web Realm' } }); assert.equal(r.status, 200);
    const map = await fetch(`${url}/v1/map`, { headers: { 'if-none-match': tag } }); assert.equal(map.status, 200); const text = await map.text(); assert.ok(text.includes('Web Realm')); assert.ok(!text.includes(T1) && !/"key"/.test(text));
    const me = await (await fetch(`${url}/v1/me?name=Cao`, { headers: auth })).json(); assert.equal(me.characters.length, 1); assert.ok(!JSON.stringify(me).includes('"key"'));
    for (const [body, status, headers, p] of [['{', 400], ['[]', 400], ['null', 400], ['x'.repeat(9000), 400], [{ name: 'Cao', character: 77 }, 404], [{ name: 'Cao', newName: 'Web' }, 409], [{ name: 'Cao', newName: 'Z2' }, 403, { authorization: `Bearer ${T2}` }], [{ name: 'Cao' }, 401, {}], [{}, 405, auth, '/v1/me'], [{}, 405, auth, '/v1/map']]) assert.equal((await post(body, headers ?? auth, p)).status, status, JSON.stringify(body).slice(0, 60));
  } finally { server.close(); server.closeAllConnections?.(); }
});

test('the running server ends a season: archives the world, starts the next, and can exit for a full restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aow-season-')), main = new URL('../src/server.js', import.meta.url).pathname, base = 42000 + (process.pid % 2000);
  const start = (extra) => spawn(process.execPath, [main], { env: { ...process.env, DATA_DIR: dir, PORT: base, BRIDGE_PORT: base + 2500, MAP_PORT: base + 5000, SPEED: '5', ...extra }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    const p = start({ SEASON_DAYS: String(2 / 86400), WIPE_EXIT: '1' }); const [status] = await once(p, 'exit'); assert.equal(status, 75);
    const saved = deserialize(fs.readFileSync(path.join(dir, 'world.json'), 'utf8')); assert.equal(saved.era.n, 2);
    const [file] = fs.readdirSync(path.join(dir, 'archive')); assert.match(file, /^season-1-[0-9a-f]{6}\.json$/); assert.equal(deserialize(fs.readFileSync(path.join(dir, 'archive', file), 'utf8')).era.n, 1);
    const q = start({}); let out = ''; q.stdout.on('data', (d) => { out += d; }); for (let i = 0; i < 100 && !out.includes('season 2'); i++) await new Promise((r) => setTimeout(r, 50));
    assert.match(out, /season 2 ends/); q.kill('SIGTERM'); await once(q, 'exit');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a player sees the government of their nation and commands it over HTTP, with their own key and only while they play', async () => {
  const { players, join, ref } = setup(); join('Cao'); const w = ref.w, r = players.play(T1, { name: 'Cao', newName: 'Liu Bei', faction: { choice: 'found', name: 'Shu' } }), f = w.factions.get(r.character.faction.id);
  const server = startMapServer({ getWorld: () => w, players, port: 0 }); await once(server, 'listening'); const base = `http://127.0.0.1:${server.address().port}`, key = (t) => ({ authorization: `Bearer ${t}` });
  const order = async (o, t = T1, name = 'Cao') => { const x = await fetch(`${base}/v1/order`, { method: 'POST', headers: key(t), body: JSON.stringify({ name, order: o }) }); return { status: x.status, ...(await x.json()) }; };
  const realm = async (t = T1, name = 'Cao') => { const x = await fetch(`${base}/v1/realm?name=${name}`, { headers: key(t) }); return { status: x.status, ...(await x.json()) }; };
  try {
    const a = await realm(); assert.equal(a.status, 200); assert.equal(a.you.name, 'Liu Bei'); assert.equal(a.nation.name, 'Shu'); assert.equal(a.empire, null); assert.ok(!a.you.may.includes('proclaim_empire'));
    assert.equal((await realm(T2)).status, 403); assert.equal((await realm('x')).status, 401); assert.equal((await realm(T1, 'Nobody')).status, 409);
    assert.match((await order({ type: 'proclaim_empire' })).order.reason, /at least 4/);
    let n = 0; for (const s of w.sites) if (s.owner == null && n < 4) { s.owner = f.id; s.garrison = 20; n++; } reindex(w); assert.ok((await realm()).you.may.includes('proclaim_empire'));
    assert.equal((await order({ type: 'proclaim_empire' }, T2)).status, 403); assert.equal((await order({ type: 'proclaim_empire', actor: 1 })).order.ok, true);
    const b = await realm(); assert.equal(b.empire.dynasty, 'Bei'); assert.equal(b.you.style, 'Emperor'); assert.equal(b.empire.offices.length, 11);
    assert.equal((await order({ type: 'issue_edict', edict: 'proclamation', text: 'Peace <b>to all</b>\u0007' })).order.ok, true); assert.equal(f.empire.edicts[0].text, 'Peace bto all/b', 'no markup reaches other players');
    w.sites[f.capital].garrison = 60; f.treasury = 1000; const up = await order({ type: 'raise_army', from: f.capital, amount: 40, general: b.you.member, on: true }); assert.equal(up.order.ok, true, up.order.reason);
    const army = (await realm()).armies[0]; assert.equal(army.type, 'battalion'); assert.equal(army.yours, true); assert.equal(army.units.reduce((x, u) => x + u.troops, 0), army.troops); assert.equal(army.general.title, 'Emperor');
    assert.equal((await order({ type: 'unit_order', army: army.id, unit: army.units[0].id, order: 'flank' })).order.ok, true); assert.equal((await realm()).armies[0].units[0].order, 'flank');
    assert.equal((await order(null)).status, 409); assert.equal(mapDocument(w).assets.find((x) => x.kind === 'army').unit, 'battalion');
    w.accounts.get('kmp:Cao').online = false; assert.equal((await order({ type: 'delegate', on: false })).status, 409, 'nobody commands a sleeping nation');
  } finally { server.close(); }
});

test('a player sees who and where they are; of others, only players of the same nation', () => {
  const { players, join, say, ref } = setup(), w = ref.w; join('Cao'); join('Liu'); join('Sun');
  assert.equal(players.me('Cao', T1).you, null, 'nobody owns the name yet');
  const a = players.play(T1, { name: 'Cao', newName: 'Cao Cao', faction: { choice: 'found', name: 'Wei' } }), f = w.factions.get(a.character.faction.id);
  players.play(T2, { name: 'Sun', newName: 'Sun Quan', faction: { choice: 'none' } });
  let you = players.me('Cao', T1).you; assert.equal(you.place, null, 'in the main menu the game says 0, 0'); assert.equal(you.faction.name, 'Wei'); assert.equal(you.role, a.character.title); assert.equal(you.noble, null); assert.equal(you.post, null);
  const home = w.sites[f.capital], at = players.bridge.toGame(w, home), move = (name, p) => say({ t: 'positions', list: [{ uid: `kmp:${name}`, x: p.x, z: p.z }] }); move('Cao', at); move('Sun', at); move('Liu', at);
  you = players.me('Cao', T1).you; assert.equal(you.place.name, home.name); assert.equal(you.place.relation, 'own'); assert.ok(Math.abs(you.place.x - home.x) < 1 && Math.abs(you.place.y - home.y) < 1); assert.deepEqual(you.friends, []);
  const m = { ...rulerOf(f), id: 9001, name: 'Xiahou Dun', rank: 'member', kind: 'player', jail: null }; f.members.push(m); const liu = w.accounts.get('kmp:Liu'); liu.faction = f.id; liu.member = m.id;
  assert.deepEqual(players.me('Cao', T1).you.friends.map((x) => [x.name, x.role]), [['Liu', 'member']]);
  assert.deepEqual(players.me('Sun', T2).you.friends, []); assert.ok(!JSON.stringify(mapDocument(w).players).includes('"x"'), 'the public map never says where players are');
  assert.throws(() => players.me('Cao', T2), code('name_owned')); say({ t: 'player_leave', uid: 'kmp:Cao' }); assert.equal(players.me('Cao', T1).you, null);
});

test('birth and work are told apart: an emperor, a chancellor who is also a duke', () => {
  const { players, join, ref } = setup(), w = ref.w; join('Cao'); const r = players.play(T1, { name: 'Cao', newName: 'Cao Cao', faction: { choice: 'found', name: 'Wei' } }), f = w.factions.get(r.character.faction.id);
  for (const s of w.sites.filter((x) => x.owner == null).slice(0, 8)) s.owner = f.id; reindex(w); proclaim(w, f);
  let you = players.me('Cao', T1).you; assert.equal(you.role, 'Emperor'); assert.equal(you.noble, 'Emperor'); assert.equal(you.house, f.empire.dynasty);
  const place = w.sites.find((s) => s.owner === f.id && s.id !== f.capital), m = { ...rulerOf(f), id: 9001, name: 'Xun Yu', rank: 'officer', office: 'chancellor', house: undefined, fief: place.id }; f.members.push(m); Object.assign(w.accounts.get('kmp:Cao').characters[0], { member: m.id }); w.accounts.get('kmp:Cao').member = m.id;
  you = players.me('Cao', T1).you; assert.equal(you.role, 'Counsellor-in-chief'); assert.equal(you.noble, `Duke of ${place.name}`); assert.equal(you.house, null);
});

test('a soldier joins a unit and stays with it when units split, join and march off', () => {
  const { players, join, ref } = setup(), w = ref.w; join('Cao'); const r = players.play(T1, { name: 'Cao', newName: 'Cao Cao', faction: { choice: 'found', name: 'Wei' } }), f = w.factions.get(r.character.faction.id), boss = rulerOf(f);
  const man = (id, name) => { const m = { ...boss, id, name, rank: 'member', house: undefined, office: undefined, jail: null }; f.members.push(m); return m; }, g = man(9001, 'Xiahou Dun'), m = man(9002, 'Dian Wei'), n = man(9003, 'Xu Chu'); g.rank = 'officer';
  f.treasury = 5000; w.sites[f.capital].garrison = 200; const up = raiseArmy(w, f.id, { from: f.capital, troops: 120, general: g.id }); assert.ok(up.ok, up.reason); const a = armiesOf(w, f.id)[0];
  const o = (x, who) => issueOrder(w, f.id, { army: a.id, ...x, actor: who.id }); assert.equal(postOf(w, f, g).as, 'general');
  let s = o({ type: 'serve_unit' }, m); assert.ok(s.ok, s.reason); assert.equal(postOf(w, f, m).as, 'soldier'); assert.equal(postOf(w, f, m).unit, s.unit); // of their own accord
  assert.ok(!o({ type: 'serve_unit', member: n.id }, m).ok, 'a soldier does not place others'); assert.ok(!o({ type: 'serve_unit' }, boss).ok); assert.ok(!o({ type: 'serve_unit' }, g).ok, 'the general already leads');
  const other = a.units.find((u) => u.id !== s.unit); assert.ok(o({ type: 'serve_unit', member: m.id, unit: other.id }, g).ok); assert.equal(postOf(w, f, m).unit, other.id); assert.equal(a.units.filter((u) => u.men?.includes(m.id)).length, 1);
  assert.ok(o({ type: 'merge_units', unit: s.unit, with: other.id }, g).ok); assert.equal(postOf(w, f, m).unit, s.unit);
  const d = o({ type: 'detach_unit', unit: s.unit }, g); assert.ok(d.ok, d.reason); assert.equal(postOf(w, f, m).army, d.army);
  assert.ok(o({ type: 'serve_unit' }, n).ok); assert.ok(issueOrder(w, f.id, { type: 'join_armies', army: a.id, with: d.army, actor: boss.id }).ok); assert.equal(postOf(w, f, m).army, a.id); assert.equal(postOf(w, f, n).army, a.id);
  const back = deserialize(serialize(w)); assert.equal(postOf(back, back.factions.get(f.id), m).as, 'soldier', 'it is saved with the world');
  assert.ok(o({ type: 'serve_unit', on: false }, m).ok); assert.equal(postOf(w, f, m), null); assert.ok(!o({ type: 'serve_unit', on: false }, m).ok);
  const u = a.units[0]; assert.ok(o({ type: 'serve_unit', unit: u.id }, m).ok); assert.ok(o({ type: 'lead_unit', unit: u.id, member: m.id }, g).ok); assert.equal(postOf(w, f, m).as, 'leader'); assert.ok(!u.men.includes(m.id));
  w.armies.delete(a.id); assert.equal(postOf(w, f, m), null);
});

test('the Discord application comes from a file that may appear, change or be wrong', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aow-')), file = path.join(dir, 'discord.json'), read = discordFrom(file), err = console.error; let t = 1e9; console.error = () => {};
  const put = (x) => { fs.writeFileSync(file, typeof x === 'string' ? x : JSON.stringify(x)); t += 10; fs.utimesSync(file, t, t); return read(); };
  try {
    assert.equal(read(), null); assert.deepEqual(put({ app: '123456789012345678' }), { app: '123456789012345678', map: null, image: null, trade: null });
    assert.deepEqual(put({ app: '123456789012345678', map: 'https://example.org/map', image: 'banner' }), { app: '123456789012345678', map: 'https://example.org/map', image: 'banner', trade: null });
    assert.equal(put({ app: '123456789012345678', map: 'http://example.org' }).map, null); assert.equal(put({ app: '123456789012345678', map: 'javascript:alert(1)' }).map, null);
    for (const bad of ['{', { app: 123 }, { app: 'x' }, {}, 'null']) assert.equal(put(bad), null);
    put({ app: '123456789012345678' }); fs.rmSync(file); assert.equal(read(), null);
  } finally { console.error = err; fs.rmSync(dir, { recursive: true }); }
});

test('a nation is founded from a town of your own in Kenshi, with enough people, under a banner', () => {
  const { ref, bridge, say, join } = setup(), w = ref.w, players = new Players({ getWorld: () => ref.w, bridge, now: () => 1_700_000_000_000 }); join('Cao'); let id = null;
  const town = { x: 20000, z: -30000 }, found = (banner, newName) => players.play(T1, { name: 'Cao', ...(newName ? { newName } : { character: id }), faction: { choice: 'found', name: 'Wei', banner } });
  assert.throws(() => found('dawn', 'Cao Cao'), code('needs_town'), 'a new character has no town yet');
  id = players.play(T1, { name: 'Cao', newName: 'Cao Cao', faction: { choice: 'none' } }).character.id; assert.equal(players.me('Cao', T1).characters[0].founding.ok, false);
  reportStock(w, id, { cats: 0, goods: [], base: { buildings: 4, members: 7, everyone: 9, ...town } }); assert.throws(() => found('dawn'), code('needs_town'), 'seven of his own are not enough');
  for (const n of ['Liu', 'Sun', 'Ma']) say({ t: 'player_join', uid: `kmp:${n}`, name: n, x: town.x + 500, z: town.z - 800 }); say({ t: 'player_join', uid: 'kmp:Far', name: 'Far', x: town.x + 9000, z: town.z });
  const f = players.me('Cao', T1).characters[0].founding; assert.deepEqual([f.ok, f.people, f.players, f.buildings], [true, 10, 3, 4]);
  for (const bad of [undefined, 'pink', { field: '#FFF', emblem: 'sun', color: '#000000' }, { field: '#FFFFFF', emblem: 'dragon', color: '#000000' }]) assert.throws(() => found(bad), code('needs_banner'));
  const own = { field: '#112233', emblem: 'eye', color: '#ddeeff' }, r = found(own), nation = w.factions.get(r.character.faction.id);
  assert.deepEqual(nation.banner, { id: 'own', field: '#112233', emblem: 'eye', color: '#DDEEFF', stripe: null }); const cap = bridge.toGame(w, w.sites[nation.capital]);
  assert.ok(Math.hypot(cap.x - town.x, cap.z - town.z) < Math.hypot(cap.x - START.x, cap.z - START.z), 'the capital is near the town, not near the start');
  for (const p of BANNERS) assert.deepEqual(cleanBanner(p.id), p);
});

test('chat: the game\'s own chat and the F1 screen are one conversation', () => {
  const { players, join, say, sent, clock } = setup(); join('Cao'); join('Liu'); players.play(T1, { name: 'Cao', newName: 'Cao Cao', faction: { choice: 'none' } });
  assert.throws(() => players.chat('Cao', T2, 0), code('name_owned')); assert.throws(() => players.chat('Liu', T2, 0), code('no_character'));
  assert.equal(say({ t: 'chat', uid: 'kmp:Liu', text: 'hola\na todos' }).ok, true); assert.equal(say({ t: 'chat', uid: 'kmp:Liu', text: 'x'.repeat(201) }).code, 'bad_text');
  const r = players.say(T1, { name: 'Cao', text: '  ¿quién vende hierro?  ' }); assert.equal(r.line.text, '¿quién vende hierro?'); assert.equal(r.line.name, 'Cao Cao');
  const told = sent[sent.length - 1]; assert.deepEqual([told.t, told.uid, told.text, told.name], ['chat', 'kmp:Cao', '¿quién vende hierro?', 'Cao Cao'], 'the game server says it for him');
  const all = players.chat('Cao', T1, 0); assert.deepEqual(all.lines.map((l) => [l.name, l.text, l.from]), [['Liu', 'hola a todos', 'game'], ['Cao Cao', '¿quién vende hierro?', 'screen']]);
  assert.deepEqual(players.chat('Cao', T1, all.lines[0].seq).lines.map((l) => l.text), ['¿quién vende hierro?']);
  for (let i = 0; i < 4; i++) players.say(T1, { name: 'Cao', text: `${i}` }); assert.throws(() => players.say(T1, { name: 'Cao', text: 'more' }), code('rate_limited')); clock.t += 11000; players.say(T1, { name: 'Cao', text: 'again' });
  assert.throws(() => players.say(T1, { name: 'Cao', text: '' }), code('bad_text'));
  assert.deepEqual(all.lines.map((l) => l.mine), [false, true]); assert.ok(all.lines.every((l) => !('uid' in l) && !('at' in l)), 'nobody learns where others stand');
  say({ t: 'positions', list: [{ uid: 'kmp:Liu', x: 100, z: 100 }, { uid: 'kmp:Cao', x: 1100, z: 100 }] }); say({ t: 'chat', uid: 'kmp:Liu', text: 'te veo' });
  say({ t: 'positions', list: [{ uid: 'kmp:Liu', x: 90000, z: 100 }] }); say({ t: 'chat', uid: 'kmp:Liu', text: 'ya no' });
  assert.deepEqual(players.chat('Cao', T1, 0).lines.slice(-2).map((l) => [l.text, l.near]), [['te veo', true], ['ya no', false]]);
});
