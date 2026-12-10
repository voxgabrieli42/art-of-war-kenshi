# Art Of War Kenshi: Design Doc

Status: draft v0.1, 2026-11-15. Living document; add ideas at the bottom.

## 1. Vision
A persistent Kenshi multiplayer world where players form gangs that grow into factions, nations and
empires. Strategic layer: interactive map, sieges, moving frontlines, diplomacy, trade routes,
hierarchy, law, bounties. Players are generals commanding squads; faction leaders have RTS-style control.
Community-hostable servers; we host one flagship server.

## 2. Player-count reality
| Tier | Players | Basis |
|---|---|---|
| Prototype | 8-16 | Existing projects (KenshiMP line) claim up to 16 |
| Target | 24-32 | Needs interest management, squad caps, server-side NPC sim |
| Stretch | 50+ | Needs region sharding or major engine-side work |
| Strategic layer | 100+ | Map/diplomacy/economy are lightweight and engine-independent |

One mod claims 200 players (Nexus 2183, early access). UNVERIFIED. Research task R1.
Hosting: the shared staging host (12 GB / 10 cores, Linux, no sudo) fits the strategic server only.
The game server side likely needs Windows hardware of our own.

## 3. Architecture
```
  [Kenshi client + plugin (C++ DLL)]  <--ENet/UDP-->  [Game sync server]
              |                                              |
              +----------- game bridge protocol -------------+
                                    |
                         [Strategic server]  <-- REST/WebSocket --> [Web map + diplomacy UI]
                                    |
                                 Postgres
```
- **Game plugin:** DLL loaded through RE_Kenshi, using KenshiLib to hook the engine. In-game UI via MyGUI.
- **Game sync server:** entity/position sync, interest management. Candidate: reuse KenshiMP.Server.
- **Strategic server (Mod 1, ours):** authoritative world-state: factions, territory graph, treaties,
  wars, frontline simulation, economy, trade routes, law, bounties. Independent of the engine,
  testable with a bot swarm before any game integration.
- **One protocol** between game and strategic server so later mods are modules, not forks.

### Host constraints (this machine)
Own Postgres `gabriel_dev`; ports 4000-4099 only; own pm2 only; no Docker/Redis.

## 4. Existing projects (cloned under ../research/, read-only)
| Dir | License | Last commit | Notes |
|---|---|---|---|
| The404Studios_Kenshi-Online | MIT | 2026-06-04 | Origin of the KenshiMP codebase. 16 players, alpha. |
| NerChyS_Kenshi_mp | MIT | 2026-10-26 | Fork, fixed for Kenshi 1.0.68, installer. Newest. |
| zeroit789_kenshi-coop | MIT | 2026-09-23 | Fork/continuation, CREDITS.md. |
| nhoral_KenshiCoop | AGPL-3.0 | 2026-08-10 | Different codebase (RE_Kenshi plugin, Steam P2P tunnel). Copyleft. |
| BFrizzleFoShizzle_RE_Kenshi | GPL-3.0 | 2026-09-05 | Plugin loader/hook framework. |
| BFrizzleFoShizzle_KenshiLib | GPL-3.0 | 2026-09-05 | Engine headers/reversing. |

Common modules in the KenshiMP line: Common, Core, Injector, Server, MasterServer, Scanner, tests.

### Licensing implications
- MIT code (KenshiMP line) can be reused with attribution and the license notice kept.
- GPL-3.0 / AGPL-3.0 code (RE_Kenshi, KenshiLib, nhoral/KenshiCoop): anything derived or linked must
  be released under the same terms. Decide early whether our game plugin is open source.
  Prefer to keep the strategic server as a separate process under our own license.
- Verify each LICENSE yourself before copying any code.

## 5. Mod 1: Strategic layer
1. **World model:** towns as graph nodes; cells with terrain; factions; treaties; wars.
2. **Frontline simulation (tick-based):** per-cell influence per faction from troop presence, supply,
   garrison, morale, towns captured. Frontline = boundary where controller changes. Territory flips at threshold.
3. **Interactive map + diplomacy tab:** web UI, live WebSocket updates; later an in-game overlay.
4. **Hierarchy and permissions:** Emperor -> officers -> members. Orders, firing, expulsion, jailing,
   police, special laws. All server-enforced.
5. **Faction archetypes:** Warmonger (military bonuses, economic penalties) vs Economic/Builder.
6. **Trade routes:** set in diplomacy tab; caravans with guards and merchant managers; reserve
   containers viewable by the owning nation; live and deferred trade offers; text/voice chat.
7. **Bounties and bounty hunters.**
8. **Gang -> nation progression:** camps -> outposts -> colonies -> nations/kingdoms by size.
9. **Offline players:** sent to a bed, dormant; activatable only by authorized members.

## 6. Sun Tzu-inspired mechanics
- Logistics: supply depots and lines; cutting supply causes attrition (main driver of frontline movement).
- Terrain: six terrain types as cell modifiers (accessible, entangling, temporizing, narrow, precipitous, distant).
- Five factors (Way, Heaven, Earth, General, Method) -> visible war-readiness score.
- Sieges are costly: escalating upkeep for attackers; favors speed and preparation.
- Intelligence: fog of war, scouts, spies (five types), feints and false troop reports.
- Morale and momentum (shi); rout cascades; war exhaustion forcing peace.
- Diplomacy: casus belli, war score, negotiated peace, vassals and tribute, breakable alliances.
- Internal stability: legitimacy, corruption, unrest.

## 7. Risks
- Engine limits (single-threaded sim, entity count) cap in-game players regardless of design.
- Griefing: new-player protection, offline raid shield, anti-harassment rules for jail/bounty.
- Economy sinks and inflation.
- Admin tooling: moderation, logs, rollbacks.
- Licensing (see section 4).

## 8. Research tasks
- R1: Verify the 200-player Nexus mod: sync design, source availability, real-world testing.
- R2: Read KenshiMP.Server and Core: what is authoritative, tick rate, per-entity sync cost.
- R3: Check Kenshi version compatibility (1.0.68) and the plugin load path (injector vs RE_Kenshi).
- R4: Decide fork-vs-own for the game bridge.
- R5: Decide license for our code.

## 9. Roadmap
1. Strategic server skeleton + world model + tick loop + API.
2. Web map and diplomacy UI.
3. Bot swarm simulating 100 players.
4. Game bridge prototype (8-16 players). In progress: 15 bots and a stand-in player work (`BRIDGE.md`, "More than two players"); a real client with others in view is the next test.
5. Law, bounties, trade routes, offline-player system.
6. Scale to target tier.

## 10. Living world: NPC wars (spiritual successor to "Dynamic Wasteland")
Goal: NPC factions wage war on each other and change the map even when few players are online,
and player factions appear on the same territory map as full participants.

Note: the original mod could not be found by search (2026-11-15); the spec below comes from the
project owner's description, not from the original. If the owner names the exact mod page, review
it for features worth matching.

- **One faction model for NPCs and players.** NPC factions are AI-controlled instances of the same
  Faction type as player factions; the frontline simulation (section 5.2) treats them identically.
- **NPC strategy AI** per faction (archetype: warmonger / builder / opportunist): picks targets,
  raises troops, declares war, makes peace, forms and breaks alliances. Runs on the strategic server.
- **Dynamic world events:** raids, sieges, civil wars and succession, leader death causing power
  vacuums, refugee waves, plague. Hooks for in-game events later via the game bridge.
- **Players on the map:** player factions' territory, frontlines and wars are drawn alongside NPC
  ones; players can ally with, fight, or be dragged into NPC wars, and take NPC towns.
- **Population scaling:** NPC AI aggression and activity scale with how few players are online so
  the world stays alive but doesn't overrun empty servers; tunable per server.
- **Persistence and fairness:** NPC wars continue while players are offline, with an offline-base
  shield so a player faction is never wiped out while nobody is playing (cap on losses per day).
- **Observability:** a world log/feed ("X besieged Y", "Z fell") on the web map for spectators and
  Discord/chat integration.
- Related existing mods to review for ideas (not copy): Living World, Reactive World,
  Kenshi Kaizo, Universal Wasteland Expansion (search results, unverified).

### 10.1 Rise and fall of nations (implemented: ../strategic-server, `npm run sim`, `npm test`)
Deterministic, seeded simulation on a graph of sites (120 by default). One tick = one in-game day.
- **Homeless bands -> nations.** Wandering squads with no base move toward fertile free land, found a
  camp when large enough, grow (logistic population), and an automatic build algorithm picks
  buildings by need (farm/housing when crowded, walls/barracks when threatened, temples when
  unstable, mines/markets for income). Tiers: camp -> outpost -> village -> town -> city.
  Nations colonise free neighbouring land. Rank label by size: gang, band, kingdom, realm, empire.
- **Cohesion drives decline.** Each nation has cohesion 0-100. It falls with overextension (many
  sites), distance from the capital, war exhaustion, bankruptcy and lost capitals; it rises with
  temples and builder archetype. Random succession crises hit large states.
- **Secession (cohesion < 25):** a distant region breaks away as a new nation with a share of the
  treasury; it starts in a civil war with its parent (45%), allied with it (20%) or neutral.
- **Collapse (cohesion < 8):** the nation shatters into 2-4 successor states ("Rome splits"), which
  pairwise go to war, ally or stay neutral. One successor keeps the parent's identity.
- **Extinction:** nations with no land die; survivors become wandering bands, restarting the cycle.
  Disasters (plague, famine, drought) and razing free land so new bands can settle.
- **Diplomacy:** archetypes (warmonger, builder, opportunist) decide war, peace, alliances and
  betrayal. Allies are called into wars. Supply lines (distance to the capital, cut-off provinces
  fight at 35%) and momentum affect combat.
- **Players** are the same Faction type with `ai:false`, so they appear on the same map, can declare
  war and be fought, and are never split by the AI rules.
- **Measured, 4 seeds x 3000 ticks:** ~20 secessions, 2-7 collapses, 80-120 nations founded and an
  equal number destroyed per run; largest state reached 12-19 sites. Numbers are untuned first-pass.
- **Known limits:** all constants are placeholders; no fog of war, spies or terrain movement costs
  yet; NPC aggression does not yet scale with online player count; `npm run sim -- --svg=250`
  writes map frames to `out/` (renderer not yet visually reviewed).

### 10.2 Live dashboard
`strategic-server/src/server.js`, port 4040, bound to 127.0.0.1 only (controls, no auth; rejects
non-local Host/Origin headers). Under pm2 as `art-of-war-kenshi`.
- Live map (SSE stream), a card per nation with its actions grouped by category
  (war, conquest, diplomacy, growth, upheaval, disaster), a filterable global feed, and a list of
  fallen nations with how and when they died. Click a place on the map to focus that nation.
- Every nation, leader and place gets a generated lore-style name (`src/names.js`): warbands,
  builder compacts and trading syndicates by archetype, "Crew/Wanderers" for founding bands,
  "Free X" for secessionists, "Western X"/"X Remnant" for successor states; place names from terrain.
- Bot players: scripted player-type factions (`bots=N`), respawned when destroyed, to exercise the
  player code path. They stand in for the 100-player swarm of the roadmap at the strategic layer only;
  they do not connect to the Kenshi game server.

### 10.3 Trade, bounties, espionage, offline protection (implemented, 20 tests)
All in `strategic-server/src/sim.js`; players and AI use the same functions (`establishRoute`,
`guardRoute`, `placeBounty`, `recruitSpy`, `setPlayerOnline`, `estPower`).
- **Caravan routes:** two nations that are not at war and are linked by a path of at most 10 days
  open a route (30 gold, max 3 each). Both earn gold from capital population and markets, and gain a
  little cohesion. War cuts a route at once. Enemies holding ground on the road raid it (4%/day per
  hostile place, 0.8% for bandits in unclaimed land); guards cut raid chance by 70% and cost upkeep;
  three raids on an unguarded route cut it. Builders and opportunists open routes readily.
- **Bounties:** any nation can post a bounty (min 20 gold, held in escrow) on a rival's leader. Wandering
  bands act as hunters: the chance rises with the reward and the number of bands and falls with the
  capital's garrison. A successful hunt replaces the leader (NPC nations lose 12 cohesion; players
  respawn at their bed), and the paid band recruits more members. Unclaimed bounties expire after
  300 days with a 50% refund; a destroyed target refunds 70%.
- **Espionage / fog of war:** each nation builds spy networks per neighbour (25 gold, +25%, decays
  slowly). With no spies the AI misjudges an enemy's strength by up to +/-50%; with a full network it
  sees exactly. Each recruit has a 10% chance of being caught, which costs gold and makes the target
  resent the spymaster (a grudge raises its war incentive).
- **Offline protection:** a player faction that is asleep takes 35% damage, its capital cannot be
  captured, it can lose at most 2 places per absence, and the AI is less eager to attack it. Bot players
  go to bed and return on their own; humans call `setPlayerOnline`.
- **Newcomer protection:** a nation founded by a real player cannot be attacked for 360 days unless it attacks first. Added after the first
  real Kenshi session (2026-12-08), where a player's nation was wiped out 39 days (about 7 minutes) after it was founded, with the player online.
- **Activity scaling:** NPC war-declaration frequency is multiplied by `clamp(1.3 - 0.04 x onlinePlayers,
  0.6, 1.3)`: a quiet server gets busier NPCs, a crowded one calmer NPCs. Tunable constants, not
  validated against real play.
- **Dashboard:** new categories (trade, bounties, intrigue, presence), dashed caravan routes on the map,
  a Board tab with live bounties and routes, asleep/protected and intel badges.
- **Not yet:** the original "guard troops and merchant managers" per route are abstracted into a single
  guard flag; no spy sabotage or deception; routes ignore terrain.

### 10.4 Faction hierarchy and law (implemented: `strategic-server/src/hierarchy.js`, 21 tests)
- **Ranks:** recruit < member < officer < governor / marshal / steward < ruler. Every nation has named members
  (up to 3 + 2 x places, max 40), exactly one ruler, and a title that grows with size and temperament
  (Warchief -> Warlord-Emperor for warmongers, Foreman -> Emperor for builders, Boss -> Autarch for traders).
  Recruits arrive over time and from absorbed wandering bands; humans join as `kind: 'player'` members.
- **Jobs:** gatherer (+income), builder and engineer (cheaper building), researcher and scientist (research
  -> tech levels, +income and +defence), soldier (faster recruitment), guard (caravan escort), merchant
  (+trade income), police (detect crime). Jailed members contribute nothing.
- **Orders** (`issueOrder`, also `POST /api/faction/:id/order`): assign_job, fire, expel, jail, release,
  promote, demote, set_law, recruit, build (any building incl. forts, over slot limits), reinforce
  (march troops between own places). Permission matrix: only the ruler writes law and expels; a steward
  commands anyone below and may promote up to officer; a marshal commands soldiers/guards/police and moves
  troops; a governor commands only their own province; nobody targets the ruler or acts on equals.
  Build and march orders take days and are carried out by members themselves; low-loyalty members refuse
  (about 40% at loyalty 0, never at 100). AI rulers do all of this on their own every 10 days.
- **Law:** seven offences (trespass, theft, smuggling, assault, desertion, corruption, sedition), each
  punished by nothing (legal), fine, jail or banishment. Defaults differ by temperament (traders tolerate
  smuggling and graft; warmongers jail and banish). Members commit crimes at a rate driven by temper, loyalty,
  idleness and low justice; police raise detection (15% to 85%). Seniority earns leniency. Banished members may
  defect to a neighbour and hand it intelligence about their old nation.
- **Justice (0-100)** rises when punishment fits the crime and falls with unpunished crime, over-harsh
  sentences and lax ones. It shifts member loyalty and feeds cohesion (so lawlessness feeds collapse).
  Rulers tighten a law when an offence keeps going unpunished and soften harsh minor laws when calm.
- **Links to the rise-and-fall systems:** a disloyal governor in a fraying nation can raise a revolt early,
  lead his province out and become the new nation's ruler; successor states and secessions split the
  court by geography; a hunted ruler is succeeded by the strongest officer; a sacked capital can kill the
  ruler; captured places cost members' lives or send them fleeing.
- **Dashboard:** open any nation to see its court (laws with dropdowns, members with job selectors and
  Fire / Jail / Expel buttons, justice bar, crime stats, income/build/police modifiers) and act as its ruler.
  Verified by driving the real page in jsdom (`out/domtest/smoke.mjs`), not in a real browser.
- **Known gaps:** no dedicated military rank structure below marshal (squads are abstract garrisons),
  no trials by human judges, no pardons or appeals, laws are per offence not per class, crime rates and
  job effects are untuned first guesses, and orders are per-member rather than squad-wide.

### 10.5 Persistence, diplomacy and armies (implemented)
- **Save and resume** (`src/persist.js`, `data/world.json`): the whole world, including the random
  generator's internal state, is saved every 30 s, on shutdown and on demand (`POST /api/save`), and resumed
  on start. A world saved and restored nine times in a row follows exactly the same course as one that never
  stopped (tested). Writes are atomic (temp file + rename). An unreadable save is moved aside as
  `world.json.corrupt-<time>` and a fresh world starts. `FRESH=1` ignores any save.
- **War score, peace terms and vassals:** each war scores captures (2 per place, 4 for a capital).
  At peace a clear winner (score gap >= 2) takes tribute (20% of the loser's gold, max 400), and a crushing
  one (gap >= 5) may make the loser a vassal for 200 days (60% chance). A vassal pays its lord a daily
  tribute, resents it, fights in its lord's wars (70% answer the call to arms), cannot be attacked by or
  attack its lord except in a war of liberation, and revolts when the lord's cohesion is below 30 while its
  own is above 50. Civil wars and human players are never forced into terms. Wars have a reason (conquest,
  revenge, liberation, oath, defence); a war of pure conquest costs the aggressor 2 cohesion.
- **Armies** (`src/armies.js`): raised from a garrison (2 gold per soldier, limit 1 + places/3), led by a
  member of the court (marshal first), they march place to place. Marching time depends on distance,
  terrain (plains 1x .. mountains 2.2x) and season (winter 1.5x, spring 1.1x). An army needs supply: it
  refills on friendly land and drains abroad; with none it suffers attrition (worse in winter) and loses
  morale. A besieged place is attacked with morale, general skill and supply behind it; walls and forts
  multiply the defence and cost the besieger men every day, and a long siege wears morale down. Armies of
  warring nations meeting at a place fight a field battle. A broken army (morale < 15) flees home, loses
  30%, and its general is lost 25% of the time. Capturing a place leaves part of the army as its garrison.
  AI rulers raise armies when at war, pick the weakest target they judge they can beat 1.7:1 (their estimate
  is blurred unless they have spies there), and disband idle armies. Humans use the same orders
  (`raise_army`, `march_army`, `retreat_army`, `disband_army`; ruler or marshal only).
- **Known gaps:** armies cannot split or merge, there are no cavalry/siege-engine unit types, no
  ambushes or feints, no naval or caravan-escort roles, and combat constants are first guesses.

### 10.6 The bridge to the game (implemented on the strategic side: `docs/BRIDGE.md`)
- **What it is:** a TCP, newline-delimited-JSON protocol (v1) between a Kenshi game server plugin and the
  strategic server, on port 4042 (local by default). Uplink: players joining and leaving, positions, kills,
  crimes, founding and joining factions, and in-game commands run through the same permission matrix as the
  dashboard. Downlink: a numbered, resumable stream of world events, territory changes, wars/alliances/vassals,
  armies and jail notices, plus direct replies.
- **Security:** a per-connection HMAC proof over a fresh nonce (the shared key never crosses the network),
  lockout after 5 failures, rate limits, size and range limits on everything, idle and auth timeouts, a key file
  created `0600` and git-ignored, and secrets (espionage) never sent. A holder of the key is trusted for player identity.
- **Delivery:** every broadcast has a consecutive `seq`; reconnecting with `resume` + the last `epoch` replays exactly
  what was missed; a restart, a world reset or a buffer overflow produces a fresh snapshot instead. (The epoch was
  added after reading the docs against the code showed that restarts silently reset the numbering.)
- **Accounts:** player id -> faction and member are saved with the world. After a restart everyone starts offline
  (under protection) until their game server reports them again.
- **Verified:** 36 bridge tests (including a client rebuilt only from messages matching the real world after 1,200
  days, and real-socket tests), and a separately written C++ client (own SHA-256/HMAC, checked against the RFC 4231
  and NIST vectors) that interoperates over TCP and is refused with a wrong key.
- **Not verified / not built:** the Kenshi plugin itself; map calibration (placeholder bounds, flagged
  `calibrated:false` until `BRIDGE_MAP` is set); the Windows branch of the C++ client; several game servers at once;
  spawning garrison NPCs in-game; player-approved recruiting; TLS (use a private network).

### 10.7 The game-server module and map calibration (built and tested on Linux)
- **Where the "plugin" lives:** in the Kenshi *dedicated server* (`KenshiMP.Server`), not the game client. The server already
  sees every join, position, kill and chat line, runs as an ordinary process I can build and drive with bots here, and is the
  one place a cheating client cannot skip. `loadtest/patches/linux-loadtest.patch` hooks it behind `-DAOW_BRIDGE` (off by default).
- **`aow_game_bridge.hpp`:** a threaded client so the 20 Hz game loop never blocks on the network (60,000 queued calls cost
  under half a second with nothing listening; the queue is bounded; `stop()` returns promptly). It reconnects with backoff,
  resumes from the last `seq` and `epoch`, and re-announces online players.
- **`!aow` chat commands** (the game client swallows `/aow`) (`aow_chat.hpp`): ordinary game chat becomes the control surface: found a nation, join, set laws, run a
  court, raise and march armies, ask your status. Replies and territory notices come back as private system messages;
  commands are never broadcast to other players.
- **Verified end to end** (`loadtest/tools/e2e-bridge.sh`, 21 checks): bots drive the patched game server, which talks to a real
  strategic server. Includes a real outage: the strategic server is killed mid-run and restarted; the game server never stalls,
  no player is dropped, the bridge reconnects and resynchronises from a fresh snapshot, and every player is re-announced.
  (My first version of that test was vacuous: it killed a subshell and left the real server running. It now proves the port was freed.)
- **Map calibration:** the bridge records where players really go; `tools/calibrate-map.js` turns that into bounds (ignoring the
  most extreme 0.5% so a teleport cannot stretch the map), reports coverage and whether the current map is too small in each
  direction, and applies the result to the running server and its saved config. The built-in default (+/-147,456) is an
  **unverified candidate** from a community post and stays flagged uncalibrated until measured.
- **Known limits:** player ids derive from display names (anyone can claim a name until real account ids exist); nations are sent
  as faction ids with no mapping to real Kenshi factions yet; jail only notifies; garrison NPCs are not spawned; nothing here has
  run inside a real Kenshi client.

### 10.8 Governments of the great empires (implemented: `empire.js`, `intrigue.js`, `colonies.js`, `units.js`, `realm.js`)
A nation with 8 places becomes an empire by itself; a ruler may proclaim one with 4. It ends when only 2 places are left. Players use the **Command** and **Government**
tabs in the game (`BATTLEMAP.md`); computer-led empires govern themselves by the same rules.

- **Imperial house:** emperor, empress, heir apparent, princes, kinsmen and eunuchs. They are born, age (60 days are a year) and die. The heir replaces the emperor; the counsellor-in-chief rules while the heir is a child.
- **Offices:** counsellor-in-chief, Palace Secretariat (drafts edicts), Chancellery (reviews them and may send harsh ones back), Imperial Secretariat (carries them out), Censorate (finds bribes and plots), the chamberlains of the Treasury, the Palace Guard, Justice and Dependencies, the High Field Commander and the General of Cavalry. An empty or bought office works badly. Governors and their provinces (10.4) are the local administration, and the laws and courts of 10.4 still hold.
- **Officials** are recruited by recommendation, examination or patronage, hold a grade and are paid by it. Badly paid ones are easy to bribe.
- **Money:** spare income goes to three funds: war, cities and politics. They pay for campaigns and supplies, for enlarging places, and for movements (loyalists, reformers, war party). Money that lies idle is embezzled, less so under a good Censorate.
- **Edicts** travel outwards from the capital, so far places hear them later. They reach another nation only if a messenger takes them there, and messengers can be caught.
- **Princes and dukes** hold estates with their own troops. The emperor can call those up, set a warden over an estate, or take it back. Princes can hold office or go abroad as envoys.
- **Intrigue:** foreign officials can be bribed, threatened, abducted, ransomed, or sent home as puppets. A person under control gives away secrets and money, and may hold back or bring over an army. Players cannot be controlled this way.
- **Secret rebellions:** a plot gathers support, sometimes with foreign gold, until the Censorate finds it or it rises and splits the realm. A plot has a hard-to-guess number that its members pass on.
- **Bandits and tribes** can be enlisted by force, with gold, or through good will earned with gifts.
- **Colonies,** at most one for every four places. *Military:* troops get land that was conquered within the last 720 days, are supplied by convoy until they feed themselves, and then send grain and cats home. *Farming:* peasants inland, with livestock of the state; soldiers can be quartered there. The state takes 60% of each harvest. Each colony has a tax governor and a tax magistrate under the Chamberlain of the National Treasury. Families grow and build houses.
- **Units:** names follow the number of troops. The request also named "troop" and "company", but gave no sizes for them, so they are not used; any unit can be renamed. Members can serve in a unit without leading it (`serve_unit`); it is their post and adds no troops.

| Unit | Troops | Led by |
|---|---|---|
| Brigade | 150 or more | General, vice-general |
| Regiment | 100-149 | General, assistant general |
| Battalion | 35-99 | Major |
| Platoon | 15-34 | Sergeant |
| Squad | 6-14 | Squad leader |
| Section | 2-5 | Head of section; can be special forces |

- **High commanders** go from army to army by the emperor's order and make it stronger or faster. Emperors and great warlords can lead in person; an army the emperor raises in the capital takes the elite capital army along.
- **Limits:** all of this happens in the strategic server. Colonists, garrisons and soldiers are numbers there, not characters in Kenshi's world.

## 11. Findings from reading KenshiMP.Server (R2; NerChyS_Kenshi_mp, MIT)
Read-only review of source; nothing built or run. Line refs are to `KenshiMP.Server/server.cpp`.
- **Protocol:** ENet, 3 channels (reliable ordered / reliable unordered / unreliable sequenced),
  little-endian packed binary with an 8-byte header. Default port 27800, 20 Hz tick.
- **Hard caps:** `KMP_MAX_PLAYERS = 16`; player entity IDs 1-255; NPC IDs 256-8191;
  2048 synced entities per client; 2 MB/s host bandwidth limit (`constants.h`).
- **No interest management in practice:** `BroadcastPositions()` (line ~1043) sends every entity not
  owned by the receiver to every player every tick. The zone code exists (`zone_manager.cpp`, 3x3
  grid of 750 m zones) but is disabled there ("zone filtering disabled for small player counts").
- **Silent truncation bug:** each position packet is capped at 255 entities (`min(nearby.size(), 255)`)
  and the order comes from `unordered_map` iteration, so beyond 255 entities which ones a client sees
  is arbitrary. This alone breaks anything near 100 players or large squads.
- **Cost model:** per tick work is O(players x entities); each position record is 28 bytes.
  Illustrative estimate (not measured): 5 entities per player -> 16 players ~ 42 KB/s per client;
  32 players ~ 87 KB/s per client (2.8 MB/s total server upload, over the 2 MB/s limit);
  100 players hits the 255 cap at ~143 KB/s per client (14 MB/s total).
- **Authority:** clients are authoritative for their own entities' positions. The server validates
  ownership (`authority_validator.cpp`), rejects NaN/out-of-range coordinates, and applies distance
  checks to attacks; I did not see speed/teleport validation in `HandlePositionUpdate`.
  The first connected player is the "host"; NPC world simulation appears to live on that client
  (inferred from host assignment, not confirmed).
- **Server is single-threaded** behind one recursive mutex; fine at this scale.
- **Platform:** CMake forces WIN32 definitions and links ws2_32/winmm; `main.cpp` includes
  `Windows.h`; `upnp.cpp` and `string_convert.h` are Windows-specific. It does not build on this
  Linux host as is. `KenshiMP.TestClient` is a ready-made single bot (walks in a circle) that depends
  only on ENet and the kmp headers (plus a few `_WIN32` blocks).
- **Implication:** 24-32 players is plausible after enabling zone filtering and removing the 255 cap;
  100 players in-world needs real interest management, delta compression and likely region sharding.
  Next: a Linux build of the server plus a multi-bot swarm for load testing (not started).

### 11.1 Linux build and measured load test (done 2026-11-15; `../loadtest/`)
A patched copy of the upstream server and a new bot swarm build and run on this Linux host with
`make` (no cmake). Upstream sources in `research/` are untouched; vendored ENet/spdlog/json are at the
commits upstream pins. All source changes are in `loadtest/patches/linux-loadtest.patch`:
Linux shims (UPnP stub, no `netsh`, `rename()` for atomic save, `<cstring>`), a `-DKMP_MAX_PLAYERS_VALUE`
build flag (default 16 upstream), and one behavioural fix (below).
- **Confirmed bug: no client can move.** The server never sets `authority = Player` on client-spawned
  entities, so `ServerAuthorityValidator` rejects every position update (71 rejections in 4 s from the
  stock test client). Our copy sets it in `HandleEntitySpawnReq`; the results below are for that
  patched server. Worth checking against upstream's current head before relying on this finding.
- **Confirmed: 16-player cap is hard-coded.** `ServerConfig::Load` clamps `maxPlayers` to
  `KMP_MAX_PLAYERS` (16), so `server.json` cannot raise it.
- **Confirmed: 255-entity truncation.** Wire format check: `S2C_EntitySpawn` has no `generation` field
  although `MsgEntitySpawn` in `messages.h` lists one (header is stale; test client matches the wire).
- **Saved worlds persist stale entities.** The server reloads `world.kmpsave` on start; orphans are only
  purged after 30 s. This silently inflated my first scale numbers (95 vs 45 records/packet) until I
  cleared the save between runs. Always do that when benchmarking.

Results (localhost, 20 Hz, 12-14 s each, world cleared per run; swarm is single-threaded; host shared):
| bots | squad | records/packet | records/s received | all clients KB/s | server CPU | server RAM |
|---|---|---|---|---|---|---|
| 16 | 3 | 45 (exact) | 14,391 | 399 | 3% | 4 MB |
| 32 | 3 | 93 (exact) | 58,732 | 1,619 | 5% | 5 MB |
| 64 | 3 | 189 (exact) | 241,803 | 6,649 | 14% | 6 MB |
| 64 | 5 | **255 (capped; 319 needed)** | 317,722 | 8,733 | 18% | 8 MB |
| 104 | 2 | 206 | 359,914 | 9,897 | 23% | 25 MB |
| 104 | 3 | **255 (capped; 309 needed)** | 435,146 | 11,960 | 25% | 45 MB |
Reading: server CPU and memory are not the bottleneck at ~100 bots on localhost; **data volume is**:
every client is sent every entity every tick, so total send grows with bots^2 x squad size
(~12 MB/s at 104 bots, which no home uplink carries), and the 255-record cap starts hiding entities at
~85 bots x 3 or 51 bots x 5. Average client-measured RTT rose from ~12 ms (16 bots) to ~25-50 ms
(64-104 bots); part of that may be the swarm itself, not the server. At 104 bots, 3 dropped
during a 14 s run (104 -> 101) with no rejections; cause not yet determined.
Caveats: this measures only the network/sync server. The real cost at 100 players is Kenshi clients
simulating and rendering hundreds of remote entities, which this test does not touch.
How to reproduce: `cd loadtest && make && pm2 start bin/kenshimp-server --name kmp-loadtest-server
--interpreter none --cwd run/server -- server.json && tools/scale-test.sh "16:3 64:3 100:3" 12`.
Swarm refuses non-local hosts by design.

Follow-up experiments on the 104-bot test (35 s runs; server variants built with `make FRAG=1` or
`CHUNK=1`; the default build is unchanged upstream behaviour):
- **Why bots drop at ~100:** upstream sends each client's position update with flags `0`. Any packet over
  one datagram (~40+ records) is then sent by ENet as *reliable* fragments. With ~100 peers at 20 Hz the
  reliable backlog grows (RTT ~40 ms) until peers hit the 10-15 s timeout set by `enet_peer_timeout`.
  Baseline: 8-14 drops per 30-35 s. 64 bots at similar traffic: 0 drops. 104 bots with only 1 entity
  each (similar total traffic): still 9 drops, so it depends on peer count with oversized packets, not on bytes.
- **My swarm is not the cause:** its loop gap stayed at 8-13 ms.
- **`UNRELIABLE_FRAGMENT` flag:** 0 drops, RTT 10 ms, but only ~85k of ~435k records/s arrive (~80% loss).
- **Chunking to <=44 records per packet** (fits one datagram, removes the 255 cap): 0 drops, RTT 11 ms,
  max 44 records/packet, but only ~80k records/s arrive, and client throughput sits at 2.26 MB/s, almost
  exactly the server's `KMP_UPSTREAM_LIMIT` of 2 MB/s. So once packets are truly unreliable, ENet's
  bandwidth cap throttles delivery to the configured limit.
- **Interpretation:** the upstream design cannot deliver full updates to ~100 players: either it escapes
  the bandwidth cap by sending reliably and collapses around 100 peers, or it respects the cap and delivers
  ~20% of updates. The fix has to reduce data (interest management by zone, delta/quantized updates, lower
  rate for distant entities), not just change packet flags.
- **Follow-up done:** the chunked, interest-managed and uncapped variants were compared properly in section 11.2.

### 11.2 Controlled comparison for ~104 players (loopback, 2026-11-15)
Raw rows: `loadtest/results/bandwidth-2026-11-15.jsonl`. Reproduce: `loadtest/tools/build-variants.sh` then
`loadtest/tools/bandwidth-experiment.sh` (about 20 minutes).

**Variants** (each built into its own directory so no flag leaks): `base` is the upstream behaviour; `chunk` sends each
client's updates in packets that fit one datagram (<= 44 records); `-unl` removes the 2 MB/s upstream cap; `interest` adds
zone filtering (a client hears only about its own zone and the 8 around it). **Layouts:** `clusters` = 8 isolated bases
(a client needs ~36 entities), `spread` = overlapping territories (~133), `hub` = all 104 players in one place (~309).
104 bots, 3 entities each, 20 Hz, 26 s per run, steady state measured over seconds 10-24.

**Metrics.** *Delivered* is the share of the position updates a client should receive that actually arrived, judged against
what the layout implies (every entity in its 3x3 zone neighbourhood at 20 Hz), not against what the server chose to send.
*Wasted* is the share of received data about entities outside that neighbourhood.

| layout (entities a client needs) | variant | players kept | delivered | wasted | per-client KB/s | server upload MB/s | RTT | server CPU |
|---|---|---|---|---|---|---|---|---|
| clusters (~36) | base | 100/104 | 69% | 88% | 120 | 11.7 | 45 ms | 28% |
| clusters (~36) | chunk | 104/104 | 14% | 88% | 24 | 2.4 | 11 ms | 19% |
| clusters (~36) | chunk-unl | 104/104 | 99% | 88% | 170 | 17.2 | 10 ms | 35% |
| clusters (~36) | **interest** | 104/104 | **97%** | 0% | 20 | **2.0** | 10 ms | **10%** |
| clusters (~36) | interest-unl | 104/104 | 99% | 0% | 20 | 2.0 | 11 ms | 10% |
| spread (~133) | base | 102/104 | 67% | 58% | 117 | 11.7 | 42 ms | 29% |
| spread (~133) | chunk | 104/104 | 14% | 56% | 24 | 2.4 | 12 ms | 17% |
| spread (~133) | chunk-unl | 104/104 | 99% | 57% | 170 | 17.2 | 11 ms | 38% |
| spread (~133) | interest | 104/104 | 28% | 0% | 21 | 2.1 | 11 ms | 13% |
| spread (~133) | interest-unl | 104/104 | 98% | 1% | 74 | 7.5 | 11 ms | 19% |
| hub (~309) | base | 102/104 | 68% | 1% | 117 | 11.6 | 41 ms | 28% |
| hub (~309) | chunk | 104/104 | 11% | 0% | 19 | 1.9 | 11 ms | 17% |
| hub (~309) | chunk-unl | 104/104 | 99% | 0% | 169 | 17.2 | 11 ms | 35% |
| hub (~309) | interest | 104/104 | 11% | 0% | 19 | 1.9 | 11 ms | 17% |
| hub (~309) | interest-unl | 104/104 | 99% | 0% | 169 | 17.2 | 10 ms | 36% |

**What the numbers say.**
1. **The upstream behaviour fails twice over.** It drops 2-4 of 104 players and delivers only ~67-69% of what clients need,
   at 41-45 ms RTT. Oversized position packets go out as reliable fragments (drops and latency), and each packet is
   truncated at 255 entities.
2. **Chunking fixes the drops and the latency** (0 drops, ~11 ms) **but exposes the cap**: with the 2 MB/s upstream limit
   in force only 11-14% of the needed updates arrive. The cap is the real ceiling.
3. **Lifting the cap alone is not a fix.** It restores ~99% delivery but costs 17.2 MB/s of upload in every layout, and in the
   clustered layout 88% of that is data clients did not need.
4. **Interest management is what makes ~100 players feasible, when players spread out.** In the clustered layout it delivers 97%
   at 2.0 MB/s (inside the cap) and cuts server CPU from 35% to 10%. Overlapping territories need 7.5 MB/s, which the stock cap
   blocks (28% delivered) and an uncapped server carries (98%).
5. **When everyone gathers, nothing in this experiment helps:** the hub needs 17.2 MB/s whatever the filtering, because every entity
   is at distance zero. Only per-client budgets (adaptive update rates by crowding, smaller or delta-compressed records) can
   help there; the `interest_policy.h` hook exists for exactly that.
6. **The cap in one number:** an update is 28 bytes, so 2 MB/s is about 3,700 entity-views per second across all clients, which is
   **about 36 entities in view per client at 104 players**. Scalability is set by how many entities each client needs, not by
   the player count; real squads larger than 3 shrink the number of players one server can carry accordingly.
7. **Server CPU never limited anything** (10-38% of one core), so the ceiling is network and design, not compute.

**Caveats, so these are not over-read.** Loopback only: no real latency, jitter or packet loss, and real uplinks are slower.
One run per cell, so there is no variance estimate; rows limited by the cap wobble by a few points (the same configuration
measured 10.8% and 13.5% in two runs). Bots only walk, with no combat, building or inventory traffic, and the real cost at
100 players also includes Kenshi clients simulating and drawing the entities received. The host was shared (a neighbouring game
server used about 22% of a core). The delivered metric assumes a client needs its 3x3 zone neighbourhood at full rate, which is
a design choice, not a measurement of what players need.

**Freshness: a second yardstick (added after the first results).** "Delivered" averages over entities, which can hide *who* is
losing out. The swarm now also records, for every entity within 3 zones of a client, how old the newest update the client holds
is, bucketed by zone distance; an entity with nothing for 2 s counts as *silent* and as 2,000 ms old. Raw rows:
`loadtest/results/freshness-check-2026-11-15.jsonl`. I first checked it against three cases whose outcome I could predict:

| case | distance 0 | distance 1 | distance 2 | distance 3 |
|---|---|---|---|---|
| spread, chunk-unl (full rate, no cap) | 22 ms (p95 27), 0% silent | 23 ms, 0% | 23 ms, 0% | 22 ms, 0% |
| spread, interest (cap in force) | 133 ms (p95 312), 0% | 157 ms (p95 322), 1% | 98% silent (by design) | 100% silent (by design) |
| hub, chunk (cap in force) | **1,170 ms, 56% silent** | | | |

- A full-rate server is as fresh as a 20 Hz tick allows (about half a tick, 22-23 ms), at every distance.
- Interest management removes distant entities as designed, but where the cap binds the *near* entities are already 130-160 ms old
  on average with a 95th percentile near 320 ms, **beyond the 250 ms the client extrapolates**: they would visibly stutter.
- The cap does not degrade evenly. In the hub, "11% delivered" does not mean every entity updates at 2 Hz: **over half the entities got
  nothing at all for two seconds** while the rest were served. The throttle drops whole packets, and the entity order is the same each
  tick, so the same entities are starved. A deliberate policy that spreads a budget across entities (that is what `interest_policy.h`
  decides) can be fairer than the cap even when it sends the same number of updates. Policies should be judged on freshness by distance,
  not on the delivered share alone.

**A shutdown bug found on the way.** The stock server's signal handler logs through spdlog, which is unsafe inside a signal
handler: if the signal lands while the main thread is logging (as 104 players disconnect), the process can deadlock on the
logger's lock. My first experiment script hit this and hung for 16 minutes. The patched copy's handler now only sets an atomic flag.

**Recommendation.** Chunk the position packets (fits the datagram, no drops, no 255 cap) and turn on interest management; set
the upstream cap from a deliberate bandwidth budget instead of leaving the 16-player default (2 MB/s carries about 3,700
entity-views per second in total, so about 3,700 divided by the number of players, per client); and design crowd handling (per-client update
budgets and compression) before promising a 100-player hub such as a shared city.


## 12. Idea log (append below)
-
