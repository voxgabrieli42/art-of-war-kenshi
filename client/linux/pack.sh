#!/usr/bin/env bash
# Build a folder you can copy to a Linux gaming PC: the community KenshiMP client plus install.sh.
# The published installer is checked against a known hash and unpacked with 7z; it is never run.
# Usage: client/linux/pack.sh [output folder, default ~/kenshi-client]      (needs curl and 7z)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=${1:-$HOME/kenshi-client}
commit=70b5e8f; sha=57a239076e56a21e8b71ca4bfcf7f38102f7e223de0685735ff526b36086ce26   # KenshiMP 0.3.3, for Kenshi 1.0.68 (Steam)
[ ! -e "$out" ] || { echo "$out already exists: move it away first"; exit 1; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/setup.exe" "https://raw.githubusercontent.com/NerChyS/Kenshi_mp/$commit/release/KenshiOnline_Setup.exe"
echo "$sha  $tmp/setup.exe" | sha256sum -c --quiet
7z x -y -o"$tmp/x" "$tmp/setup.exe" > /dev/null
mkdir -p "$out/files/data/gui/layout" "$out/files/mods/kenshi-online"
cp "$tmp/x/KenshiMP.Core.dll" "$out/files/"
cp "$tmp/x/data/gui/layout/"Kenshi_*.layout "$out/files/data/gui/layout/"
cp "$tmp/x/mods/kenshi-online/kenshi-online.mod" "$out/files/mods/kenshi-online/"
curl -fsSL -o "$out/LICENSE.KenshiMP" "https://raw.githubusercontent.com/NerChyS/Kenshi_mp/$commit/LICENSE"
cp "$here/install.sh" "$out/"
echo "ready: $out"
