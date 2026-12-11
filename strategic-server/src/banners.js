// Banners of the nations players found: a field, an emblem and its colour. A few are ready made, in the spirit of Kenshi's peoples;
// any other is made of the same parts. The plugin draws them (see the emblems in client/battlemap/src/banner.hpp).

export const EMBLEMS = ['sun', 'skull', 'fist', 'tower', 'swords', 'moon', 'eye', 'hiver', 'wheel', 'horn', 'crown', 'spear'];
export const BANNERS = [ // id, field, emblem, emblem colour, stripe
  { id: 'dawn', field: '#E8E2D0', emblem: 'sun', color: '#C9962B', stripe: '#7A5A1E' }, // the faithful of the sun
  { id: 'ashlands', field: '#15110F', emblem: 'eye', color: '#C42A1E', stripe: null }, // what watches from the ashes
  { id: 'horn', field: '#8E2B1F', emblem: 'horn', color: '#E9DCC0', stripe: '#3B1610' }, // the horned warriors of the stone desert
  { id: 'dust', field: '#B79D6B', emblem: 'skull', color: '#2A2118', stripe: null }, // those who rule the dust roads
  { id: 'hive', field: '#4B2C5E', emblem: 'hiver', color: '#E8C33A', stripe: '#2A1835' }, // a hive that left its queen
  { id: 'chains', field: '#5D6268', emblem: 'fist', color: '#141414', stripe: '#A22A22' }, // the ones who broke the chains
  { id: 'cities', field: '#24466E', emblem: 'wheel', color: '#EDE6D2', stripe: '#C9A23A' }, // traders and noble houses
  { id: 'spears', field: '#3E0E0E', emblem: 'spear', color: '#D8B24A', stripe: null }, // a warband with nothing but spears
];
const HEX = /^#[0-9A-Fa-f]{6}$/;
const clean = (b) => {
  if (typeof b === 'string') b = { preset: b };
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  if (b.preset != null) { const p = BANNERS.find((x) => x.id === b.preset); return p ? { ...p } : null; }
  if (!HEX.test(b.field ?? '') || !HEX.test(b.color ?? '') || !EMBLEMS.includes(b.emblem) || (b.stripe != null && !HEX.test(b.stripe))) return null;
  return { id: 'own', field: b.field.toUpperCase(), emblem: b.emblem, color: b.color.toUpperCase(), stripe: b.stripe ? b.stripe.toUpperCase() : null };
};
export const cleanBanner = clean;

// What a player's own town in Kenshi must have before its people can be a nation.
export const FOUNDING = { buildings: 3, people: 10, near: 4000 }; // near: Kenshi units around the town
