// What the Red Caravaneer says when a player talks to him in the Trade tab. He answers from what the caravan knows about that player,
// in Spanish or English, the way hivers speak: of himself as "this one". No language model: words he recognises, and the player's own numbers.

const LINES = {
  hello: ['Greetings, {name}. This one keeps the depot of Crimson Caravan. Ask about your goods, prices, guards, insurance or routes.', 'Saludos, {name}. Este guarda el depósito de Crimson Caravan. Pregunta por tu mercancía, precios, guardias, seguro o rutas.'],
  thanks: ['This one only does what the Queen of roads asks. Go well.', 'Este solo hace lo que pide la Reina de los caminos. Ve con bien.'],
  bye: ['Go well, {name}. The caravan always arrives.', 'Ve con bien, {name}. La caravana siempre llega.'],
  who: ['This one is the Red Caravaneer, a hiver of Crimson Caravan. Red hivers carry what players trade, and they have never failed to arrive. Sometimes late. Never lost.', 'Este es el Caravanero Rojo, hiver de Crimson Caravan. Los hivers rojos llevan lo que comercian los jugadores y nunca han dejado de llegar. A veces tarde. Nunca perdidos.'],
  unknown: ['This one does not understand. Ask: where are my goods, what do you sell, how much, guards, insurance, routes, Discord.', 'Este no entiende. Pregunta: dónde está mi mercancía, qué vendes, cuánto cuesta, guardias, seguro, rutas, Discord.'],
  none: ['Nothing of yours is on the road. Make an offer in Offers; when somebody accepts, a hiver leaves at once.', 'No tienes nada en camino. Haz una oferta en Ofertas; cuando alguien la acepte, sale un hiver enseguida.'],
  fee: ['The messenger costs each side 3 % of what it receives, 10 cats at least. This one sells his own goods at {buy} % of their worth and buys yours at {sell} %.', 'El mensajero cuesta a cada parte un 3 % de lo que recibe, 10 cats como mínimo. Este vende lo suyo al {buy} % de su valor y compra lo tuyo al {sell} %.'],
  guards: ['A guard costs from {gf} cats and adds {gp} strength, up to {gm}. A mercenary costs from {mf} and adds {mp}, up to {mm}. Longer roads cost more. Hire them on the journey, in On the road.', 'Un guardia cuesta desde {gf} cats y suma {gp} de fuerza, hasta {gm}. Un mercenario cuesta desde {mf} y suma {mp}, hasta {mm}. Los caminos largos cuestan más. Contrátalos en el viaje, en En camino.'],
  insurance: ['Insurance pays whoever was to receive the goods everything that is stolen. It is bought before the hiver leaves, while he packs.', 'El seguro paga a quien iba a recibir la mercancía todo lo que se roben. Se compra antes de que salga el hiver, mientras empaqueta.'],
  routes: ['A trade route repeats a trade every so many days with a caravan company: Crimson Caravan is fast, Scarlet Haulers cheap, Vermilion Vanguard strong. Both depots must have the goods each time.', 'Una ruta comercial repite un trato cada tantos días con una compañía de caravanas: Crimson Caravan es rápida, Scarlet Haulers barata y Vermilion Vanguard fuerte. Los dos depósitos deben tener la mercancía cada vez.'],
  discord: ['This one also listens on Discord. Press Link Discord in Goods and write /link with the code there.', 'Este también escucha en Discord. Pulsa Vincular Discord en Mercancía y escribe allí /link con el código.'],
  linked: ['You are linked. On Discord this one tells you when your goods move, and takes your orders.', 'Ya estás vinculado. En Discord este te avisa cuando se mueve tu mercancía, y acepta tus órdenes.'],
  danger: ['Fights this one has won on the roads: {won}. Bandits are many, beak things and skin bandits fewer, and something worse comes now and then. Guards make it rarer; insurance makes it painless.', 'Peleas que este ha ganado en los caminos: {won}. Los bandidos son muchos; los picudos y los bandidos de piel, menos; y de vez en cuando llega algo peor. Los guardias lo hacen más raro; el seguro, indoloro.'],
  empty: ['This one has nothing to sell yet. He keeps what he takes from those he beats, and what players sell him.', 'Este aún no tiene nada que vender. Guarda lo que quita a quienes vence, y lo que le venden los jugadores.'],
  depot: ['In your depot: {cats} cats and {kinds} kinds of goods, worth {value} cats. Only what is in the depot can be traded.', 'En tu depósito: {cats} cats y {kinds} tipos de mercancía, por valor de {value} cats. Solo se comercia con lo que hay en el depósito.'],
  offers: ['{n} offers wait for your answer, in Offers.', '{n} ofertas esperan tu respuesta, en Ofertas.'],
};
const TOPICS = [ // first match wins; words in both languages
  ['where', /\b(where|when|eta|arriv\w*|my goods|track|d[oó]nde|cu[aá]ndo|lleg\w*|env[ií]o\w*|mi mercanc[ií]a|paquete)\b/],
  ['sell', /\b(sell|buy|shop|wares|have|stock|vend\w*|compr\w*|tienes|tienda|ofreces|art[ií]culos?|objetos?)\b/],
  ['guards', /\b(guard\w*|mercenar\w*|escort\w*|escolta\w*|protec\w*)\b/],
  ['insurance', /\b(insur\w*|asegur\w*|seguro)\b/],
  ['fee', /\b(fee|cost\w*|price\w*|how much|tarifa|precio\w*|cu[aá]nto|cobras?)\b/],
  ['routes', /\b(route\w*|caravans?|compan\w*|ruta\w*|caravanas?|compa[nñ][ií]a\w*)\b/],
  ['discord', /\b(discord|link|vincul\w*)\b/],
  ['danger', /\b(bandit\w*|danger\w*|safe\w*|attack\w*|robb\w*|bandid\w*|peligr\w*|asalt\w*|rob[oa]\w*)/],
  ['depot', /\b(depot|cats|money|dep[oó]sito|dinero)\b/],
  ['offers', /\b(offers?|deals?|ofertas?|tratos?)\b/],
  ['who', /\b(who|your name|what are you|qui[eé]n|c[oó]mo te llamas|qu[eé] eres)\b/],
  ['thanks', /\b(thanks?|thank you|gracias)\b/],
  ['bye', /\b(bye|goodbye|farewell|adi[oó]s|hasta luego)\b/],
  ['hello', /\b(hi|hello|hey|greetings|hola|buenas|saludos)\b/],
];
const SPANISH = /[ñáéíóú¿¡]|\b(hola|d[oó]nde|cu[aá]nto|qu[eé]|mercanc[ií]a|gracias|vendes|tienes|seguro|guardias?|bandid\w*|peligr\w*|ruta\w*|precio\w*|adi[oó]s|caravanas?)\b/;

const say = (l, key, v = {}) => LINES[key][l === 'es' ? 1 : 0].replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
const n = (l, x) => String(Math.round(x ?? 0)).replace(/\B(?=(\d{3})+$)/g, l === 'es' ? '.' : ',');
const time = (l, s) => { if (s == null) return l === 'es' ? 'cuando el mundo vuelva a moverse' : 'when the world moves again'; s = Math.max(0, Math.round(s)); if (s < 90) return l === 'es' ? `${s} s` : `${s} s`; if (s < 5400) return `${Math.round(s / 60)} min`; const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return `${h} h${m ? ` ${m} min` : ''}`; };

export function talk(d, text, lang) {
  const q = String(text ?? '').slice(0, 300).toLowerCase(), l = lang === 'es' || lang === 'en' ? lang : SPANISH.test(q) ? 'es' : 'en', y = d.you, k = d.keeper ?? { goods: [], buy: 1.25, sell: 0.6, won: 0 };
  if (!q.trim()) return say(l, 'hello', { name: y.name });
  const topic = TOPICS.find(([, re]) => re.test(q))?.[0] ?? 'unknown';
  if (topic === 'where') {
    if (!d.shipments.length) return say(l, 'none');
    return d.shipments.slice(0, 3).map((s) => { const back = s.leg > 0; const late = s.late ? (l === 'es' ? ` Va con ${n(l, s.late)} días de retraso.` : ` He is ${n(l, s.late)} days late.`) : ''; const at = l === 'es' ? `cerca de ${s.near}` : `near ${s.near}`;
      return back ? (l === 'es' ? `${s.hiver} ya entregó en ${s.to} y vuelve a ${s.from}, ${at}: llega en ${time(l, s.secondsBack)}.${late}` : `${s.hiver} delivered in ${s.to} and is coming back to ${s.from}, ${at}: there in ${time(l, s.secondsBack)}.${late}`)
        : s.doing === 'packing' ? (l === 'es' ? `${s.hiver} está empaquetando en ${s.from}; sale en ${time(l, s.secondsToLeave)} y llega a ${s.to} en ${time(l, s.secondsThere)}.` : `${s.hiver} is packing in ${s.from}; he leaves in ${time(l, s.secondsToLeave)} and reaches ${s.to} in ${time(l, s.secondsThere)}.`)
          : (l === 'es' ? `${s.hiver} va hacia ${s.to}, ${at}: llega en ${time(l, s.secondsThere)} y vuelve en ${time(l, s.secondsBack)}.${late}` : `${s.hiver} is on the way to ${s.to}, ${at}: there in ${time(l, s.secondsThere)}, back in ${time(l, s.secondsBack)}.${late}`); }).join(' ');
  }
  if (topic === 'sell') {
    if (!k.goods.length) return say(l, 'empty');
    const best = [...k.goods].sort((a, b) => b.price * b.n - a.price * a.n).slice(0, 4).map((g) => `${g.n > 1 ? `${n(l, g.n)} × ` : ''}${g.name} (${n(l, g.price)} cats)`).join(', ');
    return (l === 'es' ? `Este tiene: ${best}. Están a la derecha; haz clic para comprar. También compra lo de tu depósito, a la izquierda.` : `This one has: ${best}. They are on the right; click to buy. He also buys what is in your depot, on the left.`);
  }
  if (topic === 'guards') { const e = d.rules.escort; return say(l, 'guards', { gf: n(l, e.guard.fee), gp: e.guard.power, gm: e.guard.most, mf: n(l, e.mercenary.fee), mp: e.mercenary.power, mm: e.mercenary.most }); }
  if (topic === 'insurance') { const s = d.shipments.find((x) => x.premium != null); return say(l, 'insurance') + (s ? (l === 'es' ? ` Asegurar a ${s.hiver} cuesta ahora ${n(l, s.premium)} cats.` : ` Insuring ${s.hiver} costs ${n(l, s.premium)} cats now.`) : ''); }
  if (topic === 'fee') return say(l, 'fee', { buy: Math.round(k.buy * 100), sell: Math.round(k.sell * 100) });
  if (topic === 'routes') return say(l, 'routes') + (d.routes.some((r) => r.state === 'active') ? (l === 'es' ? ` Tienes ${d.routes.filter((r) => r.state === 'active').length} en marcha.` : ` You have ${d.routes.filter((r) => r.state === 'active').length} running.`) : '');
  if (topic === 'discord') return say(l, y.discord ? 'linked' : 'discord');
  if (topic === 'danger') return say(l, 'danger', { won: n(l, k.won) });
  if (topic === 'depot') return say(l, 'depot', { cats: n(l, y.depotCats), kinds: y.depot.length, value: n(l, y.depotValue) });
  if (topic === 'offers') { const w = d.trades.filter((x) => x.forMe).length; return w ? say(l, 'offers', { n: w }) : (l === 'es' ? 'Nadie te ha hecho ninguna oferta ahora mismo. Haz tú una en Ofertas.' : 'Nobody has an offer for you right now. Make one in Offers.'); }
  return say(l, topic, { name: y.name });
}
