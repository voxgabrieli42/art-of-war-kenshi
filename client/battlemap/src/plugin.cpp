// KenshiAoW.dll: the Battle Map inside Kenshi, and the way into the shared world (pick a character and a nation). Ogre loads it from Plugins_x64.cfg, next to the KenshiMP client.
//
// It uses no fixed game addresses, so it does not care which Kenshi build runs it:
//   screen    IDXGISwapChain::Present. The finished picture is copied over the frame; the game's D3D11 state is never touched.
//   keyboard  DirectInput, which is how Kenshi reads keys. The game no longer sees F1, and F6 reaches it as F1 (the tutorial).
//   mouse     While the map is open, the game sees no clicks and no wheel.
//   Discord   The activity goes to the Discord on this computer through its local pipe. Under Proton there is none: client/linux/aow-discord.py passes on a file.
//   games     Starting, loading and saving go through Kenshi's own SaveManager, found by its shape (locate.hpp). If it is not found, the player is told what to click.
// Only the worker thread draws and only the network thread talks to the server, so the game never waits for either.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define DIRECTINPUT_VERSION 0x0800
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <windowsx.h>
#include <d3d11.h>
#include <dinput.h>
#include <bcrypt.h>
#include <shlobj.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <ctime>
#include <deque>
#include <fstream>
#include <mutex>
#include <thread>
#define STB_TRUETYPE_IMPLEMENTATION
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_PNG
#define STBI_ONLY_JPEG
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#include "fonts.hpp"
#include "locate.hpp"
#include "trade.hpp"
#include "handover.hpp"

using namespace aow;
using Clock = std::chrono::steady_clock;

namespace {

// ── log: KenshiAoW.log next to the plugin ──
std::string g_dir; std::mutex g_logLock; int g_logLines = 0;
__attribute__((format(__MINGW_PRINTF_FORMAT, 1, 2))) void say(const char* f, ...) {
  std::lock_guard<std::mutex> l(g_logLock); if (g_logLines++ > 2000) return;
  FILE* o = std::fopen((g_dir + "KenshiAoW.log").c_str(), g_logLines == 1 ? "w" : "a"); if (!o) return;
  SYSTEMTIME t; GetLocalTime(&t); std::fprintf(o, "%02d:%02d:%02d ", t.wHour, t.wMinute, t.wSecond); va_list a; va_start(a, f); __mingw_vfprintf(o, f, a); va_end(a); std::fputc('\n', o); std::fclose(o);
}

// ── shared state ──
std::atomic<bool> g_open{false}; std::atomic<int> g_w{0}, g_h{0}, g_mx{0}, g_my{0}; std::atomic<HWND> g_hwnd{nullptr}; std::atomic<bool> g_multiplayer{false}; std::atomic<int> g_joinRow{-1}, g_fkey{0}; /* g_fkey: F2, F3 or F4, for the drawing thread */ std::vector<std::string> g_rows; void kmpServer(std::string& server, std::string& name); /* g_rows: KenshiMP's server browser as it read it at the start, fixed from then on */ std::atomic<ULONGLONG> g_closedAt{0}; std::atomic<bool> g_place{false}; // g_place: put the pointer where the mouse already is
struct Input { enum Kind { Move, Press, Release, Wheel, KeyDown, Char, Command } kind; int x, y, v; };
std::mutex g_lock; std::condition_variable g_wake; std::deque<Input> g_input; std::shared_ptr<World> g_fresh; Net g_net; Clock::time_point g_netAt; std::string g_player; bool g_dirty = true;
std::mutex g_frameLock; std::vector<uint8_t> g_frame; int g_fw = 0, g_fh = 0; uint64_t g_frameNo = 0; // the last finished picture
std::condition_variable g_poll; std::mutex g_pollLock; bool g_pollNow = false;
Lobby g_lobby; int g_lobbyNo = 0; std::string g_order; std::atomic<bool> g_showPlay{false}, g_auto{false}; // the player's characters, and what the player asked for (under g_lock)

Trade g_trade; int g_tradeNo = 0; std::deque<std::string> g_deals; std::atomic<bool> g_wantsTrade{false}; // Crimson Caravan, and what the player wants of it (under g_lock)
Chat g_chat; int g_chatNo = 0; std::deque<std::string> g_says; // what the players say to each other, and what this one said on the map (under g_lock)
Realm g_realm; int g_realmNo = 0; std::deque<std::string> g_orders; std::atomic<bool> g_wantsRealm{false}; // the nation's government, and orders to it (under g_lock)
std::atomic<int> g_share{int(Share::All)}, g_link{int(Link::None)}; void keepShare(); // Discord: what the player allows, and whether it works
void post(Input i) { { std::lock_guard<std::mutex> l(g_lock); if (i.kind == Input::Move && !g_input.empty() && g_input.back().kind == Input::Move) g_input.back() = i; else if (g_input.size() < 512) g_input.push_back(i); } g_wake.notify_one(); }
// The game may read the key or click that closed the map a little after we did, so it stays shut out for a moment.
bool shutOut() { return g_open || GetTickCount64() - g_closedAt < 300; }
void poll();
void setOpen(bool on) { if (!on && g_open) g_closedAt = GetTickCount64(); if (g_open.exchange(on) == on) return; { std::lock_guard<std::mutex> l(g_lock); g_dirty = true; g_input.clear(); g_input.push_back({Input::Release, 0, 0, 0}); } g_wake.notify_one(); poll(); }

void poll() { { std::lock_guard<std::mutex> l(g_pollLock); g_pollNow = true; } g_poll.notify_one(); }

// ── Kenshi's saved games ──
constexpr const char* START = "21-kenshi-online.mod"; // the "Multiplayer" start of kenshi-online.mod
constexpr int SAVE_EVERY = 600, FIRST_SAVE = 60, GO_ON = 6; // seconds
struct GameString { union { char near_[16]; const char* text; }; size_t size, room; void* spare; }; // std::string as Kenshi's compiler (Visual C++ 2010) lays it out
struct Task { enum Kind { None, New, Load, Save } kind = None; std::string name; Clock::time_point since; };
std::atomic<bool> g_located{false}; Kenshi g_kenshi; // written once, before g_located
std::mutex g_gameLock; Task g_task; Game g_game; std::string g_playing; std::vector<std::string> g_savePaths; Clock::time_point g_enteredAt, g_savedAt, g_saveDue;
// A handover in the middle of the game: save, change the saved game, load it. While it lasts nothing else may save.
enum class Swap { None, Wanted, Saved, Editing, Load, Loaded, Failed }; Swap g_swap = Swap::None; Clock::time_point g_swapAt; // under g_gameLock

int order(char* manager) { int v; std::memcpy(&v, manager + 0xA0, 4); return v; } // the order SaveManager has yet to carry out: 1 save, 2 load, 4 new game
std::string gameString(const char* at) {
  GameString s; std::memcpy(&s, at, sizeof s); if (s.size > 600 || s.room < s.size || s.room > 4096) return {};
  const char* p = s.room < 16 ? at : s.text; if (s.room >= 16 && IsBadReadPtr(p, s.size)) return {};
  return std::string(p, s.size);
}
bool give(Task::Kind kind, const std::string& name) { // false: the game does not take orders at this moment
  char* base = reinterpret_cast<char*>(GetModuleHandleA(nullptr)); char* m = static_cast<char*>(reinterpret_cast<void* (*)()>(base + g_kenshi.manager)()); if (!m || order(m)) return false;
  GameString s{}; s.size = name.size(); s.room = std::max<size_t>(name.size(), 15); if (name.size() < 16) std::memcpy(s.near_, name.c_str(), name.size() + 1); else s.text = name.c_str();
  if (kind == Task::Save) reinterpret_cast<void (*)(void*, const GameString*, bool)>(base + g_kenshi.save)(m, &s, false); else reinterpret_cast<void (*)(void*, const GameString*)>(base + (kind == Task::New ? g_kenshi.newGame : g_kenshi.load))(m, &s);
  return order(m) == (kind == Task::New ? 4 : kind == Task::Load ? 2 : 1);
}

// Runs on the thread where the game reads the keyboard: the same place where Kenshi itself handles the quick-save key.
void gameTick() {
  if (!g_located) return;
  std::unique_lock<std::mutex> l(g_gameLock, std::try_to_lock); if (!l) return;
  char* base = reinterpret_cast<char*>(GetModuleHandleA(nullptr)); auto at = [base](uint32_t where) { char* p; std::memcpy(&p, base + where, sizeof p); return p; };
  const auto now = Clock::now(); const bool menu = at(g_kenshi.title) != nullptr, wasMenu = g_game.menu; g_game.menu = menu; g_game.editing = at(g_kenshi.editor) != nullptr; bool close = false;
  if (menu && g_savePaths.size() < 4) { char* m = static_cast<char*>(reinterpret_cast<void* (*)()>(base + g_kenshi.manager)()); if (m) { for (int f : {0x50, 0x78}) { const std::string p = gameString(m + f); g_savePaths.push_back(p); say("saved games in: %s", p.c_str()); } while (g_savePaths.size() < 4) g_savePaths.push_back(""); } }
  if (g_game.entering && !menu) { g_game.entering = false; close = true; g_saveDue = now + std::chrono::seconds(FIRST_SAVE); say("in the world as %s", g_playing.c_str()); }
  else if (!g_game.entering && menu && !wasMenu) { g_playing.clear(); g_game.character.clear(); g_task = {}; if (g_swap == Swap::Wanted || g_swap == Swap::Saved) g_swap = Swap::Failed; } // back in the main menu
  if (menu && g_swap == Swap::Load) { g_swap = Swap::Loaded; g_task = {}; } // it is loaded when the player goes in again
  if (g_swap == Swap::Load && g_task.kind == Task::None) g_task = {Task::Load, g_playing, now};
  if (g_game.entering && now - g_enteredAt > std::chrono::seconds(g_task.kind == Task::None ? 60 : 8)) { say("the game did not take the order"); g_game.entering = false; g_game.stuck = true; g_task = {}; g_playing.clear(); }

  if (!menu && !g_playing.empty() && !g_game.editing) {
    char* zones = at(g_kenshi.zones); int phase = 1; if (zones) std::memcpy(&phase, zones + g_kenshi.loading, 4);
    if (g_task.kind == Task::None && (g_swap == Swap::Wanted || (g_swap == Swap::None && now >= g_saveDue))) g_task = {Task::Save, g_playing, now};
    if (g_task.kind == Task::Save && phase) { if (g_swap == Swap::Wanted && now - g_swapAt > std::chrono::seconds(30)) { g_swap = Swap::Failed; g_task = {}; } l.unlock(); if (close) setOpen(false); return; } // land is still loading
  } else if (!menu) g_saveDue = std::max(g_saveDue, now + std::chrono::seconds(FIRST_SAVE)); // never right after the character editor
  if (g_swap == Swap::Wanted && now - g_swapAt > std::chrono::seconds(60)) g_swap = Swap::Failed;
  if (g_task.kind != Task::None && give(g_task.kind, g_task.name)) {
    say("%s %s", g_task.kind == Task::New ? "new game" : g_task.kind == Task::Load ? "loading" : "saving", g_task.name.c_str());
    if (g_task.kind == Task::Save) { g_savedAt = now; g_game.savedAgo = 0; g_saveDue = now + std::chrono::seconds(SAVE_EVERY); if (g_swap == Swap::Wanted) { g_swap = Swap::Saved; g_swapAt = now; } }
    if (g_task.kind == Task::Load && g_swap == Swap::Load) { g_swap = Swap::Loaded; g_saveDue = now + std::chrono::seconds(FIRST_SAVE); close = true; }
    g_task = {};
  } else if (g_task.kind == Task::Save && now - g_task.since > std::chrono::seconds(30)) { say("could not save now"); g_task = {}; if (g_swap == Swap::Wanted) g_swap = Swap::Failed; g_saveDue = now + std::chrono::seconds(60); }
  else if (g_task.kind == Task::Load && g_swap == Swap::Load && now - g_task.since > std::chrono::seconds(15)) { say("could not load now"); g_task = {}; g_swap = Swap::Failed; }
  l.unlock(); if (close) setOpen(false);
}
Game gameNow() { std::lock_guard<std::mutex> l(g_gameLock); Game g = g_game; g.can = g_located; if (g.savedAgo >= 0) g.savedAgo = int(std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - g_savedAt).count()); return g; }

std::string saveDir(const std::string& name) { // "": there is none
  if (!plainSave(name)) return {};
  std::vector<std::string> in{"save"}; char p[MAX_PATH]; if (SUCCEEDED(SHGetFolderPathA(nullptr, CSIDL_LOCAL_APPDATA, nullptr, 0, p))) in.push_back(std::string(p) + "\\kenshi\\save"); { std::lock_guard<std::mutex> l(g_gameLock); for (const std::string& q : g_savePaths) if (!q.empty()) in.push_back(q); }
  for (std::string q : in) { if (q.back() != '\\' && q.back() != '/') q += '\\'; if (GetFileAttributesA((q + name + "\\quick.save").c_str()) != INVALID_FILE_ATTRIBUTES) return q + name; }
  return {};
}
bool hasSave(const std::string& name) { return !saveDir(name).empty(); }
bool spanish();
void enter(const Character& c, bool made) { // the server agreed: into the world
  const bool load = !made && hasSave(c.save), es = spanish(); std::lock_guard<std::mutex> l(g_gameLock); g_game.character = c.name; g_game.savedAgo = -1; g_playing = c.save; g_enteredAt = Clock::now();
  g_game.start = load ? std::string(es ? "CARGAR PARTIDA  >  " : "LOAD GAME  >  ") + c.save : std::string(es ? "NUEVA PARTIDA  >  Multiplayer      (guárdala como " : "NEW GAME  >  Multiplayer      (save it as ") + c.save + ")";
  if (!g_located) { g_game.stuck = true; return; }
  g_game.stuck = false; g_game.entering = true; g_task = {load ? Task::Load : Task::New, load ? c.save : START, g_enteredAt};
}
void locate() {
  const uint8_t* b = reinterpret_cast<const uint8_t*>(GetModuleHandleA(nullptr)); const auto* dos = reinterpret_cast<const IMAGE_DOS_HEADER*>(b); const auto* nt = reinterpret_cast<const IMAGE_NT_HEADERS64*>(b + dos->e_lfanew);
  g_kenshi = Locator(b, nt->OptionalHeader.SizeOfImage).find();
  if (g_kenshi.missing.empty()) { say("games: new %x load %x save %x", g_kenshi.newGame, g_kenshi.load, g_kenshi.save); g_located = true; } else say("games: cannot start them in this build of Kenshi (no %s)", g_kenshi.missing.c_str());
}

// ── drawing thread ──
std::string slurp(const std::string& p, size_t most = 1 << 20) { std::ifstream f(p, std::ios::binary); std::string s; if (!f) return s; s.resize(most); f.read(&s[0], std::streamsize(most)); s.resize(size_t(f.gcount())); return s; }
bool spanish() {
  for (const std::string& p : {g_dir + "settings.cfg", std::string("settings.cfg")}) {
    std::string s = slurp(p); for (char& c : s) c = char(std::tolower(static_cast<unsigned char>(c)));
    for (size_t i = s.find("language"); i != std::string::npos; i = s.find("language", i + 8)) { if (i && s[i - 1] != '\n') continue; size_t e = s.find('=', i), n = s.find('\n', i); if (e < n) { e = s.find_first_not_of(" \t", e + 1); return e != std::string::npos && s.compare(e, 2, "es") == 0; } }
  }
  return PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_SPANISH;
}

void drawLoop() {
  static Font regular, bold; if (!regular.load(font_regular) || !bold.load(font_bold)) { say("fonts failed"); return; }
  Canvas c; c.regular = &regular; c.bold = &bold; Ui ui;
  for (const char* n : {"KenshiAoW_background.jpg", "KenshiAoW_background.png"}) { int w = 0, h = 0, k = 0; if (unsigned char* d = stbi_load((g_dir + n).c_str(), &w, &h, &k, 4)) { if (w > 0 && h > 0 && w <= 4096 && h <= 4096) { auto p = std::make_shared<Picture>(); p->w = w; p->h = h; p->px.assign(d, d + size_t(w) * h * 4); ui.backdropPicture = p; say("background: %s, %dx%d", n, w, h); } else say("background: %s is %dx%d, larger than 4096x4096: not used", n, w, h); stbi_image_free(d); if (ui.backdropPicture) break; } } ui.t.es = spanish(); say("language: %s", ui.t.es ? "es" : "en"); int lastAge = -2, lastW = 0, lastH = 0, lobbyNo = 0, realmNo = 0, tradeNo = 0, chatNo = 0; bool armed = false, moving = false; Clock::time_point goAt{}; // moving: the last picture has something that moves by itself
  for (;;) {
    std::deque<Input> in; std::shared_ptr<World> fresh; Net net; std::string player; bool dirty, news, ruled, traded; Lobby lobby; Realm realm; Trade trade; Chat chat; bool chatted;
    {
      std::unique_lock<std::mutex> l(g_lock); g_wake.wait_for(l, std::chrono::milliseconds(g_open ? (moving ? 70 : 250) : 2000), [] { return g_dirty || !g_input.empty() || (g_fresh && g_open); });
      chatted = chatNo != g_chatNo; if (chatted) { chatNo = g_chatNo; chat = g_chat; }
      in.swap(g_input); if (g_open) fresh.swap(g_fresh); dirty = g_dirty; g_dirty = false; news = lobbyNo != g_lobbyNo; if (news) { lobbyNo = g_lobbyNo; lobby = g_lobby; } ruled = realmNo != g_realmNo; if (ruled) { realmNo = g_realmNo; realm = g_realm; } traded = tradeNo != g_tradeNo; if (traded) { tradeNo = g_tradeNo; trade = g_trade; } net = g_net; player = g_player; net.age = net.status ? int(std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - g_netAt).count()) : -1;
    }
    try {
      if (news) { for (Character& q : lobby.characters) q.saved = hasSave(q.save); ui.setLobby(lobby); } // also before the first picture
      if (ruled) ui.setRealm(realm);
      if (traded) ui.setTrade(trade);
      if (chatted) { ui.setChat(chat); dirty = true; }
      const int fkey = g_fkey.exchange(0); // taken even when the window is too small, so that it does not go off seconds later
      const int w = g_w, h = g_h; if (w < 200 || h < 150) continue;
      if (const int f = fkey) { const bool want = ui.functionKey(f, g_open); if (want && !g_open) g_place = true; setOpen(want); dirty = true; }
      { Servers v; v.rows = g_rows; kmpServer(v.now, v.name); ui.setServers(std::move(v)); }
      ui.resize(w, h); ui.player = player; if (fresh) ui.setWorld(std::move(*fresh)); ui.setNet(net); ui.setGame(gameNow()); if (ui.setShare(Share(g_share.load()), Link(g_link.load()))) dirty = true; if (g_showPlay.exchange(false)) { ui.show(2); armed = g_auto.exchange(false); goAt = {}; } Action act = Action::None;
      // Straight on with the character played last, unless the player touches anything in the next seconds.
      const int counted = ui.seconds; for (const Input& i : in) if (i.kind == Input::Press || i.kind == Input::KeyDown || i.kind == Input::Char || i.kind == Input::Wheel || i.kind == Input::Command) armed = false;
      if (!g_open || !ui.canGoOn()) goAt = {}; else if (armed && goAt == Clock::time_point{}) goAt = Clock::now() + std::chrono::seconds(GO_ON);
      if (!armed || goAt == Clock::time_point{}) ui.seconds = 0;
      else if (const auto left = std::chrono::duration_cast<std::chrono::milliseconds>(goAt - Clock::now()).count(); left > 0) ui.seconds = int(left + 999) / 1000;
      else { armed = false; ui.seconds = 0; if (ui.goOn() == Action::Play) { say("going on with the last character"); { std::lock_guard<std::mutex> l(g_lock); g_order = ui.order; g_lobby.busy = true; } poll(); } }
      if (counted != ui.seconds) dirty = true;
      for (const Input& i : in) {
        switch (i.kind) { case Input::Move: ui.move(i.x, i.y); break; case Input::Press: act = ui.press(i.x, i.y, i.v != 0); break; case Input::Command: act = ui.command(i.x, i.y); break; case Input::Release: ui.release(); break; case Input::Wheel: ui.wheel(i.x, i.y, i.v); break; case Input::KeyDown: act = ui.key(Key(i.v)); break; case Input::Char: ui.type(uint32_t(i.v)); break; }
        if (act == Action::Play) { { std::lock_guard<std::mutex> l(g_lock); g_order = ui.order; g_lobby.busy = true; } poll(); act = Action::None; }
        if (act == Action::Order) { { std::lock_guard<std::mutex> l(g_lock); for (const std::string& o : ui.orders) if (g_orders.size() < 64) g_orders.push_back(o); } poll(); act = Action::None; }
        if (act == Action::Trade) { { std::lock_guard<std::mutex> l(g_lock); for (const std::string& o : ui.orders) if (g_deals.size() < 64) g_deals.push_back(o); } poll(); act = Action::None; }
        if (act == Action::Chat) { { std::lock_guard<std::mutex> l(g_lock); for (const std::string& o : ui.sayings) if (g_says.size() < 16) g_says.push_back(o); } ui.sayings.clear(); poll(); act = Action::None; } // the map stays open
        if (act == Action::Join) g_joinRow = ui.joinRow; // the map closes: KenshiMP's menu has to be seen
        if (act == Action::Handover) { { std::lock_guard<std::mutex> l(g_gameLock); if (!g_playing.empty() && g_swap == Swap::None) { g_swap = Swap::Wanted; g_swapAt = Clock::now(); } } poll(); act = Action::None; }
        if (act == Action::Discord) { g_share = int(ui.share); keepShare(); act = Action::None; }
        if (act == Action::Save) { std::lock_guard<std::mutex> l(g_gameLock); if (!g_playing.empty()) g_saveDue = Clock::now(); act = Action::None; }
        if (act != Action::None) break;
      }
      if (const bool want = ui.wantsTrade() && act == Action::None; g_wantsTrade.exchange(want) != want && want) poll();
      if (const bool want = ui.wantsRealm() && act == Action::None; g_wantsRealm.exchange(want) != want && want) poll();
      if (act == Action::Multiplayer) g_multiplayer = true;
      if (act != Action::None) { { std::lock_guard<std::mutex> l(g_gameLock); g_game.stuck = false; } setOpen(false); if (HWND x = g_hwnd) PostMessageA(x, WM_NULL, 0, 0); continue; }
      if (!g_open || (in.empty() && !fresh && !dirty && !moving && net.age == lastAge && w == lastW && h == lastH)) continue;
      ui.draw(c); moving = ui.animating(); lastAge = net.age; lastW = w; lastH = h;
      std::lock_guard<std::mutex> l(g_frameLock); g_frame = c.px; g_fw = c.w; g_fh = c.h; g_frameNo++;
    } catch (const std::exception& e) { say("drawing: %s", e.what()); }
  }
}

// ── network thread: GET http://server:4043/v1/map ──
std::string appData() { char p[MAX_PATH]; return SUCCEEDED(SHGetFolderPathA(nullptr, CSIDL_APPDATA, nullptr, 0, p)) ? std::string(p) + "\\KenshiMP\\" : std::string(); }

// ── what KenshiMP is doing, from its log ──
// KenshiMP writes the server and the player's name to a file when the game closes, and reads a different file when it starts. Its log has both at once: every line is flushed.
struct Kmp { std::string host, port, name; bool log = false; }; // the last connection of this session
std::mutex g_kmpLock; Kmp g_kmp; std::string g_kmpLog; std::streamoff g_kmpAt = 0;
enum KmpClick { NOTHING = 0, BROWSER = 1, ROW = 2 }; // what the player just did in KenshiMP's menu
int readKmp() {
  std::lock_guard<std::mutex> l(g_kmpLock); int did = NOTHING; std::ifstream f(g_kmpLog, std::ios::binary); if (!f) return did;
  g_kmp.log = true; f.seekg(g_kmpAt); std::string s(1 << 20, 0);
  for (;;) {
    f.read(&s[0], std::streamsize(s.size())); const size_t n = size_t(f.gcount()); size_t from = 0;
    for (size_t e; (e = s.find('\n', from)) < n; from = e + 1) {
      const size_t tag = s.find("] [info] ", from); if (tag > e || tag - from > 80) continue; // [time] [kenshi_online] [info] text
      std::string t = s.substr(tag + 9, e - tag - 9); while (!t.empty() && t.back() == '\r') t.pop_back();
      auto after = [&t](const char* p) { const size_t k = std::strlen(p); return t.compare(0, k, p) ? std::string() : t.substr(k); };
      if (std::string a = after("NetworkClient: Async connecting to "); !a.empty()) { const size_t c = a.rfind(':'); if (c != std::string::npos && c) { g_kmp.host = a.substr(0, c); g_kmp.port = a.substr(c + 1, a.find('.', c) - c - 1); } }
      else if (a = after("Overlay: Connection established, sending handshake as '"); a.size() > 1) g_kmp.name = a.substr(0, a.size() - 1);
      else if (t == "NativeMenu: SERVER BROWSER clicked") did = BROWSER;
      else if (!after("NativeMenu: Server row ").empty() && t.find("(queued auto-connect") != std::string::npos) did = ROW;
    }
    g_kmpAt += std::streamoff(from); if (n < s.size() || !from) return did;
    f.clear(); f.seekg(g_kmpAt);
  }
}
Kmp kmpNow() { std::lock_guard<std::mutex> l(g_kmpLock); return g_kmp; }
void kmpServer(std::string& server, std::string& name) { const Kmp k = kmpNow(); server = k.host.empty() ? std::string() : k.host + ":" + k.port; name = k.name; }
// KenshiMP always starts as "Player" on 127.0.0.1, because it never reads back what it saved. This is the file it does read.
void remember(const Kmp& k) {
  static std::string done; const std::string server = k.host + ":" + k.port, now = k.name + "@" + server; if (k.host.empty() || k.name.empty() || k.port.empty() || k.port.find_first_not_of("0123456789") != std::string::npos || k.port.size() > 5 || now == done) return;
  done = now; const std::string path = appData() + "client.json"; auto j = nlohmann::json::parse(slurp(path), nullptr, false); if (!j.is_object()) j = nlohmann::json::object();
  j["playerName"] = k.name; j["lastServer"] = k.host; j["lastPort"] = std::stoi(k.port); std::vector<std::string> list{server}; // the server browser lists these, the last one first
  if (j.contains("favoriteServers") && j["favoriteServers"].is_array()) for (const auto& f : j["favoriteServers"]) if (f.is_string() && f != server && f != "162.248.94.149:27800" && list.size() < 8) list.push_back(f.get<std::string>());
  j["favoriteServers"] = list; j["masterServer"] = ""; // the public list would push the rows out of step with the servers a click picks
  const std::string t = path + ".new"; { std::ofstream o(t, std::ios::binary); o << j.dump(2, ' ', false, nlohmann::json::error_handler_t::replace); o.close(); if (!o) { say("cannot write %s", t.c_str()); return; } }
  if (MoveFileExA(t.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING)) say("next time KenshiMP starts as %s on %s", k.name.c_str(), server.c_str()); else say("cannot write %s", path.c_str());
}

// The server is the one KenshiMP connected to, now or last time. KenshiAoW.cfg next to the plugin can name another: server=host:port
void findServer(std::string& host, std::string& port, std::string& player) {
  host = "127.0.0.1"; port = "4043"; const std::string dir = appData(); WIN32_FIND_DATAA fd; std::string newest; FILETIME best{};
  HANDLE h = FindFirstFileA((dir + "client*.json").c_str(), &fd); if (h != INVALID_HANDLE_VALUE) { do { if (newest.empty() || CompareFileTime(&fd.ftLastWriteTime, &best) > 0) { newest = fd.cFileName; best = fd.ftLastWriteTime; } } while (FindNextFileA(h, &fd)); FindClose(h); }
  if (!newest.empty()) { const auto j = nlohmann::json::parse(slurp(dir + newest), nullptr, false); if (j.is_object()) { const std::string s = detail::str(j, "lastServer"); if (!s.empty()) host = s; player = detail::str(j, "playerName"); } }
  const Kmp k = kmpNow(); if (!k.host.empty()) host = k.host; if (!k.name.empty()) player = k.name;
  std::string c = slurp(g_dir + "KenshiAoW.cfg"); const size_t i = c.find("server="); if (i != std::string::npos && (i == 0 || c[i - 1] == '\n')) { c = c.substr(i + 7); c = c.substr(0, c.find_first_of(" \r\n")); const size_t k = c.rfind(':'); host = c.substr(0, k); if (k != std::string::npos) port = c.substr(k + 1); }
}

struct Reply { int status = 0; std::string body, tag, error; };
Reply http(const std::string& host, const std::string& port, const std::string& path, const std::string& headers, const std::string* body = nullptr) {
  Reply r; addrinfo hint{}, *list = nullptr; hint.ai_family = AF_UNSPEC; hint.ai_socktype = SOCK_STREAM; if (getaddrinfo(host.c_str(), port.c_str(), &hint, &list) || !list) { r.error = "unknown server " + host; return r; }
  SOCKET s = INVALID_SOCKET; for (addrinfo* a = list; a && s == INVALID_SOCKET; a = a->ai_next) {
    s = socket(a->ai_family, a->ai_socktype, a->ai_protocol); if (s == INVALID_SOCKET) continue;
    u_long nb = 1; ioctlsocket(s, FIONBIO, &nb); connect(s, a->ai_addr, int(a->ai_addrlen)); fd_set w, e; FD_ZERO(&w); FD_ZERO(&e); FD_SET(s, &w); FD_SET(s, &e); timeval tv{4, 0}; int err = 0, n = sizeof err;
    if (select(0, nullptr, &w, &e, &tv) <= 0 || !FD_ISSET(s, &w) || getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&err), &n) || err) { closesocket(s); s = INVALID_SOCKET; continue; }
    nb = 0; ioctlsocket(s, FIONBIO, &nb); DWORD ms = 5000; setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<char*>(&ms), sizeof ms); setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<char*>(&ms), sizeof ms);
  }
  freeaddrinfo(list); if (s == INVALID_SOCKET) { r.error = "no answer from " + host + ":" + port; return r; }
  const std::string q = (body ? "POST " : "GET ") + path + " HTTP/1.0\r\nHost: " + host + "\r\nUser-Agent: KenshiAoW\r\n" + headers + (body ? "Content-Type: application/json\r\nContent-Length: " + std::to_string(body->size()) + "\r\n" : "") + "Connection: close\r\n\r\n" + (body ? *body : ""); for (size_t at = 0; at < q.size();) { const int k = send(s, q.c_str() + at, int(std::min<size_t>(q.size() - at, 1 << 16)), 0); if (k <= 0) break; at += size_t(k); }
  std::string d; char b[16384]; int n; const auto until = Clock::now() + std::chrono::seconds(15); while ((n = recv(s, b, sizeof b, 0)) > 0 && d.size() < (8u << 20) && Clock::now() < until) d.append(b, size_t(n)); closesocket(s);
  const size_t e = d.find("\r\n\r\n"); if (n != 0 || e == std::string::npos || d.compare(0, 5, "HTTP/") || std::sscanf(d.c_str(), "HTTP/%*d.%*d %d", &r.status) != 1) { r.status = 0; r.error = "broken answer from " + host + ":" + port; return r; }
  std::string head = d.substr(0, e + 2); for (char& c : head) if (c >= 'A' && c <= 'Z') c = char(c + 32);
  const size_t t = head.find("\r\netag: "); if (t != std::string::npos) r.tag = d.substr(t + 8, head.find("\r\n", t + 8) - t - 8);
  r.body = d.substr(e + 4); return r;
}

// The player's key for this server. The first key that plays under a name owns it, so nobody else can take the characters.
std::string keyFor(const std::string& server) {
  static std::map<std::string, std::string> known; std::string& k = known[server]; if (!k.empty()) return k;
  std::string file = server; for (char& c : file) if (!std::isalnum(static_cast<unsigned char>(c)) && c != '.' && c != '-') c = '_';
  file = appData() + "aow-" + file + ".key"; k = slurp(file, 64); if (k.size() == 64 && k.find_first_not_of("0123456789abcdef") == std::string::npos) return k;
  uint8_t r[32]; k.clear(); if (BCryptGenRandom(nullptr, r, sizeof r, BCRYPT_USE_SYSTEM_PREFERRED_RNG)) { say("no random numbers"); return k; }
  for (uint8_t v : r) { k += "0123456789abcdef"[v >> 4]; k += "0123456789abcdef"[v & 15]; }
  CreateDirectoryA(appData().c_str(), nullptr); std::ofstream o(file, std::ios::binary); o << k; o.close(); if (!o) say("cannot write %s", file.c_str()); return k;
}
std::string asQuery(const std::string& s) { std::string o; char b[4]; for (unsigned char c : s) if (std::isalnum(c)) o += char(c); else { std::snprintf(b, sizeof b, "%%%02X", c); o += b; } return o; }
void refusal(const Reply& r, Lobby& l) {
  const auto j = nlohmann::json::parse(r.body, nullptr, false); l.code = detail::str(j, "code"); l.error = detail::str(j, "error");
  if (l.error.empty() || r.status == 404) l.error = r.error.empty() ? "the server said " + std::to_string(r.status) + (r.status == 404 && l.code.empty() ? " (is it up to date?)" : "") : r.error;
}

#include "depot.hpp"

// What the player asked for, then who the player is. Opens the Play tab when the player has just joined a server.
void lobbyStep(const std::string& host, const std::string& port, const std::string& player) {
  static bool prompted = false, fresh = true; static std::string last; static Clock::time_point told; std::string ask; { std::lock_guard<std::mutex> l(g_lock); ask.swap(g_order); }
  std::string name; for (char c : player) if (c >= 32 && c < 127) name += c; // as the game server cleans it
  const std::string key = keyFor(host + ":" + port), auth = "Authorization: Bearer " + key + "\r\n"; Lobby now; bool went = false;
  if (!ask.empty()) {
    auto j = nlohmann::json::parse(ask); j["name"] = name; const std::string body = j.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace); const Reply r = http(host, port, "/v1/play", auth, &body);
    if (r.status == 200) { const auto d = nlohmann::json::parse(r.body); const Character c = parseCharacter(detail::at(d, "character")); if (c.id < 0) throw std::runtime_error("bad character"); say("the server agreed: %s", c.save.c_str()); if (detail::at(d, "created") != true) handOver(host, port, name, c.save); enter(c, detail::at(d, "created") == true); went = true; } else { refusal(r, now); say("refused: %s", now.error.c_str()); }
  }
  const std::string code = now.code, error = now.error; const Reply r = http(host, port, "/v1/me?name=" + asQuery(name), auth); if (r.status == 200) now = parseLobby(r.body); else refusal(r, now);
  if (!error.empty()) { now.code = code; now.error = error; }
  std::string sig = now.code + "|" + now.error + "|" + std::to_string(now.online) + std::to_string(now.character); for (const Character& c : now.characters) sig += "|" + c.name + c.faction + c.rank; sig += "|" + now.raw;
  if (sig != last || !ask.empty() || Clock::now() - told > std::chrono::seconds(60)) { last = sig; told = Clock::now(); { std::lock_guard<std::mutex> l(g_lock); now.busy = !g_order.empty(); g_lobby = now; g_lobbyNo++; g_dirty = true; } g_wake.notify_one(); }
  const Kmp k = kmpNow(); const bool here = now.online && (!k.log || !k.name.empty()); // the server may still count the previous session as online
  if (here && now.known) remember(k);
  const Game g = gameNow(); if (!here || (g_located && !g.menu)) prompted = false;
  if (!here) fresh = true;
  if (here && !went && !prompted && g_hwnd && (g.menu || !g_located) && !g.entering) { prompted = true; say("connected as %s: pick a character", name.c_str()); g_auto = fresh; fresh = false; g_showPlay = true; g_place = true; setOpen(true); } // back in the menu without reconnecting: let the player choose
}

// Orders to the player's nation, one after another, then what the nation looks like now.
void realmStep(const std::string& host, const std::string& port, const std::string& player) {
  std::deque<std::string> ask; { std::lock_guard<std::mutex> l(g_lock); ask.swap(g_orders); } if (ask.empty() && !(g_open && g_wantsRealm)) return;
  Realm now; { std::lock_guard<std::mutex> l(g_lock); now.reply = g_realm.reply; now.ok = g_realm.ok; now.answer = g_realm.answer; } std::string name; for (char c : player) if (c >= 32 && c < 127) name += c;
  if (name.empty()) now.error = "connect to the game server first";
  else {
    const std::string auth = "Authorization: Bearer " + keyFor(host + ":" + port) + "\r\n"; auto why = [](const Reply& r) { Lobby l; refusal(r, l); return l.error; }; if (!ask.empty()) { now.reply++; now.ok = true; now.answer.clear(); }
    for (const std::string& o : ask) {
      const std::string body = J{{"name", name}, {"order", J::parse(o)}}.dump(-1, ' ', false, J::error_handler_t::replace); const Reply r = http(host, port, "/v1/order", auth, &body); std::string no; const J j = J::parse(r.body, nullptr, false), &q = detail::at(j, "order");
      if (r.status != 200) no = why(r); else if (detail::at(q, "ok") != true) { no = detail::str(q, "reason"); if (no.empty()) no = "it is not possible now"; }
      say("order %s: %s", detail::str(J::parse(o), "type").c_str(), no.empty() ? "done" : no.c_str()); if (!no.empty() && now.ok) { now.ok = false; now.answer = no; } if (!r.status) break;
    }
    const Reply r = http(host, port, "/v1/realm?name=" + asQuery(name), auth); if (r.status == 200) { now.data = J::parse(r.body); now.known = now.data.is_object(); } else now.error = why(r);
  }
  { std::lock_guard<std::mutex> l(g_lock); g_realm = std::move(now); g_realmNo++; g_dirty = true; } g_wake.notify_one();
}

// ── Discord ──
const char* PRESENCE = "KenshiAoW.presence"; std::atomic<bool> g_stopping{false};
void keepShare() { CreateDirectoryA(appData().c_str(), nullptr); std::ofstream o(appData() + "aow-discord.txt", std::ios::binary); o << int(g_share); }
struct Pipe {
  HANDLE h = INVALID_HANDLE_VALUE; std::string in; bool ready = false; Clock::time_point since;
  bool open() { for (int i = 0; i < 10 && h == INVALID_HANDLE_VALUE; i++) h = CreateFileA(("\\\\.\\pipe\\discord-ipc-" + std::to_string(i)).c_str(), GENERIC_READ | GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, nullptr); since = Clock::now(); return h != INVALID_HANDLE_VALUE; }
  void close() { if (h != INVALID_HANDLE_VALUE) CloseHandle(h); h = INVALID_HANDLE_VALUE; in.clear(); ready = false; }
  void write(const std::string& s) { DWORD n = 0; if (!WriteFile(h, s.data(), DWORD(s.size()), &n, nullptr) || n != s.size()) throw std::runtime_error("the connection broke"); }
  void read() {
    for (;;) { DWORD n = 0; if (!PeekNamedPipe(h, nullptr, 0, nullptr, &n, nullptr)) throw std::runtime_error("it was closed"); if (!n) break; char b[4096]; DWORD got = 0; if (!ReadFile(h, b, std::min<DWORD>(n, sizeof b), &got, nullptr)) throw std::runtime_error("the connection broke"); in.append(b, got); if (in.size() > (2u << 20)) throw std::runtime_error("too much data"); }
    uint32_t op; std::string body; while (takeFrame(in, op, body)) {
      const auto j = nlohmann::json::parse(body, nullptr, false); const std::string evt = detail::str(j, "evt"); if (op == PING) write(frame(PONG, body)); else if (op == BYE) throw std::runtime_error("it refused: " + detail::str(j, "message")); else if (evt == "READY") ready = true; else if (evt == "ERROR") say("discord: %s", detail::str(detail::at(j, "data"), "message").c_str());
    }
    if (!ready && Clock::now() - since > std::chrono::seconds(10)) throw std::runtime_error("no answer");
  }
};
void presenceLoop() {
  const bool wine = GetProcAddress(GetModuleHandleA("ntdll.dll"), "wine_get_version") != nullptr; Words t; t.es = spanish(); const std::string file = g_dir + PRESENCE, kept = slurp(appData() + "aow-discord.txt", 1); if (kept == "0" || kept == "1" || kept == "2") g_share = kept[0] - '0';
  Pipe pipe; std::string app, written, trouble; nlohmann::json shown; int n = 0; int64_t since = 0; Clock::time_point retry{}, beat{}; DeleteFileA(file.c_str());
  for (;; Sleep(1000)) {
    try {
      Lobby l; { std::lock_guard<std::mutex> k(g_lock); l = g_lobby; } const Game g = gameNow(); const bool playing = g.can ? !g.menu && !g.entering : l.you.placed; if (!playing) since = 0; else if (!since) since = int64_t(std::time(nullptr));
      const auto now = Clock::now(); const nlohmann::json a = g_stopping ? nlohmann::json() : activity(t, l, playing, Share(g_share.load()), since, courier()); const bool want = !a.is_null(); bool on = pipe.h != INVALID_HANDLE_VALUE;
      if (on && (!want || l.app != app)) { pipe.close(); on = false; shown = nullptr; retry = {}; say("discord: cleared"); } // closing the pipe clears the activity
      if (want && !on && now >= retry) { retry = now + std::chrono::seconds(15); if (pipe.open()) { on = true; app = l.app; pipe.write(hello(app)); } }
      if (on) { const bool was = pipe.ready; pipe.read(); if (!was && pipe.ready) { say("discord: connected"); trouble.clear(); } if (pipe.ready && a != shown) { pipe.write(setActivity(a, GetCurrentProcessId(), ++n)); shown = a; } }
      if (wine && want && !on) { // the helper counts the file as abandoned when it stops being written
        const std::string body = dump({{"app", l.app}, {"activity", a}}); if (body != written || now - beat > std::chrono::seconds(10)) { { std::ofstream o(file + ".new", std::ios::binary); o << body; } if (MoveFileExA((file + ".new").c_str(), file.c_str(), MOVEFILE_REPLACE_EXISTING)) { if (written.empty()) say("discord: activity in %s", file.c_str()); written = body; beat = now; } }
      } else if (!written.empty()) { DeleteFileA(file.c_str()); written.clear(); }
      const Link k = l.app.empty() ? Link::None : pipe.ready ? Link::Open : wine && !written.empty() ? Link::File : Link::Looking; if (g_link.exchange(int(k)) != int(k)) { { std::lock_guard<std::mutex> q(g_lock); g_dirty = true; } g_wake.notify_one(); }
    } catch (const std::exception& e) { pipe.close(); shown = nullptr; if (trouble != e.what()) say("discord: %s", (trouble = e.what()).c_str()); }
  }
}

void netLoop() {
  WSADATA wd; if (WSAStartup(MAKEWORD(2, 2), &wd)) { say("no network"); return; }
  std::string tag, tagFor, last, trouble; Clock::time_point mapAt{};
  for (;;) {
    std::string host, port, player, note; Net n; std::shared_ptr<World> w; bool same = false;
    const bool menu = gameNow().menu; auto wait = [menu] { std::unique_lock<std::mutex> l(g_pollLock); g_poll.wait_for(l, std::chrono::seconds(g_open || swapping() ? 2 : menu ? 3 : 20), [] { return g_pollNow; }); g_pollNow = false; };
    try { readKmp(); findServer(host, port, player); if (!player.empty()) lobbyStep(host, port, player); realmStep(host, port, player); tradeStep(host, port, player); chatStep(host, port, player); trouble.clear(); }
    catch (const std::exception& e) { if (trouble != e.what()) say("player data: %s", (trouble = e.what()).c_str()); std::lock_guard<std::mutex> l(g_lock); g_lobby = {}; g_lobby.error = trouble; g_lobbyNo++; g_dirty = true; }
    if (!g_open && Clock::now() - mapAt < std::chrono::seconds(20)) { wait(); continue; }
    mapAt = Clock::now();
    try {
      findServer(host, port, player); n.server = host + ":" + port; if (n.server != tagFor) { tag.clear(); tagFor = n.server; }
      const auto t0 = Clock::now(); Reply r = http(host, port, "/v1/map", tag.empty() ? "" : "If-None-Match: " + tag + "\r\n"); n.ms = int(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count()); n.status = r.status; n.bytes = r.body.size(); n.error = r.error;
      if (r.status == 200) { w = std::make_shared<World>(parseWorld(r.body)); tag = r.tag; n.ok = true; } else if (r.status == 304) n.ok = same = true; else if (n.error.empty()) n.error = "server said " + std::to_string(r.status);
    } catch (const std::exception& e) { n.ok = false; n.error = std::string("bad map data: ") + e.what(); tag.clear(); }
    note = n.ok ? "map from " + n.server : n.error; if (note != last) { say("%s", note.c_str()); last = note; }
    { std::lock_guard<std::mutex> l(g_lock); if (w) g_fresh = std::move(w); if (same) n.bytes = g_net.bytes; g_net = n; if (n.ok) g_netAt = Clock::now(); if (!player.empty()) g_player = player; g_dirty = true; } g_wake.notify_one();
    wait();
  }
}

// ── tables of functions: replace one entry, remember the old one ──
void* swapEntry(void** table, int index, void* mine) {
  DWORD old; if (table[index] == mine || !VirtualProtect(&table[index], sizeof(void*), PAGE_READWRITE, &old)) return nullptr;
  void* was = InterlockedExchangePointer(&table[index], mine); VirtualProtect(&table[index], sizeof(void*), old, &old); return was;
}

// ── keyboard and mouse as the game sees them ──
using GetState = HRESULT(WINAPI*)(IDirectInputDevice8A*, DWORD, void*); using GetData = HRESULT(WINAPI*)(IDirectInputDevice8A*, DWORD, DIDEVICEOBJECTDATA*, DWORD*, DWORD);
struct Table { void** table; GetState state; GetData data; }; Table g_tables[8]; std::atomic<int> g_tableCount{0};
const Table* tableOf(void* device) { void** t = *static_cast<void***>(device); for (int i = 0; i < g_tableCount; i++) if (g_tables[i].table == t) return &g_tables[i]; return nullptr; }
int kindOf(IDirectInputDevice8A* d) { // DI8DEVTYPE_*; remembered per device, asked again now and then in case an address is reused
  struct Known { void* d; int kind, uses; }; static thread_local Known known[8]; static thread_local int at = 0; for (Known& k : known) if (k.d == d && k.uses++ < 2000) return k.kind;
  DIDEVCAPS c{}; c.dwSize = sizeof c; const int kind = SUCCEEDED(d->GetCapabilities(&c)) ? GET_DIDEVICE_TYPE(c.dwDevType) : 0; for (Known& k : known) if (k.d == d) { k = {d, kind, 0}; return kind; }
  known[at++ % 8] = {d, kind, 0}; return kind;
}
// Wine's ANSI devices call their own Unicode ones, and both tables are patched: only the outer call may filter.
thread_local int t_depth = 0; struct Depth { Depth() { t_depth++; } ~Depth() { t_depth--; } };
bool g_heldBack[2][256]; // presses the game did not see: it must not see their release either

HRESULT WINAPI myGetData(IDirectInputDevice8A* d, DWORD size, DIDEVICEOBJECTDATA* out, DWORD* count, DWORD flags) {
  const Table* t = tableOf(d); if (!t) return DIERR_GENERIC; Depth depth; if (t_depth == 1 && kindOf(d) == DI8DEVTYPE_KEYBOARD) gameTick();
  const HRESULT hr = t->data(d, size, out, count, flags); if (t_depth > 1 || FAILED(hr) || !out || !count || (flags & DIGDD_PEEK) || size < sizeof(DIDEVICEOBJECTDATA) - sizeof(UINT_PTR)) return hr;
  const int kind = kindOf(d); if (kind != DI8DEVTYPE_KEYBOARD && kind != DI8DEVTYPE_MOUSE) return hr;
  const bool key = kind == DI8DEVTYPE_KEYBOARD, open = shutOut(); char* base = reinterpret_cast<char*>(out); DWORD keep = 0;
  for (DWORD i = 0; i < *count; i++) {
    auto* e = reinterpret_cast<DIDEVICEOBJECTDATA*>(base + size_t(i) * size); const DWORD o = e->dwOfs; const bool button = key ? o < 256 : o >= DIMOFS_BUTTON0 && o <= DIMOFS_BUTTON7, down = e->dwData & 0x80; bool drop = false;
    if (key && o == DIK_F1) drop = true;
    else if (button) { bool& held = g_heldBack[key][o]; if (down) drop = held = open; else { drop = held; held = false; } }
    else if (!key && o == DWORD(DIMOFS_Z)) drop = open;
    if (drop) continue;
    if (key && o == DIK_F6) e->dwOfs = DIK_F1;
    if (keep != i) std::memmove(base + size_t(keep) * size, e, size);
    keep++;
  }
  *count = keep; return hr;
}
HRESULT WINAPI myGetState(IDirectInputDevice8A* d, DWORD size, void* out) {
  const Table* t = tableOf(d); if (!t) return DIERR_GENERIC; Depth depth; const HRESULT hr = t->state(d, size, out); if (t_depth > 1 || FAILED(hr) || !out) return hr; const int kind = kindOf(d); const bool open = shutOut();
  if (kind == DI8DEVTYPE_KEYBOARD && size == 256) { auto* k = static_cast<uint8_t*>(out); k[DIK_F1] = k[DIK_F6]; k[DIK_F6] = 0; if (open) std::memset(k, 0, 256); }
  else if (kind == DI8DEVTYPE_MOUSE && open && size >= sizeof(DIMOUSESTATE)) { static_cast<DIMOUSESTATE*>(out)->lZ = 0; std::memset(static_cast<char*>(out) + DIMOFS_BUTTON0, 0, size - DIMOFS_BUTTON0); }
  return hr;
}
void hookInput() {
  auto patch = [](void* device) {
    void** t = *static_cast<void***>(device); const int n = g_tableCount; if (n >= 8) return; for (int i = 0; i < n; i++) if (g_tables[i].table == t) return;
    g_tables[n] = {t, reinterpret_cast<GetState>(t[9]), reinterpret_cast<GetData>(t[10])}; g_tableCount = n + 1; swapEntry(t, 9, reinterpret_cast<void*>(myGetState)); swapEntry(t, 10, reinterpret_cast<void*>(myGetData)); // IDirectInputDevice8: 9 GetDeviceState, 10 GetDeviceData
  };
  const HINSTANCE me = GetModuleHandleA(nullptr); // the A and W flavours may have separate tables; the game uses one of them
  IDirectInput8A* a = nullptr; if (SUCCEEDED(DirectInput8Create(me, DIRECTINPUT_VERSION, IID_IDirectInput8A, reinterpret_cast<void**>(&a), nullptr))) { for (const GUID* g : {&GUID_SysKeyboard, &GUID_SysMouse}) { IDirectInputDevice8A* d = nullptr; if (SUCCEEDED(a->CreateDevice(*g, &d, nullptr))) { patch(d); d->Release(); } } a->Release(); }
  IDirectInput8W* w = nullptr; if (SUCCEEDED(DirectInput8Create(me, DIRECTINPUT_VERSION, IID_IDirectInput8W, reinterpret_cast<void**>(&w), nullptr))) { for (const GUID* g : {&GUID_SysKeyboard, &GUID_SysMouse}) { IDirectInputDevice8W* d = nullptr; if (SUCCEEDED(w->CreateDevice(*g, &d, nullptr))) { patch(d); d->Release(); } } w->Release(); }
  say("input: %d device tables (F1 = Battle Map, F6 = tutorial)", int(g_tableCount));
}

// ── the game window ──
WNDPROC g_oldProc = nullptr;
void toFrame(HWND h, int x, int y, int& ox, int& oy) { RECT r; GetClientRect(h, &r); ox = r.right > 0 ? x * g_w / r.right : x; oy = r.bottom > 0 ? y * g_h / r.bottom : y; } // window pixels to picture pixels
// KenshiMP's menu goes by window messages and fixed places (KenshiMP.Core/ui/native_menu.h), as a share of the window. Its sub-panels lie inside the panel.
void kmpPress(HWND h, float x, float y, bool sub) {
  if (sub) { x = 0.05f + x * 0.9f; y = 0.13f + y * 0.75f; }
  RECT r; if (!GetClientRect(h, &r)) return;
  const LPARAM at = MAKELPARAM(int((0.520312f + x * 0.364062f) * r.right), int((0.138889f + y * 0.768519f) * r.bottom)); CallWindowProcA(g_oldProc, h, WM_LBUTTONDOWN, MK_LBUTTON, at); CallWindowProcA(g_oldProc, h, WM_LBUTTONUP, 0, at);
}
void kmpF1(HWND h) { CallWindowProcA(g_oldProc, h, WM_KEYDOWN, VK_F1, 1); CallWindowProcA(g_oldProc, h, WM_KEYUP, VK_F1, LPARAM(0xC0000001)); }
// Joining from our menu: KenshiMP's menu (F1), SERVER BROWSER, the row; in the main menu that only queues it, so F1, JOIN GAME, CONNECT as well.
void kmpJoin(HWND h, int row) {
  const bool menu = gameNow().menu; say("joining %s (row %d of KenshiMP's browser)", row < int(g_rows.size()) ? g_rows[size_t(row)].c_str() : "?", row + 1);
  kmpF1(h); kmpPress(h, 0.5f, 0.535f, false); kmpPress(h, 0.5f, 0.08f + float(row) * 0.085f + 0.0425f, true); readKmp(); // the row it logs is ours, not the player's
  if (menu) { kmpF1(h); kmpPress(h, 0.5f, 0.295f, false); }
  kmpPress(h, 0.26f, 0.57f, true); poll();
}
void kmpClicked(HWND h) { // after a click in the main menu: do what KenshiMP leaves undone
  const int did = readKmp(); if (did == BROWSER) return kmpPress(h, 0.26f, 0.91f, true); // REFRESH
  if (did != ROW) return;
  // It only notes the server down and waits for a saved game. JOIN GAME has that server filled in, so: F1, JOIN GAME, CONNECT.
  say("server picked in the browser: connecting"); CallWindowProcA(g_oldProc, h, WM_KEYDOWN, VK_F1, 1); CallWindowProcA(g_oldProc, h, WM_KEYUP, VK_F1, LPARAM(0xC0000001)); kmpPress(h, 0.5f, 0.295f, false); kmpPress(h, 0.26f, 0.57f, true); poll();
}
LRESULT CALLBACK myProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  const bool repeat = l & 0x40000000;
  if (const int row = g_joinRow.exchange(-1); row >= 0 && row < 8) kmpJoin(h, row);
  if (g_multiplayer.exchange(false)) { CallWindowProcA(g_oldProc, h, WM_KEYDOWN, VK_F1, 1); CallWindowProcA(g_oldProc, h, WM_KEYUP, VK_F1, LPARAM(0xC0000001)); } // KenshiMP opens its own menu with F1
  if (m == WM_KEYDOWN && w == VK_F1) { if (!repeat) { setOpen(!g_open); g_place = true; } return 0; }
  if (m == WM_KEYUP && w == VK_F1) return 0;
  if ((m == WM_KEYDOWN || m == WM_KEYUP) && (w == VK_F2 || w == VK_F3 || w == VK_F4)) { if (m == WM_KEYDOWN && !repeat) { g_fkey = int(w - VK_F1) + 1; { std::lock_guard<std::mutex> l(g_lock); g_dirty = true; } g_wake.notify_one(); } return 0; } // the pages of Nation, straight away
  if (!g_open) { const LRESULT r = CallWindowProcA(g_oldProc, h, m, w, l); if (m == WM_LBUTTONDOWN && gameNow().menu) kmpClicked(h); return r; }
  int x = 0, y = 0;
  switch (m) {
    case WM_MOUSEMOVE: toFrame(h, GET_X_LPARAM(l), GET_Y_LPARAM(l), x, y); g_mx = x; g_my = y; post({Input::Move, x, y, 0}); break; // the game keeps its own pointer up to date
    case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: toFrame(h, GET_X_LPARAM(l), GET_Y_LPARAM(l), x, y); g_mx = x; g_my = y; post({Input::Press, x, y, w & MK_SHIFT ? 1 : 0}); return 0;
    case WM_LBUTTONUP: post({Input::Release, 0, 0, 0}); return 0;
    case WM_MOUSEWHEEL: { POINT p{GET_X_LPARAM(l), GET_Y_LPARAM(l)}; ScreenToClient(h, &p); toFrame(h, p.x, p.y, x, y); const int d = GET_WHEEL_DELTA_WPARAM(w); post({Input::Wheel, x, y, d / WHEEL_DELTA ? d / WHEEL_DELTA : d > 0 ? 1 : -1}); return 0; }
    case WM_RBUTTONDOWN: case WM_RBUTTONDBLCLK: toFrame(h, GET_X_LPARAM(l), GET_Y_LPARAM(l), x, y); g_mx = x; g_my = y; post({Input::Command, x, y, 0}); return 0;
    case WM_RBUTTONUP: case WM_MBUTTONDOWN: case WM_MBUTTONUP: case WM_XBUTTONDOWN: case WM_XBUTTONUP: case WM_KEYUP: return 0;
    case WM_CHAR: { const char a = char(w); wchar_t u = 0; if (w < 256 && MultiByteToWideChar(CP_ACP, 0, &a, 1, &u, 1) == 1 && u >= 32) post({Input::Char, 0, 0, int(u)}); return 0; }
    case WM_KEYDOWN: {
      int k = -1; switch (w) { case VK_UP: k = int(Key::Up); break; case VK_DOWN: k = int(Key::Down); break; case VK_LEFT: k = int(Key::Left); break; case VK_RIGHT: k = int(Key::Right); break; case VK_ADD: case VK_OEM_PLUS: k = int(Key::In); break; case VK_SUBTRACT: case VK_OEM_MINUS: k = int(Key::Out); break;
        case 'F': k = int(Key::Fit); break; case 'T': k = int(Key::Territory); break; case 'J': k = int(Key::Next); break; case 'K': k = int(Key::Prev); break; case VK_TAB: k = int(Key::Tab); break; case VK_ESCAPE: k = int(Key::Escape); break; case VK_BACK: k = int(Key::Back); break; case VK_RETURN: k = int(Key::Enter); break; }
      if (w >= '1' && w <= '9') k = int(Key::Digit) + int(w - '1'); else if (w >= VK_NUMPAD1 && w <= VK_NUMPAD9) k = int(Key::Digit) + int(w - VK_NUMPAD1);
      if (k >= 0 && (!repeat || k <= int(Key::Out) || k == int(Key::Next) || k == int(Key::Prev) || k == int(Key::Back))) post({Input::KeyDown, 0, 0, k});
      return 0;
    }
    case WM_KILLFOCUS: post({Input::Release, 0, 0, 0}); break;
  }
  return CallWindowProcA(g_oldProc, h, m, w, l);
}

// ── the screen ──
template <class T> void drop(T*& p) { if (p) { p->Release(); p = nullptr; } }
struct Screen {
  ID3D11Device* dev = nullptr; ID3D11DeviceContext* ctx = nullptr; ID3D11Texture2D *pic = nullptr, *pointer = nullptr; D3D11_TEXTURE2D_DESC d{}; uint64_t shown = 0; std::vector<uint8_t> copy; int cw = 0, ch = 0; bool told = false;
  void reset() { drop(pic); drop(pointer); drop(ctx); drop(dev); shown = 0; copy.clear(); }
};
Screen g_screen;

// The picture is RGBA; put one row into the frame's own pixel format. Returns false for a format this code does not know.
bool convertRow(DXGI_FORMAT f, const uint8_t* s, uint8_t* o, int n) {
  switch (f) {
    case DXGI_FORMAT_R8G8B8A8_UNORM: case DXGI_FORMAT_R8G8B8A8_UNORM_SRGB: case DXGI_FORMAT_R8G8B8A8_TYPELESS: std::memcpy(o, s, size_t(n) * 4); return true;
    case DXGI_FORMAT_B8G8R8A8_UNORM: case DXGI_FORMAT_B8G8R8A8_UNORM_SRGB: case DXGI_FORMAT_B8G8R8A8_TYPELESS: case DXGI_FORMAT_B8G8R8X8_UNORM: case DXGI_FORMAT_B8G8R8X8_UNORM_SRGB: case DXGI_FORMAT_B8G8R8X8_TYPELESS: for (int i = 0; i < n; i++, s += 4, o += 4) { o[0] = s[2]; o[1] = s[1]; o[2] = s[0]; o[3] = 255; } return true;
    case DXGI_FORMAT_R10G10B10A2_UNORM: case DXGI_FORMAT_R10G10B10A2_TYPELESS: for (int i = 0; i < n; i++, s += 4, o += 4) { const uint32_t v = uint32_t(s[0] * 1023 / 255) | uint32_t(s[1] * 1023 / 255) << 10 | uint32_t(s[2] * 1023 / 255) << 20 | 3u << 30; std::memcpy(o, &v, 4); } return true;
    default: return false;
  }
}
void upload(ID3D11DeviceContext* ctx, ID3D11Texture2D* t, DXGI_FORMAT f, const uint8_t* px, int w, int h) {
  static std::vector<uint8_t> tmp; tmp.resize(size_t(w) * h * 4); for (int y = 0; y < h; y++) convertRow(f, px + size_t(y) * w * 4, &tmp[size_t(y) * w * 4], w);
  ctx->UpdateSubresource(t, 0, nullptr, tmp.data(), UINT(w) * 4, 0);
}

constexpr int P = 26; // the pointer picture is P x P: the game's own pointer may be under the map
void drawPointer(Screen& s, ID3D11Texture2D* back) {
  const int x = g_mx, y = g_my; if (x < 0 || y < 0 || x + P > s.cw || y + P > s.ch) return;
  static std::vector<uint8_t> p(size_t(P) * P * 4); for (int j = 0; j < P; j++) std::memcpy(&p[size_t(j) * P * 4], &s.copy[(size_t(y + j) * s.cw + x) * 4], size_t(P) * 4);
  for (int j = 0; j < 20; j++) { const int n = j < 14 ? j * 7 / 10 + 1 : std::max(0, 4 - (j - 14)); for (int i = 0; i <= n; i++) { const uint8_t v = i == 0 || i == n || j == 0 || j >= 13 ? 12 : 250; uint8_t* q = &p[(size_t(j) * P + i) * 4]; q[0] = q[1] = q[2] = v; } }
  upload(s.ctx, s.pointer, s.d.Format, p.data(), P, P); const D3D11_BOX b{0, 0, 0, UINT(P), UINT(P), 1}; s.ctx->CopySubresourceRegion(back, 0, UINT(x), UINT(y), 0, s.pointer, 0, &b);
}

void showMap(IDXGISwapChain* chain) {
  Screen& s = g_screen; ID3D11Texture2D* back = nullptr; if (FAILED(chain->GetBuffer(0, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&back))) || !back) { if (!s.told) { s.told = true; say("screen: not Direct3D 11; the map cannot be shown"); } return; }
  D3D11_TEXTURE2D_DESC d; back->GetDesc(&d); g_w = int(d.Width); g_h = int(d.Height);
  ID3D11Device* dev = nullptr; back->GetDevice(&dev); uint8_t probe[4] = {}; const bool can = d.SampleDesc.Count == 1 && convertRow(d.Format, probe, probe, 1);
  if (!can) { if (!s.told) { s.told = true; say("screen: cannot draw on this kind of frame (format %d, %u samples). Turn anti-aliasing off in Kenshi's video options.", int(d.Format), d.SampleDesc.Count); } g_open = false; drop(dev); drop(back); return; }
  if (dev != s.dev || d.Width != s.d.Width || d.Height != s.d.Height || d.Format != s.d.Format) {
    s.reset(); s.d = d; s.dev = dev; dev->AddRef(); dev->GetImmediateContext(&s.ctx); D3D11_TEXTURE2D_DESC t{}; t.Width = d.Width; t.Height = d.Height; t.MipLevels = t.ArraySize = 1; t.Format = d.Format; t.SampleDesc.Count = 1; t.Usage = D3D11_USAGE_DEFAULT; t.BindFlags = D3D11_BIND_SHADER_RESOURCE;
    HRESULT a = dev->CreateTexture2D(&t, nullptr, &s.pic); t.Width = t.Height = P; HRESULT b = dev->CreateTexture2D(&t, nullptr, &s.pointer); say("screen: %ux%u format %d%s", d.Width, d.Height, int(d.Format), FAILED(a) || FAILED(b) ? " FAILED" : ""); if (FAILED(a) || FAILED(b)) { drop(s.pic); drop(s.pointer); }
  }
  if (g_place.exchange(false)) { POINT p; HWND h = g_hwnd; int x, y; if (GetCursorPos(&p) && ScreenToClient(h, &p)) { toFrame(h, p.x, p.y, x, y); g_mx = x; g_my = y; post({Input::Move, x, y, 0}); } }
  if (s.pic && s.pointer) {
    { std::unique_lock<std::mutex> l(g_frameLock, std::try_to_lock); if (l && g_frameNo != s.shown && g_fw == int(d.Width) && g_fh == int(d.Height)) { s.copy = g_frame; s.cw = g_fw; s.ch = g_fh; s.shown = g_frameNo; l.unlock(); upload(s.ctx, s.pic, d.Format, s.copy.data(), s.cw, s.ch); } }
    if (s.shown) { s.ctx->CopySubresourceRegion(back, 0, 0, 0, 0, s.pic, 0, nullptr); drawPointer(s, back); }
  }
  drop(dev); drop(back);
}

using Present = HRESULT(WINAPI*)(IDXGISwapChain*, UINT, UINT); Present g_present = nullptr;
HRESULT WINAPI myPresent(IDXGISwapChain* chain, UINT sync, UINT flags) {
  static Clock::time_point first{}; static HWND seen = nullptr;
  if (!(flags & DXGI_PRESENT_TEST)) {
    if (first == Clock::time_point{}) { first = Clock::now(); say("screen: first frame"); }
    // KenshiMP takes over the window on its first frame. Ours goes on top a little later, so F1 reaches this plugin first.
    if (!seen && Clock::now() - first > std::chrono::seconds(3)) {
      DXGI_SWAP_CHAIN_DESC d; if (SUCCEEDED(chain->GetDesc(&d)) && d.OutputWindow) { seen = d.OutputWindow; g_hwnd = seen; g_oldProc = reinterpret_cast<WNDPROC>(GetWindowLongPtrA(seen, GWLP_WNDPROC)); SetWindowLongPtrA(seen, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(myProc)); say("window: ready, press F1"); }
    }
    if (g_open) { DXGI_SWAP_CHAIN_DESC d; if (SUCCEEDED(chain->GetDesc(&d)) && d.OutputWindow == seen) showMap(chain); }
  }
  return g_present(chain, sync, flags);
}
bool hookScreen() {
  WNDCLASSA wc{}; wc.lpfnWndProc = DefWindowProcA; wc.hInstance = GetModuleHandleA(nullptr); wc.lpszClassName = "KenshiAoWProbe"; RegisterClassA(&wc); HWND h = CreateWindowA(wc.lpszClassName, "", WS_OVERLAPPEDWINDOW, 0, 0, 64, 64, nullptr, nullptr, wc.hInstance, nullptr);
  DXGI_SWAP_CHAIN_DESC d{}; d.BufferCount = 1; d.BufferDesc.Format = DXGI_FORMAT_R8G8B8A8_UNORM; d.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT; d.OutputWindow = h; d.SampleDesc.Count = 1; d.Windowed = TRUE;
  IDXGISwapChain* c = nullptr; ID3D11Device* dev = nullptr; const HRESULT hr = D3D11CreateDeviceAndSwapChain(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &d, &c, &dev, nullptr, nullptr);
  if (SUCCEEDED(hr)) { void** t = *reinterpret_cast<void***>(c); g_present = reinterpret_cast<Present>(t[8]); swapEntry(t, 8, reinterpret_cast<void*>(myPresent)); } else say("screen: no Direct3D 11 (0x%08lx)", (unsigned long)hr); // IDXGISwapChain: 8 Present
  drop(c); drop(dev); DestroyWindow(h); UnregisterClassA(wc.lpszClassName, wc.hInstance); return SUCCEEDED(hr);
}

}  // namespace

extern "C" __declspec(dllexport) void dllStartPlugin() {
  static bool started = false; if (started) return; started = true;
  char p[MAX_PATH] = {}; HMODULE me = nullptr; GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_PIN, reinterpret_cast<LPCSTR>(&dllStartPlugin), &me); GetModuleFileNameA(me, p, MAX_PATH); g_dir = p; g_dir = g_dir.substr(0, g_dir.find_last_of("\\/") + 1);
  if (GetFullPathNameA(("KenshiOnline_" + std::to_string(GetCurrentProcessId()) + ".log").c_str(), MAX_PATH, p, nullptr)) g_kmpLog = p;
  { const auto j = nlohmann::json::parse(slurp(appData() + "client.json"), nullptr, false); if (j.is_object() && j.contains("favoriteServers") && j["favoriteServers"].is_array()) for (const auto& f : j["favoriteServers"]) if (f.is_string() && g_rows.size() < 8) g_rows.push_back(f.get<std::string>()); } // as KenshiMP reads it, before remember() writes it
  say("Art Of War"); if (!hookScreen()) return; // without a screen hook the game keeps its own F1
  hookInput(); std::thread(locate).detach(); std::thread(drawLoop).detach(); std::thread(netLoop).detach(); std::thread(presenceLoop).detach();
}
extern "C" __declspec(dllexport) void dllStopPlugin() { g_open = false; g_stopping = true; DeleteFileA((g_dir + PRESENCE).c_str()); }
BOOL WINAPI DllMain(HINSTANCE, DWORD, LPVOID) { return TRUE; }
