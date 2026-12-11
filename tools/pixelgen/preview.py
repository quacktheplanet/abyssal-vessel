import sys, numpy as np
from PIL import Image
from render import render, glow_of
import creatures

def comp(spr, bg=(5, 8, 16), up=6, glow=True):
    rgba = spr['rgba'].astype(float); h, w = rgba.shape[:2]
    out = np.zeros((h, w, 3)) + np.array(bg)
    a = rgba[..., 3:4] / 255
    out = out * (1 - a) + rgba[..., :3] * a
    if glow: out = np.clip(out + glow_of(spr) * 0.55, 0, 255)
    return Image.fromarray(out.astype(np.uint8)).resize((w * up, h * up), Image.NEAREST)

if __name__ == '__main__':
    name = sys.argv[1]; size = int(sys.argv[2]); fn = getattr(creatures, name); U = int(sys.argv[3]) if len(sys.argv) > 3 else 5
    tiles = []
    import time; t0 = time.time()
    for i, t in enumerate([0, .25, .5]):
        tiles.append(comp(render(fn(t), size, t=t), up=U))
    tiles.append(comp(render(fn(0, lod=2), size * 2, scale=2, t=0), up=U).resize((size * U, size * U), Image.NEAREST))
    
    tiles.append(comp(render(fn(0, lod=0.5), size // 2, scale=0.5, t=0), up=U * 2))
    hd = render(fn(0, lod=3), size * 3, scale=3, ss=2, t=0, pixel=False)
    tiles.append(comp(hd, up=1, glow=False).resize((size * U, size * U), Image.LANCZOS))
    W = sum(t.width for t in tiles[:3]); 
    sheet = Image.new('RGB', (tiles[0].width * 3, tiles[0].height * 2))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % 3) * tiles[0].width, (i // 3) * tiles[0].height))
    sheet.save(f'out/prev_{name}.png'); print('ok', sheet.size)
