# Persistence and an always-on world for Art Of War Online

Scope: what the KenshiMP game server (C++, patched) and the Node strategic server save today; crash safety; supervision on the shared Linux VM; the client plugin's Kenshi saves; good practice from other persistent-world games; and a concrete design.

Repository root for all paths: `/home/gabriel/art-of-war-kenshi/.claude/worktrees/kenshi-client-integration`. Local facts observed read-only on 2026-12-10 (no server was started, stopped or changed).

## Q1. What does each server persist today, how often, where, in which format, how atomically, and with what backups?

### Takeaway
The strategic server is the real persistent world. It writes one ~3.7 MB JSON snapshot of the whole simulation every 30 s, on SIGINT/SIGTERM and on demand, through temp file plus rename, but with no fsync and no backup rotation. In the AOW build, the game server deliberately persists almost nothing: it saves every 60 s only while entities exist, and on load it throws the entities away. Player characters, positions and inventories live only in each player's local Kenshi save.

### Cited Findings
**Game server (KenshiMP.Server, built with `make V=aow AOW=1`, which defines `AOW_BRIDGE`)**
- `AOW=1` adds `-DAOW_BRIDGE` to the build — `loadtest/Makefile:11`; play.sh tells the developer to build with `AOW=1` — `loadtest/tools/play.sh:3,10`.
- Autosave interval is hard-coded to 60 s. `Start()` sets `m_autoSaveInterval = 60.f` and ignores any config value, despite the comment "from config" — `loadtest/src/KenshiMP.Server/server.cpp:105-106`, `server.h:189-191`; main.cpp logs "Auto-save: every 60 seconds" — `main.cpp:76`.
- The autosave runs only if `!m_entities.empty()`, so nothing is written while nobody is online — `server.cpp:246-251`. Observed: `loadtest/run/play/world.kmpsave` was last modified Dec 10 12:57, while `game.log` was still being written at 20:07 — local `ls -la`.
- The server also saves on clean shutdown. SIGINT and SIGTERM only set an atomic flag (`main.cpp:15-21,57-59`); the loop exits and calls `server.SaveWorld()` (`main.cpp:121-136`). There is also a console `save` command (`main.cpp:99-100`), but play.sh feeds stdin from `/dev/null` (`play.sh:41-42`), so the console is unusable in production.
- The save file is `world.kmpsave` in `loadtest/run/play/` (`server.json` `"savePath": "world.kmpsave"` — `loadtest/run/play/server.json:1`); the default is `kenshi_mp_world.json` (`server.cpp:1679-1680`). Observed size: 873 bytes.
- Format: pretty-printed JSON (`j.dump(2)`), `version: 2`. It holds `timeOfDay`, `weather`, an `entities[]` array (id, type, owner, templateId, factionId, position, rotation, alive, 7 health values, templateName, 14 equipment ids) and a `players` map from name to entity ids — `loadtest/src/KenshiMP.Server/world_persistence.cpp:31-73`.
- Write: the server writes `path + ".tmp"`, calls `ofstream::flush()`, closes the file, then renames. On Linux, `MoveFileExA` is shimmed to `std::rename`, and `MOVEFILE_WRITE_THROUGH` is defined as `0`. The Windows "write through" guarantee is therefore lost, and the server never calls `fsync`/`fdatasync` on the file or on the directory — `world_persistence.cpp:15-22,75-100`. The patch introduces this shim — `loadtest/patches/linux-loadtest.patch:464-482`.
- Backups: none. A `.bak` file exists only inside the rename-failure fallback, and that path deletes it again on success — `world_persistence.cpp:104-121`.
- The save runs synchronously on the tick thread under `m_mutex` (`server.cpp:1674-1700`; tick loop `main.cpp:121-131`).
- Load: entities with `owner != 0` are skipped ("each client re-sends its own squad on connect") — `world_persistence.cpp:154-156`. In the AOW build, `LoadWorld()` then clears **all** entities and saved players — `server.cpp:1659-1666` (patch `linux-loadtest.patch:333`). Only `timeOfDay`, `weather` and `nextEntityId` survive a restart.
- On disconnect, the AOW build erases the player's entities and broadcasts despawns. The original KenshiMP "preserve for reconnection" path (`SavedPlayer`) therefore finds nothing to keep — `server.cpp:286-317` (patch `linux-loadtest.patch:150`). Reconnect would reclaim saved entities by name (`server.cpp:658-672`), but in AOW mode that list is always empty.
- On a season change, play.sh moves `world.kmpsave` to `archive/world-<season>.kmpsave` — `loadtest/tools/play.sh:37-40`.

**Strategic server (Node, `strategic-server/src`)**
- The save file is `strategic-server/data/world.json` (or `$DATA_DIR/world.json`) — `strategic-server/src/server.js:20`. Observed size: 3,669,368 bytes, modified 20:07, so it is current.
- It autosaves every `AUTOSAVE_MS`, default 30,000 ms — `server.js:115`. It also saves on SIGINT/SIGTERM and then exits — `server.js:116` — and on `POST /api/save` (local origin only) — `server.js:173-176`. At season end, the world is archived to `data/archive/season-<n>-<id>.json` before the new season starts — `server.js:69-79`.
- Format: one JSON document `{version: 1, rngState, world}`. Maps and Sets are encoded as `{__map}`/`{__set}`. Caches (`_dist`, `_mods`), live sessions and the derived `bySite` index are dropped. The RNG state is saved, so a restored world continues deterministically — `strategic-server/src/persist.js:1-20`. `migrate()` fills fields that older saves lack — `persist.js:32-45`.
- Saved top-level keys (observed): seed, size, tick, sites, factions, squads, wars, alliances, truces, events, stats, history, seq, chronicle, bots, routes, vassals, **accounts**, armies, bounties, botQueue, era, messengers, plots, trade, plus the id counters. Each account keeps `uid, name, faction, member, site, pos{x,z}, online` (local inspection of `data/world.json`; shape at `strategic-server/src/players.js:35`).
- Write: `writeFileSync(tmp)` then `renameSync(tmp, file)`, with no fsync of the file or the directory and no rotation — `persist.js:47-54`.
- Serialization and the write are synchronous and run on the same event loop as the 250 ms simulation/bridge tick — `server.js:102-113,115`.
- A corrupt save is renamed to `world.json.corrupt-<ts>` and **a fresh world is started** — `server.js:23-28`. Nothing tries an older copy.
- After a resume, every account is marked offline (`server.js:35`; `bridge.js:94-96`).

**Operational backups**
- `~/aow-restart` copies `strategic-server/data/world.json` and `loadtest/run/play/world.kmpsave` to `~/aow-backups/<UTC timestamp>/{before,stopped}/`, only when the restart script is run manually — `/home/gabriel/aow-restart:5-11`. Observed: 3 backup directories, 12 MB, no pruning.

### Inferences
- "Player positions remembered after log-off" works today only through two stores. The player's own Kenshi save holds exact positions and inventory. The strategic `accounts[].pos` holds a coarse x/z. The game server holds nothing about offline players, so other players cannot see them while they are away, by design: AOW removed the KenshiMP ghost-squad behaviour because it duplicated squads.
- Because the game server saves only when entities exist, time of day and weather can be up to the full idle period stale after a crash in an empty world. This is harmless but surprising.
- Snapshotting a 3.7 MB JSON every 30 s is about 10.6 GB of writes per day: 3.67 MB × 2,880 saves. That is trivial for the SSD but not free. Each save also blocks the Node event loop for the duration of `JSON.stringify` plus the write. That duration was not measured, so it is listed as a gap.

### Gaps
- The event-loop pause per strategic save was not measured, because no server could be run. Measure it with a timing log around `saveToFile`.
- I did not check whether the game server's `ServerConfig` has an autosave field that `Start()` overrides; only `server.cpp:105-106` was read.

## Q2. What happens on a crash or power loss? Is there a write-ahead journal?

### Takeaway
A process crash loses at most about 30 s of the strategic world and about 60 s of game-server time/weather; the temp-plus-rename pattern prevents half-written files. Power loss or a VM hard reset is weaker. Neither server fsyncs, the filesystem is ext4 with `commit=30`, and there is no journal or backup ring, so the recent saves can all be lost together. A corrupt strategic save silently starts a new world. Only the client trade "handover" has a real write-ahead journal.

### Cited Findings
- On this host, `/home/gabriel` is ext4 mounted `rw,relatime,discard,errors=remount-ro,commit=30` (local `findmnt`). The ext4 default is `commit=5`: "This setting limits the maximum age of the running transaction to 'nrsec' seconds… The default value is 5 seconds" — [Linux kernel ext4 docs](https://docs.kernel.org/admin-guide/ext4.html).
- ext4 `auto_da_alloc` (on by default) detects replace-via-rename. "the data blocks of the new file are forced to disk before the rename() operation is committed", which avoids zero-length files after a crash. It does not replace `fsync()`, and the rename itself is only durable once the journal commits — [kernel ext4 docs](https://docs.kernel.org/admin-guide/ext4.html).
- The game server never fsyncs on Linux; `MOVEFILE_WRITE_THROUGH` is `#define`d to 0 — `world_persistence.cpp:17-20`. The strategic server never fsyncs either — `persist.js:47-54`.
- Strategic: an unreadable save leads to rename to `.corrupt-<ts>` and a fresh world — `server.js:23-28`. There is no `uncaughtException`/`unhandledRejection` handler; only SIGINT and SIGTERM trigger a final save — `server.js:116`.
- Game server: SIGINT and SIGTERM trigger a final save (`main.cpp:57-59,134-136`). A crash (SIGSEGV/abort) gets no final save; the last autosave stands.
- Client handover: this is a proper journaled transaction. A journal file `<home>/<save>.json` moves through the states begun, ready, applied/undone, and finished. Staged `old`/`new` copies let `mend()` resume or undo after a crash, and the last ten transactions are kept — `client/battlemap/src/handover.hpp:1-3,33-81`. Its file writes use temp plus rename (`.aow`), also without fsync — `client/battlemap/src/save.hpp:238-240`.

### Inferences
- Worst case on power loss: with `commit=30` and no fsync, the rename of the most recent snapshot or snapshots may not be on disk. Because `auto_da_alloc` orders the data before the rename, the file should be either the old snapshot or the new one, not garbage. The loss window is therefore about 30-60 s plus the commit interval, not corruption. If corruption does happen, for example from an ENOSPC-truncated write or a bug that writes bad JSON, the current code starts a new world. That is the most dangerous gap, because one bad file wipes the season.
- No write-ahead journal exists for the strategic world. Events that cannot be re-derived, such as trades, account creation and Discord-bot purchases, are lost if they happen between the last snapshot and a crash. Simulation state can be re-simulated; player transactions cannot.

### Gaps
- I could not verify the exact behaviour of a hard reset on this VM's virtual disk (the hypervisor's cache mode is unknown and cannot be checked without root).

## Q3. How should the servers be supervised so they restart on their own? systemd user units with linger, pm2, or tmux, and health checks.

### Takeaway
Today nothing restarts a crashed server. play.sh exits when any child dies, except for the season-end code 75, and tmux does not survive a reboot. The host's polkit policy lets gabriel enable linger without sudo. That makes systemd user units with `Restart=always` the strongest option, starting at boot and with no root needed. Because this is a shared host whose rules only explicitly mention gabriel's own pm2, enabling linger should be agreed with the host admin first. pm2 is the fallback: it restarts on crash but cannot start at boot without sudo, except through `crontab @reboot pm2 resurrect`.

### Cited Findings
**Current supervision**
- `loadtest/tools/play.sh` starts the strategic server, then the game server, then waits with `wait -n`. If any child exits with a code other than 75, it prints "a server stopped" and `exit 1`, and the EXIT trap kills the other server — `play.sh:30-34,42,46-49`. It restarts only after a season ends (code 75) — `play.sh:48-49`.
- `~/aow-play` execs play.sh — `/home/gabriel/aow-play`. `~/aow-restart` stops the tmux sessions `bots` and `aow` with Ctrl-C, waits up to 20 s, backs up the saves, starts `aow` again, and uses `GET :4043/v1/season` as its readiness check — `/home/gabriel/aow-restart:7-16`.
- Observed tmux sessions: `0`, `aow` and `bots`, created Dec 8.

**Host constraints (observed)**
- systemd user manager: `systemctl --user` reports `running`. `loginctl show-user gabriel -p Linger` returns `Linger=no`, and there is no `~/.config/systemd/user` directory.
- The polkit action `org.freedesktop.login1.set-self-linger` has `allow_any=yes`, `allow_inactive=yes` and `allow_active=yes` in `/usr/share/polkit-1/actions/org.freedesktop.login1.policy`. The file was read locally; local overrides were not checked because /etc is off-limits.
- pm2 7.1.4 is installed at `~/.local/bin/pm2`; gabriel's pm2 runs `idle-bot` and `kenshi-download`, and `~/.pm2/dump.pm2` exists. gabriel has no crontab, but the `crontab` command is available.
- Rule from `~/.claude/CLAUDE.md`: no sudo; own pm2 only; ports 4000-4099. The game's UDP port 27800 lies outside that range, which is worth flagging separately.

**Reference documentation**
- linger: "If enabled for a specific user, a user manager is spawned for the user at boot and kept around after logouts" — [loginctl(1)](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html).
- systemd.service: `Restart=` takes `no` (default), `on-failure` or `always`; `RestartSec=` defaults to 100 ms; `RestartSteps=` and `RestartMaxDelaySec=` give exponential back-off. `WatchdogSec=` requires the service to call `sd_notify("WATCHDOG=1")` regularly, or it is killed with SIGABRT. `TimeoutStopSec=` sets how long to wait before SIGKILL. `KillSignal=` defaults to SIGTERM. `Type=notify` waits for `READY=1` — [systemd.service(5)](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html).
- pm2 startup: `pm2 startup` prints a command that must be run with `sudo` to install a boot service. `pm2 save` stores the process list and `pm2 resurrect` restores it — [PM2 startup docs](https://pm2.keymetrics.io/docs/usage/startup/).
- pm2 restart strategies: `exp_backoff_restart_delay` multiplies the delay by 1.5 per restart up to 15,000 ms and resets after 30 s of stability; there are also `restart_delay` and `cron_restart` — [PM2 restart strategies](https://pm2.keymetrics.io/docs/usage/restart-strategies/).
- Valheim's official guide says to stop the server with Ctrl+C in its window, because closing the window may leave the server running — [Valheim dedicated server guide](https://valheimgame.com/support/a-guide-to-dedicated-servers/). This is the same SIGINT-then-save pattern both AOW servers implement.

### Inferences
**Comparison**

| | tmux and play.sh (today) | pm2 (own) | systemd user units with linger |
|---|---|---|---|
| Restart on crash | No (play.sh exits) | Yes, with exp. back-off | Yes: `Restart=always`, `RestartSteps` |
| Start at VM boot | No | Only via `crontab @reboot pm2 resurrect` (no sudo) | Yes, once linger is on |
| Graceful stop with save | Ctrl-C sends SIGINT | SIGINT, then `kill_timeout` (default not verified) | SIGTERM, then `TimeoutStopSec` |
| Liveness watchdog | None | None built in (memory-based restart only) | `WatchdogSec` plus `sd_notify`, or a timer-driven health probe |
| Logs | Files rewritten at each start, unbounded | pm2 logs, needs pm2-logrotate | journald, rotated |
| Allowed by host rules | Yes | Yes, explicitly | Not forbidden; check with admin |

- Recommendation: split play.sh into two independent supervised processes, `aow-strategic` and `aow-game`, plus the bots. The game server already reconnects to the bridge, and the strategic server marks everyone offline on resume, so they do not need to share fate. The season wipe (exit 75) becomes just another restart. The `world.kmpsave` archiving step moves to an `ExecStartPre=` or a pm2 pre-start wrapper.
- systemd user unit sketch (after `loginctl enable-linger gabriel`, with admin consent):
  `Restart=always`, `RestartSec=5`, `RestartSteps=5`, `RestartMaxDelaySec=120`, `KillSignal=SIGINT`, `TimeoutStopSec=60`, `ExecStartPre=` a backup-snapshot script, and `StartLimitIntervalSec=0` so systemd never gives up.
- Health checks:
  - Strategic: a systemd timer or pm2 cron runs every 60 s and probes `GET 127.0.0.1:4043/v1/season`, which already exists and is used by aow-restart. It also probes a new `/healthz` that reports `savedAt`/`saveError` from `meta()` (`server.js:86`). The process is restarted if the save is older than 3 intervals or the probe fails 3 times.
  - Game server: it has no HTTP endpoint. Options: (a) a small watchdog thread calling `sd_notify("WATCHDOG=1")` from the tick loop, which catches deadlocks (main.cpp already documents a past deadlock, `main.cpp:17-18`); (b) a log-heartbeat check; or (c) bridge status reported by the strategic server.
- If linger is refused, the pm2 route uses `exp_backoff_restart_delay: 1000`, `kill_timeout: 60000`, `pm2 save`, and a user crontab line `@reboot ~/.local/bin/pm2 resurrect`. That restores autostart without sudo.

### Gaps
- I did not verify pm2's `kill_timeout` default from the docs; the page fetched did not cover it.
- I cannot see /etc polkit rule overrides (off-limits), so linger may still be blocked locally. The developer should simply try `loginctl enable-linger` after the admin agrees.
- The 27800/UDP game port is outside the 4000-4099 range the host rules allow. That needs clarification from the admin; it is not a persistence issue.

## Q4. What should the client side do? Kenshi's own autosave, a plugin save every 3 minutes, and silent saves without stutter.

### Takeaway
The plugin already drives Kenshi's own SaveManager. It saves 60 s after entering the world, then every 600 s, skips while land is loading, and retries 60 s after a failed save. Moving to 3 minutes is a one-constant change (`SAVE_EVERY = 180`). "Silent" is limited by Kenshi itself: its save is synchronous, so the plugin can only choose good moments, not make the save free. Kenshi has no Steam Cloud, so player-data sync must go through the AOW server or a third-party cloud folder.

### Cited Findings
- Constants: `SAVE_EVERY = 600, FIRST_SAVE = 60, GO_ON = 6` (seconds) — `client/battlemap/src/plugin.cpp:75`.
- Scheduling:
  - `g_saveDue = now + FIRST_SAVE` on entering the world (`plugin.cpp:103`).
  - A save task is queued when `now >= g_saveDue` and no handover is running (`plugin.cpp:111`). It is deferred while the zone loader `phase` is non-zero ("land is still loading") (`plugin.cpp:110-112`), and never right after the character editor (`plugin.cpp:113`).
  - After success, `g_saveDue = now + SAVE_EVERY` (`plugin.cpp:117`). After 30 s without success, the plugin logs "could not save now" and retries in 60 s (`plugin.cpp:120`).
  - A manual save button sets `g_saveDue = now` (`plugin.cpp:190`).
- The save calls Kenshi's own SaveManager save function `(manager, name, false)` from the thread where Kenshi handles the quick-save key — `plugin.cpp:88-93,96`. The meaning of the `bool` argument is not documented in the code.
- Save search locations include `save/` and `%LOCALAPPDATA%\kenshi\save`, plus the SaveManager paths read at runtime; a save is identified by `<name>\quick.save` — `plugin.cpp:126-130`. PCGamingWiki also gives `%LOCALAPPDATA%\Kenshi\save` as the Windows save folder, as summarised by search — [PCGamingWiki mirror via search](https://gamecytus.netlify.app/host-https-www.pcgamingwiki.com/wiki/Kenshi).
- Steam Cloud: Steam community posts say Kenshi does not have Steam Cloud enabled, "the save files become too large". A cloud entry that appears is "not saves", and players back up manually with Google or Microsoft cloud services. These are user claims, not a developer statement — [Steam discussion 1](https://steamcommunity.com/app/233860/discussions/0/5796736234849629372), [Steam discussion 2](https://steamcommunity.com/app/233860/discussions/9/5711105714146407346), [itch.io post](https://itch.io/post/12679180).
- The handover already rewrites save files transactionally and keeps the last ten old copies — `handover.hpp:1-3,78-80`. This is a model for save rotation on the client.

### Inferences
- **3-minute autosave**: set `SAVE_EVERY = 180`. Consider keeping `FIRST_SAVE = 60`. Add jitter of about ±20 s so that 16 clients do not all save in the same second; this matters little for the server, but it avoids synchronized stutter in shared fights.
- **Silent saves**: Kenshi's save serializes the whole world on its game thread, so a hitch is unavoidable, and its length grows with save size. To minimize the visible effect:
  1. Never save during combat, while the player's squad is moving fast, or while zones are loading. Loading is already handled; a combat check is still needed.
  2. If a "save due" moment is bad, slide the save forward up to `SAVE_EVERY` rather than dropping it. This mirrors the Valheim community mod that delays saves during combat ([Thunderstore UnifiedAutoSaveInterval](https://thunderstore.io/c/valheim/p/Daishi11/UnifiedAutoSaveInterval/), seen in search results only).
  3. Suppress any on-screen "saving" notification the plugin adds; keep only the existing `savedAgo` indicator in the Battle Map UI.
  4. Do any post-save work the plugin owns (copying to a backup ring, compressing, uploading) on a background thread after Kenshi returns, never on the game thread.
- **Rotation on the client**: before each plugin save, copy the previous `<save>` folder to `<save>.aow-1..N` (for example N = 5, which is 15 minutes of history) on a background thread. Kenshi overwrites its save in place, so a crash during Kenshi's own write could otherwise leave the only copy damaged. This is an inference: Kenshi's internal write strategy is unverified.
- **Save on log-off**: trigger a save when the player chooses the plugin's disconnect or quit action, and when the bridge reports a disconnect while in the world. An Alt-F4 or crash cannot be saved, so the 3-minute ring is the safety net.
- **Kenshi's own autosave**: if a native autosave option exists, leave it as is or turn it off so it does not double up with the plugin's 3-minute saves; see Gaps.
- **Steam Cloud**: a mod cannot enable Steam Auto-Cloud for Kenshi (app 233860). Steam Cloud quotas and paths are configured by the game's publisher in Steamworks. This is an inference from how Steam Cloud works; the Steamworks page was not fetched. Realistic options:
  - (a) Server-side backup: after each successful save, the plugin compresses the save and uploads it to the strategic server, which already authenticates accounts. The server keeps the last N per account, and the plugin offers "restore from server" in the lobby. This gives cross-PC continuity and crash recovery under AOW's control.
  - (b) Document that players can place the Kenshi save folder in OneDrive or Google Drive.
  - (c) Sync only the small AOW identity and config files, for example through the strategic account, not the full saves.

### Gaps
- Kenshi's native autosave options (whether they exist, their interval and slot count) could not be verified: the Kenshi wiki Options page returned HTTP 402 and the search found nothing authoritative. Check the in-game Options screen.
- Typical Kenshi save size and save duration (the length of the stutter) were not found in a reliable source. Measure them on a real client: time from `give(Save)` until `order(m)` returns to 0.
- The meaning of the third `bool` argument to Kenshi's save function (`plugin.cpp:92`) is unknown, and it might select a lighter save mode.
- The Steamworks Cloud documentation was not fetched, so the claim that only the publisher can enable cloud saves is an inference.

## Q5. What is good practice for persistent-world games (MMO shards, Minecraft, Valheim)? Snapshot frequency against I/O cost, incremental saves, save-on-logout.

### Takeaway
Dedicated survival servers use infrequent full snapshots (Valheim saves every 30 min by default) plus a rotating set of backups at growing intervals. Minecraft saves incrementally (dirty chunks are flushed over time) and offers `save-all flush` and `save-off` for consistent backups. Databases solve the "lose nothing between snapshots" problem with a write-ahead log (SQLite WAL). For AOW, the right combination is a frequent snapshot, which is cheap at 3.7 MB, a small durable journal for player transactions, and a backup ring at growing intervals.

### Cited Findings
- Valheim dedicated server: `-saveinterval`, "Default is 30 minutes (1800 seconds)". `-backups 4` sets how many automatic backups are kept: "one backup that is 2 hours old, and 3 backups that are 12 hours apart". `-backupshort 7200` and `-backuplong 43200` set the intervals. `-savedir` overrides the save path — [Valheim official guide](https://valheimgame.com/support/a-guide-to-dedicated-servers/).
- Minecraft Java: `save-all` "Saves player data immediately. Marks all chunks as needing to be saved. They get saved over time". `save-all flush` saves everything "immediately, freezing the server for a short time". `save-off` "Disables the server writing to the level files (except player, advancement, stat files)… All level changes are temporarily queued" — [Minecraft Wiki, Commands/save](https://minecraft.wiki/w/Commands/save). The usual backup script runs `save-off`, then `save-all flush`, copies the world, then runs `save-on`. A Mojang bug report says `save-off` does not reliably stop autosaves (summarised by search; not fetched) — [MC-217729](https://bugs.mojang.com/browse/MC-217729).
- Minecraft `sync-chunk-writes` trades safety for I/O performance. Turning it off is reported to fix lag, at some corruption risk. These are community sources of mixed reliability — [PaperMC server.properties](https://docs.papermc.io/paper/reference/server-properties), [MC-177542](https://bugs.mojang.com/browse/MC-177542).
- The default Minecraft autosave interval could not be confirmed. The page fetched does not state it, and search sources conflict (some say 5 minutes, in Bukkit-family config).
- SQLite WAL: "WAL is significantly faster in most scenarios… readers do not block writers… uses many fewer fsync()". With `synchronous=FULL`, the WAL is synced on every commit. With `synchronous=NORMAL`, "transactions are no longer durable and might rollback following a power failure", but the database stays consistent. The default auto-checkpoint runs at 1000 pages (about 4 MB) — [SQLite WAL](https://www.sqlite.org/wal.html).

### Inferences
- The general pattern is: snapshot plus log, with recovery done by loading the snapshot and replaying the log. MMO shards usually persist characters on change or log-off and on a timer, in a database, and only simulation-heavy world state is snapshotted. This is general industry knowledge; no source was fetched specifically for MMO shards.
- Snapshot frequency against I/O for AOW:

  | Interval | Writes per day | Volume per day |
  |---|---|---|
  | 30 s (current) | 2,880 | ≈10.6 GB |
  | 60 s | 1,440 | ≈5.3 GB |
  | 180 s | 480 | ≈1.8 GB |

  All of these are fine for the disk. The real cost is the synchronous event-loop pause, which grows as the world JSON grows over a 63-day season. Keeping 30-60 s is reasonable if the pause stays under about 50 ms. Otherwise, serialize in a `worker_thread` from a structured clone, or move to incremental saves.
- Incremental saves: AOW's strategic world fits the "dirty-set" pattern used by Minecraft chunks. Accounts, trades and factions change rarely; the simulation (`sites`, `squads`, `events`, `history`) changes every tick. Splitting persistence into (a) a small, durable, per-change store for player-owned records and (b) a periodic full snapshot of the simulation gives most of the benefit without rewriting the simulation.
- Save-on-logout is standard (Minecraft writes player data immediately in `save-all`). In AOW it maps to: when the bridge sees a player leave, write that account record (last pos, site, online=false) durably at once, and have the client save its Kenshi game at the same moment.

### Gaps
- No primary source on MMO shard persistence (for example, a postmortem from a specific game) was fetched; the MMO statements above are general knowledge, flagged as such.

## Q6. Recommended concrete design

### Takeaway
Make the strategic server the durable heart of the world: crash-safe snapshots with fsync, a backup ring with fallback on load, and a journal for player transactions. Keep the game server stateless apart from time and weather. Supervise each process separately with auto-restart, boot start and health checks. On the client, save every 3 minutes at quiet moments, keep a local ring and an optional upload of saves to the server.

### Cited Findings
- All code references are in Q1-Q4. Reference behaviour comes from [Valheim guide](https://valheimgame.com/support/a-guide-to-dedicated-servers/), [Minecraft Wiki](https://minecraft.wiki/w/Commands/save), [SQLite WAL](https://www.sqlite.org/wal.html), [systemd.service](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html), [loginctl](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html), [PM2 restart strategies](https://pm2.keymetrics.io/docs/usage/restart-strategies/) and [kernel ext4](https://docs.kernel.org/admin-guide/ext4.html).

### Inferences
**A. Strategic server (`strategic-server/src/persist.js`, `server.js`)**
1. Durable atomic write. Write `world.json.tmp` with `fs.openSync`, `writeSync`, then `fs.fsyncSync(fd)` and close. Then `renameSync`, then open the directory and `fsyncSync(dirfd)`. This closes the `commit=30` window. Cost: one fsync per save, negligible at 30-180 s.
2. Backup ring with growing intervals, Valheim style. After a successful save, hard-link or copy into `data/backups/`. Keep the last 10 rolling saves, the last 24 hourly and the last 14 daily; prune older files. The ring also covers bugs that write valid but wrong state, not just crashes.
3. Fallback on load. Replace "corrupt means fresh world" (`server.js:23-28`) with: try `world.json`, then the newest backups in order. Start fresh only if `FRESH=1`. Log loudly which file was used. Never silently start a new season.
4. Transaction journal, a WAL in spirit. Append one JSON line per player-relevant, non-re-derivable change to `data/journal.jsonl`, with `fsync` per append or batched per tick: account create and link, trade and handover begin/finish, caravan purchases, bounty payouts, faction joins, log-off position. Each snapshot records the journal `seq` it includes. On start, load the snapshot and replay journal lines with a higher `seq`, then truncate the journal after the next snapshot.
   - Alternative: put accounts, trades and the journal in SQLite (`journal_mode=WAL`, `synchronous=FULL` for money and items, `NORMAL` elsewhere) and keep the simulation as a JSON snapshot. A Node SQLite driver would be a new dependency, so this is a larger change.
5. Snapshot cadence: keep 30-60 s, or use 180 s if the developer wants a single "3 minutes" rule; with the journal, the interval no longer bounds player-data loss. Measure the `saveToFile` pause. If it exceeds about 50 ms, move serialization off the tick (worker thread) or split out the hot collections.
6. Save on more exit paths: `process.on('uncaughtException')` should save to a separate `world.crash.json` (never over the good file, since state may be inconsistent), then exit non-zero so the supervisor restarts the process.
7. Health: expose `/healthz` on the map API port returning `{savedAt, saveError, tick, uptime}`; `meta()` already has these fields (`server.js:86`).

**B. Game server (`loadtest/src/KenshiMP.Server`; changes go through `loadtest/patches/linux-loadtest.patch`)**
1. Read `autoSaveInterval` from `server.json` instead of hard-coding 60 s (`server.cpp:105-106`), and drop the `!m_entities.empty()` condition (`server.cpp:248`) so time and weather are saved in an empty world too.
2. On Linux, add `fsync(fd)` on the temp file and on the directory, so `MOVEFILE_WRITE_THROUGH` is honoured (`world_persistence.cpp:17-20,79-100`).
3. Keep AOW's "clients are authoritative for their own squads" model (`world_persistence.cpp:154-156`, `server.cpp:286-299,1664-1666`). Player positions and items persist in the client save plus the strategic `accounts[].pos`; the game server needs no player store.
   - Optional feature: offline players shown as static "camp" markers come from the strategic map (`/v1` map API), not as game-server entities. This avoids reviving the duplicate-squad bug the patch fixed.
4. Log hygiene for an always-on process. `KenshiOnline_Server.log` and `game.log` duplicate each other (both about 5.8 MB after 2 days; `basic_file_sink` is opened with truncate=true at `main.cpp:33`). Use a rotating sink or journald.
5. Add a deadlock watchdog: an `sd_notify` WATCHDOG ping from the tick loop, or a heartbeat file. The code already records one past deadlock (`main.cpp:17-18`).

**C. Supervision**
1. Replace "play.sh in tmux" with three supervised units: `aow-strategic`, `aow-game` (with an `ExecStartPre=` doing the season-archive step from `play.sh:37-40`), and `aow-bots`/caravan.
2. Preferred: systemd user units with `loginctl enable-linger gabriel`, which polkit on this host allows without sudo; confirm with the admin first. Settings: `Restart=always`, back-off via `RestartSteps`, `KillSignal=SIGINT`, `TimeoutStopSec=60`, and a 60 s health timer. Season wipe exit code 75 becomes an ordinary restart.
3. Fallback that fits the host rules exactly: own pm2 with `exp_backoff_restart_delay`, a long `kill_timeout`, `pm2 save`, and `crontab @reboot ~/.local/bin/pm2 resurrect`, plus a pm2 cron job or small health-probe process.
4. Keep `~/aow-restart`'s pre-restart copy, but let the in-process backup ring be the primary recovery source. Add pruning to `~/aow-backups`.
5. Off-VM copy: a nightly `rsync` or upload of `data/backups/daily` to another machine. A VM disk loss is the one failure the in-place ring cannot survive.

**D. Client plugin (`client/battlemap/src/plugin.cpp`)**
1. `SAVE_EVERY = 180`, with ±20 s jitter. Postpone during combat and loading, sliding the deadline rather than skipping.
2. Before each plugin save, rotate `<save>` to `<save>.aow-1..5` on a background thread. Reuse `spill`/`swapIn` and the handover's "keep last ten" logic (`handover.hpp:78-80`).
3. Save on disconnect, quit to menu, and plugin "leave" actions. When the bridge reports the player leaving, the strategic server journals the account's last `pos`/`site`.
4. "Steam Cloud" for players: Kenshi has no Steam Cloud, so offer server-side save backup instead. After a save, upload a zipped copy of the player's save to the strategic server, keyed by account, keeping the last 3-5. The plugin's lobby offers "restore my last save". Also document manual OneDrive or Google Drive syncing of `%LOCALAPPDATA%\kenshi\save` for players who prefer it.

**E. Recovery runbook after an accidental shutdown**
The supervisor restarts both processes. The strategic server loads `world.json`, falls back to the newest valid backup if needed, then replays `journal.jsonl`. The game server loads time and weather. Players reconnect and the plugin loads their own latest Kenshi save, or the server copy if the local one is missing or corrupt. Expected loss: at most about one simulation snapshot interval of NPC simulation, no journaled player transactions, and at most 3 minutes of each player's local Kenshi progress.

### Gaps
- None of these designs has been prototyped or benchmarked here (read-only task). The cost of `JSON.stringify` per save and Kenshi's save stutter need measuring before choosing final intervals.
- Whether the host admin accepts `enable-linger` on the shared host is unknown.
