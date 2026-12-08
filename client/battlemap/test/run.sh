#!/usr/bin/env bash
# Run the real plugin in a stand-in game under Wine, press keys and click, and check what the game and the player see.
# Usage: test/run.sh [screenshot folder]       (needs wine64, xvfb, xdotool, imagemagick, node)
set -euo pipefail
cd "$(dirname "$0")/.."; make all build/host.exe > /dev/null
out=${1:-$PWD/build/shots}; mkdir -p "$out"; w=$(mktemp -d); port=47043; pids=()
cleanup() { kill "${pids[@]}" 2>/dev/null || true; WINEPREFIX="$w/prefix" wineserver -k 2>/dev/null || true; wait 2>/dev/null || true; rm -rf "$w"; }
trap cleanup EXIT
export WINEPREFIX="$w/prefix" WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml=" DISPLAY=:97
Xvfb :97 -screen 0 1600x900x24 +extension GLX > /dev/null 2>&1 & pids+=($!)
cat > "$w/serve.mjs" <<EOF
import { createWorld, run, step } from '$PWD/../../strategic-server/src/sim.js';
import { startMapServer } from '$PWD/../../strategic-server/src/mapapi.js';
const w = run(createWorld({ seed: 4, startFactions: 6, bots: 12 }), 700); setInterval(() => step(w), 3000);
w.accounts.set('kmp:Tester', { uid: 'kmp:Tester', name: 'Tester', online: true, faction: [...w.factions.keys()][3] });
startMapServer({ getWorld: () => w, port: $port });
EOF
node "$w/serve.mjs" & pids+=($!)
wineboot -i > /dev/null 2>&1; mkdir "$w/game"; cp build/KenshiAoW.dll build/host.exe "$w/game/"; printf 'language=es\r\n' > "$w/game/settings.cfg"; printf 'server=127.0.0.1:%s\r\n' "$port" > "$w/game/KenshiAoW.cfg"
app=$(find "$w/prefix" -type d -path '*AppData/Roaming' | head -1); mkdir -p "$app/KenshiMP"; echo '{"playerName":"Tester","lastServer":"192.0.2.1"}' > "$app/KenshiMP/client.json"

fails=0; log="$w/game/out.txt"
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; fails=$((fails + 1)); }
mark() { seen=$(wc -l < "$log"); }
news() { tail -n +$((seen + 1)) "$log" | tr -d '\r'; }
has() { if news | grep -qx -- "$2"; then ok "$1"; else bad "$1 (wanted '$2', got: $(news | tr '\n' ';'))"; fi; }
hasnt() { if news | grep -qE -- "$2"; then bad "$1 (got: $(news | tr '\n' ';'))"; else ok "$1"; fi; }
pixel() { import -window root "$w/p.png" 2>/dev/null; convert "$w/p.png" -format "%[fx:int(255*p{$1,$2}.r)],%[fx:int(255*p{$1,$2}.g)],%[fx:int(255*p{$1,$2}.b)]" info:; }
colour() { local p; p=$(pixel "$2" "$3"); if [ "$(awk -F, -v w="$4" 'function d(x){return x<0?-x:x}{split(w,q,",");print (d($1-q[1])<5&&d($2-q[2])<5&&d($3-q[3])<5)}' <<< "$p")" = "$5" ]; then ok "$1"; else bad "$1 (pixel $2,$3 is $p)"; fi; }
game="140,107,63"; panel="21,28,36"

for format in rgba bgra rgb10; do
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
    xdotool key F1; sleep 1.5; mark; xdotool mousemove 545 24; sleep 0.3; xdotool click 1; sleep 1; has "the Multiplayer tab opens KenshiMP's menu" "KMP menu"; colour "and closes the map" 800 5 "$game" 1
    mark; xdotool mousemove 500 500 click 1; sleep 0.5; has "afterwards the game gets its clicks back" "game button 0 1"
  fi
  kill "$host" 2>/dev/null || true; wineserver -k 2>/dev/null || true; wait "$host" 2>/dev/null || true
done
echo "== plugin log"; tr -d '\r' < "$w/game/KenshiAoW.log"
[ "$fails" = 0 ] && echo "all good; screenshots in $out" || { echo "$fails failed"; exit 1; }
