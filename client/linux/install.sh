#!/usr/bin/env bash
# Install or remove the KenshiMP client and the Battle Map (F1) in a Linux (Steam/Proton) copy of Kenshi. The KenshiMP steps are those of its Windows installer.
# Usage: install.sh [install|uninstall] [Kenshi folder]        (DISCORD=no install.sh: without the small service that shows your activity in Discord)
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
kenshi=$(cd "$kenshi" && pwd); layouts="data/gui/layout"; backup="$kenshi/KenshiMP_backup"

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

# KenshiMP starts as "Player" on 127.0.0.1 unless this file says otherwise. Later the plugin keeps it up to date (battlemap/src/plugin.cpp, remember).
first_settings() {
  local app="$kenshi/../../compatdata/233860/pfx/drive_c/users/steamuser/AppData/Roaming" server name="" n f
  if [ ! -s "$here/server" ] || [ ! -d "$app" ] || [ -e "$app/KenshiMP/client.json" ]; then return 0; fi
  server=$(head -1 "$here/server"); mkdir -p "$app/KenshiMP"
  while IFS= read -r f; do # the name used before, if any
    n=$(sed -n 's/^ *"playerName": *"\([A-Za-z0-9 ._-]*\)".*/\1/p' "$f" | head -1); if [ -n "$n" ] && [ "$n" != Player ]; then name=$n; break; fi
  done < <(ls -t "$app/KenshiMP"/client_*.json 2>/dev/null)
  if [ -z "$name" ]; then name="Player-$((RANDOM % 9000 + 1000))"; fi
  printf '{ "playerName": "%s", "lastServer": "%s", "lastPort": %s, "favoriteServers": ["%s"], "masterServer": "" }\n' "$name" "${server%:*}" "${server##*:}" "$server" > "$app/KenshiMP/client.json"
  echo "Server: $server   Your name there: $name (change it in JOIN GAME)"
}

# Kenshi runs inside Proton and cannot reach Discord, so a service of this user passes the activity on. See aow-discord.py.
helper="${XDG_DATA_HOME:-$HOME/.local/share}/aow-discord"; unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/aow-discord.service"
discord_off() {
  [ -e "$unit" ] || [ -e "$helper" ] || return 0
  systemctl --user disable --now aow-discord.service > /dev/null 2>&1 || true
  rm -f "$unit" "$helper/aow-discord.py"; rmdir "$helper" 2>/dev/null || true; systemctl --user daemon-reload > /dev/null 2>&1 || true
}
quoted() { printf '"%s"' "$(printf '%s' "$1" | sed -e 's/[\\"]/\\&/g' -e 's/%/%%/g' -e 's/\$/$$/g')"; } # for a systemd file
discord_on() {
  if ! command -v python3 > /dev/null || ! systemctl --user show-environment > /dev/null 2>&1; then echo "Discord: this system has no python3 or no systemd for users. To show your activity, run while you play: python3 '$here/aow-discord.py' '$kenshi/KenshiAoW.presence'"; return 0; fi
  mkdir -p "$helper" "$(dirname "$unit")"; cp "$here/aow-discord.py" "$helper/"
  printf '%s\n' "[Unit]" "Description=Art Of War: shows the Kenshi activity in Discord" "" "[Service]" "ExecStart=/usr/bin/env python3 -I $(quoted "$helper/aow-discord.py") $(quoted "$kenshi/KenshiAoW.presence")" "Restart=on-failure" "RestartSec=30" "" "[Install]" "WantedBy=default.target" > "$unit"
  if systemctl --user daemon-reload && systemctl --user enable aow-discord.service > /dev/null 2>&1 && systemctl --user restart aow-discord.service; then echo "Discord: the service aow-discord shows your activity while you play. The card on the map (F1) turns it off; DISCORD=no install.sh removes it."
  else echo "Discord: the service aow-discord did not start. See: systemctl --user status aow-discord"; fi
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
  first_settings
  if [ "${DISCORD:-}" = no ]; then discord_off; else discord_on; fi
  echo "To play: in the main menu click ART OF WAR, then JOIN GAME and CONNECT, or pick the server in SERVER BROWSER."
else
  discord_off
  remove_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiMP.Core"
  remove_line "$kenshi/Plugins_x64.cfg" "Plugin=KenshiAoW"
  remove_line "$kenshi/data/mods.cfg" "kenshi-online.mod"
  remove_line "$kenshi/data/__mods.list" "kenshi-online"
  rm -f "$kenshi/KenshiAoW.dll" "$kenshi/KenshiAoW.log" "$kenshi/KenshiAoW.presence" "$kenshi/KenshiAoW.presence.new" "$kenshi/KenshiMP.Core.dll" "$kenshi/$layouts/Kenshi_MultiplayerPanel.layout" "$kenshi/$layouts/Kenshi_MultiplayerHUD.layout" "$kenshi/mods/kenshi-online/kenshi-online.mod"
  rmdir "$kenshi/mods/kenshi-online" 2>/dev/null || true
  if [ -f "$backup/Kenshi_MainMenu.layout.bak" ]; then cp -p "$backup/Kenshi_MainMenu.layout.bak" "$kenshi/$layouts/Kenshi_MainMenu.layout"; fi
  echo "Removed from: $kenshi   (the originals are still in $backup)"
fi
