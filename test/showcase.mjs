// Visual check of the layered sprite stacks. Run: node test/showcase.mjs
// Writes test/shots/stack-*.png : a lineup of every creature (centre + edges,
// so the perspective is visible) and a rising-from-depth sequence.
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
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => { window.__avExpose = true; });
await page.goto(`http://127.0.0.1:${server.address().port}/index.html`);
await page.waitForTimeout(500);
const T = Number(process.argv[2] || 3); // game time → depth lighting (3s = sunlit shelf)
const Q = process.argv[3] || 'high';  // layer detail tier to render
await page.evaluate(({ T, Q }) => {
  const av = window.__av; av.OPTIONS.stackQuality = Q; av.G.stageIdx = 0; av.startGame(); av.G.state = 'pause'; av.G.t = T;
  const p = av.G.player; p.weapons = []; p.lastMoveAngle = -Math.PI / 2;
  const types = ['small_fish', 'crab', 'jelly', 'squid', 'wreck_drone', 'tentacle', 'eye_cluster', 'small_eye', 'anglerfish', 'void_maw', 'leviathan'];
  const cols = 3;
  types.forEach((ty, i) => {
    const e = av.spawnEnemyAt(ty, p.x - 120 + (i % cols) * 120, p.y - 330 + Math.floor(i / cols) * 150 + (Math.floor(i / cols) >= 2 ? 120 : 0));
    e.angle = Math.PI * 0.15;
  });
  av.render();
}, { T, Q });
await page.screenshot({ path: path.join(outDir, `stack-lineup-${Q}.png`) });
// rising sequence: one anglerfish at several depths across the screen
await page.evaluate(() => {
  const av = window.__av; av.G.enemies = [];
  const p = av.G.player;
  [240, 170, 100, 40, 0].forEach((z, i) => {
    const e = av.spawnEnemyAt('anglerfish', p.x - 150 + i * 75, p.y - 200);
    e.z = z; e.angle = Math.PI / 2;
    const l = av.spawnEnemyAt('leviathan', p.x - 150 + i * 75, p.y + 160);
    l.z = z; l.angle = -Math.PI / 2;
  });
  av.render();
});
await page.screenshot({ path: path.join(outDir, 'stack-rising.png') });
await browser.close(); server.close();
if (errors.length) { console.log('PAGE ERRORS', errors); process.exit(1); }
console.log('ok');
