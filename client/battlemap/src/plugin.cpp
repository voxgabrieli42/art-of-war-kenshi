// KenshiAoW.dll: the Battle Map inside Kenshi. Ogre loads it from Plugins_x64.cfg, next to the KenshiMP client.
//
// It uses no game addresses, so it does not care which Kenshi build runs it:
//   screen    IDXGISwapChain::Present. The finished picture is copied over the frame; the game's D3D11 state is never touched.
//   keyboard  DirectInput, which is how Kenshi reads keys. The game no longer sees F1, and F6 reaches it as F1 (the tutorial).
//   mouse     While the map is open, the game sees no clicks and no wheel.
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
#include <shlobj.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdarg>
#include <deque>
#include <fstream>
#include <mutex>
#include <thread>
#define STB_TRUETYPE_IMPLEMENTATION
#include "fonts.hpp"
#include "ui.hpp"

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
std::atomic<bool> g_open{false}; std::atomic<int> g_w{0}, g_h{0}, g_mx{0}, g_my{0}; std::atomic<HWND> g_hwnd{nullptr}; std::atomic<bool> g_multiplayer{false}; std::atomic<ULONGLONG> g_closedAt{0};
struct Input { enum Kind { Move, Press, Release, Wheel, KeyDown } kind; int x, y, v; };
std::mutex g_lock; std::condition_variable g_wake; std::deque<Input> g_input; std::shared_ptr<World> g_fresh; Net g_net; Clock::time_point g_netAt; std::string g_player; bool g_dirty = true;
std::mutex g_frameLock; std::vector<uint8_t> g_frame; int g_fw = 0, g_fh = 0; uint64_t g_frameNo = 0; // the last finished picture
std::condition_variable g_poll; std::mutex g_pollLock;

void post(Input i) { { std::lock_guard<std::mutex> l(g_lock); if (i.kind == Input::Move && !g_input.empty() && g_input.back().kind == Input::Move) g_input.back() = i; else if (g_input.size() < 512) g_input.push_back(i); } g_wake.notify_one(); }
// The game may read the key or click that closed the map a little after we did, so it stays shut out for a moment.
bool shutOut() { return g_open || GetTickCount64() - g_closedAt < 300; }
void setOpen(bool on) { if (!on && g_open) g_closedAt = GetTickCount64(); if (g_open.exchange(on) == on) return; { std::lock_guard<std::mutex> l(g_lock); g_dirty = true; g_input.clear(); g_input.push_back({Input::Release, 0, 0, 0}); } g_wake.notify_one(); g_poll.notify_one(); }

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
  Canvas c; c.regular = &regular; c.bold = &bold; Ui ui; ui.t.es = spanish(); say("language: %s", ui.t.es ? "es" : "en"); int lastAge = -2, lastW = 0, lastH = 0;
  for (;;) {
    std::deque<Input> in; std::shared_ptr<World> fresh; Net net; std::string player; bool dirty;
    {
      std::unique_lock<std::mutex> l(g_lock); g_wake.wait_for(l, std::chrono::milliseconds(g_open ? 250 : 2000), [] { return g_dirty || !g_input.empty() || (g_fresh && g_open); });
      in.swap(g_input); if (g_open) fresh.swap(g_fresh); dirty = g_dirty; g_dirty = false; net = g_net; player = g_player; net.age = net.status ? int(std::chrono::duration_cast<std::chrono::seconds>(Clock::now() - g_netAt).count()) : -1;
    }
    try {
      const int w = g_w, h = g_h; if (w < 200 || h < 150) continue;
      ui.resize(w, h); ui.player = player; if (fresh) ui.setWorld(std::move(*fresh)); ui.setNet(net); Action act = Action::None;
      for (const Input& i : in) {
        switch (i.kind) { case Input::Move: ui.move(i.x, i.y); break; case Input::Press: act = ui.press(i.x, i.y); break; case Input::Release: ui.release(); break; case Input::Wheel: ui.wheel(i.x, i.y, i.v); break; case Input::KeyDown: act = ui.key(Key(i.v)); break; }
        if (act != Action::None) break;
      }
      if (act == Action::Multiplayer) g_multiplayer = true;
      if (act != Action::None) { setOpen(false); if (HWND x = g_hwnd) PostMessageA(x, WM_NULL, 0, 0); continue; }
      if (!g_open || (in.empty() && !fresh && !dirty && net.age == lastAge && w == lastW && h == lastH)) continue;
      ui.draw(c); lastAge = net.age; lastW = w; lastH = h;
      std::lock_guard<std::mutex> l(g_frameLock); g_frame = c.px; g_fw = c.w; g_fh = c.h; g_frameNo++;
    } catch (const std::exception& e) { say("drawing: %s", e.what()); }
  }
}

// ── network thread: GET http://server:4043/v1/map ──
std::string appData() { char p[MAX_PATH]; return SUCCEEDED(SHGetFolderPathA(nullptr, CSIDL_APPDATA, nullptr, 0, p)) ? std::string(p) + "\\KenshiMP\\" : std::string(); }

// The server is the one KenshiMP last connected to. KenshiAoW.cfg next to the plugin can name another: server=host:port
void findServer(std::string& host, std::string& port, std::string& player) {
  host = "127.0.0.1"; port = "4043"; const std::string dir = appData(); WIN32_FIND_DATAA fd; std::string newest; FILETIME best{};
  HANDLE h = FindFirstFileA((dir + "client*.json").c_str(), &fd); if (h != INVALID_HANDLE_VALUE) { do { if (newest.empty() || CompareFileTime(&fd.ftLastWriteTime, &best) > 0) { newest = fd.cFileName; best = fd.ftLastWriteTime; } } while (FindNextFileA(h, &fd)); FindClose(h); }
  if (!newest.empty()) { const auto j = nlohmann::json::parse(slurp(dir + newest), nullptr, false); if (j.is_object()) { const std::string s = detail::str(j, "lastServer"); if (!s.empty()) host = s; player = detail::str(j, "playerName"); } }
  std::string c = slurp(g_dir + "KenshiAoW.cfg"); const size_t i = c.find("server="); if (i != std::string::npos && (i == 0 || c[i - 1] == '\n')) { c = c.substr(i + 7); c = c.substr(0, c.find_first_of(" \r\n")); const size_t k = c.rfind(':'); host = c.substr(0, k); if (k != std::string::npos) port = c.substr(k + 1); }
}

struct Reply { int status = 0; std::string body, tag, error; };
Reply httpGet(const std::string& host, const std::string& port, const std::string& path, const std::string& tag) {
  Reply r; addrinfo hint{}, *list = nullptr; hint.ai_family = AF_UNSPEC; hint.ai_socktype = SOCK_STREAM; if (getaddrinfo(host.c_str(), port.c_str(), &hint, &list) || !list) { r.error = "unknown server " + host; return r; }
  SOCKET s = INVALID_SOCKET; for (addrinfo* a = list; a && s == INVALID_SOCKET; a = a->ai_next) {
    s = socket(a->ai_family, a->ai_socktype, a->ai_protocol); if (s == INVALID_SOCKET) continue;
    u_long nb = 1; ioctlsocket(s, FIONBIO, &nb); connect(s, a->ai_addr, int(a->ai_addrlen)); fd_set w, e; FD_ZERO(&w); FD_ZERO(&e); FD_SET(s, &w); FD_SET(s, &e); timeval tv{4, 0}; int err = 0, n = sizeof err;
    if (select(0, nullptr, &w, &e, &tv) <= 0 || !FD_ISSET(s, &w) || getsockopt(s, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&err), &n) || err) { closesocket(s); s = INVALID_SOCKET; continue; }
    nb = 0; ioctlsocket(s, FIONBIO, &nb); DWORD ms = 5000; setsockopt(s, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<char*>(&ms), sizeof ms); setsockopt(s, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<char*>(&ms), sizeof ms);
  }
  freeaddrinfo(list); if (s == INVALID_SOCKET) { r.error = "no answer from " + host + ":" + port; return r; }
  const std::string q = "GET " + path + " HTTP/1.0\r\nHost: " + host + "\r\nUser-Agent: KenshiAoW\r\n" + (tag.empty() ? "" : "If-None-Match: " + tag + "\r\n") + "Connection: close\r\n\r\n"; send(s, q.c_str(), int(q.size()), 0);
  std::string d; char b[16384]; int n; const auto until = Clock::now() + std::chrono::seconds(15); while ((n = recv(s, b, sizeof b, 0)) > 0 && d.size() < (8u << 20) && Clock::now() < until) d.append(b, size_t(n)); closesocket(s);
  const size_t e = d.find("\r\n\r\n"); if (n != 0 || e == std::string::npos || d.compare(0, 5, "HTTP/") || std::sscanf(d.c_str(), "HTTP/%*d.%*d %d", &r.status) != 1) { r.status = 0; r.error = "broken answer from " + host + ":" + port; return r; }
  std::string head = d.substr(0, e + 2); for (char& c : head) if (c >= 'A' && c <= 'Z') c = char(c + 32);
  const size_t t = head.find("\r\netag: "); if (t != std::string::npos) r.tag = d.substr(t + 8, head.find("\r\n", t + 8) - t - 8);
  r.body = d.substr(e + 4); return r;
}

void netLoop() {
  WSADATA wd; if (WSAStartup(MAKEWORD(2, 2), &wd)) { say("no network"); return; }
  std::string tag, tagFor, last;
  for (;;) {
    std::string host, port, player, note; Net n; std::shared_ptr<World> w; bool same = false;
    try {
      findServer(host, port, player); n.server = host + ":" + port; if (n.server != tagFor) { tag.clear(); tagFor = n.server; }
      const auto t0 = Clock::now(); Reply r = httpGet(host, port, "/v1/map", tag); n.ms = int(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - t0).count()); n.status = r.status; n.bytes = r.body.size(); n.error = r.error;
      if (r.status == 200) { w = std::make_shared<World>(parseWorld(r.body)); tag = r.tag; n.ok = true; } else if (r.status == 304) n.ok = same = true; else if (n.error.empty()) n.error = "server said " + std::to_string(r.status);
    } catch (const std::exception& e) { n.ok = false; n.error = std::string("bad map data: ") + e.what(); tag.clear(); }
    note = n.ok ? "map from " + n.server : n.error; if (note != last) { say("%s", note.c_str()); last = note; }
    { std::lock_guard<std::mutex> l(g_lock); if (w) g_fresh = std::move(w); if (same) n.bytes = g_net.bytes; g_net = n; if (n.ok) g_netAt = Clock::now(); if (!player.empty()) g_player = player; g_dirty = true; } g_wake.notify_one();
    std::unique_lock<std::mutex> l(g_pollLock); g_poll.wait_for(l, std::chrono::seconds(g_open ? 2 : 20));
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
  const Table* t = tableOf(d); if (!t) return DIERR_GENERIC; Depth depth; const HRESULT hr = t->data(d, size, out, count, flags); if (t_depth > 1 || FAILED(hr) || !out || !count || (flags & DIGDD_PEEK) || size < sizeof(DIDEVICEOBJECTDATA) - sizeof(UINT_PTR)) return hr;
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
WNDPROC g_oldProc = nullptr; std::atomic<bool> g_place{false}; // put the pointer where the mouse already is
void toFrame(HWND h, int x, int y, int& ox, int& oy) { RECT r; GetClientRect(h, &r); ox = r.right > 0 ? x * g_w / r.right : x; oy = r.bottom > 0 ? y * g_h / r.bottom : y; } // window pixels to picture pixels
LRESULT CALLBACK myProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  const bool repeat = l & 0x40000000;
  if (g_multiplayer.exchange(false)) { CallWindowProcA(g_oldProc, h, WM_KEYDOWN, VK_F1, 1); CallWindowProcA(g_oldProc, h, WM_KEYUP, VK_F1, LPARAM(0xC0000001)); } // KenshiMP opens its own menu with F1
  if (m == WM_KEYDOWN && w == VK_F1) { if (!repeat) { setOpen(!g_open); g_place = true; } return 0; }
  if (m == WM_KEYUP && w == VK_F1) return 0;
  if (!g_open) return CallWindowProcA(g_oldProc, h, m, w, l);
  int x = 0, y = 0;
  switch (m) {
    case WM_MOUSEMOVE: toFrame(h, GET_X_LPARAM(l), GET_Y_LPARAM(l), x, y); g_mx = x; g_my = y; post({Input::Move, x, y, 0}); break; // the game keeps its own pointer up to date
    case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK: toFrame(h, GET_X_LPARAM(l), GET_Y_LPARAM(l), x, y); g_mx = x; g_my = y; post({Input::Press, x, y, 0}); return 0;
    case WM_LBUTTONUP: post({Input::Release, 0, 0, 0}); return 0;
    case WM_MOUSEWHEEL: { POINT p{GET_X_LPARAM(l), GET_Y_LPARAM(l)}; ScreenToClient(h, &p); toFrame(h, p.x, p.y, x, y); const int d = GET_WHEEL_DELTA_WPARAM(w); post({Input::Wheel, x, y, d / WHEEL_DELTA ? d / WHEEL_DELTA : d > 0 ? 1 : -1}); return 0; }
    case WM_RBUTTONDOWN: case WM_RBUTTONUP: case WM_MBUTTONDOWN: case WM_MBUTTONUP: case WM_XBUTTONDOWN: case WM_XBUTTONUP: case WM_CHAR: case WM_KEYUP: return 0;
    case WM_KEYDOWN: {
      int k = -1; switch (w) { case VK_UP: k = int(Key::Up); break; case VK_DOWN: k = int(Key::Down); break; case VK_LEFT: k = int(Key::Left); break; case VK_RIGHT: k = int(Key::Right); break; case VK_ADD: case VK_OEM_PLUS: k = int(Key::In); break; case VK_SUBTRACT: case VK_OEM_MINUS: k = int(Key::Out); break;
        case 'F': k = int(Key::Fit); break; case 'T': k = int(Key::Territory); break; case 'J': k = int(Key::Next); break; case 'K': k = int(Key::Prev); break; case VK_TAB: k = int(Key::Tab); break; case VK_ESCAPE: k = int(Key::Escape); break; }
      if (k >= 0 && (!repeat || k <= int(Key::Out) || k == int(Key::Next) || k == int(Key::Prev))) post({Input::KeyDown, 0, 0, k});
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
  say("Art of War Battle Map"); if (!hookScreen()) return; // without a screen hook the game keeps its own F1
  hookInput(); std::thread(drawLoop).detach(); std::thread(netLoop).detach();
}
extern "C" __declspec(dllexport) void dllStopPlugin() { g_open = false; }
BOOL WINAPI DllMain(HINSTANCE, DWORD, LPVOID) { return TRUE; }
