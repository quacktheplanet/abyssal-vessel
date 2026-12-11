# GIF 3: the camera test. The leviathan comes up from the deep head-first, straight at the vessel:
# eyes show first in the dark, the open maw is foreshortened toward the camera, then it levels out
# and swims. The same shot at three art-pixel densities, to show what the pixel budget buys on a boss.
#   python3 gif_rise.py
import os, subprocess, shutil, numpy as np
from PIL import Image, ImageDraw
from bake import bake
from render import blur, hash2, vnoise, smooth

WV, HV, FPS, UP = 200, 300, 12, 2            # world units per panel, output px per world unit
RISE, SWIM, CAMH = 30, 16, 320.0
YAW = np.pi / 2 + 0.18                       # head toward the vessel at the bottom of the view
FOG = np.array([6, 11, 26.0])
TIERS = [(0.5, 'A  half-res', '128 px boss'), (1.0, 'B  1:1', '256 px boss'), (2.0, 'C  double-res', '512 px boss')]


def rise_pose(k):
    q = k / (RISE - 1); e = q * q * (3 - 2 * q)
    depth = 620 * (1 - e) ** 1.5
    return dict(t=(k / SWIM) % 1, yaw=YAW, scale=CAMH / (CAMH + depth), model_kw={'gape': 1.0 - 0.75 * e ** 2},
                render_kw={'pitch': 1.25 * (1 - e) ** 0.9, 'cam_h': 420}), depth


def panel(PX):
    W, H = int(WV * PX), int(HV * PX)
    rise = bake('leviathan', 256, scale=PX, lod=PX, jobs=[rise_pose(k)[0] for k in range(RISE)])
    swim = bake('leviathan', 256, scale=PX, lod=PX, jobs=[dict(t=((RISE - 1) / SWIM + (k + 1) / SWIM) % 1, yaw=YAW, model_kw={'gape': 0.25}) for k in range(SWIM)])
    sub = bake('vessel', 64, scale=PX, lod=PX, render_kw={'fall_lo': 1.0, 'light': (0.35, 0, 0.94)}, jobs=[dict(t=k / 4, yaw=-np.pi / 2) for k in range(4)])
    yy, xx = np.mgrid[0:H, 0:W]
    subp = np.array([WV * 0.5, HV * 0.86]); ctr = np.array([WV * 0.5, HV * 0.5])
    frames = []
    NF = RISE + SWIM * 2 + 6
    for step in range(NF):
        tt = step / FPS
        cam_y = -tt * 7                                              # the vessel creeps forward (up the screen)
        by = yy / PX + cam_y * 0.3; bx = xx / PX
        n = vnoise(bx * 0.016, by * 0.016) * 0.65 + vnoise(bx * 0.05 + 9, by * 0.05) * 0.35
        bg = np.zeros((H, W, 3)) + np.array([4, 7, 15.0])
        bg[n > 0.56] = (7, 11, 23); bg[n > 0.64] = (10, 15, 30); bg[n > 0.72] = (13, 20, 38)
        dx, dy = xx / PX - subp[0], yy / PX - subp[1]; dist = np.hypot(dx, dy)
        dth = np.abs((np.arctan2(dy, dx) + np.pi / 2 + np.pi) % (2 * np.pi) - np.pi)
        L = np.maximum(np.clip(1.2 - dist / 110, 0, 1), np.clip(1.3 - dist / 300, 0, 1) * smooth(0.75, 0.3, dth))
        Lq = np.floor(L * 7 + 0.5) / 7
        bg += Lq[..., None] * np.array([4, 12, 18.0])
        for par, dens, br in ((0.55, 0.05, 50), (0.85, 0.045, 85), (1.25, 0.03, 130)):
            wx, wy = np.floor(xx / PX), np.floor(yy / PX + cam_y * par + tt * 3 * par)
            gx, gy = np.floor(wx / 7), np.floor(wy / 7)
            on = (hash2(gx + par * 31, gy) < dens) & (wx - gx * 7 == np.floor(hash2(gy, gx + 5) * 7)) & (wy - gy * 7 == np.floor(hash2(gx * 3 + 1, gy * 7) * 7))
            bg[on] += br * (0.2 + 0.8 * Lq[on])[:, None] * np.array([0.55, 0.8, 1.0]) * 0.6
        col = bg.copy(); em = np.zeros((H, W), bool); lit = np.zeros((H, W), bool)

        def blit(spr, e, x, y, fog=0.0, unlit=False):
            h, w = spr.shape[:2]
            x0, y0 = int(round(x * PX - w / 2)), int(round(y * PX - h / 2))
            sx0, sy0 = max(0, -x0), max(0, -y0); sx1, sy1 = min(w, W - x0), min(h, H - y0)
            if sx0 >= sx1 or sy0 >= sy1: return
            s = spr[sy0:sy1, sx0:sx1]; a = s[..., 3] > 127
            c = s[..., :3].astype(float); ee = e[sy0:sy1, sx0:sx1]
            R = (slice(y0 + sy0, y0 + sy1), slice(x0 + sx0, x0 + sx1))
            if not unlit:
                c = c * np.where(ee, 1.0, 0.42 + 0.75 * Lq[R])[..., None]
            if fog > 0:
                f = np.floor(fog * 8 + 0.5) / 8
                c = np.where(ee[..., None], c * (1 - f * 0.5) + FOG * f * 0.5, c * (1 - f * 0.95) + FOG * f * 0.95)
            col[R][a] = c[a]; em[R][a] = ee[a]

        if step < RISE:
            pose, depth = rise_pose(step); spr, e_ = rise[0][step], rise[1][step]; adv = 0.0
        else:
            depth = 0.0; k = (step - RISE) % SWIM; spr, e_ = swim[0][k], swim[1][k]; adv = (step - RISE) * 0.55
        sc = CAMH / (CAMH + depth)
        surf = np.array([WV * 0.5 - 6, HV * 0.36]) + np.array([np.cos(YAW), np.sin(YAW)]) * adv
        p = ctr + (surf - ctr) * sc
        blit(spr, e_, p[0], p[1], fog=min(1, depth / 560) ** 0.7)
        blit(sub[0][step % 4], sub[1][step % 4], subp[0], subp[1], unlit=True)
        g = blur(np.where(em[..., None], col, 0), 3.2 * PX) * 2.0
        m = g.max(2, keepdims=True); qg = np.floor(np.clip(m / 255, 0, 1) * 4 + 0.4) / 4
        out = col + np.where(m > 1, g / np.maximum(m, 1) * qg * 255, 0) * 0.5
        frames.append(Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).resize((WV * UP, HV * UP), Image.NEAREST))
    return frames


if __name__ == '__main__':
    cols = [panel(px) for px, _, _ in TIERS]
    PW, PH, PAD, TOP = WV * UP, HV * UP, 8, 34
    tmp = 'out/tmp_rise'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    for i in range(len(cols[0])):
        im = Image.new('RGB', (PAD + (PW + PAD) * len(cols), TOP + PH + PAD), (10, 10, 18)); d = ImageDraw.Draw(im)
        for j, (px, name, note) in enumerate(TIERS):
            x = PAD + j * (PW + PAD); im.paste(cols[j][i], (x, TOP))
            d.text((x + 2, 6), name, fill=(235, 235, 245)); d.text((x + 2, 19), note, fill=(150, 160, 190))
        im.save(f'{tmp}/f{i:03d}.png')
        if i in (4, 12, 20, 28, 40): im.save(f'out/rise_f{i}.png')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', f'{tmp}/f%03d.png', '-filter_complex',
                    '[0:v]split[a][b];[a]palettegen=max_colors=255:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', 'out/rise_tiers.gif'], check=True)
    print('saved', os.path.getsize('out/rise_tiers.gif') // 1024, 'KB')
