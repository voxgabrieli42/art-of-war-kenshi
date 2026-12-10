import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { proofFor } from '../src/bridge.js';

// Runs the REAL server process and the REAL calibration tool. A simulated game server plays in a world whose
// true extent (x ±60000, z ±45000) is deliberately different from the built-in candidate, and the tool must find it.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTTP = 4046, BRIDGE = 4047;
const tool = (...args) => spawnSync(process.execPath, [path.join(root, 'tools', 'calibrate-map.js'), '--url', `http://127.0.0.1:${HTTP}`, ...args], { encoding: 'utf8' });
// Once more if it fails: a connection kept open from an earlier request can be closed by the server (after 5 s idle) just as it is used again.
const get = async (p) => { for (let i = 0; ; i++) try { return await (await fetch(`http://127.0.0.1:${HTTP}${p}`)).json(); } catch (e) { if (i) throw e; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startServer(dir, fresh) {
  const p = spawn(process.execPath, [path.join(root, 'src', 'server.js')], { env: { ...process.env, PORT: String(HTTP), BRIDGE_PORT: String(BRIDGE), DATA_DIR: dir, BOTS: '0', SPEED: '1', AUTOSAVE_MS: '100000', ...(fresh ? { FRESH: '1' } : {}) } });
  let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  return new Promise((resolve, reject) => { const t = setInterval(() => { if (/bridge listening/.test(out)) { clearInterval(t); resolve(p); } }, 50); setTimeout(() => { clearInterval(t); reject(new Error('server did not start:\n' + out)); }, 8000); });
}
const stop = (p) => new Promise((r) => { p.once('close', r); p.kill('SIGTERM'); });

function gameClient(keyFile) {
  const key = fs.readFileSync(keyFile, 'utf8').trim(); const sock = net.connect(BRIDGE, '127.0.0.1'); sock.setEncoding('utf8');
  const got = []; let buf = '';
  sock.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); got.push(m); if (m.t === 'hello') sock.write(JSON.stringify({ t: 'auth', v: 1, id: 'calib-game', proof: proofFor(key, m.nonce, 'calib-game') }) + '\n'); } });
  return { sock, got, send: (o) => sock.write(JSON.stringify(o) + '\n') };
}

test('calibration: the tool finds a world that differs from the candidate, applies it live, and it survives a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calib-')); let srv = await startServer(dir, true); let c;
  try {
    // With nobody having played, the tool must refuse to guess.
    const none = tool(); assert.notEqual(none.status, 0); assert.match(none.stderr, /No suggestion yet: need at least/);
    const before = await get('/api/bridge'); assert.equal(before.map.calibrated, false); assert.equal(before.map.maxX, 147456, 'it starts on the unverified candidate');

    c = gameClient(path.join(dir, 'bridge.key')); await sleep(400); assert.ok(c.got.some((m) => m.t === 'ready'), 'the simulated game server authenticated');
    c.send({ t: 'player_join', uid: 'walker', name: 'Walker', x: 0, z: 0 });
    // The player roams a 40 x 40 grid across the true world, plus one glitchy teleport far away.
    const list = []; for (let i = 0; i <= 40; i++) for (let k = 0; k <= 40; k++) list.push({ uid: 'walker', x: -60000 + i * 3000, z: -45000 + k * 2250 });
    list.push({ uid: 'walker', x: 9_000_000, z: -9_000_000 });
    for (let i = 0; i < list.length; i += 200) c.send({ t: 'positions', list: list.slice(i, i + 200) });
    await sleep(800);

    const report = tool(); assert.equal(report.status, 0, report.stderr + report.stdout);
    assert.match(report.stdout, /position samples seen: \d{3,}/); assert.match(report.stdout, /NOT calibrated: an unverified candidate/);
    assert.match(report.stdout, /suggested setting:\s+BRIDGE_MAP=-6\d{4},6\d{4},-4\d{4},4\d{4}/, report.stdout);
    assert.match(report.stdout, /area visited: (9\d|100)/, 'the walk covered the box'); assert.doesNotMatch(report.stdout, /too small/i, 'the real world is smaller than the candidate, so the candidate is not too small');
    assert.match(report.stdout, /used \d+% of its width/, 'it tells you how much of the candidate was actually used');

    c.got.length = 0; const applied = tool('--apply'); assert.equal(applied.status, 0, applied.stderr); assert.match(applied.stdout, /applied: x -6\d{4} \.\. 6\d{4}/);
    const after = await get('/api/bridge'); assert.equal(after.map.calibrated, true); assert.ok(Math.abs(after.map.maxX - 61800) < 2500 && Math.abs(after.map.minZ + 46350) < 2500, JSON.stringify(after.map));
    await sleep(300); const gotMap = c.got.find((m) => m.t === 'map'), gotSnap = c.got.find((m) => m.t === 'snapshot');
    assert.ok(gotMap && gotMap.map.calibrated, 'the connected game server was sent the new map'); assert.ok(gotSnap, 'and a fresh snapshot in the new coordinates');
    const xs = gotSnap.sites.map((s) => s.x); assert.ok(Math.min(...xs) >= after.map.minX - 1 && Math.max(...xs) <= after.map.maxX + 1 && Math.max(...xs) > 40000, 'places now span the new, smaller world');
    c.sock.destroy(); await stop(srv);

    srv = await startServer(dir, false); const kept = await get('/api/bridge'); assert.equal(kept.map.calibrated, true, 'the calibrated map survived the restart'); assert.deepEqual([kept.map.minX, kept.map.maxX], [after.map.minX, after.map.maxX]);
  } finally { c?.sock.destroy(); await stop(srv); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('calibration: the tool rejects bad input and flags a candidate that is too small', async () => {
  const bad = spawnSync(process.execPath, [path.join(root, 'tools', 'calibrate-map.js'), '--set', '5,1,0,9'], { encoding: 'utf8' }); assert.notEqual(bad.status, 0); assert.match(bad.stderr, /minX < maxX/);
  assert.notEqual(spawnSync(process.execPath, [path.join(root, 'tools', 'calibrate-map.js'), '--set', 'a,b'], { encoding: 'utf8' }).status, 0);
  const off = spawnSync(process.execPath, [path.join(root, 'tools', 'calibrate-map.js'), '--points', '-200000,0;200000,10;0,-200000;0,200000;5,5;6,6'], { encoding: 'utf8' });
  assert.equal(off.status, 0, off.stderr); assert.match(off.stdout, /BRIDGE_MAP=-2\d{5},2\d{5},-2\d{5},2\d{5}/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'calib2-')); const srv = await startServer(dir, true);
  try {
    const c = gameClient(path.join(dir, 'bridge.key')); await sleep(400); c.send({ t: 'player_join', uid: 'far', name: 'Far', x: 0, z: 0 });
    const list = []; for (let i = 0; i < 300; i++) list.push({ uid: 'far', x: -250000 + (i % 20) * 25000, z: -250000 + Math.floor(i / 20) * 33000 });
    for (let i = 0; i < list.length; i += 200) c.send({ t: 'positions', list: list.slice(i, i + 200) }); await sleep(700); c.sock.destroy();
    const r = tool(); assert.match(r.stdout, /current map is TOO SMALL/, 'players went beyond the candidate: it must say so');
    for (const dir of ['west', 'east', 'north', 'south']) assert.match(r.stdout, new RegExp(`went ${dir} of the current map by \\d+`), `it must report the overshoot to the ${dir}`);
    const applied = tool('--apply'); assert.equal(applied.status, 0, 'a map with good coverage applies normally');
  } finally { await stop(srv); fs.rmSync(dir, { recursive: true, force: true }); }
});
