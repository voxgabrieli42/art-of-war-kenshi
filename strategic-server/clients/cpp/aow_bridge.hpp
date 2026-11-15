// aow_bridge.hpp: a small, dependency-light client for the Art Of War Kenshi bridge (docs/BRIDGE.md).
// Header-only, C++17. Needs nlohmann/json. Includes its own SHA-256/HMAC so a game plugin need not link OpenSSL.
// POSIX sockets are tested on Linux; the Windows (Winsock) branch is written but has NOT been compiled or run.
#pragma once
#include <nlohmann/json.hpp>
#include <chrono>
#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#ifdef _WIN32
  #include <winsock2.h>
  #include <ws2tcpip.h>
  #pragma comment(lib, "ws2_32.lib")
  using sock_t = SOCKET; static const sock_t BAD_SOCK = INVALID_SOCKET;
  static inline void close_sock(sock_t s) { closesocket(s); }
#else
  #include <arpa/inet.h>
  #include <netdb.h>
  #include <poll.h>
  #include <sys/socket.h>
  #include <unistd.h>
  using sock_t = int; static const sock_t BAD_SOCK = -1;
  static inline void close_sock(sock_t s) { ::close(s); }
#endif

namespace aow {
using json = nlohmann::json;

// ───────────── SHA-256 and HMAC-SHA-256 ─────────────
namespace detail {
inline uint32_t rotr(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }
inline std::vector<uint8_t> sha256(const uint8_t* data, size_t len) {
  static const uint32_t K[64] = {0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
  uint32_t h[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
  std::vector<uint8_t> msg(data, data + len); msg.push_back(0x80);
  while (msg.size() % 64 != 56) msg.push_back(0);
  uint64_t bits = uint64_t(len) * 8; for (int i = 7; i >= 0; i--) msg.push_back(uint8_t(bits >> (i * 8)));
  for (size_t off = 0; off < msg.size(); off += 64) {
    uint32_t w[64];
    for (int i = 0; i < 16; i++) w[i] = (uint32_t(msg[off + i*4]) << 24) | (uint32_t(msg[off + i*4 + 1]) << 16) | (uint32_t(msg[off + i*4 + 2]) << 8) | msg[off + i*4 + 3];
    for (int i = 16; i < 64; i++) { uint32_t s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >> 3), s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >> 10); w[i] = w[i-16] + s0 + w[i-7] + s1; }
    uint32_t a=h[0],b=h[1],c=h[2],d=h[3],e=h[4],f=h[5],g=h[6],hh=h[7];
    for (int i = 0; i < 64; i++) { uint32_t S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25), ch = (e & f) ^ (~e & g), t1 = hh + S1 + ch + K[i] + w[i], S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = S0 + mj; hh=g; g=f; f=e; e=d+t1; d=c; c=b; b=a; a=t1+t2; }
    h[0]+=a; h[1]+=b; h[2]+=c; h[3]+=d; h[4]+=e; h[5]+=f; h[6]+=g; h[7]+=hh;
  }
  std::vector<uint8_t> out(32); for (int i = 0; i < 8; i++) for (int j = 0; j < 4; j++) out[i*4 + j] = uint8_t(h[i] >> (24 - j*8));
  return out;
}
inline std::string hex(const std::vector<uint8_t>& v) { static const char* d = "0123456789abcdef"; std::string s; for (uint8_t b : v) { s += d[b >> 4]; s += d[b & 15]; } return s; }
inline std::vector<uint8_t> unhex(const std::string& s) { std::vector<uint8_t> v; for (size_t i = 0; i + 1 < s.size(); i += 2) v.push_back(uint8_t(std::stoi(s.substr(i, 2), nullptr, 16))); return v; }
}  // namespace detail

inline std::string sha256_hex(const std::string& s) { return detail::hex(detail::sha256(reinterpret_cast<const uint8_t*>(s.data()), s.size())); }
inline std::string hmac_sha256_hex(const std::vector<uint8_t>& key, const std::string& msg) {
  std::vector<uint8_t> k = key; if (k.size() > 64) k = detail::sha256(k.data(), k.size()); k.resize(64, 0);
  std::vector<uint8_t> in(64), out(64); for (int i = 0; i < 64; i++) { in[i] = k[i] ^ 0x36; out[i] = k[i] ^ 0x5c; }
  in.insert(in.end(), msg.begin(), msg.end());
  auto inner = detail::sha256(in.data(), in.size());
  out.insert(out.end(), inner.begin(), inner.end());
  return detail::hex(detail::sha256(out.data(), out.size()));
}
// The proof the server expects: HMAC-SHA-256(key, nonce + ":" + gameId), lowercase hex.
inline std::string bridge_proof(const std::string& keyHex, const std::string& nonce, const std::string& id) { return hmac_sha256_hex(detail::unhex(keyHex), nonce + ":" + id); }

// ───────────── The client ─────────────
class BridgeClient {
 public:
  ~BridgeClient() { close(); }
  bool connect(const std::string& host, int port, std::string* err = nullptr) {
#ifdef _WIN32
    WSADATA wsa; if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) { if (err) *err = "WSAStartup failed"; return false; }
#endif
    addrinfo hints{}, *res = nullptr; hints.ai_family = AF_UNSPEC; hints.ai_socktype = SOCK_STREAM;
    if (getaddrinfo(host.c_str(), std::to_string(port).c_str(), &hints, &res) != 0 || !res) { if (err) *err = "cannot resolve " + host; return false; }
    sock_ = ::socket(res->ai_family, res->ai_socktype, res->ai_protocol);
    if (sock_ == BAD_SOCK || ::connect(sock_, res->ai_addr, int(res->ai_addrlen)) != 0) { freeaddrinfo(res); if (err) *err = "cannot connect to " + host + ":" + std::to_string(port); close(); return false; }
    freeaddrinfo(res); return true;
  }
  void close() { if (sock_ != BAD_SOCK) { close_sock(sock_); sock_ = BAD_SOCK; } }
  bool send(const json& m) { std::string line = m.dump() + "\n"; size_t off = 0; while (off < line.size()) { int n = int(::send(sock_, line.data() + off, int(line.size() - off), 0)); if (n <= 0) return false; off += size_t(n); } return true; }
  // Waits up to timeoutMs for one complete message. Returns false on timeout or when the connection closed (see connected()).
  bool poll(json& out, int timeoutMs) {
    auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeoutMs);
    for (;;) {
      size_t nl = buf_.find('\n');
      if (nl != std::string::npos) { std::string line = buf_.substr(0, nl); buf_.erase(0, nl + 1); if (line.empty()) continue; out = json::parse(line, nullptr, false); if (out.is_discarded()) continue; return true; }
      auto left = std::chrono::duration_cast<std::chrono::milliseconds>(deadline - std::chrono::steady_clock::now()).count(); if (left < 0) left = 0;
#ifdef _WIN32
      fd_set fds; FD_ZERO(&fds); FD_SET(sock_, &fds); timeval tv{long(left / 1000), long((left % 1000) * 1000)}; int r = select(0, &fds, nullptr, nullptr, &tv);
#else
      pollfd p{sock_, POLLIN, 0}; int r = ::poll(&p, 1, int(left));
#endif
      if (r <= 0) return false;
      char tmp[4096]; int n = int(::recv(sock_, tmp, sizeof tmp, 0)); if (n <= 0) { close(); return false; }
      buf_.append(tmp, size_t(n));
    }
  }
  bool connected() const { return sock_ != BAD_SOCK; }
  // Reads the server's hello, proves we hold the key, and waits for "ready". Resume with the last seq you processed.
  // To resume, pass the last broadcast seq you processed AND the epoch from the previous "ready"; otherwise a snapshot is sent.
  bool authenticate(const std::string& gameId, const std::string& keyHex, int64_t resume, json* ready, std::string* err, const std::string& epoch = "") {
    json m; if (!poll(m, 5000) || m.value("t", "") != "hello") { if (err) *err = "no hello from server"; return false; }
    json auth = {{"t", "auth"}, {"v", 1}, {"id", gameId}, {"proof", bridge_proof(keyHex, m.value("nonce", ""), gameId)}, {"resume", resume}};
    if (!epoch.empty()) auth["epoch"] = epoch;
    send(auth);
    for (int i = 0; i < 10; i++) { if (!poll(m, 5000)) break; if (m.value("t", "") == "ready") { if (ready) *ready = m; return true; } if (m.value("t", "") == "error") { if (err) *err = m.value("code", "error") + ": " + m.value("message", ""); return false; } }
    if (err) *err = "no ready message";
    return false;
  }
 private:
  sock_t sock_ = BAD_SOCK; std::string buf_;
};
}  // namespace aow
