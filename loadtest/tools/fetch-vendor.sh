#!/usr/bin/env bash
# Fetch the third-party libraries the load-test build needs, at the exact commits the upstream KenshiMP project pins.
set -euo pipefail
cd "$(dirname "$0")/.."
fetch() { name=$1; url=$2; sha=$3
  rm -rf "vendor/$name"; mkdir -p "vendor/$name"
  ( cd "vendor/$name" && git init -q && git remote add origin "$url" && git fetch -q --depth 1 origin "$sha" && git checkout -q FETCH_HEAD && echo "$name @ $(git rev-parse --short HEAD)" )
}
fetch enet   https://github.com/lsalzman/enet.git   2662c0de09e36f2a2030ccc2c528a3e4c9e8138a
fetch spdlog https://github.com/gabime/spdlog.git   27cb4c76708608465c413f6d0e6b8d99a4d84302
fetch json   https://github.com/nlohmann/json.git   9cca280a4d0ccf0c08f47a99aa71d1b0e52f8d03
echo "now run: make"
