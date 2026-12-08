# Battle Map

The live war map inside Kenshi. `client/battlemap` builds `KenshiAoW.dll`, an Ogre plugin that Kenshi loads next to the
KenshiMP client. It reads the strategic server's map API, draws over the game, and takes a player who joins a server into the world.

| Key | What it does |
|---|---|
| F1 | Open or close the Battle Map |
| F6 | Kenshi's own tutorial window (it was on F1) |
| Tab | Next tab: map, factions, play |
| Wheel, drag, arrows, `+` `-` | Zoom and move |
| J / K | Next / previous event |
| F / T | Fit the map / show or hide territory |
| Esc | Close |

The **Multiplayer** tab opens KenshiMP's menu (JOIN GAME), which used to be on F1. The text follows the game's language: Spanish or English.

## Joining a server

KenshiMP only opens the connection and leaves the player in the main menu. The **Play** tab does the rest, and opens by itself
once the player is connected and still in the main menu:

1. **Character:** pick one of this season's characters or name a new one (at most 8). Body and face are chosen in Kenshi's own editor.
2. **Nation:** none, join one that takes players, or found one. With no free land left, a small border place of a big computer-led nation breaks away for the player.
3. **World:** a new character gets the Multiplayer start; a known one loads its saved game.

A player who comes back skips all of that: the last character played, if this computer has its saved game, enters the world after 6 seconds.
Any click or key stops the count and shows the characters. It only happens on a new connection, not on returning to the main menu.

**What the plugin adds to KenshiMP's menu.** SERVER BROWSER only notes the chosen server down and waits for the player to load a game;
the plugin then presses JOIN GAME and CONNECT, and also REFRESH when the list opens. It finds the buttons by their fixed places in KenshiMP 0.3.3.
KenshiMP also saves its settings to one file and reads another, so it always starts as "Player" on 127.0.0.1. The plugin takes the real server and
name from KenshiMP's log (`KenshiOnline_<process>.log`) and writes `client.json`, the file KenshiMP does read. The installers write the first one.

The game is saved 60 s after entering the world, then every 10 minutes, or with **Save now**. If the plugin does not recognise
the game's executable, it shows what to do by hand instead.

**What is shared.** The strategic world (nations, wars, armies, places) and whatever KenshiMP synchronises. Each computer still runs
its own copy of Kenshi's world, and saved games stay on the player's computer: on another one, the character starts again there
but keeps its nation and rank.

**Whose character it is.** KenshiMP knows players only by name. The plugin makes a random key for each server
(`%APPDATA%\KenshiMP\aow-<host_port>.key`), and the first key that plays under a name owns it. A player who loses the file needs the
owner of the server to clear it: `curl -X POST 'http://127.0.0.1:4040/api/accounts/forget-key?uid=kmp:<name, with _ for spaces>'`. This protects the characters, not the
KenshiMP connection or its chat commands, which still trust the name.

## Seasons

A world lasts 63 real days (9 weeks; `SEASON_DAYS` changes it) and survives restarts. Players are told 24 hours, 1 hour and 10 minutes before
the end. Then the world is archived in `data/archive/season-<n>-<id>.json` and a new one begins, without characters or nations of players.
`loadtest/tools/play.sh` restarts both servers for it and keeps the old game world in `loadtest/run/play/archive`.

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

On its own port (4043) because the dashboard has controls and must stay local. `MAP_HOST` (default `127.0.0.1`)
and `MAP_PORT` move it; `MAP_API=0` turns it off. `loadtest/tools/play.sh` opens it to the network so players can reach it: it has
no password, so keep it on a private network. It never shows spies or where players are. Only `POST /v1/play` changes anything.

| Request | Answer |
|---|---|
| `GET /v1/map` | Everything the plugin draws, in one document (with an `ETag`) |
| `GET /v1/regions` | Nine regions: who holds how many places, events, last event |
| `GET /v1/factions` | Status and power score of every nation |
| `GET /v1/events?region=&since=&until=&limit=&offset=` | Events, newest first. Times are days; `limit` is at most 500 |
| `GET /v1/assets?kind=army,caravan&bbox=x_min,y_min,x_max,y_max` | Armies and caravans |
| `GET /v1/season` | Number, id, start, end and seconds left |
| `GET /v1/me?name=` | That player's characters. Needs `Authorization: Bearer <64 hex>` |
| `POST /v1/play` | Pick or create a character and its nation, all or nothing. Same header |
| `GET /v1/stream?region=` | Server-sent events: `hello`, `event`, `heartbeat` every 20 s |

At most 240 requests a minute per address (`X-RateLimit-*` headers, then 429 with `Retry-After`).

## How the plugin works

The map uses no game addresses. Entering the world does need the game's new game, load and save functions: `src/locate.hpp` finds them by
the shape of their code, not by fixed addresses, and gives up unless every piece is found. Checked against the 1.0.68 (Steam) executable
only; the one RE_Kenshi starts has not been checked.

- **Screen:** it hooks `IDXGISwapChain::Present`. A worker thread draws the picture in memory and the hook only copies it over the finished frame, without touching Ogre's Direct3D state. Frames with multisampling cannot be copied to; the log says so.
- **Keys and mouse:** it filters DirectInput. The game never sees F1, and sees F6 as F1. While the map is open it sees no new key presses, clicks or wheel.
- **Server:** the one KenshiMP connected to in this session (its log), or else the last one (`%APPDATA%\KenshiMP\client*.json`), port 4043. To use another, put `server=host:port` in `KenshiAoW.cfg` next to the DLL.
- **Entering the world:** new game, load and save are orders left in Kenshi's own save manager, on the game's own thread. The game carries them out as if they came from its menu.
- **Log:** `KenshiAoW.log` next to the DLL.

## Build and test

```
cd client/battlemap
make                      # build/KenshiAoW.dll
make preview && build/preview map.json outdir es      # draw a saved /v1/map document to PNG files
make build/locate && build/locate kenshi_x64.exe      # does the plugin recognise this executable?
test/run.sh               # run the DLL in a stand-in game under Wine: keys, clicks, three frame formats, joining, screenshots (ONLY=join: just joining)
```

The stand-in game is not Kenshi: it checks the hooks and the drawing, not Kenshi's own reaction to them.
