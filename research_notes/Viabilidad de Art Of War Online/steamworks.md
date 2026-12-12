# Steamworks integration for an "Art Of War Online" standalone launcher (Kenshi AppID 233860)

Research date: 2026-12-10. Sources were fetched during this session. Some claims come from background knowledge and could not be re-verified here. Those are marked "(unverified in this session)" and kept under Inferences or Gaps.

---

## 1. What each requested interface does, and which need an app the developer owns (client vs. game server)

### Takeaway
Every client-side interface (ISteamUserStats, ISteamUtils, ISteamNetworking/NetworkingSockets, ISteamHTTP, ISteamUGC, ISteamApps, ISteamRemoteStorage) works only after `SteamAPI_Init` succeeds. That requires a running Steam client, an AppID, and a license for that AppID on the logged-in account. Everything then runs "as" that AppID: player counts, Workshop, Cloud quota and stats all belong to whoever owns the AppID's Steamworks configuration. Game-server APIs take the AppID as a parameter (`nGameAppId`). A persistent (GSLT) login requires the token creator to own that game. Two things need no AppID of your own: the public Steam Web API player count for Kenshi, and Valve's open-source GameNetworkingSockets library.

### Cited Findings
**SteamAPI_Init prerequisites (client)**
- `SteamAPI_Init` "MUST be called and return successfully prior to accessing any of the Steamworks Interfaces". A running Steam client is required "to provide implementations of the various Steamworks interfaces". — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)
- Init fails unless you "own a license for the App ID on the currently active Steam account" and the game appears in the user's library. It also fails if the app runs under a different OS user than Steam, or if the AppID is not fully configured (e.g. "Release State: Unavailable", no default packages). — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)
- `steam_appid.txt` (the AppID alone, next to the exe / in the CWD) is for development and "should not" ship with builds. `SteamAPI_RestartAppIfNecessary(appid)` relaunches the exe through Steam. On relaunch, Steam runs the version in the user's Steam library, not necessarily the calling exe. — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)

**ISteamUserStats::GetNumberOfCurrentPlayers**
- "Asynchronously retrieves the total number of players currently playing the current game. Both online and in offline mode." The result is returned via `NumberOfCurrentPlayers_t`: "Gets the current number of players for the current AppId." — [ISteamUserStats](https://partner.steamgames.com/doc/api/ISteamUserStats)
- The same figure is public through the keyless Steam Web API. On 2026-12-10, `GET https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=233860` returned `{"response":{"player_count":3826,"result":1}}`. This counts all Kenshi players, not mod players. — [Steam Web API endpoint (live query)](https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=233860)

**ISteamGameServer / SteamGameServer_Init / GSLT**
- `InitGameServer` (called by `SteamGameServer_Init`) takes `unIP`, `usGamePort`, `usQueryPort`, `unFlags`, `nGameAppId` ("The app id of the game this server is for") and `pchVersionString`. — [ISteamGameServer](https://partner.steamgames.com/doc/api/ISteamGameServer)
- `LogOn(pszToken)`: "Begin process to login to a persistent game server account". `LogOnAnonymous()`: "Login to a generic, anonymous account". `SetProduct` and `SetModDir` are required before either one. SetProduct is "currently used by the master server for version checking purposes" and the recommended value is the AppID as a string. — [ISteamGameServer](https://partner.steamgames.com/doc/api/ISteamGameServer)
- To create a GSLT, the Steam account must not be community-banned, locked or limited, must have a qualifying phone, and "must own the game for which you are creating a game server account". The limit is 1,000 tokens per account. — [Steam Game Server Account Management](https://steamcommunity.com/dev/managegameservers)
- Steam Game Servers API: "everything you need to create dedicated servers for your game". Servers can be self-hosted or community-hosted. Distributing server binaries is covered on a separate page. — [Game Servers overview](https://partner.steamgames.com/doc/features/multiplayer/game_servers)
- Dedicated servers without a Steam client use the "Dedicated Server Redistributables", which are enabled in the app's own Installation/Redistributables settings. — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)
- For Source mods, Valve says a dedicated server is set up via "Create New Tool" under the app's packages. This is a Steamworks partner action, so it requires owning the app. — [Distributing Source Engine games/mods](https://partner.steamgames.com/doc/sdk/uploading/distributing_source_engine)

**ISteamNetworkingSockets alternative**
- Valve's `GameNetworkingSockets` is open source under BSD-3-Clause: "Reliable & unreliable messages over UDP. Robust message fragmentation & reassembly. P2P networking / NAT traversal. Encryption." It was still being pushed in Dec 2026. — [ValveSoftware/GameNetworkingSockets](https://github.com/ValveSoftware/GameNetworkingSockets)

**ISteamUGC (Workshop)**
- Two app-admin settings must be in place before uploads: a Steam Cloud quota (for preview images) and "Enable ISteamUGC for file transfer". Apps are not publicly visible in the Workshop by default. Items stay hidden until the contributor accepts the Steam Workshop Legal Agreement. — [Workshop implementation guide](https://partner.steamgames.com/doc/features/workshop/implementation)
- `CreateItem` must use the game's AppID as the consumer AppID. A separate publishing tool only works if its AppID is added under "App Publish Permissions" in the base app's Workshop configuration, and both AppIDs need a Cloud quota. Only the base app's owner (Lo-Fi) can grant this. — [Workshop implementation guide](https://partner.steamgames.com/doc/features/workshop/implementation)

**Steam Cloud (ISteamRemoteStorage / Auto-Cloud)**
- The developer sets "Byte quota per user" and "Number of files allowed per user" in App Admin. "This quota is enforced on each Cloud-enabled game, on a per-user-per-game basis." Auto-Cloud needs no code, only Root Paths set on the Steamworks site. A `Shared cloud APP ID` can share storage between two AppIDs, usually a demo and the full game. — [Steam Cloud docs](https://partner.steamgames.com/doc/features/cloud)
- Kenshi's store categories on 2026-12-10 were Single-player, Steam Trading Cards, Steam Workshop, Includes level editor, and Family Sharing. "Steam Cloud" and any multiplayer category were absent. Platforms: Windows only. — [Steam Store appdetails API for 233860](https://store.steampowered.com/api/appdetails?appids=233860)

### Inferences
- Summary table. "Own app" means the feature needs Steamworks partner configuration on the AppID used.

| Interface | Purpose | Works with Kenshi's AppID from a third-party exe? | Needs own Steamworks app to be meaningful |
|---|---|---|---|
| ISteamClient | Low-level factory for the other interfaces, plus pipe/user handles | Technically, if the user owns Kenshi and Steam is running | n/a (plumbing) |
| ISteamUtils | AppID, server time, overlay position, IP country, image loading, Steam Deck / Big Picture detection | Technically yes | No |
| ISteamApps | Ownership/DLC checks (`BIsSubscribedApp`, `BIsDlcInstalled`), beta branch, install dir, launch params | Yes. Can confirm the user owns 233860 / DLC 468550 | No (for checking Kenshi ownership) |
| ISteamUserStats::GetNumberOfCurrentPlayers | Concurrent players of the *current AppID* | Returns all Kenshi players, not mod players | Yes, if you want a mod-only count |
| ISteamUserStats (stats/achievements/leaderboards) | Stats configured in App Admin | No. Kenshi has no stats/leaderboards you could define | Yes |
| ISteamNetworking (old P2P) / ISteamNetworkingSockets (SDR relay, P2P via Steam IDs) | NAT traversal over Valve's relay network, authenticated by Steam ID | Would run under Kenshi's AppID. Relay use would be attributed to Lo-Fi's app (unverified) | Yes, for legitimate SDR use. Otherwise use open-source GNS or plain UDP/ENet |
| ISteamHTTP | HTTP client running through Steam | Works but gives nothing over libcurl/WinHTTP | No |
| ISteamUGC | Workshop items | Can only *read/subscribe* to Kenshi's Workshop. Publishing a new item type needs Lo-Fi's configuration | Yes (own Workshop) |
| ISteamRemoteStorage / Auto-Cloud | Per-user cloud saves within the developer-set quota | Kenshi appears to have no Cloud enabled, so there is no quota to use | Yes |
| ISteamGameServer / ISteamGameServerStats | Server browser listing, Steam auth tickets (`BeginAuthSession`), server-side stats | Anonymous login with `nGameAppId=233860` would register servers under Kenshi in Valve's master server. GameServerStats needs stats defined in App Admin | Yes |

- `ISteamUser::GetAuthSessionTicket` + `ISteamGameServer::BeginAuthSession` is the one strong reason to use Steam in a mod. It lets the dedicated server confirm that a connecting player owns a Steam account (and Kenshi). It only works under some AppID, and in this case it would be Lo-Fi's.
- The cheapest no-AppID integration: show the Kenshi player count via the Web API, get networking from ENet or GameNetworkingSockets, and check Kenshi ownership by detecting the install.

### Gaps
- Valve's pages do not state whether anonymous game servers appear in the public server browser, or whether they can use ISteamGameServerStats. The fetched ISteamGameServer page was silent on this.
- No source found on whether SDR relay traffic or anonymous server listings under another developer's AppID show up in that developer's Steamworks reports.

---

## 2. Can a third-party launcher call SteamAPI_Init with AppID 233860? What does the SDK Access Agreement say?

### Takeaway
Technically yes. Init succeeds for any user who owns Kenshi, using `steam_appid.txt` = 233860 or by being launched as Kenshi. But Steam then shows the user as "playing Kenshi", and every API call is attributed to Lo-Fi's app. The SDK Access Agreement licenses the SDK "solely to develop the Licensee Software". It has no explicit clause on using another developer's AppID, so this is a grey area. Without Lo-Fi's consent there is no legitimate basis for it, and Valve can terminate the licence at will.

### Cited Findings
- Licence grant §1.1(a): "use and locally reproduce the SDK in source code form, solely to develop the Licensee Software". §1.1(b): "reproduce and distribute the part of the SDK provided inside the folder named redistributable_bin". — [Steamworks SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement)
- §2.4 (software interacting with Steamworks Services): "such software shall not communicate with the Steamworks Services directly". — [Steamworks SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement)
- §3.2: "Valve may terminate this Agreement immediately upon written (including email) notice", and the Agreement "will terminate automatically upon Licensee's breach of any term". — [Steamworks SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement)
- The fetched text of the agreement contains no clause naming App IDs or third-party games. — [Steamworks SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement)
- Init requires a license for the AppID on the active account. `steam_appid.txt` is a development mechanism that should not ship. — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)
- Prior art: the KenshiMP injector (The404Studios/Kenshi-Online) does **not** call SteamAPI. It launches the game with `ShellExecuteW(..., L"steam://rungameid/233860", ...)` and falls back to `CreateProcessW` on the exe. The core DLL only calls `GetModuleHandleA("steam_api64.dll")` to tell Steam builds from GOG builds. Networking is ENet with direct IP plus its own master server. — [Kenshi-Online process.cpp](https://github.com/The404Studios/Kenshi-Online/blob/main/KenshiMP.Injector/process.cpp), [Kenshi-Online core.cpp](https://github.com/The404Studios/Kenshi-Online/blob/main/KenshiMP.Core/core.cpp), [Kenshi-Online README](https://github.com/The404Studios/Kenshi-Online)
- Pirated games commonly use Spacewar (AppID 480, Valve's SDK sample) for Steam features. These are forum claims, not Valve policy, and no Valve policy covering Spacewar use in released software was found. — [Steam forum thread](https://steamcommunity.com/discussions/forum/0/3081006782747067858), [SteamDB app 480](https://steamdb.info/app/480/config)

### Inferences
- Running inside Kenshi's process is a different case from a separate standalone exe. When Kenshi is started by Steam, `steam_api64.dll` is already initialised for 233860, and an injected Ogre plugin could call the already-initialised interfaces (e.g. `SteamUser()->GetSteamID()`, `SteamApps()->BIsSubscribedApp`). In practice this is how most Kenshi DLL mods would touch Steam. A separate exe that calls `SteamAPI_Init` with 233860 instead makes Steam count a second "Kenshi" session. That likely confuses Lo-Fi's playtime and CCU stats, and it can conflict with Steam's "already running" state (unverified in this session).
- Using AppID 480 (Spacewar) in a public release is associated with piracy tooling and has no legitimate basis. Do not recommend it.
- Legally, the use of Lo-Fi's AppID is not addressed by the SDK agreement. Shipping `steam_appid.txt=233860` also goes against Valve's own guidance. Realistic risks: Valve could revoke your SDK licence, or Lo-Fi could complain. Criminal or civil liability is unlikely for a free mod, but none of this is legal advice.

### Gaps
- The full Steam Distribution Agreement (partner-only, behind login) could not be fetched. It may contain clauses on AppID use.
- No statement found from Valve or Lo-Fi on third-party tools calling SteamAPI_Init with 233860.

---

## 3. What happens to Kenshi's Workshop (ISteamUGC) and Steam Cloud quota?

### Takeaway
Both are Lo-Fi's resources and are configured only in Lo-Fi's Steamworks App Admin. A mod can read and subscribe to existing Kenshi Workshop items, as any Kenshi client does. It cannot add a separate tool or app, a new item type, or its own cloud quota without Lo-Fi's action. Kenshi does not appear to have Steam Cloud enabled at all.

### Cited Findings
- Workshop needs a Cloud quota and "Enable ISteamUGC for file transfer" set by the app's developer. A separate tool app is allowed only when the base app lists it under "App Publish Permissions". — [Workshop implementation guide](https://partner.steamgames.com/doc/features/workshop/implementation)
- The Cloud quota is set by the developer per user per game. Auto-Cloud paths are configured on the Steamworks site. Sharing storage across AppIDs is done with a `Shared cloud APP ID` field. — [Steam Cloud docs](https://partner.steamgames.com/doc/features/cloud)
- Kenshi's store categories include "Steam Workshop" but not "Steam Cloud". — [Steam Store appdetails 233860](https://store.steampowered.com/api/appdetails?appids=233860)

### Inferences
- Art of War's `.mod` data files can be published to the Kenshi Workshop the normal way, with Lo-Fi's own in-game/FCS uploader. That fits Lo-Fi's Workshop as it exists today. Binary DLLs and the launcher should not be published there (see §5 on Patreon/commercial content and §6 on redistribution).
- Cloud saves for multiplayer characters belong on your own Node server or Postgres DB, not in Steam Cloud.

### Gaps
- No Lo-Fi or Steam rule found on whether Kenshi Workshop items may contain executables or DLLs.

---

## 4. Alternatives: own Steam app (Steam Direct), "mod" apps that require the base game, or no Steamworks

### Takeaway
(a) A dedicated "Art Of War Online" AppID via Steam Direct costs USD 100 per app, free apps included. You can configure it to require Kenshi ownership. But Valve's published mod rules cover Valve games only. For a third-party game Valve says to "contact the publisher", so in practice you need Lo-Fi's written permission. (b) Steamworks has no generic self-service "Mod" app type for non-Valve games. (c) Running without Steamworks is what KenshiMP does, and it is the lowest-risk option.

### Cited Findings
- Steam Direct: "$100 USD (or equivalent) fee for each new app", non-refundable, recoupable after "$1,000.00 Adjusted Gross Revenue". The page lists no exemption for free apps. — [Steam Direct fee](https://partner.steamgames.com/doc/gettingstarted/appfee)
- Valve's mod guidance: Source mods "must be configured to require ownership of the base game in order to play". Total conversions that use no Valve assets may ship without that dependency. Paperwork, bank/tax info and the app fee are required "even if you intend to distribute your mod for free". "Non-commercial" means anyone who owns the base game plays free. Paid ads, required payment, or donations that unlock items or gameplay make a mod commercial. — [Distributing Source Engine games/mods](https://partner.steamgames.com/doc/sdk/uploading/distributing_source_engine)
- For mods of non-Valve games: "Please contact the publisher of the game in question directly." — [Distributing Source Engine games/mods](https://partner.steamgames.com/doc/sdk/uploading/distributing_source_engine)
- Valve's consumer "Mods on Steam" page lists community mods published as their own Steam apps. — [Mods on Steam](https://store.steampowered.com/about/communitymods)
- One community forum opinion says a mod that needs another game can be listed as its own free app. It cites a Skyrim mod as the example, and it is not official policy. — [Steam discussions](https://steamcommunity.com/discussions/forum/0/4361250551845705803)
- KenshiMP (Kenshi-Online) runs entirely outside Steamworks: ENet transport, direct IP (F1 → IP/port), its own master server, MIT licence. It is explicitly "NOT affiliated with lo-fi games", supports both Steam and GOG copies, and was last pushed in June 2026. — [Kenshi-Online repo](https://github.com/The404Studios/Kenshi-Online)
- GameNetworkingSockets (BSD-3) provides Valve-quality UDP messaging, P2P/NAT traversal and encryption without Steam. — [GameNetworkingSockets](https://github.com/ValveSoftware/GameNetworkingSockets)

### Inferences
- **Option A, own AppID, free:** this unlocks everything legitimately: own CCU via GetNumberOfCurrentPlayers, own GSLTs, server browser, SDR relay, own Workshop and Cloud. The "require Kenshi" dependency would be a store or launch condition. A launcher could check `SteamApps()->BIsSubscribedApp(233860)`, which works across AppIDs for the same user (unverified in this session). Blockers: the USD 100 fee, Valve review (a store page and build that depend on third-party IP), and in practice a permission letter from Lo-Fi. Without it, Valve is likely to reject or take down the app on an IP complaint. This is an inference from Valve's "contact the publisher" guidance.
- **Option B, Steam "Tool" or DLC under Kenshi:** only Lo-Fi can create these under 233860. This is a partnership, not self-service.
- **Option C, no Steamworks:** ship the launcher with no `steam_api`. Launch Kenshi via `steam://rungameid/233860` (or the GOG exe), and let the Ogre plugin read the in-process Steam state if needed. Use ENet or GameNetworkingSockets to your own Linux dedicated server, your own auth (accounts/JWT on the Node server), and your own player-count endpoint, plus the Web API Kenshi CCU as a "Kenshi players online" stat. Distribution through GitHub, Nexus or itch.io. This matches existing community precedent and is recommended for this phase.
- Optional "proof of Steam ownership" without your own AppID: have players sign in with Steam OpenID on your website, then call the Web API `IPlayerService/GetOwnedGames` with your own Web API key (needs the user's profile game details to be public). Check that 233860 is in the list. This uses only public Web APIs (unverified in this session).

### Gaps
- Steamworks partner docs on app types (Game / DLC / Tool / Demo / Mod / Application) are behind login. Whether a third party can still request the legacy "Mod" type for a non-Valve base game is unconfirmed.
- Valve's current review stance on free fan-made multiplayer apps for third-party games without publisher permission was not found.

---

## 5. Kenshi EULA, Lo-Fi modding rules, commercial use (Patreon), and Lo-Fi's stance on multiplayer mods

### Takeaway
No Kenshi-specific EULA text could be retrieved; the Steam EULA URL for 233860 returned an error. Lo-Fi's website Terms of Service forbid decompiling or reverse-engineering software "contained on" the website, but that covers the website, not clearly the game. No official Lo-Fi statement on KenshiMP or Kenshi Online was found. Community practice treats free mods (including reverse-engineering frameworks like RE_Kenshi) as tolerated. Patreon-gated mod content is a red flag on Nexus.

### Cited Findings
- The Steam EULA page `store.steampowered.com/eula/233860_eula_0` returned "There was an error loading the content of this EULA". No Kenshi-specific Steam EULA could be confirmed. — [Steam EULA 233860](https://store.steampowered.com/eula/233860_eula_0)
- Lo-Fi's website ToS bars attempts "to decompile or reverse engineer any software contained on Lo-Fi Games Ltd's website". — [Lo-Fi Games Terms of Service](https://lofigames.com/terms-of-service/)
- Kenshi's store `legal_notice` mentions only NVIDIA PhysX licensing, and no third-party EULA or account notice is listed. — [Steam appdetails 233860](https://store.steampowered.com/api/appdetails?appids=233860)
- RE_Kenshi, a community reverse-engineering framework, is GPL-3.0, and plugins built on it must carry GPLv3 when redistributed. — [RE_Kenshi releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases), [RE_Kenshi summary](https://context7.com/bfrizzlefoshizzle/re_kenshi)
- Kenshi Multiplayer on Nexus (mod 2183) says Kenshi and the game DLLs it talks to belong to Lo-Fi and "are NOT included in this download". It calls itself an unofficial fan project "not affiliated with, endorsed or sponsored by Lo-Fi Games". Its Patreon gives "community perks only - never files, early builds or in-game advantages". These are search-snippet quotes; the page returned 403 on direct fetch. — [Nexus Kenshi Multiplayer](https://www.nexusmods.com/kenshi/mods/2183), [Patreon KenshiMultiplayer](https://www.patreon.com/cw/KenshiMultiplayer)
- Kenshi-Online (KenshiMP) states "we are NOT affiliated with lo-fi games". — [Kenshi-Online](https://github.com/The404Studios/Kenshi-Online)
- Nexus Mods bans links to mods that require payment (including Patreon-gated content) except under publisher-endorsed paid-mod programs. — [Nexus donation guidelines](https://help.nexusmods.com/article/77-donation-options-guidelines)
- Valve's own rule for Valve-game mods: donations that unlock items or gameplay make a mod commercial. — [Distributing Source Engine games/mods](https://partner.steamgames.com/doc/sdk/uploading/distributing_source_engine)
- Lo-Fi on multiplayer: a pinned Steam forum thread claims Chris Hunt said multiplayer is impossible with Kenshi's mechanics, citing an interview without a link (unverified). Lo-Fi has said Kenshi 2 aims to keep modding as close as possible to Kenshi 1. — [Steam Kenshi discussion](https://steamcommunity.com/app/233860/discussions/0/1639792569852513513), [Game*Spark Dec 2019](https://www.gamespark.jp/article/2019/12/03/95110.html)

### Inferences
- Safe practices, following the existing Kenshi multiplayer projects: never ship Kenshi files (exe, DLLs, `.mod`/data from the base game). Require a legitimately installed Kenshi (Steam or GOG). Carry a clear "unofficial, not affiliated with Lo-Fi Games" disclaimer. Keep everything free, and limit Patreon to cosmetic or community perks with no gated files, early builds or gameplay. Patreon-gated builds or gameplay would make the mod "commercial" by Valve's definition and break Nexus rules.
- If the Ogre plugin links or derives from RE_Kenshi code, GPLv3 obligations apply to its distribution. Check licence compatibility with KenshiMP (MIT), which is permissive and compatible as an input.
- Before an own-AppID route (§4), email Lo-Fi Games for written permission. The same letter would also cover the Patreon question.

### Gaps
- Full Kenshi EULA text (in-game or Steam) could not be read. Its modding and reverse-engineering clauses are unknown.
- No primary-source Lo-Fi statement on KenshiMP, Kenshi Online or multiplayer mods was found. The Lo-Fi forums (lofigames.com/forum) were not searched successfully.

---

## 6. Can the steam_api redistributables ship in a mod installer?

### Takeaway
Yes, as far as the SDK licence goes. §1.1(b) permits redistributing the `redistributable_bin` folder (steam_api64.dll, libsteam_api.so, libsteam_api.dylib). That right comes with the licence "to develop the Licensee Software", so it does not fix the AppID problem in §2.

### Cited Findings
- §1.1(b): "reproduce and distribute the part of the SDK provided inside the folder named redistributable_bin". — [Steamworks SDK Access Agreement](https://partner.steamgames.com/documentation/sdk_access_agreement)
- Ship `steam_api[64].dll` next to the exe on Windows, and `libsteam_api.so` next to the executable on Linux. — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)

### Inferences
- A Kenshi-injected plugin does not need its own copy: Steam builds of Kenshi already load `steam_api64.dll` (which KenshiMP detects). Shipping a second copy into the Kenshi folder could overwrite Lo-Fi's version. Do not do that.

### Gaps
- None beyond §2.

---

## 7. libsteam_api on macOS/Linux, and does it matter if Kenshi is Windows-only (Proton)?

### Takeaway
The SDK supports Windows (`steam_api64.dll`), macOS (`libsteam_api.dylib`, universal x64/arm64) and Linux/SteamOS (`libsteam_api.so`). Kenshi is Windows-only, so a Linux player runs it under Proton. A launcher that must talk to Steam alongside Kenshi should be a Windows exe running in the same Proton prefix. Linux matters for the dedicated server (Dedicated Server Redistributables / `steamclient.so`), not for the client.

### Cited Findings
- Platforms: Windows, macOS and SteamOS/Linux. `libsteam_api.dylib` covers x64 and arm64. Linux ships `libsteam_api.so`. Dedicated servers use the "Dedicated Server Redistributables". — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)
- Kenshi platforms: `{'windows': True, 'mac': False, 'linux': False}`. — [Steam appdetails 233860](https://store.steampowered.com/api/appdetails?appids=233860)
- Init fails if the app runs under a different OS user context than the Steam client. — [Steamworks API Overview](https://partner.steamgames.com/doc/sdk/api)

### Inferences
- Under Proton, a native Linux launcher (libsteam_api.so) and the Windows Kenshi (steam_api64.dll inside Proton) would talk to the same Linux Steam client. A native launcher cannot inject into the Wine process in a portable way, so the injector or launcher should be a Windows binary started from Steam as a "non-Steam game" in Kenshi's Proton prefix, or via Kenshi's launch options (unverified; needs testing on Steam Deck / Linux).
- The Linux VM game server can be fully Steam-free (ENet/GNS + Node auth), which avoids `SteamGameServer_Init`, GSLTs and AppID issues entirely. If an own AppID is obtained later, `SteamGameServer_Init` on Linux with the Dedicated Server Redistributables becomes an option.
- macOS support is irrelevant: Kenshi does not run natively on macOS.

### Gaps
- Proton-specific behaviour of an injected Ogre plugin calling Steam interfaces was not tested or documented.
