// What Discord shows about the player (Rich Presence), and the messages that tell it. No Windows code: plugin.cpp opens the pipe.
#pragma once
#include <cstring>
#include "words.hpp"

namespace aow {

enum class Share : int { Off, NoPlace, All }; // how much the player lets Discord say

// "Escuadra 3", "Black Tigers": units without a name of their own go by number.
inline std::string unitName(const RealmWords& w, const You& y) {
  if (y.post.empty()) return {};
  const std::string type = w.of(UNIT, y.unitType); if (y.unit.empty()) return y.post == "general" ? type : "";
  return y.unit.find_first_not_of("0123456789") == std::string::npos ? type + " " + y.unit : y.unit;
}
inline std::string first(std::string s) { if (!s.empty() && s[0] >= 'a' && s[0] <= 'z') s[0] = char(s[0] - 32); return s; }
inline std::string roleOf(const RealmWords& w, const You& y) { return y.role.empty() ? "" : first(w.style(y.role)); }
inline std::string nobility(const RealmWords& w, const You& y) { // an emperor's title is already the role: there the house says more
  std::string s = !y.noble.empty() && y.noble != y.role ? first(w.style(y.noble)) : ""; if (!y.house.empty()) s += (s.empty() ? "" : " · ") + std::string(w.t("House of ", "Casa de ")) + y.house; return s;
}
inline std::string serving(const RealmWords& w, const You& y) { const std::string u = unitName(w, y); return u.empty() ? "" : y.post == "soldier" ? u : w.t("Leads ", "Al mando de ") + u; }

// Discord wants 2 to 128 characters; cut between letters, never inside one.
inline std::string fitLine(std::string s) {
  size_t n = 0, i = 0; for (; i < s.size(); i++) if ((s[i] & 0xC0) != 0x80 && n++ == 127) break;
  if (i < s.size()) s = s.substr(0, i) + "…";
  return n < 2 ? "" : s;
}

struct Courier { std::string hiver, to; bool back = false; int64_t due = 0; }; // the player's goods on the road; due: when they arrive, in seconds since 1970

// The activity, or null when there is nothing to show. since: when the player entered the world, in seconds since 1970.
inline nlohmann::json activity(const Words& t, const Lobby& l, bool playing, Share share, int64_t since, const Courier& goods = {}) {
  if (share == Share::Off || l.app.empty() || !l.online) return nullptr;
  const RealmWords w(t); const You& y = l.you; nlohmann::json a = nlohmann::json::object(); auto join = [](std::initializer_list<std::string> p) { std::string o; for (const std::string& s : p) if (!s.empty()) o += (o.empty() ? "" : " · ") + s; return o; };
  std::string top, low;
  if (!playing || !y.known) top = t("Choosing a character", "Eligiendo personaje");
  else {
    top = join({y.nation.empty() ? y.name : roleOf(w, y), nobility(w, y), y.nation.empty() ? t("No nation", "Sin nación") : y.nation});
    low = join({share == Share::All && y.placed ? t("Near ", "Cerca de ") + y.site : "", serving(w, y)});
    if (since > 0) a["timestamps"] = {{"start", since}};
    if (!goods.hiver.empty()) { low = "Crimson Caravan · " + goods.hiver + (share != Share::All ? std::string(t(" on the road", " en camino")) : goods.back ? t(" on the way back from ", " vuelve de ") + goods.to : t(" on the way to ", " va a ") + goods.to); if (goods.due > 0) a["timestamps"] = {{"end", goods.due}}; } // Discord counts down by itself
  }
  if (top = fitLine(top); !top.empty()) a["details"] = top;
  if (low = fitLine(low); !low.empty()) a["state"] = low;
  if (!l.image.empty()) { a["assets"] = {{"large_image", l.image}}; const std::string x = fitLine(playing && y.known && share == Share::All && y.placed ? y.name + " · " + t.region(y.region) : playing ? y.name : ""); if (!x.empty()) a["assets"]["large_text"] = x; }
  nlohmann::json b = nlohmann::json::array(); if (!l.map.empty()) b.push_back({{"label", t("Live map", "Mapa en vivo")}, {"url", l.map}}); if (!l.market.empty()) b.push_back({{"label", t("Trade with me", "Comerciar conmigo")}, {"url", l.market}}); if (!b.empty()) a["buttons"] = b;
  return a;
}

// Discord's local protocol: a 32-bit kind, a 32-bit length, and JSON.
enum Op : uint32_t { HELLO = 0, FRAME = 1, BYE = 2, PING = 3, PONG = 4 };
inline std::string frame(uint32_t op, const std::string& body) { std::string o(8, 0); const uint32_t n = uint32_t(body.size()); std::memcpy(&o[0], &op, 4); std::memcpy(&o[4], &n, 4); return o + body; }
inline std::string dump(const nlohmann::json& j) { return j.dump(-1, ' ', false, nlohmann::json::error_handler_t::replace); }
inline std::string hello(const std::string& app) { return frame(HELLO, dump({{"v", 1}, {"client_id", app}})); }
inline std::string setActivity(const nlohmann::json& a, uint32_t pid, int n) { return frame(FRAME, dump({{"cmd", "SET_ACTIVITY"}, {"nonce", std::to_string(n)}, {"args", {{"pid", pid}, {"activity", a}}}})); }
// Takes one whole message off the front of what has arrived. false: not there yet. Throws when it cannot be Discord.
inline bool takeFrame(std::string& in, uint32_t& op, std::string& body) {
  if (in.size() < 8) return false;
  uint32_t n; std::memcpy(&op, &in[0], 4); std::memcpy(&n, &in[4], 4); if (op > PONG || n > (1u << 20)) throw std::runtime_error("that is not Discord");
  if (in.size() < 8 + size_t(n)) return false;
  body = in.substr(8, n); in.erase(0, 8 + size_t(n)); return true;
}

}  // namespace aow
