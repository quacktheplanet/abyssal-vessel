# GIF 2: a mock of the game at one art-pixel density. The vessel's lamp lights the swarm,
# eyes glow in the dark, and the leviathan rises from the deep head-first.
#   python3 gif_scene.py [PX=1] [out name]
import sys, numpy as np
from PIL import Image
from bake import bake
from render import blur, hash2, vnoise, smooth

PX = float(sys.argv[1]) if len(sys.argv) > 1 else 1.0
NAME = sys.argv[2] if len(sys.argv) > 2 else f'scene_px{PX:g}'
WV, HV, FPS, NF = 330, 450, 12, 100
W, H = int(WV * PX), int(HV * PX)
OUT = (660, 900)
rng = np.random.default_rng(7)
LOD = {0.5: 0.5, 1.0: 1.0, 2.0: 2.0}[PX]

SHARK_D, WIT_D, SUB_D = 24, 16, 32
shark = bake('ironjaw', 72, scale=PX, lod=LOD, dirs=SHARK_D, frames=8)
wit = bake('witness', 64, scale=PX, lod=LOD, dirs=WIT_D, frames=8)
sub = bake('vessel', 64, scale=PX, lod=LOD, dirs=SUB_D, frames=4, render_kw={'fall_lo': 1.0, 'light': (0.35, 0, 0.94)})
# leviathan: a baked rise (pitch + scale + jaw) and a level swim loop, both facing +x; rotated at run time
RISE = 22; CAMH = 320.0
def rise_pose(k):
    q = k / (RISE - 1); e = q * q * (3 - 2 * q)
    depth = 560 * (1 - e) ** 1.6
    return dict(t=(k * 0.07) % 1, scale=CAMH / (CAMH + depth), model_kw={'gape': 1.0 - 0.75 * e ** 2},
                render_kw={'pitch': 1.2 * (1 - e) ** 0.9, 'cam_h': 420}), depth
lev_rise = bake('leviathan', 256, scale=PX, lod=LOD, jobs=[rise_pose(k)[0] for k in range(RISE)])
lev_swim = bake('leviathan', 256, scale=PX, lod=LOD, jobs=[dict(t=((RISE - 1) * 0.07 + k / 14) % 1, model_kw={'gape': 0.25}) for k in range(14)])
print('baked')

FOG = np.array([6, 11, 26.0])


def blit(col, em, mask, spr, e, x, y, fog=0.0, unlit=None, ul=False):
    h, w = spr.shape[:2]
    x0, y0 = int(round(x - w / 2)), int(round(y - h / 2))
    sx0, sy0 = max(0, -x0), max(0, -y0); sx1, sy1 = min(w, W - x0), min(h, H - y0)
    if sx0 >= sx1 or sy0 >= sy1: return
    s = spr[sy0:sy1, sx0:sx1]; a = s[..., 3] > 127
    c = s[..., :3].astype(float); ee = e[sy0:sy1, sx0:sx1]
    if fog > 0:
        f = np.floor(fog * 7 + 0.5) / 7
        c = np.where(ee[..., None], c * (1 - f * 0.45) + FOG * f * 0.45, c * (1 - f * 0.93) + FOG * f * 0.93)
    R = (slice(y0 + sy0, y0 + sy1), slice(x0 + sx0, x0 + sx1))
    col[R][a] = c[a]; em[R][a] = ee[a]; mask[R][a] = True
    if unlit is not None: unlit[R][a] = ul


def rot_nearest(rgba, emis, ang):
    im = Image.fromarray(rgba).rotate(-np.degrees(ang), Image.NEAREST)
    e = Image.fromarray((emis * 255).astype(np.uint8)).rotate(-np.degrees(ang), Image.NEAREST)
    return np.asarray(im), np.asarray(e) > 127


# ---------------- simulate
NS, NW = 20, 8
sp_ = np.zeros(2); sh_ = 0.0
a = rng.uniform(0, 2 * np.pi, NS); d = rng.uniform(150, 330, NS)
P = np.stack([np.cos(a) * d, np.sin(a) * d], 1); V = np.zeros((NS, 2)); PH = rng.uniform(0, 1, NS); ORB = rng.choice([-1, 1], NS); RK = rng.uniform(58, 135, NS)[:, None]
a = rng.uniform(0, 2 * np.pi, NW); d = rng.uniform(120, 260, NW)
Q = np.stack([np.cos(a) * d, np.sin(a) * d], 1); QH = rng.uniform(0, 2 * np.pi, NW); QP = rng.uniform(0, 1, NW)
frames = []
dt = 1 / FPS
yy, xx = np.mgrid[0:H, 0:W]
for step in range(-90, NF):
    tt = step * dt
    sh_ = 0.2 * np.sin(tt * 0.5) + 0.25 - 1.15 * smooth(2.0, 4.2, tt)
    sv = np.array([np.cos(sh_), np.sin(sh_)]) * 9; sp_ = sp_ + sv * dt
    rel = sp_ - P; dist = np.linalg.norm(rel, axis=1, keepdims=True); to = rel / dist
    tang = np.stack([-to[:, 1], to[:, 0]], 1) * ORB[:, None]
    want = np.where(dist > RK + 25, to * 0.95 + tang * 0.3, np.where(dist < RK - 18, -to * 0.8 + tang * 0.6, tang + to * 0.1))
    dd = P[:, None] - P[None]; dn = np.linalg.norm(dd, axis=2) + np.eye(NS) * 1e3
    sep = (dd / dn[..., None] * np.clip(1 - dn / 34, 0, 1)[..., None]).sum(1)
    want = want + sep * 2.2; want /= np.linalg.norm(want, axis=1, keepdims=True) + 1e-6
    V += (want * 52 - V) * min(1, 2.6 * dt); P += V * dt
    PH = (PH + dt * (0.9 + np.linalg.norm(V, axis=1) / 60)) % 1
    relq = sp_ - Q; dq = np.linalg.norm(relq, axis=1, keepdims=True)
    Q += relq / dq * np.where(dq > 78, 15, -4) * dt; QH = np.arctan2(relq[:, 1], relq[:, 0]); QP = (QP + dt * 0.7) % 1
    if step < 0: continue
    cam = sp_ - np.array([WV * 0.5, HV * 0.58])
    S = lambda p: (p - cam) * PX
    # ---- background: far rock (slow parallax), marine snow on three layers
    bx, by = (xx / PX + cam[0] * 0.3), (yy / PX + cam[1] * 0.3)
    n = vnoise(bx * 0.016, by * 0.016) * 0.65 + vnoise(bx * 0.05 + 9, by * 0.05) * 0.35
    bg = np.zeros((H, W, 3)) + np.array([4, 7, 15.0])
    bg[n > 0.56] = (7, 11, 23); bg[n > 0.64] = (10, 15, 30); bg[n > 0.72] = (13, 20, 38)
    # ---- light from the vessel: a pool around it and a cone ahead, in bands
    c = S(sp_); dx, dy = (xx - c[0]) / PX, (yy - c[1]) / PX; dist_ = np.hypot(dx, dy)
    dth = np.abs((np.arctan2(dy, dx) - sh_ + np.pi) % (2 * np.pi) - np.pi)
    L = np.maximum(np.clip(1.2 - dist_ / 150, 0, 1), np.clip(1.3 - dist_ / 310, 0, 1) * smooth(0.7, 0.28, dth))
    Lq = np.floor(L * 7 + 0.5 * hash2(xx // 1 + step * 0, yy // 1) * 0.0 + 0.5) / 7
    Lf = 0.2 + 1.05 * Lq
    bg += Lq[..., None] * np.array([4, 12, 18.0])
    for par, dens, br in ((0.55, 0.05, 50), (0.85, 0.045, 85), (1.25, 0.03, 130)):
        wx, wy = np.floor(xx / PX + cam[0] * par), np.floor(yy / PX + cam[1] * par + tt * 3 * par)
        gx, gy = np.floor(wx / 7), np.floor(wy / 7)
        on = (hash2(gx + par * 31, gy) < dens) & (wx - gx * 7 == np.floor(hash2(gy, gx + 5) * 7)) & (wy - gy * 7 == np.floor(hash2(gx * 3 + 1, gy * 7) * 7))
        bg[on] += br * (0.2 + 0.8 * Lq[on])[:, None] * np.array([0.55, 0.8, 1.0]) * 0.6
    col = bg.copy(); em = np.zeros((H, W), bool); mask = np.zeros((H, W), bool); unlit = np.zeros((H, W), bool)
    # ---- leviathan
    lt = step - 26
    lev = None
    if lt >= 0:
        k = min(RISE - 1, int(lt * 0.62))
        q = min(1.0, lt * 0.62 / (RISE - 1))
        yaw = 2.5 + 0.75 * smooth(0.9, 2.4, lt * 0.62 / (RISE - 1))
        if k < RISE - 1:
            pose, depth = rise_pose(k); spr, e_ = lev_rise[0][k], lev_rise[1][k]
        else:
            depth = 0; f = int((lt * 0.62 - (RISE - 1)) * 1.6) % 14; spr, e_ = lev_swim[0][f], lev_swim[1][f]
        swim = max(0.0, lt * 0.62 / (RISE - 1) - 0.8)
        wp = sp_ + np.array([150, -130]) * (1 - smooth(0, 1, q)) + np.array([92, -138]) + np.array([np.cos(yaw), np.sin(yaw)]) * swim * 150
        sc = CAMH / (CAMH + depth)
        scr = S(sp_) + (S(wp) - S(sp_)) * sc                     # deeper = drawn nearer the centre of view
        spr, e_ = rot_nearest(spr, e_, yaw)
        lev = (spr, e_, scr, depth)
        if depth > 30: blit(col, em, mask, spr, e_, scr[0], scr[1], fog=min(1, depth / 520) ** 0.75)
    # ---- swarm, back to front
    items = [(Q[i][1], 'w', i) for i in range(NW)] + [(P[i][1], 's', i) for i in range(NS)] + [(sp_[1], 'v', 0)]
    if lev and lev[3] <= 30: items.append((lev[2][1] / PX + cam[1], 'L', 0))
    for _, kind, i in sorted(items):
        if kind == 's':
            ang = np.arctan2(V[i][1], V[i][0]); d_ = int(round(ang / (2 * np.pi) * SHARK_D)) % SHARK_D
            p = S(P[i]); blit(col, em, mask, shark[0][d_, int(PH[i] * 8) % 8], shark[1][d_, int(PH[i] * 8) % 8], p[0], p[1])
        elif kind == 'w':
            d_ = int(round(QH[i] / (2 * np.pi) * WIT_D)) % WIT_D
            p = S(Q[i]); blit(col, em, mask, wit[0][d_, int(QP[i] * 8) % 8], wit[1][d_, int(QP[i] * 8) % 8], p[0], p[1])
        elif kind == 'v':
            d_ = int(round(sh_ / (2 * np.pi) * SUB_D)) % SUB_D
            p = S(sp_); blit(col, em, mask, sub[0][d_, step % 4], sub[1][d_, step % 4], p[0], p[1], unlit=unlit, ul=True)
        else:
            blit(col, em, mask, lev[0], lev[1], lev[2][0], lev[2][1])
    lit = col * np.where(em | unlit, 1.0, Lf)[..., None]
    out = np.where(mask[..., None], lit, col)
    g = blur(np.where(em[..., None], col, 0), 3.2 * PX) * 2.0
    m = g.max(2, keepdims=True); qg = np.floor(np.clip(m / 255, 0, 1) * 4 + 0.4) / 4
    out = out + np.where(m > 1, g / np.maximum(m, 1) * qg * 255, 0) * 0.5
    ph = (tt % 2.6) / 1.0                                             # sonar ping
    if ph < 1:
        ring = np.abs(dist_ - ph * 150) < 0.8 / min(PX, 1)
        out[ring] += np.array([70, 190, 230.0]) * (1 - ph) ** 1.2
    frames.append(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize(OUT, Image.NEAREST))
    if step % 20 == 0: print(step, flush=True)
import os, subprocess, shutil
tmp = f'out/tmp_{NAME}'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
for i, f in enumerate(frames): f.save(f'{tmp}/f{i:03d}.png')
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', f'{tmp}/f%03d.png', '-filter_complex',
                '[0:v]split[a][b];[a]palettegen=max_colors=255:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', f'out/{NAME}.gif'], check=True)
for i in (10, 42, 52, 70): frames[i].save(f'out/{NAME}_f{i}.png')
print('saved', os.path.getsize(f'out/{NAME}.gif') // 1024, 'KB')
