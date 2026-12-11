# Creature art — layered sprite stacks (v5.0)

The game's default renderer ("Layered" in Options) draws every creature and the
player's vessel as a **sprite stack**: a pile of horizontal slices, bottom to
top, like a CT scan. At runtime the slices are drawn with a real top-down
perspective (screen centre is the vanishing point), which gives the 3D look
and lets creatures rise up out of the depths. It is **not** voxel art: each
slice is a smooth, painted image.

Every creature currently uses a **placeholder painted in code**
(`STACKS[id].paint` in `index.html`). Real art replaces it one creature at a
time; anything without art keeps its placeholder.

## File format

- One PNG per creature: `assets/stacks/<id>.png`, transparent background.
- **Columns = slices**, left to right = **bottom to top**. Every slice is a
  square cell of the same size.
- **Rows = animation frames** (optional; one row = static). Frames loop at
  `STACKS[id].fps`.
- The creature faces **right (+x)** in every slice; the game rotates it.
- Paint at **4 px per world px** (the templates already are), soft edges,
  no pixel grid. The game downsamples once at load time.
- Don't paint the hit-flash, deep-water murk or glow halo. The game generates
  those from your slices. Paint lighting as you like; the game adds no extra
  shading to real art unless `artShade` is set (0..1).

## Pixel-art stacks (v5.3 preview, opt-in)

`assets/stacks/px/<id>.png` are layered **pixel** stacks in the same strip
format, at 1 art px per world px with hard alpha. They are sliced from the
models in `tools/pixelgen` (`python3 export_stacks.py`). Open the game with
`?px=1` to swap them in for the creatures listed in `PIXEL_STACKS`
(`index.html`); `?tilt=0.6` sets how far each layer is lifted up the screen
(`STACK_TILT`, 0.18 by default). Without the query string nothing changes.
A stack marked `pixel` is baked and drawn unsmoothed; `base` puts the middle
of the stack on the play plane so a tall stack stays centred on its hitbox.
`node test/px-preview.mjs <tilt> <outDir> [frames] [old]` captures the real
game with or without them.

## Templates — paint over these

```bash
node test/export-stack-templates.mjs      # -> assets/stacks/templates/<id>.png
```

Each template is the current placeholder at the exact grid the game expects
(slice count, cell size, frame rows). Paint over it, keep the grid, save as
`assets/stacks/<id>.png`, then point the creature at it:

```js
// index.html, STACKS table
anglerfish: { src: 'assets/stacks/anglerfish.png', r: 34, slices: 16, height: 26, ... },
```

`r` (half the cell, in world px), `slices`, `height` (world px from the bottom
slice to the top) and `fps` describe the stack. If your art needs more slices
or a different footprint, change them; the strip just has to match.

| id | creature | slices | frames | cell (world px) | stack height | animation (v5.1) | rises from depth |
|---|---|---|---|---|---|---|---|
| `small_fish` | Glassfin | 6 | 6 | 30 | 6 | tail sweep + body yaw | |
| `crab` | Carapace | 8 | 4 | 42 | 10 | leg scuttle, pincers snap | |
| `jelly` | Drift Bell | 12 | 6 | 44 | 18 | bell contracts, tentacles trail | |
| `squid` | Inkmind | 8 | 6 | 42 | 9 | jet cycle: squeeze = lunge (gameplay-coupled) | |
| `wreck_drone` | Wreck Drone | 10 | 3 | 44 | 11 | thruster burn, eye pulse (+ exhaust puffs) | |
| `tentacle` | Reaching Arm | 16 | 6 | 54 | 40 | searching sway, tip curls | 60% of spawns |
| `eye_cluster` | Witness Cluster | 10 | 3 | 38 | 12 | blink: 0 open, 1 half, 2 shut | |
| `small_eye` | Witness | 7 | 3 | 22 | 12 | blink: 0 open, 1 half, 2 shut | |
| `anglerfish` | Lanternjaw | 16 | 4 | 68 | 26 | jaw gape, lure bob, tail | 75% of spawns |
| `void_maw` | Void Maw | 10 | 4 | 52 | 12 | mouth dilates (and spins) | |
| `leviathan` | Leviathan Mote | 18 | 2 | 92 | 34 | jaws part, eyes flare | always (boss) |
| `vessel` | player sub | 12 | 4 | 50 | 15 | propeller (speed-driven) | |
| `minnow` | ambient school fish | 3 | 4 | 14 | 2.5 | tail flick | (harmless scenery) |
| `lanternfish` | ambient deep fish | 3 | 4 | 16 | 3 | tail flick, photophores | (harmless scenery) |
| `ship` | surface support vessel | 6 | 1 | 300 | 24 | — | (surface intro) |
| `buoy` | surface marker buoy | 5 | 1 | 18 | 10 | — | (surface intro) |

Frames are rows of the strip, top to bottom. Most types loop their rows on a
per-creature clock that runs faster when the creature swims harder; blink types
(`anim: 'blink'`) hold row 0 and flick through 1→2→1 on a random timer.

**Slice budget.** More slices look smoother on tall creatures but cost more
to draw: each slice is one image draw per creature per frame at High detail.
Small swarm fodder should stay at 6–8 slices; bosses and the big risers can
afford 16–20. Tall, thin shapes (the Reaching Arm) need more slices than
flat ones (the Carapace).

## Performance knobs (Options → Layer Detail)

- **Auto** (default): starts at High and drops a tier when the frame rate
  falls under ~51 fps, then tries to climb back after headroom returns.
- **High**: every slice, full perspective.
- **Medium**: every other slice.
- **Low**: one pre-composited image per creature from a baked pose cache
  (16–32 headings). About half the cost of the old vector renderer.

---

# Legacy flat sprites (Classic renderer)

The **Classic** renderer (Options → Renderer) is the original vector art plus
the v4.3 flat sprite layer described below. It is kept as a fallback and for
side-by-side comparison; new art should target the stack format above.

Drop-in art for the sprite layer (see the `SPRITES` registry in `index.html`).
The game renders procedurally by default; any entity with a `sprite:'<id>'`
draws from the matching PNG here, and **falls back to its vector drawing** if
the file is missing or fails to load. So you can add/replace art one file at a
time with zero risk.

## File format
- **PNG, transparent background.**
- **Simple animation = one horizontal strip:** frame 0 leftmost, frame N at
  `x = N * fw`. All frames the same `fw × fh`. A static sprite is a 1-frame strip.
- **Animation states = a grid:** each **row** is a clip (idle / move / hit /
  death), each **column** a frame. Declare it with `anims` in `SPRITES`
  (`{ row, frames, fps, loop }` per clip). State is auto-picked per entity each
  frame: **death > hit > move > idle**. `loop:false` holds the last frame.
  A row may have fewer real frames than the widest row — just set that clip's
  `frames` and leave the extra cells transparent. See `glassfin.png` (4 rows).
- **Death clips:** if a sprite has a `death` clip, that creature lingers as an
  inert corpse for the clip's length, then vanishes. No death clip ⇒ it pops
  instantly (current behavior). So death art is purely additive.
- **Pixel grid:** author on one consistent base. Recommended **24×24** for
  small creatures, **28×28** for mid, **32×32** for large/bosses. Keep a few
  px of padding inside the cell so glow/rotation don't clip.

## Conventions
- **Facing:** sprites that rotate to movement (`rotate:true`) must be drawn
  **nose pointing right (+x)**; angle 0 = facing right. Upright sprites use
  `rotate:false`.
- **Glow:** you can **bake the glow into the PNG** (preferred — lets us drop
  runtime `shadowBlur`, a net perf win) or leave it flat and we keep a
  procedural glow underneath. Tell me which per sprite.
- **Color:** match the existing palette where it helps cohesion — Glassfin
  cyan `#5be7ff`, Carapace orange `#ff9560`, vessel hull `#2a4a6a` / trim
  `#a8e3ff` / viewport `#f5e8c0`. Not mandatory.
- **No smoothing:** drawn with `imageSmoothingEnabled=false`, so pixel art
  stays crisp. Author at native size; don't pre-scale.

## Registering a sprite
Add an entry to `SPRITES` in `index.html`, then set `sprite:'<id>'` on the
`ENEMIES` entry (the player uses id `vessel`):

```js
glassfin: { src: 'assets/glassfin.png', fw: 24, fh: 24, frames: 4, fps: 7, scale: 1.5, rotate: true },
//          path to the PNG strip          cell size   #frames  anim  on-screen  rotate to
//                                                               speed   scale     heading
```
- `scale` multiplies native size for the on-screen draw (tune to match the
  creature's footprint; `radius` in the ENEMIES def is the hitbox, art can be
  a bit larger).

## Every entity is pre-wired — art is a one-line drop-in
All enemies already carry a `sprite:` field and a `SPRITES` descriptor sized to
their hitbox. The three below have placeholder art; the rest have `src:''`
(pending) and render as vectors until you set `src`. **To add art:** author the
PNG to the listed grid and set `SPRITES.<id>.src` (bump `frames`/`fps` or add
`anims` if animated). Nothing else to touch.

| id            | entity          | grid  | scale | rotate | status            |
|---------------|-----------------|-------|-------|--------|-------------------|
| `vessel`      | player sub      | 28×28 | 1.2   | yes    | placeholder       |
| `glassfin`    | Glassfin        | 24×24 | 1.5   | yes    | placeholder (4-row anim) |
| `crab`        | Carapace        | 28×28 | 1.5   | no     | placeholder       |
| `small_eye`   | Witness         | 24×24 | 1.0   | no     | **pending**       |
| `squid`       | Inkmind         | 28×28 | 1.4   | no     | **pending**       |
| `jelly`       | Drift Bell      | 28×28 | 1.7   | no     | **pending**       |
| `eye_cluster` | Witness Cluster | 28×28 | 1.7   | no     | **pending**       |
| `wreck_drone` | Wreck Drone     | 28×28 | 1.8   | no     | **pending**       |
| `tentacle`    | Reaching Arm    | 28×28 | 2.0   | no     | **pending**       |
| `void_maw`    | Void Maw        | 32×32 | 1.9   | no     | **pending**       |
| `anglerfish`  | Lanternjaw      | 32×32 | 2.2   | yes    | **pending**       |
| `leviathan`   | Leviathan Mote  | 40×40 | 2.4   | no     | **pending** (boss)|

`scale` is `on-screen px = grid · scale`, pre-set to ≈4×hitbox-radius to match
the current vector footprint — tune to taste. `rotate:true` ⇒ draw nose-right.

The placeholders are auto-generated throwaways from `node test/gen-sprites.mjs`
— overwrite the files with real art (keep the names, or rename + update `src`).
Visual check after adding art: `node test/shoot.mjs` → `test/shots/08-sprites.png`.
