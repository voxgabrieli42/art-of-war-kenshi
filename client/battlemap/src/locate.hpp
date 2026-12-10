// Finds, in a loaded Kenshi executable, the few functions that start, load and save a game. No fixed addresses: Kenshi
// builds differ, and RE_Kenshi starts another executable than Steam. Two instructions are found by their shape and
// everything else is followed from there. Every step must give exactly one answer; otherwise nothing is used.
//
//   SaveManager::newGame(const std::string& start)      asks for a new game; the game's own loop then does it
//   SaveManager::load(const std::string& name)          likewise, for a saved game
//   SaveManager::save(const std::string& name, bool)    likewise; all three refuse while the character editor is open
#pragma once
#include <cstdint>
#include <cstring>
#include <initializer_list>
#include <string>
#include <vector>

namespace aow {

struct Kenshi { // offsets from the start of the executable in memory
  uint32_t newGame = 0, load = 0, save = 0, manager = 0; // functions; `manager` returns the SaveManager
  uint32_t title = 0, editor = 0;                         // pointers that are null unless the title screen / character editor is open
  uint32_t zones = 0, loading = 0;                        // pointer to the zone manager, and where in it the loading phase is (0 = done)
  std::string missing;                                    // what was not found; empty when everything was
};

class Locator {
 public:
  Locator(const uint8_t* image, size_t size) : b(image), n(size) {}

  Kenshi find() {
    Kenshi k; if (!sections()) { k.missing = "not a 64-bit program"; return k; }
    auto fail = [&k](const char* what) { k.missing = what; return k; };
    // cmp [rcx+A0],0; jne; mov [rcx+A0],4 -- the order is only taken when none is pending
    const auto a = all({0x83, 0xB9, 0xA0, 0, 0, 0, 0, 0x75, -1, 0xC7, 0x81, 0xA0, 0, 0, 0, 4, 0, 0, 0}); if (a.size() != 1 || !function(a[0], k.newGame)) return fail("newGame");
    if (!guard(k.newGame, a[0], k.editor)) return fail("editor");
    const auto s = all({0x83, 0xB9, 0xA0, 0, 0, 0, 0, 0x0F, 0x85, -1, -1, -1, -1, 0xC7, 0x81, 0xA0, 0, 0, 0, 1, 0, 0, 0}); if (s.size() != 1 || !function(s[0], k.save)) return fail("save");
    uint32_t other = 0; if (!guard(k.save, s[0], other) || other != k.editor) return fail("save guard");
    // The quick-save key: manager()->save("quicksave", false). The quick-load key: manager()->load("quicksave").
    for (uint32_t i = text + 24; i + 5 <= end; i++) if (b[i] == 0xE8 && target(i) == k.save) { const uint32_t m = caller(i, true); if (m && k.manager && m != k.manager) return fail("manager (several)"); if (m) k.manager = m; }
    if (!k.manager) return fail("manager");
    for (uint32_t i = text + 24; i + 5 <= end; i++) if (b[i] == 0xE8) {
      const uint32_t to = target(i); if (!to || to == k.load || caller(i, false) != k.manager || !loads(to, k.editor)) continue;
      if (k.load) return fail("load (several)");
      k.load = to;
    }
    if (!k.load) return fail("load");
    // if (king.title) king.showTitle(false) -- in the code that carries the orders out; the pointer is king's field at 0x20
    for (uint32_t i : all({0x48, 0x83, 0x3D, -1, -1, -1, -1, 0, 0x74, 0x0E, 0x33, 0xD2, 0x48, 0x8D, 0x0D, -1, -1, -1, -1, 0xE8})) {
      const uint32_t p = rel(i + 3) + 1, king = rel(i + 15); if (p != king + 0x20) continue;
      if (k.title && k.title != p) return fail("title (several)");
      k.title = p;
    }
    if (!k.title || !data(k.title)) return fail("title");
    // Kenshi's own autosave waits while zones are loading: cmp [zones+phase],0; jne; mov rax,[player]; cmp [rax+..],0; jne
    const auto z = all({0x48, 0x8B, 0x05, -1, -1, -1, -1, 0x83, 0xB8, -1, -1, -1, -1, 0, 0x0F, 0x85, -1, -1, -1, -1, 0x48, 0x8B, 0x05, -1, -1, -1, -1, 0x48, 0x83, 0xB8, -1, -1, 0, 0, 0, 0x0F, 0x85}); if (z.size() != 1) return fail("zones");
    k.zones = rel(z[0] + 3); std::memcpy(&k.loading, b + z[0] + 9, 4); if (!data(k.zones) || k.loading > 0x1000000) return fail("zones");
    return k;
  }

 private:
  const uint8_t* b; size_t n; uint32_t text = 0, end = 0, pdata = 0, pdataEnd = 0;
  uint32_t u32(size_t at) const { uint32_t v = 0; if (at + 4 <= n) std::memcpy(&v, b + at, 4); return v; }
  uint16_t u16(size_t at) const { uint16_t v = 0; if (at + 2 <= n) std::memcpy(&v, b + at, 2); return v; }

  bool sections() {
    if (n < 0x1000 || b[0] != 'M' || b[1] != 'Z') return false;
    const uint32_t pe = u32(0x3C); if (pe > 0x800 || u32(pe) != 0x4550 || u16(pe + 4) != 0x8664) return false;
    const uint32_t first = pe + 24 + u16(pe + 20); for (int i = 0; i < u16(pe + 6) && first + i * 40 + 40 <= 0x1000; i++) {
      const uint32_t h = first + i * 40; if (!text && (u32(h + 36) & 0x20000000)) { text = u32(h + 12); end = text + u32(h + 8); }
    }
    pdata = u32(pe + 24 + 112 + 3 * 8); pdataEnd = pdata + u32(pe + 24 + 112 + 3 * 8 + 4);
    return text >= 0x1000 && end > text && end <= n && pdata && pdataEnd > pdata && pdataEnd <= n;
  }
  bool data(uint32_t at) const { return at % 8 == 0 && at + 8 <= n && (at < text || at >= end); }
  uint32_t rel(uint32_t at) const { return at + 4 + u32(at); } // the address a 4-byte relative reference means
  bool is(uint32_t at, std::initializer_list<int> p) const { if (at < text || at + p.size() > end) return false; for (int v : p) { if (v >= 0 && b[at] != v) return false; at++; } return true; }

  std::vector<uint32_t> all(std::initializer_list<int> p) const { // where the bytes are (-1 matches any); at most 16
    std::vector<uint32_t> out; const int first = *p.begin(); const uint8_t *q = b + text, *stop = b + end - p.size();
    while (q < stop && out.size() < 16 && (q = static_cast<const uint8_t*>(std::memchr(q, first, size_t(stop - q))))) { if (is(uint32_t(q - b), p)) out.push_back(uint32_t(q - b)); q++; }
    return out;
  }
  bool function(uint32_t inside, uint32_t& start) const { uint32_t stop; return bounds(inside, start, stop); }
  bool bounds(uint32_t inside, uint32_t& start, uint32_t& stop) const { // from the table Windows itself uses to unwind the stack
    uint32_t lo = 0, hi = (pdataEnd - pdata) / 12;
    while (lo < hi) { const uint32_t mid = (lo + hi) / 2, at = pdata + mid * 12; if (u32(at) > inside) hi = mid; else if (u32(at + 4) <= inside) lo = mid + 1; else { start = u32(at); stop = u32(at + 4); return start >= text && stop <= end; } }
    return false;
  }
  uint32_t target(uint32_t call) const { // where a call or jump goes, through the linker's jump tables
    uint32_t to = rel(call + 1); for (int i = 0; i < 4; i++) { if (to < text || to + 5 > end) return 0; if (b[to] != 0xE9) return to; to = rel(to + 1); }
    return 0;
  }
  bool guard(uint32_t from, uint32_t to, uint32_t& pointer) const { // cmp qword [editor],0 just before the order is checked
    int found = 0; for (uint32_t i = from; i < to; i++) if (is(i, {0x48, 0x83, 0x3D, -1, -1, -1, -1, 0})) { pointer = rel(i + 3) + 1; found++; }
    return found == 1 && data(pointer);
  }
  // Is this call written as manager()->f(&text) or manager()->f(&text, false)? Returns the function that gave the manager.
  uint32_t caller(uint32_t call, bool flag) const {
    uint32_t i = 0; if (is(call - 5, {0x48, 0x8D, 0x54, 0x24, -1})) i = call - 5; else if (is(call - 4, {0x48, 0x8D, 0x55, -1})) i = call - 4; else if (is(call - 7, {0x48, 0x8D, 0x95})) i = call - 7; else if (is(call - 8, {0x48, 0x8D, 0x94, 0x24})) i = call - 8; else return 0;
    if (flag) { if (is(i - 6, {0x48, 0x8B, 0xC8, 0x45, 0x33, 0xC0}) || is(i - 6, {0x45, 0x33, 0xC0, 0x48, 0x8B, 0xC8})) i -= 6; else return 0; }
    else if (is(i - 3, {0x48, 0x8B, 0xC8})) i -= 3; else return 0;
    return b[i - 5] == 0xE8 ? target(i - 5) : 0;
  }
  bool loads(uint32_t f, uint32_t editor) const { // sets order 2, with the same guard
    uint32_t from, to; if (!bounds(f, from, to) || from != f || to - from > 0x1000) return false;
    bool order = false, guarded = false; for (uint32_t i = from; i < to; i++) { order |= is(i, {0x48, 0xC7, 0x87, 0xA0, 0, 0, 0, 2, 0, 0, 0}); guarded |= is(i, {0x48, 0x83, 0x3D, -1, -1, -1, -1, 0}) && rel(i + 3) + 1 == editor; }
    return order && guarded;
  }
};

}  // namespace aow
