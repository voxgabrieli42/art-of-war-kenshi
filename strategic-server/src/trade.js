// Crimson Caravan: trade between players. Goods and cats are handed over to the caravan's depot, offered, and carried by a red hiver who is
// hard to stop. Only what is in the depot can be traded, so nothing exists twice: it is in a depot, in an offer or on the road.
// How goods get from a saved game into the depot and back is in client/battlemap/src/handover.hpp; caravan.js is what players and the Discord bot ask for.

export const MESSENGER = { name: 'Crimson Caravan', speed: 30, power: 80 }; // map units a day; how strong one hiver is
export const COMPANIES = { // for trade routes: all of them red, all of them hivers
  crimson: { name: 'Crimson Caravan', speed: 14, power: 110, rate: 0.08, least: 60 },
  scarlet: { name: 'Scarlet Haulers', speed: 9, power: 70, rate: 0.04, least: 30 },
  vermilion: { name: 'Vermilion Vanguard', speed: 11, power: 170, rate: 0.14, least: 120 },
};
export const ESCORT = { guard: { power: 15, fee: 40, most: 6 }, mercenary: { power: 35, fee: 120, most: 4 } };
export const PACKING = 12, STOP = 3, OFFER_DAYS = 2000, EVERY = [40, 5000], RUNS = 50, MAX_OPEN = 12, MAX_GOODS = 24, MAX_STOPS = 5;
const FEE = 0.03, LEAST_FEE = 10, LOADING = 0.25, SHORTEST = 30, NO_TRAP = 1e9; // LOADING: what insurance costs above the loss to be expected
const THREATS = [['bandits', 25, 80, 6], ['beak_things', 50, 120, 2], ['skin_bandits', 70, 150, 1.5], ['worse', 120, 260, 0.5]]; // name, weakest, strongest, how common
const HIVERS = ['Cinder', 'Rust', 'Ember', 'Sear', 'Garnet', 'Rook', 'Scald', 'Vermil', 'Brand', 'Ruddle', 'Carmine', 'Flint', 'Madder', 'Sanguin', 'Coral', 'Oxide'];

export class TradeError extends Error { constructor(code, message) { super(message); this.code = code; } }
const need = (ok, code, message) => { if (!ok) throw new TradeError(code, message); };
const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export const tradeOf = (w) => (w.trade ||= { next: 1, purses: new Map(), trades: new Map(), shipments: new Map(), routes: new Map(), goods: new Map(), news: [], seq: 0, company: 0 });
export const purseOf = (w, id) => { const t = tradeOf(w); let p = t.purses.get(id); if (!p) t.purses.set(id, p = { cats: 0, goods: [], carried: null, put: null, take: null, moving: null, moved: [], site: null }); return p; };

// ───────────── Goods ─────────────
// Two things are the same goods when everything Kenshi saves about them is the same. The key says so; n is how many.
const text = (v, most = 80) => (typeof v === 'string' && v.length <= most && /^[^\x00-\x1f]*$/.test(v) ? v : null);
const FIELDS = ['sid', 'material', 'company', 'color', 'uniform'];
export function cleanGood(o) {
  if (!o || typeof o !== 'object') return null;
  const g = {}; for (const f of FIELDS) { g[f] = text(o[f] ?? ''); if (g[f] == null || g[f].includes('|')) return null; } // the key is cut at | by the game
  if (!g.sid || !whole(o.level ?? 0, 0, 200) || !whole(o.fn ?? 0, 0, 99) || !whole(o.n, 1, 9999)) return null;
  for (const f of ['quality', 'charges']) { const v = Number(o[f] ?? 1); if (!Number.isFinite(v) || v < 0 || v > 1e5) return null; g[f] = Number(v.toFixed(3)); }
  g.level = o.level ?? 0; g.fn = o.fn ?? 0; g.key = keyOf(g); g.n = o.n; return g;
}
export const keyOf = (g) => [g.sid, g.material, g.company, g.color, g.uniform, g.level, g.fn, g.quality, g.charges].join('|');
export const priceOf = (w, sid) => tradeOf(w).goods.get(sid)?.value ?? 0;
export const nameOf = (w, sid) => tradeOf(w).goods.get(sid)?.name ?? sid;
export const valueOf = (w, bag) => Math.round(bag.cats + bag.goods.reduce((a, g) => a + g.n * priceOf(w, g.sid), 0));
export const empty = (bag) => !bag.cats && !bag.goods.length;

// Names and prices come from the players' own game files. The first one to tell about a thing decides, so a price cannot be changed later.
export function learnGoods(w, list) {
  need(Array.isArray(list) && list.length <= 4000, 'bad_request', 'goods must be a list of at most 4000');
  const all = tradeOf(w).goods; let n = 0;
  for (const o of list) {
    const sid = text(o?.sid), name = text(o?.name, 60)?.trim(), type = whole(o?.type, 0, 200) ? o.type : null; if (!sid || !name) continue;
    const had = all.get(sid); if (had) { if (had.type == null && type != null) { had.type = type; n++; } continue; } if (all.size >= 8000) continue;
    all.set(sid, { name, value: whole(o.value, 0, 200000) ? o.value : 0, ...(type != null ? { type } : {}) }); n++;
  }
  return n;
}

export function add(bag, goods, cats = 0) {
  bag.cats += cats;
  for (const g of goods) { const have = bag.goods.find((x) => x.key === g.key); if (have) have.n += g.n; else bag.goods.push({ ...g }); }
}
function remove(bag, goods, cats = 0) { // only after gather() has found them there
  bag.cats -= cats;
  for (const g of goods) bag.goods.find((x) => x.key === g.key).n -= g.n;
  bag.goods = bag.goods.filter((x) => x.n > 0);
}
// Finds goods by key (these very ones) or by sid (any of the kind, the plainest first, of at least a level). Throws what is missing.
function gather(w, bag, want) {
  const out = [], left = new Map(bag.goods.map((g) => [g.key, g.n]));
  for (const q of want.goods) {
    let n = q.n; const same = bag.goods.filter((g) => (q.key ? g.key === q.key : g.sid === q.sid && g.level >= (q.level ?? 0))).sort((a, b) => a.level - b.level || a.quality - b.quality);
    for (const g of same) { const k = Math.min(n, left.get(g.key)); if (k > 0) { out.push({ ...g, n: k }); left.set(g.key, left.get(g.key) - k); n -= k; } }
    need(n === 0, 'no_goods', `the depot lacks ${n} ${nameOf(w, q.sid ?? q.key.split('|')[0])}`);
  }
  return out;
}
function cleanBag(o, by) { // by: 'key' or 'sid'
  o ??= {}; need(typeof o === 'object' && !Array.isArray(o), 'bad_request', 'cats and goods are needed'); const cats = o.cats ?? 0, goods = o.goods ?? [];
  need(whole(cats, 0, 1e8), 'bad_request', 'cats must be a whole number'); need(Array.isArray(goods) && goods.length <= MAX_GOODS, 'bad_request', `at most ${MAX_GOODS} kinds of goods`);
  const list = goods.map((g) => { const id = text(g?.[by], by === 'key' ? 500 : 80); need(id && whole(g.n, 1, 9999) && whole(g.level ?? 0, 0, 200), 'bad_request', 'goods need a kind and a number'); return by === 'key' ? { key: id, n: g.n } : { sid: id, n: g.n, level: g.level ?? 0 }; });
  need(new Set(list.map((g) => g[by])).size === list.length, 'bad_request', 'the same goods twice'); return { cats, goods: list };
}
const pay = (w, p, cats) => { need(p.cats >= cats, 'no_cats', `that costs ${cats} cats and the depot has ${p.cats}`); p.cats -= cats; tradeOf(w).company += cats; };
export const feeFor = (value) => Math.max(LEAST_FEE, Math.ceil(value * FEE));

export function news(w, type, who, data = {}) {
  const t = tradeOf(w); t.news.push({ seq: ++t.seq, day: w.tick, type, who: [...new Set(who.filter((x) => x != null))], ...data }); if (t.news.length > 400) t.news.splice(0, 100);
}

// ───────────── The road ─────────────
export const lengthOf = (w, a, b) => Math.max(SHORTEST, Math.hypot(w.sites[a].x - w.sites[b].x, w.sites[a].y - w.sites[b].y));
// How likely it is to be held up between two neighbouring places.
export function danger(w, from, to) {
  let p = 0.02; const ends = [w.sites[from], w.sites[to]];
  if (ends.some((s) => s.owner == null)) p += 0.04;
  if ([...w.squads.values()].some((q) => q.site === from || q.site === to)) p += 0.08; // a band of outlaws is near
  if ([...w.armies.values()].some((a) => a.site === to && a.faction !== ends[1].owner)) p += 0.06; // somebody's war
  return p;
}
// The shortest way that keeps clear of trouble when it can.
export function wayTo(w, from, to) {
  if (from === to) return [from, to];
  const best = new Map([[from, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let c = null; for (const [id, d] of best) if (!done.has(id) && (c == null || d < best.get(c))) c = id;
    if (c == null) return null; if (c === to) break; done.add(c);
    for (const n of w.sites[c].neighbors) { const d = best.get(c) + lengthOf(w, c, n) * (1 + 6 * danger(w, c, n)); if (d < (best.get(n) ?? Infinity)) { best.set(n, d); prev.set(n, c); } }
  }
  const path = [to]; while (path[0] !== from) path.unshift(prev.get(path[0])); return path;
}
const WEIGHT = THREATS.reduce((a, t) => a + t[3], 0), LUCK = [0.7, 1.3], MEAN_LOSS = 0.5;
// The chance to come off worse in an encounter, over all threats and all luck.
const odds = new Map();
export function chanceToLose(power) {
  power = Math.round(power); if (odds.has(power)) return odds.get(power);
  let p = 0; const N = 8, at = (lo, hi, i) => lo + ((hi - lo) * (i + 0.5)) / N;
  for (const [, lo, hi, weight] of THREATS) { let lost = 0; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) if (at(lo, hi, i) * at(...LUCK, j) > power * at(...LUCK, k)) lost++; p += (weight / WEIGHT) * (lost / N ** 3); }
  if (odds.size > 2000) odds.clear(); odds.set(power, p); return p;
}
export const powerOf = (s) => (s.power + s.guard * ESCORT.guard.power + s.mercenary * ESCORT.mercenary.power) * (1 - s.hurt);
const roll = (w, lo, hi) => w.rng.range(lo, hi);

function makeLeg(w, from, to, stops, cargo, sender, owner, paid) {
  const path = [from], rest = []; for (const id of [...stops, to]) { const part = wayTo(w, path[path.length - 1], id); need(part, 'no_road', 'there is no road'); path.push(...part.slice(1)); if (id !== to) rest.push(path.length - 1); }
  return { from, to, path, rest, cargo, sender, owner, value: Math.max(valueOf(w, cargo), paid) }; // worth at least what the other side pays for it in cats
}
// One hiver takes the goods of a to b and brings the goods of b back to a.
function ship(w, { a, b, from, to, stops = [], give, get, trade = null, route = null, by = MESSENGER, company = null }) {
  const t = tradeOf(w), id = t.next++;
  const s = { id, trade, route, company, hiver: `${HIVERS[w.rng.int(HIVERS.length)]} ${10 + w.rng.int(90)}`, speed: by.speed, power: by.power, guard: 0, mercenary: 0, hurt: 0, insured: null, a, b, leg: 0, at: 0, gone: 0, wait: PACKING, why: 'packing', trap: null, incidents: [], started: w.tick, late: 0,
    legs: [makeLeg(w, from, to, stops, give, a, b, get.cats), makeLeg(w, to, from, [...stops].reverse(), get, b, a, give.cats)] };
  t.shipments.set(id, s); return s;
}

const hopsLeft = (s) => s.legs.reduce((n, l, i) => n + (i < s.leg ? 0 : l.path.length - 1 - (i === s.leg ? s.at : 0)), 0);
export const escortFee = (s, guard, mercenary) => Math.ceil((guard * ESCORT.guard.fee + mercenary * ESCORT.mercenary.fee) * (1 + hopsLeft(s) / 8));
export function premiumFor(w, s) { // the loss to be expected with the escort it has now, and a little for the company
  const lose = chanceToLose(powerOf(s)) * MEAN_LOSS; let p = 0;
  for (const l of s.legs) { let safe = 1, risk = 0; for (let i = 1; i < l.path.length; i++) { const d = danger(w, l.path[i - 1], l.path[i]); risk += safe * d * lose; safe *= 1 - d * lose; } p += risk * l.value; }
  return Math.max(5, Math.ceil(Math.max(p * (1 + LOADING), 0.02 * (s.legs[0].value + s.legs[1].value))));
}
// When it gets where, in days. Delays on the road are not in it: nobody knows those.
export function timing(w, s) {
  let d = s.wait; const stops = [], ends = [];
  for (let i = s.leg; i < s.legs.length; i++) {
    const l = s.legs[i];
    for (let k = i === s.leg ? s.at : 0; k < l.path.length - 1; k++) {
      d += (lengthOf(w, l.path[k], l.path[k + 1]) - (i === s.leg && k === s.at ? s.gone : 0)) / s.speed;
      if (l.rest.includes(k + 1)) { stops.push({ leg: i, site: l.path[k + 1], days: d }); d += STOP; }
    }
    ends[i] = d; if (i + 1 < s.legs.length) d += 1;
  }
  return { stops, there: ends[0] ?? 0, back: ends[1] ?? 0 };
}
export function whereIs(w, s) {
  const l = s.legs[s.leg], a = w.sites[l.path[s.at]], b = w.sites[l.path[Math.min(s.at + 1, l.path.length - 1)]], k = a === b ? 0 : Math.min(1, s.gone / lengthOf(w, a.id, b.id));
  return { x: Number((a.x + (b.x - a.x) * k).toFixed(1)), y: Number((a.y + (b.y - a.y) * k).toFixed(1)), from: a.id, next: b.id };
}
export function progress(w, s) { // 0 to 1, there and back
  let all = 0, done = 0; s.legs.forEach((l, i) => { for (let k = 0; k < l.path.length - 1; k++) { const d = lengthOf(w, l.path[k], l.path[k + 1]); all += d; done += i < s.leg || (i === s.leg && k < s.at) ? d : i === s.leg && k === s.at ? Math.min(d, s.gone) : 0; } }); return done / all;
}

function encounter(w, s) {
  const t = tradeOf(w), l = s.legs[s.leg]; let r = w.rng.next() * WEIGHT, threat = THREATS[0]; for (const x of THREATS) { if (r < x[3]) { threat = x; break; } r -= x[3]; }
  const [kind, lo, hi] = threat, enemy = roll(w, lo, hi) * roll(w, ...LUCK), own = powerOf(s) * roll(w, ...LUCK), near = l.path[s.at + 1]; const i = { day: w.tick, kind, site: near, won: own >= enemy, delay: 0, lost: 0, paid: 0 };
  if (i.won) { i.delay = 1 + w.rng.int(3); s.hurt = Math.min(0.5, s.hurt + 0.05); i.spoils = spoils(w, enemy); }
  else {
    i.delay = 4 + w.rng.int(8); s.hurt = Math.min(0.5, s.hurt + 0.2); const part = roll(w, 0.2, 0.8), before = valueOf(w, l.cargo), worth = l.value; // he gets up again and goes on: that is what he is known for
    if (s.guard && w.rng.chance(0.5)) s.guard--;
    const cats = Math.floor(l.cargo.cats * part), goods = []; for (const g of l.cargo.goods) { const x = g.n * part, n = Math.min(g.n, Math.floor(x) + (w.rng.chance(x % 1) ? 1 : 0)); if (n) goods.push({ ...g, n }); }
    remove(l.cargo, goods, cats); const gone = before - valueOf(w, l.cargo); i.lost = before > 0 ? Math.round((worth * gone) / before) : 0; l.value = worth - i.lost; i.goods = goods.map((g) => ({ sid: g.sid, n: g.n })); i.cats = cats;
    if (s.insured && i.lost > 0) { i.paid = i.lost; purseOf(w, l.owner).cats += i.paid; t.company -= i.paid; s.insured.paid += i.paid; }
  }
  s.incidents.push(i); s.late += i.delay; s.wait = i.delay; s.why = i.won ? 'fight' : 'robbed'; news(w, i.won ? 'held_up' : 'robbed', [s.a, s.b], { shipment: s.id, hiver: s.hiver, ...i, owner: l.owner });
}

function arrive(w, s) {
  const t = tradeOf(w), l = s.legs[s.leg]; add(purseOf(w, l.owner), l.cargo.goods, l.cargo.cats);
  news(w, s.leg ? 'returned' : 'delivered', [s.a, s.b], { shipment: s.id, trade: s.trade, route: s.route, hiver: s.hiver, to: l.owner, site: l.to, cats: l.cargo.cats, goods: l.cargo.goods.map((g) => ({ sid: g.sid, n: g.n })), late: s.late });
  l.cargo = { cats: 0, goods: [] }; l.arrived = w.tick;
  if (++s.leg < s.legs.length) { s.at = 0; s.gone = 0; s.trap = null; s.wait = 1; s.why = 'loading'; return; }
  t.shipments.delete(s.id); const d = t.trades.get(s.trade), r = t.routes.get(s.route); if (d) { d.state = 'done'; d.ended = w.tick; } if (r) { r.shipment = null; if (!r.left) endRoute(w, r, 'finished'); }
}

function travel(w, s) {
  if (s.wait > 0) { s.wait--; if (!s.wait) s.why = null; return; }
  let days = 1;
  while (days > 1e-9) {
    const l = s.legs[s.leg], from = l.path[s.at], to = l.path[s.at + 1], d = lengthOf(w, from, to);
    if (s.trap == null) s.trap = w.rng.chance(danger(w, from, to)) ? d * roll(w, 0.2, 0.9) : NO_TRAP;
    const goal = Math.min(d, s.trap), step = Math.min(goal - s.gone, days * s.speed); s.gone += Math.max(0, step); days -= Math.max(0, step) / s.speed;
    if (s.gone < goal - 1e-9) return;
    if (s.trap <= d) { s.trap = NO_TRAP; encounter(w, s); return; }
    s.at++; s.gone = 0; s.trap = null; s.hurt = Math.max(0, s.hurt - 0.05);
    if (s.at >= l.path.length - 1) { arrive(w, s); return; }
    if (l.rest.includes(s.at)) { s.wait = STOP; s.why = 'stop'; s.hurt = 0; news(w, 'stopped', [s.a, s.b], { shipment: s.id, hiver: s.hiver, site: l.path[s.at] }); return; }
  }
}
function endRoute(w, r, why) { r.state = 'ended'; r.why = why; r.ended = w.tick; news(w, 'route_ended', [r.a, r.b], { route: r.id, why }); }
function runRoute(w, r) {
  const t = tradeOf(w), pa = purseOf(w, r.a), pb = purseOf(w, r.b), c = COMPANIES[r.company]; if (r.shipment != null) return; // the last caravan is late: the next one waits for it
  const short = (p, bag) => { try { const goods = gather(w, p, bag); const half = Math.ceil(companyFee(w, r) / 2); need(p.cats >= bag.cats + half, 'no_cats', `the depot lacks ${bag.cats + half - p.cats} cats`); return { goods, half }; } catch (e) { if (e instanceof TradeError) return { why: e.message }; throw e; } };
  const x = short(pa, r.give), y = short(pb, r.want); r.next = w.tick + r.every;
  if (x.why || y.why) { r.missed++; news(w, 'route_missed', [r.a, r.b], { route: r.id, who_short: x.why ? r.a : r.b, why: x.why || y.why, missed: r.missed }); if (r.missed >= 3) endRoute(w, r, 'missed'); return; }
  remove(pa, x.goods, r.give.cats); remove(pb, y.goods, r.want.cats); pay(w, pa, x.half); pay(w, pb, y.half); r.missed = 0; r.done++; r.left--;
  const s = ship(w, { a: r.a, b: r.b, from: r.from, to: r.to, stops: r.stops, give: { cats: r.give.cats, goods: x.goods }, get: { cats: r.want.cats, goods: y.goods }, route: r.id, by: c, company: r.company }); r.shipment = s.id; extras(w, s, r.a, r.wish);
  news(w, 'departed', [r.a, r.b], { shipment: s.id, route: r.id, hiver: s.hiver, from: r.from, to: r.to });
}
export const companyFee = (w, r) => { const c = COMPANIES[r.company]; return Math.max(c.least, Math.ceil(c.rate * (wantValue(w, r.give) + wantValue(w, r.want)))); };
const wantValue = (w, bag) => bag.cats + bag.goods.reduce((n, g) => n + g.n * priceOf(w, g.sid), 0);
// Guards and insurance asked for beforehand. Without the cats for them the goods leave all the same.
function extras(w, s, id, wish) {
  const p = purseOf(w, id); if (!wish) return;
  for (const [on, what, run] of [[wish.guard || wish.mercenary, 'escort', () => hire(w, s, p, wish.guard, wish.mercenary)], [wish.insured, 'insurance', () => insure(w, s, id)]]) if (on) try { run(); } catch (e) { if (!(e instanceof TradeError)) throw e; news(w, 'without', [id], { shipment: s.id, what, why: e.message }); }
}
function hire(w, s, p, guard, mercenary) {
  need(whole(guard, 0, 99) && whole(mercenary, 0, 99) && guard + mercenary > 0, 'bad_request', 'how many?');
  need(s.guard + guard <= ESCORT.guard.most && s.mercenary + mercenary <= ESCORT.mercenary.most, 'too_many', `at most ${ESCORT.guard.most} guards and ${ESCORT.mercenary.most} mercenaries`);
  const fee = escortFee(s, guard, mercenary); pay(w, p, fee); s.guard += guard; s.mercenary += mercenary; return fee;
}
function insure(w, s, id) {
  need(!s.insured, 'already', 'it is insured already'); need(s.why === 'packing', 'too_late', 'it can only be insured before it leaves');
  const fee = premiumFor(w, s); pay(w, purseOf(w, id), fee); s.insured = { by: id, fee, paid: 0 }; return fee;
}

export function stepCaravans(w) {
  const t = w.trade; if (!t) return;
  for (const s of [...t.shipments.values()]) travel(w, s);
  for (const d of t.trades.values()) if (d.state === 'open' && w.tick >= d.expires) { giveBack(w, d); d.state = 'expired'; d.ended = w.tick; news(w, 'expired', [d.a], { trade: d.id }); }
  for (const r of t.routes.values()) if (r.state === 'active' && w.tick >= r.next && r.left > 0) runRoute(w, r); else if (r.state === 'open' && w.tick >= r.expires) endRoute(w, r, 'expired');
  if (w.tick % 200 === 0) for (const m of [t.trades, t.routes]) for (const [id, x] of m) if (x.ended != null && w.tick - x.ended > 3000) m.delete(id);
}

// ───────────── What players do ─────────────
// me: a character id. site(id): where a character is now, for the hiver to go to.
const giveBack = (w, d) => { add(purseOf(w, d.a), d.give.goods, d.give.cats + d.fee); tradeOf(w).company -= d.fee; d.give = { cats: 0, goods: [] }; };
const wishOf = (o) => { const x = o && typeof o === 'object' ? o : {}; const g = x.guard ?? 0, m = x.mercenary ?? 0; need(whole(g, 0, ESCORT.guard.most) && whole(m, 0, ESCORT.mercenary.most), 'too_many', `at most ${ESCORT.guard.most} guards and ${ESCORT.mercenary.most} mercenaries`); return { guard: g, mercenary: m, insured: x.insured === true }; };
const mine = (map, id, me, what) => { const x = map.get(id); need(x && (x.a === me || x.b === me || (x.b == null && x.state === 'open')), 'unknown', `unknown ${what}`); return x; };
const other = (exists, me, id) => { need(id == null || whole(id, 1, 1e9), 'bad_request', 'unknown character'); need(id !== me, 'yourself', 'you cannot trade with yourself'); need(id == null || exists(id), 'unknown', 'unknown character'); return id ?? null; };

// ───────────── The Red Caravaneer ─────────────
// The hiver who keeps the depot. His cats are the company's: fees in, insurance out, with credit to begin with. His goods are what he takes from
// those he beats on the road and what players sell him. He sells dearer than he buys.
export const KEEPER = { name: 'Red Caravaneer', buy: 1.25, sell: 0.6, credit: 20000, kinds: 60 };
export const keeperOf = (w) => (tradeOf(w).keeper ||= { cats: 0, goods: [], won: 0, sold: 0, bought: 0 });
export const keeperCats = (w) => Math.max(0, tradeOf(w).company + KEEPER.credit);
export const sellsFor = (w, sid) => Math.ceil(priceOf(w, sid) * KEEPER.buy), buysFor = (w, sid) => Math.floor(priceOf(w, sid) * KEEPER.sell);
function spoils(w, enemy) { // what the beaten leave behind: plain things (type 4), never more than they were worth fighting for
  const k = keeperOf(w); k.won++; if (k.goods.length >= KEEPER.kinds || !w.rng.chance(0.6)) return null;
  const pool = [...tradeOf(w).goods].filter(([, g]) => g.type === 4 && g.value > 0 && g.value <= 30 + enemy * 4); if (!pool.length) return null;
  const [sid] = pool[w.rng.int(pool.length)], g = cleanGood({ sid, n: 1 + w.rng.int(3) }); add(k, [g]); return { sid, n: g.n };
}
function shopGood(o) { need(typeof o.key === 'string' && o.key.length <= 500 && whole(o.n, 1, 9999), 'bad_request', 'which goods, and how many'); return { key: o.key, n: o.n }; }

export const TRADING = {
  npc_buy: (w, me, o) => { // from the caravaneer into the depot
    const q = shopGood(o), k = keeperOf(w), p = purseOf(w, me); need(k.goods.some((x) => x.key === q.key && x.n >= q.n), 'no_goods', 'the caravaneer has no longer that many'); const [g] = gather(w, k, { goods: [q] }), price = sellsFor(w, g.sid) * q.n; need(price > 0, 'unknown', 'that has no price');
    pay(w, p, price); remove(k, [g]); add(p, [g]); k.sold += q.n; return { fee: price };
  },
  npc_sell: (w, me, o) => { // from the depot to the caravaneer
    const q = shopGood(o), k = keeperOf(w), p = purseOf(w, me), [g] = gather(w, p, { goods: [q] }), price = buysFor(w, g.sid) * q.n; need(price > 0, 'unknown', 'he does not buy what has no price');
    need(k.goods.some((x) => x.key === g.key) || k.goods.length < KEEPER.kinds, 'too_many', 'he has no room for another kind of goods'); need(keeperCats(w) >= price, 'no_cats', `the caravaneer has only ${keeperCats(w)} cats`);
    remove(p, [g]); add(k, [g]); p.cats += price; tradeOf(w).company -= price; k.bought += q.n; return { fee: price };
  },
  offer: (w, me, o, { exists }) => { // { to: character | null, give: { cats, goods: [{ key, n }] }, want: { cats, goods: [{ sid, n, level }] }, wish }
    const t = tradeOf(w), p = purseOf(w, me), to = other(exists, me, o.to), give = cleanBag(o.give, 'key'), want = cleanBag(o.want, 'sid'), wish = wishOf(o.wish); need(!empty(give) || !empty(want), 'bad_request', 'an offer needs something'); need(!empty(give), 'bad_request', 'what do you give?');
    need([...t.trades.values()].filter((d) => d.a === me && d.state === 'open').length < MAX_OPEN, 'too_many', `at most ${MAX_OPEN} open offers`);
    for (const g of want.goods) need(t.goods.has(g.sid), 'unknown', 'nobody has told the caravan about those goods');
    const goods = gather(w, p, give), fee = feeFor(valueOf(w, { cats: give.cats, goods })); need(p.cats >= give.cats + fee, 'no_cats', `you need ${give.cats + fee} cats in the depot, ${fee} of them for the messenger`);
    remove(p, goods, give.cats); pay(w, p, fee); const d = { id: t.next++, a: me, b: to, open: to == null, give: { cats: give.cats, goods }, want, wish, fee, state: 'open', made: w.tick, expires: w.tick + OFFER_DAYS, shows: { give: { cats: give.cats, goods: goods.map((g) => ({ ...g })) } } };
    t.trades.set(d.id, d); news(w, 'offered', [me, to], { trade: d.id, open: d.open }); return { trade: d.id, fee };
  },
  accept: (w, me, o, { site }) => {
    const t = tradeOf(w), d = mine(t.trades, o.trade, me, 'offer'), p = purseOf(w, me); need(d.state === 'open', 'closed', 'that offer is closed'); need(d.a !== me, 'yourself', 'that is your own offer');
    const goods = gather(w, p, d.want), get = { cats: d.want.cats, goods }, fee = feeFor(valueOf(w, get)); need(p.cats >= get.cats + fee, 'no_cats', `you need ${get.cats + fee} cats in the depot, ${fee} of them for the messenger`);
    const from = site(d.a), to = site(me); const s = ship(w, { a: d.a, b: me, from, to, give: d.give, get, trade: d.id }); remove(p, goods, get.cats); pay(w, p, fee); // the way is found before anything is taken
    d.b = me; d.state = 'road'; d.shipment = s.id; d.give = { cats: 0, goods: [] }; d.shows.get = { cats: get.cats, goods: goods.map((g) => ({ ...g })) }; extras(w, s, d.a, d.wish);
    news(w, 'departed', [d.a, me], { shipment: s.id, trade: d.id, hiver: s.hiver, from, to }); return { shipment: s.id, fee };
  },
  decline: (w, me, o) => { const d = mine(tradeOf(w).trades, o.trade, me, 'offer'); need(d.state === 'open', 'closed', 'that offer is closed'); need(d.b === me, 'not_yours', 'that offer is for everybody'); giveBack(w, d); d.state = 'declined'; d.ended = w.tick; news(w, 'declined', [d.a, me], { trade: d.id }); return {}; },
  cancel: (w, me, o) => { const d = mine(tradeOf(w).trades, o.trade, me, 'offer'); need(d.a === me, 'not_yours', 'that is not your offer'); need(d.state === 'open', 'closed', 'that offer is closed'); giveBack(w, d); d.state = 'cancelled'; d.ended = w.tick; news(w, 'cancelled', [d.a, d.b], { trade: d.id }); return {}; },
  hire: (w, me, o) => { const s = mine(tradeOf(w).shipments, o.shipment, me, 'shipment'), fee = hire(w, s, purseOf(w, me), o.guard ?? 0, o.mercenary ?? 0); news(w, 'escorted', [s.a, s.b], { shipment: s.id, by: me, guard: s.guard, mercenary: s.mercenary }); return { fee }; },
  insure: (w, me, o) => { const s = mine(tradeOf(w).shipments, o.shipment, me, 'shipment'), fee = insure(w, s, me); news(w, 'insured', [s.a, s.b], { shipment: s.id, by: me }); return { fee }; },
  // A trade route: the same goods again and again. Either all of it, or { trade } of an earlier deal to repeat.
  route: (w, me, o, { exists, site }) => {
    const t = tradeOf(w); let to = o.to, give = o.give, want = o.want;
    if (o.trade != null) { const d = mine(t.trades, o.trade, me, 'trade'); need(d.shows.get, 'closed', 'that trade was never made'); const kinds = (b) => { const m = new Map(); for (const g of b.goods) m.set(g.sid, (m.get(g.sid) ?? 0) + g.n); return { cats: b.cats, goods: [...m].map(([sid, n]) => ({ sid, n })) }; }; [give, want] = d.a === me ? [kinds(d.shows.give), kinds(d.shows.get)] : [kinds(d.shows.get), kinds(d.shows.give)]; to = d.a === me ? d.b : d.a; }
    to = other(exists, me, to); need(to != null, 'bad_request', 'with whom?'); give = cleanBag(give, 'sid'); want = cleanBag(want, 'sid'); need(!empty(give) && !empty(want), 'bad_request', 'both sides must send something'); const wish = wishOf(o.wish), stops = o.stops ?? [];
    need(whole(o.every, ...EVERY), 'bad_request', `every ${EVERY[0]} to ${EVERY[1]} days`); need(whole(o.runs, 2, RUNS), 'bad_request', `2 to ${RUNS} journeys`); need(Object.hasOwn(COMPANIES, o.company), 'bad_request', 'unknown company');
    need(Array.isArray(stops) && stops.length <= MAX_STOPS && stops.every((x) => whole(x, 0, w.sites.length - 1)) && new Set(stops).size === stops.length, 'bad_request', `at most ${MAX_STOPS} different stops`); need([...t.routes.values()].filter((r) => r.a === me && r.ended == null).length < 6, 'too_many', 'at most 6 routes');
    for (const g of [...give.goods, ...want.goods]) need(t.goods.has(g.sid), 'unknown', 'nobody has told the caravan about those goods');
    const from = site(me), end = site(to), r = { id: t.next++, a: me, b: to, give, want, wish, every: o.every, runs: o.runs, left: o.runs, done: 0, missed: 0, company: o.company, stops: stops.filter((x) => x !== from && x !== end), from, to: end, state: 'open', made: w.tick, expires: w.tick + OFFER_DAYS, next: null, shipment: null };
    t.routes.set(r.id, r); news(w, 'route_offered', [me, to], { route: r.id }); return { route: r.id, fee: companyFee(w, r) };
  },
  accept_route: (w, me, o) => { const r = mine(tradeOf(w).routes, o.route, me, 'route'); need(r.state === 'open', 'closed', 'that route is closed'); need(r.b === me, 'not_yours', 'the other side must agree'); r.state = 'active'; r.next = w.tick + 1; news(w, 'route_agreed', [r.a, r.b], { route: r.id }); return {}; },
  end_route: (w, me, o) => { const r = mine(tradeOf(w).routes, o.route, me, 'route'); need(r.ended == null, 'closed', 'that route is closed'); endRoute(w, r, r.state === 'open' ? 'declined' : 'ended'); return {}; }, // a caravan on the road still arrives

  // ── Between the saved game and the depot ──
  // put: from the character to the depot; take: from the depot to the character. It happens when the game is next loaded.
  plan: (w, me, o) => { const p = purseOf(w, me), put = cleanBag(o.put, 'key'), take = cleanBag(o.take, 'key'); need(!p.moving, 'moving', 'the last handover is not finished'); const both = new Set(put.goods.map((g) => g.key)); need(!(put.cats && take.cats) && !take.goods.some((g) => both.has(g.key)), 'bad_request', 'not in and out at once'); need(p.cats >= take.cats, 'no_cats', `the depot has ${p.cats} cats`); gather(w, p, take); p.put = empty(put) ? null : put; p.take = empty(take) ? null : take; return {}; },
  begin: (w, me, o) => { // the game is about to change the saved game: what is taken leaves the depot now
    const p = purseOf(w, me); need(typeof o.txn === 'string' && /^[0-9a-f]{16,32}$/.test(o.txn), 'bad_request', 'a number for this handover is needed');
    if (p.moving?.txn === o.txn) return { put: p.moving.put, take: p.moving.take }; need(!p.moved.includes(o.txn), 'closed', 'that handover is over'); need(!p.moving, 'moving', 'the last handover is not finished'); need(p.put || p.take, 'nothing', 'nothing to hand over');
    const take = p.take ?? { cats: 0, goods: [] }; need(p.cats >= take.cats, 'no_cats', `the depot has ${p.cats} cats`); const goods = gather(w, p, take); remove(p, goods, take.cats); p.moving = { txn: o.txn, since: w.tick, put: p.put ?? { cats: 0, goods: [] }, take: { cats: take.cats, goods } }; p.put = p.take = null; return { put: p.moving.put, take: p.moving.take };
  },
  // put: what really left the saved game, with everything about it. back: what did not fit and stays in the depot.
  finish: (w, me, o) => {
    const p = purseOf(w, me); if (p.moved.includes(o.txn)) return { again: true }; const m = p.moving; need(m && m.txn === o.txn, 'unknown', 'unknown handover'); const put = o.put ?? {}, back = o.back ?? {}; need(whole(put.cats ?? 0, 0, m.put.cats) && whole(back.cats ?? 0, 0, m.take.cats) && (put.goods ?? []).length <= MAX_GOODS && (back.goods ?? []).length <= MAX_GOODS, 'bad_request', 'more than was agreed');
    const check = (list, agreed) => (list ?? []).map((x) => { const g = cleanGood(x), a = g && agreed.find((y) => y.key === g.key); need(a && g.n <= a.n, 'bad_request', 'more than was agreed'); return g; }), came = check(put.goods, m.put.goods), stay = check(back.goods, m.take.goods);
    need(new Set(came.map((g) => g.key)).size === came.length && new Set(stay.map((g) => g.key)).size === stay.length, 'bad_request', 'the same goods twice');
    add(p, came, put.cats ?? 0); add(p, stay, back.cats ?? 0); p.moving = null; p.moved.push(o.txn); if (p.moved.length > 40) p.moved.shift(); news(w, 'handed_over', [me], { cats: (put.cats ?? 0) - (m.take.cats - (back.cats ?? 0)), in: came.length, out: m.take.goods.length - stay.length, stayed: stay.length }); return {};
  },
};

// What a character has with them, in the saved game. It is told by the player's own game, so it is shown but never traded from.
export function reportStock(w, me, o) {
  need(whole(o.cats ?? 0, 0, 2e9) && Array.isArray(o.goods) && o.goods.length <= 1500, 'bad_request', 'cats and goods are needed'); const p = purseOf(w, me), goods = [];
  for (const x of o.goods) { const g = cleanGood(x); if (!g) continue; const where = text(x.where ?? '', 60) ?? '', have = goods.find((y) => y.key === g.key && y.where === where && y.worn === (x.worn === true)); if (have) have.n += g.n; else goods.push({ ...g, where, store: x.store === true, worn: x.worn === true }); }
  p.carried = { cats: o.cats ?? 0, goods, day: w.tick };
  const b = o.base; if (b && typeof b === 'object' && whole(b.buildings, 0, 1e5) && whole(b.members, 0, 1e5) && whole(b.everyone ?? 0, 0, 1e5) && Number.isFinite(b.x) && Number.isFinite(b.z) && Math.abs(b.x) < 1e7 && Math.abs(b.z) < 1e7) p.base = { buildings: b.buildings, members: b.members, everyone: b.everyone ?? 0, x: Math.round(b.x), y: Number.isFinite(b.y) && Math.abs(b.y) < 1e6 ? Math.round(b.y) : null, z: Math.round(b.z), day: w.tick }; // the player's own town, as last saved
  return { kinds: goods.length };
}
export const worth = (w, p) => { const c = p.carried, on = (f) => Math.round((c?.goods ?? []).filter(f).reduce((a, g) => a + g.n * priceOf(w, g.sid), 0)); return { cats: (c?.cats ?? 0) + p.cats, carriedCats: c?.cats ?? null, depotCats: p.cats, carried: on((g) => !g.store), stored: on((g) => g.store), depot: valueOf(w, { cats: 0, goods: p.goods }) }; };
