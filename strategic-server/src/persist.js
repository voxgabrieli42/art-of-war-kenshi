// Save and resume a world exactly: the random generator's state is saved too, so a restored world
// continues identically to the one that was saved.
import fs from 'node:fs';
import path from 'node:path';
import { makeRng } from './rng.js';
import { reindex } from './sim.js';

const VERSION = 1;

export function serialize(w) {
  const { rng, bySite, ...rest } = w; // bySite is a derived index
  return JSON.stringify({ version: VERSION, rngState: rng.getState(), world: rest }, (k, v) => {
    if (v instanceof Map) return { __map: [...v.entries()] };
    if (v instanceof Set) return { __set: [...v] };
    if (k === '_dist' || k === '_mods') return undefined; // caches, recomputed every tick
    return v;
  });
}

export function deserialize(text) {
  const d = JSON.parse(text, (k, v) => (v && typeof v === 'object' ? (v.__map ? new Map(v.__map) : v.__set ? new Set(v.__set) : v) : v));
  if (!d || d.version !== VERSION || !d.world || !Array.isArray(d.world.sites)) throw new Error('not a recognised world save (version mismatch or corrupt file)');
  const rng = makeRng(d.world.seed); rng.setState(d.rngState);
  const w = { ...d.world, rng };
  reindex(w);
  return w;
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
