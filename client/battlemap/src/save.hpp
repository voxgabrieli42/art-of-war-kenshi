// Kenshi's files: saved games and game data share one format. Reads what a character owns, and moves goods and cats in or out of a saved game.
// Everything not understood is kept byte for byte, and a file that does not come out the same as it went in is never changed.
// Layout, found by reading real saves: docs/TRADE.md.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <functional>
#include <iterator>
#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

namespace aow::kenshi {

namespace fs = std::filesystem;
enum : int { BUILDING = 0, CHARACTER = 1, WEAPON = 2, ARMOUR = 3, ITEM = 4, SQUAD = 30, BUILDING_STATE = 35, CHARACTER_STATE = 36, INVENTORY = 41, OWNED = 42, BAG = 46, WORLD = 56, ANIMAL = 76, CROSSBOW = 107 }; // kinds of record
constexpr const char* PLAYERS = "204-gamedata.base"; // the player's own faction, "Nameless"
constexpr int GRID = 7; // a person's inventory is at least this wide and high in every save seen; nothing is put outside of it

struct Ref { std::string sid; int32_t v[3]; };
struct Instance { std::string id, target; float place[7]; std::vector<std::string> states; };
struct Record {
  int32_t count = 0, type = 0, id = 0, flags = 0; std::string name, sid;
  std::vector<std::pair<std::string, uint8_t>> bools; std::vector<std::pair<std::string, float>> floats; std::vector<std::pair<std::string, int32_t>> ints;
  std::vector<std::pair<std::string, std::string>> vec3, vec4, strings, files; // vectors stay as bytes
  std::vector<std::pair<std::string, std::vector<Ref>>> refs; std::vector<Instance> instances;

  template <class T> static T* find(std::vector<std::pair<std::string, T>>& l, const char* k) { for (auto& p : l) if (p.first == k) return &p.second; return nullptr; }
  template <class T> static T get(const std::vector<std::pair<std::string, T>>& l, const char* k, T d) { for (const auto& p : l) if (p.first == k) return p.second; return d; }
  int integer(const char* k, int d = 0) const { return get(ints, k, int32_t(d)); }
  float real(const char* k, float d = 0) const { return get(floats, k, d); }
  bool yes(const char* k, bool d = false) const { return get(bools, k, uint8_t(d)) != 0; }
  std::string str(const char* k) const { return get(strings, k, std::string()); }
  bool has(const char* k) const { for (const auto& p : refs) if (p.first == k && !p.second.empty()) return true; return false; }
};

class Reader {
 public:
  explicit Reader(const std::string& b) : b_(b) {}
  size_t at() const { return p_; }
  std::string raw(size_t n) { if (n > b_.size() - p_) throw std::runtime_error("the file ends too early"); std::string s = b_.substr(p_, n); p_ += n; return s; }
  template <class T> T plain() { T v; if (sizeof v > b_.size() - p_) throw std::runtime_error("the file ends too early"); std::memcpy(&v, b_.data() + p_, sizeof v); p_ += sizeof v; return v; }
  int32_t integer() { return plain<int32_t>(); }
  int32_t many(size_t least) { const int32_t n = integer(); if (n < 0 || size_t(n) > (b_.size() - p_) / least) throw std::runtime_error("not a Kenshi file"); return n; } // each of them takes at least so many bytes
  std::string text() { const int32_t n = many(1); return raw(size_t(n)); }
  Record record() {
    Record r; r.count = integer(); r.type = integer(); r.id = integer(); r.name = text(); r.sid = text(); r.flags = integer();
    auto all = [this](auto& to, size_t size, auto read) { const int32_t n = many(4 + size); to.reserve(size_t(n)); for (int32_t i = 0; i < n; i++) { std::string k = text(); to.emplace_back(std::move(k), read()); } };
    all(r.bools, 1, [this] { return plain<uint8_t>(); }); all(r.floats, 4, [this] { return plain<float>(); }); all(r.ints, 4, [this] { return integer(); }); all(r.vec3, 12, [this] { return raw(12); }); all(r.vec4, 16, [this] { return raw(16); }); all(r.strings, 4, [this] { return text(); }); all(r.files, 4, [this] { return text(); });
    all(r.refs, 4, [this] { std::vector<Ref> l(size_t(many(16))); for (Ref& q : l) { q.sid = text(); for (int32_t& v : q.v) v = integer(); } return l; });
    r.instances.resize(size_t(many(40))); for (Instance& i : r.instances) { i.id = text(); i.target = text(); for (float& f : i.place) f = plain<float>(); i.states.resize(size_t(many(4))); for (std::string& s : i.states) s = text(); }
    return r;
  }
 private:
  const std::string& b_; size_t p_ = 0;
};

struct File {
  std::string head, tail; int32_t last = 0; std::vector<Record> records; // last: the highest number given to a record

  static File open(const std::string& b, const std::function<bool(const Record&)>& keep = nullptr) {
    Reader r(b); File f; const int32_t type = r.integer(); if (type == 16) { r.integer(); for (int i = 0; i < 4; i++) r.text(); } else if (type == 17) r.text(); else if (type != 15) throw std::runtime_error("not a Kenshi file");
    f.head = b.substr(0, r.at()); f.last = r.integer(); const int32_t n = r.many(52); if (!keep) f.records.reserve(size_t(n));
    for (int32_t i = 0; i < n; i++) { Record q = r.record(); if (!keep || keep(q)) f.records.push_back(std::move(q)); }
    f.tail = b.substr(r.at()); return f;
  }
  std::string bytes() const {
    std::string o = head; auto plain = [&o](auto v) { o.append(reinterpret_cast<const char*>(&v), sizeof v); }; auto n = [&](size_t v) { plain(int32_t(v)); }; auto text = [&](const std::string& s) { n(s.size()); o += s; };
    plain(last); n(records.size());
    for (const Record& r : records) {
      plain(r.count); plain(r.type); plain(r.id); text(r.name); text(r.sid); plain(r.flags); auto all = [&](const auto& l, auto put) { n(l.size()); for (const auto& p : l) { text(p.first); put(p.second); } }; auto raw = [&](const std::string& s) { o += s; };
      all(r.bools, plain); all(r.floats, plain); all(r.ints, plain); all(r.vec3, raw); all(r.vec4, raw); all(r.strings, text); all(r.files, text); all(r.refs, [&](const std::vector<Ref>& l) { n(l.size()); for (const Ref& q : l) { text(q.sid); for (int32_t v : q.v) plain(v); } });
      n(r.instances.size()); for (const Instance& i : r.instances) { text(i.id); text(i.target); for (float f : i.place) plain(f); n(i.states.size()); for (const std::string& s : i.states) text(s); }
    }
    return o + tail;
  }
};

inline std::string slurpAll(const fs::path& p) { std::ifstream f(p, std::ios::binary); if (!f) throw std::runtime_error("cannot read " + p.string()); std::string s((std::istreambuf_iterator<char>(f)), {}); if (f.bad()) throw std::runtime_error("cannot read " + p.string()); return s; }

// ── what things are: names, prices and sizes, from the player's own game data ──
struct Kind { std::string name, icon; int type = -1, w = 0, h = 0, value = 0, stack = 1, sw = 0, sh = 0, least = 1, work = 0; float more = 1; bool inv = false, any = false, arms = false, armour = false, limited = false; }; // sw, sh: what it holds; more, least: how much higher goods pile up in it
using Catalogue = std::unordered_map<std::string, Kind>;
inline bool isGoods(int type) { return type == WEAPON || type == ARMOUR || type == ITEM || type == BAG || type == CROSSBOW || type == 86 || type == 102 || type == 111; } // the last three: limbs, maps and the like
inline void learn(Catalogue& c, const std::string& bytes) { // later files change what earlier ones say
  File::open(bytes, [&c](const Record& r) {
    if (!isGoods(r.type) && r.type != BUILDING && r.type != ANIMAL && r.type != CHARACTER) return false;
    Kind& k = c[r.sid]; k.type = r.type; if (!r.name.empty()) k.name = r.name; if (r.type == CHARACTER) return false;
    for (const auto& [n, v] : r.ints) { if (n == "inventory footprint width") k.w = v; else if (n == "inventory footprint height") k.h = v; else if (n == "value") k.value = v; else if (n == "stackable") k.stack = v; else if (n == "storage size width" || n == "inventory w") k.sw = v; else if (n == "storage size height" || n == "inventory h") k.sh = v; else if (n == "stackable bonus minimum") k.least = v; else if (n == "function") k.work = v; }
    for (const auto& [n, v] : r.floats) if (n == "stackable bonus mult") k.more = v;
    for (const auto& [n, v] : r.bools) { if (n == "has inventory") k.inv = v; else if (n == "store anything") k.any = v; else if (n == "store weapons") k.arms = v; else if (n == "store armour") k.armour = v; }
    if (r.has("limit inventory")) k.limited = true;
    for (const auto& [n, v] : r.files) if (n == "icon" && !v.empty()) k.icon = v; // a picture in the game's folder, as .\data\items\icons\x.png
    return false;
  });
}

// ── goods ──
struct Good {
  std::string sid, material, company, color, uniform; int level = 0, fn = 0, n = 0; std::string quality = "1", charges = "1"; // the last two as text with three decimals at most: the server makes the same key of them
  std::string key() const { return sid + "|" + material + "|" + company + "|" + color + "|" + uniform + "|" + std::to_string(level) + "|" + std::to_string(fn) + "|" + quality + "|" + charges; }
};
inline std::string decimals(double v) { char b[48]; if (!(v >= 0) || v > 1e5) return {}; std::snprintf(b, sizeof b, "%.3f", v); std::string s = b; while (s.back() == '0') s.pop_back(); if (s.back() == '.') s.pop_back(); return s; }
struct Held { Good good; std::string where; bool store = false, worn = false; }; // worn: it counts, but it is not for sale
struct Stock { int64_t cats = 0; std::vector<Held> goods; };
struct Base { int buildings = 0, members = 0, everyone = 0; float x = 0, y = 0, z = 0; bool placed = false; float at[3] = {}; }; // at: where the first of the player's people stands (placed: there is one) // the player's own town: buildings of the player's faction, and the people of the faction near them (everyone: wherever they are)
struct Move { int putCats = 0, takeCats = 0; std::vector<std::pair<std::string, int>> put; std::vector<Good> take; };
struct Done { int putCats = 0, backCats = 0; std::vector<Good> put, back; std::map<std::string, std::string> files; }; // files: path inside the saved game, new contents

inline bool sellable(const Record& r, Good& g) { // false: empty it first, or it is locked, or the only one of its kind, or something we do not know
  static const std::set<std::string> USUAL{"base data sid", "charges", "color sid", "company sid", "death", "in inventory", "insideBuildingC", "insideBuildingCS", "insideBuildingI", "insideBuildingS", "insideBuildingTYPE", "inventory x", "inventory y", "item function", "level", "material sid", "ownedbyC", "ownedbyCS", "ownedbyI", "ownedbyS", "ownedbyTYPE", "quality", "quantity", "section", "uniform"};
  g = {r.str("base data sid"), r.str("material sid"), r.str("company sid"), r.str("color sid"), r.str("uniform"), r.integer("level"), r.integer("item function"), r.integer("quantity", 1), decimals(r.real("quality", 1)), decimals(r.real("charges", 1))};
  bool ok = !g.sid.empty() && g.n > 0 && g.n < 10000 && g.level >= 0 && g.level <= 200 && g.fn >= 0 && g.fn < 100 && !g.quality.empty() && !g.charges.empty() && r.instances.empty() && r.refs.empty() && r.vec3.empty() && r.vec4.empty() && r.files.empty(); for (const std::string* s : {&g.sid, &g.material, &g.company, &g.color, &g.uniform}) ok = ok && s->size() <= 80 && s->find('|') == std::string::npos;
  auto usual = [&ok](const auto& l) { for (const auto& p : l) ok = ok && USUAL.count(p.first); }; usual(r.bools); usual(r.floats); usual(r.ints); usual(r.strings); return ok;
}

class SavedGame {
 public:
  // others: names of other players' characters, in case the multiplayer mod keeps them in the same squads
  SavedGame(const fs::path& dir, const Catalogue& c, const std::set<std::string>& others = {}) : dir_(dir), c_(c) {
    load("quick.save"); Record* w = nullptr; for (Record& r : part_.at("quick.save").file.records) if (r.type == WORLD && Record::find(r.ints, "player money")) w = &r;
    if (!w) throw std::runtime_error("no cats in the saved game");
    std::vector<std::string> squads, zones; for (const auto& e : fs::directory_iterator(dir / "platoon")) { const std::string n = e.path().filename().string(); if (n.rfind("Nameless_", 0) == 0 && e.path().extension() == ".platoon") squads.push_back("platoon/" + n); }
    std::sort(squads.begin(), squads.end(), [](const std::string& a, const std::string& b) { return a.size() != b.size() ? a.size() < b.size() : a < b; }); for (const std::string& s : squads) load(s); squads_ = squads;
    if (fs::is_directory(dir / "zone")) for (const auto& e : fs::directory_iterator(dir / "zone")) if (e.path().extension() == ".zone") zones.push_back("zone/" + e.path().filename().string());
    std::sort(zones.begin(), zones.end()); for (const std::string& s : zones) { const std::string b = slurpAll(dir / s); if (b.find(PLAYERS) != std::string::npos) load(s); }
    for (const std::string& s : squads) people(s, others);
    for (const std::string& s : zones) if (part_.count(s)) buildings(s);
    if (base_.buildings) { base_.x /= float(base_.buildings); base_.y /= float(base_.buildings); base_.z /= float(base_.buildings); for (const auto& [x, z] : spots_) base_.members += (x - base_.x) * (x - base_.x) + (z - base_.z) * (z - base_.z) < TOWN_RADIUS * TOWN_RADIUS; }
  }
  static constexpr float TOWN_RADIUS = 4000; // how far from the middle of the town its people may be
  Base base() const { return base_; }
  // Puts the player's own people down somewhere else, a little apart from each other, and the view with them. The files that change, by name.
  std::map<std::string, std::string> moveTo(float x, float y, float z, const std::set<std::string>& others = {}) {
    int k = 0; for (const std::string& f : squads_) { Part& p = part_.at(f); for (size_t n = 0; n < p.file.records.size(); n++) if (p.file.records[n].type == SQUAD) for (Instance& i : p.file.records[n].instances) {
      const Record* who = nullptr; for (const std::string& s : i.states) if (const Record* q = rec(f, s); q && q->type == CHARACTER_STATE) who = q;
      if (who && (who->str("owner faction ID") != PLAYERS || others.count(who->str("name")))) continue;
      i.place[0] = x + float(k % 4) * 90 - 135; i.place[1] = y + 30; i.place[2] = z + float(k / 4 % 4) * 90 - 135; k++; p.changed = true; } }
    for (Record& r : part_.at("quick.save").file.records) if (r.type == WORLD) if (std::string* v = Record::find(r.vec3, "pos"); v && v->size() == 12) { const float q[3] = {x, y, z}; std::memcpy(v->data(), q, 12); part_.at("quick.save").changed = true; }
    std::map<std::string, std::string> out; if (k) for (auto& [n, p] : part_) if (p.changed) out[n] = p.file.bytes(); return out; // nobody of the player's own: nothing moves
  }
  Stock stock() {
    Stock o; o.cats = money(); for (const Box& b : boxes_) for (const Instance& i : rec(b.file, b.inventory)->instances) if (const Record* r = rec(b.file, i.target); r && r->type == OWNED) { Good g; const bool ok = sellable(*r, g), open = b.bag || r->str("section") == (b.store ? "backpack_content" : "main"); if (g.n > 0 && g.n < 10000) o.goods.push_back({g, b.name, b.store, !ok || !open}); }
    return o;
  }
  Done move(const Move& m) {
    Done d; const int64_t cats = money(); d.putCats = int(std::clamp<int64_t>(m.putCats, 0, std::max<int64_t>(0, cats))); const int64_t room = std::max<int64_t>(0, int64_t(2000000000) - cats); d.backCats = m.takeCats - int(std::min<int64_t>(m.takeCats, room));
    if (const int64_t now = cats - d.putCats + (m.takeCats - d.backCats); now != cats) { money(now); part_.at("quick.save").changed = true; }
    for (const auto& [key, n] : m.put) { int left = n; Good was; for (Box& b : boxes_) left = out(b, key, left, was); if (left < n) { was.n = n - left; d.put.push_back(was); } }
    for (const Good& g : m.take) { int left = g.n; for (Box& b : boxes_) if (left > 0) left = in(b, g, left); if (left > 0) { d.back.push_back(g); d.back.back().n = left; } }
    for (auto& [name, p] : part_) if (p.changed) d.files[name] = p.file.bytes();
    return d;
  }

 private:
  struct Part { File file; std::unordered_map<std::string, size_t> at; bool changed = false; };
  struct Box { std::string file, inventory, name; int w = 0, h = 0, least = 1, stack = 1; float more = 1; bool bag = false, store = false, open = false, arms = true, armour = true; }; // open: goods may be put into it
  fs::path dir_; const Catalogue& c_; std::map<std::string, Part> part_; std::vector<Box> boxes_; Base base_; std::vector<std::pair<float, float>> spots_; std::vector<std::string> squads_;

  void load(const std::string& name) { const std::string b = slurpAll(dir_ / name); Part p; p.file = File::open(b); if (p.file.bytes() != b) throw std::runtime_error(name + " cannot be written back as it was"); part_[name] = std::move(p); index(name); }
  void index(const std::string& name) { Part& p = part_.at(name); p.at.clear(); for (size_t i = 0; i < p.file.records.size(); i++) p.at[p.file.records[i].sid] = i; }
  Record* rec(const std::string& file, const std::string& sid) { Part& p = part_.at(file); auto i = p.at.find(sid); return i == p.at.end() ? nullptr : &p.file.records[i->second]; }
  const Kind* kind(const std::string& sid) const { auto i = c_.find(sid); return i == c_.end() ? nullptr : &i->second; }
  int32_t* purse() { for (Record& r : part_.at("quick.save").file.records) if (r.type == WORLD) if (int32_t* v = Record::find(r.ints, "player money")) return v; throw std::runtime_error("no cats in the saved game"); }
  int64_t money() { return *purse(); }
  void money(int64_t v) { *purse() = int32_t(v); }

  void people(const std::string& file, const std::set<std::string>& others) {
    std::vector<Box> bags; const std::vector<Record>& all = part_.at(file).file.records;
    for (size_t k = 0; k < all.size(); k++) if (all[k].type == SQUAD) for (const Instance& i : all[k].instances) {
      const Record *who = nullptr, *inv = nullptr; for (const std::string& s : i.states) if (const Record* r = rec(file, s)) { if (r->type == CHARACTER_STATE) who = r; if (r->type == INVENTORY) inv = r; }
      if (!who || !inv || who->str("owner faction ID") != PLAYERS || others.count(who->str("name"))) continue;
      if (const Kind* q = kind(i.target); !q || q->type != ANIMAL) { base_.everyone++; spots_.push_back({i.place[0], i.place[2]}); if (!base_.placed && std::isfinite(i.place[0]) && std::isfinite(i.place[1]) && std::isfinite(i.place[2])) { base_.placed = true; for (int k = 0; k < 3; k++) base_.at[k] = i.place[k]; } }
      Box b; b.file = file; b.inventory = inv->sid; b.name = who->str("name"); const Kind* q = kind(i.target); const bool beast = q && q->type == ANIMAL; b.w = beast ? q->sw : GRID; b.h = beast ? q->sh : GRID; b.open = b.w > 0 && b.h > 0; boxes_.push_back(b);
      for (const Instance& j : inv->instances) if (const Record* r = rec(file, j.target); r && r->type == OWNED) { const Kind* g = kind(r->str("base data sid")); if (g && g->type == BAG) { Box n; n.file = file; n.inventory = r->sid; n.name = b.name; n.bag = true; n.w = g->sw; n.h = g->sh; n.more = g->more; n.least = g->least; n.open = n.w > 0 && n.h > 0 && r->str("section") != "main"; boxes_.push_back(n); } else if (!r->instances.empty()) { Box n; n.file = file; n.inventory = r->sid; n.name = b.name; n.bag = true; boxes_.push_back(n); } } // a bag we know nothing of: only out of it
    }
  }
  void buildings(const std::string& file) {
    for (const Record& s : part_.at(file).file.records) if (s.type == SQUAD) for (const Instance& i : s.instances) {
      const Record *what = nullptr, *inv = nullptr; for (const std::string& q : i.states) if (const Record* r = rec(file, q)) { if (r->type == BUILDING_STATE) what = r; if (r->type == INVENTORY) inv = r; }
      if (what && what->str("owner faction ID") == PLAYERS && std::isfinite(i.place[0]) && std::isfinite(i.place[2])) { base_.buildings++; base_.x += i.place[0]; base_.y += i.place[1]; base_.z += i.place[2]; }
      if (!what || !inv || what->str("owner faction ID") != PLAYERS) continue;
      Box b; b.file = file; b.inventory = inv->sid; b.name = what->str("name"); b.store = true; if (const Kind* k = kind(i.target)) { b.w = k->sw; b.h = k->sh; b.more = k->more; b.least = k->least; b.arms = k->arms; b.armour = k->armour; b.open = k->inv && k->any && !k->limited && !k->work && b.w > 0 && b.h > 0 && what->yes("is complete") && !what->yes("destroyed"); } boxes_.push_back(b);
    }
  }
  const char* section(const Box& b) const { return b.bag || b.store ? "backpack_content" : "main"; }
  static void renumber(Record& inv) { // the game counts them 1, 2, 3 … and keeps them in the order of the text
    std::stable_sort(inv.instances.begin(), inv.instances.end(), [](const Instance& a, const Instance& b) { return a.id.size() != b.id.size() ? a.id.size() < b.id.size() : a.id < b.id; });
    for (size_t i = 0; i < inv.instances.size(); i++) inv.instances[i].id = std::to_string(i + 1);
    std::sort(inv.instances.begin(), inv.instances.end(), [](const Instance& a, const Instance& b) { return a.id < b.id; }); inv.count = int32_t(inv.instances.size());
  }
  int out(Box& b, const std::string& key, int left, Good& was) {
    for (size_t i = 0; left > 0 && i < rec(b.file, b.inventory)->instances.size();) {
      const std::string sid = rec(b.file, b.inventory)->instances[i].target; Record* r = rec(b.file, sid); Good g; if (!r || r->type != OWNED || r->str("section") != section(b) || !sellable(*r, g) || g.key() != key) { i++; continue; }
      was = g; part_.at(b.file).changed = true; if (g.n > left) { *Record::find(r->ints, "quantity") = g.n - left; return 0; }
      left -= g.n; Record* inv = rec(b.file, b.inventory); inv->instances.erase(inv->instances.begin() + long(i)); renumber(*inv); auto& all = part_.at(b.file).file.records; all.erase(all.begin() + long(part_.at(b.file).at.at(sid))); index(b.file); i = 0;
    }
    return left;
  }
  int in(Box& b, const Good& g, int left) {
    const Kind* k = kind(g.sid); if (!b.open || !k || k->w <= 0 || k->h <= 0 || k->w > b.w || k->h > b.h || !isGoods(k->type) || (b.store && ((k->type == ARMOUR && !b.armour) || ((k->type == WEAPON || k->type == CROSSBOW) && !b.arms)))) return left;
    if (b.bag && k->type == BAG) return left; // no bags in bags
    std::vector<char> used(size_t(b.w) * size_t(b.h)); for (const Instance& i : rec(b.file, b.inventory)->instances) {
      const Record* r = rec(b.file, i.target); if (!r || r->type != OWNED || r->str("section") != section(b)) continue;
      const Kind* q = kind(r->str("base data sid")); if (!q || q->w <= 0 || q->h <= 0) return left; // something of unknown size lies in there
      const int x0 = r->integer("inventory x"), y0 = r->integer("inventory y"); for (int y = std::max(0, y0); y < std::min(b.h, y0 + q->h); y++) for (int x = std::max(0, x0); x < std::min(b.w, x0 + q->w); x++) used[size_t(y) * size_t(b.w) + size_t(x)] = 1; }
    const int pile = k->type != ITEM ? 1 : std::clamp(b.bag || b.store ? std::max(int(std::min(9999.f, float(k->stack) * std::max(1.f, b.more))), b.least) : k->stack, 1, 9999);
    for (int y = 0; y + k->h <= b.h && left > 0; y++) for (int x = 0; x + k->w <= b.w && left > 0; x++) {
      bool free = true; for (int j = y; j < y + k->h && free; j++) for (int i = x; i < x + k->w && free; i++) free = !used[size_t(j) * size_t(b.w) + size_t(i)];
      if (!free) continue;
      for (int j = y; j < y + k->h; j++) for (int i = x; i < x + k->w; i++) used[size_t(j) * size_t(b.w) + size_t(i)] = 1;
      const int n = std::min(left, pile); put(b, g, *k, n, x, y); left -= n;
    }
    return left;
  }
  void put(Box& b, const Good& g, const Kind& k, int n, int x, int y) { // exactly as the game writes one
    Part& p = part_.at(b.file); Record r; r.type = OWNED; r.id = ++p.file.last; r.name = "0"; const size_t dash = b.inventory.find('-'); r.sid = std::to_string(r.id) + (dash == std::string::npos ? "" : b.inventory.substr(dash)); if (p.at.count(r.sid)) throw std::runtime_error("a number is used twice in " + b.file);
    r.bools = {{"death", 0}, {"in inventory", 1}}; r.floats = {{"charges", std::strtof(g.charges.c_str(), nullptr)}, {"quality", std::strtof(g.quality.c_str(), nullptr)}};
    r.ints = {{"item function", g.fn}, {"inventory y", y}, {"insideBuildingI", 0}, {"level", g.level}, {"insideBuildingCS", 0}, {"insideBuildingC", 0}, {"insideBuildingS", 0}, {"insideBuildingTYPE", 11}, {"ownedbyCS", 0}, {"ownedbyS", 0}, {"quantity", n}, {"ownedbyI", 0}, {"ownedbyC", 0}, {"inventory x", x}, {"ownedbyTYPE", 11}};
    if (k.type == ARMOUR || !g.uniform.empty()) r.strings.push_back({"uniform", g.uniform});
    for (const auto& [f, v] : std::initializer_list<std::pair<const char*, std::string>>{{"color sid", g.color}, {"material sid", g.material}, {"company sid", g.company}, {"section", section(b)}, {"base data sid", g.sid}}) r.strings.push_back({f, v});
    const std::string sid = r.sid; p.file.records.push_back(std::move(r)); p.at[sid] = p.file.records.size() - 1; Record* inv = rec(b.file, b.inventory); inv->instances.push_back({std::to_string(inv->instances.size() + 1), sid, {0, 0, 0, 1, 0, 0, 0}, {}}); renumber(*inv); p.changed = true;
  }
};

// ── a handover that survives a crash ──
// The journal says how far it got: "begun" (the server knows, the saved game is as it was), "ready" (every new file is written next to it), "applied".
inline uint64_t mark(const std::string& s) { uint64_t h = 1469598103934665603ull; for (unsigned char c : s) h = (h ^ c) * 1099511628211ull; return h; }
inline void spill(const fs::path& p, const std::string& s) { // never half a file
  fs::create_directories(p.parent_path()); fs::path t = p; t += ".aow"; { std::ofstream o(t, std::ios::binary); o << s; o.close(); if (!o) throw std::runtime_error("cannot write " + p.string()); } fs::rename(t, p);
}
// Puts every new file in place of the old one, or none of them. false: the game has saved in between, so the new files are out of date and nothing has changed.
inline bool swapIn(const fs::path& save, const fs::path& fresh, const fs::path& old, const std::vector<std::string>& files) {
  bool same = true; for (const std::string& f : files) { const uint64_t now = mark(slurpAll(save / f)); same = same && (now == mark(slurpAll(old / f)) || now == mark(slurpAll(fresh / f))); }
  for (const std::string& f : files) { const std::string was = slurpAll(old / f), next = slurpAll(fresh / f), now = slurpAll(save / f); if (same && now != next) spill(save / f, next); if (!same && now == next && next != was) spill(save / f, was); }
  return same;
}

}  // namespace aow::kenshi
