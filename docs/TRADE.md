# Trade: Crimson Caravan

Players trade goods and cats with each other, in the game (F1, **Trade**) or on Discord. A red hiver of Crimson Caravan carries them. He is fast, hard
to beat, and always arrives; on a bad day with less than he left with.

| Part | Where |
|---|---|
| Rules | `strategic-server/src/trade.js` |
| What players and the bot may ask | `strategic-server/src/caravan.js`, `botdoor.js`, `minimap.js` |
| Reading and changing saved games | `client/battlemap/src/save.hpp`, `handover.hpp`, `depot.hpp` |
| The Trade tab | `client/battlemap/src/trade.hpp` |
| The Discord bot | `discord-bot/` |

## The depot

Only what is in the depot can be traded, so nothing exists twice: goods are in a saved game, in a depot, in an offer or on the road.

After every save the plugin reads the character's saved game: cats, inventories, backpacks, animals and the storage buildings you own. The server keeps that
list, so a profile shows cats and what everything is worth, also while you are away.

To hand goods over, click them in **Trade → Goods**. It happens the next time you enter the world, or with **Do it now**: the game saves, the plugin
changes the saved game, and the game loads it. What you receive is put into free space; what does not fit stays in the depot.

Worn, locked and unique things, and bags that are not empty, count in the value but cannot be handed over. Depots end with the season.

## A trade

1. One side offers goods or cats, to one player or to everybody. Both are taken from the depot at once, with the fee: 3 % of the value, at least 10 cats. They come back if the offer is declined, taken back, or not answered within 2000 days.
2. The other side accepts, gives their part and pays their own 3 %.
3. The hiver packs for 12 days, takes the goods there, and brings the other side's goods back. He goes 30 map units a day along the roads, around trouble where he can.

Days are days of the war: 10 seconds each with `play.sh`.

**Trouble.** Each stretch of road has a chance of 2 % to be attacked; more by unowned places (+4 %), bands of outlaws (+8 %) and foreign armies (+6 %).
The attackers are bandits, beak things, skin bandits or something worse. If he wins he loses 1 to 3 days. If not, 4 to 11 days and 20 to 80 % of what he is carrying.

**Escort.** Either side can hire, also while he is on the road. The price grows with the way that is left.

| | Strength | Most | Cats, from |
|---|---|---|---|
| The hiver himself | 80 | | |
| Guard | 15 | 6 | 40 |
| Mercenary | 35 | 4 | 120 |

**Insurance.** Before he leaves, either side can insure both directions. Whatever is stolen is paid in cats to the one who was to receive it. The price
is the loss to be expected plus a quarter, at least 2 % of the value. An escort makes it cheaper.

Everything is paid with cats from the depot, in the game or on Discord. No real money is involved.

## Trade routes

A completed or running trade can be repeated every 40 to 5000 days, 2 to 50 times, with up to five stops in cities (three from Discord). The other side must agree. Each journey
costs a share of the value, half from each side.

| Company | Speed | Strength | Share | At least |
|---|---|---|---|---|
| Crimson Caravan | 14 | 110 | 8 % | 60 |
| Scarlet Haulers | 9 | 70 | 4 % | 30 |
| Vermilion Vanguard | 11 | 170 | 14 % | 120 |

If a depot lacks goods or cats, that journey is missed; three in a row end the route. A late caravan delays the next one.

## The Discord bot

Rich Presence cannot hold a bot: it is only the card on a player's profile. So there are two things:

- **Rich Presence** (the plugin) shows "Crimson Caravan" with the destination and a countdown while your goods travel, and a button **Trade with me** that takes others to your Discord server. Put its invitation in `strategic-server/data/discord.json`: `"trade": "https://discord.gg/…"`.
- **The bot** writes in one channel. Every journey has a message with a small map, position, time left, stops and delays. It is renewed every 20 seconds.

| Command | |
|---|---|
| `/link code` | Links your character. The code is in the game: **Trade → Link Discord**. It lasts 10 minutes |
| `/profile [player]` | Cats and inventory value |
| `/depot`, `/offers`, `/track`, `/routes` | Your goods, offers, journeys and routes. Only you see the answer |
| `/offer` | Goods or cats for goods or cats, to a player or to everybody, with guards, mercenaries and insurance |
| `/route` | Repeats one of your trades |

Accepting, declining, guards, mercenaries and insurance are buttons. It speaks the language of who asks, and Spanish in the channel.

### Set it up

1. In the [developer portal](https://discord.com/developers/applications) create an application called `Crimson Caravan`. It should have its own: a token used by two programs mixes up their connections.
2. **Bot → Reset Token**, and copy it. It is a secret: whoever has it is the bot. No privileged intents are needed.
3. Invite it: `https://discord.com/oauth2/authorize?client_id=<APPLICATION ID>&scope=bot+applications.commands&permissions=52224` (see the channel, send messages, embed links, attach files).
4. In Discord turn on **Settings → Advanced → Developer Mode**, right click the channel, **Copy Channel ID**. The same on the server's name gives the server's ID.
5. Write in `~/.env.services`, never in the repository:

   ```
   CARAVAN_TOKEN=…
   CARAVAN_CHANNEL=…
   CARAVAN_GUILD=…
   ```

   `CARAVAN_GUILD` is optional; with it the commands belong to that server only. `CARAVAN_LANG=en` makes the channel English.
6. `npm --prefix discord-bot ci`, then start the servers with `loadtest/tools/play.sh`. It starts the bot too. Its log is `loadtest/run/play/caravan.log`. If the bot stops, the servers go on.

## Requests

For players, on the map port (4043), with the player's key as in `BATTLEMAP.md`: `GET /v1/trade?name=`, `GET /v1/goods?name=` and `POST /v1/trade` with `{"name": …, "do": {"type": …}}`.

For the bot, only on the dashboard's local port (4040), with `Authorization: Bearer <data/bot.key>`. The file is made by itself.

| Request | Answer |
|---|---|
| `GET /api/caravan/state?since=` | News since that number, journeys, offers, people, goods, places |
| `GET /api/caravan/map/<journey>.png` | The small map |
| `GET /api/caravan/profile?who=`, `mine?user=` | By Discord id |
| `POST /api/caravan/do` | `{"user": …, "do": {"type": …}}` |

Orders: `offer`, `accept`, `decline`, `cancel`, `hire`, `insure`, `route`, `accept_route`, `end_route`, and for the game `plan`, `begin`, `finish`, `stock`, `goods`, `link`, `unlink`.

## Kenshi's saved games

Saved games and game data are lists of records. All numbers are little endian, texts are a length and bytes. After a header (type 15, 16 or 17) come the highest
record number and the number of records. A record: instance count, type, number, name, id, flags; then named lists of booleans, floats, integers, 3- and 4-vectors, texts, file names and references; then instances (id, target, position and rotation, states).

| What | Where |
|---|---|
| Cats | `quick.save`, the record of type 56, `player money` |
| The player's characters | `platoon/Nameless_*.platoon`: instances of a squad (30) with a character state (36) whose `owner faction ID` is `204-gamedata.base`, and an inventory (41) |
| Storage | `zone/*.zone`: the same with a building state (35) |
| A thing | Type 42, an instance of its inventory: `base data sid`, `quantity`, `quality`, `level`, `section`, `inventory x`, `inventory y` |
| Sizes, prices, names | The game's own `data/*.base`, `*.mod` and the active mods |

A file that would not be written back byte for byte the same is never changed. Goods are only put into a person's first 7 × 7 squares, backpacks, animals and finished general chests.

**A handover that is interrupted** goes on the next time. The journal in `%APPDATA%\KenshiMP\aow-trade\<server>\<saved game>` goes from `begun` to `ready` to
`applied` or `undone`, and the server closes each number once. The files as they were are kept in `<number>\old`, for the last ten.

## Limits

- The server trusts what a player's own game reports, as the multiplayer mod does. Somebody who edits their saved game has those goods. The first game to report a kind of goods fixes its price.
- Loading an older saved game by hand brings back goods that were handed over since.
- The hiver exists on the maps, not as a character that walks through Kenshi.
- **Do it now** loads the game while connected. Outside the real game that could only be tried with a stand-in.

## Tests

```bash
cd strategic-server && node --test                       # rules, requests, small map
npm --prefix discord-bot ci && node --test discord-bot/test/   # the bot against an imitation of Discord
make -C client/battlemap build/save && client/battlemap/build/save <folder of saved games> <empty folder> <game data files>
SAVE=<a saved game> DATA=<folder with .base and .mod files> client/battlemap/test/run.sh   # the plugin under Wine, with a real handover
```
