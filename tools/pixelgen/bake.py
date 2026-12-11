# Bake sprite sets (frames x facings) from the models, cached on disk.
import os, hashlib, json, numpy as np
from multiprocessing import Pool
from render import render
import creatures

CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out', 'cache')
os.makedirs(CACHE, exist_ok=True)


def _one(job):
    name, size, scale, lod, yaw, t, pixel, ss, mk, rk = job
    spr = render(getattr(creatures, name)(t, lod=lod, **dict(mk)), size, scale=scale, yaw=yaw, t=t, pixel=pixel, ss=ss, **dict(rk))
    return spr['rgba'], spr['emis']


def bake(name, size, scale=1.0, lod=1.0, dirs=1, frames=8, pixel=True, ss=3, model_kw=None, render_kw=None, jobs=None, procs=4):
    """Returns (rgba[dirs, frames, H, W, 4] uint8, emis[dirs, frames, H, W] bool). `jobs` overrides the
    (dir, frame) grid with an explicit list of dicts {t, yaw, model_kw, render_kw} -> shape [len(jobs), ...]."""
    key = hashlib.md5(json.dumps([name, size, scale, lod, dirs, frames, pixel, ss, model_kw, render_kw, jobs,
                                  os.path.getmtime(creatures.__file__), os.path.getmtime(render.__code__.co_filename)], sort_keys=True, default=str).encode()).hexdigest()[:12]
    f = os.path.join(CACHE, f'{name}_{key}.npz')
    if os.path.exists(f):
        d = np.load(f); return d['rgba'], d['emis']
    px = int(round(size * scale))
    if jobs is None:
        js = [(name, px, scale, lod, 2 * np.pi * d / dirs, fr / frames, pixel, ss, tuple((model_kw or {}).items()), tuple((render_kw or {}).items()))
              for d in range(dirs) for fr in range(frames)]
    else:
        js = [(name, px, scale * j.get('scale', 1), lod, j.get('yaw', 0), j['t'], pixel, ss, tuple({**(model_kw or {}), **j.get('model_kw', {})}.items()),
               tuple({**(render_kw or {}), **j.get('render_kw', {})}.items())) for j in jobs]
    with Pool(procs) as p:
        res = p.map(_one, js, chunksize=4)
    rgba = np.stack([r[0] for r in res]); emis = np.stack([r[1] for r in res])
    if jobs is None:
        rgba = rgba.reshape(dirs, frames, px, px, 4); emis = emis.reshape(dirs, frames, px, px)
    np.savez_compressed(f, rgba=rgba, emis=emis)
    return rgba, emis
