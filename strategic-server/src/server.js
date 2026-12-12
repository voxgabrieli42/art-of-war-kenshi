import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorld, step, snapshot, courtOf, issueOrder } from './sim.js';
import { saveToFile, loadFromFile } from './persist.js';
import { Bridge, loadOrCreateKey, markEveryoneOffline, parseMap, normalizeMap, suggestMap, DEFAULT_MAP, cleanOrder } from './bridge.js';
import { startBridgeServer } from './bridge-tcp.js';
import { startMapServer } from './mapapi.js';
import { Caravan } from './caravan.js';
import { botDoor } from './botdoor.js';
import { Players, discordFrom, ensureSeason, carryPlayers, announceEnd, SEASON_DAYS } from './players.js';
import DiscordIntegration from './discord.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4040);
const HOST = process.env.HOST || '127.0.0.1'; // localhost only: the dashboard has controls and no auth
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const cfg = { seed: Number(process.env.SEED || 1), sites: 120, bots: Number(process.env.BOTS || 12), startFactions: 6 };
const SAVE_FILE = path.join(process.env.DATA_DIR || path.join(here, '..', 'data'), 'world.json');
const state = { paused: false, speed: Number(process.env.SPEED || 6), carry: 0, lastSeq: 0, savedAt: null, saveBytes: 0, resumed: false, saveError: null };
let world = null;
if (process.env.FRESH !== '1') {
  try { world = loadFromFile(SAVE_FILE); if (world) { state.resumed = true; cfg.seed = world.seed; console.log(`resumed saved world at day ${world.tick}`); } }
  catch (e) { // keep the unreadable file for inspection rather than overwriting it
    const bad = `${SAVE_FILE}.corrupt-${Date.now()}`; try { fs.renameSync(SAVE_FILE, bad); } catch { /* ignore */ }
    console.error(`saved world unreadable (${e.message}); moved to ${bad}; starting a fresh world`);
  }
}
world ||= createWorld(cfg);
// A season: the world keeps everything until it ends, then it is archived and a new one begins. SEASON_DAYS are real days.
const seasonDays = process.env.SEASON_DAYS ? Number(process.env.SEASON_DAYS) : null;
if (seasonDays != null && !(seasonDays > 0 && seasonDays <= 3650)) { console.error('SEASON_DAYS must be a number of days between 0 and 3650'); process.exit(2); }
ensureSeason(world, { days: seasonDays });
console.log(`season ${world.era.n} ends ${new Date(world.era.end).toISOString()}`);
if (state.resumed) markEveryoneOffline(world); // no game server is connected yet after a restart

// Discord integration: webhooks, Rich Presence, Three-Kingdoms Pipeline
const discord = new DiscordIntegration({
  webhookUrl: process.env.DISCORD_WEBHOOK_URL,
  botToken: process.env.DISCORD_BOT_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID,
  threeKingdomsEnabled: process.env.THREE_KINGDOMS_ENABLED !== '0',
  threeKingdomsEndpoint: process.env.THREE_KINGDOMS_ENDPOINT || 'http://localhost:5000'
});
await discord.init();

// The bridge to the Kenshi game server. Local-only unless BRIDGE_HOST says otherwise; every connection must prove
// it knows the shared key (data/bridge.key), so exposing it on a private network such as a tailnet is reasonable.
const BRIDGE_HOST = process.env.BRIDGE_HOST || '127.0.0.1', BRIDGE_PORT = Number(process.env.BRIDGE_PORT || 4042);
let bridge = null;
if (process.env.BRIDGE !== '0') {
  const keyFile = path.join(path.dirname(SAVE_FILE), 'bridge.key');
  // The map bounds: BRIDGE_MAP wins; otherwise a map applied earlier through tools/calibrate-map.js; otherwise the uncalibrated candidate.
  const mapFile = path.join(path.dirname(SAVE_FILE), 'bridge-map.json');
  let map = DEFAULT_MAP;
  if (process.env.BRIDGE_MAP) map = parseMap(process.env.BRIDGE_MAP);
  else if (fs.existsSync(mapFile)) { try { map = normalizeMap(JSON.parse(fs.readFileSync(mapFile, 'utf8'))); } catch (e) { console.error(`ignoring ${mapFile}: ${e.message}`); } }
  bridge = new Bridge({ getWorld: () => world, key: loadOrCreateKey(keyFile), map });
  bridge.mapFile = mapFile;
  startBridgeServer(bridge, { host: BRIDGE_HOST, port: BRIDGE_PORT }).on('listening', () => console.log(`bridge listening on ${BRIDGE_HOST}:${BRIDGE_PORT} (shared key: ${keyFile})`));
}
const players = bridge ? new Players({ getWorld: () => world, bridge, discord: discordFrom(path.join(path.dirname(SAVE_FILE), 'discord.json')) }) : null;
const caravan = players ? new Caravan({ getWorld: () => world, bridge, players, speed: () => (state.paused ? 0 : state.speed) }) : null;
// Crimson Caravan's Discord bot (discord-bot/) comes in here, with its own key (data/bot.key).
const bot = caravan ? botDoor({ caravan, getWorld: () => world, key: loadOrCreateKey(path.join(path.dirname(SAVE_FILE), 'bot.key')) }) : null;
// The live map (/v1/...) that the in-game Battle Map reads. MAP_API=0 turns it off; MAP_HOST exposes it to players.
if (process.env.MAP_API !== '0') {
  const host = process.env.MAP_HOST || '127.0.0.1', port = Number(process.env.MAP_PORT || 4043);
  startMapServer({ getWorld: () => world, players, caravan, getOptions: () => ({ map: bridge?.map ?? null, speed: state.paused ? 0 : state.speed }), host, port })
    .on('listening', () => console.log(`live map API on http://${host}:${port}/v1/map`))
    .on('error', (e) => console.error(`live map API unavailable: ${e.message}`)); // the war goes on without it
}
function save() {
  try { state.saveBytes = saveToFile(world, SAVE_FILE); state.savedAt = Date.now(); state.saveError = null; return true; }
  catch (e) { state.saveError = e.message; console.error('save failed:', e.message); return false; }
}
// Archive this world, then begin the next season. Nothing is lost if the archive cannot be written: the season just goes on.
// With WIPE_EXIT=1 the process ends with status 75 so that whoever runs it (play.sh) can restart the game server with an empty world too.
let wipeFailedAt = 0;
function wipe(seed = (Math.random() * 2 ** 32) >>> 0) {
  const file = path.join(path.dirname(SAVE_FILE), 'archive', `season-${world.era.n}-${world.era.id}.json`);
  try { saveToFile(world, file); } catch (e) { wipeFailedAt = Date.now(); console.error(`season not ended, the archive failed: ${e.message}`); return false; }
  cfg.seed = seed; world = carryPlayers(world, createWorld(cfg), { days: seasonDays ?? SEASON_DAYS });
  state.lastSeq = 0; state.carry = 0; state.resumed = false; const saved = save();
  console.log(`season ${world.era.n} begins; the last one is in ${file}`);
  if (process.env.WIPE_EXIT === '1' && saved) setTimeout(() => process.exit(75), 200);
  return true;
}
const clients = new Set();

const html = () => fs.readFileSync(path.join(here, '..', 'public', 'index.html'));
const json = (res, code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); };

function chronicles() {
  return [...world.chronicle.values()].map((c) => {
    const counts = {};
    for (const e of c.events) counts[e.category] = (counts[e.category] || 0) + 1;
    return { id: c.id, name: c.name, leader: c.leader, archetype: c.archetype, kind: c.kind, born: c.born, died: c.died, cause: c.cause, parent: c.parent, counts };
  });
}
const meta = () => ({ bridge: bridge ? { host: BRIDGE_HOST, port: BRIDGE_PORT, ...bridge.status() } : null, paused: state.paused, speed: state.speed, seed: cfg.seed, season: world.era, bots: cfg.bots, savedAt: state.savedAt, saveBytes: state.saveBytes, resumed: state.resumed, saveError: state.saveError });

function broadcast() {
  if (!clients.size) { state.lastSeq = world.seq; return; }
  const events = world.events.filter((e) => e.seq > state.lastSeq);

  // Process Discord webhooks for critical events
  discord.processWorldEvents(world, state.lastSeq);

  state.lastSeq = world.seq;
  const payload = `event: tick\ndata: ${JSON.stringify({ meta: meta(), snapshot: snapshot(world), events })}\n\n`;
  for (const c of clients) c.write(payload);
}

setInterval(() => {
  if (!state.paused) {
    state.carry += state.speed / 4; // loop runs 4x per second
    const n = Math.floor(state.carry);
    state.carry -= n;
    for (let i = 0; i < n; i++) step(world);
  }
  announceEnd(world);
  if (Date.now() >= world.era.end && Date.now() - wipeFailedAt > 60000) wipe();
  bridge?.tick(); // relay what changed to the game servers, and drop dead connections
  broadcast();
}, 250);

setInterval(save, Number(process.env.AUTOSAVE_MS || 30000)); // autosave
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { save(); process.exit(0); });

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

const server = http.createServer((req, res) => {
  // Reject DNS-rebinding / cross-site requests: the page is meant to be opened on this host only.
  if (!LOCAL.test(req.headers.host || '')) { res.writeHead(403); return res.end('forbidden host'); }
  const url = new URL(req.url, 'http://localhost');
  if (bot && url.pathname.startsWith('/api/caravan/')) return bot(req, res, url);
  if (req.method === 'GET' && url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(html()); }
  if (req.method === 'GET' && url.pathname === '/api/state') return json(res, 200, { meta: meta(), snapshot: snapshot(world), chronicles: chronicles() });
  if (req.method === 'GET' && url.pathname === '/api/bridge') return json(res, 200, bridge ? { ...bridge.status(), host: BRIDGE_HOST, port: BRIDGE_PORT, map: bridge.map, suggestion: suggestMap(bridge.seen) } : { enabled: false });
  if (req.method === 'POST' && url.pathname === '/api/bridge/map' && bridge) {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    let body = ''; req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const m = bridge.setMap(JSON.parse(body || '{}'));
        fs.mkdirSync(path.dirname(bridge.mapFile), { recursive: true }); fs.writeFileSync(bridge.mapFile, JSON.stringify(m)); // survives a restart
        json(res, 200, { ok: true, map: m });
      } catch (e) { json(res, 400, { ok: false, error: e.message }); }
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/api/accounts') {
    const rows = [...(world.accounts?.values() ?? [])].map((a) => { const f = a.faction != null ? world.factions.get(a.faction) : null, m = f?.members.find((x) => x.id === a.member); return { uid: a.uid, name: a.name, online: !!a.online, faction: f ? { id: f.id, name: f.name } : null, rank: m?.rank ?? null, job: m?.job ?? null }; });
    return json(res, 200, { accounts: rows });
  }
  if (req.method === 'POST' && url.pathname === '/api/accounts/forget-key') { // a player lost their key: /api/accounts/forget-key?uid=kmp:Name
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    return players?.forget(url.searchParams.get('uid')) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'unknown player' });
  }
  if (req.method === 'GET' && url.pathname === '/api/feed') return json(res, 200, { events: world.events.slice(-600) });
  if (req.method === 'GET' && url.pathname === '/api/chronicles') return json(res, 200, { chronicles: chronicles() });
  const m = url.pathname.match(/^\/api\/chronicle\/(\d+)$/);
  if (req.method === 'GET' && m) { const c = world.chronicle.get(Number(m[1])); return c ? json(res, 200, c) : json(res, 404, { error: 'unknown faction' }); }
  const fm = url.pathname.match(/^\/api\/faction\/(\d+)(\/order)?$/);
  if (req.method === 'GET' && fm && !fm[2]) { const f = world.factions.get(Number(fm[1])); return f ? json(res, 200, courtOf(world, f)) : json(res, 404, { error: 'unknown faction' }); }
  if (req.method === 'POST' && fm && fm[2]) {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    let body = ''; req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      let o; try { o = JSON.parse(body || '{}'); } catch { return json(res, 400, { error: 'bad json' }); }
      let clean; try { clean = cleanOrder(o); } catch (e) { return json(res, 400, { error: e.message }); }
      if (Number.isFinite(o.actor)) clean.actor = o.actor;
      json(res, 200, issueOrder(world, Number(fm[1]), clean));
    });
    return;
  }
  if (req.method === 'GET' && url.pathname === '/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(`event: tick\ndata: ${JSON.stringify({ meta: meta(), snapshot: snapshot(world), events: [] })}\n\n`);
    clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (req.method === 'POST' && url.pathname === '/api/save') {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    return json(res, save() ? 200 : 500, meta());
  }
  if (req.method === 'POST' && url.pathname === '/api/control') {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1024) req.destroy(); });
    req.on('end', () => {
      let c; try { c = JSON.parse(body || '{}'); } catch { return json(res, 400, { error: 'bad json' }); }
      if (typeof c.paused === 'boolean') state.paused = c.paused;
      if (Number.isFinite(c.speed)) state.speed = clamp(c.speed, 0.5, 60);
      if (c.reset) {
        cfg.bots = Number.isFinite(c.reset.bots) ? clamp(Math.floor(c.reset.bots), 0, 100) : cfg.bots;
        if (!wipe(Number.isFinite(c.reset.seed) ? c.reset.seed >>> 0 : cfg.seed)) return json(res, 500, { error: 'the old world could not be archived, so it was kept' });
      }
      json(res, 200, meta());
    });
    return;
  }

  // Discord Integration Endpoints
  if (req.method === 'GET' && url.pathname === '/api/discord/status') {
    return json(res, 200, discord.getRichPresenceState(world));
  }

  if (req.method === 'POST' && url.pathname === '/api/discord/create-item') {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      let payload; try { payload = JSON.parse(body || '{}'); } catch { return json(res, 400, { error: 'bad json' }); }
      const result = await discord.createItemFromPrompt(payload.prompt, payload.factionId);
      return json(res, result ? 200 : 500, result || { error: 'Failed to create item' });
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/discord/postal') {
    const origin = req.headers.origin;
    if (origin && !LOCAL.test(new URL(origin).host)) { res.writeHead(403); return res.end('forbidden origin'); }
    const postal = await discord.createPostalService(world);
    return json(res, 200, postal);
  }

  res.writeHead(404); res.end('not found');
});

server.listen(PORT, HOST, () => console.log(`strategic live dashboard on http://${HOST}:${PORT}  (seed ${cfg.seed}, ${cfg.bots} bot players)`));
export { server };
