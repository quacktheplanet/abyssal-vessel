// Visual check of the surface launch + motion cues. Run: node test/intro-shots.mjs
// Plays the real loop in Chromium and writes test/shots/intro-*.png:
//   intro-0-float   bobbing at the surface beside the support ship
//   intro-1-dive    slipping under, the surface receding overhead
//   intro-2-under   under water: marine snow, minnow schools, wake while moving
//   intro-3-deep    a dark zone: lanternfish lights, animated enemies
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'test', 'shots'); fs.mkdirSync(outDir, { recursive: true });
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200); fs.createReadStream(f).pipe(res);
}).listen(0);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: Number(process.env.AV_DPR || 1) });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => { window.__avExpose = true; });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
await page.waitForTimeout(500);
const shot = (name) => page.screenshot({ path: path.join(outDir, `intro-${name}.png`) });
const setT = (t) => page.evaluate((t) => { window.__av.G.t = t; }, t);
const steer = (dx, dy) => page.evaluate(([dx, dy]) => {
  const i = window.__av.input; i.active = !!(dx || dy); i.dirX = dx; i.dirY = dy; i.mag = dx || dy ? 1 : 0;
}, [dx, dy]);

await page.evaluate(() => {
  const av = window.__av; av.G.stageIdx = 0; av.startGame();
  const p = av.G.player; p.maxHp = p.hp = 1e9; // no invuln: its flicker hides the vessel
});
await steer(0.6, -0.8);
await setT(0.9); await page.waitForTimeout(250); await shot('0-float');
await setT(2.9); await page.waitForTimeout(250); await shot('1-dive');
await setT(4.2); await page.waitForTimeout(250); await shot('1b-dive');
await steer(1, 0.2);
await setT(9); await page.waitForTimeout(1600); await shot('2-under');
await page.evaluate(() => {
  const av = window.__av, G = av.G, p = G.player;
  G.t = 140; G.enemies = [];
  for (const [ty, dx, dy] of [['squid', -90, -160], ['anglerfish', 90, -170], ['eye_cluster', -110, 150], ['wreck_drone', 100, 150], ['jelly', 0, -250], ['small_fish', 140, 20]])
    av.spawnEnemyAt(ty, p.x + dx, p.y + dy);
});
await steer(0, -1);
await page.waitForTimeout(1500); await shot('3-deep');
await browser.close(); server.close();
console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'ok — wrote test/shots/intro-*.png');
