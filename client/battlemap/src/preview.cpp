// Draw the Battle Map to PNG files without the game, and check that clicks, odd input and bad data are survived.
// Usage: preview map.json outdir [es|en] [player name] [width height] [realm.json] [trade.json]     (answers of /v1/realm and /v1/trade for the same world)
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <random>
#define STB_TRUETYPE_IMPLEMENTATION
#define STB_IMAGE_WRITE_IMPLEMENTATION
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#include "stb_image_write.h"
#include "fonts.hpp"
#include "trade.hpp"

using namespace aow;

int main(int argc, char** argv) {
  if (argc < 3) { std::fprintf(stderr, "usage: preview map.json outdir [es|en] [player] [w h]\n"); return 2; }
  std::ifstream in(argv[1], std::ios::binary); const std::string text((std::istreambuf_iterator<char>(in)), {}), out = argv[2];
  Font regular, bold; if (!regular.load(font_regular) || !bold.load(font_bold)) { std::fprintf(stderr, "bad font\n"); return 1; }
  const int W = argc > 6 ? std::atoi(argv[5]) : 1800, H = argc > 6 ? std::atoi(argv[6]) : 1000;
  Canvas c; c.regular = &regular; c.bold = &bold; Ui ui; ui.clockAt = 1.3; ui.t.es = argc > 3 && std::string(argv[3]) == "es"; ui.player = argc > 4 ? argv[4] : ""; ui.resize(W, H);
  auto save = [&](const char* name) {
    const auto t0 = std::chrono::steady_clock::now(); ui.draw(c); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    const std::string p = out + "/" + name + ".png"; if (!stbi_write_png(p.c_str(), W, H, 4, c.px.data(), W * 4)) std::exit(1);
    std::printf("%s  %.0f ms\n", p.c_str(), ms);
  };
  Net n; n.server = "100.64.0.1:4043"; n.error = "connection refused"; ui.setNet(n); save("0-waiting");
  if (const char* bg = std::getenv("AOW_BACKGROUND")) { int w = 0, h = 0, k = 0; if (unsigned char* d = stbi_load(bg, &w, &h, &k, 4)) { auto p = std::make_shared<Picture>(); p->w = w; p->h = h; p->px.assign(d, d + size_t(w) * h * 4); stbi_image_free(d); ui.backdropPicture = p; save("0b-background"); } else { std::printf("cannot read %s\n", bg); return 1; } }
  World w = parseWorld(text); const World first = w; ui.setWorld(w); n = {true, 200, 23, text.size(), 1, n.server, ""}; ui.setNet(n);
  save("1-map"); ui.move(W / 3, H / 2); save("1b-hover"); ui.key(Key::Next); save("2-event"); ui.key(Key::Fit); ui.wheel(W / 3, H / 2, 5); save("3-zoom"); ui.press(W / 3, H / 2); ui.move(W / 3 + 60, H / 2 + 30); save("4-drag"); ui.release();
  ui.key(Key::Fit); ui.key(Key::Tab); save("5-factions"); if (first.factions.size() > 2) ui.pick(first.factions[2].id); save("6-faction"); ui.key(Key::Tab); save("7-selected");

  // the player's own card, and what Discord is told
  const std::string meText = R"({"season":{"n":1,"secondsLeft":5400000},"player":{"name":"Cao","online":true},"character":2,"characters":[],"discord":{"app":"123456789012345678","map":"https://example.org/map","image":"banner"},"you":{"name":"Cao Cao","faction":{"id":4,"name":"The Wei"},"role":"Counsellor-in-chief","noble":"Duke of Goldmere","house":null,"jailed":false,
    "post":{"as":"soldier","army":3,"unit":2,"name":"3","type":"squad","troops":9},"place":{"x":430,"y":520,"site":7,"name":"Goldmere","region":"Heartland","owner":{"id":4,"name":"The Wei"},"relation":"own"},"friends":[{"name":"Xiahou Dun","role":"marshal","x":500,"y":610},{"name":"Dian Wei","role":"member","x":300,"y":300}]}})";
  { Lobby q = parseLobby(meText); auto need = [](bool ok, const char* what) { if (!ok) { std::printf("discord: %s\n", what); std::exit(1); } }; Words es, en; es.es = true; ui.show(0); ui.key(Key::Fit); ui.pick(-1); ui.setLobby(q); ui.setShare(Share::All, Link::Open); save("7b-you");
    auto a = activity(es, q, true, Share::All, 1000); need(a["details"] == "Consejero jefe · Duque de Goldmere · The Wei", "details"); need(a["state"] == "Cerca de Goldmere · Escuadra 3", "state"); need(a["timestamps"]["start"] == 1000 && a["buttons"][0]["url"] == "https://example.org/map" && a["assets"]["large_image"] == "banner", "parts");
    a = activity(en, q, true, Share::NoPlace, 1000); need(a["state"] == "Squad 3" && dump(a).find("Near") == std::string::npos && dump(a).find("Heartland") == std::string::npos, "the position is kept back"); need(activity(es, q, true, Share::Off, 1).is_null(), "off"); need(activity(es, q, false, Share::All, 0)["details"] == "Eligiendo personaje", "menu");
    Lobby z = q; z.app.clear(); need(activity(es, z, true, Share::All, 1).is_null(), "no application"); z = q; z.you.role = z.you.noble = "Emperor"; z.you.house = "Cao"; z.you.post = "general"; z.you.unit.clear(); z.you.unitType = "brigade"; a = activity(es, z, true, Share::All, 1); need(a["details"] == "Emperador · Casa de Cao · The Wei" && a["state"] == "Cerca de Goldmere · Al mando de Brigada", "emperor");
    ui.setLobby(z); ui.setShare(Share::NoPlace, Link::None); save("7c-emperor"); z = q; z.you.nation = std::string(300, 'x') + "ñ"; need(dump(activity(es, z, true, Share::All, 1)["details"]).size() < 140, "too long"); z = {}; z.online = true; z.app = q.app; need(!activity(es, z, true, Share::All, 1).is_null(), "no character");
    std::string bad = meText; bad.replace(bad.find("https://"), 8, "file:///"); need(parseLobby(bad).map.empty(), "an odd address was accepted"); bad = meText; bad.replace(bad.find("1234567890"), 4, "../x"); need(parseLobby(bad).app.empty(), "an odd application was accepted");
    std::string in = hello("1") + setActivity(a, 7, 1).substr(0, 20), body; uint32_t op; need(takeFrame(in, op, body) && op == HELLO && !takeFrame(in, op, body), "frames"); bool threw = false; in = "HTTP/1.1 400 Bad"; try { takeFrame(in, op, body); } catch (const std::exception&) { threw = true; } need(threw, "something that is not Discord"); ui.setLobby({}); std::printf("discord texts are right\n"); }

  // joining the server
  ui.show(2); Game g; g.can = true; ui.setGame(g); save("8-offline"); Lobby l = parseLobby(R"({"season":{"n":1,"secondsLeft":5400000},"player":{"name":"Cao Cao","online":true},"character":2,"most":8,"characters":[
    {"id":2,"name":"Cao Cao","save":"AoW-3fa2bc-2-Cao-Cao","faction":{"id":4,"name":"The Wei"},"rank":"ruler","title":"King","played":1},{"id":3,"name":"José Ñandú","save":"AoW-3fa2bc-3","faction":null,"founding":{"ok":true,"buildings":4,"people":11,"players":2,"need":{"buildings":3,"people":10}}},{"id":4,"name":"Bad","save":"..\\..\\x"},{"id":5,"name":"A very long name to see how it fits in the card, really long","save":"AoW-3fa2bc-5-A","faction":{"id":1,"name":"The Extraordinarily Long Confederation of the Southern Wastes"},"rank":"member"}]})");
  if (l.characters.size() != 3) { std::printf("a hostile save name was accepted\n"); return 1; }
  l.characters[0].saved = true; ui.setLobby(l); save("9-characters"); if (!ui.canGoOn()) { std::printf("cannot go on with the last character\n"); return 1; } ui.seconds = 5; save("9b-going-on"); ui.seconds = 0; ui.draw(c);
  auto find = [&](int x0, int x1, int y0, int y1, auto want) { for (int y = y0; y < y1; y += 6) for (int x = x0; x < x1; x += 10) { const Action a = ui.press(x, y); if (want(a)) return true; } return false; };
  if (!find(W * 7 / 10, W, 150, 300, [&](Action) { return ui.typing(); })) { std::printf("no name field\n"); return 1; }
  for (uint32_t ch : std::initializer_list<uint32_t>{'Z', 'h', 'a', 'o', ' ', 'Y', 'u', 0xF1, 'n', 'x', 0x1F600, '<'}) ui.type(ch);
  ui.key(Key::Back); ui.key(Key::Fit); save("10-name"); if (ui.key(Key::Enter) != Action::None) return 1; save("11-nations"); ui.setWorld(first);
  if (!find(W * 7 / 10, W, 180, H - 100, [&](Action a) { return ui.typing() || a == Action::Play; }) || ui.order.find("\"none\"") == std::string::npos) { std::printf("no way to start alone: %s\n", ui.order.c_str()); return 1; }
  std::printf("order: %s\n", ui.order.c_str()); l.code = "name_taken"; l.error = "taken"; ui.setLobby(l); save("12-refused"); l.error.clear(); l.code.clear(); ui.setLobby(l); ui.pickCharacter(3); save("15-founding");
  if (!find(W * 7 / 10, W, H / 2, H - 40, [&](Action a) { return a == Action::Play; }) || ui.order.find("\"banner\"") == std::string::npos || ui.order.find("\"found\"") == std::string::npos) { std::printf("no way to found a nation under a banner: %s\n", ui.order.c_str()); return 1; }
  std::printf("found: %s\n", ui.order.c_str()); l.characters[1].founding.ok = false; l.characters[1].founding.people = 6; l.characters[1].founding.players = 0; ui.setLobby(l); save("16-founding-not-yet"); ui.setLobby(l);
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
      auto page_ = [&] { ui.unfocus(); ui.show(i < 5 ? COMMAND : REALM); if (i < 5) { ui.draw(c); if (i < 4) ui.key(Key(int(Key::Digit))); if (i == 1 || i == 2) ui.unit(i); if (i == 3) ui.all(); } else ui.page(i - 5); ui.draw(c); };
      for (int who = 0; who < (i == 5 ? std::min(16, int(realm.data["people"].size())) + 1 : 1); who++) { page_(); if (i == 5) ui.about(who ? detail::integer(realm.data["people"][size_t(who - 1)], "id") : -1); ui.draw(c); if (i == 5 && who == 4) save("35-person"); if (i == 1) save("26-unit"); if (i == 3) save("27-all");
        const auto spots = ui.areas(); for (size_t k = who > 1 ? spots.size() - std::min<size_t>(spots.size(), 12) : 0; k < spots.size(); k++) {
          page_(); if (i == 5) { ui.about(who ? detail::integer(realm.data["people"][size_t(who - 1)], "id") : -1); ui.draw(c); } Action a = ui.press(spots[k].first, spots[k].second); ui.release();
          for (int n = 0; n < 5 && ui.asking(); n++) { if (shots < 8 && k % 3 == 0 && n == 0) { char q[24]; std::snprintf(q, sizeof q, "40-dialog-%d", shots++); save(q); } if (ui.typing()) { for (char q : {'4', '2'}) ui.type(uint32_t(q)); a = ui.key(Key::Enter); } else a = ui.first(); }
          take(a); } } }
    std::printf("orders that a button gives (%zu):", given.size()); for (const std::string& g_ : given) std::printf(" %s", g_.c_str()); std::printf("\n");
    for (const J& o : realm.data["you"]["may"]) if (o.is_string() && !given.count(o.get<std::string>())) std::printf("  no button reached for: %s\n", o.get<std::string>().c_str());
    if (!realm.data["armies"].empty()) { // somebody without a command, who may only join a unit or leave it
      Realm q = realm; q.reply = 0; q.data["you"]["may"] = J::array({"serve_unit"}); for (J& a : q.data["armies"]) a["yours"] = false;
      J& a = q.data["armies"][0]; if (!a["units"].empty()) { a["units"][0]["men"] = J::array(); a["units"][0]["men"].push_back({{"id", 1}, {"name", "Dian Wei"}}); } q.data["you"]["post"] = {{"as", "soldier"}, {"army", a["id"]}}; std::set<std::string> can;
      for (int pass = 0; pass < 2; pass++) {
        auto page_ = [&] { ui.unfocus(); ui.setRealm(q); ui.show(COMMAND); ui.draw(c); ui.key(Key(int(Key::Digit))); if (pass) ui.unit(1); ui.draw(c); }; page_(); if (pass) save("28-soldier"); const auto spots = ui.areas();
        for (const auto& s : spots) { page_(); if (ui.press(s.first, s.second) == Action::Order) for (const std::string& o : ui.orders) { const J j = J::parse(o); can.insert(detail::str(j, "type") + (j.contains("on") ? " off" : j.contains("unit") ? " unit" : " army")); } ui.release(); }
      }
      if (can != std::set<std::string>{"serve_unit off", "serve_unit unit", "serve_unit army"}) { std::printf("a soldier's buttons are wrong:"); for (const std::string& s : can) std::printf(" [%s]", s.c_str()); std::printf("\n"); return 1; }
      ui.setRealm(realm);
    }
  }

  // Crimson Caravan
  Trade trade; ui.show(TRADE); save("50-no-answer"); trade.error = "choose a character first"; trade.code = "no_character"; ui.setTrade(trade); save("51-no-character"); trade = {};
  const std::string tt = argc > 8 ? [&] { std::ifstream f(argv[8], std::ios::binary); return std::string((std::istreambuf_iterator<char>(f)), {}); }() : "";
  if (!tt.empty()) {
    trade.known = true; trade.data = J::parse(tt); trade.goods = std::make_shared<const J>(trade.data["allGoods"]); if (trade.data["icons"].is_object()) { auto m = std::make_shared<std::map<std::string, std::string>>(); for (const auto& [k, v] : trade.data["icons"].items()) if (v.is_string()) (*m)[k] = v.get<std::string>(); trade.icons = m; } ui.setWorld(first); ui.setTrade(trade); Game p = g; p.can = true; p.menu = false; p.character = "Cao Cao"; ui.setGame(p); const char* page[] = {"52-goods", "53-offers", "54-road", "55-routes", "60-keeper"}; for (int i = 0; i < 5; i++) { ui.tradePage(i); save(page[i]); }
    { ui.unfocus(); ui.tradePage(4); ui.draw(c); for (char q : std::string("donde esta mi hiver?")) ui.type(uint32_t(q)); const Action a = ui.key(Key::Enter); if (a != Action::Trade || ui.orders.size() != 1 || detail::str(J::parse(ui.orders[0]), "type") != "talk" || detail::str(J::parse(ui.orders[0]), "text") != "donde esta mi hiver?") { std::printf("talking does not send\n"); return 1; }
      Trade said = trade; said.reply = trade.reply + 1; said.ok = true; said.code = "talk"; said.answer = ui.t.es ? "Ember 42 va hacia Rookdown, cerca de Stack: llega en 1 h 20 min y vuelve en 2 h 50 min." : "Ember 42 is on the way to Rookdown, near Stack: there in 1 h 20 min, back in 2 h 50 min."; ui.setTrade(said); ui.clockAt = 1.45; save("61-keeper-talks"); ui.clockAt = 1.3; trade.reply = said.reply; ui.setTrade(trade); }
    { // the chat: new lines in the footer, Enter to talk, Esc to leave it without closing the map
      ui.unfocus(); ui.show(MAP); auto line = [](int n, const char* who, const char* nation, const char* text, bool near, bool mine) { ChatLine l; l.seq = n; l.name = who; l.nation = nation; l.text = text; l.nearby = near; l.mine = mine; return l; };
      Chat ch; ch.known = true; ch.lines = {line(1, "Liu Bei", "Pale Vanguard", "¿Alguien vende hierro en Stack?", false, false), line(2, "Cao Cao", "Iron Marauders", "Paz con los Hounds hasta el día 940.", false, true)}; ui.setChat(ch);
      ch.lines.push_back(line(3, "Sun Ce", "", "Voy hacia allí con tres hivers y un toro de carga, esperadme en la puerta del norte antes de que caiga la noche", true, false)); ch.lines.push_back(line(4, "Zhou Yu", "Hungry Talons of Longfield", "Te veo en la colina: no dispares", true, false)); ui.setChat(ch); save("70-chat-new");
      if (ui.key(Key::Enter) != Action::None || !ui.typing()) { std::printf("Enter does not open the chat\n"); return 1; } for (char q : std::string("hola a todos")) ui.type(uint32_t(q)); save("71-chat-open");
      if (ui.key(Key::Enter) != Action::Chat || ui.sayings.size() != 1 || ui.sayings[0] != "hola a todos") { std::printf("the chat does not send\n"); return 1; } ui.sayings.clear();
      ui.key(Key::Enter); if (ui.key(Key::Escape) != Action::None || ui.typing()) { std::printf("Esc closes the map instead of leaving the chat\n"); return 1; }
      ch.error = "connect to the game server first"; ch.code = "offline"; ui.setChat(ch); ui.key(Key::Enter); save("72-chat-offline"); ui.key(Key::Escape); ui.setChat(Chat()); std::printf("chat: Enter opens, Enter says, Esc leaves\n");
      Servers sv; sv.rows = {"100.96.56.109:27800", "127.0.0.1:27800", "aow.example.net:27800"}; sv.now = "100.96.56.109:27800"; sv.name = "Cao"; ui.setServers(sv); ui.show(PLAY); save("73-server-strip");
      ui.changeServer(true); save("74-servers"); int joined = -1; for (const auto& p : ui.areas()) { ui.show(PLAY); ui.changeServer(true); ui.draw(c); if (ui.press(p.first, p.second) == Action::Join) { joined = ui.joinRow; break; } ui.release(); } ui.release();
      if (joined != 0) { std::printf("joining a server does not work (%d)\n", joined); return 1; } ui.changeServer(false); std::printf("servers: the first Join gives row 1\n");
      ui.unfocus(); ui.show(REPUTE); save("75-reputation"); ui.show(FACTIONS); save("76-nation-factions");
      { const bool a = ui.functionKey(4, false), b = ui.functionKey(3, true), b2 = ui.functionKey(3, true); const bool onTrade = b2; const bool c3 = ui.functionKey(3, true), d = ui.functionKey(2, true), e = ui.functionKey(2, true);
        if (!a || !b || !onTrade || c3 || !d || e) { std::printf("F2-F4 are wrong: %d %d %d %d %d %d\n", a, b, onTrade, c3, d, e); return 1; } std::printf("F2-F4: F4 opens, F3 government then trade then closes, F2 twice closes\n"); }
    }
    ui.show(MAP); ui.key(Key::Fit); save("56-couriers"); std::set<std::string> did; int shots = 0; auto take_ = [&](Action a) { if (a == Action::Trade) for (const std::string& o : ui.orders) did.insert(detail::str(J::parse(o), "type")); if (a == Action::Handover) did.insert("(now)"); };
    for (int round = 0; round < 3; round++) for (int i = 0; i < 5; i++) { ui.show(TRADE); ui.tradePage(i); ui.draw(c); const size_t n = ui.areas().size(); for (size_t k = 0; k < n + 8; k++) { // what one press builds up the next one finds
      ui.show(TRADE); ui.tradePage(i); ui.draw(c); const auto spots = ui.areas(); if (k >= spots.size()) break; Action a = ui.press(spots[k].first, spots[k].second); ui.release();
      for (int z = 0; z < 8 && ui.asking(); z++) { if (shots < 6 && z == 0 && k % 5 == 0) { char q[24]; std::snprintf(q, sizeof q, "57-dialog-%d", shots++); save(q); } if (ui.typing()) { for (char q : {'1'}) ui.type(uint32_t(q)); ui.draw(c); a = ui.key(Key::Enter); if (ui.typing() && ui.asking()) { ui.key(Key::Back); } } else a = ui.second(); } take_(a); } if (i == 1 && round == 1) { ui.compose(3, 900, {{"48737-Newwworld.mod|||||0|0|1|1", "RoboPiece14", 5, 40}}, {{"476-gamedata.base", "Katana", 2, 500}}); save("58-composed"); } }
    std::printf("trade orders that a button gives (%zu):", did.size()); for (const std::string& q : did) std::printf(" %s", q.c_str()); std::printf("\n"); for (const char* q : {"offer", "accept", "decline", "cancel", "hire", "insure", "route", "accept_route", "end_route", "plan", "link", "(now)", "npc_buy", "npc_sell"}) if (!did.count(q)) { std::printf("no button gives: %s\n", q); return 1; }
    trade.reply = 1; trade.ok = true; trade.code = "link"; trade.answer = "ABCD2345"; ui.setTrade(trade); ui.show(TRADE); ui.tradePage(0); save("59-link"); std::mt19937 z(3); for (int i = 0; i < 400; i++) { // wrong types and missing parts anywhere
      std::string bad = tt; for (int k = 0; k < 8; k++) { size_t at = bad.find(i % 2 ? ':' : ',', z() % bad.size()); if (at == std::string::npos) continue; const size_t e = bad.find_first_of(",}]", at + 1); if (e == std::string::npos || bad.find_first_of("{[\"", at + 1) < e) continue; static const char* odd[] = {"null", "-7", "1e300", "\"x\"", "[]", "{}", "true", "99999999"}; if (i % 2) bad.replace(at + 1, e - at - 1, odd[z() % 8]); }
      Trade q = trade; q.data = J::parse(bad, nullptr, false); if (q.data.is_discarded()) continue; if (i % 7 == 0 && q.data.is_object()) q.data.erase(q.data.begin()); ui.setTrade(q); ui.show(i % 9 ? int(TRADE) : int(MAP)); ui.tradePage(int(z() % 5)); ui.draw(c); for (int k = 0; k < 6; k++) { ui.press(int(z() % unsigned(W)), int(z() % unsigned(H))); ui.release(); if (ui.asking()) ui.second(); ui.draw(c); } while (ui.asking()) ui.key(Key::Escape); }
    trade.reply = 0; ui.setTrade(trade); Words es; es.es = true; Lobby q = parseLobby(meText); q.market = "https://discord.gg/x"; auto a = activity(es, q, true, Share::All, 1000, {"Ember 42", "Rookdown", false, 5000}); if (a["state"] != "Crimson Caravan · Ember 42 va a Rookdown" || a["timestamps"]["end"] != 5000 || a["buttons"].size() != 2) { std::printf("discord: %s\n", dump(a).c_str()); return 1; } a = activity(es, q, true, Share::NoPlace, 1000, {"Ember 42", "Rookdown", false, 5000}); if (dump(a).find("Rookdown") != std::string::npos) return 1;
    ui.setGame(g); ui.show(0);
  }

  std::mt19937 r(7); int closed = 0; // a careless player
  for (int i = 0; i < 1500; i++) {
    const int x = int(r() % (W + 200)) - 100, y = int(r() % (H + 200)) - 100;
    switch (r() % 6) { case 5: ui.command(x, y); break; case 0: closed += ui.press(x, y, r() % 2) == Action::Close; break; case 1: ui.release(); break; case 2: ui.move(x, y); break; case 3: ui.wheel(x, y, int(r() % 9) - 4); break; default: if (r() % 3) ui.key(Key(r() % 24)); else ui.type(uint32_t(r() % 3000)); }
    if (i % 50 == 0) { Lobby q = l; if (i % 150) q.you = parseLobby(meText).you; q.you.x = float(r() % 3000) - 1000; if (i % 100) q.characters.resize(r() % 4); q.online = r() % 4; ui.setLobby(q); Game p = g; p.menu = r() % 4; p.editing = r() % 2; p.entering = r() % 9 == 0; ui.setGame(p); ui.draw(c); }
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
