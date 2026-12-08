#!/usr/bin/env bash
# Run the whole stack for real Kenshi clients: strategic server + dashboard (local only), the live map the game reads (TCP 4043) and the game server (UDP 27800).
# Ctrl+C stops both; both worlds are saved. Build first: tools/fetch-vendor.sh && make V=aow AOW=1 MAXP=16
# GAME_PORT changes the game port. SPEED is strategic days per second (default 0.1: a day every 10 s; the demo dashboard uses 6).
# A season lasts SEASON_DAYS real days (default 63, nine weeks). When it ends both worlds are archived and both servers start again, empty.
# With CARAVAN_TOKEN and CARAVAN_CHANNEL in the environment or in ~/.env.services, the Crimson Caravan bot starts too (docs/TRADE.md). If it stops, the servers go on.
# The game server and the live map listen on every network interface and check no password: keep them on a private network such as Tailscale.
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

api=${MAP_HOST:-0.0.0.0}; [ "$api" != 0.0.0.0 ] || api=127.0.0.1
PIDS=(); BOT=""
# Only the bot gets its token, and only these settings are read from the file.
setting() { if [ -n "${!1:-}" ]; then printf %s "${!1}"; elif [ -f "${SERVICES:-$HOME/.env.services}" ]; then sed -n "s/^$1=//p" "${SERVICES:-$HOME/.env.services}" | tail -1 | tr -d "\"'\r\n"; fi; }
caravan() {
  local k v e=(); for k in CARAVAN_TOKEN CARAVAN_CHANNEL CARAVAN_GUILD CARAVAN_LANG; do v=$(setting "$k"); [ -z "$v" ] || e+=("$k=$v"); done
  case " ${e[*]:-} " in *" CARAVAN_TOKEN="*" CARAVAN_CHANNEL="*) ;; *) return 0 ;; esac
  [ -d "$L/../discord-bot/node_modules" ] || { echo "Crimson Caravan: run  npm --prefix discord-bot ci  first"; return 0; }
  ( for k in "${e[@]}"; do export "${k?}"; done; export CARAVAN_DATA="${DATA_DIR:-$S/data}"; cd "$L/../discord-bot"; n=0; while [ $n -lt 20 ]; do node bot.js & b=$!; trap 'kill $b 2>/dev/null; exit 0' TERM INT; c=0; wait $b || c=$?; [ $c != 2 ] || break; n=$((n + 1)); sleep 10; done ) > "$R/caravan.log" 2>&1 & BOT=$!
  echo "Crimson Caravan is on its way to Discord; log: $R/caravan.log"
}
halt() { if [ -n "$BOT" ]; then kill "$BOT" 2>/dev/null || true; BOT=""; fi; if [ ${#PIDS[@]} -gt 0 ]; then kill "${PIDS[@]}" 2>/dev/null || true; fi; wait || true; PIDS=(); }
trap 'trap - EXIT INT TERM; halt; echo stopped' EXIT; trap 'exit 0' INT TERM

while true; do
  ( cd "$S"; SPEED=${SPEED:-0.1} MAP_HOST=${MAP_HOST:-0.0.0.0} WIPE_EXIT=1 exec node src/server.js ) > strategic.log 2>&1 & W=$!; PIDS=("$W")
  season=""; for _ in $(seq 50); do season=$(curl -s -m 2 "http://$api:4043/v1/season" || true); [ -n "$season" ] && break; sleep 0.2; done
  [ -n "$season" ] || { echo "the strategic server did not start:"; tail strategic.log; exit 1; }
  # The game server's world belongs to one season. If the season changed since it was saved, put it away.
  id=$(node -p 'JSON.parse(process.argv[1]).id' "$season"); was=$(cat season 2>/dev/null || true)
  if [ -n "$was" ] && [ "$was" != "$id" ] && [ -f world.kmpsave ]; then mkdir -p archive; mv world.kmpsave "archive/world-$was.kmpsave"; echo "a new season: the old game world is in $R/archive"; fi
  echo "$id" > season
  # The server's console thread ends at end of input, so /dev/null is fine: signals stop it.
  AOW_BRIDGE_KEYFILE="${DATA_DIR:-$S/data}/bridge.key" AOW_BRIDGE_PORT=4042 AOW_GAME_ID=kenshimp-1 "$GAME" server.json < /dev/null > game.log 2>&1 & PIDS+=($!)
  echo "game server: UDP $GP   live map: TCP 4043   dashboard: http://127.0.0.1:4040   logs: $R"
  node -e 'const s=JSON.parse(process.argv[1]);console.log(`season ${s.n}, until ${new Date(s.end).toLocaleString()}`)' "$season"
  caravan
  wait -n "${PIDS[@]}" || true
  code=0; if ! kill -0 "$W" 2>/dev/null; then wait "$W" || code=$?; fi
  [ "$code" = 75 ] || { echo "a server stopped; see the logs in $R"; exit 1; }
  echo "the season ended; starting the next one"; halt
done
