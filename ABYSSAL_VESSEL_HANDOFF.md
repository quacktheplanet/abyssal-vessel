# Abyssal Vessel — Project Handoff

A handoff for picking up development of **Abyssal Vessel** in a fresh session (Claude Code, GitHub, or otherwise). Read this top to bottom once; it covers what the game is, how it's built, every system, the dev/test workflow, the current state, known issues, and the roadmap.

**Current version:** v5.4
**Format:** a single self-contained HTML file (`index.html`) — HTML + CSS + one inline `<script>`. No build step, no dependencies, no external assets. Open it in a browser and it runs. A committed headless test harness lives in `test/` (Node, no browser needed).

> **v5.2 (Dec 2026):** an automated **balance lab** and **balance gates** (`node test/lab-gates.mjs`), plus the difficulty redesign they drove: a field director keeps a swarm on you that grows with depth, nothing can be killed before it's on screen, encircling rings and lunging hunters stop "run away forever", risers never surface under the vessel, heal loops and i-frame stacking are closed, and every weapon/evolution is checked against the others. See §4e.
>
> **v5.0 (Dec 2026):** merged the two lines that had diverged from v3.2 (`main` v3.3–v3.16 lighting/spawn work + the v4.0–v4.3 stage/test/sprite branch), replaced the default renderer with **layered sprite stacks**, and made the big creatures **rise from the depths**. See §4c. Assets are optional (`assets/`), so serve over HTTP or Pages, not `file://`, to see real art.
>
> **v4.0 added:** a multi-stage structure (Roadmap #1), guarded `localStorage` persistence with per-stage bests (Roadmap #2), an options/customization menu, a load-time content validator, and the committed test harness. See §4a, §5, and the "ADDING CONTENT" banner at the top of the script.

---

## 1. What the game is

A **deep-sea survivor-like** (the *Vampire Survivors* / *Magic Survival* genre) built for **mobile / touch** first. You pilot a modular abyssal vessel descending through the ocean. Weapons fire automatically; you only steer. You survive escalating waves, collect XP to level up and pick upgrades, find artifacts, and fuse maxed weapons into god-tier "evolutions."

**Tone:** awe, dread, discovery. Bioluminescent enemies in near-darkness, the vessel's flashlight glow, eldritch deep-sea horror. **No puns, no comedy.** Fonts: Cinzel (display) + Share Tech Mono / Spectral (body).

**Core loop:** descend through 5 depth zones (by elapsed time) → kill enemies → collect XP gems → level up → pick 1 of 3 upgrades (or skip/bank) → occasionally find a treasure chest with an artifact → max two weapons to unlock their evolution → push deeper. Currently endless ("survive as long as you can"); a multi-level structure is planned (see Roadmap).

---

## 2. How it's built / file layout

Everything lives in `index.html`:

- `<style>` — all CSS (title screen + stage selector, HUD, upgrade/artifact/stage-clear/options screens, error overlay).
- HTML body — canvas, HUD elements, title/game-over/upgrade/artifact/stage-clear/options screens (all toggled via `.hidden`).
- `<script>` — the entire game (~3900 lines). Rendering is **canvas 2D**. Opens with an "ADDING CONTENT" guide banner.

Plus `test/` (committed): `check.sh` (the gate), `mock-env.mjs` (fake DOM/canvas + virtual clock), `smoke.mjs` (headless playthrough), `README.md`.

There is **no module system**. The whole script is wrapped in an IIFE (see Architecture). All game state hangs off a single global object `G`.

> **Note on versioned copies:** during this project, each version was also saved to a fresh filename (`abyssal-vessel-v32.html`, etc.) to defeat an aggressive artifact-viewer cache. In a normal GitHub/Claude Code workflow you do **not** need this — just edit `abyssal-vessel.html` directly and reload. The canonical file is `abyssal-vessel.html`.

---

## 3. Architecture (read this before touching the loop)

### The single global state object `G`
Holds everything: `G.player`, and entity arrays `enemies`, `projectiles`, `enemyProjectiles`, `pickups`, `particles`, `effects`, `spires`, `voids`, `bursts`, `chests`, `orbiters`, `drones`, `mines`. Plus timers (`spawnT`, `bossT`, `chestT`), `cam`, `shake`, `state`, `t` (elapsed seconds), `zoneIdx`, `enemiesKilled`, `best`.

`G.state` is one of: `title`, `play`, `levelup`, `artifact`, `over`. The update half of the loop only runs when `state === 'play'`; render always runs.

### The game loop & the "trampoline" (IMPORTANT — this prevents a whole class of crashes)
The script is wrapped in `(function freshStart(){ ... })()`. Because the artifact host could re-run the script (remount), older versions suffered **"zombie loop" crashes**: a stale game loop from a previous script execution kept running and touched state that had been reset to `null` (the infamous `Cannot read properties of null (reading 'flashT')`).

The fix, still in place and **must be preserved**:
- A single **global trampoline driver** is installed exactly once (`window.__avDriverInstalled`). It calls only `window.__avLoop`, which always points at the newest loop body. Stale closures therefore can't execute.
- `freshStart()` cancels any prior RAF, bumps a generation counter (`window.__avGen`), tears down old state, and clears the error banner.
- The loop body is fully wrapped in try/catch; each subsystem runs via `safeCall(name, fn)` so one failing subsystem can't kill the frame.
- Every function that reads `G.player` guards against null: `updatePlayer`, `render`, `drawPlayer`, `damagePlayer`, `updateHUD` all early-return if `!G.player`.
- An on-screen error overlay (`#err-overlay`, shown via `window.__showErr`) surfaces real errors but ignores empty/phantom/resource errors.

**If you refactor the loop, keep the trampoline, the null guards, and `safeCall`.** They are load-bearing.

### Performance: spatial grid + hard caps
- `const grid` — a spatial hash (90px cells) rebuilt each frame from `G.enemies`. Anything doing proximity queries (weapon targeting, projectile/effect collisions, void/mine AoE) uses `grid.forEachInRadius(x,y,r,cb)` and `nearestEnemy(...)`. This turns O(n²) into ~O(n) and is why 320 enemies run cheaply.
- `const CAPS` hard-limits every entity array: `enemies 320, projectiles 400, enemyProjectiles 220, particles 280, pickups 240, effects 70, spires 40, voids 24, bursts 60, mines 60`.
- **`pushEffect(fx)`** enforces the effects cap (drops oldest when full). **Always use `pushEffect` instead of `G.effects.push`** — uncapped effects caused a real performance-crash because each damaging effect runs a grid query every frame. Damage numbers (`bursts`) and projectile arrays are also cap-checked.

Stress tested: fully-maxed loadout, screen-filling swarm, ~250µs–1.2ms median frame compute against a 16.7ms budget.

---

## 4. Game systems

### Controls
Floating joystick: touch anywhere becomes the anchor, drag to steer (so the thumb isn't over the action). Mouse works too (for desktop testing).

### Weapons — "schools" and levels
13 base weapons, each belonging to a **school**. Each has a `levels` array and `fire(w, p)`. **All base weapons max at level 4** (`maxLevel: 4`) — this was a deliberate rework so the power ceiling (old L5) is reached in 3 upgrades, making evolutions attainable. `fire` reads `this.levels[w.lvl - 1]`.

| id | name | school |
|---|---|---|
| sonar_pulse | Sonar Pulse | sonar |
| pressure_wave | Pressure Wave | pressure |
| bioelectric_arc | Bioelectric Arc | bioelectric |
| parasite_swarm | Parasite Swarm | parasite |
| coral_spire | Coral Spire | coral |
| voidwater_orb | Voidwater Cyclone | voidwater |
| torpedo_array | Torpedo Array | mechanical |
| thermal_vent | Thermal Vent | thermal |
| orbital_ring | Orbital Ring | orbital |
| drone_gun | Sentry Drone | drone |
| prox_mine | Proximity Mine | mine |
| photophore_lance | Photophore Lance | beam |
| ink_plume | Ink Plume | ink |

Some weapons maintain **persistent entities** rather than firing one-shot projectiles: `orbital_ring`→`G.orbiters` (shards circling the player, kept perfectly equidistant via shared phase + index), `drone_gun`→`G.drones` (autonomous turrets, **also equidistant** via index+phase as of v4.0), `prox_mine`→`G.mines`, `voidwater_orb`→`G.voids` (drifting cyclones). Their `fire` reconciles entity count to match weapon level.

**Two newer mechanics (v4.1):**
- **`photophore_lance` (beam):** a *hitscan* lance. `castBeam(x,y,dir,range,halfW,dmg,color)` damages every enemy in a straight corridor (grid query around the segment midpoint + perpendicular-distance test), pierces all, and pushes a short visual `beam` effect. Reuse `castBeam` for any future beam weapon.
- **`ink_plume` (ink):** a lingering cloud (`effect type 'ink'`, mirrors `thermal`) that ticks damage AND **slows** enemies — it sets `e.slowT`/`e.slowMul`, honored in `updateEnemies` (scales the enemy's own locomotion, not external pull). First control/debuff archetype; reuse the slow fields for future control weapons.

Weapons read **artifact bonuses** from `p.bonus` (see below) and per-school damage via `schoolMult(p, school)`.

### Evolutions (the combo system) — deterministic 1:1 (v4.0)
Max two specific weapons (both at L4) and the next level-up offers a gold **EVOLUTION** card. Data-driven via the `EVOLUTIONS` array (recipes) and evolution entries in `WEAPONS` (flagged `evolution: true`). **Evolving consumes BOTH source weapons** and grants the evolved one (which should be ~as strong as both combined, or a bit more). Evolutions are **school-aware**, so damage artifacts still boost them.

**The model is 1:1:** each unordered weapon pair maps to exactly one evolution, and each evolution has exactly one pair. (The old dual-path recipes — `orbital+coral` *or* `orbital+bioelectric` → Halo, etc. — were removed in v4.0 as arbitrary.) A weapon may still appear in several recipes with *different* partners, so it can have more than one distinct evolution. `validateContent()` rejects any duplicate pair or duplicate target, so a future recipe can't reintroduce the ambiguity.

10 evolutions, 10 recipes:

| evolution | recipe |
|---|---|
| resonance_collapse (Resonance Collapse) | sonar + pressure |
| arc_furnace (Arc Furnace) | bioelectric + thermal |
| drone_hive (Drone Hive) | parasite + torpedo |
| black_reef (Black Reef) | coral + voidwater |
| calling_depth (The Calling Depth) | sonar + voidwater |
| halo_array (Halo Array) | orbital + coral |
| swarm_fleet (Drone Fleet) | drone + torpedo |
| abyssal_minefield (Abyssal Minefield) | mine + thermal |
| refraction_lattice (Refraction Lattice) | photophore_lance + sonar |
| drowning_dark (The Drowning Dark) | ink_plume + voidwater |

`getEvolution()` returns the first recipe whose two `from` weapons are both at `maxLevel` and whose `to` isn't already owned. `buildUpgradePool()` always includes an available evolution; `presentUpgrades()` always surfaces it (never lost in the random mix). Evolution apply removes **all** weapons in `from` (the old `replaces` field is gone).

> **Adding a new weapon later:** add it to `WEAPONS` with a `levels` array + `fire`, add its `school` to `SCHOOLS`, and add a recipe to `EVOLUTIONS` (unique pair, unique target) plus an evolved weapon. The system is fully data-driven; nothing else needs editing. See the "ADDING CONTENT" banner at the top of the script.

> **Design note (owner, v4.0):** the chosen direction is **deterministic 1:1** for now. A *choice-based* model (a combo unlocks a pick among several evolution directions, Magic-Survival style) was considered and deferred — the system is centralized in `getEvolution()`/`presentUpgrades()`, so it can be revisited without touching weapon code.

### Artifacts (20) — limited slots, found in chests
Rare. A treasure chest spawns roughly every ~38s (one at a time, after 25s), with an off-screen gold direction arrow when off-screen. Walking into it pauses the game (`state='artifact'`) and offers a **choice of 2** (plus "leave it" → heal 30). You have **4 slots** (`ARTIFACT_SLOTS`). When full, picking a new one opens a swap screen (replace one, or keep your loadout). Artifacts apply/remove reversibly (must be — slots are swappable). They write into `p.bonus`:

`projCount, projSpeed, projSize, pierce, orbCount, droneCount, sonarBursts, school{}` (per-school damage multipliers).

Artifact list (offense / defense / new-weapon / utility):
`munitions` (+1 projectile), `overclock` (proj speed), `swell` (proj size), `piercer` (+2 pierce), `capacitor` (sonar+bioelectric dmg), `bloom` (parasite+mechanical dmg), `reactor_relic`/Leviathan Heart (all dmg +25%, +40 hull), `ballast_relic`/Current Rider (speed + cdr), `aegis`/Aegis Membrane (absorb one hit, recharges), `carapace` (+60 hull + regen), `phase`/Phase Cloak (longer invuln), `gyroscope` (orbital dmg), `uplink` (drone dmg), `detonator` (mine dmg+size), `extra_shard`/Fractured Prism (+2 shards), `extra_drone`/Drone Bay (+1 drone), `resonator_relic`/Echo Chamber (+1 sonar wave), `retaliate_relic`/Counterstrike Core (screen-wide blast when hit, 6s cd), `prism_lens`/Photonic Lens (beam dmg +35%), `ink_gland`/Cephalopod Gland (ink dmg +30%).

### Passives (8) — ordinary upgrade-screen picks
`hull` (+25 max), `ballast` (+12% speed), `reactor` (+12% all dmg, max 4), `cooling` (−10% cd), `sensors` (+40% pickup range), `resonator` (+15% AoE), `glow` (+20% light), `regen` (+0.5 hp/s).

### Level-up + the Skip option
On reaching `xpToNext`, `levelUp()` increments level, raises the threshold (×1.45+1), records `_lastLevelCost`, and opens the upgrade screen. `presentUpgrades()` shows up to 3 cards plus a 4th muted **"Decline & Bank"** card. Skipping (`skipLevelUp()`) reverts the level/threshold and refunds **half** the spent XP toward the next level — lets you hold out for the abilities/combos you want. Selection is **weighted** toward weapons you've already invested in, and options you just skipped are downweighted so they don't repeat back-to-back. Enemy scaling is **time/zone based, not level based**, so skipping never affects difficulty.

### Enemies (12 with the Ironjaw, see §4f)
| id | name | notes |
|---|---|---|
| small_fish | Glassfin | basic |
| crab | Carapace | slow tank |
| jelly | Drift Bell | |
| squid | Inkmind | **ranged** — fires a bright, slow, very visible projectile |
| wreck_drone | Wreck Drone | red eye |
| tentacle | Reaching Arm | heavy hitter |
| eye_cluster | Witness Cluster | splits into Witness on death |
| small_eye | Witness | small, fast |
| anglerfish | Lanternjaw | boss |
| void_maw | Void Maw | teleporter (purple saucer) — re-blinks in **from off-screen only**, has an implosion death animation |
| leviathan | Leviathan Mote | boss |

Spawns are always **off-screen** at `sqrt(W²+H²)/2 + 70`, and avoid a rotating ~85° "safe arc" so the player is never fully encircled with no escape. Ranged enemies (squid) are capped at a few concurrent.

### Zones & scaling (time-based for now — see §4e for the depth plan)
A **zone** is a depth band *within a run* (its enemy `pool` + `spawnRate`, advanced by elapsed time): Continental Shelf (→65s), Twilight Zone (→250s), Abyssal Ruins (→510s), Hadal Depths (→870s), The Mouth (∞). `currentZone()` reads `activeStage().zones || ZONES`. In the last 30% of a zone the next zone's creatures fade into the spawn pool (`TUNE.blend`), so there is no hard wall at a boundary.

All spawn paths (regular, splits, bosses, rings) use one function, `enemyScale()`, with `zf` = zone index + fraction through the zone (continuous, `zoneProgress()`):

- `hp = (1 + zf·TUNE.hpZone + t·stage.hpRamp) · stage.difficulty` (hpZone 0.65)
- `dmg = (1 + zf·TUNE.dmgZone + t·stage.dmgRamp) · (1 + (difficulty−1)·0.5)` (dmgZone 0.16)
- `spd = (1 + min(0.15, t·0.0002)) · (1 + (difficulty−1)·0.15)` — speed is the sharpest knob in the lab, so it only creeps.
- Spawn pressure: the old power/time trickle, **plus the field director** (§4e) that tops the field up to a depth-based floor.
- Bosses spawn on a timer (`bossT`).

### Pickups / XP
XP gems drop from kills. Pickup magnet is intentionally **small** (base radius 48) and only pulls when you're genuinely close — collecting XP is a positioning decision. The Sensor Array passive widens it (+40%/level). Rare HP drops; bosses always drop HP. Pickups are pushed via **`pushPickup`** (cap-enforced; an XP gem that can't fit folds its value into the oldest gem so no progression is lost).

---

## 4a. Stages, persistence, options, validation (v4.0)

### Stages (the multi-level structure — Roadmap #1)
A **stage** is a whole run. The `STAGES` registry reuses the shared zone progression but layers on a difficulty envelope and a win condition. Each stage: `{ id, numeral, name, flavor, difficulty, spawnMult, hpRamp, dmgRamp, clearTime, endless, clearFlavor }`. Stage N starts harder than N-1.

- `activeStage()` → `STAGES[G.stageIdx]` (the active run *and* the title selection).
- **Win (changed in v5.4, see §4g):** `clearTime` is now when the vessel reaches the sea floor. The stage clears after the boss, the Trench Heart and the ascent; `updateStagePhase()` calls `stageClear()` at the end of the breach. That records the best, unlocks the next stage, and shows the stage-clear screen (descend deeper / surface). The final stage is `endless`.
- **Stage select** lives on the title screen (`renderStageSelect()` / `selectStage(±1)`): prev/next, goal, per-stage best, and a "sealed" state for locked stages. `descendPressed()` refuses to start a locked stage.
- **States added:** `G.state` can now also be `'cleared'`. Flow states are `title / play / levelup / artifact / pause / cleared / over`.
- **To add a stage:** append to `STAGES`. Nothing else needs editing.

### Persistence (Roadmap #2)
`SAVE = { unlocked, best:{stageId:depth}, options:{} }`, key `abyssal_vessel_save_v1`. `loadSave()` / `persistSave()` wrap **all** `localStorage` access in try/catch — on failure (e.g. the old artifact sandbox) the game runs on the in-memory `SAVE` with no persistence. Real storage works on GitHub Pages. **Never let storage throw into the game.**

### Options / customization
`OPTIONS` (persisted in `SAVE.options`) is edited by a data-driven options screen built from `OPTION_SCHEMA` (toggle or cycle rows). Current options: screen shake, damage numbers, reduced motion, beam intensity, starting weapon. Render-time options are read live (`shake()`, `spawnHitParticles`, the flashlight `lightR`, damage-number rendering); per-run options apply in `applyOptionsToRun()` (starting weapon). **To add an option:** add a row to `OPTION_SCHEMA` and read `OPTIONS.<key>` where it matters.

### Content validation
`validateContent()` runs once at load and returns a list of problems (missing fields, unknown schools, evolution recipes pointing at non-existent/mis-flagged weapons, non-reversible artifacts, malformed stages, etc.). It's **non-fatal** — logs `console.warn`, exposed as `CONTENT_ISSUES`, and the smoke test asserts it's empty. Add a check here whenever you add a required field to a content table.

### Caps (now fully enforced on push)
`pushEffect`, **`pushPickup`**, **`pushParticle`** all enforce `CAPS`; enemy death-splits and boss spawns (`spawnEnemyAt` returns `null` at cap) respect the enemy cap. An idle/AFK player can no longer grow any array without bound.

---

## 4b. Sprites / graphics (Phase A, v4.3)

The game renders **procedurally (vector + glow)** by default. v4.3 adds an **optional sprite layer** so any entity can render from a sprite sheet instead — **incrementally, one type at a time, with automatic vector fallback**. This is the migration path toward full art without risking what works.

**The renderer plan (incremental, stop anywhere):**
- **Phase A ✅ (done):** sprite system + animation + asset loading, demonstrated on Glassfin (animated) and Carapace (static) using placeholder PNGs in `assets/`.
- **Phase B:** real placeholder art for a few entities; lock dimensions/scale/glow conventions; perf-test on a full swarm.
- **Phase C ✅ (wiring done):** every enemy + the player now carries a `sprite:` field and a `SPRITES` descriptor sized to its hitbox; the 9 without art use `src:''` (pending) and render as vectors. Adding art is a one-line `src` set — see `assets/README.md` for the per-entity target grid/scale table.
- **Phase D ✅ (system done):** per-entity animation states (idle/move/hit/death) driven by existing flags — see "Animation states" below. Demoed on Glassfin. Remaining work is per-type art + tuning, not engine.
- **Phase E (someday):** low-res pixel buffer (authentic pixel look + biggest mobile fill-rate win) + per-stage environment tiles.

**Animation states (v4.3):** a sprite def may declare `anims`, turning the sheet into a **grid** — each clip is a **row** (`y = row*fh`), each frame a column. `pickAnim()` chooses a clip per-entity every frame from its flags: **death** (`e.dying`) > **hit** (`e.flashT>0`) > **move** (`|vx|+|vy|>4`) > **idle**. Per-entity `e._sa = {name,t}` restarts the timeline on state change; `loop:false` clips hold their last frame. A type whose sprite has a **death** clip lingers as an **inert corpse** for exactly that clip's length (`spriteDeathDur`), then is culled — types without one are removed immediately, so there's **no lifecycle change until death art exists**. Corpses are already non-colliding (every collision/AI loop skips `e.dying`). Sprites with no `anims` use the legacy single-row time-cycled strip. Example sheet layout is `assets/glassfin.png` (4 rows: idle/move/hit/death).

**How it works:**
- `SPRITES[id] = { src, fw, fh, frames, fps, scale, rotate }` — sheets are horizontal strips of `frames` cells of `fw×fh`; assets live in `assets/` (served as files — needs a server / GitHub Pages, **not** `file://`).
- `loadAllSprites()` (called at startup) loads them async and **fully guarded**: if `Image` is unavailable (headless) or a file fails, `drawSprite()` returns `false` and the entity's vector `draw()` runs. So the headless smoke test is unaffected.
- Render dispatch: an enemy with `sprite:'<id>'` draws via `drawSprite(ctx, id, x, y, angle, e.id)` (`e.id` desyncs animation), else the vector path. `imageSmoothingEnabled=false` for crisp pixels.
- **Placeholder generator:** `node test/gen-sprites.mjs` (headless Chromium → PNG strips into `assets/`). **Visual check:** `node test/shoot.mjs` writes `test/shots/08-sprites.png`.

**Perf note (important):** the current vector renderer's main cost is `shadowBlur`/gradients per entity. Sprites with glow **baked into the PNG** let us drop runtime `shadowBlur`, so moving to sprites is expected to be a **net performance win**, not a cost. Pixel-art atlases are tiny; a single atlas drawn via `drawImage` is cheap even at the 320-enemy cap. Animation is ~free (frame = `floor(t*fps) % frames`).

**Asset delivery decision (owner):** **assets folder** (PNGs under `assets/`) rather than base64-inlined — easier to iterate art, works on GitHub Pages. Trade-off: needs a server/Pages (won't load from a bare downloaded `file://`).

---

## 4c. v5.0: merge, layered sprite stacks, rising from the depths

### What came from `main` (v3.3–v3.16) in the merge
- **Light-map darkness:** an offscreen `lightCanvas` is filled with depth-tinted darkness (`DEPTH_DARK`/`DEPTH_TINT` keyframes by game time) and light sources punch holes in it via `addLight()`. The light sources are vessel glow, XP gems, weapon effects, chests, mines, drones, explosions and (v5.0) rising creatures and Lanternjaw lures. The background colour follows `DEPTH_BG_C`/`DEPTH_BG_E`, with caustics near the surface. The Beam Intensity option scales the vessel lights.
- **Two-axis spawning:** zone/depth picks *which* enemies; the player's **highest weapon level** picks *how many* (`powerScale`), times the stage's `spawnMult`. v5.0 adds a **time floor**: the effective level is at least `1 + t/150` (lvl 4 pressure by 7.5 min), because a dodge-only pilot could otherwise clear stage I at level 1.
- **Leash cull:** enemies more than `max(900, 0.78·diag)` from the player are silently removed.
- **Torpedo:** a single shot at L1 that detonates (0.55× splash, 65px) at the end of its pierce. v5.0 rescaled its per-level damage back into the v4.2 band (the balance model now counts the splash).

### Layered sprite stacks (the default renderer)
- `STACKS[id]` (keyed by enemy type, plus `vessel`): `{ r, slices, height, frames, fps, rotate, glow, deep, shade, paint, src? }`. `bakeStack()` paints each slice once into an offscreen atlas. Rows are the animation frames, then a white **flash** row, then a **deep/murk** row (only for `deep:true` creatures). A glow halo is baked behind slice 0, replacing runtime `shadowBlur`.
- Projection (`drawStackAt`): slice height `h` scales by `STACK_CAM_D/(STACK_CAM_D-h)` around the screen centre, plus a slight `STACK_TILT` upward shift. A negative `h` (depth `z`) shrinks the creature toward the centre. Gameplay positions are untouched; only drawing is projected. It writes `rawCtx.setTransform` directly. `stackEnd()` restores the camera transform.
- **Real art:** set `src` to a PNG slice strip (columns = slices bottom→top, rows = frames). `loadStackArt()` swaps it in when it loads. `node test/export-stack-templates.mjs` writes paint-over templates. The full spec is in `assets/README.md`.
- **Detail tiers** (`OPTIONS.stackQuality`): `high` draws every slice; `med` keeps full stacks for tall creatures (`height >= STACK_TALL`) and baked poses for the rest; `low` uses baked poses for everything (`getPoses`: whole stack pre-composited at 16–32 headings, one `drawImage` per creature). `auto` (default, `updateAutoQuality`) steps tiers from the smoothed frame time, with a 30s lockout against flapping. Risers always draw full stacks.
- `OPTIONS.renderer = 'classic'` restores the original vector `draw()` functions and the v4.3 flat-sprite layer.
- Draw order: submerged creatures draw before pickups/effects. Surfaced ones are painter-sorted by stack top. Corpses of stacked types **sink and fade** for `SINK_TIME` (via `spriteDeathDur`).

### Rising from the depths
- `ENEMIES[type].rise` is the probability that a spawn ascends instead of arriving from the edge: Lanternjaw 0.75, Reaching Arm 0.6, Leviathan 1. Bosses always rise.
- `beginRise(e)` puts it `RISE_DEPTH` below the plane at a random on-screen spot (`riseSpot`). `updateRising` eases it up over `RISE_TIME` (×1.35 for bosses) with an ease-in "lunge", while it drifts toward the vessel at 45% speed.
- **While `e.submerged`:** it is not in the grid (untargetable), `damageEnemy` ignores it, and it has no contact damage, AI or ignite/HP bar. It is telegraphed by the murk silhouette, bubbles, a surface ring (red for bosses) and a light-map glimpse. On surfacing: a particle splash plus a small shake.
- Any new code that loops `G.enemies` directly for damage or targeting must skip `e.dying || e.submerged`.

### Performance: measured, not guessed (`node test/bench.mjs`)
Real headless Chromium, 390×844 @2×, every enemy on-screen (worst case), `render()` ms per frame including rasterisation. Headless rasterises on the CPU, so compare **ratios**. `AV_GPU=1` uses Chromium's GPU raster path; the ordering was the same.

| enemies on screen | classic vector | layered high | layered med | layered low |
|---|---|---|---|---|
| 60 | 34 | 53 | 30 | 19 |
| 150 | 63 | 93 | 55 | 28 |
| 300 | 68 | 211 | 109 | 32 |

What this means:
- Stacking costs roughly one image draw per slice. At High, a full swarm is about 2–3× the old vector cost.
- The baked-pose Low tier is about **2× cheaper than the old vector renderer**, because it has no `shadowBlur`, gradients or paths per creature.
- Auto quality lets small fights look their best and big swarms stay smooth.
- Per-slice cropping cut High by ~45%. Caching bound methods in the `ctx` safety proxy removed a per-call allocation.
- Remaining big fixed cost: about 13–19 ms of background, caustics and light map even with zero enemies, on CPU raster. That's the next optimisation target if low-end phones struggle.

### Balance bot (`node test/sim.mjs [runs] [stageIdx] [weapon,...]`)
It plays real seeded runs headlessly: kites threats, collects XP, plans evolution pairs, and takes the first artifact. It reports median survival, clear rate, level, kills and first-evolution time per starting weapon. On v5.0 stage I with 3 runs each, the overall clear rate is about 46%. Bioelectric, coral, thermal, orbital and drone starts trail; the sample is small, so confirm with more runs or real play. Evolutions usually land at 6–9 min or not at all by 10 min.

## 4d. v5.1: surface launch, motion cues, creature animation

All of it lives in the **WORLD AMBIENCE** block just above the RENDER banner, plus the enemy animation helpers next to `updateEnemies`. None of it touches gameplay state except the intro gates and the squid jet.

- **Surface launch:** for `INTRO_FLOAT` (1.6 s) the vessel bobs on a sunlit wave surface beside the support ship (`ship` stack at `SHIP_POS`) and marker buoys. Then, over `INTRO_DIVE` (3.4 s), the surface becomes a plane `surfaceHeight()` px *above* the play plane, moving toward the camera with the same projection as the stacks, so it grows and fades overhead. The wave surface is a tileable 256 px texture baked once, filled as a `createPattern` (two drifting layers). Spawning is off until half-way through the dive and weapons stay quiet until 45% (`introWeaponsHeld`). `G.skipIntro` / Options → Surface Launch turns it off.
- **Marine snow** replaces the old screen-space haze, which moved with the camera and made steering read as spinning on the spot. Specks are hashed per world tile (`_hash`), so there is no state and no allocation, on three layers below the plane (z 520/240/70) and one sparse near layer between the plane and the camera (z −330). Each layer uses the stack projection, so it parallaxes correctly. Caustics are also world-anchored now (0.6× parallax).
- **Ambient fish:** `G.schools` / `G.ambFish` (cap `AMB_FISH_CAP` = 60). Minnows are shallow and lanternfish deep (zone ≥ 2; they add small lights to the light map). Schools spawn off-screen (ahead of the vessel when it's moving), swim slowly, scatter from the vessel within 130 px, and despawn when far away. They're drawn through the 'low' pose cache, one drawImage per fish. They are not enemies: no grid, no collisions, no XP.
- **Wake:** `updateWake` emits stern bubbles scaled by speed (only while particles are under 75% of the cap, so hit sparks are never crowded out) and keeps `p.trail`, drawn as a widening, fading line. `p._pc` is the propeller frame clock.
- **Creature animation:** every stack type now has 2–6 frames (see the table in `assets/README.md`). `animateEnemy()` advances a per-enemy clock `e._ac` at `fps × (0.55 + 0.6 × speed ratio)`, and `enemyFrame()` picks the row. Blink types use a random timer. Two cases couple to gameplay: squid (`jet: true`) move at `0.4 + 1.9·max(0, sin(phase))` × speed, which averages about 1×, with a pink puff each cycle (`enemyPuff`) and a muzzle puff when firing; drones (`sputter: true`) puff exhaust at random.
- **Perf:** ambience adds nothing measurable. On CPU raster at 390×844@2x, the 0-enemy render is about 13 ms, and the low tier is 30 ms at 300 enemies; `test/bench.mjs` now includes schools and a wake trail.

## 4e. v5.2: balance lab, balance gates, difficulty redesign

The owner's rules, and the code that enforces each (all knobs live in the `TUNE` object above `enemyScale`; the lab can override any of them per scenario via `window.__avTune`):

1. **Nothing dies before you see it.** `onScreen(e)` gates `damageEnemy`, the spatial grid used for targeting, and pressure-wave targeting: a creature off screen can't be hit. (`TUNE.gate`.) Lab: 0.2% of kills are "unseen" (edge grazes), down from 72% for some weapons.
2. **There are always creatures coming, more with depth.** The **field director** (`fieldTarget(t)`) is a floor on living hunters: `14 + 6.5/min` (to 10 min) `+ 3/min` after, cap 200, × `stage.spawnMult`. When the field is thin it refills at up to 6 spawns/s. 45% of spawns go **ahead** of a moving vessel (`TUNE.ahead`).
3. **Keep the swarm at bay, but no running away forever.** From 75 s, an **encircling ring** (`spawnRing`) closes in every `max(38, 70 − t/30)` s: 14 + 1.6/min creatures on a circle just off screen, with an escape gap in the first zones that closes by the Abyssal Ruins. Small fish and anglerfish **lunge**: a 0.35 s wind-up tell, then a 0.28 s dash at ×2.4–2.6 speed along the locked line. The lab's straight-line `flee` pilot dies in 100% of runs, after 41 s on average, against 107 s for the pilot that fights on the move.
4. **Risers never come up under you.** A submerged creature keeps `riseKeepOut = its radius + vessel radius + 70` px away; if you drive over it, it's pushed to that ring. It stays visible (2.5D) but surfaces beside you, never under. (Smoke test asserts it.)
5. **Deeper is harder for every build.** Continuous depth scaling (§4 Zones), post-hit **i-frames shrink with depth** (`hitInvuln`: 0.7 s, −7% per zone, floor 55%; Phase Cloak +0.4 s each), and **repairs pause 2 s after a hull hit** (`regenPause`), so regen/carapace stacks recover between fights instead of out-healing a swarm. An empty upgrade pool heals 15% (it used to be a full heal: the "full restore" invincibility loop).
6. **Getting stronger is real.** Level cost is `5 + 6n + 0.35n²` (it was ×1.45 per level, which stalled runs around level 15). A new weapon that completes an evolution recipe with one you own is weighted 5× in the upgrade draw.

### The lab (`test/lab.mjs`, `test/lab/*`)
Headless, no rendering (`window.__avNoRender`), parallel over all cores (`test/lab/pool.mjs`), seeded. About 0.2 s per 75 s forced probe and 3.5 s per full 10-minute run.
- **Organic** runs play a real game from a starting weapon (or an evolution plan) with the kite pilot and a sensible upgrade policy (`test/lab/pilot.mjs`).
- **Forced** probes drop a given loadout (weapons at levels, passives, artifacts) at any time T and measure 60–150 s.
- Pilots: `kite` (decent, not expert: dodges, sidesteps lunge tells, collects, lets the swarm reach its shards when its whole kit is contact-range), `still` (facetank), `circle`, `flee`.
- Metrics per run: unseen-kill %, visible count, creature visible lifetime, damage taken/healed per minute, hits/min, kills/min, damage by source creature (with lunge/boss tags), level and evolution time, 30 s windows.
- Suites: `organic`, `core`, `singles` (13 weapons × 6 depths), `pairs` (78 pairs × 3 depths), `evos` (10 evolutions + pairs × 4 depths), `artifacts` (20 artifacts each on a kit it suits, vs the bare kit), `tank`, `curve`, `all`. `node test/lab-report.mjs <json>` digests a results file.

### The gates (`node test/lab-gates.mjs`, about 4 min, exit 1 on failure)
384 scenarios; `AV_TUNE='{"knob":v}'` tries overrides, `AV_SEED_OFFSET=5000` re-checks on fresh seeds. Current results (v5.2):

| # | rule | result |
|---|---|---|
| 1 | nothing destroyed before it's seen | 0.2% unseen kills (≤1%) |
| 2 | stage I clear rate, decent pilot | 61% (35–75%) |
| 3 | stage II clear rate | 20% (10–55%, below I) |
| 4 | no difficulty wall | worst minute holds 21% of deaths (≤30%) |
| 5 | creatures always coming | on screen 6 → 12 → 20 at 1/4/8 min |
| 6 | evolutions reachable | 83% of stage-I evolution plans evolve, ~5 min |
| 7 | deeper is harder for any fixed build | survival falls with T (2–25 min) for mid/evo/late kits, and the deepest probe kills. A fully stacked triple-evolution kit wipes the screen to ~20 min, then half die by 23 min and all by 26 (the owner's "payoff at 15–20 min, then the deep wins") |
| 8 | no invincible build | 5 defensive kits facetanking at 12/17 min: 100% die; kiting at 20 min: 100% die |
| 9 | no dead weapons | every max weapon ≥ 96 kills/min at 5 min |
| 10 | evolutions in band at 12 min | none take 0 damage; none under 45% of the median kill rate |
| 11 | running away is not a strategy | straight-line fleeing: 100% die, in 38% of the time |
| 12 | the stage ladder climbs | stage III clears 8% (below II); endless IV median 5.5 min, best ~12 min |

The bot is a better dodger than most people (it sees every creature), so a human's clear rates will be lower than these. Tune for feel from playtests, then re-run the gates to make sure no rule broke.

### Balance changes in v5.2 (from lab data)
- Enemies: Wreck Drone hp 60→46, dmg 14→11; Reaching Arm hp 45→38, dmg 14→12 (they caused 60–66% of all damage). Deeper pools mix in fodder. Stage ladder (difficulty / spawn): I 1.0/1.0, II 1.45→1.2/1.08, III 2.0→1.38/1.12, IV 2.8→1.42/1.14. III and IV were walls: every bot died in 2–3.5 min with no evolutions.
- HP drops 2%→3%. Carapace regen 1→0.6/s.
- Weapons: Orbital Ring dmg 10/13/17/22 → 12/16/20/24; Coral Spire L1–2 up; Photophore L1–2 up; Voidwater cyclones drift off faster (they dragged the pack onto the hull).
- Evolutions: Halo Array 8→10 shards, dmg 34; Resonance Collapse cd 2.7, 5 implosions that seek targets; Refraction Lattice 12 lances, cd 2.3; Drone Fleet 5 sentries; Drowning Dark slow 0.35→0.5 (it was the 20-minute kiting crutch).
- Card text: four weapons announced their extra implosion/spire/drone/mine one level late, and Orbital/Halo/Fleet named the wrong counts. `validateContent` now fails if a weapon's `levelDesc` lines don't match its levels.

### Toward depth-controlled descent (next)
Everything above is keyed on `zf` (continuous zone position) and `G.t`. When the vessel can dive and climb on command, replace the time→zone mapping in `zoneProgress()` with the vessel's depth, and move the time terms (`stage.hpRamp`, the director's per-minute slope, ring size) onto depth too, keeping a small time term so loitering still gets harder. The lab and gates will carry over: forced probes would take a depth instead of a start time.

## 4f. v5.3: layered pixel art, the Ironjaw

**The look.** Every creature, the vessel and the two scenery fish now have a **layered pixel stack**
(`assets/stacks/px/<id>.png`), the default (`OPTIONS.art = 'pixel'`; Options > Art Style switches back
to the painted placeholders, `?art=painted` forces it). Same strip format and the same stack renderer
as v5.0. What changed in the renderer:

- `pixel` stacks are baked and drawn with smoothing off, at 1 art px per world px (`bakeScale: 1`).
- `lift` (per stack, `PIXEL_LIFT = 0.6`, `?lift=` to try others) is how far each px of height is pushed
  up the screen. The painted stacks used `STACK_TILT` (0.18), which is why they read as flat. World
  planes and rising depth still use `STACK_TILT`.
- `base` puts the middle of a stack on the play plane, so tall stacks stay centred on the hitbox.
- `applyArtMode()` swaps the defs (`PIXEL_STACKS` over `STACKS`, painted values kept in
  `_STACK_PAINTED`) and clears the bake caches; art images are cached by src in `_ART`.

**Where the art comes from.** `tools/pixelgen`: each creature is a small model built in code
(`creatures.py`), cut into horizontal slices (`slice.py`) and written out by `python3 export_stacks.py`.
Nothing 3D runs in the game. To change a creature, edit its model and re-export; to add one, add a
model, a row in `SETS` (export_stacks.py) and a row in `PIXEL_STACKS`. See `tools/pixelgen/README.md`.

**Ironjaw** (new enemy, 12 now): armoured hunter shark, hp 55, dmg 12, speed 68, radius 14, xp 6,
lunges like the Lanternjaw (range 160, x2.0, every 5 s). Deep zones only: Hadal Depths (weight 1) and
The Mouth (1.5). Pixel art only (`always: true`). A first cut (hp 70, dmg 14, also in Abyssal Ruins)
dropped the stage II clear rate to 4% and failed three gates, so it was softened and moved deeper.

**Rebalance that came with it.** The shark thins out the two weakest evolutions, so both got a lift:
Halo Array dmg 34 > 38, radius 100 > 112, speed 4.0 > 4.4 (reach matters more than damage here: at
dmg 44 with the old radius it stayed weak and made the top build unkillable); Drone Fleet dmg 32 > 35,
fire rate 0.36 > 0.34. `node test/lab-evo.mjs` checks just those two gates in about 10 s.
Gates after: all 12 pass. Stage I clear 61% (was 64%), stage II 14% (was 28%), stage III 0% (was 8%),
endless IV median 330 s. The deep game is harder than v5.2; raise the shark's weights or stats with care.

**Checks.** `node test/px-preview.mjs 0.6 <outDir> [frames] [old]` captures the real game with every
creature circling the vessel. `AV_ART=painted|pixel node test/bench.mjs`: the pixel stacks cost about
the same as the painted ones (CPU-rasterized, 150 enemies: high 71 vs 79 ms, med 51 vs 44, low 20 vs 22).

**Not done.** The surface ship and buoys, the background, lamp and weapon effects are still the smooth
style. Glow halos are off for pixel stacks. The stress page in `tools/pixelgen/stress` is a separate
flat-sprite test, not the game.

## 4g. v5.4: the round trip, real depths, weapon unit ownership

**A stage is a round trip.** `G.phase` (see the THE FLOOR AND THE WAY BACK banner in the script, `updateStagePhase()`):

| phase | starts when | what happens |
|---|---|---|
| `descent` | run start | the game as before, for `clearTime` seconds |
| `boss` | `G.t >= clearTime` (`beginFloor()`) | depth holds at the stage's floor; the stage boss (`stage.boss`, a Leviathan for now) rises with `TUNE.bossHp` x a normal one's HP, a name and a health bar; regular spawning drops to `TUNE.floorSpawn`; no elites or rings. The boss is exempt from the leash cull and re-rises near the vessel if left behind |
| `relic` | the boss dies (`stageBossDown()`, called from `killEnemy`) | it drops the Trench Heart: a pickup that never expires and is never pushed out by the pickup cap; an arrow points to it |
| `ascent` | the Heart is collected (`beginAscent()`) | +25% hull, then `ASCENT_TIME` (55 s) back up through the zones in reverse; spawning at `TUNE.ascentSpawn`, rings on |
| `breach` | the ascent ends (`beginBreach()`) | every creature and pickup is cleared, the surface comes down over the vessel (the intro surface, re-anchored at `G.surfX/Y`), it bobs beside the ship, then `stageClear()` |

Endless stages (no `floor`) never leave `descent`.

**Two clocks.** `zoneT()` is "how deep", in descent seconds: it drives `currentZone()`, the pools, the water colour and the depth readout, stops at the floor and runs backwards on the ascent. `diffT()` is "how hard": it drives `enemyScale()`, the field director and ring sizes, stops at the floor and never runs back, so what follows the vessel up is as strong as what it met at the bottom. `G.t` is still total run time.

**Depth is on a real-ocean scale.** It was `t x 12 m/s` (7,200 m at ten minutes, the same for every stage). Now `depthCurve(t)` puts the zone borders on the real bands (shelf 200 m, twilight 1,000 m, abyssal plain 6,000 m, hadal below) and `depthScale()` stretches the curve so each stage ends on its own floor: I 6,000 m, II 8,200 m, III 10,900 m (the deepest charted point). The endless stage passes 10,900 m at ten minutes and keeps going. Saved bests from before v5.4 are converted once (`SAVE.depthV`).

**Elites.** The once-a-minute elite is now always a Lanternjaw below the endless Mouth; Leviathans are kept for the floor, so the first one a pilot meets is the stage boss.

**Weapon units belong to their weapon.** Ring shards and drones carry `owner` (the weapon id). `ownedBy()` / `trimOwned()` let a weapon count and trim only its own; `pruneDeployables()` drops the units of a weapon that was fused away. Before this, Drone Fleet + a re-taken Sentry Drone (and Halo Array + Orbital Ring) shared one list and each resized the other's set every half second (the flicker, then the fleet vanishing at Sentry level 2). They also look different now: Sentry Drone is a yellow pod on a tight ring; Drone Fleet is magenta delta fighters on a wider ring turning the other way; Orbital Ring is cyan shards; Halo Array is gold blades on two faint counter-turning rings; Abyssal Minefield mines are larger and red. The other evolutions never shared state. `getEvolution()` already refuses an evolution that is aboard; the smoke test now pins that.

**Weapon changes.** Pressure Wave: the crush zone is drawn as a lit disc with a rim, thicker rings, a white burst and a shock ring (it had no light while gathering, so it was drawn in the dark). Ink Plume: one plume at level 1 that lasts until the next is vented (cooldown 7.5 s, was 2.6), larger at 2, two plumes at 3, three at 4 (`cdMult`).

**Health.** Hull repairs drop on 1.2% of kills (was 3%) and sink after 20 s (was 45): `TUNE.hpDrop`, `TUNE.hpLife`. Elites still always drop one.

**Checks.** `node test/trip-shots.mjs <outDir>` captures the weapon looks and the whole round trip in real Chromium. The smoke test walks the phases and the unit ownership. The lab's organic runs now play until the breach (`run.mjs` reports `phase`, `floorAt`, `bossDownAt`, `ascentAt`), and the kite pilot goes for the Heart.

**Balance after (all 12 gates pass).** Stage I clear 45% (61% in v5.3, when a clear was just surviving ten minutes), stage II 13%, stage III 0%, endless IV median 301 s. In a 39-run stage I sample, 22 reached the floor and 17 cleared: the boss fight averaged 39 s (longest 101 s), 4 died to it, 1 died fetching the Heart, and nobody died on the ascent, which is a victory lap for the bot at these settings (`TUNE.ascentSpawn` is the knob). Evolutions reachable fell to 73% (from 90%) with fewer hull repairs. Halo Array and Drone Fleet are now mid-pack (500 and 462 kills/min) because their rings changed, not their numbers.

**Not done.** The floor has no seabed art yet (the water just stops getting deeper). All three stage bosses are the same Leviathan with different names and HP. Stages still share one zone list.

## 5. Dev & test workflow

This project was built **without** a normal toolchain, so there's a manual but reliable cycle. In Claude Code with Node available, replicate it:

1. **Edit** the inline `<script>` in `index.html`.
2. **Run the gate** — extract → `node --check` → headless smoke test:
   ```bash
   bash test/check.sh
   ```
   The harness (now committed under `test/`) is the recreation of the dev tooling earlier handoffs described:
   - `test/mock-env.mjs` — fake DOM + a **strict** canvas mock that *throws* on the inputs a real browser rejects (negative/non-finite radii, out-of-range `globalAlpha`), plus a virtual clock (`performance`/`requestAnimationFrame`/`setTimeout`). It `vm`-evaluates the extracted script and drives frames manually.
   - `test/smoke.mjs` — boots title→play, drives ~10 min of game time, forces level-ups, exercises the stage-clear/unlock/persistence flow and death, and asserts: no surfaced errors, **caps hold**, the sanitizer holds, and `CONTENT_ISSUES` is empty.
   - The game cooperates via a **test seam**: when `window.__avExpose` is set before the script runs, it publishes `G`/`CAPS`/`WEAPONS`/`STAGES`/`SAVE`/`OPTIONS`/… on `window.__av`. Never set in production.
   > Still worth adding later: a fully-maxed `bound-test` (frame compute µs) and a `null-sabotage` probe. The mock in `mock-env.mjs` is the reusable base.
3. **Bump the version** in two places (subtitle + console log):
   ```bash
   sed -i "s/MK VII · vX.X/MK VII · vY.Y/; s/ABYSSAL VESSEL vX.X/ABYSSAL VESSEL vY.Y/" index.html
   ```
   The game logs `ABYSSAL VESSEL vX.X` to the console on load (plain text — do not re-add `%c` styling; it leaks markup on mobile consoles).
4. **Test in a real browser** on a phone or with mobile emulation.

**Golden rule:** never ship a change without `bash test/check.sh` passing. Several past crashes were brace-mismatches from text edits that silently broke function boundaries — `node --check` (step 1 of the gate) catches exactly those.

---

## 6. Current state & balance notes (as of v4.0)

Working well: the early game pace, the chest/artifact loop, weapon maxing at L4, the skip-to-bank option, evolutions being reachable, performance/stability.

> **v4.2 — mathematical balance pass.** Every base weapon and evolution was rescaled against a transparent power model (`test/balance.mjs`, runnable: `node test/balance.mjs`). The model scores each weapon's sustained output on two axes — **ST** (one focused target) and **AREA** (a radius-scaled cluster) — blended 50/50 into a composite, with persistent entities (spires/voids/orbiters/drones/clouds) scored at realistic uptime. Two goals:
> - **Base weapons:** rescale per-level `dmg` so all land in a tight band (composite spread cut from ~9.5× to ~1.5×), centered on the *existing* median so overall difficulty is unchanged — power was redistributed, not deflated. Control/utility weapons (voidwater, ink, parasite) intentionally sit a little lower since they bring slow/pull/homing. Cadence/count/radius were left alone, so each weapon keeps its feel.
> - **Evolutions:** retuned to **85–98% of their two parents combined** (owner's rule: as strong as both, a little under, since they're more screen-prevalent). The over-tuned *multiplier* stat was cut (Arc Furnace 18→8 chains, Black Reef 5→3 spires / 0.2→0.4s lash, Halo 12→8 shards, Swarm Fleet 6→4 drones, Minefield 130→55 blast) rather than gutting per-hit damage; the weak ones were buffed (Refraction Lattice, Resonance Collapse, Calling Depth).
>
> **This is model-driven, not playtested** — the model approximates (especially radius-AoE vs. stacked-persistent archetypes). Treat it as a strong first draft; adjust per-level `dmg` from real play and re-run `balance.mjs` to see where things land. Because all changes were to the data tables, retuning is cheap.

Earlier balance work (still relevant context):
- **Resonance Collapse** (v3.2): reworked from an instant 6-implosion carpet every 1.3s to a **sequential cascade** — smaller wave + 4 staggered implosions (~0.18s apart) on a 3.2s cooldown.
- **Voidwater / Calling Depth** (v3.1): base Voidwater is now **drifting cyclones** that emanate from the sub with a gentle, **escapable** pull (quadratic falloff — only the dead center grips; enemies at the rim break free). Calling Depth (the evolution) is now many **small, fast-decaying** vortexes scattered across the field, not a few huge permanent ones. This killed an invincibility exploit (sitting in the intersection of permanent voids).
- Power Reactor reduced to +12% × max 4 to curb multiplicative damage stacking.

> **v4.0 stage curve is still unplaytested** — the per-stage `difficulty`/`spawnMult`/`hpRamp`/`dmgRamp` in `STAGES` were set by reasoning. Note the v4.2 rescale capped optimized builds (top weapons were pulled down from ~250 to ~140 composite), so late game may feel a touch harder for min-maxers; tune the `STAGES` knobs if so.

**Design principle the owner cares about:** screen-wiping should be the payoff of a **whole stacked build at 15–20 min**, not a single evolution you rush. Rushing one combo *should* feel briefly overpowered as a reward, but enemies should eventually out-scale it.

---

## 7. Known issues / things to watch

- **Balance is unfinished.** Each evolution likely needs the same "smaller / slower / more deliberate" tuning pass Resonance Collapse and Calling Depth got. Play, find the next overpowered one, tune it down.
- **Repeated skipping** leaves `xpToNext` frozen (skip restores the prior threshold). Minor; revisit if it becomes exploitable.
- **Crash caveat:** a couple of late-game crashes were reported during development that the test harnesses could never reproduce; the working theory each time was either a stale viewer cache or an uncapped array (since fixed with `pushEffect`/caps and the trampoline). If a crash recurs, the **error banner text** (the subsystem name after `ERROR:` / `LOOP HALTED:`) is the fastest way to pin it — capture that first.
- The `setTimeout`-based staggered effects (sonar multi-wave, pressure-wave implosions, resonance cascade) run **outside** the loop's try/catch. They're guarded (`if (G.state !== 'play' || !G.player) return;`) — keep that guard on any new timed effect.

---

## 8. Roadmap (owner's stated direction, in priority order)

1. ✅ **Multi-level / stage system.** *Done in v4.0* — `STAGES` registry, escalating difficulty, survive `clearTime` to unlock the next, stage select + stage-clear screens. See §4a. (Tuning the difficulty curve across stages is ongoing — see §6/§7.)
2. ✅ **Per-level high scores.** *Done in v4.0* — per-stage bests in `SAVE.best`, persisted via guarded `localStorage` (works on GitHub Pages; in-memory fallback elsewhere). See §4a.
3. **More balance passes** on evolutions (see above), on individual weapons, and now **across stages** (is the difficulty step from stage to stage right? does stage IV stay survivable long enough to feel like a payoff?). The numbers are all in the `STAGES`/`WEAPONS`/`EVOLUTIONS` tables — easy to tune, best done from playtest feedback.
4. **Weapon-behavior variety / polish** — e.g. the swarm/drone-hive could have movement variations (spread in a radius, squiggly paths, splitting to different targets) instead of all swarming together. Texture/feel improvements.
5. **More weapons & artifacts** over time — the system is data-driven and designed to scale (each new weapon implies at least one new artifact and at least one evolution recipe).
6. **Background / environment variety** eventually — right now it's a readable blue-to-black gradient by depth; distinct themed levels (Atlantis, hadal trench, etc.) are a "someday" idea. The owner explicitly does **not** want to sacrifice the current high readability for texture prematurely.

---

## 9. Quick reference — key symbols in the script

- State: `G` (everything), `G.state` (`title/play/levelup/artifact/pause/cleared/over`), `G.t`, `G.player`, `G.bonus` (on player), `G.stageIdx`.
- Loop/safety: `freshStart()`, `loop()`, `window.__avLoop`, `window.__avDriverInstalled`, `window.__avGen`, `safeCall()`, `window.__showErr()`.
- Perf/caps: `grid` (+ `grid.forEachInRadius`, `nearestEnemy`), `CAPS`, `pushEffect()`, `pushPickup()`, `pushParticle()`.
- Data tables: `WEAPONS`, `SCHOOLS`, `EVOLUTIONS`, `ARTIFACTS` (+ `ARTIFACT_SLOTS`), `PASSIVES`, `ZONES`, `ENEMIES`, `STAGES`.
- Stages/persistence/options: `activeStage()`, `SAVE` (+ `loadSave`/`persistSave`), `OPTIONS` (+ `OPTION_SCHEMA`, `applyOptionsToRun`), `validateContent()`/`CONTENT_ISSUES`.
- Sprites: `SPRITES`, `loadSprite`/`loadAllSprites`, `drawSprite(ctx,id,x,y,rot,seed)`; enemy `sprite:'<id>'` field. Tools: `test/gen-sprites.mjs`, `test/balance.mjs`.
- Flow: `startGame()`, `gameOver()`, `stageClear()`, `renderStageSelect()`/`selectStage()`, `openOptions()`/`renderOptions()`, `returnToTitle()`, `spawnEnemy()`, `spawnBoss()`, `spawnChest()`, `killEnemy()`, `damageEnemy()`, `damagePlayer()`, `levelUp()`, `skipLevelUp()`, `buildUpgradePool()`, `presentUpgrades()`, `getEvolution()`, `openChest()`, `equipArtifact()`, `swapArtifact()`.
- Update fns (run via `safeCall` when `state==='play'`): `updatePlayer`, `updateEnemies`, `updateProjectiles`, `updateEffects`, `updateSpires`, `updateDeployables` (orbiters/drones/mines), `updatePickups`, `updateChests`, `updateParticles`, `ambientParticles`, `updateHUD`, then `render`. Also `progress` (stage-clear check) runs first.
- Test seam: `window.__avExpose` → `window.__av` (read refs for the headless harness; never set in production).

---

## 10. GitHub & deployment

- The game is at the repo root as **`index.html`**; the test harness is committed under **`test/`** (run `bash test/check.sh`).
- For a playable hosted build, **GitHub Pages** serves the single HTML file as-is. There, real `localStorage` works, so stage unlocks / per-stage bests / options persist (Roadmap #2). In a storage-less sandbox the game still runs (in-memory `SAVE`).
- To enable Pages: repo **Settings → Pages → Deploy from branch**, pick the branch + root, and it serves `index.html`.

— End of handoff —
