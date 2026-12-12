---
name: run-strategic-server
description: Build, run, and drive the Art of War Kenshi strategic server (live dashboard, map API, war tables, DeepState front line, battlemap.online proxy). Use when asked to start the strategic server, smoke its API, take a screenshot of the dashboard or live map, test the war table, run its tests, or build the MapLibre bundle.
---

The strategic server is a Node 18 http server: a live dashboard (`/`), a public map API (`/v1/*`), a TCP bridge for game servers, and proxies for DeepStateMap and battlemap.online. Drive it with `.claude/skills/run-strategic-server/driver.mjs`: it starts a throwaway instance on free ports, smokes it with HTTP, screenshots the dashboard with headless Chromium, and plays the war table as a fake game server plus player.

All paths below are relative to `strategic-server/`.

## Prerequisites

Node 18.19 (what this host has). No `apt-get` was needed: the libraries headless Chromium uses (libnss3, libgbm, libatk…) were already installed.

## Setup

```bash
npm install
npx playwright install chromium --only-shell   # ~2 MB download into ~/.cache/ms-playwright
```

## Build

`web/*.js` (MapLibre live map, front line) is bundled by rollup into `public/dist/`. Rebuild after editing `web/`; `public/index.html` is read on every request and needs no build.

```bash
npm run build
```

## Run (agent path)

```bash
node .claude/skills/run-strategic-server/driver.mjs start    # fresh world, ports 4046 (dashboard) 4047 (map API) 4048 (bridge)
node .claude/skills/run-strategic-server/driver.mjs smoke    # 12 HTTP checks, PASS/FAIL, exit 1 on failure
node .claude/skills/run-strategic-server/driver.mjs shot     # full-page + live-map PNGs, prints console errors
node .claude/skills/run-strategic-server/driver.mjs table    # war table end to end over bridge + /v1/table
node .claude/skills/run-strategic-server/driver.mjs stop
```

| command | what it does |
|---|---|
| `start` | Spawns `src/server.js` detached with `FRESH=1`, `SPEED=20` and its own `DATA_DIR`, then waits for `/api/state` |
| `status` / `logs` | Whether it is running / the server's stdout |
| `smoke` | Dashboard HTML, sim state, feed, bundle and worker MIME types, `/dist` traversal blocked, battlemap status, DeepState dates and latest day, `/v1/map`, `/v1/factions`, `/v1/table` needs a key |
| `shot [path] [name]` | Opens `path` (default `/`), waits for the SVG territory map, the MapLibre canvas and the front-line slider, then writes `<name>.png` and `<name>-livemap.png` |
| `table` | Authenticates to the bridge with the instance's `bridge.key`, joins player `Driver`, plays a character in a nation with an army, adds/moves pieces, sends one bad piece (expects 400 `bad_kind`), checks the public map does not leak the table |
| `stop` | SIGTERM, then SIGKILL after 5 s |

Everything goes under `$CLAUDE_JOB_DIR/tmp/aow-run/` (or `$TMPDIR/aow-run/`, or `AOW_RUN_DIR`): `data/`, `server.log`, `shots/*.png`, `driver.token`. Change ports with `AOW_PORT`, `AOW_MAP_PORT`, `AOW_BRIDGE_PORT`.

### Direct invocation

Most changes touch `src/*.js` modules that take a world object. Test them in-process, as `test/wartable.test.js` does: `createWorld({ seed, startFactions, bots })` from `src/sim.js`, then call the module. One file:

```bash
node --test test/wartable.test.js
```

## Test

```bash
npm test
```

Expect 195 tests: 190 pass, 0 fail, 5 skipped. It takes a few minutes.

## Gotchas

- **Ports 4040, 4042 and 4043 belong to the production instance under pm2**, and 4045 was taken by another worktree's `public-map/server.mjs`. Never stop those; the driver refuses to start on a taken port instead.
- **Playwright 1.62+ needs Node 20.** This host has Node 18, so `package.json` pins `playwright@1.61.1`, the last version with `engines.node >=18`.
- **MapLibre 6 needs WebGL2.** The headless shell only offers it through SwiftShader, so the driver launches Chromium with `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`. Without them the live map stays blank.
- **The first key to play a name owns it.** A new random token on each run made the second `table` fail with "no nation took the player". The driver keeps its token in `driver.token`; `start` wipes `data/`, so the name is free again.
- **`/v1/map` lists armies in `assets[]` with `kind: 'army'`**, not under an `armies` key.
- **A fresh world may have no army in the field for the first seconds.** `table` then exits 3 with "no army in the field yet". Wait ~15 s after `start` and run it again.
- **The front line needs GitHub.** `smoke` and `shot` fetch DeepState days from `api.github.com` and `raw.githubusercontent.com`. Fetched days are cached under `data/frontline/`, but `start` clears that cache.
- **Without `BATTLEMAP_API_KEY` in `~/.env.services`** the live map shows "battlemap.online off: …" and `/api/battlemap/*` answers 503. Nothing else depends on it.

## Troubleshooting

- **`Playwright requires Node.js 20 or higher`** when running `npx playwright install`: a newer Playwright got installed. Run `npm install` to restore the pinned 1.61.1.
- **`port 4046 is taken by another process`**: another instance is running; run `driver.mjs stop`, or set `AOW_PORT`/`AOW_MAP_PORT`/`AOW_BRIDGE_PORT`.
- **`no nation took the player`** on a running instance whose name was claimed by an older token: `driver.mjs stop && driver.mjs start` resets the world.
