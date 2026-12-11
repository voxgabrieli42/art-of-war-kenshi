// aow_game_bridge.hpp: the module a game server embeds to talk to the strategic server (docs/BRIDGE.md).
//
// All network work happens on a private thread, so the game loop NEVER blocks on the bridge: an unreachable or
// slow strategic server costs the game nothing. The game loop calls the uplink functions (cheap, thread-safe,
// queued) and, once per tick, drain() to receive what the strategic server said.
//
//   aow::GameBridge bridge({ .host = "127.0.0.1", .port = 4042, .gameId = "kenshimp-1", .keyHex = key });
//   bridge.start();
//   ...  bridge.playerJoin("kmp:Ada", "Ada", x, z);  bridge.position("kmp:Ada", x, z);  bridge.kill(a, b);
//   ...  each tick:  bridge.drain([&](const aow::json& m) { /* relations, territory_enter, jail, world_event... */ });
//
// Reconnects with backoff (1 s doubling to 30 s), resumes from the last sequence number and epoch, and re-announces
// every online player after a reconnect (the strategic side marks them offline when the connection drops).
#pragma once
#include "aow_bridge.hpp"
#include <atomic>
#include <deque>
#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <thread>

namespace aow {

struct GameBridgeConfig {
  std::string host = "127.0.0.1";
  int port = 4042;
  std::string gameId = "kenshimp";
  std::string keyHex;               // the 64-character shared key from the strategic server's data/bridge.key
  int positionFlushMs = 1000;       // positions are batched: at most one batch per interval, latest position per player
  size_t maxQueued = 2000;          // outgoing messages kept while disconnected; the oldest are dropped beyond this
};

class GameBridge {
 public:
  using Handler = std::function<void(const json&)>;
  using Reply = std::function<void(const json&)>;

  explicit GameBridge(GameBridgeConfig cfg) : cfg_(std::move(cfg)) {}
  ~GameBridge() { stop(); }
  GameBridge(const GameBridge&) = delete;
  GameBridge& operator=(const GameBridge&) = delete;

  void start() { if (th_.joinable()) return; stop_ = false; th_ = std::thread([this] { run(); }); }
  void stop() { stop_ = true; if (th_.joinable()) th_.join(); }
  bool connected() const { return connected_; }
  size_t dropped() const { return dropped_; }

  // ── uplink (thread-safe, non-blocking) ──
  void playerJoin(const std::string& uid, const std::string& name, double x, double z) {
    std::lock_guard<std::mutex> l(m_); online_[uid] = {name, x, z}; dirty_.erase(uid);
    enqueue({{"t", "player_join"}, {"uid", uid}, {"name", name}, {"x", x}, {"z", z}});
  }
  void playerLeave(const std::string& uid) {
    std::lock_guard<std::mutex> l(m_); online_.erase(uid); dirty_.erase(uid);
    enqueue({{"t", "player_leave"}, {"uid", uid}});
  }
  // Cheap to call every tick: only the latest position per player is kept, and sent in batches.
  void position(const std::string& uid, double x, double z) {
    std::lock_guard<std::mutex> l(m_); auto it = online_.find(uid); if (it == online_.end()) return;
    it->second.x = x; it->second.z = z; dirty_.insert(uid);
  }
  void kill(const std::string& killerUid, const std::string& victimUid) {
    json k = killerUid.empty() ? json::object() : json{{"uid", killerUid}}, v = victimUid.empty() ? json::object() : json{{"uid", victimUid}};
    std::lock_guard<std::mutex> l(m_); enqueue({{"t", "kill"}, {"killer", k}, {"victim", v}});
  }
  void chat(const std::string& uid, const std::string& text) { std::lock_guard<std::mutex> l(m_); enqueue({{"t", "chat"}, {"uid", uid}, {"text", text}}); } // a line of the game's chat, for the F1 screen
  void crime(const std::string& uid, const std::string& offence) { std::lock_guard<std::mutex> l(m_); enqueue({{"t", "crime"}, {"uid", uid}, {"offence", offence}}); }
  // Sends any request; the answer (a "result" or "error") is handed to `cb` from drain(), on the caller's thread.
  void request(json msg, Reply cb) {
    std::lock_guard<std::mutex> l(m_); int id = nextId_++; msg["id"] = id; if (cb) replies_[id] = std::move(cb); enqueue(std::move(msg));
  }

  // ── downlink: call once per game tick. Synthetic messages: {"t":"_connected","gap":bool} and {"t":"_disconnected"}. ──
  void drain(const Handler& h, size_t maxMessages = 500) {
    for (size_t n = 0; n < maxMessages; n++) {
      json msg; Reply cb;
      { std::lock_guard<std::mutex> l(m_); if (inbox_.empty()) return; msg = std::move(inbox_.front()); inbox_.pop_front();
        if (msg.contains("id") && msg["id"].is_number_integer()) { auto it = replies_.find(msg["id"].get<int>()); if (it != replies_.end()) { cb = std::move(it->second); replies_.erase(it); } } }
      if (cb) cb(msg); else if (h) h(msg);
    }
  }

 private:
  struct Online { std::string name; double x, z; };
  void enqueue(json m) { outbox_.push_back(std::move(m)); while (outbox_.size() > cfg_.maxQueued) { outbox_.pop_front(); dropped_++; } }
  void push(json m) { std::lock_guard<std::mutex> l(m_); inbox_.push_back(std::move(m)); while (inbox_.size() > 5000) { inbox_.pop_front(); dropped_++; } }
  void sleepMs(int ms) { for (int i = 0; i < ms / 50 && !stop_; i++) std::this_thread::sleep_for(std::chrono::milliseconds(50)); }

  void run() {
    int backoff = 1000;
    while (!stop_) {
      BridgeClient c; std::string err; json ready;
      if (!c.connect(cfg_.host, cfg_.port, &err) || !c.authenticate(cfg_.gameId, cfg_.keyHex, lastSeq_, &ready, &err, epoch_)) {
        if (err != lastErr_) { lastErr_ = err; push({{"t", "_error"}, {"message", err}}); }
        sleepMs(backoff); backoff = std::min(backoff * 2, 30000); continue;
      }
      backoff = 1000; lastErr_.clear(); epoch_ = ready.value("epoch", ""); connected_ = true;
      push({{"t", "_connected"}, {"gap", ready.value("gap", false)}, {"day", ready.value("day", 0)}});
      { std::vector<json> joins; { std::lock_guard<std::mutex> l(m_); for (auto& [uid, o] : online_) joins.push_back({{"t", "player_join"}, {"uid", uid}, {"name", o.name}, {"x", o.x}, {"z", o.z}}); }
        for (auto& j : joins) c.send(j); }   // tell the strategic server who is still here
      auto lastFlush = std::chrono::steady_clock::now(), lastPing = lastFlush;
      while (!stop_ && c.connected()) {
        std::deque<json> out; { std::lock_guard<std::mutex> l(m_); out.swap(outbox_); }
        for (size_t i = 0; i < out.size(); i++) if (!c.send(out[i])) { std::lock_guard<std::mutex> l(m_); for (size_t k = out.size(); k-- > i;) outbox_.push_front(out[k]); break; }
        auto now = std::chrono::steady_clock::now();
        if (std::chrono::duration_cast<std::chrono::milliseconds>(now - lastFlush).count() >= cfg_.positionFlushMs) { lastFlush = now; flushPositions(c); }
        if (std::chrono::duration_cast<std::chrono::seconds>(now - lastPing).count() >= 20) { lastPing = now; c.send({{"t", "ping"}}); }
        json m;
        if (c.poll(m, 50)) {
          const std::string t = m.value("t", "");
          if (t == "snapshot" && m.contains("seq")) lastSeq_ = m["seq"].get<int64_t>();                               // a snapshot starts a new numbering
          else if (m.contains("seq") && t != "ready" && m["seq"].is_number_integer()) lastSeq_ = m["seq"].get<int64_t>();  // broadcast messages are numbered
          push(std::move(m));
        }
      }
      connected_ = false; push({{"t", "_disconnected"}});
    }
  }
  void flushPositions(BridgeClient& c) {
    json list = json::array();
    { std::lock_guard<std::mutex> l(m_); for (const auto& uid : dirty_) { auto it = online_.find(uid); if (it != online_.end()) list.push_back({{"uid", uid}, {"x", it->second.x}, {"z", it->second.z}}); } dirty_.clear(); }
    for (size_t i = 0; i < list.size(); i += 200) { json part = json::array(); for (size_t k = i; k < std::min(list.size(), i + 200); k++) part.push_back(list[k]); c.send({{"t", "positions"}, {"list", part}}); }
  }

  GameBridgeConfig cfg_;
  std::thread th_; std::atomic<bool> stop_{false}, connected_{false}; std::atomic<size_t> dropped_{0};
  std::mutex m_; std::deque<json> outbox_, inbox_; std::map<std::string, Online> online_; std::set<std::string> dirty_; std::map<int, Reply> replies_; int nextId_ = 1;
  int64_t lastSeq_ = 0; std::string epoch_, lastErr_;   // lastSeq_/epoch_/lastErr_ are touched only by the worker thread
};

}  // namespace aow
