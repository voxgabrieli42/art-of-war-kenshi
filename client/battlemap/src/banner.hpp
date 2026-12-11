// Banners of the nations players found: a hanging cloth with a field, a stripe and an emblem. The same parts and the same ready-made ones
// as strategic-server/src/banners.js, which checks them.
#pragma once
#include <cmath>
#include <string>
#include <vector>
#include "canvas.hpp"
#include <nlohmann/json.hpp>

namespace aow {

struct Banner { bool known = false; std::string id, emblem = "sun"; uint32_t field = 0x8E2B1F, color = 0xE9DCC0, stripe = 0; bool striped = false; };
inline const std::vector<std::string>& emblems() { static const std::vector<std::string> e{"sun", "skull", "fist", "tower", "swords", "moon", "eye", "hiver", "wheel", "horn", "crown", "spear"}; return e; }
inline const std::vector<Banner>& presets() {
  static const std::vector<Banner> p{
    {true, "dawn", "sun", 0xE8E2D0, 0xC9962B, 0x7A5A1E, true}, {true, "ashlands", "eye", 0x15110F, 0xC42A1E, 0, false}, {true, "horn", "horn", 0x8E2B1F, 0xE9DCC0, 0x3B1610, true}, {true, "dust", "skull", 0xB79D6B, 0x2A2118, 0, false},
    {true, "hive", "hiver", 0x4B2C5E, 0xE8C33A, 0x2A1835, true}, {true, "chains", "fist", 0x5D6268, 0x141414, 0xA22A22, true}, {true, "cities", "wheel", 0x24466E, 0xEDE6D2, 0xC9A23A, true}, {true, "spears", "spear", 0x3E0E0E, 0xD8B24A, 0, false}};
  return p;
}
// The colours a banner of one's own is made from: earth, blood, ash, cloth.
inline const std::vector<uint32_t>& banner_colours() { static const std::vector<uint32_t> c{0x8E2B1F, 0x3E0E0E, 0xC42A1E, 0x15110F, 0x5D6268, 0xE8E2D0, 0xB79D6B, 0x6B4E2E, 0x24466E, 0x2F5A3A, 0x4B2C5E, 0xC9962B, 0xE8C33A, 0xEDE6D2}; return c; }

inline uint32_t hexColour(const std::string& s, uint32_t d) { if (s.size() != 7 || s[0] != '#') return d; uint32_t v = 0; for (size_t i = 1; i < 7; i++) { const char c = s[i]; v = v * 16 + uint32_t(c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : 0); } return v; }
inline std::string hexOf(uint32_t v) { char b[8]; std::snprintf(b, sizeof b, "#%06X", v & 0xFFFFFF); return b; }
inline Banner bannerOf(const nlohmann::json& j) {
  Banner b; if (!j.is_object()) return b;
  const auto s = [&](const char* k) { const auto i = j.find(k); return i != j.end() && i->is_string() ? i->get<std::string>() : std::string(); };
  b.id = s("id"); b.emblem = s("emblem"); bool ok = false; for (const std::string& e : emblems()) ok |= e == b.emblem; if (!ok) return {};
  b.field = hexColour(s("field"), b.field); b.color = hexColour(s("color"), b.color); b.striped = !s("stripe").empty(); b.stripe = hexColour(s("stripe"), 0); b.known = true; return b;
}
inline nlohmann::json bannerJson(const Banner& b) { if (b.id != "own" && !b.id.empty()) return b.id; nlohmann::json j{{"field", hexOf(b.field)}, {"emblem", b.emblem}, {"color", hexOf(b.color)}}; if (b.striped) j["stripe"] = hexOf(b.stripe); return j; }

// The emblem alone, in a circle of radius r around x, y.
inline void emblem(Canvas& c, const std::string& e, float x, float y, float r, Colour k, Colour bg) {
  const float w = std::max(1.f, r * 0.14f);
  if (e == "sun") { for (int i = 0; i < 12; i++) { const float a = float(i) * 0.5236f, l = i % 2 ? 0.78f : 0.98f; c.line(x + std::cos(a) * r * 0.45f, y + std::sin(a) * r * 0.45f, x + std::cos(a) * r * l, y + std::sin(a) * r * l, w, k); } c.circle(x, y, r * 0.42f, k); }
  else if (e == "skull") { c.circle(x, y - r * 0.15f, r * 0.62f, k); c.round({int(x - r * 0.34f), int(y + r * 0.2f), int(r * 0.68f), int(r * 0.5f)}, r * 0.1f, k); for (int d : {-1, 1}) c.circle(x + float(d) * r * 0.25f, y - r * 0.12f, r * 0.17f, bg); c.triangle(x, y + r * 0.08f, x - r * 0.08f, y + r * 0.26f, x + r * 0.08f, y + r * 0.26f, bg); for (int i = -1; i <= 1; i++) c.line(x + float(i) * r * 0.14f, y + r * 0.42f, x + float(i) * r * 0.14f, y + r * 0.68f, std::max(1.f, r * 0.06f), bg); }
  else if (e == "fist") { c.round({int(x - r * 0.5f), int(y - r * 0.25f), int(r), int(r * 0.85f)}, r * 0.18f, k); for (int i = 0; i < 4; i++) c.circle(x - r * 0.38f + float(i) * r * 0.25f, y - r * 0.32f, r * 0.16f, k); c.round({int(x - r * 0.62f), int(y - r * 0.05f), int(r * 0.36f), int(r * 0.28f)}, r * 0.12f, k); for (int i = 1; i < 4; i++) c.line(x - r * 0.5f + float(i) * r * 0.25f, y - r * 0.35f, x - r * 0.5f + float(i) * r * 0.25f, y - r * 0.05f, std::max(1.f, r * 0.05f), bg); }
  else if (e == "tower") { c.fill({int(x - r * 0.38f), int(y - r * 0.5f), int(r * 0.76f), int(r * 1.3f)}, k); for (int i = 0; i < 3; i++) c.fill({int(x - r * 0.48f + float(i) * r * 0.36f), int(y - r * 0.8f), int(r * 0.24f), int(r * 0.34f)}, k); c.round({int(x - r * 0.13f), int(y + r * 0.35f), int(r * 0.26f), int(r * 0.45f)}, r * 0.12f, bg); c.fill({int(x - r * 0.06f), int(y - r * 0.25f), int(r * 0.12f), int(r * 0.25f)}, bg); }
  else if (e == "swords" || e == "spear") {
    for (int d : {-1, 1}) { const float f = float(d), ax = x - f * r * 0.7f, ay = y + r * 0.75f, bx = x + f * r * 0.62f, by = y - r * 0.68f; c.line(ax, ay, bx, by, e == "spear" ? w * 0.8f : w * 1.3f, k);
      if (e == "spear") c.triangle(bx + f * r * 0.04f, by - r * 0.04f, bx - f * r * 0.22f, by + r * 0.06f, bx + f * r * 0.14f, by + r * 0.26f, k), c.triangle(bx + f * r * 0.2f, by - r * 0.22f, bx - f * r * 0.12f, by + r * 0.04f, bx + f * r * 0.12f, by + r * 0.18f, k);
      else { const float dx = bx - ax, dy = by - ay, l = std::max(0.001f, std::hypot(dx, dy)), px = -dy / l, py = dx / l, gx = ax + dx * 0.27f, gy = ay + dy * 0.27f; c.line(gx - px * r * 0.22f, gy - py * r * 0.22f, gx + px * r * 0.22f, gy + py * r * 0.22f, w * 1.2f, k); } } }
  else if (e == "moon") { c.circle(x, y, r * 0.75f, k); c.circle(x + r * 0.32f, y - r * 0.18f, r * 0.62f, bg); }
  else if (e == "eye") { c.ellipse(x, y, r * 0.92f, r * 0.5f, k); c.ellipse(x, y, r * 0.75f, r * 0.36f, bg); c.circle(x, y, r * 0.3f, k); c.circle(x, y, r * 0.12f, bg); for (int i = -2; i <= 2; i++) c.line(x + float(i) * r * 0.22f, y - r * 0.5f, x + float(i) * r * 0.32f, y - r * 0.8f, std::max(1.f, r * 0.06f), k); }
  else if (e == "hiver") { for (int d : {-1, 1}) { c.line(x + float(d) * r * 0.15f, y - r * 0.35f, x + float(d) * r * 0.45f, y - r * 0.85f, w * 0.8f, k); c.circle(x + float(d) * r * 0.45f, y - r * 0.85f, r * 0.08f, k); } c.ellipse(x, y, r * 0.5f, r * 0.42f, k); c.triangle(x - r * 0.2f, y + r * 0.25f, x + r * 0.2f, y + r * 0.25f, x, y + r * 0.85f, k); for (int d : {-1, 1}) c.circle(x + float(d) * r * 0.2f, y - r * 0.05f, r * 0.1f, bg); }
  else if (e == "wheel") { c.ring(x, y, r * 0.62f, r * 0.16f, k); for (int i = 0; i < 4; i++) { const float a = float(i) * 0.7854f; c.line(x - std::cos(a) * r * 0.65f, y - std::sin(a) * r * 0.65f, x + std::cos(a) * r * 0.65f, y + std::sin(a) * r * 0.65f, w * 0.7f, k); } c.circle(x, y, r * 0.18f, k); }
  else if (e == "horn") { for (int i = 0; i < 14; i++) { const float t = float(i) / 13.f, a = 2.6f - t * 2.4f, rr = r * (0.7f - 0.25f * t); c.circle(x + std::cos(a) * rr - r * 0.05f, y + std::sin(a) * rr * 0.9f, r * (0.3f - 0.26f * t), k); } }
  else if (e == "crown") { const float b0 = y + r * 0.45f; c.fill({int(x - r * 0.7f), int(b0 - r * 0.28f), int(r * 1.4f), int(r * 0.32f)}, k); for (int i = -1; i <= 1; i++) { const float px = x + float(i) * r * 0.55f; c.triangle(px - r * 0.28f, b0 - r * 0.26f, px + r * 0.28f, b0 - r * 0.26f, px, b0 - r * (i ? 0.9f : 1.15f), k); c.circle(px, b0 - r * (i ? 0.92f : 1.17f), r * 0.1f, k); } c.circle(x, b0 - r * 0.12f, r * 0.08f, bg); }
}

// The whole banner in r: a bar, the cloth with a swallowtail, the stripe and the emblem.
inline void drawBanner(Canvas& c, Rect r, const Banner& b, float s = 1) {
  if (r.w < 6 || r.h < 8) return;
  const float x0 = float(r.x), y0 = float(r.y), w = float(r.w), h = float(r.h), tail = h * 0.16f; const Colour f = rgb(b.field), k = rgb(b.color);
  c.line(x0 - w * 0.06f, y0 + h * 0.03f, x0 + w * 1.06f, y0 + h * 0.03f, std::max(1.5f, h * 0.035f), rgb(0x5A4128)); for (int d : {0, 1}) c.circle(d ? x0 + w * 1.06f : x0 - w * 0.06f, y0 + h * 0.03f, std::max(1.5f, h * 0.03f), rgb(0xC9A23A));
  const Rect cloth{r.x, int(y0 + h * 0.05f), r.w, int(h * 0.95f - tail)}; c.fill(cloth, f); c.triangle(x0, float(cloth.y + cloth.h) - 0.5f, x0 + w * 0.5f, float(cloth.y + cloth.h) - 0.5f, x0, y0 + h, f); c.triangle(x0 + w * 0.5f, float(cloth.y + cloth.h) - 0.5f, x0 + w, float(cloth.y + cloth.h) - 0.5f, x0 + w, y0 + h, f);
  if (b.striped) { const Colour st = rgb(b.stripe); c.fill({cloth.x, cloth.y, cloth.w, std::max(2, int(h * 0.07f))}, st); c.fill({cloth.x, cloth.y + cloth.h - std::max(2, int(h * 0.05f)), cloth.w, std::max(2, int(h * 0.05f))}, st); }
  c.line(x0 + w * 0.08f, float(cloth.y) + h * 0.1f, x0 + w * 0.08f, float(cloth.y + cloth.h) - h * 0.04f, std::max(1.f, s), rgb(0x000000, 0.12f)); // a fold
  emblem(c, b.emblem, x0 + w / 2, float(cloth.y) + float(cloth.h) * 0.52f, std::min(w, float(cloth.h)) * 0.36f, k, f);
}

}  // namespace aow
