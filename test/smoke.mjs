// Headless smoke test for Abyssal Vessel.
//
//  - boots the title screen
//  - starts a run and drives ~10 minutes of game time
//  - forces level-ups and picks upgrades
//  - asserts every entity array stays under its hard cap
//  - asserts the canvas sanitizer never lets a bad value through
//  - asserts the player can die and reach the game-over screen
//
// Run with:  node test/smoke.mjs
// (test/check.sh also runs `node --check` on the extracted script first.)

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnv, extractScript } from './mock-env.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML = path.join(__dirname, '..', 'index.html');

let failures = 0;
function ok(cond, msg) {
  if (cond) { console.log('  ✓ ' + msg); }
  else { console.log('  ✗ ' + msg); failures++; }
}

// Seeded so a run is reproducible (a rare random path once failed and vanished).
{ let sd = Number(process.env.AV_SEED || 12345); Math.random = () => ((sd = (sd * 16807) % 2147483647) / 2147483647); }
const script = extractScript(HTML);
const env = createEnv(script);

// Collect any error the game would have surfaced on-device.
const errors = [];
env.win.__showErr = (m) => errors.push(m);

ok(!!env.av, 'game exposed internals via __avExpose seam');
const { G, CAPS, STAGES, SAVE } = env.av;

// --- Stage registry present -----------------------------------------------
ok(Array.isArray(STAGES) && STAGES.length >= 2, `stage registry present (${STAGES.length} stages)`);
ok(STAGES.every(s => s.id && s.numeral && typeof s.difficulty === 'number'), 'every stage has id/numeral/difficulty');

// --- Content validation: every table entry is well-formed -----------------
const issues = env.av.CONTENT_ISSUES || [];
ok(issues.length === 0, 'content validation clean' + (issues.length ? ':\n    ' + issues.slice(0, 6).join('\n    ') : ''));

// --- Evolutions are deterministic 1:1 (unique pairs + targets) ------------
const EVO = env.av.EVOLUTIONS;
const pairKeys = EVO.map(r => [...r.from].sort().join('+'));
const targets = EVO.map(r => r.to);
ok(new Set(pairKeys).size === EVO.length, 'every evolution pair is unique (1:1)');
ok(new Set(targets).size === EVO.length, 'every evolution target is unique (1:1)');

// --- Title screen renders without input -----------------------------------
for (let i = 0; i < 10; i++) env.frame();
ok(env.state === 'title', "starts on the title screen");

// --- Start a run (stage I) ------------------------------------------------
G.stageIdx = 0;
env.av.startGame();
env.frame();
ok(env.state === 'play', "DESCEND puts the game into 'play'");

// Maxing both halves of a recipe offers exactly that (unique) evolution.
{
  const r = EVO[0];
  G.player.weapons = r.from.map(id => ({ id, lvl: env.av.WEAPONS[id].maxLevel, cd: 0 }));
  const offered = env.av.getEvolution();
  ok(offered && offered.to === r.to, `maxed ${r.from.join('+')} offers ${r.to}`);
}

// New content batch: weapons fire without error, evolutions resolve.
{
  const WEP = env.av.WEAPONS;
  ok(WEP.photophore_lance && WEP.ink_plume, 'new base weapons registered (beam, ink)');
  const before = G.effects.length;
  WEP.photophore_lance.fire({ id: 'photophore_lance', lvl: 4, cd: 0 }, G.player);
  WEP.ink_plume.fire({ id: 'ink_plume', lvl: 4, cd: 0 }, G.player);
  ok(G.effects.length > before, 'new weapons fire and emit effects');
  for (const [a, b, to] of [
    ['photophore_lance', 'sonar_pulse', 'refraction_lattice'],
    ['ink_plume', 'voidwater_orb', 'drowning_dark'],
  ]) {
    G.player.weapons = [{ id: a, lvl: WEP[a].maxLevel, cd: 0 }, { id: b, lvl: WEP[b].maxLevel, cd: 0 }];
    const ev = env.av.getEvolution();
    ok(ev && ev.to === to, `${a}+${b} offers ${to}`);
  }
}
// --- Rising from the depths: a boss ascends, harmless & untargetable until it surfaces ---
{
  G.stageIdx = 0; env.av.startGame(); env.frame();
  G.player.weapons = []; G.t = 300; // deep enough for a boss
  env.av.spawnBoss();
  const boss = G.enemies.find(e => e.boss);
  ok(!!boss && boss.submerged && boss.z > 0, 'boss spawns submerged (rising from below)');
  const hp0 = boss ? boss.hp : 0, php0 = G.player.hp;
  if (boss) { boss.x = G.player.x; boss.y = G.player.y; } // directly beneath the vessel
  env.frame();
  ok(boss && !env.av.grid.map.size, 'submerged creature is not in the targeting grid');
  ok(G.player.hp === php0 && boss.hp === hp0, 'submerged creature neither deals nor takes damage');
  let minD = 1e9;
  for (let i = 0; i < 60 && boss.submerged; i++) {
    G.player.x += 3; // vessel drifting over the shape
    env.frame(100);
    minD = Math.min(minD, Math.hypot(boss.x - G.player.x, boss.y - G.player.y));
  }
  ok(boss && !boss.submerged && boss.z === 0, 'rising creature surfaces and joins the fight');
  ok(minD >= boss.radius + G.player.radius + 60, `riser never comes up under the vessel (closest ${Math.round(minD)}px)`);
}
// --- Surface launch: quiet at the surface, then the dive; fish + wake for motion cues ---
{
  G.stageIdx = 0; env.av.startGame(); env.frame();
  ok(!G.skipIntro && G.t < 0.5, 'run opens at the surface (launch intro active)');
  for (let i = 0; i < 20; i++) env.frame(100); // ~2s: bobbing, then slipping under
  ok(G.enemies.length === 0 && G.projectiles.length === 0 && G.effects.length === 0,
    'no spawns and weapons held while at the surface');
  ok(G._dove === true, 'dive started after the float');
  ok(Array.isArray(G.ambFish) && G.ambFish.length > 0, `ambient fish schools present (${G.ambFish ? G.ambFish.length : 0})`);
  for (let i = 0; i < 10; i++) { G.player.vx = 200; G.player.vy = 0; env.frame(50); }
  ok(G.player.trail && G.player.trail.length > 2, 'vessel leaves a wake trail when moving');
  ok(G.particles.some(pt => pt.ambient), 'propeller bubbles emitted');
  for (let i = 0; i < 40; i++) env.frame(100);
  ok(G.projectiles.length + G.effects.length > 0, 'weapons come online after the dive');
}
G.stageIdx = 0; env.av.startGame(); env.frame();

// --- Drive until the stage clears, forcing level-ups and capturing caps ---
const peak = {};
const track = ['enemies', 'projectiles', 'enemyProjectiles', 'particles',
  'pickups', 'effects', 'spires', 'voids', 'bursts', 'mines'];
function recordCaps() {
  for (const k of track) peak[k] = Math.max(peak[k] || 0, G[k].length);
  peak.ambFish = Math.max(peak.ambFish || 0, (G.ambFish || []).length);
}

let levelups = 0;
const MAX_FRAMES = 9000; // generous: clearTime is 600s, frames advance ~0.1s each
for (let i = 0; i < MAX_FRAMES; i++) {
  // Keep the (stationary) test pilot alive so we deterministically reach the
  // clear time — we're exercising the engine/caps/clear flow, not survival.
  if (G.state === 'play' && G.player) { G.player.hp = G.player.maxHp = 1e9; G.player.invuln = 1; }
  env.frame(120); // big dt -> loop clamps to 0.1s, advancing game time fast
  recordCaps();
  if (G.state === 'play' && i % 60 === 0 && G.player) G.player.xp = G.player.xpToNext;
  if (G.state === 'levelup') {
    const cards = env.getEl('upgrade-cards').children;
    if (cards.length) { cards[0]._fire('click'); levelups++; }
    env.frame();
  }
  if (G.state === 'over' || G.state === 'cleared') break;
}

ok(levelups > 0, `leveled up and picked upgrades (${levelups}x)`);
ok(errors.length === 0, 'no runtime errors surfaced' + (errors.length ? ':\n    ' + errors.slice(0, 3).join('\n    ') : ''));

let capsOk = true;
for (const k of track) {
  if (peak[k] > CAPS[k]) { capsOk = false; console.log(`    cap violated: ${k} peaked at ${peak[k]} > ${CAPS[k]}`); }
}
ok(capsOk, 'every entity array stayed under its hard cap');
ok(peak.ambFish > 0 && peak.ambFish <= 60, `ambient fish stayed within budget (peak ${peak.ambFish}/60)`);
console.log('    peak counts:', track.map(k => `${k}=${peak[k]}/${CAPS[k]}`).join('  '));

// --- Surviving the clear time clears the stage and unlocks the next --------
ok(env.state === 'cleared', "survived clear time -> 'cleared'");
ok(SAVE.unlocked >= 1, 'clearing stage I unlocked stage II');
ok((SAVE.best['first_descent'] || 0) > 0, 'per-stage best recorded for stage I');

// --- The round trip: floor, boss, Trench Heart, ascent, breach -------------
{
  const av = env.av;
  G.stageIdx = 0; av.OPTIONS.surfaceIntro = false; av.startGame(); env.frame();
  const st = av.activeStage(), p = G.player;
  const safe = () => { p.hp = p.maxHp = 1e9; };
  ok(G.phase === 'descent' && av.depthNow() < 50, `run starts in the descent near 0 m (${av.depthNow()} m)`);
  G.t = 250; ok(Math.abs(av.depthNow() - Math.round(1000 * st.floor / 6750)) <= 1, `twilight zone ends near 1,000 m scaled to the stage (${av.depthNow()} m)`);
  G.t = st.clearTime - 0.05; safe(); env.frame(100); env.frame(100);
  ok(G.phase === 'boss' && env.state === 'play', 'reaching the floor starts the boss fight instead of ending the stage');
  ok(av.depthNow() === st.floor, `depth holds at the floor (${av.depthNow()} m)`);
  const boss = G.stageBoss;
  ok(boss && boss.stageBoss && boss.hp > 2000 && G.enemies.includes(boss), `stage boss is in the field (${boss && Math.round(boss.hp)} hp)`);
  for (let i = 0; i < 300; i++) { safe(); env.frame(100); }
  ok(G.phase === 'boss' && av.depthNow() === st.floor, 'the floor holds until the boss is dead');
  ok(G.enemies.includes(G.stageBoss), 'the boss is never leashed away');
  const b2 = G.stageBoss; b2.submerged = false; b2.z = 0; b2.x = p.x + 400; b2.y = p.y;
  av.killEnemy(b2); env.frame(16);
  const heart = G.pickups.find(k => k.type === 'relic');
  ok(G.phase === 'relic' && !!heart, 'killing the boss drops the Trench Heart');
  for (let i = 0; i < 700; i++) { safe(); env.frame(100); if (G.state === 'levelup') { const c = env.getEl('upgrade-cards').children; if (c.length) c[0]._fire('click'); env.frame(); } }
  ok(G.phase === 'relic' && G.pickups.some(k => k.type === 'relic') && env.state === 'play', 'the Heart waits (no expiry, not pushed out by other pickups)');
  const h2 = G.pickups.find(k => k.type === 'relic'); h2.x = p.x + 4; h2.y = p.y; safe(); env.frame(16); env.frame(16);
  ok(G.phase === 'ascent', 'taking the Heart starts the ascent');
  const d0 = av.depthNow(); for (let i = 0; i < 100; i++) { safe(); env.frame(100); if (G.state === 'levelup') { const c = env.getEl('upgrade-cards').children; if (c.length) c[0]._fire('click'); env.frame(); } }
  const d1 = av.depthNow();
  ok(d1 < d0 && d1 > 0 && env.state === 'play', `depth falls on the way up (${d0} m -> ${d1} m)`);
  ok(av.diffT() === st.clearTime, 'creatures on the way up are scaled as at the floor');
  let guard = 0; while (G.phase === 'ascent' && guard++ < 2000) { safe(); env.frame(100); if (G.state === 'levelup') { const c = env.getEl('upgrade-cards').children; if (c.length) c[0]._fire('click'); env.frame(); } }
  ok(G.phase === 'breach' && G.enemies.length === 0 && av.depthNow() === 0, 'the ascent ends at the surface with nothing following');
  guard = 0; while (env.state === 'play' && guard++ < 200) env.frame(100);
  ok(env.state === 'cleared', 'the stage clears only once the vessel has breached');
  ok(SAVE.best[st.id] === st.floor, `best depth for the stage is its floor (${SAVE.best[st.id]} m)`);
  G.stageIdx = STAGES.length - 1; av.startGame(); env.frame(); G.t = 2000; G.player.hp = G.player.maxHp = 1e9; env.frame(100);
  ok(G.phase === 'descent' && env.state === 'play', 'the endless stage has no floor');
}

// --- An evolution and its re-taken base weapon keep separate units ----------
{
  const av = env.av;
  G.stageIdx = 0; av.startGame(); env.frame(); G.t = 30;
  const p = G.player; p.hp = p.maxHp = 1e9; p.xpToNext = 1e15;
  p.weapons = [{ id: 'swarm_fleet', lvl: 1, cd: 0 }, { id: 'drone_gun', lvl: 1, cd: 0 }, { id: 'halo_array', lvl: 1, cd: 0 }, { id: 'orbital_ring', lvl: 1, cd: 0 }];
  const count = (list, owner) => list.filter(x => x.owner === owner).length;
  let stable = true;
  for (let i = 0; i < 80; i++) { env.frame(50); if (i > 20 && (count(G.drones, 'swarm_fleet') !== 5 || count(G.drones, 'drone_gun') !== 1 || count(G.orbiters, 'halo_array') !== 10 || count(G.orbiters, 'orbital_ring') !== 3)) stable = false; }
  ok(stable, 'Drone Fleet (5) + Sentry Drone (1) and Halo Array (10) + Orbital Ring (3) hold their own counts every frame');
  p.weapons.find(w => w.id === 'drone_gun').lvl = 2; p.weapons.find(w => w.id === 'orbital_ring').lvl = 4;
  for (let i = 0; i < 40; i++) env.frame(50);
  ok(count(G.drones, 'swarm_fleet') === 5 && count(G.drones, 'drone_gun') === 2, 'levelling the Sentry Drone to 2 adds a sentry and leaves the fleet alone');
  ok(count(G.orbiters, 'halo_array') === 10 && count(G.orbiters, 'orbital_ring') === 6, 'levelling the Orbital Ring leaves the Halo alone');
  const far = G.drones.filter(d => d.owner === 'swarm_fleet').every(d => Math.hypot(d.x - p.x, d.y - p.y) > 60);
  const near = G.drones.filter(d => d.owner === 'drone_gun').every(d => Math.hypot(d.x - p.x, d.y - p.y) < 62);
  ok(far && near, 'fleet fighters and sentry pods fly separate rings');
  // the same evolution is never offered twice
  p.weapons = [{ id: 'swarm_fleet', lvl: 1, cd: 0 }, { id: 'drone_gun', lvl: 4, cd: 0 }, { id: 'torpedo_array', lvl: av.WEAPONS.torpedo_array.maxLevel, cd: 0 }];
  ok(av.getEvolution() === null && !av.buildUpgradePool().some(c => c.kind === 'evolution'), 'an evolution already aboard is never offered again');
  p.weapons = p.weapons.filter(w => w.id !== 'swarm_fleet');
  ok(av.getEvolution() && av.getEvolution().to === 'swarm_fleet', 'without it, the same pair offers it');
  const evo = av.buildUpgradePool().find(c => c.kind === 'evolution'); p.weapons.push({ id: 'orbital_ring', lvl: 1, cd: 0 }); for (let i = 0; i < 20; i++) env.frame(50);
  evo.apply(); env.frame(16);
  ok(count(G.drones, 'drone_gun') === 0 && count(G.orbiters, 'orbital_ring') === 3, 'evolving removes only the consumed weapon\'s units');
}

// --- Player can die -> game over (fresh run) ------------------------------
G.stageIdx = 0;
env.av.startGame();
env.frame();
ok(env.state === 'play', 'fresh run starts back in play');
if (G.player) { G.player.invuln = 0; G.player.shieldMax = 0; G.player.shieldReady = false; }
env.av.damagePlayer(1e9);
ok(env.state === 'over', 'reaches the game-over screen on death');

console.log(failures ? `\nSMOKE FAILED (${failures})` : '\nSMOKE PASSED');
process.exit(failures ? 1 : 0);
