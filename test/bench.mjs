// Renderer benchmark in real headless Chromium.
//
//   node test/bench.mjs [label]
//
// Builds a worst-case scene (every enemy ON SCREEN, mixed types incl. big
// fish), then times render() directly. Each sample forces the canvas to
// rasterize (1px getImageData) so we measure real draw cost, not just the
// JS that records draw commands. Headless Chromium rasterizes 2D canvas on the
// CPU, which is a pessimistic stand-in for a low/mid phone: compare the
// numbers RELATIVE to each other, not against 16.7ms literally.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const label = process.argv[2] || '';
const COUNTS = [0, 60, 150, 300];
// tiny static server (file:// would taint the canvas once sprite PNGs load)
const MIME = { '.html': 'text/html', '.png': 'image/png', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
}).listen(0);
const PORT = server.address().port;
// AV_GPU=1 asks Chromium for its GPU raster path (SwiftShader-emulated here, so
// absolute numbers are still CPU-bound, but draw-cost RATIOS follow the GPU
// pipeline that real phones use for canvas).
const GPU_ARGS = ['--enable-gpu-rasterization', '--ignore-gpu-blocklist', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-accelerated-2d-canvas'];
const browser = await chromium.launch({ args: process.env.AV_GPU ? GPU_ARGS : [] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
// AV_ONLY="layered:med,classic:high" limits the configs run.
const ONLY = process.env.AV_ONLY ? process.env.AV_ONLY.split(',').map(s => s.split(':')) : null;
await page.addInitScript((only) => { window.__avExpose = true; if (only) window.__benchOnly = only; }, ONLY);
// AV_ART=painted|pixel forces the creature art (default: the saved option, i.e. pixel)
await page.goto(`http://127.0.0.1:${PORT}/index.html` + (process.env.AV_ART ? '?art=' + process.env.AV_ART : ''));
await page.waitForTimeout(1200);

const results = await page.evaluate(async ({ COUNTS }) => {
  const av = window.__av;
  const out = {};
  const mix = ['small_fish','small_fish','small_fish','small_eye','crab','jelly','squid','wreck_drone','tentacle','eye_cluster','anglerfish','void_maw','leviathan','ironjaw'];
  const configs = 'stackQuality' in av.OPTIONS
    ? [['classic', 'high'], ['layered', 'high'], ['layered', 'med'], ['layered', 'low']]
    : [['classic', 'n/a']];
  if (window.__benchOnly) configs.splice(0, configs.length, ...window.__benchOnly);
  for (const [rend, q] of configs) {
    av.OPTIONS.renderer = rend; av.OPTIONS.stackQuality = q;
    const label = rend === 'classic' ? 'classic' : 'layered-' + q;
    for (const N of COUNTS) {
      av.G.stageIdx = 0; av.startGame();
      av.G.state = 'pause'; // freeze simulation; we only time render()
      av.G.t = 40;          // twilight: partially lit, darkness map active
      const p = av.G.player;
      p.weapons = [];
      if (av.updateAmbient) for (let i = 0; i < 4; i++) av.updateAmbient(0.016); // fish schools on screen too
      p.vx = 160; p.trail = Array.from({ length: 20 }, (_, i) => ({ x: p.x - (20 - i) * 8, y: p.y, t: av.G.t - (20 - i) * 0.05 }));
      let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < N; i++) {
        const e = av.spawnEnemyAt(mix[i % mix.length], p.x + (rnd() - 0.5) * 380, p.y + (rnd() - 0.5) * 800);
        if (e) { e.angle = rnd() * 6.28; e.vx = Math.cos(e.angle) * 30; e.vy = Math.sin(e.angle) * 30; }
      }
      const cv = document.querySelector('canvas');
      const c2 = cv.getContext('2d');
      for (let i = 0; i < 15; i++) { av.render(); c2.getImageData(0, 0, 1, 1); } // warm-up
      const ts = [];
      for (let i = 0; i < 50; i++) {
        av.G.t += 1 / 60; av.G.dt = 1 / 60;
        const t0 = performance.now();
        av.render();
        c2.getImageData(0, 0, 1, 1);
        ts.push(performance.now() - t0);
        if (i % 20 === 0) await new Promise(r => setTimeout(r, 0));
      }
      ts.sort((a, b) => a - b);
      out[label + ' / ' + N] = { median: ts[ts.length >> 1].toFixed(2), p95: ts[Math.floor(ts.length * 0.95)].toFixed(2), drawn: av.G.enemies.length };
    }
  }
  return out;
}, { COUNTS });

console.log('render() cost, ms per frame (' + (process.env.AV_GPU ? 'GPU raster path' : 'CPU-rasterized') + ', 390x844 @2x)' + (label ? ' — ' + label : ''));
for (const [k, v] of Object.entries(results)) console.log(`  ${k.padEnd(20)} enemies=${String(v.drawn).padStart(3)}  median ${v.median.padStart(6)}  p95 ${v.p95.padStart(6)}`);
await browser.close();
server.close();
if (errors.length) { console.log('PAGE ERRORS:', errors.slice(0, 5)); process.exit(1); }
