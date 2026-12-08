#!/usr/bin/env bash
# End-to-end test of the whole chain: swarm bots -> patched Kenshi game server -> bridge -> strategic server.
# Uses its own ports (strategic 4062/4063, game server UDP $GAME_PORT, default 4061) and data folders; touches nothing that is running.
# Includes a resilience scenario: the strategic server is killed and restarted while players are connected.
set -u
cd "$(dirname "$0")/.."; L=$PWD; S="$L/../strategic-server"; E="$L/run/e2e"; D="$S/out/e2e-data"
GAME=bin/kenshimp-server-aow; [ -x "$GAME" ] || { echo "build it first: make V=aow AOW=1 bin/kenshimp-server-aow bin/kenshimp-swarm"; exit 2; }
GP=${GAME_PORT:-4061}
for port in 4062 4063 $GP; do ss -ltnu 2>/dev/null | grep -q ":$port " && { echo "port $port is already in use: stop whatever holds it first"; exit 2; }; done
rm -rf "$E" "$D"; mkdir -p "$E"; PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null; done; wait 2>/dev/null; }; trap cleanup EXIT
pass=0; fail=0; ok() { echo "  PASS  $1"; pass=$((pass+1)); }; no() { echo "  FAIL  $1"; fail=$((fail+1)); }
check() { if eval "$2"; then ok "$1"; else no "$1"; fi; }
# exec makes the subshell BECOME node, so $! is the real process and kill/cleanup reach it (a plain subshell would be killed and node orphaned)
strategic() { ( cd "$S"; PORT=4062 BRIDGE_PORT=4063 MAP_API=0 DATA_DIR="$D" BOTS=0 SPEED=8 AUTOSAVE_MS=2000 exec node src/server.js >> "$E/strategic.log" 2>&1 ) & STRAT=$!; PIDS+=($STRAT); }
api() { curl -s -m 5 "http://127.0.0.1:4062$1"; }

FRESH=1 strategic; sleep 2.5
[ -f "$D/bridge.key" ] || { echo "strategic server did not start"; cat "$E/strategic.log"; exit 1; }
cat > "$E/server.json" <<J
{ "serverName": "e2e", "port": $GP, "maxPlayers": 16, "masterServerEnabled": false, "savePath": "$E/world.kmpsave" }
J
( cd "$E"; AOW_BRIDGE_KEYFILE="$D/bridge.key" AOW_BRIDGE_PORT=4063 AOW_GAME_ID=e2e-game exec "$L/$GAME" server.json > game.log 2>&1 < /dev/null ) & PIDS+=($!); GAMEPID=$!
sleep 2
cat > "$E/roster.json" <<'J'
{ "factions": [
 { "id": 1, "name": "Party", "members": [
   { "name": "Ada Wren",   "entities": 2, "say": ["!aow found The Wren Concord", "!aow status", "!aow law theft banish"] },
   { "name": "Bo Harker",  "entities": 2, "say": ["/aow join 1", "/aow law theft none", "/aow status"] },
   { "name": "Cy Marlow",  "entities": 1, "say": ["/aow found", "/aow dance", "/aow help", "/aow status"] } ] } ] }
J
echo "== running 3 bots for 30 s; the strategic server is killed at 9 s and restarted at 13 s =="
./bin/kenshimp-swarm --roster "$E/roster.json" --port $GP --duration 30 --ramp 5 > "$E/swarm.jsonl" 2>"$E/swarm.err" &
SW=$!; PIDS+=($SW)
sleep 7; echo "-- mid-run state (before the outage):"; api /api/accounts > "$E/accounts1.json"
sleep 2; kill -TERM "$STRAT" 2>/dev/null; wait "$STRAT" 2>/dev/null; echo "-- strategic server killed"; sleep 4
strat_down=0; ss -ltn 2>/dev/null | grep -q ":4063 " || strat_down=1
alive_during=0; kill -0 "$GAMEPID" 2>/dev/null && alive_during=1
strategic; echo "-- strategic server restarted"
sleep 11; echo "-- after the reconnect:"; api /api/accounts > "$E/accounts2.json"; api /api/bridge > "$E/bridge2.json"
wait "$SW" 2>/dev/null; sleep 1.5; api /api/accounts > "$E/accounts3.json"
alive_end=0; kill -0 "$GAMEPID" 2>/dev/null && alive_end=1
kill -TERM "$GAMEPID" 2>/dev/null; wait "$GAMEPID" 2>/dev/null   # a graceful stop flushes the (block-buffered) game log before we read it

py() { python3 -I -c "$1" 2>/dev/null; }
echo; echo "== checks =="
check "the game server connected to the bridge"        "grep -q 'AOW bridge: connected' $E/game.log"
check "bots joined the game server"                     "[ \$(grep -c 'Player .* disconnected\|connected\|joined' $E/game.log) -gt 0 ] && [ \"\$(py \"import json;print(len([l for l in open('$E/swarm.jsonl') if '\\\"action\\\":\\\"joined\\\"' in l]))\")\" = 3 ]"
check "all three players appear as accounts"            "py \"import json;a=json.load(open('$E/accounts1.json'))['accounts'];print(len(a))\" | grep -qx 3"
check "Ada founded a player-led faction and rules it"    "py \"import json;a={x['uid']:x for x in json.load(open('$E/accounts1.json'))['accounts']};x=a['kmp:Ada_Wren'];print(x['faction']['name']=='The Wren Concord' and x['rank']=='ruler' and x['online'])\" | grep -qx True"
check "Bo joined faction 1 as a member"                  "py \"import json;a={x['uid']:x for x in json.load(open('$E/accounts1.json'))['accounts']};x=a['kmp:Bo_Harker'];print(x['faction']['id']==1 and x['rank']=='member')\" | grep -qx True"
check "Cy, who only typed help and junk, joined nothing" "py \"import json;a={x['uid']:x for x in json.load(open('$E/accounts1.json'))['accounts']};print(a['kmp:Cy_Marlow']['faction'] is None)\" | grep -qx True"
sys() { grep -F "\"bot\":\"$1\"" "$E/swarm.jsonl" | grep '"action":"system"'; }
check "Ada was told she rules her new nation"            "sys 'Ada Wren' | grep -q 'You are ruler of The Wren Concord'"
check "Bo's law change was refused (only a ruler writes law)" "sys 'Bo Harker' | grep -q 'Refused: only the ruler writes law'"
check "Ada's law change went through"                    "sys 'Ada Wren' | grep -c 'Done\\.' | grep -qx 1"
check "Cy got usage help and an unknown-command reply"  "sys 'Cy Marlow' | grep -q 'Usage: !aow found' && sys 'Cy Marlow' | grep -q 'Unknown command' && sys 'Cy Marlow' | grep -q 'Art Of War commands'"
check "players were told which territory they entered"   "grep -q 'You enter ' $E/swarm.jsonl"
check "!aow and /aow commands were not broadcast as public chat"  "! grep -q '\\[Chat\\] .*: [!/]aow' $E/game.log"
check "the outage was real: the strategic server was gone, its port free" "[ $strat_down = 1 ]"
check "the game server survived the strategic outage"    "[ $alive_during = 1 ] && [ $alive_end = 1 ]"
check "the bridge noticed the loss and reconnected"      "grep -q 'AOW bridge: connection lost' $E/game.log && [ \$(grep -c 'AOW bridge: connected' $E/game.log) -ge 2 ]"
check "no player was dropped from the game by the outage" "py \"import json;st=[json.loads(l) for l in open('$E/swarm.jsonl') if '\\\"type\\\":\\\"stats\\\"' in l];print(min(s['joined'] for s in st[3:]))\" | grep -qx 3"
check "the game stayed responsive during the outage"      "py \"import json;st=[json.loads(l) for l in open('$E/swarm.jsonl') if '\\\"type\\\":\\\"stats\\\"' in l];print(max(s['rttMaxMs'] for s in st)<250)\" | grep -qx True"
check "accounts survived the strategic restart"           "py \"import json;a=json.load(open('$E/accounts2.json'))['accounts'];print(len(a)==3 and any(x['faction'] and x['faction']['name']=='The Wren Concord' for x in a))\" | grep -qx True"
check "everyone was re-announced as online after reconnect" "py \"import json;a=json.load(open('$E/accounts2.json'))['accounts'];print(all(x['online'] for x in a))\" | grep -qx True"
check "everyone is offline once the bots left"            "py \"import json;a=json.load(open('$E/accounts3.json'))['accounts'];print(len(a)==3 and not any(x['online'] for x in a))\" | grep -qx True"
check "positions reached the strategic server (calibration data)" "py \"import json;print(json.load(open('$E/bridge2.json'))['samples']>10)\" | grep -qx True"
echo; echo "result: $pass passed, $fail failed   (logs in $E)"; [ "$fail" = 0 ]
