#!/usr/bin/env node
// Reference game-server client for the bridge: a stand-in for the Kenshi plugin, and the protocol by example.
//   node tools/bridge-client.js --key-file data/bridge.key [--host 127.0.0.1] [--port 4042] [--id sim-game]
//                               [--players 3] [--seconds 20] [--resume 0 --epoch <from the last ready>] [--quiet]
import net from 'node:net';
import fs from 'node:fs';
import { proofFor } from '../src/bridge.js';

const a = {}; // accepts both --key=value and --key value
for (let i = 2; i < process.argv.length; i++) {
  const x = process.argv[i]; if (!x.startsWith('--')) continue;
  const eq = x.indexOf('=');
  if (eq > 0) a[x.slice(2, eq)] = x.slice(eq + 1);
  else if (process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) a[x.slice(2)] = process.argv[++i];
  else a[x.slice(2)] = 'true';
}
const HOST = a.host || '127.0.0.1', PORT = Number(a.port || 4042), ID = a.id || 'sim-game', NPLAYERS = Number(a.players || 3), SECONDS = Number(a.seconds || 20);
if (!a['key-file']) { console.error('usage: node tools/bridge-client.js --key-file data/bridge.key [--players 3] [--seconds 20]'); process.exit(2); }
const KEY = fs.readFileSync(a['key-file'], 'utf8').trim();
const NAMES = ['Ada Wren', 'Bo Harker', 'Cy Marlow', 'Dee Voss', 'Eli Thorn', 'Fay Ashby'];
const counts = {}; let snapshot = null, nextId = 1;
const players = []; // { uid, name, faction, x, z }
const pending = new Map();
const log = (...x) => { if (!a.quiet) console.log(...x); };

const sock = net.connect(PORT, HOST); sock.setEncoding('utf8'); let buf = '';
const send = (o) => sock.write(JSON.stringify(o) + '\n');
const request = (o) => new Promise((res) => { const id = nextId++; pending.set(id, res); send({ ...o, id }); });

sock.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (line.trim()) onMessage(JSON.parse(line)); } });
sock.on('close', () => { console.log('\nconnection closed. downlink messages received:', JSON.stringify(counts)); process.exit(0); });
sock.on('error', (e) => { console.error('connection error:', e.message); process.exit(1); });

function onMessage(m) {
  counts[m.t] = (counts[m.t] || 0) + 1;
  if (m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  switch (m.t) {
    case 'hello': send({ t: 'auth', v: 1, id: ID, proof: proofFor(KEY, m.nonce, ID), resume: Number(a.resume || 0), epoch: a.epoch }); break; // HMAC over the server's nonce: the key never travels
    case 'ready': log(`ready: day ${m.day}, ${m.season}, epoch ${m.epoch}, resume gap=${m.gap}, map calibrated=${m.map.calibrated}`); break;
    case 'snapshot': snapshot = m; log(`snapshot: ${m.sites.length} places, ${m.factions.length} nations, ${m.wars.length} wars${m.reset ? ' (WORLD RESET)' : ''}`); if (!players.length) startPlayers(); break;
    case 'world_event': log(`  [day ${m.day}] ${m.category.padEnd(9)} ${m.text}`); break;
    case 'relations': log(`  relations: ${m.a} ${m.status} ${m.b}`); break;
    case 'territory': log(`  territory: ${m.site.name} -> ${m.owner ? m.owner.name : 'unclaimed'}`); break;
    case 'territory_enter': log(`  ${m.uid} entered ${m.site.name} (${m.relation}${m.owner ? ', ruled by ' + m.owner.name : ''})`); break;
    case 'army': log(`  army ${m.op} ${m.id}${m.troops ? ' (' + m.troops + ' troops)' : ''}`); break;
    case 'jail': case 'release': log(`  ${m.t.toUpperCase()}: ${m.uid} ${m.offence ?? ''}`); break;
    case 'error': log(`  server error: ${m.code} - ${m.message}`); break;
    default: break;
  }
}

async function startPlayers() {
  const npcs = snapshot.factions.filter((x) => x.kind === 'npc');
  for (let i = 0; i < NPLAYERS; i++) {
    const p = { uid: `sim-${i}`, name: NAMES[i % NAMES.length], faction: null };
    const s = snapshot.sites[(i * 17) % snapshot.sites.length]; p.x = s.x; p.z = s.z;
    const r = await request({ t: 'player_join', uid: p.uid, name: p.name, x: p.x, z: p.z });
    log(`${p.name} joined: faction=${r.player?.faction?.name ?? 'none'}`);
    players.push(p);
    if (r.player?.faction) { p.faction = r.player.faction.id; continue; } // an account the server already knows keeps its faction
    if (i === 0) { // the first player founds their own nation on the nearest free land
      const f = await request({ t: 'found_faction', uid: p.uid, name: `${p.name.split(' ')[1]} Banner ${Date.now() % 1000}`, x: p.x, z: p.z });
      if (f.ok) { p.faction = f.player.faction.id; log(`${p.name} founded ${f.player.faction.name}, ruling as ${f.player.faction.title}`); }
      else log(`${p.name} could not found a faction: ${f.code} - ${f.message}`);
    } else if (npcs.length) { // the others join a non-player nation
      const npc = npcs[i % npcs.length]; const j = await request({ t: 'join_faction', uid: p.uid, faction: npc.id });
      if (j.ok) { p.faction = npc.id; log(`${p.name} joined ${npc.name} as ${j.player.member.rank}`); } else log(`${p.name} could not join ${npc.name}: ${j.code} - ${j.message}`);
    }
  }
  const tick = setInterval(() => { // wander, so territory notices fire as they cross the map
    const list = players.map((p) => { const t = snapshot.sites[Math.floor(Math.random() * snapshot.sites.length)]; p.x += (t.x - p.x) * 0.5; p.z += (t.z - p.z) * 0.5; return { uid: p.uid, x: Math.round(p.x), z: Math.round(p.z) }; });
    send({ t: 'positions', list });
  }, 700);
  const crimes = setInterval(async () => { const p = players[players.length - 1]; if (p?.faction) { const r = await request({ t: 'crime', uid: p.uid, offence: 'theft' }); log(`  ${p.name} was reported for theft: caught=${r.caught} punishment=${r.punishment}`); } }, 2500);
  setTimeout(async () => { clearInterval(tick); clearInterval(crimes); for (const p of players) await request({ t: 'player_leave', uid: p.uid }); log('players left'); sock.end(); }, SECONDS * 1000);
}
