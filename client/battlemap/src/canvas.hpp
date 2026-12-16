// A small software canvas: the Battle Map is drawn here, on a worker thread, and only copied to the screen by the game's.
// No Windows code, so the same drawing can be checked as a PNG on any machine (see preview.cpp).
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <unordered_map>
#include <vector>
#include "stb_truetype.h"

namespace aow {

struct Colour { uint8_t r = 0, g = 0, b = 0; float a = 1; };
inline Colour rgb(uint32_t v, float a = 1) { return {uint8_t(v >> 16), uint8_t(v >> 8), uint8_t(v), a}; }
inline Colour fade(Colour c, float a) { c.a *= a; return c; }
inline Colour mix(Colour x, Colour y, float k) {
  auto m = [k](uint8_t p, uint8_t q) { return uint8_t(p + (q - p) * k); };
  return {m(x.r, y.r), m(x.g, y.g), m(x.b, y.b), x.a + (y.a - x.a) * k};
}
struct Picture { int w = 0, h = 0; std::vector<uint8_t> px; }; // RGBA, with its own transparency

struct Rect {
  int x = 0, y = 0, w = 0, h = 0;
  bool has(int px, int py) const { return px >= x && py >= y && px < x + w && py < y + h; }
  Rect inset(int d) const { return {x + d, y + d, w - 2 * d, h - 2 * d}; }
};

class Font {
 public:
  struct Glyph { int w = 0, h = 0, ox = 0, oy = 0; float advance = 0; std::vector<uint8_t> a; };
  bool load(const unsigned char* data) { ok_ = stbtt_InitFont(&info_, data, stbtt_GetFontOffsetForIndex(data, 0)) != 0; return ok_; }
  const Glyph& glyph(int cp, int px) {
    const uint64_t key = (uint64_t(uint32_t(cp)) << 16) | uint32_t(px);
    auto it = cache_.find(key); if (it != cache_.end()) return it->second;
    if (cache_.size() > 8192) cache_.clear();
    Glyph g; const float s = stbtt_ScaleForPixelHeight(&info_, float(px) * 1.164f); // DejaVu: close to the CSS size
    int adv = 0, lsb = 0, x0, y0, x1, y1; const int gi = stbtt_FindGlyphIndex(&info_, cp);
    stbtt_GetGlyphHMetrics(&info_, gi, &adv, &lsb); stbtt_GetGlyphBitmapBox(&info_, gi, s, s, &x0, &y0, &x1, &y1);
    g.w = std::max(0, x1 - x0); g.h = std::max(0, y1 - y0); g.ox = x0; g.oy = y0; g.advance = adv * s;
    if (g.w && g.h) { g.a.resize(size_t(g.w) * g.h); stbtt_MakeGlyphBitmap(&info_, g.a.data(), g.w, g.h, g.w, s, s, gi); }
    return cache_.emplace(key, std::move(g)).first->second;
  }
 private:
  stbtt_fontinfo info_{}; bool ok_ = false; std::unordered_map<uint64_t, Glyph> cache_;
};

inline int nextCodepoint(const std::string& s, size_t& i) { // tolerant UTF-8: a broken byte becomes '?'
  const unsigned char c = s[i++];
  if (c < 0x80) return c;
  const int n = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : c >= 0xC0 ? 1 : -1; if (n < 0) return '?';
  int cp = c & (0x3F >> n);
  for (int k = 0; k < n; k++) { if (i >= s.size() || (static_cast<unsigned char>(s[i]) & 0xC0) != 0x80) return '?'; cp = (cp << 6) | (s[i++] & 0x3F); }
  return cp;
}

class Canvas {
 public:
  int w = 0, h = 0; std::vector<uint8_t> px; // RGBA, opaque
  Font* regular = nullptr; Font* bold = nullptr;

  void resize(int W, int H) { w = W; h = H; px.assign(size_t(W) * H * 4, 255); clipAll(); }
  void whole(const Picture& p) { if (p.w == w && p.h == h && p.px.size() == px.size()) px = p.px; } // a picture as large as the canvas, as it is
  void clip(Rect r) { cx0_ = std::clamp(r.x, 0, w); cy0_ = std::clamp(r.y, 0, h); cx1_ = std::clamp(r.x + r.w, cx0_, w); cy1_ = std::clamp(r.y + r.h, cy0_, h); }
  void clipAll() { cx0_ = cy0_ = 0; cx1_ = w; cy1_ = h; }

  void dot(int x, int y, Colour c, float cover = 1) {
    if (x < cx0_ || y < cy0_ || x >= cx1_ || y >= cy1_) return;
    blend(&px[(size_t(y) * w + x) * 4], c, c.a * cover);
  }
  void fill(Rect r, Colour c) {
    const int x0 = std::max(r.x, cx0_), x1 = std::min(r.x + r.w, cx1_), y0 = std::max(r.y, cy0_), y1 = std::min(r.y + r.h, cy1_);
    for (int y = y0; y < y1; y++) { uint8_t* p = &px[(size_t(y) * w + x0) * 4]; for (int x = x0; x < x1; x++, p += 4) blend(p, c, c.a); }
  }
  void round(Rect r, float rad, Colour c) { shape(r, rad, c, 0); }
  void picture(const Picture& p, Rect r, float a = 1) { // as large as fits in r, in the middle, smoothly scaled
    if (p.w <= 0 || p.h <= 0 || r.w <= 0 || r.h <= 0 || p.px.size() < size_t(p.w) * p.h * 4) return;
    const float k = std::min(float(r.w) / float(p.w), float(r.h) / float(p.h)); const int dw = std::max(1, int(float(p.w) * k)), dh = std::max(1, int(float(p.h) * k)), ox = r.x + (r.w - dw) / 2, oy = r.y + (r.h - dh) / 2;
    const int x0 = std::max(ox, cx0_), x1 = std::min(ox + dw, cx1_), y0 = std::max(oy, cy0_), y1 = std::min(oy + dh, cy1_); const float step = 1 / k; const int n = std::clamp(int(std::ceil(step)), 1, 4); // shrinking averages n × n samples
    for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) {
      float r_ = 0, g = 0, b = 0, al = 0;
      for (int j = 0; j < n; j++) for (int i = 0; i < n; i++) {
        const float fx = std::clamp((float(x - ox) + (float(i) + 0.5f) / float(n)) * step - 0.5f, 0.f, float(p.w - 1)), fy = std::clamp((float(y - oy) + (float(j) + 0.5f) / float(n)) * step - 0.5f, 0.f, float(p.h - 1));
        const int ix = int(fx), iy = int(fy); const float tx = fx - float(ix), ty = fy - float(iy);
        for (int q = 0; q < 4; q++) { const uint8_t* c = &p.px[(size_t(std::min(p.h - 1, iy + (q >> 1))) * p.w + std::min(p.w - 1, ix + (q & 1))) * 4]; const float wa = ((q & 1) ? tx : 1 - tx) * ((q >> 1) ? ty : 1 - ty) * float(c[3]) / 255.f; r_ += float(c[0]) * wa; g += float(c[1]) * wa; b += float(c[2]) * wa; al += wa; }
      }
      if (al > 0.001f) dot(x, y, {uint8_t(std::clamp(r_ / al, 0.f, 255.f)), uint8_t(std::clamp(g / al, 0.f, 255.f)), uint8_t(std::clamp(b / al, 0.f, 255.f)), a}, al / float(n * n));
    }
  }
  void ellipse(float x, float y, float rx, float ry, Colour c) { // filled, soft at the edge
    if (rx <= 0 || ry <= 0) return;
    for (int py = int(std::floor(y - ry)); py <= int(std::ceil(y + ry)); py++) { const float dy = (float(py) + 0.5f - y) / ry; if (dy * dy >= 1) continue; const float half = rx * std::sqrt(1 - dy * dy); for (int px_ = int(std::floor(x - half)); px_ <= int(std::ceil(x + half)); px_++) { const float e = half - std::fabs(float(px_) + 0.5f - x); if (e > 0) dot(px_, py, c, std::min(1.f, e)); } }
  }
  void outline(Rect r, float rad, Colour c, float width = 1) { shape(r, rad, c, width); }
  void circle(float x, float y, float r, Colour c) { ring(x, y, r, r + 1, c); }
  void ring(float x, float y, float r, float width, Colour c) {
    if (!inView(x, y, r + 1)) return;
    for (int j = int(std::floor(y - r - 1)); j <= int(y + r + 1); j++) for (int i = int(std::floor(x - r - 1)); i <= int(x + r + 1); i++) {
      const float d = std::hypot(i + 0.5f - x, j + 0.5f - y), k = std::min(r - d + 0.5f, d - (r - width) + 0.5f);
      if (k > 0) dot(i, j, c, std::min(1.f, k));
    }
  }
  void line(float x0, float y0, float x1, float y1, float width, Colour c, float dash = 0, float phase = 0) {
    const float dx = x1 - x0, dy = y1 - y0, len = std::hypot(dx, dy); if (len < 0.01f || !std::isfinite(len)) return;
    const float ux = dx / len, uy = dy / len, hw = width / 2;
    const int ya = std::max(cy0_, int(std::min(y0, y1) - hw - 1)), yb = std::min(cy1_ - 1, int(std::max(y0, y1) + hw + 1));
    const int xa = std::max(cx0_, int(std::min(x0, x1) - hw - 1)), xb = std::min(cx1_ - 1, int(std::max(x0, x1) + hw + 1));
    for (int j = ya; j <= yb; j++) {
      int a = xa, b = xb;
      if (std::fabs(uy) > 0.02f) { // only the part of this row the line crosses
        const float at = x0 + (j + 0.5f - y0) * ux / uy, reach = (hw + 1.5f) / std::fabs(uy) + 1;
        a = std::max(a, int(std::max(at - reach, -1e6f))); b = std::min(b, int(std::min(at + reach, 1e6f)));
      }
      for (int i = a; i <= b; i++) {
        const float px_ = i + 0.5f - x0, py_ = j + 0.5f - y0, t = px_ * ux + py_ * uy, k = hw - std::fabs(px_ * uy - py_ * ux) + 0.5f;
        if (k <= 0 || t < 0 || t > len || (dash > 0 && std::fmod(t + phase, dash * 2) > dash)) continue;
        dot(i, j, c, std::min(1.f, k));
      }
    }
  }
  void triangle(float ax, float ay, float bx, float by, float tx, float ty, Colour c) {
    const int x0 = std::max(cx0_, int(std::min({ax, bx, tx})) - 1), x1 = std::min(cx1_ - 1, int(std::max({ax, bx, tx})) + 1);
    const int y0 = std::max(cy0_, int(std::min({ay, by, ty})) - 1), y1 = std::min(cy1_ - 1, int(std::max({ay, by, ty})) + 1);
    const float area = (bx - ax) * (ty - ay) - (by - ay) * (tx - ax); if (std::fabs(area) < 0.01f) return;
    const float sg = area > 0 ? 1.f : -1.f;
    auto edge = [&](float px_, float py_, float qx, float qy, float x, float y) { return sg * ((qx - px_) * (y - py_) - (qy - py_) * (x - px_)) / std::max(0.01f, std::hypot(qx - px_, qy - py_)); };
    for (int j = y0; j <= y1; j++) for (int i = x0; i <= x1; i++) {
      const float x = i + 0.5f, y = j + 0.5f, k = std::min({edge(ax, ay, bx, by, x, y), edge(bx, by, tx, ty, x, y), edge(tx, ty, ax, ay, x, y)}) + 0.5f;
      if (k > 0) dot(i, j, c, std::min(1.f, k));
    }
  }

  int textWidth(const std::string& s, int size, bool b = false) {
    float x = 0; for (size_t i = 0; i < s.size();) x += font(b).glyph(nextCodepoint(s, i), size).advance;
    return int(std::ceil(x));
  }
  // y is the top of the line box; a line box is 1.35 x size high. Returns the x after the text.
  int text(int x, int y, const std::string& s, int size, Colour c, bool b = false) {
    float at = float(x); const int base = y + int(std::lround(size * 1.05f));
    for (size_t i = 0; i < s.size();) {
      const Font::Glyph& g = font(b).glyph(nextCodepoint(s, i), size); const int gx = int(std::lround(at)) + g.ox, gy = base + g.oy;
      for (int j = 0; j < g.h; j++) for (int k = 0; k < g.w; k++) if (const uint8_t a = g.a[size_t(j) * g.w + k]) dot(gx + k, gy + j, c, a / 255.f);
      at += g.advance;
    }
    return int(std::ceil(at));
  }
  void textRight(int x, int y, const std::string& s, int size, Colour c, bool b = false) { text(x - textWidth(s, size, b), y, s, size, c, b); }
  void textMid(Rect r, const std::string& s, int size, Colour c, bool b = false) { text(r.x + (r.w - textWidth(s, size, b)) / 2, r.y + (r.h - int(size * 1.35f)) / 2, s, size, c, b); }
  void textHalo(int x, int y, const std::string& s, int size, Colour c, bool b = false) {
    const Colour k = rgb(0x0B0F14, 0.75f); for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) if (dx || dy) text(x + dx, y + dy, s, size, fade(k, 0.5f), b);
    text(x, y, s, size, c, b);
  }
  std::string ellipsis(const std::string& s, int size, int maxW, bool b = false) {
    if (textWidth(s, size, b) <= maxW) return s;
    const int dots = textWidth("…", size, b); float at = 0; size_t i = 0, keep = 0;
    while (i < s.size()) { at += font(b).glyph(nextCodepoint(s, i), size).advance; if (at + dots > maxW) break; keep = i; }
    return s.substr(0, keep) + "…";
  }
  std::vector<std::string> wrap(const std::string& s, int size, int maxW, size_t maxLines, bool b = false) {
    std::vector<std::string> out; std::string line; size_t i = 0;
    while (i < s.size()) {
      size_t j = s.find(' ', i); if (j == std::string::npos) j = s.size();
      const std::string word = s.substr(i, j - i), tryLine = line.empty() ? word : line + " " + word;
      if (line.empty() || textWidth(tryLine, size, b) <= maxW) line = tryLine;
      else if (out.size() + 1 == maxLines) { out.push_back(ellipsis(line + " " + s.substr(i), size, maxW, b)); return out; }
      else { out.push_back(ellipsis(line, size, maxW, b)); line = word; }
      i = j + 1;
    }
    if (!line.empty()) out.push_back(ellipsis(line, size, maxW, b));
    return out;
  }

 private:
  int cx0_ = 0, cy0_ = 0, cx1_ = 0, cy1_ = 0;
  Font& font(bool b) { return b ? *bold : *regular; }
  bool inView(float x, float y, float r) const { return std::isfinite(x) && std::isfinite(y) && x + r >= cx0_ && y + r >= cy0_ && x - r <= cx1_ && y - r <= cy1_; }
  static void blend(uint8_t* p, Colour c, float a) {
    const int k = int(a * 256); p[0] = uint8_t(p[0] + ((c.r - p[0]) * k >> 8)); p[1] = uint8_t(p[1] + ((c.g - p[1]) * k >> 8)); p[2] = uint8_t(p[2] + ((c.b - p[2]) * k >> 8));
  }
  void shape(Rect r, float rad, Colour c, float width) { // a rounded box, filled (width 0) or as an outline
    if (r.w <= 0 || r.h <= 0) return;
    rad = std::min({rad, r.w / 2.f, r.h / 2.f}); const float mx = r.x + r.w / 2.f, my = r.y + r.h / 2.f, hx = r.w / 2.f - rad, hy = r.h / 2.f - rad;
    for (int j = std::max(r.y, cy0_); j < std::min(r.y + r.h, cy1_); j++) for (int i = std::max(r.x, cx0_); i < std::min(r.x + r.w, cx1_); i++) {
      const float qx = std::fabs(i + 0.5f - mx) - hx, qy = std::fabs(j + 0.5f - my) - hy;
      const float d = std::hypot(std::max(qx, 0.f), std::max(qy, 0.f)) + std::min(std::max(qx, qy), 0.f) - rad;
      float k = 0.5f - d; if (width > 0) k = std::min(k, d + width + 0.5f);
      if (k > 0) dot(i, j, c, std::min(1.f, k));
    }
  }
};

}  // namespace aow
