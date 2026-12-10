// Stands in for the Discord app on Windows in tests: opens its pipe, answers the greeting and prints every message it is given.
// Usage: discord.exe seconds
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>

static HANDLE g_pipe;
static bool get(void* p, DWORD n) { for (DWORD got = 0; n; n -= got, p = static_cast<char*>(p) + got) if (!ReadFile(g_pipe, p, n, &got, nullptr) || !got) return false; return true; }
static void put(uint32_t op, const std::string& b) { const uint32_t h[2] = {op, uint32_t(b.size())}; DWORD n; WriteFile(g_pipe, h, 8, &n, nullptr); WriteFile(g_pipe, b.data(), h[1], &n, nullptr); } // in two pieces, as it may happen
static DWORD WINAPI end(void* ms) { Sleep(DWORD(reinterpret_cast<uintptr_t>(ms))); ExitProcess(0); }

int main(int argc, char** argv) {
  CreateThread(nullptr, 0, end, reinterpret_cast<void*>(uintptr_t(argc > 1 ? std::atoi(argv[1]) : 30) * 1000), 0, nullptr); setvbuf(stdout, nullptr, _IONBF, 0);
  for (;;) {
    g_pipe = CreateNamedPipeA("\\\\.\\pipe\\discord-ipc-0", PIPE_ACCESS_DUPLEX, PIPE_TYPE_BYTE | PIPE_WAIT, 1, 65536, 65536, 0, nullptr); if (g_pipe == INVALID_HANDLE_VALUE) { std::puts("no pipe"); return 1; }
    if (ConnectNamedPipe(g_pipe, nullptr) || GetLastError() == ERROR_PIPE_CONNECTED) {
      uint32_t h[2]; while (get(h, 8) && h[1] < 65536) {
        std::string b(h[1], 0); if (!get(&b[0], h[1])) break;
        std::printf("%u %s\n", h[0], b.c_str());
        if (h[0] == 0) { put(1, "{\"cmd\":\"DISPATCH\",\"data\":{\"v\":1},\"evt\":\"READY\",\"nonce\":null}"); put(3, "{\"are\":\"you there\"}"); } else if (h[0] == 1) put(1, "{\"cmd\":\"SET_ACTIVITY\",\"data\":{},\"evt\":null}");
      }
      std::puts("gone");
    }
    CloseHandle(g_pipe);
  }
}
