import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createWorld } from '../src/sim.js';
import { Bridge, loadOrCreateKey } from '../src/bridge.js';
import { startBridgeServer } from '../src/bridge-tcp.js';

// The plugin is C++, so prove a separately written C++ client really speaks the protocol: it must compute the same
// HMAC as the server and exchange real messages over a real socket. Skipped where no compiler or JSON header exists.
const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, '..', 'clients', 'cpp', 'bridge_demo.cpp');
const jsonDir = path.join(here, '..', '..', 'loadtest', 'vendor', 'json', 'include');
const haveCompiler = spawnSync('g++', ['--version']).status === 0 && fs.existsSync(path.join(jsonDir, 'nlohmann', 'json.hpp'));

let exe = null, dir = null;
function build() {
  if (exe) return exe;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aow-cpp-'));
  const out = path.join(dir, 'bridge_demo');
  const r = spawnSync('g++', ['-std=c++17', '-O1', '-I', jsonDir, '-I', path.dirname(src), src, '-o', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, `the C++ client must compile:\n${r.stderr}`);
  return (exe = out);
}
const runClient = (args, ms = 20000) => new Promise((resolve) => {
  const p = spawn(exe, args); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const t = setTimeout(() => p.kill(), ms); p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
});

test('C++ client: SHA-256 and HMAC match the published test vectors', { skip: !haveCompiler && 'no g++ or JSON header available' }, () => {
  build();
  const r = spawnSync(exe, ['--selftest'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /all self-tests passed/); assert.equal((r.stdout.match(/^ok /gm) || []).length, 7);
});

test('C++ client: authenticates, joins a player and walks the map over real TCP', { skip: !haveCompiler && 'no g++ or JSON header available' }, async () => {
  build();
  const w = createWorld({ seed: 4, bots: 0 }); const keyFile = path.join(dir, 'bridge.key'); const key = loadOrCreateKey(keyFile);
  const b = new Bridge({ getWorld: () => w, key }); b.tick();
  const srv = startBridgeServer(b, { host: '127.0.0.1', port: 0 }); await new Promise((r) => srv.once('listening', r));
  try {
    const r = await runClient(['127.0.0.1', String(srv.address().port), keyFile, '3']);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`);
    assert.match(r.out, /authenticated: day \d+/); assert.match(r.out, /snapshot: 120 places/); assert.match(r.out, /joined as Cpp Visitor/); assert.match(r.out, /entered .+ \(/);
    assert.ok(w.accounts.has('cpp:player1'), 'the server created the account');
    // A wrong key must be refused: the proofs would not match.
    const bad = path.join(dir, 'wrong.key'); fs.writeFileSync(bad, 'cd'.repeat(32) + '\n');
    const r2 = await runClient(['127.0.0.1', String(srv.address().port), bad, '2']);
    assert.notEqual(r2.code, 0); assert.match(r2.err, /authentication failed: auth_failed/);
  } finally { srv.close(); }
});

// ── The module a game server embeds, and the chat commands players type ──
const cppDir = path.dirname(src);
function buildExtra(name, file, threads = false) {
  const out = path.join(dir, name);
  const r = spawnSync('g++', ['-std=c++17', '-O1', '-Wall', '-Wextra', ...(threads ? ['-pthread'] : []), '-I', jsonDir, '-I', cppDir, path.join(cppDir, file), '-o', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${file} must compile cleanly:\n${r.stderr}`);
  return out;
}
const runBin = (bin, args, ms = 30000) => new Promise((resolve) => {
  const p = spawn(bin, args); let out = '', err = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  const t = setTimeout(() => p.kill(), ms); p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
});

test('chat commands: /aow parsing and reply wording behave as specified', { skip: !haveCompiler && 'no g++ or JSON header available' }, async () => {
  build(); const bin = buildExtra('chat_test', 'chat_test.cpp'); const r = await runBin(bin, []);
  assert.equal(r.code, 0, r.out); assert.match(r.out, /all chat tests passed/);
});

test('game bridge module: never blocks or slows the game loop when the strategic server is unreachable', { skip: !haveCompiler && 'no g++ or JSON header available' }, async () => {
  build(); const bin = buildExtra('game_bridge_test', 'game_bridge_test.cpp', true);
  const r = await runBin(bin, ['unreachable', '1']); // port 1: nothing listens there
  assert.equal(r.code, 0, r.out); assert.match(r.out, /all unreachable-server tests passed/); assert.equal((r.out.match(/^ok:/gm) || []).length, 6);
});

test('game bridge module: joins, requests, batched positions and leaving work against a real bridge', { skip: !haveCompiler && 'no g++ or JSON header available' }, async () => {
  build(); const bin = buildExtra('game_bridge_test', 'game_bridge_test.cpp', true);
  const w = createWorld({ seed: 5, bots: 0 }); const keyFile = path.join(dir, 'gb.key'); const key = loadOrCreateKey(keyFile);
  const b = new Bridge({ getWorld: () => w, key }); b.tick(); const srv = startBridgeServer(b, { host: '127.0.0.1', port: 0 }); await new Promise((r) => srv.once('listening', r));
  const timer = setInterval(() => b.tick(), 50);
  try {
    const r = await runBin(bin, ['live', '127.0.0.1', String(srv.address().port), keyFile]);
    assert.equal(r.code, 0, `${r.out}\n${r.err}`); assert.match(r.out, /all live-bridge tests passed/); assert.equal((r.out.match(/^ok:/gm) || []).length, 5);
  } finally { clearInterval(timer); srv.close(); }
});

test.after(() => { if (dir) fs.rmSync(dir, { recursive: true, force: true }); });
