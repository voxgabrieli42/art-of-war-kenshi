// The pictures Kenshi shows for its items (the "icon" file of each record, as .\data\items\icons\Letter.png), read once each from the game's folder.
// Drawn by the Trade tab next to the goods. A picture that is missing or cannot be read stays missing: the tab draws a crate instead.
#pragma once
#include <map>
#include <memory>
#include <string>
#include "canvas.hpp"
#include "stb_image.h"

namespace aow {

inline const Picture* iconAt(const std::string& path) { // only on the drawing thread
  static std::map<std::string, std::unique_ptr<Picture>> seen; if (path.empty() || path.size() > 260 || path.find("..") != std::string::npos) return nullptr;
  if (const auto i = seen.find(path); i != seen.end()) return i->second.get();
  if (seen.size() > 600) seen.clear();
  std::string p = path; for (char& c : p) if (c == '\\') c = '/'; while (p.rfind("./", 0) == 0) p.erase(0, 2); std::unique_ptr<Picture> pic; int w = 0, h = 0, n = 0;
  if (unsigned char* d = stbi_load(p.c_str(), &w, &h, &n, 4)) { if (w > 0 && h > 0 && w <= 1024 && h <= 1024) { pic = std::make_unique<Picture>(); pic->w = w; pic->h = h; pic->px.assign(d, d + size_t(w) * h * 4); } stbi_image_free(d); }
  return (seen[path] = std::move(pic)).get();
}

}  // namespace aow
