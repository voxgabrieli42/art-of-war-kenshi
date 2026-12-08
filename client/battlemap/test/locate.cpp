// Run the locator on a Kenshi executable on disk, and check that damaged copies never give a wrong answer.
// Usage: locate kenshi_x64.exe
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <random>
#include "../src/locate.hpp"

using namespace aow;

int main(int argc, char** argv) {
  if (argc < 2) return 2;
  std::ifstream in(argv[1], std::ios::binary); const std::vector<uint8_t> f((std::istreambuf_iterator<char>(in)), {}); auto u32 = [&f](size_t at) { uint32_t v = 0; if (at + 4 <= f.size()) std::memcpy(&v, &f[at], 4); return v; };
  if (f.size() < 0x1000) { std::puts("cannot read it"); return 2; }
  const uint32_t pe = u32(0x3C), count = u32(pe + 6) & 0xFFFF, first = pe + 24 + (u32(pe + 20) & 0xFFFF); std::vector<uint8_t> m(u32(pe + 24 + 56)); // lay it out as Windows does
  std::copy_n(f.begin(), std::min<size_t>(0x1000, u32(pe + 24 + 60)), m.begin());
  for (uint32_t i = 0; i < count; i++) { const uint32_t h = first + i * 40, va = u32(h + 12), from = u32(h + 20), size = std::min(u32(h + 16), u32(h + 8)); if (size_t(from) + size <= f.size() && size_t(va) + size <= m.size()) std::copy_n(f.begin() + from, size, m.begin() + va); }
  const auto t0 = std::chrono::steady_clock::now(); const Kenshi k = Locator(m.data(), m.size()).find();
  std::printf("newGame %x  load %x  save %x  manager %x  title %x  editor %x  zones %x+%x  %s  (%.0f ms)\n", k.newGame, k.load, k.save, k.manager, k.title, k.editor, k.zones, k.loading, k.missing.empty() ? "all found" : ("MISSING: " + k.missing).c_str(), std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count());
  if (!k.missing.empty()) return 1;
  std::mt19937 r(3); int refused = 0, same = 0, wrong = 0; // spoil a few bytes near the places that matter
  for (int i = 0; i < 60; i++) {
    const uint32_t at = (i % 3 == 0 ? k.newGame : i % 3 == 1 ? k.save : k.load) + r() % 0x90; const uint8_t was = m[at]; m[at] = uint8_t(r());
    const Kenshi q = Locator(m.data(), m.size()).find(); if (!q.missing.empty()) refused++; else if (q.newGame == k.newGame && q.load == k.load && q.save == k.save && q.manager == k.manager && q.title == k.title && q.editor == k.editor) same++; else wrong++;
    m[at] = was;
  }
  std::printf("60 damaged copies: %d refused, %d still right, %d wrong\n", refused, same, wrong); return wrong != 0;
}
