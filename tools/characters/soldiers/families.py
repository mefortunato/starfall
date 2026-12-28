"""The eight armour families. Each function lays out one full set on a Bench; the piece names are the equipment slots."""
import numpy as np
import sdf
from sdf import V, plate, ellipsoid, box, cyl, torus, horn, blade, union, smin, smax, cmax, poly, line, rect, euler, unit, round_axis, sphere_chart, planar
from design import *
from packs import packs
from facet import Hull, curve, frame, inset, loft, mirrored, ribbon, rings, seams, slat

LEFTONLY = ("L",)


def sym_curve(half):
    """a smooth closed outline from its right half (from the first to the last point on the middle line)"""
    return curve(half + [(-s, t) for s, t in half[::-1] if s > 1e-6])


def weave(b):
    """A frontier field kit, from the art in art/terran-armor: canvas and padding first, plates second, one big shoulder, a miner's hat, a blanket roll."""
    sk = b.skin; both = lambda p: sk(np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)); sat = sdf.sat

    def one(piece, name, form, chart, line, off, lo, hi, side, tuck=.03, bevel=.007, deco=(), **k):
        """a plate or bag on one side only; it may reach over the middle"""
        b.parts.append(sdf.Part(name, piece, plate(form, chart, line, off, bevel, deco, under=0, half=False, tuck=tuck), lo, hi, base=both, side=side, **k))
    # ---- chest: a vest of fat padded bands, a plate and a bag, a broad strap across
    trunk = loft((V(0, 0, .02), V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)), [(1.00, .146, .122, .186, .186), (1.08, .146, .112, .180, .180), (1.17, .145, .106, .178, .178), (1.26, .148, .120, .198, .198), (1.36, .155, .142, .226, .226), (1.46, .124, .128, .219, .219), (1.54, .088, .090, .176, .176)])
    pads = lambda q: .003 + .013 * np.sqrt(np.abs(np.sin(np.pi * (q[..., 1] - 1.045) / .088)))
    lo, hi, tor = (0, 1.02, -.08), (.30, 1.58, .24), dict(only=("spine",), stiff=.5)
    side = [(.155, 1.535), (.172, 1.470), (.205, 1.405), (.285, 1.375), (.285, 1.040), (-.05, 1.040)]
    b.slab("chest", "vest", trunk, TOR, [(-.05, 1.500), (.050, 1.500), (.085, 1.535)] + side, pads, lo, hi, bevel=.010, half="s", cls="cloth", tris=1800, vox=.0036, tuck=.05, deco=[("groove", [(0, 1.0), (0, 1.5)], .008, .006)], **tor)
    b.slab("chest", "vestback", trunk, BAK, [(-.05, 1.545), (.085, 1.545)] + side, pads, (0, 1.02, -.20), (.30, 1.58, .08), bevel=.010, half="s", cls="cloth", tris=1400, vox=.0036, tuck=.05, **tor)
    b.hug("chest", "yoke", planar((0, 0, 0), (1, 0, 0), (0, 0, 1)), sym_curve([(0, -.120), (.080, -.112), (.140, -.080), (.166, -.012), (.142, .056), (.080, .092), (0, .104)]), .017, (0, 1.44, -.14), (.20, 1.60, .13), bevel=.008, half="s", cls="cloth", tris=560, only=("spine", "clavicle"), stiff=.4)
    neck = loft((V(0, 0, .012), V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)), [(1.44, .124, .112, .146, .146), (1.51, .106, .100, .120, .120), (1.57, .102, .102, .108, .108), (1.62, .106, .106, .110, .110)], 2); ch = round_axis((0, 0, .012), (0, 1, 0), R0=.075)
    b.slab("chest", "collar", neck, ch, curve([(.012, 1.450), (.022, 1.510), (.046, 1.572), (.100, 1.598), (.190, 1.606), (.300, 1.606), (.300, 1.450), (.150, 1.440)], 48), .004, (0, 1.42, -.15), (.18, 1.65, .18), bevel=.012, half="s", tuck=.020, cls="cloth", tris=800, w={"spine_03": 1.0}, deco=[("groove", [(.02, 1.540), (.3, 1.552)], .010, .005)])
    collar(b, off=.006, y0=1.540, y1=1.590, cls="dark", front=.014, lip=False)
    L, wide = "L", (-.20, 1.00, -.16)
    one("chest", "chestplate", trunk, TOR, [(-.040, 1.450), (.036, 1.478), (.130, 1.478), (.176, 1.440), (.182, 1.345), (.146, 1.298), (.030, 1.318), (-.040, 1.352)], .022, (-.10, 1.27, -.02), (.26, 1.51, .24), L, tris=800, deco=[("inset", .012, .004, .003)], **tor)
    ring = lambda r: curve([(.082 + r * np.cos(a), 1.396 + r * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 9)[:-1]], 24)
    one("chest", "lampring", trunk, TOR, ring(.030), .032, (.02, 1.34, .06), (.16, 1.45, .24), L, cls="trim", tris=200, only=("spine",), stiff=.9); one("chest", "lamp", trunk, TOR, ring(.020), .035, (.02, 1.34, .06), (.16, 1.45, .24), L, bevel=.004, cls="glow", tris=90, only=("spine",), stiff=.9)
    bag = lambda t0, t1, w: curve([(.108 - w, t0), (.108, t0 - .003), (.108 + w, t0), (.108 + w + .003, (t0 + t1) / 2), (.108 + w, t1), (.108, t1 + .003), (.108 - w, t1), (.108 - w - .003, (t0 + t1) / 2)], 40)
    one("chest", "bag", trunk, TOR, bag(1.285, 1.412, .046), .050, (.03, 1.25, .02), (.22, 1.45, .28), "R", bevel=.012, cls="cloth", tris=420, only=("spine",), stiff=.8); one("chest", "bagflap", trunk, TOR, bag(1.352, 1.422, .050), .057, (.03, 1.32, .02), (.22, 1.46, .28), "R", bevel=.010, cls="cloth", tris=360, only=("spine",), stiff=.8)
    line = ribbon([(-.142, 1.560), (-.118, 1.500), (-.040, 1.392), (.080, 1.262), (.190, 1.176), (.290, 1.128)], .021, 22)
    one("chest", "strap", trunk, TOR, line, .031, (-.19, 1.08, -.05), (.26, 1.58, .26), L, tuck=.02, cls="dark", tris=760, **tor); one("chest", "strapback", trunk, BAK, line, .031, (-.19, 1.08, -.20), (.26, 1.58, .06), L, tuck=.02, cls="dark", tris=700, **tor)
    b.hug("chest", "straptop", planar((0, 0, 0), (1, 0, 0), (0, 0, 1)), [(.098, -.10), (.142, -.10), (.142, .09), (.098, .09)], .028, (.07, 1.44, -.12), (.17, 1.62, .11), bevel=.006, cls="dark", tris=260, side="R", only=("spine", "clavicle"), stiff=.4)
    one("chest", "backplate", trunk, BAK, [(-.078, 1.288), (-.088, 1.300), (-.088, 1.448), (-.076, 1.462), (.076, 1.462), (.088, 1.448), (.088, 1.300), (.078, 1.288)], .026, (-.14, 1.26, -.21), (.14, 1.49, .0), L, tris=520, deco=[("inset", .012, .004, .003)], **tor)
    belt(b, off=.024, y0=.996, y1=1.044, pouches=0, buckle=False)
    b.torso("chest", "buckle", rect(0, 1.020, .078, .062, .006), .037, .97, 1.07, cls="trim", tris=200, bevel=.006, deco=[("raise", rect(0, 1.020, .050, .034, .004), -.004, .002)], only=("pelvis", "spine"), stiff=1)
    th = 1.02; c = V(np.sin(th) * .204, .982, .02 + np.cos(th) * .186); R = euler(0, th, -.03); bx = lambda c, w, h, d: c + np.array([(x * w, y * h, z * d) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) @ R.T
    for nm, q in (("pouch", bx(c, .046, .060, .026)), ("flap", bx(c + R @ V(0, .036, .004), .050, .030, .028))):
        b.block("chest", nm, Hull(q, .010), q, cls="cloth", tris=170, w={"pelvis": .8, "spine_01": .2})
    # the blanket roll: a spiral at the ends, two bands round it
    rl = V(0, 1.106, -.166); half = .190; W = {"spine_01": .7, "pelvis": .3}

    def roll(p):
        y, z = p[..., 1] - rl[1], p[..., 2] - rl[2]; r = np.hypot(y, z); a = np.arctan2(y, z) / (2 * np.pi); turn = np.abs((r / .0165 - a) % 1 - .5); x = np.abs(p[..., 0])
        return cmax(r - .064 - .003 * np.sin(x * 60 + 6.28 * a), x - half + .007 * sat((.17 - (.5 - turn)) / .08), .014)
    b.add("chest", "blanket", roll, (0, 1.02, -.25), (.21, 1.19, -.08), cls="cloth", tris=800, w=W, vox=.0034)
    b.add("chest", "band", lambda p: cmax(np.hypot(p[..., 1] - rl[1], p[..., 2] - rl[2]) - .0715, np.abs(p[..., 0] - .092) - .015, .004), (.06, 1.02, -.25), (.13, 1.19, -.08), cls="dark", tris=240, w=W)
    # ---- shoulders: padded sleeves rolled above the elbow; two stacked plates on his left, a patch on his right
    fu, ff = frame(SH, EL), frame(EL, WR); uo, fo = round_axis(SH, EL, front=fu[3], out=fu[2], R0=.055), round_axis(EL, WR, front=ff[3], out=ff[2], R0=.045); lo, hi = np.minimum(SH, EL) - .16, np.maximum(SH, EL) + .16
    sleeve = loft(fu, [(-.06, .088, .084, .068, .08), (.02, .092, .086, .076, .082), (.10, .078, .078, .070, .076), (.20, .074, .068, .062, .068)]); arm = dict(only=("upperarm", "clavicle"), stiff=.15)
    b.slab("shoulders", "sleeve", sleeve, uo, [(-.3, -.035), (.3, -.035), (.3, .205), (-.3, .205)], lambda q: .004 * np.sin(q[..., 1] * 95 + 14 * np.abs(q[..., 0])), lo, hi, bevel=.006, tuck=.03, cls="cloth", tris=800, **arm)
    rc = fu[0] + fu[1] * .196 + fu[2] * .006
    b.add("shoulders", "cuff", lambda p: torus(rc, fu[1], .062, .0195)(p) + .003 * np.sin(9 * np.arctan2((p - rc) @ fu[3], (p - rc) @ fu[2])), rc - .10, rc + .10, cls="cloth", tris=560, only=("upperarm",), stiff=.5)
    sw = {"clavicle_l": .5, "upperarm_l": .5}
    up = loft(fu, [(-.125, .086, .080, .066, .08), (-.085, .114, .104, .096, .10), (-.03, .124, .114, .112, .10), (.06, .124, .114, .118, .10)], 2.6); low = loft(fu, [(.02, .104, .098, .094, .09), (.16, .096, .090, .088, .09)], 2.6)
    one("shoulders", "plate", up, uo, [(-.108, -.112), (.108, -.112), (.124, -.095), (.128, .036), (.112, .052), (-.112, .052), (-.128, .036), (-.124, -.095)], .0, lo, hi, L, tuck=.017, bevel=.008, tris=900, w=sw)
    one("shoulders", "stripe", up, uo, [(-.134, -.066), (.134, -.066), (.134, -.008), (-.134, -.008)], .004, lo, hi, L, tuck=.012, bevel=.004, cls="second", tris=620, w=sw)
    one("shoulders", "lining", up, uo, [(-.100, -.106), (.100, -.106), (.112, .030), (-.112, .030)], -.016, lo, hi, L, tuck=.05, bevel=.012, cls="dark", tris=420, w=sw)
    one("shoulders", "lower", low, uo, [(-.102, .02), (.102, .02), (.108, .124), (.092, .142), (-.092, .142), (-.108, .124)], .0, lo, hi, L, tuck=.016, bevel=.008, tris=760, w={"clavicle_l": .2, "upperarm_l": .8})
    one("shoulders", "patch", sleeve, uo, curve([(0, -.070), (.050, -.060), (.062, .0), (.050, .070), (0, .084), (-.050, .070), (-.062, .0), (-.050, -.060)]), .013, lo, hi, "R", bevel=.010, cls="cloth", tris=420, only=("upperarm", "clavicle"), stiff=.4, deco=[("inset", .012, .005, .004)])
    # ---- hands
    guard = loft(ff, [(.02, .066, .054, .064, .054), (.13, .057, .050, .058, .05), (.27, .044, .042, .044, .04)], 3); lo, hi = np.minimum(EL, WR) - .11, np.maximum(EL, WR) + .11
    b.slab("hands", "guard", guard, fo, [(-.076, .040), (.076, .040), (.092, .062), (.080, .226), (-.080, .226), (-.092, .062)], .003, lo, hi, bevel=.008, tris=620, only=("lowerarm",), stiff=.9, deco=[("inset", .012, .004, .003)])
    b.slab("hands", "wrist", guard, fo, [(-.3, .218), (.3, .218), (.3, .248), (-.3, .248)], .004, lo, hi, bevel=.006, tuck=.02, cls="second", tris=320, only=("lowerarm",), stiff=.9)
    glove(b, off=.010, knuckles=False)
    # ---- legs: baggy trousers gathered under the knee, fat knee pads, plain shins, one thigh plate
    def slacks(p):
        x, y, z = np.abs(p[..., 0]), p[..., 1], p[..., 2]; g = lambda m, w: np.exp(-((y - m) / w) ** 2)
        fold = np.sin(y * 105 + 26 * z + 11 * x) * (.0045 * g(.62, .05) + .006 * g(.40, .06) + .003 * g(.86, .10)) + .002 * np.sin(y * 48 - 30 * x + 20 * z)
        off = (.021 + .012 * g(.400, .050) + .010 * g(.610, .055) + fold) * (.35 + .65 * sat(x / .05))
        return smax(smax(sk(p) - off, y - 1.012, .006), .338 - y, .010)
    b.add("legs", "trousers", slacks, (0, .31, -.18), (.30, 1.04, .22), cls="cloth", base=sk, far=.34, tris=2400, only=("thigh", "calf", "pelvis"), stiff=0, vox=.0045)
    ft, fc = frame(HIP, KN), frame(KN, AN); ho = round_axis(HIP, KN, front=ft[3], out=ft[2], R0=.085)
    thigh = loft(ft, [(.02, .160, .116, .118, .12), (.18, .158, .106, .120, .12), (.34, .134, .096, .108, .10)], 2.6)
    one("legs", "thighplate", thigh, ho, [(-.050, .080), (.060, .080), (.092, .112), (.090, .262), (.062, .300), (-.050, .300), (-.076, .262), (-.078, .112)], .004, HIP - V(.06, .36, .17), HIP + V(.22, .02, .20), L, tuck=.04, bevel=.009, tris=620, only=("thigh",), stiff=.8, deco=[("inset", .013, .004, .003)])
    c = KN + V(0, .004, .056); pad = lambda k: ellipsoid(c, (.066 * k, .084 * k, .056 * k))
    b.add("legs", "kneepad", lambda p: np.minimum(np.maximum(pad(1)(p), .022 - (p - c)[..., 2] - .03), np.maximum(pad(.80)(p - V(0, 0, .016)), -(p - c)[..., 2])), c - .11, c + .11, cls="dark", base=sk, tris=520, w={"calf_l": .5, "thigh_l": .5})
    shin = loft(fc, [(.12, .086, .10, .082, .066), (.24, .080, .09, .076, .060), (.375, .070, .07, .064, .050)], 3); lo, hi = np.minimum(KN, AN) - .15, np.maximum(KN, AN) + .15
    b.slab("legs", "shin", shin, CA, [(-.052, .150), (.052, .150), (.064, .166), (.054, .350), (.042, .366), (-.042, .366), (-.054, .350), (-.064, .166)], .0, lo, hi, bevel=.009, tuck=.045, tris=520, only=("calf",), stiff=.8, deco=[("inset", .012, .004, .003)])
    # ---- boots: high, heavy, a thick treaded sole
    toe = ellipsoid((.212, .042, .146), (.060, .056, .108)); sole = curve([(.198, -.082), (.242, -.070), (.258, -.01), (.262, .080), (.282, .160), (.264, .236), (.214, .264), (.166, .240), (.144, .160), (.146, .080), (.144, -.01), (.158, -.070)])
    boot = lambda p: smin(sk(p) - .015 + .005 * sat((p[..., 1] - .12) / .06) - .010 * sat((p[..., 1] - .315) / .02), toe(p), .02)
    b.add("feet", "upper", lambda p: smax(smax(boot(p), p[..., 1] - .345, .008), .02 - p[..., 1], .004), (.08, -.01, -.15), (.32, .37, .29), cls="dark", base=sk, far=.30, tris=1000, only=("foot", "ball", "calf"), stiff=.05, vox=.0045)
    b.add("feet", "sole", lambda p: cmax(poly(p[..., [0, 2]], sole), np.abs(p[..., 1] - .018) - .022 + .009 * sat((.006 - np.abs(((p[..., 2] + .01) % .034) - .017)) / .0015) * (p[..., 1] < .008), .006), (.12, -.02, -.11), (.31, .06, .29), cls="dark", tris=520, only=("foot", "ball"), stiff=0, vox=.0035)
    b.add("feet", "toecap", lambda p: cmax(boot(p) - .006, np.maximum(.168 + .25 * p[..., 1] - p[..., 2], .034 - p[..., 1]), .006), (.12, .01, .13), (.32, .13, .29), base=sk, tris=360, only=("ball", "foot"), stiff=.2)
    b.add("feet", "heel", lambda p: cmax(boot(p) - .007, np.maximum(np.maximum(p[..., 2] + .020, p[..., 1] - .118), .034 - p[..., 1]), .006), (.12, .01, -.13), (.30, .15, .02), base=sk, tris=260, only=("foot",), stiff=.6)
    # ---- helm: a hard hat with a brim and a lamp over a round window
    H = dict(w=HEADW, vox=.003); dome = ellipsoid((0, 1.738, .044), (.120, .126, .136))
    brim = lambda p: np.hypot(p[..., 0] / .158, (p[..., 2] - .045) / np.where(p[..., 2] > .045, .218, .172))

    def hat(p):
        e = brim(p); y = 1.752 - .040 * sat((e - .72) / .28) ** 1.3 + .010 * sat((p[..., 2] - .15) / .1)
        return smin(cmax(dome(p), 1.742 - p[..., 1], .004), cmax((e - 1) * .16, np.abs(p[..., 1] - y) - .0085, .006), .012)
    b.add("head", "hat", hat, (0, 1.68, -.15), (.18, 1.89, .29), tris=1300, **H)
    b.add("head", "ridge", lambda p: cmax(cmax(dome(p) - .011, p[..., 0] - .020, .006), np.maximum(1.768 - p[..., 1], -dome(p) - .02), .004), (0, 1.74, -.13), (.05, 1.90, .22), tris=360, **H)
    b.add("head", "hatband", lambda p: cmax(dome(p) - .006, np.abs(p[..., 1] - 1.766) - .010, .003), (0, 1.74, -.13), (.15, 1.80, .22), cls="second", tris=460, **H)
    a = V(0, 1.808, .140); u = unit(V(0, .10, 1)); far = lambda p: np.linalg.norm((p - a) - ((p - a) @ u)[..., None] * u, axis=-1)
    b.add("head", "lamp", lambda p: np.maximum(cyl(a, a + u * .062, .040, rnd=.005)(p), -np.maximum(far(p) - .029, .052 - (p - a) @ u)), (0, 1.74, .10), (.06, 1.88, .24), cls="trim", tris=360, **H)
    b.add("head", "lampglass", cyl(a, a + u * .056, .0295), (0, 1.74, .10), (.05, 1.88, .24), cls="glow", tris=140, **H)
    skull, bowl = helm_base(.108, .120, .130, jaw=(.062, .058, .070), jy=1.630, jz=.070, k=.05, c=(0, 1.690, .040)), ellipsoid((0, 1.655, .082), (.086, .112, .128))
    form = lambda p: smin(skull(p), bowl(p), .02); window = lambda p: np.maximum((((np.abs(p[..., 0]) / .068) ** 3 + (np.abs(p[..., 1] - 1.668) / .076) ** 3) ** (1 / 3) - 1) * .066, .06 - p[..., 2])
    b.add("head", "shell", lambda p: smax(np.maximum(form(p), -np.maximum(window(p), -form(p) - .012)), np.maximum(p[..., 1] - 1.752, 1.566 - p[..., 1]), .006), (0, 1.54, -.13), (.15, 1.77, .25), cls="dark", tris=1000, **H)
    b.add("head", "frame", lambda p: cmax(form(p) - .008, np.maximum(np.abs(window(p) - .006) - .007, .064 - p[..., 2]), .004), (0, 1.54, .04), (.12, 1.77, .25), cls="dark", tris=620, **H)
    b.add("head", "visor", lambda p: np.maximum(np.maximum(form(p) + .003, window(p) - .002), -form(p) - .02), (0, 1.56, .04), (.10, 1.77, .25), cls="visor", tris=420, **H)
    disc(b, "head", "ear", (.106, 1.662, .034), (1, 0, 0), .034, .012, cls="dark", w=HEADW, tris=160)


def base(b):
    """What a soldier has on with nothing equipped: a load harness, soft boots, and the open headset worn by those who show their face."""
    collar(b, off=.009, y0=1.505, y1=1.560, cls="cloth", deco=[("inset", .009, .003, .002)])
    belt(b, off=.010, cls="cloth", pouches=2)
    for back in (False, True):   # shoulder straps joined by a chest and a back band
        b.torso("chest", f"strap{back:d}", [(.100, 1.04), (.128, 1.04), (.122, 1.30), (.112, 1.505), (.080, 1.505), (.094, 1.30)], .011, 1.03, 1.50, back=back, cls="cloth", tris=420, bevel=.003, deco=[("inset", .006, .0025, .0018)], stiff=.25)
        b.torso("chest", f"band{back:d}", [(-.05, 1.262), (.30, 1.262), (.30, 1.290), (-.05, 1.290)], .009, 1.24, 1.30, back=back, cls="cloth", tris=300, bevel=.003, deco=[("inset", .006, .0025, .0018)], stiff=.3)
        b.torso("chest", f"clip{back:d}", rect(.106, 1.277, .036, .040, .006), .0155, 1.24, 1.31, back=back, cls="dark", tris=120, bevel=.003, deco=[("raise", rect(.106, 1.277, .020, .020, .003), -.003, .002)], stiff=.6)
    b.torso("chest", "radio", rect(.120, 1.385, .040, .066, .007), .030, 1.35, 1.42, cls="dark", tris=220, bevel=.004, deco=[("groove", [(.108, y), (.132, y)], .004, .003) for y in (1.372, 1.381, 1.390)] + [("bolt", .120, 1.407, .005, .002)], stiff=.8)
    boots(b, top=.250, off=.014, cap=False, heavy=.003)
    ch = planar((.21, 0, 0), (1, 0, 0), (0, 0, 1))
    b.hug("feet", "toe", ch, [(-.07, .165), (.07, .165), (.08, .28), (-.08, .28)], .020, (.12, .0, .10), (.30, .12, .29), deco=[("inset", .007, .0025, .002)], cls="dark", tris=260, only=("ball", "foot"), stiff=.1)
    for t in (.300, .352):   # straps round the shaft
        b.limb("feet", f"strap{t:.2f}", "ca", [(-.3, t), (.3, t), (.3, t + .020), (-.3, t + .020)], .021, cls="dark", tris=240, bevel=.003, only=("calf", "foot"))
    # the open headset: brow band, ear cups, a boom and an eyepiece
    bnd = lambda p: b.skin(p)
    skull = helm_base(.100, .116, .126, jaw=(.05, .05, .06), jy=1.65, jz=.07)
    b.sphere_plate("headopen", "band", skull, HC, [(-.45, .062), (.45, .050), (.45, .076), (.20, .084), (-.45, .092)], .0, (0, 1.66, -.12), (.14, 1.86, .23), thick=.009, bevel=.003, cls="plate", tris=700, w=HEADW, deco=[("raise", [(-.1, .068), (.05, .068), (.06, .078), (.05, .086), (-.1, .086)], .004, .003), ("groove", [(.09, .03), (.09, .11)], .003, .003)])
    b.sphere_plate("headopen", "nape", skull, HC, [(.24, .010), (.30, -.055), (.45, -.070), (.45, .070), (.24, .070)], .0, (0, 1.58, -.12), (.14, 1.80, .06), thick=.010, bevel=.003, cls="plate", tris=520, w=HEADW, deco=[("inset", .010, .003, .002), ("raise", [(.31, -.030), (.42, -.036), (.42, .010), (.31, .010)], -.004, .003)])
    disc(b, "headopen", "cup", (.092, 1.690, .040), (1, .05, 0), .032, .013, glow=.30, w=HEADW, tris=300)
    b.add("headopen", "boom", horn([(.100, 1.672, .050), (.092, 1.640, .095), (.064, 1.622, .140), (.040, 1.618, .156)], .0042, .0036), (.02, 1.60, .03), (.12, 1.69, .18), cls="dark", tris=160, w=HEADW, vox=.0024, side="L")


def aegis(b):
    """Fortress plate: slab sides, stepped edges, a high gorget and a slit helm."""
    b.torso("chest", "breast", [(-.05, 1.470), (.050, 1.478), (.078, 1.512), (.150, 1.508), (.190, 1.440), (.226, 1.350), (.240, 1.262), (.180, 1.210), (.110, 1.176), (-.05, 1.176)], .030, 1.17, 1.51, bevel=.007,
            deco=[("tilt", (0, 1.34), (0, 1), .06), ("raise", [(-.1, 1.440), (.060, 1.440), (.098, 1.396), (.086, 1.300), (.046, 1.240), (-.1, 1.240)], .010, .010), ("raise", [(.112, 1.470), (.152, 1.460), (.196, 1.352), (.208, 1.282), (.128, 1.262), (.116, 1.330)], .007, .007), ("groove", [(.112, 1.366), (.24, 1.352)], .004, .005),
                  *[("bolt", x, y, .0065, .003) for x, y in ((.092, 1.490), (.172, 1.440), (.216, 1.282), (.122, 1.200))]], tris=1500, stiff=.5, paint=lambda p: (np.abs(TOR(p)[..., 1] - 1.222) < .009) * (TOR(p)[..., 0] < .15))
    b.torso("chest", "core", [(-.03, 1.300), (.024, 1.300), (.040, 1.340), (.024, 1.384), (-.03, 1.384)], .049, 1.29, 1.39, cls="dark", tris=200, bevel=.003, stiff=.5)
    b.torso("chest", "corelight", [(-.03, 1.316), (.014, 1.316), (.025, 1.341), (.014, 1.366), (-.03, 1.366)], .052, 1.29, 1.39, cls="glow", tris=70, bevel=.001, stiff=.5)
    for i, y in enumerate((1.158, 1.096)):
        b.torso("chest", f"fauld{i}", [(-.05, y - .056), (.070, y - .052), (.160, y - .030), (.235, y - .010), (.235, y + .030), (-.05, y + .024)], .022 - i * .003, y - .06, y + .03, deco=[("lip", .010, .004), ("groove", [(.082, y - .1), (.082, y + .1)], .004, .004), ("bolt", .20, y, .005, .002)], tris=520, stiff=.45, bevel=.005)
    b.torso("chest", "back", [(-.05, 1.500), (.120, 1.500), (.186, 1.440), (.232, 1.330), (.240, 1.230), (.160, 1.150), (-.05, 1.130)], .024, 1.13, 1.5, back=True, bevel=.007, deco=[("lip", .010, .004), ("groove", [(.0, 1.23), (.24, 1.27)], .004, .005), ("raise", [(.120, 1.450), (.170, 1.420), (.200, 1.320), (.120, 1.300)], .006, .006)], tris=900, stiff=.5)
    for sx in (.062,):   # twin reactor stacks
        c = V(sx, 1.345, -.138); st = box(c, (.043, .108, .036), .012, None, .06); ch = planar(c, (1, 0, 0), (0, 1, 0))
        b.add("chest", "stack", lambda p: st(p) + .006 * sdf.sat((.0045 - np.abs(((ch(p)[..., 1] + .2) % .020) - .010)) / .0015) * (np.abs(ch(p)[..., 0]) < .026) * (ch(p)[..., 1] < .03) * (p[..., 2] < c[2]) - .004 * sdf.sat(.5 - poly(ch(p), rect(0, .066, .05, .036, .008)) / .003), c - .14, c + .14, cls="second", tris=560, w={"spine_03": 1.0})
        disc(b, "chest", "vent", (sx, 1.458, -.138), (0, 1, -.1), .024, .010, glow=.55, w={"spine_03": 1.0})
    belt(b, off=.018, y0=.992, y1=1.044, pouches=0)
    b.torso("chest", "plackard", [(-.05, .900), (.036, .910), (.074, .960), (.080, 1.006), (-.05, 1.006)], .018, .90, 1.0, deco=[("inset", .009, .003, .003), ("ridge", [(0, .88), (0, 1.02)], .006, .04)], tris=300, only=("pelvis",), stiff=.8)
    # gorget: a raised wall round the neck, part of the shoulders
    ch = round_axis((0, 0, .012), (0, 1, .035), R0=.075)
    b.hug("shoulders", "gorget", ch, [(-.4, 1.470), (.4, 1.470), (.4, 1.620), (.14, 1.612), (.05, 1.566), (-.4, 1.560)], .032, (0, 1.44, -.17), (.19, 1.64, .19), half="s", rmax=.18, deco=[("lip", .010, .005), ("groove", [(.12, 1.4), (.13, 1.7)], .004, .005), ("bolt", .20, 1.575, .006, .003)], cls="second", tris=700, only=("spine", "neck", "clavicle"), stiff=.75, bevel=.006)
    dome = [(-.130, -.030), (-.128, .070), (-.084, .128), (.084, .128), (.128, .070), (.130, -.030), (.100, -.078), (-.100, -.078)]
    b.shoulder("pauldron", dome, .024, .030, bevel=.007, deco=[("raise", [(-.092, -.020), (-.090, .050), (-.056, .088), (.056, .088), (.090, .050), (.092, -.020), (.070, -.046), (-.070, -.046)], .010, .010), ("lip", .010, .004), ("groove", [(-.14, .020), (.14, .020)], .004, .005), *[("bolt", s, .016, .0055, .003) for s in (-.110, .110)]], tris=1200, stiff=.6,
               paint=lambda p: np.abs(sphere_chart(SHC, .09, PR)(p)[..., 1] - .062) < .010)
    b.shoulder("lame", [(-.106, -.128), (0, -.140), (.106, -.128), (.112, -.060), (-.112, -.060)], .020, .010, deco=[("lip", .009, .004), ("bolt", -.08, -.10, .005, .002), ("bolt", .08, -.10, .005, .002)], tris=420, cls="second", bevel=.005)
    b.limb("hands", "rerebrace", "ua", [(.000, .140), (.180, .140), (.190, .190), (.150, .232), (.030, .232), (-.010, .190)], .016, deco=[("lip", .008, .003), ("inset", .016, .003, .003)], tris=420, bevel=.005)
    b.cap("hands", "elbow", "elbow", [(-.050, -.052), (.050, -.052), (.062, .010), (.040, .064), (-.040, .064), (-.062, .010)], .016, .012, bevel=.006, deco=[("raise", rect(0, 0, .056, .056, .014), .006, .006), ("bolt", 0, 0, .010, .003)], tris=380)
    b.limb("hands", "vambrace", "fa", [(-.060, .050), (.200, .050), (.200, .232), (.150, .262), (-.010, .262), (-.060, .232)], .022, bevel=.007, deco=[("raise", [(.000, .080), (.136, .080), (.126, .200), (.100, .226), (.036, .226), (.010, .200)], .010, .008), ("lip", .009, .004), ("groove", [(-.1, .150), (.0, .150)], .004, .004), ("groove", [(.136, .150), (.21, .150)], .004, .004)], tris=950, paint=lambda p: np.abs(FA(p)[..., 1] - .070) < .008)
    b.limb("hands", "vamlight", "fa", [(.056, .105), (.080, .105), (.080, .150), (.056, .150)], .0335, cls="glow", tris=50, bevel=.001)
    glove(b, off=.011, scale=1.12)
    b.limb("legs", "tasset", "th", [(.010, -.010), (.090, -.076), (.180, -.080), (.236, -.040), (.236, .110), (.180, .160), (.070, .160), (.014, .100)], .034, bevel=.007, deco=[("lip", .010, .004), ("raise", [(.060, .000), (.180, -.020), (.196, .080), (.150, .116), (.080, .116)], .007, .007), ("bolt", .200, -.030, .006, .003)], tris=620, stiff=.6)
    b.limb("legs", "cuisse", "th", [(-.108, .140), (-.020, .120), (.180, .150), (.186, .280), (.140, .370), (.060, .396), (-.060, .396), (-.108, .330)], .024, bevel=.007, deco=[("raise", [(-.050, .170), (.120, .175), (.128, .270), (.080, .345), (-.036, .345), (-.060, .270)], .009, .009), ("lip", .009, .003), ("groove", [(-.1, .262), (-.056, .262)], .004, .004), ("groove", [(.13, .262), (.2, .262)], .004, .004)], tris=1000, paint=lambda p: np.abs(TH(p)[..., 1] - .192) < .008)
    b.limb("legs", "ham", "thb", [(-.085, .160), (.085, .160), (.086, .310), (.050, .350), (-.050, .350), (-.086, .310)], .012, cls="second", deco=[("inset", .010, .003, .003), ("groove", [(-.1, .24), (.1, .24)], .004, .005)], tris=360)
    b.cap("legs", "knee", "knee", [(-.070, -.020), (-.060, .066), (-.026, .092), (.026, .092), (.060, .066), (.070, -.020), (.044, -.082), (-.044, -.082)], .024, .016, bevel=.007, deco=[("raise", [(-.044, -.010), (-.034, .048), (.034, .048), (.044, -.010), (.026, -.050), (-.026, -.050)], .009, .008), ("lip", .008, .003)], tris=560)
    b.limb("legs", "greave", "ca", [(-.100, .090), (-.050, .062), (.050, .062), (.100, .090), (.112, .250), (.096, .372), (-.096, .372), (-.112, .250)], .027, bevel=.007, deco=[("ridge", [(0, .05), (0, .40)], .008, .05), ("raise", [(-.060, .120), (.060, .120), (.066, .250), (.046, .330), (-.046, .330), (-.066, .250)], .008, .008), ("lip", .009, .004)], tris=950, paint=lambda p: np.abs(CA(p)[..., 1] - .350) < .008)
    b.limb("legs", "calfplate", "cab", [(-.090, .070), (.090, .070), (.094, .220), (.070, .350), (-.070, .350), (-.094, .220)], .020, bevel=.006, cls="second", deco=[("lip", .009, .003), *[("groove", [(-.044, t), (.044, t)], .007, .006) for t in (.130, .152, .174, .196)]], tris=560)
    boots(b, top=.150, off=.016, heavy=.012, sole=.026, capdeco=[("bolt", 0, .19, .007, .003)])
    # helm: a slab-faced great helm with a T slit
    base = helm_base(.110, .124, .134, jaw=(.078, .072, .086), jy=1.630, jz=.086, k=.03)
    slit = [(-.3, .006), (.120, .012), (.126, .034), (-.3, .036)]
    b.sphere_plate("head", "shell", base, HC, [(-.45, -.098), (.12, -.108), (.45, -.085), (.45, .30), (-.45, .30)], .004, (0, 1.53, -.13), (.17, 1.89, .26), thick=.015, bevel=.004, tris=2500, w=HEADW, vox=.0032,
                   deco=[("raise", slit, -.016, .003), ("raise", [(-.1, -.09), (.007, -.09), (.007, .012), (-.1, .012)], -.012, .003), ("ridge", [(-.1, .050), (.14, .048), (.20, .040)], .012, .016), ("raise", [(.018, -.012), (.110, -.010), (.128, -.050), (.100, -.090), (.018, -.096)], .006, .005), ("raise", [(-.1, .070), (.030, .070), (.040, .30), (-.1, .30)], .009, .006), ("groove", [(.17, -.12), (.18, .04), (.26, .12)], .004, .005),
                         *[("groove", [(.040, y), (.078, y - .002)], .006, .007) for y in (-.040, -.054, -.068)], ("bolt", .150, .012, .006, .003), ("bolt", .150, -.06, .005, .002)], paint=lambda p: (np.abs(HC(p)[..., 0]) < .016) * (HC(p)[..., 1] > .07))
    b.sphere_plate("head", "visor", base, HC, [(-.3, -.006), (.130, .000), (.136, .046), (-.3, .048)], -.006, (0, 1.6, 0), (.17, 1.82, .26), thick=.004, bevel=.001, cls="glow", tris=260, w=HEADW)
    b.sphere_plate("head", "mouth", base, HC, [(-.1, -.09), (.012, -.09), (.012, .0), (-.1, .0)], -.006, (0, 1.55, 0), (.05, 1.70, .26), thick=.004, bevel=.001, cls="dark", tris=100, w=HEADW)
    disc(b, "head", "ear", (.118, 1.690, .040), (1, 0, 0), .032, .012, w=HEADW, cls="second", tris=220)


def scrapmail(b):
    """Salvage plate: mismatched riveted sheets, straps and a welded mask."""
    riv = lambda pts, r=.0055, h=.003: [("bolt", x, y, r, h) for x, y in pts]
    b.torso("chest", "breast", [(-.05, 1.440), (.090, 1.462), (.150, 1.490), (.176, 1.430), (.204, 1.350), (.216, 1.268), (.120, 1.236), (-.05, 1.250)], .020, 1.23, 1.49, bevel=.003,
            deco=[("lip", .007, .003), ("ridge", [(-.1, 1.352), (.23, 1.322)], .006, .010), ("raise", rect(.060, 1.400, .085, .060, .006, .12), .005, .003), ("raise", [(.110, 1.340), (.196, 1.326), (.200, 1.268), (.116, 1.254)], .006, .003)] + riv([(.026, 1.424), (.094, 1.430), (.096, 1.378), (.028, 1.372), (.122, 1.328), (.186, 1.318), (.190, 1.280), (.124, 1.266), (.152, 1.462), (.02, 1.27)]), tris=1400, stiff=.45,
            paint=lambda p: (TOR(p)[..., 0] > .016) * (TOR(p)[..., 0] < .104) * (np.abs(TOR(p)[..., 1] - 1.40) < .030))
    b.torso("chest", "bellyplate", [(-.05, 1.090), (.080, 1.086), (.120, 1.130), (.126, 1.222), (-.05, 1.240)], .015, 1.09, 1.24, cls="second", bevel=.003, deco=[("lip", .006, .003), *[("ridge", [(-.1, y), (.2, y)], .005, .007) for y in (1.125, 1.165, 1.205)]] + riv([(.106, 1.145), (.108, 1.185), (.106, 1.215)], .0045), tris=520, stiff=.5)
    b.torso("chest", "strapx", [(.150, 1.080), (.180, 1.090), (.090, 1.500), (.060, 1.500)], .0265, 1.08, 1.5, cls="cloth", tris=420, bevel=.003, deco=[("inset", .006, .0025, .002)], stiff=.35)
    b.torso("chest", "ribside", [(.160, 1.250), (.262, 1.262), (.262, 1.110), (.150, 1.100)], .010, 1.1, 1.26, cls="cloth", deco=[("groove", [(x, 1.0), (x - .02, 1.3)], .006, .004) for x in (.18, .20, .22, .24, .26)] + [("groove", [(.1, y), (.3, y)], .006, .004) for y in (1.13, 1.16, 1.19, 1.22)], tris=300)
    b.torso("chest", "back", [(-.05, 1.480), (.130, 1.488), (.190, 1.400), (.222, 1.290), (.140, 1.200), (-.05, 1.170)], .016, 1.17, 1.49, back=True, bevel=.003, deco=[("lip", .007, .003), ("raise", rect(.090, 1.300, .13, .10, .006, -.08), .005, .003)] + riv([(.036, 1.340), (.146, 1.342), (.146, 1.262), (.036, 1.262), (.12, 1.46)]), tris=700, stiff=.45)
    c = V(.02, 1.36, -.135)   # an open-frame engine pack: tank, exhausts
    b.add("chest", "tank", cyl((-.050, 1.330, -.140), (.062, 1.330, -.140), .042, rnd=.012), (-.10, 1.27, -.20), (.11, 1.39, -.08), cls="second", tris=360, w={"spine_03": 1.0}, side="L")
    b.add("chest", "tankband", union(cyl((-.030, 1.330, -.140), (-.018, 1.330, -.140), .0455), cyl((.030, 1.330, -.140), (.042, 1.330, -.140), .0455)), (-.10, 1.27, -.20), (.11, 1.39, -.08), cls="dark", tris=240, w={"spine_03": 1.0}, side="L")
    b.add("chest", "exhaust", horn([(.066, 1.360, -.125), (.082, 1.440, -.150), (.090, 1.530, -.180)], .014, .017), (.03, 1.33, -.22), (.13, 1.57, -.09), cls="trim", tris=220, w={"spine_03": 1.0})
    b.add("chest", "exhaustglow", cyl((.0893, 1.522, -.1773), (.0902, 1.5355, -.182), .0135), (.05, 1.49, -.22), (.13, 1.57, -.13), cls="glow", tris=50, w={"spine_03": 1.0}, vox=.0025)
    belt(b, off=.014, cls="cloth", pouches=3)
    dome = [(-.112, -.030), (-.112, .064), (-.054, .112), (.060, .108), (.112, .052), (.110, -.040), (.040, -.062), (-.070, -.056)]
    b.shoulder("pauldron", dome, .016, .018, bevel=.003, side="L", deco=[("lip", .008, .004), ("ridge", [(-.12, .010), (.12, .030)], .006, .010), ("raise", rect(.030, .058, .10, .050, .005, .2), .005, .003)] + riv([(-.090, -.020), (-.090, .050), (.090, -.024), (.092, .044), (-.010, .046), (.066, .074), (0, -.040)]), tris=900)
    for i, (fa, up) in enumerate(((-.050, .040), (0, .046), (.050, .040))):
        a = SHC + PR @ (unit(V(fa, up, .10)) * .080); d = unit(PR @ V(fa, up + .01, .10))
        b.add("shoulders", f"spike{i}", horn([a, a + d * .055, a + d * .095], .015, .001), a - .12, a + .13, cls="trim", tris=120, w={"clavicle_l": .55, "upperarm_l": .45}, side="L")
    for i in range(3):   # the other shoulder: tyre-tread lames
        t = .070 - i * .056
        b.shoulder(f"tread{i}", [(-.108, t - .036), (.108, t - .036), (.100, t + .034), (-.100, t + .034)], .021 - i * .004, .014, bevel=.003, side="R", cls="dark" if i % 2 else "second", deco=[("groove", [(s, t - .1), (s + .012, t + .1)], .007, .006) for s in (-.084, -.056, -.028, 0, .028, .056, .084)], tris=460)
    b.limb("hands", "rerebrace", "ua", [(.010, .146), (.160, .138), (.166, .214), (.020, .222)], .011, bevel=.003, cls="second", deco=[("lip", .006, .003)] + riv([(.034, .164), (.140, .160), (.142, .198), (.036, .202)], .0045), tris=320)
    b.cap("hands", "elbow", "elbow", [(-.044, -.046), (.044, -.046), (.050, .040), (-.050, .040)], .011, .010, bevel=.003, deco=[("bolt", 0, 0, .012, .004)], tris=260)
    b.limb("hands", "vambrace", "fa", [(-.030, .056), (.150, .046), (.160, .150), (.150, .236), (-.016, .240), (-.040, .150)], .015, bevel=.003, deco=[("lip", .007, .003), ("raise", [(.010, .070), (.130, .066), (.130, .130), (.010, .134)], .005, .003), ("ridge", [(-.1, .186), (.2, .186)], .005, .008)] + riv([(.022, .080), (.118, .078), (.118, .120), (.022, .124), (.02, .222), (.12, .22)], .0045), tris=720)
    for t in (.090, .205):
        b.limb("hands", f"wrap{t:.2f}", "fa", [(-.3, t), (.3, t), (.3, t + .018), (-.3, t + .018)], .0175 if t > .1 else .0225, cls="cloth", tris=240, bevel=.003)
    glove(b, off=.008, deco=riv([(-.02, .035), (.018, .035)], .004, .002))
    b.limb("legs", "tasset", "th", [(.040, -.030), (.190, -.050), (.200, .090), (.060, .110)], .020, bevel=.003, cls="second", deco=[("lip", .007, .003), ("raise", rect(.125, .030, .08, .06, .006, .1), .005, .003)] + riv([(.062, -.012), (.176, -.028), (.180, .070), (.078, .088)]), tris=420, stiff=.6)
    b.limb("legs", "cuisse", "th", [(-.086, .150), (.130, .140), (.150, .260), (.110, .372), (-.060, .380), (-.090, .290)], .016, bevel=.003, deco=[("lip", .007, .003), ("ridge", [(-.1, .210), (.16, .200)], .006, .010), ("raise", rect(.030, .300, .110, .080, .006, -.1), .006, .003)] + riv([(-.060, .176), (.110, .166), (-.010, .276), (.072, .270), (.074, .326), (-.006, .332)]), tris=900, paint=lambda p: (np.abs(TH(p)[..., 0] - .03) < .05) * (np.abs(TH(p)[..., 1] - .30) < .036))
    for t in (.235, .330):
        b.limb("legs", f"strap{t:.2f}", "thb", [(-.3, t), (.3, t), (.3, t + .022), (-.3, t + .022)], .008, cls="cloth", tris=260, bevel=.003)
    b.cap("legs", "knee", "knee", [(-.060, -.046), (-.064, .040), (-.030, .076), (.030, .076), (.064, .040), (.060, -.046), (0, -.074)], .016, .014, bevel=.003, deco=[("lip", .007, .003)] + riv([(-.040, .030), (.040, .030), (-.036, -.036), (.036, -.036)]), tris=420)
    a = KN + V(.004, .012, .085); b.add("legs", "kneespike", horn([a, a + V(.004, .006, .034), a + V(.006, .016, .062)], .017, .001), a - .06, a + .09, cls="trim", tris=140, w={"calf_l": .5, "thigh_l": .5}, side="L")
    b.limb("legs", "greave", "ca", [(-.078, .080), (.078, .080), (.094, .200), (.070, .360), (-.070, .360), (-.094, .200)], .021, bevel=.003, deco=[("lip", .007, .003), *[("ridge", [(-.1, t), (.1, t)], .006, .009) for t in (.130, .205, .280)]] + riv([(-.056, .100), (.056, .100), (-.054, .330), (.054, .330), (0, .168), (0, .242)]), tris=900)
    for t in (.120, .290):
        b.limb("legs", f"calfstrap{t:.2f}", "cab", [(-.3, t), (.3, t), (.3, t + .024), (-.3, t + .024)], .012, cls="cloth", tris=240, bevel=.003)
    boots(b, top=.200, off=.013, heavy=.006, capdeco=riv([(-.03, .175), (.03, .175)], .005))
    base = helm_base(.107, .122, .132, jaw=(.072, .066, .082), jy=1.625, jz=.088, k=.04)
    eye = [(.014, .000), (.064, .004), (.070, .034), (.050, .046), (.016, .036)]
    b.sphere_plate("head", "shell", base, HC, [(-.45, -.086), (.10, -.104), (.45, -.075), (.45, .30), (-.45, .30)], .002, (0, 1.53, -.13), (.16, 1.89, .25), thick=.013, bevel=.003, tris=2400, w=HEADW, vox=.0032,
                   deco=[("raise", eye, -.014, .003), ("raise", [(-.1, .052), (.086, .048), (.094, .086), (-.1, .092)], .008, .003), ("raise", [(-.1, .110), (.018, .110), (.018, .30), (-.1, .30)], .007, .003), ("raise", [(.080, -.080), (.140, -.060), (.150, .030), (.084, .040)], .006, .003), *[("groove", [(x, -.034), (x, -.080)], .006, .009) for x in (.0, .014, .028, .042)]] + riv([(.028, .070), (.070, .068), (.096, -.056), (.134, -.040), (.136, .016), (.030, .125)], .005, .003), paint=lambda p: (np.abs(HC(p)[..., 0] - .05) < .012) * (HC(p)[..., 1] > .09))
    b.sphere_plate("head", "lens", base, HC, [(.008, -.008), (.074, -.004), (.078, .042), (.050, .056), (.008, .046)], -.009, (0, 1.6, 0), (.15, 1.82, .25), thick=.004, bevel=.001, cls="glow", tris=200, w=HEADW, half=False)
    b.add("head", "canister", cyl((.052, 1.590, .148), (.078, 1.574, .192), .022), (.01, 1.53, .11), (.12, 1.64, .23), cls="second", tris=220, w=HEADW, side="L")
    for sx, h in ((.060, .10), (.076, .06)):   # aerials
        b.add("head", f"aerial{h:.2f}", horn([(sx + .03, 1.77, -.02), (sx + .034, 1.79 + h, -.045)], .003, .0018), (.05, 1.74, -.08), (.15, 1.94, .02), cls="dark", tris=60, w=HEADW, vox=.0022, side="L")


def rig(b):
    """Load-bearing rig: soft carrier, webbing, pouches, pads, and a field headset."""
    b.torso("chest", "carrier", [(-.05, 1.440), (.050, 1.446), (.078, 1.500), (.130, 1.500), (.140, 1.440), (.186, 1.340), (.196, 1.150), (-.05, 1.130)], .016, 1.13, 1.5, cls="second", bevel=.006,
            deco=[("inset", .010, .003, .0025), *[("groove", [(-.1, y), (.2, y)], .003, .003) for y in (1.385, 1.355)], ("raise", rect(0, 1.402, .10, .034, .004), .004, .003)], tris=900, stiff=.35)
    for i, x in enumerate((.034, .104)):   # magazine pouches in a row
        b.torso("chest", f"mag{i}", rect(x, 1.262, .062, .118, .008), .040, 1.19, 1.33, cls="cloth", bevel=.006, deco=[("raise", rect(x, 1.300, .064, .044, .006), .005, .003), ("bolt", x, 1.286, .005, .002), ("groove", [(x - .02, 1.20), (x - .02, 1.27)], .003, .003), ("groove", [(x + .02, 1.20), (x + .02, 1.27)], .003, .003)], tris=360, stiff=.6)
    b.torso("chest", "utility", rect(.170, 1.250, .056, .100, .010), .036, 1.19, 1.31, cls="cloth", bevel=.007, deco=[("raise", rect(.170, 1.282, .058, .036, .006), .005, .003), ("bolt", .170, 1.272, .005, .002)], tris=300, stiff=.6)
    b.torso("chest", "grenade", rect(.120, 1.410, .034, .054, .014), .036, 1.37, 1.45, cls="trim", bevel=.008, deco=[("groove", [(.10, y), (.14, y)], .003, .003) for y in (1.396, 1.410, 1.424)], tris=240, stiff=.7)
    b.torso("chest", "back", [(-.05, 1.480), (.060, 1.496), (.126, 1.490), (.176, 1.400), (.190, 1.150), (-.05, 1.120)], .013, 1.12, 1.5, back=True, cls="second", bevel=.006, deco=[("inset", .010, .003, .0025), *[("groove", [(-.1, y), (.2, y)], .003, .003) for y in (1.44, 1.41)]], tris=560, stiff=.35)
    c = V(0, 1.300, -.138); pk = box(c, (.104, .118, .042), .028, None, .08); ch = planar(c, (1, 0, 0), (0, 1, 0))   # a soft pack with a bedroll
    b.add("chest", "pack", lambda p: pk(p) - .005 * sdf.sat(.5 - poly(np.abs(ch(p)) * [1, 0] + ch(p) * [0, 1], rect(0, -.030, .12, .088, .012)) / .006) + .003 * sdf.sat(1 - np.abs(np.abs(ch(p)[..., 0]) - .078) / .004), (0, 1.15, -.23), (.14, 1.46, -.07), cls="cloth", tris=700, w={"spine_03": .8, "spine_02": .2})
    b.add("chest", "bedroll", cyl((-.13, 1.452, -.145), (.13, 1.452, -.145), .036, rnd=.010), (0, 1.40, -.20), (.16, 1.50, -.09), cls="second", tris=300, w={"spine_03": 1.0})
    b.add("chest", "rollstrap", cyl((.066, 1.452, -.145), (.084, 1.452, -.145), .0385), (.04, 1.40, -.20), (.11, 1.50, -.09), cls="dark", tris=140, w={"spine_03": 1.0})
    collar(b, off=.012, y0=1.500, y1=1.575, cls="cloth", deco=[("inset", .010, .003, .003)])
    belt(b, off=.013, cls="cloth", pouches=3)
    pad = [(-.080, -.040), (-.084, .050), (-.040, .096), (.040, .096), (.084, .050), (.080, -.040), (0, -.062)]
    b.shoulder("pad", pad, .012, .010, bevel=.005, cls="plate", deco=[("inset", .010, .003, .003), ("raise", [(-.046, -.016), (-.046, .034), (.046, .034), (.046, -.016)], .004, .004)], tris=640, paint=lambda p: (np.abs(sphere_chart(SHC, .09, PR)(p)[..., 0]) < .010))
    b.shoulder("sleeve", [(-.3, -.098), (.3, -.098), (.3, -.076), (-.3, -.076)], .009, 0, cls="cloth", bevel=.003, tris=260)
    b.cap("hands", "elbow", "elbow", [(-.042, -.044), (.042, -.044), (.052, .010), (.034, .054), (-.034, .054), (-.052, .010)], .012, .009, bevel=.006, cls="dark", deco=[("inset", .010, .003, .003), ("groove", [(-.03, 0), (.03, 0)], .004, .003)], tris=280)
    b.limb("hands", "bracer", "fa", [(.000, .110), (.136, .110), (.140, .226), (.110, .246), (.026, .246), (-.004, .226)], .012, cls="plate", bevel=.005, deco=[("inset", .009, .003, .003), ("raise", rect(.068, .176, .050, .066, .008), .004, .003)], tris=460)
    b.limb("hands", "wristcomp", "fa", rect(.068, .176, .040, .050, .006), .021, cls="dark", bevel=.003, tris=140, deco=[("raise", rect(.068, .176, .028, .034, .003), -.002, .001)])
    b.limb("hands", "wristscreen", "fa", rect(.068, .176, .026, .032, .002), .0205, cls="glow", bevel=.001, tris=40)
    for t in (.128, .214):
        b.limb("hands", f"strap{t:.2f}", "fa", [(-.3, t), (.3, t), (.3, t + .016), (-.3, t + .016)], .009, cls="cloth", tris=220, bevel=.003)
    glove(b, off=.006)
    b.limb("legs", "holster", "th", [(.110, .020), (.186, .010), (.190, .130), (.170, .196), (.126, .196), (.112, .130)], .030, cls="dark", bevel=.006, deco=[("inset", .009, .003, .003), ("raise", rect(.150, .060, .05, .05, .008), .006, .003)], tris=420, stiff=.8)
    for t in (.070, .150):
        b.limb("legs", f"thighstrap{t:.2f}", "th", [(-.4, t), (.4, t), (.4, t + .026), (-.4, t + .026)], .011, cls="cloth", tris=340, bevel=.003, stiff=.3)
    b.limb("legs", "cargo", "th", rect(.030, .285, .090, .090, .012), .020, cls="cloth", bevel=.006, deco=[("raise", rect(.030, .316, .092, .034, .006), .005, .003), ("bolt", .006, .306, .004, .002), ("bolt", .054, .306, .004, .002)], tris=320, stiff=.6)
    b.cap("legs", "knee", "knee", [(-.054, -.050), (-.060, .040), (-.030, .072), (.030, .072), (.060, .040), (.054, -.050), (0, -.074)], .016, .012, bevel=.006, deco=[("inset", .010, .003, .003), ("raise", [(-.026, -.030), (-.030, .026), (.030, .026), (.026, -.030)], .005, .005)], tris=460)
    b.limb("legs", "kneestrap", "cab", [(-.3, .050), (.3, .050), (.3, .072), (-.3, .072)], .008, cls="cloth", tris=240, bevel=.003)
    b.limb("legs", "shin", "ca", [(-.052, .130), (.052, .130), (.060, .230), (.044, .330), (-.044, .330), (-.060, .230)], .019, bevel=.005, deco=[("inset", .009, .003, .003), ("ridge", [(0, .1), (0, .35)], .005, .03)], tris=460)
    for t in (.160, .290):
        b.limb("legs", f"shinstrap{t:.2f}", "cab", [(-.3, t), (.3, t), (.3, t + .020), (-.3, t + .020)], .0165, cls="cloth", tris=240, bevel=.003)
    boots(b, top=.250, off=.015, cap=False, heavy=.004)
    ch = planar((.21, 0, 0), (1, 0, 0), (0, 0, 1))
    b.hug("feet", "toe", ch, [(-.07, .150), (.07, .150), (.08, .28), (-.08, .28)], .022, (.12, .0, .10), (.30, .12, .29), deco=[("inset", .007, .0025, .002)], cls="dark", tris=300, only=("ball", "foot"), stiff=.1)
    # headset with a half visor over one eye, cloth hood behind
    skull = helm_base(.102, .118, .128, jaw=(.05, .05, .06), jy=1.65, jz=.07)
    b.sphere_plate("head", "cap", skull, HC, [(-.45, .046), (.10, .040), (.18, .010), (.24, -.040), (.45, -.056), (.45, .30), (-.45, .30)], .006, (0, 1.58, -.13), (.15, 1.88, .24), thick=.013, bevel=.004, cls="plate", tris=1500, w=HEADW,
                   deco=[("inset", .010, .003, .003), ("raise", [(-.1, .080), (.024, .080), (.024, .30), (-.1, .30)], .006, .004), ("groove", [(.10, .05), (.12, .14), (.10, .24)], .004, .004), ("raise", rect(.200, .070, .05, .04, .006), .005, .003), ("bolt", .080, .062, .005, .002)], paint=lambda p: (np.abs(HC(p)[..., 0] - .07) < .007) * (HC(p)[..., 1] > .08))
    b.sphere_plate("head", "goggles", skull, HC, [(-.2, .052), (.082, .050), (.092, .068), (.082, .090), (-.2, .092)], .016, (0, 1.68, 0), (.14, 1.84, .26), thick=.018, bevel=.004, cls="dark", tris=420, w=HEADW, deco=[("raise", [(.010, .058), (.076, .056), (.080, .070), (.072, .084), (.010, .084)], -.004, .002)])
    b.sphere_plate("head", "goggleglass", skull, HC, [(.008, .056), (.078, .054), (.082, .070), (.074, .086), (.008, .086)], .0275, (0, 1.68, 0), (.14, 1.84, .26), thick=.004, bevel=.001, cls="visor", tris=140, w=HEADW, half=False)
    disc(b, "head", "cup", (.100, 1.690, .040), (1, .05, 0), .036, .015, glow=.26, w=HEADW, tris=300)
    b.add("head", "boom", horn([(.108, 1.672, .050), (.094, 1.640, .095), (.064, 1.622, .142), (.038, 1.618, .158)], .0045, .0038), (.02, 1.60, .03), (.13, 1.69, .18), cls="dark", tris=160, w=HEADW, vox=.0024, side="L")


def graven(b):
    """A blast door that walks, from the art in art/graven-armor: flat beveled slabs, wedge shoulders, square forearm guards, a ram for a helm."""
    M, out = mirrored, (1, 0, 0)
    # ---- chest: slabs cut from one faceted form in front and one behind
    front = Hull(M([(.105, 1.520, .098), (0, 1.455, .165), (.140, 1.440, .150), (0, 1.300, .190), (.120, 1.300, .180), (.205, 1.345, .118), (0, 1.205, .176), (.095, 1.205, .166), (.182, 1.215, .100), (.235, 1.400, .030), (.232, 1.300, .020), (.205, 1.205, .010), (.16, 1.53, .0)]), .004)
    rear = Hull(M([(.110, 1.525, -.080), (0, 1.525, -.085), (0, 1.420, -.128), (.120, 1.420, -.120), (0, 1.230, -.118), (.110, 1.240, -.108), (.225, 1.400, -.020), (.215, 1.250, -.010), (0, 1.060, -.112), (.10, 1.060, -.104), (.19, 1.12, .0), (.16, 1.53, .0)]), .004)
    pec = [(.007, 1.272), (.052, 1.250), (.118, 1.262), (.222, 1.318), (.206, 1.420), (.150, 1.512), (.110, 1.520), (.078, 1.476), (.007, 1.476)]
    lo, hi, tor = (0, 1.16, -.06), (.30, 1.56, .24), dict(only=("spine",), stiff=.6, vox=.0032)
    b.slab("chest", "breast", front, TOR, [(-.05, 1.484), (.074, 1.484), (.110, 1.528), (.154, 1.518), (.212, 1.424), (.238, 1.330), (.238, 1.262), (.168, 1.218), (.100, 1.196), (-.05, 1.196)], .002, lo, hi, bevel=.007, half="s", tris=2100,
           deco=[("raise", pec, .009, .005), ("groove", [(.030, 1.236), (.110, 1.230), (.24, 1.290)], .009, .004)], **tor)
    y = 1.388
    b.slab("chest", "lampframe", front, TOR, rect(0, y, .070, .070, .012), .018, (0, 1.32, .08), (.07, 1.46, .23), bevel=.006, half="s", tris=260, deco=[("raise", rect(0, y, .046, .046, .004), -.007, .002)], only=("spine",), stiff=1)
    b.slab("chest", "lamp", front, TOR, rect(0, y, .042, .042, .003), .0155, (0, 1.34, .08), (.05, 1.44, .23), bevel=.002, half="s", cls="glow", tris=60, only=("spine",), stiff=1)
    belly = Hull(M([(0, 1.240, .182), (.085, 1.240, .172), (0, 1.050, .172), (.075, 1.050, .160), (.165, 1.240, .080), (.150, 1.050, .080), (.10, 1.24, -.05), (.10, 1.05, -.05)]), .004)
    for i, (y0, y1, w, o) in enumerate(((1.052, 1.150, .092, .000), (1.128, 1.236, .120, .009))):
        b.slab("chest", f"belly{i}", belly, TOR, [(-.05, y0), (w - .018, y0), (w, y0 + .024), (w, y1), (-.05, y1)], o, (0, y0 - .02, -.02), (.2, y1 + .02, .22), bevel=.007, half="s", cls="second", tris=420, vox=.0032, only=("spine",), stiff=.6)
    for f, ch, n in ((belly, TOR, "f"), (rear, BAK, "r")):
        b.torso("chest", f"strap-{n}", [(.06, 1.100), (.30, 1.100), (.30, 1.135), (.06, 1.135)], .010, 1.1, 1.14, back=n == "r", cls="dark", tris=200, bevel=.003, stiff=.4)
    b.slab("chest", "back", rear, BAK, [(-.05, 1.520), (.110, 1.528), (.160, 1.516), (.216, 1.420), (.240, 1.300), (.236, 1.252), (.150, 1.200), (.098, 1.190), (.080, 1.080), (-.05, 1.080)], .002, (0, 1.04, -.18), (.30, 1.56, .06), bevel=.007, half="s", tris=1200,
           deco=[("raise", [(.048, 1.06), (.048, 1.60), (-.1, 1.60), (-.1, 1.06)], .008, .005), ("groove", [(.05, 1.30), (.24, 1.34)], .010, .005)], **tor)
    for i, (y, z, tip) in enumerate(((1.462, -.117, .32), (1.360, -.136, 0), (1.256, -.133, -.02), (1.158, -.128, -.06))):   # the spine: four blocks, the bottom one smaller
        h = .040 if i < 3 else .034; w = .046 if i < 3 else .040; R = euler(tip); c = V(0, y, z)
        pts = c + np.array([(sx * k * w, sy * k * h, dz) for sx in (-1, 1) for sy in (-1, 1) for k, dz in ((1, .02), (1, -.008), (.74, -.024))]) @ R.T
        b.block("chest", f"spine{i}", Hull(pts, .004), pts, cls="second", tris=170, w={"spine_03" if y > 1.3 else "spine_02" if y > 1.2 else "spine_01": 1.0})
    belt(b, off=.018, y0=.996, y1=1.046, pouches=0, buckle=False)
    b.torso("chest", "buckle", rect(0, 1.021, .108, .074, .010), .032, .97, 1.07, cls="trim", tris=260, bevel=.006, deco=[("bolt", .040, y, .005, .0025) for y in (1.000, 1.042)], only=("pelvis", "spine"), stiff=1)
    q = M([(.070, .846, .150), (.076, .990, .140), (.070, .846, .134), (.076, .990, .124)]); b.block("chest", "apron", Hull(q, .004), q, cls="cloth", tris=140, w={"pelvis": 1.0})
    # ---- shoulders: a collar that stands clear of the helm, and hollow wedges
    neck = Hull(M([(.100, 1.450, .150), (.165, 1.450, .070), (.165, 1.450, -.070), (.090, 1.450, -.125), (.090, 1.670, .172), (.158, 1.670, .095), (.158, 1.670, -.075), (.085, 1.670, -.136)]), .004)
    ch = round_axis((0, 0, .012), (0, 1, 0.0), R0=.075)
    b.slab("shoulders", "gorget", neck, ch, [(-.4, 1.462), (.4, 1.462), (.4, 1.640), (.185, 1.640), (.120, 1.600), (.075, 1.556), (-.4, 1.556)], .0, (0, 1.44, -.17), (.20, 1.68, .20), bevel=.006, half="s", tuck=.017, cls="second", tris=760, w={"spine_03": 1.0})
    P = V((.160, 1.608, .070), (.160, 1.608, -.045), (.395, 1.540, .062), (.395, 1.540, -.038), (.150, 1.500, .132), (.150, 1.500, -.104), (.425, 1.468, .100), (.425, 1.468, -.074), (.200, 1.408, .128), (.200, 1.408, -.100), (.330, 1.392, .118), (.330, 1.392, -.090))
    wedge, under = Hull(P, .010), (-.62, -.78, 0); sw = {"clavicle_l": .5, "upperarm_l": .5}
    b.block("shoulders", "pauldron", wedge.shell(.014, under), P, tris=1300, w=sw, vox=.0035)
    b.block("shoulders", "border", wedge.band(under, .026, .014), P, tris=1700, w=sw, cls="second", vox=.003)
    c = V(.212, 1.452, .128); b.add("shoulders", "stud", cyl(c - V(0, 0, .02), c + V(.0, .002, .014), .017, .014), c - .04, c + .04, cls="trim", tris=110, w=sw, vox=.0028)
    # ---- arms: everything is drawn round the outside of the arm (s = 0 outward, + = front)
    fu, ff = frame(SH, EL), frame(EL, WR); uo, fo = round_axis(SH, EL, front=fu[3], out=fu[2], R0=.055), round_axis(EL, WR, front=ff[3], out=ff[2], R0=.045)
    up = Hull(rings(fu, [(.110, .078, -.080, .078, -.075), (.215, .072, -.070, .072, -.070)]), .004)
    b.slab("hands", "rerebrace", up, uo, [(-.105, .128), (.105, .128), (.112, .180), (.060, .212), (-.060, .212), (-.112, .180)], .0, np.minimum(SH, EL) - .10, np.maximum(SH, EL) + .10, bevel=.007, tris=460, only=("upperarm",), stiff=.8)
    q = [EL + ELR @ V(x * k, y, z) for x in (-1, 1) for k, y, z in ((.050, -.046, .0), (.050, .046, .0), (.050, -.040, .042), (.050, .040, .042), (.030, -.026, .068), (.030, .026, .068))]
    b.block("hands", "elbow", Hull(q, .006), q, cls="dark", tris=260, base=b.skin, w={"lowerarm_l": .5, "upperarm_l": .5})
    G = [(.040, .074, -.070, .086, -.062), (.130, .076, -.072, .092, -.064), (.240, .058, -.056, .070, -.050)]; guard = Hull(rings(ff, G), .005); lo, hi = np.minimum(EL, WR) - .11, np.maximum(EL, WR) + .11
    b.slab("hands", "vambrace", guard, fo, [(-.3, .100), (-.095, .092), (-.060, .048), (.060, .048), (.095, .092), (.3, .100), (.3, .238), (-.3, .238)], .0, lo, hi, bevel=.007, tuck=.018, tris=1000, only=("lowerarm",), stiff=.8, deco=[("groove", [(-.3, .185), (.3, .185)], .012, .006)])
    b.slab("hands", "vamslab", guard, fo, [(-.062, .062), (-.040, .036), (.040, .036), (.062, .062), (.066, .150), (.050, .246), (-.050, .246), (-.066, .150)], .013, lo, hi, bevel=.008, tuck=.02, tris=520, only=("lowerarm",), stiff=.9, deco=[("raise", [(-.036, .070), (.036, .070), (.038, .150), (.030, .222), (-.030, .222), (-.038, .150)], .006, .006)])
    glove(b, off=.013, scale=1.15, knuckles=False)
    # ---- legs
    ft, fc = frame(HIP, KN), frame(KN, AN); hip = Hull(rings(ft, [(-.090, .130, -.110, .122, -.05), (.170, .165, -.110, .142, -.05)]), .005)
    b.slab("legs", "tasset", hip, TH, [(.062, -.078), (.196, -.078), (.206, .090), (.168, .142), (.082, .142), (.052, .096)], .004, HIP - .16, HIP + V(.20, .13, .20), bevel=.008, tris=420, deco=[("raise", [(.080, -.055), (.180, -.055), (.186, .085), (.156, .122), (.092, .122), (.072, .085)], .006, .006)], only=("thigh", "pelvis"), stiff=.8)
    th = Hull(rings(ft, [(.110, .150, -.092, .112, -.125), (.230, .152, -.090, .112, -.122), (.385, .112, -.082, .088, -.092)]), .005); lo, hi = np.minimum(HIP, KN) - .17, np.maximum(HIP, KN) + .17
    b.slab("legs", "cuisse", th, TH, [(-.082, .205), (-.030, .128), (.060, .112), (.172, .128), (.180, .330), (.120, .372), (-.060, .372), (-.092, .330)], .0, lo, hi, bevel=.008, tris=900, only=("thigh",), stiff=.6, deco=[("raise", [(-.045, .20), (-.02, .150), (.055, .138), (.082, .20), (.070, .345), (-.040, .345)], .007, .006)])
    b.limb("legs", "ham", "thb", [(-.070, .150), (.066, .150), (.070, .330), (-.074, .330)], .010, cls="cloth", deco=[("groove", [(-.1, t), (.1, t)], .010, .004) for t in (.195, .240, .285)], tris=300)
    q = [KN + V(x * k, y, z) for x in (-1, 1) for k, y, z in ((.066, -.062, .010), (.066, .070, .010), (.064, -.056, .066), (.064, .064, .066), (.040, -.034, .108), (.040, .042, .108))]
    b.block("legs", "knee", Hull(q, .007), q, cls="dark", tris=300, base=b.skin, w={"calf_l": .5, "thigh_l": .5})
    disc(b, "legs", "kneedisc", KN + V(.074, .004, .004), (1, 0, 0), .034, .012, w={"calf_l": .5, "thigh_l": .5}, tris=130)
    shin = Hull(rings(fc, [(.040, .078, -.116, .092, -.070), (.150, .094, -.126, .102, -.076), (.362, .070, -.084, .072, -.050)]), .005); lo, hi = np.minimum(KN, AN) - .15, np.maximum(KN, AN) + .15
    b.slab("legs", "greave", shin, CA, [(-.3, .118), (-.105, .105), (-.060, .062), (0, .050), (.060, .062), (.105, .105), (.3, .118), (.3, .350), (-.3, .350)], .0, lo, hi, bevel=.008, tuck=.02, tris=1100, only=("calf",), stiff=.6, deco=[("raise", [(-.050, .085), (0, .072), (.050, .085), (.050, .335), (-.050, .335)], .008, .006)])
    b.slab("legs", "calfplate", shin, CAB, [(-.058, .070), (.058, .070), (.062, .190), (.038, .236), (-.038, .236), (-.062, .190)], .011, lo, hi, bevel=.008, tris=360, cls="second", only=("calf",), stiff=.8, deco=[("groove", [(-.1, .130), (.1, .130)], .010, .005)])
    # ---- boots: square blocks on a thick sole
    sk, sole = b.skin, [(.150, -.076), (.246, -.076), (.262, -.03), (.264, .08), (.284, .150), (.284, .236), (.268, .256), (.176, .256), (.156, .236), (.148, .10), (.142, -.03)]
    b.add("feet", "upper", lambda p: smax(smax(sk(p) - .012, p[..., 1] - .142, .004), .02 - p[..., 1], .004), (.10, -.01, -.13), (.32, .18, .28), cls="dark", base=sk, tris=800, only=("foot", "ball", "calf"), stiff=.1)
    b.add("feet", "sole", lambda p: cmax(poly(p[..., [0, 2]], sole), np.abs(p[..., 1] - .016) - .018 + .007 * sdf.sat((.005 - np.abs(((p[..., 2] + .01) % .036) - .018)) / .0015) * (p[..., 1] < .009), .006), (.12, -.02, -.10), (.31, .05, .28), cls="dark", tris=460, only=("foot", "ball"), stiff=0, vox=.0035)
    for nm, only, stiff, q in (("toe", ("ball", "foot"), .3, [(.156, .03, .246), (.282, .03, .246), (.150, .03, .118), (.278, .03, .118), (.174, .076, .240), (.262, .076, .240), (.166, .112, .128), (.258, .112, .128)]),
                               ("instep", ("foot",), .8, [(.148, .03, .134), (.274, .03, .134), (.146, .03, .010), (.268, .03, .010), (.170, .122, .138), (.254, .122, .138), (.160, .172, .034), (.246, .172, .034), (.158, .150, .012), (.248, .150, .012)]),
                               ("heel", ("foot",), .8, [(.146, .03, .000), (.264, .03, .000), (.154, .03, -.070), (.244, .03, -.070), (.150, .118, .000), (.256, .118, .000), (.158, .118, -.072), (.240, .118, -.072), (.156, .07, -.084), (.242, .07, -.084)])):
        b.block("feet", nm, Hull(q, .009), q, tris=300, base=sk, only=only, stiff=stiff)
    # ---- helm: skull, face and brow bar
    H = dict(w=HEADW, vox=.003)
    q = M([(.056, 1.838, .100), (.056, 1.838, -.005), (.100, 1.796, .135), (.100, 1.800, -.040), (.060, 1.785, -.066), (.118, 1.730, .148), (.118, 1.735, -.052), (.118, 1.585, .060), (.118, 1.595, -.055), (.072, 1.595, -.084), (.072, 1.740, -.080), (.080, 1.780, .160), (.084, 1.700, .165)])
    b.block("head", "skull", seams(Hull(q, .007), (lambda p: p[..., 0] - .055 + 9 * (p[..., 1] < 1.76), .003, .004), (lambda p: p[..., 0] + 9 * (p[..., 2] > -.03), .006, .008)), q, tris=1300, **H)
    q = M([(.075, 1.582, .060), (.127, 1.582, .060), (.127, 1.616, .060), (.127, 1.582, -.056), (.127, 1.616, -.056), (.078, 1.582, -.094), (.078, 1.616, -.094)]); b.block("head", "rim", Hull(q, .006), q, tris=300, **H)
    q = M([(.088, 1.716, .176), (.116, 1.716, .128), (.052, 1.681, .190), (.104, 1.672, .158), (.118, 1.650, .118), (.042, 1.578, .206), (.046, 1.552, .188), (.084, 1.566, .150), (.100, 1.590, .070), (.118, 1.716, .040), (.05, 1.56, .10)]); face = Hull(q, .005)
    slit = lambda p: np.maximum(np.abs(p[..., 1] - 1.696) - .0125, .118 - p[..., 2])
    b.block("head", "face", lambda p: np.maximum(face(p), -np.maximum(slit(p), -face(p) - .013)), q, tris=900, **H)
    b.block("head", "slit", lambda p: np.maximum(face(p) + .008, slit(p) - .002), q, cls="glow", tris=200, **H)
    q = V((.092, 1.668, .098), (.092, 1.615, .046), (.090, 1.572, .070), (.090, 1.564, .124), (.092, 1.622, .126), (.130, 1.650, .096), (.132, 1.614, .062), (.128, 1.582, .076), (.128, 1.576, .112), (.130, 1.618, .114)); b.block("head", "cheek", Hull(q, .005), q, tris=220, **H)
    c = V(.096, 1.588, .148); R = euler(.22, .45, 0); q = c + np.array([(x, y, z) for x in (-.025, .025) for y in (-.033, .033) for z in (-.028, .028)]) @ R.T; b.block("head", "bumper", Hull(q, .007), q, cls="trim", tris=150, **H)
    q1 = M([(.094, 1.711, .200), (.096, 1.770, .194), (.127, 1.713, .160), (.127, 1.782, .155), (.092, 1.782, .165), (.127, 1.720, .078), (.127, 1.792, .060), (.06, 1.75, .08)]); q2 = V((.100, 1.735, .100), (.100, 1.794, .100), (.127, 1.728, .090), (.127, 1.794, .070), (.127, 1.726, -.026), (.127, 1.768, -.022), (.100, 1.726, -.026), (.100, 1.768, -.022))
    b.block("head", "brow", union(Hull(q1, .008), Hull(q2, .006)), np.concatenate([q1, q2]), cls="trim", tris=600, **H)


def kestrel(b):
    """A sprinter, from the art in art/kestrel-armor: a light, swept upper body on big flared shins with a running blade behind each calf."""
    M = mirrored; sk = b.skin
    # ---- chest: a short breastplate over a lower rib plate, the belly bare
    front = Hull(M([(.100, 1.525, .092), (0, 1.505, .122), (0, 1.425, .164), (.115, 1.425, .160), (0, 1.350, .186), (.112, 1.325, .184), (0, 1.245, .168), (.100, 1.245, .160), (.206, 1.420, .112), (.232, 1.360, .092), (.196, 1.245, .060), (.234, 1.380, .0), (.202, 1.240, .0), (.16, 1.53, .0)]), .004)
    rear = Hull(M([(.110, 1.525, -.076), (0, 1.525, -.082), (0, 1.420, -.120), (.120, 1.420, -.114), (0, 1.220, -.110), (.080, 1.220, -.102), (.224, 1.400, -.020), (.196, 1.240, .0), (.16, 1.53, .0)]), .004)
    lo, hi, tor = (0, 1.20, -.08), (.30, 1.56, .24), dict(only=("spine",), stiff=.6, vox=.0032)
    y = 1.424; gem = lambda k: [(-.021 * k, y), (0, y - .036 * k), (.021 * k, y), (0, y + .036 * k)]
    b.slab("chest", "breast", front, TOR, [(-.05, 1.494), (.055, 1.494), (.092, 1.522), (.142, 1.520), (.156, 1.456), (.200, 1.400), (.214, 1.362), (.108, 1.322), (.0, 1.352), (-.05, 1.352)], .003, lo, hi, bevel=.008, half="s", tris=1500, deco=[("raise", gem(1.45), -.006, .003)], **tor)
    b.slab("chest", "lamp", front, TOR, gem(1.0), .003, (0, 1.36, .08), (.05, 1.49, .23), bevel=.002, half="s", cls="glow", tris=60, only=("spine",), stiff=1)
    b.slab("chest", "ribs", front, TOR, [(-.05, 1.40), (.10, 1.37), (.236, 1.380), (.262, 1.318), (.212, 1.256), (.150, 1.250), (.092, 1.286), (0, 1.302), (-.05, 1.302)], -.009, lo, hi, bevel=.007, half="s", tris=900, **tor)
    b.slab("chest", "back", rear, BAK, [(-.05, 1.516), (.100, 1.524), (.150, 1.512), (.206, 1.424), (.206, 1.386), (.066, 1.232), (-.05, 1.232)], .002, (0, 1.20, -.18), (.30, 1.56, .06), bevel=.008, half="s", tris=800, **tor)
    b.slab("chest", "ribsback", rear, BAK, [(.10, 1.36), (.268, 1.400), (.272, 1.318), (.214, 1.262), (.10, 1.262)], -.009, (0, 1.20, -.18), (.30, 1.56, .06), bevel=.006, half="s", tris=420, **tor)
    b.slab("chest", "keel", rear, BAK, [(-.05, 1.50), (.026, 1.50), (.022, 1.224), (-.05, 1.224)], .013, (0, 1.19, -.19), (.10, 1.54, .0), bevel=.007, half="s", cls="second", tris=320, **tor)
    belt(b, off=.013, y0=1.000, y1=1.040, pouches=0, buckle=False)
    b.torso("chest", "buckle", rect(0, 1.020, .066, .050, .006), .024, .98, 1.06, cls="trim", tris=160, bevel=.005, only=("pelvis", "spine"), stiff=1)
    th = 1.12; c = V(np.sin(th) * .176, 1.000, .02 + np.cos(th) * .158); R = euler(0, th, -.04); bx = lambda c, w, h, d: c + np.array([(x * w, y * h, z * d) for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) @ R.T
    for nm, q in (("pouch", bx(c, .033, .050, .019)), ("flap", bx(c + R @ V(0, .030, .003), .037, .024, .021))):
        b.block("chest", nm, Hull(q, .006), q, cls="cloth", tris=150, w={"pelvis": .8, "spine_01": .2})
    # the cowl: three rolls of cloth round the neck, lower in front
    def cowl(p):
        d = []
        for y0, rx, rz, z0, r, dip in ((1.580, .078, .080, .022, .019, .26), (1.553, .100, .098, .024, .025, .34), (1.520, .126, .112, .022, .026, .36)):
            x, z = p[..., 0], p[..., 2] - z0; q = np.hypot(x / rx, z / rz); a = np.arctan2(x, z)
            d.append(np.hypot((q - 1) * (rx + rz) / 2, p[..., 1] - y0 + dip * (z - .02) - .006 * np.sin(3 * a + y0 * 90)) - r)
        return smin(smin(d[0], d[1], .008), d[2], .008)
    b.add("chest", "cowl", cowl, (0, 1.43, -.13), (.17, 1.64, .18), cls="cloth", tris=1300, w={"spine_03": 1.0}, vox=.0035)
    # ---- shoulders: hollow arrowheads
    P = V((.158, 1.566, .050), (.158, 1.566, -.030), (.245, 1.566, .058), (.245, 1.566, -.036), (.388, 1.512, .034), (.388, 1.512, -.012), (.176, 1.500, .114), (.176, 1.500, -.090), (.292, 1.462, .110), (.292, 1.462, -.084), (.372, 1.484, .050), (.372, 1.484, -.028))
    wedge, under, sw = Hull(P, .009), (-.45, -.89, 0), {"clavicle_l": .5, "upperarm_l": .5}
    b.block("shoulders", "cap", wedge.shell(.012, under), P, tris=1000, w=sw, vox=.0033); b.block("shoulders", "border", wedge.band(under, .020, .012), P, tris=1300, w=sw, cls="second", vox=.003)
    # ---- arms: slim guards with a blade down the outside
    q = [EL + ELR @ V(x * k, y, z) for x in (-1, 1) for k, y, z in ((.040, -.038, .0), (.040, .038, .0), (.040, -.032, .036), (.040, .032, .036), (.022, -.018, .056), (.022, .018, .056))]
    b.block("hands", "elbow", Hull(q, .006), q, cls="dark", tris=220, base=sk, w={"lowerarm_l": .5, "upperarm_l": .5})
    ff = frame(EL, WR); fo = round_axis(EL, WR, front=ff[3], out=ff[2], R0=.045); guard = Hull(rings(ff, [(.020, .064, -.054, .062, -.054), (.130, .056, -.052, .058, -.050), (.262, .042, -.040, .040, -.036)]), .005); lo, hi = np.minimum(EL, WR) - .11, np.maximum(EL, WR) + .11
    b.slab("hands", "bracer", guard, fo, [(-.076, .092), (-.034, .046), (.034, .046), (.076, .092), (.066, .246), (-.066, .246)], .0, lo, hi, bevel=.007, tris=620, only=("lowerarm",), stiff=.9)
    a, fd, _, fs = ff; q = [(.240, .030), (.238, .050), (.090, .080), (-.008, .104), (-.012, .094), (.034, .040)]
    b.add("hands", "edge", slat(q, .019, (a, fd, fs), .007), lo - .03, hi, cls="trim", tris=200, w={"lowerarm_l": 1.0}, vox=.003)
    glove(b, off=.009, knuckles=False)
    # ---- legs: a swept thigh plate, a pointed knee, and the shins that make the runner
    ft, fc = frame(HIP, KN), frame(KN, AN); lo, hi = np.minimum(HIP, KN) - .17, np.maximum(HIP, KN) + .17
    thigh = Hull(rings(ft, [(.040, .150, -.092, .106, -.125), (.200, .152, -.090, .112, -.122), (.380, .110, -.082, .086, -.092)]), .005)
    b.slab("legs", "cuisse", thigh, TH, [(.062, .078), (.156, .070), (.172, .170), (.158, .318), (.090, .352), (-.022, .322), (-.048, .205), (-.040, .170)], .0, lo, hi, bevel=.009, tris=700, only=("thigh",), stiff=.6, deco=[("raise", [(.072, .106), (.136, .102), (.146, .175), (.134, .300), (.082, .322), (.002, .300), (-.018, .205), (-.012, .184)], .005, .008)])
    q = [KN + V(x * k, y, z) for x in (-1, 1) for k, y, z in ((.030, .078, .054), (.050, .026, .046), (.054, -.040, .052), (.018, -.096, .070), (.012, .052, .096), (.016, .0, .112), (.010, -.060, .100), (.054, .030, .004), (.046, -.040, .004))]
    b.block("legs", "knee", Hull(q, .007), q, tris=300, base=sk, w={"calf_l": .5, "thigh_l": .5})
    shin = Hull(rings(fc, [(-.050, .104, -.104, .146, -.092), (.120, .096, -.126, .122, -.078), (.375, .058, -.078, .064, -.044)]), .005); lo, hi = np.minimum(KN, AN) - .17, np.maximum(KN, AN) + .17
    b.slab("legs", "greave", shin, CA, [(-.3, .080), (-.112, .072), (-.062, .020), (0, .066), (.066, -.014), (.116, .050), (.3, .080), (.3, .366), (-.3, .366)], .0, lo, hi, bevel=.009, tuck=.019, tris=1300, only=("calf",), stiff=.7, deco=[("groove", [(.096, .06), (.082, .37)], .008, .005), ("groove", [(-.096, .06), (-.082, .37)], .008, .005)])
    b.slab("legs", "chevron", shin, CA, [(-.058, .038), (0, .084), (.060, .010), (.072, .034), (.062, .130), (.036, .352), (-.036, .352), (-.060, .130), (-.066, .056)], .010, lo, hi, bevel=.009, tuck=.02, tris=620, cls="second", only=("calf",), stiff=.8, deco=[("ridge", [(0, .08), (0, .36)], .006, .030)])
    a, u, F, sd = fc; q = ribbon([(.050, .100), (.085, .165), (.165, .212), (.265, .182), (.335, .118), (.352, .072)], .015)
    b.add("legs", "spring", slat(q, .052, (a + sd * .018, u, -F), .007), KN - V(.04, .42, .28), KN + V(.12, .02, .0), cls="trim", tris=620, w={"calf_l": 1.0}, vox=.003)
    # ---- boots: light, a split toe on a thick springy sole
    sole = [(.158, -.066), (.238, -.066), (.252, -.03), (.252, .07), (.278, .14), (.280, .216), (.264, .246), (.228, .240), (.219, .184), (.210, .250), (.176, .256), (.154, .232), (.150, .10), (.146, -.03)]
    b.add("feet", "upper", lambda p: smax(smax(sk(p) - .010, p[..., 1] - .142, .004), .02 - p[..., 1], .004), (.10, -.01, -.13), (.32, .18, .28), cls="dark", base=sk, tris=800, only=("foot", "ball", "calf"), stiff=.1)
    b.add("feet", "sole", lambda p: cmax(poly(p[..., [0, 2]], sole), np.abs(p[..., 1] - .017) - .019, .007), (.12, -.02, -.10), (.31, .05, .28), cls="dark", tris=420, only=("foot", "ball"), stiff=0, vox=.0035)
    for nm, cls, only, stiff, q in (("toe", "dark", ("ball",), .3, [(.156, .03, .244), (.206, .03, .248), (.152, .03, .150), (.214, .03, .150), (.166, .066, .234), (.200, .066, .236), (.162, .094, .150), (.210, .094, .150)]),
                                    ("toe2", "dark", ("ball",), .3, [(.230, .03, .236), (.274, .03, .236), (.223, .03, .150), (.278, .03, .150), (.234, .060, .228), (.262, .060, .226), (.225, .086, .150), (.262, .084, .150)]),
                                    ("instep", "plate", ("foot",), .8, [(.150, .040, .158), (.272, .040, .158), (.150, .040, .070), (.262, .040, .060), (.172, .100, .160), (.250, .098, .160), (.166, .158, .056), (.240, .158, .056), (.166, .146, .034), (.240, .146, .034)]),
                                    ("heel", "plate", ("foot",), .8, [(.152, .03, .004), (.254, .03, .004), (.160, .03, -.066), (.236, .03, -.066), (.158, .108, -.006), (.246, .108, -.006), (.164, .124, -.068), (.232, .124, -.068), (.166, .124, -.040), (.236, .124, -.040)])):
        b.block("feet", nm, Hull(q, .008), q, tris=260, cls=cls, base=sk, only=only, stiff=stiff)
    # ---- helm: a wedge like the nose of a racer, a visor band that runs far back, side plates swept past the head
    H = dict(w=HEADW, vox=.003)
    q = M([(.012, 1.752, .204), (.012, 1.660, .216), (.014, 1.584, .204), (.056, 1.796, .146), (.0, 1.822, .120), (.030, 1.842, .040), (.030, 1.830, -.040), (.074, 1.814, .040), (.072, 1.802, -.040), (.104, 1.750, .080), (.108, 1.700, .040), (.104, 1.756, -.020), (.106, 1.640, .040), (.086, 1.590, .090),
           (.070, 1.735, .174), (.074, 1.660, .182), (.054, 1.578, .168), (.056, 1.776, -.088), (.070, 1.700, -.098), (.058, 1.620, -.076), (.094, 1.640, -.040), (.0, 1.805, -.076), (.07, 1.590, .020), (.05, 1.600, -.060)])
    form = Hull(q, .006); band = lambda p: np.maximum(np.abs(p[..., 1] - 1.684 - .34 * p[..., 0]) - .025, .030 - p[..., 2])
    b.block("head", "skull", seams(lambda p: np.maximum(form(p), -np.maximum(band(p), -form(p) - .012)), (lambda p: p[..., 0] - .050 + 9 * (p[..., 1] < 1.76), .003, .004)), q, tris=1900, **H)
    b.block("head", "visor", lambda p: np.maximum(form(p) + .007, band(p) - .002), q, cls="visor", tris=420, **H)
    b.block("head", "chin", lambda p: cmax(form(p) - .006, np.maximum(np.maximum(p[..., 1] - 1.655 - .34 * p[..., 0], .100 + .5 * (1.66 - p[..., 1]) - p[..., 2]), -form(p) - .02), .006), q, cls="second", tris=420, **H)
    b.block("head", "ridge", lambda p: np.maximum(cmax(form(p) - .013, p[..., 0] - .018, .007), np.maximum(np.maximum(1.715 - p[..., 1], p[..., 2] - .142), -form(p) - .02)), q, cls="trim", tris=420, **H)
    q = [(.092, .006), (.074, -.034), (.024, -.052), (-.020, -.030), (-.150, -.004), (-.168, .050), (-.040, .040), (.060, .030)]
    b.add("head", "vane", slat(q, .024, ((.111, 1.708, .0), (.03, 0, 1), (.02, 1, 0)), .008), (.06, 1.61, -.19), (.17, 1.86, .14), cls="plate", tris=260, **H)


def lumen(b):
    """Living porcelain, from the art in art/lumen-armor: long smooth petals with a coloured border, a chest crossed like a robe, the face free."""
    sk = b.skin; both = lambda p: sk(np.stack([np.abs(p[..., 0]), p[..., 1], p[..., 2]], -1)); sym = sym_curve

    def petal(piece, name, form, chart, line, off, lo, hi, rim=.011, tris=700, tuck=.03, half=False, deco=(), **k):
        """a smooth shell with a border of the second colour round it"""
        hole = inset(line, rim + .009); at = lambda p: poly(chart(p) * ([1, 1] if not half else [0, 1]) + (np.abs(chart(p)) * [1, 0] if half else 0), hole)
        ring = lambda fn: lambda p: np.maximum(fn(p), -at(p))   # only a ring: a whole second shell would show through the first in the simpler meshes
        for nm, l, o, c, n, d in ((name + "rim", line, off, "second", tris * 2 // 3, ()), (name, inset(line, rim), off + .004, "plate", tris, deco)):
            fn = plate(form, chart, l, o, .006, d, under=0, half=half, tuck=tuck); b.parts.append(sdf.Part(nm, piece, ring(fn) if c == "second" else fn, lo, hi, base=both, cls=c, tris=n, **k))
    # ---- chest: two long petals, his left one over the right, a tongue below them and one long shell behind
    trunk = loft((V(0, 0, .02), V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)), [(.90, .130, .122, .195, .195), (1.00, .136, .124, .182, .182), (1.08, .138, .104, .170, .170), (1.17, .136, .094, .166, .166), (1.26, .145, .116, .194, .194), (1.36, .153, .141, .224, .224), (1.46, .122, .128, .218, .218), (1.54, .086, .082, .172, .172)])
    robe = curve([(.012, 1.450), (.060, 1.500), (.110, 1.522), (.152, 1.512), (.176, 1.450), (.160, 1.360), (.112, 1.265), (.045, 1.165), (-.015, 1.085), (-.048, 1.052), (-.070, 1.100), (-.078, 1.200), (-.068, 1.300), (-.036, 1.390)])
    lo, hi, tor = (-.13, 1.02, -.06), (.30, 1.56, .24), dict(only=("spine",), stiff=.6, vox=.0032); y = 1.352; gem = lambda k: curve([(0, y - .056 * k), (.013 * k, y - .024 * k), (.013 * k, y + .024 * k), (0, y + .056 * k), (-.013 * k, y + .024 * k), (-.013 * k, y - .024 * k)], 24)
    petal("chest", "robe", trunk, TOR, robe, .009, lo, hi, tris=1300, side="L", deco=[("raise", gem(1.25), -.005, .003)], **tor)
    petal("chest", "under", trunk, TOR, robe, .000, lo, hi, tris=1000, side="R", **tor)
    b.slab("chest", "lamp", trunk, TOR, gem(1.0), .012, (0, 1.27, .08), (.05, 1.44, .23), bevel=.003, half="s", cls="glow", tris=110, only=("spine",), stiff=1)
    b.slab("chest", "tongue", trunk, TOR, curve([(-.066, 1.25), (.066, 1.25), (.070, 1.12), (.052, 1.00), (.026, .935), (0, .915), (-.026, .935), (-.052, 1.00), (-.070, 1.12)]), -.004, (0, .88, .0), (.12, 1.28, .22), bevel=.005, half="s", cls="second", tris=420, only=("spine", "pelvis"), stiff=.4)
    petal("chest", "back", trunk, BAK, sym([(0, 1.532), (.070, 1.530), (.135, 1.522), (.172, 1.450), (.162, 1.350), (.118, 1.220), (.064, 1.110), (0, 1.056)]), .002, (0, 1.03, -.19), (.30, 1.56, .06), tris=1000, tuck=.05, half="s", **tor)
    b.slab("chest", "backline", trunk, BAK, [(-.05, 1.505), (.0065, 1.505), (.005, 1.085), (-.05, 1.085)], .0105, (0, 1.06, -.18), (.04, 1.53, .0), bevel=.003, half="s", cls="trim", tris=160, **tor)
    collar(b, off=.006, y0=1.540, y1=1.600, cls="cloth", front=.018, lip=False, deco=[("groove", [(-.1, y), (.4, y + .010)], .005, .003) for y in (1.560, 1.580)])
    neck = loft((V(0, 0, .012), V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)), [(1.44, .130, .108, .140, .140), (1.51, .104, .092, .112, .112), (1.57, .104, .100, .106, .106), (1.63, .120, .120, .122, .122)], 2); ch = round_axis((0, 0, .012), (0, 1, 0), R0=.075)
    b.hug("chest", "yoke", planar((0, 0, 0), (1, 0, 0), (0, 0, 1)), sym([(0, -.125), (.070, -.118), (.135, -.080), (.168, -.012), (.140, .052), (.080, .088), (0, .100)]), .017, (0, 1.44, -.14), (.20, 1.60, .13), bevel=.006, half="s", tris=700, only=("spine", "clavicle"), stiff=.5)
    top = curve([(.002, 1.450), (.024, 1.490), (.052, 1.545), (.090, 1.592), (.150, 1.617), (.250, 1.622)], 24, closed=False); lo, hi, cw = (0, 1.42, -.17), (.19, 1.66, .20), {"spine_03": 1.0}
    b.slab("chest", "collar", neck, ch, np.concatenate([top, [(.25, 1.45), (.0, 1.43)]]), .0, lo, hi, bevel=.005, half="s", tuck=.011, tris=800, w=cw)
    b.slab("chest", "collarrim", neck, ch, ribbon(top[::4], .0065, 24), .003, lo, hi, bevel=.004, half="s", tuck=.014, cls="second", tris=560, w=cw, vox=.003)
    belt(b, off=.013, y0=1.000, y1=1.038, pouches=0, buckle=False)
    b.torso("chest", "buckle", sym([(0, .994), (.026, 1.001), (.038, 1.019), (.026, 1.037), (0, 1.044)]), .025, .97, 1.07, cls="trim", tris=200, bevel=.006, only=("pelvis", "spine"), stiff=1)
    # ---- shoulders and arms
    fu, ff = frame(SH, EL), frame(EL, WR); uo, fo = round_axis(SH, EL, front=fu[3], out=fu[2], R0=.055), round_axis(EL, WR, front=ff[3], out=ff[2], R0=.045)
    arm = loft(fu, [(-.10, .088, .084, .070, .07), (-.03, .094, .088, .078, .08), (.04, .090, .086, .080, .08), (.12, .074, .072, .070, .07), (.21, .070, .064, .062, .07)])
    petal("shoulders", "petal", arm, uo, sym([(0, -.092), (.050, -.072), (.084, -.015), (.088, .055), (.064, .135), (.030, .180), (0, .194)]), .0, np.minimum(SH, EL) - .13, np.maximum(SH, EL) + .13, tris=1000, tuck=.034, w={"clavicle_l": .4, "upperarm_l": .6})
    fore = loft(ff, [(-.05, .060, .054, .060, .054), (.05, .066, .055, .061, .056), (.15, .051, .048, .051, .046), (.265, .041, .039, .038, .035)]); lo, hi = np.minimum(EL, WR) - .11, np.maximum(EL, WR) + .11
    b.slab("hands", "vambrace", fore, fo, np.concatenate([curve([(-.16, .090), (-.105, .082), (-.056, .030), (0, -.034), (.056, .030), (.105, .082), (.16, .090)], 28, closed=False), [(.16, .250), (-.16, .250)]]), .0, lo, hi, bevel=.006, tuck=.013, tris=1100, only=("lowerarm",), stiff=.9)
    glove(b, off=.008, knuckles=False)
    # ---- legs: the long hip petals, an oval knee, smooth shins with one gold line
    ft, fc = frame(HIP, KN), frame(KN, AN); ho = round_axis(HIP, KN, front=ft[3], out=ft[2], R0=.085)
    thigh = loft(ft, [(-.08, .128, .112, .110, .11), (.04, .146, .110, .118, .11), (.18, .146, .100, .118, .11), (.30, .128, .092, .106, .10), (.40, .108, .086, .098, .09)], 2.1)
    petal("legs", "petal", thigh, ho, sym([(0, -.056), (.052, -.040), (.094, .020), (.100, .110), (.080, .220), (.040, .325), (0, .368)]), .0, HIP - V(.06, .42, .17), HIP + V(.22, .12, .20), rim=.013, tris=1100, tuck=.020, only=("thigh",), stiff=.9)
    c = KN + V(0, .034, .050); b.add("legs", "knee", ellipsoid(c, (.045, .062, .046)), c - .08, c + .08, base=sk, tris=300, w={"calf_l": .5, "thigh_l": .5})
    shin = loft(fc, [(-.06, .096, .090, .080, .064), (.05, .082, .112, .090, .066), (.15, .074, .117, .094, .069), (.28, .061, .095, .080, .055), (.375, .060, .074, .062, .044)]); lo, hi = np.minimum(KN, AN) - .15, np.maximum(KN, AN) + .15
    b.slab("legs", "greave", shin, CA, np.concatenate([curve([(-.19, .072), (-.115, .080), (-.060, .035), (0, -.030), (.060, .035), (.115, .080), (.19, .072)], 28, closed=False), [(.19, .356), (.04, .360), (0, .374), (-.04, .360), (-.19, .356)]]), .0, lo, hi, bevel=.006, tuck=.014, tris=1500, only=("calf",), stiff=.7, deco=[("groove", [(s * .104, .06), (s * .088, .38)], .005, .004) for s in (-1, 1)])
    b.slab("legs", "shinline", shin, CA, [(0, -.012), (.0048, .010), (.0036, .345), (-.0036, .345), (-.0048, .010)], .005, lo, hi, bevel=.003, cls="trim", tris=200, only=("calf",), stiff=.7)
    # ---- boots: one smooth last on a flat sole
    toe = ellipsoid((.210, .034, .138), (.051, .044, .102)); sole = curve([(.198, -.066), (.236, -.054), (.248, .0), (.254, .080), (.268, .160), (.248, .226), (.212, .250), (.176, .232), (.154, .160), (.152, .080), (.150, .0), (.162, -.054)])
    b.add("feet", "upper", lambda p: smax(smax(smin(sk(p) - .012, toe(p), .02), p[..., 1] - .146, .004), .012 - p[..., 1], .004), (.10, -.01, -.13), (.32, .18, .29), base=sk, tris=1000, only=("foot", "ball", "calf"), stiff=.1)
    b.add("feet", "sole", lambda p: cmax(poly(p[..., [0, 2]], sole), np.abs(p[..., 1] - .012) - .014, .005), (.12, -.02, -.10), (.31, .05, .29), cls="dark", tris=380, only=("foot", "ball"), stiff=0, vox=.0035)
    # ---- helm: a cap and three petals leaning back, open at the face
    form = helm_base(.113, .136, .143, jaw=(.062, .060, .066), jy=1.632, jz=.052, k=.05, c=(0, 1.712, .047)); H = dict(w=HEADW, vox=.003)
    b.sphere_plate("head", "cap", form, HC, [(-.45, .062), (.0, .062), (.060, .064), (.118, .034), (.150, -.030), (.200, -.074), (.45, -.084), (.45, .30), (-.45, .30)], .006, (0, 1.56, -.14), (.16, 1.90, .25), thick=.011, bevel=.004, tris=1500, w=HEADW, deco=[("dome", .150, .030, .085, .017)])
    o, n = V(0, 1.800, .110), unit(V(0, .6, .8)); ch = planar(o, (1, 0, 0), (0, .8, -.6)); line = sym([(0, -.094), (.028, -.070), (.052, -.022), (.056, .035), (.036, .092), (0, .124)]); lift = ("tilt", (0, -.09), (0, 1), .055)
    for nm, l, off, cls, tris in (("browrim", line, .010, "trim", 520), ("brow", inset(line, .007), .014, "plate", 620)):
        fn = plate(form, ch, l, off, .004, [lift], thick=.018, half="s"); hole = inset(line, .016) if cls == "trim" else None
        b.add("head", nm, lambda p, fn=fn, hole=hole: np.maximum(np.maximum(fn(p), -((p - o) @ n) - .075), -poly(np.abs(ch(p)) * [1, 0] + ch(p) * [0, 1], hole) if hole is not None else -9.0), (0, 1.70, -.06), (.08, 1.94, .26), cls=cls, tris=tris, **H)
    line = curve([(.118, 1.566), (.122, 1.622), (.094, 1.668), (.050, 1.722), (.000, 1.780), (-.054, 1.824), (-.112, 1.846), (-.106, 1.800), (-.070, 1.735), (-.016, 1.672), (.040, 1.608), (.084, 1.564)], 48)
    fn = plate(form, planar((0, 0, 0), (0, 0, 1), (0, 1, 0)), line, .016, .005, [("tilt", (.05, 1.70), (-.75, .66), .07)], thick=.016, half=False)
    b.add("head", "sidepetal", lambda p: np.maximum(fn(p), .030 - p[..., 0]), (.02, 1.54, -.15), (.18, 1.88, .15), tris=900, **H)
    b.add("head", "napeline", lambda p: np.maximum(cmax(np.abs(form(p) - .006) - .003, p[..., 0] - .004, .002), np.maximum(p[..., 2] + .030, 1.640 - p[..., 1])), (0, 1.62, -.14), (.03, 1.88, .0), cls="trim", tris=160, **H)


def sapper(b):
    """Blast suit: quilted pads, a high collar and a thick faceplate."""
    quilt = lambda y0, y1, n, x=.3: [("groove", [(-.1, y), (x, y)], .007, .005) for y in np.linspace(y0, y1, n)]
    b.torso("chest", "breast", [(-.05, 1.460), (.060, 1.474), (.080, 1.506), (.150, 1.506), (.180, 1.440), (.210, 1.350), (.216, 1.250), (.150, 1.206), (-.05, 1.196)], .030, 1.19, 1.51, bevel=.010,
            deco=[("raise", rect(0, 1.330, .220, .150, .024), .010, .010), ("inset", .016, .003, .003), ("groove", [(-.1, 1.330), (.112, 1.330)], .004, .004), *[("bolt", x, y, .0065, .003) for x, y in ((.096, 1.390), (.096, 1.270), (.180, 1.390), (.186, 1.270))]], tris=1300, stiff=.55, paint=lambda p: (np.abs(TOR(p)[..., 1] - 1.440) < .010) * (((TOR(p)[..., 0] + TOR(p)[..., 1]) % .024) < .012))
    b.torso("chest", "lamp", rect(.128, 1.424, .034, .034, .008), .054, 1.39, 1.45, cls="dark", bevel=.004, tris=180, stiff=.6)
    b.torso("chest", "lampglow", rect(.128, 1.424, .022, .022, .005), .0565, 1.39, 1.45, cls="glow", bevel=.001, tris=50, stiff=.6)
    b.torso("chest", "apron", [(-.05, 1.040), (.140, 1.046), (.200, 1.090), (.206, 1.200), (-.05, 1.196)], .020, 1.04, 1.20, cls="cloth", bevel=.008, deco=quilt(1.070, 1.180, 4) + [("groove", [(.07, 1.0), (.07, 1.25)], .005, .004)], tris=560, stiff=.4)
    b.torso("chest", "groin", [(-.05, .850), (.040, .862), (.090, .990), (-.05, .992)], .024, .85, .99, cls="cloth", bevel=.008, deco=quilt(.900, .960, 2) + [("lip", .008, .003)], tris=340, only=("pelvis",), stiff=.8)
    b.torso("chest", "back", [(-.05, 1.500), (.130, 1.500), (.196, 1.400), (.214, 1.270), (.200, 1.080), (-.05, 1.070)], .020, 1.07, 1.5, back=True, bevel=.010, cls="second", deco=quilt(1.120, 1.240, 4) + [("inset", .014, .003, .003)], tris=700, stiff=.45)
    c = V(0, 1.350, -.140); pk = box(c, (.092, .104, .040), .016, None, .04); ch = planar(c, (1, 0, 0), (0, 1, 0))
    b.add("chest", "cooler", lambda p: pk(p) + .007 * sdf.sat((.0050 - np.abs(((ch(p)[..., 1] + .2) % .022) - .011)) / .0015) * (np.abs(ch(p)[..., 0]) < .060) * (ch(p)[..., 1] > -.050) * (p[..., 2] < c[2]), (0, 1.22, -.22), (.13, 1.48, -.08), cls="plate", tris=700, w={"spine_03": 1.0})
    b.add("chest", "hose", horn([(.070, 1.440, -.150), (.110, 1.490, -.110), (.112, 1.530, -.030), (.080, 1.560, .040)], .011, .011), (.03, 1.40, -.19), (.15, 1.59, .08), cls="dark", tris=280, w={"spine_03": .8, "clavicle_l": .2}, side="L")
    belt(b, off=.018, y0=.996, y1=1.044, pouches=3)
    ch = round_axis((0, 0, .012), (0, 1, .035), R0=.075)
    b.hug("chest", "collar", ch, [(-.4, 1.480), (.4, 1.480), (.4, 1.622), (.12, 1.618), (.04, 1.584), (-.4, 1.580)], .034, (0, 1.45, -.18), (.20, 1.65, .20), half="s", rmax=.185, deco=[("lip", .012, .005), *[("groove", [(-.1, y), (.4, y + .006)], .006, .005) for y in (1.520, 1.548)]], cls="second", tris=700, only=("spine", "neck", "clavicle"), stiff=.75, bevel=.008)
    dome = [(-.116, -.040), (-.110, .070), (-.056, .118), (.056, .118), (.110, .070), (.116, -.040), (.080, -.076), (-.080, -.076)]
    b.shoulder("pauldron", dome, .020, .022, bevel=.010, deco=[("inset", .014, .003, .003), ("groove", [(-.12, .026), (.12, .026)], .006, .005), ("groove", [(-.12, -.020), (.12, -.020)], .006, .005), ("bolt", 0, .064, .008, .003)], tris=950, paint=lambda p: (np.abs(sphere_chart(SHC, .09, PR)(p)[..., 1] - .003) < .014) * (((sphere_chart(SHC, .09, PR)(p)[..., 0] + sphere_chart(SHC, .09, PR)(p)[..., 1]) % .024) < .012))
    b.limb("hands", "sleeve", "ua", [(-.4, .124), (.4, .124), (.4, .222), (-.4, .222)], .013, cls="cloth", bevel=.006, deco=[("groove", [(-.4, t), (.4, t)], .007, .005) for t in (.150, .176, .200)], tris=520)
    b.cap("hands", "elbow", "elbow", [(-.050, -.050), (.050, -.050), (.058, .040), (.030, .064), (-.030, .064), (-.058, .040)], .017, .012, bevel=.008, deco=[("inset", .012, .003, .003), ("groove", [(-.06, .0), (.06, .0)], .005, .004)], tris=320)
    b.limb("hands", "vambrace", "fa", [(-.060, .060), (.196, .060), (.196, .236), (-.060, .236)], .020, bevel=.009, deco=[("inset", .012, .003, .003), ("raise", rect(.068, .150, .120, .110, .018), .007, .008), ("groove", [(-.1, .150), (.21, .150)], .004, .004)], tris=820)
    b.limb("hands", "cuff", "fa", [(-.4, .228), (.4, .228), (.4, .266), (-.4, .266)], .018, cls="dark", tris=300, bevel=.006, only=("lowerarm", "hand"), deco=[("groove", [(-.4, .247), (.4, .247)], .006, .005)])
    glove(b, off=.010, scale=1.1)
    b.limb("legs", "tasset", "th", [(.020, -.030), (.220, -.050), (.226, .110), (.040, .130)], .030, bevel=.009, cls="cloth", deco=[("inset", .012, .003, .003), *[("groove", [(.0, t), (.24, t - .01)], .007, .005) for t in (.010, .045, .080)]], tris=520, stiff=.6)
    b.limb("legs", "cuisse", "th", [(-.106, .150), (.160, .140), (.170, .300), (.110, .384), (-.070, .384), (-.108, .300)], .022, bevel=.010, deco=[("inset", .013, .003, .003), ("raise", rect(.030, .256, .140, .130, .022), .009, .009), ("groove", [(-.12, .256), (.2, .256)], .004, .004), ("bolt", .080, .206, .006, .003), ("bolt", -.020, .206, .006, .003)], tris=900, paint=lambda p: (np.abs(TH(p)[..., 1] - .172) < .009) * (((TH(p)[..., 0] + TH(p)[..., 1]) % .024) < .012))
    b.limb("legs", "ham", "thb", [(-.100, .150), (.100, .150), (.096, .350), (-.096, .350)], .013, cls="cloth", bevel=.006, deco=[("groove", [(-.12, t), (.12, t)], .007, .005) for t in (.190, .225, .260, .295, .330)], tris=420)
    b.cap("legs", "knee", "knee", [(-.066, -.060), (-.070, .050), (-.034, .086), (.034, .086), (.070, .050), (.066, -.060), (0, -.084)], .024, .016, bevel=.010, deco=[("inset", .012, .003, .003), ("groove", [(-.07, .020), (.07, .020)], .006, .005), ("groove", [(-.07, -.020), (.07, -.020)], .006, .005)], tris=480)
    b.limb("legs", "greave", "ca", [(-.100, .084), (.100, .084), (.110, .230), (.094, .366), (-.094, .366), (-.110, .230)], .026, bevel=.010, deco=[("inset", .013, .003, .003), ("raise", rect(0, .220, .110, .190, .022), .008, .009), ("groove", [(-.12, .220), (.12, .220)], .004, .004)], tris=860)
    b.limb("legs", "calfpad", "cab", [(-.092, .070), (.092, .070), (.092, .330), (-.092, .330)], .016, cls="cloth", bevel=.008, deco=[("groove", [(-.12, t), (.12, t)], .007, .005) for t in (.110, .150, .190, .230, .270)], tris=480)
    boots(b, top=.160, off=.016, heavy=.013, sole=.030, capdeco=[("inset", .010, .003, .003)])
    base = helm_base(.116, .126, .138, jaw=(.080, .070, .090), jy=1.632, jz=.086, k=.05)
    win = [(-.3, -.026), (.074, -.022), (.106, .000), (.106, .050), (.080, .070), (-.3, .074)]
    b.sphere_plate("head", "shell", base, HC, [(-.45, -.090), (.12, -.100), (.45, -.074), (.45, .30), (-.45, .30)], .006, (0, 1.54, -.14), (.18, 1.90, .27), thick=.018, bevel=.006, tris=2300, w=HEADW, vox=.0034,
                   deco=[("raise", [(-.3, -.040), (.082, -.036), (.120, -.006), (.120, .056), (.088, .084), (-.3, .088)], .009, .006), ("raise", win, -.022, .003), *[("bolt", x, y, .005, .0025) for x, y in ((.030, .080), (.100, .068), (.113, .024), (.098, -.024), (.030, -.032))], ("groove", [(.17, -.12), (.17, .30)], .005, .005), ("raise", [(-.1, .120), (.050, .120), (.050, .30), (-.1, .30)], .006, .006)], paint=lambda p: (np.abs(HC(p)[..., 0]) < .046) * (HC(p)[..., 1] > .125) * (((HC(p)[..., 0] + HC(p)[..., 1]) % .028) < .014))
    b.sphere_plate("head", "visor", base, HC, [(-.3, -.034), (.078, -.030), (.116, -.004), (.116, .056), (.086, .080), (-.3, .084)], -.006, (0, 1.58, 0), (.16, 1.84, .27), thick=.005, bevel=.001, cls="visor", tris=420, w=HEADW)
    disc(b, "head", "ear", (.126, 1.690, .030), (1, 0, 0), .036, .014, w=HEADW, cls="second", tris=240)
    lp = V(.112, 1.768, .100); b.add("head", "lamp", cyl(lp - V(0, 0, .028), lp + V(0, 0, .022), .021), lp - .06, lp + .06, cls="dark", tris=160, w=HEADW)
    b.add("head", "lampglow", cyl(lp + V(0, 0, .012), lp + V(0, 0, .0235), .0155), lp - .05, lp + .05, cls="glow", tris=60, w=HEADW, vox=.0025)
    b.add("head", "filter", cyl((.040, 1.592, .150), (.054, 1.582, .194), .020), (.0, 1.54, .11), (.10, 1.64, .23), cls="trim", tris=200, w=HEADW, vox=.0028)


FAMILIES = {f.__name__: f for f in (base, weave, aegis, scrapmail, rig, graven, kestrel, lumen, sapper, packs)}
