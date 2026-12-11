# GIF 4: the LAYERED technique. Each creature is a pile of flat slices; drawing them bottom-up, each a
# little higher on the screen, gives the 3D read. Columns = how far each layer is lifted (the tilt).
import os, subprocess, shutil, sys, numpy as np
from PIL import Image, ImageDraw
from slice import stack, draw_stack, save_png

UP, NF, FPS = 2, 48, 12
BG = np.array([9, 16, 30.0])
TILTS = [(0.18, 'in the game now', 'lift 0.18'), (0.55, 'stronger', 'lift 0.55'), (1.0, 'classic sprite stack', 'lift 1.0')]
ROWS = [  # name, cell, slices, scale, frames, kwargs, row height (world px)
    ('vessel', 64, 20, 1.0, 4, dict(render_kw={'fall_lo': 1.0, 'light': (0.35, 0, 0.94)}), 84),
    ('ironjaw', 72, 14, 1.0, 8, {}, 92),
    ('witness', 64, 20, 1.0, 8, {}, 92),
    ('leviathan', 176, 30, 0.62, 8, dict(model_kw={'gape': 0.5}), 200),
]
if __name__ == '__main__':
    sts = []
    for name, cell, n, sc, fr, kw, rh in ROWS:
        st = stack(name, cell, n, scale=sc, frames=fr, **kw); sts.append(st)
        save_png(st, f'out/stack_{name}.png'); print(name, 'slices', n, 'height', round(st['height'], 1), flush=True)
    CW = 176 + 24; TOP = 30
    W = CW * len(TILTS) * UP; H = (sum(r[6] for r in ROWS)) * UP + TOP
    tmp = 'out/tmp_stack'; shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    for f in range(NF):
        cv = np.zeros((H, W, 3)) + BG
        ang = 2 * np.pi * f / NF
        y = TOP
        for (name, cell, n, sc, fr, kw, rh), st in zip(ROWS, sts):
            for c, (tl, _, _) in enumerate(TILTS):
                draw_stack(cv, st, (f * fr * 2 // NF) % fr if name != 'vessel' else f % fr, (c + 0.5) * CW * UP, y + (rh * 0.5 + st['height'] * tl * 0.5) * UP, ang, tilt=tl, up=UP)
            y += rh * UP
        im = Image.fromarray(cv.astype(np.uint8)); d = ImageDraw.Draw(im)
        for c, (tl, a, b) in enumerate(TILTS):
            d.text((c * CW * UP + 8, 4), a, fill=(235, 235, 245)); d.text((c * CW * UP + 8, 16), b, fill=(150, 160, 190))
            if c: d.line((c * CW * UP, 0, c * CW * UP, H), fill=(24, 34, 56))
        im.save(f'{tmp}/f{f:03d}.png')
        if f in (5, 17): im.save(f'out/stack_turn_f{f}.png')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', str(FPS), '-i', f'{tmp}/f%03d.png', '-filter_complex',
                    '[0:v]split[a][b];[a]palettegen=max_colors=255:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', 'out/stack_turn.gif'], check=True)
    print('saved', os.path.getsize('out/stack_turn.gif') // 1024, 'KB')
