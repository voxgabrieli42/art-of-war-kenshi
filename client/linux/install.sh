#!/usr/bin/env bash
# Install or remove the KenshiMP client and the Battle Map (F1) in a Linux (Steam/Proton) copy of Kenshi. The KenshiMP steps are those of its Windows installer.
# Usage: install.sh [install|uninstall] [Kenshi folder]
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); action=${1:-install}; kenshi=${2:-}
case "$action" in install|uninstall) ;; *) echo "usage: install.sh [install|uninstall] [Kenshi folder]"; exit 2;; esac
if [ -z "$kenshi" ]; then
  for d in "$HOME/snap/steam/common/.local/share/Steam" "$HOME/.local/share/Steam" "$HOME/.steam/steam" "$HOME/.var/app/com.valvesoftware.Steam/.local/share/Steam"; do
    if [ -f "$d/steamapps/common/Kenshi/kenshi_x64.exe" ]; then kenshi="$d/steamapps/common/Kenshi"; break; fi
  done
fi
if [ -z "$kenshi" ] || [ ! -f "$kenshi/kenshi_x64.exe" ]; then echo "Kenshi not found. Run: install.sh $action \"/path/to/Kenshi\""; exit 1; fi
if pgrep -f '[k]enshi_x64\.exe' > /dev/null; then echo "Kenshi is running. Close it and try again."; exit 1; fi
if [ ! -f "$kenshi/Plugins_x64.cfg" ]; then echo "$kenshi/Plugins_x64.cfg is missing: this does not look like a complete Kenshi install."; exit 1; fi
layouts="data/gui/layout"; backup="$kenshi/KenshiMP_backup"

add_line() { # file line: append unless present, keeping the file's own line endings
  local eol=$'\r\n'
  if [ -s "$1" ]; then
    if ! grep -q $'\r' "$1"; then eol=$'\n'; fi
    if tr -d '\r' < "$1" | grep -xF -- "$2" > /dev/null; then return 0; fi
    if [ -n "$(tail -c1 "$1")" ]; then printf '%s' "$eol" >> "$1"; fi
  fi
  printf '%s%s' "$2" "$eol" >> "$1"
}
remove_line() { # file line
  [ -f "$1" ] || return 0
  local t; t=$(mktemp); awk -v want="$2" '{ l=$0; sub(/\r$/, "", l); if (l != want) print }' "$1" > "$t"; cat "$t" > "$1"; rm -f "$t"
}

if [ "$action" = install ]; then
  mkdir -p "$backup"
  for f in Plugins_x64.cfg data/mods.cfg "$layouts/Kenshi_MainMenu.layout"; do
    b="$backup/$(basename "$f").bak"
    if [ -f "$kenshi/$f" ] && [ ! -f "$b" ]; then cp -p "$kenshi/$f" "$b"; fi
  done
  cp -r "$here/files/." "$kenshi/"
  add_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiMP.Core"
  add_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiAoW"
  add_line "$kenshi/data/mods.cfg" "kenshi-online.mod"
  add_line "$kenshi/data/__mods.list" "kenshi-online"
  echo "Installed in: $kenshi"
  echo "Originals saved in: $backup"
  echo "In the game: F1 opens the Battle Map, F6 opens Kenshi's tutorial."
  echo "To play: in the main menu press F1, Multiplayer, JOIN GAME. Once connected you choose a character and a nation."
else
  remove_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiMP.Core"
  remove_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiAoW"
  remove_line "$kenshi/data/mods.cfg" "kenshi-online.mod"
  remove_line "$kenshi/data/__mods.list" "kenshi-online"
  rm -f "$kenshi/KenshiAoW.dll" "$kenshi/KenshiAoW.log" "$kenshi/KenshiMP.Core.dll" "$kenshi/$layouts/Kenshi_MultiplayerPanel.layout" "$kenshi/$layouts/Kenshi_MultiplayerHUD.layout" "$kenshi/mods/kenshi-online/kenshi-online.mod"
  rmdir "$kenshi/mods/kenshi-online" 2>/dev/null || true
  if [ -f "$backup/Kenshi_MainMenu.layout.bak" ]; then cp -p "$backup/Kenshi_MainMenu.layout.bak" "$kenshi/$layouts/Kenshi_MainMenu.layout"; fi
  echo "Removed from: $kenshi   (the originals are still in $backup)"
fi
