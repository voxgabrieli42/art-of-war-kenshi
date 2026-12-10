// What the bot says, in English and Spanish. The channel has one language; who gives a command is answered in their own.
export const RED = 0xc8102e, GREY = 0x4a4043;
export const langOf = (locale) => (String(locale ?? '').startsWith('es') ? 'es' : 'en');
export const plain = (s) => String(s ?? '').replace(/[\\*_~|`<>@#[\]()]/g, '\\$&'); // names come from players
export const num = (l, v) => String(Math.round(v ?? 0)).replace(/\B(?=(\d{3})+$)/g, l === 'es' ? '.' : ','); // as the game writes them
export const when = (seconds, now = Date.now()) => (seconds == null ? null : Math.round(now / 1000 + seconds)); // Discord counts down by itself
export const inTime = (l, seconds) => (seconds == null ? (l === 'es' ? 'en pausa' : 'paused') : `<t:${when(seconds)}:R>`);
export const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const T = {
  threat: { bandits: ['bandits', 'unos bandidos'], beak_things: ['beak things', 'unos picudos'], skin_bandits: ['skin bandits', 'los bandidos de piel'], worse: ['something worse than bandits', 'algo peor que los bandidos'] },
  doing: { packing: ['📦 Packing the goods', '📦 Empaquetando la mercancía'], loading: ['📦 Loading for the way back', '📦 Cargando para la vuelta'], stop: ['🏘️ Stopping in a city', '🏘️ Parada en una ciudad'], fight: ['⚔️ Held up: he fought them off', '⚔️ Con retraso: los ha rechazado'], robbed: ['🩸 Held up: robbed, and going on regardless', '🩸 Con retraso: le han robado, y sigue adelante'], road: ['🏃 On the road', '🏃 En camino'] },
  why: { missed: ['goods or cats were missing three times', 'faltaron mercancía o cats tres veces'], finished: ['all journeys were made', 'se hicieron todos los viajes'], declined: ['declined', 'rechazada'], expired: ['nobody answered', 'nadie respondió'], ended: ['called off', 'cancelada'] },
  refusal: {
    not_linked: ['I do not know your face yet. In the game open **Trade → Link Discord**, then write `/link` with the code it shows.', 'Aún no conozco tu cara. En el juego abre **Comercio → Vincular Discord** y escribe `/link` con el código que aparece.'], bad_code: ['That code is wrong or too old. Ask the game for a new one.', 'Ese código es incorrecto o ha caducado. Pide otro en el juego.'], locked: ['Too many wrong codes. Wait ten minutes.', 'Demasiados códigos erróneos. Espera diez minutos.'],
    no_character: ['Choose a character in the game first.', 'Elige primero un personaje en el juego.'], no_cats: ['Not enough cats in your depot.', 'No tienes bastantes cats en el depósito.'], no_goods: ['Not enough of that in your depot.', 'En tu depósito no hay bastante de eso.'], closed: ['That is closed already.', 'Eso ya está cerrado.'], unknown: ['That does not exist, or it is not for you.', 'Eso no existe, o no es para ti.'], too_many: ['That is more than allowed.', 'Eso supera el máximo permitido.'], too_late: ['He has left already: it can only be insured before.', 'Ya ha salido: solo se puede asegurar antes.'], already: ['It is insured already.', 'Ya está asegurado.'], yourself: ['You cannot trade with yourself.', 'No puedes comerciar contigo.'], not_yours: ['That is not for you to decide.', 'Eso no te corresponde a ti.'], bad_request: ['Something is missing in that order.', 'A esa orden le falta algo.'], no_road: ['There is no road there.', 'No hay camino hasta allí.'],
    offline: ['The war server does not answer. Try again in a moment.', 'El servidor de la guerra no responde. Inténtalo en un momento.'],
  },
};
export const say = (l, en, es) => (l === 'es' ? es : en);
export const look = (l, table, key) => { const w = T[table][key]; return w ? w[l === 'es' ? 1 : 0] : String(key); };
export const refusal = (l, e) => { const w = T.refusal[e.code]; const t = w ? w[l === 'es' ? 1 : 0] : say(l, 'That did not work.', 'Eso no ha funcionado.'); return ['no_cats', 'no_goods', 'bad_request', 'too_many'].includes(e.code) && e.message ? `${t}\n-# ${plain(e.message)}` : t; };
export const person = (p) => (p ? `**${plain(p.name)}**${p.nation ? ` (${plain(p.nation)})` : ''}` : '?');
export const tag = (p) => (p?.discord ? `<@${p.discord}>` : person(p));
export const good = (l, g) => `${g.n > 1 ? `${num(l, g.n)} × ` : ''}${plain(g.name)}${g.level ? ` ${say(l, 'lvl', 'nv.')} ${g.level}` : ''}`;
export const bag = (l, b, most = 900) => { const p = []; if (b?.cats) p.push(`**${num(l, b.cats)} cats**`); for (const g of b?.goods ?? []) p.push(good(l, g)); if (!p.length) return say(l, 'nothing', 'nada'); let o = ''; for (let i = 0; i < p.length; i++) { const more = `${o ? '\n' : ''}${p[i]}`; if (o.length + more.length > most) return `${o}\n… +${p.length - i}`; o += more; } return o; };
