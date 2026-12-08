#!/usr/bin/env python3
"""Show the KenshiMP 0.3.3 client as "Art Of War". Usage: rename.py <folder with KenshiMP.Core.dll and data/>

Only words on the screen change, each in its own place and never longer than before, so no address in the DLL moves.
File names, log lines and kenshi-online.mod stay: KenshiMP, the server and saved games refer to them by name.
"""
import sys
root = sys.argv[1]

def swap(d, old, new, fill, times=1):
    old, new = old.encode(), new.encode()
    if len(new) > len(old): sys.exit(f'too long ({len(new)} > {len(old)} bytes): {new.decode()}')
    if d.count(old) != times: sys.exit(f'found {d.count(old)} times, not {times}: {old.decode()!r}')
    return d.replace(old, new + fill * (len(old) - len(new)))

p = f'{root}/KenshiMP.Core.dll'; d = open(p, 'rb').read(); size = len(d)
d = swap(d, 'KENSHI ONLINE', 'ART OF WAR', b' ', 2)                                     # the bar at the top
d = swap(d, '\0Kenshi Online v0.1.0 starting...', '\0Art Of War starting...', b' ')
d = swap(d, 'click MULTIPLAYER or press F1 for help', 'click ART OF WAR or press F1', b' ')
d = swap(d, 'Auto-connect failed. Press F1 > JOIN GAME > CONNECT to retry.', 'Already connected to the server.', b' ')   # what it means when the plugin has connected first
d = swap(d, "Multiplayer ready! Press F1 > JOIN GAME > host IP > CONNECT.", "Multiplayer ready!", b" ")
for word in ('MULTIPLAYER', 'MULTIJUGADOR', 'МУЛЬТИПЛЕЕР', 'MEHRSPIELER', 'MULTIJOUEUR', 'MULTIGIOCATORE', 'WIELU GRACZY', 'MULTIJOGADOR', '多人游戏', 'マルチプレイ', '멀티플레이'):   # the button in the main menu
    old = f'\0{word}\0'; n = len(old.encode()) - 2; d = swap(d, old, '\0' + 'ART OF WAR'.ljust(n) + '\0', b'')
for old, new in {                                                                       # the steps: the Battle Map plugin now does most of them
    "1. Anfitrión: HOST GAME (inicia KenshiMP.Server.exe).": "1. JOIN GAME > CONNECT, o SERVER BROWSER.",
    "2. CLOSE > Nueva partida > 'Multiplayer' > Confirmar.": "2. Elige personaje y facción: el mundo se abre solo.",
    "3. Espera 'Multiplayer ready' (como mucho ~90 s).": "3. Después entras solo con ese personaje.",
    "4. F1 > JOIN GAME > IP del anfitrión (él: 127.0.0.1) > CONNECT.": "F1: mapa de batalla    Enter: chat",
    "Mejor: conecta con F1 cuando el mundo ya esté cargado.\nSi conectas aquí, después inicia Nueva partida > 'Multiplayer'.": "Al conectar, eliges personaje y el mundo se abre solo.\nPuerto 27800 (UDP).",
    "1. Host: HOST GAME (starts KenshiMP.Server.exe).": "1. JOIN GAME > CONNECT, or SERVER BROWSER.",
    "2. CLOSE > New Game > 'Multiplayer' > Confirm.": "2. Pick a character and the world opens.",
    "3. Wait for 'Multiplayer ready' (at most ~90 s).": "3. Next time you go straight in with it.",
    "4. F1 > JOIN GAME > host IP (host: 127.0.0.1) > CONNECT.": "F1: battle map    Enter: chat",
    "Best: connect with F1 once the world has loaded.\nIf you connect here, then start New Game > 'Multiplayer'.": "Once connected you pick a character and the world opens.\nPort 27800 (UDP).",
}.items():
    d = swap(d, f'\0{old}\0', f'\0{new}\0', b'\0') if len(new.encode()) <= len(old.encode()) else sys.exit(f'too long: {new}')
assert len(d) == size; open(p, 'wb').write(d)

for name, old, times in (('MainMenu', 'value="MULTIPLAYER"', 1), ('MultiplayerPanel', 'value="MULTIPLAYER"', 1), ('MultiplayerHUD', 'KENSHI ONLINE', 2)):
    p = f'{root}/data/gui/layout/Kenshi_{name}.layout'; s = open(p, 'rb').read().decode()
    if s.count(old) != times: sys.exit(f'{p}: found {s.count(old)} times, not {times}: {old}')
    open(p, 'wb').write(s.replace(old, 'value="ART OF WAR"' if old.startswith('value') else 'ART OF WAR').encode())
print('shown as Art Of War')
