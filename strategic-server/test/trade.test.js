import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createWorld, run } from '../src/sim.js';
import { serialize, deserialize } from '../src/persist.js';
import { Bridge, PROTOCOL, proofFor } from '../src/bridge.js';
import { startMapServer } from '../src/mapapi.js';
import { Players, ensureSeason, carryPlayers } from '../src/players.js';
import { Caravan } from '../src/caravan.js';
import { botDoor } from '../src/botdoor.js';
import { drawJourney } from '../src/minimap.js';
import { KEEPER, keeperOf, COMPANIES, ESCORT, PACKING, RUNS, add, chanceToLose, cleanGood, feeFor, learnGoods, premiumFor, purseOf, stepCaravans, tradeOf, wayTo, whereIs } from '../src/trade.js';

const KEY = 'ab'.repeat(32), T1 = '1'.repeat(64), T2 = '2'.repeat(64), T3 = '3'.repeat(64), D1 = '100000000000000001', D2 = '100000000000000002', code = (c) => (e) => e.code === c;
const good = (sid, n, more = {}) => cleanGood({ sid, n, quality: 1, charges: 1, ...more });
const SWORD = '100-gamedata.base', BREAD = '200-gamedata.base', IRON = '300-gamedata.base';

function setup(seed = 3) {
  const ref = { w: createWorld({ seed, startFactions: 3, bots: 0 }) }, clock = { t: 1_700_000_000_000 }, now = () => clock.t; ensureSeason(ref.w, { now: now() });
  const getWorld = () => ref.w, bridge = new Bridge({ getWorld, key: KEY, now }), sent = [], s = bridge.connect({ send: (m) => sent.push(m), close: () => {} });
  bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(KEY, sent[0].nonce, 'g') });
  const join = (name, x = 0, z = 0) => bridge.receive(s, { t: 'player_join', uid: `kmp:${name}`, name, x, z, id: 1 }), leave = (name) => bridge.receive(s, { t: 'player_leave', uid: `kmp:${name}`, id: 1 });
  const players = new Players({ getWorld, bridge, now }), caravan = new Caravan({ getWorld, bridge, players, speed: () => 0.1, now }), id = {}, key = { Cao: T1, Liu: T2, Sun: T3 };
  for (const [name, x, z] of [['Cao', -51200, 2700], ['Liu', 60000, 40000], ['Sun', 0, -60000]]) { join(name, x, z); id[name] = players.play(key[name], { name, newName: `${name} Hero` }).character.id; }
  learnGoods(ref.w, [{ sid: SWORD, name: 'Katana', value: 2000 }, { sid: BREAD, name: 'Bread', value: 50 }, { sid: IRON, name: 'Iron Plates', value: 180 }]);
  add(purseOf(ref.w, id.Cao), [good(SWORD, 3, { level: 40 }), good(IRON, 50)], 5000); add(purseOf(ref.w, id.Liu), [good(BREAD, 100)], 20000);
  return { ref, clock, join, leave, players, caravan, id, act: (name, o) => caravan.act(key[name], { name, do: o }), see: (name) => caravan.view(name, key[name]), purse: (name) => purseOf(ref.w, id[name]) };
}
const days = (w, n) => { for (let i = 0; i < n; i++) { w.tick++; stepCaravans(w); } };
const swords = (n) => [{ key: good(SWORD, 1, { level: 40 }).key, n }];
// Everything there is, wherever it is. Nothing may appear or vanish except on purpose.
function total(w) {
  const t = tradeOf(w), out = { cats: t.company, goods: 0 }, bag = (b) => { if (b) { out.cats += b.cats; out.goods += b.goods.reduce((a, g) => a + g.n, 0); } };
  for (const p of t.purses.values()) { bag(p); bag(p.moving?.take); } for (const d of t.trades.values()) if (d.state === 'open') bag(d.give); for (const s of t.shipments.values()) for (const l of s.legs) bag(l.cargo); bag(t.keeper); return out;
}

test('a trade: both sides pay in, one hiver carries it there and back', () => {
  const { ref, act, see, purse } = setup(), w = ref.w, before = total(w);
  const o = act('Cao', { type: 'offer', to: see('Cao').people.find((p) => p.name === 'Liu Hero').id, give: { goods: swords(2) }, want: { cats: 3500, goods: [{ sid: BREAD, n: 10 }] } });
  assert.equal(o.fee, feeFor(4000)); assert.equal(purse('Cao').cats, 5000 - o.fee); assert.equal(purse('Cao').goods.find((g) => g.sid === SWORD).n, 1); assert.deepEqual(total(w), before);
  assert.equal(see('Sun').trades.length, 0, 'an offer to one player is not for the others'); assert.throws(() => act('Sun', { type: 'accept', trade: o.trade }), code('unknown')); assert.throws(() => act('Cao', { type: 'accept', trade: o.trade }), code('yourself'));
  const d = see('Liu').trades[0]; assert.equal(d.forMe, true); assert.equal(d.give.goods[0].name, 'Katana'); assert.equal(d.want.value, 4000);
  act('Liu', { type: 'accept', trade: o.trade }); assert.deepEqual(total(w), before); assert.equal(purse('Liu').goods[0].n, 90); assert.throws(() => act('Liu', { type: 'accept', trade: o.trade }), code('closed'));
  const s = see('Cao').shipments[0]; assert.equal(s.doing, 'packing'); assert.ok(s.secondsThere > PACKING * 10 && s.secondsBack > s.secondsThere); assert.match(s.hiver, /^\w+ \d\d$/);
  w.rng.chance = () => false; let last = 0, left = s.secondsBack; // a quiet journey
  for (let i = 0; i < 400 && see('Liu').shipments.length; i++) { days(w, 1); const x = see('Liu').shipments[0]; if (x) { assert.ok(x.progress >= last); assert.ok(x.secondsBack <= left); last = x.progress; left = x.secondsBack; } }
  assert.ok(left <= 20, `the estimate ends near 0, not ${left}`); assert.equal(purse('Liu').goods.find((g) => g.sid === SWORD).n, 2); assert.equal(purse('Liu').goods.find((g) => g.sid === SWORD).level, 40); assert.equal(purse('Cao').goods.find((g) => g.sid === BREAD).n, 10);
  assert.equal(purse('Cao').cats, 5000 - o.fee + 3500); assert.deepEqual(total(w), before); assert.equal(see('Cao').trades[0].state, 'done'); assert.equal(see('Cao').you.trades, 1);
});

test('offers for everybody, refused, taken back and forgotten ones', () => {
  const { ref, act, see, id, purse } = setup(), w = ref.w, before = total(w), offer = (to, give = { cats: 100 }) => act('Cao', { type: 'offer', to, give, want: { cats: 50 } }).trade;
  const open = offer(null); assert.equal(see('Sun').trades[0].forMe, true); assert.throws(() => act('Sun', { type: 'decline', trade: open }), code('not_yours')); assert.throws(() => act('Sun', { type: 'accept', trade: open }), code('no_cats'));
  assert.throws(() => act('Sun', { type: 'cancel', trade: open }), code('not_yours')); act('Cao', { type: 'cancel', trade: open }); assert.equal(purse('Cao').cats, 5000); assert.throws(() => act('Cao', { type: 'cancel', trade: open }), code('closed'));
  act('Liu', { type: 'decline', trade: offer(id.Liu) }); assert.equal(purse('Cao').cats, 5000); offer(id.Liu); days(w, 2001); assert.equal(purse('Cao').cats, 5000); assert.equal(see('Cao').trades[0].state, 'expired'); assert.deepEqual(total(w), before);
  for (const [give, c] of [[{ goods: swords(4) }, 'no_goods'], [{ cats: 6000 }, 'no_cats'], [{ cats: 5000 }, 'no_cats'], [{ cats: -1 }, 'bad_request'], [{ cats: 1.5 }, 'bad_request'], [{}, 'bad_request'], [{ goods: [...swords(1), ...swords(1)] }, 'bad_request'], [{ goods: [{ key: '__proto__', n: 1 }] }, 'no_goods']]) assert.throws(() => offer(null, give), code(c), JSON.stringify(give));
  assert.throws(() => offer(id.Cao), code('yourself')); assert.throws(() => offer(999), code('unknown')); assert.throws(() => act('Cao', { type: 'constructor' }), code('bad_request')); assert.deepEqual(total(w), before);
});

test('trouble on the road costs time and goods; guards help and insurance pays', () => {
  const { ref, act, id, see, purse } = setup(), w = ref.w; const t = act('Cao', { type: 'offer', to: id.Liu, give: { goods: swords(3) }, want: { cats: 6000 } }).trade, n = act('Liu', { type: 'accept', trade: t }).shipment, s = tradeOf(w).shipments.get(n);
  const bare = see('Liu').shipments[0]; assert.ok(bare.premium > 0); act('Liu', { type: 'hire', shipment: n, guard: 2, mercenary: 1 }); const safer = see('Liu').shipments[0]; assert.ok(safer.strength > bare.strength && safer.premium <= bare.premium && safer.risk <= bare.risk);
  assert.throws(() => act('Liu', { type: 'hire', shipment: n, guard: ESCORT.guard.most }), code('too_many')); assert.throws(() => act('Sun', { type: 'hire', shipment: n, guard: 1 }), code('unknown')); assert.throws(() => act('Liu', { type: 'hire', shipment: n, guard: -1, mercenary: 2 }), code('bad_request'));
  const cats = purse('Liu').cats; act('Liu', { type: 'insure', shipment: n }); assert.equal(purse('Liu').cats, cats - safer.premium); assert.throws(() => act('Cao', { type: 'insure', shipment: n }), code('already'));
  days(w, PACKING); s.power = 0; s.guard = s.mercenary = 0; s.trap = 5; const eta = see('Liu').shipments[0].secondsThere, had = purse('Liu').cats, all = total(w); days(w, 1); // a beaten hiver
  const i = s.incidents[0]; assert.equal(i.won, false); assert.ok(i.delay >= 4 && see('Liu').shipments[0].secondsThere > eta); assert.equal(see('Liu').shipments[0].doing, 'robbed'); assert.equal(purse('Liu').cats, had + i.paid); assert.equal(i.paid, i.lost); assert.equal(total(w).cats, all.cats); assert.equal(total(w).goods, all.goods - i.goods.reduce((a, g) => a + g.n, 0));
  days(w, 1000); assert.equal(tradeOf(w).shipments.size, 0, 'he always arrives');
  const t2 = act('Liu', { type: 'offer', to: id.Cao, give: { cats: 100 }, want: { cats: 1 } }).trade, n2 = act('Cao', { type: 'accept', trade: t2 }).shipment; days(w, PACKING + 1); assert.throws(() => act('Cao', { type: 'insure', shipment: n2 }), code('too_late'));
});

test('insurance is a business: over many journeys it takes in more than it pays', () => {
  const { ref, act, id } = setup(), w = ref.w; let fees = 0, paid = 0, lost = 0, worth = 0; add(purseOf(w, id.Cao), [], 1e8); add(purseOf(w, id.Liu), [], 1e8);
  for (const q of [0, 1]) for (let i = 0; i < 1500; i++) { if (q) w.squads.set(`x${i % 60}`, { site: i % 120, size: 10 }); const t = act('Cao', { type: 'offer', to: id.Liu, give: { cats: 10000 }, want: { cats: 10000 } }).trade, n = act('Liu', { type: 'accept', trade: t }).shipment, s = tradeOf(w).shipments.get(n); fees += act('Cao', { type: 'insure', shipment: n }).fee; worth += 20000; for (let k = 0; k < 2000 && tradeOf(w).shipments.has(n); k++) days(w, 1); paid += s.insured.paid; lost += s.incidents.reduce((a, x) => a + x.lost, 0); }
  assert.equal(paid, lost); assert.ok(paid > 0); assert.ok(fees > paid * 1.02 && fees < paid * 2.5, `fees ${fees}, paid ${paid}, of ${worth}`); assert.ok(chanceToLose(80) > chanceToLose(150));
});

test('a trade route repeats a deal with a caravan company, with stops on the way', () => {
  const { ref, act, id, see, purse } = setup(), w = ref.w, before = total(w); w.rng.chance = () => false; const t = act('Cao', { type: 'offer', to: id.Liu, give: { goods: swords(1) }, want: { cats: 200 } }).trade; assert.throws(() => act('Cao', { type: 'route', trade: t, every: 100, runs: 3, company: 'crimson' }), code('closed')); act('Liu', { type: 'accept', trade: t }); days(w, 400);
  const from = see('Cao').you.place, stops = w.sites.filter((s) => ![from, see('Liu').you.place].includes(s.name)).slice(0, 2).map((s) => s.id);
  const R = { type: 'route', to: id.Liu, give: { goods: [{ sid: IRON, n: 20 }] }, want: { cats: 4000 }, every: 60, runs: 3, company: 'scarlet', stops, wish: { guard: 1, insured: true } };
  for (const bad of [{ every: 1 }, { runs: RUNS + 1 }, { company: 'toString' }, { stops: [999] }, { stops: [1, 1] }, { want: {} }, { to: null }, { give: { goods: [{ sid: 'x', n: 1 }] } }]) assert.throws(() => act('Cao', { ...R, ...bad }), (e) => ['bad_request', 'unknown'].includes(e.code), JSON.stringify(bad));
  const r = act('Cao', R).route; assert.equal(see('Cao').routes[0].company, COMPANIES.scarlet.name); assert.throws(() => act('Cao', { type: 'accept_route', route: r }), code('not_yours')); act('Liu', { type: 'accept_route', route: r }); days(w, 2);
  const s = see('Cao').shipments[0]; assert.equal(s.route, r); assert.equal(s.guard, 1); assert.equal(s.insured, true); assert.equal(s.stops.length, 4); assert.ok(s.stops.every((x, i) => !i || x.seconds > s.stops[i - 1].seconds)); assert.ok(s.stops[1].seconds < s.secondsThere);
  days(w, 1500); const q = see('Cao').routes[0]; assert.equal(q.done, 2); assert.equal(q.state, 'ended'); assert.equal(q.why, 'missed', '50 iron plates are enough for two journeys'); assert.equal(purse('Liu').goods.find((g) => g.sid === IRON).n, 40); assert.deepEqual(total(w), before);
  const again = act('Cao', { type: 'route', trade: t, every: 100, runs: 2, company: 'crimson' }).route; assert.equal(see('Liu').routes[0].give.goods[0].name, 'Katana'); act('Liu', { type: 'end_route', route: again }); assert.equal(see('Cao').routes[0].why, 'declined');
});

test('the handover between the saved game and the depot counts once', () => {
  const { act, see, purse, ref } = setup(), X = 'ab'.repeat(8), bread = good(BREAD, 7), k = bread.key; act('Cao', { type: 'stock', character: see('Cao').you.id, cats: 900, goods: [{ ...bread, where: 'Cao Hero' }, { ...good(IRON, 4), where: 'Chest', store: true }, { sid: 5 }] });
  const y = see('Cao').you; assert.equal(y.cats, 5900); assert.equal(y.carried, 350); assert.equal(y.stored, 720); assert.equal(y.value, 5900 + 350 + 720 + 6000 + 9000); assert.equal(y.has.length, 2);
  assert.throws(() => act('Cao', { type: 'begin', txn: X }), code('nothing')); assert.throws(() => act('Cao', { type: 'plan', take: { cats: 5001 } }), code('no_cats')); act('Cao', { type: 'plan', put: { cats: 500, goods: [{ key: k, n: 5 }] }, take: { goods: swords(2) } });
  const b = act('Cao', { type: 'begin', txn: X }); assert.equal(b.take.goods[0].sid, SWORD); assert.equal(purse('Cao').goods.find((g) => g.sid === SWORD).n, 1); assert.deepEqual(act('Cao', { type: 'begin', txn: X }), b, 'asking again changes nothing'); assert.equal(purse('Cao').goods.find((g) => g.sid === SWORD).n, 1);
  assert.throws(() => act('Cao', { type: 'begin', txn: 'cd'.repeat(8) }), code('moving')); assert.throws(() => act('Cao', { type: 'plan', put: { cats: 1 } }), code('moving')); assert.throws(() => act('Cao', { type: 'finish', txn: X, put: { cats: 501 } }), code('bad_request')); assert.throws(() => act('Cao', { type: 'finish', txn: X, put: { goods: [{ ...bread, n: 6 }] } }), code('bad_request')); assert.throws(() => act('Cao', { type: 'finish', txn: X, put: { goods: [{ ...bread, n: 5 }, { ...bread, n: 5 }] } }), code('bad_request'));
  const done = { type: 'finish', txn: X, put: { cats: 500, goods: [{ ...bread, n: 5 }] }, back: { goods: [{ ...b.take.goods[0], n: 1 }] } }; act('Cao', done); assert.equal(act('Cao', done).again, true); assert.throws(() => act('Cao', { type: 'begin', txn: X }), code('closed'));
  assert.equal(purse('Cao').cats, 5500); assert.equal(purse('Cao').goods.find((g) => g.sid === BREAD).n, 5); assert.equal(purse('Cao').goods.find((g) => g.sid === SWORD).n, 2); assert.equal(total(ref.w).goods, 153 + 5 - 1);
  assert.equal(learnGoods(ref.w, [{ sid: SWORD, name: 'Gold', value: 9 }]), 0); assert.throws(() => act('Cao', { type: 'stock', character: 999, goods: [] }), code('other'));
});

test('a world with caravans on the road can be saved, and they go on the same', () => {
  const { ref, act, id } = setup(); for (let i = 0; i < 4; i++) { const t = act('Cao', { type: 'offer', to: id.Liu, give: { cats: 100 }, want: { cats: 100 } }).trade; act('Liu', { type: 'accept', trade: t }); }
  run(ref.w, 17); const b = deserialize(serialize(ref.w)); run(ref.w, 200); run(b, 200); assert.deepEqual(tradeOf(b), tradeOf(ref.w));
  const plain = createWorld({ seed: 5, startFactions: 3, bots: 3 }), asked = createWorld({ seed: 5, startFactions: 3, bots: 3 }); tradeOf(asked); run(plain, 60); run(asked, 60); assert.equal(plain.rng.next(), asked.rng.next(), 'without trade the world stays what it was');
  for (const a of [0, 17, 60]) for (const c of [3, 90, 119]) { const p = wayTo(ref.w, a, c); assert.equal(p[0], a); assert.equal(p.at(-1), c); for (let i = 1; i < p.length; i++) assert.ok([...ref.w.sites[p[i - 1]].neighbors].includes(p[i])); } assert.deepEqual(wayTo(ref.w, 4, 4), [4, 4]);
});

test('somebody in the same town, and somebody who is away', () => {
  const { ref, act, id, see, leave, join } = setup(), w = ref.w; join('Sun', -51200, 2700); add(purseOf(w, id.Sun), [], 500); const t = act('Cao', { type: 'offer', to: id.Sun, give: { cats: 100 }, want: { cats: 20 } }).trade; leave('Cao'); act('Sun', { type: 'accept', trade: t }); w.rng.chance = () => false;
  const s = see('Sun').shipments[0]; assert.ok(s.secondsBack > 0 && s.progress === 0); assert.ok(drawJourney(w, tradeOf(w).shipments.get(s.id)).length > 1000); days(w, 60); assert.equal(see('Sun').shipments.length, 0); assert.equal(see('Cao').you.depotCats, 5000 - 10 - 100 + 20, 'it arrives for who is away too');
});

test('Discord: a code from the game links the player, and the bot needs its key', async () => {
  const { ref, act, caravan, clock, id, see } = setup(), K = 'k'.repeat(64), door = botDoor({ caravan, getWorld: () => ref.w, key: K }), srv = http.createServer((q, r) => door(q, r, new URL(q.url, 'http://x'))).listen(0, '127.0.0.1'); await once(srv, 'listening'); const at = `http://127.0.0.1:${srv.address().port}/api/caravan/`;
  const get = (p, key = K) => fetch(at + p, { headers: { authorization: `Bearer ${key}` } }), post = async (b, key = K) => { const r = await fetch(`${at}do`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
  try {
    assert.equal((await get('state', 'x')).status, 401); assert.equal((await post({ user: D1, do: { type: 'offer' } }, '')).status, 401); assert.equal((await post({ user: D1, do: { type: 'offer' } })).code, 'not_linked');
    const c1 = act('Cao', { type: 'link' }).code, c2 = act('Cao', { type: 'link' }).code; assert.equal((await post({ user: D1, do: { type: 'link', code: c1 } })).code, 'bad_code', 'only the newest code counts'); assert.equal((await post({ user: D1, do: { type: 'link', code: ` ${c2.toLowerCase()} ` } })).name, 'Cao Hero'); assert.equal((await post({ user: D2, do: { type: 'link', code: c2 } })).code, 'bad_code');
    const c3 = act('Liu', { type: 'link' }).code; clock.t += 11 * 60000; assert.equal((await post({ user: D2, do: { type: 'link', code: c3 } })).code, 'bad_code', 'too old'); for (let i = 0; i < 8; i++) await post({ user: D2, do: { type: 'link', code: 'X' } }); const c4 = act('Liu', { type: 'link' }).code; assert.equal((await post({ user: D2, do: { type: 'link', code: c4 } })).code, 'locked'); clock.t += 9 * 60000; const c5 = act('Liu', { type: 'link' }).code; clock.t += 2 * 60000; assert.equal((await post({ user: D2, do: { type: 'link', code: c5 } })).name, 'Liu Hero');
    const o = await post({ user: D1, do: { type: 'offer', to: id.Liu, give: { goods: swords(1) }, want: { cats: 1500 } } }); assert.equal(o.ok, true); const a = await post({ user: D2, do: { type: 'accept', trade: o.trade } }); assert.equal(a.ok, true); assert.equal((await post({ user: D1, do: { type: 'begin', txn: 'ab'.repeat(8) } })).code, 'bad_request');
    const s = await (await get('state?since=0')).json(); assert.equal(s.shipments[0].id, a.shipment); assert.deepEqual(s.news.map((n) => n.type), ['offered', 'departed']); assert.equal(s.news[1].people[0].discord, D1); assert.equal(s.news[1].deal.give.goods[0].name, 'Katana'); assert.equal((await (await get(`state?since=${s.seq}`)).json()).news.length, 0); assert.equal(s.places.length, 120);
    const pic = Buffer.from(await (await get(`map/${a.shipment}.png`)).arrayBuffer()); assert.equal(pic.subarray(1, 4).toString(), 'PNG'); assert.equal((await get('map/99999.png')).status, 404); assert.equal((await (await get(`profile?who=${D2}`)).json()).name, 'Liu Hero'); assert.equal((await (await get(`mine?user=${D1}`)).json()).you.name, 'Cao Hero');
    assert.doesNotMatch(JSON.stringify(see('Cao')), new RegExp(D2), 'players do not see who is who on Discord'); const next = createWorld({ seed: 9, startFactions: 3, bots: 0 }); carryPlayers(ref.w, next); assert.equal([...next.accounts.values()].find((x) => x.name === 'Cao').discord, D1); assert.equal(tradeOf(next).purses.size, 0, 'a new season starts without goods');
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('the game reaches it through the player port, with a long list and with its own key only', async () => {
  const { ref, players, caravan, see } = setup(), srv = startMapServer({ getWorld: () => ref.w, players, caravan, getOptions: () => ({}), port: 0 }); await once(srv, 'listening'); const at = `http://127.0.0.1:${srv.address().port}/v1/`, post = (p, b, key = T1) => fetch(at + p, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(b) });
  try {
    const goods = Array.from({ length: 1400 }, (_, i) => ({ ...good(`${i}-gamedata.base`, 1), where: 'Cao Hero' })); const r = await post('trade', { name: 'Cao', do: { type: 'stock', character: see('Cao').you.id, cats: 5, goods } }); assert.equal(r.status, 200); assert.equal((await r.json()).kinds, 1400);
    assert.notEqual((await post('trade', { name: 'Cao', do: { type: 'link' } }, T2)).status, 200); assert.equal((await post('order', { name: 'Cao', x: 'x'.repeat(5000) })).status, 400); const v = await fetch(`${at}trade?name=Cao`, { headers: { authorization: `Bearer ${T1}` } }); assert.equal((await v.json()).you.carriedCats, 5); assert.notEqual((await fetch(`${at}trade?name=Cao`, { headers: { authorization: `Bearer ${T2}` } })).status, 200);
    assert.equal((await (await fetch(`${at}goods?name=Cao`, { headers: { authorization: `Bearer ${T1}` } })).json()).goods.length, 3);
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('the Red Caravaneer keeps what he wins on the road, sells it, buys from depots and talks', () => {
  const { ref, act, id, see, purse } = setup(), w = ref.w; learnGoods(w, [{ sid: BREAD, name: 'Bread', value: 50, type: 4 }]); assert.equal(tradeOf(w).goods.get(BREAD).type, 4, 'a kind told later fills in');
  assert.deepEqual(see('Cao').keeper.goods, []); assert.match(act('Cao', { type: 'talk', text: 'what do you sell?' }).reply, /nothing to sell/);
  const t = act('Cao', { type: 'offer', to: id.Liu, give: { cats: 100 }, want: { cats: 1 } }).trade, s = tradeOf(w).shipments.get(act('Liu', { type: 'accept', trade: t }).shipment); days(w, PACKING);
  const before = total(w); s.power = 1e6; for (let i = 0; i < 200 && !keeperOf(w).goods.length; i++) { s.trap = 0; s.gone = 0; s.wait = 0; days(w, 1); }
  const k = see('Cao').keeper, won = s.incidents.filter((i) => i.spoils); assert.ok(won.length && s.incidents.every((i) => i.won)); assert.equal(k.goods[0].name, 'Bread'); assert.equal(k.goods[0].price, Math.ceil(50 * KEEPER.buy));
  assert.equal(total(w).goods, before.goods + won.reduce((a, i) => a + i.spoils.n, 0), 'spoils are the only goods that come from nowhere'); assert.equal(total(w).cats, before.cats);
  assert.match(act('Liu', { type: 'talk', text: '¿qué vendes?' }).reply, /^Este tiene: .*Bread/); assert.match(act('Liu', { type: 'talk', text: 'where is my hiver?' }).reply, new RegExp(s.hiver));
  const had = purse('Liu').cats, all = total(w), n = k.goods[0].n; assert.equal(act('Liu', { type: 'npc_buy', key: k.goods[0].key, n }).fee, n * k.goods[0].price); assert.equal(purse('Liu').cats, had - n * k.goods[0].price);
  assert.equal(keeperOf(w).goods.length, 0); assert.ok(purse('Liu').goods.some((g) => g.sid === BREAD && g.n === 100 + n)); assert.deepEqual(total(w), all); assert.throws(() => act('Liu', { type: 'npc_buy', key: k.goods[0].key, n: 1 }), code('no_goods'));
  const iron = see('Cao').keeper.offers.find((o) => purse('Cao').goods.find((g) => g.key === o.key).sid === IRON); assert.equal(iron.price, Math.floor(180 * KEEPER.sell));
  const cats = purse('Cao').cats; act('Cao', { type: 'npc_sell', key: iron.key, n: 10 }); assert.equal(purse('Cao').cats, cats + 10 * iron.price); assert.deepEqual(total(w), all); assert.equal(see('Sun').keeper.goods[0].n, 10);
  assert.throws(() => act('Cao', { type: 'npc_sell', key: iron.key, n: 1e6 }), code('bad_request')); assert.throws(() => act('Cao', { type: 'npc_sell', key: iron.key, n: 999 }), code('no_goods'));
  for (const [q, re] of [['hola', /^Saludos, Cao Hero/], ['how much is insurance?', /Insurance pays/], ['guards', /A guard costs from \d+/], ['bandidos', /Peleas que este ha ganado en los caminos: \d+/], ['xyzzy', /does not understand/], ['', /Greetings/]]) assert.match(act('Cao', { type: 'talk', text: q }).reply, re, q);
});

test('who joins a nation is put down at its capital, once somebody has stood there', () => {
  const { ref, players, caravan, act, see, id } = setup(), w = ref.w, nation = [...w.factions.values()].find((f) => f.ai), at = caravan.bridge.toGame(w, w.sites[nation.capital]);
  const first = players.play(T3, { name: 'Sun', newName: 'Sun Ce', faction: { choice: 'join', id: nation.id } }); assert.deepEqual(first.character.spawn, { faction: nation.id, site: nation.capital, unknown: true }, 'nobody has been there yet');
  assert.equal(see('Sun').you.spawn.unknown, true); act('Sun', { type: 'spawned' }); assert.equal(see('Sun').you.spawn, null);
  act('Cao', { type: 'stock', character: id.Cao, cats: 0, goods: [], at: { x: at.x + 20000, y: 700, z: at.z } }); assert.equal(w.ground?.[nation.capital], undefined, 'too far from the middle of the place');
  act('Cao', { type: 'stock', character: id.Cao, cats: 0, goods: [], at: { x: at.x + 300, y: 512.4, z: at.z - 200 } });
  const next = players.play(T3, { name: 'Sun', newName: 'Sun Quan', faction: { choice: 'join', id: nation.id } }); assert.deepEqual(next.character.spawn, { faction: nation.id, site: nation.capital, x: at.x + 300, y: 512, z: at.z - 200 });
});
