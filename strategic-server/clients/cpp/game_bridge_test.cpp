// Behavioural tests for aow_game_bridge.hpp.
//   game_bridge_test unreachable <port>          no server is listening: the caller must never be slowed or blocked
//   game_bridge_test live <host> <port> <keyfile> talk to a real bridge: join, request/reply, positions, leave
#include "aow_game_bridge.hpp"
#include <iostream>
#include <fstream>
using namespace aow;
using Clock = std::chrono::steady_clock;
static double ms(Clock::time_point a) { return std::chrono::duration<double, std::milli>(Clock::now() - a).count(); }
static int bad = 0;
#define CHECK(c, what) do { if (!(c)) { bad++; std::cout << "FAIL: " what "\n"; } else std::cout << "ok:   " what "\n"; } while (0)

int main(int argc, char** argv) {
  if (argc >= 3 && std::string(argv[1]) == "unreachable") {
    GameBridgeConfig cfg; cfg.port = std::atoi(argv[2]); cfg.keyHex = std::string(64, 'a'); cfg.gameId = "t";
    GameBridge b(cfg); auto t0 = Clock::now(); b.start();
    CHECK(ms(t0) < 100, "start() returns immediately even though nothing is listening");
    t0 = Clock::now();
    for (int i = 0; i < 20000; i++) { b.playerJoin("u" + std::to_string(i % 50), "Name", i, i); b.position("u" + std::to_string(i % 50), i, -i); b.kill("a", "b"); }
    CHECK(ms(t0) < 500, "60,000 uplink calls cost the game loop under half a second while disconnected");
    CHECK(!b.connected(), "it is not connected");
    CHECK(b.dropped() > 0, "the outgoing queue is bounded: the oldest messages were dropped, not hoarded forever");
    bool sawError = false; for (int i = 0; i < 40 && !sawError; i++) { b.drain([&](const json& m) { if (m.value("t", "") == "_error") sawError = true; }); std::this_thread::sleep_for(std::chrono::milliseconds(50)); }
    CHECK(sawError, "drain() reports the connection error instead of silently failing");
    t0 = Clock::now(); b.stop(); CHECK(ms(t0) < 600, "stop() joins the worker promptly even while it is backing off");
    std::cout << (bad ? "FAILED\n" : "all unreachable-server tests passed\n"); return bad ? 1 : 0;
  }
  if (argc >= 5 && std::string(argv[1]) == "live") {
    std::ifstream kf(argv[4]); std::string key; kf >> key;
    GameBridgeConfig cfg; cfg.host = argv[2]; cfg.port = std::atoi(argv[3]); cfg.keyHex = key; cfg.gameId = "gb-test"; cfg.positionFlushMs = 200;
    GameBridge b(cfg); b.start();
    bool connected = false, territory = false, gotReply = false, replyOk = false; std::string replyName;
    auto pump = [&](int ms_) { auto end = Clock::now() + std::chrono::milliseconds(ms_); while (Clock::now() < end) { b.drain([&](const json& m) { const std::string t = m.value("t", ""); if (t == "_connected") connected = true; if (t == "territory_enter") territory = true; }); std::this_thread::sleep_for(std::chrono::milliseconds(20)); } };
    pump(1500); CHECK(connected, "connects and authenticates on its own thread");
    b.playerJoin("cpp:gb1", "Gamma", 100, 200);
    b.request({{"t", "player_state"}, {"uid", "cpp:gb1"}}, [&](const json& m) { gotReply = true; replyOk = m.value("ok", false); replyName = m["player"].value("name", ""); });
    pump(800); CHECK(gotReply && replyOk && replyName == "Gamma", "a request's answer is handed to its callback from drain()");
    for (int i = 0; i < 50; i++) b.position("cpp:gb1", 100 + i * 1000, 200 - i * 500);   // 50 updates in a burst: only the latest should matter
    pump(900); CHECK(territory, "positions are batched and flushed, and territory notices come back");
    json state; bool gotState = false; b.request({{"t", "player_state"}, {"uid", "cpp:gb1"}}, [&](const json& m) { gotState = m.value("ok", false); }); pump(500); CHECK(gotState, "still answering after the burst");
    b.playerLeave("cpp:gb1");
    bool unknown = false; b.request({{"t", "player_state"}, {"uid", "cpp:gb1"}}, [&](const json& m) { unknown = m.value("t", "") == "error" && m.value("code", "") == "unknown_player"; }); pump(600);
    CHECK(unknown, "after leaving, the player is unknown to the bridge");
    b.stop(); std::cout << (bad ? "FAILED\n" : "all live-bridge tests passed\n"); return bad ? 1 : 0;
  }
  std::cerr << "usage: game_bridge_test unreachable <port> | live <host> <port> <keyfile>\n"; return 2;
}
