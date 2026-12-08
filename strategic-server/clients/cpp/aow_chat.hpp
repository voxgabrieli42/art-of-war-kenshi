// aow_chat.hpp: turns in-game chat such as "!aow law theft jail" into bridge requests, and bridge answers into
// short text a player can read in the chat window. Pure functions, no I/O, so they are easy to test.
#pragma once
#include "aow_bridge.hpp"
#include <sstream>

namespace aow {

struct ChatCommand {
  bool isCommand = false;   // the text started with !aow or /aow
  json request;             // a bridge request to send (null if the answer is immediate)
  std::string reply;        // text to show the player right away (help, usage errors); lines separated by '\n'
};

inline const char* helpText() {
  return "Art Of War commands:\n"
         "!aow status | found <name> | join <factionId> | leave\n"
         "!aow law <offence> <none|fine|jail|banish>\n"
         "!aow job <memberId> <job> | fire <id> | jail <id> [days] | expel <id>\n"
         "!aow promote <id> <rank> [siteId] | demote <id> <rank>\n"
         "!aow build <siteId> <building> | raise <siteId> [troops] | march <armyId> <siteId> | retreat <armyId> | disband <armyId>";
}

namespace detail {
inline std::vector<std::string> words(const std::string& s) { std::istringstream is(s); std::vector<std::string> v; std::string w; while (is >> w) v.push_back(w); return v; }
inline bool toNum(const std::string& s, int& out) { if (s.empty() || s.size() > 9) return false; size_t i = s[0] == '-' ? 1 : 0; if (i == s.size()) return false; for (; i < s.size(); i++) if (s[i] < '0' || s[i] > '9') return false; out = std::stoi(s); return true; }
}  // namespace detail

inline ChatCommand parseChat(const std::string& text, const std::string& uid, double x, double z) {
  ChatCommand r;
  size_t b = text.find_first_not_of(" \t"); if (b == std::string::npos) return r;
  // The stock KenshiMP client runs every '/' line locally and never sends it, so real players must type "!aow".
  if ((text.compare(b, 4, "!aow") != 0 && text.compare(b, 4, "/aow") != 0) || (text.size() > b + 4 && text[b + 4] != ' ' && text[b + 4] != '\t')) return r;
  r.isCommand = true;
  auto w = detail::words(text.substr(b + 4));
  if (w.empty() || w[0] == "help") { r.reply = helpText(); return r; }
  const std::string& cmd = w[0];
  auto usage = [&](const char* u) { r.reply = std::string("Usage: !aow ") + u; r.request = nullptr; return r; };
  auto order = [&](json o) { r.request = {{"t", "command"}, {"uid", uid}, {"order", std::move(o)}}; return r; };
  int a = 0, c = 0, d = 0;
  if (cmd == "status") { r.request = {{"t", "player_state"}, {"uid", uid}}; return r; }
  if (cmd == "leave") { r.request = {{"t", "leave_faction"}, {"uid", uid}}; return r; }
  if (cmd == "found") {
    std::string name; for (size_t i = 1; i < w.size(); i++) name += (i > 1 ? " " : "") + w[i];
    if (name.empty()) return usage("found <faction name>");
    r.request = {{"t", "found_faction"}, {"uid", uid}, {"name", name}, {"x", x}, {"z", z}}; return r;
  }
  if (cmd == "join") { if (w.size() != 2 || !detail::toNum(w[1], a)) return usage("join <factionId>"); r.request = {{"t", "join_faction"}, {"uid", uid}, {"faction", a}}; return r; }
  if (cmd == "law") { if (w.size() != 3) return usage("law <offence> <none|fine|jail|banish>"); return order({{"type", "set_law"}, {"offence", w[1]}, {"punishment", w[2]}}); }
  if (cmd == "job") { if (w.size() != 3 || !detail::toNum(w[1], a)) return usage("job <memberId> <job>"); return order({{"type", "assign_job"}, {"member", a}, {"job", w[2]}}); }
  if (cmd == "fire" || cmd == "expel") { if (w.size() != 2 || !detail::toNum(w[1], a)) return usage((cmd + " <memberId>").c_str()); return order({{"type", cmd}, {"member", a}}); }
  if (cmd == "jail") { if (w.size() < 2 || w.size() > 3 || !detail::toNum(w[1], a)) return usage("jail <memberId> [days]"); json o = {{"type", "jail"}, {"member", a}}; if (w.size() == 3) { if (!detail::toNum(w[2], c)) return usage("jail <memberId> [days]"); o["days"] = c; } return order(o); }
  if (cmd == "promote") { if (w.size() < 3 || w.size() > 4 || !detail::toNum(w[1], a)) return usage("promote <memberId> <rank> [siteId]"); json o = {{"type", "promote"}, {"member", a}, {"rank", w[2]}}; if (w.size() == 4) { if (!detail::toNum(w[3], c)) return usage("promote <memberId> <rank> [siteId]"); o["site"] = c; } return order(o); }
  if (cmd == "demote") { if (w.size() != 3 || !detail::toNum(w[1], a)) return usage("demote <memberId> <rank>"); return order({{"type", "demote"}, {"member", a}, {"rank", w[2]}}); }
  if (cmd == "build") { if (w.size() != 3 || !detail::toNum(w[1], a)) return usage("build <siteId> <building>"); return order({{"type", "build"}, {"site", a}, {"building", w[2]}}); }
  if (cmd == "raise") { if (w.size() < 2 || w.size() > 3 || !detail::toNum(w[1], a)) return usage("raise <siteId> [troops]"); json o = {{"type", "raise_army"}, {"from", a}}; if (w.size() == 3) { if (!detail::toNum(w[2], c)) return usage("raise <siteId> [troops]"); o["amount"] = c; } return order(o); }
  if (cmd == "march") { if (w.size() != 3 || !detail::toNum(w[1], a) || !detail::toNum(w[2], d)) return usage("march <armyId> <siteId>"); return order({{"type", "march_army"}, {"army", a}, {"to", d}}); }
  if (cmd == "retreat" || cmd == "disband") { if (w.size() != 2 || !detail::toNum(w[1], a)) return usage((cmd + " <armyId>").c_str()); return order({{"type", cmd + "_army"}, {"army", a}}); }
  r.reply = "Unknown command '" + cmd.substr(0, 20) + "'. Try !aow help"; return r;
}

// A short, player-readable line for a bridge answer to one of the requests above.
inline std::string describeReply(const json& m) {
  const std::string t = m.value("t", "");
  if (t == "error") return "Error: " + m.value("message", m.value("code", "unknown"));
  if (m.contains("order")) { const json& o = m["order"]; if (o.value("ok", false)) return o.value("refused", false) ? "The order was ignored by the one you gave it to." : "Done."; return "Refused: " + o.value("reason", "no reason given"); }
  if (m.contains("player")) {
    const json& p = m["player"];
    if (p["faction"].is_null()) return "You belong to no faction. Try !aow found <name> or !aow join <factionId>.";
    std::string s = "You are " + p["member"].value("rank", "a member") + " of " + p["faction"].value("name", "?") + " (id " + std::to_string(p["faction"].value("id", 0)) + ", justice " + std::to_string(p["faction"].value("justice", 0)) + ")";
    if (p["member"].contains("jailed") && !p["member"]["jailed"].is_null()) s += ", JAILED for " + p["member"]["jailed"].value("offence", "an offence");
    if (int d = p["faction"].value("protectedDays", 0); d > 0) s += ". Nobody can declare war on you for " + std::to_string(d) + " more days unless you attack first";
    return s + ".";
  }
  return "OK.";
}
inline std::string describeTerritory(const json& m) {
  std::string rel = m.value("relation", "neutral"), site = m["site"].value("name", "?");
  if (m["owner"].is_null()) return "You enter " + site + ": unclaimed land.";
  return "You enter " + site + " (" + rel + " territory), ruled by " + m["owner"].value("name", "?") + ".";
}
}  // namespace aow
