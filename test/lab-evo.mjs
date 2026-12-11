// Quick look at gate 9 (evolutions in band at 12 minutes) and the deep end of gate 6
// (the strongest build must still die at 25 minutes): 36 scenarios, well under a minute.
//   node test/lab-evo.mjs
import { runAll } from './lab/pool.mjs';
const EVOS = ['resonance_collapse', 'arc_furnace', 'drone_hive', 'black_reef', 'calling_depth', 'halo_array', 'swarm_fleet',
  'abyssal_minefield', 'refraction_lattice', 'drowning_dark'];
const SO = +(process.env.AV_SEED_OFFSET || 0);
const S = [];
for (const evo of EVOS) for (let s = 1; s <= 3; s++)
  S.push({ kind: 'evo', evo, mode: 'forced', startT: 720, seed: s + SO, dur: 75, id: `evo#${evo}${s}`,
    loadout: { weapons: [[evo, 1], ['drone_gun', 4]], passives: { reactor: 2, cooling: 2, hull: 2, ballast: 1 } } });
const LATE = { weapons: [['swarm_fleet', 1], ['resonance_collapse', 1], ['halo_array', 1]], passives: { reactor: 4, cooling: 4, hull: 5, ballast: 1 }, artifacts: ['uplink', 'reactor_relic', 'gyroscope', 'capacitor'] };
for (const T of [1200, 1500]) for (let s = 1; s <= 3; s++)
  S.push({ kind: 'curve', mode: 'forced', startT: T, seed: s + SO, dur: 90, id: `late#${T}-${s}`, loadout: LATE });
const res = (await runAll(S, { quiet: true })).filter(r => r && !r.error);
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const ev = EVOS.map(e => { const rs = res.filter(r => r.scn.evo === e); return { e, kpm: avg(rs.map(r => r.killsPerMin)), dmg: avg(rs.map(r => r.dmgPerMin)) }; });
const med = ev.map(x => x.kpm).sort((a, b) => a - b)[ev.length >> 1];
for (const x of ev.sort((a, b) => a.kpm - b.kpm))
  console.log(`${x.kpm < med * 0.45 ? 'WEAK' : '    '} ${x.e.padEnd(20)} ${Math.round(x.kpm)} kills/min  ${Math.round(x.dmg)} dmg taken/min`);
console.log(`median ${Math.round(med)}, floor ${Math.round(med * 0.45)}`);
for (const T of [1200, 1500]) { const rs = res.filter(r => r.scn.kind === 'curve' && r.scn.startT === T);
  console.log(`late build at ${T / 60}m: survived ${rs.map(r => Math.round(r.survived)).join(', ')}s of 90, ${rs.filter(r => r.died).length}/3 died`); }
