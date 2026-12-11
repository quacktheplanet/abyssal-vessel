# pixelgen — turn a small 3D creature model into pixel-art sprites.
#
# A creature is a union of spheres (chains for bodies and tentacles, sheets for
# fins). It is drawn straight down (the game's camera), lit, mapped onto
# hand-picked colour ramps and reduced to hard pixels. Because the source is 3D,
# the same model gives every animation frame, every facing, a pitched "rising
# at you" view, and the height map the layered renderer needs.
#
#   model space: +x = nose, +y = right flank, +z = up (toward the camera)
import numpy as np
from PIL import Image, ImageFilter

TAU = np.pi * 2


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def hash2(a, b):
    h = np.sin(a * 127.1 + b * 311.7) * 43758.5453
    return h - np.floor(h)


def vnoise(x, y):
    xi, yi = np.floor(x), np.floor(y)
    fx, fy = x - xi, y - yi
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    return ((hash2(xi, yi) * (1 - fx) + hash2(xi + 1, yi) * fx) * (1 - fy)
            + (hash2(xi, yi + 1) * (1 - fx) + hash2(xi + 1, yi + 1) * fx) * fy)


def hexs(*cols):
    return np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in cols], float)


def blur(img, sigma):
    """Three box passes ~ a Gaussian; works on float arrays."""
    r = max(1, int(round(sigma * 0.94)))
    out = img.astype(float)
    for _ in range(3):
        for ax in (0, 1):
            p = np.pad(out, [(r + 1, r) if k == ax else (0, 0) for k in range(out.ndim)], mode='edge')
            c = np.cumsum(p, axis=ax)
            n = out.shape[ax]
            hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=ax); lo = np.take(c, np.arange(0, n), axis=ax)
            out = (hi - lo) / (2 * r + 1)
    return out


# ---------------------------------------------------------------- ramps
RAMPS = {
    'armor':  hexs('#07070f', '#0f1022', '#191b36', '#262a4c', '#3a416a', '#59648f', '#8894ba', '#c4cfea'),
    'armorR': hexs('#08070c', '#12111b', '#1e1e2b', '#2e3040', '#454a5c', '#687082', '#98a2b0', '#d4dde4'),
    'flesh':  hexs('#0c0714', '#1a0c26', '#2d143d', '#461f58', '#63307a', '#86489c'),
    'membr':  hexs('#090716', '#130d2a', '#211645', '#352263', '#4d3388'),
    'bone':   hexs('#2c2838', '#5a5366', '#948c98', '#cfc8c8', '#f4efe6'),
    'maw':    hexs('#050308', '#12061a', '#260a30', '#44104c'),
    'hull':   hexs('#161b28', '#2c3648', '#4d5a6e', '#7b8794', '#a9b1b0', '#d3d5c8', '#f1eee0'),
    'brass':  hexs('#3a2410', '#7a4a16', '#c07a22', '#f0b040', '#ffe49a'),
    'dark':   hexs('#06070c', '#10131c', '#1c212e', '#2c3344'),
    'rust':   hexs('#0b0706', '#1c110c', '#321e15', '#4e2f20', '#70462e', '#986747', '#c89468'),
    'glass':  hexs('#05121b', '#0a2531', '#133f4d', '#22606c', '#3f8b95', '#7fc0c4'),
    # self-lit: these ignore the darkness and get a glow halo
    'violet': hexs('#2c0f5c', '#5a22b8', '#8a48f6', '#b98cff', '#ecdcff'),
    'red':    hexs('#4a0810', '#9c1020', '#f02c30', '#ff7a5c', '#ffdcc0'),
    'teal':   hexs('#0a3a44', '#14808c', '#34ccc8', '#8ef6e6', '#e6fff8'),
    'amber':  hexs('#4a1c04', '#a04a0c', '#f08a20', '#ffc45c', '#fff0c4'),
    'magenta': hexs('#48083a', '#9c1478', '#ee3cbc', '#ff8ce0', '#ffe0f8'),
    'pupil':  hexs('#0a0314', '#0a0314'),
}
EMISSIVE = {'violet', 'red', 'teal', 'amber', 'magenta'}
RAMP_IDS = {k: i for i, k in enumerate(RAMPS)}
PALETTE = np.concatenate(list(RAMPS.values()))            # global palette (rgb rows)
RAMP_OFF = np.cumsum([0] + [len(v) for v in RAMPS.values()])[:-1]
RAMP_LEN = np.array([len(v) for v in RAMPS.values()])
PAL_EMISSIVE = np.concatenate([np.full(len(v), k in EMISSIVE) for k, v in RAMPS.items()])
OUTLINE = np.array([8, 7, 20.0])


# ---------------------------------------------------------------- model
class Model:
    """A bag of spheres with per-sphere surface coordinates and a material."""

    def __init__(self):
        self.P, self.R, self.M, self.U, self.K, self.T, self.W, self.F, self.V = [], [], [], [], [], [], [], [], []
        self.mats = []

    def mat(self, m):
        self.mats.append(m)
        return len(self.mats) - 1

    def _add(self, P, R, m, U, K, T, W, F, V):
        n = len(P)
        self.P.append(np.asarray(P, float)); self.R.append(np.broadcast_to(np.asarray(R, float), (n,)).copy())
        self.M.append(np.full(n, m)); self.U.append(np.broadcast_to(np.asarray(U, float), (n,)).copy())
        self.K.append(np.broadcast_to(np.asarray(K, float), (n,)).copy())
        self.T.append(np.broadcast_to(np.asarray(T, float), (n, 3)).copy())
        self.W.append(np.broadcast_to(np.asarray(W, float), (n, 3)).copy())
        self.F.append(np.full(n, F)); self.V.append(np.broadcast_to(np.asarray(V, float), (n,)).copy())

    def ball(self, p, r, m, up=(0, 0, 1), axis=(1, 0, 0), u=0.5):
        self._add([p], [r], m, u, 0, axis, up, 0, 0)

    def chain(self, pts, radii, m, u0=0.0, u1=1.0, up=(0, 0, 1), step=0.3):
        """A tube through pts with the given radii. u runs u0..u1 along it; the
        angle around it is measured from `up`."""
        pts = np.asarray(pts, float); radii = np.broadcast_to(np.asarray(radii, float), (len(pts),))
        seg = np.linalg.norm(np.diff(pts, axis=0), axis=1); s = np.concatenate([[0], np.cumsum(seg)])
        L = max(s[-1], 1e-6)
        ds = max(0.4, step * float(np.median(radii)))
        n = max(2, int(np.ceil(L / ds)) + 1)
        q = np.linspace(0, L, n)
        P = np.stack([np.interp(q, s, pts[:, k]) for k in range(3)], 1)
        R = np.interp(q, s, radii)
        T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
        U = u0 + (u1 - u0) * q / L
        self._add(P, R, m, U, (u1 - u0) / L, T, up, 0, 0)

    def sheet(self, a, b, c, m, thick=0.8, hole=None, v0=0.0, v1=1.0):
        """A thin triangular membrane a (root) -> b, c (tips). hole(u, v) -> bool mask to cut."""
        a, b, c = (np.asarray(x, float) for x in (a, b, c))
        L = max(np.linalg.norm(b - a), np.linalg.norm(c - a)); Wd = np.linalg.norm(c - b)
        sp = thick * 0.72
        nu, nv = max(2, int(L / sp)), max(2, int(Wd / sp) + 1)
        uu, vv = np.meshgrid(np.linspace(0.04, 1, nu), np.linspace(0, 1, nv), indexing='ij')
        uu, vv = uu.ravel(), vv.ravel()
        keep = np.ones(len(uu), bool) if hole is None else ~hole(uu, v0 + (v1 - v0) * vv)
        uu, vv = uu[keep], vv[keep]
        tip = b[None] * (1 - vv[:, None]) + c[None] * vv[:, None]
        P = a[None] * (1 - uu[:, None]) + tip * uu[:, None]
        self._add(P, thick, m, uu, 0, (1, 0, 0), (0, 0, 1), 1, v0 + (v1 - v0) * vv)

    def arrays(self):
        c = np.concatenate
        return (c(self.P), c(self.R), c(self.M), c(self.U), c(self.K), c(self.T), c(self.W), c(self.F), c(self.V))


def rot(yaw=0.0, pitch=0.0, roll=0.0):
    cy, sy, cp, sp, cr, sr = np.cos(yaw), np.sin(yaw), np.cos(pitch), np.sin(pitch), np.cos(roll), np.sin(roll)
    Rr = np.array([[1, 0, 0], [0, cr, -sr], [0, sr, cr]])
    Rp = np.array([[cp, 0, -sp], [0, 1, 0], [sp, 0, cp]])      # +pitch lifts the nose toward the camera
    Ry = np.array([[cy, -sy, 0], [sy, cy, 0], [0, 0, 1]])
    return Ry @ Rp @ Rr


# ---------------------------------------------------------------- materials
class Mat:
    ramp = 'armor'
    gain, lift, spec = 1.0, 0.0, 0.5

    def __init__(self, **kw):
        self.__dict__.update(kw)

    def shade(self, g):
        """g: dict of per-pixel arrays (u, th, lit, spec, ao, nm, t). Returns (ramp name array or str, lum 0..1)."""
        return self.ramp, g['lit'] * self.gain + self.lift + g['spec'] * self.spec


class Armor(Mat):
    """Overlapping plates. nu rows along the body, nt around it. `glow`: (ramp, fn(u, th, t) -> 0..1) lights the seams."""
    nu, nt, stagger, wu, wt = 8, 6, 0.5, 0.16, 0.10
    glow = None
    belly = None      # (u_max, ramp): the underside of the head is an open maw

    def shade(self, g):
        u, th = g['u'], g['th']
        a = u * self.nu; row = np.floor(a); fu = a - row
        b = (th / TAU + 0.5) * self.nt + self.stagger * (row % 2); col = np.floor(b); fb = b - col
        du, db = np.minimum(fu, 1 - fu), np.minimum(fb, 1 - fb)
        groove = np.maximum(1 - smooth(0, self.wu, du), 1 - smooth(0, self.wt, db))
        edge = np.clip(1 - np.abs(fu - self.wu * 2.2) / (self.wu * 1.3), 0, 1) * (1 - groove)   # lit lip of each plate
        var = (hash2(row, col) - 0.5) * 0.10
        lum = g['lit'] * (0.82 + 0.3 * (0.5 - fu) + var) * (1 - 0.62 * groove) + edge * 0.13 * g['lit'] ** 0.5
        lum = lum * self.gain + self.lift + g['spec'] * self.spec * (1 - groove)
        ramp = np.full(u.shape, RAMP_IDS[self.ramp])
        if self.glow:
            gr, fn = self.glow
            k = fn(u, th, g['t']) * groove
            on = k > 0.42
            ramp[on] = RAMP_IDS[gr]; lum = np.where(on, 0.25 + 0.75 * smooth(0.42, 1.0, k), lum)
        if self.belly:
            um, br = self.belly
            on = (u < um) & (np.abs(th) > 2.05)
            ramp[on] = RAMP_IDS[br]; lum = np.where(on, 0.15 + 0.5 * g['lit'], lum)
        return ramp, lum


class Flesh(Mat):
    """Tentacle skin with a row of self-lit suckers along each upper flank."""
    ramp, dots, dot_ramp, spec = 'flesh', 9, 'violet', 0.35
    rings = 0

    def shade(self, g):
        u, th = g['u'], g['th']
        lum = g['lit'] * self.gain + self.lift + g['spec'] * self.spec
        if self.rings:
            f = u * self.rings; f = f - np.floor(f)
            lum = lum * (1 - 0.45 * (1 - smooth(0, 0.18, np.minimum(f, 1 - f))))
        ramp = np.full(u.shape, RAMP_IDS[self.ramp])
        if self.dots:
            f = u * self.dots; f = np.abs(f - np.floor(f) - 0.5)
            on = (f < 0.15) & (np.abs(np.abs(th) - 0.75) < 0.34)
            pulse = 0.5 + 0.5 * np.sin(TAU * (g['t'] - u * 1.5))
            ramp[on] = RAMP_IDS[self.dot_ramp]; lum = np.where(on, 0.22 + 0.42 * pulse, lum)
        return ramp, lum


class Eye(Mat):
    """Self-lit eye. `axis` is where it looks (model space); a slit pupil sits on that axis."""
    ramp, axis, slit, open = 'violet', (0, 0, 1), (0.16, 0.62), 1.0
    side = (0, 1, 0)

    def shade(self, g):
        n = g['nm']; ax = np.asarray(self.axis, float); ax = ax / np.linalg.norm(ax)
        s = np.asarray(self.side, float); s = s - ax * (s @ ax); s /= np.linalg.norm(s); t3 = np.cross(ax, s)
        a = n @ ax; x = n @ s; y = n @ t3
        r = np.sqrt(x * x + y * y)
        lum = 0.30 + 0.62 * (1 - smooth(0.15, 0.95, r)) + 0.10 * np.sin(TAU * g['t'])
        ramp = np.full(a.shape, RAMP_IDS[self.ramp])
        pup = (np.abs(x) < self.slit[0]) & (np.abs(y) < self.slit[1] * self.open) & (a > 0)
        ramp[pup] = RAMP_IDS['pupil']
        glint = (np.abs(x + 0.33) < 0.13) & (np.abs(y + 0.36) < 0.13) & (a > 0)
        lum = np.where(glint, 1.0, lum)
        return ramp, lum


class Emit(Mat):
    """Plain self-lit surface (lamps, glass, vents)."""
    ramp, base, pulse = 'violet', 0.55, 0.0

    def shade(self, g):
        return self.ramp, self.base + 0.3 * g['nz'] ** 2 + self.pulse * np.sin(TAU * (g['t'] - g['u'])) + g['spec'] * 0.3


class Membrane(Mat):
    """Fin webbing with rays; flat primitives carry (u = root..tip, v = across)."""
    ramp, rays, gain = 'membr', 7, 0.9

    def shade(self, g):
        f = g['th'] * self.rays; f = np.abs(f - np.floor(f) - 0.5)
        ray = 1 - smooth(0.0, 0.2, 0.5 - f)
        lum = (g['lit'] * 0.75 + 0.1) * self.gain * (1 - 0.35 * g['u']) + ray * 0.22
        return self.ramp, lum


# ---------------------------------------------------------------- render
def render(model, size, scale=1.0, ss=3, yaw=0.0, pitch=0.0, roll=0.0, cam_h=None, t=0.0,
           pixel=True, light=(0.75, 0.0, 0.66), head_x=None, tail_x=None, center=(0.5, 0.5), outline=True, fall_lo=0.42,
           clip=None, clip_ao=1.0):
    """Returns dict: rgba (uint8 HxWx4), emis (bool HxW), z (float HxW, model units; -inf outside).
    clip=(z0, z1) renders one horizontal SLICE of the model for a sprite stack: every pixel where the
    solid crosses that height band, coloured by the surface there (true top if it lies in the band,
    else the cut face). clip_ao darkens the whole slice (lower slices sit in more shadow)."""
    P, R, M, U, K, T, W, F, V = model.arrays()
    S = scale * ss; N = size * ss
    Rm = rot(yaw, pitch, roll)
    Pv = P @ Rm.T
    fac = np.ones(len(P)) if cam_h is None else cam_h / np.maximum(cam_h - Pv[:, 2], cam_h * 0.2)
    px = center[0] * N + Pv[:, 0] * S * fac; py = center[1] * N + Pv[:, 1] * S * fac
    pz = Pv[:, 2] * S; pr = R * S * fac
    zbuf = np.full((N, N), -1e9); idx = np.full((N, N), -1, np.int32)
    over = np.full((N, N), 1e9)
    if clip is not None: zb_, zt_ = clip[0] * S, clip[1] * S
    xs = np.arange(N) + 0.5
    for i in np.argsort(pz + pr):
        r = pr[i]
        if clip is not None and (pz[i] - r >= zt_ or pz[i] + r < zb_):
            continue
        x0, x1 = max(0, int(px[i] - r)), min(N, int(px[i] + r) + 2)
        y0, y1 = max(0, int(py[i] - r)), min(N, int(py[i] + r) + 2)
        if x0 >= x1 or y0 >= y1:
            continue
        dx = xs[x0:x1] - px[i]; dy = xs[y0:y1] - py[i]
        h2 = r * r - (dy[:, None] ** 2 + dx[None, :] ** 2)
        m = h2 > 0
        root = np.sqrt(np.where(m, h2, 0)); zz = pz[i] + root
        sub = zbuf[y0:y1, x0:x1]
        if clip is None:
            upd = m & (zz > sub)
        else:                                    # keep what crosses the band; cut faces prefer the sphere whose skin is nearest
            m = m & (pz[i] - root < zt_) & (zz >= zb_)
            ov = np.maximum(zz - zt_, 0); zz = np.minimum(zz, zt_); so = over[y0:y1, x0:x1]
            upd = m & ((zz > sub) | ((zz == sub) & (ov < so)))
            so[upd] = ov[upd]
        sub[upd] = zz[upd]; idx[y0:y1, x0:x1][upd] = i
    ok = idx >= 0
    if not ok.any():
        return dict(rgba=np.zeros((size, size, 4), np.uint8), emis=np.zeros((size, size), bool), z=np.full((size, size), -np.inf))
    ii = idx[ok]; yy, xx = np.nonzero(ok)
    nv = np.stack([(xs[xx] - px[ii]) / pr[ii], (xs[yy] - py[ii]) / pr[ii], (zbuf[ok] - pz[ii]) / pr[ii]], 1)
    if clip is not None: nv /= np.linalg.norm(nv, axis=1, keepdims=True) + 1e-9
    nm = nv @ Rm                                               # back to model space
    tt, ww = T[ii], W[ii]
    wp = ww - tt * np.sum(ww * tt, 1, keepdims=True); wp /= np.linalg.norm(wp, axis=1, keepdims=True) + 1e-9
    ll = np.cross(tt, wp)
    th = np.arctan2(np.sum(nm * ll, 1), np.sum(nm * wp, 1))
    u = U[ii] + np.sum(nm * tt, 1) * R[ii] * K[ii]
    flat = F[ii] == 1
    u = np.where(flat, U[ii], u); th = np.where(flat, V[ii], th)
    # --- lighting: the vessel's lamp from the front, a little from straight above
    Lf = np.asarray(light, float); Lf /= np.linalg.norm(Lf)
    nz = np.clip(nv[:, 2], 0, 1)
    front = np.clip(nm @ Lf, 0, 1)
    xm = (P[ii] + nm * R[ii][:, None])[:, 0]
    hx = P[:, 0].max() if head_x is None else head_x; tx = P[:, 0].min() if tail_x is None else tail_x
    fall = fall_lo + (1 - fall_lo) * smooth(0, 1, (xm - tx) / (hx - tx + 1e-6)) ** 1.3
    zimg = np.where(ok, zbuf, np.nan)
    zb = blur(np.where(ok, zbuf, zbuf[ok].min() - 2 * S), 2.2 * S)
    ao = np.clip(1 - (zb[ok] - zbuf[ok]) / (5.0 * S), 0.35, 1) if clip is None else np.full(len(ii), float(clip_ao))
    lit = (0.13 + 0.22 * nz ** 1.5 + 0.46 * front ** 1.15) * fall * ao
    if clip is not None: lit = lit + 0.17 * (1 - nz) ** 1.5 * ao      # the flanks of a stack are what sells the depth: keep them readable
    Hh = Lf + np.array([0, 0, 1.0]); Hh /= np.linalg.norm(Hh)
    spec = np.clip(nm @ (Rm.T @ np.array([0, 0, 1.0]) + Lf) / np.linalg.norm(Rm.T @ np.array([0, 0, 1.0]) + Lf), 0, 1) ** 30 * fall * 0.6
    g = dict(u=u, th=th, lit=lit, spec=spec, ao=ao, nm=nm, nz=nz, t=t)
    ramp = np.zeros(len(ii), int); lum = np.zeros(len(ii))
    mi = M[ii]
    for k, mat in enumerate(model.mats):
        s = mi == k
        if not s.any():
            continue
        gs = {a: (b[s] if isinstance(b, np.ndarray) else b) for a, b in g.items()}
        r_, l_ = mat.shade(gs)
        ramp[s] = RAMP_IDS[r_] if isinstance(r_, str) else r_
        lum[s] = l_
    lum = np.clip(lum, 0, 0.999)
    if pixel:
        pal = RAMP_OFF[ramp] + np.floor(lum * RAMP_LEN[ramp]).astype(int)
        full = np.full((N, N), -1, int); full[ok] = pal
        blocks = full.reshape(size, ss, size, ss).transpose(0, 2, 1, 3).reshape(size, size, ss * ss)
        cover = (blocks >= 0).sum(2)
        counts = np.zeros((size, size, len(PALETTE)), np.int16)
        for j in range(ss * ss):
            b = blocks[:, :, j]; v = b >= 0
            np.add.at(counts, (np.nonzero(v)[0], np.nonzero(v)[1], b[v]), 1)
        win = counts.argmax(2)
        a = cover * 2 > ss * ss
        ce = counts * PAL_EMISSIVE[None, None, :]                 # thin lights must survive the reduction
        keep = (ce.sum(2) * 3 >= ss * ss) & a
        win = np.where(keep, ce.argmax(2), win)
        rgb = PALETTE[win]; emis = PAL_EMISSIVE[win] & a
    else:
        lo = np.floor(lum * (RAMP_LEN[ramp] - 1)).astype(int); fr = lum * (RAMP_LEN[ramp] - 1) - lo
        c = PALETTE[RAMP_OFF[ramp] + lo] * (1 - fr[:, None]) + PALETTE[np.minimum(RAMP_OFF[ramp] + lo + 1, RAMP_OFF[ramp] + RAMP_LEN[ramp] - 1)] * fr[:, None]
        full = np.zeros((N, N, 3)); full[ok] = c
        cov = ok.reshape(size, ss, size, ss).mean((1, 3))
        rgb = full.reshape(size, ss, size, ss, 3).sum((1, 3)) / np.maximum(cov[..., None] * ss * ss, 1)
        e = np.zeros((N, N)); e[ok] = np.isin(ramp, [RAMP_IDS[k] for k in EMISSIVE])
        emis = e.reshape(size, ss, size, ss).mean((1, 3)) > 0.5
        a = cov
    z = np.nanmax(np.where(ok, zbuf, -1e9).reshape(size, ss, size, ss), axis=(1, 3)) / S
    z = np.where(z < -1e8, -np.inf, z)
    out = np.zeros((size, size, 4), np.uint8)
    out[..., :3] = np.clip(rgb, 0, 255)
    if pixel:
        out[..., 3] = a * 255
        if outline:
            pa = np.pad(a, 1)
            ring = (pa[:-2, 1:-1] | pa[2:, 1:-1] | pa[1:-1, :-2] | pa[1:-1, 2:]) & ~a
            out[ring, :3] = OUTLINE; out[ring, 3] = 255
    else:
        out[..., 3] = np.clip(a * 255, 0, 255)
    return dict(rgba=out, emis=emis, z=z)


def glow_of(spr, radius=3.0, strength=1.0, steps=3):
    """Additive halo for the self-lit pixels, banded so it stays pixel art. Returns float HxWx3 (0..255)."""
    rgba, emis = spr['rgba'], spr['emis']
    src = np.where(emis[..., None], rgba[..., :3].astype(float), 0)
    img = Image.fromarray(src.astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))
    gl = np.asarray(img, float) * strength * 2.2
    if steps:
        m = gl.max(2, keepdims=True); q = np.floor(np.clip(m / 255, 0, 1) * steps + 0.35) / steps
        gl = np.where(m > 1, gl / np.maximum(m, 1) * q * 255, 0)
    return gl
