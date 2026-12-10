// Who plays, and for how long: the characters of each player, their first faction, and the season the world lives in.
// The in-game plugin asks for this when a player joins the server (GET /v1/me, POST /v1/play on the map port).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { BridgeError, cleanName } from './bridge.js';
import { log } from './sim.js';
import { titleOf } from './hierarchy.js';
import { realmOf } from './realm.js';
import { OFFICES, nobleStyle } from './empire.js';
import { postOf } from './units.js';
import { REGIONS, regionOf } from './mapapi.js';
import { FOUNDING, cleanBanner } from './banners.js';
import { purseOf } from './trade.js';

export const SEASON_DAYS = 63, MAX_CHARACTERS = 8;
const DAY = 86400000, HOUR = 3600000;
const need = (ok, code, message) => { if (!ok) throw new BridgeError(code, message); };
const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const sameName = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

// ───────────── Seasons ─────────────
// The id names the season's saved games, so a game saved before a wipe is never loaded after it.
export const newSeason = (n, now, days) => ({ n, id: crypto.randomBytes(3).toString('hex'), start: now, end: now + days * DAY, told: [] });

// A world from before seasons existed starts its first one now. An explicit length also applies to the running season.
export function ensureSeason(w, { now = Date.now(), days = null } = {}) {
  w.era ||= newSeason(1, now, days ?? SEASON_DAYS);
  if (days != null) w.era.end = w.era.start + days * DAY;
  return w.era;
}

// The next world keeps who owns which player name and which Discord user they are, and nothing else. Connections stay up.
export function carryPlayers(old, next, { now = Date.now(), days = SEASON_DAYS } = {}) {
  next.era = newSeason((old.era?.n ?? 0) + 1, now, days);
  for (const a of old.accounts?.values() ?? []) next.accounts.set(a.uid, { uid: a.uid, name: a.name, key: a.key ?? null, discord: a.discord ?? null, faction: null, member: null, site: null, pos: null, online: !!a.online, session: a.session ?? null, characters: [], character: null });
  return next;
}

const NOTICES = [[24 * HOUR, '24 hours'], [HOUR, 'one hour'], [10 * 60000, '10 minutes']];
export function announceEnd(w, now = Date.now()) { // tell everybody a day, an hour and ten minutes before the wipe
  const left = w.era.end - now, due = NOTICES.filter(([ms]) => left <= ms && !w.era.told.includes(ms));
  if (left <= 0 || !due.length) return null;
  w.era.told.push(...due.map(([ms]) => ms));
  return log(w, 'season_end', `Season ${w.era.n} ends in less than ${due[due.length - 1][1]}: the world will start anew`);
}

// ───────────── Characters ─────────────
export class Players {
  constructor({ getWorld, bridge, now = Date.now, discord = () => null, founding = FOUNDING }) { this.getWorld = getWorld; this.bridge = bridge; this.now = now; this.founding = founding; this.discord = discord; }

  #account(name, token) {
    need(typeof token === 'string' && /^[0-9a-f]{64}$/.test(token), 'bad_key', 'a 64-character hex key is required');
    need(typeof name === 'string' && name.length > 0 && name.length <= 64, 'bad_name', 'name is required');
    const a = [...(this.getWorld().accounts?.values() ?? [])].find((x) => x.name === name);
    if (a?.key) need(crypto.timingSafeEqual(Buffer.from(a.key), Buffer.from(hash(token))), 'name_owned', 'that player name belongs to somebody else');
    return a ?? null;
  }

  // Bring the list of characters up to date with what happened to the one being played.
  #sync(w, a) {
    a.characters ||= []; a.character ??= null;
    if (!a.characters.length && a.faction != null) { // an account from before there were characters
      const c = this.#make(w, a.name); c.faction = a.faction; c.member = a.member; a.characters.push(c); a.character = c.id;
    }
    const now = a.characters.find((c) => c.id === a.character);
    if (now) { now.faction = a.faction; now.member = a.member; }
    for (const c of a.characters) if (c.faction != null && !w.factions.get(c.faction)?.members.some((m) => m.id === c.member)) { c.faction = null; c.member = null; } // expelled, or the nation fell
    if (now) { a.faction = now.faction; a.member = now.member; }
  }
  #make(w, name) {
    const id = (w.nextCharacterId = (w.nextCharacterId ?? 0) + 1), plain = name.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
    return { id, name, faction: null, member: null, created: this.now(), played: null, save: `AoW-${w.era.id}-${id}${plain ? `-${plain}` : ''}` };
  }
  #show(w, c) {
    const f = c.faction != null ? w.factions.get(c.faction) : null, m = f?.members.find((x) => x.id === c.member);
    return { id: c.id, name: c.name, created: c.created, played: c.played, save: c.save, faction: f ? { id: f.id, name: f.name } : null, rank: m ? m.rank : null, title: m?.rank === 'ruler' ? titleOf(f, w.sites.filter((s) => s.owner === f.id).length) : null, spawn: c.spawn ?? null, ...(f ? {} : { founding: this.#founding(w, c) }) };
  }
  // Whether this character may found a nation: their own town in Kenshi (from the saved game), with enough buildings, and enough people there:
  // their faction's people near it, and the players who stand near it now.
  #founding(w, c) {
    const need_ = this.founding, b = w.trade ? purseOf(w, c.id).base ?? null : null; if (!need_) return { ok: true, buildings: b?.buildings ?? 0, people: b?.members ?? 0, need: null };
    let near = 0; if (b?.buildings) for (const o of w.accounts?.values() ?? []) if (o.online && o.character !== c.id && o.pos && (o.pos.x - b.x) ** 2 + (o.pos.z - b.z) ** 2 < need_.near ** 2) near++;
    const people = (b?.buildings ? b.members : 0) + near; return { ok: !!b && b.buildings >= need_.buildings && people >= need_.people, buildings: b?.buildings ?? 0, people, players: near, need: { buildings: need_.buildings, people: need_.people } };
  }

  season() { const e = this.getWorld().era; return { n: e.n, id: e.id, start: e.start, end: e.end, secondsLeft: Math.max(0, Math.round((e.end - this.now()) / 1000)) }; }

  me(name, token) {
    const w = this.getWorld(), a = this.#account(name, token); if (a) this.#sync(w, a);
    return { season: this.season(), player: { name, online: !!a?.online }, character: a?.character ?? null, characters: (a?.characters ?? []).map((c) => this.#show(w, c)), most: MAX_CHARACTERS, you: a?.online && a.key ? this.#you(w, a) : null, discord: this.discord() };
  }

  // What the player's own card, the map and Discord show. Only the owner of the name gets it, and of the others only players of the same nation.
  #seat(a) { const f = a.faction != null ? this.getWorld().factions.get(a.faction) : null, m = f?.members.find((x) => x.id === a.member); return m ? { f, m } : null; }
  #role(w, { f, m }) { return m.rank === 'ruler' ? titleOf(f, w.sites.filter((s) => s.owner === f.id).length) : m.office ? OFFICES[m.office].name : m.rank; }
  #hero(a) { return a.characters?.find((c) => c.id === a.character)?.name ?? a.name; }
  #you(w, a) {
    const s = this.#seat(a), p = this.bridge.whereIs(w, a), owner = p?.site.owner != null ? w.factions.get(p.site.owner) : null;
    return {
      name: this.#hero(a), faction: s ? { id: s.f.id, name: s.f.name } : null, role: s ? this.#role(w, s) : null, noble: s ? nobleStyle(w, s.f, s.m) : null, house: s?.m.house && s.f.empire ? s.f.empire.dynasty : null, jailed: !!s?.m.jail, post: s ? postOf(w, s.f, s.m) : null,
      place: p ? { x: p.x, y: p.y, site: p.site.id, name: p.site.name, region: REGIONS[regionOf(w, p.site)].name, owner: owner ? { id: owner.id, name: owner.name } : null, relation: p.relation } : null,
      friends: s ? [...w.accounts.values()].filter((b) => b !== a && b.online && b.faction === a.faction).map((b) => ({ b, q: this.#seat(b), at: this.bridge.whereIs(w, b) })).filter((x) => x.q && x.at).map(({ b, q, at }) => ({ name: this.#hero(b), role: this.#role(w, q), x: at.x, y: at.y })) : [],
    };
  }

  // { name, character: id | null, newName, faction: { choice: 'keep' | 'none' | 'join' | 'found', id, name } }
  // All or nothing: when the faction part is refused, no character is made and the old one stays.
  play(token, body) {
    need(body && typeof body === 'object' && !Array.isArray(body), 'bad_request', 'a JSON object is required');
    const w = this.getWorld(), a = this.#account(body.name, token);
    need(a?.online, 'offline', 'connect to the game server first');
    this.#sync(w, a);
    let c = null; const made = body.character == null, want = body.faction && typeof body.faction === 'object' ? body.faction : {}, choice = want.choice ?? 'keep';
    need(['keep', 'none', 'join', 'found'].includes(choice), 'bad_choice', 'faction.choice must be keep, none, join or found');
    if (made) {
      const name = cleanName(body.newName, 24);
      need([...name].length >= 2, 'bad_name', 'the name needs at least 2 letters');
      need(a.characters.length < MAX_CHARACTERS, 'too_many', `at most ${MAX_CHARACTERS} characters each season`);
      for (const o of w.accounts.values()) need(!(o.characters ?? []).some((x) => sameName(x.name, name)), 'name_taken', 'another character has that name');
      c = this.#make(w, name);
    } else { c = a.characters.find((x) => x.id === body.character); need(c, 'no_character', 'unknown character'); }

    const before = { faction: a.faction, member: a.member, character: a.character, site: a.site };
    const joins = choice === 'join' || choice === 'found';
    need(!joins || c.faction == null, 'already_member', 'this character already belongs to a nation');
    a.faction = c.faction; a.member = c.member; a.character = c.id;
    try {
      if (choice === 'found') {
        const banner = cleanBanner(want.banner) ?? (this.founding ? null : cleanBanner('dawn')); need(banner, 'needs_banner', 'choose a banner for the nation');
        const q = made ? { ok: !this.founding } : this.#founding(w, c); need(q.ok, 'needs_town', `a nation is founded from your own town in Kenshi: at least ${this.founding?.buildings} buildings and ${this.founding?.people} people of yours there`);
        const b = made || !this.founding ? null : purseOf(w, c.id).base; this.bridge.found(w, a, { name: want.name, ruler: c.name, at: b ? { x: b.x, z: b.z } : START, banner });
        const f = w.factions.get(a.faction); if (f && b?.y != null) f.home = { x: b.x, y: b.y, z: b.z }; // the founder's own town: where those who join it are put down
      }
      if (choice === 'join') { this.bridge.enlist(w, a, want.id, c.name); const f = w.factions.get(a.faction), at = f.home ?? w.ground?.[f.capital] ?? null; c.spawn = { faction: f.id, site: f.capital, ...(at ? { x: at.x, y: at.y, z: at.z } : { unknown: true }) }; } // to the capital, where somebody has stood before
    } catch (e) { Object.assign(a, before); throw e; }
    if (made) a.characters.push(c);
    if (before.character !== a.character) { a.site = null; this.bridge.swap(w, before, a); } // the other character goes to sleep
    c.faction = a.faction; c.member = a.member; c.played = this.now(); a.key ??= hash(token);
    return { season: this.season(), created: made, character: this.#show(w, c) };
  }

  // What players say to each other: the F1 screen shows it, and sends to it. Only for players who own their name.
  chat(name, token, since) { const a = this.#account(name, token); need(a?.key && a.key === hash(token), 'no_character', 'choose a character first'); const lines = this.bridge.chatSince(Number(since) || 0, a).slice(-100); return { seq: this.bridge.chatSeq, lines }; }
  say(token, body) { need(body && typeof body === 'object', 'bad_request', 'a JSON object is required'); const w = this.getWorld(), a = this.#account(body.name, token); need(a?.key && a.key === hash(token), 'no_character', 'choose a character first'); return { ok: true, line: this.bridge.say(w, a, body.text) }; }

  // The government of the nation of the character being played, and orders to it. Only for whoever owns the name.
  #commander(name, token) {
    const w = this.getWorld(), a = this.#account(name, token); need(a?.online, 'offline', 'connect to the game server first'); need(a.key, 'no_character', 'choose a character first');
    this.#sync(w, a); return { w, a, ...this.bridge.seat(w, a) };
  }
  realm(name, token) { const { w, f, m } = this.#commander(name, token); return realmOf(w, f, m); }
  order(token, body) { // { name, order: { type, … } }
    need(body && typeof body === 'object' && !Array.isArray(body), 'bad_request', 'a JSON object is required');
    const { w, a } = this.#commander(body.name, token); return { order: this.bridge.order(w, a, body.order) };
  }

  owner(name, token) { const w = this.getWorld(), a = this.#account(name, token); need(a?.key, 'no_character', 'choose a character first'); this.#sync(w, a); return { w, a }; } // also while they are away
  forget(uid) { const a = this.getWorld().accounts?.get(uid); if (a) a.key = null; return !!a; } // a player who lost their key: the next one to connect with the name owns it
}

// Discord Rich Presence: { "app": "<application id>", "map": "https://…", "image": "<art asset>", "trade": "https://discord.gg/…" }. Only app is needed. The id is public, not a secret.
// The file is read again when it changes, so it can be added while the server runs.
export function discordFrom(file) {
  let at = null, value = null; const link = (v) => (typeof v === 'string' && /^https:\/\/[^\s"<>]{4,400}$/.test(v) ? v : null);
  return () => {
    let t; try { t = fs.statSync(file).mtimeMs; } catch { at = null; return (value = null); }
    if (t === at) return value;
    at = t; value = null;
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8')); if (typeof j.app !== 'string' || !/^\d{17,20}$/.test(j.app)) throw new Error('"app" must be the application id, 17 to 20 digits, in quotes');
      value = { app: j.app, map: link(j.map), image: typeof j.image === 'string' && /^[\w:/.-]{1,200}$/.test(j.image) ? j.image : null, trade: link(j.trade) };
    } catch (e) { console.error(`ignoring ${file}: ${e.message}`); }
    return value;
  };
}

// Where new characters begin: The Hub, in Kenshi units (from KenshiMP's own test notes). A nation founded on joining starts on the nearest free land.
export const START = { x: -51200, z: 2700 };
