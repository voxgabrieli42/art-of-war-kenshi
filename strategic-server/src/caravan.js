// What a player sees of Crimson Caravan, from the game (GET and POST /v1/trade) or from Discord (the bot, with its own key).
// Both give the same orders for the same character: the rules are in trade.js.
import crypto from 'node:crypto';
import { BridgeError } from './bridge.js';
import { START } from './players.js';
import { talk } from './talk.js';
import { KEEPER, keeperCats, keeperOf, sellsFor, buysFor, COMPANIES, ESCORT, EVERY, RUNS, MAX_STOPS, PACKING, STOP, TRADING, TradeError, companyFee, escortFee, learnGoods, nameOf, powerOf, premiumFor, priceOf, progress, purseOf, reportStock, timing, tradeOf, valueOf, whereIs, worth, danger, chanceToLose } from './trade.js';

export const GROUND_NEAR = 8000; // Kenshi units from the middle of a place
const need = (ok, code, message) => { if (!ok) throw new BridgeError(code, message); };
const CODE_MS = 10 * 60000, LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const isDiscord = (x) => typeof x === 'string' && /^\d{17,20}$/.test(x);

export class Caravan {
  constructor({ getWorld, bridge, players, speed = () => 1, now = Date.now }) { this.getWorld = getWorld; this.bridge = bridge; this.players = players; this.speed = speed; this.now = now; this.codes = new Map(); this.tries = new Map(); }

  // ── who is who ──
  #people(w) { const m = new Map(); for (const a of w.accounts?.values() ?? []) for (const c of a.characters ?? []) m.set(c.id, { a, c }); return m; }
  #nation(w, { a, c }) { return w.factions.get(a.character === c.id ? a.faction : c.faction)?.name ?? null; }
  // Where the hiver goes to find somebody: where they are, or where they were last seen, or their capital, or where everybody starts.
  site(w, id) {
    const p = purseOf(w, id), q = this.#people(w).get(id), at = q && q.a.character === id ? this.bridge.whereIs(w, q.a) : null; if (at) p.site = at.site.id;
    return p.site ?? w.factions.get(q?.a.character === id ? q.a.faction : q?.c.faction)?.capital ?? this.bridge.siteAt(w, START.x, START.z).id;
  }
  #do(w, me, o) {
    need(o && typeof o === 'object' && !Array.isArray(o) && Object.hasOwn(TRADING, o.type), 'bad_request', 'unknown trade order'); const all = this.#people(w);
    try { return TRADING[o.type](w, me, o, { exists: (id) => all.has(id), site: (id) => this.site(w, id) }); } catch (e) { if (e instanceof TradeError) throw new BridgeError(e.code, e.message); throw e; }
  }

  // ── from the game ──
  #player(name, token) { const { w, a } = this.players.owner(name, token), c = a.characters.find((x) => x.id === a.character); need(c, 'no_character', 'choose a character first'); return { w, a, c }; }
  view(name, token) { const { w, a, c } = this.#player(name, token); return this.document(w, a, c); }
  goods(name, token) { const { w } = this.#player(name, token); return { goods: [...tradeOf(w).goods].map(([sid, g]) => ({ sid, name: g.name, value: g.value, ...(g.type != null ? { type: g.type } : {}) })) }; }
  act(token, body) { // { name, do: { type, … } }
    need(body && typeof body === 'object' && !Array.isArray(body), 'bad_request', 'a JSON object is required'); const { w, a, c } = this.#player(body.name, token), o = body.do; let r;
    if (o?.type === 'link') r = { code: this.#code(a) }; else if (o?.type === 'unlink') { a.discord = null; r = {}; } else if (o?.type === 'stock') { try { need(o.character === c.id, 'other', 'that is another character'); r = reportStock(w, c.id, o); this.#ground(w, o.at); } catch (e) { throw e instanceof TradeError ? new BridgeError(e.code, e.message) : e; } } else if (o?.type === 'spawned') { c.spawn = null; r = {}; } else if (o?.type === 'talk') r = { reply: talk(this.document(w, a, c), o.text, o.lang) }; else if (o?.type === 'goods') { try { r = { learned: learnGoods(w, o.goods) }; } catch (e) { throw e instanceof TradeError ? new BridgeError(e.code, e.message) : e; } }
    else r = this.#do(w, c.id, o);
    return { ok: true, ...r };
  }

  // Ground where somebody has stood, near the middle of a place of the map: where players joining a nation can be put down safely.
  #ground(w, at) {
    if (!at || ![at.x, at.y, at.z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e7)) return; const s = this.bridge.siteAt(w, at.x, at.z), g = s && this.bridge.toGame(w, s);
    if (g && Math.hypot(g.x - at.x, g.z - at.z) < GROUND_NEAR) (w.ground ||= {})[s.id] = { x: Math.round(at.x), y: Math.round(at.y), z: Math.round(at.z), day: w.tick };
  }

  // ── from Discord ──
  #code(a) { for (const [k, v] of this.codes) if (v.uid === a.uid || v.until < this.now()) this.codes.delete(k); const code = Array.from(crypto.randomBytes(8), (b) => LETTERS[b % LETTERS.length]).join(''); this.codes.set(code, { uid: a.uid, until: this.now() + CODE_MS }); return code; }
  #linked(user) { need(isDiscord(user), 'bad_request', 'unknown Discord user'); const w = this.getWorld(), a = [...(w.accounts?.values() ?? [])].find((x) => x.discord === user); need(a, 'not_linked', 'link your character first'); const c = a.characters?.find((x) => x.id === a.character); need(c, 'no_character', 'choose a character first'); return { w, a, c }; }
  link(user, code) {
    need(isDiscord(user), 'bad_request', 'unknown Discord user'); const t = this.now(), tries = (this.tries.get(user) ?? []).filter((x) => t - x < CODE_MS); need(tries.length < 8, 'locked', 'too many wrong codes; wait ten minutes');
    const k = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''), v = this.codes.get(k); if (!v || v.until < t) { tries.push(t); this.tries.set(user, tries); throw new BridgeError('bad_code', 'that code is wrong or too old'); }
    const w = this.getWorld(), a = w.accounts.get(v.uid); need(a, 'bad_code', 'that code is wrong or too old'); this.codes.delete(k); for (const x of w.accounts.values()) if (x.discord === user) x.discord = null; a.discord = user; return { name: a.characters?.find((x) => x.id === a.character)?.name ?? a.name };
  }
  viewFor(user) { const { w, a, c } = this.#linked(user); return this.document(w, a, c); }
  actFor(user, o) { const { w, c } = this.#linked(user); need(!['begin', 'finish'].includes(o?.type), 'bad_request', 'only the game can do that'); return { ok: true, ...this.#do(w, c.id, o) }; }
  profile(who) { // anybody's: by Discord user or by character
    const w = this.getWorld(), all = this.#people(w), q = isDiscord(who) ? [...all.values()].find((x) => x.a.discord === who && x.a.character === x.c.id) : all.get(Number(who)); need(q, 'unknown', 'unknown character'); return this.#profile(w, q);
  }
  // Everything the bot shows by itself. since: the last news it has told.
  state(since = 0) {
    const w = this.getWorld(), t = tradeOf(w), all = this.#people(w), P = (id) => this.#person(w, all, id, true), fresh = t.news.filter((n) => n.seq > since).slice(0, 100);
    return {
      season: w.era?.id ?? null, day: w.tick, speed: this.speed(), seq: t.seq,
      news: fresh.map((n) => ({ ...n, people: n.who.map(P), siteName: n.site != null ? w.sites[n.site].name : null, goods: n.goods?.map((g) => ({ ...g, name: nameOf(w, g.sid) })), deal: this.#trade(w, all, t.trades.get(n.trade ?? t.shipments.get(n.shipment)?.trade), null, true), line: this.#route(w, all, t.routes.get(n.route ?? t.shipments.get(n.shipment)?.route), null, true) })),
      shipments: [...t.shipments.values()].map((s) => this.#shipment(w, all, s, null, true)), offers: [...t.trades.values()].filter((d) => d.state === 'open' && d.open).map((d) => this.#trade(w, all, d, null, true)),
      people: [...all.values()].filter((x) => x.a.character === x.c.id).map((x) => P(x.c.id)), goods: [...t.goods].map(([sid, g]) => ({ sid, name: g.name, value: g.value })), places: w.sites.map((s) => ({ id: s.id, name: s.name })),
    };
  }

  // ── documents ──
  #person(w, all, id, full = false) { const q = all.get(id); return q ? { id, name: q.c.name, nation: this.#nation(w, q), online: !!q.a.online && q.a.character === id, ...(full ? { discord: q.a.character === id ? q.a.discord ?? null : null } : {}) } : id == null ? null : { id, name: '?', nation: null, online: false }; }
  #profile(w, q) { const p = purseOf(w, q.c.id), x = worth(w, p); return { ...this.#person(w, this.#people(w), q.c.id), ...x, value: x.cats + x.carried + x.stored + x.depot, seen: p.carried?.day ?? null, trades: [...tradeOf(w).trades.values()].filter((d) => d.state === 'done' && (d.a === q.c.id || d.b === q.c.id)).length }; }
  #bag(w, b) { return b ? { cats: b.cats, goods: b.goods.map((g) => this.#good(w, g)), value: Math.round(b.cats + b.goods.reduce((a, g) => a + g.n * priceOf(w, g.sid), 0)) } : null; }
  #good(w, g) { return { key: g.key, sid: g.sid, name: nameOf(w, g.sid), n: g.n, level: g.level ?? 0, value: priceOf(w, g.sid), ...(g.where != null ? { where: g.where, store: !!g.store, worn: !!g.worn } : {}) }; }
  #seconds(days) { const v = this.speed(); return v > 0 ? Math.round(days / v) : null; } // null: the world stands still
  #trade(w, all, d, me, full) {
    if (!d) return null; const P = (id) => this.#person(w, all, id, full);
    return { id: d.id, a: P(d.a), b: P(d.b), open: d.open, state: d.state, give: this.#bag(w, d.shows.give), want: this.#bag(w, d.shows.get ?? d.want), shipment: d.shipment ?? null, wish: d.wish, day: d.made, mine: d.a === me, forMe: d.state === 'open' && d.a !== me, secondsLeft: d.state === 'open' ? this.#seconds(d.expires - w.tick) : null };
  }
  #shipment(w, all, s, me, full) {
    const P = (id) => this.#person(w, all, id, full), l = s.legs[s.leg], at = whereIs(w, s), time = timing(w, s), N = (id) => w.sites[id].name; let risk = 1; for (let i = s.at + 1; i < l.path.length; i++) risk *= 1 - danger(w, l.path[i - 1], l.path[i]) * chanceToLose(powerOf(s));
    return {
      id: s.id, trade: s.trade, route: s.route, hiver: s.hiver, company: s.company ? COMPANIES[s.company].name : null, a: P(s.a), b: P(s.b), x: at.x, y: at.y, near: N(at.from), next: N(at.next), leg: s.leg, progress: Number(progress(w, s).toFixed(4)), doing: s.why ?? 'road', secondsToLeave: s.why === 'packing' ? this.#seconds(s.wait) : null,
      from: N(s.legs[0].from), to: N(s.legs[0].to), fromAt: [w.sites[s.legs[0].from].x, w.sites[s.legs[0].from].y], toAt: [w.sites[s.legs[0].to].x, w.sites[s.legs[0].to].y], path: l.path.map((id) => [Math.round(w.sites[id].x), Math.round(w.sites[id].y)]), passed: s.at,
      secondsThere: s.leg === 0 ? this.#seconds(time.there) : null, secondsBack: this.#seconds(time.back), stops: time.stops.map((x) => ({ name: N(x.site), leg: x.leg, seconds: this.#seconds(x.days) })), late: s.late, lateSeconds: this.#seconds(s.late),
      cargo: s.legs.map((x) => this.#bag(w, x.cargo)), value: s.legs.reduce((v, x) => v + x.value, 0), guard: s.guard, mercenary: s.mercenary, strength: Math.round(powerOf(s)), risk: Number((1 - risk).toFixed(3)), insured: !!s.insured, paid: s.insured?.paid ?? 0,
      premium: !s.insured && s.why === 'packing' ? premiumFor(w, s) : null, guardFee: s.guard < ESCORT.guard.most ? escortFee(s, 1, 0) : null, mercenaryFee: s.mercenary < ESCORT.mercenary.most ? escortFee(s, 0, 1) : null, incidents: s.incidents.slice(-5).map((i) => ({ ...i, site: N(i.site), goods: i.goods?.map((g) => ({ ...g, name: nameOf(w, g.sid) })) })), mine: s.a === me || s.b === me,
    };
  }
  #route(w, all, r, me, full) {
    if (!r) return null; const P = (id) => this.#person(w, all, id, full), N = (id) => w.sites[id].name;
    return { id: r.id, a: P(r.a), b: P(r.b), state: r.state, why: r.why ?? null, give: this.#bag(w, r.give), want: this.#bag(w, r.want), company: COMPANIES[r.company].name, every: r.every, everySeconds: this.#seconds(r.every), runs: r.runs, left: r.left, done: r.done, missed: r.missed, fee: companyFee(w, r), from: N(r.from), to: N(r.to), stops: r.stops.map(N), wish: r.wish, shipment: r.shipment, nextSeconds: r.state === 'active' && r.left ? this.#seconds(Math.max(0, r.next - w.tick)) : null, mine: r.a === me, forMe: r.state === 'open' && r.b === me };
  }
  document(w, a, c) {
    const t = tradeOf(w), p = purseOf(w, c.id), all = this.#people(w), me = c.id, here = this.site(w, me);
    return {
      season: w.era?.id ?? null, day: w.tick, speed: this.speed(),
      you: { ...this.#profile(w, { a, c }), save: c.save, spawn: c.spawn ?? null, place: w.sites[here].name, depotValue: worth(w, p).depot, depot: p.goods.map((g) => this.#good(w, g)), has: (p.carried?.goods ?? []).map((g) => this.#good(w, g)), put: p.put, take: p.take, moving: p.moving?.txn ?? null, discord: !!a.discord },
      people: [...all.values()].filter((x) => x.a.character === x.c.id && x.c.id !== me).map((x) => this.#person(w, all, x.c.id)),
      trades: [...t.trades.values()].filter((d) => d.a === me || d.b === me || (d.state === 'open' && d.open)).sort((x, y) => y.id - x.id).slice(0, 60).map((d) => this.#trade(w, all, d, me)),
      shipments: [...t.shipments.values()].filter((s) => s.a === me || s.b === me).map((s) => this.#shipment(w, all, s, me)),
      routes: [...t.routes.values()].filter((r) => r.a === me || r.b === me).sort((x, y) => y.id - x.id).slice(0, 30).map((r) => this.#route(w, all, r, me)),
      news: t.news.filter((n) => n.who.includes(me)).slice(-20).reverse().map((n) => ({ ...n, siteName: n.site != null ? w.sites[n.site].name : null })),
      rules: { companies: Object.entries(COMPANIES).map(([id, x]) => ({ id, ...x })), escort: ESCORT, every: EVERY, runs: RUNS, stops: MAX_STOPS, packingSeconds: this.#seconds(PACKING), stopSeconds: this.#seconds(STOP) },
      worth: valueOf(w, { cats: p.cats, goods: p.goods }),
      keeper: { name: KEEPER.name, cats: keeperCats(w), buy: KEEPER.buy, sell: KEEPER.sell, kinds: KEEPER.kinds, won: keeperOf(w).won, sold: keeperOf(w).sold, bought: keeperOf(w).bought, goods: keeperOf(w).goods.map((g) => ({ ...this.#good(w, g), price: sellsFor(w, g.sid) })), offers: p.goods.map((g) => ({ key: g.key, price: buysFor(w, g.sid) })) },
    };
  }
}
