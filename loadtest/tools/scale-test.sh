#!/usr/bin/env bash
# Run the swarm at several sizes against the local load-test server and print a summary table.
# usage: tools/scale-test.sh "16:3 32:3 64:3 64:5"   (bots:squad pairs)   [duration seconds, default 12]
set -euo pipefail
cd "$(dirname "$0")/.."
PAIRS=${1:-"16:3 32:3 64:3"}; DUR=${2:-12}; PORT=${PORT:-4050}
printf "%-6s %-6s %-8s %-7s %-9s %-10s %-9s %-8s %-8s %-8s\n" bots squad joined/n ents/pk "rec/s" "client KB/s" "rtt avg" "rtt max" "srv cpu%" "srv MB"
for pair in $PAIRS; do
  n=${pair%%:*}; sq=${pair##*:}
  fac=$(( n >= 8 ? 8 : n )); mem=$(( (n + fac - 1) / fac ))
  node tools/make-roster.mjs --factions=$fac --members=$mem --squad=$sq --seed=7 > run/roster-$n-$sq.json
  pm2 stop kmp-loadtest-server >/dev/null 2>&1; rm -f run/server/world.kmpsave run/server/world.kmpsave.bak run/server/world.kmpsave.tmp; pm2 start kmp-loadtest-server >/dev/null 2>&1; sleep 1.5
  pid=$(pm2 pid kmp-loadtest-server | head -1)
  ./bin/kenshimp-swarm --roster run/roster-$n-$sq.json --port $PORT --duration $DUR --ramp 40 > run/scale-$n-$sq.jsonl &
  sp=$!; sleep $(( DUR - 4 )); cpu=$(ps -o %cpu= -p $pid | tr -d ' '); rss=$(( $(ps -o rss= -p $pid) / 1024 )); wait $sp || true
  python3 -I - "$n" "$sq" "$cpu" "$rss" run/scale-$n-$sq.jsonl <<'PY'
import sys,json
n,sq,cpu,rss,path=sys.argv[1:]
st=[json.loads(l) for l in open(path) if '"type":"stats"' in l]
done=[json.loads(l) for l in open(path) if '"type":"done"' in l][-1]
tail=st[-4:]
avg=lambda k: sum(s[k] for s in tail)/len(tail)
print(f"{n:<6} {sq:<6} {str(done['joined'])+'/'+n:<8} {max(s['maxRecordsInPacket'] for s in tail):<7} {avg('posRecordsPerSec'):<9.0f} {avg('rxKBps'):<10.0f} {avg('rttAvgMs'):<9.1f} {max(s['rttMaxMs'] for s in tail):<8} {cpu:<8} {rss}")
PY
done
