// What /v1/map says, checked once here so the drawing code never meets a bad index or a wrong type.
#pragma once
#include <cstdint>
#include <cmath>
#include <map>
#include <set>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>
#include <nlohmann/json.hpp>
#include "canvas.hpp"
#include "banner.hpp"

namespace aow {

struct Site { std::string name; float x = 0, y = 0; int owner = -1, tier = 0, garrison = 0, region = 0; };
struct Faction {
  int id = -1; std::string name, title, ruler, rank, kind; Colour colour; Banner banner; // banner: only nations founded by players have one
  int places = 0, cities = 0, towns = 0, armies = 0, troops = 0, population = 0, routes = 0, influence = 0, cohesion = 0, score = 0, lord = -1, capital = -1;
  double cats = 0; float occupation = 0; bool open = false; std::vector<int> regions, allies, wars, vassals; int power[5] = {}; // military, territory, economy, diplomacy, trade
};
struct Army { int id = -1; float x = 0, y = 0; int faction = -1, site = -1, target = -1, troops = 0, morale = 0; std::string mission, general, unit; };
struct Caravan { float x = 0, y = 0; int a = -1, b = -1; bool guard = false; std::vector<int> path; };
struct Event { int64_t id = 0; int day = 0, region = -1, site = -1; float x = 0, y = 0; std::string category, type, title; std::vector<int> factions; };
struct Region { std::string slug, name; };

struct World {
  int day = 0; float size = 1000; std::string season; std::vector<Region> regions; std::vector<Site> sites; std::vector<Faction> factions; // by score
  std::vector<Army> armies; std::vector<Caravan> caravans; std::vector<Event> events; std::set<std::pair<int, int>> wars, alliances;
  std::unordered_map<int, int> index; std::map<std::string, int> players; int online = 0;

  const Faction* faction(int id) const { auto it = index.find(id); return it == index.end() ? nullptr : &factions[it->second]; }
  bool atWar(int a, int b) const { return wars.count({std::min(a, b), std::max(a, b)}) > 0; }
  const Site* site(int i) const { return i >= 0 && i < int(sites.size()) ? &sites[i] : nullptr; }
};

namespace detail {
using J = nlohmann::json;
inline const J& at(const J& o, const char* k) { static const J none; if (!o.is_object()) return none; auto it = o.find(k); return it == o.end() ? none : *it; }
inline double num(const J& o, const char* k, double d = 0) { const J& v = at(o, k); if (!v.is_number()) return d; const double x = v.get<double>(); return std::isfinite(x) && std::fabs(x) < 1e15 ? x : d; }
inline int integer(const J& o, const char* k, int d = 0) { const double v = num(o, k, d); return v < -2e9 || v > 2e9 ? d : int(v); }
inline std::string str(const J& o, const char* k) { const J& v = at(o, k); if (!v.is_string()) return {}; std::string s = v.get<std::string>(); if (s.size() > 400) s.resize(400); for (char& c : s) if (static_cast<unsigned char>(c) < 32) c = ' '; return s; }
inline std::vector<int> ints(const J& v) { std::vector<int> out; if (v.is_array()) for (const J& x : v) if (x.is_number_integer() && out.size() < 256) out.push_back(x.get<int>()); return out; }
}  // namespace detail

// Throws std::exception when the text is not a map document.
inline World parseWorld(const std::string& text) {
  using namespace detail;
  const J d = J::parse(text); if (integer(d, "v") != 1 || !at(d, "sites").is_array()) throw std::runtime_error("not a version 1 map");
  World w; w.day = integer(d, "day"); w.season = str(d, "season"); w.size = float(num(d, "size", 1000)); if (!(w.size >= 1)) w.size = 1000;
  std::map<std::string, int> slug;
  if (at(d, "regions").is_array()) for (const J& r : at(d, "regions")) { slug[str(r, "slug")] = int(w.regions.size()); w.regions.push_back({str(r, "slug"), str(r, "name")}); }
  for (const J& s : at(d, "sites")) {
    if (w.sites.size() >= 2000) break;
    Site o; o.name = str(s, "name"); o.x = float(num(s, "x")); o.y = float(num(s, "y")); o.owner = integer(s, "owner", -1); o.tier = std::clamp(integer(s, "tier"), 0, 4); o.garrison = std::max(0, integer(s, "garrison"));
    o.region = std::clamp(integer(s, "region"), 0, std::max(0, int(w.regions.size()) - 1)); w.sites.push_back(std::move(o));
  }
  if (at(d, "factions").is_array()) for (const J& f : at(d, "factions")) {
    Faction o; o.id = integer(f, "id", -1); if (o.id < 0 || w.index.count(o.id)) continue;
    o.name = str(f, "name"); o.rank = str(f, "rank"); o.kind = str(f, "kind"); o.title = str(at(f, "ruler"), "title"); o.ruler = str(at(f, "ruler"), "name"); o.banner = bannerOf(at(f, "banner"));
    const std::string c = str(f, "colour"); uint32_t v = 0x888888; if (c.size() == 7 && c[0] == '#' && c.find_first_not_of("0123456789abcdefABCDEF", 1) == std::string::npos) v = uint32_t(std::stoul(c.substr(1), nullptr, 16)); o.colour = rgb(v);
    o.places = integer(f, "places"); o.cities = integer(f, "cities"); o.towns = integer(f, "towns"); o.armies = integer(f, "armies"); o.troops = integer(f, "troops"); o.population = integer(f, "population"); o.routes = integer(f, "routes");
    o.influence = integer(f, "influence"); o.cohesion = integer(f, "cohesion"); o.score = integer(f, "score"); o.lord = integer(f, "lord", -1); o.capital = integer(f, "capital", -1); o.cats = num(f, "cats"); o.occupation = float(num(f, "occupation")); o.open = at(f, "open") == true;
    o.regions.assign(w.regions.size(), 0); const J& rs = at(f, "regions"); if (rs.is_object()) for (auto& [k, n] : rs.items()) { auto it = slug.find(k); if (it != slug.end() && n.is_number_integer()) o.regions[it->second] = n.get<int>(); }
    o.allies = ints(at(f, "allies")); o.wars = ints(at(f, "wars")); o.vassals = ints(at(f, "vassals"));
    static const char* parts[5] = {"military", "territory", "economy", "diplomacy", "trade"}; for (int i = 0; i < 5; i++) o.power[i] = integer(at(f, "power"), parts[i]);
    w.index[o.id] = int(w.factions.size()); w.factions.push_back(std::move(o));
  }
  if (at(d, "assets").is_array()) for (const J& a : at(d, "assets")) {
    if (w.armies.size() + w.caravans.size() >= 4000) break;
    if (str(a, "kind") == "army") { Army o; const std::string id = str(a, "id"); if (id.compare(0, 5, "army-") == 0 && id.size() > 5 && id.size() < 14 && id.find_first_not_of("0123456789", 5) == std::string::npos) o.id = std::stoi(id.substr(5)); o.unit = str(a, "unit"); o.x = float(num(a, "x")); o.y = float(num(a, "y")); o.faction = integer(a, "faction", -1); o.site = integer(a, "site", -1); o.target = integer(a, "target", -1); o.troops = integer(a, "troops"); o.morale = integer(a, "morale"); o.mission = str(a, "mission"); o.general = str(a, "general"); w.armies.push_back(std::move(o)); }
    else if (str(a, "kind") == "caravan") { Caravan o; o.x = float(num(a, "x")); o.y = float(num(a, "y")); o.a = integer(a, "faction", -1); o.b = integer(a, "partner", -1); o.guard = at(a, "guard") == true; o.path = ints(at(a, "path")); w.caravans.push_back(std::move(o)); }
  }
  auto pair = [](int a, int b) { return std::make_pair(std::min(a, b), std::max(a, b)); };
  if (at(d, "wars").is_array()) for (const J& x : at(d, "wars")) w.wars.insert(pair(integer(x, "a", -1), integer(x, "b", -1)));
  if (at(d, "alliances").is_array()) for (const J& x : at(d, "alliances")) { const auto v = ints(x); if (v.size() == 2) w.alliances.insert(pair(v[0], v[1])); }
  if (at(d, "events").is_array()) for (const J& e : at(d, "events")) {
    if (w.events.size() >= 500) break;
    Event o; o.id = int64_t(num(e, "id")); o.day = integer(e, "day"); o.category = str(e, "category"); o.type = str(e, "type"); o.title = str(e, "title"); o.factions = ints(at(e, "factions"));
    o.site = integer(e, "site", -1); if (const Site* s = w.site(o.site)) { o.x = s->x; o.y = s->y; o.region = s->region; } else o.site = -1;
    w.events.push_back(std::move(o));
  }
  if (at(d, "players").is_array()) for (const J& p : at(d, "players")) { w.players[str(p, "name")] = integer(p, "faction", -1); w.online += at(p, "online") == true; }
  return w;
}

// ── joining: what /v1/me says about the player, and what the plugin knows about the game ──
struct Founding { bool known = false, ok = false; int buildings = 0, people = 0, players = 0, needBuildings = 3, needPeople = 10; }; // whether the character's own town in Kenshi is enough for a nation
struct Character { int id = -1; std::string name, save, faction, rank, title; double played = 0; bool saved = false; Founding founding; }; // saved: this computer has the game
struct Friend { std::string name, role; float x = 0, y = 0; }; // another player of the same nation
struct You { // the character being played, as the server sees it
  bool known = false, placed = false, jailed = false; std::string name, nation, role, noble, house, post, unit, unitType, site, region, ground, relation; int faction = -1; float x = 0, y = 0; std::vector<Friend> friends; // post: general, leader, soldier or nothing; ground: whose land it is
};
struct Lobby {
  You you; std::string app, map, image, market, raw; // the Discord application of this server, and the text all of this came from
  bool known = false, online = false, busy = false; int season = 0, character = -1, most = 8; double secondsLeft = 0; std::vector<Character> characters;
  std::string player, code, error; // why the last request failed
};
struct Game { bool can = false, menu = true, editing = false, entering = false, stuck = false; std::string character, start; int savedAgo = -1; }; // can: the plugin can start games by itself

// A save name becomes a folder on the player's disk, so only plain ones are accepted.
inline bool plainSave(const std::string& s) { return s.size() >= 5 && s.size() <= 60 && s.compare(0, 4, "AoW-") == 0 && s.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-") == std::string::npos; }
inline Character parseCharacter(const detail::J& c) {
  using namespace detail; Character o; o.id = integer(c, "id", -1); o.name = str(c, "name"); o.save = str(c, "save"); o.faction = str(at(c, "faction"), "name"); o.rank = str(c, "rank"); o.title = str(c, "title"); o.played = num(c, "played"); if (!plainSave(o.save)) o.id = -1;
  if (const J& f = at(c, "founding"); f.is_object()) { Founding& q = o.founding; q.known = true; q.ok = at(f, "ok") == true; q.buildings = integer(f, "buildings"); q.people = integer(f, "people"); q.players = integer(f, "players"); q.needBuildings = integer(at(f, "need"), "buildings", 3); q.needPeople = integer(at(f, "need"), "people", 10); }
  return o;
}
inline Lobby parseLobby(const std::string& text) {
  using namespace detail; const J d = J::parse(text); if (!at(d, "season").is_object() || !at(d, "characters").is_array()) throw std::runtime_error("not a player document");
  Lobby l; l.known = true; l.online = at(at(d, "player"), "online") == true; l.player = str(at(d, "player"), "name"); l.season = integer(at(d, "season"), "n"); l.secondsLeft = num(at(d, "season"), "secondsLeft"); l.character = integer(d, "character", -1); l.most = integer(d, "most", 8);
  for (const J& c : at(d, "characters")) { Character o = parseCharacter(c); if (o.id >= 0 && l.characters.size() < 32) l.characters.push_back(std::move(o)); }
  const J &y = at(d, "you"), &q = at(d, "discord"); l.raw = y.dump(-1, ' ', false, J::error_handler_t::replace) + q.dump(-1, ' ', false, J::error_handler_t::replace);
  if (y.is_object()) {
    You& o = l.you; o.known = true; o.name = str(y, "name"); o.role = str(y, "role"); o.noble = str(y, "noble"); o.house = str(y, "house"); o.jailed = at(y, "jailed") == true; o.faction = integer(at(y, "faction"), "id", -1); o.nation = str(at(y, "faction"), "name");
    const J &p = at(y, "post"), &w = at(y, "place"); o.post = str(p, "as"); o.unit = str(p, "name"); o.unitType = str(p, "type");
    if (w.is_object()) { o.placed = true; o.x = float(num(w, "x")); o.y = float(num(w, "y")); o.site = str(w, "name"); o.region = str(w, "region"); o.relation = str(w, "relation"); o.ground = str(at(w, "owner"), "name"); }
    if (at(y, "friends").is_array()) for (const J& f : at(y, "friends")) if (o.friends.size() < 64) o.friends.push_back({str(f, "name"), str(f, "role"), float(num(f, "x")), float(num(f, "y"))});
  }
  // Only a plain application id and a secure address ever reach Discord.
  const std::string app = str(q, "app"), map = str(q, "map"); if (app.size() >= 17 && app.size() <= 20 && app.find_first_not_of("0123456789") == std::string::npos) l.app = app;
  if (map.compare(0, 8, "https://") == 0 && map.find_first_of(" \"<>") == std::string::npos) l.map = map;
  if (const std::string m = str(q, "trade"); m.compare(0, 8, "https://") == 0 && m.find_first_of(" \"<>") == std::string::npos) l.market = m; // where the trade bot is
  l.image = str(q, "image"); return l;
}

}  // namespace aow
