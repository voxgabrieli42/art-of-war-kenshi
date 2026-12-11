# Kenshi: first/third-person camera, WASD movement, shaders and directional melee combat (as of December 2026)

Scope note: research done 2026-12-11 using web search and fetch. Several key pages (Nexus Mods, smods catalogue, Kenshi Fandom, Nexus forums) returned 403/402 to the fetch tool, so a few claims rely on search-result snippets of those pages. These are marked "(snippet)". Release pages on GitHub show day and month but no year. Where a date can't be confirmed, the material is marked "possibly outdated".

## 1. Existing mods/plugins for first-person / over-the-shoulder camera, WASD control, improved combat

### Takeaway
A working plugin that does most of the requested features already exists. "Direct Control for Kenshi" (WASDCombatPlugin, v1.5.0, GPL-3.0, RE_Kenshi plugin) provides WASD movement, a first-person camera, an over-the-shoulder camera and a basic manual combat mode (attack, block with perfect-block timing, dodge). It is tested only on Kenshi 1.0.65 with RE_Kenshi 0.3.5. Kenshi also has a vanilla free camera (added in 1.0.67), and RE_Kenshi adds its own freecam. Two community multiplayer projects exist (KenshiCoop and Kenshi Online). I found no mod with directional (KCD-style) combat.

### Cited Findings
- **Direct Control for Kenshi (smokefoolius/Kenshi-Direct-Control, a.k.a. WASDCombatPlugin):** current release v1.5.0 "Manual Combat". Features:
  - WASD moves the selected character relative to the camera and overrides click-to-move and combat AI pathing. Speed cycles between walk, jog and run. — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - First person (`P`) shows the character's own body and hides head, hair and headgear. The third-person over-the-shoulder action camera (`Ctrl`) has a centred crosshair, mouse-look, zoom and shoulder swap (`H`). — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Manual combat toggle (`Z`): Attack `E` (one press, one swing at the targeted enemy), Block `F` (hold to guard, tap as the hit lands for a perfect block), Dodge `Q` (timed press rolled against the Dodge skill). Targets follow the cursor or crosshair, and right-click sets a target. With manual combat off, the AI fights when the character stands still and yields while WASD is held. — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Extras: enemy name and health bars, a weapon "glint" on incoming swings, inventory face-cam, and an in-game settings tab. Sneak uses the vanilla sneak button, so stealth skill and detection still apply. — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Implementation: a single C++ source file built as an x64 DLL against the RE_Kenshi plugin API, with KenshiLib headers and libs. The README does not name the hooked functions. Licence GPL-3.0. — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Versions: "tested on Kenshi 1.0.65", Steam and GOG, with RE_Kenshi 0.3.5. No minimum version is stated. — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Known limitations:
    - Only the selected character is controlled.
    - With manual combat off, the character can't attack while moving.
    - No movement during knockdown, stagger or get-up animations.
    - Downed or crippled characters move only through vanilla crawl or limp.
    - Distant grass shimmers when turning in first person.
    - It conflicts with other mods that replace the same character shader file (Character Highlight needs a compatibility patch).
    - It refuses to load if two copies are enabled.

    — [GitHub](https://github.com/smokefoolius/Kenshi-Direct-Control)
  - Also published on Steam Workshop as "Direct Control (Re_Kenshi)", with V toggling between point-and-click and manual movement (snippet; the Workshop mirror page returned 403). — [smods catalogue mirror](https://catalogue.smods.ru/?p=442112)
- **Vanilla free camera:** the Kenshi wiki says free camera mode arrived on 1 April 2024 in version 1.0.67 (snippet; the page later returned 404). — [kenshi.wiki](https://www.kenshi.wiki/w/Imports:Free_Camera_Mode)
- **RE_Kenshi freecam:** RE_Kenshi v0.3.2 "added freecam", and v0.3.4 fixed its keybind missing from the control options in non-English languages. — [RE_Kenshi releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases)
- **KenshiCoop (nhoral):** experimental co-op multiplayer built as an RE_Kenshi/KenshiLib plugin. Its guide targets Kenshi 1.0.65 and requires RE_Kenshi 0.3.1+. It connects through Steam P2P by default (no port forwarding), with direct UDP for LAN. — [GitHub nhoral/KenshiCoop](https://github.com/nhoral/KenshiCoop); [wiki](https://github.com/nhoral/KenshiCoop/wiki)
- **Kenshi Online / KenshiMP (The404Studios):** describes itself as a 16-player co-op mod with an injector, a client DLL, a dedicated server and a master server. It builds from source with CMake and vcpkg. A hosting provider's guide says to unpack the files into the Kenshi folder and run `KenshiMP.Injector.exe`, which means it uses its own injector rather than RE_Kenshi. The guide is promotional. — [GitHub mirror](https://github.zerozr99.workers.dev/The404Studios/Kenshi-Online); [Citadel Servers KB](https://citadelservers.com/client/knowledgebase/1312)
- Other RE_Kenshi-based Workshop plugins exist, for example "Attachment Optimization (RE_Kenshi)" and "Cheat Menu [WIP]" (snippets). — [smods](https://catalogue.smods.ru/archives/443337); [smods](https://catalogue.smods.ru/?p=440733)

### Inferences
- The camera and WASD parts are already proven feasible inside Kenshi through RE_Kenshi and KenshiLib. Direct Control is GPL-3.0 source that can be studied or forked, but any derived plugin must also be GPL-3.0.
- Direct Control's combat is "manual timing" layered on Kenshi's stat-rolled system (dodge is "rolled against the Dodge skill"), not a physics or direction-based system. That points to Kenshi's combat resolution staying stat-driven underneath.
- Both multiplayer projects show that per-frame character control and network synchronisation through hooks are possible, but both target 1.0.65.

### Gaps
- I couldn't see the date of Direct Control's latest commit (only a © 2026 footer). Whether it runs on 1.0.68 (through RE_Kenshi's compatibility executable) is not documented.
- I couldn't determine the vanilla 1.0.67 free camera's controls or limits (page 404).
- No Kenshi-specific "first person" mod other than Direct Control turned up on Nexus (Nexus blocked fetching). I can't confirm the full list of camera mods.
- Kenshi Online's current maintenance state and supported game version are unknown.

## 2. RE_Kenshi and KenshiLib today; the "Shutori" fork

### Takeaway
RE_Kenshi (BFrizzleFoShizzle, GPL-3.0, open source) is the de-facto code-injection loader. It loads as an Ogre plugin through `Plugins_x64.cfg` and has had a mod plugin system since v0.3.0. The latest release seen is v0.3.5. KenshiLib (GPL-3.0) is the companion reverse-engineered API. It claims to be version-independent and hosts a hook system that tolerates several plugins hooking the same function. RE_Kenshi is based on 1.0.65. On 1.0.68 it works by having its installer create a 1.0.65-compatible executable. I found no "Shutori" fork or source release.

### Cited Findings
- **RE_Kenshi basics:** "A Kenshi mod that expands functionality via code injection." Licence: GPL-3.0 for the core, with dependencies under their own licences. Public C++ source with Visual Studio solution files. — [GitHub RE_Kenshi](https://github.com/BFrizzleFoShizzle/RE_Kenshi)
- **Loading mechanism:** copy `RE_Kenshi.dll`, `KenshiLib.dll`, `CompressToolsLib.dll` and the `RE_Kenshi` folder into the Kenshi root, then add `Plugin=RE_Kenshi` to `Plugins_x64.cfg` as the first plugin, before the Direct3D11 render system. Uninstalling means deleting that line. — [GitHub RE_Kenshi](https://github.com/BFrizzleFoShizzle/RE_Kenshi); [Nexus 847 (snippet)](https://nexusmods.com/kenshi/mods/847)
- **Version support (important for 1.0.68):** "based on Kenshi 1.0.65". The installer supports 1.0.68 "by creating a compatible executable in the RE_Kenshi directory", and launching with `--norekenshi` starts vanilla 1.0.68. Manual installation is meant for Steam/GOG 1.0.65. — [GitHub RE_Kenshi](https://github.com/BFrizzleFoShizzle/RE_Kenshi)
- **Release history (years not shown on the page):**
  - All releases list Kenshi 1.0.65 and 1.0.68, Steam and GOG.
  - v0.3.0 (20 Dec) added the mod plugin system.
  - v0.3.1 (20 Mar) added a French translation and an option to skip intro splash screens.
  - v0.3.2 (25 Apr) added freecam, fixed DirectX DLL proxying (ReShade and similar tools) and fixed plugin dependency loading.
  - v0.3.3 (29 Apr) fixed crash handler and emergency save bugs.
  - v0.3.4 (19 Jun) updated KenshiLib and improved error messages.
  - v0.3.5 (26 Aug) updated KenshiLib, cut main-menu load to 1–2 s and fixed plugin load error reporting.
  - v0.2.15 dropped support for Kenshi 1.0.64.

  — [RE_Kenshi releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases)
- **Other RE_Kenshi features:** configurable game-speed buttons, heightmap compression (faster loads on HDDs), shader caching, PhysX collider cache and texture/mipmap load optimisations. — [RE_Kenshi releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases); [RE_Kenshi Features wiki](https://github.com/BFrizzleFoShizzle/RE_Kenshi/wiki/RE_Kenshi-Features)
- **KenshiLib basics:** "reconstructs Kenshi's structures, exporting a version-independent API for accessing variables and calling and hooking methods". Licence GPLv3, and "plugins generally must also be released under the GPLv3". The BFrizzleFoShizzle repo is a fork of KenshiReclaimer/KenshiLib. — [GitHub KenshiLib](https://github.com/BFrizzleFoShizzle/KenshiLib)
- **Hooking:** KenshiLib recommends its built-in hook system, designed for several plugins hooking the same function, and advises against third-party detour libraries. It depends on the `multihook` branch of MinHook. Preload plugins can load before others. — [GitHub KenshiLib](https://github.com/BFrizzleFoShizzle/KenshiLib)
- **Build requirements:** VS2019+ with the Visual C++ 2010 x64 toolset (v100; KenshiLib must be compiled with the VS2010 compiler, SP1 may be needed), Boost 1.60.0, RELEASE mode only (DEBUG "currently broken"). The repo ships OgreMain .lib files. — [GitHub KenshiLib](https://github.com/BFrizzleFoShizzle/KenshiLib)
- **Examples:** KenshiLib_Examples has Hello World, a Kill Button UI and Dialogue Extensions, all requiring RE_Kenshi 0.3.1+ (and optionally FCS extended 1.0.3.0+). It ships precompiled KenshiLib, Ogre and Boost libs and targets VS2010 (v100) x64. — [KenshiLib_Examples](https://github.com/BFrizzleFoShizzle/KenshiLib_Examples/)
- **Ecosystem:**
  - KenshiLua translates a large part of KenshiLib v0.3.0 to Lua.
  - Erano01/KenshiLib was a cross-platform fork with a C-compatible API for building plugins on Linux, now said to have moved back to the BFrizzleFoShizzle repo.
  - A "Kenshiken vendor fork of KenshiLib" exists on Codeberg.

  — [search summary of KenshiLib results](https://github-users.yhajoa.workers.dev/Erano01/KenshiLib); [Codeberg iam/KenshiLib](https://codeberg.org/iam/KenshiLib)
- **"Shutori" fork:** a search for "Shutori RE_Kenshi fork" returned no matching project. Results showed only the original repo, the Codeberg KenshiLib vendor fork and unrelated forks (Kenshi_IO_Continued Blender addon). — [search results incl. RE_Kenshi wiki](https://github.com/BFrizzleFoShizzle/RE_Kenshi/wiki/RE_Kenshi-Features); [Kindrad/Kenshi_IO_Continued](https://github.com/Kindrad/Kenshi_IO_Continued)
- Unrelated name clash: the NuGet package "KenshiLib 1.0.1" is a .NET mod-management library, not the C++ plugin library. — [NuGet](https://packages.nuget.org/packages/KenshiLib/)

### Inferences
- "Building on 1.0.68" in practice means running RE_Kenshi's generated 1.0.65-compatible executable. Plugins effectively target the 1.0.65 code layout. This is the main version risk for a 1.0.68 Steam install.
- The GPLv3 requirement applies to any closed-source plugin plan. A plugin linking KenshiLib would have to be GPLv3.
- The toolchain is old (VS2010 v100 compiler, Boost 1.60). That limits use of modern C++ features and libraries inside the plugin DLL. An IPC bridge to a modern-toolchain process is one possible workaround (speculation).

### Gaps
- No "Shutori" fork was found. It may be private, Discord-only or misnamed. Ask the requester for a link.
- I couldn't see the exact plugin manifest format (`mod-config.schema.json` exists in RE_Kenshi, but its contents weren't fetched) or the plugin entry-point name.
- The release years for v0.3.x aren't visible. From the ordering, v0.3.0 (20 Dec) came before v0.3.5 (26 Aug), probably 2024–2025, but this is unconfirmed.
- I couldn't see the date of the latest commit to either repo.

## 3. How Kenshi combat works internally; hooking; directional/manual combat attempts

### Takeaway
Kenshi combat is stat-driven and animation-driven. Attacks are opposed rolls of attacker skill (Melee Attack, or Martial Arts unarmed) against defender skill (Melee Defence or Dodge), and AI decides when to swing and block. No public documentation of the exact formula or of the internal combat classes was found. The only "manual combat" attempt found is Direct Control's attack/block/dodge timing layer. I found no directional (KCD-style) combat mod.

### Cited Findings
- Attacks are resolved as the attacker's offensive skill against the defender's defensive skill: Melee Attack vs Melee Defence with weapons, Martial Arts unarmed. — [search summary of kenshi.wiki Skills / Steam discussions](https://www.kenshi.wiki/w/Skills); [Steam discussion](https://steamcommunity.com/app/233860/discussions/0/3454730619119682457)
- Melee Defence sets block chance and block speed. Attack, Dexterity and Defence add to attack speed (Attack + Dexterity) and block speed (Defence + Dexterity). A forum player claims a 95% block cap, which is unverified. — [Kenshi Wiki: Combat Speed](https://kenshi.wiki/w/Combat_Speed); [Steam discussion](https://steamcommunity.com/app/233860/discussions/0/3845556684649347588)
- Martial Arts affects the chance of attacks not being blocked. — [Kenshi Fandom: Martial Arts (snippet)](https://kenshi.fandom.com/wiki/Martial_Arts)
- XP rules: a blocked attack gives the attacker half the XP of a landed hit, and failing to block gives 8x the XP of a successful block. — [gameplay.tips combat guide (snippet)](https://gameplay.tips/guides/7339-kenshi.html)
- There is a "Stronger Opponent Logic" wiki page, which suggests documented AI rules tied to opponent strength (not fetched). — [kenshi.wiki](https://www.kenshi.wiki/w/Stronger_Opponent_Logic)
- Direct Control's manual mode issues single swings at a target, makes perfect blocks timing-based and rolls dodge against the Dodge skill. Characters can't be moved during knockdown, stagger or get-up. That suggests it drives Kenshi's existing combat state machine rather than replacing it. — [GitHub Direct Control](https://github.com/smokefoolius/Kenshi-Direct-Control)

### Inferences
- A KCD-style directional system would need at least three things:
  - (a) input capture and direction choice, which is doable in an RE_Kenshi plugin, as Direct Control shows;
  - (b) direction-specific attack and block animations, which Kenshi doesn't have natively, so new animations would be needed (Kenshi animations can be authored with the Kenshi Blender IO tools, though that wasn't verified here for combat clips);
  - (c) replacing or overriding the hit/block resolution, so that direction matching and timing decide the outcome instead of the skill roll. That means hooking the internal combat-resolution functions, which are not publicly documented.

  Point (c) is the high-risk, reverse-engineering-heavy part (speculation based on the findings above).
- AI opponents would also need new directional behaviour (pick a direction, react to the player's guard), which is a separate block of work on top of the hooks.

### Gaps
- No public description of Kenshi's internal combat classes, functions or formulas was found. KenshiLib has a `Reversing_notes.txt` file that wasn't fetched. The Kenshi Fandom Combat page returned 402.
- I found no evidence of any public attempt at directional combat in Kenshi.

## 4. Shaders: how Kenshi renders and how post-processing presets can be added

### Takeaway
Kenshi uses an Ogre-based deferred renderer on D3D11. Community reading of the logs says it is an experimental Ogre 2.0.0 "Tindalos" build. Three working routes for custom shaders and presets exist:
- (1) native Ogre material and compositor edits, as in Native Stylise and ShaderSSAO;
- (2) ReShade, which several Nexus presets use and which RE_Kenshi's DLL proxying supports since v0.3.2;
- (3) a DLL rendering framework, "Dust", that hooks the D3D11 deferred pipeline at the G-buffer, lighting and tonemapping stages.

### Cited Findings
- A 2020 Steam discussion claims Kenshi runs an experimental Ogre 2.0.0 (Tindalos) build. This is a user's reading of `kenshi.log`, not official, and possibly outdated. — [Steam discussion](https://steamcommunity.com/app/233860/discussions/0/2251182852570090231)
- A Nexus forum post on Kenshi shaders says the work is "mostly standard Ogre", so the Ogre manual is the reference. It includes a compositor example that reads a G-buffer depth texture and chains a second pass (snippet; page 403). — [Nexus forums: Notes on shaders in Kenshi](https://forums.nexusmods.com/topic/7318746-notes-on-shaders-in-kenshi)
- Ogre's background on deferred shading: scene geometry renders into a G-buffer through a compositor, and the G-buffer layout must match the lighting shaders. — [Ogre docs](https://ogrecave.github.io/ogre/api/13/deferred.html)
- **Dust – A Kenshi Rendering Framework (Nexus 1999):**
  - Hooks into the game's D3D11 deferred pipeline and injects effects after the G-buffer, after lighting and after tonemapping.
  - Effects load as plugin DLLs.
  - Not compatible with the ReShade REST addon.
  - Credits ShaderSSAO and Native Stylise as inspirations.

  (snippets; page 403) — [Nexus 1999](https://www.nexusmods.com/kenshi/mods/1999); [smods mirror](https://catalogue.smods.ru/?p=433216)
- Native Stylise ports ReShade-style effects into Kenshi's native Ogre pipeline, toggled from the in-game graphics menu (snippet). — [smods mirror](https://catalogue.smods.ru/archives/229091)
- **ReShade presets and tools on Nexus (snippets):**
  - Cristal ReShade (RTGI-based; says to disable ShaderSSAO);
  - Leviathan / W.A.T.E.R. (weather, lighting, tone mapping, colour grading, ReShade preset);
  - Beautiful Kenshi;
  - Reshade Effect Shader Toggle (needs ReShade 6.0.1 with full addon support).

  Install ReShade next to the Kenshi exe and copy the preset and shader files in. Users report heavy VRAM use (2 GB cards struggle). — [Nexus 1133](https://www.nexusmods.com/kenshi/mods/1133); [Nexus 1513](https://www.nexusmods.com/kenshi/mods/1513); [Nexus 1201](https://nexusmods.com/kenshi/mods/1201); [Nexus 1350](https://nexusmods.com/kenshi/mods/1350)
- RE_Kenshi v0.3.2 "fixed DirectX DLL proxying (ReShade and similar tools)", so ReShade and RE_Kenshi can coexist. — [RE_Kenshi releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases)
- Direct Control ships a replacement character shader file, which conflicts with other mods replacing the same file. Data-level shader overrides are a normal modding path, but they collide. — [GitHub Direct Control](https://github.com/smokefoolius/Kenshi-Direct-Control)

### Inferences
- "Custom shaders with presets" is the most feasible of the four features. Options, from least to most work:
  - (a) ship a ReShade preset bundle (no code);
  - (b) build on or contribute to Dust's plugin-DLL effect framework, which has G-buffer access and so supports depth- and normal-aware effects;
  - (c) write custom Ogre compositors and materials;
  - (d) write your own `IDXGISwapChain::Present` hook (only gives the final image, without G-buffer access unless you also hook earlier stages).

  The existence of Dust shows (b) and (d)-style hooks work in practice.
- A preset system (switchable profiles) could live in an RE_Kenshi plugin UI (KenshiLib examples include UI), driving Dust/Ogre parameters (speculation).

### Gaps
- No official Lo-Fi documentation of the rendering pipeline was found. The Ogre version is only community-reported.
- Dust's author, version, licence and source availability couldn't be checked (Nexus 403).

## 5. KCD2 combat: essential mechanics to reimplement

### Takeaway
The core KCD2 loop is directional strikes chosen on a "combat rose", plus timing-based defence:
- a perfect block costs no stamina and opens a riposte;
- a master strike is a directional, timed counter;
- direction-sequence combos;
- stamina as a shared attack and defence resource;
- lock-on target switching.

KCD2 cut the first game's five directions down. Sources disagree on whether it is 4 (up, down, left, right) or "3 + thrust", and on whether the count varies by weapon (maces fewer). There is no official confirmation in the sources found.

### Cited Findings
- **KCD1 baseline (wiki codex; KCD1, not KCD2):**
  - Directions: 5 strike zones chosen with the mouse or right stick on the combat rose. Greyed-out zones can't be used, and the zone shifts after each strike. Polearms can't strike overhead.
  - Perfect block: block as the strike lands (green shield cue). It costs no stamina, interrupts chained strikes and is followed by a riposte (attack during the block). A riposte can only be stopped by another perfect block, so the two can chain.
  - Master strike: block in the same zone the enemy strike comes from, at its start. It is undefendable, must be taught per weapon class, and its window widens with skill until it effectively replaces the perfect block.
  - Combos: set strike sequences, some needing direction changes. If all hits land, the final strike can't be defended.
  - Stamina: strikes and blocks cost stamina. At zero you can't attack, and blocked hits cost health. Armour and shields reduce the stamina cost.
  - Feints: start a strike, then change direction.
  - Clinch: kick to lock weapons, then mash attack; the outcome depends on strength and skill.
  - Lock-on: TAB to lock and switch targets.

  — [KCD wiki.gg Combat](https://kingdomcomedeliverance.wiki.gg/wiki/Combat)
- **KCD2 directions:** one analysis says the five directions became four (up, down, left, right). A player says "now it's not 5 directions + thrust, but 3 directions + thrust". Another says swords lost two directions and maces have three. These are forum sources, not official. — [search summary of Steam/forum results](https://steamcommunity.com/app/1771300/discussions/0/732500746974558221); [sameteem analysis](https://sameteem.com/threads/how-kingdom-come-deliverance-2-evolves-its-combat.28866/?amp=1)
- **KCD2 perfect block and riposte:** after a perfect block, press attack when the blue sword icon appears to riposte. A perfect block costs no stamina, and perfect blocks and ripostes can chain, though chained ripostes can drain stamina quickly. — [Beebom](https://beebom.com/how-to-block-parry-dodge-riposte-in-kingdom-come-deliverance-2/); [Sportskeeda](https://sportskeeda.com/esports/how-improve-combat-kingdom-come-deliverance-2)
- **KCD2 combos:** "chainable strikes with quick animations" performed by choosing a sequence of attack directions. Players find them easier than in KCD1, though some report the mouse not registering direction changes. — [PCGamesN combat combos](https://www.pcgamesn.com/kingdom-come-deliverance-2/combat-combos)
- **KCD2 lock-on:** made "softer" to make switching enemies easier. Players report losing the lock or switching unintentionally while aiming swings, and say it works best one-on-one. — [Steam KCD2 discussion](https://steamcommunity.com/app/1771300/discussions/0/669452747285777170)
- **KCD2 master strikes and dodge:** master strikes were "reworked" (forum claim). Some players find them very easy to land, and others report trouble master-striking a riposte. Against tougher enemies, simple dodging isn't enough and perfect dodges are needed. — [Steam discussions](https://steamcommunity.com/app/1771300/discussions/0/601895662819239243); [Destructoid](https://vip-develop.destructoid.com/?p=1012848)

### Inferences
- Minimum mechanics list for a reimplementation:
  1. Directional attack input (4–5 zones, mouse delta to zone), with an on-screen rose.
  2. Guard direction, plus a timed perfect block (no stamina cost) that opens a riposte window.
  3. A master strike: a counter that requires matching direction and early timing, with a skill-scaled window.
  4. Stamina shared between attack and block, with zero-stamina penalties (blocked hits leak to health).
  5. Combos as direction sequences.
  6. Feints (cancel and redirect).
  7. Lock-on with target switching.
  8. Optional: clinch, perfect dodge, weapon-specific allowed zones.

  Every item needs direction-specific animations and an AI that picks directions and reacts to guards. Kenshi has neither natively, so they would have to be built.

### Gaps
- No official Warhorse documentation or developer interview giving KCD2's exact direction count or timing windows was retrieved. The numbers above are community-sourced and partly contradictory.

## 6. Steam integration limits for a Kenshi mod (AppID 233860)

### Takeaway
Steam-related findings are thin. Known facts:
- RE_Kenshi-based plugins are distributed on Steam Workshop (Direct Control, Attachment Optimization) as well as Nexus;
- RE_Kenshi on Steam 1.0.68 runs through a separately generated compatible executable, with `--norekenshi` to start vanilla;
- KenshiCoop uses Steam P2P networking from inside a plugin.

### Cited Findings
- Kenshi's Steam store page is AppID 233860. — [Steam store](https://store.steampowered.com/app/233860)
- RE_Kenshi plugins appear as Steam Workshop items, for example "Direct Control (Re_Kenshi)" and "Attachment Optimization (RE_Kenshi)", mirrored on smods (snippets). — [smods](https://catalogue.smods.ru/?p=442112); [smods](https://catalogue.smods.ru/archives/443337)
- RE_Kenshi's installer creates a 1.0.65-compatible executable for 1.0.68 in the RE_Kenshi directory, and launching with `--norekenshi` starts vanilla 1.0.68. The installer also creates shortcuts (v0.3.2 fixed installer shortcuts). — [GitHub RE_Kenshi](https://github.com/BFrizzleFoShizzle/RE_Kenshi); [releases](https://github.com/BFrizzleFoShizzle/RE_Kenshi/releases)
- KenshiCoop connects through Steam P2P by default (no port forwarding). — [GitHub KenshiCoop](https://github.com/nhoral/KenshiCoop)

### Inferences
- RE_Kenshi itself must be installed through its installer, which edits `Plugins_x64.cfg` and generates the compatible executable. Plugins can then be delivered via Workshop. A Steam update that changes the Kenshi exe could break the compatibility step (speculation).
- Steamworks features (P2P, presumably the user's Steam identity) are reachable from a plugin because the game process already has the Steam API initialised, as KenshiCoop shows.

### Gaps
- I didn't verify how Workshop handles DLL plugin files (whether RE_Kenshi loads plugins straight from Workshop folders), Steam launch-option conventions, or Lo-Fi's policy on code mods.
- I found no information on whether Lo-Fi has released, or plans, any patch after 1.0.68 that would affect plugin compatibility.
