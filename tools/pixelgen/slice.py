# Slice a model into a LAYERED SPRITE STACK for the game's stack renderer (assets/README.md):
# one PNG, columns = slices bottom -> top, rows = animation frames, creature faces +x.
# The game draws the slices bottom-up, each a little higher on screen, which is what gives the 3D read.
import os, hashlib, json, numpy as np
from multiprocessing import Pool
from PIL import Image
from render import render
import creatures

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, 'out', 'cache'); os.makedirs(CACHE, exist_ok=True)


def zrange(name, scale, frames, mk):
    lo, hi = 1e9, -1e9
    for f in range(frames):
        P, R = getattr(creatures, name)(f / frames, lod=scale, **mk).arrays()[:2]
        lo = min(lo, (P[:, 2] - R).min()); hi = max(hi, (P[:, 2] + R).max())
    return lo, hi


def _frame(job):
    name, cell, scale, n, t, lo, hi, mk, ao_lo, rk = job
    m = getattr(creatures, name)(t, lod=scale, **dict(mk)); dh = (hi - lo) / n
    out = np.zeros((cell, cell * n, 4), np.uint8); em = np.zeros((cell, cell * n), bool)
    for i in range(n):
        s = render(m, cell, scale=scale, t=t, clip=(lo + i * dh, lo + (i + 1) * dh), clip_ao=ao_lo + (1 - ao_lo) * (i + 0.5) / n, outline=False, **dict(rk))
        out[:, i * cell:(i + 1) * cell] = s['rgba']; em[:, i * cell:(i + 1) * cell] = s['emis']
    return out, em


def stack(name, cell, n, scale=1.0, frames=8, model_kw=None, ao_lo=0.68, times=None, render_kw=None, zfloor=None):
    """-> dict(rgba [F, cell, n*cell, 4], emis, height (world px, bottom slice to top), n, cell)."""
    mk = model_kw or {}
    src = [os.path.getmtime(os.path.join(HERE, f)) for f in ('render.py', 'creatures.py', 'slice.py')]
    key = hashlib.md5(json.dumps([name, cell, n, scale, frames, mk, ao_lo, times, render_kw, zfloor, src], sort_keys=True, default=str).encode()).hexdigest()[:12]
    f = os.path.join(CACHE, f'stack_{name}_{key}.npz')
    lo, hi = zrange(name, scale, frames, mk)
    if zfloor is not None: lo = max(lo, zfloor)          # ignore what is buried below this height
    if os.path.exists(f):
        d = np.load(f); rgba, emis = d['rgba'], d['emis']
    else:
        ts = times or [k / frames for k in range(frames)]
        jobs = [(name, cell, scale, n, (t if not isinstance(t, dict) else t['t']), lo, hi, tuple({**mk, **(t.get('model_kw', {}) if isinstance(t, dict) else {})}.items()), ao_lo, tuple((render_kw or {}).items())) for t in ts]
        with Pool(4) as p: res = p.map(_frame, jobs)
        rgba = np.stack([r[0] for r in res]); emis = np.stack([r[1] for r in res])
        np.savez_compressed(f, rgba=rgba, emis=emis)
    return dict(rgba=rgba, emis=emis, height=(hi - lo) * scale * (n - 1) / n, n=n, cell=cell)


def save_png(st, path):
    F, c, w = st['rgba'].shape[:3]
    Image.fromarray(st['rgba'].reshape(F * c, w, 4)).save(path, optimize=True)


def draw_stack(canvas, st, frame, x, y, ang, tilt=0.18, up=3, cam=None, cam_d=1000.0, emis=None):
    """Composite a stack onto an RGB float canvas the way the game does: slice i sits i*dh above the play
    plane, is pushed away from the view centre `cam` by perspective and up the screen by `tilt`.
    `up` = device px per art px. Rotation is nearest-neighbour, as on a canvas with smoothing off."""
    n, c = st['n'], st['cell']; dh = st['height'] / (n - 1)
    H, W = canvas.shape[:2]
    cx, cy = cam if cam is not None else (x, y)
    co, si = np.cos(ang), np.sin(ang)
    for i in range(n):
        sl = st['rgba'][frame][:, i * c:(i + 1) * c]
        if not sl[..., 3].any(): continue
        h = i * dh; k = cam_d / (cam_d - h); s = up * k
        px, py = cx + (x - cx) * k, cy + (y - cy) * k - h * tilt * up
        R = int(np.ceil(c * s * 0.72)) + 2
        x0, y0 = int(round(px)) - R, int(round(py)) - R
        # output pixel (u, v) -> source (sx, sy): inverse rotate/scale about the cell centre
        a, b = co / s, si / s
        ox, oy = px - x0, py - y0
        coef = (a, b, c / 2 - a * ox - b * oy, -b, a, c / 2 + b * ox - a * oy)
        im = Image.fromarray(sl).transform((2 * R, 2 * R), Image.AFFINE, coef, Image.NEAREST)
        arr = np.asarray(im)
        X0, Y0, X1, Y1 = max(0, x0), max(0, y0), min(W, x0 + 2 * R), min(H, y0 + 2 * R)
        if X0 >= X1 or Y0 >= Y1: continue
        sub = arr[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0]; m = sub[..., 3] > 127
        canvas[Y0:Y1, X0:X1][m] = sub[..., :3][m]
        if emis is not None:
            e = np.asarray(Image.fromarray((st['emis'][frame][:, i * c:(i + 1) * c] * 255).astype(np.uint8)).transform((2 * R, 2 * R), Image.AFFINE, coef, Image.NEAREST)) > 127
            emis[Y0:Y1, X0:X1][m] = e[Y0 - y0:Y1 - y0, X0 - x0:X1 - x0][m]


if __name__ == '__main__':
    import sys
    name = sys.argv[1]; cell = int(sys.argv[2]); n = int(sys.argv[3]); scale = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
    st = stack(name, cell, n, scale=scale, frames=4)
    print(name, 'height', round(st['height'], 1), 'sheet', st['rgba'].shape)
    save_png(st, f'out/stack_{name}.png')
    BG = np.array([9, 16, 30.0]); T = [0.18, 0.55, 1.0]; A = [0.0, 0.8, 1.9, 3.5, 5.0]
    S = cell * 3 + 60
    cv = np.zeros((S * len(T), S * len(A), 3)) + BG
    for r, tl in enumerate(T):
        for q, a in enumerate(A):
            draw_stack(cv, st, 0, q * S + S / 2, r * S + S / 2 + 20, a, tilt=tl)
    Image.fromarray(cv.astype(np.uint8)).save(f'out/stack_{name}_turn.png')
