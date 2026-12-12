#!/usr/bin/env bash
# Build a folder you can copy to a Linux gaming PC: the community KenshiMP client, our Battle Map plugin and install.sh.
# The published installer is checked against a known hash and unpacked with 7z; it is never run.
# Usage: [SERVER=address:27800] client/linux/pack.sh [output folder, default ~/kenshi-client]      (needs curl, 7z, python3 and what battlemap/Makefile lists)
# SERVER: the game server new players find filled in. It is only written to the package, not to the repository.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); out=${1:-$HOME/kenshi-client}
commit=70b5e8f; sha=57a239076e56a21e8b71ca4bfcf7f38102f7e223de0685735ff526b36086ce26   # KenshiMP 0.3.3, for Kenshi 1.0.68 (Steam)
[ ! -e "$out" ] || { echo "$out already exists: move it away first"; exit 1; }
make -C "$here/../battlemap" > /dev/null
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
curl -fsSL -o "$tmp/setup.exe" "https://raw.githubusercontent.com/NerChyS/Kenshi_mp/$commit/release/KenshiOnline_Setup.exe"
echo "$sha  $tmp/setup.exe" | sha256sum -c --quiet
7z x -y -o"$tmp/x" "$tmp/setup.exe" > /dev/null
mkdir -p "$out/files/data/gui/layout" "$out/files/mods/kenshi-online"
cp "$tmp/x/KenshiMP.Core.dll" "$out/files/"
cp "$tmp/x/data/gui/layout/"Kenshi_*.layout "$out/files/data/gui/layout/"
cp "$tmp/x/mods/kenshi-online/kenshi-online.mod" "$out/files/mods/kenshi-online/"
python3 "$here/rename.py" "$out/files"
curl -fsSL -o "$out/LICENSE.KenshiMP" "https://raw.githubusercontent.com/NerChyS/Kenshi_mp/$commit/LICENSE"
cp "$here/../battlemap/build/KenshiAoW.dll" "$out/files/"
if [ -n "${BACKGROUND:-}" ]; then cp "$BACKGROUND" "$out/files/KenshiAoW_background.${BACKGROUND##*.}"; fi   # BACKGROUND=picture.jpg: the menu's background (a licence that allows shipping it is up to you)
cp /usr/share/doc/fonts-dejavu-core/copyright "$out/LICENSE.DejaVu-fonts"   # built into KenshiAoW.dll
cp "$here/install.sh" "$here/aow-discord.py" "$out/"
if [ -n "${SERVER:-}" ]; then [[ "$SERVER" =~ ^[A-Za-z0-9.-]+:[0-9]{2,5}$ ]] || { echo "SERVER must be address:port"; exit 2; }; echo "$SERVER" > "$out/server"; fi
echo "ready: $out"
