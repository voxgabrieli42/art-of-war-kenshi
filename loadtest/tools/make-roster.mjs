// Generate a swarm roster: named factions (lore-style) with named members.
// usage: node tools/make-roster.mjs --factions=8 --members=8 --squad=3 --seed=1 > run/roster.json
import { makeRng } from '../../strategic-server/src/rng.js';
import { factionName, leaderName } from '../../strategic-server/src/names.js';

const a = Object.fromEntries(process.argv.slice(2).map((x) => { const [k, v = 'true'] = x.replace(/^--/, '').split('='); return [k, v]; }));
const nF = Number(a.factions ?? 8), nM = Number(a.members ?? 8), squad = Number(a.squad ?? 3), seed = Number(a.seed ?? 1);
const rng = makeRng(seed);
const w = { rng, usedNames: new Set(), nextFactionId: 1 };
const TERR = ['desert', 'plains', 'forest', 'hills', 'swamp', 'mountain'];
const ARCH = ['warmonger', 'builder', 'opportunist'];
const CHAT = {
  warmonger: ['Hold the line.', 'They will not see the next dawn.', 'Sharpen your blades, we march at first light.', 'Bring me their banner.'],
  builder: ['The walls are not going to raise themselves.', 'Another cartload of stone for the east gate.', 'Trade routes are open again.', 'We need more hands at the forge.'],
  opportunist: ['Everything has a price.', 'I hear the north road is unguarded.', 'Fair trade, fair coin.', 'Silence costs extra.'],
};
const used = new Set();
const factions = [];
for (let i = 1; i <= nF; i++) {
  const archetype = ARCH[(i - 1) % 3];
  const name = factionName(w, { archetype, terrain: TERR[rng.int(TERR.length)], origin: 'start' });
  const members = [];
  for (let m = 0; m < nM; m++) {
    let n; do { n = leaderName(rng, archetype); } while (used.has(n) || n.length > 31);
    used.add(n); members.push({ name: n, entities: squad });
  }
  factions.push({ id: i, name, archetype, chat: CHAT[archetype], members });
}
process.stdout.write(JSON.stringify({ factions }, null, 1));
