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
| `found_faction` | `uid`, `name?`, `x`, `z` | Founds a nation on the nearest unclaimed place; the player rules it. Nobody can declare war on it for 360 days unless it attacks first (`player.faction.protectedDays`). Errors: `already_member`, `no_land`, `name_taken`, `need_position`. |
| `join_faction` | `uid`, `faction` | Joins a **non-player** nation as a member. Errors: `closed` (player-led), `no_such_faction`, `refused` (full). |
| `leave_faction` | `uid` | Leaves. A ruler cannot (`ruler`). |
| `command` | `uid`, `order:{type,…}` | Issues an order as that player (see `docs/DESIGN.md` 10.4/10.5). The result is `{order:{ok,reason?}}`; the permission matrix decides. |
| `crime` | `uid`, `offence` | Reports an offence seen in-game. The nation's police may catch it and punish it by its own law. |
| `kill` | `killer:{uid?\|faction?}`, `victim:{…}` | Scores the war if the two nations are at war; killing a hunted ruler collects the bounty. |

Order types for `command`: `assign_job`, `fire`, `expel`, `jail`, `release`, `promote`, `demote`, `set_law`,
`recruit`, `build`, `reinforce`, `raise_army`, `march_army`, `retreat_army`, `disband_army`, and the orders of
government, intrigue, colonies and units (the tables `IMPERIAL`, `SECRETS`, `COLONIAL` and `UNIT_COMMANDS` in `strategic-server/src`; `DESIGN.md`, 10.8). Order fields are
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

The strategic map is abstract (1000 x 1000). The bridge converts using bounds in **Kenshi units** on the ground plane
(`x` and `z`; `y` is height). Until you measure them it uses a **candidate** and says so (`map.calibrated:false`, also
shown in the dashboard):

- **Candidate:** x and z from -147,456 to +147,456. Source: one Steam community post puts the map's corner at
  (-147456, -147456) and says the units are tenths of a metre, about 29.5 km a side. **No developer source confirms this**,
  so treat it as a hypothesis the next steps will test.

**Calibrating from real play (nobody needs to type coordinates):**

1. Run the game server with the bridge connected. The bridge records every position it is sent.
2. Have one or more players travel to the far edges and corners of the playable world and roam widely. More samples
   and more distinct areas make a better answer; there must be at least 200 samples.
3. From `strategic-server/`, run `node tools/calibrate-map.js`. It reports the observed extent (ignoring the most extreme
   0.5% of samples, so one glitchy teleport cannot stretch the map, plus a 3% margin), how much of that area was actually
   visited, warnings, and whether the **current map is too small** (players went beyond it) or how much of it they used.
4. When it looks right, `node tools/calibrate-map.js --apply`. The new bounds are pushed to every connected game
   server (a `map` message and a fresh `snapshot`) and saved in `data/bridge-map.json`, so they survive restarts.
   `BRIDGE_MAP=minX,maxX,minZ,maxZ` in the environment overrides the saved file.

Other forms: `--set minX,maxX,minZ,maxZ` applies explicit bounds; `--points "x,z;x,z;..."` suggests bounds offline from
coordinates you wrote down; `--url` points at a dashboard other than `http://127.0.0.1:4040`; `--force` applies despite low coverage.

Things to keep in mind: the suggestion is the area players *reached*, which may be smaller than the whole map (oceans,
walls); places outside it still resolve to their nearest place, so this is safe but less precise there. The Kenshi wiki
describes a 64 x 64 grid of zone tiles; if that is right, a world of about 295,000 units would give tiles of about 4,600
units, a useful cross-check once you have measured the extent (unconfirmed).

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

## The game-server module (built and tested on Linux)

`strategic-server/clients/cpp/aow_game_bridge.hpp` is the part a game server embeds. All its network work runs on a
private thread, so **the game loop never blocks on the bridge**: with nothing listening, 60,000 uplink calls cost the
loop under half a second, the outgoing queue is bounded, and `stop()` returns promptly. It reconnects with backoff
(1 s doubling to 30 s), resumes from the last `seq` and `epoch`, and re-announces every online player after a reconnect.

```cpp
aow::GameBridge bridge({ .host = "127.0.0.1", .port = 4042, .gameId = "kenshimp-1", .keyHex = key });
bridge.start();
bridge.playerJoin(uid, name, x, z);  bridge.position(uid, x, z);  bridge.kill(killerUid, victimUid);
bridge.request({{"t","player_state"},{"uid",uid}}, [](const aow::json& reply) { /* runs inside drain() */ });
bridge.drain([&](const aow::json& m) { /* once per tick: relations, territory_enter, jail, world_event, ... */ });
```

`aow_chat.hpp` turns chat such as `!aow law theft jail` into bridge requests and the answers into readable lines.
Players can rule a nation from ordinary game chat; no new UI is needed.

**Type `!aow`, not `/aow`, in the real game.** The KenshiMP client handles every line starting with `/` itself
(`NativeHud::SendChatMessage`) and never sends it, so `/aow` only answers "Unknown command". The server accepts both; bots can use either.

| Chat command | Effect |
|---|---|
| `!aow status` | Who you are in the war layer: faction, rank, justice, jail |
| `!aow found <name>` | Found a nation on the nearest unclaimed land and rule it |
| `!aow join <factionId>` / `!aow leave` | Join a non-player nation as a member / leave |
| `!aow law <offence> <none\|fine\|jail\|banish>` | Rewrite a law (rulers only) |
| `!aow job <id> <job>`, `fire <id>`, `jail <id> [days]`, `expel <id>` | Run your court |
| `!aow promote <id> <rank> [site]`, `demote <id> <rank>` | Staff the realm |
| `!aow build <site> <building>`, `raise <site> [troops]`, `march <army> <site>`, `retreat <army>`, `disband <army>` | Command works and armies |

### The patched dedicated server

`loadtest/patches/linux-loadtest.patch` hooks the KenshiMP dedicated server, all behind `-DAOW_BRIDGE` (off by default,
and with the flag off the server behaves as stock):

| Server event | Bridge |
|---|---|
| handshake accepted / peer disconnects | `player_join` / `player_leave` |
| position updates | `position` (batched; x and z are the ground plane, y is height) |
| `C2S_CombatDeath` | `kill` (victim and killer resolved from their entities' owners) |
| chat starting with `!aow` (or `/aow`) | parsed and answered privately; **never broadcast** |
| downlink `relations` | `S2C_FactionRelation` broadcast (-100 war, +100 allied, +50 vassal, 0 otherwise) |
| downlink `territory_enter`, `jail`, `release` | a private system message to that player |
| downlink `world_event` (war, conquest, upheaval, diplomacy) | `[World] ...` system message, rate limited to ~1 per second |

Build and run it:
```
cd loadtest && tools/fetch-vendor.sh && make V=aow AOW=1 bin/kenshimp-server-aow
AOW_BRIDGE_KEYFILE=../strategic-server/data/bridge.key AOW_BRIDGE_PORT=4042 AOW_GAME_ID=kenshimp-1 \
  bin/kenshimp-server-aow server.json
```
Without `AOW_BRIDGE_KEYFILE` the bridge stays off. `AOW_BRIDGE_HOST` defaults to `127.0.0.1`.

### Playing with a real Kenshi client

Tried under Proton: Kenshi starts, connects, and F1 opens the map. Not yet tried in a real game: choosing a character and entering the world from the Play tab.

1. On the server: `cd loadtest && tools/fetch-vendor.sh && make V=aow AOW=1 MAXP=16 && tools/play.sh`.
2. On the server: `SERVER=<private address>:27800 client/linux/pack.sh` creates `~/kenshi-client` (the published KenshiMP 0.3.3 client, hash-checked and shown as "Art Of War" by `rename.py`, plus an installer).
3. On the gaming PC: copy that folder over and run `bash kenshi-client/install.sh` with Kenshi closed. `install.sh uninstall` undoes it.
   On Windows: `client/windows/build.sh` makes one `ArtOfWarKenshi.exe` from that folder; double click installs or removes. `client/windows/test.sh` tests it under Wine.
   KenshiMP needs Kenshi 1.0.68 and RE_Kenshi runs 1.0.65: with RE_Kenshi installed, add `--norekenshi` to the launch options in Steam.
4. In Kenshi's main menu: ART OF WAR, then JOIN GAME and CONNECT, or the server in SERVER BROWSER. Once connected, the Play screen opens: pick a character and a nation (`docs/BATTLEMAP.md`).
5. Press Enter to chat and type `!aow help`.
6. To see other players without other people: on the server, `loadtest/tools/companions.sh 3`. Once you are in the world and start walking, three bots follow your path.

**More than two players.** The published client is made for two. The server built with `AOW=1` works around it without changing the client:

| What the client does | What the server does | Otherwise |
|---|---|---|
| Registers its characters again at every visit | Removes them when the player leaves | A motionless copy of the squad stays at every visit (measured: 16 instead of 4 after four) |
| Teleports to the first other player unless it is the host | Tells each client that it is the host itself; admin rights are still checked on the server | Nobody would come back where they saved |
| Plays as one of two factions by its number, odd or even | Gives everybody the first, and only even numbers | A saved game could change faction, and every second player would join your own squad |

`tools/e2e-rejoin.sh` and `tools/e2e-companions.sh` test this with bots. **Not known yet:** whether a real client draws the other players. All of them
use the second template, so they look alike and may share a name. The client also picks that template by name among two objects called
"Player 2", a faction and a character, and may pick the wrong one.

Faction relations sent by the server have **no effect in the game yet**: this client version disables its `FactionRelation` hook because the
address it found is the wrong function (`KenshiMP.Core/hooks/faction_hooks.cpp`). Making wars real between in-game factions needs a client change.

`loadtest/tools/e2e-bridge.sh` is the end-to-end test: bots drive the patched game server, which talks to a real strategic
server. It checks founding, joining, refusal of an unauthorised law change, unknown-command handling, territory notices,
that commands are not leaked into public chat, and a **resilience scenario**: the strategic server is killed mid-run and
restarted. Result: the game server never stalls, no player is dropped, the bridge logs `connection lost`, reconnects,
resynchronises from a fresh snapshot (the restart changed the epoch), and every player is re-announced online.

**Limits you should know about.** The player id is derived from the display name, which any player can choose: until real
account ids (such as Steam ids) are available, anyone could claim another player's account name. Strategic nation ids are sent
as KenshiMP faction ids, so the game still needs a table mapping them to real Kenshi factions. `jail` only notifies; moving
the player to a cell is not implemented. `army` messages are ignored (no garrison NPCs are spawned). None of this has run inside
a real Kenshi client; the stock KenshiMP server stands in for the game.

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

Calibration against the real map (see the calibration section); real account ids instead of name-derived ones; mapping strategic
nations to Kenshi factions; moving jailed players and spawning garrison NPCs in-game; a way for a player-led nation to approve
recruits; several game servers sharing one world; TLS (use a private network instead).
