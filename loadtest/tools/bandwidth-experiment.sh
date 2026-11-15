#!/usr/bin/env bash
# Controlled comparison of server variants for ~100 players: does each deliver the position updates clients need?
#   tools/build-variants.sh && tools/bandwidth-experiment.sh        (env: SECS, VARIANTS, LAYOUTS, FACTIONS, MEMBERS, SQUAD)
# Runs on this machine over the loopback interface, with its own port (UDP 4062 by default) and a cleared world per run.
set -u
cd "$(dirname "$0")/.."; L=$PWD; R=$L/run/bw; mkdir -p "$R"
SECS=${SECS:-26}; VARIANTS=${VARIANTS:-"base chunk chunk-unl interest interest-unl"}; LAYOUTS=${LAYOUTS:-"clusters spread hub"}
FACTIONS=${FACTIONS:-8}; MEMBERS=${MEMBERS:-13}; SQUAD=${SQUAD:-3}; PORT=${PORT:-4062}; TCK=$(getconf CLK_TCK)   # PORT: any free UDP port in 4000-4099
ss -lnu 2>/dev/null | grep -q ":$PORT " && { echo "UDP port $PORT is in use"; exit 2; }
for v in $VARIANTS; do [ -x "bin/kenshimp-server-$v" ] || { echo "missing bin/kenshimp-server-$v: run tools/build-variants.sh"; exit 2; }; done
node tools/make-roster.mjs --factions=$FACTIONS --members=$MEMBERS --squad=$SQUAD --seed=11 > "$R/roster.json"
RESULTS=${RESULTS:-$R/results.jsonl}   # where result rows go (RESULTS=... keeps a separate file)
BOTS=$((FACTIONS*MEMBERS)); [ "${RESUME:-0}" = 1 ] || : > "$RESULTS"; SP=""   # RESUME=1 keeps earlier rows and skips runs already done
trap '[ -n "$SP" ] && kill $SP 2>/dev/null; wait 2>/dev/null' EXIT
flags_for() { case $1 in clusters) echo "--spacing 3000";; spread) echo "--spacing 900";; hub) echo "--hub";; esac; }
cpu_ticks() { awk '{print $14+$15}' /proc/$1/stat 2>/dev/null; }

for layout in $LAYOUTS; do for v in $VARIANTS; do
  [ "${RESUME:-0}" = 1 ] && grep -q "\"layout\": \"$layout\", \"variant\": \"$v\"" "$RESULTS" && { echo "$layout $v: already done"; continue; }
  rm -f "$R"/world.kmpsave*
  printf '{ "serverName": "bw", "port": %s, "maxPlayers": 128, "masterServerEnabled": false, "savePath": "%s/world.kmpsave" }\n' $PORT "$R" > "$R/server.json"
  ( cd "$R"; exec "$L/bin/kenshimp-server-$v" server.json > "server-$v.log" 2>&1 < /dev/null ) & SP=$!; sleep 1.2
  ./bin/kenshimp-swarm --roster "$R/roster.json" --port $PORT --duration $SECS --ramp 40 --expect interest $(flags_for $layout) > "$R/$layout-$v.jsonl" 2>"$R/$layout-$v.err" & SW=$!
  sleep 12; t1=$(cpu_ticks $SP); sleep 8; t2=$(cpu_ticks $SP); rss=$(awk '/VmRSS/{print int($2/1024)}' /proc/$SP/status 2>/dev/null)
  cpu=$(awk -v a="${t1:-0}" -v b="${t2:-0}" -v c=$TCK 'BEGIN{printf "%.1f", (b-a)/c/8*100}')
  wait $SW 2>/dev/null
  # Let the server finish logging 104 disconnects before signalling it: the stock signal handler logs, which is not safe
  # inside a signal handler and can deadlock against the logger lock. If it still does not exit, it is my own process: force it.
  sleep 2; kill -TERM $SP 2>/dev/null; for i in 1 2 3 4 5 6; do kill -0 $SP 2>/dev/null || break; sleep 1; done
  if kill -0 $SP 2>/dev/null; then echo "   (server ignored SIGTERM: forcing)"; kill -KILL $SP 2>/dev/null; fi; wait $SP 2>/dev/null; SP=""
  python3 -I - "$R/$layout-$v.jsonl" "$layout" "$v" "$cpu" "${rss:-0}" "$SECS" >> "$RESULTS" <<'PY'
import sys,json
path,layout,variant,cpu,rss,secs=sys.argv[1:7]; secs=int(secs)
L=[json.loads(l) for l in open(path) if l.startswith('{')]
st=[x for x in L if x['type']=='stats' and 10<=x['t']<=secs-2]; de=[x for x in L if x['type']=='delivery' and 10<=x['t']<=secs-2]; fr=[x for x in L if x['type']=='freshness' and 10<=x['t']<=secs-2]
drops=sum(1 for x in L if x['type']=='event' and x.get('action')=='disconnected'); mean=lambda a: sum(a)/len(a) if a else 0
r=dict(layout=layout,variant=variant,bots=st[-1]['bots'] if st else 0,joined_min=min((s['joined'] for s in st),default=0),drops=drops,
 recs=mean([s['posRecordsPerSec'] for s in st]),kbps=mean([s['rxKBps'] for s in st]),maxpkt=max((s['maxRecordsInPacket'] for s in st),default=0),
 rtt=mean([s['rttAvgMs'] for s in st]),rttmax=max((s['rttMaxMs'] for s in st),default=0),delivery=mean([d['deliveryRatio'] for d in de]),
 expected=mean([d['expectedPerClient'] for d in de]),waste=mean([d['unexpectedShare'] for d in de]),cpu=float(cpu),rss=int(rss),
 fresh={f'd{k}':dict(n=mean([x[f'd{k}']['n'] for x in fr]),mean=mean([x[f'd{k}']['meanMs'] for x in fr if x[f'd{k}']['n']]),p95=mean([x[f'd{k}']['p95Ms'] for x in fr if x[f'd{k}']['n']]),silent=mean([x[f'd{k}']['silentShare'] for x in fr if x[f'd{k}']['n']])) for k in range(4)})
print(json.dumps(r))
PY
  tail -1 "$RESULTS" | python3 -I -c "import sys,json; r=json.loads(sys.stdin.read()); print(f\"{r['layout']:9} {r['variant']:13} joined {r['joined_min']}/{r['bots']} drops {r['drops']:<2} delivery {r['delivery']*100:5.1f}%  waste {r['waste']*100:4.1f}%  {r['kbps']/max(1,r['joined_min']):6.1f} KB/s/client  rtt {r['rtt']:.0f}ms  cpu {r['cpu']:.0f}%\"); f=r['fresh']; print('          freshness  ' + '   '.join(f\"d{k}: {f[f'd{k}']['mean']:5.0f}ms p95 {f[f'd{k}']['p95']:5.0f} silent {f[f'd{k}']['silent']*100:3.0f}% (n {f[f'd{k}']['n']:.0f})\" for k in range(4)))"
done; done
echo; echo "results: $R/results.jsonl"
