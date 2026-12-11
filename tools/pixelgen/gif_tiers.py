# GIF 1: the same two creatures at four levels of detail, same size on screen.
import numpy as np, sys
from PIL import Image, ImageDraw, ImageFont
from bake import bake
from render import glow_of

BG = np.array([5, 8, 16.0]); FR = 12; DISP = 4


def font(sz):
    for p in ('/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSansMono-Bold.ttf'):
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default(sz)


def tile(rgba, emis, disp_px, pixel):
    spr = dict(rgba=rgba, emis=emis); h, w = rgba.shape[:2]
    a = rgba[..., 3:4] / 255.0
    out = BG * (1 - a) + rgba[..., :3] * a
    out = np.clip(out + glow_of(spr, radius=max(1.5, 3.0 * w / 72), steps=3 if pixel else 0) * 0.5, 0, 255)
    return Image.fromarray(out.astype(np.uint8)).resize((disp_px, disp_px), Image.NEAREST if pixel else Image.LANCZOS)


TIERS = [  # label, note, scale, lod, pixel, ss
    ('A  CHUNKY', 'half-res', 0.5, 0.5, True, 3),
    ('B  HI-BIT', '1:1', 1.0, 1.0, True, 3),
    ('C  FINE PIXEL', 'double-res', 2.0, 2.0, True, 3),
    ('D  PAINTED', 'smooth', 3.0, 3.0, False, 2),
]
rows = []
for label, note, sc, lod, pix, ss in TIERS:
    sh = bake('ironjaw', 72, scale=sc, lod=lod, frames=FR, pixel=pix, ss=ss)
    wi = bake('witness', 64, scale=sc, lod=lod, frames=FR, pixel=pix, ss=ss)
    rows.append((label, note, sh, wi, pix, sc))
W, RH = 72 * DISP + 64 * DISP, 64 * DISP + 34
frames = []
f1, f2 = font(20), font(14)
for fr in range(FR):
    im = Image.new('RGB', (W, RH * len(rows)), tuple(BG.astype(int)))
    d = ImageDraw.Draw(im)
    for i, (label, note, sh, wi, pix, sc) in enumerate(rows):
        y = i * RH
        im.paste(tile(sh[0][0, fr], sh[1][0, fr], 72 * DISP, pix).crop((0, 16, 72 * DISP, 16 + 64 * DISP)), (0, y + 30))
        im.paste(tile(wi[0][0, fr], wi[1][0, fr], 64 * DISP, pix), (72 * DISP, y + 30))
        d.text((10, y + 8), label, fill=(160, 230, 255), font=f1)
        d.text((10 + d.textlength(label, font=f1) + 14, y + 12), f'{note} · shark sprite {int(72 * sc)} px', fill=(120, 140, 170), font=f2)
        if i: d.line((0, y, W, y), fill=(24, 32, 52))
    frames.append(im)
ref = Image.new('RGB', (W, RH * len(rows) * 2)); ref.paste(frames[0], (0, 0)); ref.paste(frames[FR // 2], (0, RH * len(rows)))
pal = ref.quantize(255, method=Image.MEDIANCUT, dither=Image.NONE)
out = [f.quantize(palette=pal, dither=Image.NONE) for f in frames]
out[0].save('out/style_tiers.gif', save_all=True, append_images=out[1:], duration=100, loop=0, optimize=False)
frames[0].save('out/style_tiers_f0.png')
print('ok', frames[0].size)
