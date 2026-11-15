import { TIERS } from './world.js';

const hue = (id) => (id * 137.508) % 360;

// Render a snapshot() as a standalone SVG: sites coloured by owner, size by tier,
// red lines where nations are at war, gold lines for alliances.
export function renderSvg(snap, size = 1000) {
  const byId = new Map(snap.factions.map((f) => [f.id, f]));
  const pos = new Map(snap.sites.map((s) => [s.id, s]));
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="900" height="900" style="background:#14161a">`];
  const seen = new Set();
  for (const s of snap.sites) for (const n of s.neighbors) {
    const k = s.id < n ? `${s.id}-${n}` : `${n}-${s.id}`;
    if (seen.has(k)) continue; seen.add(k);
    const t = pos.get(n);
    const war = s.owner != null && t.owner != null && s.owner !== t.owner && snap.wars.some((w) => (w.a === s.owner && w.b === t.owner) || (w.b === s.owner && w.a === t.owner));
    out.push(`<line x1="${s.x.toFixed(1)}" y1="${s.y.toFixed(1)}" x2="${t.x.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="${war ? '#ff4d4d' : '#2d3139'}" stroke-width="${war ? 3 : 1}"/>`);
  }
  for (const s of snap.sites) {
    const f = s.owner != null ? byId.get(s.owner) : null;
    const col = f ? `hsl(${hue(f.id)},65%,55%)` : '#555';
    const r = 5 + s.tier * 3.5;
    out.push(`<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${r}" fill="${col}" stroke="${f?.kind === 'player' ? '#fff' : '#000'}" stroke-width="${f?.kind === 'player' ? 2.5 : 1}"><title>site ${s.id} ${TIERS[s.tier].name} pop ${s.pop} (${f ? f.name : 'unclaimed'})</title></circle>`);
  }
  for (const q of snap.squads) { const s = pos.get(q.site); out.push(`<rect x="${(s.x - 3).toFixed(1)}" y="${(s.y - 3).toFixed(1)}" width="6" height="6" fill="#fff" opacity="0.8"><title>wandering band (${q.size})</title></rect>`); }
  for (const f of snap.factions) {
    const own = snap.sites.filter((s) => s.owner === f.id);
    if (own.length < 3) continue;
    const cx = own.reduce((a, s) => a + s.x, 0) / own.length, cy = own.reduce((a, s) => a + s.y, 0) / own.length;
    out.push(`<text x="${cx.toFixed(0)}" y="${cy.toFixed(0)}" fill="#fff" font-size="16" font-family="sans-serif" text-anchor="middle" stroke="#000" stroke-width="3" paint-order="stroke">${f.name}</text>`);
  }
  out.push(`<text x="12" y="24" fill="#ccc" font-size="16" font-family="sans-serif">tick ${snap.tick}</text></svg>`);
  return out.join('\n');
}
