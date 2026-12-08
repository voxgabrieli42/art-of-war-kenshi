// Crimson Caravan in a Discord channel: commands and buttons to trade, and one message for every journey that follows the hiver on a small map.
// Everything is decided by the war server (strategic-server/src/trade.js). This only asks, shows, and remembers which message belongs to what.
import fs from 'node:fs';
import path from 'node:path';
import { GREY, RED, bag, cut, good, inTime, langOf, look, num, person, plain, refusal, say, tag } from './words.js';

export class Api { // the war server, at /api/caravan/ of its local port
  constructor({ url, key }) { this.url = url; this.key = key; }
  async ask(what, body = null) {
    let r; try { r = await fetch(`${this.url}/api/caravan/${what}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${this.key()}` }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) }); } catch { throw Object.assign(new Error('no answer'), { code: 'offline' }); }
    if (r.headers.get('content-type') === 'image/png') return Buffer.from(await r.arrayBuffer());
    const j = await r.json().catch(() => null); if (!r.ok) throw Object.assign(new Error(j?.error ?? `status ${r.status}`), { code: r.status === 401 ? 'bad_key' : j?.code ?? 'offline' }); return j;
  }
  state(since) { return this.ask(`state?since=${since}`); }
  map(id) { return this.ask(`map/${id}.png`); }
  profile(who) { return this.ask(`profile?who=${who}`); }
  mine(user) { return this.ask(`mine?user=${user}`); }
  order(user, o) { return this.ask('do', { user, do: o }); }
}

// ── commands, as Discord wants to hear of them ──
const both = (en, es) => ({ description: en, description_localizations: { 'es-ES': es, 'es-419': es } });
const opt = (type, name, en, es, more = {}) => ({ type, name, ...both(en, es), ...more }), STR = 3, INT = 4, BOOL = 5, USER = 6;
const wishes = [opt(INT, 'guards', 'Guards to hire for the journey', 'Guardias para el viaje', { min_value: 0, max_value: 6 }), opt(INT, 'mercenaries', 'Mercenaries to hire for the journey', 'Mercenarios para el viaje', { min_value: 0, max_value: 4 }), opt(BOOL, 'insured', 'Insure the goods', 'Asegurar la mercancía')];
export const COMMANDS = [
  { name: 'link', ...both('Link your character with the code the game shows', 'Vincula tu personaje con el código que muestra el juego'), options: [opt(STR, 'code', 'Trade → Link Discord, in the game', 'Comercio → Vincular Discord, en el juego', { required: true, max_length: 20 })] },
  { name: 'profile', ...both('Cats and inventory value of a character', 'Cats y valor del inventario de un personaje'), options: [opt(USER, 'player', 'Whose? Yours if left out', '¿De quién? El tuyo si no lo pones')] },
  { name: 'depot', ...both('Your goods and cats in the depot', 'Tu mercancía y tus cats en el depósito') },
  { name: 'offer', ...both('Offer goods or cats from your depot', 'Ofrece mercancía o cats de tu depósito'), options: [opt(STR, 'give', 'Goods from your depot', 'Mercancía de tu depósito', { autocomplete: true }), opt(INT, 'give_amount', 'How many (1 if left out)', 'Cuántos (1 si no lo pones)', { min_value: 1, max_value: 9999 }), opt(INT, 'give_cats', 'Cats you give', 'Cats que das', { min_value: 1 }), opt(STR, 'want', 'Goods you want', 'Mercancía que quieres', { autocomplete: true }), opt(INT, 'want_amount', 'How many (1 if left out)', 'Cuántos (1 si no lo pones)', { min_value: 1, max_value: 9999 }), opt(INT, 'want_cats', 'Cats you want', 'Cats que pides', { min_value: 1 }), opt(USER, 'to', 'For one player; for everybody if left out', 'Para un jugador; para todos si no lo pones'), ...wishes] },
  { name: 'offers', ...both('Offers you can accept, and your own', 'Ofertas que puedes aceptar, y las tuyas') },
  { name: 'track', ...both('Follow your goods on the road', 'Sigue tu mercancía en camino') },
  { name: 'route', ...both('Repeat one of your trades at fixed intervals, with a caravan company', 'Repite uno de tus tratos cada cierto tiempo, con una compañía de caravanas'), options: [opt(INT, 'trade', 'Which trade to repeat', 'Qué trato repetir', { required: true, autocomplete: true }), opt(INT, 'every', 'Days of the war between caravans', 'Días de la guerra entre caravanas', { required: true, min_value: 40, max_value: 5000 }), opt(INT, 'journeys', 'How many journeys', 'Cuántos viajes', { required: true, min_value: 2, max_value: 50 }), opt(STR, 'company', 'Who carries it', 'Quién la lleva', { required: true, choices: [{ name: 'Crimson Caravan', value: 'crimson' }, { name: 'Scarlet Haulers', value: 'scarlet' }, { name: 'Vermilion Vanguard', value: 'vermilion' }] }), ...[1, 2, 3].map((n) => opt(INT, `stop${n}`, 'A city to stop at', 'Una ciudad donde parar', { autocomplete: true })), ...wishes] },
  { name: 'routes', ...both('Your trade routes', 'Tus rutas comerciales') },
].map((c) => ({ ...c, type: 1, dm_permission: false }));

const row = (...b) => { const l = b.filter(Boolean); return l.length ? [{ type: 1, components: l }] : []; }, button = (style, label, id, emoji) => ({ type: 2, style, label: cut(label, 80), custom_id: id, ...(emoji ? { emoji: { name: emoji } } : {}) });
const GREEN = 3, GRAY = 2, DANGER = 4;

// ── what the messages look like ──
export function offerCard(l, d) {
  const open = d.state === 'open', how = [d.wish?.guard && say(l, `${d.wish.guard} guards`, `${d.wish.guard} guardias`), d.wish?.mercenary && say(l, `${d.wish.mercenary} mercenaries`, `${d.wish.mercenary} mercenarios`), d.wish?.insured && say(l, 'insured', 'con seguro')].filter(Boolean).join(', ');
  return { embeds: [{ color: open ? RED : GREY, author: { name: 'Crimson Caravan' }, title: open ? say(l, 'Offer', 'Oferta') : { road: say(l, 'Accepted', 'Aceptada'), done: say(l, 'Completed', 'Completada'), declined: say(l, 'Declined', 'Rechazada'), cancelled: say(l, 'Taken back', 'Retirada'), expired: say(l, 'Expired', 'Caducada') }[d.state] ?? d.state, description: `${person(d.a)} → ${d.b ? person(d.b) : say(l, 'anybody', 'cualquiera')}${open ? `\n${say(l, 'Ends', 'Termina')} ${inTime(l, d.secondsLeft)}` : ''}${how ? `\n${say(l, 'Journey', 'Viaje')}: ${how}` : ''}`,
    fields: [{ name: say(l, 'Gives', 'Da'), value: `${bag(l, d.give)}\n-# ${say(l, 'worth', 'valor')} ${num(l, d.give.value)}`, inline: true }, { name: say(l, 'Wants', 'Pide'), value: `${bag(l, d.want)}\n-# ${say(l, 'worth', 'valor')} ${num(l, d.want.value)}`, inline: true }], footer: { text: say(l, `No. ${d.id} · the messenger costs each side 3 %`, `N.º ${d.id} · el mensajero cuesta un 3 % a cada parte`) } }],
  components: open ? row(button(GREEN, say(l, 'Accept', 'Aceptar'), `accept:${d.id}`), !d.open && button(GRAY, say(l, 'Decline', 'Rechazar'), `decline:${d.id}`), button(GRAY, say(l, 'Take back', 'Retirar'), `cancel:${d.id}`)) : [] };
}
export function routeCard(l, r) {
  const open = r.state === 'open'; return { embeds: [{ color: r.state === 'ended' ? GREY : RED, author: { name: r.company }, title: open ? say(l, 'Trade route proposed', 'Ruta comercial propuesta') : r.state === 'active' ? say(l, 'Trade route', 'Ruta comercial') : say(l, 'Trade route ended', 'Ruta comercial terminada'), description: `${[r.from, ...r.stops, r.to].map((x) => `**${plain(x)}**`).join(' → ')}\n${person(r.a)} ⇄ ${person(r.b)}\n${say(l, `Every ${num(l, r.every)} days`, `Cada ${num(l, r.every)} días`)} · ${r.done}/${r.runs} ${say(l, 'journeys', 'viajes')}${r.nextSeconds != null ? ` · ${say(l, 'next', 'el próximo')} ${inTime(l, r.nextSeconds)}` : ''}${r.state === 'ended' ? `\n${look(l, 'why', r.why)}` : ''}`,
    fields: [{ name: say(l, `From ${cut(r.a.name, 80)}`, `De ${cut(r.a.name, 80)}`), value: bag(l, r.give), inline: true }, { name: say(l, `From ${cut(r.b.name, 80)}`, `De ${cut(r.b.name, 80)}`), value: bag(l, r.want), inline: true }], footer: { text: say(l, `No. ${r.id} · ${num(l, r.fee)} cats a journey, half each`, `N.º ${r.id} · ${num(l, r.fee)} cats por viaje, a medias`) } }],
  components: r.state === 'ended' ? [] : row(open && button(GREEN, say(l, 'Agree', 'Aceptar'), `raccept:${r.id}`), button(GRAY, open ? say(l, 'Decline', 'Rechazar') : say(l, 'End it', 'Terminarla'), `rend:${r.id}`)) };
}
export function journeyCard(l, s, picture) {
  const back = s.leg > 0, pct = Math.round(s.progress * 100), lines = [`${look(l, 'doing', s.doing)} · ${plain(s.near)}${s.next !== s.near ? ` → ${plain(s.next)}` : ''}`]; if (s.doing === 'packing') lines.push(`${say(l, 'Leaves', 'Sale')} ${inTime(l, s.secondsToLeave)}`);
  if (!back) lines.push(`${say(l, 'Reaches', 'Llega a')} **${plain(s.to)}** ${inTime(l, s.secondsThere)}`); lines.push(`${say(l, 'Back in', 'De vuelta en')} **${plain(s.from)}** ${inTime(l, s.secondsBack)}`); for (const x of s.stops.slice(0, 4)) lines.push(`🏘️ ${plain(x.name)}${x.leg ? say(l, ' (way back)', ' (vuelta)') : ''} ${inTime(l, x.seconds)}`); if (s.late) lines.push(say(l, `⏳ Delayed by ${num(l, s.late)} days of the war`, `⏳ ${num(l, s.late)} días de la guerra de retraso`));
  const inc = s.incidents.slice(-3).map((i) => incident(l, i)); const fields = [{ name: `${cut(s.a?.name ?? '?', 60)} → ${cut(s.b?.name ?? '?', 60)}`, value: back ? say(l, '✅ delivered', '✅ entregado') : bag(l, s.cargo[0], 400), inline: true }, { name: `${cut(s.b?.name ?? '?', 60)} → ${cut(s.a?.name ?? '?', 60)}`, value: bag(l, s.cargo[1], 400), inline: true },
    { name: say(l, 'Safety', 'Seguridad'), value: `${say(l, 'Strength', 'Fuerza')} ${s.strength} · 🛡️ ${s.guard} · ⚔️ ${s.mercenary}\n${s.insured ? say(l, '📜 insured', '📜 asegurado') + (s.paid ? ` (${say(l, 'paid', 'pagó')} ${num(l, s.paid)})` : '') : say(l, 'not insured', 'sin seguro')}` }]; if (inc.length) fields.push({ name: say(l, 'On the road', 'En el camino'), value: inc.join('\n') });
  return { embeds: [{ color: RED, author: { name: s.company ?? 'Crimson Caravan' }, title: `${s.hiver} · ${pct} %`, description: lines.join('\n'), fields, footer: { text: say(l, `Journey ${s.id}`, `Viaje ${s.id}`) }, ...(picture ? { image: { url: `attachment://${picture}` } } : {}) }],
    components: row(s.guardFee != null && button(GRAY, say(l, `Guard · ${num(l, s.guardFee)}`, `Guardia · ${num(l, s.guardFee)}`), `guard:${s.id}`, '🛡️'), s.mercenaryFee != null && button(GRAY, say(l, `Mercenary · ${num(l, s.mercenaryFee)}`, `Mercenario · ${num(l, s.mercenaryFee)}`), `merc:${s.id}`, '⚔️'), s.premium != null && button(GREEN, say(l, `Insure · ${num(l, s.premium)}`, `Asegurar · ${num(l, s.premium)}`), `insure:${s.id}`, '📜')) };
}
const incident = (l, i) => (i.won ? `⚔️ ${look(l, 'threat', i.kind)} (${plain(i.site)}): ${say(l, 'driven off', 'rechazados')}` : `🩸 ${look(l, 'threat', i.kind)} (${plain(i.site)}): −${num(l, i.lost)}${i.paid ? `, ${say(l, 'insurance', 'seguro')} +${num(l, i.paid)}` : ''}`);
const profileCard = (l, p) => ({ embeds: [{ color: RED, author: { name: 'Crimson Caravan' }, title: plain(p.name), description: `${p.nation ? plain(p.nation) : say(l, 'No nation', 'Sin nación')} · ${p.online ? say(l, '🟢 playing', '🟢 jugando') : say(l, 'away', 'ausente')}`, fields: [['Cats', 'Cats', p.cats], ['of them in the depot', 'de ellos en el depósito', p.depotCats], ['Carried goods', 'Mercancía encima', p.carried], ['In storage', 'En almacenes', p.stored], ['In the depot', 'En el depósito', p.depot], ['Worth in all', 'Valor total', p.value]].map(([en, es, v]) => ({ name: say(l, en, es), value: num(l, v), inline: true })), footer: { text: say(l, `${p.trades} trades completed${p.seen == null ? ' · never saved a game yet' : ''}`, `${p.trades} tratos cumplidos${p.seen == null ? ' · aún no ha guardado ninguna partida' : ''}`) } }] });

export class Bot {
  constructor({ rest, api, channel, guild = null, lang = 'es', stateFile = null, log = console.log, every = 20000 }) {
    Object.assign(this, { rest, api, channel, guild, lang, stateFile, log, every }); this.app = null; this.state = null; this.drawn = new Map(); this.busy = false; this.trouble = '';
    this.book = { season: null, seq: null, journeys: {}, offers: {}, routes: {} }; if (stateFile) try { this.book = { ...this.book, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* the first time */ }
  }
  keep() { if (!this.stateFile) return; fs.mkdirSync(path.dirname(this.stateFile), { recursive: true }); fs.writeFileSync(`${this.stateFile}.new`, JSON.stringify(this.book)); fs.renameSync(`${this.stateFile}.new`, this.stateFile); }
  async ready(user) { this.app = user.application.id; for (const c of COMMANDS) await this.rest.call('POST', this.guild ? `/applications/${this.app}/guilds/${this.guild}/commands` : `/applications/${this.app}/commands`, c); /* one by one: all at once would delete those of another program with the same token */ this.log(`connected as ${user.user?.username}; commands registered`); }

  // ── the channel ──
  post(body, who = [], files = []) { return this.rest.call('POST', `/channels/${this.channel}/messages`, { ...body, allowed_mentions: { parse: [], users: [...new Set(who.map((p) => p?.discord).filter(Boolean))] }, ...(files.length ? { attachments: files.map((f, i) => ({ id: i, filename: f.name })) } : {}) }, files); }
  async change(id, body, files = []) { try { await this.rest.call('PATCH', `/channels/${this.channel}/messages/${id}`, { ...body, allowed_mentions: { parse: [] }, ...(files.length ? { attachments: files.map((f, i) => ({ id: i, filename: f.name })) } : {}) }, files); return true; } catch (e) { if (e.status === 404) return false; throw e; } } // somebody deleted the message
  async journey(s, fresh = false) {
    const key = String(s.id), at = this.drawn.get(key) ?? 0; if (!fresh && Date.now() - at < this.every) return; const kept = this.book.journeys[key]; if (kept === 'gone') return;
    let files = []; try { files = [{ name: `journey-${s.id}.png`, data: await this.api.map(s.id) }]; } catch (e) { if (e.code === 'offline') throw e; return; } // it has just arrived
    const card = journeyCard(this.lang, s, files[0].name); this.drawn.set(key, Date.now());
    if (!kept) { const m = await this.post({ ...card, content: say(this.lang, `${tag(s.a)} ⇄ ${tag(s.b)}: the hiver has your goods.`, `${tag(s.a)} ⇄ ${tag(s.b)}: el hiver tiene vuestra mercancía.`) }, [s.a, s.b], files); this.book.journeys[key] = m.id; this.keep(); } else if (!(await this.change(kept, card, files))) { this.book.journeys[key] = 'gone'; this.keep(); }
  }
  async tell(n, by) {
    const l = this.lang, s = by.get(n.shipment), who = n.people, h = `**${plain(n.hiver)}**`, place = `**${plain(n.siteName)}**`, got = () => bag(l, { cats: n.cats, goods: n.goods ?? [] }, 300).replaceAll('\n', ', '), to = who.find((p) => p?.id === n.to), o = who.find((p) => p?.id === n.owner);
    if (n.type === 'offered' && n.deal?.state === 'open') { const m = await this.post({ ...offerCard(l, n.deal), content: n.deal.b ? say(l, `${tag(n.deal.b)}, ${person(n.deal.a)} has an offer for you.`, `${tag(n.deal.b)}, ${person(n.deal.a)} tiene una oferta para ti.`) : '' }, [n.deal.b]); this.book.offers[n.trade] = m.id; }
    const closed = { departed: n.trade, declined: n.trade, cancelled: n.trade, expired: n.trade }[n.type]; if (closed != null && this.book.offers[closed] && n.deal) { await this.change(this.book.offers[closed], { ...offerCard(l, n.deal), content: '' }); delete this.book.offers[closed]; }
    if (n.type === 'route_offered' && n.line?.state === 'open') { const m = await this.post({ ...routeCard(l, n.line), content: say(l, `${tag(n.line.b)}, ${person(n.line.a)} proposes a trade route.`, `${tag(n.line.b)}, ${person(n.line.a)} propone una ruta comercial.`) }, [n.line.b]); this.book.routes[n.route] = m.id; } else if (['route_agreed', 'route_ended'].includes(n.type) && n.line && this.book.routes[n.route]) { await this.change(this.book.routes[n.route], { ...routeCard(l, n.line), content: '' }); if (n.type === 'route_ended') delete this.book.routes[n.route]; }
    if (s && ['departed', 'held_up', 'robbed', 'delivered', 'stopped', 'escorted', 'insured'].includes(n.type)) await this.journey(s, true);
    if (n.type === 'robbed') await this.post({ content: say(l, `🩸 ${look(l, 'threat', n.kind)} robbed ${h} near ${place}. ${tag(o)} loses goods worth ${num(l, n.lost)} cats${n.paid ? `; the insurance pays it all to their depot` : ''}. He gets up and goes on.`, `🩸 ${look(l, 'threat', n.kind)} asaltaron a ${h} cerca de ${place}. ${tag(o)} pierde mercancía por valor de ${num(l, n.lost)} cats${n.paid ? '; el seguro lo paga todo en su depósito' : ''}. El hiver se levanta y sigue.`) }, [o]);
    if (n.type === 'delivered' || n.type === 'returned') await this.post({ content: say(l, `✅ ${h} reached ${place}. In the depot of ${tag(to)}: ${got()}.`, `✅ ${h} ha llegado a ${place}. En el depósito de ${tag(to)}: ${got()}.`) }, [to]);
    if (n.type === 'returned' && this.book.journeys[n.shipment]) { const id = this.book.journeys[n.shipment]; if (id !== 'gone') await this.change(id, { content: '', components: [], attachments: [], embeds: [{ color: GREY, author: { name: 'Crimson Caravan' }, title: `${plain(n.hiver)} · 100 %`, description: say(l, `Journey completed${n.late ? `, ${num(l, n.late)} days late` : ', on time'}. The caravan always arrives.`, `Viaje cumplido${n.late ? `, con ${num(l, n.late)} días de retraso` : ', a tiempo'}. La caravana siempre llega.`), footer: { text: say(l, `Journey ${n.shipment}`, `Viaje ${n.shipment}`) } }] }); delete this.book.journeys[n.shipment]; this.drawn.delete(String(n.shipment)); }
    if (n.type === 'without') await this.post({ content: say(l, `${tag(who[0])}: the goods left without ${n.what === 'escort' ? 'an escort' : 'insurance'}, for lack of cats.`, `${tag(who[0])}: la mercancía salió sin ${n.what === 'escort' ? 'escolta' : 'seguro'}, por falta de cats.`) }, who);
    if (n.type === 'route_missed') { const p = who.find((x) => x?.id === n.who_short); await this.post({ content: say(l, `${tag(p)}: a caravan did not leave. Your depot is short of goods or cats (${n.missed} of 3).`, `${tag(p)}: una caravana no ha salido. A tu depósito le faltan mercancía o cats (${n.missed} de 3).`) }, [p]); }
  }
  // Called every few seconds. One thing at a time, and a message that fails is not sent twice.
  async step() {
    if (this.busy || !this.app) return; this.busy = true;
    try {
      const first = this.book.seq == null, s = this.state = await this.api.state(this.book.seq ?? 0); this.trouble = '';
      if (first || s.season !== this.book.season || s.seq < this.book.seq) { const old = !first && s.season !== this.book.season; this.book = { season: s.season, seq: first ? s.seq : 0, journeys: {}, offers: {}, routes: {} }; this.drawn.clear(); this.keep(); if (old) await this.post({ content: say(this.lang, '🩸 A new season begins. Every depot is empty, and the roads are open.', '🩸 Empieza una temporada nueva. Los depósitos están vacíos y los caminos, abiertos.') }); if (!first) return; }
      else { const by = new Map(s.shipments.map((x) => [x.id, x])); for (const n of s.news) { try { await this.tell(n, by); } catch (e) { this.log(`${n.type}: ${e.message}`); } this.book.seq = n.seq; this.keep(); } }
      for (const x of s.shipments) await this.journey(x);
    } catch (e) { if (this.trouble !== e.message) this.log(`war server: ${this.trouble = e.message}`); } finally { this.busy = false; }
  }

  // ── commands and buttons ──
  async interaction(i) {
    if (i.type === 3 ? !/^(accept|decline|cancel|guard|merc|insure|raccept|rend):\d+$/.test(i.data?.custom_id) : !COMMANDS.some((c) => c.name === i.data?.name)) return null; // not ours
    const l = langOf(i.locale), user = (i.member?.user ?? i.user)?.id; if (i.type === 4) return this.answer(i, 8, { choices: await this.suggest(i, user, l).catch(() => []) });
    if (i.type !== 2 && i.type !== 3) return null; await this.answer(i, 5, { flags: 64 }); // only who asked sees the answer; there is time to think now
    let out; try { out = i.type === 2 ? await this.command(i, user, l) : await this.press(i, user, l); } catch (e) { if (!e.code || e.code === 'bad_key' || typeof e.code !== 'string') this.log(`${i.data?.name ?? i.data?.custom_id}: ${e.message}`); out = { content: refusal(l, e.code === 'bad_key' ? { code: 'offline' } : e) }; }
    const { files = [], ...body } = out; await this.rest.call('PATCH', `/webhooks/${this.app}/${i.token}/messages/@original`, { ...body, allowed_mentions: { parse: [] }, ...(files.length ? { attachments: files.map((f, k) => ({ id: k, filename: f.name })) } : {}) }, files); this.step(); return null;
  }
  answer(i, type, data) { return this.rest.call('POST', `/interactions/${i.id}/${i.token}/callback`, { type, data }); }
  async suggest(i, user, l) {
    const o = i.data.options?.find((x) => x.focused), q = String(o?.value ?? '').toLowerCase(), fit = (list) => list.filter((x) => x.name.toLowerCase().includes(q)).sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.length - b.name.length).slice(0, 25).map((x) => ({ name: cut(x.name, 100), value: x.value }));
    if (o?.name === 'give') return fit((await this.api.mine(user)).you.depot.map((g, k) => ({ name: `${g.name}${g.level ? ` ${say(l, 'lvl', 'nv.')} ${g.level}` : ''} · ${num(l, g.n)} · ${num(l, g.value)} cats`, value: `#${k}:${cut(g.sid, 90)}` })));
    if (o?.name === 'want') { this.state ??= await this.api.state(0); return fit(this.state.goods.map((g) => ({ name: `${g.name} · ${num(l, g.value)} cats`, value: g.sid })).filter((g) => g.value.length <= 100)); }
    if (o?.name === 'trade') return fit((await this.api.mine(user)).trades.filter((d) => ['road', 'done'].includes(d.state) && (d.mine || !d.forMe)).map((d) => ({ name: `${d.id}: ${d.a.name} ⇄ ${d.b?.name}: ${[...d.give.goods, ...d.want.goods].map((g) => `${g.n} ${g.name}`).join(', ')}`, value: d.id })));
    if (o?.name?.startsWith('stop')) { this.state ??= await this.api.state(0); return fit(this.state.places.map((p) => ({ name: p.name, value: p.id }))); }
    return [];
  }
  async who(user, l) { const s = await this.api.state(this.book.seq ?? 0), p = s.people.find((x) => x.discord === user); if (!p) throw Object.assign(new Error(''), { code: 'other_not_linked', text: l }); return p.id; }
  async command(i, user, l) {
    const o = Object.fromEntries((i.data.options ?? []).map((x) => [x.name, x.value])), wish = { guard: o.guards ?? 0, mercenary: o.mercenaries ?? 0, insured: o.insured === true };
    switch (i.data.name) {
      case 'link': { const r = await this.api.order(user, { type: 'link', code: o.code }); return { content: say(l, `Welcome, **${plain(r.name)}**. The caravan knows you now.`, `Te damos la bienvenida, **${plain(r.name)}**. La caravana ya te conoce.`) }; }
      case 'profile': { try { return profileCard(l, await this.api.profile(o.player ?? user)); } catch (e) { if (e.code === 'unknown') return { content: o.player && o.player !== user ? say(l, 'That player has not linked a character.', 'Esa persona no ha vinculado ningún personaje.') : refusal(l, { code: 'not_linked' }) }; throw e; } }
      case 'depot': { const y = (await this.api.mine(user)).you, list = y.depot.map((g) => `${good(l, g)} · ${num(l, g.value * g.n)}`), shown = []; let size = 0; for (const x of list) { if ((size += x.length + 1) > 3500) break; shown.push(x); } return { embeds: [{ color: RED, author: { name: 'Crimson Caravan' }, title: say(l, `Depot of ${plain(y.name)}`, `Depósito de ${plain(y.name)}`), description: `**${num(l, y.depotCats)} cats**\n${shown.join('\n') || say(l, 'No goods. Hand some over in the game: Trade → Goods.', 'Sin mercancía. Entrégala en el juego: Comercio → Mercancía.')}${shown.length < list.length ? `\n… +${list.length - shown.length}` : ''}` }] }; }
      case 'offer': {
        const give = { cats: o.give_cats ?? 0, goods: [] }, want = { cats: o.want_cats ?? 0, goods: [] };
        if (o.give) { const depot = (await this.api.mine(user)).you.depot, m = /^#(\d+):(.*)$/s.exec(o.give), g = m && cut(depot[m[1]]?.sid ?? '', 90) === m[2] ? depot[m[1]] : depot.find((x) => x.name.toLowerCase() === o.give.toLowerCase()); if (!g) throw Object.assign(new Error(''), { code: 'no_goods' }); give.goods.push({ key: g.key, n: o.give_amount ?? 1 }); }
        if (o.want) { const goods = (await this.api.state(this.book.seq ?? 0)).goods, g = goods.find((x) => x.sid === o.want) ?? goods.find((x) => x.name.toLowerCase() === o.want.toLowerCase()); if (!g) throw Object.assign(new Error(''), { code: 'unknown' }); want.goods.push({ sid: g.sid, n: o.want_amount ?? 1 }); }
        let to = null; if (o.to) try { to = await this.who(o.to, l); } catch (e) { if (e.code === 'other_not_linked') return { content: say(l, 'That player has not linked a character, so I do not know where to go.', 'Esa persona no ha vinculado ningún personaje, así que no sé adónde ir.') }; throw e; }
        const r = await this.api.order(user, { type: 'offer', to, give, want, wish }); return { content: say(l, `Offer no. ${r.trade} is out. The goods wait in my hands; my fee was ${num(l, r.fee)} cats, and you get it back if nobody accepts.`, `La oferta n.º ${r.trade} está en marcha. La mercancía queda en mis manos; he cobrado ${num(l, r.fee)} cats, y los recuperas si nadie acepta.`) };
      }
      case 'offers': { const d = (await this.api.mine(user)).trades.filter((x) => x.state === 'open').slice(0, 5); if (!d.length) return { content: say(l, 'No open offers.', 'No hay ofertas abiertas.') }; const c = d.map((x) => offerCard(l, x)); return { embeds: c.flatMap((x) => x.embeds), components: d.flatMap((x) => row(x.forMe && button(GREEN, say(l, `Accept no. ${x.id}`, `Aceptar la n.º ${x.id}`), `accept:${x.id}`), x.forMe && !x.open && button(GRAY, say(l, `Decline no. ${x.id}`, `Rechazar la n.º ${x.id}`), `decline:${x.id}`), x.mine && button(GRAY, say(l, `Take back no. ${x.id}`, `Retirar la n.º ${x.id}`), `cancel:${x.id}`))) }; }
      case 'track': { const s = (await this.api.mine(user)).shipments.slice(0, 3); if (!s.length) return { content: say(l, 'None of your goods are on the road.', 'No tienes mercancía en camino.') }; const files = await Promise.all(s.map(async (x) => ({ name: `journey-${x.id}.png`, data: await this.api.map(x.id) }))), c = s.map((x, k) => journeyCard(l, x, files[k].name)); return { files, embeds: c.flatMap((x) => x.embeds), components: c.flatMap((x) => x.components) }; }
      case 'route': { const stops = [o.stop1, o.stop2, o.stop3].filter((x) => x != null), r = await this.api.order(user, { type: 'route', trade: o.trade, every: o.every, runs: o.journeys, company: o.company, stops, wish }); return { content: say(l, `Route no. ${r.route} proposed, ${num(l, r.fee)} cats a journey, half each. The other side must agree.`, `Ruta n.º ${r.route} propuesta, ${num(l, r.fee)} cats por viaje, a medias. La otra parte debe aceptar.`) }; }
      case 'routes': { const r = (await this.api.mine(user)).routes.filter((x) => x.state !== 'ended').slice(0, 5); if (!r.length) return { content: say(l, 'No trade routes. Repeat a trade with `/route`.', 'No hay rutas comerciales. Repite un trato con `/route`.') }; return { embeds: r.flatMap((x) => routeCard(l, x).embeds), components: r.flatMap((x) => row(x.forMe && button(GREEN, say(l, `Agree to no. ${x.id}`, `Aceptar la n.º ${x.id}`), `raccept:${x.id}`), button(DANGER, say(l, `End no. ${x.id}`, `Terminar la n.º ${x.id}`), `rend:${x.id}`))) }; }
      default: return { content: '?' };
    }
  }
  async press(i, user, l) {
    const [what, n] = String(i.data.custom_id).split(':'), id = Number(n), ok = (en, es) => ({ content: say(l, en, es) }), go = (o) => this.api.order(user, o);
    if (what === 'accept') { const r = await go({ type: 'accept', trade: id }); return ok(`Done. The hiver is packing; my fee was ${num(l, r.fee)} cats. Guards and insurance: on his message.`, `Hecho. El hiver está empaquetando; he cobrado ${num(l, r.fee)} cats. Guardias y seguro: en su mensaje.`); }
    if (what === 'decline') { await go({ type: 'decline', trade: id }); return ok('Declined.', 'Rechazada.'); } if (what === 'cancel') { await go({ type: 'cancel', trade: id }); return ok('Taken back. Goods, cats and fee are in your depot.', 'Retirada. La mercancía, los cats y la tarifa están en tu depósito.'); }
    if (what === 'guard' || what === 'merc') { const r = await go({ type: 'hire', shipment: id, [what === 'guard' ? 'guard' : 'mercenary']: 1 }); return what === 'guard' ? ok(`A guard joins him, for ${num(l, r.fee)} cats.`, `Se le une un guardia, por ${num(l, r.fee)} cats.`) : ok(`A mercenary joins him, for ${num(l, r.fee)} cats.`, `Se le une un mercenario, por ${num(l, r.fee)} cats.`); }
    if (what === 'insure') { const r = await go({ type: 'insure', shipment: id }); return ok(`Insured, for ${num(l, r.fee)} cats. Whatever is lost is paid to who was to receive it.`, `Asegurado, por ${num(l, r.fee)} cats. Lo que se pierda se paga a quien iba a recibirlo.`); }
    if (what === 'raccept') { await go({ type: 'accept_route', route: id }); return ok('Agreed. The first caravan leaves at once.', 'De acuerdo. La primera caravana sale ya.'); } if (what === 'rend') { await go({ type: 'end_route', route: id }); return ok('The route is closed. A caravan on the road still arrives.', 'La ruta queda cerrada. Si hay una caravana en camino, llegará igual.'); }
    return ok('?', '?');
  }
}
