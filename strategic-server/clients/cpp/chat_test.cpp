// Unit tests for aow_chat.hpp. Build: g++ -std=c++17 -I<json include> -I. chat_test.cpp -o chat_test && ./chat_test
#include "aow_chat.hpp"
#include <iostream>
using namespace aow;
static int bad = 0;
#define CHECK(c) do { if (!(c)) { bad++; std::cout << "FAIL line " << __LINE__ << ": " #c "\n"; } } while (0)
int main() {
  auto p = [](const std::string& t) { return parseChat(t, "kmp:Ada", 1000.5, -2000); };
  CHECK(!p("hello there").isCommand); CHECK(!p("").isCommand); CHECK(!p("   ").isCommand); CHECK(!p("/aowx status").isCommand); CHECK(!p("say /aow status").isCommand);
  CHECK(p("/aow").isCommand && p("/aow").reply.find("Art Of War") != std::string::npos); CHECK(p("  /aow help ").reply.find("!aow law") != std::string::npos);
  CHECK(p("!aow status").request == p("/aow status").request && p(" !aow law theft jail").request["order"]["punishment"] == "jail"); CHECK(!p("!aowx status").isCommand); CHECK(!p("aow status").isCommand);
  CHECK(p("!aow found").reply == "Usage: !aow found <faction name>"); CHECK(p("!aow help").reply.find("/aow") == std::string::npos); // never advertise the form the client swallows
  auto f = p("/aow found The  Wren   Concord"); CHECK(f.request["t"] == "found_faction" && f.request["name"] == "The Wren Concord" && f.request["x"] == 1000.5 && f.request["z"] == -2000 && f.request["uid"] == "kmp:Ada");
  CHECK(p("/aow found").reply.rfind("Usage:", 0) == 0 && p("/aow found").request.is_null());
  CHECK(p("/aow status").request["t"] == "player_state"); CHECK(p("/aow leave").request["t"] == "leave_faction");
  auto j = p("/aow join 7"); CHECK(j.request["t"] == "join_faction" && j.request["faction"] == 7); CHECK(p("/aow join x").reply.rfind("Usage:", 0) == 0); CHECK(p("/aow join 7 8").reply.rfind("Usage:", 0) == 0); CHECK(p("/aow join 99999999999").reply.rfind("Usage:", 0) == 0);
  auto l = p("/aow law theft banish"); CHECK(l.request["t"] == "command" && l.request["order"]["type"] == "set_law" && l.request["order"]["offence"] == "theft" && l.request["order"]["punishment"] == "banish");
  CHECK(p("/aow law theft").reply.rfind("Usage:", 0) == 0);
  CHECK(p("/aow job 5 builder").request["order"]["job"] == "builder" && p("/aow job 5 builder").request["order"]["member"] == 5);
  CHECK(p("/aow fire 3").request["order"]["type"] == "fire" && p("/aow expel 3").request["order"]["type"] == "expel");
  CHECK(p("/aow jail 4").request["order"]["days"].is_null() && p("/aow jail 4 30").request["order"]["days"] == 30 && p("/aow jail 4 x").reply.rfind("Usage:", 0) == 0);
  CHECK(p("/aow promote 2 governor 11").request["order"]["site"] == 11 && p("/aow promote 2 marshal").request["order"]["rank"] == "marshal" && p("/aow demote 2 officer").request["order"]["type"] == "demote");
  CHECK(p("/aow build 9 fort").request["order"]["building"] == "fort" && p("/aow raise 9 40").request["order"]["amount"] == 40 && p("/aow raise 9").request["order"]["from"] == 9);
  CHECK(p("/aow march 1 14").request["order"]["to"] == 14 && p("/aow retreat 1").request["order"]["type"] == "retreat_army" && p("/aow disband 1").request["order"]["type"] == "disband_army");
  CHECK(p("/aow dance").reply.find("Unknown command") != std::string::npos);
  CHECK(p("/aow " + std::string(500, 'x')).reply.size() < 120); // an absurd command word is not echoed back whole
  CHECK(describeReply({{"t", "error"}, {"message", "bad thing"}}) == "Error: bad thing");
  CHECK(describeReply({{"t", "result"}, {"order", {{"ok", true}}}}) == "Done."); CHECK(describeReply({{"t", "result"}, {"order", {{"ok", false}, {"reason", "only the ruler writes law"}}}}) == "Refused: only the ruler writes law");
  CHECK(describeReply({{"t", "result"}, {"player", {{"faction", nullptr}}}}).find("found <name>") != std::string::npos);
  CHECK(describeReply({{"t", "result"}, {"player", {{"faction", {{"id", 3}, {"name", "Crown"}, {"justice", 61}}}, {"member", {{"rank", "ruler"}, {"jailed", nullptr}}}}}}) == "You are ruler of Crown (id 3, justice 61).");
  CHECK(describeReply({{"t", "result"}, {"player", {{"faction", {{"id", 3}, {"name", "Crown"}, {"justice", 61}, {"protectedDays", 360}}}, {"member", {{"rank", "ruler"}, {"jailed", nullptr}}}}}}).find("for 360 more days") != std::string::npos);
  CHECK(describeTerritory({{"site", {{"name", "Bogsink"}}}, {"owner", nullptr}, {"relation", "unclaimed"}}) == "You enter Bogsink: unclaimed land.");
  CHECK(describeTerritory({{"site", {{"name", "Draul"}}}, {"owner", {{"name", "Redhand's Crew"}}}, {"relation", "enemy"}}).find("enemy territory") != std::string::npos);
  std::cout << (bad ? "CHAT TESTS FAILED\n" : "all chat tests passed\n"); return bad ? 1 : 0;
}
