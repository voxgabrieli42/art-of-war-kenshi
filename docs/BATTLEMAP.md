# Battle Map

The live war map inside Kenshi. `client/battlemap` builds `KenshiAoW.dll`, an Ogre plugin that Kenshi loads next to the
KenshiMP client. It reads the strategic server's map API, draws over the game, and takes a player who joins a server into the world.

| Key | What it does |
|---|---|
| F1 | Open or close the Battle Map |
| F6 | Kenshi's own tutorial window (it was on F1) |
| Tab | Next tab: map, factions, command, government, trade, play |
| Wheel, drag, arrows, `+` `-` | Zoom and move |
| J / K | Next / previous event |
| F / T | Fit the map / show or hide territory |
| 1 to 9 (Command) | Choose that army |
| Click, Shift+click (Command) | Choose an army, add one |
| Right click (Command) | The chosen armies march there, or attack it if you are at war |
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

## Command

For whoever leads troops: the ruler, marshals, the two high commanders and the general of each army. Choose one or more armies and
right-click a place. Armies cannot cross a nation at peace: there, the right button asks the ruler whether to declare war first. The side panel shows morale, food and the army's units. Click units to choose some of them; with none chosen, an order goes to the whole army:

| Order | What it does |
|---|---|
| Line | Nothing special |
| Assault | Hits harder, loses more |
| Hold | Defends better, attacks less |
| Flank | Hits hardest, but only while other units keep the enemy busy in front |
| Skirmish | Fewer losses |
| Forage | Finds food; weak in a fight |
| Reserve | Rests and recovers morale |
| Sabotage | Special forces against walls and forts |

Units can also be named, split, joined, given a leader, made special forces (sections of 2 to 5) or detached to march alone. These are the
armies of the strategic map. They are not characters walking in Kenshi's world: the game server cannot place soldiers there yet.

**Serving in a unit.** Anybody who commands nothing can join an army or one of its units here, and leave it. A commander also adds
others with "Add a member". The member stays with the unit when it is joined, detached or merged into another army. It is a post, not extra troops.

## You on the map

The green mark is you and the blue ones are online players of your own nation. Nobody else is shown, and other nations do not see you. The card
at the bottom right has your nation, role, nobility (imperial house or estate), unit, the nearest place and whose land it is; "Find me" goes there.
Positions come from the game server and are placed with `BRIDGE_MAP` (see `bridge.js`). Its default has not been checked against the real map, so they are approximate.

## War table

Every army in the field carries a mobile headquarters, usually a tent, with a map laid flat on a table in the middle.
Officers of the army's nation and of its allies stand around it and plan with small iron pieces. One soldier figure
is a squad. Camps, forts, vehicles, cities and bridges are single pieces, roads, marches and enemy lines are drawn as
lines, and occupied ground is an area. Each nation's pieces carry its flag colour, so several allies can plan at the
same table and still tell whose plan is whose. A piece with `side: enemy` is what that officer believes the enemy has there.

- **It is a prediction.** Nothing on the table is checked against the world, and the public map never shows it.
- **It can change at any time.** An officer moves, relabels or removes only the pieces of their own nation; "clear" sweeps them all.
- **It is lost with the tent.** When the army is destroyed, disbanded or merged into another, the simulation removes its table on the next day.
- **There is room for 300 pieces.** At most 120 belong to one nation, a line or area has up to 48 points, and a label up to 40 characters.

| Request | What it does |
|---|---|
| `GET /v1/table?name=<player>` | The tables this player may stand at: armies of their nation and of its allies |
| `GET /v1/table?name=<player>&army=<id>` | One table: its pieces, the nations on it with their colours, and `rev`, which grows with every change |
| `POST /v1/table` `{ name, army, edit }` | One change. `edit` is `{op:"add", kind, side, at:[x,y] \| path:[[x,y],…], label}`, `{op:"move", id, at \| path}`, `{op:"label", id, label}`, `{op:"remove", id}` or `{op:"clear"}` |

Both need the player's key (`Authorization: Bearer …`). Positions are in map units, like the rest of `/v1/map`. Kinds:
`squad`, `vehicle`, `camp`, `fort`, `city`, `bridge` (a point); `road`, `march`, `front` (a line); `occupation` (an area).
A lost table answers 404 with `code: table_lost`.

**Still to do in the game.** The tent with its table and the iron figures are Kenshi assets (an FCS building and its meshes),
and the plugin still has to open this table when a player uses the tent. The server side is done (`strategic-server/src/wartable.js`).

## Discord

While you play, Discord can show "Playing Art Of War" with your role, nobility and nation, the nearest place, your unit and the time played. It is a place
name, never coordinates. Anybody who sees your profile sees it, enemies too: the button on the card switches between everything, without my position, and nothing.

The owner of the server sets it up once; players do nothing:

1. In the [Discord developer portal](https://discord.com/developers/applications) create an application called `Art Of War`. That name is what Discord shows.
2. Copy its Application ID into `strategic-server/data/discord.json`: `{ "app": "123456789012345678" }`. It is public, not a secret. The running server reads it by itself.
3. Optional: `"map": "https://…"` adds a "Live map" button, which only other people see; `"image": "name"` shows a picture uploaded under Rich Presence, Art Assets; `"trade": "https://discord.gg/…"` adds "Trade with me". Discord shows two buttons at most.

The plugin talks to the Discord app on the same computer ([RPC over IPC](https://docs.discord.com/developers/topics/rpc.md)). Nobody signs in and no key is kept.
The Social SDK would do the same for this; it is needed only for friends, invitations, chat or voice, and requires its own DLL.

On Linux the game runs inside Proton and cannot reach Discord. The plugin writes `KenshiAoW.presence` in Kenshi's folder and a small service of the user,
`aow-discord` (`client/linux/aow-discord.py`), passes it on. `install.sh` adds it and `install.sh uninstall` removes it; `DISCORD=no install.sh` leaves it out. Its log: `journalctl --user -u aow-discord`.

## Government

Five pages, with a button only for what your rank or office may decide: **Court** (offices, the imperial house, estates, secret
rebellions), **Edicts**, **Treasury** (funds, pay, movements, cities), **Colonies** and **Other nations** (envoys, war, spies, bribes, threats,
abductions, bandits and tribes). A nation that is no empire has the first and the last. The rules are in `DESIGN.md`, section 10.8.

## Trade

Goods and cats against those of other players, carried by a red hiver you can follow on the map; escorts, insurance and trade routes; also from Discord. See `TRADE.md`.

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
no password, so keep it on a private network. It never shows spies. Where players are is only in `/v1/me`: your own place and that of players of your nation. Only `POST /v1/play`, `POST /v1/order` and `POST /v1/trade` change anything, and all need the player's key.

| Request | Answer |
|---|---|
| `GET /v1/map` | Everything the plugin draws, in one document (with an `ETag`) |
| `GET /v1/regions` | Nine regions: who holds how many places, events, last event |
| `GET /v1/factions` | Status and power score of every nation |
| `GET /v1/events?region=&since=&until=&limit=&offset=` | Events, newest first. Times are days; `limit` is at most 500 |
| `GET /v1/assets?kind=army,caravan&bbox=x_min,y_min,x_max,y_max` | Armies and caravans |
| `GET /v1/season` | Number, id, start, end and seconds left |
| `GET /v1/me?name=` | That player's characters, and while online `you` (role, nobility, unit, place, friends). Needs `Authorization: Bearer <64 hex>` |
| `POST /v1/play` | Pick or create a character and its nation, all or nothing. Same header |
| `GET /v1/realm?name=` | The government of that player's nation, as much as their rank may see. Same header; the player must be online |
| `POST /v1/order` | `{"name": …, "order": {"type": …}}`: an order to that nation. Answers `{"order": {"ok": false, "reason": …}}` when it is refused. Same header |
| `GET /v1/trade?name=`, `GET /v1/goods?name=`, `POST /v1/trade` | Trade, see `TRADE.md`. Same header |
| `GET /v1/stream?region=` | Server-sent events: `hello`, `event`, `heartbeat` every 20 s |

At most 600 requests a minute per address (`X-RateLimit-*` headers, then 429 with `Retry-After`).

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
build/preview map.json outdir es Player 1600 900 realm.json      # also Command and Government, from a saved /v1/realm document; presses every button
make build/locate && build/locate kenshi_x64.exe      # does the plugin recognise this executable?
test/run.sh               # run the DLL in a stand-in game under Wine: keys, clicks, three frame formats, joining, Discord, screenshots (ONLY=join: without the formats)
../linux/test_discord.py  # the Linux helper with an imitation of Discord
```

The stand-in game is not Kenshi: it checks the hooks and the drawing, not Kenshi's own reaction to them. The stand-in Discord follows the published protocol; what the real one accepts is not checked.
