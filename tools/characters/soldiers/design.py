"""The armourer's bench: charts and building blocks on the reference body that families.py puts together."""
import numpy as np
import sdf
from sdf import V, plate, ellipsoid, box, cyl, torus, horn, blade, union, smin, smax, cmax, poly, line, rect, euler, unit, round_axis, sphere_chart, planar
from sdf import Part

SH, EL, WR = V(.229, 1.448, .019), V(.406, 1.247, .019), V(.543, 1.116, .214)
HIP, KN, AN = V(.111, .98, -.006), V(.149, .523, .029), V(.2, .075, .013)
HEAD = V(0, 1.69, .055)
TOR = round_axis((0, 0, .02), (0, 1, .02), R0=.17)                       # s: 0 front, +-.267 side, +-.534 back; t = height
BAK = round_axis((0, 0, .02), (0, 1, .02), front=(0, 0, -1), R0=.17)     # the same from behind: 0 is the spine
UA, FA = round_axis(SH, EL, R0=.055), round_axis(EL, WR, R0=.045)
TH, CA = round_axis(HIP, KN, R0=.085), round_axis(KN, AN, R0=.055)
CAB = round_axis(KN, AN, front=(0, 0, -1), R0=.055)
THB = round_axis(HIP, KN, front=(0, 0, -1), R0=.085)
ARMDIR = unit(EL - SH)
OUT = unit(V(.75, .66, 0))
PR = np.stack([V(0, 0, 1), -ARMDIR, OUT], 1); PR[:, 0] = np.cross(PR[:, 1], PR[:, 2])   # shoulder frame: x fore/aft, y up the arm, z outward
_ez = unit(V(.55, .10, -.95)); _ex = unit(np.cross(V(0, 1, 0), _ez)); ELR = np.stack([_ex, np.cross(_ez, _ex), _ez], 1)   # the point of the elbow faces back and out
SHC = V(.212, 1.428, .017)   # inside the shoulder: plates are projected outward from here
HX = unit(V(.603, 1.041, .262) - V(.574, 1.074, .323)); HY = unit(V(.592, 1.06, .303) - WR); HN = np.cross(HY, HX); HN = HN if HN[0] > 0 else -HN; HX = np.cross(HN, HY)


class Bench:
    def __init__(self, body):
        self.skin, self.hand = body.fields(); self.parts = []

    def add(self, piece, name, fn, lo, hi, **k):
        self.parts.append(Part(name, piece, fn, lo, hi, **k)); return fn

    # ---- plates that hug the body
    def hug(self, piece, name, chart, outline, off, lo, hi, bevel=.004, deco=(), half=True, rmax=None, base=None, **k):
        base = base or self.skin
        return self.add(piece, name, plate(base, chart, outline, off, bevel, deco, half=half, rmax=rmax), lo, hi, base=base, **k)

    def torso(self, piece, name, outline, off, y0, y1, back=False, **k):
        lo, hi = ((0, y0 - .03, -.17), (.30, y1 + .03, .06)) if back else ((0, y0 - .03, -.06), (.30, y1 + .03, .23))
        k.setdefault("only", ("spine", "pelvis", "clavicle", "neck")); k.setdefault("rmax", .235)
        return self.hug(piece, name, BAK if back else TOR, outline, off, lo, hi, half="s", **k)

    def limb(self, piece, name, seg, outline, off, **k):
        chart, a, b, only, rm = {"ua": (UA, SH, EL, ("upperarm",), .085), "fa": (FA, EL, WR, ("lowerarm",), .085), "th": (TH, HIP, KN, ("thigh", "pelvis"), .14), "thb": (THB, HIP, KN, ("thigh", "pelvis"), .14),
                                 "ca": (CA, KN, AN, ("calf",), .10), "cab": (CAB, KN, AN, ("calf",), .10)}[seg]
        lo, hi = np.minimum(a, b) - rm, np.maximum(a, b) + rm
        k.setdefault("only", only); k.setdefault("rmax", rm)
        return self.hug(piece, name, chart, outline, off, lo, hi, **k)

    # ---- shoulder plates: drawn on a sphere round the shoulder joint (s fore/aft, + = back; t up toward the neck, - down the arm), but
    # raised off the deltoid itself and solid down to it, so there is never a gap; `bulge` gives the plate its own volume in the middle
    def shoulder(self, name, outline, off=.012, bulge=.012, bevel=.004, deco=(), piece="shoulders", c=SHC, pad=.17, **k):
        ch = sphere_chart(c, .09, PR)
        k.setdefault("only", ("upperarm", "clavicle", "spine_03")); k.setdefault("stiff", .45)
        fn = plate(self.skin, ch, outline, off, bevel, [("dome", 0, .01, .12, bulge), *deco])
        front = lambda p: np.maximum(fn(p), -((p - c) @ OUT) - .035)   # not the armpit side
        return self.add(piece, name, front, c - pad, c + pad, base=self.skin, **k)

    def cap(self, piece, name, seg, outline, off=.010, bulge=.008, bevel=.004, deco=(), pad=.11, **k):
        """a cup over the knee or the point of the elbow, raised off the skin like every other plate"""
        c, R, only = {"knee": (KN + V(0, 0, -.012), np.eye(3), ("calf", "thigh")), "elbow": (EL + V(0, 0, .004), ELR, ("upperarm", "lowerarm"))}[seg]
        ch = sphere_chart(c, .06, R); z = R[:, 2]; fn = plate(self.skin, ch, outline, off, bevel, [("dome", 0, 0, .06, bulge), *deco]); k.setdefault("stiff", .7); k.setdefault("only", only)
        return self.add(piece, name, lambda p: np.maximum(np.maximum(fn(p), -((p - c) @ z) + .004), np.linalg.norm(p - c, axis=-1) - pad), c - pad, c + pad, base=self.skin, **k)

    # ---- plates cut from a faceted form (facet.py) instead of from the skin: flat faces, hard bevels, a thick edge that reaches down to the suit
    def slab(self, piece, name, form, chart, outline, off, lo, hi, bevel=.006, deco=(), half=True, tuck=.04, **k):
        return self.add(piece, name, plate(form, chart, outline, off, bevel, deco, under=0, half=half, tuck=tuck), lo, hi, base=self.skin, **k)

    def block(self, piece, name, fn, pts, pad=.012, **k):
        P = np.asarray(pts); lo, hi = P.min(0) - pad, P.max(0) + pad; lo[0] = max(lo[0], 0.0); return self.add(piece, name, fn, lo, hi, **k)

    def sphere_plate(self, piece, name, base, chart, outline, off, lo, hi, thick=.007, bevel=.003, deco=(), half="s", **k):
        return self.add(piece, name, plate(base, chart, outline, off, bevel, deco, thick=thick, half=half), lo, hi, **k)


# ---------------------------------------------------------------- shared constructions
def collar(b, off=.010, y0=1.50, y1=1.575, cls="dark", piece="chest", lip=True, front=0.0, deco=()):
    """a ring round the neck; `front` drops it toward the throat"""
    ch = round_axis((0, 0, .012), (0, 1, .035), R0=.075)
    b.hug(piece, "collar", ch, [(-.3, y0 - .012), (.3, y0 - .012), (.3, y1 + .01), (.12, y1), (.0, y1 - front), (-.0, y1 - front)], off, (0, y0 - .03, -.12), (.16, y1 + .03, .16),
          half="s", rmax=.125, deco=[("lip", .008, .003)] * lip + list(deco), cls=cls, tris=420, only=("spine", "neck", "clavicle"), stiff=.6)


def belt(b, off=.013, y0=1.0, y1=1.045, pouches=2, buckle=True, piece="chest", cls="dark"):
    b.torso(piece, "belt-f", [(-.1, y0), (.30, y0), (.30, y1), (-.1, y1)], off, y0, y1, cls=cls, tris=420, bevel=.003, deco=[("inset", .007, .003, .002)], stiff=.7)
    b.torso(piece, "belt-b", [(-.1, y0), (.30, y0), (.30, y1), (-.1, y1)], off, y0, y1, back=True, cls=cls, tris=360, bevel=.003, deco=[("inset", .007, .003, .002)], stiff=.7)
    ym = (y0 + y1) / 2
    if buckle:
        b.torso(piece, "buckle", [(-.05, y0 - .008), (.022, y0 - .008), (.032, ym), (.022, y1 + .008), (-.05, y1 + .008)], off + .009, y0, y1, cls="trim", tris=260, bevel=.004,
                deco=[("raise", [(-.03, ym - .012), (.012, ym - .012), (.018, ym), (.012, ym + .012), (-.03, ym + .012)], -.004, .003)], stiff=1)
    for i in range(pouches):   # ammunition pouches at the side and back
        th = [1.18, 1.85, 2.5][i]; r = [.178, .158, .132][i]; c = V(np.sin(th) * r, ym - .012, .02 + np.cos(th) * r); R = euler(0, th, 0)
        body = box(c, (.027, .036, .017), .006, R); flap = box(c + V(0, .02, 0) + R @ V(0, 0, .004), (.029, .02, .018), .005, R); ch = planar(c, R[:, 0], (0, 1, 0))
        fn = lambda p, body=body, flap=flap, ch=ch: np.minimum(body(p), flap(p)) + .0015 * sdf.sat(1 - np.abs(np.abs(ch(p)[..., 0]) - .012) / .002) - .002 * sdf.sat((.006 - np.hypot(ch(p)[..., 0], ch(p)[..., 1] - .004)) / .0012)
        b.add(piece, f"pouch{i}", fn, c - .06, c + .06, cls="cloth", tris=240, w={"pelvis": .8, "spine_01": .2}, vox=.0035)


def boots(b, top=.17, off=.010, cap=True, shin=True, sole=.020, cls="cloth", capdeco=(), spur=False, heavy=0.0):
    sk = b.skin
    up = lambda p: smax(smax(sk(p) - off - heavy * .5, p[..., 1] - top - .10 * np.clip((.03 - p[..., 2]) * .3, -.02, .02), .006), .006 - p[..., 1], .004) \
        - .0035 * sdf.sat(1 - np.abs(p[..., 1] - (top - .010)) / .007) + .0018 * sum(sdf.sat(1 - np.abs(p[..., 1] - y) / .0025) for y in (.112, .126, .140)) * (p[..., 2] < .09)
    b.add("feet", "upper", up, (.10, -.01, -.13), (.32, top + .03, .28), cls=cls, base=sk, tris=900, only=("foot", "ball", "calf"), stiff=.1)
    so = [(.170, -.064), (.226, -.064), (.244, -.03), (.246, .06), (.262, .14), (.262, .195), (.238, .236), (.200, .244), (.172, .222), (.156, .16), (.160, .06), (.160, -.03)]
    g = heavy

    def solefn(p):
        q = p[..., [0, 2]]; d = poly(q, so) - g; h = p[..., 1]
        tread = .006 * sdf.sat((.0045 - np.abs(((p[..., 2] + .01) % .030) - .015)) / .0015) * (h < .008)
        return cmax(d + .004 * sdf.sat(1 - np.abs(h - sole * .62) / .003), np.maximum(h - sole, -.004 + tread - h), .004)
    b.add("feet", "sole", solefn, (.13, -.02, -.09), (.29, sole + .02, .27), cls="dark", tris=520, only=("foot", "ball"), stiff=.0, vox=.0035)
    if cap:
        ch = planar((.21, 0, 0), (1, 0, 0), (0, 0, 1))
        b.hug("feet", "toecap", ch, [(-.07, .155), (-.03, .135), (.02, .135), (.07, .15), (.08, .28), (-.08, .28)], off + .008 + heavy, (.12, .0, .10), (.30, .12, .29), deco=[("lip", .008, .002), *capdeco], tris=420, only=("ball", "foot"), stiff=.1)
        b.hug("feet", "instep", ch, [(-.04, .035), (.028, .035), (.045, .09), (.03, .15), (-.035, .15), (-.05, .09)], off + .008 + heavy, (.12, .04, .0), (.28, .19, .18), deco=[("groove", [(-.06, .075), (.06, .075)], .004, .004), ("groove", [(-.06, .115), (.06, .115)], .004, .004)], tris=320, only=("foot",), stiff=.6)
        hb = planar((.2, 0, 0), (1, 0, 0), (0, 1, 0))
        b.hug("feet", "heel", hb, [(-.05, .018), (.05, .018), (.05, .07), (.03, .10), (-.03, .10), (-.05, .07)], off + .008 + heavy, (.12, .0, -.13), (.28, .13, -.015), deco=[("inset", .008, .003, .002)], tris=260, only=("foot",), stiff=.6)


def glove(b, off=.006, knuckles=True, deco=(), scale=1.0):
    """plates on the back of the hand"""
    c = (WR + V(.592, 1.06, .303)) / 2; ch = planar(WR, HX, HY); hf = b.hand
    side = lambda f: (lambda p: np.maximum(f(p), .004 - (p - c) @ HN))
    f = side(plate(hf, ch, [(-.028 * scale, .022), (.026 * scale, .022), (.034 * scale, .06), (.030 * scale, .088), (-.030 * scale, .088), (-.036 * scale, .06)], off, .003, [("ridge", [(0, .02), (0, .09)], .003, .03), ("inset", .006, .0025, .0018), *deco]))
    b.add("hands", "handplate", f, c - .075, c + .075, base=hf, tris=260, only=("hand",), stiff=1, vox=.0028)
    if knuckles:
        f = side(plate(hf, ch, [(-.036 * scale, .090), (.032 * scale, .090), (.030 * scale, .110), (-.034 * scale, .110)], off + .003, .003, [("groove", [(s, .08), (s, .12)], .003, .004) for s in (-.017, 0, .016)]))
        b.add("hands", "knuckles", f, c - .075, c + .085, base=hf, tris=240, cls="trim", only=("hand",), stiff=1, vox=.0028)


def disc(b, piece, name, c, axis, r, h, cls="dark", glow=0.0, tris=160, w=None, ring=True):
    c, u = V(*c), unit(V(*axis)); f = cyl(c - u * h, c + u * h, r)
    rad = lambda p: np.linalg.norm((p - c) - ((p - c) @ u)[..., None] * u, axis=-1)
    fn = (lambda p: f(p) + .002 * sdf.sat(1 - np.abs(rad(p) - r * .68) / .002) + (.003 * sdf.sat((r * .45 - rad(p)) / .001) if glow else 0)) if ring else f
    b.add(piece, name, fn, c - r - h - .01, c + r + h + .01, cls=cls, tris=tris, w=w, vox=min(.0032, r / 6))
    if glow:
        b.add(piece, name + "-glow", cyl(c, c + u * (h - .0012), r * glow), c - r - h, c + r + h, cls="glow", tris=60, w=w, vox=min(.0025, r / 8))


HEADW = {"head": 1.0}


def helm_base(w=.104, h=.122, l=.132, jaw=(.066, .058, .080), jy=1.628, jz=.090, k=.05, c=(0, 1.706, .048)):
    a, j = ellipsoid(c, (w, h, l)), box((0, jy, jz), jaw, .034)
    return lambda p: smin(a(p), j(p), k)


HC = sphere_chart((0, 1.69, .05), .12)
