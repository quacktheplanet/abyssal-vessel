// One balance-lab scenario: boots a fresh headless game, sets it up, lets a bot
// pilot play, and measures what a player would feel. See test/lab.mjs.
//
// Scenario fields:
//   id        label
//   mode      'organic' — a real run from the start (levels, chests, evolutions)
//             'forced'  — jump to depth `startT` with a fixed `loadout`, no level-ups
//   stage     stage index (forced runs never auto-clear)
//   seed      Math.random seed (reproducible)
//   dur       seconds to play (organic: until clear/death if omitted; a clear is the
//             whole round trip: floor, boss, Trench Heart, ascent, breach)
//   startT    forced: game time (= depth) to start at
//   pilot     'kite' | 'still' | 'circle'
//   plan      organic: { start, pair:[a,b], passives:[...], artifacts:[...] }
//   loadout   forced: { weapons:[[id,lvl],...], passives:{id:lvl}, artifacts:[id...] }
//   win       metric window length in seconds (default 30)
import { createEnv } from '../mock-env.mjs';
import { steer, pickUpgrade } from './pilot.mjs';

export const VIEW = { width: 390, height: 844 }; // phone portrait, the main target

function seedRandom(n) {
  let s = (n * 9301 + 49297) % 2147483647; if (s <= 0) s += 2147483646;
  Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
}
const median = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
const r1 = (v) => v == null ? null : Math.round(v * 10) / 10;

export function runScenario(script, scn) {
  seedRandom(scn.seed || 1);
  const env = createEnv(script, { ...VIEW, noRender: true, tune: scn.tune });
  const av = env.av, G = av.G;
  const forced = scn.mode === 'forced';
  const plan = scn.plan || {};
  av.OPTIONS.surfaceIntro = !forced && scn.intro !== false;
  av.OPTIONS.screenShake = false;
  if (!forced) av.OPTIONS.startWeapon = plan.start || (plan.pair && plan.pair[0]) || 'sonar_pulse';
  G.stageIdx = scn.stage || 0;
  av.startGame(); env.frame();
  const st = av.activeStage();
  const origClear = st.clearTime;
  if (forced) st.clearTime = 1e9; // never auto-clear a forced probe
  const p = G.player;
  if (forced) {
    G.t = scn.startT || 0;
    const lo = scn.loadout || {};
    p.weapons = (lo.weapons || [['sonar_pulse', 1]]).map(([id, lvl]) => ({ id, lvl, cd: Math.random() }));
    for (const [pid, lvl] of Object.entries(lo.passives || {})) {
      for (let l = 1; l <= lvl; l++) av.PASSIVES[pid].apply(p, l);
      p.passives[pid] = lvl;
    }
    for (const id of lo.artifacts || []) { av.ARTIFACTS[id].apply(p); p.artifacts.push({ id }); }
    p.hp = p.maxHp;
    p.level = lo.level || 20; p.xpToNext = 1e15; // fixed build: no level-ups
    G.chestT = -1e9;
  }
  const t0 = G.t, W = VIEW.width, H = VIEW.height;
  const dur = scn.dur || (forced ? 75 : origClear + 300); // room for the boss fight and the ascent
  const winLen = scn.win || 30;
  const warm = forced ? Math.min(15, dur / 4) : 0;

  const windows = [];
  let w = null;
  const newWin = (t) => ({ t: Math.round(t), lvl: p.level, nW: p.weapons.length, frames: 0, alive: 0, vis: 0, visMin: 1e9, kills: 0, unseen: 0, life: [], dmg: 0, hits: 0, heal: 0, hpMin: 1e9 });
  let lastHp = p.hp, lvls = 0, evoAt = null, frames = 0;
  const srcDmg = {};
  const all = { kills: 0, unseen: 0, life: [], dmg: 0, hits: 0, heal: 0, vis: 0, alive: 0, frames: 0, visMin: 1e9 };

  const limit = Math.ceil(dur * 60) + 600;
  for (let f = 0; f < limit; f++) {
    if (G.state === 'play') steer(av, scn.pilot || 'kite');
    env.frame();
    if (G.state === 'levelup') { pickUpgrade(env, av, plan.pair || plan.passives ? plan : null); lvls++; env.frame(); }
    if (G.state === 'artifact') {
      const c = env.getEl('artifact-cards').children;
      let pick = c[0];
      if (plan.artifacts) for (const want of plan.artifacts) { const m = c.find(x => x._artifact === want); if (m) { pick = m; break; } }
      if (pick) pick._fire('click');
      env.frame();
    }
    if (G.state !== 'play' && G.state !== 'levelup' && G.state !== 'artifact') break;
    if (evoAt === null && p.weapons.some(x => av.WEAPONS[x.id].evolution)) evoAt = G.t;
    const el = G.t - t0;
    if (el >= dur) break;
    const measuring = el >= warm;
    if (measuring && (!w || G.t - w.t >= winLen)) { w = newWin(G.t); windows.push(w); }

    // --- per-frame measurement ---
    let alive = 0, vis = 0;
    const cx = G.cam.x, cy = G.cam.y;
    for (const e of G.enemies) {
      const L = e._lab || (e._lab = { seen: null, done: false });
      if (!e.dying) {
        alive++;
        if (Math.abs(e.x - cx) < W / 2 && Math.abs(e.y - cy) < H / 2) {
          vis++;
          if (L.seen === null) L.seen = G.t;
        }
      } else if (!L.done) {
        L.done = true;
        if (!e.leashed && measuring) {
          all.kills++; w.kills++;
          if (L.seen === null) { all.unseen++; w.unseen++; }
          else { all.life.push(G.t - L.seen); w.life.push(G.t - L.seen); }
        }
      }
    }
    if (p.hp < lastHp) {
      const d = lastHp - p.hp;
      if (measuring) { all.dmg += d; all.hits++; w.dmg += d; w.hits++; }
      // attribute the hit: an enemy shot next to the hull, else the nearest creature
      let src = '?', bd = 1e9;
      for (const b of G.enemyProjectiles) { const dd = Math.hypot(b.x - p.x, b.y - p.y); if (dd < 40 && dd < bd) { bd = dd; src = 'shot'; } }
      if (src === '?') for (const e of G.enemies) { if (e.dying) continue; const dd = Math.hypot(e.x - p.x, e.y - p.y) - e.radius; if (dd < bd) { bd = dd; src = e.type + (e.lungeT > 0 ? '(lunge)' : '') + (e.boss ? '(boss)' : ''); } }
      srcDmg[src] = (srcDmg[src] || 0) + d;
    }
    else if (p.hp > lastHp && measuring) { all.heal += p.hp - lastHp; w.heal += p.hp - lastHp; }
    lastHp = p.hp;
    if (measuring) {
      w.frames++; w.alive += alive; w.vis += vis; w.visMin = Math.min(w.visMin, vis); w.hpMin = Math.min(w.hpMin, p.hp);
      all.frames++; all.alive += alive; all.vis += vis; all.visMin = Math.min(all.visMin, vis);
    }
    frames++;
  }
  const mins = Math.max(1e-6, all.frames / 60 / 60);
  return {
    id: scn.id, mode: scn.mode, startT: t0, stage: scn.stage || 0,
    died: G.state === 'over', cleared: G.state === 'cleared',
    survived: r1(G.t - t0), endT: r1(G.t), level: p.level, lvls,
    phase: G.phase, floorAt: r1(G.floorAt), bossDownAt: r1(G.bossDownAt), ascentAt: r1(G.ascentAt),
    evoAt: r1(evoAt), weapons: p.weapons.map(x => x.id + ':' + x.lvl), passives: p.passives, artifacts: p.artifacts.map(a => a.id),
    kills: all.kills, unseenPct: all.kills ? Math.round(100 * all.unseen / all.kills) : 0,
    lifeMed: r1(median(all.life)), visAvg: r1(all.vis / Math.max(1, all.frames)), visMin: all.visMin === 1e9 ? 0 : all.visMin,
    aliveAvg: r1(all.alive / Math.max(1, all.frames)),
    dmgPerMin: Math.round(all.dmg / mins), healPerMin: Math.round(all.heal / mins), hitsPerMin: r1(all.hits / mins),
    killsPerMin: Math.round(all.kills / mins), maxHp: Math.round(p.maxHp), srcDmg,
    windows: windows.map(x => ({
      t: x.t, lvl: x.lvl, nW: x.nW, vis: r1(x.vis / Math.max(1, x.frames)), visMin: x.visMin === 1e9 ? 0 : x.visMin, alive: r1(x.alive / Math.max(1, x.frames)),
      kills: x.kills, unseen: x.unseen, lifeMed: r1(median(x.life)), dmg: Math.round(x.dmg), hits: x.hits, heal: Math.round(x.heal), hpMin: Math.round(x.hpMin),
    })),
  };
}
