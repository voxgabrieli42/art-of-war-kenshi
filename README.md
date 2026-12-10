# Art Of War Kenshi

A persistent, war-driven world for a Kenshi multiplayer server: nations rise and fall, generals march armies
across a seasonal map, and players join factions as rulers, officers or soldiers. Inspired by Sun Tzu's
*The Art of War* (supply, terrain, intelligence, costly sieges, avoiding needless war).

The design lives in [`docs/DESIGN.md`](docs/DESIGN.md).

## Layout
| Folder | What it is |
|---|---|
| `strategic-server/` | The engine-independent strategic layer: world, factions, hierarchy and law, governments of empires, intrigue, colonies, wars, armies and their units, trade, bounties, espionage, save/resume, plus the live web dashboard. Plain Node, no dependencies. |
| `loadtest/` | A Linux build of the community Kenshi multiplayer server and a bot swarm with a web monitor, used to measure how many players the sync layer can carry. |
| `client/linux/` | Packs and installs the community multiplayer client into a Linux (Steam/Proton) copy of Kenshi; see `docs/BRIDGE.md`. |
| `client/windows/` | The same client as one installer for Windows. |
| `client/battlemap/` | The Battle Map (F1 in the game): live front lines, events and faction power, commanding armies, governing a nation, and the screens that take a player who joins into the world; see `docs/BATTLEMAP.md`. |
| `discord-bot/` | Crimson Caravan, the trade bot for a Discord channel; see `docs/TRADE.md`. |
| `research/` | Read-only clones of the existing Kenshi multiplayer projects and tooling (third-party licences apply; see the design doc). |
| `docs/` | The design document (`DESIGN.md`, with measured findings) the game bridge protocol (`BRIDGE.md`), the in-game map (`BATTLEMAP.md`) and trade between players (`TRADE.md`). |

## Run it
```bash
cd strategic-server
npm test                                  # 160+ tests (needs g++ for the C++ interop tests; they skip without it)
pm2 start ecosystem.config.cjs            # dashboard on http://127.0.0.1:4040 (local only)
node src/cli.js --seed=1 --ticks=2000     # headless simulation, writes SVG maps to out/
```
View it from your own machine through an SSH tunnel: `ssh -L 4040:localhost:4040 <user>@<server>`.
The world autosaves every 30 s to `strategic-server/data/world.json` and resumes on restart. A season lasts 9 weeks; then the world is archived and a new one begins.

Ports used: 4040 (dashboard), 4041 (swarm monitor), 4042 (game bridge, TCP, local by default), 4043 (map and players, TCP), 27800 (game server started by `play.sh`, UDP), 4050 (load-test game server, UDP).

The bridge's shared key is created at `strategic-server/data/bridge.key` (private, git-ignored). Try it with
`node tools/bridge-client.js --key-file data/bridge.key` from `strategic-server/`.
