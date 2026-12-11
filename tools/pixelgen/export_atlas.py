# Export sprite atlases for the browser stress test (stress/index.html), one set per pixel density.
#   body atlas: rows = facings, cols = frames, hard alpha
#   glow atlas: the self-lit pixels plus a banded halo, drawn additively after the lamp pass
import os, json, numpy as np
from PIL import Image
from bake import bake
from render import glow_of
import gif_rise as GR

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'stress', 'atlas')
TIERS = {'a': 0.5, 'b': 1.0, 'c': 2.0}


def glow_rgba(rgba, emis, px):
    gl = glow_of(dict(rgba=rgba, emis=emis), radius=3.0 * px, steps=3) * 0.5
    g = np.maximum(gl, np.where(emis[..., None], rgba[..., :3].astype(float), 0))
    m = np.clip(g.max(2), 0, 255)
    out = np.zeros(rgba.shape, np.uint8)
    out[..., :3] = np.clip(g / np.maximum(m, 1)[..., None] * 255, 0, 255)
    out[..., 3] = m
    return out


def sheet(rgba, emis, px, cols):
    """rgba [n, H, W, 4] -> (body sheet, glow sheet) with `cols` columns."""
    n, h, w = rgba.shape[:3]; rows = -(-n // cols)
    body = np.zeros((rows * h, cols * w, 4), np.uint8); glow = body.copy()
    for i in range(n):
        r, c = divmod(i, cols)
        body[r * h:(r + 1) * h, c * w:(c + 1) * w] = rgba[i]
        glow[r * h:(r + 1) * h, c * w:(c + 1) * w] = glow_rgba(rgba[i], emis[i], px)
    return body, glow


man = {}
for key, px in TIERS.items():
    d = os.path.join(OUT, key); os.makedirs(d, exist_ok=True)
    sets = {}
    sh = bake('ironjaw', 72, scale=px, lod=px, dirs=24, frames=8)
    wi = bake('witness', 64, scale=px, lod=px, dirs=16, frames=8)
    su = bake('vessel', 64, scale=px, lod=px, dirs=32, frames=4, render_kw={'fall_lo': 1.0, 'light': (0.35, 0, 0.94)})
    rise = bake('leviathan', 256, scale=px, lod=px, jobs=[GR.rise_pose(k)[0] for k in range(GR.RISE)])
    swim = bake('leviathan', 256, scale=px, lod=px, jobs=[dict(t=((GR.RISE - 1) / GR.SWIM + (k + 1) / GR.SWIM) % 1, yaw=GR.YAW, model_kw={'gape': 0.25}) for k in range(GR.SWIM)])
    for name, (rgba, emis), cols in (('shark', sh, 8), ('wit', wi, 8), ('sub', su, 4)):
        h, w = rgba.shape[2:4]
        sets[name] = (rgba.reshape(-1, h, w, 4), emis.reshape(-1, h, w), cols)
    sets['rise'] = (rise[0][::2], rise[1][::2], 5)
    sets['swim'] = (swim[0], swim[1], 4)
    tot = 0
    for name, (rgba, emis, cols) in sets.items():
        body, glow = sheet(rgba, emis, px, cols)
        Image.fromarray(body).save(os.path.join(d, name + '.png'), optimize=True)
        Image.fromarray(glow).save(os.path.join(d, name + '_g.png'), optimize=True)
        tot += body.shape[0] * body.shape[1] * 8
        man.setdefault(key, {})[name] = dict(cell=rgba.shape[1], cols=cols, n=len(rgba))
    man[key]['mem_mb'] = round(tot / 2 ** 20, 1)
    print(key, 'texture memory', man[key]['mem_mb'], 'MB')
json.dump(man, open(os.path.join(OUT, 'manifest.json'), 'w'))
print(json.dumps(man))
