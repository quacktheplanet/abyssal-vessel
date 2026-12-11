# Write layered pixel stacks into the game: assets/stacks/px/<id>.png (columns = slices bottom -> top,
# rows = frames) and print the STACKS overrides the game needs (see PIXEL_STACKS in index.html).
import os, json, numpy as np
from slice import stack, save_png

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'stacks', 'px')
os.makedirs(OUT, exist_ok=True)
BLINK = [dict(t=0.0, model_kw={'open': 1.0}), dict(t=0.0, model_kw={'open': 0.45}), dict(t=0.0, model_kw={'open': 0.06})]
GAPE = [dict(t=k / 8, model_kw={'gape': 0.42 + 0.3 * np.sin(2 * np.pi * k / 8)}) for k in range(8)]
SETS = {  # game id: (model, cell, slices, scale, frames, extra)
    'vessel': ('vessel', 64, 20, 1.0, 4, dict(render_kw={'fall_lo': 1.0, 'light': (0.35, 0, 0.94)})),
    'small_eye': ('witness', 28, 10, 0.42, 3, dict(times=BLINK)),
    'eye_cluster': ('witness', 42, 14, 0.64, 3, dict(times=BLINK)),
    'anglerfish': ('ironjaw', 70, 13, 0.95, 8, {}),          # stand-in until the Lanternjaw model exists
    'leviathan': ('leviathan', 144, 26, 0.5, 8, dict(times=GAPE)),
}
man = {}
for gid, (model, cell, n, sc, fr, kw) in SETS.items():
    st = stack(model, cell, n, scale=sc, frames=fr, **kw)
    save_png(st, os.path.join(OUT, gid + '.png'))
    man[gid] = dict(src=f'assets/stacks/px/{gid}.png', r=cell // 2, slices=n, height=round(float(st['height']), 1))
    print(gid, man[gid], os.path.getsize(os.path.join(OUT, gid + '.png')) // 1024, 'KB', flush=True)
print(json.dumps(man))
