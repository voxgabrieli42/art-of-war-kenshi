// Draw the Battle Map to PNG files without the game, and check that clicks, odd input and bad data are survived.
// Usage: preview map.json outdir [es|en] [player name] [width height]
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <random>
#define STB_TRUETYPE_IMPLEMENTATION
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "stb_image_write.h"
#include "fonts.hpp"
#include "ui.hpp"

using namespace aow;

int main(int argc, char** argv) {
  if (argc < 3) { std::fprintf(stderr, "usage: preview map.json outdir [es|en] [player] [w h]\n"); return 2; }
  std::ifstream in(argv[1], std::ios::binary); const std::string text((std::istreambuf_iterator<char>(in)), {}), out = argv[2];
  Font regular, bold; if (!regular.load(font_regular) || !bold.load(font_bold)) { std::fprintf(stderr, "bad font\n"); return 1; }
  const int W = argc > 6 ? std::atoi(argv[5]) : 1800, H = argc > 6 ? std::atoi(argv[6]) : 1000;
  Canvas c; c.regular = &regular; c.bold = &bold; Ui ui; ui.t.es = argc > 3 && std::string(argv[3]) == "es"; ui.player = argc > 4 ? argv[4] : ""; ui.resize(W, H);
  auto save = [&](const char* name) {
    const auto t0 = std::chrono::steady_clock::now(); ui.draw(c); const double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count();
    const std::string p = out + "/" + name + ".png"; if (!stbi_write_png(p.c_str(), W, H, 4, c.px.data(), W * 4)) std::exit(1);
    std::printf("%s  %.0f ms\n", p.c_str(), ms);
  };
  Net n; n.server = "100.64.0.1:4043"; n.error = "connection refused"; ui.setNet(n); save("0-waiting");
  World w = parseWorld(text); const World first = w; ui.setWorld(w); n = {true, 200, 23, text.size(), 1, n.server, ""}; ui.setNet(n);
  save("1-map"); ui.move(W / 3, H / 2); save("1b-hover"); ui.key(Key::Next); save("2-event"); ui.key(Key::Fit); ui.wheel(W / 3, H / 2, 5); save("3-zoom"); ui.press(W / 3, H / 2); ui.move(W / 3 + 60, H / 2 + 30); save("4-drag"); ui.release();
  ui.key(Key::Fit); ui.key(Key::Tab); save("5-factions"); if (first.factions.size() > 2) ui.pick(first.factions[2].id); save("6-faction"); ui.key(Key::Tab); save("7-selected");

  std::mt19937 r(7); int closed = 0; // a careless player
  for (int i = 0; i < 1500; i++) {
    const int x = int(r() % (W + 200)) - 100, y = int(r() % (H + 200)) - 100;
    switch (r() % 5) { case 0: closed += ui.press(x, y) == Action::Close; break; case 1: ui.release(); break; case 2: ui.move(x, y); break; case 3: ui.wheel(x, y, int(r() % 9) - 4); break; default: ui.key(Key(r() % 12)); }
    if (i % 12 == 0) ui.draw(c);
    if (i % 300 == 0) { World v = first; if (i % 600) { v.factions.clear(); v.index.clear(); v.events.clear(); } ui.setWorld(v); }
  }
  int refused = 0, taken = 0; // a broken or hostile server
  for (int i = 0; i < 300; i++) {
    std::string bad = text; if (i % 3 == 0) bad.resize(r() % bad.size()); for (int k = 0; k < 8 && i % 3 == 1; k++) bad[r() % bad.size()] = char(r());
    if (i % 3 == 2) { for (int k = 0; k < 40; k++) { size_t p = r() % bad.size(); while (p < bad.size() && !std::isdigit(static_cast<unsigned char>(bad[p]))) p++; if (p > 20 && p < bad.size()) bad[p] = char('1' + r() % 9); } if (i % 2) { size_t p = bad.find("\"tier\":"); if (p != std::string::npos) bad.insert(p + 7, "99999999"); } }
    try { World v = parseWorld(bad); ui.setWorld(std::move(v)); taken++; if (taken % 6 == 0) ui.draw(c); } catch (const std::exception&) { refused++; }
  }
  for (const char* t : {"", "[]", "{}", "null", "{\"v\":1,\"sites\":[]}", "{\"v\":1,\"sites\":[1,null,{}],\"factions\":[{\"id\":1}],\"events\":[{}],\"assets\":[{\"kind\":\"army\",\"faction\":1}]}"}) try { ui.setWorld(parseWorld(t)); for (int k = 0; k < 2; k++) { ui.draw(c); ui.key(Key::Tab); ui.key(Key::Next); } taken++; } catch (const std::exception&) { refused++; }
  ui.resize(400, 260); ui.draw(c); ui.resize(1, 1); ui.draw(c);
  std::printf("survived: 1500 random inputs (%d on the close button), %d damaged documents refused, %d drawn\n", closed, refused, taken);
}
