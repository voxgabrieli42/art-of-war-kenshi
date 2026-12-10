// The words of the Command and Government tabs, in English and Spanish. The server speaks English in short keys.
#pragma once
#include <cstring>
#include <vector>
#include "text.hpp"

namespace aow {

struct Term { const char *key, *en, *es, *moreEn, *moreEs; };
inline const Term* term(const std::vector<Term>& list, const std::string& key) { for (const Term& t : list) if (key == t.key) return &t; return nullptr; }

inline const std::vector<Term> OFFICE{
  {"chancellor", "Counsellor-in-chief", "Consejero jefe", "Holds the realm together, and rules while the emperor cannot.", "Mantiene unido el reino, y gobierna cuando el emperador no puede."},
  {"palace_secretary", "Palace Secretariat", "Secretaría de Palacio", "Drafts the edicts. Without it they take much longer.", "Redacta los edictos. Sin ella tardan mucho más."},
  {"chancellery", "Chancellery", "Cancillería", "Reviews the edicts and sends back the harmful ones.", "Revisa los edictos y devuelve los dañinos."},
  {"imperial_secretary", "Imperial Secretariat", "Secretaría Imperial", "Carries the edicts out, and makes building cheaper.", "Ejecuta los edictos y abarata las obras."},
  {"censor", "Censorate", "Censorado", "Finds bribes, corruption and plots.", "Descubre sobornos, corrupción y conspiraciones."},
  {"field_commander", "High Field Commander", "Alto mando de campaña", "Goes from army to army to take command.", "Va de un ejército a otro para tomar el mando."},
  {"cavalry_general", "General of Cavalry", "General de caballería", "Takes command of an army and makes it march faster.", "Toma el mando de un ejército y lo hace marchar más rápido."},
  {"treasurer", "Chamberlain of the National Treasury", "Chambelán del Tesoro Nacional", "Collects the taxes and oversees the colonies.", "Cobra los impuestos y supervisa las colonias."},
  {"guard_chamberlain", "Chamberlain of the Palace Guard", "Chambelán de la Guardia", "Commands the capital army.", "Manda el ejército de la capital."},
  {"justice_chamberlain", "Chamberlain of Justice", "Chambelán de Justicia", "Enforces the law.", "Hace cumplir la ley."},
  {"envoy_chamberlain", "Chamberlain of Dependencies", "Chambelán de Dependencias", "Deals with other nations, bandits and barbarians.", "Trata con otras naciones, bandidos y bárbaros."},
};
inline const std::vector<Term> EDICT{
  {"proclamation", "Proclamation", "Proclama", "Your own words, read to the whole realm.", "Tus propias palabras, leídas en todo el reino."},
  {"tax_relief", "Tax relief", "Alivio de impuestos", "Less income for a season; the people are grateful.", "Menos ingresos durante una temporada; el pueblo lo agradece."},
  {"heavy_tax", "Heavy tax", "Impuesto pesado", "More income; unity suffers.", "Más ingresos; la unidad sufre."},
  {"war_levy", "Levy for war", "Leva de guerra", "Garrisons fill much faster; unity suffers a little.", "Las guarniciones crecen mucho más rápido; la unidad sufre un poco."},
  {"austerity", "Austerity", "Austeridad", "Officials earn less, and like you less.", "Los funcionarios cobran menos, y te aprecian menos."},
  {"open_granaries", "Open the granaries", "Abrir los graneros", "Grain for everyone: unity rises at once.", "Grano para todos: la unidad sube de inmediato."},
  {"amnesty", "Amnesty", "Amnistía", "The prisons open. The law is respected less.", "Se abren las cárceles. La ley se respeta menos."},
  {"public_works", "Public works", "Obras públicas", "Building is cheaper for a season.", "Construir es más barato durante una temporada."},
  {"condemn", "Condemnation", "Condena", "Denounce another nation. Send it abroad to shame them.", "Denuncia a otra nación. Envíala fuera para avergonzarla."},
};
inline const std::vector<Term> UNIT{
  {"brigade", "Brigade", "Brigada", "General and vice-general · 150 or more", "General y vicegeneral · 150 o más"}, {"regiment", "Regiment", "Regimiento", "General and assistant general · 100 to 149", "General y general adjunto · de 100 a 149"}, {"battalion", "Battalion", "Batallón", "Major · 35 to 99", "Mayor · de 35 a 99"},
  {"platoon", "Platoon", "Pelotón", "Sergeant · 15 to 34", "Sargento · de 15 a 34"}, {"squad", "Squad", "Escuadra", "Squad leader · 6 to 14", "Jefe de escuadra · de 6 a 14"}, {"section", "Section", "Sección", "Head of section · 2 to 5", "Jefe de sección · de 2 a 5"},
};
inline const std::vector<Term> UNIT_ORDER{
  {"line", "Line", "Línea", "Fight in line: no bonus, no risk.", "Combatir en línea: sin ventajas ni riesgos."}, {"assault", "Assault", "Asalto", "Hits harder and loses more.", "Golpea más fuerte y pierde más gente."}, {"hold", "Hold", "Aguantar", "Defends well and hardly attacks.", "Defiende bien y apenas ataca."}, {"flank", "Flank", "Flanquear", "Very strong while others hold the enemy in front.", "Muy fuerte si otros sujetan al enemigo de frente."},
  {"skirmish", "Skirmish", "Hostigar", "Fewer losses, a little more of everything.", "Menos bajas y un poco más de todo."}, {"forage", "Forage", "Forrajear", "Finds food for the army; bad in a fight.", "Busca comida para el ejército; mala para pelear."}, {"reserve", "Reserve", "Reserva", "Rests and lifts morale.", "Descansa y sube la moral."}, {"sabotage", "Sabotage", "Sabotear", "Special forces weaken walls and forts.", "Las fuerzas especiales debilitan murallas y fuertes."},
};
inline const std::vector<Term> MISC{ // everything else that is one word or two
  {"peace", "Peace", "Paz"}, {"alliance", "Alliance", "Alianza"}, {"trade", "Trade", "Comercio"}, {"vassalage", "Vassalage", "Vasallaje"}, {"loyalist", "Loyalists", "Lealistas"}, {"reform", "Reformers", "Reformistas"}, {"war_party", "War party", "Partido de la guerra"},
  {"recommendation", "Recommendation", "Recomendación"}, {"examination", "Examination", "Examen"}, {"patronage", "Patronage", "Favoritismo"}, {"war", "War", "Guerra"}, {"cities", "Cities", "Ciudades"}, {"politics", "Politics", "Política"},
  {"taxes", "Taxes", "Impuestos"}, {"garrisons", "Garrisons", "Guarniciones"}, {"officials", "Pay of officials", "Sueldos"}, {"estates", "Estates of princes", "Fincas de los príncipes"}, {"capital army", "Capital army", "Ejército de la capital"}, {"colonies", "Colonies", "Colonias"}, {"embezzled", "Embezzled", "Malversado"},
  {"draft", "being drafted", "en redacción"}, {"review", "under review", "en revisión"}, {"in force", "in force", "en vigor"}, {"done", "over", "terminado"}, {"sent back", "sent back by the Chancellery", "devuelto por la Cancillería"}, {"envoy", "Envoy", "Enviado"}, {"edict", "Edict", "Edicto"}, {"convoy", "Supplies", "Suministros"},
};

struct RealmWords {
  const Words& t; explicit RealmWords(const Words& w) : t(w) {}
  std::string of(const std::vector<Term>& l, const std::string& k) const { const Term* x = term(l, k); return !x ? k : t.es ? x->es : x->en; }
  std::string more(const std::vector<Term>& l, const std::string& k) const { const Term* x = term(l, k); return !x || !x->moreEn ? "" : t.es ? x->moreEs : x->moreEn; }

  std::string style(const std::string& s) const { // how somebody is addressed: "Prince of Goldmere"
    if (!t.es) return s;
    static const std::pair<const char*, const char*> with[] = {{"Prince of ", "Príncipe de "}, {"Duke of ", "Duque de "}}; for (auto [en, es] : with) if (s.compare(0, std::strlen(en), en) == 0) return es + s.substr(std::strlen(en));
    static const std::map<std::string, const char*> k{{"Emperor", "Emperador"}, {"Empress", "Emperatriz"}, {"Heir apparent", "Heredero"}, {"Prince", "Príncipe"}, {"Kinsman of the emperor", "Pariente del emperador"}, {"Palace eunuch", "Eunuco de palacio"}, {"General", "General"}, {"Major", "Mayor"}, {"Sergeant", "Sargento"}, {"Squad leader", "Jefe de escuadra"}, {"Head of section", "Jefe de sección"},
      {"Head of the Palace Secretariat", "Jefe de la Secretaría de Palacio"}, {"Head of the Chancellery", "Jefe de la Cancillería"}, {"Head of the Imperial Secretariat", "Jefe de la Secretaría Imperial"}, {"Censor-in-chief", "Censor jefe"}};
    auto it = k.find(s); if (it != k.end()) return it->second;
    for (const Term& o : OFFICE) if (s == o.en) return o.es;
    const std::string a = t.title(s); return a != s ? a : t.rankName(s);
  }

  // Why the server said no. Numbers in the sentence are kept.
  std::string refusal(const std::string& text) const {
    if (!t.es) return text;
    static const std::map<std::string, const char*> k{
      {"your office does not decide that", "Tu cargo no decide eso."}, {"you are locked up", "Estás en la cárcel."}, {"your nation is not an empire", "Tu nación no es un imperio."}, {"an empire needs at least # places", "Un imperio necesita al menos # lugares."}, {"only the ruler may do that", "Solo puede hacerlo quien gobierna."}, {"only the emperor fills the great offices", "Solo el emperador da los grandes cargos."},
      {"that person cannot serve now", "Esa persona no puede servir ahora."}, {"they already hold it", "Ya tiene ese cargo."}, {"that edict is already under way or in force", "Ese edicto ya está en marcha o en vigor."}, {"the secretariats are still busy with three edicts", "Las secretarías ya están ocupadas con tres edictos."}, {"a proclamation needs a text", "La proclama necesita un texto."}, {"that edict costs # gold", "Ese edicto cuesta # cats."},
      {"that costs # gold", "Eso cuesta # cats."}, {"not enough gold", "No hay bastante dinero."}, {"no money for a messenger", "No hay dinero para un mensajero."}, {"no way there", "No hay camino hasta allí."}, {"they lead an army", "Está al mando de un ejército."}, {"it is no longer possible", "Ya no es posible."}, {"the shares add up to more than #", "Las partes suman más de #."}, {"no room at court, or no money", "No hay sitio en la corte, o no hay dinero."},
      {"that estate is taken", "Esa finca ya tiene dueño."}, {"they already hold one", "Ya tiene una."}, {"no prince or duke answered", "Ningún príncipe ni duque respondió."}, {"the house is full", "La casa imperial está completa."}, {"the heir must be a prince or kinsman of the house", "El heredero debe ser un príncipe o pariente de la casa."}, {"it cannot grow any further", "Ya no puede crecer más."},
      {"that nation is under protection", "Esa nación está protegida."}, {"a player decides for themselves", "Un jugador decide por sí mismo."}, {"that person is locked up", "Esa persona está encerrada."}, {"nobody there fears you: be much stronger, or bring an army close", "Allí nadie te teme: sé mucho más fuerte o acerca un ejército."}, {"they were threatened a short while ago", "Ya se le amenazó hace poco."}, {"you need a spy network there first (#%)", "Antes necesitas una red de espías allí (# %)."}, {"the kidnappers want # gold", "Los secuestradores piden # cats."},
      {"your agitators are still at work there", "Tus agitadores aún trabajan allí."}, {"the ransom is # gold", "El rescate es de # cats."}, {"they want # gold", "Piden # cats."}, {"they do not trust you enough yet: send them gifts", "Aún no confían en ti: envíales regalos."}, {"they do not fear you enough: be four times as strong", "No te temen lo suficiente: sé cuatro veces más fuerte."}, {"only small nations (up to # places) can be enlisted", "Solo se puede alistar a naciones pequeñas (hasta # lugares)."}, {"you are at war with them", "Estás en guerra con ellos."}, {"they are too far away", "Están demasiado lejos."}, {"one of you already has a lord", "Uno de los dos ya tiene señor."}, {"that nation is led by a player", "A esa nación la dirige un jugador."},
      {"too few would follow you yet (#% needed)", "Aún te seguirían pocos (hace falta un # %)."}, {"the nation is too small to split", "La nación es demasiado pequeña para dividirse."}, {"you are in no plot", "No estás en ninguna conspiración."}, {"you are already in a plot", "Ya estás en una conspiración."}, {"only the leader calls the rising", "Solo el líder llama al alzamiento."}, {"wait a few days: too many questions are being asked", "Espera unos días: ya se hacen demasiadas preguntas."}, {"no such plot", "No existe esa conspiración."},
      {"troops are only granted land where you conquered it lately", "Solo se da tierra a los soldados donde la conquistaste hace poco."}, {"one colony for every four places at most", "Como mucho, una colonia por cada cuatro lugares."}, {"there is a colony already", "Ya hay una colonia."}, {"a farming colony goes inland, away from other nations", "Una colonia agrícola va en el interior, lejos de otras naciones."}, {"the garrison cannot spare that many", "La guarnición no puede ceder tantos."}, {"too few people live there", "Allí vive muy poca gente."}, {"only in wartime", "Solo en tiempo de guerra."}, {"there are not that many troops", "No hay tantos soldados."}, {"that place is the estate of a prince or duke", "Ese lugar es la finca de un príncipe o duque."},
      {"you do not command that army", "No mandas ese ejército."}, {"special forces are sections of # to #: split the unit first", "Las fuerzas especiales son secciones de # a #: divide antes la unidad."}, {"two sections of special forces at most", "Como mucho, dos secciones de fuerzas especiales."}, {"both parts need at least # troops", "Cada parte necesita al menos # soldados."}, {"at most # units", "Como mucho, # unidades."}, {"at most # detachments", "Como mucho, # destacamentos."}, {"it is the whole army", "Es el ejército entero."}, {"too few to march alone", "Son muy pocos para marchar solos."}, {"they already lead troops", "Ya manda tropas."}, {"both must stand at the same place", "Los dos deben estar en el mismo lugar."}, {"they already lead it", "Ya lo manda."}, {"only the High Field Commander or the General of Cavalry go between armies", "Solo el alto mando de campaña o el general de caballería van de un ejército a otro."},
      {"no money for that", "No hay dinero para eso."}, {"not one of your armies", "No es uno de tus ejércitos."}, {"you are not in a faction", "No perteneces a ninguna nación."}, {"you are no longer a member", "Ya no perteneces a esa nación."}, {"connect to the game server first", "Primero conéctate al servidor del juego."}, {"choose a character first", "Primero elige un personaje en la pestaña Jugar."},
      {"unknown edict", "Ese edicto no existe."}, {"whom do you condemn?", "¿A quién condenas?"}, {"it already is an empire", "Ya es un imperio."}, {"they hold no office", "No tiene ningún cargo."}, {"choose somebody outside the house", "Elige a alguien de fuera de la casa imperial."},
      {"that person cannot hold an estate", "Esa persona no puede tener una finca."}, {"an estate is one of your places, not the capital", "Una finca es uno de tus lugares, pero no la capital."}, {"they hold no estate", "No tiene ninguna finca."}, {"nobody holds that place as an estate", "Ese lugar no es la finca de nadie."}, {"shares go from # to #", "Las partes van de # a #."},
      {"pay goes from # to # percent", "El sueldo va del # al # %."}, {"no such edict, or it has not been published yet", "Ese edicto aún no se ha publicado."}, {"unknown nation", "Esa nación ya no existe."}, {"that person cannot go now", "Esa persona no puede ir ahora."}, {"you are already at war with them", "Ya estáis en guerra."},
      {"there is a truce for # more days", "Hay una tregua durante # días más."}, {"a vassal and its lord cannot fight each other", "Un vasallo y su señor no pueden luchar entre sí."}, {"no such proposal", "Esa propuesta ya no está en pie."}, {"not one of your places", "Ese lugar no es tuyo."}, {"from # to # gold", "Entre # y # cats."},
      {"unknown person", "Esa persona ya no está."}, {"that is a child", "Es un niño."}, {"the ruler cannot plot against themselves", "Quien gobierna no puede conspirar contra sí."}, {"not now", "Ahora no."}, {"only a nation led by the computer splits by itself", "Solo se divide así una nación dirigida por el ordenador."},
      {"that nation is asleep and under protection", "Esa nación duerme y está protegida."}, {"it failed", "Ha fracasado."}, {"you need # troops at #", "Necesitas # soldados en #."}, {"it is not possible now", "Ahora no es posible."}, {"unknown band", "Esa banda ya no está."},
      {"your agents are still on their way: wait a few days", "Tus agentes aún están en camino: espera unos días."}, {"nobody holds that person", "Nadie retiene a esa persona."}, {"you do not hold that person", "No tienes a esa persona."}, {"no such band near your borders", "No hay tal banda cerca de tus fronteras."}, {"not you", "Tú no."},
      {"a colony goes to one of your places, not the capital", "Una colonia va en uno de tus lugares, pero no en la capital."}, {"from # to # settlers", "Entre # y # colonos."}, {"troops are quartered in farming colonies", "Las tropas se alojan en colonias agrícolas."}, {"from # to # animals", "Entre # y # animales."}, {"no such unit", "Esa unidad ya no existe."},
      {"which unit?", "¿Qué unidad?"}, {"they serve in no unit", "No sirve en ninguna unidad."}, {"what name?", "¿Qué nombre?"}, {"that person cannot lead a unit", "Esa persona no puede mandar una unidad."}, {"with which unit?", "¿Con qué unidad?"}, {"two of your armies", "Deben ser dos de tus ejércitos."},
      {"only the emperor sends the high commanders", "Solo el emperador envía a los altos mandos."}, {"unknown general", "Ese general ya no está."}, {"that member cannot lead an army right now", "Esa persona no puede mandar un ejército ahora."}, {"you cannot field more armies", "No puedes tener más ejércitos en campaña."}, {"too few troops to form an army", "Son muy pocos soldados para un ejército."},
      {"not enough gold to equip them", "No hay dinero para equiparlos."}, {"unknown army", "Ese ejército ya no existe."}, {"unknown place", "Ese lugar no existe."}, {"already there", "Ya está allí."}, {"no passable route there", "No hay camino: los ejércitos no cruzan naciones en paz."},
      {"nowhere to retreat to", "No hay adónde retirarse."}, {"cut off", "Está rodeado: no puede retirarse."}, {"another nation holds that person: pay the ransom", "Otra nación tiene a esa persona: paga el rescate."}, {"the faction is at its member limit", "La nación ya no admite más gente."}, {"not permitted", "No tienes permiso."},
      {"only the ruler or a marshal moves troops", "Solo quien gobierna o un mariscal mueve tropas."}, {"too many requests", "Demasiadas órdenes seguidas: espera un momento."},
    };
    std::string q; std::vector<std::string> n; for (size_t i = 0; i < text.size();) { if (text[i] < '0' || text[i] > '9') { q += text[i++]; continue; } std::string d; while (i < text.size() && text[i] >= '0' && text[i] <= '9') d += text[i++]; n.push_back(d); q += '#'; }
    auto it = k.find(q); if (it == k.end()) return text;
    std::string o; size_t at = 0; for (const char* p = it->second; *p; p++) if (*p == '#' && at < n.size()) o += n[at++]; else o += *p;
    return o;
  }
};

}  // namespace aow
