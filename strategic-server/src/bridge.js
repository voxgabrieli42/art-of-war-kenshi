// The bridge: how a Kenshi game server (the plugin side) talks to the strategic server.
// Transport-independent: a connection is any object with send(obj) and close(). See ../../docs/BRIDGE.md.
//
//   uplink   (game -> strategy): requests and facts: players joining, positions, kills, crimes, commands
//   downlink (strategy -> game): a numbered event stream that survives reconnects, plus direct replies
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { addPlayerFaction, breakaway, NEWCOMER_DAYS, newcomer, issueOrder, setPlayerOnline, commitCrime, rulerOf, seasonOf, lordOf, atWar, OFFENCES } from './sim.js';
import { KIT } from './battle.js';

export const PROTOCOL = 1;
export const MAX_LINE = 64 * 1024;
const BUFFER_SIZE = 5000;
export const HIDDEN = new Set(['intrigue', 'presence', 'edict']); // secrets stay on the strategic side (fog of war); an edict is known abroad when a messenger takes it there
// A CANDIDATE for the world bounds in Kenshi units, from one community report (a Steam post puts the map corner at
// -147456,-147456, units of 1/10 m): UNVERIFIED. It stays flagged uncalibrated until measured with tools/calibrate-map.js.
const CHAT_KEPT = 200, CHAT_SIGHT = 3000; // sight: about as far as the camera shows other people in Kenshi
export const chatText = (v) => { if (typeof v !== 'string') return null; const t = v.replace(/[\x00-\x1f\x7f]/g, ' ').trim(); return t && [...t].length <= 200 ? t : null; };
export const DEFAULT_MAP = { minX: -147456, maxX: 147456, minZ: -147456, maxZ: 147456, calibrated: false };

// Validates four bounds in Kenshi units and marks them calibrated. Throws a readable error otherwise.
export function normalizeMap({ minX, maxX, minZ, maxZ }) {
  const p = [minX, maxX, minZ, maxZ];
  if (p.some((x) => typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > 1e7)) throw new Error('map bounds must be four finite numbers: minX,maxX,minZ,maxZ');
  if (minX >= maxX || minZ >= maxZ) throw new Error('map bounds need minX < maxX and minZ < maxZ');
  return { minX, maxX, minZ, maxZ, calibrated: true };
}
// "minX,maxX,minZ,maxZ", e.g. BRIDGE_MAP=-60000,60000,-45000,45000
export function parseMap(text) {
  const p = String(text).split(',').map((x) => Number(x.trim()));
  if (p.length !== 4) throw new Error('BRIDGE_MAP must be four numbers: minX,maxX,minZ,maxZ');
  try { return normalizeMap({ minX: p[0], maxX: p[1], minZ: p[2], maxZ: p[3] }); } catch (e) { throw new Error(`BRIDGE_MAP: ${e.message}`); }
}

// Suggest map bounds from observed player positions. Uses robust percentiles so one glitchy teleport cannot stretch
// the map, then adds a margin. Returns null when there is not enough data to say anything useful.
export function suggestMap(points, { margin = 0.03, minSamples = 200, trim = 0.005 } = {}) {
  const xs = [], zs = [];
  for (const p of points) if (p && Number.isFinite(p.x) && Number.isFinite(p.z) && Math.abs(p.x) < 1e7 && Math.abs(p.z) < 1e7) { xs.push(p.x); zs.push(p.z); }
  if (xs.length < minSamples) return { ok: false, samples: xs.length, reason: `need at least ${minSamples} position samples, have ${xs.length}` };
  xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
  const q = (arr, f) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(f * (arr.length - 1))))];
  let minX = q(xs, trim), maxX = q(xs, 1 - trim), minZ = q(zs, trim), maxZ = q(zs, 1 - trim);
  const padX = (maxX - minX) * margin, padZ = (maxZ - minZ) * margin;
  minX -= padX; maxX += padX; minZ -= padZ; maxZ += padZ;
  const round = (v) => Math.round(v / 100) * 100;
  const map = { minX: round(minX), maxX: round(maxX), minZ: round(minZ), maxZ: round(maxZ) };
  const warnings = [];
  if (map.maxX - map.minX < 2000 || map.maxZ - map.minZ < 2000) warnings.push('the observed area is tiny: have players explored the whole world?');
  const ratio = (map.maxX - map.minX) / Math.max(1, map.maxZ - map.minZ);
  if (ratio > 4 || ratio < 0.25) warnings.push(`the area is very lopsided (width/height ${ratio.toFixed(1)}): is exploration only along one axis?`);
  // How much of that box has actually been visited (16 x 16 cells): edges alone are not exploration.
  const cells = new Set(); const cw = (map.maxX - map.minX) / 16, ch = (map.maxZ - map.minZ) / 16;
  for (const p of points) if (p && Number.isFinite(p.x) && Number.isFinite(p.z)) { const cx = Math.floor((p.x - map.minX) / cw), cz = Math.floor((p.z - map.minZ) / ch); if (cx >= 0 && cx < 16 && cz >= 0 && cz < 16) cells.add(cx * 16 + cz); }
  const coverage = cells.size / 256;
  if (coverage < 0.05) warnings.push(`only ${(coverage * 100).toFixed(1)}% of the area has been visited: the bounds come from a few spots, so explore more before trusting them`);
  return { ok: true, samples: xs.length, coverage: Number(coverage.toFixed(3)), map, env: `BRIDGE_MAP=${map.minX},${map.maxX},${map.minZ},${map.maxZ}`, warnings };
}

export class BridgeError extends Error { constructor(code, message) { super(message); this.code = code; } }
const need = (cond, code, msg) => { if (!cond) throw new BridgeError(code, msg); };

// ───────────── Authentication ─────────────
export const proofFor = (keyHex, nonce, id) => crypto.createHmac('sha256', Buffer.from(keyHex, 'hex')).update(`${nonce}:${id}`).digest('hex');

export function loadOrCreateKey(file) {
  if (fs.existsSync(file)) {
    const k = fs.readFileSync(file, 'utf8').trim();
    if (!/^[0-9a-f]{64}$/.test(k)) throw new Error(`${file} is not a 64-character hex key`);
    return k;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const k = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(file, k + '\n', { mode: 0o600 });
  return k;
}

// ───────────── Validation ─────────────
const isNum = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7;
const isUid = (v) => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(v);
export const cleanName = (v, max = 30) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max) : '');
export const cleanOrder = (o) => {
  need(o && typeof o === 'object' && typeof o.type === 'string', 'bad_order', 'order.type is required');
  const out = {};
  for (const k of ['type', 'job', 'rank', 'offence', 'punishment', 'building', 'kind', 'office', 'edict', 'proposal', 'means', 'movement', 'method', 'order', 'role', 'as']) if (typeof o[k] === 'string') out[k] = o[k].slice(0, 40);
  for (const k of ['name', 'text']) if (typeof o[k] === 'string') out[k] = cleanName(o[k], k === 'text' ? 160 : 40); // other players read these
  for (const k of ['member', 'site', 'from', 'to', 'amount', 'days', 'army', 'general', 'faction', 'unit', 'with', 'band', 'id', 'target', 'war', 'cities', 'politics']) if (isNum(o[k])) out[k] = o[k];
  for (const k of ['on', 'force', 'levy']) if (typeof o[k] === 'boolean') out[k] = o[k];
  if (o.kit && typeof o.kit === 'object' && !Array.isArray(o.kit)) { out.kit = {}; for (const [k, v] of Object.entries(o.kit).slice(0, 10)) if (Object.hasOwn(KIT, k) && (isNum(v) || typeof v === 'boolean')) out.kit[k] = v; } // only known equipment; amounts are checked by battle.js
  return out;
};

// After a restart no game server is connected yet, so nobody is online. Human-led factions go to sleep
// (protected) until their game server reconnects and its players join again.
export function markEveryoneOffline(w) {
  for (const a of w.accounts?.values() ?? []) { a.online = false; a.session = null; }
  for (const f of w.factions.values()) if (f.kind === 'player' && !f.bot) f.online = false;
}

export class Bridge {
  constructor({ getWorld, key, map = DEFAULT_MAP, now = Date.now, maxSessions = 4 }) {
    this.getWorld = getWorld; this.key = key; this.map = map; this.now = now; this.maxSessions = maxSessions;
    this.sessions = new Set(); this.buffer = []; this.seq = 0; this.failures = new Map(); this.chats = []; this.chatSeq = 0; // chats: the last lines said, in the game or on the F1 screen
    this.lastWorld = null;
    this.seen = []; this.seenAt = 0; // a ring of recent player positions, for map calibration
    this.epoch = crypto.randomBytes(8).toString('hex'); // names this numbering of messages; it changes on restart or when the world is replaced
  }

  // ── connections ──
  connect(transport, remote = 'local') {
    if (this.sessions.size >= this.maxSessions) { transport.send({ t: 'error', code: 'busy', message: 'too many game servers connected' }); transport.close(); return null; }
    const s = { transport, remote, nonce: crypto.randomBytes(16).toString('hex'), authed: false, gameId: null, opened: this.now(), last: this.now(), tokens: 200, refilled: this.now(), strikes: 0 };
    this.sessions.add(s);
    transport.send({ t: 'hello', v: PROTOCOL, nonce: s.nonce, server: 'art-of-war-kenshi', day: this.getWorld().tick });
    return s;
  }

  disconnect(s) {
    if (!this.sessions.delete(s)) return;
    const w = this.getWorld(), acc = w.accounts;
    if (acc) for (const a of acc.values()) if (a.session === s) { this.#setOffline(w, a); }
  }

  #close(s, code, message) { this.#direct(s, { t: 'error', code, message }); s.transport.close(); this.disconnect(s); }
  #direct(s, msg) { try { s.transport.send(msg); } catch { /* the connection is gone; disconnect handles cleanup */ } }

  // ── incoming messages ──
  receive(s, msg) {
    if (!this.sessions.has(s)) return;
    const t = this.now();
    s.tokens = Math.min(200, s.tokens + ((t - s.refilled) / 1000) * 200); s.refilled = t; s.last = t;
    if (--s.tokens < 0) { if (++s.strikes >= 3) return this.#close(s, 'rate_limited', 'too many messages'); return this.#direct(s, { t: 'error', code: 'rate_limited', message: 'slow down' }); }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return this.#direct(s, { t: 'error', code: 'bad_message', message: 'a message is an object with a string "t"' });
    if (!s.authed) return msg.t === 'auth' ? this.#auth(s, msg) : this.#close(s, 'auth_required', 'authenticate first');
    const id = msg.id;
    try {
      const h = this.handlers[msg.t];
      need(h, 'unknown_message', `unknown message type "${String(msg.t).slice(0, 30)}"`);
      const res = h.call(this, s, msg, this.getWorld());
      if (id !== undefined && res !== undefined) this.#direct(s, { t: 'result', id, ok: true, ...res });
    } catch (e) {
      if (!(e instanceof BridgeError)) { console.error('bridge handler failed:', e); e = new BridgeError('internal', 'internal error'); }
      this.#direct(s, { t: 'error', ...(id !== undefined ? { id } : {}), code: e.code, message: e.message });
    }
  }

  #auth(s, m) {
    const addr = s.remote, now = this.now();
    const recent = (this.failures.get(addr) || []).filter((x) => now - x < 60000);
    if (recent.length >= 5) return this.#close(s, 'locked', 'too many failed attempts; wait a minute');
    const okShape = m.v === PROTOCOL && typeof m.id === 'string' && /^[A-Za-z0-9_.:-]{1,48}$/.test(m.id) && typeof m.proof === 'string' && /^[0-9a-f]{64}$/.test(m.proof);
    const expected = okShape ? proofFor(this.key, s.nonce, m.id) : null;
    if (!okShape || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(m.proof))) {
      recent.push(now); this.failures.set(addr, recent);
      return this.#close(s, 'auth_failed', okShape ? 'bad proof' : 'malformed auth');
    }
    for (const o of [...this.sessions]) if (o !== s && o.authed && o.gameId === m.id) { this.#direct(o, { t: 'error', code: 'replaced', message: 'another connection took over this game id' }); o.transport.close(); this.disconnect(o); }
    s.authed = true; s.gameId = m.id;
    const w = this.getWorld();
    if (!this.lastWorld) this.#rebaseline(w);
    const resume = Number.isInteger(m.resume) && m.resume >= 0 ? m.resume : 0;
    const oldest = this.buffer.length ? this.buffer[0].seq : this.seq + 1;
    // A resume number only means something within the numbering (epoch) it came from, and only while we still hold what they missed.
    const gap = resume > 0 && (m.epoch !== this.epoch || resume < oldest - 1);
    this.#direct(s, { t: 'ready', v: PROTOCOL, game: m.id, seq: this.seq, day: w.tick, season: seasonOf(w.tick), map: this.map, epoch: this.epoch, gap });
    if (resume > 0 && !gap) {
      for (const b of this.buffer) if (b.seq > resume) this.#direct(s, b); // replay exactly what they missed
    } else {
      this.#direct(s, this.#snapshot(w)); // a fresh start, or they missed more than we kept: send the whole picture
    }
  }

  // ── uplink handlers ──
  get handlers() {
    return {
      ping: (s, m) => ({ t: 'pong', time: m.time ?? null }),
      ack: (s, m) => { if (Number.isInteger(m.seq)) s.acked = m.seq; },
      request_snapshot: (s, m, w) => { this.#direct(s, this.#snapshot(w)); return { sent: true }; },

      player_state: (s, m, w) => ({ player: this.#state(w, this.#mine(w, s, m.uid)) }),

      player_join: (s, m, w) => {
        need(isUid(m.uid), 'bad_uid', 'uid must be 1-64 letters, digits or _.:-');
        const name = cleanName(m.name) || m.uid;
        const accs = (w.accounts ||= new Map());
        const a = accs.get(m.uid) || { uid: m.uid, name, faction: null, member: null, site: null, pos: null };
        a.name = name; a.online = true; a.session = s; accs.set(m.uid, a);
        const f = a.faction != null ? w.factions.get(a.faction) : null;
        if (f && !f.members.some((x) => x.id === a.member)) { a.faction = null; a.member = null; } // they were expelled or the faction fell while away
        else if (!f) { a.faction = null; a.member = null; }
        if (isNum(m.x) && isNum(m.z)) this.#locate(w, a, m.x, m.z, s);
        this.#presence(w, a, true);
        return { player: this.#state(w, a) };
      },

      player_leave: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        this.#setOffline(w, a);
        return { left: true };
      },

      positions: (s, m, w) => {
        need(Array.isArray(m.list) && m.list.length <= 200, 'bad_positions', 'list must hold at most 200 entries');
        for (const p of m.list) {
          if (!p || !isUid(p.uid) || !isNum(p.x) || !isNum(p.z)) continue;
          const a = w.accounts?.get(p.uid);
          if (a && a.session === s && a.online) this.#locate(w, a, p.x, p.z, s);
        }
      },

      kill: (s, m, w) => {
        const side = (x) => { if (!x || typeof x !== 'object') return {}; const a = isUid(x.uid) ? w.accounts?.get(x.uid) : null; return { acc: a, faction: a ? a.faction : (Number.isInteger(x.faction) ? x.faction : null) }; };
        const k = side(m.killer), v = side(m.victim);
        const out = { warScore: false, bounty: null };
        if (k.faction != null && v.faction != null && k.faction !== v.faction && atWar(w, k.faction, v.faction)) {
          const war = w.wars.get(k.faction < v.faction ? `${k.faction}-${v.faction}` : `${v.faction}-${k.faction}`);
          if (war?.score) { war.score[k.faction] += 0.25; war.exh[v.faction] += 0.2; out.warScore = true; }
        }
        // Killing the leader of a nation with a price on its head collects the bounty.
        const vf = v.faction != null ? w.factions.get(v.faction) : null;
        if (v.acc && vf && rulerOf(vf)?.id === v.acc.member && k.faction != null && k.faction !== v.faction) {
          const i = w.bounties.reduce((best, b, n) => (b.target === vf.id && (best < 0 || b.amount > w.bounties[best].amount) ? n : best), -1);
          const reward = i >= 0 ? w.bounties.splice(i, 1)[0] : null;
          if (reward) {
            const kf = w.factions.get(k.faction); if (kf) kf.treasury += reward.amount;
            w.events.push({ seq: ++w.seq, tick: w.tick, type: 'bounty_claimed', category: 'bounty', text: `${k.acc ? k.acc.name : 'A hunter'} collected ${reward.amount} gold for the head of ${vf.leader} of ${vf.name}`, a: reward.issuer, b: vf.id });
            out.bounty = reward.amount;
          }
        }
        return out;
      },

      chat: (s, m, w) => { // somebody said something in the game's own chat
        const a = this.#mine(w, s, m.uid), text = chatText(m.text); need(text, 'bad_text', 'say something, in one line of at most 200 letters'); this.#heard(w, a, text, 'game'); return {};
      },

      crime: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        need(typeof m.offence === 'string' && m.offence in OFFENCES, 'bad_offence', `offence must be one of ${Object.keys(OFFENCES).join(', ')}`);
        const f = a.faction != null ? w.factions.get(a.faction) : null, mem = f?.members.find((x) => x.id === a.member);
        need(f && mem, 'no_faction', 'only members of a faction are subject to its law');
        const r = commitCrime(w, f, mem, m.offence);
        return { legal: !!r.legal, caught: !!r.caught, punishment: r.punishment ?? null };
      },

      found_faction: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        need(isNum(m.x) && isNum(m.z) || a.pos, 'need_position', 'a position is required to found a faction');
        this.found(w, a, { name: m.name, ruler: this.#heroOf(a), at: isNum(m.x) ? { x: m.x, z: m.z } : a.pos });
        return { player: this.#state(w, a) };
      },

      join_faction: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        this.enlist(w, a, m.faction, this.#heroOf(a));
        return { player: this.#state(w, a) };
      },

      leave_faction: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        const f = a.faction != null ? w.factions.get(a.faction) : null;
        need(f, 'no_faction', 'you are not in a faction');
        const mem = f.members.find((x) => x.id === a.member);
        need(!mem || mem.rank !== 'ruler', 'ruler', 'a ruler cannot simply leave; hand over the realm first');
        if (mem) f.members.splice(f.members.indexOf(mem), 1);
        a.faction = null; a.member = null;
        return { player: this.#state(w, a) };
      },

      command: (s, m, w) => {
        const a = this.#mine(w, s, m.uid);
        return { order: this.order(w, a, m.order) };
      },
    };
  }

  // ── used by the messages above and by players.js ──
  seat(w, a) { // the nation and the member of a player
    need(a.faction != null, 'no_faction', 'you are not in a faction');
    const f = w.factions.get(a.faction), m = f?.members.find((x) => x.id === a.member);
    need(m, 'no_faction', 'you are no longer a member'); return { f, m };
  }
  order(w, a, o) { const { f, m } = this.seat(w, a); return issueOrder(w, f.id, { ...cleanOrder(o), actor: m.id }); }
  #heroOf(a) { return a.characters?.find((c) => c.id === a.character)?.name ?? a.name; }
  found(w, a, { name: wanted, ruler, at, banner = null }) {
    need(a.faction == null, 'already_member', 'leave your faction first');
    const name = cleanName(wanted, 40) || `${ruler}'s Banner`;
    need(!w.usedNames.has(name), 'name_taken', 'that faction name is taken');
    const m = this.map, site = this.#nearestFree(w, at.x, at.z) ?? breakaway(w, ((at.x - m.minX) / (m.maxX - m.minX)) * w.size, ((at.z - m.minZ) / (m.maxZ - m.minZ)) * w.size);
    need(site, 'no_land', 'there is no land left to settle');
    const f = addPlayerFaction(w, { siteId: site.id, name, ruler });
    a.faction = f.id; a.member = rulerOf(f).id; a.site = site.id; f.online = true; f.protectedUntil = w.tick + NEWCOMER_DAYS; f.banner = banner;
  }
  enlist(w, a, faction, name) {
    need(a.faction == null, 'already_member', 'leave your faction first');
    const f = w.factions.get(faction);
    need(f, 'no_such_faction', 'unknown faction');
    need(f.ai, 'closed', 'only non-player nations accept recruits this way');
    const r = issueOrder(w, f.id, { type: 'recruit', name, kind: 'player' });
    need(r.ok, 'refused', r.reason);
    a.faction = f.id; a.member = r.member;
  }
  swap(w, before, now) { this.#presence(w, before, false); this.#presence(w, now, true); } // the player changed character

  // ── helpers ──
  #mine(w, s, uid) {
    need(isUid(uid), 'bad_uid', 'uid must be 1-64 letters, digits or _.:-');
    const a = w.accounts?.get(uid);
    need(a && a.online && a.session === s, 'unknown_player', 'that player has not joined through this connection');
    return a;
  }
  #presence(w, a, online) {
    const f = a.faction != null ? w.factions.get(a.faction) : null;
    if (f && f.kind === 'player' && rulerOf(f)?.id === a.member) setPlayerOnline(w, f.id, online);
  }
  #setOffline(w, a) { if (!a.online) return; a.online = false; a.session = null; this.#presence(w, a, false); }

  // Convert between Kenshi coordinates and the strategic map.
  toGame(w, site) { const m = this.map; return { x: Math.round(m.minX + (site.x / w.size) * (m.maxX - m.minX)), z: Math.round(m.minZ + (site.y / w.size) * (m.maxZ - m.minZ)) }; }
  // Where a connected player is on the strategic map. null until the game has told: a player in the main menu is reported at 0, 0.
  whereIs(w, a) {
    if (!a.online || !a.pos || (a.pos.x === 0 && a.pos.z === 0)) return null;
    const m = this.map, on = (v, lo, hi) => Number((Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * w.size).toFixed(1)), site = this.siteAt(w, a.pos.x, a.pos.z);
    return { x: on(a.pos.x, m.minX, m.maxX), y: on(a.pos.z, m.minZ, m.maxZ), site, relation: this.#relation(w, a.faction, site.owner) };
  }
  siteAt(w, x, z) {
    const m = this.map, ax = ((x - m.minX) / (m.maxX - m.minX)) * w.size, ay = ((z - m.minZ) / (m.maxZ - m.minZ)) * w.size;
    let best = null, bd = Infinity;
    for (const s of w.sites) { const d = (s.x - ax) ** 2 + (s.y - ay) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  }
  #nearestFree(w, x, z) {
    const m = this.map, ax = ((x - m.minX) / (m.maxX - m.minX)) * w.size, ay = ((z - m.minZ) / (m.maxZ - m.minZ)) * w.size;
    let best = null, bd = Infinity;
    for (const s of w.sites) if (s.owner == null) { const d = (s.x - ax) ** 2 + (s.y - ay) ** 2; if (d < bd) { bd = d; best = s; } }
    return best;
  }
  #relation(w, mine, owner) {
    if (owner == null) return 'unclaimed';
    if (mine == null) return 'neutral';
    if (owner === mine) return 'own';
    if (atWar(w, mine, owner)) return 'enemy';
    if (w.alliances.has(mine < owner ? `${mine}-${owner}` : `${owner}-${mine}`)) return 'ally';
    if (lordOf(w, mine) === owner || lordOf(w, owner) === mine) return 'vassal';
    return 'neutral';
  }
  #locate(w, a, x, z, s) {
    a.pos = { x, z };
    this.seen[this.seenAt++ % 6000] = { x, z };
    const site = this.siteAt(w, x, z);
    if (!site || a.site === site.id) return;
    a.site = site.id;
    const owner = site.owner != null ? w.factions.get(site.owner) : null;
    this.#direct(s, { t: 'territory_enter', uid: a.uid, site: { id: site.id, name: site.name, tier: site.tier, ...this.toGame(w, site) }, owner: owner ? { id: owner.id, name: owner.name, leader: owner.leader } : null, relation: this.#relation(w, a.faction, site.owner), laws: owner ? owner.laws : null });
  }
  #state(w, a) {
    const f = a.faction != null ? w.factions.get(a.faction) : null, mem = f?.members.find((x) => x.id === a.member);
    return {
      uid: a.uid, name: a.name, online: a.online,
      faction: f ? { id: f.id, name: f.name, title: f.leader, kind: f.kind, treasury: Math.round(f.treasury), justice: Math.round(f.justice), laws: f.laws, protectedDays: newcomer(w, f) ? f.protectedUntil - w.tick : 0 } : null,
      member: mem ? { id: mem.id, rank: mem.rank, job: mem.job, loyalty: Math.round(mem.loyalty), jailed: mem.jail ? { until: mem.jail.until, offence: mem.jail.offence } : null } : null,
    };
  }
  #snapshot(w, extra = {}) {
    return {
      t: 'snapshot', seq: this.seq, day: w.tick, season: seasonOf(w.tick), size: w.size, ...extra,
      sites: w.sites.map((s) => ({ id: s.id, name: s.name, owner: s.owner, tier: s.tier, ...this.toGame(w, s) })),
      factions: [...w.factions.values()].map((f) => ({ id: f.id, name: f.name, leader: f.leader, kind: f.kind, sites: w.sites.filter((s) => s.owner === f.id).length })),
      wars: [...w.wars.values()].map((x) => [x.a, x.b]), alliances: [...w.alliances].map((k) => k.split('-').map(Number)),
      vassals: [...w.vassals.entries()].map(([vassal, v]) => ({ vassal, lord: v.lord })),
    };
  }

  // ── chat ──
  #heard(w, a, text, from) {
    const f = a.faction != null ? w.factions.get(a.faction) : null, line = { seq: ++this.chatSeq, time: this.now(), name: this.#heroOf(a), nation: f?.name ?? null, text, from, uid: a.uid, at: a.online && a.pos ? { x: a.pos.x, z: a.pos.z } : null };
    this.chats.push(line); if (this.chats.length > CHAT_KEPT) this.chats.shift(); return line;
  }
  // Said on the F1 screen: kept here, and every game server shows it in the game's chat as said by that player.
  say(w, a, text) {
    need(a?.online, 'offline', 'connect to the game server first'); const t = chatText(text); need(t, 'bad_text', 'say something, in one line of at most 200 letters');
    const now = this.now(), said = (a.said ?? []).filter((x) => now - x < 10000); need(said.length < 5, 'rate_limited', 'not so fast'); said.push(now); a.said = said;
    const line = this.#heard(w, a, t, 'screen'); for (const s of this.sessions) if (s.authed) this.#direct(s, { t: 'chat', uid: a.uid, name: line.name, text: t }); return line; // not in the buffer: an old line is never said again
  }
  // What a reader sees: near, when both stood in the world within sight of each other as it was said.
  chatSince(seq = 0, reader = null) {
    const me = reader?.online && reader.pos ? reader.pos : null;
    return this.chats.filter((l) => l.seq > seq).map(({ uid, at, ...l }) => ({ ...l, mine: !!reader && uid === reader.uid, near: !!(me && at && uid !== reader.uid && Math.hypot(at.x - me.x, at.z - me.z) <= CHAT_SIGHT) }));
  }

  // ── downlink: derive what changed in the world and broadcast it ──
  #emit(msg) {
    msg.seq = ++this.seq; this.buffer.push(msg); if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
    for (const s of this.sessions) if (s.authed) this.#direct(s, msg);
  }
  #rebaseline(w) {
    this.lastWorld = w; this.eventCursor = w.seq;
    this.owners = new Map(w.sites.map((s) => [s.id, s.owner]));
    this.wars = new Set([...w.wars.keys()]); this.alliances = new Set(w.alliances); this.vassals = new Map([...w.vassals.entries()].map(([k, v]) => [k, v.lord]));
    this.armies = new Set(w.armies.keys()); this.jailed = new Map();
  }

  tick() {
    const w = this.getWorld(), now = this.now();
    for (const s of [...this.sessions]) { // housekeeping: unauthenticated connections and silent ones are dropped
      if (!s.authed && now - s.opened > 10000) this.#close(s, 'auth_timeout', 'no authentication within 10 s');
      else if (now - s.last > 60000) this.#close(s, 'idle', 'no messages for 60 s');
    }
    if (!this.lastWorld) return this.#rebaseline(w);
    if (w !== this.lastWorld) { // a brand new world replaced the old one
      this.#rebaseline(w); this.buffer = []; this.epoch = crypto.randomBytes(8).toString('hex'); // old resume numbers are void now
      for (const s of this.sessions) if (s.authed) this.#direct(s, this.#snapshot(w, { reset: true }));
      return;
    }
    for (const e of w.events) {
      if (e.seq <= this.eventCursor || HIDDEN.has(e.category)) continue;
      const site = e.site != null && w.sites[e.site] ? { id: e.site, ...this.toGame(w, w.sites[e.site]) } : null;
      this.#emit({ t: 'world_event', day: e.tick, type: e.type, category: e.category, text: e.text, a: e.a ?? null, b: e.b ?? null, faction: e.faction ?? null, site });
    }
    this.eventCursor = w.seq;
    for (const s of w.sites) {
      if (this.owners.get(s.id) === s.owner) continue;
      this.owners.set(s.id, s.owner);
      const o = s.owner != null ? w.factions.get(s.owner) : null;
      this.#emit({ t: 'territory', site: { id: s.id, name: s.name, tier: s.tier, ...this.toGame(w, s) }, owner: o ? { id: o.id, name: o.name } : null });
    }
    const pair = (k) => k.split('-').map(Number);
    const rel = (set, prev, status, undo) => {
      for (const k of set) if (!prev.has(k)) { const [a, b] = pair(k); this.#emit({ t: 'relations', a, b, status }); }
      for (const k of prev) if (!set.has(k)) { const [a, b] = pair(k); this.#emit({ t: 'relations', a, b, status: undo }); }
    };
    const wars = new Set(w.wars.keys()); rel(wars, this.wars, 'war', 'peace'); this.wars = wars;
    const alliances = new Set(w.alliances); rel(alliances, this.alliances, 'allied', 'neutral'); this.alliances = alliances;
    const vass = new Map([...w.vassals.entries()].map(([k, v]) => [k, v.lord]));
    for (const [v, l] of vass) if (this.vassals.get(v) !== l) this.#emit({ t: 'relations', a: l, b: v, status: 'vassal' });
    for (const [v, l] of this.vassals) if (!vass.has(v)) this.#emit({ t: 'relations', a: l, b: v, status: 'free' });
    this.vassals = vass;
    const armies = new Set(w.armies.keys());
    for (const id of armies) if (!this.armies.has(id)) { const a = w.armies.get(id); this.#emit({ t: 'army', op: 'raised', id, faction: a.faction, troops: Math.round(a.troops), site: { id: a.site, ...this.toGame(w, w.sites[a.site]) } }); }
    for (const id of this.armies) if (!armies.has(id)) this.#emit({ t: 'army', op: 'gone', id });
    this.armies = armies;
    for (const a of w.accounts?.values() ?? []) { // players jailed or freed by the law system
      const f = a.faction != null ? w.factions.get(a.faction) : null, mem = f?.members.find((x) => x.id === a.member);
      const was = this.jailed.get(a.uid), now_ = mem?.jail ? mem.jail.until : null;
      if (now_ && was !== now_) { this.jailed.set(a.uid, now_); if (a.session) this.#direct(a.session, { t: 'jail', uid: a.uid, until: now_, offence: mem.jail.offence, day: w.tick }); }
      else if (!now_ && was) { this.jailed.delete(a.uid); if (a.session) this.#direct(a.session, { t: 'release', uid: a.uid, day: w.tick }); }
    }
  }

  // Apply new bounds to a running bridge: connected game servers get the new map and a fresh snapshot.
  setMap(m) {
    this.map = normalizeMap(m);
    const w = this.getWorld();
    for (const a of w.accounts?.values() ?? []) a.site = null; // territory notices fire again under the new map
    this.#emit({ t: 'map', map: this.map });
    for (const s of this.sessions) if (s.authed) this.#direct(s, this.#snapshot(w));
    return this.map;
  }
  extent() { return suggestMap(this.seen, { margin: 0, minSamples: 1 }); }
  status() { return { samples: this.seen.length, sessions: [...this.sessions].filter((s) => s.authed).map((s) => ({ game: s.gameId, remote: s.remote })), seq: this.seq, buffered: this.buffer.length, calibrated: !!this.map.calibrated }; }
}
