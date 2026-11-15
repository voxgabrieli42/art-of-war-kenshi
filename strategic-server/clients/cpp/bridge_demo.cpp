// bridge_demo: connects to the bridge as a game server, joins one player, walks them, and prints what comes back.
//   bridge_demo --selftest
//   bridge_demo <host> <port> <keyfile> [seconds]
#include "aow_bridge.hpp"
#include <fstream>
#include <iostream>
using namespace aow;

static int selftest() {
  int bad = 0;
  auto check = [&](const char* what, const std::string& got, const std::string& want) { bool ok = got == want; if (!ok) bad++; std::cout << (ok ? "ok   " : "FAIL ") << what << (ok ? "" : "\n   got  " + got + "\n   want " + want) << "\n"; };
  check("SHA-256(\"\")", sha256_hex(""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  check("SHA-256(\"abc\")", sha256_hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  check("SHA-256(448-bit message, two blocks)", sha256_hex("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"), "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  check("SHA-256(1,000,000 x 'a')", sha256_hex(std::string(1000000, 'a')), "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0");
  // RFC 4231 test cases 1 and 2 (HMAC-SHA-256)
  check("HMAC RFC4231 #1", hmac_sha256_hex(std::vector<uint8_t>(20, 0x0b), "Hi There"), "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7");
  check("HMAC RFC4231 #2", hmac_sha256_hex(std::vector<uint8_t>{'J','e','f','e'}, "what do ya want for nothing?"), "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843");
  check("HMAC RFC4231 #6 (key longer than a block)", hmac_sha256_hex(std::vector<uint8_t>(131, 0xaa), "Test Using Larger Than Block-Size Key - Hash Key First"), "60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54");
  std::cout << (bad ? "SELF-TEST FAILED\n" : "all self-tests passed\n"); return bad ? 1 : 0;
}

int main(int argc, char** argv) {
  if (argc >= 2 && std::string(argv[1]) == "--selftest") return selftest();
  if (argc < 4) { std::cerr << "usage: bridge_demo --selftest | <host> <port> <keyfile> [seconds]\n"; return 2; }
  std::ifstream kf(argv[3]); std::string key; if (!(kf >> key) || key.size() != 64) { std::cerr << "key file must hold the 64-character hex key\n"; return 2; }
  int seconds = argc > 4 ? std::atoi(argv[4]) : 8;
  BridgeClient c; std::string err; json ready;
  if (!c.connect(argv[1], std::atoi(argv[2]), &err)) { std::cerr << err << "\n"; return 1; }
  if (!c.authenticate("cpp-demo", key, 0, &ready, &err)) { std::cerr << "authentication failed: " << err << "\n"; return 1; }
  std::cout << "authenticated: day " << ready["day"] << ", " << ready["season"].get<std::string>() << ", map calibrated=" << ready["map"]["calibrated"] << "\n";
  json snap; double x = 0, z = 0; bool have = false;
  for (int i = 0; i < 5 && !have; i++) if (c.poll(snap, 2000) && snap.value("t", "") == "snapshot") { x = snap["sites"][0]["x"]; z = snap["sites"][0]["z"]; have = true; std::cout << "snapshot: " << snap["sites"].size() << " places, " << snap["factions"].size() << " nations\n"; }
  c.send({{"t", "player_join"}, {"id", 1}, {"uid", "cpp:player1"}, {"name", "Cpp Visitor"}, {"x", x}, {"z", z}});
  auto end = std::chrono::steady_clock::now() + std::chrono::seconds(seconds); int events = 0, step = 0; json m;
  while (std::chrono::steady_clock::now() < end && c.connected()) {
    if (c.poll(m, 400)) {
      std::string t = m.value("t", "");
      if (t == "result" && m.value("id", 0) == 1) std::cout << "joined as " << m["player"]["name"].get<std::string>() << ", faction: " << (m["player"]["faction"].is_null() ? "none" : m["player"]["faction"]["name"].get<std::string>()) << "\n";
      else if (t == "territory_enter") std::cout << "entered " << m["site"]["name"].get<std::string>() << " (" << m["relation"].get<std::string>() << ")\n";
      else if (t == "world_event" && events++ < 5) std::cout << "event: " << m["text"].get<std::string>() << "\n";
      else if (t == "error") std::cout << "server error: " << m.value("code", "") << "\n";
    } else if (have) { auto& s = snap["sites"][(step++ * 7) % snap["sites"].size()]; c.send({{"t", "positions"}, {"list", json::array({{{"uid", "cpp:player1"}, {"x", s["x"]}, {"z", s["z"]}}})}}); }
  }
  c.send({{"t", "player_leave"}, {"uid", "cpp:player1"}}); std::cout << "done (" << events << " world events seen)\n"; return 0;
}
