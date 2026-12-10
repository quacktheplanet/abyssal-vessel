// Runs balance-lab scenarios across one worker process per CPU.
import { fork } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function runAll(scns, { quiet = false } = {}) {
  scns.forEach((x, i) => { x.idx = i; });
  const N = Math.max(1, Math.min(os.cpus().length, 8));
  const results = new Array(scns.length);
  let next = 0, done = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: N }, () => new Promise((resolve) => {
    const w = fork(path.join(here, 'worker.mjs'), [], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const feed = () => { if (next >= scns.length) { w.kill(); resolve(); return; } w.send(scns[next++]); };
    w.on('message', (m) => {
      if (m.ready) return feed();
      results[m.scn.idx] = m; done++;
      if (!quiet && done % 50 === 0) process.stderr.write(`  ${done}/${scns.length} (${Math.round((Date.now() - t0) / 1000)}s)\n`);
      feed();
    });
  })));
  return results;
}
