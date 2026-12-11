// Brings goods and cats from a saved game to the caravan's depot and back, so that each of them counts once, also after a crash or without a server.
// The order is: write down what will happen, tell the server, write the new files next to the saved game, put them in place, tell the server.
// Whatever stops it, the journal says what to do next time. Everything changed is kept: <home>/<saved game>/<number>/old.
#pragma once
#include <random>
#include <nlohmann/json.hpp>
#include "save.hpp"

namespace aow::kenshi {

using J = nlohmann::json;
struct Answer { bool reached = false; J data; std::string code, error; bool ok() const { return reached && code.empty() && error.empty(); } };
using Server = std::function<Answer(const J&)>; // an order for POST /v1/trade

inline J goodJson(const Good& g) { return {{"sid", g.sid}, {"material", g.material}, {"company", g.company}, {"color", g.color}, {"uniform", g.uniform}, {"level", g.level}, {"fn", g.fn}, {"quality", std::strtod(g.quality.c_str(), nullptr)}, {"charges", std::strtod(g.charges.c_str(), nullptr)}, {"n", g.n}}; }
inline Good goodFrom(const J& j) { return {j.at("sid").get<std::string>(), j.value("material", ""), j.value("company", ""), j.value("color", ""), j.value("uniform", ""), j.value("level", 0), j.value("fn", 0), j.at("n").get<int>(), decimals(j.value("quality", 1.0)), decimals(j.value("charges", 1.0))}; }
inline J bagJson(int cats, const std::vector<Good>& l) { J a = J::array(); for (const Good& g : l) a.push_back(goodJson(g)); return {{"cats", cats}, {"goods", a}}; }
inline J stockJson(int character, const Stock& s) { J a = J::array(); for (const Held& h : s.goods) if (a.size() < 1500) { J g = goodJson(h.good); g["where"] = h.where.substr(0, 60); g["store"] = h.store; g["worn"] = h.worn; a.push_back(g); } return {{"type", "stock"}, {"character", character}, {"cats", s.cats}, {"goods", a}}; }
inline J baseJson(const Base& b) { const auto f = [](float v) { return std::isfinite(v) ? v : 0.f; }; return {{"buildings", b.buildings}, {"members", b.members}, {"everyone", b.everyone}, {"x", f(b.x)}, {"y", f(b.y)}, {"z", f(b.z)}}; }
inline J atJson(const Base& b) { if (!b.placed) return nullptr; return {{"x", b.at[0]}, {"y", b.at[1]}, {"z", b.at[2]}}; }

// Names, prices and sizes of everything, as this player's game has them: the game, its updates, and the mods in the order they are loaded.
inline Catalogue gameData(const fs::path& game, const std::function<void(const std::string&)>& note) {
  Catalogue c; auto add = [&](const fs::path& p) { try { learn(c, slurpAll(p)); return true; } catch (const std::exception& e) { note(p.filename().string() + ": " + e.what()); return false; } };
  for (const char* f : {"gamedata.base", "Newwworld.mod", "Dialogue.mod", "rebirth.mod"}) if (fs::exists(game / "data" / f)) add(game / "data" / f);
  std::ifstream l(game / "data" / "mods.cfg"); std::error_code e; std::map<std::string, fs::path> shop; const fs::path w = game / ".." / ".." / "workshop" / "content" / "233860"; if (fs::is_directory(w, e)) for (const auto& d : fs::directory_iterator(w, e)) if (d.is_directory(e)) for (const auto& f : fs::directory_iterator(d.path(), e)) if (f.path().extension() == ".mod") shop.emplace(f.path().filename().string(), f.path());
  for (std::string m; std::getline(l, m);) { while (!m.empty() && (m.back() == '\r' || m.back() == ' ')) m.pop_back(); if (m.size() < 5 || m.find_first_of("/\\:") != std::string::npos) continue; const fs::path p = game / "mods" / fs::path(m).stem() / m; if (fs::exists(p, e)) add(p); else if (shop.count(m)) add(shop[m]); }
  return c;
}

class Handover {
 public:
  Handover(fs::path home, std::string save, std::function<void(const std::string&)> note) : home_(std::move(home)), save_(std::move(save)), note_(std::move(note)) { try { if (fs::exists(book())) j_ = J::parse(slurpAll(book())); } catch (const std::exception& e) { note_(std::string("the journal cannot be read: ") + e.what()); } if (!j_.is_object() || !j_.contains("txn") || !j_.contains("state")) j_ = nullptr; }
  bool open() const { return !j_.is_null(); } // something is not finished

  void adopt(const std::string& txn) { if (!open()) { j_ = {{"txn", txn}, {"save", save_}}; keep("begun"); } } // the server waits for one whose journal is gone: it counts as never made
  // What is left from last time. False: the server did not answer, so it stays as it is. dir: the saved game, which nobody may be using
  bool mend(const fs::path& dir, const Server& ask) {
    if (!open()) return true;
    const std::string state = j_["state"]; note_("a handover stopped half way: " + state);
    if (state == "ready") { if (swapIn(dir, stage() / "new", stage() / "old", j_["files"].get<std::vector<std::string>>())) keep("applied"); else undone("the game saved in between"); }
    if (state == "begun") { const Answer a = ask({{"type", "begin"}, {"txn", j_["txn"]}}); if (!a.reached) return false; if (!a.ok()) { forget(); return true; } j_["take"] = a.data.at("take"); undone("it had not begun"); }
    return finish(ask);
  }
  // Goods and cats change places in the saved game. False: it has not changed. After true, finish() tells the server; undo() takes it back instead.
  bool apply(const fs::path& dir, const Catalogue& c, const std::set<std::string>& others, const Server& ask) {
    if (open()) return false;
    std::random_device r; char id[17]; std::snprintf(id, sizeof id, "%08x%08x", unsigned(r()), unsigned(r())); j_ = {{"txn", id}, {"save", save_}}; keep("begun");
    const Answer a = ask({{"type", "begin"}, {"txn", id}}); if (!a.reached) return false; // perhaps it arrived: mend() finds out
    if (!a.ok()) { note_("no handover: " + a.error); forget(); return false; }
    j_["take"] = a.data.at("take"); keep("begun");
    try {
      Move m; const J &put = a.data.at("put"), &take = a.data.at("take"); m.putCats = put.value("cats", 0); m.takeCats = take.value("cats", 0); for (const J& g : put.at("goods")) m.put.push_back({g.at("key").get<std::string>(), g.at("n").get<int>()}); for (const J& g : take.at("goods")) m.take.push_back(goodFrom(g));
      SavedGame s(dir, c, others); const Done d = s.move(m); std::vector<std::string> files; for (const auto& [f, b] : d.files) { spill(stage() / "old" / f, slurpAll(dir / f)); spill(stage() / "new" / f, b); files.push_back(f); }
      j_["files"] = files; j_["done"] = {{"put", bagJson(d.putCats, d.put)}, {"back", bagJson(d.backCats, d.back)}}; keep("ready");
      if (!swapIn(dir, stage() / "new", stage() / "old", files)) { undone("the game saved in between"); finish(ask); return false; }
      keep("applied"); note_("handover " + std::string(id) + ": " + std::to_string(files.size()) + " files changed"); return true;
    } catch (const std::exception& e) { note_(std::string("the saved game was not changed: ") + e.what()); if (j_["state"] == "ready") { try { if (!swapIn(dir, stage() / "old", stage() / "new", j_["files"].get<std::vector<std::string>>())) return false; } catch (const std::exception&) { return false; } } undone(e.what()); finish(ask); return false; } // still open: mend() tries again
  }
  bool finish(const Server& ask) {
    if (!open()) return true;
    if (j_["state"] != "applied" && j_["state"] != "undone") return false;
    J o = j_["done"]; o["type"] = "finish"; o["txn"] = j_["txn"]; const Answer a = ask(o); if (!a.reached) return false;
    if (!a.ok() && a.code != "unknown") { note_("the server refused the handover: " + a.error); return false; } // unknown: a new season has begun
    forget(); tidy(); return true;
  }
  void undo(const fs::path& dir) { // the game did not load it again
    if (!open() || j_["state"] != "applied") return;
    if (swapIn(dir, stage() / "old", stage() / "new", j_["files"].get<std::vector<std::string>>())) undone("the game did not load it"); }

 private:
  fs::path home_; std::string save_; std::function<void(const std::string&)> note_; J j_;
  fs::path book() const { return home_ / (save_ + ".json"); }
  fs::path stage() const { return home_ / save_ / j_["txn"].get<std::string>(); }
  void keep(const char* state) { j_["state"] = state; spill(book(), j_.dump()); }
  void undone(const std::string& why) { note_("nothing changed hands: " + why); j_["done"] = {{"put", {{"cats", 0}, {"goods", J::array()}}}, {"back", j_["take"]}}; keep("undone"); }
  void forget() { j_ = nullptr; std::error_code e; fs::remove(book(), e); }
  void tidy() { // the last ten are kept
    std::error_code e; std::vector<std::pair<fs::file_time_type, fs::path>> l; if (!fs::is_directory(home_ / save_, e)) return; for (const auto& d : fs::directory_iterator(home_ / save_, e)) { fs::remove_all(d.path() / "new", e); l.push_back({fs::last_write_time(d.path(), e), d.path()}); }
    std::sort(l.begin(), l.end()); for (size_t i = 0; i + 10 < l.size(); i++) fs::remove_all(l[i].second, e); }
};

}  // namespace aow::kenshi
