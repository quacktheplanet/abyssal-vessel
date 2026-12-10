// Balance gates: an automated pass/fail check of the game's difficulty design.
// Runs ~300 headless scenarios (about 3-4 minutes on 4 cores) and asserts the
// rules the game is balanced around. Exit code 1 if any gate fails.
//
//   node test/lab-gates.mjs            (AV_TUNE='{"knob":v}' to try overrides)
//
// The rules (see ABYSSAL_VESSEL_HANDOFF.md §4e):
//   1. Nothing is destroyed before the player has seen it.
//   2. A decent pilot clears stage I about half the time, stage II less often.
//   3. No difficulty wall: deaths are spread out, not piled on one minute.
//   4. There are always creatures coming: on-screen counts rise with depth.
//   5. Evolutions are reachable in a normal run.
//   6. For any fixed build, deeper is harder (survival falls with depth).
//   7. No build is invincible: every defensive stack dies when it facetanks deep.
//   8. No dead weapons: every base weapon at max actually kills things.
//   9. No evolution trivialises the deep or falls flat next to the others.
//  10. Running away is not a strategy: holding one heading dies, and dies
//      sooner than fighting the swarm while moving.
//  11. The stage ladder climbs: stage III clears less often than II, and the
//      endless stage IV lasts long enough to be a run (median ≥ 4.5 min).
import { runAll } from './lab/pool.mjs';

const TUNE = process.env.AV_TUNE ? JSON.parse(process.env.AV_TUNE) : null;
// AV_SEED_OFFSET shifts every seed, to check the tuning isn't fitted to one seed set.
const SO = +(process.env.AV_SEED_OFFSET || 0);
const BASES = ['sonar_pulse', 'pressure_wave', 'bioelectric_arc', 'parasite_swarm', 'coral_spire', 'voidwater_orb', 'torpedo_array',
  'thermal_vent', 'orbital_ring', 'drone_gun', 'prox_mine', 'photophore_lance', 'ink_plume'];
const EVOS = [
  ['resonance_collapse', 'sonar_pulse', 'pressure_wave'], ['arc_furnace', 'bioelectric_arc', 'thermal_vent'],
  ['drone_hive', 'parasite_swarm', 'torpedo_array'], ['black_reef', 'coral_spire', 'voidwater_orb'],
  ['calling_depth', 'sonar_pulse', 'voidwater_orb'], ['halo_array', 'orbital_ring', 'coral_spire'],
  ['swarm_fleet', 'drone_gun', 'torpedo_array'], ['abyssal_minefield', 'prox_mine', 'thermal_vent'],
  ['refraction_lattice', 'photophore_lance', 'sonar_pulse'], ['drowning_dark', 'ink_plume', 'voidwater_orb'],
];
const TYPICAL = { reactor: 2, cooling: 2, hull: 2, ballast: 1 };

const S = [];
for (const stage of [0, 1]) for (let s = 1; s <= 3; s++) {
  for (const w of BASES) S.push({ kind: 'org', stage, mode: 'organic', seed: s * 101 + stage, plan: { start: w } });
  for (const [evo, a, b] of EVOS) S.push({ kind: 'org', stage, plan: { start: a, pair: [a, b] }, mode: 'organic', seed: s * 211 + stage, evo });
}
const CURVE = {
  mid: { weapons: [['sonar_pulse', 4], ['drone_gun', 4], ['torpedo_array', 3]], passives: { reactor: 2, cooling: 1 } },
  evo: { weapons: [['swarm_fleet', 1], ['sonar_pulse', 4], ['orbital_ring', 4]], passives: TYPICAL, artifacts: ['uplink', 'munitions'] },
  late: { weapons: [['swarm_fleet', 1], ['resonance_collapse', 1], ['halo_array', 1]], passives: { ...TYPICAL, reactor: 4, cooling: 4, hull: 5 }, artifacts: ['uplink', 'reactor_relic', 'gyroscope', 'capacitor'] },
};
for (const [b, lo] of Object.entries(CURVE)) for (const T of [120, 300, 480, 660, 840, 1020, 1200, 1500]) for (let s = 1; s <= 3; s++)
  S.push({ kind: 'curve', build: b, mode: 'forced', startT: T, seed: s, dur: 90, loadout: lo });
const TANKS = {
  regenwall: { weapons: [['sonar_pulse', 4], ['orbital_ring', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'aegis', 'phase', 'retaliate_relic'] },
  halo_regen: { weapons: [['halo_array', 1], ['sonar_pulse', 4]], passives: { regen: 4, hull: 5, reactor: 2 }, artifacts: ['carapace', 'phase', 'aegis', 'reactor_relic'] },
  reef_tank: { weapons: [['black_reef', 1], ['thermal_vent', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'phase', 'aegis', 'retaliate_relic'] },
  dark_tank: { weapons: [['drowning_dark', 1], ['orbital_ring', 4]], passives: { regen: 4, hull: 5, resonator: 2 }, artifacts: ['carapace', 'phase', 'aegis', 'swell'] },
  minefield: { weapons: [['abyssal_minefield', 1], ['orbital_ring', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'phase', 'aegis', 'detonator'] },
};
for (const [k, lo] of Object.entries(TANKS)) for (let s = 1; s <= 2; s++) {
  for (const T of [720, 1000]) S.push({ kind: 'tank', kit: k, pilot: 'still', mode: 'forced', startT: T, seed: s, dur: 120, loadout: lo });
  S.push({ kind: 'tank', kit: k, pilot: 'kite', mode: 'forced', startT: 1200, seed: s, dur: 150, loadout: lo });
}
for (const w of BASES) for (let s = 1; s <= 2; s++) S.push({ kind: 'single', w, mode: 'forced', startT: 300, seed: s, dur: 60, loadout: { weapons: [[w, 4]] } });
for (const [evo] of EVOS) for (let s = 1; s <= 3; s++)
  S.push({ kind: 'evo', evo, mode: 'forced', startT: 720, seed: s, dur: 75, loadout: { weapons: [[evo, 1], ['drone_gun', 4]], passives: TYPICAL } });
for (const stage of [2, 3]) for (let s = 1; s <= 2; s++) for (const w of BASES)
  S.push({ kind: 'ladder', stage, mode: 'organic', seed: s * 307 + stage, plan: { start: w }, dur: stage === 3 ? 1500 : undefined });
const RUN = { early: { weapons: [['sonar_pulse', 3], ['drone_gun', 2]] },
  mid: { weapons: [['sonar_pulse', 4], ['drone_gun', 4], ['torpedo_array', 3]], passives: { reactor: 2, cooling: 1, ballast: 2 } },
  ring: { weapons: [['orbital_ring', 4], ['ink_plume', 4]], passives: { ballast: 3, hull: 2 } } };
for (const [k, lo] of Object.entries(RUN)) for (const pilot of ['kite', 'flee']) for (const T of [180, 420]) for (let s = 1; s <= 3; s++)
  S.push({ kind: 'run', kit: k, pilot, mode: 'forced', startT: T, seed: s, dur: 120, loadout: lo });
for (const x of S) { x.seed += SO; x.id = `${x.kind}#${x.seed}`; if (TUNE) x.tune = TUNE; }

const t0 = Date.now();
console.log(`balance gates — ${S.length} scenarios${TUNE ? ' with ' + JSON.stringify(TUNE) : ''}`);
const res = (await runAll(S, { quiet: true })).filter(r => r && !r.error);
const of = (k) => res.filter(r => r.scn.kind === k);
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const pc = (x) => Math.round(x * 100) + '%';
let fails = 0;
const gate = (ok, name, detail) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); if (!ok) fails++; };

// 1
const unseen = avg(res.map(r => r.unseenPct));
gate(unseen <= 1, 'nothing destroyed before it is seen', `unseen kills ${unseen.toFixed(2)}% (≤1%)`);
// 2
const org = of('org'), st1 = org.filter(r => r.stage === 0), st2 = org.filter(r => r.stage === 1);
const c1 = st1.filter(r => r.cleared).length / st1.length, c2 = st2.filter(r => r.cleared).length / st2.length;
gate(c1 >= 0.35 && c1 <= 0.75, 'stage I clear rate (decent pilot)', `${pc(c1)} (35–75%)`);
gate(c2 >= 0.1 && c2 <= 0.55 && c2 < c1, 'stage II clear rate', `${pc(c2)} (10–55%, below stage I)`);
// 3
const deaths = org.filter(r => r.died), byMin = {};
for (const r of deaths) { const m = Math.floor(r.endT / 60); byMin[m] = (byMin[m] || 0) + 1; }
const worst = Math.max(0, ...Object.values(byMin)) / Math.max(1, deaths.length);
gate(worst <= 0.3, 'no difficulty wall', `worst minute holds ${pc(worst)} of deaths (≤30%): ${Object.entries(byMin).map(([m, c]) => m + 'm:' + c).join(' ')}`);
// 4
const visAt = (m) => avg(st1.flatMap(r => r.windows.filter(w => Math.floor(w.t / 60) === m).map(w => w.vis)));
const v1 = visAt(1), v4 = visAt(4), v8 = visAt(8);
gate(v1 >= 5 && v8 >= 18 && v8 > v4 && v4 > v1, 'creatures always coming, more with depth', `on screen: 1m ${v1.toFixed(1)}, 4m ${v4.toFixed(1)}, 8m ${v8.toFixed(1)} (≥5, rising, ≥18)`);
// 5
const plans = st1.filter(r => r.scn.evo), evoRate = plans.filter(r => r.evoAt != null).length / Math.max(1, plans.length);
gate(evoRate >= 0.35, 'evolutions reachable', `${pc(evoRate)} of stage-I evolution plans evolve (≥35%), avg at ${Math.round(avg(plans.filter(r => r.evoAt != null).map(r => r.evoAt)))}s`);
// 6
const curveLines = [];
let mono = true;
for (const b of Object.keys(CURVE)) {
  const rs = of('curve').filter(r => r.scn.build === b);
  const Ts = [...new Set(rs.map(r => r.scn.startT))].sort((a, c) => a - c);
  const surv = Ts.map(T => avg(rs.filter(r => r.scn.startT === T).map(r => r.survived)));
  // Compare neighbouring pairs of depths so one lucky seed can't flip the verdict.
  const sm = surv.slice(1).map((v, i) => (v + surv[i]) / 2);
  for (let i = 1; i < sm.length; i++) if (sm[i] > sm[i - 1] + 8) mono = false;
  const deepDied = rs.filter(r => r.scn.startT === Ts[Ts.length - 1] && r.died).length;
  if (!deepDied) mono = false;
  curveLines.push(`${b}: ${surv.map(v => Math.round(v)).join('→')}s`);
}
gate(mono, 'deeper is harder for any fixed build', curveLines.join(' | '));
// 7
const tank = of('tank'), tStill = tank.filter(r => r.scn.pilot === 'still'), tKite = tank.filter(r => r.scn.pilot === 'kite');
const stillDied = tStill.filter(r => r.died).length / tStill.length, kiteDied = tKite.filter(r => r.died).length / tKite.length;
gate(stillDied === 1 && kiteDied >= 0.8, 'no invincible build', `facetank deep: ${pc(stillDied)} die (100%, median ${Math.round(avg(tStill.map(r => r.survived)))}s); kiting at 20m: ${pc(kiteDied)} die (≥80%)${(() => { const s = tank.filter(r => !r.died).map(r => r.scn.kit + '/' + r.scn.pilot + '@' + r.scn.startT); return s.length ? '; survivors: ' + s.join(' ') : ''; })()}`);
// 8
const singles = BASES.map(w => [w, avg(of('single').filter(r => r.scn.w === w).map(r => r.killsPerMin))]);
const deadW = singles.filter(([, k]) => k < 35);
gate(!deadW.length, 'no dead weapons', deadW.length ? 'weak: ' + deadW.map(([w, k]) => `${w} ${Math.round(k)}/min`).join(', ') : `min ${Math.round(Math.min(...singles.map(s => s[1])))} kills/min at 5m`);
// 9
const ev = EVOS.map(([e]) => { const rs = of('evo').filter(r => r.scn.evo === e); return { e, dmg: avg(rs.map(r => r.dmgPerMin)), kpm: avg(rs.map(r => r.killsPerMin)), died: rs.filter(r => r.died).length }; });
const medK = ev.map(x => x.kpm).sort((a, b) => a - b)[ev.length >> 1];
const trivial = ev.filter(x => x.dmg === 0), flat = ev.filter(x => x.kpm < medK * 0.45);
gate(!trivial.length && !flat.length, 'evolutions in band at 12m', `${trivial.length ? 'take no damage: ' + trivial.map(x => x.e).join(',') + '; ' : ''}${flat.length ? 'weak: ' + flat.map(x => x.e + ' ' + Math.round(x.kpm)).join(',') + '; ' : ''}kills/min ${ev.map(x => x.e.split('_')[0] + ':' + Math.round(x.kpm)).join(' ')}`);

// 10
const runs = of('run'), fl = runs.filter(r => r.scn.pilot === 'flee'), kt = runs.filter(r => r.scn.pilot === 'kite');
const flDied = fl.filter(r => r.died).length / Math.max(1, fl.length), flS = avg(fl.map(r => r.survived)), ktS = avg(kt.map(r => r.survived));
gate(flDied >= 0.9 && flS < ktS * 0.7, 'running away is not a strategy', `straight-line fleeing: ${pc(flDied)} die (≥90%), lasts ${Math.round(flS)}s vs ${Math.round(ktS)}s fighting on the move (<70%)`);

// 11
const lad = of('ladder'), s3 = lad.filter(r => r.stage === 2), s4 = lad.filter(r => r.stage === 3);
const c3 = s3.filter(r => r.cleared).length / Math.max(1, s3.length);
const m4 = (() => { const e = s4.map(r => r.endT).sort((a, b) => a - b); return e[e.length >> 1] || 0; })();
const best4 = Math.max(0, ...s4.map(r => r.endT));
gate(c3 < c2 && c3 <= 0.3 && m4 >= 270, 'stage ladder climbs', `stage III clear ${pc(c3)} (below II's ${pc(c2)}, ≤30%); endless IV median ${Math.round(m4)}s (≥270), best ${Math.round(best4)}s`);

console.log(`${fails ? 'GATES FAILED: ' + fails : 'ALL GATES PASSED'} (${Math.round((Date.now() - t0) / 1000)}s)`);
process.exit(fails ? 1 : 0);
