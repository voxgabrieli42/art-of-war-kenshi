# The bridge: Kenshi game server <-> strategic server

The strategic server (`strategic-server/`) owns the political world: nations, courts, laws, wars, armies, trade.
A Kenshi game server owns the physical one: characters, positions, combat. The bridge is the one connection
between them. Protocol version **1**.

```
  Kenshi clients ──(KenshiMP / ENet)── Kenshi game server + plugin ──(bridge, TCP, JSON lines)── strategic server
                                              uplink: who joined, where they stand, kills, crimes, commands
                                              downlink: wars, territory, armies, jail, world events
```

## What has and has not been verified

| Verified (automated tests) | Not verified |
|---|---|
| Authentication, replay and lockout protection, rate limits, timeouts | Anything inside the real Kenshi process: the plugin does not exist yet |
| Every uplink request and the permission rules behind `command` | The Windows (Winsock) branch of the C++ client has **never been compiled** |
| Downlink derivation: a client rebuilt only from messages ends up identical to the real world after 1,200 days | The map calibration below is a **placeholder** until measured in the real game |
| Resume after a dropped connection, and the gap fallback | The hook points listed under "Wiring the plugin" come from reading the source, not from running it |
| A separately written C++ client interoperates over real TCP (HMAC included), and a wrong key is refused | Behaviour with more than one game server connected at once |

## Transport and framing

- TCP. Each message is **one JSON object on one line**, UTF-8, terminated by `\n`. At most **64 KB** per line.
- Default `127.0.0.1:4042`. Set `BRIDGE_HOST` (for example a Tailscale address) and `BRIDGE_PORT` to change it;
  `BRIDGE=0` turns the bridge off. At most 4 game servers at once.
- Every message has a string `t` (its type). Requests may carry an `id` (any JSON value); the reply echoes it.

## Handshake and authentication

1. Server sends `{"t":"hello","v":1,"nonce":"<32 hex>","server":"art-of-war-kenshi","day":N}`.
2. Client replies `{"t":"auth","v":1,"id":"<game id>","proof":"<64 hex>","resume":<seq or 0>,"epoch":"<from the last ready>"}` where

   `proof = lowercase_hex( HMAC_SHA256( key_bytes, nonce + ":" + id ) )`

   `key_bytes` is the shared key decoded from hex. The key itself never crosses the network, and the nonce is
   fresh per connection, so a captured proof cannot be replayed on another connection.
3. Server sends `{"t":"ready","v":1,"game":id,"seq":S,"epoch":"<16 hex>","day":N,"season":"…","map":{…},"gap":false}`, then either
   the messages you missed (if `resume` was given and still available) or a `snapshot`.

`id` is 1-48 characters of `A-Za-z0-9_.:-`. Connecting again with the same id replaces the older connection.

The shared key lives in `strategic-server/data/bridge.key` (created on first start, mode `0600`, git-ignored).
Copy it to the game server by hand; never put it in chat or in the repository.

**Failures** return `{"t":"error","code":…,"message":…}` and close the connection: `auth_failed`, `auth_required`,
`auth_timeout` (10 s to authenticate), `locked` (5 failures from one address in a minute), `busy`, `idle`
(60 s of silence; send `ping`), `rate_limited` (200 messages/s sustained, three strikes), `line_too_long`, `bad_json`.

## Uplink (game server → strategic server)

A request with an `id` gets `{"t":"result","id":…,"ok":true,…}` or `{"t":"error","id":…,"code":…,"message":…}`.
`uid` is the game's stable player id (1-64 chars of `A-Za-z0-9_.:-`, a Steam id is fine).

| `t` | Fields | What it does |
|---|---|---|
| `ping` | `time?` | With an `id`, replies `pong`. Any message keeps the connection alive; send one at least every 30 s. |
| `ack` | `seq` | Optional: the last downlink `seq` you processed. |
| `request_snapshot` | | Sends a full `snapshot`. |
| `player_join` | `uid`, `name`, `x?`, `z?` | The player connected. Creates or restores their account; returns `player` (faction, rank, job, jail). |
| `player_leave` | `uid` | The player left. A ruler's nation goes under **offline protection**. |
| `positions` | `list:[{uid,x,z}]` (≤200) | Batch of positions. Triggers `territory_enter` when a player crosses into another place. |
| `found_faction` | `uid`, `name?`, `x`, `z` | Founds a nation on the nearest unclaimed place; the player rules it. Errors: `already_member`, `no_land`, `name_taken`, `need_position`. |
| `join_faction` | `uid`, `faction` | Joins a **non-player** nation as a member. Errors: `closed` (player-led), `no_such_faction`, `refused` (full). |
| `leave_faction` | `uid` | Leaves. A ruler cannot (`ruler`). |
| `command` | `uid`, `order:{type,…}` | Issues an order as that player (see `docs/DESIGN.md` 10.4/10.5). The result is `{order:{ok,reason?}}`; the permission matrix decides. |
| `crime` | `uid`, `offence` | Reports an offence seen in-game. The nation's police may catch it and punish it by its own law. |
| `kill` | `killer:{uid?\|faction?}`, `victim:{…}` | Scores the war if the two nations are at war; killing a hunted ruler collects the bounty. |

Order types for `command`: `assign_job`, `fire`, `expel`, `jail`, `release`, `promote`, `demote`, `set_law`,
`recruit`, `build`, `reinforce`, `raise_army`, `march_army`, `retreat_army`, `disband_army`. Order fields are
reduced to a small allow-list of plain, bounded values before use.

A connection can only act for players that joined **through that same connection**.

## Downlink (strategic server → game server)

Broadcast messages carry a strictly increasing `seq` (consecutive, no gaps) and are kept in a buffer of 5,000.
Direct replies (`result`, `pong`, `territory_enter`, `jail`, `release`) have no `seq`.

| `t` | Meaning |
|---|---|
| `snapshot` | Whole picture: every place (name, owner, tier, **game** x/z), nations, wars, alliances, vassals. `reset:true` means a new world replaced the old one: discard your state. |
| `world_event` | Something happened: `day, type, category, text, a?, b?, faction?, site?`. Espionage and presence events are never sent. |
| `territory` | A place changed hands: `site{id,name,tier,x,z}`, `owner{id,name}\|null`. |
| `relations` | `a, b, status` where status is `war`, `peace`, `allied`, `neutral`, `vassal` (`a` is the lord) or `free`. |
| `army` | `op:"raised"` (`id, faction, troops, site`) or `op:"gone"`. |
| `territory_enter` | Reply to `positions`: the player entered a place; includes `owner`, `relation` (`own/ally/enemy/vassal/neutral/unclaimed`) and the owner's `laws`. |
| `jail` / `release` | A player was jailed by the law system (`uid, until, offence`) or freed. |

### Resuming

Remember the last broadcast `seq` you processed **and the `epoch` from your last `ready`**, and send both when
reconnecting. If the epoch is unchanged and nothing was lost you get exactly the missed messages, in order, with no
snapshot. In every other case `ready.gap` is `true` and you get a fresh `snapshot` to rebuild from:

- you missed more than the buffer holds (5,000 messages);
- the strategic server **restarted** (sequence numbers start again from 1, so your number means nothing);
- the world was **replaced** with a new one (the epoch changes and the buffer is cleared).

A resume number is only valid together with its epoch; sending one without it is treated as a gap.

## Players, accounts and presence

Accounts (`uid` → faction and member) are stored in the world save, so a player keeps their place across
restarts. After a restart everyone starts **offline**; each player is online again when their game server
sends `player_join`. A dropped bridge connection puts that server's players offline. Offline is safe for
players: a sleeping ruler's nation takes reduced damage and cannot lose its capital (`docs/DESIGN.md` 10.3).

## Coordinates and calibration

The strategic map is abstract (1000 x 1000). The bridge converts using bounds in **Kenshi units**:
`BRIDGE_MAP=minX,maxX,minZ,maxZ`. Until set, defaults of ±100,000 are used and `map.calibrated` is `false`
(the dashboard says so). To calibrate: stand at the far west, east, north and south edges of the playable
world in-game, note the coordinates, and set the four numbers. Territory notices are only meaningful after that.

## Wiring the plugin (suggested, from reading the KenshiMP sources)

| Plugin event (KenshiMP) | Bridge message |
|---|---|
| `S2C_PlayerJoined` / handshake accepted | `player_join` |
| `S2C_PlayerLeft` / disconnect | `player_leave` |
| player position updates (20 Hz) | `positions`, batched, **at most ~1 per second** |
| `S2C_CombatDeath` of a player | `kill` |
| in-game theft/assault the plugin can detect | `crime` |
| in-game menu actions | `command` |

| Bridge message | Suggested effect in the game |
|---|---|
| `relations` | Set faction relations through the sync layer's `FactionRelation` message |
| `territory` / `territory_enter` | Banners, map colours, per-place faction ownership |
| `jail` / `release` | Move the player to a cell and back |
| `world_event` | Chat or notification feed |
| `army` | Spawn or remove the garrison NPCs for that army |

The sync layer's own limits are described in `docs/DESIGN.md` section 11; they apply to anything this plugin adds.

## Security model

- The bridge accepts only holders of the shared key. Binding to `127.0.0.1` (the default) exposes nothing;
  to reach it from another machine bind it to a private-network address (such as a Tailscale one), never `0.0.0.0` on a public host.
- A game server holding the key is **trusted** to report player identity truthfully: it can act as any player
  that joined through it. Treat the key like a password and rotate it by deleting `data/bridge.key` and restarting.
- Input is validated and bounded everywhere (lengths, numeric ranges, field allow-lists, line size, rates).
- Secrets and espionage stay on the strategic side. Nothing about hidden intelligence crosses the bridge.

## Tools and tests

- `node tools/bridge-client.js --key-file data/bridge.key` : a scripted fake game server that joins players, walks them and prints the stream.
- `clients/cpp/aow_bridge.hpp` and `bridge_demo.cpp`: a header-only C++17 client (own SHA-256/HMAC, needs nlohmann/json).
  `g++ -std=c++17 -I<json include> -Iclients/cpp clients/cpp/bridge_demo.cpp -o bridge_demo && ./bridge_demo --selftest`
- `npm test` runs the bridge tests (`test/bridge.test.js`) and the C++ interoperability tests (`test/cpp-interop.test.js`, skipped without `g++`).

## Not done yet

The Kenshi plugin itself; calibration against the real map; spawning garrison NPCs in-game; a way for a
player-led nation to approve recruits; several game servers sharing one world; TLS (use a private network instead).
