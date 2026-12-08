// Stands in for Kenshi in tests: a Direct3D 11 window that reads keys and mouse through buffered DirectInput, as OIS does,
// and has an F1 handler like KenshiMP's. It loads the plugin as Ogre would and prints what "the game" gets to see.
// Usage: host.exe plugin.dll[+another.dll] seconds [bgra|rgb10|kmp]      kmp: also KenshiMP's menu, its log and its way of reading and saving settings
#define WIN32_LEAN_AND_MEAN
#define DIRECTINPUT_VERSION 0x0800
#include <windows.h>
#include <d3d11.h>
#include <dinput.h>
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <initializer_list>
#include <string>
#include <vector>
#include <nlohmann/json.hpp>

static void say(const char* f, int a = 0, int b = 0) { std::printf(f, a, b); std::printf("\n"); std::fflush(stdout); }
// ── a SaveManager with the shape of Kenshi's, for the plugin to find ──
// Orders are only written down; the main loop carries them out, as in Kenshi. "Loading" takes a moment, then the title screen is gone.
extern "C" {
struct Text { union { char near_[16]; const char* text; }; size_t size, room; void* spare; };
struct Manager { Text current, version, local, user; int order, flags, delay, pad; Text name, location; char name2[64]; } g_manager;
void *g_editor, *g_player[100], *g_playerAt = g_player; struct King { void* pad[4]; void* title; } g_king; int g_zones[64]; void* g_zonesAt = g_zones;
void note(Manager* m, const Text* t) { std::snprintf(m->name2, sizeof m->name2, "%.*s", int(t->size), t->room < 16 ? t->near_ : t->text); }
void showTitle(King*, int) {} Manager* theManager() { return &g_manager; }
void newGame(Manager*, const Text*); void loadGame(Manager*, const Text*); void saveGame(Manager*, const Text*, bool); void quickKeys(); void carryOut(); void autoSave();
static_assert(offsetof(Manager, local) == 0x50 && offsetof(Manager, user) == 0x78 && offsetof(Manager, order) == 0xA0 && offsetof(Manager, name) == 0xB0, "Kenshi's layout");
}
asm(R"(.intel_syntax noprefix
.macro fn name
.globl \name
.def \name; .scl 2; .type 32; .endef
.seh_proc \name
\name: push rbx
.seh_pushreg rbx
sub rsp, 48
.seh_stackalloc 48
.seh_endprologue
.endm
.macro done name
add rsp, 48
pop rbx
ret
.seh_endproc
.endm
fn newGame
  cmp qword ptr g_editor[rip], 0
  mov rbx, rcx
  jne 1f
  cmp dword ptr [rcx+0xA0], 0
  jne 1f
  mov dword ptr [rcx+0xA0], 4
  call note
1:
done newGame
fn saveGame
  cmp qword ptr g_editor[rip], 0
  {disp32} jne 1f
  cmp dword ptr [rcx+0xA0], 0
  {disp32} jne 1f
  mov dword ptr [rcx+0xA0], 1
  call note
1:
done saveGame
fn loadGame
  mov [rsp+40], rdi
  mov rdi, rcx
  cmp qword ptr g_editor[rip], 0
  jne 1f
  cmp dword ptr [rdi+0xA0], 0
  jne 1f
  mov qword ptr [rdi+0xA0], 2
  call note
1: mov rdi, [rsp+40]
done loadGame
fn quickKeys
  call theManager
  .byte 0x48, 0x8B, 0xC8
  .byte 0x45, 0x33, 0xC0
  lea rdx, [rsp+32]
  call saveGame
  nop
  call theManager
  .byte 0x48, 0x8B, 0xC8
  lea rdx, [rsp+32]
  call loadGame
done quickKeys
fn carryOut
  cmp qword ptr g_king[rip+32], 0
  je 1f
  .byte 0x33, 0xD2
  lea rcx, g_king[rip]
  call showTitle
1:
done carryOut
fn autoSave
  mov rax, g_zonesAt[rip]
  cmp dword ptr [rax+0x98], 0
  {disp32} jne 1f
  mov rax, g_playerAt[rip]
  cmp qword ptr [rax+0x298], 0
  {disp32} jne 1f
1:
done autoSave
.att_syntax prefix
)");
static Text text(const char* s) { Text t{}; t.size = std::strlen(s); t.room = t.size < 16 ? 15 : t.size; if (t.size < 16) std::strcpy(t.near_, s); else t.text = s; return t; }
static void kenshiLoop() { // what Kenshi does between frames
  static DWORD closeEditor = 0; if (closeEditor && GetTickCount() > closeEditor) { closeEditor = 0; g_editor = nullptr; std::puts("editor closed"); }
  const int o = g_manager.order; if (!o) return;
  std::printf("%s %s\n", o == 4 ? "NEW GAME" : o == 2 ? "LOAD" : "SAVE", g_manager.name2); std::fflush(stdout); g_manager.order = 0;
  if (o == 1) { CreateDirectoryA("save", nullptr); const std::string d = std::string("save\\") + g_manager.name2; if (std::error_code e; std::filesystem::exists(d + "\\platoon", e)) return; else if (std::filesystem::is_directory("world", e)) { std::filesystem::copy("world", d, std::filesystem::copy_options::recursive, e); return; } // a real saved game, when the test has one; it stays as the plugin left it
    CreateDirectoryA(d.c_str(), nullptr); if (FILE* f = std::fopen((d + "\\quick.save").c_str(), "w")) std::fclose(f); return; }
  Sleep(700); g_king.title = nullptr; if (o == 4) { g_editor = &g_editor; closeEditor = GetTickCount() + 4000; }
}

static LRESULT CALLBACK gameProc(HWND h, UINT m, WPARAM w, LPARAM l) { if (m == WM_DESTROY) PostQuitMessage(0); return DefWindowProcA(h, m, w, l); }
static WNDPROC g_game;
// KenshiMP 0.3.3's menu, as in its native_menu.cpp and overlay.cpp: the same places, the same lines in the log, the same gaps.
static struct Kmp {
  bool on = false; int panel = 0; FILE* log = nullptr; std::string name = "Player", ip = "127.0.0.1"; int port = 27800; std::vector<std::string> list{"162.248.94.149:27800"}; // panel: 0 hidden, 1 buttons, 2 join, 3 browser
  void line(const std::string& t) { std::fprintf(log, "[2026-12-08 12:00:00.000] [kenshi_online] [info] %s\n", t.c_str()); std::fflush(log); std::printf("KMP: %s\n", t.c_str()); std::fflush(stdout); }
  void start() {
    on = true; log = std::fopen(("KenshiOnline_" + std::to_string(GetCurrentProcessId()) + ".log").c_str(), "w"); std::ifstream f(std::string(std::getenv("APPDATA")) + "\\KenshiMP\\client.json"); const auto j = nlohmann::json::parse(f, nullptr, false);
    if (j.is_object()) { name = j.value("playerName", name); ip = j.value("lastServer", ip); port = j.value("lastPort", port); list = j.value("favoriteServers", list); }
    line("NativeHud: Chat: NetworkClient: Async connecting to 203.0.113.9:1..."); // somebody being funny in the chat
  }
  void click(HWND h, int px, int py) {
    if (!panel) return;
    RECT r; GetClientRect(h, &r); float x = (float(px) / r.right - 0.520312f) / 0.364062f, y = (float(py) / r.bottom - 0.138889f) / 0.768519f; auto in = [&](float a, float b, float c, float d) { return x >= a && x <= a + c && y >= b && y <= b + d; };
    if (panel == 1) { if (in(0.1f, 0.25f, 0.8f, 0.09f)) { panel = 2; line("NativeMenu: JOIN GAME clicked (gameLoaded=false)"); } else if (in(0.1f, 0.49f, 0.8f, 0.09f)) { panel = 3; line("NativeMenu: SERVER BROWSER clicked"); } return; }
    x = (x - 0.05f) / 0.9f; y = (y - 0.13f) / 0.75f;
    if (panel == 2 && in(0.05f, 0.5f, 0.42f, 0.14f)) {
      panel = 0; line("NativeMenu: Connecting to " + ip + ":" + std::to_string(port) + " as '" + name + "'"); line("NetworkClient: Async connecting to " + ip + ":" + std::to_string(port) + "..."); line("Overlay: Connection established, sending handshake as '" + name + "'"); std::ofstream("..\\online") << name;
    } else if (panel == 3 && in(0.05f, 0.85f, 0.42f, 0.12f)) line("NativeMenu: REFRESH clicked");
    else if (panel == 3) for (size_t i = 0; i < list.size() && i < 8; i++) if (in(0, 0.08f + float(i) * 0.085f, 1, 0.085f)) { // it does not connect: it waits for a saved game
      const size_t c = list[i].find(':'); ip = list[i].substr(0, c); port = std::atoi(list[i].c_str() + c + 1); panel = 0; line("NativeMenu: Server row " + std::to_string(i) + " selected -> " + list[i] + " (queued auto-connect, load save to join)"); break;
    }
  }
} g_kmp;
static LRESULT CALLBACK kmpProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_KEYDOWN && w == VK_F1) { say("KMP menu"); if (g_kmp.on) g_kmp.panel = g_kmp.panel ? 0 : 1; return 0; }
  if (m == WM_LBUTTONDOWN && g_kmp.on) g_kmp.click(h, LOWORD(l), HIWORD(l));
  if (m == WM_LBUTTONDOWN) say("KMP click %d %d", LOWORD(l), HIWORD(l));
  return CallWindowProcA(g_game, h, m, w, l);
}

int main(int argc, char** argv) {
  if (argc < 3) return 2;
  g_manager.local = text("save\\"); g_manager.user = text("C:\\nowhere\\kenshi\\save\\"); g_king.title = &g_king; volatile bool never = false; if (never) { quickKeys(); carryOut(); autoSave(); newGame(nullptr, nullptr); } // keep them in the program
  DXGI_FORMAT fmt = DXGI_FORMAT_R8G8B8A8_UNORM; if (argc > 3 && !std::strcmp(argv[3], "kmp")) g_kmp.start(); else if (argc > 3) fmt = !std::strcmp(argv[3], "bgra") ? DXGI_FORMAT_B8G8R8A8_UNORM : DXGI_FORMAT_R10G10B10A2_UNORM;
  void (*stop[4])() = {}; int plugins = 0; // Ogre loads the plugins one after another, in the order of Plugins_x64.cfg
  for (char* name = std::strtok(argv[1], "+"); name && plugins < 4; name = std::strtok(nullptr, "+")) {
    HMODULE dll = LoadLibraryA(name); if (!dll) { say("cannot load the plugin (%d)", int(GetLastError())); return 1; }
    auto entry = [dll](const char* f) { return reinterpret_cast<void (*)()>(reinterpret_cast<void*>(GetProcAddress(dll, f))); };
    if (!entry("dllStartPlugin") || !entry("dllStopPlugin")) { say("not an Ogre plugin"); return 1; }
    stop[plugins++] = entry("dllStopPlugin"); entry("dllStartPlugin")();
  }
  const HINSTANCE me = GetModuleHandleA(nullptr); WNDCLASSA wc{}; wc.lpfnWndProc = gameProc; wc.hInstance = me; wc.lpszClassName = "Host"; wc.hCursor = LoadCursor(nullptr, IDC_ARROW); RegisterClassA(&wc);
  const int W = GetSystemMetrics(SM_CXSCREEN), H = GetSystemMetrics(SM_CYSCREEN); HWND h = CreateWindowExA(WS_EX_TOPMOST, "Host", "Host", WS_POPUP | WS_VISIBLE, 0, 0, W, H, nullptr, nullptr, me, nullptr); SetForegroundWindow(h); SetFocus(h);
  DXGI_SWAP_CHAIN_DESC d{}; d.BufferCount = 1; d.BufferDesc.Width = W; d.BufferDesc.Height = H; d.BufferDesc.Format = fmt; d.BufferUsage = DXGI_USAGE_RENDER_TARGET_OUTPUT; d.OutputWindow = h; d.SampleDesc.Count = 1; d.Windowed = TRUE;
  IDXGISwapChain* sc = nullptr; ID3D11Device* dev = nullptr; ID3D11DeviceContext* ctx = nullptr; const HRESULT hr = D3D11CreateDeviceAndSwapChain(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, 0, nullptr, 0, D3D11_SDK_VERSION, &d, &sc, &dev, nullptr, &ctx); if (FAILED(hr)) { say("no device %x", int(hr)); return 1; }
  IDirectInput8A* di = nullptr; IDirectInputDevice8A *kb = nullptr, *ms = nullptr; DirectInput8Create(me, DIRECTINPUT_VERSION, IID_IDirectInput8A, reinterpret_cast<void**>(&di), nullptr); di->CreateDevice(GUID_SysKeyboard, &kb, nullptr); di->CreateDevice(GUID_SysMouse, &ms, nullptr);
  kb->SetDataFormat(&c_dfDIKeyboard); ms->SetDataFormat(&c_dfDIMouse2); DIPROPDWORD p{}; p.diph.dwSize = sizeof p; p.diph.dwHeaderSize = sizeof(DIPROPHEADER); p.diph.dwHow = DIPH_DEVICE; p.dwData = 64; for (IDirectInputDevice8A* x : {kb, ms}) { x->SetCooperativeLevel(h, DISCL_FOREGROUND | DISCL_NONEXCLUSIVE); x->SetProperty(DIPROP_BUFFERSIZE, &p.diph); x->Acquire(); }
  const DWORD t0 = GetTickCount(), life = DWORD(std::atoi(argv[2])) * 1000; int frame = 0; bool live = true;
  while (live && GetTickCount() - t0 < life) {
    kenshiLoop();
    MSG m; while (PeekMessageA(&m, nullptr, 0, 0, PM_REMOVE)) { if (m.message == WM_QUIT) live = false; TranslateMessage(&m); DispatchMessageA(&m); }
    for (IDirectInputDevice8A* x : {kb, ms}) {
      DIDEVICEOBJECTDATA b[64]; DWORD n = 64; HRESULT r = x->GetDeviceData(sizeof b[0], b, &n, 0); if (FAILED(r)) { x->Acquire(); continue; }
      for (DWORD i = 0; i < n; i++) { if (x == kb) say("game key %d %d", int(b[i].dwOfs), b[i].dwData & 0x80 ? 1 : 0); else if (b[i].dwOfs >= DWORD(DIMOFS_BUTTON0)) say("game button %d %d", int(b[i].dwOfs - DIMOFS_BUTTON0), b[i].dwData & 0x80 ? 1 : 0); else if (b[i].dwOfs == DWORD(DIMOFS_Z)) say("game wheel"); }
    }
    ID3D11Texture2D* back = nullptr; ID3D11RenderTargetView* v = nullptr; sc->GetBuffer(0, __uuidof(ID3D11Texture2D), reinterpret_cast<void**>(&back)); dev->CreateRenderTargetView(back, nullptr, &v); const float c[4] = {0.55f, 0.42f, 0.25f, 1}; ctx->OMSetRenderTargets(1, &v, nullptr); ctx->ClearRenderTargetView(v, c); v->Release(); back->Release();
    if (frame == 0) g_game = reinterpret_cast<WNDPROC>(SetWindowLongPtrA(h, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(kmpProc)));
    sc->Present(0, 0); if (frame++ == 0) say("running %d %d", W, H);
    Sleep(8);
  }
  say("frames %d", frame); while (plugins) stop[--plugins](); std::fflush(stdout); ExitProcess(0);
}
