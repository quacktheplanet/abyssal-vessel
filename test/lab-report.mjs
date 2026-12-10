// Compact digest of a balance-lab results file.
//   node test/lab-report.mjs test/lab-out/all.json
import fs from 'node:fs';

const res = JSON.parse(fs.readFileSync(process.argv[2] || 'test/lab-out/all.json', 'utf8')).filter(r => r && !r.error);
const avg = (a) => { const s = a.filter(v => v != null && isFinite(v)); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null; };
const med = (a) => { const s = a.filter(v => v != null).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const n0 = (v) => v == null ? '-' : String(Math.round(v));
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
const fam = (g) => g.split('/')[0];
const by = (rs, key) => { const m = new Map(); for (const r of rs) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };

// ---- organic ----
const org = res.filter(r => r.mode === 'organic');
if (org.length) {
  console.log('== ORGANIC (full runs) ==');
  for (const [st, rs] of by(org, r => r.stage)) {
    console.log(`stage ${st + 1}: clear ${pct(rs.filter(r => r.cleared).length, rs.length)} (${rs.length} runs), median death/end ${n0(med(rs.map(r => r.endT)))}s, evo ${pct(rs.filter(r => r.evoAt != null).length, rs.length)} @${n0(avg(rs.map(r => r.evoAt)))}s, lvl ${n0(avg(rs.map(r => r.level)))}, unseen ${n0(avg(rs.map(r => r.unseenPct)))}%`);
    const line = [];
    for (const [g, gs] of by(rs, r => r.scn.group.split('/')[2])) line.push(`${g.replace('start:', 's:').replace('plan:', 'p:')} ${gs.filter(r => r.cleared).length}/${gs.length}`);
    console.log('  ' + line.join(' | '));
    // per-minute curve across runs (windows are 30s; bucket by minute)
    const mins = new Map();
    for (const r of rs) for (const w of r.windows) { const m = Math.floor(w.t / 60); if (!mins.has(m)) mins.set(m, []); mins.get(m).push(w); }
    console.log('  min  vis  visMin  alive  kills/30s unseen%  life  dmg/30s');
    for (const [m, ws] of [...mins].sort((a, b) => a[0] - b[0])) {
      const k = ws.reduce((s, w) => s + w.kills, 0), u = ws.reduce((s, w) => s + w.unseen, 0);
      console.log(`  ${String(m).padStart(3)} ${n0(avg(ws.map(w => w.vis))).padStart(4)} ${n0(avg(ws.map(w => w.visMin))).padStart(6)} ${n0(avg(ws.map(w => w.alive))).padStart(6)} ${n0(avg(ws.map(w => w.kills))).padStart(9)} ${pct(u, k).padStart(7)} ${(avg(ws.map(w => w.lifeMed)) || 0).toFixed(1).padStart(5)} ${n0(avg(ws.map(w => w.dmg))).padStart(8)}`);
    }
  }
}

const forced = res.filter(r => r.mode === 'forced');
const T = (r) => r.startT;
const cell = (rs) => `${rs.filter(r => r.died).length}/${rs.length}:${n0(avg(rs.map(r => r.dmgPerMin)))}`;

// ---- singles: weapon × depth, "died/runs:dmg per min" ----
const singles = forced.filter(r => fam(r.scn.group) === 'single');
if (singles.length) {
  const Ts = [...new Set(singles.map(T))].sort((a, b) => a - b);
  console.log('\n== SINGLES (max level, alone) — died/runs:dmgTaken/min | vis | kills/min ==');
  console.log('weapon'.padEnd(18) + Ts.map(t => ('@' + t).padStart(12)).join('') + '   vis@all  kpm@all unseen');
  for (const [w, rs] of by(singles, r => r.scn.group.split('/')[1].split('@')[0]))
    console.log(w.padEnd(18) + Ts.map(t => cell(rs.filter(r => T(r) === t)).padStart(12)).join('') + `   ${n0(avg(rs.map(r => r.visAvg))).padStart(5)}  ${n0(avg(rs.map(r => r.killsPerMin))).padStart(6)} ${n0(avg(rs.map(r => r.unseenPct))).padStart(4)}%`);
}

// ---- pairs: rank by a power score ----
const pairs = forced.filter(r => fam(r.scn.group) === 'pair');
if (pairs.length) {
  console.log('\n== PAIRS (both max) ==');
  for (const [t, rs] of [...by(pairs, T)].sort((a, b) => a[0] - b[0])) {
    const g = [...by(rs, r => r.scn.group.split('/')[1].split('@')[0])].map(([k, v]) => ({
      k, died: v.filter(r => r.died).length / v.length, surv: avg(v.map(r => r.survived)), dmg: avg(v.map(r => r.dmgPerMin)), kpm: avg(v.map(r => r.killsPerMin)), vis: avg(v.map(r => r.visAvg)),
    }));
    g.sort((a, b) => (a.died - b.died) || (a.dmg - b.dmg));
    const show = (x) => `${x.k} (d${Math.round(x.died * 100)}% dmg${n0(x.dmg)} k${n0(x.kpm)} v${n0(x.vis)})`;
    console.log(`@${t}: died ${pct(rs.filter(r => r.died).length, rs.length)}, dmg/min avg ${n0(avg(rs.map(r => r.dmgPerMin)))}, vis ${n0(avg(rs.map(r => r.visAvg)))}, unseen ${n0(avg(rs.map(r => r.unseenPct)))}%`);
    console.log('  strongest: ' + g.slice(0, 5).map(show).join('; '));
    console.log('  weakest:   ' + g.slice(-5).map(show).join('; '));
  }
}

// ---- evolutions ----
const evos = forced.filter(r => fam(r.scn.group) === 'evo');
if (evos.length) {
  const Ts = [...new Set(evos.map(T))].sort((a, b) => a - b);
  console.log('\n== EVOLUTIONS (+companion, typical passives) — died/runs:dmg/min ==');
  console.log('kit'.padEnd(40) + Ts.map(t => ('@' + t).padStart(11)).join('') + '  kpm   vis');
  for (const [k, rs] of by(evos, r => r.scn.group.split('/')[1].split('@')[0]))
    console.log(k.slice(0, 40).padEnd(40) + Ts.map(t => cell(rs.filter(r => T(r) === t)).padStart(11)).join('') + `  ${n0(avg(rs.map(r => r.killsPerMin))).padStart(4)} ${n0(avg(rs.map(r => r.visAvg))).padStart(4)}`);
}

// ---- tank ----
const tank = forced.filter(r => fam(r.scn.group) === 'tank');
if (tank.length) {
  const Ts = [...new Set(tank.map(T))].sort((a, b) => a - b);
  console.log('\n== TANK (defensive stacks, 120s) — died/runs:survived s ==');
  console.log('kit/pilot'.padEnd(24) + Ts.map(t => ('@' + t).padStart(11)).join('') + '  dmg/m heal/m');
  for (const [k, rs] of by(tank, r => r.scn.group.split('/').slice(1, 3).join('/').split('@')[0]))
    console.log(k.padEnd(24) + Ts.map(t => { const v = rs.filter(r => T(r) === t); return `${v.filter(r => r.died).length}/${v.length}:${n0(avg(v.map(r => r.survived)))}`.padStart(11); }).join('') + `  ${n0(avg(rs.map(r => r.dmgPerMin))).padStart(5)} ${n0(avg(rs.map(r => r.healPerMin))).padStart(6)}`);
}

// ---- curve ----
const curve = forced.filter(r => fam(r.scn.group) === 'curve');
if (curve.length) {
  console.log('\n== CURVE (fixed build vs depth) — survived s / dmg per min / vis ==');
  for (const [b, rs] of by(curve, r => r.scn.group.split('/')[1].split('@')[0])) {
    const pts = [...by(rs, T)].sort((a, c) => a[0] - c[0]).map(([t, v]) => `${t / 60}m:${n0(avg(v.map(r => r.survived)))}/${n0(avg(v.map(r => r.dmgPerMin)))}/${n0(avg(v.map(r => r.visAvg)))}`);
    console.log(`  ${b.padEnd(6)} ${pts.join(' ')}`);
  }
}
{ // where the damage comes from
  const tot = {}; let sum = 0;
  for (const r of res) for (const [k, v] of Object.entries(r.srcDmg || {})) { tot[k] = (tot[k] || 0) + v; sum += v; }
  if (sum) console.log('\nDAMAGE SOURCES: ' + Object.entries(tot).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k} ${Math.round(100 * v / sum)}%`).join(', '));
  const lv = org.length ? org : [];
  if (lv.length) {
    const dt = {}; for (const r of lv.filter(r => r.died)) { const m = Math.floor(r.endT / 60); dt[m] = (dt[m] || 0) + 1; }
    console.log('ORGANIC DEATHS BY MINUTE: ' + Object.entries(dt).map(([m, c]) => `${m}m:${c}`).join(' '));
  }
}
console.log(`\nALL: ${res.length} runs, unseen kills avg ${n0(avg(res.map(r => r.unseenPct)))}%, enemy visible-life median ${(med(res.map(r => r.lifeMed)) || 0).toFixed(1)}s`);
