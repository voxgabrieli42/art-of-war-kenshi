// The Battle Map window: what it shows and how it answers the mouse and keyboard. Drawing only; no Windows code.
// MapUi is the map, the factions and joining. command.hpp adds the armies and the government on top of it.
#pragma once
#include <chrono>
#include <cstring>
#include <deque>
#include <tuple>
#include <functional>
#include <memory>
#include "canvas.hpp"
#include "model.hpp"
#include "banner.hpp"
#include "discord.hpp"

namespace aow {

struct Net { bool ok = false; int status = 0, ms = 0; size_t bytes = 0; int age = -1; std::string server, error; }; // the last answer of the map API
enum class Action { None, Close, Multiplayer, Play, Save, Order, Discord, Trade, Handover, Chat, Join }; // Join: the server of row joinRow in KenshiMP's browser // Chat: something to say, in sayings; the map stays open
struct ChatLine { int seq = 0; std::string name, nation, text, from; bool nearby = false, mine = false; }; // nearby: said within sight of the reader
struct Chat { bool known = false; std::vector<ChatLine> lines; std::string error, code; };
struct Servers { std::vector<std::string> rows; std::string now, name; }; // KenshiMP's browser, row by row as it read them; the server and name of the last connection
enum class Link : int { None, Looking, Open, File }; // Discord: the server has no application, not found, connected, through the Linux helper
enum class Key : int { Up, Down, Left, Right, In, Out, Fit, Territory, Next, Prev, Tab, Escape, Back, Enter, Digit }; // Digit + n: the keys 1 to 9
enum Tab : int { MAP, FACTIONS, PLAY, COMMAND, REALM, TRADE, REPUTE, TABS }; // FACTIONS, REALM, TRADE and REPUTE are the pages of one section, Nation

class MapUi {
 public:
  virtual ~MapUi() = default;
  Words t; std::string player; // the character's name, to point out the player's own nation

  void resize(int w, int h) { if (w == W && h == H) return; W = w; H = h; s = std::clamp(h / 1000.f, 0.7f, 2.2f); stale = true; }
  void setWorld(World w) { // keep what the player was looking at
    const int64_t ev = selEvent; world = std::make_shared<World>(std::move(w)); stale = true; selEvent = -1;
    for (const Event& e : world->events) if (e.id == ev) selEvent = ev;
    if (!world->faction(selFaction)) selFaction = -1;
    if (region >= int(world->regions.size())) region = -1;
  }
  void setNet(const Net& n) { net = n; }
  bool hasWorld() const { return world != nullptr; }
  void show(int which) { tab = which; }
  bool setShare(Share s_, Link l) { const bool news = s_ != share || l != link; share = s_; link = l; return news; }
  Share share = Share::All; // how much the player lets Discord say
  void setLobby(const Lobby& l) { lobby = l; if (chosen >= 0 && !who()) { chosen = -1; step = 0; } }
  void setGame(const Game& g) { if (game.menu && !g.menu) { step = 0; chosen = -1; heroName.clear(); nationName.clear(); } game = g; }
  bool typing() const { return field == 3 || field == 4 || field == 5 || (tab == PLAY && field != 0); } // 4: talking to the caravaneer, 5: the chat
  void setChat(const Chat& c) { if (!chat_.known && c.known && !c.lines.empty()) chatSeen = c.lines.back().seq; chat_ = c; } // what was said before the first look is not new
  std::deque<std::string> sayings; // for the plugin, after Action::Chat
  void unfocus() { field = 0; }
  // F2 factions, F3 government and then trade, F4 reputation; the key of the page on screen closes the menu. Returns whether it is open after.
  bool functionKey(int f, bool open) {
    if (f == 3 && open && tab == REALM) { tab = TRADE; field = 0; return true; }
    const int want = f == 2 ? FACTIONS : f == 3 ? REALM : REPUTE;
    if (open && (tab == want || (f == 3 && tab == TRADE))) return false;
    tab = want; field = 0; return true;
  }
  std::shared_ptr<const Picture> backdropPicture; // KenshiAoW_background.jpg, when the player has one
  void setServers(Servers v) { servers_ = std::move(v); }
  int joinRow = -1; // after Action::Join
  void changeServer(bool on) { picking = on; } // for preview.cpp
  bool animating() const { return alive_; } // something on screen moves by itself: draw again soon
  double clockAt = -1; // for preview.cpp: a fixed moment of the animations
  void type(uint32_t cp) { // a letter for the active field, as UTF-8
    if (!typing() || cp < 32 || cp == 127 || (cp >= 128 && cp < 160) || cp > 0x7FF || cp == '<' || cp == '>') return;
    std::string& s = written(); size_t n = 0; for (char c : s) n += (c & 0xC0) != 0x80; if (n >= (field == 1 ? 24u : field == 2 ? 40u : field == 4 ? 160u : field == 5 ? 200u : most)) return;
    if (cp < 128) s += char(cp); else { s += char(0xC0 | cp >> 6); s += char(0x80 | (cp & 63)); }
  }
  std::string order; // what Action::Play asks the server for, as JSON
  int seconds = 0; // until the game goes on with the last character by itself; 0: the player chooses
  const Character* last() const { for (const Character& c : lobby.characters) if (c.id == lobby.character) return &c; return nullptr; }
  bool canGoOn() const { const Character* c = last(); return c && c->saved && lobby.known && lobby.online && !lobby.busy && lobby.error.empty() && game.can && game.menu && !game.entering && !game.stuck && tab == 2; }
  Action goOn() { if (!canGoOn()) return Action::None; const Character* c = last(); chosen = c->id; return play(c->faction.empty() ? "none" : "keep", -1); }
  void pick(int faction) { selFaction = faction; stale = true; }
  bool dragging() const { return drag; }

  void move(int x, int y) {
    if (drag && (x != mx || y != my)) { const float k = scale(); cx -= (x - mx) / k; cy -= (y - my) / k; clampView(); stale = true; moved += std::abs(x - mx) + std::abs(y - my); }
    mx = x; my = y;
  }
  Action press(int x, int y, bool add = false) { // add: with Shift held
    move(x, y); adding = add;
    for (size_t i = hits.size(); i-- > 0;) if (hits[i].r.has(x, y)) { const auto f = hits[i].f; return f ? f() : Action::None; }
    if (onMap() && mapR.has(x, y)) { drag = true; moved = 0; }
    return Action::None;
  }
  void release() {
    if (drag && moved < 5) clicked();
    if (drag) stale = true;
    drag = false;
  }
  virtual Action command(int, int) { return Action::None; } // the right button
  virtual void wheel(int x, int y, int steps) {
    if (onMap() && mapR.has(x, y)) return zoomAt(x, y, std::pow(1.25f, float(steps)));
    if (tab == 0 && feedR.has(x, y)) feedScroll = std::clamp(feedScroll - steps * int(90 * s), 0, feedMax);
    if (tab == 2 && listR.has(x, y)) listScroll = std::clamp(listScroll - steps * int(88 * s), 0, listMax);
    if (tab == 1 && tableR.has(x, y)) tableScroll = std::clamp(tableScroll - steps * int(108 * s), 0, tableMax);
  }
  virtual Action key(Key k) {
    if (field == 5) { // the chat: Enter says it, Escape leaves it
      if (k == Key::Escape) { field = 0; return Action::None; }
      if (k == Key::Back) { while (!chatting.empty() && (chatting.back() & 0xC0) == 0x80) chatting.pop_back(); if (!chatting.empty()) chatting.pop_back(); }
      if (k != Key::Enter) return Action::None;
      std::string w = chatting; chatting.clear(); field = 0; while (!w.empty() && w.back() == ' ') w.pop_back(); while (!w.empty() && w.front() == ' ') w.erase(0, 1);
      if (w.empty() || sayings.size() >= 8) return Action::None;
      sayings.push_back(w); return Action::Chat;
    }
    if (k == Key::Escape) return Action::Close;
    if (k == Key::Enter && !typing()) { field = 5; return Action::None; } // Enter: talk
    if (typing()) {
      std::string& s = written();
      if (k == Key::Back) { while (!s.empty() && (s.back() & 0xC0) == 0x80) s.pop_back(); if (!s.empty()) s.pop_back(); }
      if (k == Key::Enter) { if (field == 4) return spoke(); if (field == 1) return toFactions(-1); return play("found", -1); }
      return Action::None;
    }
    if (k == Key::Tab) { for (int i = 0; i < TABS; i++) if (SHOWN[i] == tab) { tab = SHOWN[(i + 1) % TABS]; break; } return Action::None; }
    if (tab == REALM || tab == TRADE || tab == REPUTE) return Action::None;
    if (tab == 2) { if (k == Key::Up) wheel(listR.x, listR.y, 1); if (k == Key::Down) wheel(listR.x, listR.y, -1); return Action::None; }
    if (tab == 1) { if (k == Key::Up) wheel(tableR.x, tableR.y, 1); if (k == Key::Down) wheel(tableR.x, tableR.y, -1); return Action::None; }
    const float step = 80 * s / scale(); const int mid[2] = {mapR.x + mapR.w / 2, mapR.y + mapR.h / 2};
    switch (k) {
      case Key::Up: cy -= step; break; case Key::Down: cy += step; break; case Key::Left: cx -= step; break; case Key::Right: cx += step; break;
      case Key::In: zoomAt(mid[0], mid[1], 1.25f); break; case Key::Out: zoomAt(mid[0], mid[1], 0.8f); break;
      case Key::Fit: fit(); break; case Key::Territory: layers[0] = !layers[0]; break;
      case Key::Next: stepEvent(1); break; case Key::Prev: stepEvent(-1); break; default: break;
    }
    clampView(); stale = true; return Action::None;
  }

  void draw(Canvas& c) {
    if (c.w != W || c.h != H) c.resize(W, H);
    c.clipAll(); hits.clear(); alive_ = false; c.fill({0, 0, W, H}, rgb(BG)); backdrop(c);
    header(c); footer(c); Rect body{0, u(52), W, H - u(52) - u(26)}; // the footer first: its pill is not among the last buttons of a page
    bounds = {0, 0, W, H}; covered = modal(); if (inNation(tab)) { lastNation = tab; pages(c, {0, body.y, W, u(42)}); body.y += u(42); body.h -= u(42); }
    if (tab == PLAY) join(c, body); else if (!world) waiting(c, body); else if (tab == FACTIONS) factions(c, body); else if (tab == REALM) government(c, body); else if (tab == TRADE) market(c, body); else if (tab == REPUTE) reputation(c, body); else battle(c, body);
    chatBox(c); over_(c); c.clipAll(); c.outline({0, 0, W, H}, 0, rgb(0x5A2A26), float(std::max(1, u(1))));
  }

 protected:
  static constexpr int SHOWN[TABS] = {PLAY, MAP, FACTIONS, REALM, TRADE, REPUTE, COMMAND}; // the order Tab goes through them: the way in first, the nation's pages together
  static bool inNation(int t) { return t == FACTIONS || t == REALM || t == TRADE || t == REPUTE; }
  int lastNation = FACTIONS; // the page of Nation a click on it goes back to
  static constexpr uint32_t BG = 0x120A09, PANEL = 0x1D0F0E, CARD = 0x2A1514, LINE = 0x4A231F, TEXT = 0xF2E6D8, DIM = 0xAD958A, RED = 0xE8412F, GOLD = 0xE2B34B, GREEN = 0x8CC062, BLUE = 0x6FA8DC; // war: blood, ash and old brass
  static constexpr uint32_t BLOOD = 0xA8201A, BLOOD_HI = 0xC92E22; // the main buttons
  struct Hit { Rect r; std::function<Action()> f; };
  struct Hover { int site = -1, army = -1, faction = -1; };

  Link link = Link::None; int W = 0, H = 0; float s = 1; int tab = 0, mx = -1, my = -1; std::shared_ptr<World> world; Net net; std::vector<Hit> hits;
  float cx = 500, cy = 500, zoom = 1; bool drag = false; int moved = 0; Rect mapR, feedR, tableR; Hover hover;
  bool layers[4] = {true, true, true, true}; // territory, armies, trade, events
  bool armed() const { return layers[1] || tab == COMMAND; } // whoever commands armies always sees them
  bool cats[5] = {true, true, true, true, true}; int region = -1, range = 1, feedScroll = 0, feedMax = 0, tableScroll = 0, tableMax = 0, selFaction = -1; int64_t selEvent = -1;
  Lobby lobby; Game game; int step = 0, chosen = -1, field = 0, listScroll = 0, listMax = 0; std::string heroName, nationName; Rect listR; // joining: 0 pick a character, 1 pick a nation
  bool stale = true; Canvas base; std::vector<int16_t> cell; int cellW = 0, cellH = 0, cellStep = 2; // the territory picture, redrawn only when it changes

  std::string entry; size_t most = 40; bool adding = false, covered = false; Rect bounds; // what is written in a dialog; covered: a dialog lies over this; bounds: the list being drawn

  // what command.hpp and trade.hpp fill in
  virtual void clicked() { const int f = hover.faction; selFaction = f == selFaction ? -1 : f; selEvent = -1; }
  virtual void government(Canvas&, Rect) {}
  virtual void market(Canvas&, Rect) {}
  virtual void couriers(Canvas&) {}
  virtual void panel(Canvas&, Rect) {}
  virtual void marks(Canvas&) {}
  virtual void over_(Canvas&) {}
  virtual std::string tip() const { return {}; }
  virtual bool modal() const { return false; }

  bool onMap() const { return (tab == MAP || tab == COMMAND) && world; }
  std::string& written() { return field == 1 ? heroName : field == 2 ? nationName : field == 4 ? said : field == 5 ? chatting : entry; }
  Banner flag_ = presets()[0]; // the banner of the nation the player would found
  std::string said; bool alive_ = false; // said: what the player is writing to the caravaneer
  virtual Action spoke() { return Action::None; }
  double clock() const { if (clockAt >= 0) return clockAt; static const auto t0 = std::chrono::steady_clock::now(); return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); }
  int u(float v) const { return int(std::lround(v * s)); }
  bool over(Rect r) const { return !covered && r.has(mx, my) && bounds.has(mx, my); }
  std::string places(int n) const { return t.number(n) + (n == 1 ? t(" place", " lugar") : t(" places", " lugares")); }
  void hit(Rect r, std::function<Action()> f) { // only where it can be seen
    const int x0 = std::max(r.x, bounds.x), y0 = std::max(r.y, bounds.y), x1 = std::min(r.x + r.w, bounds.x + bounds.w), y1 = std::min(r.y + r.h, bounds.y + bounds.h); if (x1 > x0 && y1 > y0) hits.push_back({{x0, y0, x1 - x0, y1 - y0}, std::move(f)});
  }
  void on(Rect r, std::function<void()> f) { hit(r, [f] { f(); return Action::None; }); }

  // ── the view ──
  float scale() const { return std::max(1, std::min(mapR.w, mapR.h)) / std::max(1.f, world ? world->size : 1000.f) * zoom; }
  float sx(float x) const { return mapR.x + mapR.w / 2.f + (x - cx) * scale(); }
  float sy(float y) const { return mapR.y + mapR.h / 2.f + (y - cy) * scale(); }
  void fit() { zoom = 1; cx = cy = (world ? world->size : 1000) / 2; }
  void clampView() { // never pan into the void: centre an axis that fits, stop at the edge of one that does not
    const float z = world ? world->size : 1000; zoom = std::clamp(zoom, 0.8f, 12.f);
    auto keep = [&](float& c, int px) { const float half = px / 2.f / scale(); c = half * 2 >= z ? z / 2 : std::clamp(c, half, z - half); };
    keep(cx, mapR.w); keep(cy, mapR.h);
  }
  void zoomAt(int x, int y, float k) {
    const float wx = cx + (x - mapR.x - mapR.w / 2.f) / scale(), wy = cy + (y - mapR.y - mapR.h / 2.f) / scale();
    zoom = std::clamp(zoom * k, 0.8f, 12.f); cx = wx - (x - mapR.x - mapR.w / 2.f) / scale(); cy = wy - (y - mapR.y - mapR.h / 2.f) / scale(); clampView(); stale = true;
  }
  void focus(float x, float y, float z) { cx = x; cy = y; zoom = std::max(zoom, z); clampView(); stale = true; }
  void openEvent(const Event& e) { selEvent = e.id; selFaction = -1; if (e.site >= 0) focus(e.x, e.y, 2.6f); }
  void stepEvent(int d) {
    if (!world) return;
    const auto list = feed(); if (list.empty()) return;
    int at = -1; for (size_t i = 0; i < list.size(); i++) if (list[i]->id == selEvent) at = int(i);
    at = at < 0 ? 0 : std::clamp(at + d, 0, int(list.size()) - 1); openEvent(*list[at]); feedScroll = std::clamp(at * cardH() - cardH(), 0, std::max(0, int(list.size()) * cardH() - feedR.h));
  }

  // ── events ──
  static int group(const std::string& c) { return c == "war" ? 0 : c == "conquest" ? 1 : c == "diplomacy" ? 2 : c == "trade" || c == "bounty" ? 3 : 4; }
  static Colour groupColour(int g) { static const uint32_t k[] = {RED, 0xFF9A3C, BLUE, GOLD, 0xA98BDB}; return rgb(k[g]); }
  const char* groupName(int g) const { static const char* en[] = {"Combat", "Conquest", "Diplomacy", "Trade", "Home"}; static const char* es[] = {"Combate", "Conquista", "Diplomacia", "Comercio", "Interior"}; return t.es ? es[g] : en[g]; }
  int rangeDays() const { static const int d[] = {7, 30, 90, 1 << 30}; return d[range]; }
  bool wanted(const Event& e) const { return cats[group(e.category)] && world->day - e.day <= rangeDays() && (region < 0 || e.region == region); }
  std::vector<const Event*> feed() const { std::vector<const Event*> v; for (const Event& e : world->events) if (wanted(e)) v.push_back(&e); return v; }
  int cardH() const { return u(84); }

  // ── frame ──
  void header(Canvas& c) {
    c.fill({0, 0, W, u(52)}, rgb(PANEL)); c.fill({0, u(52) - std::max(1, u(2)), W, std::max(1, u(2))}, rgb(BLOOD));
    c.circle(float(u(26)), float(u(26)), float(u(6)), rgb(RED)); c.ring(float(u(26)), float(u(26)), float(u(11)), std::max(1.f, s * 1.6f), rgb(RED, 0.5f));
    int x = c.text(u(46), u(14), "ART OF WAR", u(18), rgb(TEXT), true) + u(26);
    const std::pair<int, const char*> top[] = {{PLAY, t("Play", "Jugar")}, {MAP, t("Battle Map", "Mapa de batalla")}, {FACTIONS, t("Nation", "Nación")}, {COMMAND, t("Command", "Mando")}};
    for (const auto& [goes, name] : top) { // one menu for all: joining a server is on Play, factions, economy and reputation under Nation
      const int i = goes == FACTIONS ? lastNation : goes; const char* label = name; const int w = c.textWidth(label, u(14), true) + u(28); const Rect r{x, u(9), w, u(34)}; const bool sel = goes == FACTIONS ? inNation(tab) : i == tab;
      if (sel) { c.round(r, float(u(7)), rgb(0x4A1D19)); c.fill({r.x + u(10), r.y + r.h - u(3), r.w - u(20), u(2)}, rgb(RED)); } else if (over(r)) c.round(r, float(u(7)), rgb(0x2E1614));
      c.textMid(r, label, u(14), rgb(sel ? TEXT : DIM), true);
      hit(r, [this, i] { tab = i; field = 0; return Action::None; }); x += w + u(6);
    }
    const Rect close{W - u(44), u(11), u(30), u(30)}; if (over(close)) c.round(close, float(u(6)), rgb(0x3A2226));
    const float a = float(close.x + u(9)), b = float(close.y + u(9)), e = float(u(12)); c.line(a, b, a + e, b + e, 2 * s, rgb(TEXT)); c.line(a + e, b, a, b + e, 2 * s, rgb(TEXT)); hit(close, [] { return Action::Close; });
    int r = close.x - u(16); const bool live = net.ok && net.age >= 0 && net.age < 60; const std::string tag = live ? t("LIVE", "EN VIVO") : t("NO SIGNAL", "SIN SEÑAL"); const int tw = c.textWidth(tag, u(11), true) + u(28);
    const Rect badge{r - tw, u(15), tw, u(22)}; c.round(badge, float(u(11)), live ? rgb(GREEN, 0.16f) : rgb(RED, 0.16f)); c.circle(float(badge.x + u(12)), badge.y + badge.h / 2.f, 3.5f * s, rgb(live ? GREEN : RED)); c.text(badge.x + u(20), badge.y + u(4), tag, u(11), rgb(live ? GREEN : RED), true); r = badge.x - u(16);
    if (world) c.textRight(r, u(17), std::string(t("Day ", "Día ")) + t.number(world->day) + " · " + t.season(world->season), u(14), rgb(TEXT));
  }
  void footer(Canvas& c) {
    const int y = H - u(26); c.fill({0, y, W, u(26)}, rgb(PANEL)); c.fill({0, y, W, 1}, rgb(LINE));
    std::string a = "API  GET http://" + (net.server.empty() ? std::string("?") : net.server) + "/v1/map";
    if (net.ok) a += "   " + std::to_string(net.status) + "   " + std::to_string(net.ms) + " ms   " + t.number(double(net.bytes) / 1024) + " KB   " + (net.age < 2 ? t("updated now", "actualizado ahora") : std::string(t("updated ", "actualizado hace ")) + std::to_string(net.age) + t(" s ago", " s"));
    else a += "   " + net.error;
    const std::string keys = tab == COMMAND ? t("click select · Shift+click add · right click march or attack · 1-9 armies · wheel zoom · F1 close", "clic: elegir · Mayús+clic: añadir · clic derecho: marchar o atacar · 1-9: ejércitos · rueda: zoom · F1: cerrar") : tab == REALM ? t("Tab trade · F1 close", "Tab: comercio · F1: cerrar") : tab == TRADE ? t("click goods to hand them over · wheel scroll · Tab reputation · F1 close", "clic en la mercancía: entregarla · rueda: desplazar · Tab: reputación · F1: cerrar") : tab == PLAY ? t("F2 factions · F3 government · F4 reputation · F1 close", "F2: facciones · F3: gobierno · F4: reputación · F1: cerrar") : tab == MAP ? t("wheel zoom · drag move · J/K events · F fit · T territory · Tab factions · F1 close", "rueda: zoom · arrastrar: mover · J/K: eventos · F: ajustar · T: territorio · Tab: facciones · F1: cerrar") : tab == FACTIONS ? t("Tab government · F1 close", "Tab: gobierno · F1: cerrar") : t("Tab command · F1 close", "Tab: mando · F1: cerrar"); // Tab follows SHOWN
    const int kw = c.textWidth(keys, u(11)); const int px = chatPill(c, y); c.text(px, y + u(6), c.ellipsis(a, u(11), std::max(u(20), W - kw - u(48) - px)), u(11), rgb(net.ok ? DIM : RED)); c.textRight(W - u(14), y + u(6), keys, u(11), rgb(DIM));
  }
  // ── the chat: a pill in the footer, and above it what was said ──
  Chat chat_; std::string chatting; int chatSeen = 0;
  int unseen() const { int n = 0; for (const ChatLine& l : chat_.lines) n += l.seq > chatSeen && !l.mine; return n; }
  int chatPill(Canvas& c, int y) { // returns where the footer's own text may start
    const int n = field == 5 ? 0 : unseen(); const std::string label = n ? t("Chat · ", "Chat · ") + std::to_string(n) + t(" new · Enter", n == 1 ? " nuevo · Enter" : " nuevos · Enter") : t("Chat · Enter", "Chat · Enter");
    const Rect r{u(8), y + u(3), c.textWidth(label, u(11), true) + u(20), u(20)}; c.round(r, float(u(10)), rgb(field == 5 ? RED : n ? 0x5A2A26 : CARD)); c.textMid(r, label, u(11), rgb(field == 5 || n ? TEXT : DIM), true);
    on(r, [this] { field = field == 5 ? 0 : 5; }); return r.x + r.w + u(12);
  }
  void chatBox(Canvas& c) {
    const bool open = field == 5; const int fresh = unseen(); if (!open && !fresh) return;
    const int w = std::min(u(560), W - u(16)), size = u(13), lh = u(19), most = open ? 12 : std::min(3, fresh); const int textW = w - u(24);
    std::vector<std::pair<std::string, uint32_t>> rows; // from the newest up: each message wrapped, its first line with who said it
    for (auto it = chat_.lines.rbegin(); it != chat_.lines.rend() && int(rows.size()) < most * 3; ++it) {
      if (!open && (it->seq <= chatSeen || it->mine)) continue;
      const std::string who = it->name + (it->nation.empty() ? "" : " [" + it->nation + "]") + (it->nearby ? t(" (near)", " (cerca)") : "") + ": ";
      const auto parts = c.wrap(who + it->text, size, textW, 3); for (size_t i = parts.size(); i-- > 0;) rows.push_back({parts[i], i == 0 ? (it->mine ? GREEN : it->nearby ? GOLD : BLUE) : TEXT});
      if (int(rows.size()) >= most * 3) break;
    }
    const int shown = std::min<int>(int(rows.size()), open ? 12 : 6), field_h = open ? u(40) : 0, h = u(16) + shown * lh + field_h + (open && rows.empty() ? lh : 0) + (open && !chat_.error.empty() ? lh : 0);
    const Rect r{u(8), H - u(26) - h - u(6), w, h}; c.round(r, float(u(8)), rgb(0x120E0F)); c.outline(r, float(u(8)), rgb(open ? RED : 0x5A2A26), 1.f); hit(r, [] { return Action::None; });
    int y = r.y + u(8); if (open && rows.empty()) { c.text(r.x + u(12), y, chat_.known ? t("Nobody has said anything yet.", "Nadie ha dicho nada todavía.") : t("Connecting to the chat…", "Conectando con el chat…"), size, rgb(DIM)); y += lh; }
    for (int i = shown; i-- > 0;) { const auto& [line, col] = rows[size_t(i)]; const size_t colon = col == TEXT ? std::string::npos : line.find(": ");
      if (colon == std::string::npos) c.text(r.x + u(12), y, line, size, rgb(TEXT)); else { const int x = c.text(r.x + u(12), y, line.substr(0, colon + 1), size, rgb(col), true); c.text(x + u(4), y, line.substr(colon + 2), size, rgb(TEXT)); }
      y += lh; }
    if (open && !chat_.error.empty()) { const std::string& k = chat_.code; const std::string e = k == "offline" ? t("Join the game server to talk.", "Únete al servidor de juego para hablar.") : k == "no_character" ? t("Choose a character to talk.", "Elige un personaje para hablar.") : k == "rate_limited" ? t("Not so fast.", "Más despacio.") : k == "bad_text" ? t("One line, at most 200 letters.", "Una línea, de 200 letras como mucho.") : chat_.error;
      c.text(r.x + u(12), y, c.ellipsis(e, u(12), textW), u(12), rgb(RED)); y += lh; }
    if (open) { input(c, {r.x + u(8), r.y + r.h - u(40), w - u(16), u(32)}, 5, chatting, t("Say something to everyone · Enter sends · Esc leaves", "Di algo a todos · Enter envía · Esc sale")); if (!chat_.lines.empty()) chatSeen = std::max(chatSeen, chat_.lines.back().seq); }
  }
  // ── the background: dark blood above, ash below, two crossed swords behind everything ──
  // The player's picture (KenshiAoW_background.jpg next to the plugin) covers the screen; without it, red clouds in the Chinese manner.
  // Either is made once for each size of the screen and darkened, so that the text and the cards stay readable on it.
  Picture backdrop_; const Picture* backdropOf = nullptr; // backdrop_ is made from this picture (null: the clouds) at backdrop_.w x backdrop_.h
  void backdrop(Canvas& c) {
    if (!backdrop_.px.empty() && backdropOf == backdropPicture.get() && backdrop_.w == W && backdrop_.h == H) return c.whole(backdrop_);
    Canvas b; b.resize(W, H); const int band = std::max(2, u(6)); for (int y = 0; y < H; y += band) b.fill({0, y, W, band}, mix(rgb(0x2C0F0C), rgb(0x0B0606), float(y) / float(std::max(1, H))));
    if (const Picture* p = backdropPicture.get(); p && p->w > 0 && p->h > 0 && p->px.size() >= size_t(p->w) * p->h * 4) { // cover: as large as needed to fill it, cut in the middle
      const float k = std::max(float(W) / float(p->w), float(H) / float(p->h)); const float ox = (float(p->w) - float(W) / k) / 2, oy = (float(p->h) - float(H) / k) / 2;
      for (int y = 0; y < H; y++) { const int sy = std::clamp(int(oy + (float(y) + 0.5f) / k), 0, p->h - 1); for (int x = 0; x < W; x++) { const int sx = std::clamp(int(ox + (float(x) + 0.5f) / k), 0, p->w - 1);
        const uint8_t* s_ = &p->px[(size_t(sy) * p->w + sx) * 4]; uint8_t* d = &b.px[(size_t(y) * W + x) * 4]; for (int i = 0; i < 3; i++) d[i] = s_[i]; d[3] = 255; } }
    } else clouds(b);
    if (const Picture* p = backdropPicture.get(); p && !p->px.empty()) { // a wash, darker the brighter the picture is: cream letters stay readable on any of them
      double sum = 0; size_t n = 0; for (size_t i = 0; i + 3 < p->px.size(); i += 4 * 97) { sum += 0.2126 * p->px[i] + 0.7152 * p->px[i + 1] + 0.0722 * p->px[i + 2]; n++; }
      const float light = n ? float(sum / double(n) / 255.0) : 0.5f; b.fill({0, 0, W, H}, rgb(0x0B0606, std::clamp(1.f - 0.13f / std::max(0.05f, light), 0.45f, 0.88f)));
    }
    emblem(b, "swords", float(W) * 0.5f, float(H) * 0.56f, float(std::min(W, H)) * 0.34f, rgb(RED, 0.05f), rgb(BG));
    backdrop_.w = W; backdrop_.h = H; backdrop_.px = b.px; backdropOf = backdropPicture.get(); c.whole(backdrop_);
  }
  void clouds(Canvas& b) { // xiangyun: rows of curled clouds, each a few round puffs with a spiral at the end
    const float S = float(std::min(W, H)) / 9.f; unsigned seed = 7; auto rnd = [&seed] { seed = seed * 1103515245u + 12345u; return float((seed >> 8) & 0xFFFF) / 65535.f; };
    for (int row = 0; row < 7; row++) for (int k = 0; k < 6; k++) {
      const float cx = (float(k) + (row % 2 ? 0.5f : 0.f) + rnd() * 0.3f) * float(W) / 5.2f - S, cy = float(row) * float(H) / 5.6f + rnd() * S * 0.5f, r = S * (0.55f + rnd() * 0.35f);
      const Colour fillK = rgb(0x5A1712, 0.35f), lineK = rgb(0xC9962B, 0.16f);
      const float puffs[4][3] = {{-1.1f, 0.15f, 0.55f}, {-0.35f, -0.2f, 0.75f}, {0.45f, -0.05f, 0.65f}, {1.05f, 0.2f, 0.45f}};
      for (const auto& q : puffs) { b.circle(cx + q[0] * r, cy + q[1] * r, q[2] * r, fillK); b.ring(cx + q[0] * r, cy + q[1] * r, q[2] * r, std::max(1.f, r * 0.035f), lineK); }
      float px_ = cx + 1.05f * r, py = cy + 0.2f * r; for (int i = 1; i <= 40; i++) { const float t = float(i) / 40.f * 9.4f, rr = 0.45f * r * (1 - float(i) / 46.f); const float nx = cx + 1.05f * r + std::cos(t) * rr, ny = cy + 0.2f * r + std::sin(t) * rr; b.line(px_, py, nx, ny, std::max(1.f, r * 0.03f), lineK); px_ = nx; py = ny; }
    }
  }
  // ── joining a server: KenshiMP's own browser, worked from here ──
  Servers servers_; bool picking = false;
  void serverStrip(Canvas& c, Rect r) {
    if (servers_.now.empty()) return;
    const std::string s = t("Server ", "Servidor ") + servers_.now + (servers_.name.empty() ? "" : " · " + servers_.name);
    const int x = c.text(r.x, r.y, s, u(11), rgb(DIM)) + u(12); const std::string ch = t("Change server", "Cambiar de servidor"); const Rect q{x - u(4), r.y - u(2), c.textWidth(ch, u(11), true) + u(8), u(17)};
    c.text(x, r.y, ch, u(11), rgb(over(q) ? TEXT : GOLD), true); on(q, [this] { picking = true; field = 0; });
  }
  void serverList(Canvas& c, Rect in, const std::string& note) {
    const int w = std::min(in.w, u(640)); int y = in.y + u(30);
    c.textMid({in.x, y, in.w, u(34)}, picking ? t("Change server", "Cambiar de servidor") : t("Join a server", "Unirse a un servidor"), u(26), rgb(TEXT), true); y += u(42);
    for (const std::string& q : c.wrap(note.empty() ? t("Pick a server: the game connects, and this screen comes back by itself.", "Elige un servidor: el juego se conecta y esta pantalla vuelve sola.") : note, u(14), w, 2)) { c.textMid({in.x, y, in.w, u(20)}, q, u(14), rgb(note.empty() ? DIM : RED)); y += u(22); }
    y += u(18); const int x = in.x + (in.w - w) / 2;
    if (servers_.rows.empty()) { c.round({x, y, w, u(64)}, float(u(8)), rgb(CARD)); c.textMid({x, y, w, u(64)}, t("KenshiMP knows no server yet: add one in its menu.", "KenshiMP aún no conoce ningún servidor: añade uno en su menú."), u(14), rgb(DIM)); y += u(76); }
    for (size_t i = 0; i < servers_.rows.size() && i < 8; i++) {
      const Rect r{x, y, w, u(58)}; const bool last = servers_.rows[i] == servers_.now; c.round(r, float(u(8)), rgb(over(r) ? 0x361A17 : CARD)); c.fill({r.x, r.y + u(8), u(3), r.h - u(16)}, rgb(last ? RED : LINE));
      c.text(r.x + u(18), r.y + u(10), servers_.rows[i], u(16), rgb(TEXT), true); c.text(r.x + u(18), r.y + u(33), last ? t("The last one you played on", "El último en el que jugaste") : t("Known to KenshiMP", "Conocido por KenshiMP"), u(12), rgb(last ? GOLD : DIM));
      button(c, {r.x + r.w - u(132), r.y + u(11), u(118), u(36)}, t("Join", "Unirse"), true, [this, i] { joinRow = int(i); picking = false; return Action::Join; }); y += u(66);
    }
    y += u(10); const int bw = picking ? (w - u(10)) / 2 : w;
    button(c, {x, y, bw, u(38)}, t("KenshiMP menu: host, settings", "Menú de KenshiMP: anfitrión, ajustes"), false, [] { return Action::Multiplayer; });
    if (picking) button(c, {x + bw + u(10), y, bw, u(38)}, t("Back", "Volver"), false, [this] { picking = false; return Action::None; });
  }
  // ── Nation: its pages, under the header ──
  void pages(Canvas& c, Rect r) {
    c.fill(r, rgb(0x170C0B, 0.94f)); c.fill({r.x, r.y + r.h - 1, r.w, 1}, rgb(LINE));
    const std::tuple<int, const char*, const char*> p[] = {{FACTIONS, t("Factions", "Facciones"), "F2"}, {REALM, t("Government", "Gobierno"), "F3"}, {TRADE, t("Trade", "Comercio"), "F3"}, {REPUTE, t("Reputation", "Reputación"), "F4"}};
    int x = u(46); for (const auto& [goes, name, key] : p) {
      const int tw = c.textWidth(name, u(13), true), kw = c.textWidth(key, u(10), true) + u(10), w = tw + kw + u(30); const Rect q{x, r.y + u(7), w, u(28)}; const bool sel = tab == goes;
      c.round(q, float(u(14)), rgb(sel ? BLOOD : over(q) ? 0x361A17 : 0x241211)); if (!sel) c.outline(q, float(u(14)), rgb(LINE), 1.f);
      const int tx = c.text(q.x + u(13), q.y + u(6), name, u(13), rgb(sel ? TEXT : DIM), true) + u(8); const Rect kq{tx, q.y + u(6), kw, u(16)}; c.round(kq, float(u(4)), rgb(sel ? 0x6E1A14 : 0x2E1614)); c.textMid(kq, key, u(10), rgb(sel ? TEXT : GOLD), true);
      hit(q, [this, g = goes] { tab = g; field = 0; return Action::None; }); x += w + u(8);
    }
  }
  // ── Reputation: where you stand, and how your nation stands with the others ──
  void reputation(Canvas& c, Rect b) {
    const int iw = std::min(b.w - u(48), u(1120)); const Rect in{b.x + (b.w - iw) / 2, b.y + u(18), iw, b.h - u(36)}; const You& y = lobby.you; const World& w = *world;
    c.text(in.x, in.y, t("Reputation", "Reputación"), u(24), rgb(TEXT), true); c.text(in.x, in.y + u(36), t("Where you stand, and how your nation stands with the others.", "Dónde estás tú, y cómo está tu nación con las demás."), u(14), rgb(DIM));
    const int top = in.y + u(70), lw = std::min(u(400), in.w * 2 / 5), gap = u(16); const Rect left{in.x, top, lw, in.h - (top - in.y)}, right{in.x + lw + gap, top, in.w - lw - gap, in.h - (top - in.y)};
    // you
    Rect me{left.x, left.y, left.w, u(232)}; c.round(me, float(u(10)), rgb(PANEL)); c.outline(me, float(u(10)), rgb(LINE), 1.f); int yy = me.y + u(16);
    c.text(me.x + u(18), yy, t("YOU", "TÚ"), u(11), rgb(GOLD), true); yy += u(22);
    auto row = [&](const char* k, const std::string& v, uint32_t col) { c.text(me.x + u(18), yy, k, u(13), rgb(DIM)); c.textRight(me.x + me.w - u(18), yy, c.ellipsis(v.empty() ? "—" : v, u(13), me.w - u(150), true), u(13), rgb(col), true); yy += u(26); };
    const std::string ground = y.relation == "own" ? t("your own land", "tu propia tierra") : y.relation == "war" ? t("enemy land", "tierra enemiga") : y.relation == "allied" ? t("allied land", "tierra aliada") : y.relation == "vassal" ? t("a vassal's land", "tierra vasalla") : y.relation.empty() ? std::string() : t("neutral land", "tierra neutral");
    row(t("Character", "Personaje"), y.name, TEXT); row(t("Nation", "Nación"), y.nation.empty() ? t("none", "ninguna") : y.nation, TEXT); row(t("Post", "Cargo"), y.post.empty() ? y.role : y.post, TEXT);
    row(t("House", "Casa"), y.house, TEXT); row(t("Standing on", "Pisas"), ground.empty() ? y.ground : ground + (y.ground.empty() ? "" : " · " + y.ground), y.relation == "war" ? RED : y.relation == "own" || y.relation == "allied" ? GREEN : TEXT);
    row(t("Jail", "Cárcel"), y.jailed ? t("jailed", "encarcelado") : t("free", "libre"), y.jailed ? RED : GREEN);
    // bounties that touch your nation
    Rect bo{left.x, me.y + me.h + gap, left.w, left.h - me.h - gap}; c.round(bo, float(u(10)), rgb(PANEL)); c.outline(bo, float(u(10)), rgb(LINE), 1.f); yy = bo.y + u(16);
    c.text(bo.x + u(18), yy, t("BOUNTIES", "RECOMPENSAS"), u(11), rgb(GOLD), true); yy += u(24); int shown = 0;
    // the server sends the events newest first: the latest bounties come first
    for (auto it = w.events.begin(); it != w.events.end() && yy < bo.y + bo.h - u(40); ++it) { if (it->category != "bounty" || (y.faction >= 0 && std::find(it->factions.begin(), it->factions.end(), y.faction) == it->factions.end())) continue;
      for (const std::string& q : c.wrap(it->title, u(12), bo.w - u(36), 2)) { c.text(bo.x + u(18), yy, q, u(12), rgb(TEXT)); yy += u(18); } yy += u(8); shown++; }
    if (!shown) c.text(bo.x + u(18), yy, y.faction >= 0 ? t("Nobody has a price on your nation.", "Nadie ha puesto precio a tu nación.") : t("No bounties lately.", "No hay recompensas recientes."), u(13), rgb(DIM));
    // the others
    c.round(right, float(u(10)), rgb(PANEL)); c.outline(right, float(u(10)), rgb(LINE), 1.f); yy = right.y + u(16); const Faction* own = y.faction >= 0 ? w.faction(y.faction) : nullptr;
    c.text(right.x + u(18), yy, own ? t("YOUR NATION AND THE OTHERS", "TU NACIÓN Y LAS DEMÁS") : t("THE NATIONS", "LAS NACIONES"), u(11), rgb(GOLD), true); yy += u(26);
    std::vector<const Faction*> others; for (const Faction& f : w.factions) if (!own || f.id != own->id) others.push_back(&f); std::sort(others.begin(), others.end(), [](const Faction* a, const Faction* b2) { return a->score > b2->score; });
    const int foot = u(52); size_t i = 0; int kenshiLine = 0;
    for (; i < others.size() && yy + u(34) < right.y + right.h - foot; i++) { const Faction& f = *others[i];
      std::string st = t("Neutral", "Neutral"); uint32_t col = DIM;
      if (own) { const bool war = w.atWar(own->id, f.id), ally = w.alliances.count({std::min(own->id, f.id), std::max(own->id, f.id)}) > 0, mine = std::find(own->vassals.begin(), own->vassals.end(), f.id) != own->vassals.end(), lord = own->lord == f.id;
        if (war) { st = t("At war", "En guerra"); col = RED; } else if (lord) { st = t("Your lord", "Tu señor"); col = GOLD; } else if (mine) { st = t("Your vassal", "Tu vasalla"); col = GOLD; } else if (ally) { st = t("Allied", "Aliada"); col = GREEN; } }
      const Rect q{right.x + u(10), yy - u(5), right.w - u(20), u(32)}; if (over(q)) c.round(q, float(u(6)), rgb(0x2A1514)); c.fill({q.x + u(6), q.y + u(7), u(3), q.h - u(14)}, f.colour);
      c.text(q.x + u(18), yy, c.ellipsis(f.name, u(14), q.w - u(300), true), u(14), rgb(TEXT), true); c.textRight(q.x + q.w - u(150), yy + u(2), t("power ", "poder ") + std::to_string(f.score), u(12), rgb(DIM));
      const int sw = c.textWidth(st, u(12), true) + u(20); const Rect chip{q.x + q.w - sw - u(8), q.y + u(5), sw, u(22)}; c.round(chip, float(u(11)), rgb(col, 0.18f)); c.textMid(chip, st, u(12), rgb(col), true); yy += u(34); }
    if (i < others.size()) c.text(right.x + u(18), yy, std::to_string(others.size() - i) + t(" more: see Factions (F2).", " más: míralas en Facciones (F2)."), u(12), rgb(DIM));
    for (const std::string& q : c.wrap(t("Kenshi's own factions (Holy Nation, Shek…) will show here once your game's relations with them are read reliably.", "Las facciones propias de Kenshi (Nación Santa, Shek…) aparecerán aquí cuando se lean con fiabilidad las relaciones de tu partida."), u(11), right.w - u(36), 2)) { c.text(right.x + u(18), right.y + right.h - foot + u(6) + kenshiLine * u(16), q, u(11), rgb(DIM)); kenshiLine++; }
  }
  void waiting(Canvas& c, Rect b) {
    c.textMid({b.x, b.y + b.h / 2 - u(40), b.w, u(30)}, t("Waiting for the war map…", "Esperando el mapa de la guerra…"), u(20), rgb(TEXT), true);
    c.textMid({b.x, b.y + b.h / 2, b.w, u(24)}, net.error.empty() ? t("Asking the server", "Consultando al servidor") : net.error, u(14), rgb(DIM));
    c.textMid({b.x, b.y + b.h / 2 + u(28), b.w, u(24)}, t("To join a server, open the Play tab.", "Para unirte a un servidor, abre la pestaña Jugar."), u(14), rgb(DIM));
  }

  // ── joining: a character, then a nation, then the world ──
  const Character* who() const { for (const Character& c : lobby.characters) if (c.id == chosen) return &c; return nullptr; }
  Action toFactions(int character) { // -1: a new character called heroName
    size_t n = 0; for (char c : heroName) n += (c & 0xC0) != 0x80;
    if (character < 0 && n < 2) { lobby.code = "bad_name"; lobby.error = "The name needs at least 2 letters."; field = 1; return Action::None; }
    chosen = character; lobby.code.clear(); lobby.error.clear(); field = 0; if (const Character* c = who()) if (!c->faction.empty()) return play("keep", -1);
    step = 1; listScroll = 0; return Action::None;
  }
  Action play(const char* choice, int id) {
    if (lobby.busy || !game.menu || game.entering) return Action::None;
    nlohmann::json f{{"choice", choice}}; if (id >= 0) f["id"] = id; if (!std::strcmp(choice, "found")) { f["name"] = nationName; f["banner"] = bannerJson(flag_); }
    nlohmann::json j{{"faction", f}}; if (chosen >= 0) j["character"] = chosen; else { j["character"] = nullptr; j["newName"] = heroName; }
    order = j.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace); lobby.busy = true; lobby.code.clear(); lobby.error.clear(); field = 0; return Action::Play;
  }
  bool button(Canvas& c, Rect r, const std::string& text, bool main, std::function<Action()> f) {
    c.round(r, float(u(7)), main ? rgb(over(r) ? BLOOD_HI : BLOOD) : rgb(over(r) ? 0x63261F : 0x4A1D19)); c.textMid(r, c.ellipsis(text, u(14), r.w - u(16), true), u(14), rgb(TEXT), true); hit(r, std::move(f)); return over(r);
  }
  void input(Canvas& c, Rect r, int id, const std::string& text, const char* hint) {
    c.round(r, float(u(7)), rgb(BG)); c.outline(r, float(u(7)), rgb(field == id ? GOLD : over(r) ? DIM : LINE), field == id ? 2 * s : 1.f); on(r, [this, id] { field = id; });
    const int y = r.y + (r.h - u(20)) / 2; c.clip(r.inset(u(4))); int x = r.x + u(12); if (text.empty() && field != id) c.text(x, y, hint, u(14), rgb(DIM)); else { const int w = c.textWidth(text, u(15)); if (w > r.w - u(28)) x -= w - (r.w - u(28)); x = c.text(x, y, text, u(15), rgb(TEXT)); }
    if (field == id) c.fill({x + u(1), y, std::max(1, u(2)), u(20)}, rgb(GOLD));
    c.clipAll();
  }
  void message(Canvas& c, Rect b, const std::string& title, const std::vector<std::string>& lines) {
    int y = b.y + b.h / 2 - u(90); c.textMid({b.x, y, b.w, u(34)}, title, u(22), rgb(TEXT), true); y += u(48); for (const std::string& l : lines) for (const std::string& q : c.wrap(l, u(15), b.w, 3)) { c.textMid({b.x, y, b.w, u(24)}, q, u(15), rgb(DIM)); y += u(26); }
  }
  void join(Canvas& c, Rect b) {
    const int iw = std::min(b.w - u(48), u(1060)); Rect in{b.x + (b.w - iw) / 2, b.y + u(22), iw, b.h - u(44)}; listR = {}; listMax = 0;
    if (lobby.known) { c.textRight(in.x + in.w, in.y + u(6), t("Season ", "Temporada ") + std::to_string(lobby.season) + " · " + t.left(lobby.secondsLeft), u(14), rgb(lobby.secondsLeft < 2 * 86400 ? RED : GOLD), true); }
    const Rect mid{in.x + in.w / 2 - u(150), in.y + in.h / 2 + u(50), u(300), u(42)};
    if (game.entering) return message(c, in, t("Entering the world…", "Entrando en el mundo…"), {game.character});
    if (game.stuck) return manual(c, in);
    if (picking) return serverList(c, in, std::string());
    if (lobby.online || !game.menu) serverStrip(c, {in.x, b.y + u(4), in.w, u(16)});
    if (!game.menu) {
      if (game.character.empty()) return message(c, in, t("You are already in a game", "Ya estás en una partida"), {t("To pick a character of this server, go back to Kenshi's main menu.", "Para elegir un personaje de este servidor, vuelve al menú principal de Kenshi.")});
      const std::string ago = game.savedAgo < 0 ? t("Not saved yet.", "Aún sin guardar.") : game.savedAgo < 60 ? t("Saved just now.", "Guardado ahora mismo.") : std::string(t("Saved ", "Guardado hace ")) + std::to_string(game.savedAgo / 60) + t(" min ago.", " min.");
      message(c, in, game.character, {game.editing ? t("Finish creating the character to begin.", "Termina de crear el personaje para empezar.") : ago + t(" It also saves by itself every 10 minutes.", " También se guarda solo cada 10 minutos."), t("To change character, go back to Kenshi's main menu.", "Para cambiar de personaje, vuelve al menú principal de Kenshi.")});
      if (!game.editing) button(c, {mid.x, mid.y + u(20), mid.w, mid.h}, t("Save now", "Guardar ahora"), true, [] { return Action::Save; });
      return;
    }
    if (!lobby.known || !lobby.online) {
      return serverList(c, in, !lobby.error.empty() ? t.refusal(lobby.code, lobby.error) : std::string());
    }
    if (const Character* l = last(); l && seconds > 0) {
      message(c, in, t("Entering as ", "Entrando como ") + l->name, {(l->faction.empty() ? std::string(t("No nation", "Sin nación")) : l->faction) + " · " + std::to_string(seconds) + " s"});
      button(c, mid, t("Enter now", "Entrar ya"), true, [this] { return goOn(); }); button(c, {mid.x, mid.y + u(54), mid.w, mid.h}, t("Choose another character", "Elegir otro personaje"), false, [] { return Action::None; }); return;
    }
    const bool fresh = chosen < 0; const Character* h = who(); const std::string name = fresh ? heroName : h ? h->name : "";
    c.text(in.x, in.y, step == 0 ? t("Who are you?", "¿Quién eres?") : std::string(t("The nation of ", "La nación de ")) + name, u(24), rgb(TEXT), true);
    c.text(in.x, in.y + u(36), step == 0 ? t("Pick a character or create a new one. Everybody shares this world until the season ends.", "Elige un personaje o crea uno nuevo. Todos compartís este mundo hasta que acabe la temporada.") : t("Start on your own, join a nation or found yours.", "Empieza por tu cuenta, únete a una nación o funda la tuya."), u(14), rgb(DIM));
    const Rect body{in.x, in.y + u(74), in.w, in.h - u(74) - u(44)}; if (step == 0) characters(c, body); else nations(c, body);
    const Rect note{in.x, in.y + in.h - u(32), in.w, u(28)}; if (lobby.busy) c.textMid(note, t("Asking the server…", "Consultando al servidor…"), u(14), rgb(DIM)); else if (!lobby.error.empty()) c.textMid(note, t.refusal(lobby.code, lobby.error), u(15), rgb(RED), true);
  }
  void manual(Canvas& c, Rect in) { // the plugin could not start the game by itself
    message(c, in, t("One step by hand", "Un paso a mano"), {t("This build of Kenshi does not let the mod start the game by itself. Close this screen (F1) and in the main menu choose:", "Esta versión de Kenshi no deja que el mod empiece la partida solo. Cierra esta pantalla (F1) y en el menú principal elige:"), game.start});
    button(c, {in.x + in.w / 2 - u(150), in.y + in.h / 2 + u(70), u(300), u(42)}, t("Understood", "Entendido"), true, [] { return Action::Close; });
  }
  void characters(Canvas& c, Rect b) {
    const int side = u(360), gap = u(16), ch = u(82); const Rect make{b.x + b.w - side, b.y, side, u(214)}; listR = {b.x, b.y, b.w - side - gap, b.h};
    c.round(make, float(u(10)), rgb(PANEL)); c.outline(make, float(u(10)), rgb(LINE)); c.text(make.x + u(18), make.y + u(16), t("New character", "Personaje nuevo"), u(17), rgb(TEXT), true);
    input(c, {make.x + u(18), make.y + u(50), make.w - u(36), u(40)}, 1, heroName, t("Name", "Nombre")); int y = make.y + u(100); for (const std::string& l : c.wrap(t("You shape the body and face in Kenshi's own editor.", "El cuerpo y la cara los eliges en el editor de Kenshi."), u(12), make.w - u(36), 2)) { c.text(make.x + u(18), y, l, u(12), rgb(DIM)); y += u(18); }
    button(c, {make.x + u(18), make.y + make.h - u(58), make.w - u(36), u(40)}, t("Create", "Crear"), true, [this] { return toFactions(-1); });
    listMax = std::max(0, int(lobby.characters.size()) * ch - listR.h); listScroll = std::clamp(listScroll, 0, listMax); c.clip(listR);
    if (lobby.characters.empty()) c.textMid({listR.x, listR.y + u(60), listR.w, u(30)}, t("You have no characters this season yet.", "Aún no tienes personajes en esta temporada."), u(15), rgb(DIM));
    const Character* lit = nullptr; for (size_t i = 0; i < lobby.characters.size(); i++) {
      const Character& p = lobby.characters[i]; const Rect r{listR.x, listR.y + int(i) * ch - listScroll, listR.w - u(10), ch - u(10)}; if (r.y + r.h < listR.y || r.y > listR.y + listR.h) continue;
      const int top = std::max(r.y, listR.y), id = p.id; c.round(r, float(u(10)), rgb(over(r) ? 0x361A17 : CARD)); c.outline(r, float(u(10)), rgb(over(r) ? GOLD : LINE)); const int tw = u(170);
      c.text(r.x + u(18), r.y + u(12), c.ellipsis(p.name, u(18), r.w - tw - u(30), true), u(18), rgb(TEXT), true);
      const std::string sub = p.faction.empty() ? t("No nation", "Sin nación") : (p.title.empty() ? t.rankName(p.rank) : t.title(p.title)) + " · " + p.faction; c.text(r.x + u(18), r.y + u(42), c.ellipsis(sub, u(13), r.w - tw - u(30)), u(13), rgb(p.faction.empty() ? DIM : GOLD));
      if (over(r)) lit = &p;
      c.textRight(r.x + r.w - u(18), r.y + u(16), t("Play", "Jugar"), u(16), rgb(GREEN), true); c.textRight(r.x + r.w - u(18), r.y + u(43), p.saved ? t("saved game found", "con partida guardada") : t("starts afresh here", "empieza de nuevo aquí"), u(12), rgb(DIM)); hit({r.x, top, r.w, std::max(0, r.y + r.h - top)}, [this, id] { return toFactions(id); });
    }
    scrollbar(c, listR, listScroll, listMax); c.clipAll();
    const Rect stage{make.x, make.y + make.h + gap, side, b.y + b.h - make.y - make.h - gap}; const Character* p = lit ? lit : last() ? last() : lobby.characters.empty() ? nullptr : &lobby.characters[0];
    if (p && stage.h >= u(200)) wanderer(c, stage, *p);
  }
  // The character, standing at ease in the desert until the player picks: breathes, shifts its weight, blinks, and the wind moves the scarf.
  // Kenshi's own model cannot be drawn here (this screen is drawn by the plugin, not by the game), so it is a figure in Kenshi's colours.
  void wanderer(Canvas& c, Rect r, const Character& p) {
    alive_ = true; const float T = float(std::fmod(clock(), 3600.0)), k = float(std::min(r.h - u(84), u(250))) / 100.f; c.round(r, float(u(10)), rgb(PANEL)); c.outline(r, float(u(10)), rgb(LINE)); c.clip(r.inset(u(1)));
    const float gx = float(r.x + r.w / 2), gy = float(r.y + r.h - u(64)), W_ = float(r.w);
    for (int i = 0; i < 26; i++) c.fill({r.x, r.y + i * (int(gy) - r.y) / 26, r.w, (int(gy) - r.y) / 26 + 1}, mix(rgb(0x2A1514), rgb(0x3A3024), float(i) / 26.f)); // dusk over the desert
    c.ellipse(float(r.x) + W_ * 0.15f, gy + 2 * k, W_ * 0.55f, 13 * k, rgb(0x2E281F)); c.ellipse(float(r.x) + W_ * 0.9f, gy + 3 * k, W_ * 0.5f, 10 * k, rgb(0x2A241C)); c.fill({r.x, int(gy + 2 * k), r.w, r.y + r.h - int(gy + 2 * k)}, rgb(0x2B251D));
    for (int i = 0; i < 8; i++) { const float f = std::fmod(T * (0.035f + 0.011f * float(i)) + 0.37f * float(i), 1.f); c.circle(float(r.x) + f * W_, gy - (8 + 11 * float(i)) * k + std::sin(T * 0.8f + float(i)) * 2 * k, std::max(1.f, 0.9f * s), rgb(0xD9C6A0, 0.25f + 0.2f * std::sin(f * 3.14f))); } // dust on the wind
    const float br = std::sin(T * 2.1f), sw = std::sin(T * 0.55f), hx = gx + sw * 1.4f * k, hy = gy - 45 * k + br * 0.3f * k, sy_ = gy - 75 * k + br * 0.9f * k, head = sy_ - 11 * k, nx = hx + sw * 0.5f * k;
    const Colour cloth = rgb(0x6F5E45), dark = rgb(0x3D352B), skin = rgb(0xC49872), straw = rgb(0xB59858);
    c.ellipse(gx, gy, 21 * k, 3.6f * k, rgb(0x000000, 0.4f));
    c.line(hx - 13 * k, hy + 5 * k, hx + 15 * k, sy_ - 15 * k, 2.4f * k, rgb(0x8F99A3)); c.line(hx + 11 * k, sy_ - 11 * k, hx + 16 * k, sy_ - 17 * k, 3 * k, rgb(0x4A3220)); // a sword on the back
    for (int d : {-1, 1}) { const float fx = gx + float(d) * 6.5f * k; c.line(hx + float(d) * 4.5f * k, hy, fx, gy - 2 * k, 6.5f * k, dark); c.ellipse(fx + float(d) * 1.2f * k, gy - 1.6f * k, 4.6f * k, 2.2f * k, rgb(0x211C17)); }
    c.round({int(hx - 11 * k), int(sy_), int(22 * k), int(hy - sy_ + 7 * k)}, 5 * k, cloth); c.fill({int(hx - 11 * k), int(hy + 1 * k), int(22 * k), std::max(1, int(2.4f * k))}, rgb(0x2E2419)); c.fill({int(hx - 1.5f * k), int(hy + 0.6f * k), std::max(1, int(3 * k)), std::max(1, int(3.2f * k))}, rgb(0xC9A65A));
    const float wind = std::sin(T * 3.1f) * 2.2f * k + std::sin(T * 7.3f) * 0.7f * k; c.triangle(nx - 7 * k, sy_ + 1 * k, nx + 7 * k, sy_ + 1 * k, nx - 13 * k + wind, sy_ + 12 * k, rgb(0x8C2F22)); c.ellipse(nx, sy_ + 1.5f * k, 8 * k, 3 * k, rgb(0x9C3526)); // a scarf
    for (int d : {-1, 1}) { const float ax = hx + float(d) * 11.5f * k, ay = sy_ + 3 * k, swing = std::sin(T * 0.9f + float(d)) * 0.9f * k, ex = ax + float(d) * 2.5f * k + swing, ey = ay + 15 * k, wx = ax + float(d) * (d < 0 ? 2.f : 0.5f) * k + swing, wy = ey + 13 * k; c.line(ax, ay, ex, ey, 5.2f * k, rgb(0x5F503B)); c.line(ex, ey, wx, wy, 4.4f * k, rgb(0x5F503B)); c.circle(wx, wy + 1.5f * k, 2.4f * k, skin); }
    c.line(nx, sy_ + 1 * k, nx, head + 4 * k, 4.5f * k, skin); c.circle(nx, head, 7.4f * k, skin);
    const float look = std::sin(T * 0.23f) > 0.75f ? 1.6f * k : std::sin(T * 0.23f) < -0.8f ? -1.6f * k : 0; const bool shut = std::fmod(T, 4.3f) < 0.13f;
    for (int d : {-1, 1}) { const float ex = nx + look + float(d) * 2.7f * k, ey = head + 0.8f * k; if (shut) c.line(ex - 1.2f * k, ey, ex + 1.2f * k, ey, std::max(1.f, 0.7f * k), rgb(0x2A1E16)); else c.circle(ex, ey, std::max(1.f, 0.95f * k), rgb(0x1E1610)); }
    c.ellipse(nx, head - 4.5f * k, 17 * k, 3.1f * k, rgb(0x8E7642)); c.ellipse(nx, head - 5.2f * k, 16.4f * k, 2.6f * k, straw); c.triangle(nx - 8 * k, head - 5 * k, nx + 8 * k, head - 5 * k, nx, head - 14.5f * k, straw); c.line(nx - 7.5f * k, head - 6 * k, nx + 7.5f * k, head - 6 * k, std::max(1.f, 1.1f * k), rgb(0x7A3A26)); // a straw hat
    c.clipAll(); const int ty = int(gy) + u(14);
    c.textMid({r.x + u(10), ty, r.w - u(20), u(24)}, c.ellipsis(p.name, u(17), r.w - u(20), true), u(17), rgb(TEXT), true);
    const std::string sub = p.faction.empty() ? t("No nation", "Sin nación") : (p.title.empty() ? t.rankName(p.rank) : t.title(p.title)) + " · " + p.faction; c.textMid({r.x + u(10), ty + u(24), r.w - u(20), u(20)}, c.ellipsis(sub, u(12), r.w - u(20)), u(12), rgb(p.faction.empty() ? DIM : GOLD));
  }
  // Founding a nation: a name, a banner, and a town of one's own in Kenshi with enough people (the server says whether it is enough).
  void founder(Canvas& c, Rect own) {
    const int x = own.x + u(18), w = own.w - u(36); c.text(x, own.y + u(16), t("Found a nation", "Fundar una nación"), u(17), rgb(TEXT), true); input(c, {x, own.y + u(48), w, u(40)}, 2, nationName, t("Name of the nation", "Nombre de la nación"));
    int y = own.y + u(102); c.text(x, y, t("BANNER", "ESTANDARTE"), u(11), rgb(DIM), true); y += u(22);
    const int bw = u(78), bh = u(112); c.round({x - u(4), y - u(4), bw + u(8), bh + u(8)}, float(u(6)), rgb(0x0F1418)); drawBanner(c, {x + u(6), y + u(4), bw - u(12), bh - u(8)}, flag_, s);
    const int gx = x + bw + u(14), cw = (x + w - gx - u(3) * u(6)) / 4, chh = std::min(u(52), (bh - u(6)) / 2);
    for (size_t i = 0; i < presets().size(); i++) { const Banner& p = presets()[i]; const Rect q{gx + int(i % 4) * (cw + u(6)), y + int(i / 4) * (chh + u(6)), cw, chh}; const bool on_ = flag_.id == p.id; c.round(q, float(u(5)), rgb(on_ ? 0x3A2020 : over(q) ? 0x361A17 : CARD)); if (on_) c.outline(q, float(u(5)), rgb(0xE24A3A), 2 * s); drawBanner(c, {q.x + q.w / 2 - u(14), q.y + u(5), u(28), q.h - u(10)}, p, s); hit(q, [this, p] { flag_ = p; return Action::None; }); }
    y += bh + u(12); const int sw_ = (w - 2 * u(6)) / 3; const auto own_ = [this] { if (flag_.id != "own") flag_.id = "own"; };
    const auto next = [](const std::vector<uint32_t>& l, uint32_t v, uint32_t avoid) { size_t i = 0; while (i < l.size() && l[i] != v) i++; for (size_t k = 1; k <= l.size(); k++) { const uint32_t n = l[(i + k) % l.size()]; if (n != avoid) return n; } return v; };
    button(c, {x, y, sw_, u(32)}, t("Emblem", "Emblema"), false, [this, own_] { own_(); const auto& e = emblems(); size_t i = 0; while (i < e.size() && e[i] != flag_.emblem) i++; flag_.emblem = e[(i + 1) % e.size()]; return Action::None; });
    button(c, {x + sw_ + u(6), y, sw_, u(32)}, t("Field", "Fondo"), false, [this, own_, next] { own_(); flag_.field = next(banner_colours(), flag_.field, flag_.color); return Action::None; });
    button(c, {x + 2 * (sw_ + u(6)), y, sw_, u(32)}, t("Colour", "Color"), false, [this, own_, next] { own_(); flag_.color = next(banner_colours(), flag_.color, flag_.field); return Action::None; }); y += u(44);
    c.text(x, y, t("REQUIREMENTS", "REQUISITOS"), u(11), rgb(DIM), true); y += u(20); const Character* h = who(); const Founding f = h ? h->founding : Founding{};
    auto need_ = [&](bool ok, const std::string& s_) { c.text(x, y, ok ? "✓" : "✗", u(14), rgb(ok ? GREEN : RED), true); for (const std::string& l : c.wrap(s_, u(12), w - u(22), 2)) { c.text(x + u(20), y + u(1), l, u(12), rgb(ok ? TEXT : DIM)); y += u(17); } y += u(4); };
    bool can = true;
    if (!h) { can = false; for (const std::string& l : c.wrap(t("A new character has no town yet. Start without a nation, build your own town in Kenshi, save, and come back here to found it.", "Un personaje nuevo aún no tiene ciudad. Empieza sin nación, construye tu ciudad en Kenshi, guarda y vuelve aquí para fundarla."), u(12), w, 4)) { c.text(x, y, l, u(12), rgb(GOLD)); y += u(17); } }
    else if (f.known) { can = f.ok; need_(f.buildings >= f.needBuildings, t("Your own town in Kenshi: ", "Tu ciudad en Kenshi: ") + std::to_string(f.buildings) + " / " + std::to_string(f.needBuildings) + t(" buildings", " edificios")); need_(f.people >= f.needPeople, t("People there: ", "Gente allí: ") + std::to_string(f.people) + " / " + std::to_string(f.needPeople) + (f.players ? t(" (", " (") + std::to_string(f.players) + t(" players)", " jugadores)") : std::string())); }
    need_(true, t("A banner", "Un estandarte")); (void)y;
    const Rect go{x, own.y + own.h - u(54), w, u(40)}; if (can) button(c, go, t("Found and start", "Fundar y empezar"), true, [this] { return play("found", -1); });
    else { c.round(go, float(u(7)), rgb(0x2E1715)); c.textMid(go, t("Not yet: see the requirements", "Aún no: mira los requisitos"), u(13), rgb(DIM), true); }
  }
  void nations(Canvas& c, Rect b) {
    const int side = u(360), gap = u(16), rh = u(56); const Rect alone{b.x + b.w - side, b.y, side, u(132)}, own{alone.x, alone.y + alone.h + gap, side, std::max(u(188), b.h - u(132) - gap - u(52))}, list{b.x, b.y, b.w - side - gap, b.h};
    for (const Rect& r : {alone, own, list}) { c.round(r, float(u(10)), rgb(PANEL)); c.outline(r, float(u(10)), rgb(LINE)); }
    c.text(alone.x + u(18), alone.y + u(16), t("On your own", "Por tu cuenta"), u(17), rgb(TEXT), true); c.text(alone.x + u(18), alone.y + u(42), t("You can join or found one later.", "Puedes unirte o fundar una más tarde."), u(12), rgb(DIM)); button(c, {alone.x + u(18), alone.y + alone.h - u(54), side - u(36), u(40)}, t("Start without a nation", "Empezar sin nación"), true, [this] { return play("none", -1); });
    founder(c, own);
    button(c, {own.x, own.y + own.h + gap, u(130), u(36)}, t("Back", "Volver"), false, [this] { step = 0; chosen = -1; field = 0; lobby.error.clear(); return Action::None; });
    c.text(list.x + u(18), list.y + u(16), t("Join a nation", "Unirse a una nación"), u(17), rgb(TEXT), true); listR = {list.x + u(6), list.y + u(50), list.w - u(12), list.h - u(58)}; std::vector<const Faction*> open; if (world) for (const Faction& f : world->factions) if (f.open) open.push_back(&f);
    listMax = std::max(0, int(open.size()) * rh - listR.h); listScroll = std::clamp(listScroll, 0, listMax); c.clip(listR); if (open.empty()) c.textMid({listR.x, listR.y + u(40), listR.w, u(30)}, t("No nation takes players right now.", "Ahora mismo ninguna nación admite jugadores."), u(14), rgb(DIM));
    for (size_t i = 0; i < open.size(); i++) {
      const Faction& f = *open[i]; const Rect r{listR.x, listR.y + int(i) * rh - listScroll, listR.w - u(8), rh - u(6)}; if (r.y + r.h < listR.y || r.y > listR.y + listR.h) continue;
      const int top = std::max(r.y, listR.y), id = f.id, tw = u(150); c.round(r, float(u(7)), rgb(over(r) ? 0x361A17 : CARD)); c.round({r.x, r.y + u(6), u(4), r.h - u(12)}, float(u(2)), f.colour); c.text(r.x + u(16), r.y + u(6), c.ellipsis(f.name, u(15), r.w - tw - u(24), true), u(15), rgb(TEXT), true);
      c.text(r.x + u(16), r.y + u(27), c.ellipsis(t.title(f.title) + " " + f.ruler, u(12), r.w - tw - u(24)), u(12), mix(f.colour, rgb(0xFFFFFF), 0.45f)); c.textRight(r.x + r.w - u(14), r.y + u(6), t("power ", "poder ") + std::to_string(f.score), u(13), rgb(TEXT)); c.textRight(r.x + r.w - u(14), r.y + u(27), over(r) ? t("Join and start", "Unirse y empezar") : places(f.places), u(12), rgb(over(r) ? GREEN : DIM));
      hit({r.x, top, r.w, std::max(0, std::min(r.y + r.h, listR.y + listR.h) - top)}, [this, id] { return play("join", id); });
    }
    scrollbar(c, listR, listScroll, listMax); c.clipAll();
  }

  // ── battle map ──
  void battle(Canvas& c, Rect b) {
    const int side = std::min(u(tab == COMMAND ? 450 : 370), b.w * 2 / 3); const Rect m{b.x, b.y, b.w - side, b.h};
    if (m.x != mapR.x || m.y != mapR.y || m.w != mapR.w || m.h != mapR.h) { mapR = m; stale = true; }
    if (mapR.w < 50 || mapR.h < 50) return;
    paintTerritory(); for (int y = 0; y < mapR.h; y++) std::copy_n(&base.px[size_t(y) * mapR.w * 4], size_t(mapR.w) * 4, &c.px[(size_t(mapR.y + y) * W + mapR.x) * 4]);
    findHover(); c.clip(mapR); if (layers[2]) trade(c); if (layers[3] && tab == MAP) pins(c); sites(c); if (tab == COMMAND) marks(c); if (armed()) armies(c); names(c); regionFrame(c); couriers(c); people(c);
    tools(c); legend(c); myself(c); if (!drag) tooltip(c); c.clipAll(); const Rect right{b.x + b.w - side, b.y, side, b.h}; if (tab == COMMAND) panel(c, right); else sidebar(c, right);
  }

  static float noise(float x, float y) { // smooth value noise in 0..1
    auto h = [](int i, int j) { uint32_t n = uint32_t(i) * 374761393u + uint32_t(j) * 668265263u; n = (n ^ (n >> 13)) * 1274126177u; return float((n ^ (n >> 16)) & 0xFFFF) / 65535.f; };
    const int i = int(std::floor(x)), j = int(std::floor(y)); float a = x - i, b = y - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
    return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
  }

  // Who holds each point: every place claims the ground around it, further out the bigger its garrison, and an army
  // standing on enemy ground claims some too. So the front moves with the troops, not only when a city falls.
  void paintTerritory() {
    if (!stale && base.w == mapR.w && base.h == mapR.h) return;
    stale = false; if (base.w != mapR.w || base.h != mapR.h) base.resize(mapR.w, mapR.h);
    const World& w = *world; const float k = scale(), ox = cx - mapR.w / 2.f / k, oy = cy - mapR.h / 2.f / k; const int st = drag ? 5 : 2; const int nf = int(w.factions.size());
    struct Seed { float x, y, w; int f; }; std::vector<Seed> seeds;
    for (const Site& p : w.sites) { const Faction* f = w.faction(p.owner); seeds.push_back({p.x, p.y, f ? std::min(1400.f, 250 + 7.f * p.garrison) : 0.f, f ? w.index.at(p.owner) : -1}); }
    for (const Army& a : w.armies) {
      const Site* at = w.site(a.site); if (!at || at->owner == a.faction || !w.faction(a.faction) || !w.atWar(at->owner, a.faction)) continue;
      const Site* home = nullptr; float best = 1e12f; for (const Site& p : w.sites) if (p.owner == a.faction) { const float d = (p.x - a.x) * (p.x - a.x) + (p.y - a.y) * (p.y - a.y); if (d < best) { best = d; home = &p; } }
      const float q = home ? 0.3f : 0; seeds.push_back({a.x + (home ? (home->x - a.x) * q : 0), a.y + (home ? (home->y - a.y) * q : 0), std::min(1800.f, 300 + 9.f * a.troops), w.index.at(a.faction)});
    }
    std::vector<uint8_t> war(size_t(nf + 1) * (nf + 1), 0); for (auto [a, b] : w.wars) if (w.index.count(a) && w.index.count(b)) { const int i = w.index.at(a), j = w.index.at(b); war[size_t(i) * nf + j] = war[size_t(j) * nf + i] = 1; }
    cellStep = st; cellW = mapR.w / st + 1; cellH = mapR.h / st + 1; cell.assign(size_t(cellW) * cellH, -2); std::vector<float> row(seeds.size());
    const int sel = w.faction(selFaction) ? w.index.at(selFaction) : -1; const float reach = 100;
    for (int j = 0; j < cellH; j++) {
      const float y = oy + (j * st + st * 0.5f) / k; for (size_t n = 0; n < seeds.size(); n++) row[n] = (seeds[n].y - y) * (seeds[n].y - y) - seeds[n].w;
      for (int i = 0; i < cellW; i++) {
        const float x = ox + (i * st + st * 0.5f) / k; float d1 = 1e12f, d2 = 1e12f; int f1 = -1, f2 = -1, n1 = 0;
        for (size_t n = 0; n < seeds.size(); n++) {
          const float dx = seeds[n].x - x, d = dx * dx + row[n]; if (d >= d2) continue;
          if (d < d1) { if (seeds[n].f != f1) { d2 = d1; f2 = f1; } d1 = d; f1 = seeds[n].f; n1 = int(n); } else if (seeds[n].f != f1) { d2 = d; f2 = seeds[n].f; }
        }
        const bool inside = x >= 0 && y >= 0 && x <= w.size && y <= w.size; const float dist = std::hypot(seeds.empty() ? 1e6f : seeds[n1].x - x, seeds.empty() ? 1e6f : seeds[n1].y - y);
        const float g = 0.55f * noise(x / 70, y / 70) + 0.3f * noise(x / 23 + 9, y / 23) + 0.15f * noise(x / 7, y / 7 + 5);
        Colour p = mix(rgb(0x1A1F24), rgb(0x4A4438), g); if (!inside) p = rgb(0x0B0F14);
        const bool owned = layers[0] && inside && f1 >= 0 && dist < reach;
        if (owned) {
          cell[size_t(j) * cellW + i] = int16_t(f1); float a = 0.46f * std::clamp((reach - dist) / 25, 0.f, 1.f); if (sel >= 0 && f1 != sel) a *= 0.35f;
          p = mix(p, w.factions[f1].colour, a); p.a = 1;
          if (f2 >= 0 && war[size_t(f1) * nf + f2] && d2 - d1 < 1100 && ((i * st + j * st) / 4) % 3 == 0) { p = mix(p, rgb(RED), 0.38f); p.a = 1; } // disputed ground
        }
        for (int yy = j * st; yy < std::min(mapR.h, (j + 1) * st); yy++) for (int xx = i * st; xx < std::min(mapR.w, (i + 1) * st); xx++) { uint8_t* q = &base.px[(size_t(yy) * mapR.w + xx) * 4]; q[0] = p.r; q[1] = p.g; q[2] = p.b; }
      }
    }
    base.clipAll(); std::vector<std::pair<float, float>> front;
    for (int j = 0; j + 1 < cellH; j++) for (int i = 0; i + 1 < cellW; i++) {
      const int a = cell[size_t(j) * cellW + i]; for (const int b : {int(cell[size_t(j) * cellW + i + 1]), int(cell[size_t(j + 1) * cellW + i])}) {
        if (a == b) continue;
        const float x = float((i + 1) * st), y = float((j + 1) * st);
        if (a >= 0 && b >= 0 && war[size_t(a) * nf + b]) { front.push_back({x, y}); break; }
        base.circle(x, y, std::max(1.f, st * 0.6f), a >= 0 && b >= 0 ? rgb(0x0B0F14, 0.55f) : fade(w.factions[std::max(a, b)].colour, 0.55f)); break;
      }
    }
    for (auto [x, y] : front) base.circle(x, y, 7 * s, rgb(RED, 0.045f * st));
    for (auto [x, y] : front) base.circle(x, y, 2.2f * s, rgb(RED, 0.95f));
    for (auto [x, y] : front) base.circle(x, y, 0.8f * s, rgb(0xFFD9B0, 0.9f));
  }

  void findHover() {
    hover = {}; if (!over(mapR) || drag) return;
    for (size_t i = 0; i < hits.size(); i++) if (hits[i].r.has(mx, my)) return;
    const World& w = *world; float best = 15 * s;
    if (armed()) for (size_t i = 0; i < w.armies.size(); i++) { const auto [x, y] = armyAt(int(i)); const float d = std::hypot(x - mx, y - my); if (d < best) { best = d; hover.army = int(i); hover.faction = w.armies[i].faction; } }
    if (hover.army < 0) for (size_t i = 0; i < w.sites.size(); i++) { const float d = std::hypot(sx(w.sites[i].x) - mx, sy(w.sites[i].y) - my); if (d < best) { best = d; hover.site = int(i); hover.faction = w.sites[i].owner; } }
    if (hover.army < 0 && hover.site < 0 && !cell.empty()) { const int i = (mx - mapR.x) / cellStep, j = (my - mapR.y) / cellStep; if (i >= 0 && j >= 0 && i < cellW && j < cellH) { const int f = cell[size_t(j) * cellW + i]; if (f >= 0 && f < int(w.factions.size())) hover.faction = w.factions[f].id; } }
    if (!w.faction(hover.faction)) hover.faction = -1;
  }

  std::pair<float, float> armyAt(int i) const { // several armies at one place stand side by side
    const Army& a = world->armies[i]; int n = 0; for (int j = 0; j < i; j++) if (std::fabs(world->armies[j].x - a.x) + std::fabs(world->armies[j].y - a.y) < 1) n++;
    return {sx(a.x) + (n % 3) * 30 * s, sy(a.y) - 22 * s - (n / 3) * 18 * s};
  }

  void trade(Canvas& c) {
    for (const Caravan& v : world->caravans) {
      const float a = selFaction >= 0 && v.a != selFaction && v.b != selFaction ? 0.15f : 0.55f;
      for (size_t i = 1; i < v.path.size(); i++) { const Site* p = world->site(v.path[i - 1]); const Site* q = world->site(v.path[i]); if (p && q) c.line(sx(p->x), sy(p->y), sx(q->x), sy(q->y), 1.6f * s, rgb(GOLD, a), 6 * s); }
      const float x = sx(v.x), y = sy(v.y), r = 4.5f * s; c.triangle(x - r, y, x, y - r, x + r, y, rgb(GOLD, a + 0.4f)); c.triangle(x - r, y, x, y + r, x + r, y, rgb(GOLD, a + 0.4f));
    }
  }
  void sites(Canvas& c) {
    for (size_t i = 0; i < world->sites.size(); i++) {
      const Site& p = world->sites[i]; const Faction* f = world->faction(p.owner); const float x = sx(p.x), y = sy(p.y), z = std::min(1.6f, 0.75f + zoom * 0.18f) * s; const float a = selFaction >= 0 && p.owner != selFaction ? 0.45f : 1;
      const Colour in = f ? mix(f->colour, rgb(0xFFFFFF), 0.25f) : rgb(0x77808A); const bool capital = f && f->capital == int(i);
      if (p.tier >= 3) { const int d = int((p.tier == 4 ? 7 : 5) * z); c.fill({int(x) - d - 1, int(y) - d - 1, 2 * d + 3, 2 * d + 3}, rgb(0x0B0F14, a)); c.fill({int(x) - d, int(y) - d, 2 * d + 1, 2 * d + 1}, fade(in, a)); if (p.tier == 4) { const int q = int(3 * z); c.fill({int(x) - q, int(y) - q, 2 * q + 1, 2 * q + 1}, rgb(0x0B0F14, a)); } }
      else { const float r = (p.tier == 2 ? 4.2f : p.tier == 1 ? 3.2f : 2.4f) * z; c.circle(x, y, r + 1.3f, rgb(0x0B0F14, 0.8f * a)); c.circle(x, y, r, fade(in, a)); }
      if (capital) c.ring(x, y, 12 * z, 1.8f * s, rgb(0xFFFFFF, 0.9f * a));
      if (hover.site == int(i)) c.ring(x, y, 15 * z, 2 * s, rgb(TEXT));
    }
  }
  void armies(Canvas& c) { // all the arrows and siege rings first, so that no troop count is covered
    const World& w = *world;
    for (int pass = 0; pass < 2; pass++) for (size_t i = 0; i < w.armies.size(); i++) {
      const Army& a = w.armies[i]; const Faction* f = w.faction(a.faction); if (!f) continue;
      const auto [x, y] = armyAt(int(i)); const bool strong = selFaction < 0 || a.faction == selFaction, fight = a.mission == "attack" || a.mission == "siege"; const float k = strong ? 1.f : 0.35f;
      const Site* to = w.site(a.target);
      if (!pass && a.mission == "siege") c.ring(sx(a.x), sy(a.y), 15 * s, 2.5f * s, rgb(RED, 0.9f * k));
      if (!pass && to && a.mission != "idle" && std::hypot(sx(to->x) - x, sy(to->y) - y) > 26 * s) {
        const float X = sx(to->x), Y = sy(to->y), d = std::hypot(X - x, Y - y), ux = (X - x) / d, uy = (Y - y) / d, ex = X - ux * 9 * s, ey = Y - uy * 9 * s; const Colour q = fade(fight ? rgb(RED) : mix(f->colour, rgb(0xFFFFFF), 0.3f), 0.85f * k);
        c.line(x, y, ex - ux * 8 * s, ey - uy * 8 * s, 2.4f * s, q); c.triangle(ex, ey, ex - ux * 11 * s - uy * 6 * s, ey - uy * 11 * s + ux * 6 * s, ex - ux * 11 * s + uy * 6 * s, ey - uy * 11 * s - ux * 6 * s, q);
      }
      const Rect r{int(x - 13 * s), int(y - 8 * s), u(27), u(17)}; if (!pass) continue;
      c.fill({r.x - 1, r.y - 1, r.w + 2, r.h + 2}, rgb(hover.army == int(i) ? 0xFFFFFF : 0x0B0F14, k)); c.fill(r, fade(mix(f->colour, rgb(0x0B0F14), 0.25f), k));
      c.textMid(r, a.troops > 999 ? std::to_string(a.troops / 1000) + "k" : std::to_string(a.troops), u(11), rgb(0xFFFFFF, k), true);
    }
  }
  void pins(Canvas& c) {
    std::set<int> used; int n = 0;
    for (const Event& e : world->events) {
      if (e.site < 0 || !wanted(e) || (e.id != selEvent && !used.insert(e.site).second)) continue;
      const float age = std::min(1.f, float(world->day - e.day) / float(std::min(90, rangeDays()))), x = sx(e.x), y = sy(e.y); const Colour k = groupColour(group(e.category));
      if (n++ < 60 || e.id == selEvent) { c.circle(x, y, (19 - 8 * age) * s, fade(k, 0.26f * (1 - age) + 0.05f)); c.ring(x, y, (19 - 8 * age) * s, 1.4f * s, fade(k, 0.75f * (1 - age) + 0.1f)); }
      if (e.id == selEvent) { c.ring(x, y, 25 * s, 3 * s, rgb(0xFFFFFF)); c.ring(x, y, 31 * s, 2 * s, fade(k, 0.9f)); }
    }
  }
  void names(Canvas& c) {
    std::vector<Rect> taken; const World& w = *world;
    auto place = [&](int x, int y, const std::string& text, int size, Colour col, bool b) {
      const Rect r{x - 2, y, c.textWidth(text, size, b) + 4, int(size * 1.35f)}; for (const Rect& q : taken) if (r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h) return;
      taken.push_back(r); c.textHalo(x, y, text, size, col, b);
    };
    for (size_t i = 0; i < w.armies.size() && armed(); i++) { const auto [x, y] = armyAt(int(i)); taken.push_back({int(x - 14 * s), int(y - 9 * s), u(29), u(19)}); }
    if (const Site* p = w.site(hover.site)) place(int(sx(p->x)) + u(11), int(sy(p->y)) - u(9), p->name, u(13), rgb(0xFFFFFF), true);
    if (layers[0]) for (const Faction& f : w.factions) { // nation names over their land
      if (f.places < 3 && f.id != selFaction && zoom < 2) continue;
      const Site* heart = nullptr; float best = 1e12f, ax = 0, ay = 0; int n = 0; for (const Site& p : w.sites) if (p.owner == f.id) { ax += p.x; ay += p.y; n++; }
      if (!n) continue;
      ax /= n; ay /= n; for (const Site& p : w.sites) if (p.owner == f.id) { const float d = std::hypot(p.x - ax, p.y - ay); if (d < best) { best = d; heart = &p; } }
      const int size = u(std::min(20.f, 11 + f.places * 0.7f)); const int tw = c.textWidth(f.name, size, true); place(int(sx(heart->x)) - tw / 2, int(sy(heart->y)) + u(11), f.name, size, fade(mix(f.colour, rgb(0xFFFFFF), 0.6f), selFaction >= 0 && f.id != selFaction ? 0.4f : 1), true);
    }
    for (int tier = 4; tier >= 0; tier--) { if (zoom < (tier == 4 ? 0.f : tier == 3 ? 1.3f : tier == 2 ? 2.2f : 3.2f)) continue; for (const Site& p : w.sites) if (p.tier == tier) place(int(sx(p.x)) + u(11), int(sy(p.y)) - u(8), p.name, u(tier >= 3 ? 12 : 11), rgb(tier >= 3 ? TEXT : 0xB8C2CC), false); }
  }
  void regionFrame(Canvas& c) {
    if (region < 0) return;
    const float q = world->size / 3; const int i = region % 3, j = region / 3; c.outline({int(sx(i * q)), int(sy(j * q)), int(q * scale()), int(q * scale())}, 6 * s, rgb(0xFFFFFF, 0.7f), 2 * s);
  }
  void tools(Canvas& c) {
    const char* ln[] = {t("Territory", "Territorio"), t("Armies", "Ejércitos"), t("Trade", "Comercio"), t("Events", "Eventos")}; int x = mapR.x + u(12); const int y = mapR.y + u(12);
    for (int i = 0; i < 4; i++) { const Rect r{x, y, c.textWidth(ln[i], u(12), true) + u(22), u(28)}; chip(c, r, ln[i], i == 1 ? armed() : layers[i], rgb(TEXT)); on(r, [this, i] { layers[i] = !layers[i]; stale = true; }); x += r.w + u(6); }
    const char* z[] = {"+", "−", ""}; for (int i = 0; i < 3; i++) { // zoom in, zoom out, fit
      const Rect r{mapR.x + mapR.w - u(44), y + i * u(36), u(32), u(32)}; c.round(r, float(u(6)), rgb(over(r) ? 0x4A1D19 : PANEL, 0.94f)); c.outline(r, float(u(6)), rgb(LINE)); c.textMid(r, z[i], u(17), rgb(TEXT), true);
      if (i == 2) { c.outline(r.inset(u(8)), 2 * s, rgb(TEXT), 1.8f * s); c.circle(r.x + r.w / 2.f, r.y + r.h / 2.f, 2.2f * s, rgb(TEXT)); }
      on(r, [this, i] { if (i == 2) { fit(); stale = true; } else zoomAt(mapR.x + mapR.w / 2, mapR.y + mapR.h / 2, i ? 0.7f : 1.43f); });
    }
  }
  void chip(Canvas& c, Rect r, const std::string& text, bool active, Colour k) {
    c.round(r, r.h / 2.f, active ? rgb(0x4A1D19, 0.96f) : rgb(PANEL, 0.9f)); c.outline(r, r.h / 2.f, over(r) ? rgb(DIM) : rgb(LINE)); c.textMid(r, text, u(12), active ? k : rgb(0x65717D), true);
  }
  void legend(Canvas& c) {
    if (tab == COMMAND) return;
    const int n = std::min<int>(6, int(world->factions.size())), lh = u(21), w = u(290), h = u(40) + (n + 2) * lh + u(6); const Rect r{mapR.x + u(12), mapR.y + mapR.h - h - u(12), w, h}; if (mapR.h < h + u(160)) return;
    c.round(r, float(u(8)), rgb(PANEL, 0.93f)); c.outline(r, float(u(8)), rgb(LINE)); hit(r, nullptr); c.text(r.x + u(12), r.y + u(10), t("SIDES IN THE WAR", "BANDOS"), u(11), rgb(DIM), true);
    int y = r.y + u(32);
    for (int i = 0; i < n; i++, y += lh) {
      const Faction& f = world->factions[i]; const Rect row{r.x + u(6), y - u(2), w - u(12), lh}; if (over(row) || f.id == selFaction) c.round(row, float(u(4)), rgb(0x4A1D19));
      c.round({r.x + u(12), y + u(3), u(12), u(12)}, float(u(3)), f.colour); c.text(r.x + u(32), y, c.ellipsis(f.name, u(12), w - u(100)), u(12), rgb(TEXT)); c.textRight(r.x + w - u(12), y, t.percent(f.occupation), u(12), rgb(DIM)); const int id = f.id; on(row, [this, id] { selFaction = selFaction == id ? -1 : id; stale = true; });
    }
    c.line(float(r.x + u(10)), float(y + u(10)), float(r.x + u(26)), float(y + u(10)), 3 * s, rgb(RED)); c.text(r.x + u(32), y, t("Front line", "Línea del frente"), u(12), rgb(TEXT)); y += lh;
    for (int i = 0; i < 4; i++) c.line(float(r.x + u(10) + i * u(4)), float(y + u(15)), float(r.x + u(14) + i * u(4)), float(y + u(4)), 1.3f * s, rgb(RED, 0.8f));
    c.text(r.x + u(32), y, t("Disputed ground", "Terreno disputado"), u(12), rgb(TEXT));
  }
  // ── the player, and the other players of the same nation ──
  void people(Canvas& c) {
    const You& y = lobby.you; if (!y.known) return;
    auto name = [&](float x, float z, const std::string& n, uint32_t k) { const int w = c.textWidth(n, u(12), true); c.textHalo(int(x) - w / 2, int(z) + u(11), n, u(12), rgb(k), true); };
    for (const Friend& f : y.friends) { const float x = sx(f.x), z = sy(f.y); c.circle(x, z, 7 * s, rgb(0x0B0F14)); c.circle(x, z, 5.2f * s, rgb(BLUE)); name(x, z, f.name, 0xBBDDF8); }
    if (!y.placed) return;
    const float x = sx(y.x), z = sy(y.y); c.circle(x, z, 20 * s, rgb(GREEN, 0.2f)); c.ring(x, z, 20 * s, 1.6f * s, rgb(GREEN, 0.9f)); c.circle(x, z, 8.5f * s, rgb(0xFFFFFF)); c.circle(x, z, 6 * s, rgb(0x1E9E62)); name(x, z + 10 * s, y.name, 0xFFFFFF);
  }
  void myself(Canvas& c) { // who you are, where you serve and where you are
    const You& y = lobby.you; if (!y.known || tab != MAP) return;
    const RealmWords w(t); struct Row { std::string k, v; uint32_t c; }; std::vector<Row> l; auto add = [&](const char* k, const std::string& v, uint32_t q = TEXT) { if (!v.empty()) l.push_back({k, v, q}); };
    add(t("Nation", "Nación"), y.nation.empty() ? t("None", "Ninguna") : y.nation); add(t("Role", "Cargo"), y.jailed ? roleOf(w, y) + t(" (in jail)", " (en la cárcel)") : roleOf(w, y), y.jailed ? RED : GOLD); add(t("Nobility", "Nobleza"), nobility(w, y), GOLD);
    if (!y.nation.empty()) add(t("Unit", "Unidad"), y.post.empty() ? t("None: join one in Command", "Ninguna: alístate en Mando") : serving(w, y), y.post.empty() ? DIM : TEXT);
    add(t("Near", "Cerca de"), y.placed ? y.site + " · " + t.region(y.region) : t("not in the world yet", "aún no estás en el mundo"), y.placed ? TEXT : DIM);
    if (y.placed) add(t("Land of", "Tierra de"), y.ground.empty() ? t("nobody", "nadie") : y.ground, y.relation == "enemy" ? RED : y.relation == "own" ? GREEN : y.relation == "ally" || y.relation == "vassal" ? BLUE : TEXT);
    const int lh = u(21), cw = u(330), ch = u(46) + int(l.size()) * lh + u(62); const Rect r{mapR.x + mapR.w - cw - u(12), mapR.y + mapR.h - ch - u(12), cw, ch}; if (mapR.h < ch + u(160) || mapR.w < cw + u(330)) return;
    c.round(r, float(u(8)), rgb(PANEL, 0.95f)); c.outline(r, float(u(8)), rgb(LINE)); hit(r, nullptr); c.text(r.x + u(14), r.y + u(12), c.ellipsis(y.name, u(16), cw - u(120), true), u(16), rgb(TEXT), true);
    if (y.placed) { const Rect q{r.x + cw - u(94), r.y + u(10), u(82), u(26)}; chip(c, q, t("Find me", "Ver dónde"), true, rgb(GREEN)); on(q, [this] { focus(lobby.you.x, lobby.you.y, 3.f); }); }
    int yy = r.y + u(44); for (const Row& q : l) { c.text(r.x + u(14), yy, q.k, u(12), rgb(DIM)); c.text(r.x + u(92), yy, c.ellipsis(q.v, u(12), cw - u(106), true), u(12), rgb(q.c), true); yy += lh; }
    const Rect d{r.x + u(12), yy + u(6), cw - u(24), u(26)}; const bool off = share == Share::Off; chip(c, d, std::string("Discord: ") + (off ? t("shows nothing", "no muestra nada") : share == Share::All ? t("shows everything", "lo muestra todo") : t("without my position", "sin mi posición")), !off, rgb(0xA5B0FF)); hit(d, [this] { share = Share((int(share) + 2) % 3); return Action::Discord; });
    const char* say = off ? "" : link == Link::None ? t("This server has not set Discord up yet.", "Este servidor aún no tiene Discord configurado.") : link == Link::Looking ? t("Discord is not open on this computer.", "Discord no está abierto en este equipo.") : link == Link::Open ? t("Connected to Discord.", "Conectado a Discord.") : t("Through the aow-discord helper.", "Mediante el ayudante aow-discord."); c.textMid({r.x, d.y + d.h + u(4), cw, u(18)}, say, u(11), rgb(DIM));
  }
  void tooltip(Canvas& c) {
    std::vector<std::pair<std::string, Colour>> l; const World& w = *world; const Faction* f = w.faction(hover.faction);
    if (hover.army >= 0) {
      const Army& a = w.armies[hover.army]; l.push_back({t("Army of ", "Ejército de ") + (f ? f->name : std::string("?")), rgb(TEXT)}); l.push_back({t.number(a.troops) + t(" troops · morale ", " soldados · moral ") + std::to_string(a.morale), rgb(DIM)});
      const Site* to = w.site(a.target); l.push_back({t.mission(a.mission) + (to && a.mission != "idle" ? " → " + to->name : ""), rgb(a.mission == "siege" || a.mission == "attack" ? RED : DIM)}); if (!a.general.empty()) l.push_back({t("General ", "General ") + a.general, rgb(DIM)});
    } else if (const Site* p = w.site(hover.site)) {
      l.push_back({p->name, rgb(TEXT)}); l.push_back({t.tier(p->tier) + " · " + (size_t(p->region) < w.regions.size() ? t.region(w.regions[p->region].name) : ""), rgb(DIM)});
      l.push_back({f ? f->name : t("Nobody's land", "Tierra de nadie"), f ? mix(f->colour, rgb(0xFFFFFF), 0.35f) : rgb(DIM)}); if (f) l.push_back({t("Garrison ", "Guarnición ") + t.number(p->garrison), rgb(DIM)});
    } else if (f) { l.push_back({f->name, rgb(TEXT)}); l.push_back({t.title(f->title) + " " + f->ruler, mix(f->colour, rgb(0xFFFFFF), 0.35f)}); l.push_back({places(f->places) + t(" · power ", " · poder ") + std::to_string(f->score), rgb(DIM)}); }
    if (l.empty()) return;
    if (const std::string q = tip(); !q.empty()) l.push_back({q, rgb(GREEN)});
    int tw = 0; for (size_t i = 0; i < l.size(); i++) tw = std::max(tw, c.textWidth(l[i].first, u(i ? 12 : 14), i == 0));
    Rect r{mx + u(18), my + u(14), tw + u(24), u(16) + int(l.size()) * u(20)}; if (r.x + r.w > mapR.x + mapR.w) r.x = mx - r.w - u(12); if (r.y + r.h > mapR.y + mapR.h) r.y = my - r.h - u(10);
    c.round(r, float(u(7)), rgb(0x170C0B, 0.96f)); c.outline(r, float(u(7)), rgb(0x6A3029)); for (size_t i = 0; i < l.size(); i++) c.text(r.x + u(12), r.y + u(8) + int(i) * u(20), l[i].first, u(i ? 12 : 14), l[i].second, i == 0);
  }

  void sidebar(Canvas& c, Rect b) {
    c.fill(b, rgb(PANEL)); c.fill({b.x, b.y, 1, b.h}, rgb(LINE)); const World& w = *world; const int x = b.x + u(16), iw = b.w - u(32); int y = b.y + u(12); const auto list = feed();
    const std::string sv[] = {t.number(double(w.factions.size())), t.number(double(w.wars.size())), t.number(double(w.armies.size())), t.number(double(list.size()))}; const char* sn[] = {t("nations", "naciones"), t("wars", "guerras"), t("armies", "ejércitos"), t("events", "eventos")};
    for (int i = 0; i < 4; i++) { const int q = x + i * iw / 4; c.text(q, y, sv[i], u(20), rgb(i == 1 ? RED : TEXT), true); c.text(q, y + u(27), sn[i], u(11), rgb(DIM)); }
    y += u(54); constexpr int D = 30; int act[D] = {}, top = 1; for (const Event& e : w.events) { const int d = w.day - e.day; if (d >= 0 && d < D && cats[group(e.category)] && (region < 0 || e.region == region)) top = std::max(top, ++act[D - 1 - d]); }
    c.text(x, y, t("Activity, last 30 days", "Actividad, últimos 30 días"), u(11), rgb(DIM)); y += u(19); for (int i = 0; i < D; i++) { const int h = std::max(1, act[i] * u(32) / top); c.fill({x + i * iw / D, y + u(32) - h, std::max(1, iw / D - 2), h}, act[i] ? rgb(RED, 0.45f + 0.55f * act[i] / top) : rgb(LINE)); }
    y += u(44); const int gw = u(36), gh = u(22); // the nine regions, laid out as on the map
    for (int i = 0; i < 9 && i < int(w.regions.size()); i++) { const Rect r{x + (i % 3) * (gw + u(3)), y + (i / 3) * (gh + u(3)), gw, gh}; c.round(r, float(u(4)), region == i ? rgb(BLUE) : rgb(over(r) ? 0x5A2A26 : CARD)); int n = 0; for (const Event& e : w.events) n += e.region == i && cats[group(e.category)] && w.day - e.day <= rangeDays(); c.textMid(r, std::to_string(n), u(11), rgb(region == i ? BG : DIM), true); on(r, [this, i] { region = region == i ? -1 : i; feedScroll = 0; }); }
    const int rx = x + 3 * (gw + u(3)) + u(10), rw = x + iw - rx; c.text(rx, y, t("Region", "Región"), u(11), rgb(DIM)); c.text(rx, y + u(16), c.ellipsis(region < 0 ? t("The whole map", "Todo el mapa") : t.region(w.regions[region].name), u(14), rw, true), u(14), rgb(TEXT), true);
    const char* rn[] = {t("7d", "7 d"), t("30d", "30 d"), t("90d", "90 d"), t("All", "Todo")}; for (int i = 0; i < 4; i++) { const Rect r{rx + i * rw / 4, y + u(45), rw / 4 - u(4), u(26)}; chip(c, r, rn[i], range == i, rgb(TEXT)); on(r, [this, i] { range = i; feedScroll = 0; }); }
    y += 3 * (gh + u(3)) + u(10); int qx = x; for (int i = 0; i < 5; i++) { const int cw = c.textWidth(groupName(i), u(12), true) + u(18); if (qx + cw > x + iw) { qx = x; y += u(31); } const Rect r{qx, y, cw, u(26)}; chip(c, r, groupName(i), cats[i], groupColour(i)); on(r, [this, i] { cats[i] = !cats[i]; feedScroll = 0; }); qx += cw + u(6); }
    y += u(38); c.fill({b.x, y - u(1), b.w, 1}, rgb(LINE)); feedR = {b.x, y, b.w, b.y + b.h - y}; const int ch = cardH(); feedMax = std::max(0, int(list.size()) * ch + u(8) - feedR.h); feedScroll = std::clamp(feedScroll, 0, feedMax); c.clip(feedR);
    if (list.empty()) c.textMid({feedR.x, feedR.y + u(20), feedR.w, u(30)}, t("Nothing here. Widen the filters.", "Nada por aquí. Amplía los filtros."), u(13), rgb(DIM));
    for (size_t i = 0; i < list.size(); i++) {
      const Rect r{x - u(6), feedR.y + u(6) + int(i) * ch - feedScroll, iw + u(6), ch - u(6)}; if (r.y + r.h < feedR.y || r.y > feedR.y + feedR.h) continue;
      const Event& e = *list[i]; const Colour k = groupColour(group(e.category)); c.round(r, float(u(7)), rgb(e.id == selEvent ? 0x4A1D19 : over(r) ? 0x361A17 : CARD)); c.round({r.x, r.y + u(8), u(3), r.h - u(16)}, float(u(1)), k);
      c.text(r.x + u(13), r.y + u(8), groupName(group(e.category)), u(11), k, true); c.textRight(r.x + r.w - u(10), r.y + u(8), t.ago(w.day - e.day), u(11), rgb(DIM)); int ly = r.y + u(25); for (const std::string& line : c.wrap(t.event(w, e), u(13), r.w - u(24), 2)) { c.text(r.x + u(13), ly, line, u(13), rgb(TEXT)); ly += u(18); }
      if (e.region >= 0 && size_t(e.region) < w.regions.size()) c.text(r.x + u(13), r.y + r.h - u(17), t.region(w.regions[e.region].name), u(10), rgb(DIM));
      const int top_ = std::max(r.y, feedR.y); const Event copy = e; on({r.x, top_, r.w, r.y + r.h - top_}, [this, copy] { openEvent(copy); });
    }
    scrollbar(c, feedR, feedScroll, feedMax); c.clipAll();
  }
  void scrollbar(Canvas& c, Rect r, int at, int max) { if (max <= 0) return; const int h = std::max(u(24), r.h * r.h / (r.h + max)); c.round({r.x + r.w - u(6), r.y + (r.h - h) * at / max, u(4), h}, float(u(2)), rgb(0x4A5866)); }

  // ── factions ──
  void factions(Canvas& c, Rect b) {
    const World& w = *world; const int side = u(400); const Rect tb{b.x, b.y, b.w - side, b.h}; const int rh = u(58), head = u(40);
    auto mine = w.players.find(player); const int own = mine == w.players.end() ? -1 : mine->second; const int sel = selFaction >= 0 ? selFaction : own >= 0 && w.faction(own) ? own : w.factions.empty() ? -1 : w.factions[0].id;
    const int x0 = tb.x + u(16), aw = tb.w - u(32); struct Col { const char* name; float at; bool right; };
    const Col col[] = {{"#", 0, false}, {t("Faction and ruler", "Facción y gobernante"), 0.035f, false}, {t("Occupation", "Ocupación"), 0.36f, false}, {t("Armies", "Ejércitos"), 0.565f, true}, {t("Cities", "Ciudades"), 0.64f, true}, {"Cats", 0.72f, true}, {t("Routes", "Rutas"), 0.775f, true}, {t("Allies", "Aliados"), 0.84f, true}, {t("Power", "Poder"), 0.865f, false}};
    c.fill({tb.x, tb.y, tb.w, head}, rgb(PANEL)); for (const Col& q : col) { const int x = x0 + int(aw * q.at); if (q.right) c.textRight(x, tb.y + u(13), q.name, u(11), rgb(DIM), true); else c.text(x, tb.y + u(13), q.name, u(11), rgb(DIM), true); }
    tableR = {tb.x, tb.y + head, tb.w, tb.h - head}; tableMax = std::max(0, int(w.factions.size()) * rh - tableR.h); tableScroll = std::clamp(tableScroll, 0, tableMax); c.fill(tableR, rgb(BG)); /* opaque: the background picture stays behind the table */ c.clip(tableR); const int best = std::max(1, w.factions.empty() ? 1 : w.factions[0].score);
    for (size_t i = 0; i < w.factions.size(); i++) {
      const Faction& f = w.factions[i]; const Rect r{tb.x, tableR.y + int(i) * rh - tableScroll, tb.w, rh}; if (r.y + r.h < tableR.y || r.y > tableR.y + tableR.h) continue;
      auto X = [&](int k) { return x0 + int(aw * col[k].at); }; const int my1 = r.y + u(20);
      if (f.id == sel) c.fill(r, rgb(0x3A1916)); else if (over(r)) c.fill(r, rgb(0x2A1514)); else if (i % 2) c.fill(r, rgb(0x1A0E0D)); c.fill({r.x, r.y, u(4), r.h}, f.colour);
      c.text(X(0), my1, std::to_string(i + 1), u(13), rgb(DIM)); const int nameW = X(2) - X(1) - u(14); const std::string you = f.id == own ? t("  YOU", "  TÚ") : ""; const int yw = you.empty() ? 0 : c.textWidth(you, u(11), true);
      int e = c.text(X(1), r.y + u(9), c.ellipsis(f.name, u(15), nameW - yw, true), u(15), rgb(TEXT), true); if (yw) c.text(e, r.y + u(12), you, u(11), rgb(GREEN), true);
      c.text(X(1), r.y + u(31), c.ellipsis((f.ruler.empty() ? "—" : t.title(f.title) + " " + f.ruler) + " · " + t.rank(f.rank), u(12), nameW), u(12), mix(f.colour, rgb(0xFFFFFF), 0.45f));
      int lead = -1; for (size_t k = 0; k < f.regions.size(); k++) if (f.regions[k] > 0 && (lead < 0 || f.regions[k] > f.regions[lead])) lead = int(k);
      const int bw = int(aw * 0.14f); c.text(X(2), r.y + u(8), t.percent(f.occupation), u(13), rgb(TEXT)); if (lead >= 0) c.text(X(2), r.y + u(26), c.ellipsis(t.region(w.regions[lead].name), u(11), bw), u(11), rgb(DIM)); bar(c, {X(2), r.y + u(44), bw, u(5)}, f.occupation / std::max(1.f, maxOccupation()), f.colour);
      c.textRight(X(3), r.y + u(10), std::to_string(f.armies), u(14), rgb(TEXT), true); c.textRight(X(3), r.y + u(31), t.compact(f.troops) + t(" men", " sold."), u(11), rgb(DIM)); c.textRight(X(4), r.y + u(10), std::to_string(f.cities), u(14), rgb(TEXT), true); c.textRight(X(4), r.y + u(31), places(f.places), u(11), rgb(DIM));
      c.textRight(X(5), my1, t.compact(f.cats), u(13), rgb(GOLD), true); c.textRight(X(6), my1, std::to_string(f.routes), u(13), rgb(TEXT)); c.textRight(X(7), my1, std::to_string(f.allies.size()), u(13), rgb(f.allies.empty() ? DIM : BLUE)); if (!f.wars.empty()) c.textRight(X(7), r.y + u(38), std::to_string(f.wars.size()) + (f.wars.size() == 1 ? t(" war", " guerra") : t(" wars", " guerras")), u(10), rgb(RED));
      c.text(X(8), r.y + u(10), std::to_string(f.score), u(16), rgb(TEXT), true); bar(c, {X(8), r.y + u(38), x0 + aw - X(8), u(7)}, float(f.score) / best, rgb(GREEN));
      const int top_ = std::max(r.y, tableR.y), id = f.id; on({r.x, top_, r.w, r.y + r.h - top_}, [this, id] { selFaction = id; stale = true; });
    }
    scrollbar(c, tableR, tableScroll, tableMax); c.clipAll(); c.fill({tb.x, tb.y + head - 1, tb.w, 1}, rgb(LINE)); if (const Faction* f = w.faction(sel)) detail(c, {b.x + b.w - side, b.y, side, b.h}, *f);
  }
  float maxOccupation() const { float m = 0; for (const Faction& f : world->factions) m = std::max(m, f.occupation); return m; }
  void bar(Canvas& c, Rect r, float k, Colour q) { c.round(r, r.h / 2.f, rgb(LINE)); r.w = int(r.w * std::clamp(k, 0.f, 1.f)); if (r.w > 0) c.round(r, r.h / 2.f, q); }

  void detail(Canvas& c, Rect b, const Faction& f) {
    const World& w = *world; c.fill(b, rgb(PANEL)); c.fill({b.x, b.y, 1, b.h}, rgb(LINE)); c.fill({b.x + 1, b.y, b.w - 1, u(5)}, f.colour); c.clip(b); const int x = b.x + u(20), iw = b.w - u(40); int y = b.y + u(20);
    for (const std::string& l : c.wrap(f.name, u(20), iw, 2, true)) { c.text(x, y, l, u(20), rgb(TEXT), true); y += u(27); } c.text(x, y, c.ellipsis(t.title(f.title) + " " + f.ruler, u(14), iw), u(14), mix(f.colour, rgb(0xFFFFFF), 0.45f)); y += u(30);
    c.text(x, y, t("POWER SCORE", "PUNTUACIÓN DE PODER"), u(11), rgb(DIM), true); c.textRight(x + iw, y - u(9), std::to_string(f.score), u(24), rgb(TEXT), true); y += u(26);
    static const char* en[] = {"Military", "Territory", "Economy", "Diplomacy", "Trade"}; static const char* es[] = {"Ejército", "Territorio", "Economía", "Diplomacia", "Comercio"}; static const int most[] = {300, 250, 200, 150, 100}; static const uint32_t col[] = {RED, 0xFF9A3C, GOLD, BLUE, GREEN};
    for (int i = 0; i < 5; i++, y += u(23)) { c.text(x, y, t.es ? es[i] : en[i], u(12), rgb(TEXT)); bar(c, {x + u(90), y + u(6), iw - u(158), u(7)}, float(f.power[i]) / most[i], rgb(col[i])); c.textRight(x + iw, y, std::to_string(f.power[i]) + " / " + std::to_string(most[i]), u(11), rgb(DIM)); }
    y += u(12); const std::pair<std::string, std::string> facts[] = {{t("Troops", "Soldados"), t.number(f.troops)}, {t("Population", "Población"), t.number(f.population)}, {t("Cats in reserve", "Cats en reserva"), t.number(f.cats)}, {t("Towns and cities", "Pueblos y ciudades"), std::to_string(f.towns) + " + " + std::to_string(f.cities)}, {t("Trade routes", "Rutas comerciales"), std::to_string(f.routes)}, {t("Influence", "Influencia"), std::to_string(f.influence)}, {t("Unity", "Unidad"), std::to_string(f.cohesion) + " / 100"}};
    for (const auto& [k, v] : facts) { c.text(x, y, k, u(13), rgb(DIM)); c.textRight(x + iw, y, v, u(13), rgb(TEXT), true); y += u(22); }
    y += u(12); c.text(x, y, t("OCCUPIED REGIONS", "REGIONES OCUPADAS"), u(11), rgb(DIM), true); y += u(22); std::vector<int> total(w.regions.size(), 0); for (const Site& p : w.sites) if (size_t(p.region) < total.size()) total[p.region]++;
    std::vector<int> order; for (size_t i = 0; i < f.regions.size(); i++) if (f.regions[i] > 0) order.push_back(int(i)); std::sort(order.begin(), order.end(), [&](int a, int q) { return f.regions[a] > f.regions[q]; });
    for (size_t i = 0; i < order.size() && i < 6; i++, y += u(22)) { const int k = order[i]; c.text(x, y, t.region(w.regions[k].name), u(12), rgb(TEXT)); bar(c, {x + u(150), y + u(6), iw - u(212), u(7)}, float(f.regions[k]) / std::max(1, total[k]), f.colour); c.textRight(x + iw, y, std::to_string(f.regions[k]) + " / " + std::to_string(total[k]), u(11), rgb(DIM)); }
    auto people = [&](const char* head, const std::vector<int>& ids, Colour k) {
      if (ids.empty() || y > b.y + b.h - u(130)) return;
      y += u(12); c.text(x, y, head, u(11), rgb(DIM), true); y += u(20); size_t n = 0;
      for (int id : ids) { const Faction* g = w.faction(id); if (!g) continue; if (n++ == 4) { c.text(x, y, "+" + std::to_string(ids.size() - 4), u(12), rgb(DIM)); y += u(20); break; } const Rect r{x, y, iw, u(20)}; c.circle(float(x + u(5)), float(y + u(9)), 4.5f * s, g->colour); c.text(x + u(18), y, c.ellipsis(g->name, u(13), iw - u(20)), u(13), over(r) ? rgb(0xFFFFFF) : k); on(r, [this, id] { selFaction = id; stale = true; }); y += u(20); }
    };
    if (f.lord >= 0) people(t("VASSAL OF", "VASALLO DE"), {f.lord}, rgb(GOLD));
    people(t("AT WAR WITH", "EN GUERRA CON"), f.wars, rgb(0xFF8D84)); people(t("ALLIES", "ALIADOS"), f.allies, rgb(0x9CCBF2)); people(t("VASSALS", "VASALLOS"), f.vassals, rgb(GOLD));
    const Rect go{x, b.y + b.h - u(54), iw, u(38)}; c.fill({b.x + 1, go.y - u(10), b.w - 1, u(64)}, rgb(PANEL)); c.round(go, float(u(7)), rgb(over(go) ? 0x63261F : 0x4A1D19)); c.textMid(go, t("Show on the map", "Ver en el mapa"), u(14), rgb(TEXT), true);
    const int id = f.id; on(go, [this, id] { selFaction = id; selEvent = -1; tab = 0; float ax = 0, ay = 0; int n = 0; for (const Site& p : world->sites) if (p.owner == id) { ax += p.x; ay += p.y; n++; } if (n) { zoom = 1.6f; focus(ax / n, ay / n, 1.6f); } stale = true; }); c.clipAll();
  }
};

}  // namespace aow
