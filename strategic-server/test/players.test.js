import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createWorld, run, reindex, rulerOf } from '../src/sim.js';
import { serialize, deserialize } from '../src/persist.js';
import { Bridge, PROTOCOL, proofFor } from '../src/bridge.js';
import { startMapServer, mapDocument } from '../src/mapapi.js';
import { Players, ensureSeason, carryPlayers, announceEnd, SEASON_DAYS, MAX_CHARACTERS } from '../src/players.js';

const KEY = 'ab'.repeat(32), T1 = '1'.repeat(64), T2 = '2'.repeat(64), DAY = 86400000;

function setup() {
  const ref = { w: createWorld({ seed: 3, startFactions: 3, bots: 0 }) }, clock = { t: 1_700_000_000_000 }, now = () => clock.t;
  ensureSeason(ref.w, { now: now() });
  const bridge = new Bridge({ getWorld: () => ref.w, key: KEY, now }), sent = [];
  const s = bridge.connect({ send: (m) => sent.push(m), close: () => {} });
  bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(KEY, sent[0].nonce, 'g') });
  const say = (m) => { bridge.receive(s, { ...m, id: 1 }); return sent[sent.length - 1]; };
  const join = (name) => say({ t: 'player_join', uid: `kmp:${name}`, name, x: 0, z: 0 });
  return { ref, clock, bridge, say, join, players: new Players({ getWorld: () => ref.w, bridge, now }) };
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
  const again = new Players({ getWorld: () => ref.w, bridge, now: () => 1_700_000_000_000 });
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
