# pixelgen: style study for the pixel-art pass

Code-built creature models (unions of spheres) rendered top-down to pixel art: z-buffer, head-lit
shading, hue-shifted colour ramps, hard alpha, 1 px outline, self-lit pixels kept through the
downsample. One model gives every facing, every animation frame, every pixel density and the
pitched "rising at you" view. Needs Python 3, numpy, Pillow and ffmpeg.

| File | What it does |
|---|---|
| `render.py` | Renderer, colour ramps, materials (armour plates, flesh, eyes, membranes, emitters), glow |
| `creatures.py` | One model per creature: the vessel, all twelve enemies, the scenery fish |
| `bake.py` | Bakes facings x frames in parallel, cached in `out/cache` |
| `preview.py` | `python3 preview.py <creature> <cell>` writes a contact sheet |
| `gif_tiers.py` | `out/style_tiers.gif`: shark and witness at four levels of detail |
| `gif_scene.py` | `out/scene_px1.gif`: mock game scene, lamp-lit swarm, boss rising |
| `gif_rise.py` | `out/rise_tiers.gif`: the boss rising head-first at three pixel densities |
| `slice.py` | Cuts a model into a layered sprite stack (slices bottom to top) and composites stacks the way the game does |
| `gif_stack.py` | `out/stack_turn.gif`: the four creatures as stacks, turning, at three layer lifts |
| `export_stacks.py` | Writes `assets/stacks/px/<id>.png`, the art the game uses by default |
| `sheet_roster.py` | `out/roster.png`: every creature as a stack at five headings |
| `export_atlas.py` | Writes the sprite atlases in `stress/atlas` |
| `stress/index.html` | Browser stress test: enemy count, pixel density and passes against frame rate |

Pixel densities: A = half an art pixel per CSS pixel, B = 1:1, C = double. The canvas backing
store is sized to match, so density sets both the texture memory and the pixels filled per frame.

Draw cost of `stress/index.html` in headless Chromium with software rendering (390x844 view,
ms per frame, 16.7 ms is one 60 fps frame). A worst case; a phone GPU is faster, the ratios hold.

| Enemies | A bodies | A all passes | B bodies | B all passes | C bodies | C all passes |
|---|---|---|---|---|---|---|
| 60 | 0.3 | 0.9 | 0.5 | 2.8 | 1.7 | 8.2 |
| 250 | 1.0 | 2.8 | 1.7 | 5.1 | 4.9 | 19.7 |
| 1000 | 3.8 | 8.5 | 6.3 | 17.0 | 16.0 | 69.1 |

Decoded texture memory for the set in the test (shark, witness, sub, boss; bodies plus glow):
A 8 MB, B 31 MB, C 124 MB.
