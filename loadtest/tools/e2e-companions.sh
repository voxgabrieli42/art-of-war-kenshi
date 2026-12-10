#!/usr/bin/env bash
# Test of companions.sh: a stand-in player runs over hills; 15 bots must appear, keep to their path, leave them the host role and leave no trace.
# Uses ports 4085-4088 and its own folder; it does not touch a running play.sh.
set -euo pipefail
cd "$(dirname "$0")/.."; L=$PWD; P=4085; d=$(mktemp -d); pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$d"' EXIT
if ss -lntuH | grep -E ":408[5-8] " > /dev/null; then echo "a port in 4085-4088 is in use"; exit 2; fi
fail=0; check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; eval "${3:-true}"; fail=1; fi; }
host=$(hostname -I | tr ' ' '\n' | grep -E '^[0-9.]+$' | head -1); mkdir "$d/data"; cd "$d"
( cd "$L/../strategic-server"; DATA_DIR="$d/data" PORT=4087 BRIDGE_PORT=4088 MAP_PORT=4086 SPEED=0.1 exec node src/server.js ) > strategic.log 2>&1 & pids+=($!)
for _ in $(seq 40); do curl -s -o /dev/null http://127.0.0.1:4086/v1/season && break; sleep 0.25; done
printf '{ "serverName": "t", "port": %s, "maxPlayers": 16, "masterServerEnabled": false, "savePath": "w.kmpsave" }\n' "$P" > server.json
AOW_BRIDGE_KEYFILE="$d/data/bridge.key" AOW_BRIDGE_PORT=4088 AOW_GAME_ID=t "$L/bin/kenshimp-server-aow" server.json < /dev/null > game.log 2>&1 & pids+=($!); sleep 2
GAME_PORT=$P MAP_URL=http://127.0.0.1:4086 "$L/tools/companions.sh" 15 > said.txt 2>&1 & pids+=($!); sleep 5
check "nobody connects while there is no player" '! grep -q "joined (ID" game.log' 'tail -2 game.log'
echo '{"factions":[{"id":9,"name":"P","members":[{"name":"Real Player","entities":1}]}]}' > player.json
"$L/bin/kenshimp-swarm" --roster player.json --host "$host" --port "$P" --duration 55 --walk 60 --hills > player.txt & q=$!; pids+=($q); wait "$q"; sleep 6
got=$(grep -o '"maxRecordsInPacket":[0-9]*' player.txt | cut -d: -f2 | sort -n | tail -1)
check "the player receives the position of all 15" '[ "$got" = 15 ]' 'echo "$got"'
walking=$(grep " walking, " said.txt | tail -1); echo "     $walking"
read -r seen far off <<< "$(echo "$walking" | tr -dc '0-9 ' | xargs)"
check "they keep up (15 x 25 units and some lag)" '[ "${seen:-0}" = 15 ] && [ "${far:-9999}" -le 600 ]' 'cat said.txt'
check "they stay on the player's path, height included" '[ "${off:-99}" -le 12 ]'
check "the player was the host, and no bot took it" '[ "$(grep -c "overrides" game.log)" = 0 ] && grep "is the HOST" game.log | head -1 | grep -q "Real.Player"' 'grep "HOST\|overrides" game.log | head -4'
check "they leave with the player" 'grep -q "the player left" said.txt' 'tail -3 said.txt'
check "and take their characters with them" '[ "$(grep -c "despawned by .Companion" game.log)" = 15 ] && ! grep -q "Preserved .* for player .Companion" game.log' 'grep "Preserved\|despawned" game.log | tail -4'
check "and wait for the next one" '[ "$(grep -c "waiting for a player" said.txt)" = 2 ]' 'tail -3 said.txt'
echo '{"factions":[{"id":9,"name":"P","members":[{"name":"Menu Player","entities":0}]}]}' > player.json
"$L/bin/kenshimp-swarm" --roster player.json --host "$host" --port "$P" --duration 14 > /dev/null & q=$!; pids+=($q); wait "$q"; sleep 22
check "they also leave a player who never got past the main menu" '[ "$(grep -c "sending 15" said.txt)" = 2 ] && [ "$(grep -c "waiting for a player" said.txt)" = 3 ]' 'tail -5 said.txt'
[ "$fail" = 0 ] && echo "all good" || exit 1
