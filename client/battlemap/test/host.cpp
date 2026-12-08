// Stands in for Kenshi in tests: a Direct3D 11 window that reads keys and mouse through buffered DirectInput, as OIS does,
// and has an F1 handler like KenshiMP's. It loads the plugin as Ogre would and prints what "the game" gets to see.
// Usage: host.exe plugin.dll[+another.dll] seconds [bgra|rgb10]
#define WIN32_LEAN_AND_MEAN
#define DIRECTINPUT_VERSION 0x0800
#include <windows.h>
#include <d3d11.h>
#include <dinput.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <initializer_list>

static void say(const char* f, int a = 0, int b = 0) { std::printf(f, a, b); std::printf("\n"); std::fflush(stdout); }
static LRESULT CALLBACK gameProc(HWND h, UINT m, WPARAM w, LPARAM l) { if (m == WM_DESTROY) PostQuitMessage(0); return DefWindowProcA(h, m, w, l); }
static WNDPROC g_game;
static LRESULT CALLBACK kmpProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_KEYDOWN && w == VK_F1) { say("KMP menu"); return 0; }
  if (m == WM_LBUTTONDOWN) say("KMP click %d %d", LOWORD(l), HIWORD(l));
  return CallWindowProcA(g_game, h, m, w, l);
}

int main(int argc, char** argv) {
  if (argc < 3) return 2;
  DXGI_FORMAT fmt = DXGI_FORMAT_R8G8B8A8_UNORM; if (argc > 3) fmt = !std::strcmp(argv[3], "bgra") ? DXGI_FORMAT_B8G8R8A8_UNORM : DXGI_FORMAT_R10G10B10A2_UNORM;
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
