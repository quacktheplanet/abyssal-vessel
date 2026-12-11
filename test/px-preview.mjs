// Capture the real game with the layered PIXEL stacks (?px=1) at a given tilt.
//   node test/px-preview.mjs <tilt> <outDir> [frames]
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
const tilt = process.argv[2] || '0.18', out = process.argv[3] || path.join(root, 'test', 'shots', 'px'), NF = +(process.argv[4] || 36);
const px = process.argv[5] !== 'old';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.addInitScript(() => { window.__avExpose = true; });
await page.goto('file://' + path.join(root, 'index.html') + `?tilt=${tilt}` + (px ? '&px=1' : ''));
await page.waitForTimeout(900);
await page.evaluate(() => {
  const av = window.__av; av.OPTIONS.surfaceIntro = false; av.OPTIONS.stackQuality = 'high'; av.OPTIONS.screenShake = false;
  av.G.stageIdx = 0; av.startGame(); av.G.skipIntro = true;
  const p = av.G.player; p.weapons = []; p.hp = p.maxHp = 1e6;
  av.G.enemies.length = 0;
  const ring = [['anglerfish', 95], ['anglerfish', 150], ['eye_cluster', 80], ['small_eye', 60], ['anglerfish', 120], ['small_eye', 105], ['eye_cluster', 135], ['anglerfish', 175]];
  ring.forEach(([type, r], i) => { const a = i / ring.length * Math.PI * 2 + 0.4; av.spawnEnemyAt(type, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r); });
  av.spawnEnemyAt('leviathan', p.x + 40, p.y - 250);
  for (const e of av.G.enemies) { e.z = 0; e.submerged = false; e.dmg = 0; e.hp = e.maxHp = 1e6; }
  const E = av.G.enemies.map((e, i) => ({ e, r: e.type === 'leviathan' ? 150 : Math.hypot(e.x - p.x, e.y - p.y), a: Math.atan2(e.y - p.y, e.x - p.x), w: (e.type === 'leviathan' ? 0.16 : 0.22 + (i % 3) * 0.07) * (i % 2 ? 1 : -1) }));
  const t0 = performance.now();
  window.__hold = setInterval(() => {       // slow orbits round the vessel so every creature shows all its sides
    av.G.spawnTimer = 99; const t = (performance.now() - t0) / 1000;
    for (const o of E) { const a = o.a + o.w * t, e = o.e; e.x = p.x + Math.cos(a) * o.r; e.y = p.y + Math.sin(a) * o.r; e.angle = a + Math.sign(o.w) * Math.PI / 2; e.speed = 0; e.vx = Math.cos(e.angle) * 30; e.vy = Math.sin(e.angle) * 30; e.z = 0; e.submerged = false; }
    av.G.enemies.length = E.length;
  }, 16);
});
await page.waitForTimeout(500);
for (let i = 0; i < NF; i++) {
  await page.screenshot({ path: path.join(out, `f${String(i).padStart(3, '0')}.png`), clip: { x: 35, y: 222, width: 320, height: 400 } });
  await page.waitForTimeout(40);
}
await browser.close();
if (errors.length) { console.log('PAGE ERRORS:\n  ' + errors.join('\n  ')); process.exit(1); }
console.log('ok', out);
