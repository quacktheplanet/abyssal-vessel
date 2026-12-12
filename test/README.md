# Tests

Abyssal Vessel ships as a single self-contained `index.html`. These tests let
us validate changes headlessly (no browser) before shipping.

## Run everything

```bash
bash test/check.sh
```

This does three things, and is the **golden-rule gate** — never ship a change
without it passing:

1. Extracts the inline `<script>` from `index.html` into `game.js` (gitignored).
2. `node --check game.js` — catches brace/syntax breakage (the #1 cause of past
   regressions from text edits).
3. Runs `test/smoke.mjs` — boots the game, plays ~10 minutes of game time,
   forces level-ups and picks upgrades, then kills the player.

## What the smoke test asserts

- The title → play → level-up → game-over flow works.
- **No runtime errors** are surfaced (it hooks `window.__showErr`, the same
  channel the on-device error banner uses).
- **Every entity array stays under its hard `CAPS` limit.**
- The **canvas sanitizer holds**: `test/mock-env.mjs` mocks a 2D context that
  *throws* on the exact inputs a real browser rejects (negative/non-finite
  radii, out-of-range `globalAlpha`). If a bad value reaches it, the game's
  sanitizing Proxy has regressed.

## How it works

`test/mock-env.mjs` builds a fake DOM + canvas + a virtual clock (`performance`,
`requestAnimationFrame`, `setTimeout`), evaluates the extracted script in a
`vm` sandbox, and drives frames manually.

The game cooperates via a **test seam**: when `window.__avExpose` is set
*before* the script runs, it publishes read references to core state and the
content registries on `window.__av` (`G`, `CAPS`, `WEAPONS`, `STAGES`, …). In
the shipped game `__avExpose` is never set, so the seam is a no-op.

## Adding tests

Import `createEnv`/`extractScript` from `mock-env.mjs`, then drive the game via
`env.frame(dtMs)`, fire UI events with `env.fireOn(id, 'click')`, and assert
against `env.av` (the `__av` seam).

## Visual smoke (screenshots)

`test/shoot.mjs` renders the *real* game in headless Chromium (via Playwright)
at phone size and captures the title, stage selector, options, gameplay,
level-up and stage-clear screens into `test/shots/` (gitignored).

```bash
node test/shoot.mjs
```

It resolves Playwright from a global install if it isn't a local dependency,
and needs the Chromium browser (`npx playwright install chromium`). Optional —
not part of `check.sh`. Handy for eyeballing UI changes without a device.


## v5.0 tools (need Playwright + Chromium; the smoke gate does not)

| command | what it does |
|---|---|
| `node test/trip-shots.mjs <outDir> [scale]` | Real-Chromium screenshots of the weapon looks (evolutions beside their base weapons, Pressure Wave, Ink Plume) and the stage round trip: floor, boss, Trench Heart, ascent, breach, clear screen. |
| `node test/lab-evo.mjs` | Two balance gates only (evolutions in band, the top build still dies deep) in about 10 s. |
| `node test/bench.mjs [label]` | Renderer cost in real Chromium: classic vs layered high/med/low at 0/60/150/300 on-screen enemies. `AV_GPU=1` uses the GPU raster path. `AV_ONLY="layered:med"` limits configs. |
| `node test/showcase.mjs [gameTime] [tier]` | Screenshots every creature stack (`test/shots/stack-lineup-<tier>.png`) and a rising sequence (`stack-rising.png`). |
| `node test/export-stack-templates.mjs [scale]` | Writes paint-over art templates to `assets/stacks/templates/`. |
| `node test/intro-shots.mjs` | Plays the surface launch in Chromium; writes `test/shots/intro-*.png` (float, dive, under water with wake, deep zone with animated enemies). `AV_DPR=2` for retina shots. |
| `node test/sim.mjs [runs] [stage] [w1,w2]` | Balance bot: seeded real runs per starting weapon; survival, clear rate, level, kills, first evolution. Node only. |

The smoke test also asserts the surface launch (no spawns or weapon fire while at the surface, the dive starts, weapons come online after), that ambient fish exist and stay within their 60-fish budget, and that moving leaves a wake. It also asserts the rise mechanic: a boss spawns submerged, can't be targeted, damaged or deal damage while below the plane, and then surfaces.

## Balance lab and gates (v5.2, Node only)

| command | what it does |
|---|---|
| `node test/lab-gates.mjs` | **Balance gates**: 384 headless scenarios (~5 min on 4 cores), 12 pass/fail checks (nothing killed unseen, stage clear rates, no difficulty wall, swarm always coming, evolutions reachable, deeper is harder, no invincible build, no dead weapons, evolutions in band, fleeing is not a strategy, the stage ladder climbs). Exit 1 on failure. `AV_TUNE='{"hpZone":0.6}'` tries knob overrides; `AV_SEED_OFFSET=5000` re-checks on fresh seeds. |
| `node test/lab.mjs <suite> [seeds] [--json out]` | Balance lab suites: `organic`, `core`, `singles`, `pairs`, `evos`, `artifacts`, `tank`, `curve`, `all`. Prints a per-group table; writes JSON to `test/lab-out/` (gitignored). `--tune '{...}'` overrides knobs. |
| `node test/lab-report.mjs <json>` | Digest of a lab results file: organic clear/evolution rates and per-minute curves, singles matrix, strongest/weakest pairs, evolutions table, damage by source, deaths by minute. |

The lab runs the real game script in the same `vm` mock with rendering off (`window.__avNoRender`) and knob overrides (`window.__avTune`), seeded, across a worker pool (`test/lab/pool.mjs`, `worker.mjs`, `run.mjs`). Pilots and the upgrade policy are in `test/lab/pilot.mjs`. Rules and current numbers: handoff §4e.

Run the gates after any balance change; `check.sh` stays the fast correctness gate.
