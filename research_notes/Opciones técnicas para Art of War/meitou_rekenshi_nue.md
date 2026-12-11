# MeitouClient, Shutori RE_Kenshi Source and NUE: what they are and whether they can serve as a client for Art of War (as of 2026-12-11)

Method note: all three projects have public GitHub repositories. I checked them through the GitHub API (`gh api` / `gh search`) on 2026-12-11. The folder names the user downloaded (`MeitouClient-master`, `Shutori_Re_Kenshi_Source-master`, `nue-main`) match GitHub's default "Download ZIP" naming, `<repo>-<default branch>`, for the three repositories below. Their default branches are `master`, `master` and `main`. The match is an inference from naming. I could not compare file hashes because the archives are not available locally. General web search (Bing-style index) found **none** of the three projects. The search terms tried were "MeitouClient Kenshi", "Meitou open-source Kenshi reimplementation", "Shutori RE_Kenshi source github" and "\"nue\" Kenshi github". So the community is GitHub-centred and very new, and outside coverage (Reddit, Nexus articles, press) was not found.

## 1. What is MeitouClient / Meitou.Game?

### Takeaway
MeitouClient is a public, GPL-3.0-or-later, from-scratch C#/.NET 11 reimplementation of the Kenshi engine by Martin Vlček (GitHub `VlcekM`). It uses its own Vulkan renderer (plus a Metal backend on macOS), not MonoGame, Godot, Stride or Ogre. It reads the original game's data (FCS `.mod`/`.base`, Ogre `.mesh`/skeletons, terrain, saves) from a legally installed Kenshi. It is extremely active: created 2026-10-06, nightly releases, about 200 stars and about 54 forks. It has **no official multiplayer**: the maintainer said in Nov 2026 that "official" MP is "still kinda far off". It does have a deterministic headless simulation and a third-party P2P co-op proof of concept.

### Cited Findings
**Identity, author, licence**
- Repo `VlcekM/MeitouClient`. Description: "Open-source reimplementation of the Kenshi engine in C# / .NET 10 using a custom Vulkan renderer. Needs your own copy of Kenshi." Homepage `meitou.kenshi.wiki`. Licence GPL-3.0. Owner is a personal user account. — [GitHub repo](https://github.com/VlcekM/MeitouClient)
- The README says: "C#/.NET 11 reimplementation of Kenshi, aiming to run original content, mods and saves unchanged. No game assets are shipped; an installed legal copy is required." — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)
- Licence: "GPL-3.0-or-later, with license exception." The exception (GPL §7) only allows linking with NVIDIA DLSS/Streamline binaries. `Directory.Build.props` sets `PackageLicenseExpression` GPL-3.0-or-later. — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md), [LICENSE-EXCEPTION.md](https://github.com/VlcekM/MeitouClient/blob/master/LICENSE-EXCEPTION.md), [Directory.Build.props](https://github.com/VlcekM/MeitouClient/blob/master/Directory.Build.props)
- The README says: "Readers and game logic use interoperability facts; proprietary SDKs/original content/decompiled code are not distributed." The format docs, however, label findings as "**Verified:** headers and decompiled Kenshi loader (`FUN_14086ab20`…)". So the research is based on decompiling the original game, but decompiled code is not committed. — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md), [docs/formats/overview.md](https://github.com/VlcekM/MeitouClient/blob/master/docs/formats/overview.md)
- Contributors by commit count: VlcekM 6132, Bazouz660 1330, teppuM 454, SpaceCowboyServer 268, Demitrix2k 260, "claude" 156, github-actions 144, then others. The repo contains `CLAUDE.md`, `AGENTS.md` and `HANDOFF.md`, and recent commits are authored by "Claude", so development leans heavily on AI coding agents. — [GitHub contributors API](https://github.com/VlcekM/MeitouClient/graphs/contributors), [repo root](https://github.com/VlcekM/MeitouClient)

**Engine and technology**
- Engine constraints from DECISIONS.md:
  - "Rendering: Vulkan only; native API/Core/compiler in `Meitou.Game/Rendering/Gpu/`". Bindless descriptor indexing and multi-draw indirect are required.
  - The shaders are its own GLSL, compiled with a bundled shaderc. "Kenshi HLSL supplies facts only."
  - Navigation uses DotRecast. Havok is "a reference" only.
  - Code mods use Meitou's own loader and Harmony.
  - It supports FSR and DLSS, and GI through ray queries. — [DECISIONS.md](https://github.com/VlcekM/MeitouClient/blob/master/DECISIONS.md)
- There is also a Metal backend for macOS (`src/Meitou.Game/Rendering/Metal`, through SharpMetal). It is compiled by default on macOS. — [Directory.Build.props](https://github.com/VlcekM/MeitouClient/blob/master/Directory.Build.props)
- Solution layout: `src/` holds `Meitou.Core`, `Meitou.Data`, `Meitou.Game`, `Meitou.Lua` and `Meitou.Simulation`. The repo also has `launcher/`, `services/Meitou.Reports`, `site/` (Astro), `tests/`, `tools/` and `analyzers/`. — [repo tree](https://github.com/VlcekM/MeitouClient/tree/master/src)
- Languages by bytes: C# about 35.8 MB, then small amounts of C, Astro, Python, JS, PowerShell, Shell and C++. Repo size is about 205 MB. — GitHub languages API for [VlcekM/MeitouClient](https://github.com/VlcekM/MeitouClient)

**Reads Kenshi data files**
- `src/Meitou.Data` has folders `Fcs`, `Ogre`, `Havok`, `Save`, `World`, `Textures`, `Audio`, `Particles`, `Physics` and `Ui`. — [src/Meitou.Data](https://github.com/VlcekM/MeitouClient/tree/master/src/Meitou.Data)
- `docs/formats/` documents these formats:
  - `fcs-mod.md`, `ogre-mesh.md`, `ogre-skeleton.md`, `ogre-material.md` and `terrain.md`
  - `havok-tagfile.md`, `phs.md`, `save.md`, `mygui.md`, `wwise-bnk.md`, `particle-universe.md` and `zones.md`
  - `rekenshi.md` and `rekenshi-data.md`, plus `kenshilib-1068.md/.tsv` — [docs/formats](https://github.com/VlcekM/MeitouClient/tree/master/docs/formats)
- Load order reproduces the original: `gamedata.base`, `Newwworld.mod`, `Dialogue.mod`, `rebirth.mod`, then the mods in `data/mods.cfg` order. Workshop items are found in `steamapps/workshop/content/233860/`. — [docs/formats/overview.md](https://github.com/VlcekM/MeitouClient/blob/master/docs/formats/overview.md)
- The README states "MeitouClient should be fully compatible with Forgotten Construction Set Kenshi mods". There is also a C# code-mod API. — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)
- RE_Kenshi plugin DLLs are **ignored**. Meitou supports `RE_Kenshi.json` file rebinds and sound banks. Popular RE_Kenshi mods are either built in or ported to the C# API. — [docs/formats/rekenshi.md](https://github.com/VlcekM/MeitouClient/blob/master/docs/formats/rekenshi.md)
- Steam and GOG (Galaxy, Heroic, Lutris, Bottles) installs are found automatically. Otherwise it uses `KENSHI_PATH` or `meitou.local.json`. — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)

**Build requirements and platforms**
- `global.json` pins SDK `11.0.100` with `rollForward: latestFeature`. The default target framework is `net11.0`. There is a `net10.0` legacy build only for macOS 13 Ventura (`MeitouLegacyMac`). Warnings are treated as errors, and unsafe code is allowed. — [global.json](https://github.com/VlcekM/MeitouClient/blob/master/global.json), [Directory.Build.props](https://github.com/VlcekM/MeitouClient/blob/master/Directory.Build.props)
- Conflict: the repo's one-line description still says ".NET 10" while the README and build files say .NET 11. The build files are authoritative. — [repo](https://github.com/VlcekM/MeitouClient) vs [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)
- Build commands from the README: `dotnet build -c Release`, `dotnet test -c Release --filter "Category!=Slow&Category!=Bench"` and `dotnet run -c Release --project src/Meitou.Game`. "Slow tests require assets/GPU/long runs; Bench tests assert timing." — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)
- Releases and the launcher ship for Windows x64, Linux x64 (AppImage), macOS arm64 and macOS x64. — [README](https://github.com/VlcekM/MeitouClient/blob/master/README.md)

**State / maturity**
- Created 2026-10-06. Last push 2026-12-11T04:14Z. 204 stars, 54 forks, 9 open issues at the time checked. Search counts: about 1582 issues and about 729 PRs in total. — GitHub API for [VlcekM/MeitouClient](https://github.com/VlcekM/MeitouClient)
- Latest stable release v0.27.0 (2026-12-07), before it v0.26.2 (2026-12-03). Nightlies are `v0.27.1-nightly.20261210.2` and others, several per day. Launcher v1.24.1 (2026-12-07). — [Releases](https://github.com/VlcekM/MeitouClient/releases)
- Public API compatibility is checked against baseline release 0.26.2 (`MeitouApiBaseline`) for Core, Data, Simulation and Game. — [Directory.Build.props](https://github.com/VlcekM/MeitouClient/blob/master/Directory.Build.props)
- A large third-party mod ecosystem already targets it, including a `Meitou-Modding-Ecosystem` GitHub org:
  - MeitouTransport, MeitouMaestro and a MeitouModTemplate with CI publishing to Steam/Nexus
  - PZA-Mods (WASD/controller, Supply Lines, Lua host "MeitouMoonscript"), teppuM (Fiefdom, Living Voices) and deseven (Vehicle Framework)
  - Most are GPL-3.0, AGPL-3.0 or Unlicense — GitHub search "MeitouClient" ([example: MeitouModTemplate](https://github.com/Meitou-Modding-Ecosystem/MeitouModTemplate), [MeitouTransport](https://github.com/Meitou-Modding-Ecosystem/MeitouTransport), [teppuM/meitou-fiefdom](https://github.com/teppuM/meitou-fiefdom))

**Multiplayer relevance**
- Simulation: "headless, deterministic, fixed 1/30 s game-time tick. Ordered effects and stateless seeded rolls; agreement across worker counts." — [DECISIONS.md](https://github.com/VlcekM/MeitouClient/blob/master/DECISIONS.md), [docs/simulation.md](https://github.com/VlcekM/MeitouClient/blob/master/docs/simulation.md)
- Issue #1656 (closed 2026-12-01) asked for deterministic managed Sin/Cos/Atan2 so that state hashes match across platforms, "so one pin table holds everywhere and replays or multiplayer can rely on it". Before the fix, golden hashes were pinned on Linux only. — [Issue #1656](https://github.com/VlcekM/MeitouClient/issues/1656)
- Issue #749 (closed 2026-11-15): a third party asked where to hook remote character state. VlcekM replied: "'official' Meitou MP is still kinda far off… There's no hook for remote character state yet." — [Issue #749](https://github.com/VlcekM/MeitouClient/issues/749)
- Third-party proof of concept: `mattresspad/MeitouP2P` is "a C# session connector for one host and one guest on the same Windows PC" over loopback TCP (port 42870). It supports MeitouClient 0.20.0/0.20.1 only. `MeitouP2P-Coop` is a "developer preview" in which the guest moves one granted character through a host-validated `MoveOrder` while "the guest simulation and the rest of the world run locally". It uses "private drawing and input hooks". Both are GPL-3.0, and the last push was 2026-11-22. — [MeitouP2P](https://github.com/mattresspad/MeitouP2P), [MeitouP2P-Coop](https://github.com/mattresspad/MeitouP2P-Coop)
- MeitouP2P-Coop cites nhoral's *KenshiCoop* as its gameplay reference. — [MeitouP2P-Coop README](https://github.com/mattresspad/MeitouP2P-Coop), [KenshiCoop](https://github.com/nhoral/KenshiCoop)

### Inferences
- MeitouClient is a **full engine reimplementation**. It is not a launcher, viewer or terrain tool, though it includes a launcher and a world/character viewer as sub-tools (`docs/viewer.md`, `launcher/`). It is the only one of the three projects that could serve as a "new engine/client" for Art of War.
- Fit for Art of War:
  - **For.** C# with the full source available. It has a deterministic fixed-tick headless simulation, a public modding API with API-compat checks, Harmony patching, cross-platform builds (including Linux, so it could in principle run headless on this host), and data readers for all Kenshi formats. A headless `Meitou.Simulation` could even serve as an authoritative server-side simulation. That is a big change from today's C++ Ogre plugin and Node.js setup.
  - **Against.** There is no official network layer or remote-entity hook, and the maintainer says MP is far off. The only co-op proof of concept is loopback-only, pinned to an old version (0.20.x) and relies on private hooks. The project is about two months old, changes daily (several nightlies a day) and is mostly maintained by one person with heavy AI-agent help, so APIs and internals will churn. It requires Vulkan with bindless and MDI, which excludes older GPUs. It needs the user's own Kenshi install.
  - **Not portable.** Our existing C++ RE_Kenshi/KenshiLib plugin code would not load: Meitou ignores RE_Kenshi DLLs. Plugin logic would have to be rewritten as C# code mods, or the Meitou core forked.
- Licence impact: GPL-3.0-or-later. A C# code mod loaded into the Meitou process and linked against its assemblies would very likely have to be GPL-compatible. Node.js servers talking over a network protocol are separate programs and are not affected. The ecosystem's mods use GPL, AGPL or Unlicense, which is consistent with this. This is a legal inference, not legal advice.
- Legal/ethical risk: the research relies on decompiling `kenshi_x64.exe`. The project says no decompiled code is committed. Lo-Fi Games' stance on Meitou was not found.
- The user's test filter `Category=Slow&Category!=Bench` selects **only** the slow suite. Per the README, that suite needs the Kenshi assets and a GPU. The quick suite is `Category!=Slow&Category!=Bench`. On this host, which has no GPU or Kenshi install, the slow tests would likely fail or be skipped.

### Gaps
- I could not verify the user's local archive against a specific commit (no hashes).
- I found no statement from Lo-Fi Games about MeitouClient.
- I did not read `docs/engine.md` or the modding wiki in depth, for example on whether a supported headless/dedicated mode exists beyond tests and agent-playtest tooling.
- I found no Reddit, Nexus article or press coverage. Web search returned nothing, so community size outside GitHub is unknown.
- I did not verify how complete the gameplay is against vanilla Kenshi (the docs track "faithful parity" per system).

## 2. What is "Shutori Re_Kenshi"?

### Takeaway
It is **not** a fork or source release of RE_Kenshi itself. `shutori/Shutori_Re_Kenshi_Source` is a small GPL-3.0 "source disclosure" of C++ code for three of Shutori's own **RE_Kenshi plugins**: Defensive Positions, Proving Grounds and Character Inspector. It is explicitly "not a build tree". It targets the original Kenshi through RE_Kenshi and KenshiLib, mainly Kenshi 1.0.65, with 1.0.68 as an intended target.

### Cited Findings
- Repo `shutori/Shutori_Re_Kenshi_Source`: "GPLv3 C++ source disclosure for Shutori RE_Kenshi mods (Defensive Positions, Proving Grounds, Character Inspector)". Licence GPL-3.0. Created 2026-08-02, last push 2026-09-26, 3 commits, 3 stars, 0 forks, about 0.5 MB. Languages are C++ (about 1.8 MB) and a little C. — [GitHub repo](https://github.com/shutori/Shutori_Re_Kenshi_Source)
- The README says it is "GPLv3 source disclosure for Shutori's RE_Kenshi plugins". It contains "C++ source files only (.cpp/.h)", "Copyright (C) 2026 shutori". "Not a build tree… does not include Visual Studio projects, third-party SDKs (KenshiLib / Boost), mod packaging files, art, or binaries. Building requires the private/dev project trees and KenshiLib dependencies separately." It links RE_Kenshi on Nexus (mod 847). — [README](https://github.com/shutori/Shutori_Re_Kenshi_Source/blob/master/README.md), [RE_Kenshi on Nexus](https://www.nexusmods.com/kenshi/mods/847)
- Structure:
  - `CharacterInspector/`: body silhouette, protection model, stats UI and tests.
  - `DefensivePositions/`: command issuer, defense controller, persistence, arrival monitor, UI and tests.
  - `ProvingGrounds/`: a large arena/sparring/betting/matchmaking/MMR/leaderboard system. It includes `CombatHooks`, `NativeSyncBoundary.h` and `ArenaNativePersistence`. — [repo tree](https://github.com/shutori/Shutori_Re_Kenshi_Source/tree/master)
- Kenshi version: a comment in `DefensivePositions/plugin/src/game/Persistence.cpp` says KenshiLib's `HashToVersionMap` "only ships hashes for Steam/GOG 1.0.65, while the design doc also targets 1.0.68". An UNKNOWN version is not fatal. — [Persistence.cpp](https://github.com/shutori/Shutori_Re_Kenshi_Source/blob/master/DefensivePositions/plugin/src/game/Persistence.cpp)
- RE_Kenshi itself is BFrizzleFoShizzle's project on GitHub, and its wiki documents features as of v0.2.13. — [RE_Kenshi features wiki](https://github.com/BFrizzleFoShizzle/RE_Kenshi/wiki/RE_Kenshi-Features)
- Related ports:
  - Proving Grounds was ported to C# for Meitou by a different user ("Proving Grounds (Shutori's Kenshi arena mod) ported to C# for Meitou… GPLv3"). — [roscatoday/ProvingGroundsMeitou](https://github.com/roscatoday/ProvingGroundsMeitou)
  - Shutori's Character Inspector was reused in NUE, which credits Shutori and links this repo. — [NUE README](https://github.com/dimasazizh/nue/blob/main/README.md)

### Inferences
- This is a useful **reference** for Art of War's existing C++ plugin. It shows working KenshiLib patterns for hooks, UI, persistence and command issuing in RE_Kenshi plugins on Kenshi 1.0.65. It is **not** an engine or client, and it cannot be built as published.
- GPL-3.0: copying its code into the Art of War plugin would make the plugin GPL-3.0 when distributed. Reading it for patterns is fine.
- The Steam Workshop/Nexus pages for the three mods were not checked, so supported Kenshi versions are stated only as far as the code comment says.

### Gaps
- I did not find Shutori's mod pages (Steam/Nexus) for Defensive Positions, Proving Grounds or Character Inspector. Release dates and download counts are unknown.
- I did not check the RE_Kenshi version required by these plugins.
- I could not confirm whether Shutori is the same person as any Meitou contributor.

## 3. What is "nue" in the Kenshi context?

### Takeaway
`nue-main` is almost certainly `dimasazizh/nue`: **NUE (Native UI Enhancement)**, a GPL-3.0 C# **UI mod for MeitouClient** by "Dimsky" (inventory, trade, compass, hover stats, search, build mode, themes). It is not a standalone engine or tool. The well-known "Nue" web framework (`nuejs/nue`, MIT, JavaScript) and other projects named nue are unrelated.

### Cited Findings
- Repo `dimasazizh/nue`: "NUE (Native UI Enhancement) is Kenshi GUI modification that seeks to improve quality of life but still maintaining the vanilla GUI vibes." Licence GPL-3.0, language C# (about 486 KB of code), repo size about 81 MB (images and DLL builds). Created 2026-11-20, last push 2026-12-08, 3 stars, 0 forks. Default branch `main`. — [GitHub repo](https://github.com/dimasazizh/nue)
- The README describes a "Unified package: 0.1.23 for MeitouClient 0.24.0 and later". Features:
  - unified inventory with a 3D avatar preview, squad and vendor trade panels, item comparison, and a Character Inspector (credit to Shutori)
  - a HUD compass, hover stats, a crafting/research search, a reworked build mode, themes ("Skimsands"), and 9 localisations
- The name comes from the Japanese chimera 鵺, "as it combines native Kenshi MyGUI and MeitouClient's own GUI codes". The author is "Dimsky". — [README](https://github.com/dimasazizh/nue/blob/main/README.md)
- Manifest `meitou/Unified/meitou.json`: id `nue.unified`, `apiVersion: 2`, `gameVersion: ">=0.26.0"`, entry `Nue.Unified.UnifiedMod`. The folder also contains a vanilla-style FCS `.mod` folder ("NUE (Native UI Enhancement).mod" plus gui/locale). — [meitou.json](https://github.com/dimasazizh/nue/blob/main/meitou/Unified/meitou.json), [repo tree](https://github.com/dimasazizh/nue/tree/main)
- Releases: v0.2.6 (2026-12-06) and v0.1.23 (2026-11-30). Builds run through GitHub Actions against the oldest supported MeitouClient version. — [Releases](https://github.com/dimasazizh/nue/releases), [README](https://github.com/dimasazizh/nue/blob/main/README.md)
- Ruled out:
  - `nuejs/nue`: "Fastest way to build modern websites", MIT, JavaScript, about 8.8k stars. — [nuejs/nue](https://github.com/nuejs/nue)
  - `docascode/nue`: NuGet Package Extractor, C#, MIT. — [docascode/nue](https://github.com/docascode/nue)
  - `arcnmx/nue`: Rust I/O. — [arcnmx/nue](https://github.com/arcnmx/nue)
  - `nakamura-to/nue`: node.js async library. — [nakamura-to/nue](https://github.com/nakamura-to/nue)
  - None of them mention Kenshi. Searches tried: GitHub `nue-main`, `nue kenshi in:readme`, `kenshi nue`, `nue in:name`, `nue language:C#`, plus web search "\"nue\" Kenshi github".

### Inferences
- NUE is evidence that MeitouClient's UI and mod API are capable enough for substantial UI overhauls in C# (a 3D avatar viewport, custom panels, MyGUI plus Meitou UI). That is relevant if Art of War's UI (faction, war and live-map panels) were rebuilt on Meitou.
- On its own NUE has little value for Art of War beyond UI reference code. It is GPL-3.0, so reused code makes the reusing work GPL.
- The likely reason all three projects sat together in the user's "3dmodels/terrains" folder is that they belong to the same new Meitou-centred ecosystem (NUE credits Shutori and targets Meitou). The folder name does not reflect their content: none of them is a 3D model or terrain asset pack, though Meitou contains terrain/mesh readers.

### Gaps
- I did not verify whether NUE's FCS `.mod` part works in vanilla Kenshi without Meitou. The README addresses MeitouClient only.
- I found no NUE Steam Workshop or Nexus page.
