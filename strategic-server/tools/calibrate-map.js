#!/usr/bin/env node
// Calibrate the map bounds the bridge uses to convert Kenshi coordinates to strategic places.
//   node tools/calibrate-map.js                     show what players' movement says about the world's extent
//   node tools/calibrate-map.js --apply             apply the suggestion to the running server (it persists across restarts)
//   node tools/calibrate-map.js --set minX,maxX,minZ,maxZ      apply explicit bounds
//   node tools/calibrate-map.js --points "x,z;x,z;..."         offline: suggest bounds from coordinates you noted down
//   options: --url http://127.0.0.1:4040   --margin 0.03   --force (apply even with little coverage)
import { suggestMap, parseMap } from '../src/bridge.js';

const a = {};
for (let i = 2; i < process.argv.length; i++) {
  const x = process.argv[i]; if (!x.startsWith('--')) continue;
  const eq = x.indexOf('=');
  if (eq > 0) a[x.slice(2, eq)] = x.slice(eq + 1);
  else if (process.argv[i + 1] && !process.argv[i + 1].startsWith('--')) a[x.slice(2)] = process.argv[++i];
  else a[x.slice(2)] = 'true';
}
const URL_ = (a.url || 'http://127.0.0.1:4040').replace(/\/$/, '');
const fmt = (m) => `x ${m.minX} .. ${m.maxX}   z ${m.minZ} .. ${m.maxZ}`;
const die = (msg, code = 1) => { console.error(msg); process.exit(code); };
const post = async (map) => {
  const r = await fetch(`${URL_}/api/bridge/map`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(map) });
  const j = await r.json(); if (!j.ok) die(`the server refused the map: ${j.error}`); return j.map;
};

if (a.set) {
  let m; try { m = parseMap(a.set); } catch (e) { die(e.message, 2); }
  console.log('applying', fmt(await post(m).catch((e) => die(`cannot reach ${URL_}: ${e.message}`)))); process.exit(0);
}

let suggestion, current = null, samples;
if (a.points) {
  const pts = a.points.split(';').map((s) => s.split(',').map(Number)).filter((p) => p.length === 2).map(([x, z]) => ({ x, z }));
  suggestion = suggestMap(pts, { margin: Number(a.margin ?? 0.03), minSamples: Number(a['min-samples'] ?? 4) }); samples = pts.length;
} else {
  let j; try { j = await (await fetch(`${URL_}/api/bridge`)).json(); } catch (e) { die(`cannot reach ${URL_}: ${e.message}`); }
  if (j.enabled === false) die('the bridge is switched off on that server');
  current = j.map; samples = j.samples; suggestion = j.suggestion;
  if (a.margin) { /* the server uses its default margin; recompute client-side only for the report */ }
}

console.log(`position samples seen: ${samples}`);
if (current) console.log(`current map: ${fmt(current)}   (${current.calibrated ? 'calibrated' : 'NOT calibrated: an unverified candidate'})`);
if (!suggestion.ok) die(`\nNo suggestion yet: ${suggestion.reason}.\nHave players roam the world, especially its far edges and corners, then run this again.`);
console.log(`\nobserved extent (with a ${a.margin ?? 3}% margin): ${fmt(suggestion.map)}`);
console.log(`area visited: ${(suggestion.coverage * 100).toFixed(1)}% of that box`);
for (const w of suggestion.warnings) console.log(`  warning: ${w}`);
if (current) { // is the existing map consistent with what players have actually done?
  const out = [];
  if (suggestion.map.minX < current.minX) out.push(`players went west of the current map by ${Math.round(current.minX - suggestion.map.minX)}`);
  if (suggestion.map.maxX > current.maxX) out.push(`players went east of the current map by ${Math.round(suggestion.map.maxX - current.maxX)}`);
  if (suggestion.map.minZ < current.minZ) out.push(`players went north of the current map by ${Math.round(current.minZ - suggestion.map.minZ)}`);
  if (suggestion.map.maxZ > current.maxZ) out.push(`players went south of the current map by ${Math.round(suggestion.map.maxZ - current.maxZ)}`);
  if (out.length) console.log(`  the current map is TOO SMALL: ${out.join('; ')}`);
  else { const fx = (suggestion.map.maxX - suggestion.map.minX) / (current.maxX - current.minX), fz = (suggestion.map.maxZ - suggestion.map.minZ) / (current.maxZ - current.minZ); console.log(`  players have stayed inside the current map; they used ${(fx * 100).toFixed(0)}% of its width and ${(fz * 100).toFixed(0)}% of its height${Math.min(fx, fz) > 0.85 ? ' (it fits well)' : ' (explore the edges to know whether it is too big)'}`); }
}
console.log(`\nsuggested setting:  ${suggestion.env}`);

if (a.apply) {
  if (!a.force && suggestion.coverage < 0.05) die('\nnot applying: too little of the world has been visited (use --force to apply anyway).');
  console.log('\napplied:', fmt(await post(suggestion.map)));
  console.log('Connected game servers received the new map and a fresh snapshot; it persists across restarts.');
} else if (!a.points) console.log('\nRun again with --apply to use it.');
