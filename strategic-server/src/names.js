// Lore-flavoured name generation (original wording in a harsh desert-frontier, post-collapse style).
const SYL_A = ['Kar', 'Vesh', 'Tor', 'Mal', 'Dun', 'Sar', 'Brek', 'Ol', 'Zan', 'Hol', 'Ren', 'Gar', 'Ith', 'Nor', 'Quel', 'Ash', 'Mer', 'Skar', 'Bel', 'Dra'];
const SYL_B = ['ath', 'iri', 'ond', 'eka', 'um', 'ara', 'osh', 'ek', 'ia', 'or', 'enn', 'ul', 'ak', 'ibel'];
const FIRST = ['Ghast', 'Orren', 'Vael', 'Brannoch', 'Sirek', 'Tamsin', 'Jorund', 'Keth', 'Maro', 'Ysolde', 'Draven', 'Pell', 'Hesk', 'Ulwen', 'Corvane', 'Nissa'];
const LAST = ['Redhand', 'Dustborn', 'Ironwell', 'Saltcrow', 'Blackglass', 'Marrow', 'Ashgrave', 'Sunscar', 'Hollowbone', 'Thornwick'];

const TERRAIN_WORDS = {
  desert:   { pre: ['Dust', 'Sand', 'Glass', 'Dune', 'Sun'], post: ['well', 'wash', 'reach', 'flats'] },
  plains:   { pre: ['Ash', 'Gold', 'Wind', 'Grass', 'Long'], post: ['field', 'mere', 'march', 'ford'] },
  forest:   { pre: ['Briar', 'Thorn', 'Moss', 'Hollow', 'Gloom'], post: ['wood', 'glade', 'holt', 'brake'] },
  hills:    { pre: ['Stone', 'Rook', 'Cairn', 'Ridge', 'Barrow'], post: ['hold', 'down', 'crest', 'rise'] },
  swamp:    { pre: ['Fen', 'Mire', 'Rot', 'Bog', 'Gnat'], post: ['moor', 'sink', 'wallow', 'reed'] },
  mountain: { pre: ['Iron', 'Peak', 'Crag', 'Anvil', 'Frost'], post: ['spire', 'gate', 'pass', 'tooth'] },
};

const WARBAND_ADJ = ['Crimson', 'Iron', 'Hungry', 'Bleak', 'Black', 'Pale', 'Rusted', 'Howling', 'Scarred', 'Broken'];
const WARBAND_NOUN = ['Reavers', 'Hounds', 'Banner', 'Legion', 'Wolves', 'Vanguard', 'Blades', 'Marauders', 'Cinders', 'Talons'];
const BUILDER_FORMS = [
  (p) => `${p} Concord`, (p) => `Free Cities of ${p}`, (p) => `The ${p} Compact`, (p) => `Stonewrights of ${p}`, (p) => `${p} Assembly`,
];
const OPP_FORMS = [
  (p) => `The ${p} Ledger`, (p) => `${p} Brokers`, (p) => `Merchants' Pact of ${p}`, (p) => `The ${p} Syndicate`, (p) => `Silent Hand of ${p}`,
];
const GANG_FORMS = [
  (leader) => `${leader}'s Crew`, (leader) => `${leader}'s Wanderers`, (leader) => `The ${leader} Band`, (leader) => `${leader}'s Remnant`,
];

export function placeName(rng, terrain = 'plains') {
  const t = TERRAIN_WORDS[terrain] || TERRAIN_WORDS.plains;
  if (rng.chance(0.5)) return rng.pick(t.pre) + rng.pick(t.post);
  return rng.pick(SYL_A) + rng.pick(SYL_B);
}

export function leaderName(rng, archetype) {
  const title = archetype === 'warmonger' ? rng.pick(['Warlord', 'Reaver-King', 'Blade-Mother']) : archetype === 'builder' ? rng.pick(['Steward', 'Archon', 'High Mason']) : rng.pick(['Broker', 'Factor', 'Ledger-Master']);
  return `${title} ${rng.pick(FIRST)} ${rng.pick(LAST)}`;
}

// origin: 'start' | 'band' (homeless band founded it) | 'secession' | 'successor'
export function factionName(w, { archetype, terrain, origin = 'start', parentName = null, direction = null, leader = null }) {
  const rng = w.rng;
  const taken = (n) => w.usedNames.has(n);
  for (let i = 0; i < 40; i++) {
    const place = placeName(rng, terrain);
    let n;
    if (origin === 'band') {
      const short = (leader || rng.pick(FIRST)).split(' ').pop();
      n = rng.pick(GANG_FORMS)(short);
    } else if (origin === 'secession' && parentName) {
      n = rng.pick([`Free ${place}`, `${place} Secessionists`, `The ${place} Revolt`, `${parentName} Dissidents`, `New ${place}`]);
    } else if (origin === 'successor' && parentName) {
      n = rng.pick([`${direction ? direction + ' ' : ''}${parentName}`, `${parentName} Remnant`, `${place} Heirs`, `The Fallen ${parentName}`]);
    } else if (archetype === 'warmonger') {
      n = `${rng.pick(WARBAND_ADJ)} ${rng.pick(WARBAND_NOUN)}${rng.chance(0.4) ? ` of ${place}` : ''}`;
    } else if (archetype === 'builder') {
      n = rng.pick(BUILDER_FORMS)(place);
    } else {
      n = rng.pick(OPP_FORMS)(place);
    }
    if (!taken(n)) { w.usedNames.add(n); return n; }
  }
  // The pool of names is finite over a long history: revive an old name with a lore-style suffix instead.
  const SUFFIX = ['the Reborn', 'Ascendant', 'of the Ashes', 'Reclaimed', 'the Second', 'the Third', 'Unbroken', 'the Younger'];
  const base = `${rng.pick(WARBAND_ADJ)} ${rng.pick(WARBAND_NOUN)}`;
  for (const suf of SUFFIX) { const n = `${base} ${suf}`; if (!taken(n)) { w.usedNames.add(n); return n; } }
  const n = `${base} of Age ${w.nextFactionId}`; w.usedNames.add(n); return n;
}

export function compass(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const ns = Math.abs(dy) > Math.abs(dx) * 0.5 ? (dy < 0 ? 'Northern' : 'Southern') : '';
  const ew = Math.abs(dx) > Math.abs(dy) * 0.5 ? (dx < 0 ? 'Western' : 'Eastern') : '';
  return `${ns}${ns && ew ? ' ' : ''}${ew}` || 'Outer';
}

// A plain person's name (no title), for members of a faction.
export function personName(rng) { return `${rng.pick(FIRST)} ${rng.pick(LAST)}`; }
