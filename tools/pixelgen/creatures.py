# Creature models for pixelgen. Each builder returns a Model for animation phase t (0..1).
import numpy as np
from render import Model, Armor, Flesh, Eye, Emit, Membrane, Mat, TAU, smooth, hash2, vnoise


class Spine:
    """A swimming backbone: x from head_x to tail_x, a travelling wave growing toward the tail."""

    def __init__(self, head_x, tail_x, t, amp=6.0, waves=0.9, n=28, head_amp=0.5, power=1.8, z=None, phase=0.0):
        s = np.linspace(0, 1, n)
        x = head_x + (tail_x - head_x) * s
        y = (head_amp + amp * s ** power) * np.sin(TAU * (t + phase - waves * s)) - head_amp * np.sin(TAU * (t + phase))
        zz = np.zeros(n) if z is None else z(s)
        self.s, self.p = s, np.stack([x, y, zz], 1)

    def at(self, s):
        p = np.array([np.interp(s, self.s, self.p[:, k]) for k in range(3)])
        e = 0.02
        a = np.array([np.interp(max(0, s - e), self.s, self.p[:, k]) for k in range(3)])
        b = np.array([np.interp(min(1, s + e), self.s, self.p[:, k]) for k in range(3)])
        T = a - b; T[2] = 0; T /= np.linalg.norm(T) + 1e-9        # points toward the head
        N = np.array([-T[1], T[0], 0.0])                           # right flank
        return p, T, N

    def local(self, s, fwd, side, up=0.0):
        p, T, N = self.at(s)
        return p + T * fwd + N * side + np.array([0, 0, up])


def prof(s, pts):
    xs, ys = zip(*pts)
    return np.interp(s, xs, ys)


def ironjaw(t=0.0, lod=1.0):
    """Armoured hunter shark, ~58 long. Steel plates, red eyes, red gill light."""
    m = Model()
    sp = Spine(29, -27, t, amp=6.0, waves=0.85, n=30)
    R = [(0, 1.6), (.05, 4.0), (.16, 7.0), (.30, 8.3), (.48, 7.2), (.68, 4.4), (.84, 2.3), (.93, 1.7), (1, 1.3)]
    rr = prof(sp.s, R)
    nu = int(round(8 * lod ** 0.6))
    body = m.mat(Armor(ramp='armorR', nu=nu, nt=5 if lod < 1.5 else 7, wu=0.15, wt=0.10, spec=0.8, gain=1.3, lift=0.05))
    fin = m.mat(Membrane(ramp='armorR', rays=4, gain=1.1))
    spar = m.mat(Mat(ramp='armorR', gain=1.1, spec=0.7))
    eye = m.mat(Emit(ramp='red', base=0.42))
    gill = m.mat(Emit(ramp='red', base=0.30, pulse=0.12))
    led = m.mat(Emit(ramp='red', base=0.25, pulse=0.3))
    bone = m.mat(Mat(ramp='bone', gain=1.3, lift=0.3))
    m.chain(sp.p, rr, body)
    for sd in (-1, 1):
        a, b, c = sp.local(.25, 2, sd * 6.5, -1.5), sp.local(.47, -3, sd * 21, -3.5), sp.local(.43, 0, sd * 5.5, -2)
        m.sheet(a, b, c, fin, thick=0.9)
        m.chain([a, b], [1.5, 0.7], spar)
        a, b, c = sp.local(.66, 0, sd * 4.0, -1), sp.local(.76, -1, sd * 9.5, -2), sp.local(.76, 0, sd * 3, -1)
        m.sheet(a, b, c, fin, thick=0.8)
        m.ball(sp.local(.11, 0, sd * 5.2, 1.4), 1.9, eye)
        for k in range(3):                                                   # gill slits
            s_ = .21 + k * .05; r_ = prof(s_, R); gr = 0.55 if lod < 1.5 else 0.8
            m.chain([sp.local(s_, 0.8, sd * r_ * 0.62, r_ * 0.74), sp.local(s_, -0.8, sd * r_ * 0.97, r_ * 0.15)], [gr, gr], gill)
        for k in range(4):                                                   # running lights down the flank
            s_ = .44 + k * .1; r_ = prof(s_, R)
            m.ball(sp.local(s_, 0, sd * r_ * 0.8, r_ * 0.55), 0.62, led, u=k * 0.22)
        for k in range(5):                                                   # teeth along the snout
            s_ = .015 + k * .022
            m.ball(sp.local(s_, 0, sd * (prof(s_, R) + 0.5), -1.2), 0.7, bone)
        a, b, c = sp.local(.95, 0, 0, 0), sp.local(1, -6, sd * 10.5, 0), sp.local(1, -1.5, sd * 1.0, 0)   # tail fluke
        m.sheet(a, b, c, fin, thick=0.9)
        m.chain([a, b], [1.3, 0.6], spar)
    ds = np.linspace(.34, .56, 8)                                            # dorsal fin, seen edge-on
    m.chain([sp.local(s_, 0, 0, prof(s_, R) + 4.5 * max(0.0, np.sin(np.pi * (s_ - .34) / .22)) ** .7) for s_ in ds], [1.0] * 8, spar)
    for s_ in (.62, .7, .78, .86):
        m.ball(sp.local(s_, 0, 0, prof(s_, R) + 0.6), 0.9, spar)
    return m


def _tentacle(m, mat, p0, a0, a1, length, t, phase, r0=2.4, r1=0.5, wig=3.0, z0=-3.0, z1=-6.0, n=12, waves=1.3):
    """A tentacle from p0 that leaves at angle a0 (model xy) and bends toward a1, with a travelling wiggle."""
    q = np.linspace(0, 1, n)
    ang = a0 + (a1 - a0) * q ** 1.15
    seg = length / (n - 1)
    x = p0[0] + np.concatenate([[0], np.cumsum(np.cos(ang[:-1]) * seg)])
    y = p0[1] + np.concatenate([[0], np.cumsum(np.sin(ang[:-1]) * seg)])
    w = wig * q * np.sin(TAU * (t + phase - waves * q))
    x += -np.sin(ang) * w; y += np.cos(ang) * w
    z = z0 + (z1 - z0) * q
    m.chain(np.stack([x, y, z], 1), r0 + (r1 - r0) * q ** 0.8, mat)


def witness(t=0.0, lod=1.0, open=1.0):
    """Eye-pod: a spiked armoured dome, one great violet eye looking straight up at you, trailing arms."""
    m = Model()
    shell = m.mat(Armor(ramp='armor', nu=3, nt=8, wu=0.16, wt=0.10, stagger=0.5, spec=0.7, gain=1.15, lift=0.03))
    spike = m.mat(Mat(ramp='armor', gain=1.25, spec=0.8, lift=0.04))
    eye = m.mat(Eye(ramp='violet', axis=(0.22, 0, 1), side=(0, 1, 0), slit=(0.17, 0.66), open=open))
    arm = m.mat(Flesh(dots=4 if lod < 1.5 else 7, rings=0, gain=1.25, lift=0.05))
    bob = 0.6 * np.sin(TAU * t)
    m.chain([(0, 0, -4), (0, 0, 1), (0, 0, 4.5), (0, 0, 7)], [11.5, 11, 8.5, 4.5], shell, up=(1, 0, 0))
    for k in range(9):                                                        # rim spikes
        a = TAU * (k + 0.5) / 9
        L = 16.5 + 1.5 * (k % 2)
        m.chain([(np.cos(a) * 9, np.sin(a) * 9, 0), (np.cos(a) * L, np.sin(a) * L, -1.5)], [2.3, 0.35], spike)
    for k in range(6):                                                        # crown
        a = TAU * k / 6 + 0.3
        m.chain([(np.cos(a) * 7, np.sin(a) * 7, 4.5), (np.cos(a) * 11, np.sin(a) * 11, 8)], [1.5, 0.3], spike)
    m.ball((1.2, 0, 8.6 + bob * 0.3), 5.8, eye)
    if open < 0.5:                                                            # lids
        m.chain([(1.2, -5.5, 8.5), (1.2, 0, 11.5), (1.2, 5.5, 8.5)], [2.6, 3.4, 2.6], shell, up=(1, 0, 0))
    for k in range(7):
        a0 = np.pi + (k - 3) * 0.42
        p0 = (np.cos(a0) * 7.5, np.sin(a0) * 7.5, -3)
        _tentacle(m, arm, p0, a0, np.pi + (k - 3) * 0.12, 21 + 3 * (k % 2), t, k * 0.37, r0=2.3, r1=0.5, wig=3.2)
    return m


def leviathan(t=0.0, lod=1.0, gape=0.25):
    """The big one, ~175 long: armoured skull, underbite full of teeth, eye rows, ragged fins, a mane of arms."""
    m = Model()
    sp = Spine(74, -82, t, amp=13.0, waves=1.0, n=56, head_amp=1.2, power=1.6)
    R = [(0, 11), (.04, 22), (.11, 30), (.19, 27), (.3, 24), (.5, 18), (.7, 11), (.86, 6), (1, 2.5)]
    rr = prof(sp.s, R)

    def seam(u, th, t_):
        return (np.abs(np.abs(th) - 1.15) < 0.6) * (u > .14) * (0.55 + 0.45 * np.sin(TAU * (u * 3.0 - t_)))
    body = m.mat(Armor(ramp='armor', nu=int(round(12 * lod ** 0.5)), nt=7, wu=0.13, wt=0.08, glow=('violet', seam), spec=0.8, gain=1.1, lift=0.02, belly=(0.115, 'maw')))
    jawm = m.mat(Armor(ramp='armor', nu=4, nt=5, wu=0.12, wt=0.08, spec=0.6, gain=0.95))
    spike = m.mat(Mat(ramp='armor', gain=1.3, spec=0.9, lift=0.05))
    bone = m.mat(Mat(ramp='bone', gain=1.35, lift=0.28))
    maw = m.mat(Mat(ramp='maw', gain=0.8))
    throat = m.mat(Emit(ramp='violet', base=0.2, pulse=0.12))
    fin = m.mat(Membrane(ramp='membr', rays=9, gain=1.5))
    arm = m.mat(Flesh(dots=7, rings=0, gain=0.95, lift=0.04))
    eyes = [m.mat(Eye(ramp='violet', axis=(0.25, sd * 0.55, 0.8), side=(1, 0, 0), slit=(0.6, 0.2))) for sd in (-1, 1)]
    m.chain(sp.p, rr, body, step=0.1)
    # --- jaw: hinged under the skull, juts out past the snout
    hp, T, N = sp.at(.12)
    ga = 0.10 + gape * 0.85
    jd = T * np.cos(ga) + np.array([0, 0, -1.0]) * np.sin(ga)
    hinge = hp + np.array([0, 0, -12.0])
    jq = np.linspace(0, 1, 8)
    JL = 54
    jp = hinge[None] + jd[None] * (jq[:, None] * JL)
    jr = np.interp(jq, [0, .4, .8, 1], [19, 21, 16, 10])
    m.chain(jp, jr, jawm)
    up_j = np.cross(jd, N); up_j = up_j if up_j[2] > 0 else -up_j
    for q in np.linspace(.45, .97, 7):                                         # lower teeth
        c = hinge + jd * q * JL; r_ = np.interp(q, [0, .4, .8, 1], [19, 21, 16, 10])
        for sd in (-1, 1):
            b = c + N * sd * r_ * 0.8 + up_j * r_ * 0.45
            m.chain([b, b + up_j * 11 + N * sd * 1.5], [2.5, 0.4], bone)
    tip = hinge + jd * JL
    for sd in (-0.6, 0, 0.6):
        b = tip + N * sd * 9 + up_j * 5 - jd * 2 * abs(sd)
        m.chain([b, b + up_j * 12 + jd * 2], [2.6, 0.4], bone)
    for s_ in np.linspace(.012, .1, 6):                                        # upper teeth
        p, T_, N_ = sp.at(s_); r_ = prof(s_, R)
        for sd in (-1, 1):
            b = p + N_ * sd * r_ * 0.86 + np.array([0, 0, -r_ * 0.5])
            m.chain([b, b + np.array([0, 0, -10.0]) + N_ * sd * 3.2], [2.4, 0.4], bone)
    m.ball(sp.local(.08, 0, 0, -9), 17.5, maw)
    m.ball(sp.local(.14, 0, 0, -12), 9.5, throat)
    for sd, em in zip((-1, 1), eyes):                                          # eye rows
        for s_, er in ((.05, 4.8), (.085, 3.8), (.118, 2.9), (.148, 2.1)):
            r_ = prof(s_, R)
            m.ball(sp.local(s_, 0, sd * r_ * 0.80, r_ * 0.74), er, em)
        r_ = prof(.2, R)                                                       # horns and brow
        m.chain([sp.local(.17, 0, sd * r_ * 0.75, r_ * 0.6), sp.local(.24, 0, sd * (r_ + 16), r_ * 0.6 + 4), sp.local(.36, 0, sd * (r_ + 20), r_ * 0.3)], [5.5, 3.2, 0.5], spike)
        m.chain([sp.local(.03, 0, sd * 13, 15), sp.local(.1, 0, sd * 25, 22), sp.local(.17, 0, sd * 25, 22)], [2.6, 3.4, 2.2], spike)
    # --- crest and flank spikes, swept back
    for s_ in np.linspace(.1, .86, 11):
        r_ = prof(s_, R); k = 1 - s_
        m.chain([sp.local(s_, 0, 0, r_ * 0.8), sp.local(s_, -(7 + 12 * k), 0, r_ + 5 + 9 * k)], [1.6 + 3.2 * k, 0.4], spike)
        for sd in (-1, 1):
            m.chain([sp.local(s_ + .02, 0, sd * r_ * 0.7, r_ * 0.55), sp.local(s_ + .02, -(6 + 9 * k), sd * (r_ + 5 + 7 * k), r_ * 0.3 + 2)], [1.3 + 2.6 * k, 0.4], spike)
    # --- ragged fins

    def ragged(seed):
        return lambda u, v: ((vnoise(u * 5 + seed, v * 6) > 0.66) & (u > 0.3)) | (u > 0.72 + 0.28 * vnoise(v * 9 + seed, 1.7))
    for sd in (-1, 1):
        for s0, s1, span, sc in ((.27, .5, 70, 1.0), (.6, .76, 38, 0.7)):
            a = sp.local(s0, 4, sd * prof(s0, R) * 0.8, -2)
            b = sp.local(s1, -8 * sc, sd * span, -7); c = sp.local(s1, 2, sd * prof(s1, R) * 0.8, -3)
            m.sheet(a, b, c, fin, thick=1.2, hole=ragged(3.1 * s0 + sd))
            for f in (0, .33, .66):
                e = b * (1 - f) + c * f
                m.chain([a, a + (e - a) * (0.95 - 0.2 * f)], [3.2 * sc, 0.6], spike)
        a = sp.local(.94, 0, 0, 0); b = sp.local(1, -18, sd * 32, 0); c = sp.local(1, -3, sd * 2, 0)
        m.sheet(a, b, c, fin, thick=1.1, hole=ragged(7.7 + sd))
        m.chain([a, b], [2.2, 0.5], spike)
    # --- mane of arms
    for sd in (-1, 1):
        for k in range(4):
            s_ = .14 + k * .045; r_ = prof(s_, R)
            p0 = sp.local(s_, 0, sd * r_ * 0.7, -8)
            a0 = sd * (0.85 + 0.25 * k); a1 = sd * (np.pi - 0.3 - 0.12 * k)
            _tentacle(m, arm, p0, a0, a1, 62 + 10 * ((k * 3) % 4), t, k * 0.23 + (0.4 if sd > 0 else 0), r0=7.8 - 0.6 * k, r1=1.0, wig=7.0, z0=-8, z1=-13, n=18, waves=1.2)
    return m


def vessel(t=0.0, lod=1.0):
    """The player's sub, ~46 long: pale riveted hull, teal glass nose, conning tower, side tanks."""
    m = Model()
    hull = m.mat(Armor(ramp='hull', nu=5, nt=6, wu=0.09, wt=0.06, spec=0.5, gain=1.35, lift=0.2))
    tank = m.mat(Armor(ramp='hull', nu=3, nt=3, wu=0.1, wt=0.06, spec=0.4, gain=1.05, lift=0.12))
    dark = m.mat(Mat(ramp='dark', gain=1.2, lift=0.2))
    brass = m.mat(Mat(ramp='brass', gain=1.3, lift=0.3, spec=0.8))
    glass = m.mat(Emit(ramp='teal', base=0.36))
    lamp = m.mat(Emit(ramp='teal', base=0.7))
    finm = m.mat(Membrane(ramp='hull', rays=3, gain=0.9))
    m.chain([(14, 0, 0), (8, 0, 0), (-2, 0, 0), (-9, 0, 0), (-14, 0, 0), (-17, 0, 0)], [8.5, 10, 10, 8.5, 5.5, 3.5], hull)
    m.ball((16.5, 0, 0), 7.6, glass)
    ring = [(11.5, np.cos(a) * 9.6, np.sin(a) * 9.6) for a in np.linspace(0, TAU, 17)]
    m.chain(ring, [1.4] * 17, brass)
    m.chain([(-1, 0, 8), (-1, 0, 12), (-1, 0, 14.5)], [5.6, 5.6, 4.6], hull, up=(1, 0, 0))
    m.ball((-1, 0, 15.6), 3.6, dark)
    m.ball((3.4, 0, 12.5), 1.5, lamp)
    for sd in (-1, 1):
        m.chain([(7, sd * 11.2, -3), (-9, sd * 11.2, -3)], [3.3, 3.3], tank)
        m.ball((8.6, sd * 11.2, -3), 2.6, brass); m.ball((-10.6, sd * 11.2, -3), 2.6, brass)
        m.ball((3.5, sd * 8.6, 4.6), 1.9, glass); m.ball((-4, sd * 8.9, 4.4), 1.5, glass)
        m.ball((8.5, sd * 6.4, 6.6), 1.5, brass)
        m.sheet((-11, sd * 4, 0), (-21, sd * 12, 0), (-19, sd * 2.5, 0), finm, thick=0.9)
        m.ball((19.5, sd * 5.2, -4.5), 1.4, lamp)
    m.chain([(-11, 0, 4), (-20, 0, 9)], [1.3, 0.8], hull)
    m.ball((-18.5, 0, 0), 3.4, dark)
    m.ball((-21, 0, 0), 2.1, lamp)
    ph = TAU * t * 2
    for k in range(2):
        a = ph + k * np.pi / 2
        m.chain([(-21.5, np.cos(a) * 6, np.sin(a) * 6), (-21.5, -np.cos(a) * 6, -np.sin(a) * 6)], [0.9, 0.9], brass)
    return m
