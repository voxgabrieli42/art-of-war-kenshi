#!/usr/bin/env bash
# Run the whole stack for real Kenshi clients: strategic server + dashboard (local only), the live map the game reads (TCP 4043) and the game server (UDP 27800).
# Ctrl+C stops both; both worlds are saved. Build first: tools/fetch-vendor.sh && make V=aow AOW=1 MAXP=16
# GAME_PORT changes the game port. SPEED is strategic days per second (default 0.1: a day every 10 s; the demo dashboard uses 6).
# The game server and the read-only live map listen on every network interface and check no password: keep them on a private network such as Tailscale.
set -euo pipefail
cd "$(dirname "$0")/.."; L=$PWD; S="$L/../strategic-server"; R="$L/run/play"; GP=${GAME_PORT:-27800}
GAME="$L/bin/kenshimp-server-aow"; [ -x "$GAME" ] || { echo "build it first: tools/fetch-vendor.sh && make V=aow AOW=1 MAXP=16"; exit 2; }
for port in 4040 4042 4043 "$GP"; do
  if ss -ltnuH | grep ":$port " > /dev/null; then echo "port $port is already in use"; exit 2; fi
done
mkdir -p "$R"; cd "$R"
[ -f server.json ] || printf '{ "serverName": "Art Of War", "port": %s, "maxPlayers": 16, "masterServerEnabled": false, "savePath": "world.kmpsave" }\n' "$GP" > server.json
cfgport=$(node -p 'JSON.parse(require("fs").readFileSync("server.json","utf8")).port')
[ "$cfgport" = "$GP" ] || { echo "$R/server.json uses port $cfgport: set GAME_PORT=$cfgport or edit it"; exit 2; }

PIDS=()
stop() { trap - EXIT INT TERM; kill "${PIDS[@]}" 2>/dev/null || true; wait || true; echo "stopped"; }
trap stop EXIT; trap 'exit 0' INT TERM
( cd "$S"; SPEED=${SPEED:-0.1} MAP_HOST=${MAP_HOST:-0.0.0.0} exec node src/server.js ) > strategic.log 2>&1 & PIDS+=($!)
up=0; for _ in $(seq 50); do if ss -ltnH | grep ":4042 " > /dev/null; then up=1; break; fi; sleep 0.2; done
[ "$up" = 1 ] || { echo "the strategic server did not start:"; tail strategic.log; exit 1; }
# The server's console thread ends at end of input, so /dev/null is fine: signals stop it.
AOW_BRIDGE_KEYFILE="${DATA_DIR:-$S/data}/bridge.key" AOW_BRIDGE_PORT=4042 AOW_GAME_ID=kenshimp-1 "$GAME" server.json < /dev/null > game.log 2>&1 & PIDS+=($!)
echo "game server: UDP $GP   live map: TCP 4043   dashboard: http://127.0.0.1:4040   logs: $R"
wait -n "${PIDS[@]}" || true
echo "a server stopped; see the logs in $R"; exit 1
