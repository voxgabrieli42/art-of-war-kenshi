// Checks save.hpp against real saved games. Usage: save <folder of saves> <folder for copies> <game data file>...
// Every file must come out as it went in; goods and cats moved out and in again must leave everything else alone.
#include <cstdlib>
#include <iostream>
#include <random>
#include "../src/handover.hpp"

using namespace aow::kenshi;
static void need(bool ok, const std::string& what) { if (!ok) { std::cout << "FAILED: " << what << "\n"; std::exit(1); } }
static std::map<std::string, int> tally(const Stock& s, bool sale = false) { std::map<std::string, int> m; for (const Held& h : s.goods) if (!sale || !h.worn) m[h.good.key()] += h.good.n; return m; }
static void apply(const fs::path& dir, const Done& d) { for (const auto& [f, b] : d.files) spill(dir / f, b); }

static void sound(const fs::path& dir, const Catalogue& c) { // as the game would want it: numbers used once, every part found, nothing on top of something else
  for (const char* sub : {"platoon", "zone"}) if (fs::is_directory(dir / sub)) for (const auto& e : fs::directory_iterator(dir / sub)) {
    if (e.path().extension() != ".platoon" && e.path().extension() != ".zone") continue;
    const File f = File::open(slurpAll(e.path())); std::set<std::string> sids; std::set<int> ids; std::map<std::string, const Record*> at; for (const Record& r : f.records) { need(sids.insert(r.sid).second && ids.insert(r.id).second && r.id <= f.last, "numbers in " + e.path().string()); at[r.sid] = &r; }
    for (const Record& r : f.records) if (r.type == INVENTORY || r.type == OWNED) {
      need(r.count == int(r.instances.size()), "count"); std::map<std::string, std::set<std::pair<int, int>>> used; std::vector<std::string> n; for (const Instance& i : r.instances) { need(at.count(i.target), "a missing thing"); n.push_back(i.id); } need(std::is_sorted(n.begin(), n.end()), "order"); for (size_t k = 1; k <= n.size(); k++) need(std::count(n.begin(), n.end(), std::to_string(k)) == 1, "numbering");
      for (const Instance& i : r.instances) { const Record& q = *at[i.target]; if (q.type != OWNED || q.str("section") != "main") continue; auto k = c.find(q.str("base data sid")); if (k == c.end() || k->second.w <= 0 || k->second.h <= 0) continue; for (int y = 0; y < k->second.h; y++) for (int x = 0; x < k->second.w; x++) need(used["main"].insert({q.integer("inventory x") + x, q.integer("inventory y") + y}).second, "two things in one place: " + e.path().string()); }
    }
  }
}

int main(int argc, char** argv) {
  if (argc < 3) return 2;
  const fs::path in = argv[1], work = argv[2]; Catalogue c; for (int i = 3; i < argc; i++) learn(c, slurpAll(argv[i])); int goods = 0; for (const auto& [s, k] : c) goods += isGoods(k.type) && k.w > 0; std::cout << "game data: " << c.size() << " kinds, " << goods << " goods with a size\n";
  size_t same = 0, other = 0, bytes = 0; for (const auto& e : fs::recursive_directory_iterator(in)) { if (!e.is_regular_file()) continue; const std::string b = slurpAll(e.path()), x = e.path().extension().string(); try { const File f = File::open(b); need(f.bytes() == b, "changed by reading: " + e.path().string()); same++; bytes += b.size(); } catch (const std::exception&) { need(x != ".save" && x != ".platoon" && x != ".zone", "not read: " + e.path().string()); other++; } }
  std::cout << same << " files come out as they went in (" << bytes / 1024 << " KiB), " << other << " are not Kenshi files\n"; need(same > 0, "no files");
  // damaged files are refused or read, never worse
  std::mt19937 r(5); int bad = 0; for (const auto& e : fs::recursive_directory_iterator(in)) if (e.path().extension() == ".platoon" && bad < 400) { std::string b = slurpAll(e.path()); for (int k = 0; k < 4; k++) b[r() % b.size()] = char(r()); if (r() % 2) b.resize(r() % b.size()); try { File::open(b).bytes(); } catch (const std::exception&) {} bad++; }

  int saves = 0, moved = 0, kept = 0, chests = 0; for (const auto& e : fs::directory_iterator(in)) {
    if (!fs::exists(e.path() / "quick.save")) continue;
    const fs::path dir = work / e.path().filename(); fs::remove_all(dir); fs::copy(e.path(), dir, fs::copy_options::recursive); saves++; sound(dir, c);
    const Stock a = SavedGame(dir, c).stock(); const auto before = tally(a), sale = tally(a, true); for (const Held& h : a.goods) chests += h.store;
    if (before.empty()) std::cout << "  " << e.path().filename().string() << ": no goods\n";
    // all that can be sold goes out, with half of the cats
    Move m; m.putCats = int(a.cats / 2); for (const auto& [k, n] : sale) m.put.push_back({k, n}); const Done d = SavedGame(dir, c).move(m); apply(dir, d); sound(dir, c); need(d.putCats == a.cats / 2, "cats out"); std::map<std::string, int> got; for (const Good& g : d.put) got[g.key()] += g.n; need(got == sale, "not all came out");
    const Stock b = SavedGame(dir, c).stock(); need(b.cats == a.cats - a.cats / 2, "cats left"); need(tally(b, true).empty(), "something for sale is left"); auto rest = before; for (const auto& [k, n] : sale) if (!(rest[k] -= n)) rest.erase(k); need(tally(b) == rest, "something else changed");
    // and comes back, with things from far away; what does not fit is told
    Move back; back.takeCats = d.putCats + 777; back.take = d.put; for (const char* sid : {"48737-Newwworld.mod", "50518-Newwworld.mod", "476-gamedata.base", "unknown-thing"}) back.take.push_back({sid, "", "", "", "", 20, 3, 3, "1", "50"}); for (int k = 0; k < 40; k++) { Good g{"48737-Newwworld.mod", "", "", "", "", k, 0, 2, "0.5", "1"}; back.take.push_back(g); }
    const Done f = SavedGame(dir, c).move(back); apply(dir, f); sound(dir, c); std::map<std::string, int> want = rest; for (const Good& g : back.take) want[g.key()] += g.n; for (const Good& g : f.back) { if (!(want[g.key()] -= g.n)) want.erase(g.key()); kept += g.n; need(g.n > 0, "nothing came back"); } for (const Good& g : back.take) moved += g.n;
    const Stock z = SavedGame(dir, c).stock(); need(tally(z) == want, "goods in"); need(z.cats == a.cats + 777 && !f.backCats, "cats in"); bool told = false; for (const Good& g : f.back) told = told || g.sid == "unknown-thing"; need(told, "an unknown thing went into the game");
    for (const auto& q : fs::recursive_directory_iterator(e.path())) if (q.is_regular_file()) { const fs::path rel = fs::relative(q.path(), e.path()); const std::string n = rel.generic_string(); if (!d.files.count(n) && !f.files.count(n)) need(slurpAll(q.path()) == slurpAll(dir / rel), "another file changed: " + n); }
    // other players' characters are left alone
    if (!a.goods.empty()) { std::set<std::string> names; for (const Held& h : a.goods) if (!h.store) names.insert(h.where); for (const Held& h : SavedGame(dir, c, names).stock().goods) need(h.store, "another player's goods"); }
  }
  std::cout << saves << " saves: " << moved << " goods moved in, " << kept << " did not fit, " << chests << " kinds in the player's chests\n"; need(saves > 0, "no saves");

  // a chest of the player's: no save here has one, so one is made from a shopkeeper's
  for (const auto& e : fs::directory_iterator(work)) {
    bool done = false; if (!fs::is_directory(e.path() / "zone")) continue;
    for (const auto& z : fs::directory_iterator(e.path() / "zone")) { if (z.path().extension() != ".zone") continue; File f = File::open(slurpAll(z.path())); std::map<std::string, size_t> at; for (size_t i = 0; i < f.records.size(); i++) at[f.records[i].sid] = i; std::string target;
      for (const Record& s : f.records) if (s.type == SQUAD) for (const Instance& i : s.instances) { Record *w = nullptr, *v = nullptr; for (const std::string& q : i.states) if (at.count(q)) { Record& x = f.records[at[q]]; if (x.type == BUILDING_STATE) w = &x; if (x.type == INVENTORY) v = &x; } if (w && v && target.empty() && v->instances.size() > 2 && w->str("name").find("Chest") != std::string::npos) { *Record::find(w->strings, "owner faction ID") = PLAYERS; target = i.target; } }
      if (target.empty()) continue;
      spill(z.path(), f.bytes()); Catalogue k = c; for (auto& [s, q] : k) if (isGoods(q.type) && (q.w <= 0 || q.h <= 0)) { q.w = q.w > 0 ? q.w : 1; q.h = q.h > 0 ? q.h : 1; } const Stock s = SavedGame(e.path(), k).stock(); Move m; int n = 0; for (const Held& h : s.goods) if (h.store && !h.worn) { m.put.push_back({h.good.key(), h.good.n}); n += h.good.n; k[h.good.sid].type = ITEM; k[h.good.sid].w = k[h.good.sid].h = 1; } need(n > 0, "the chest is empty");
      Kind& box = k[target]; box.type = BUILDING; box.sw = 18; box.sh = 18; box.inv = box.any = box.arms = box.armour = true; box.limited = false; box.work = 0; { Move one; one.put = {m.put[0]}; const Done d = SavedGame(e.path(), k).move(one); need(d.put.size() == 1 && d.files.size() >= 1, "out of a chest"); apply(e.path(), d); }
      Move in2; in2.take = {{"48737-Newwworld.mod", "", "", "", "", 0, 0, 200, "1", "1"}}; const Done d = SavedGame(e.path(), k).move(in2); apply(e.path(), d); int there = 0; for (const Held& h : SavedGame(e.path(), k).stock().goods) if (h.store && h.good.sid == "48737-Newwworld.mod") there += h.good.n; need(there > 100, "into a chest"); std::cout << "a chest: " << n << " things taken out, " << there << " put in\n"; done = true; break; }
    if (done) break; }

  // half-finished changes
  const fs::path t = work / "swap"; fs::remove_all(t); for (const char* d : {"save", "old", "new"}) for (const char* f : {"a", "b/c"}) spill(t / d / f, std::string(d[0] == 'n' ? "new" : "old") + f); const std::vector<std::string> files{"a", "b/c"}; auto is = [&](const char* f, const std::string& v) { return slurpAll(t / "save" / f) == v + f; };
  spill(t / "save/a", "newa"); need(swapIn(t / "save", t / "new", t / "old", files) && is("a", "new") && is("b/c", "new"), "goes on where it stopped"); need(swapIn(t / "save", t / "new", t / "old", files) && is("a", "new"), "twice"); spill(t / "save/b/c", "savedb/c"); need(!swapIn(t / "save", t / "new", t / "old", files) && is("a", "old") && is("b/c", "saved"), "the game has saved in between");

  // a whole handover with a server that loses questions and answers, and a program that dies: nothing is doubled and nothing is lost
  struct Dead {}; const fs::path dir = work / "squad1", home = work / "journal"; fs::remove_all(home); fs::remove_all(dir); fs::copy(in / "squad1", dir, fs::copy_options::recursive); const std::string thing = "48737-Newwworld.mod"; const Good proto{thing, "", "", "", "", 3, 0, 1, "0.25", "1"};
  int depotN = 60; int64_t depotCats = 5000; J moving; std::set<std::string> over; std::string planned; int trouble = 0; // the server
  const int64_t cats0 = SavedGame(dir, c).stock().cats + depotCats; auto inGame = [&] { int n = 0; for (const Held& h : SavedGame(dir, c).stock().goods) if (h.good.key() == proto.key()) n += h.good.n; return n; };
  auto handle = [&](const J& o) { Answer a; a.reached = true; const std::string t = o["type"], id = o["txn"]; auto no = [&](const char* k) { a.code = a.error = k; return a; };
    if (t == "begin") { if (moving.is_object() && moving["txn"] == id) { a.data = moving; return a; } if (over.count(id)) return no("closed"); if (moving.is_object()) return no("moving"); if (planned.empty()) return no("nothing"); J put{{"cats", 0}, {"goods", J::array()}}, take = put; if (planned == "in") { put["cats"] = 10; put["goods"].push_back({{"key", proto.key()}, {"n", 4}}); } else { const int n = std::min(depotN, 7); take["cats"] = 25; depotCats -= 25; Good g = proto; g.n = n; if (n) take["goods"].push_back(goodJson(g)); depotN -= n; } moving = {{"txn", id}, {"put", put}, {"take", take}}; planned.clear(); a.data = moving; return a; }
    if (over.count(id)) return a;
    if (!moving.is_object() || moving["txn"] != id) return no("unknown");
    for (const char* k : {"put", "back"}) { depotCats += o[k]["cats"].get<int>(); for (const J& g : o[k]["goods"]) { need(goodFrom(g).key() == proto.key(), "key"); depotN += g["n"].get<int>(); } } moving = nullptr; over.insert(id); return a; };
  std::string lastNote; int swaps = 0, deaths = 0; auto note = [&](const std::string& s) { lastNote = s; if (r() % 12 == 0 && trouble) { deaths++; throw Dead(); } };
  const Server ask = [&](const J& o) { const int k = trouble ? int(r() % 10) : 9; if (k == 0) { deaths++; throw Dead(); } if (k == 1) return Answer{}; const Answer a = handle(o); if (k == 2) { deaths++; throw Dead(); } if (k == 3) return Answer{}; return a; };
  for (int i = 0; i < 260; i++) {
    trouble = i < 250; if (planned.empty() && !moving.is_object()) planned = r() % 2 ? "in" : "out";
    try { Handover h(home, "squad1", note); if (h.mend(dir, ask) && !h.open() && h.apply(dir, c, {}, ask)) { swaps++; if (r() % 6 == 0) h.undo(dir); h.finish(ask); } } catch (const Dead&) {}
    if (trouble && r() % 15 == 0) { File f = File::open(slurpAll(dir / "quick.save")); f.tail += 'x'; spill(dir / "quick.save", f.bytes()); } // the game saves
  }
  need(!Handover(home, "squad1", note).open() && moving.is_null(), "a handover never ended"); sound(dir, c); std::cout << swaps << " handovers, " << deaths << " deaths, " << inGame() << " things and " << SavedGame(dir, c).stock().cats << " cats in the game, " << depotN << " and " << depotCats << " in the depot\n";
  need(inGame() + depotN == 60, "things"); need(SavedGame(dir, c).stock().cats + depotCats == cats0, "cats"); need(swaps > 60 && deaths > 30, "too little happened");
  std::cout << "ok\n";
}
