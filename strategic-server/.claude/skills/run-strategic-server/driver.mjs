#!/usr/bin/env node
// Driver for strategic-server: start/stop a throwaway instance, smoke its HTTP surfaces, screenshot the dashboard,
// and play the war table end to end as a fake game server + player. Run from strategic-server/:
//   node .claude/skills/run-strategic-server/driver.mjs start|status|smoke|shot|table|logs|stop
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const UNIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RUN = process.env.AOW_RUN_DIR || path.join(process.env.CLAUDE_JOB_DIR ? path.join(process.env.CLAUDE_JOB_DIR, 'tmp') : os.tmpdir(), 'aow-run');
const PORT = Number(process.env.AOW_PORT || 4046), MAP_PORT = Number(process.env.AOW_MAP_PORT || 4047), BRIDGE_PORT = Number(process.env.AOW_BRIDGE_PORT || 4048);
const DATA = path.join(RUN, 'data'), PIDF = path.join(RUN, 'server.pid'), LOG = path.join(RUN, 'server.log'), SHOTS = path.join(RUN, 'shots');
const BASE = `http://127.0.0.1:${PORT}`, MAP = `http://127.0.0.1:${MAP_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pidNow = () => { try { const p = Number(fs.readFileSync(PIDF, 'utf8')); return alive(p) ? p : null; } catch { return null; } };
const busy = (port) => new Promise((ok) => { const s = net.connect(port, '127.0.0.1'); s.once('connect', () => { s.destroy(); ok(true); }); s.once('error', () => ok(false)); });
const get = async (url, opts) => { const r = await fetch(url, { signal: AbortSignal.timeout(15000), ...opts }); return { status: r.status, type: r.headers.get('content-type') || '', text: await r.text() }; };

async function start() {
  if (pidNow()) return console.log(`already running (pid ${pidNow()}) on ${BASE}`);
  for (const p of [PORT, MAP_PORT, BRIDGE_PORT]) if (await busy(p)) { console.error(`port ${p} is taken by another process; set AOW_PORT / AOW_MAP_PORT / AOW_BRIDGE_PORT`); process.exit(1); }
  if (!fs.existsSync(path.join(UNIT, 'public/dist/livemap.js'))) console.warn('public/dist is missing: run `npm run build` first or the live map panel stays empty');
  fs.rmSync(DATA, { recursive: true, force: true }); fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
  const out = fs.openSync(LOG, 'w');
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: UNIT, detached: true, stdio: ['ignore', out, out],
    env: { ...process.env, PORT: String(PORT), MAP_PORT: String(MAP_PORT), BRIDGE_PORT: String(BRIDGE_PORT), DATA_DIR: DATA, FRESH: '1', SPEED: process.env.SPEED || '20', BOTS: process.env.BOTS || '12' },
  });
  child.unref(); fs.writeFileSync(PIDF, String(child.pid));
  for (let i = 0; i < 60; i++) {
    if (!alive(child.pid)) { console.error(`server exited; log:\n${fs.readFileSync(LOG, 'utf8')}`); process.exit(1); }
    try { if ((await get(`${BASE}/api/state`)).status === 200) return console.log(`ready: dashboard ${BASE}  map API ${MAP}  bridge 127.0.0.1:${BRIDGE_PORT}  (pid ${child.pid}, data ${DATA}, log ${LOG})`); } catch { /* not yet */ }
    await sleep(500);
  }
  console.error('server did not answer within 30 s'); process.exit(1);
}

async function stop() {
  const p = pidNow(); if (!p) return console.log('not running');
  process.kill(p, 'SIGTERM'); for (let i = 0; i < 20 && alive(p); i++) await sleep(250);
  if (alive(p)) process.kill(p, 'SIGKILL');
  fs.rmSync(PIDF, { force: true }); console.log(`stopped pid ${p}`);
}

async function smoke() {
  const checks = [
    ['dashboard html', `${BASE}/`, (r) => r.status === 200 && r.text.includes('livemap')],
    ['sim state', `${BASE}/api/state`, (r) => r.status === 200 && JSON.parse(r.text).snapshot.factions.length > 0],
    ['live feed', `${BASE}/api/feed`, (r) => r.status === 200 && Array.isArray(JSON.parse(r.text).events)],
    ['bundle', `${BASE}/dist/livemap.js`, (r) => r.status === 200 && r.type.startsWith('text/javascript')],
    ['maplibre worker', `${BASE}/dist/maplibre-gl-worker.mjs`, (r) => r.status === 200 && r.type.startsWith('text/javascript')],
    ['dist traversal blocked', `${BASE}/dist/%2e%2e/src/server.js`, (r) => r.status === 404],
    ['battlemap proxy status', `${BASE}/api/battlemap/status`, (r) => r.status === 200 && 'enabled' in JSON.parse(r.text)],
    ['frontline dates (GitHub)', `${BASE}/api/frontline/dates`, (r) => r.status === 200 && JSON.parse(r.text).dates.length > 0],
    ['frontline latest day', `${BASE}/api/frontline`, (r) => r.status === 200 && JSON.parse(r.text).features[0].geometry.type === 'MultiPolygon'],
    ['map API /v1/map', `${MAP}/v1/map`, (r) => r.status === 200 && JSON.parse(r.text).day >= 0],
    ['map API /v1/factions', `${MAP}/v1/factions`, (r) => r.status === 200 && JSON.parse(r.text).factions.length > 0],
    ['war table needs a key', `${MAP}/v1/table?name=nobody`, (r) => r.status >= 400 && r.status < 500],
  ];
  let bad = 0;
  for (const [name, url, ok] of checks) {
    let r, pass = false; try { r = await get(url); pass = ok(r); } catch (e) { r = { status: e.message }; }
    if (!pass) bad++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(26)} ${r.status}`);
  }
  if (bad) { console.error(`${bad} check(s) failed`); process.exit(1); }
}

async function shot(page = '/', name = 'dashboard') {
  const { chromium } = await import('playwright');
  // MapLibre 6 needs WebGL2; the headless shell only has it through SwiftShader.
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const tab = await browser.newPage({ viewport: { width: 1400, height: 1150 } });
  const errors = [];
  tab.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  tab.on('pageerror', (e) => errors.push(String(e)));
  await tab.goto(BASE + page, { waitUntil: 'domcontentloaded' });
  await tab.waitForSelector('#map circle', { timeout: 20000 });
  await tab.waitForSelector('#livemap canvas', { timeout: 20000 });
  await tab.waitForFunction(() => document.querySelector('.bm-date')?.textContent, null, { timeout: 30000 }).catch(() => errors.push('front-line slider never filled'));
  await tab.waitForTimeout(Number(process.env.SHOT_WAIT_MS || 4000)); // let tiles and the front line draw
  const info = await tab.evaluate(() => ({ day: document.getElementById('s-tick')?.textContent, nations: document.getElementById('s-fac')?.textContent, liveStatus: document.getElementById('livemap-status')?.textContent, frontDay: document.querySelector('.bm-date')?.textContent, webgl2: !!document.createElement('canvas').getContext('webgl2') }));
  fs.mkdirSync(SHOTS, { recursive: true });
  const full = path.join(SHOTS, `${name}.png`), map = path.join(SHOTS, `${name}-livemap.png`);
  await tab.screenshot({ path: full, fullPage: true });
  await tab.locator('#livemap').screenshot({ path: map });
  await browser.close();
  console.log(JSON.stringify({ ...info, screenshots: [full, map], consoleErrors: errors }, null, 2));
}

// A fake game server over the bridge, one player in it, and the war table over the map API.
async function table() {
  const { proofFor } = await import(path.join(UNIT, 'src/bridge.js'));
  const key = fs.readFileSync(path.join(DATA, 'bridge.key'), 'utf8').trim();
  const sock = net.connect(BRIDGE_PORT, '127.0.0.1'); sock.setEncoding('utf8');
  let buf = '', nextId = 1; const pending = new Map(); let ready;
  const readyP = new Promise((r) => { ready = r; });
  const send = (o) => sock.write(JSON.stringify(o) + '\n');
  const ask = (o) => new Promise((res) => { const id = nextId++; pending.set(id, res); send({ ...o, id }); });
  sock.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line);
    if (m.t === 'hello') send({ t: 'auth', v: 1, id: 'driver-game', proof: proofFor(key, m.nonce, 'driver-game') });
    else if (m.t === 'ready') ready(m);
    else if (m.id != null && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } } });
  await Promise.race([readyP, sleep(10000).then(() => { throw new Error('bridge never sent ready'); })]);
  const tokFile = path.join(RUN, 'driver.token'); // the first key to play a name owns it, so reuse it across runs
  if (!fs.existsSync(tokFile)) fs.writeFileSync(tokFile, crypto.randomBytes(32).toString('hex'));
  const name = 'Driver', token = fs.readFileSync(tokFile, 'utf8').trim(), auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
  const j = await ask({ t: 'player_join', uid: `kmp:${name}`, name, x: 0, z: 0 });
  if (j.error) throw new Error(`player_join: ${j.error}`);
  const post = async (p, body) => { const r = await fetch(MAP + p, { method: 'POST', headers: auth, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  // Play a character in a nation that has an army in the field (its tent carries a war table). /v1/map lists armies in assets[].kind === 'army'.
  const map = JSON.parse((await get(`${MAP}/v1/map`)).text);
  const armyNations = [...new Set(map.assets.filter((a) => a.kind === 'army').map((a) => a.faction))];
  if (!armyNations.length) { sock.end(); console.log('no army in the field yet: let the sim run a few seconds and try again'); process.exit(3); }
  const me = JSON.parse((await get(`${MAP}/v1/me?name=${name}`, { headers: auth })).text);
  const fid = (c) => (c.faction && typeof c.faction === 'object' ? c.faction.id : c.faction);
  let joined = null;
  const known = (me.characters ?? []).find((c) => armyNations.includes(fid(c)));
  if (known && (await post('/v1/play', { name, character: known.id, faction: { choice: 'keep' } })).status === 200) joined = { id: fid(known), char: known.id };
  for (const id of armyNations) {
    if (joined) break;
    const r = await post('/v1/play', { name, newName: `Driver Scout ${(me.characters ?? []).length + 1}`, faction: { choice: 'join', id } });
    if (r.status === 200) joined = { id, char: r.body.character.id }; else console.log(`nation ${id} refused: ${r.body.code ?? r.status} ${r.body.error ?? ''}`);
  }
  if (!joined) throw new Error('no nation with an army took the player');
  const list = JSON.parse((await get(`${MAP}/v1/table?name=${name}`, { headers: auth })).text);
  console.log(`joined nation ${joined.id}; tables open to the player: ${list.tables?.length ?? 0}`);
  const t = list.tables?.[0];
  if (!t) { sock.end(); console.log('no army in the field yet: let the sim run (SPEED) and try again'); process.exit(3); }
  let v = await post('/v1/table', { name, army: t.army, edit: { op: 'add', kind: 'squad', at: [500, 500], label: 'driver squad' } }); console.log('add squad      ', v.status, v.body.markers?.length);
  v = await post('/v1/table', { name, army: t.army, edit: { op: 'add', kind: 'front', side: 'enemy', path: [[450, 400], [520, 420], [600, 470]] } }); console.log('add enemy line ', v.status, v.body.markers?.length);
  const id = v.body.markers.find((m) => m.kind === 'squad').id;
  v = await post('/v1/table', { name, army: t.army, edit: { op: 'move', id, at: [510, 505] } }); console.log('move squad     ', v.status, JSON.stringify(v.body.markers.find((m) => m.id === id).at));
  v = await post('/v1/table', { name, army: t.army, edit: { op: 'add', kind: 'dragon', at: [1, 1] } }); console.log('bad kind       ', v.status, v.body.code);
  const view = JSON.parse((await get(`${MAP}/v1/table?name=${name}&army=${t.army}`, { headers: auth })).text);
  console.log(JSON.stringify({ army: view.army, rev: view.rev, nations: view.nations, markers: view.markers.map(({ id: i, kind, side, at, path: p, label }) => ({ id: i, kind, side, at, path: p, label })) }, null, 2));
  const pub = (await get(`${MAP}/v1/map`)).text; console.log('public map leaks the table:', pub.includes('driver squad'));
  sock.end();
}

const [cmd, ...rest] = process.argv.slice(2);
const cmds = { start, stop, smoke, table, shot: () => shot(rest[0], rest[1]), status: async () => console.log(pidNow() ? `running pid ${pidNow()} on ${BASE} (data ${DATA})` : 'not running'), logs: async () => process.stdout.write(fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : 'no log\n') };
if (!cmds[cmd]) { console.error('usage: driver.mjs start|status|smoke|shot [path] [name]|table|logs|stop'); process.exit(2); }
cmds[cmd]().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
