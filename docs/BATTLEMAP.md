# Battle Map

The live war map inside Kenshi. `client/battlemap` builds `KenshiAoW.dll`, an Ogre plugin that Kenshi loads next to the
KenshiMP client. It reads the strategic server's public map API and draws over the game.

| Key | What it does |
|---|---|
| F1 | Open or close the Battle Map |
| F6 | Kenshi's own tutorial window (it was on F1) |
| Tab | Switch between the map and the factions |
| Wheel, drag, arrows, `+` `-` | Zoom and move |
| J / K | Next / previous event |
| F / T | Fit the map / show or hide territory |
| Esc | Close |

The **Multiplayer** tab opens KenshiMP's menu (JOIN GAME), which used to be on F1. The text follows the game's language: Spanish or English.

## What it shows

**Map.** Each place claims the ground around it, further out the bigger its garrison. An army standing on enemy ground claims
some too, so the front moves with the troops and not only when a city falls. Red line: front between nations at war. Red
stripes: ground either side could hold. Boxes with a number: armies and their troops; red arrows are attacks, red rings are sieges.

**Factions.** Ruler and title, share of the map and main region, armies, cities, cats, trade routes, allies and power.
The power score goes from 0 to 1000. Each part compares a nation with the strongest one of the moment:

| Part | Points | Measured by |
|---|---|---|
| Military | 300 | troops in garrisons and armies, weighted by the nation's unity |
| Territory | 250 | places, with towns counting double and cities triple |
| Economy | 200 | cats in reserve |
| Diplomacy | 150 | influence: 3 per ally, 4 per vassal, 1 per trade route, -3 for being a vassal |
| Trade | 100 | open trade routes |

The nations and places are the strategic server's own, not Kenshi's original factions and cities.

## The map API

Read-only, on its own port (4043) because the dashboard has controls and must stay local. `MAP_HOST` (default `127.0.0.1`)
and `MAP_PORT` move it; `MAP_API=0` turns it off. `loadtest/tools/play.sh` opens it to the network so players can reach it: it has
no password, so keep it on a private network. It never shows spies or where players are.

| Request | Answer |
|---|---|
| `GET /v1/map` | Everything the plugin draws, in one document (with an `ETag`) |
| `GET /v1/regions` | Nine regions: who holds how many places, events, last event |
| `GET /v1/factions` | Status and power score of every nation |
| `GET /v1/events?region=&since=&until=&limit=&offset=` | Events, newest first. Times are days; `limit` is at most 500 |
| `GET /v1/assets?kind=army,caravan&bbox=x_min,y_min,x_max,y_max` | Armies and caravans |
| `GET /v1/stream?region=` | Server-sent events: `hello`, `event`, `heartbeat` every 20 s |

At most 240 requests a minute per address (`X-RateLimit-*` headers, then 429 with `Retry-After`).

## How the plugin works

It uses no game addresses, so one DLL serves every Kenshi build, including the one RE_Kenshi starts.

- **Screen:** it hooks `IDXGISwapChain::Present`. A worker thread draws the picture in memory and the hook only copies it over the finished frame, without touching Ogre's Direct3D state. Frames with multisampling cannot be copied to; the log says so.
- **Keys and mouse:** it filters DirectInput. The game never sees F1, and sees F6 as F1. While the map is open it sees no new key presses, clicks or wheel.
- **Server:** the address KenshiMP last used (`%APPDATA%\KenshiMP\client*.json`), port 4043. To use another, put `server=host:port` in `KenshiAoW.cfg` next to the DLL.
- **Log:** `KenshiAoW.log` next to the DLL.

## Build and test

```
cd client/battlemap
make                      # build/KenshiAoW.dll
make preview && build/preview map.json outdir es      # draw a saved /v1/map document to PNG files
test/run.sh               # run the DLL in a stand-in game under Wine: keys, clicks, three frame formats, screenshots
```

The stand-in game is not Kenshi: it checks the hooks and the drawing, not Kenshi's own reaction to them.
