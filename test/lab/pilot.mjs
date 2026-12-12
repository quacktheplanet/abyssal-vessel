// Bot pilots + upgrade policies shared by the balance lab (test/lab.mjs) and
// the balance bot (test/sim.mjs).
//
// Pilots:
//   kite   — decent-not-expert: steers away from nearby threats and shots,
//            drifts to XP / hp / chests when safe, patrols otherwise.
//   still  — never moves (facetank). Used to prove no build is invincible.
//   circle — orbits slowly, ignoring threats (a lazy "run in circles" player).
//   flee   — holds one heading forever (the "just run away" non-strategy).

const SHORT_REACH = { orbital_ring: 95, halo_array: 105, thermal_vent: 125 }; // contact-range kits: how close to let the swarm in

export function steer(av, pilot = 'kite') {
  const { G, input } = av, p = G.player;
  if (pilot === 'still') { input.active = false; input.mag = 0; return; }
  if (pilot === 'flee') { // run in a straight line forever, never turning to fight or collect
    input.active = true; input.mag = 1; input.dirX = 1; input.dirY = 0;
    return;
  }
  if (pilot === 'circle') {
    const a = G.t * 0.6;
    input.active = true; input.mag = 1; input.dirX = Math.cos(a); input.dirY = Math.sin(a);
    return;
  }
  // A kit whose only weapons work at contact range (shard rings) has to let the
  // swarm close to the ring's edge: keep enemies at arm's length, not at 150px.
  const shortOnly = p.weapons.length > 0 && p.weapons.every(w => SHORT_REACH[w.id]);
  const base = shortOnly ? Math.max(...p.weapons.map(w => SHORT_REACH[w.id])) + 10 : 150;
  let fx = 0, fy = 0, threat = 0;
  for (const e of G.enemies) {
    if (e.dying || e.submerged) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    const winding = e.lungeT > 0; // a hunter's tell: sidestep its strike line
    const R = (winding ? 260 : base) + e.radius * 2;
    if (d > R) continue;
    const w = (e.boss ? 3 : 1) * (winding ? 3 : 1) * Math.pow(1 - d / R, 2) * 4;
    if (winding) { const sx = -(e.lungeDy || 0), sy = e.lungeDx || 0, sgn = (dx * sx + dy * sy) >= 0 ? 1 : -1; fx += sx * sgn * w; fy += sy * sgn * w; }
    else { fx += dx / d * w; fy += dy / d * w; }
    threat += w;
  }
  for (const e of G.enemies) { // step off a rising creature's surface ring
    if (!e.submerged) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    if (d < 120) { fx += dx / d * 6; fy += dy / d * 6; threat += 6; }
  }
  for (const b of G.enemyProjectiles) {
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1;
    if (d < 110) { fx += dx / d * 4; fy += dy / d * 4; threat += 4; }
  }
  // seek: chest > hp (if hurt) > nearest xp
  let tgt = null, best = 1e9;
  for (const c of G.chests) { const d = Math.hypot(c.x - p.x, c.y - p.y) * 0.5; if (d < best) { best = d; tgt = c; } }
  for (const k of G.pickups) {
    if (k.type === 'relic') { best = -1; tgt = k; break; } // the Trench Heart: go and get it, wherever it fell
    if (k.type === 'hp' && p.hp > p.maxHp * 0.7) continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y) * (k.type === 'hp' ? 0.4 : 1);
    if (d < best && d < 420) { best = d; tgt = k; }
  }
  if (!tgt && shortOnly) { // go meet the swarm so the shards connect
    for (const e of G.enemies) { if (e.dying || e.submerged) continue; const d = Math.hypot(e.x - p.x, e.y - p.y) * 1.5; if (d < best && d > 150) { best = d; tgt = e; } }
  }
  let sx = 0, sy = 0;
  if (tgt) { const dx = tgt.x - p.x, dy = tgt.y - p.y, d = Math.hypot(dx, dy) || 1; sx = dx / d; sy = dy / d; }
  const calm = 1 / (1 + threat * 1.5);
  let mx = fx * (threat ? Math.min(1, threat) / threat : 0) + sx * calm * 1.2;
  let my = fy * (threat ? Math.min(1, threat) / threat : 0) + sy * calm * 1.2;
  if (!threat && !tgt) { mx = Math.cos(G.t * 0.3); my = Math.sin(G.t * 0.3); } // patrol
  const m = Math.hypot(mx, my);
  input.active = m > 0.05; input.mag = 1;
  input.dirX = m ? mx / m : 0; input.dirY = m ? my / m : 0;
}

// Upgrade policies. `plan` (optional): { pair: [w1, w2], passives: [ids in
// preference order], maxWeapons }. Without a plan: the greedy sim policy.
export function pickUpgrade(env, av, plan) {
  const cards = env.getEl('upgrade-cards').children.filter(c => c._choice);
  if (!cards.length) return;
  const p = av.G.player;
  const pair = plan && plan.pair;
  const prefs = (plan && plan.passives) || [];
  const maxW = (plan && plan.maxWeapons) || 4;
  const score = (c) => {
    const ch = c._choice;
    if (ch.kind === 'evolution') return 1000;
    if (ch.kind === 'weapon-up') {
      const w = p.weapons.find(w => w.id === ch.wid);
      return (pair && pair.includes(ch.wid) ? 300 : 100) + (w ? w.lvl * 10 : 0);
    }
    if (ch.kind === 'weapon-new') {
      if (pair && pair.includes(ch.wid)) return 400;
      if (p.weapons.length >= maxW) return 5; // a focused build: no 6-weapon spread
      const pairs = av.EVOLUTIONS.some(r => r.from.includes(ch.wid) && r.from.some(id => id !== ch.wid && p.weapons.some(w => w.id === id)));
      if (pairs && !pair) return 140;
      return p.weapons.length < 3 ? 120 : 60;
    }
    if (ch.kind === 'passive') {
      const i = prefs.indexOf(ch.pid); if (i >= 0) return 200 - i * 10;
      // a sensible human: damage/cooldown first, hull when it's been hurting
      const base = { reactor: 85, cooling: 80, hull: 70, regen: 65, resonator: 60, ballast: 55, sensors: 45, glow: 20 }[ch.pid] || 40;
      return base + (p.hp < p.maxHp * 0.6 && (ch.pid === 'hull' || ch.pid === 'regen') ? 40 : 0);
    }
    return 50;
  };
  cards.sort((a, b) => score(b) - score(a))[0]._fire('click');
}
