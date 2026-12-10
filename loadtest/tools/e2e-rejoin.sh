#!/usr/bin/env bash
# Test of what several players and many visits do to the game server's world: no copies left behind, a stable faction, no teleport to others.
# GAME=path tests another build of the server. Uses UDP 4089 and its own folder; it does not touch a running play.sh.
set -euo pipefail
cd "$(dirname "$0")/.."; L=$PWD; P=4089; d=$(mktemp -d); pids=()
trap 'kill "${pids[@]}" 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$d"' EXIT
if ss -lnuH | grep ":$P " > /dev/null; then echo "port $P is in use"; exit 2; fi
fail=0; check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; eval "${3:-true}"; fail=1; fi; }
cd "$d"; printf '{ "serverName": "t", "port": %s, "maxPlayers": 16, "masterServerEnabled": false, "savePath": "w.kmpsave" }\n' "$P" > server.json
server() { "${GAME:-$L/bin/kenshimp-server-aow}" server.json < /dev/null >> game.log 2>&1 & S=$!; pids+=("$S"); sleep 1.5; }
visit() { # player, squad, seconds
  printf '{"factions":[{"id":9,"name":"P","members":[{"name":"%s","entities":%s}]}]}' "$1" "$2" > "$1.json"
  "$L/bin/kenshimp-swarm" --roster "$1.json" --port "$P" --duration "$3" >> "$1.txt"; }
most() { grep -o '"maxRecordsInPacket":[0-9]*' "$1" | cut -d: -f2 | sort -n | tail -1; }
server
for _ in 1 2 3; do visit Cao 4 3; done
visit Cao 4 12 & a=$!; sleep 2; visit Liu 2 5; visit Sun 1 4; wait "$a"
check "after three visits the others still see one squad of 4, not 16" '[ "$(most Liu.txt)" = 4 ] && [ "$(most Sun.txt)" = 4 ]' 'most Liu.txt; most Sun.txt'
sleep 1; kill -TERM "$S"; wait "$S" 2>/dev/null || true
left=$(node -p 'JSON.parse(require("fs").readFileSync("w.kmpsave")).entities.length')
check "nobody's characters stay in the saved world" '[ "$left" = 0 ]' 'echo "$left"'
# a world saved by an older server, full of copies
node -e 'const fs=require("fs"),w=JSON.parse(fs.readFileSync("w.kmpsave"));const e=JSON.parse(fs.readFileSync(process.argv[1]));w.entities=e.entities;w.players=e.players;w.timeOfDay=0.25;fs.writeFileSync("w.kmpsave",JSON.stringify(w))' "$L/tools/old-world.json"
server; visit Cao 1 4 & a=$!; sleep 1; visit Liu 1 3; wait "$a"
check "copies from older versions are dropped, the rest of the world is kept" 'grep -q "dropped 2 characters" game.log && grep -q "Loaded world.*time=0.25\|time=0.25" game.log && [ "$(most Liu.txt)" = 4 ]' 'grep "dropped\|Loaded world" game.log'
cat Cao.txt Liu.txt Sun.txt > all.txt
node - > roles.txt <<'J'
const R = require('fs').readFileSync('all.txt', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((m) => m.type === 'role');
const f = R.filter((m) => m.faction), h = R.filter((m) => m.host != null);
console.log(f.length, new Set(f.map((m) => m.faction + m.slot)).size, f.filter((m) => m.id % 2).length, h.length, h.filter((m) => m.host !== m.id).length);
J
read -r joins factions odd hosts other < roles.txt; echo "     $joins visits, $hosts host messages"
check "every visit gives the same faction" '[ "$joins" = 8 ] && [ "$factions" = 1 ]' 'cat roles.txt'
check "no player number would put somebody in another player's squad" '[ "$odd" = 0 ]' 'cat roles.txt'
check "no client is told that somebody else is the host (it would teleport there)" '[ "$hosts" -ge 8 ] && [ "$other" = 0 ]' 'cat roles.txt'
[ "$fail" = 0 ] && echo "all good" || exit 1
