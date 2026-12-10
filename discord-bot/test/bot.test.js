// The whole bot against an imitation of Discord and the real war server's trade code.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { createWorld } from '../../strategic-server/src/sim.js';
import { Bridge, PROTOCOL, proofFor } from '../../strategic-server/src/bridge.js';
import { Players, ensureSeason } from '../../strategic-server/src/players.js';
import { Caravan } from '../../strategic-server/src/caravan.js';
import { botDoor } from '../../strategic-server/src/botdoor.js';
import { add, cleanGood, learnGoods, purseOf, stepCaravans, tradeOf } from '../../strategic-server/src/trade.js';
import { COMMANDS } from '../src/app.js';

const APP = '300000000000000001', CHANNEL = '300000000000000002', TOKEN = 'test.token.value', U = { Cao: '100000000000000001', Liu: '100000000000000002', Sun: '100000000000000003' }, until = async (f, what, ms = 8000) => { const t = Date.now(); for (;;) { const v = await f(); if (v) return v; if (Date.now() - t > ms) assert.fail(`never: ${what}`); await new Promise((r) => { setTimeout(r, 15); }); } };
const IRON = '300-gamedata.base', KATANA = '476-gamedata.base';

async function war() {
  const ref = { w: createWorld({ seed: 3, startFactions: 3, bots: 0 }), speed: 1 }, getWorld = () => ref.w; ensureSeason(ref.w, { now: Date.now() }); const K = 'ab'.repeat(32), bridge = new Bridge({ getWorld, key: K }), sent = [], s = bridge.connect({ send: (m) => sent.push(m), close() {} }); bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(K, sent[0].nonce, 'g') });
  const players = new Players({ getWorld, bridge }), caravan = new Caravan({ getWorld, bridge, players, speed: () => ref.speed }), key = {}, id = {}; [['Cao', -51200, 2700], ['Liu', 60000, 40000], ['Sun', 0, -60000]].forEach(([n, x, z], i) => { key[n] = String(i + 1).repeat(64); bridge.receive(s, { t: 'player_join', uid: `kmp:${n}`, name: n, x, z, id: 1 }); id[n] = players.play(key[n], { name: n, newName: n === 'Sun' ? '*Sun* @everyone' : `${n} Hero` }).character.id; });
  learnGoods(ref.w, [{ sid: KATANA, name: 'Katana', value: 500 }, { sid: IRON, name: 'Iron Plates', value: 100 }]); add(purseOf(ref.w, id.Cao), [cleanGood({ sid: IRON, n: 50 }), cleanGood({ sid: KATANA, n: 2, level: 40 })], 5000); add(purseOf(ref.w, id.Liu), [], 9000); add(purseOf(ref.w, id.Sun), [], 900);
  const door = botDoor({ caravan, getWorld, key: 'k'.repeat(64) }), srv = http.createServer((q, r) => (ref.down ? r.destroy() : door(q, r, new URL(q.url, 'http://x')))).listen(0, '127.0.0.1'); await once(srv, 'listening');
  return { ref, id, caravan, url: `http://127.0.0.1:${srv.address().port}`, act: (n, o) => caravan.act(key[n], { name: n, do: o }), days: (n) => { for (let i = 0; i < n; i++) { ref.w.tick++; stepCaravans(ref.w); } }, stop: () => { srv.close(); srv.closeAllConnections(); } };
}

async function discord() { // checks what the real one checks
  const d = { messages: new Map(), calls: [], answers: new Map(), commands: null, sockets: [], identified: 0, resumed: 0, slow: 0, next: 500 }; let seq = 0, live = null; const past = [];
  const check = (b, files) => { const flat = JSON.stringify(b); assert.ok((b.content ?? '').length <= 2000); assert.ok((b.embeds ?? []).length <= 10); let total = 0; for (const e of b.embeds ?? []) { assert.ok((e.title ?? '').length <= 256 && (e.description ?? '').length <= 4096 && (e.fields ?? []).length <= 25); total += (e.title ?? '').length + (e.description ?? '').length; for (const f of e.fields ?? []) { assert.ok(f.name.length >= 1 && f.name.length <= 256 && f.value.length >= 1 && f.value.length <= 1024, JSON.stringify(f)); total += f.name.length + f.value.length; } if (e.image) assert.ok(files.includes(e.image.url.replace('attachment://', '')), 'the picture is missing'); } assert.ok(total <= 6000);
    assert.ok((b.components ?? []).length <= 5); const ids = new Set(); for (const r of b.components ?? []) { assert.ok(r.type === 1 && r.components.length >= 1 && r.components.length <= 5); for (const c of r.components) { assert.ok(c.label.length <= 80 && !ids.has(c.custom_id)); ids.add(c.custom_id); } } assert.deepEqual(b.allowed_mentions?.parse, []); assert.ok(!/undefined|NaN|\[object|null/.test(flat.replace(/"[a-z_]+":null/g, '')), flat); };
  const srv = http.createServer(async (q, r) => {
    const parts = []; for await (const p of q) parts.push(p); const raw = Buffer.concat(parts), url = q.url.replace('/api', ''); const send = (code, j, h = {}) => { r.writeHead(code, { 'content-type': 'application/json', ...h }); r.end(j == null ? '' : JSON.stringify(j)); }; let b = null, files = [];
    if (/multipart/.test(q.headers['content-type'] ?? '')) { const f = await new Response(raw, { headers: { 'content-type': q.headers['content-type'] } }).formData(); b = JSON.parse(f.get('payload_json')); for (const [k, v] of f) if (k.startsWith('files')) { assert.equal(Buffer.from(await v.arrayBuffer()).subarray(1, 4).toString(), 'PNG'); files.push(v.name); } assert.deepEqual(b.attachments.map((a) => a.filename), files); } else if (raw.length) b = JSON.parse(raw);
    try {
      const open = url.startsWith('/interactions/') || url.startsWith('/webhooks/'); if (!open && q.headers.authorization !== `Bot ${TOKEN}`) return send(401, { code: 0, message: 'Unauthorized' }); if (open) assert.equal(q.headers.authorization, undefined);
      if (d.slow > 0 && url.includes('/messages')) { d.slow--; return send(429, { retry_after: 0.05, global: false }); } d.calls.push([q.method, url, b]); let m;
      if (url === '/gateway/bot') return send(200, { url: `ws://127.0.0.1:${srv.address().port}` }); if (url === `/applications/${APP}/commands`) { assert.equal(q.method, 'POST'); (d.commands ??= []).push(b); return send(201, b); }
      if (url === `/channels/${CHANNEL}/messages` && q.method === 'POST') { check(b, files); const id = String(d.next++); d.messages.set(id, { id, ...b, files, edits: 0 }); return send(200, { id }); }
      if ((m = /^\/channels\/\d+\/messages\/(\d+)$/.exec(url)) && q.method === 'PATCH') { check(b, files); const x = d.messages.get(m[1]); if (!x) return send(404, { code: 10008, message: 'Unknown Message' }); Object.assign(x, b, { files, edits: x.edits + 1 }); return send(200, { id: m[1] }); }
      if ((m = /^\/interactions\/(\d+)\/([^/]+)\/callback$/.exec(url))) { if (b.type === 8) d.answers.set(m[2], b.data.choices); return send(204); } if ((m = /^\/webhooks\/(\d+)\/([^/]+)\/messages\/@original$/.exec(url))) { assert.equal(m[1], APP); check(b, files); d.answers.set(m[2], { ...b, files }); return send(200, {}); }
      return send(404, { message: url });
    } catch (e) { d.wrong = e; return send(500, {}); }
  }).listen(0, '127.0.0.1'); await once(srv, 'listening'); const ws = new WebSocketServer({ server: srv });
  ws.on('connection', (c) => { d.sockets.push(c); const send = (o) => c.send(JSON.stringify(o)); send({ op: 10, d: { heartbeat_interval: 200 } }); c.on('message', (raw) => { const m = JSON.parse(raw); if (m.op === 1) send({ op: 11 }); if (m.op === 2) { if (m.d.token !== TOKEN) return c.close(4004); d.identified++; live = send; send({ op: 0, t: 'READY', s: ++seq, d: { session_id: 'abc', resume_gateway_url: `ws://127.0.0.1:${srv.address().port}`, user: { username: 'Crimson Caravan' }, application: { id: APP } } }); } if (m.op === 6) { assert.equal(m.d.session_id, 'abc'); d.resumed++; for (const e of past) if (e.s > m.d.seq) send(e); live = send; send({ op: 0, t: 'RESUMED', s: ++seq, d: {} }); } }); c.on('close', () => { if (live === send) live = null; }); });
  d.send = (e) => { past.push(e); live?.(e); }; // what is missed while away comes after resuming, as the real one does
  let n = 0; const ask = async (type, user, data, locale = 'es-ES') => { const token = `tok${++n}`; d.send({ op: 0, t: 'INTERACTION_CREATE', s: ++seq, d: { id: String(900 + n), token, type, locale, member: { user: { id: user } }, data } }); return until(() => d.answers.get(token), `an answer to ${JSON.stringify(data)}`); }, opts = (o) => Object.entries(o).map(([name, value]) => ({ name, value }));
  return Object.assign(d, { api: `http://127.0.0.1:${srv.address().port}/api`, run: (user, name, o = {}, locale) => ask(2, user, { name, options: opts(o) }, locale), press: (user, custom_id) => ask(3, user, { custom_id }), type: (user, name, field, value) => ask(4, user, { name, options: [{ name: field, value, focused: true }] }), list: () => [...d.messages.values()], stop: () => { for (const c of d.sockets) c.terminate(); ws.close(); srv.close(); srv.closeAllConnections(); } });
}
function start(d, w, dir, more = {}) { const p = spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bot.js')], { env: { PATH: process.env.PATH, CARAVAN_TOKEN: TOKEN, CARAVAN_CHANNEL: CHANNEL, CARAVAN_DISCORD: d.api, CARAVAN_URL: w.url, CARAVAN_DATA: dir, CARAVAN_EVERY: '120', CARAVAN_LOOK: '40', ...more } }); p.out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (x) => { p.out += x; }); return p; }

test('from linking to the last delivery', async () => {
  const w = await war(), d = await discord(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caravan-')); fs.writeFileSync(path.join(dir, 'bot.key'), 'k'.repeat(64)); let p = start(d, w, dir);
  try {
    await until(() => d.commands?.length === COMMANDS.length, 'commands'); assert.deepEqual(d.commands.map((c) => c.name), COMMANDS.map((c) => c.name)); for (const c of d.commands) { assert.match(c.name, /^[a-z_]{1,32}$/); for (const x of [c, ...(c.options ?? [])]) for (const t of [x.description, ...Object.values(x.description_localizations)]) assert.ok(t.length >= 1 && t.length <= 100, t); let free = false; for (const o of c.options ?? []) { assert.ok(!(o.required && free)); free ||= !o.required; } }
    await until(() => fs.existsSync(path.join(dir, 'discord-bot.json')), 'the first look'); assert.match((await d.run(U.Cao, 'depot')).content, /Vincular Discord/); assert.match((await d.run(U.Cao, 'depot', {}, 'en-US')).content, /Link Discord/); assert.match((await d.run(U.Cao, 'link', { code: 'NOPE' })).content, /incorrecto/);
    for (const n of ['Cao', 'Liu', 'Sun']) assert.match((await d.run(U[n], 'link', { code: w.act(n, { type: 'link' }).code })).content, /bienvenida/); const pr = (await d.run(U.Liu, 'profile', { player: U.Cao })).embeds[0]; assert.equal(pr.title, 'Cao Hero'); assert.equal(pr.fields[0].value, '5.000'); assert.match((await d.run(U.Liu, 'profile', { player: '199999999999999999' })).content, /no ha vinculado/); assert.match((await d.run(U.Cao, 'depot')).embeds[0].description, /50 × Iron Plates/);

    // an offer to one player, with suggestions while typing
    const g = await d.type(U.Cao, 'offer', 'give', 'iron'); assert.equal(g.length, 1); const t = await d.type(U.Cao, 'offer', 'want', 'kat'); assert.equal(t[0].value, KATANA); assert.match((await d.run(U.Cao, 'offer', { give: g[0].value, give_amount: 20, want_cats: 1800, to: U.Liu })).content, /oferta n\.º/); const m = await until(() => d.list().find((x) => x.content?.includes('tiene una oferta para ti')), 'the offer'); assert.deepEqual(m.allowed_mentions.users, [U.Liu]); assert.match(m.content, new RegExp(`<@${U.Liu}>`));
    const id = m.components[0].components[0].custom_id; assert.match((await d.press(U.Sun, id)).content, /no existe/); assert.equal(tradeOf(w.ref.w).shipments.size, 0); d.slow = 3; assert.match((await d.press(U.Liu, id)).content, /empaquetando/);
    const j = await until(() => d.list().find((x) => x.content?.includes('el hiver tiene vuestra mercancía')), 'the journey'); assert.equal(j.files.length, 1); assert.deepEqual(new Set(j.allowed_mentions.users), new Set([U.Cao, U.Liu])); await until(() => !m.components.length && m.embeds[0].title === 'Aceptada', 'the offer closes'); const sid = tradeOf(w.ref.w).shipments.keys().next().value, s = tradeOf(w.ref.w).shipments.get(sid);

    // guards, mercenaries and insurance are paid from the depot
    const cats = purseOf(w.ref.w, w.id.Liu).cats; assert.match((await d.press(U.Liu, `guard:${sid}`)).content, /guardia/); assert.match((await d.press(U.Liu, `merc:${sid}`)).content, /mercenario/); assert.match((await d.press(U.Cao, `insure:${sid}`)).content, /Asegurado/); assert.ok(purseOf(w.ref.w, w.id.Liu).cats < cats - 150); assert.equal(s.guard, 1); assert.ok(s.insured); assert.match((await d.press(U.Sun, `guard:${sid}`)).content, /no existe/); await until(() => /🛡️ 1 · ⚔️ 1/.test(JSON.stringify(j.embeds)), 'the escort on the message');

    // he moves, and the message follows him; the bot stops and starts again in the middle
    w.ref.w.rng.chance = () => false; const title = j.embeds[0].title; w.days(22); await until(() => j.embeds[0].title !== title && j.edits > 2, 'the map moves'); assert.match(j.embeds[0].description, /<t:\d+:R>/); const tr = await d.run(U.Cao, 'track'); assert.equal(tr.files.length, 1); p.kill(); await once(p, 'exit'); const before = d.messages.size; p = start(d, w, dir); const edits = j.edits; await until(() => j.edits > edits, 'it goes on with the same message'); assert.equal(d.messages.size, before);
    s.power = 0; s.guard = s.mercenary = 0; s.trap = s.gone + 0.5; w.days(1); await until(() => d.list().some((x) => /asaltaron/.test(x.content ?? '') && /el seguro lo paga/.test(x.content)), 'the robbery'); s.power = 80;
    w.days(400); await until(() => d.list().filter((x) => x.content?.startsWith('✅')).length === 2, 'both deliveries'); await until(() => /Viaje cumplido/.test(j.embeds[0].description), 'the end'); assert.deepEqual(j.components, []); assert.deepEqual(j.attachments, []);

    // a trade route from that trade
    const c = await d.type(U.Cao, 'route', 'trade', ''); assert.equal(c.length, 1); const stop = (await d.type(U.Cao, 'route', 'stop1', ''))[3]; assert.match((await d.run(U.Cao, 'route', { trade: c[0].value, every: 60, journeys: 2, company: 'scarlet', stop1: stop.value })).content, /propuesta/); const r = await until(() => d.list().find((x) => x.content?.includes('propone una ruta')), 'the route'); assert.match(r.embeds[0].description, new RegExp(stop.name)); assert.match((await d.press(U.Cao, r.components[0].components[0].custom_id)).content, /no te corresponde/); assert.match((await d.press(U.Liu, r.components[0].components[0].custom_id)).content, /primera caravana/); w.days(2); await until(() => d.list().some((x) => x.embeds?.[0]?.author?.name === 'Scarlet Haulers' && x.files.length), 'the caravan'); assert.equal((await d.run(U.Liu, 'routes')).embeds.length, 1); assert.match((await d.press(U.Liu, r.components[0].components[0].custom_id.replace('raccept', 'rend'))).content, /queda cerrada/);

    // open offers, odd names, a message somebody deleted, a lost connection, a war server that is away, and a new season
    await d.run(U.Sun, 'offer', { give_cats: 100, want: KATANA }); const open = await until(() => d.list().find((x) => x.embeds?.[0]?.title === 'Oferta'), 'an open offer'); assert.match(open.embeds[0].description, /\\\*Sun\\\* \\@everyone/); assert.equal((await d.run(U.Cao, 'offers')).embeds.length, 1); d.messages.delete(open.id); assert.match((await d.press(U.Sun, open.components[0].components.at(-1).custom_id)).content, /Retirada/); const times = d.resumed; d.sockets.at(-1).terminate(); await until(() => d.resumed > times, 'resumed'); w.ref.down = true; assert.match((await d.run(U.Cao, 'depot')).content, /no responde/); w.ref.down = false; assert.match((await d.run(U.Cao, 'depot')).embeds[0].title, /Cao Hero/);
    const n = createWorld({ seed: 8, startFactions: 3, bots: 0 }); ensureSeason(n, { now: Date.now(), number: 2 }); n.era = { ...n.era, id: 'next' }; w.ref.w = n; await until(() => d.list().some((x) => /temporada nueva/.test(x.content ?? '')), 'a new season'); assert.equal(d.wrong, undefined, d.wrong?.stack); assert.doesNotMatch(p.out, new RegExp(TOKEN)); assert.ok(fs.readFileSync(path.join(dir, 'discord-bot.json'), 'utf8').indexOf(TOKEN) < 0);
  } catch (e) { e.message += `\n${p.out}\n${d.wrong?.stack ?? ''}`; throw e; } finally { p.kill(); d.stop(); w.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('it says what is missing, and does not go on with a wrong token', async () => {
  const w = await war(), d = await discord(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caravan-')), end = async (more) => { const p = start(d, w, dir, more); const [code] = await once(p, 'exit'); return `${code} ${p.out}`; };
  try { assert.match(await end({ CARAVAN_TOKEN: '' }), /^2 .*CARAVAN_TOKEN is missing/s); assert.match(await end({ CARAVAN_CHANNEL: 'general' }), /^2 .*CARAVAN_CHANNEL/s); const o = await end({ CARAVAN_TOKEN: 'other.secret' }); assert.match(o, /^2 .*does not accept/s); assert.doesNotMatch(o, /other\.secret/); } finally { d.stop(); w.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
