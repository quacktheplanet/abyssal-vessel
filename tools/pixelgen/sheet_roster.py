# Contact sheet of every creature as a layered stack: 4 headings at the game's lift, 3x size.
import sys, numpy as np
from PIL import Image, ImageDraw
from slice import stack, draw_stack
from export_stacks import SETS
UP, LIFT = 3, 0.6
names = sys.argv[1:] or list(SETS)
rows = []
for gid in names:
    model, cell, n, sc, fr, kw = SETS[gid]
    st = stack(model, cell, n, scale=sc, frames=fr, **kw)
    w = (cell + 14) * UP
    cv = np.zeros((int((cell + st['height'] * LIFT + 10) * UP), w * 5, 3)) + np.array([9, 16, 30.0])
    for q, a in enumerate((0, 0.9, 2.2, 3.6, 5.0)):
        draw_stack(cv, st, (q * 2) % st['rgba'].shape[0], q * w + w / 2, cv.shape[0] / 2 + st['height'] * LIFT * UP / 2, a, tilt=LIFT, up=UP)
    im = Image.fromarray(cv.astype(np.uint8)); ImageDraw.Draw(im).text((6, 4), f"{gid}  {cell}px  {n} slices  h {st['height']:.0f}", fill=(200, 210, 230))
    rows.append(im)
W = max(r.width for r in rows); out = Image.new('RGB', (W, sum(r.height for r in rows)), (9, 16, 30)); y = 0
for r in rows: out.paste(r, (0, y)); y += r.height
out.save('out/roster.png'); print(out.size)
