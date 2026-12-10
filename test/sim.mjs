// Balance bot: plays real runs of the game headlessly and reports survival.
//
//   node test/sim.mjs [runsPerWeapon=4] [stageIdx=0]
//
// The bot is a decent-but-not-expert pilot: it steers away from nearby
// threats (enemies, enemy shots), drifts toward XP / hp / chests when it's
// safe, always takes evolutions, then prefers levelling its best weapons,
// adds new weapons up to 4, then passives; takes the first artifact offered.
// Every run starts from one base weapon so we can see which starts are weak.
// Math.random is seeded per run, so results are reproducible.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnv, extractScript } from './mock-env.mjs';

const RUNS = Number(process.argv[2] || 4);
const ONLY = process.argv[4] ? process.argv[4].split(",") : null;
const STAGE = Number(process.argv[3] || 0);
const script = extractScript(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'));

function seed(n) { let s = n * 9301 + 49297; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }

function steer(av) {
  const { G, input } = av, p = G.player;
  let fx = 0, fy = 0, threat = 0;
  for (const e of G.enemies) {
    if (e.dying || e.submerged) continue;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
    const R = 150 + e.radius * 2;
    if (d > R) continue;
    const w = (e.boss ? 3 : 1) * Math.pow(1 - d / R, 2) * 4;
    fx += dx / d * w; fy += dy / d * w; threat += w;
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
    if (k.type === 'hp' && p.hp > p.maxHp * 0.7) continue;
    const d = Math.hypot(k.x - p.x, k.y - p.y) * (k.type === 'hp' ? 0.4 : 1);
    if (d < best && d < 420) { best = d; tgt = k; }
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

function pickUpgrade(env, av) {
  const cards = env.getEl('upgrade-cards').children.filter(c => c._choice);
  if (!cards.length) return;
  const p = av.G.player;
  const score = (c) => {
    const ch = c._choice;
    if (ch.kind === 'evolution') return 1000;
    if (ch.kind === 'weapon-up') { const w = p.weapons.find(w => w.id === ch.wid); return 100 + (w ? w.lvl * 10 : 0); }
    if (ch.kind === 'weapon-new') {
      // plan for an evolution: a new weapon that pairs with one we own
      const pairs = av.EVOLUTIONS.some(r => r.from.includes(ch.wid) && r.from.some(id => id !== ch.wid && p.weapons.some(w => w.id === id)));
      if (pairs) return 140;
      return p.weapons.length < 4 ? 90 : 5;
    }
    return 50;
  };
  cards.sort((a, b) => score(b) - score(a))[0]._fire('click');
}

function run(startWeapon, n) {
  seed(n * 7919 + startWeapon.length * 31);
  const env = createEnv(script);
  const av = env.av, G = av.G;
  av.OPTIONS.startWeapon = startWeapon;
  G.stageIdx = STAGE; av.startGame(); env.frame();
  const st = av.activeStage();
  let lvls = 0, evoAt = null;
  for (let f = 0; f < 60 * 60 * 25; f++) {
    if (G.state === 'play') steer(av);
    env.frame();
    if (G.state === 'levelup') { pickUpgrade(env, av); lvls++; env.frame(); }
    if (G.state === 'artifact') { const c = env.getEl('artifact-cards').children; if (c.length) c[0]._fire('click'); env.frame(); }
    if (evoAt === null && G.player && G.player.weapons.some(w => av.WEAPONS[w.id].evolution)) evoAt = G.t;
    if (G.state === 'over' || G.state === 'cleared') break;
  }
  return { hp: G.player ? Math.round(G.player.hp) : 0, t: G.t, cleared: G.state === 'cleared', lvls, kills: G.enemiesKilled, evoAt, clearTime: st.clearTime };
}

const bases = Object.keys(createEnv(script).av.WEAPONS).filter(id => !createEnv(script).av.WEAPONS[id].evolution);
console.log(`balance bot — stage ${STAGE + 1}, ${RUNS} runs per starting weapon`);
const all = [];
for (const w of (ONLY || bases)) {
  const rs = []; for (let i = 0; i < RUNS; i++) rs.push(run(w, i));
  all.push(...rs);
  const med = rs.map(r => r.t).sort((a, b) => a - b)[rs.length >> 1];
  const clr = rs.filter(r => r.cleared).length;
  const evo = rs.filter(r => r.evoAt !== null).map(r => r.evoAt);
  const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  console.log(`  ${w.padEnd(18)} median ${fmt(med)}  cleared ${clr}/${rs.length}  lvl ~${Math.round(rs.reduce((s, r) => s + r.lvls, 0) / rs.length)}  kills ~${Math.round(rs.reduce((s, r) => s + r.kills, 0) / rs.length)}  ${evo.length ? 'first evo ~' + fmt(evo.reduce((a, b) => a + b) / evo.length) : 'no evo'}`);
}
const ts = all.map(r => r.t).sort((a, b) => a - b);
console.log(`  ALL: median survival ${Math.round(ts[ts.length >> 1])}s, clear rate ${Math.round(100 * all.filter(r => r.cleared).length / all.length)}%`);
