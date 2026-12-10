#!/usr/bin/env bash
# Test of the Windows installer under Wine, on an imitation of Steam with Kenshi in a second library. Usage: test.sh [installer.exe]
set -euo pipefail
exe=$(realpath "${1:-$HOME/kenshi-download/ArtOfWarKenshi.exe}"); src=${SRC:-$HOME/kenshi-client}; here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d); export WINEPREFIX="$t/wine" WINEDEBUG=-all DISPLAY=; trap 'wineserver -k 2>/dev/null || true; rm -rf "$t"' EXIT
fail=0; check() { if eval "$2"; then echo "ok   $1"; else echo "FAIL $1"; eval "${3:-true}"; fail=1; fi; }
wineboot -i > /dev/null 2>&1; c="$WINEPREFIX/drive_c"
k="$c/Juegos de Ángel/SteamLibrary/steamapps/common/Kenshi"; steam="$c/Program Files (x86)/Steam"
mkdir -p "$steam/steamapps" "$k/data/gui/layout"; echo game > "$k/kenshi_x64.exe"; echo "old menu" > "$k/data/gui/layout/Kenshi_MainMenu.layout"
printf '"libraryfolders"\n{\n "0" { "path"  "C:\\\\Program Files (x86)\\\\Steam" }\n "1" { "path"  "C:\\\\Juegos de Ángel\\\\SteamLibrary" }\n}\n' > "$steam/steamapps/libraryfolders.vdf"
printf 'PluginFolder=.\r\nPlugin=RenderSystem_Direct3D11_x64' > "$k/Plugins_x64.cfg"          # no line ending at the end
printf 'Espada del Le\xf3n.mod\nOtro.mod\n' > "$k/data/mods.cfg"                               # one accent in Latin-1, Linux line endings
cp -r "$k" "$t/before"; run() { wine "$exe" "$@" 2>/dev/null | tr -d '\r'; }
check "without Steam it says so and changes nothing" '! run install > "$t/o" && grep -q "No encuentro" "$t/o" && diff -r "$t/before" "$k"' 'cat "$t/o"'
wine reg add 'HKCU\Software\Valve\Steam' /v SteamPath /d 'c:/program files (x86)/steam' /f > /dev/null 2>&1
check "it finds Kenshi in a second library, with spaces and accents" 'run install > "$t/o" && grep -q "Instalado en: .*Ángel" "$t/o"' 'cat "$t/o"'
app=$(find "$c/users" -type d -path '*AppData/Roaming' | head -1); json="$app/KenshiMP/client.json"; server=$(head -1 "$src/server" 2>/dev/null || true)
if [ -n "$server" ]; then
  check "KenshiMP starts with the server and a name of its own" 'node -e "const j=JSON.parse(require(\"fs\").readFileSync(process.argv[1]));process.exit(j.lastServer+\":\"+j.lastPort===process.argv[2]&&j.favoriteServers[0]===process.argv[2]&&/^Player-[0-9]{4}$/.test(j.playerName)?0:1)" "$json" "$server"' 'cat "$json"'
  rm "$json"; echo '{ "playerName": "Cao Cao", "lastPort": 1 }' > "$app/KenshiMP/client_7.json"; echo '{ "playerName": "Player" }' > "$app/KenshiMP/client_8.json"; run install > /dev/null
  check "a name used before is kept" 'grep -q "\"Cao Cao\"" "$json"' 'cat "$json"'; cp "$json" "$t/json"; echo '{ "playerName": "Other" }' > "$app/KenshiMP/client_9.json"
fi
check "every file arrives whole" '(cd "$src/files" && find . -type f -exec sha256sum {} +) | (cd "$k" && sha256sum -c --quiet)'
check "the licences arrive" '[ "$(ls "$k/KenshiAoW_licenses" | wc -l)" = 2 ]'
check "the plugins are on lines of their own" '[ "$(tr -d "\r" < "$k/Plugins_x64.cfg" | tail -3 | paste -sd,)" = "Plugin=RenderSystem_Direct3D11_x64,Plugin=KenshiMP.Core,Plugin=KenshiAoW" ]' 'cat "$k/Plugins_x64.cfg"'
check "the mod list keeps its accent and line endings" 'cmp "$k/data/mods.cfg" <(printf "Espada del Le\xf3n.mod\nOtro.mod\nkenshi-online.mod\n")' 'xxd "$k/data/mods.cfg"'
check "an unknown Kenshi gets a warning" 'grep -q "no es el 1.0.68" "$t/o"'
cp -r "$k" "$t/once"; run install > /dev/null; check "installing twice changes nothing" 'diff -r "$t/once" "$k" && { [ -z "$server" ] || cmp "$t/json" "$json"; }'
check "nothing temporary is left" '! find "$k" -name "*.aow-new" | grep .'
printf '#include <windows.h>\nint main() { Sleep(20000); }\n' > "$t/s.c"; x86_64-w64-mingw32-gcc -o "$t/kenshi_x64.exe" "$t/s.c"; wine "$t/kenshi_x64.exe" 2>/dev/null & s=$!; sleep 3
check "it refuses while Kenshi is open" '! run uninstall > "$t/o" && grep -q "está abierto" "$t/o" && diff -r "$t/once" "$k"' 'cat "$t/o"'
kill "$s" 2>/dev/null || true; wineserver -k; sleep 1
run uninstall > "$t/o"; rm -rf "$k/KenshiMP_backup"; printf '\r\n' >> "$t/before/Plugins_x64.cfg"; rm -f "$k/data/__mods.list"; find "$k" -type d -empty -delete
check "uninstalling puts everything back" 'diff -r "$t/before" "$k"' 'cat "$t/o"'
if [ -f "${KENSHI_EXE:-$HOME/kenshi-files/kenshi_x64.exe}" ]; then cp "${KENSHI_EXE:-$HOME/kenshi-files/kenshi_x64.exe}" "$k/kenshi_x64.exe"; run install > "$t/o"; check "the real 1.0.68 gets no warning" 'grep -q "Instalado en" "$t/o" && ! grep -q "Aviso" "$t/o"' 'cat "$t/o"'; fi
[ "$fail" = 0 ] && echo "all good" || exit 1
