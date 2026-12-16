// Draws the live map from /api/map every 10 seconds: each place in its nation's colour, the ground it holds,
// armies with their troops, battles, and the news. Text from the server only ever goes in through textContent.
const canvas = document.getElementById('map'), ctx = canvas.getContext('2d'), tip = document.getElementById('tip');
const STAGE = { parley: 'parlamento', orders: 'órdenes', fight: 'combate', over: 'terminada' };
let doc = null, colours = new Map(), names = new Map();

const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const fill = (list, items) => { list.replaceChildren(...(items.length ? items : [el('li', 'nada por ahora', 'dim')])); };
const num = (n) => Math.round(n).toLocaleString('es-ES');

function size() { const r = canvas.getBoundingClientRect(), k = window.devicePixelRatio || 1; canvas.width = Math.round(r.width * k); canvas.height = Math.round(r.width * k); return canvas.width / (doc?.size || 1000); }

function draw() {
  if (!doc) return; const s = size(), P = (v) => v * s;
  ctx.fillStyle = '#1d0f0e'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const site of doc.sites) { // the ground each place holds
    if (site.owner == null) continue; const c = colours.get(site.owner) || '#777';
    ctx.globalAlpha = 0.16; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(P(site.x), P(site.y), P(28 + site.tier * 6), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  for (const site of doc.sites) {
    const c = site.owner == null ? '#6b5a55' : colours.get(site.owner) || '#777', r = P(3 + site.tier * 1.6);
    ctx.fillStyle = c; ctx.strokeStyle = '#120a09'; ctx.lineWidth = P(1.5); ctx.beginPath(); ctx.arc(P(site.x), P(site.y), r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (site.tier >= 3) { ctx.fillStyle = '#f2e6d8'; ctx.font = `${Math.max(10, P(11))}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(site.name, P(site.x), P(site.y) - r - P(4)); }
  }
  for (const b of doc.battles ?? []) { // battles going on: red rings
    if (b.result) continue; const site = doc.sites[b.site]; if (!site) continue;
    ctx.strokeStyle = '#e8412f'; ctx.lineWidth = P(2.5); ctx.beginPath(); ctx.arc(P(site.x), P(site.y), P(16), 0, Math.PI * 2); ctx.stroke();
  }
  for (const a of doc.assets ?? []) { // armies
    if (a.kind !== 'army') continue; const c = colours.get(a.faction) || '#ccc', w = P(18), h = P(11), x = P(a.x) - w / 2, y = P(a.y) + P(8);
    ctx.fillStyle = c; ctx.fillRect(x, y, w, h); ctx.fillStyle = '#120a09'; ctx.font = `bold ${Math.max(9, P(8))}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.fillText(String(a.troops), P(a.x), y + h - P(2.5));
  }
}

function lists() {
  const day = doc.day, f = [...doc.factions].sort((x, y) => (y.score ?? 0) - (x.score ?? 0)).slice(0, 8);
  fill(document.getElementById('factions'), f.map((x) => { const li = el('li'); const sw = el('span', null, 'swatch'); sw.style.background = x.colour; li.append(sw, el('span', `${x.name} · ${x.places} lugares · poder ${x.score ?? 0}`)); return li; }));
  const bs = (doc.battles ?? []).slice(0, 10);
  fill(document.getElementById('battles'), bs.map((b) => {
    const li = el('li', null, b.result ? 'dim' : b.stage === 'fight' ? 'fight' : ''), dead = (s) => Math.round(Object.values(s.dead).reduce((a, v) => a + v, 0));
    const who = b.sides.map((s) => `${s.name ?? '?'} (${num(s.troops)}, ${dead(s)} muertos)`).join(' contra ');
    const won = b.result ? (b.result.winner == null ? ' · sin vencedor' : ` · ganó ${b.sides.find((s) => s.faction === b.result.winner)?.name ?? '?'}`) : ` · ${STAGE[b.stage] ?? b.stage}`;
    li.append(el('strong', b.name.replace(/^Battle of /, 'Batalla de ')), el('span', `${won} · ${who}`)); return li;
  }));
  fill(document.getElementById('events'), (doc.events ?? []).slice(0, 15).map((e) => el('li', `día ${e.day}: ${e.title}`, day - e.day > 30 ? 'dim' : '')));
}

async function load() {
  try {
    const [m, s] = await Promise.all([fetch('/api/map').then((r) => r.json()), fetch('/api/season').then((r) => r.json()).catch(() => null)]);
    if (m.error) throw new Error(m.error);
    doc = m; colours = new Map(m.factions.map((f) => [f.id, f.colour])); names = new Map(m.factions.map((f) => [f.id, f.name]));
    const left = s && !s.error ? ` · temporada ${s.n}, quedan ${Math.round(s.secondsLeft / 86400)} días` : '';
    document.getElementById('status').textContent = `Día ${num(m.day)}${left} · ${m.factions.length} naciones · ${m.wars.length} guerras · ${m.playersOnline} de ${m.playersTotal} jugadores conectados`;
    draw(); lists();
  } catch (e) { document.getElementById('status').textContent = `El servidor de la guerra no responde (${e.message}). Se vuelve a intentar solo.`; }
}

canvas.addEventListener('mousemove', (ev) => {
  if (!doc) return; const r = canvas.getBoundingClientRect(), k = (doc.size || 1000) / r.width, x = (ev.clientX - r.left) * k, y = (ev.clientY - r.top) * k;
  let best = null, d = 400; for (const site of doc.sites) { const q = (site.x - x) ** 2 + (site.y - y) ** 2; if (q < d) { d = q; best = site; } }
  if (!best) { tip.hidden = true; return; }
  tip.textContent = `${best.name} · ${best.owner == null ? 'sin dueño' : names.get(best.owner) ?? '?'} · guarnición ${num(best.garrison)}`;
  tip.style.left = `${ev.clientX - r.left + 14}px`; tip.style.top = `${ev.clientY - r.top + 14}px`; tip.hidden = false;
});
canvas.addEventListener('mouseleave', () => { tip.hidden = true; });
window.addEventListener('resize', draw);
load(); setInterval(load, 10000);
