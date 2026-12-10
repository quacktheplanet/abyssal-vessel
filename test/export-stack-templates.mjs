// Export every creature's placeholder slices as PNG strips — paint-over
// templates in the exact layout the game loads (see assets/README.md).
//   node test/export-stack-templates.mjs [scale=4]
// Writes assets/stacks/templates/<id>.png. To use real art, save your painted
// strip as assets/stacks/<id>.png and set STACKS.<id>.src to that path.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const scale = Number(process.argv[2] || 4);
const outDir = path.join(root, 'assets', 'stacks', 'templates');
fs.mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
await page.addInitScript(() => { window.__avExpose = true; });
await page.goto('file://' + path.join(root, 'index.html'));
const rows = await page.evaluate((scale) => {
  const av = window.__av, out = [];
  for (const id in av.STACKS) {
    const d = av.STACKS[id];
    out.push({ id, url: av.exportStackStrip(id, scale), slices: d.slices, frames: d.frames || 1,
      cell: Math.ceil(d.r * 2 * scale), r: d.r, height: d.height });
  }
  return out;
}, scale);
for (const r of rows) {
  fs.writeFileSync(path.join(outDir, r.id + '.png'), Buffer.from(r.url.split(',')[1], 'base64'));
  console.log(`  ${r.id.padEnd(12)} ${r.slices} slices × ${r.frames} frame(s), cell ${r.cell}px (= ${r.r * 2} world px), stack height ${r.height}`);
}
await browser.close();
