// Capture the stage round trip and the weapon looks in the real game.
//   node test/trip-shots.mjs <outDir> [scale]
// Shots: weapons (Sentry Drone + Drone Fleet + Orbital Ring + Halo Array side by side),
// Pressure Wave and Ink Plume at level 1, the sea floor and its boss, the Trench Heart,
// the ascent, the breach and the clear screen.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
function loadPlaywright() {
  try { return require('playwright'); } catch {}
  return require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright'));
}
const { chromium } = loadPlaywright();
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.argv[2] || path.join(root, 'test', 'shots', 'trip'), scale = +(process.argv[3] || 1);
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: scale });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.addInitScript(() => { window.__avExpose = true; });
await page.goto('file://' + path.join(root, 'index.html'));
await page.waitForTimeout(900);
const shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
const start = (weapons, t = 60) => page.evaluate(([weapons, t]) => {
  const av = window.__av; av.OPTIONS.surfaceIntro = false; av.OPTIONS.screenShake = false;
  av.G.stageIdx = 0; av.startGame(); av.G.skipIntro = true; av.G.t = t;
  const p = av.G.player; p.weapons = weapons.map(([id, lvl]) => ({ id, lvl, cd: 0.2 })); p.hp = p.maxHp = 1e6;
  p.xpToNext = 1e12; av.G.chestT = -1e9;
}, [weapons, t]);
const state = () => page.evaluate(() => { const G = window.__av.G; return { phase: G.phase, state: G.state, t: Math.round(G.t), depth: document.getElementById('hud-depth').textContent, boss: G.stageBoss ? Math.round(G.stageBoss.hp) : null, drones: G.drones.map(d => d.owner).join(','), orbs: G.orbiters.length }; });

// 1. evolutions next to their re-taken base weapons
await start([['swarm_fleet', 1], ['drone_gun', 2], ['halo_array', 1], ['orbital_ring', 2]], 200);
await page.waitForTimeout(2500); await shot('01-weapons'); console.log('weapons', JSON.stringify(await state()));
// 2. level 1 pressure wave and ink plume
await start([['pressure_wave', 1]], 120);
await page.waitForFunction(() => window.__av.G.effects.some(f => f.type === 'implosion'), null, { timeout: 10000, polling: 16 });
for (let i = 0; i < 6; i++) { await page.screenshot({ path: path.join(out, `02-pressure-${i}.png`), clip: { x: 0, y: 200, width: 390, height: 440 } }); await page.waitForTimeout(60); }
await start([['ink_plume', 1]], 120);
await page.waitForTimeout(3500); await shot('03-ink');
// 3. the floor
await start([['sonar_pulse', 4], ['torpedo_array', 4], ['drone_gun', 4]], 598.5);
await page.waitForTimeout(2600); await shot('04-floor'); console.log('floor', JSON.stringify(await state()));
await page.waitForFunction(() => { const b = window.__av.G.stageBoss; return b && !b.submerged; }, null, { timeout: 30000 });
await page.waitForTimeout(1200); await shot('05-boss'); console.log('boss', JSON.stringify(await state()));
// 4. kill it, find the heart
await page.evaluate(() => { const av = window.__av, b = av.G.stageBoss; b.x = av.G.player.x + 150; b.y = av.G.player.y - 190; b.hp = 1; });
await page.waitForFunction(() => window.__av.G.phase === 'relic', null, { timeout: 30000 });
await page.waitForTimeout(900); await shot('06-heart'); console.log('heart', JSON.stringify(await state()));
// 5. take it: ascent
await page.evaluate(() => { const av = window.__av, k = av.G.pickups.find(k => k.type === 'relic'); k.x = av.G.player.x + 10; k.y = av.G.player.y; });
await page.waitForFunction(() => window.__av.G.phase === 'ascent', null, { timeout: 10000 });
await page.waitForTimeout(1500); await shot('07-ascent-start'); console.log('ascent', JSON.stringify(await state()));
await page.evaluate(() => { window.__av.G.ascT = 30; });
await page.waitForTimeout(1500); await shot('08-ascent-mid'); console.log('ascent mid', JSON.stringify(await state()));
// 6. breach
await page.evaluate(() => { window.__av.G.ascT = 54.6; });
await page.waitForFunction(() => window.__av.G.phase === 'breach', null, { timeout: 10000 });
await page.waitForTimeout(1500); await shot('09-breach-rise');
await page.waitForTimeout(1900); await shot('10-breach-float'); console.log('breach', JSON.stringify(await state()));
await page.waitForFunction(() => window.__av.G.state === 'cleared', null, { timeout: 10000 });
await page.waitForTimeout(1200); await shot('11-clear'); console.log('clear', JSON.stringify(await state()));
await browser.close();
if (errors.length) { console.log('PAGE ERRORS:\n  ' + errors.join('\n  ')); process.exit(1); }
console.log('ok', out);
