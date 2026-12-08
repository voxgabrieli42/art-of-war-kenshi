// Draw the Battle Map to PNG files without the game, and check that clicks, odd input and bad data are survived.
// Usage: preview map.json outdir [es|en] [player name] [width height] [realm.json]     (realm.json: an answer of /v1/realm for the same world)
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <random>
#define STB_TRUETYPE_IMPLEMENTATION
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "stb_image_write.h"
#include "fonts.hpp"
#include "command.hpp"

using namespace aow;

int main(int argc, char** argv) {
  if (argc < 3) { std::fprintf(stderr, "usage: preview map.json outdir [es|en] [player] [w h]\n"); return 2; }
  std::ifstream in(argv[1], std::ios::binary); const std::string text((std::istreambuf_iterator<char>(in)), {}), out = argv[2];
  Font regular, bold; if (!regular.load(font_regular) || !bold.load(font_bold)) { std::fprintf(stderr, "bad font\n"); return 1; }
  const int W = argc > 6 ? std::atoi(argv[5]) : 1800, H = argc > 6 ? std::atoi(argv[6]) : 1000;
  Canvas c; c.regular = &regular; c.bold = &bold; Ui ui; ui.t.es = argc > 3 && std::string(argv[3]) == "es"; ui.player = argc > 4 ? argv[4] : ""; ui.resize(W, H);
  auto save = [&](const char* name) {
    const auto t0 = std::chrono::steady_clock::now(); ui.draw(c); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    const std::string p = out + "/" + name + ".png"; if (!stbi_write_png(p.c_str(), W, H, 4, c.px.data(), W * 4)) std::exit(1);
    std::printf("%s  %.0f ms\n", p.c_str(), ms);
  };
  Net n; n.server = "100.64.0.1:4043"; n.error = "connection refused"; ui.setNet(n); save("0-waiting");
  World w = parseWorld(text); const World first = w; ui.setWorld(w); n = {true, 200, 23, text.size(), 1, n.server, ""}; ui.setNet(n);
  save("1-map"); ui.move(W / 3, H / 2); save("1b-hover"); ui.key(Key::Next); save("2-event"); ui.key(Key::Fit); ui.wheel(W / 3, H / 2, 5); save("3-zoom"); ui.press(W / 3, H / 2); ui.move(W / 3 + 60, H / 2 + 30); save("4-drag"); ui.release();
  ui.key(Key::Fit); ui.key(Key::Tab); save("5-factions"); if (first.factions.size() > 2) ui.pick(first.factions[2].id); save("6-faction"); ui.key(Key::Tab); save("7-selected");

  // joining the server
  ui.show(2); Game g; g.can = true; ui.setGame(g); save("8-offline"); Lobby l = parseLobby(R"({"season":{"n":1,"secondsLeft":5400000},"player":{"name":"Cao Cao","online":true},"character":2,"most":8,"characters":[
    {"id":2,"name":"Cao Cao","save":"AoW-3fa2bc-2-Cao-Cao","faction":{"id":4,"name":"The Wei"},"rank":"ruler","title":"King","played":1},{"id":3,"name":"José Ñandú","save":"AoW-3fa2bc-3","faction":null},{"id":4,"name":"Bad","save":"..\\..\\x"},{"id":5,"name":"A very long name to see how it fits in the card, really long","save":"AoW-3fa2bc-5-A","faction":{"id":1,"name":"The Extraordinarily Long Confederation of the Southern Wastes"},"rank":"member"}]})");
  if (l.characters.size() != 3) { std::printf("a hostile save name was accepted\n"); return 1; }
  l.characters[0].saved = true; ui.setLobby(l); save("9-characters"); if (!ui.canGoOn()) { std::printf("cannot go on with the last character\n"); return 1; } ui.seconds = 5; save("9b-going-on"); ui.seconds = 0; ui.draw(c);
  auto find = [&](int x0, int x1, int y0, int y1, auto want) { for (int y = y0; y < y1; y += 6) for (int x = x0; x < x1; x += 10) { const Action a = ui.press(x, y); if (want(a)) return true; } return false; };
  if (!find(W * 7 / 10, W, 150, 300, [&](Action) { return ui.typing(); })) { std::printf("no name field\n"); return 1; }
  for (uint32_t ch : std::initializer_list<uint32_t>{'Z', 'h', 'a', 'o', ' ', 'Y', 'u', 0xF1, 'n', 'x', 0x1F600, '<'}) ui.type(ch);
  ui.key(Key::Back); ui.key(Key::Fit); save("10-name"); if (ui.key(Key::Enter) != Action::None) return 1; save("11-nations"); ui.setWorld(first);
  if (!find(W * 7 / 10, W, 180, H - 100, [&](Action a) { return ui.typing() || a == Action::Play; }) || ui.order.find("\"none\"") == std::string::npos) { std::printf("no way to start alone: %s\n", ui.order.c_str()); return 1; }
  std::printf("order: %s\n", ui.order.c_str()); l.code = "name_taken"; l.error = "taken"; ui.setLobby(l); save("12-refused"); l.error.clear();
  g.stuck = true; g.start = "NEW GAME  >  Multiplayer"; ui.setGame(g); save("13-manual"); g.stuck = false; g.menu = false; g.character = "Zhao Yuñn"; g.savedAgo = 200; ui.setGame(g); save("14-playing"); g.menu = true; ui.setGame(g); ui.setLobby(l); ui.show(0);

  // commanding armies and governing
  Realm realm; ui.show(COMMAND); save("20-no-answer"); realm.error = "you are not in a faction"; ui.setRealm(realm); save("21-no-nation");
  std::set<std::string> given; auto take = [&](Action a) { if (a == Action::Order) for (const std::string& o : ui.orders) given.insert(detail::str(J::parse(o), "type")); return a == Action::Order; };
  const std::string rt = argc > 7 ? [&] { std::ifstream f(argv[7], std::ios::binary); return std::string((std::istreambuf_iterator<char>(f)), {}); }() : "";
  if (!rt.empty()) {
    realm.error.clear(); realm.known = true; realm.data = J::parse(rt); ui.setRealm(realm); ui.setWorld(first); ui.key(Key::Fit); save("22-command"); ui.key(Key(int(Key::Digit))); save("23-army");
    if (!realm.data["armies"].empty()) { bool sent = false; for (int y = 120; y < H - 60 && !sent; y += 12) for (int x = 60; x < W / 2 && !sent; x += 12) { sent = take(ui.command(x, y)); if (ui.asking()) { save("24b-war"); sent = take(ui.first()); } } if (!sent || !given.count("march_army")) { std::printf("the right button gives no order\n"); return 1; } ui.draw(c); save("24-march"); }
    realm.reply = 1; realm.ok = false; realm.answer = "that costs 120 gold"; ui.setRealm(realm); save("25-refused");
    // every button of both tabs, pressed on every sub-page, and the first answer of every dialog
    ui.show(REALM); ui.draw(c); const char* page[] = {"30-court", "31-edicts", "32-treasury", "33-colonies", "34-abroad"}; for (int i = 0; i < 5; i++) { ui.page(i); save(page[i]); }
    int shots = 0; for (int i = 0; i < 10; i++) { // pages 0-4: an army, one unit, two units, all armies, nothing chosen; then the pages of the government, with and without a person
      auto page_ = [&] { ui.show(i < 5 ? COMMAND : REALM); if (i < 5) { ui.draw(c); if (i < 4) ui.key(Key(int(Key::Digit))); if (i == 1 || i == 2) ui.unit(i); if (i == 3) ui.all(); } else ui.page(i - 5); ui.draw(c); };
      for (int who = 0; who < (i == 5 ? std::min(16, int(realm.data["people"].size())) + 1 : 1); who++) { page_(); if (i == 5) ui.about(who ? detail::integer(realm.data["people"][size_t(who - 1)], "id") : -1); ui.draw(c); if (i == 5 && who == 4) save("35-person"); if (i == 1) save("26-unit"); if (i == 3) save("27-all");
        const auto spots = ui.areas(); for (size_t k = who > 1 ? spots.size() - std::min<size_t>(spots.size(), 12) : 0; k < spots.size(); k++) {
          page_(); if (i == 5) { ui.about(who ? detail::integer(realm.data["people"][size_t(who - 1)], "id") : -1); ui.draw(c); } Action a = ui.press(spots[k].first, spots[k].second); ui.release();
          for (int n = 0; n < 5 && ui.asking(); n++) { if (shots < 8 && k % 3 == 0 && n == 0) { char q[24]; std::snprintf(q, sizeof q, "40-dialog-%d", shots++); save(q); } if (ui.typing()) { for (char q : {'4', '2'}) ui.type(uint32_t(q)); a = ui.key(Key::Enter); } else a = ui.first(); }
          take(a); } } }
    std::printf("orders that a button gives (%zu):", given.size()); for (const std::string& g_ : given) std::printf(" %s", g_.c_str()); std::printf("\n");
    for (const J& o : realm.data["you"]["may"]) if (o.is_string() && !given.count(o.get<std::string>())) std::printf("  no button reached for: %s\n", o.get<std::string>().c_str());
  }

  std::mt19937 r(7); int closed = 0; // a careless player
  for (int i = 0; i < 1500; i++) {
    const int x = int(r() % (W + 200)) - 100, y = int(r() % (H + 200)) - 100;
    switch (r() % 6) { case 5: ui.command(x, y); break; case 0: closed += ui.press(x, y, r() % 2) == Action::Close; break; case 1: ui.release(); break; case 2: ui.move(x, y); break; case 3: ui.wheel(x, y, int(r() % 9) - 4); break; default: if (r() % 3) ui.key(Key(r() % 24)); else ui.type(uint32_t(r() % 3000)); }
    if (i % 50 == 0) { Lobby q = l; if (i % 100) q.characters.resize(r() % 4); q.online = r() % 4; ui.setLobby(q); Game p = g; p.menu = r() % 4; p.editing = r() % 2; p.entering = r() % 9 == 0; ui.setGame(p); ui.draw(c); }
    if (i % 12 == 0) ui.draw(c);
    if (i % 300 == 0) { World v = first; if (i % 600) { v.factions.clear(); v.index.clear(); v.events.clear(); } ui.setWorld(v); }
  }
  int refused = 0, taken = 0; // a broken or hostile server
  for (int i = 0; i < 300; i++) {
    std::string bad = text; if (i % 3 == 0) bad.resize(r() % bad.size()); for (int k = 0; k < 8 && i % 3 == 1; k++) bad[r() % bad.size()] = char(r());
    if (i % 3 == 2) { for (int k = 0; k < 40; k++) { size_t p = r() % bad.size(); while (p < bad.size() && !std::isdigit(static_cast<unsigned char>(bad[p]))) p++; if (p > 20 && p < bad.size()) bad[p] = char('1' + r() % 9); } if (i % 2) { size_t p = bad.find("\"tier\":"); if (p != std::string::npos) bad.insert(p + 7, "99999999"); } }
    try { World v = parseWorld(bad); ui.setWorld(std::move(v)); taken++; if (taken % 6 == 0) ui.draw(c); } catch (const std::exception&) { refused++; }
  }
  for (int i = 0; i < 400 && !rt.empty(); i++) { // the same for the government: wrong types and missing parts anywhere
    Realm q; q.known = true; std::string bad = rt; for (int k = 0; k < 6; k++) { size_t p = bad.find(i % 2 ? ':' : ',', r() % bad.size()); if (p == std::string::npos) continue; const size_t e = bad.find_first_of(",}]", p + 1); if (e == std::string::npos || bad.find_first_of("{[\"", p + 1) < e) continue; static const char* odd[] = {"null", "-1", "1e18", "\"x\"", "[]", "{}", "true", "99999999"}; bad.replace(p + 1, e - p - 1, i % 2 ? odd[r() % 8] : "7"); }
    q.data = J::parse(bad, nullptr, false); if (q.data.is_discarded()) { refused++; continue; } ui.setRealm(q); ui.setWorld(first); ui.show(i % 3 ? REALM : COMMAND); ui.page(int(r() % 5)); ui.draw(c); ui.key(Key(int(Key::Digit))); for (int k = 0; k < 6; k++) { ui.press(int(r() % unsigned(W)), int(r() % unsigned(H))); ui.release(); ui.draw(c); } ui.key(Key::Enter); if (ui.asking()) ui.key(Key::Escape); taken++;
  }
  for (const char* t : {"", "[]", "{}", "null", "{\"v\":1,\"sites\":[]}", "{\"v\":1,\"sites\":[1,null,{}],\"factions\":[{\"id\":1}],\"events\":[{}],\"assets\":[{\"kind\":\"army\",\"faction\":1}]}"}) try { ui.setWorld(parseWorld(t)); for (int k = 0; k < 2; k++) { ui.draw(c); ui.key(Key::Tab); ui.key(Key::Next); } taken++; } catch (const std::exception&) { refused++; }
  ui.resize(400, 260); ui.draw(c); ui.resize(1, 1); ui.draw(c);
  std::printf("survived: 1500 random inputs (%d on the close button), %d damaged documents refused, %d drawn\n", closed, refused, taken);
}
