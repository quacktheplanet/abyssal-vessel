// Balance lab: runs hundreds of headless scenarios in parallel and reports what
// a player would feel. Node only (no browser).
//
//   node test/lab.mjs <suite> [seeds=2] [--json out.json]
//
// Suites:
//   organic  full stage I + II runs: every starting weapon (greedy picks) and
//            every evolution plan (the bot builds toward that pair)
//   singles  each base weapon at max level, probed at six depths
//   pairs    every pair of base weapons at max level, at three depths
//   evos     each evolution + a maxed companion + typical passives, four depths
//   artifacts each artifact on a kit it suits vs the bare kit (art/~base:*)
//   tank     defensive stacks (regen, hull, carapace, aegis, phase, retaliate),
//            standing still or kiting: no build may be invincible
//   curve    fixed builds across depth 1..20 min: pressure must keep rising
//   all      everything above
//
// Metrics (per run, and per 30s window in the JSON):
//   died / survived  whether and when the vessel was destroyed
//   unseen%  kills of enemies that were never on screen  (target: ~0)
//   life     median seconds an enemy was visible before it died (target: >= ~1.5s)
//   vis      average enemies on screen (target: rises with depth, never ~0)
//   dmg/min  hull damage taken per minute; heal/min what came back
//   kills/min
import { runAll } from './lab/pool.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const suiteName = args[0] || 'singles';
const SEEDS = Number(args[1] || 2);
const TUNE = args.includes('--tune') ? JSON.parse(args[args.indexOf('--tune') + 1]) : null; // knob overrides for every scenario
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : path.join(here, 'lab-out', `${suiteName}.json`);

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

function suite(name) {
  const S = [];
  const seeds = (fn) => { for (let s = 1; s <= SEEDS; s++) fn(s); };
  if (name === 'organic' || name === 'all') {
    for (const stage of [0, 1]) {
      for (const w of BASES) seeds(s => S.push({ group: `org/st${stage + 1}/start:${w}`, mode: 'organic', stage, seed: s * 101 + stage, plan: { start: w } }));
      for (const [evo, a, b] of EVOS) seeds(s => S.push({ group: `org/st${stage + 1}/plan:${evo}`, mode: 'organic', stage, seed: s * 211 + stage, plan: { start: a, pair: [a, b] } }));
    }
  }
  if (name === 'core') { // fast iteration set: organic stage I/II (1 run per start/plan) + depth curve + facetank
    for (const stage of [0, 1]) {
      for (const w of BASES) for (let s = 1; s <= SEEDS; s++) S.push({ group: `org/st${stage + 1}/start:${w}`, mode: 'organic', stage, seed: s * 101 + stage, plan: { start: w } });
      for (const [evo, a, b] of EVOS) for (let s = 1; s <= SEEDS; s++) S.push({ group: `org/st${stage + 1}/plan:${evo}`, mode: 'organic', stage, seed: s * 211 + stage, plan: { start: a, pair: [a, b] } });
    }
  }
  if (name === 'singles' || name === 'all') {
    for (const w of BASES) for (const T of [90, 240, 420, 600, 840, 1080])
      seeds(s => S.push({ group: `single/${w}@${T}`, mode: 'forced', startT: T, seed: s, dur: 60, loadout: { weapons: [[w, 4]] } }));
  }
  if (name === 'pairs' || name === 'all') {
    for (let i = 0; i < BASES.length; i++) for (let j = i + 1; j < BASES.length; j++) for (const T of [300, 600, 900])
      seeds(s => S.push({ group: `pair/${BASES[i]}+${BASES[j]}@${T}`, mode: 'forced', startT: T, seed: s, dur: 60,
        loadout: { weapons: [[BASES[i], 4], [BASES[j], 4]], passives: { reactor: 1, cooling: 1 } } }));
  }
  if (name === 'evos' || name === 'all') {
    for (const [evo, a, b] of EVOS) {
      const comp = BASES.find(w => w !== a && w !== b && !EVOS.some(e => e[0] === evo && e.includes(w))) || 'drone_gun';
      for (const T of [480, 720, 960, 1200]) {
        seeds(s => S.push({ group: `evo/${evo}@${T}`, mode: 'forced', startT: T, seed: s, dur: 60,
          loadout: { weapons: [[evo, 1], [comp, 4]], passives: TYPICAL } }));
        seeds(s => S.push({ group: `evo/${evo}+${evos2(evo)}@${T}`, mode: 'forced', startT: T, seed: s + 50, dur: 60,
          loadout: { weapons: [[evo, 1], [evos2(evo), 1], ['drone_gun', 4]], passives: { ...TYPICAL, reactor: 4, cooling: 3 } } }));
      }
    }
  }
  if (name === 'tank' || name === 'all') {
    const kits = {
      regenwall: { weapons: [['sonar_pulse', 4], ['orbital_ring', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'aegis', 'phase', 'retaliate_relic'] },
      halo_regen: { weapons: [['halo_array', 1], ['sonar_pulse', 4]], passives: { regen: 4, hull: 5, reactor: 2 }, artifacts: ['carapace', 'phase', 'aegis', 'reactor_relic'] },
      reef_tank: { weapons: [['black_reef', 1], ['thermal_vent', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'phase', 'aegis', 'retaliate_relic'] },
      dark_tank: { weapons: [['drowning_dark', 1], ['orbital_ring', 4]], passives: { regen: 4, hull: 5, resonator: 2 }, artifacts: ['carapace', 'phase', 'aegis', 'swell'] },
      minefield: { weapons: [['abyssal_minefield', 1], ['orbital_ring', 4]], passives: { regen: 4, hull: 5 }, artifacts: ['carapace', 'phase', 'aegis', 'detonator'] },
    };
    for (const [k, lo] of Object.entries(kits)) for (const pilot of ['still', 'kite']) for (const T of [180, 420, 720, 1000])
      seeds(s => S.push({ group: `tank/${k}/${pilot}@${T}`, mode: 'forced', startT: T, seed: s, dur: 120, pilot, loadout: lo }));
  }
  if (name === 'artifacts' || name === 'all') { // each artifact on a kit it is meant for, against the same kit without it
    const GEN = [['sonar_pulse', 4], ['drone_gun', 4], ['torpedo_array', 4]];
    const KIT = {
      capacitor: [['sonar_pulse', 4], ['bioelectric_arc', 4]], bloom: [['parasite_swarm', 4], ['torpedo_array', 4]],
      gyroscope: [['orbital_ring', 4], ['sonar_pulse', 4]], extra_shard: [['orbital_ring', 4], ['sonar_pulse', 4]],
      uplink: [['drone_gun', 4], ['torpedo_array', 4]], extra_drone: [['drone_gun', 4], ['torpedo_array', 4]],
      detonator: [['prox_mine', 4], ['thermal_vent', 4]], prism_lens: [['photophore_lance', 4], ['sonar_pulse', 4]],
      ink_gland: [['ink_plume', 4], ['drone_gun', 4]], resonator_relic: [['sonar_pulse', 4], ['pressure_wave', 4]],
    };
    const ARTS = ['munitions', 'overclock', 'swell', 'piercer', 'capacitor', 'bloom', 'reactor_relic', 'ballast_relic', 'aegis', 'carapace', 'phase',
      'gyroscope', 'uplink', 'detonator', 'prism_lens', 'ink_gland', 'extra_shard', 'extra_drone', 'resonator_relic', 'retaliate_relic'];
    const kits = new Set();
    for (const a of ARTS) for (const T of [360, 600]) {
      const w = KIT[a] || GEN, kit = KIT[a] ? w.map(x => x[0]).join('+') : 'generic';
      seeds(s => S.push({ group: `art/${a}@${T}`, mode: 'forced', startT: T, seed: s, dur: 75, loadout: { weapons: w, passives: TYPICAL, artifacts: [a] } }));
      if (!kits.has(kit + T)) { kits.add(kit + T); seeds(s => S.push({ group: `art/~base:${kit}@${T}`, mode: 'forced', startT: T, seed: s, dur: 75, loadout: { weapons: w, passives: TYPICAL } })); }
    }
  }
  if (name === 'curve' || name === 'all') {
    const builds = {
      early: { weapons: [['sonar_pulse', 3], ['drone_gun', 2]] },
      mid: { weapons: [['sonar_pulse', 4], ['drone_gun', 4], ['torpedo_array', 3]], passives: { reactor: 2, cooling: 1 } },
      evo: { weapons: [['swarm_fleet', 1], ['sonar_pulse', 4], ['orbital_ring', 4]], passives: TYPICAL, artifacts: ['uplink', 'munitions'] },
      late: { weapons: [['swarm_fleet', 1], ['resonance_collapse', 1], ['halo_array', 1]], passives: { ...TYPICAL, reactor: 4, cooling: 4, hull: 5 }, artifacts: ['uplink', 'reactor_relic', 'gyroscope', 'capacitor'] },
    };
    for (const [k, lo] of Object.entries(builds)) for (let T = 60; T <= 1200; T += 60)
      seeds(s => S.push({ group: `curve/${k}@${String(T).padStart(4, '0')}`, mode: 'forced', startT: T, seed: s, dur: 60, loadout: lo }));
  }
  S.forEach((x) => { x.id = `${x.group}#${x.seed}`; if (TUNE) x.tune = TUNE; });
  return S;
}
function evos2(evo) { // a second, different evolution to pair with (late-game kit)
  const i = EVOS.findIndex(e => e[0] === evo);
  for (let k = 1; k < EVOS.length; k++) { const o = EVOS[(i + k) % EVOS.length]; if (!o.slice(1).some(w => EVOS[i].slice(1).includes(w))) return o[0]; }
  return EVOS[(i + 1) % EVOS.length][0];
}

const med = (a) => { const s = a.filter(v => v != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const avg = (a) => { const s = a.filter(v => v != null); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
const f1 = (v) => v == null ? '  -' : (Math.round(v * 10) / 10).toString();

const scns = suite(suiteName);
console.log(`balance lab — suite '${suiteName}', ${scns.length} scenarios, ${SEEDS} seed(s) each`);
const res = await runAll(scns);
fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
fs.writeFileSync(jsonOut, JSON.stringify(res));
const errs = res.filter(r => r.error);
if (errs.length) { console.log(`ERRORS: ${errs.length}`); console.log(errs[0].id, errs[0].error.slice(0, 800)); }

const groups = new Map();
for (const r of res) if (!r.error) { const g = r.scn.group; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
console.log('group'.padEnd(52), 'died  surv   vis  unseen%  life  dmg/m heal/m kill/m  extra');
for (const [g, rs] of groups) {
  const organic = rs[0].mode === 'organic';
  const extra = organic
    ? `clr ${rs.filter(r => r.cleared).length}/${rs.length} lvl ${f1(avg(rs.map(r => r.level)))} evo ${rs.filter(r => r.evoAt != null).length}/${rs.length}${rs.some(r => r.evoAt != null) ? ' @' + Math.round(avg(rs.map(r => r.evoAt))) + 's' : ''}`
    : '';
  console.log(g.slice(0, 52).padEnd(52),
    `${rs.filter(r => r.died).length}/${rs.length}`.padStart(4),
    f1(med(rs.map(r => r.survived))).padStart(6),
    f1(avg(rs.map(r => r.visAvg))).padStart(5),
    f1(avg(rs.map(r => r.unseenPct))).padStart(8),
    f1(med(rs.map(r => r.lifeMed))).padStart(5),
    String(Math.round(avg(rs.map(r => r.dmgPerMin)))).padStart(6),
    String(Math.round(avg(rs.map(r => r.healPerMin)))).padStart(6),
    String(Math.round(avg(rs.map(r => r.killsPerMin)))).padStart(6), ' ', extra);
}
const ok = res.filter(r => !r.error);
console.log(`ALL: died ${ok.filter(r => r.died).length}/${ok.length}, unseen% avg ${f1(avg(ok.map(r => r.unseenPct)))}, vis avg ${f1(avg(ok.map(r => r.visAvg)))}, life med ${f1(med(ok.map(r => r.lifeMed)))}s`);
console.log(`full results: ${path.relative(process.cwd(), jsonOut)}`);
