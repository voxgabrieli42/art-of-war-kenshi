import fs from 'node:fs';
import { createWorld, step, summarize, snapshot } from './sim.js';
import { renderSvg } from './render.js';

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v = 'true'] = a.replace(/^--/, '').split('='); return [k, v]; }));
const seed = Number(args.seed ?? 1), ticks = Number(args.ticks ?? 2000), sites = Number(args.sites ?? 120);
const every = Number(args.every ?? 250), svgEvery = Number(args.svg ?? 0);
const w = createWorld({ seed, sites, startFactions: Number(args.start ?? 6) });
fs.mkdirSync('out', { recursive: true });

console.log(`seed=${seed} sites=${w.sites.length} ticks=${ticks}`);
console.log('tick   factions owned/total squads wars allies towns cities  largest');
for (let i = 1; i <= ticks; i++) {
  step(w);
  if (i % every === 0 || i === ticks) {
    const s = summarize(w);
    console.log(`${String(s.tick).padStart(5)}  ${String(s.factions).padStart(7)}  ${String(s.ownedSites).padStart(5)}/${s.totalSites}  ${String(s.squads).padStart(5)} ${String(s.wars).padStart(4)} ${String(s.alliances).padStart(6)} ${String(s.towns).padStart(5)} ${String(s.cities).padStart(6)}  ${s.top}`);
  }
  if (svgEvery && i % svgEvery === 0) fs.writeFileSync(`out/map-${seed}-${String(i).padStart(5, '0')}.svg`, renderSvg(snapshot(w)));
}
console.log(`\nlargest state ever: ${w.stats.peakEver} sites`);
console.log('event totals:', JSON.stringify(w.stats.events));
if (args.log) for (const e of w.events.filter((e) => ['secession', 'collapse', 'extinct', 'founded', 'civil_war', 'crisis'].includes(e.type)).slice(0, Number(args.log))) console.log(`[${e.tick}] ${e.type}: ${e.text}`);
fs.writeFileSync(`out/final-${seed}.svg`, renderSvg(snapshot(w)));
fs.writeFileSync(`out/final-${seed}.json`, JSON.stringify(snapshot(w)));
