// KenshiMP bot swarm: many fake players on one ENet host, grouped into named factions.
// Speaks the same protocol as the game client (handshake, entity spawn, position updates, chat)
// and prints one JSON object per line on stdout: per-second metrics, per-faction roll-ups and actions.
//
// Usage: kenshimp-swarm --roster roster.json [--host 127.0.0.1] [--port 4050] [--duration 60]
//                       [--ramp 10] [--squad 0] [--churn 0.0] [--seed 1] [--follow]
// --follow: wait for a real player and walk in a line along the path they walked, so every bot stays on the ground.
//           Ends when that player leaves, and takes the bots' characters out of the world (the server would keep them).
#include <kmp/protocol.h>
#include <kmp/messages.h>
#include <kmp/constants.h>
#include <kmp/types.h>
#include <enet/enet.h>
#include <arpa/inet.h>
#include <ifaddrs.h>
#include <nlohmann/json.hpp>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <fstream>
#include <map>
#include <unordered_map>
#include <unordered_set>
#include <random>
#include <string>
#include <vector>

using namespace kmp;
using json = nlohmann::json;
using Clock = std::chrono::steady_clock;

static volatile std::sig_atomic_t g_stop = 0;
static void OnSignal(int) { g_stop = 1; }

enum class State { Idle, Connecting, Handshaking, Joined, Dead };

struct Bot {
    int index = 0;
    int faction = 0;
    std::string name;
    int wantEntities = 1;
    std::vector<std::string> chat;
    std::vector<std::string> script;     // chat lines typed once, in order, after the squad is out (for /aow commands)
    Clock::time_point scriptAt;

    std::unordered_set<uint32_t> expected;   // entity ids this bot should be hearing about this second
    std::unordered_map<uint32_t, Clock::time_point> lastSeen;   // when this bot last received an update for each entity (freshness)
    long recvExpected = 0, recvOther = 0;     // position records received for expected / unexpected entities
    ENetPeer* peer = nullptr;
    State state = State::Idle;
    PlayerID playerId = 0;
    std::vector<EntityID> entities;
    std::vector<float> ox, oz;          // per-entity offset from the bot's position
    int spawnsRequested = 0;
    float x = 0, y = 1600, z = 0, heading = 0;
    float homeX = 0, homeZ = 0;
    Clock::time_point nextChat, nextReconnect, connectedAt;
    bool wantsReconnect = false;
};

struct FactionAgg { int id = 0; std::string name; int bots = 0, joined = 0; long entities = 0; long rxBytes = 0; long chats = 0; };

static std::mt19937 rng;
static float Rand(float lo, float hi) { return std::uniform_real_distribution<float>(lo, hi)(rng); }

static void Emit(const json& j) { std::printf("%s\n", j.dump().c_str()); std::fflush(stdout); }

static void SendReliable(ENetPeer* p, const PacketWriter& w, long& txPackets, long& txBytes) {
    ENetPacket* pkt = enet_packet_create(w.Data(), w.Size(), ENET_PACKET_FLAG_RELIABLE);
    if (pkt && enet_peer_send(p, KMP_CHANNEL_RELIABLE_ORDERED, pkt) == 0) { txPackets++; txBytes += (long)w.Size(); }
}

// Is this one of this machine's own addresses? (The server makes any player from 127.0.0.1 the host, so companions use another.)
static bool OwnAddress(const std::string& host) {
    if (host == "127.0.0.1" || host == "localhost") return true;
    ifaddrs* list = nullptr; bool own = false;
    if (getifaddrs(&list) != 0) return false;
    for (ifaddrs* i = list; i; i = i->ifa_next) {
        char text[INET_ADDRSTRLEN] = "";
        if (i->ifa_addr && i->ifa_addr->sa_family == AF_INET && inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in*>(i->ifa_addr)->sin_addr, text, sizeof(text)) && host == text) own = true;
    }
    freeifaddrs(list);
    return own;
}

int main(int argc, char** argv) {
    std::string host = "127.0.0.1", rosterPath;
    int port = 4050, duration = 60, squadOverride = 0;
    float ramp = 10.f, churn = 0.f, spacing = 900.f;
    unsigned seed = 1;
    bool hub = false, expectInterest = false, follow = false, hills = false;
    float walk = 5.f;
    for (int i = 1; i < argc; i++) {
        std::string a = argv[i];
        auto next = [&]() -> const char* { return (i + 1 < argc) ? argv[++i] : ""; };
        if (a == "--host") host = next();
        else if (a == "--port") port = std::atoi(next());
        else if (a == "--roster") rosterPath = next();
        else if (a == "--duration") duration = std::atoi(next());
        else if (a == "--ramp") ramp = (float)std::atof(next());
        else if (a == "--squad") squadOverride = std::atoi(next());
        else if (a == "--churn") churn = (float)std::atof(next());
        else if (a == "--seed") seed = (unsigned)std::atoi(next());
        else if (a == "--spacing") spacing = (float)std::atof(next());   // distance between faction territories (zones are 750 wide)
        else if (a == "--walk") walk = (float)std::atof(next());           // speed, units per second
        else if (a == "--hills") hills = true;                             // uneven ground, to test --follow
        else if (a == "--follow") follow = true;                           // companions for a real player
        else if (a == "--hub") hub = true;                                 // worst case: everyone in one place
        else if (a == "--expect") expectInterest = std::string(next()) == "interest"; // what a client SHOULD receive: all others, or only its zone's neighbourhood
    }
    // Safety: this tool is for load-testing our own server only.
    if (!OwnAddress(host)) {
        std::fprintf(stderr, "refusing to run against non-local host '%s'\n", host.c_str());
        return 2;
    }
    if (rosterPath.empty()) { std::fprintf(stderr, "--roster is required\n"); return 2; }
    rng.seed(seed);

    json roster;
    { std::ifstream f(rosterPath); if (!f) { std::fprintf(stderr, "cannot open roster\n"); return 2; } f >> roster; }

    std::vector<Bot> bots;
    std::map<int, FactionAgg> factions;
    for (auto& fj : roster["factions"]) {
        int fid = fj["id"].get<int>();
        FactionAgg& fa = factions[fid];
        fa.id = fid; fa.name = fj["name"].get<std::string>();
        std::vector<std::string> chat;
        if (fj.contains("chat")) for (auto& c : fj["chat"]) chat.push_back(c.get<std::string>());
        int fi = (int)factions.size() - 1;
        for (auto& mj : fj["members"]) {
            Bot b; b.index = (int)bots.size(); b.faction = fid;
            b.name = mj["name"].get<std::string>().substr(0, KMP_MAX_NAME_LENGTH);
            b.wantEntities = squadOverride > 0 ? squadOverride : std::max(1, mj.value("entities", 1));
            b.chat = chat;
            if (mj.contains("say")) for (auto& line : mj["say"]) b.script.push_back(line.get<std::string>());
            // Each faction holds its own patch of the map (zones are 750 m wide).
            const int slot = hub ? 0 : fi;
            b.homeX = -51200.f + spacing * (slot % 5) + Rand(-120, 120);
            b.homeZ = 2700.f + spacing * (slot / 5) + Rand(-120, 120);
            b.x = b.homeX; b.z = b.homeZ; b.heading = Rand(0, 6.28f);
            bots.push_back(std::move(b));
            fa.bots++;
        }
    }
    if (bots.empty()) { std::fprintf(stderr, "roster has no bots\n"); return 2; }

    if (enet_initialize() != 0) return 1;
    ENetHost* client = enet_host_create(nullptr, bots.size(), KMP_CHANNEL_COUNT, 0, 0);
    if (!client) { std::fprintf(stderr, "enet host create failed\n"); return 1; }
    ENetAddress addr; enet_address_set_host(&addr, host.c_str()); addr.port = (uint16_t)port;
    std::signal(SIGINT, OnSignal); std::signal(SIGTERM, OnSignal);

    Emit({{"type", "start"}, {"bots", bots.size()}, {"factions", factions.size()}, {"host", host}, {"port", port}, {"duration", duration}});

    long rxPackets = 0, rxBytes = 0, txPackets = 0, txBytes = 0, posPkts = 0, posRecords = 0, maxRecords = 0;
    long rejected = 0, spawnConfirmed = 0, chatsSeen = 0, disconnects = 0;
    long totRxBytes = 0, totPosRecords = 0;
    auto t0 = Clock::now(), lastStats = t0, lastTick = t0, lastFac = t0;
    int connectCursor = 0;
    auto prevIter = t0; double loopGapMaxMs = 0;
    double connectBudget = 0;

    // --follow: the player's path, newest point first, and where the server says everybody is (as heard by any bot).
    const float GAP = 25.f, STEP = 5.f, JUMP = 2000.f;   // Kenshi units: distance between companions, between points of the path, and what counts as a teleport
    EntityID leader = 0; std::deque<Vec3> path; std::unordered_map<uint32_t, Vec3> heard;
    auto isBot = [&](PlayerID id) { for (auto& b : bots) if (b.playerId == id && b.playerId != 0) return true; return false; };
    auto isOurs = [&](uint32_t ent) { for (auto& b : bots) if (std::find(b.entities.begin(), b.entities.end(), ent) != b.entities.end()) return true; return false; };
    std::unordered_map<uint32_t, PlayerID> players;      // player characters that belong to no bot, and whose they are
    bool over = false;                                   // the player we followed left
    auto leaderAt = [&](const Vec3& q) {
        if (path.empty()) { path.push_front(q); return; }
        const float dx = q.x - path[0].x, dy = q.y - path[0].y, dz = q.z - path[0].z, d = std::sqrt(dx * dx + dy * dy + dz * dz);
        if (d > JUMP) path.clear();
        if (d >= STEP) path.push_front(q);
        if (path.size() > 4000) path.pop_back();
    };
    auto placeFor = [&](int index) {                     // the point of the path this companion should stand on
        float want = GAP * (index + 1);
        for (size_t i = 1; i < path.size(); i++) {
            const float dx = path[i].x - path[i - 1].x, dz = path[i].z - path[i - 1].z, d = std::sqrt(dx * dx + dz * dz);
            if (d >= want) { const float t = want / d; return Vec3(path[i - 1].x + dx * t, path[i - 1].y + (path[i].y - path[i - 1].y) * t, path[i - 1].z + dz * t); }
            want -= d;
        }
        const float ang = 2.4f * index, rad = std::min(want, 40.f); // the player has not walked enough yet: around the start of the path
        return Vec3(path.back().x + std::cos(ang) * rad, path.back().y, path.back().z + std::sin(ang) * rad);
    };
    auto spawnSquad = [&](Bot& b) {
        for (int k = 0; k < b.wantEntities; k++) {
            float ang = 6.2831f * k / std::max(1, b.wantEntities), rad = follow ? 4.f * k : 6.f + 2.f * k;
            b.ox.push_back(std::cos(ang) * rad); b.oz.push_back(std::sin(ang) * rad);
            PacketWriter w; w.WriteHeader(MessageType::C2S_EntitySpawnReq);
            w.WriteU32((uint32_t)(b.index * 1000 + k + 1));
            w.WriteU8(static_cast<uint8_t>(EntityType::PlayerCharacter));
            w.WriteU32(b.playerId); w.WriteU32(0);
            w.WriteF32(b.x + b.ox.back()); w.WriteF32(b.y); w.WriteF32(b.z + b.oz.back());
            w.WriteU32(Quat().Compress()); w.WriteU32((uint32_t)b.faction);
            std::string tn = "Greenlander"; w.WriteU16((uint16_t)tn.size()); w.WriteRaw(tn.data(), tn.size());
            SendReliable(b.peer, w, txPackets, txBytes); b.spawnsRequested++;
        }
    };

    auto joined = [&]() { int n = 0; for (auto& b : bots) if (b.state == State::Joined) n++; return n; };

    while (!g_stop && !over) {
        auto now = Clock::now();
        double elapsed = std::chrono::duration<double>(now - t0).count();
        if (elapsed >= duration) break;
        loopGapMaxMs = std::max(loopGapMaxMs, std::chrono::duration<double, std::milli>(now - prevIter).count()); prevIter = now;

        // Ramp: connect `ramp` bots per second, and reconnect churned bots.
        connectBudget += ramp * std::chrono::duration<double>(now - lastTick).count();
        while (connectBudget >= 1.0 && connectCursor < (int)bots.size()) {
            Bot& b = bots[connectCursor++];
            b.peer = enet_host_connect(client, &addr, KMP_CHANNEL_COUNT, 0);
            if (b.peer) { b.peer->data = reinterpret_cast<void*>((uintptr_t)(b.index + 1)); b.state = State::Connecting; }
            connectBudget -= 1.0;
        }
        for (auto& b : bots) {
            if (b.wantsReconnect && now >= b.nextReconnect) {
                b.wantsReconnect = false; b.entities.clear(); b.ox.clear(); b.oz.clear(); b.spawnsRequested = 0;
                b.peer = enet_host_connect(client, &addr, KMP_CHANNEL_COUNT, 0);
                if (b.peer) { b.peer->data = reinterpret_cast<void*>((uintptr_t)(b.index + 1)); b.state = State::Connecting; }
            }
        }

        ENetEvent ev;
        while (enet_host_service(client, &ev, 1) > 0) {
            if (!ev.peer || !ev.peer->data) { if (ev.packet) enet_packet_destroy(ev.packet); continue; }
            Bot& b = bots[(uintptr_t)ev.peer->data - 1];
            if (ev.type == ENET_EVENT_TYPE_CONNECT) {
                PacketWriter w; w.WriteHeader(MessageType::C2S_Handshake);
                MsgHandshake hs{}; hs.protocolVersion = KMP_PROTOCOL_VERSION;
                std::strncpy(hs.playerName, b.name.c_str(), KMP_MAX_NAME_LENGTH); hs.gameVersionMajor = 1; hs.gameVersionPatch = 68;
                w.WriteRaw(&hs, sizeof(hs));
                SendReliable(b.peer, w, txPackets, txBytes);
                b.state = State::Handshaking;
            } else if (ev.type == ENET_EVENT_TYPE_RECEIVE) {
                rxPackets++; rxBytes += (long)ev.packet->dataLength; totRxBytes += (long)ev.packet->dataLength;
                factions[b.faction].rxBytes += (long)ev.packet->dataLength;
                PacketReader r(ev.packet->data, ev.packet->dataLength); PacketHeader h;
                if (r.ReadHeader(h)) switch (h.type) {
                case MessageType::S2C_HandshakeAck: {
                    MsgHandshakeAck ack;
                    if (!r.ReadRaw(&ack, sizeof(ack))) break;
                    b.playerId = ack.playerId; b.state = State::Joined; b.connectedAt = Clock::now();
                    b.nextChat = b.connectedAt + std::chrono::milliseconds((int)Rand(4000, 20000));
                    factions[b.faction].joined++;
                    Emit({{"type", "event"}, {"action", "joined"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + " joined the server"}});
                    if (!follow) spawnSquad(b);   // a companion waits until there is somebody to follow
                    break;
                }
                case MessageType::S2C_HandshakeReject: {
                    rejected++; b.state = State::Dead;
                    Emit({{"type", "event"}, {"action", "rejected"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + " was turned away (server full or version mismatch)"}});
                    break;
                }
                case MessageType::S2C_EntitySpawn: {
                    uint32_t entId, owner, tmpl, q, fac; uint8_t type; float px, py, pz;
                    // Wire layout (server.cpp HandleEntitySpawnReq): entityId, type, owner, template, pos, quat, faction.
                    // NB: the MsgEntitySpawn struct in messages.h also lists a `generation` field the server never sends.
                    if (r.ReadU32(entId) && r.ReadU8(type) && r.ReadU32(owner) && r.ReadU32(tmpl) &&
                        r.ReadVec3(px, py, pz) && r.ReadU32(q) && r.ReadU32(fac)) {
                        if (follow && owner != 0 && !isBot(owner)) players[entId] = owner;
                        if (owner == b.playerId && b.playerId != 0) {
                            b.entities.push_back(entId); spawnConfirmed++; factions[b.faction].entities++;
                            if ((int)b.entities.size() == b.wantEntities && b.scriptAt == Clock::time_point{}) b.scriptAt = Clock::now() + std::chrono::milliseconds(1500);
                            if ((int)b.entities.size() == b.wantEntities)
                                Emit({{"type", "event"}, {"action", "spawned"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + " fielded a squad of " + std::to_string(b.wantEntities)}});
                        }
                    }
                    break;
                }
                case MessageType::S2C_PositionUpdate: {
                    uint32_t src; uint8_t cnt; r.ReadU32(src); r.ReadU8(cnt);
                    posPkts++; posRecords += cnt; totPosRecords += cnt; maxRecords = std::max<long>(maxRecords, cnt);
                    { const auto tNow = Clock::now(); for (int k = 0; k < cnt; k++) { CharacterPosition cp; if (!r.ReadRaw(&cp, sizeof(cp))) break; if (b.expected.count(cp.entityId)) b.recvExpected++; else b.recvOther++; b.lastSeen[cp.entityId] = tNow;
                        if (!follow) continue;
                        const Vec3 at(cp.posX, cp.posY, cp.posZ); const auto old = heard.find(cp.entityId);
                        const bool moved = old != heard.end() && std::hypot(at.x - old->second.x, at.z - old->second.z) > 0.5f;
                        heard[cp.entityId] = at;
                        if (!leader && moved && players.count(cp.entityId) && !isOurs(cp.entityId)) { // a player's squad stands still around the one they lead
                            leader = cp.entityId; path.clear();
                            Emit({{"type", "event"}, {"action", "follow"}, {"faction", b.faction}, {"bot", b.name}, {"text", "following entity " + std::to_string(leader)}});
                        }
                        if (cp.entityId == leader && b.state == State::Joined) leaderAt(heard[leader]);
                    } }
                    break;
                }
                case MessageType::S2C_ChatMessage: chatsSeen++; break;
                case MessageType::S2C_HostAssignment: {
                    MsgHostAssignment m; if (r.ReadRaw(&m, sizeof(m))) Emit({{"type", "role"}, {"bot", b.name}, {"id", b.playerId}, {"host", m.newHostPlayerId}});
                    break;
                }
                case MessageType::S2C_FactionAssignment: {
                    uint16_t n = 0; int32_t slot = -1; std::string f;
                    if (r.ReadU16(n) && n <= 32) { f.resize(n); if (r.ReadRaw(f.data(), n) && r.ReadI32(slot)) Emit({{"type", "role"}, {"bot", b.name}, {"id", b.playerId}, {"faction", f}, {"slot", slot}}); }
                    break;
                }
                case MessageType::S2C_PlayerLeft: {
                    MsgPlayerLeft m; if (!follow || !r.ReadRaw(&m, sizeof(m))) break;
                    if (leader && players.count(leader) && players[leader] == m.playerId) over = true;
                    for (auto it = players.begin(); it != players.end();) it = it->second == m.playerId ? players.erase(it) : std::next(it);
                    break;
                }
                case MessageType::S2C_SystemMessage: {
                    uint32_t from; std::string text;
                    if (r.ReadU32(from) && r.ReadString(text)) Emit({{"type", "event"}, {"action", "system"}, {"faction", b.faction}, {"bot", b.name}, {"text", text}});
                    break;
                }
                default: break;
                }
                enet_packet_destroy(ev.packet);
            } else if (ev.type == ENET_EVENT_TYPE_DISCONNECT) {
                if (b.state == State::Joined) {
                    disconnects++; factions[b.faction].joined--;
                    Emit({{"type", "event"}, {"action", "disconnected"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + " left the server"}});
                }
                b.state = State::Dead; b.peer = nullptr;
            }
        }

        // 20 Hz: walk each squad and send one batched position update per bot.
        if (now - lastTick >= std::chrono::milliseconds(KMP_TICK_INTERVAL_MS)) {
            float dt = std::chrono::duration<float>(now - lastTick).count(); lastTick = now;
            for (auto& b : bots) {
                if (follow && leader && !path.empty() && b.state == State::Joined && b.spawnsRequested == 0) {
                    const Vec3 to = placeFor(b.index); b.x = to.x; b.y = to.y; b.z = to.z; spawnSquad(b);
                }
                if (b.state != State::Joined || b.entities.empty()) continue;
                bool moving = true;
                if (follow) {
                    if (path.empty()) continue;
                    const Vec3 to = placeFor(b.index); const float dx = to.x - b.x, dy = to.y - b.y, dz = to.z - b.z, d = std::sqrt(dx * dx + dz * dz);
                    const float go = d > JUMP ? d : std::min(d, 150.f * dt), t = d > 0.01f ? go / d : 1.f; // never slower than a runner; a teleport is followed at once
                    moving = d > 0.5f; if (moving) b.heading = std::atan2(dz, dx);
                    b.x += dx * t; b.y += dy * t; b.z += dz * t;
                } else {
                    b.heading += Rand(-0.25f, 0.25f);
                    float dx = b.homeX - b.x, dz = b.homeZ - b.z;
                    if (dx * dx + dz * dz > 200.f * 200.f) b.heading = std::atan2(dz, dx);   // stay near home
                    b.x += std::cos(b.heading) * walk * dt; b.z += std::sin(b.heading) * walk * dt;
                    if (hills) b.y = 1400.f + 80.f * std::sin(b.x / 60.f) + 50.f * std::cos(b.z / 45.f);
                }
                PacketWriter w; w.WriteHeader(MessageType::C2S_PositionUpdate);
                int n = (int)std::min<size_t>(b.entities.size(), 255); w.WriteU8((uint8_t)n);
                Quat rot; rot.x = 0; rot.y = std::sin(b.heading * 0.5f); rot.z = 0; rot.w = std::cos(b.heading * 0.5f);
                for (int k = 0; k < n; k++) {
                    CharacterPosition cp{}; cp.entityId = b.entities[k];
                    cp.posX = b.x + b.ox[k]; cp.posY = b.y; cp.posZ = b.z + b.oz[k];
                    cp.compressedQuat = rot.Compress(); cp.animStateId = moving ? 1 : 0; cp.moveSpeed = moving ? 85 : 0; cp.flags = moving ? 0x01 : 0x00;
                    w.WriteRaw(&cp, sizeof(cp));
                }
                ENetPacket* pkt = enet_packet_create(w.Data(), w.Size(), ENET_PACKET_FLAG_UNSEQUENCED);
                if (pkt && enet_peer_send(b.peer, KMP_CHANNEL_UNRELIABLE_SEQ, pkt) == 0) { txPackets++; txBytes += (long)w.Size(); }
                if (!b.script.empty() && b.scriptAt != Clock::time_point{} && now >= b.scriptAt) {
                    PacketWriter c; c.WriteHeader(MessageType::C2S_ChatMessage); c.WriteU32(b.playerId); c.WriteString(b.script.front());
                    SendReliable(b.peer, c, txPackets, txBytes);
                    Emit({{"type", "event"}, {"action", "command"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + " types: " + b.script.front()}});
                    b.script.erase(b.script.begin()); b.scriptAt = now + std::chrono::milliseconds(900);
                }
                // Occasional chatter, and optional churn (leave and come back later).
                if (now >= b.nextChat) {
                    b.nextChat = now + std::chrono::milliseconds((int)Rand(8000, 30000));
                    if (!b.chat.empty()) {
                        const std::string& line = b.chat[rng() % b.chat.size()];
                        PacketWriter c; c.WriteHeader(MessageType::C2S_ChatMessage); c.WriteU32(b.playerId); c.WriteString(line);
                        SendReliable(b.peer, c, txPackets, txBytes); factions[b.faction].chats++;
                        Emit({{"type", "event"}, {"action", "chat"}, {"faction", b.faction}, {"bot", b.name}, {"text", b.name + ": \"" + line + "\""}});
                    }
                    if (churn > 0 && Rand(0, 1) < churn) {
                        enet_peer_disconnect(b.peer, 0); b.wantsReconnect = true; b.nextReconnect = now + std::chrono::milliseconds((int)Rand(3000, 9000));
                    }
                }
            }
            enet_host_flush(client);
        }

        if (now - lastStats >= std::chrono::seconds(1)) {
            double secs = std::chrono::duration<double>(now - lastStats).count(); lastStats = now;
            double rttSum = 0; int rttN = 0; long rttMax = 0;
            for (auto& b : bots) if (b.state == State::Joined && b.peer) { rttSum += b.peer->roundTripTime; rttN++; rttMax = std::max<long>(rttMax, b.peer->roundTripTime); }
            Emit({{"type", "stats"}, {"t", (int)elapsed}, {"bots", bots.size()}, {"joined", joined()}, {"rejected", rejected},
                  {"disconnects", disconnects}, {"rxPps", rxPackets / secs}, {"rxKBps", rxBytes / 1024.0 / secs},
                  {"txPps", txPackets / secs}, {"txKBps", txBytes / 1024.0 / secs}, {"posPps", posPkts / secs},
                  {"posRecordsPerSec", posRecords / secs}, {"maxRecordsInPacket", maxRecords},
                  {"rttAvgMs", rttN ? rttSum / rttN : 0.0}, {"rttMaxMs", rttMax}, {"loopGapMaxMs", loopGapMaxMs}, {"spawnConfirmed", spawnConfirmed}});
            // Freshness: for every entity within 3 zones of a client, how old is the newest update the client holds?
            // Bucketed by zone distance. An entity with nothing for 2 s counts as silent (and as 2000 ms old), whether the
            // server chose not to send it (by design) or sent it too slowly: the buckets tell the two apart.
            {
                std::vector<double> ages[4];
                const auto tNow = Clock::now();
                for (auto& b : bots) {
                    if (b.state != State::Joined) continue;
                    const ZoneCoord mine = ZoneCoord::FromWorldPos(Vec3(b.x, 0, b.z), KMP_ZONE_SIZE);
                    for (auto& o : bots) {
                        if (&o == &b || o.state != State::Joined) continue;
                        for (size_t k = 0; k < o.entities.size(); k++) {
                            const ZoneCoord theirs = ZoneCoord::FromWorldPos(Vec3(o.x + o.ox[k], 0, o.z + o.oz[k]), KMP_ZONE_SIZE);
                            const int d = std::max(std::abs(mine.x - theirs.x), std::abs(mine.y - theirs.y));
                            if (d > 3) continue;
                            auto it = b.lastSeen.find(o.entities[k]);
                            double age = it == b.lastSeen.end() ? 2000.0 : std::min(2000.0, std::chrono::duration<double, std::milli>(tNow - it->second).count());
                            ages[d].push_back(age);
                        }
                    }
                }
                json fr = {{"type", "freshness"}, {"t", (int)elapsed}};
                for (int d = 0; d < 4; d++) {
                    auto& v = ages[d]; std::sort(v.begin(), v.end());
                    double mean = 0; long silent = 0; for (double a : v) { mean += a; if (a >= 2000.0) silent++; }
                    fr["d" + std::to_string(d)] = {{"n", v.size()}, {"meanMs", v.empty() ? 0.0 : mean / v.size()}, {"p95Ms", v.empty() ? 0.0 : v[std::min(v.size() - 1, (size_t)(v.size() * 0.95))]}, {"silentShare", v.empty() ? 0.0 : (double)silent / v.size()}};
                }
                Emit(fr);
            }
            // Delivery: of the updates each client SHOULD have received this second (20 Hz per entity it should know about),
            // what fraction arrived? Judged against what the layout implies, not against what the server chose to send.
            double expSum = 0, gotSum = 0, otherSum = 0; int measured = 0;
            for (auto& b : bots) if (b.state == State::Joined) { expSum += (double)b.expected.size(); gotSum += (double)b.recvExpected; otherSum += (double)b.recvOther; measured++; }
            double ideal = expSum * KMP_TICK_RATE * secs;
            Emit({{"type", "delivery"}, {"t", (int)elapsed}, {"expectedPerClient", measured ? expSum / measured : 0.0}, {"deliveryRatio", ideal > 0 ? gotSum / ideal : 0.0}, {"unexpectedShare", gotSum + otherSum > 0 ? otherSum / (gotSum + otherSum) : 0.0}});
            for (auto& b : bots) { // rebuild each client's expectation from where everyone stands now
                b.recvExpected = b.recvOther = 0; b.expected.clear();
                if (b.state != State::Joined) continue;
                ZoneCoord mine = ZoneCoord::FromWorldPos(Vec3(b.x, 0, b.z), KMP_ZONE_SIZE);
                for (auto& o : bots) {
                    if (&o == &b || o.state != State::Joined) continue;
                    for (size_t k = 0; k < o.entities.size(); k++) {
                        if (!expectInterest || mine.IsAdjacent(ZoneCoord::FromWorldPos(Vec3(o.x + o.ox[k], 0, o.z + o.oz[k]), KMP_ZONE_SIZE))) b.expected.insert(o.entities[k]);
                    }
                }
            }
            if (follow && leader && heard.count(leader)) {   // measured from what the server sends back, not from what the bots meant to do
                float far = 0, off = 0; int n = 0; const Vec3 l = heard[leader];
                for (auto& b : bots) for (auto e : b.entities) if (heard.count(e)) {
                    const Vec3 q = heard[e]; n++; far = std::max(far, std::hypot(q.x - l.x, q.z - l.z));
                    float best = 1e9f; for (auto& t : path) best = std::min(best, std::sqrt((q.x - t.x) * (q.x - t.x) + (q.y - t.y) * (q.y - t.y) + (q.z - t.z) * (q.z - t.z)));
                    off = std::max(off, best);
                }
                Emit({{"type", "companions"}, {"seen", n}, {"farthest", far}, {"offPath", off}, {"leader", {l.x, l.y, l.z}}});
            }
            rxPackets = rxBytes = txPackets = txBytes = posPkts = posRecords = 0; maxRecords = 0; loopGapMaxMs = 0;
        }
        if (now - lastFac >= std::chrono::seconds(2)) {
            lastFac = now; json arr = json::array();
            for (auto& [id, fa] : factions) arr.push_back({{"id", id}, {"name", fa.name}, {"bots", fa.bots}, {"joined", fa.joined}, {"entities", fa.entities}, {"rxKB", fa.rxBytes / 1024}, {"chats", fa.chats}});
            Emit({{"type", "factions"}, {"factions", arr}});
        }
    }

    if (follow) {
        for (auto& b : bots) if (b.peer && b.state == State::Joined) for (auto e : b.entities) {
            PacketWriter w; w.WriteHeader(MessageType::C2S_EntityDespawnReq); w.WriteU32(e); w.WriteU8(0); SendReliable(b.peer, w, txPackets, txBytes);
        }
        const auto until = Clock::now() + std::chrono::milliseconds(700); ENetEvent ev;   // let the requests arrive before leaving
        while (Clock::now() < until) if (enet_host_service(client, &ev, 20) > 0 && ev.packet) enet_packet_destroy(ev.packet);
        Emit({{"type", "event"}, {"action", "follow"}, {"faction", 0}, {"bot", ""}, {"text", over ? "the player left" : "leaving"}});
    }
    for (auto& b : bots) if (b.peer && b.state == State::Joined) enet_peer_disconnect_now(b.peer, 0);
    enet_host_flush(client);
    Emit({{"type", "done"}, {"joined", joined()}, {"rejected", rejected}, {"spawnConfirmed", spawnConfirmed},
          {"totalRxMB", totRxBytes / 1048576.0}, {"totalPosRecords", totPosRecords}, {"chatsSeen", chatsSeen}});
    enet_host_destroy(client); enet_deinitialize();
    return 0;
}
