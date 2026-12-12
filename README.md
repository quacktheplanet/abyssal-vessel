# Abyssal Vessel

A deep-sea survivor-like (Vampire Survivors / Magic Survival genre) built for mobile/touch. Pilot a modular abyssal vessel through five depth zones, auto-fire weapons, collect XP, level up, fuse weapons into evolutions. Descend through escalating **stages**, each harder than the last.

**Current version:** v5.4  
**Format:** Single self-contained HTML file — no build step, no dependencies. Open `index.html` in a browser and it runs.

## Features

- **Layered 3D creatures** — sprite-stack renderer with true top-down perspective; big fish and bosses rise up out of the abyss. Classic vector look still available in Options. Art spec: [`assets/README.md`](assets/README.md).
- **Surface launch** — each run opens on the sunlit surface beside the support ship; the vessel dives and the surface recedes overhead (toggle: Options → Surface Launch).
- **A sense of motion** — world-anchored marine snow on parallax depth layers, harmless fish schools that scatter from the vessel, and a propeller wake.
- **Animated creatures** — tails sweep, bells pulse, squid jet in lunges with an ink puff, drones sputter, eyes blink, jaws gape.
- **Difficulty that follows the depth** — a swarm that grows the deeper you go, encircling rings and lunging hunters so running away doesn't work, nothing killed before it's on screen, and no build that can facetank the deep. Checked by an automated balance lab: `node test/lab-gates.mjs`.
- **Stages** — pick a descent from the title screen; survive a stage's clear time to unlock the next. The final stage is endless.
- **Options menu** — screen shake, damage numbers, reduced motion, beam intensity, and starting weapon.
- **Persistence** — unlocked stages, per-stage bests and options persist via `localStorage` (e.g. on GitHub Pages); falls back to in-memory where storage isn't available.
- **Data-driven content** — weapons, evolutions, artifacts, passives, enemies and stages are plain tables; adding content is "append an entry" (see the ADDING CONTENT guide in `index.html` and the handoff doc).

## Play

Serve the folder over HTTP (e.g. `python3 -m http.server`) or GitHub Pages and open `index.html`. A bare `file://` open runs, but real art PNGs and benchmarks need HTTP.

## Dev docs

All architecture, systems, dev workflow, known issues, and roadmap are in [`ABYSSAL_VESSEL_HANDOFF.md`](ABYSSAL_VESSEL_HANDOFF.md). Read that before touching any code.

## Quick dev cycle

```bash
# Full gate: extract -> node --check -> headless smoke test
bash test/check.sh
```

See [`test/README.md`](test/README.md) for what the harness covers. Never ship a change without `bash test/check.sh` passing.
