#!/usr/bin/env bash
# Bots that join the running game server and walk in a line behind the first real player, to see other players in a real Kenshi.
# Usage: companions.sh [how many, default 3, at most 15]      Start it at any time; Ctrl+C sends them away.
# They wait until a player is in, so the player keeps the host role, and leave when the player does. GAME_PORT as in play.sh.
# Their names (Companion 1, 2...) stay in the list of players until the season ends.
set -euo pipefail
cd "$(dirname "$0")/.."; n=${1:-3}; port=${GAME_PORT:-27800}; api=${MAP_URL:-http://127.0.0.1:4043}
[[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le 15 ] || { echo "usage: companions.sh [1-15]"; exit 2; }
[ -x bin/kenshimp-swarm ] || { echo "build it first: make V=aow AOW=1 MAXP=16 bin/kenshimp-swarm"; exit 2; }
curl -s -m 3 -o /dev/null "$api/v1/season" || { echo "no live map at $api: start play.sh first"; exit 1; }
# The server makes any player who comes from 127.0.0.1 the host, so they use this machine's network address.
host=$(hostname -I | tr ' ' '\n' | grep -E '^[0-9.]+$' | head -1); [ -n "$host" ] || { echo "this machine has no network address"; exit 1; }
r=$(mktemp); bots=""
trap 'trap - EXIT INT TERM; [ -z "$bots" ] || kill "$bots" 2>/dev/null || true; wait || true; rm -f "$r"' EXIT; trap 'exit 0' INT TERM
node -e 'const n=+process.argv[1];console.log(JSON.stringify({factions:[{id:1,name:"Companions",members:Array.from({length:n},(_,i)=>({name:`Companion ${i+1}`,entities:1}))}]}))' "$n" > "$r"
online() { curl -s -m 5 "$api/v1/map" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).players.filter(p=>p.online&&!/^Companion \d+$/.test(p.name)).map(p=>p.name).join(", "))}catch{}})'; }
show='process.on("SIGINT", () => {}); let at = Date.now();
  require("readline").createInterface({ input: process.stdin }).on("line", (l) => {
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m.type === "event" && ["joined", "rejected", "disconnected", "follow"].includes(m.action)) console.log(m.text);
    if (m.type === "companions" && Date.now() - at > 15000) { at = Date.now(); console.log(`${m.seen} walking, the last one ${Math.round(m.farthest)} units behind, at most ${Math.round(m.offPath)} off the path`); }
  });'
while true; do
  echo "waiting for a player..."; who=""; while [ -z "$who" ]; do who=$(online || true); [ -n "$who" ] || sleep 3; done
  echo "$who is in: sending $n"
  bin/kenshimp-swarm --roster "$r" --host "$host" --port "$port" --duration 86400 --ramp 1 --follow > >(node -e "$show") & bots=$!
  # The bots leave when the character they follow does. A player who leaves from the main menu never had one, so ask the server too.
  gone=0; while kill -0 "$bots" 2>/dev/null; do sleep 3; if [ -n "$(online || true)" ]; then gone=0; elif [ $((++gone)) -ge 4 ]; then echo "nobody left"; kill "$bots" 2>/dev/null || true; break; fi; done
  wait "$bots" || true; bots=""; sleep 3
done
