#!/usr/bin/env bash
# Build the server variants used by tools/bandwidth-experiment.sh, each in its own object directory.
set -euo pipefail
cd "$(dirname "$0")/.."
build() { v=$1; shift; echo "== building $v ($*)"; make -j4 V="$v" "$@" "bin/kenshimp-server-$v" 2>&1 | grep -E "error|Error" || true; ls -la "bin/kenshimp-server-$v" | awk '{print "   ok:", $5, "bytes"}'; }
build base
build chunk CHUNK=1
build chunk-unl CHUNK=1 UP=0
build interest CHUNK=1 INTEREST=1
build interest-unl CHUNK=1 INTEREST=1 UP=0
make -j4 bin/kenshimp-swarm 2>&1 | grep -E "error" || true
echo "done"
