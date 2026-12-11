// Save and resume a world exactly: the random generator's state is saved too, so a restored world
// continues identically to the one that was saved.
import fs from 'node:fs';
import path from 'node:path';
import { makeRng } from './rng.js';
import { reindex } from './sim.js';
import { initHierarchy } from './hierarchy.js';

const VERSION = 1;

export function serialize(w) {
  const { rng, bySite, ...rest } = w; // bySite is a derived index
  return JSON.stringify({ version: VERSION, rngState: rng.getState(), world: rest }, (k, v) => {
    if (v instanceof Map) return { __map: [...v.entries()] };
    if (v instanceof Set) return { __set: [...v] };
    if (k === '_dist' || k === '_mods') return undefined; // caches, recomputed every tick
    if (k === 'session') return undefined; // a live network connection (on a bridge account), never saved
    return v;
  });
}

export function deserialize(text) {
  const d = JSON.parse(text, (k, v) => (v && typeof v === 'object' ? (v.__map ? new Map(v.__map) : v.__set ? new Set(v.__set) : v) : v));
  if (!d || d.version !== VERSION || !d.world || !Array.isArray(d.world.sites)) throw new Error('not a recognised world save (version mismatch or corrupt file)');
  const rng = makeRng(d.world.seed); rng.setState(d.rngState);
  const w = { ...d.world, rng };
  migrate(w);
  reindex(w);
  return w;
}

// Saves written by an older version lack the fields later features added. Fill them with neutral
// defaults so an old world keeps running under new code instead of crashing on the first tick.
function migrate(w) {
  w.vassals ||= new Map(); w.armies ||= new Map(); w.nextArmyId ||= 1; w.accounts ||= new Map();
  w.messengers ||= new Map(); w.nextMessengerId ||= 1; w.battles ||= new Map(); w.nextBattleId ||= 1; w.plots ||= new Map(); w.nextPlotId ||= 1;
  w.routes ||= new Map(); w.bounties ||= []; w.nextBountyId ||= 1; w.nextMemberId ||= 1;
  w.activity ??= 1; w.onlinePlayers ??= 0; w.chronicle ||= new Map(); w.truces ||= new Map(); w.alliances ||= new Set();
  for (const war of w.wars.values()) { war.score ||= { [war.a]: 0, [war.b]: 0 }; war.reason ||= 'conquest'; }
  for (const s of w.sites) { s.buildings.fort ??= 0; }
  for (const f of w.factions.values()) {
    f.spies ||= {}; f.grudge ||= {}; f.online ??= true; f.offlineLosses ??= 0; f.momentum ??= 0;
    if (!f.members || !f.members.length || !f.laws) initHierarchy(w, f); // a save from before courts existed gets a fresh court
  }
}

// Write to a temporary file and rename, so a crash mid-save never leaves a half-written world behind.
export function saveToFile(w, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, serialize(w));
  fs.renameSync(tmp, file);
  return fs.statSync(file).size;
}

export function loadFromFile(file) {
  if (!fs.existsSync(file)) return null;
  return deserialize(fs.readFileSync(file, 'utf8'));
}
