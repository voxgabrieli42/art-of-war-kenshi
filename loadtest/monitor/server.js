// Live monitor for the KenshiMP bot swarm: starts/stops runs, parses the swarm's JSON lines,
// and streams metrics + per-faction actions to a web page. Localhost only (it can start processes).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 4041);
const HOST = '127.0.0.1';
const SERVER_PM2 = 'kmp-loadtest-server';
const GAME_PORT = 4050;
const MAX_BOTS = 128; // must not exceed maxPlayers in run/server/server.json
const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.floor(v))) : d);

const S = { status: 'idle', params: null, stats: [], factions: [], events: [], seq: 0, done: null, error: null, startedAt: null };
let child = null;
const clients = new Set();
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const run = (cmd, args, opts = {}) => new Promise((res, rej) => execFile(cmd, args, { cwd: root, timeout: 30000, ...opts }, (e, so, se) => (e ? rej(new Error(se || e.message)) : res(so))));
const push = (type, data) => { const p = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const c of clients) c.write(p); };
const view = () => ({ status: S.status, params: S.params, error: S.error, startedAt: S.startedAt, stats: S.stats.slice(-180), factions: S.factions, done: S.done });

function handleLine(line) {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.type === 'stats') { S.stats.push(m); if (S.stats.length > 600) S.stats.shift(); push('stats', m); }
  else if (m.type === 'factions') { S.factions = m.factions; push('factions', m.factions); }
  else if (m.type === 'event') { const ev = { seq: ++S.seq, ...m }; S.events.push(ev); if (S.events.length > 800) S.events.shift(); push('event', ev); }
  else if (m.type === 'done') { S.done = m; push('done', m); }
}

async function start(p) {
  if (child || S.status === 'preparing') throw new Error('a run is already in progress');
  const factions = clamp(p.factions, 1, 16, 8), members = clamp(p.members, 1, 30, 8);
  if (factions * members > MAX_BOTS) throw new Error(`factions x members must be at most ${MAX_BOTS}`);
  const params = { factions, members, squad: clamp(p.squad, 1, 10, 3), duration: clamp(p.duration, 5, 300, 60), churn: Math.max(0, Math.min(0.5, Number(p.churn) || 0)), fresh: p.fresh !== false, seed: clamp(p.seed, 1, 1e6, 1) };
  Object.assign(S, { status: 'preparing', params, stats: [], factions: [], events: [], done: null, error: null, startedAt: Date.now() });
  push('reset', view());
  try {
    if (params.fresh) { // wipe the server's saved world so stale entities do not skew results
      await run('pm2', ['stop', SERVER_PM2]).catch(() => {});
      for (const f of ['world.kmpsave', 'world.kmpsave.bak', 'world.kmpsave.tmp']) fs.rmSync(path.join(root, 'run/server', f), { force: true });
      await run('pm2', ['start', SERVER_PM2]);
      await new Promise((r) => setTimeout(r, 1500));
    }
    const roster = await run('node', ['tools/make-roster.mjs', `--factions=${factions}`, `--members=${members}`, `--squad=${params.squad}`, `--seed=${params.seed}`], { maxBuffer: 4e6 });
    fs.writeFileSync(path.join(root, 'run/roster-live.json'), roster);
  } catch (e) { S.status = 'idle'; S.error = `setup failed: ${e.message}`; push('reset', view()); throw e; }
  child = spawn(path.join(root, 'bin/kenshimp-swarm'), ['--roster', 'run/roster-live.json', '--port', String(GAME_PORT), '--duration', String(params.duration), '--ramp', '25', '--churn', String(params.churn)], { cwd: root });
  S.status = 'running';
  let buf = '';
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  child.stderr.on('data', (d) => { S.error = String(d).slice(0, 300); });
  child.on('close', (code) => { child = null; S.status = S.done ? 'done' : 'idle'; if (code && !S.done) S.error = S.error || `swarm exited with code ${code}`; push('reset', view()); });
  push('reset', view());
}

const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };

const server = http.createServer((req, res) => {
  if (!LOCAL.test(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden host'); }
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(fs.readFileSync(path.join(root, 'monitor/index.html'))); }
  if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, { ...view(), events: S.events.slice(-400), maxBots: MAX_BOTS });
  if (req.method === 'GET' && url.pathname === '/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': hello\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (req.method === 'POST' && (url.pathname === '/api/run' || url.pathname === '/api/stop')) {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    let body = ''; req.on('data', (d) => { body += d; if (body.length > 2048) req.destroy(); });
    req.on('end', async () => {
      if (url.pathname === '/api/stop') { if (child) child.kill('SIGTERM'); return json(res, 200, { ok: true }); }
      let p; try { p = JSON.parse(body || '{}'); } catch { return json(res, 400, { error: 'bad json' }); }
      try { await start(p); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { error: e.message }); }
    });
    return;
  }
  res.writeHead(404); res.end('not found');
});
process.on('SIGTERM', () => { if (child) child.kill('SIGTERM'); process.exit(0); });
server.listen(PORT, HOST, () => console.log(`swarm monitor on http://${HOST}:${PORT}`));
