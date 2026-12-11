#!/usr/bin/env bash
# Run the real plugin in a stand-in game under Wine, press keys and click, and check what the game and the player see.
# Usage: [ONLY=join] test/run.sh [screenshot folder]       (needs wine64, xvfb, xdotool, imagemagick, node)
# With SAVE=<a real saved game> and DATA=<folder with Kenshi's .base and .mod files> it also hands goods over to the depot and back.
set -euo pipefail
cd "$(dirname "$0")/.."; make all build/host.exe build/discord.exe > /dev/null
out=${1:-$PWD/build/shots}; mkdir -p "$out"; w=$(mktemp -d); port=4093; pids=()
cleanup() { kill "${pids[@]}" 2>/dev/null || true; WINEPREFIX="$w/prefix" wineserver -k 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$w"; }
trap cleanup EXIT
export WINEPREFIX="$w/prefix" WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml=" DISPLAY=:97
Xvfb :97 -screen 0 1600x900x24 +extension GLX > /dev/null 2>&1 & pids+=($!)
cat > "$w/serve.mjs" <<EOF
import fs from 'node:fs';
import { createWorld, run, step } from '$PWD/../../strategic-server/src/sim.js';
import { startMapServer } from '$PWD/../../strategic-server/src/mapapi.js';
import { Bridge, PROTOCOL, proofFor } from '$PWD/../../strategic-server/src/bridge.js';
import { Caravan } from '$PWD/../../strategic-server/src/caravan.js';
import { Players, discordFrom, ensureSeason } from '$PWD/../../strategic-server/src/players.js';
const w = run(createWorld({ seed: 4, startFactions: 6, bots: 12 }), 700), key = 'ab'.repeat(32), sent = []; ensureSeason(w); setInterval(() => step(w), 3000);
const bridge = new Bridge({ getWorld: () => w, key }), s = bridge.connect({ send: (m) => sent.push(m), close() {} }); bridge.receive(s, { t: 'auth', v: PROTOCOL, id: 'g', proof: proofFor(key, sent[0].nonce, 'g') });
let on = ''; setInterval(() => { // a player is connected while the file "online" exists; it may say who
  bridge.receive(s, { t: 'ping' }); const now = fs.existsSync('$w/online') ? fs.readFileSync('$w/online', 'utf8') || 'Tester' : ''; if (now === on) return;
  if (on) bridge.receive(s, { t: 'player_leave', uid: 'kmp:' + on }); on = now; if (on) bridge.receive(s, { t: 'player_join', uid: 'kmp:' + on, name: on, x: 0, z: 0 });
}, 200);
setInterval(() => { if (!fs.existsSync('$w/muster')) return; fs.unlinkSync('$w/muster'); const f = w.factions.get(w.accounts.get('kmp:Tester').faction); f.treasury = 900; w.sites[f.capital].garrison = 60; }, 200);
setInterval(() => { const a = w.accounts?.get('kmp:Tester'), f = a && w.factions.get(a.faction); if (!a || !fs.existsSync('$w/walk')) return; const p = bridge.toGame(w, w.sites[f?.capital ?? 0]); bridge.receive(s, { t: 'positions', list: [{ uid: 'kmp:Tester', x: p.x, z: p.z }] }); }, 500);
const players = new Players({ getWorld: () => w, bridge, discord: discordFrom('$w/discord.json') });
startMapServer({ getWorld: () => w, players, caravan: new Caravan({ getWorld: () => w, bridge, players, speed: () => 1 / 3 }), port: $port });
EOF
node "$w/serve.mjs" & pids+=($!)
wineboot -i > /dev/null 2>&1; mkdir "$w/game"; cp build/KenshiAoW.dll build/host.exe build/discord.exe "$w/game/"; printf 'language=es\r\n' > "$w/game/settings.cfg"; printf 'server=127.0.0.1:%s\r\n' "$port" > "$w/game/KenshiAoW.cfg"
if [ -n "${SAVE:-}" ]; then cp -r "$SAVE" "$w/game/world"; mkdir "$w/game/data"; cp "${DATA:?}"/*.mod "$w/game/data/"; cp "$DATA"/*.base "$w/game/data/" 2>/dev/null || true; fi
app=$(find "$w/prefix" -type d -path '*AppData/Roaming' | head -1); mkdir -p "$app/KenshiMP"; echo '{"playerName":"Tester","lastServer":"192.0.2.1"}' > "$app/KenshiMP/client.json"

fails=0; log="$w/game/out.txt"
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fails=$((fails + 1)); }
mark() { seen=$(wc -l < "$log"); }
news() { tail -n +$((seen + 1)) "$log" | tr -d '\r'; }
has() { if news | grep -qx -- "$2"; then ok "$1"; else bad "$1 (wanted '$2', got: $(news | tr '\n' ';'))"; fi; }
hasnt() { if news | grep -qE -- "$2"; then bad "$1 (got: $(news | tr '\n' ';'))"; else ok "$1"; fi; }
pixel() { import -window root "$w/p.png" 2>/dev/null; convert "$w/p.png" -format "%[fx:int(255*p{$1,$2}.r)],%[fx:int(255*p{$1,$2}.g)],%[fx:int(255*p{$1,$2}.b)]" info:; }
colour() { local p; p=$(pixel "$2" "$3"); if [ "$(awk -F, -v w="$4" 'function d(x){return x<0?-x:x}{split(w,q,",");print (d($1-q[1])<5&&d($2-q[2])<5&&d($3-q[3])<5)}' <<< "$p")" = "$5" ]; then ok "$1"; else bad "$1 (pixel $2,$3 is $p)"; fi; }
tab_trade=${TAB_TRADE:-642}; now_button=${NOW_BUTTON:-"1315 480"}; tab_multi=${TAB_MULTI:-818}; game="140,107,63"; panel="29,15,14"; card="1114 819" # the Discord button of the player's card on the map

formats="rgba bgra rgb10"; [ "${ONLY:-}" = join ] && formats=""
for format in $formats; do
  echo "== $format"; : > "$log"
  arg=$format; [ "$format" = rgba ] && arg=""
  (cd "$w/game" && exec wine host.exe KenshiAoW.dll 45 $arg >> out.txt 2>/dev/null) & host=$!; pids+=($host)
  for _ in $(seq 100); do grep -q running "$log" && break; sleep 0.3; done; grep -q running "$log" || { bad "the stand-in game starts"; cat "$log"; cat "$w/game/KenshiAoW.log" 2>/dev/null; break; }
  sleep 5; colour "the game is visible before F1" 800 20 "$game" 1
  mark; xdotool key w; sleep 0.5; has "the game sees W" "game key 17 1"
  mark; xdotool key F6; sleep 0.5; has "F6 reaches the game as F1 (tutorial)" "game key 59 1"; hasnt "F6 itself does not" "game key 64"
  mark; xdotool mousemove 800 450 key F1; sleep 2.5; hasnt "F1 is hidden from the game and from KenshiMP" "game key 59|KMP"; colour "F1 opens the map" 800 5 "$panel" 1; import -window root "$out/wine-$format-map.png"
  if [ "$format" = rgba ]; then
    mark; xdotool key w; xdotool click 1; xdotool click 4; sleep 0.7; hasnt "with the map open the game sees no keys, clicks or wheel" "game|KMP"
    xdotool key Tab; sleep 1; import -window root "$out/wine-$format-factions.png"
    mark; xdotool keydown w; sleep 0.3; xdotool key F1; sleep 1; xdotool keyup w; sleep 0.5; hasnt "a key held back stays held back" "game key 17"; colour "F1 closes the map" 800 5 "$game" 1
    mark; xdotool keydown s; sleep 0.3; xdotool key F1; sleep 0.8; xdotool keyup s; sleep 0.5; has "a key pressed before the map opened is released for the game" "game key 31 0"
    mark; xdotool key Escape; sleep 1; hasnt "Escape is not passed on" "game key 1 "; colour "Escape closes the map" 800 5 "$game" 1
    xdotool key F1; sleep 1.5; mark; xdotool mousemove $tab_multi 24; sleep 0.3; xdotool click 1; sleep 1; has "the Multiplayer tab opens KenshiMP's menu" "KMP menu"; colour "and closes the map" 800 5 "$game" 1
    mark; xdotool mousemove 500 500 click 1; sleep 0.5; has "afterwards the game gets its clicks back" "game button 0 1"
  fi
  kill "$host" 2>/dev/null || true; wineserver -k 2>/dev/null || true; wait "$host" 2>/dev/null || true
done

me() { curl -s -H "Authorization: Bearer $(cat "$app"/KenshiMP/aow-*.key)" "http://127.0.0.1:$port/v1/me?name=Tester"; }
until_() { for _ in $(seq "$3"); do if news | grep -qE -- "$2"; then ok "$1"; return; fi; sleep 0.5; done; bad "$1 (wanted '$2', got: $(news | tr '\n' ';'))"; }
start() { : > "$log"; (cd "$w/game" && exec wine host.exe KenshiAoW.dll "$@" >> out.txt 2>/dev/null) & host=$!; pids+=($host); for _ in $(seq 100); do grep -q running "$log" && break; sleep 0.3; done; sleep 5; }
halt() { echo "-- plugin log"; tr -d '\r' < "$w/game/KenshiAoW.log"; kill "$host" 2>/dev/null || true; wineserver -k 2>/dev/null || true; wait "$host" 2>/dev/null || true; }

echo "== joining with a new character"; start 240; mark; colour "offline: nothing opens by itself" 800 5 "$game" 1
touch "$w/online"; for _ in $(seq 20); do [ "$(pixel 800 5)" = "$panel" ] && break; sleep 0.5; done; colour "once connected, the Play screen opens by itself" 800 5 "$panel" 1; sleep 2; import -window root "$out/join-1-characters.png"
xdotool mousemove 1100 197 click 1; sleep 0.5; xdotool type --delay 60 "Zhao Yun FTJK"; sleep 0.5; xdotool key BackSpace BackSpace BackSpace BackSpace BackSpace; sleep 0.8; import -window root "$out/join-2-name.png"
hasnt "the game sees nothing of the typing" "game|KMP"; xdotool key Return; sleep 1.5; import -window root "$out/join-3-nation.png"
xdotool mousemove 1100 328 click 1; sleep 0.4; xdotool type --delay 60 "Shu Han"; sleep 0.8; import -window root "$out/join-4-found.png"; mark; xdotool key Return
until_ "the game starts the Multiplayer start" "^NEW GAME 21-kenshi-online.mod$" 20; sleep 2.5; colour "and the screen closes to show the world" 800 5 "$game" 1
if me | grep -q '"name":"Zhao Yun".*"faction":{"id":[0-9]*,"name":"Shu Han"},"rank":"ruler"'; then ok "the server has Zhao Yun, ruler of Shu Han"; else bad "the server has Zhao Yun, ruler of Shu Han ($(me))"; fi
sleep 4; xdotool key F1; sleep 2; import -window root "$out/join-5-playing.png"; mark; xdotool mousemove 800 543 click 1
until_ "Save now saves under the character's own name" "^SAVE AoW-[0-9a-f]{6}-[0-9]+-Zhao-Yun$" 16
touch "$w/muster"; sleep 1; xdotool mousemove 465 24 click 1; sleep 3; import -window root "$out/command-1.png"; xdotool mousemove 1543 89 click 1; sleep 0.8; import -window root "$out/command-2-where.png"
xdotool mousemove 800 440 click 1; sleep 0.8; import -window root "$out/command-3-many.png"; xdotool mousemove 800 346 click 1; sleep 0.8; import -window root "$out/command-4-who.png"; xdotool mousemove 800 440 click 1; sleep 3; import -window root "$out/command-5-raised.png"
did() { if tr -d '\r' < "$w/game/KenshiAoW.log" | grep -q "order $2: done"; then ok "$1"; else bad "$1 ($(grep 'order ' "$w/game/KenshiAoW.log" | tr -d '\r' | tr '\n' ';'))"; fi; }
did "an army is raised in the Command tab" raise_army; xdotool key 1; sleep 1; xdotool mousemove 1350 690 click 1; sleep 1; did "its units get an order" unit_order
mark; for at in {250,400,550,700,850,1000}" "{150,300,450,600,750}; do xdotool key 1; sleep 0.4; xdotool mousemove $at click 3; sleep 0.6; import -window root "$out/command-6-war.png"; xdotool mousemove 800 445 click 1; sleep 1.2; grep -q "march_army: done" "$w/game/KenshiAoW.log" && break; done; import -window root "$out/command-6-march.png"; did "the right button on a nation at peace declares war" declare_war; did "and the army marches" march_army; hasnt "the game sees none of it" "game|KMP"
xdotool mousemove 555 24 click 1; sleep 3; import -window root "$out/command-7-government.png"

echo "-- Discord"; p="$w/game/KenshiAoW.presence"; d="$w/game/discord.txt"; if [ -e "$p" ]; then bad "without an application nothing is written"; else ok "without an application nothing is written"; fi
saw() { for _ in $(seq 44); do if grep -qE -- "$2" "$d"; then ok "$1"; return; fi; sleep 0.5; done; bad "$1 ($(cat "$d"))"; }
echo '{"app":"123456789012345678","map":"https://example.org/map"}' > "$w/discord.json"; touch "$w/walk"; for _ in $(seq 30); do grep -q "Cerca de" "$p" 2>/dev/null && break; sleep 0.5; done
if grep -qE '"details":"[^"]* · (Shu Han|Sin nación)".*"state":"Cerca de ' "$p"; then ok "no Discord to reach: the activity is left for the Linux helper"; else bad "the activity is left for the Linux helper ($(cat "$p"))"; fi
xdotool mousemove 200 24 click 1; sleep 1.5; import -window root "$out/discord-1-card.png"
(cd "$w/game" && exec wine discord.exe 90 > discord.txt 2>/dev/null) & pids+=($!); sleep 1
saw "with Discord open the plugin greets it" '^0 .*"client_id":"123456789012345678"'; saw "and tells the nation and the place" 'SET_ACTIVITY.*"state":"Cerca de |"state":"Cerca de .*SET_ACTIVITY'; saw "with the map's address" '"url":"https://example.org/map"'; saw "it answers a ping" '^4 .*you there'
sleep 1.5; if [ -e "$p" ]; then bad "then the file goes away"; else ok "then the file goes away"; fi
before=$(wc -l < "$d"); xdotool mousemove $card click 1; sleep 3; import -window root "$out/discord-2-no-place.png"
if [ "$(wc -l < "$d")" -gt "$before" ] && ! tail -1 "$d" | grep -q "Cerca de"; then ok "a click on the card hides the position"; else bad "a click on the card hides the position ($(tail -2 "$d"))"; fi
xdotool mousemove $card click 1; saw "another click and Discord shows nothing" '^gone'; if [ "$(cat "$app/KenshiMP/aow-discord.txt")" = 0 ]; then ok "the choice is kept"; else bad "the choice is kept"; fi
halt; rm -f "$w/walk"
save=$(tr -d '\r' < "$log" | sed -n 's/^SAVE //p' | head -1)

echo "== coming back with the same character"; rm -f "$w/online"; sleep 1; touch "$w/online"; start 140; for _ in $(seq 20); do [ "$(pixel 800 5)" = "$panel" ] && break; sleep 0.5; done; sleep 2; import -window root "$out/join-6-back.png"
mark; until_ "the saved game is loaded by itself, without a click" "^LOAD $save$" 20; hasnt "and no new one is started" "NEW GAME"
mark; until_ "it saves by itself after a minute" "^SAVE $save$" 150; if [ -n "${SAVE:-}" ]; then for _ in $(seq 60); do grep -A9 "saving $save" "$w/game/KenshiAoW.log" | grep -q "inventory: " && break; sleep 0.5; done; if grep -A9 "saving $save" "$w/game/KenshiAoW.log" | grep -q "inventory: "; then ok "and tells the server what the character owns"; else bad "and tells the server what the character owns"; fi; fi; halt

if [ -n "${SAVE:-}" ]; then
  echo "== goods to the depot and back"; rm -f "$w/online"; sleep 1; touch "$w/online"; key() { cat "$app"/KenshiMP/aow-*.key | head -1; }; dir="$w/game/save/$save"
  trade() { curl -s -H "Authorization: Bearer $(key)" "http://127.0.0.1:$port/v1/trade?name=Tester"; }; order() { curl -s -H "Authorization: Bearer $(key)" -d "{\"name\":\"Tester\",\"do\":$1}" "http://127.0.0.1:$port/v1/trade"; echo; }
  q() { trade | node -e 'let s="";process.stdin.on("data",(d)=>{s+=d}).on("end",()=>{const y=JSON.parse(s).you;console.log(eval(process.argv[1]))})' "$1"; }
  sum() { (cd "$dir" && find . -type f | sort | xargs -d '\n' md5sum | md5sum); }
  start 400; mark; until_ "back in the world" "^LOAD $save$" 40; for _ in $(seq 180); do [ "$(q 'y.has.length')" -gt 0 ] 2>/dev/null && break; sleep 0.5; done
  n=$(q 'y.has.length'); if [ "${n:-0}" -gt 0 ]; then ok "the server knows what the character owns ($n kinds)"; else bad "the server knows what the character owns ($(trade | cut -c1-300))"; fi
  order "{\"type\":\"plan\",\"put\":{\"cats\":1,\"goods\":[{\"key\":$(q 'JSON.stringify(y.has.find((g)=>!g.worn).key)'),\"n\":1}]}}" | cut -c1-200; halt > /dev/null; was=$(sum)
  rm -f "$w/online"; sleep 1; touch "$w/online"; start 400; mark; until_ "entering the world again" "^LOAD $save$" 40; for _ in $(seq 60); do [ "$(q 'y.depot.length')" = 1 ] && break; sleep 0.5; done
  if [ "$(q 'y.depot.length+" "+y.depotCats+" "+!!y.moving')" = "1 1 false" ] && [ "$(sum)" != "$was" ]; then ok "hands the goods and the cats over"; else bad "hands the goods and the cats over ($(trade | cut -c1-600))"; fi
  order "{\"type\":\"plan\",\"take\":{\"cats\":1,\"goods\":[{\"key\":$(q 'JSON.stringify(y.depot[0].key)'),\"n\":1}]}}" | cut -c1-200
  sleep 8; xdotool key F1; sleep 2; xdotool mousemove $tab_trade 24 click 1; sleep 5; import -window root "$out/trade-1-goods.png"; mark; xdotool mousemove $now_button click 1; sleep 1; import -window root "$out/trade-2-now.png"
  until_ "the button saves" "^SAVE $save$" 20; until_ "and loads the changed game" "^LOAD $save$" 60; for _ in $(seq 60); do [ "$(q 'y.depot.length')" = 0 ] && [ "$(q '!!y.moving')" = false ] && break; sleep 0.5; done; sleep 2; import -window root "$out/trade-3-after.png"
  if [ "$(q 'y.depot.length+" "+y.depotCats+" "+!!y.moving')" = "0 0 false" ]; then ok "and the goods are back with the character"; else bad "and the goods are back with the character ($(trade | cut -c1-600))"; fi; halt
fi

echo "== with KenshiMP's own menu, whose settings file is out of date"; rm -f "$w/online"; sleep 1; json="$app/KenshiMP/client.json"
echo '{"playerName":"Old Name","lastServer":"192.0.2.1"}' > "$app/KenshiMP/client_99.json"; echo '{"playerName":"Second","lastServer":"192.0.2.1","favoriteServers":["162.248.94.149:27800","198.51.100.7:27801"]}' > "$json"; sleep 1; touch "$app/KenshiMP/client_99.json"
at() { awk -v x="$1" -v y="$2" -v s="${3:-}" 'BEGIN { if (s) { x = 0.05 + x * 0.9; y = 0.13 + y * 0.75 } printf "%d %d", (0.520312 + x * 0.364062) * 1600, (0.138889 + y * 0.768519) * 900 }'; }
start 100 kmp; xdotool key F1; sleep 1.5; xdotool mousemove $tab_multi 24; sleep 0.3; xdotool click 1; sleep 1; mark; xdotool mousemove $(at 0.5 0.535) click 1; sleep 1; has "the server browser refreshes by itself" "KMP: NativeMenu: REFRESH clicked"
mark; xdotool mousemove $(at 0.5 0.2 sub) click 1; until_ "a click on a server connects to it" "^KMP: NetworkClient: Async connecting to 198.51.100.7:27801" 10
for _ in $(seq 24); do [ "$(pixel 800 5)" = "$panel" ] && break; sleep 0.5; done; colour "and the Play screen opens, under the name really used" 800 5 "$panel" 1; sleep 2; import -window root "$out/join-7-browser.png"
if grep -q "connected as Second" "$w/game/KenshiAoW.log"; then ok "the plugin knows the name"; else bad "the plugin knows the name"; fi; if grep -q "203.0.113" "$w/game/KenshiAoW.log" "$json"; then bad "a chat line is not a connection"; else ok "a chat line is not a connection"; fi
if node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1]));process.exit(j.playerName==="Second"&&j.lastServer==="198.51.100.7"&&j.lastPort===27801&&j.favoriteServers.join()==="198.51.100.7:27801"&&j.masterServer===""?0:1)' "$json"; then ok "KenshiMP will start with this name and server next time"; else bad "KenshiMP will start with this name and server next time ($(cat "$json"))"; fi
halt; echo "== the same player again, with JOIN GAME"; start 60 kmp; sleep 3; colour "still online from the last session: nothing opens yet" 800 5 "$game" 1
xdotool key F1; sleep 1.5; xdotool mousemove $tab_multi 24; sleep 0.3; xdotool click 1; sleep 1; mark; xdotool mousemove $(at 0.5 0.295) click 1; sleep 0.6; xdotool mousemove $(at 0.26 0.57 sub) click 1; until_ "JOIN GAME has the server and the name filled in" "^KMP: NativeMenu: Connecting to 198.51.100.7:27801 as 'Second'" 10
for _ in $(seq 24); do [ "$(pixel 800 5)" = "$panel" ] && break; sleep 0.5; done; colour "and the Play screen opens" 800 5 "$panel" 1; halt
[ "$fails" = 0 ] && echo "all good; screenshots in $out" || { echo "$fails failed"; exit 1; }
