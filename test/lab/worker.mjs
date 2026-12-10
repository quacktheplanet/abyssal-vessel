// Balance-lab worker process: runs scenarios sent by test/lab.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractScript } from '../mock-env.mjs';
import { runScenario } from './run.mjs';

// AV_HTML lets a sweep pin a snapshot of the game so edits mid-sweep don't leak in.
const script = extractScript(process.env.AV_HTML || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'index.html'));
process.on('message', (scn) => {
  let res;
  try { res = runScenario(script, scn); } catch (e) { res = { id: scn.id, error: String(e && e.stack || e) }; }
  res.scn = scn;
  process.send(res);
});
process.on('disconnect', () => process.exit(0)); // parent gone: don't linger
process.send({ ready: true });
