"""The profession items worn on the upper back, from the sheet in art/professions. One piece per profession id, on the same square mount.

Modelled behind the Terran male with the wearer's back at z = BACK; the game moves each to where the armour he wears ends (soldier-kit.js, PACK).
Items keep their shape far away (`far`): telling professions apart is what they are for."""
import numpy as np
import sdf
from sdf import V, box, cyl, torus, horn, cmax
from facet import Hull, curve, inset, mirrored

BACK, Y = -.200, 1.36
W = {"spine_03": 1.0}


def prism(outline, z0, z1, bevel=.008, ins=.0):
    """the convex outline (x, y) from z0 to z1, drawn in by `ins` at z1"""
    o = np.asarray(outline, float); i = inset(o, ins) if ins else o
    P = np.concatenate([np.c_[o, np.full(len(o), z0)], np.c_[i, np.full(len(i), z1)]]); return Hull(P, bevel), P


def packs(b):
    def put(piece, name, fn, lo, hi, side=None, **k):
        lo, hi = np.array(lo, float), np.array(hi, float); k = dict(w=W, vox=.0034, far=.45, tris=400) | k
        if side is None:
            lo[0] = 0
        b.add(piece, name, fn, lo - (0 if side is None else .012) - np.array([0, .012, .012]) * (side is None), hi + .012, side=side, **k)

    def solid(piece, name, outline, z0, z1, side=None, bevel=.008, ins=0.0, **k):
        fn, P = prism(mirrored(np.c_[outline, np.zeros(len(outline))])[:, :2] if side is None and np.min(np.asarray(outline)[:, 0]) >= 0 else outline, z0, z1, bevel, ins); put(piece, name, fn, P.min(0), P.max(0), side, **k)

    def ordered(half):
        """a closed outline from its right half, listed from the top down"""
        h = np.asarray(half, float); return np.concatenate([h, (h * [-1, 1])[::-1]])

    def mount(piece, w=.088, h=.092, y=Y):
        c = .018; solid(piece, "mount", ordered([(w - c, y + h), (w, y + h - c), (w, y - h + c), (w - c, y - h)]), BACK + .085, BACK - .016, bevel=.006, cls="dark", tris=160)

    Z = BACK - .012
    # ---- Aegis: a folded shield, three heavy slabs like closed shutters
    def aegis(p):
        mount(p, .105)
        for i, (y1, y0, w1, w0, z) in enumerate(((1.625, 1.455, .182, .196, .100), (1.480, 1.310, .174, .158, .078), (1.335, 1.165, .148, .116, .056))):
            c = .022; solid(p, f"slab{i}", ordered([(w1 - c, y1), (w1, y1 - c), (w0, y0 + c), (w0 - c, y0)]), Z, Z - z, bevel=.012, ins=.022, tris=360)
        solid(p, "stripe", ordered([(.180, 1.568), (.186, 1.512)]), Z + .002, Z - .104, bevel=.004, ins=.016, cls="second", tris=140)
    # ---- Lifewright: two fat tanks under one pipe
    def lifewright(p):
        mount(p, .110); x, z = .080, Z - .068; at = lambda y: V(x, y, z); r = .070
        put(p, "tank", lambda q: np.linalg.norm((q - at(0)) - np.stack([0 * q[..., 0], np.clip(q[..., 1], 1.275, 1.465), 0 * q[..., 0]], -1), axis=-1) - r, at(1.2) - r, at(1.54) + r, tris=700)
        for i, y in enumerate((1.300, 1.440)):
            put(p, f"ring{i}", cyl(at(y - .013), at(y + .013), r + .008, rnd=.003), at(y - .013) - [r + .01, 0, r + .01], at(y + .013) + [r + .01, 0, r + .01], cls="second", tris=260)
        put(p, "level", cyl(at(1.312), at(1.428), r + .005, rnd=.002), at(1.31) - [r + .006, 0, r + .006], at(1.43) + [r + .006, 0, r + .006], cls="glow", tris=420)
        for i, (y0, y1) in enumerate(((1.180, 1.215), (1.525, 1.565))):
            put(p, f"neck{i}", cyl(at(y0), at(y1), .028, rnd=.003), at(y0) - [.03, 0, .03], at(y1) + [.03, 0, .03], cls="dark", tris=140)
        arch = curve([(x, 1.55), (x, 1.605), (.062, 1.640), (.030, 1.650), (0, 1.650), (-.030, 1.650)], 26, closed=False)
        put(p, "pipe", horn(np.c_[arch, np.full(len(arch), z)], .017, .017), (0, 1.55, z - .02), (.10, 1.67, z + .02), cls="trim", tris=360, vox=.003)
    # ---- Herald: a tall banner and a speaking horn
    def herald(p):
        mount(p, .070, .080); z = Z - .030; top = 2.080
        put(p, "pole", cyl((0, 1.290, z), (0, top, z), .0155, rnd=.003), (-.02, 1.29, z - .02), (.02, top, z + .02), cls="dark", tris=220)
        put(p, "bar", cyl((-.200, 2.025, z), (.200, 2.025, z), .0135, rnd=.003), (0, 2.01, z - .015), (.200, 2.04, z + .015), cls="dark", tris=160)
        solid(p, "banner", ordered([(.165, 2.000), (.165, 1.800), (.010, 1.765)]), z - .018, z - .042, bevel=.006, cls="second", tris=200)
        solid(p, "loop", [(.095, 2.050), (.140, 2.050), (.140, 1.985), (.095, 1.985)], z + .020, z - .048, "L", bevel=.006, cls="second", tris=100)
        solid(p, "loop2", [(-.095, 2.050), (-.140, 2.050), (-.140, 1.985), (-.095, 1.985)], z + .020, z - .048, "L", bevel=.006, cls="second", tris=100)
        a, e = V(0, 1.300, z + .010), V(0, 1.235, z - .120); u = sdf.unit(e - a)
        bell = lambda q: (np.linalg.norm((q - a) - ((q - a) @ u)[..., None] * u, axis=-1) - (.022 + .066 * sdf.sat(((q - a) @ u) / .145) ** 2.2)) * .75
        put(p, "bell", lambda q: np.maximum(np.maximum(bell(q), np.abs((q - a) @ u - .0725) - .0725), -np.maximum(bell(q) + .009, .070 - (q - a) @ u)), (0, 1.13, z - .16), (.10, 1.35, z + .03), cls="trim", tris=620, vox=.003)
    # ---- Ravager: two broad blades crossed in their sheaths, grips up and out
    def ravager(p):
        mount(p, .080)
        hi, lo = np.array([-.205, 1.625]), np.array([.190, 1.135]); L = np.linalg.norm(lo - hi); d = (lo - hi) / L; n = np.array([-d[1], d[0]]); q2 = lambda pts: np.array([hi + d * s + n * t for s, t in pts])
        for side, m, z1 in (("L", 1, Z), ("R", 1, Z - .034)):
            S = lambda name, pts, z0, zz, **k: solid(p, f"{name}{side}", q2(pts), z1 - z0, z1 - zz, side, **k)
            S("sheath", [(.185, -.046), (.185, .046), (.500, .046), (.470, -.046)], 0, .030, cls="dark", tris=240)
            S("blade", [(.440, -.038), (.440, .038), (.570, .038), (.625, .020), (.560, -.026)], .006, .024, bevel=.006, tris=200)
            S("collar", [(.158, -.034), (.158, .034), (.195, .034), (.195, -.034)], .004, .027, cls="plate", tris=120)
            S("guard", [(.128, -.066), (.128, .066), (.160, .066), (.160, -.066)], -.004, .036, bevel=.008, cls="dark", tris=140)
            g0, g1 = np.r_[q2([(.004, 0)])[0], z1 - .016], np.r_[q2([(.130, 0)])[0], z1 - .016]
            put(p, f"grip{side}", cyl(g0, g1, .0185, rnd=.003), np.minimum(g0, g1) - .02, np.maximum(g0, g1) + .02, side, cls="second", tris=200)
            g2 = np.r_[q2([(-.012, 0)])[0], z1 - .016]; g3 = np.r_[q2([(.022, 0)])[0], z1 - .016]
            put(p, f"pommel{side}", cyl(g2, g3, .0255, rnd=.005), np.minimum(g2, g3) - .026, np.maximum(g2, g3) + .026, side, cls="second", tris=180)
    # ---- Deadeye: one long scope tube slung across the back
    def deadeye(p):
        mount(p); z = Z - .046; A, B = V(.200, 1.130, z), V(-.200, 1.655, z); u = sdf.unit(B - A); L = np.linalg.norm(B - A)
        tube = lambda name, s0, s1, r, **k: put(p, name, cyl(A + u * s0, A + u * s1, r, rnd=k.pop("rnd", .004)), np.minimum(A + u * s0, A + u * s1) - r, np.maximum(A + u * s0, A + u * s1) + r, "L", **k)
        tube("tube", .02, L - .05, .046, tris=420); tube("eye", 0, .085, .055, tris=260); tube("ring0", .185, .235, .058, cls="second", tris=240); tube("ring1", .375, .425, .058, cls="second", tris=240)
        along = lambda q: (q - A) @ u; r = lambda q: np.linalg.norm((q - A) - along(q)[..., None] * u, axis=-1); end = A + u * L
        put(p, "hood", lambda q: np.maximum(cmax(r(q) - .072, np.abs(along(q) - L + .075) - .075, .008), -np.maximum(r(q) - .056, L - .022 - along(q))), end - .18, end + .08, "L", tris=520)
        tube("lens", L - .035, L - .014, .0575, cls="glow", tris=140)
    # ---- Beastcaller: one great curled horn and three claws
    def beastcaller(p):
        mount(p); z = Z - .052; c = V(.030, 1.400)
        t = np.linspace(0, 1, 30); an = np.radians(-28 + 400 * t); R = .150 - .092 * t ** 1.5
        curl = np.c_[c[0] + -R * np.cos(an) * 1.05, c[1] + R * np.sin(an), z - .010 * np.sin(t * 6)]
        put(p, "horn", lambda q: horn(curl, .060, .012)(q) - .0022 * np.sin(np.arctan2(q[..., 1] - c[1], q[..., 0] - c[0]) * 13), (-.22, 1.17, z - .075), (.27, 1.64, z + .07), "L", cls="cloth", tris=1300)
        for i, k in enumerate((6, 15)):
            a, g = curl[k], sdf.unit(curl[k + 1] - curl[k - 1]); rr = .060 - .048 * k / 29 + .009
            put(p, f"band{i}", cyl(a - g * .022, a + g * .022, rr, rnd=.005), a - rr - .02, a + rr + .02, "L", cls="dark", tris=260)
        put(p, "bar", cyl((-.050, 1.262, z), (-.215, 1.262, z), .021, rnd=.005), (-.215, 1.24, z - .021), (-.05, 1.285, z + .021), "L", cls="dark", tris=160)
        for i, x in enumerate((-.078, -.132, -.186)):
            claw = np.c_[x + np.array([0, .002, -.004, -.018]), 1.250 - np.array([0, .050, .098, .135]), z - np.array([0, .010, .008, -.004])]
            put(p, f"claw{i}", horn(claw, .027, .006), claw.min(0) - .03, claw.max(0) + .03, "L", cls="cloth", tris=200)
    # ---- Dronewright: an open dock with its drone inside
    def dronewright(p):
        mount(p, .105, .110); z1 = Z - .100; yc = 1.36
        c = .018; fn, P = prism(ordered([(.112 - c, yc + .118), (.112, yc + .118 - c), (.112, yc - .118 + c), (.112 - c, yc - .118)]), Z, z1, .008)
        put(p, "case", lambda q: np.maximum(fn(q), -box((0, yc, z1), (.086, .092, .070), .010)(q)), P.min(0), P.max(0), tris=620)
        put(p, "floor", box((0, yc, Z - .024), (.092, .098, .008)), (0, yc - .1, Z - .035), (.093, yc + .1, Z - .01), cls="dark", tris=60)
        flap = Hull(mirrored([(.118, yc + s * .110, z1 + e) for s in (-1, 1) for e in (.002, .024)] + [(.262, yc + s * .096, z1 + .052 + e) for s in (-1, 1) for e in (0, .018)])[:8], .007)
        put(p, "flap", flap, (.11, yc - .115, z1 - .01), (.268, yc + .115, z1 + .08), tris=220)
        for i, y in enumerate((yc + .060, yc - .060)):
            put(p, f"hinge{i}", cyl((.116, y - .018, z1 + .008), (.116, y + .018, z1 + .008), .0135, rnd=.003), (.10, y - .018, z1 - .006), (.13, y + .018, z1 + .022), cls="dark", tris=100)
        ball = lambda q: np.sqrt((q[..., 0] / .074) ** 2 + ((q[..., 1] - yc) / .074) ** 2 + ((q[..., 2] - z1 - .030) / .052) ** 2)
        put(p, "drone", lambda q: np.maximum((ball(q) - 1) * .052, -(np.abs(q[..., 1] - yc) - .004) + -.0 - .03 * (np.abs(q[..., 0]) < .036) - .02 * (ball(q) < .92)), (0, yc - .075, z1 - .03), (.075, yc + .075, z1 + .08), cls="second", tris=480, vox=.003)
        put(p, "drone eye", lambda q: (np.linalg.norm(q - V(0, yc, z1 - .002), axis=-1) - .030), (0, yc - .03, z1 - .032), (.03, yc + .03, z1 + .03), cls="glow", tris=160, vox=.003)
        put(p, "foot", cyl((0, yc + .112, Z - .050), (0, yc + .140, Z - .050), .032, .022, rnd=.004), (0, yc + .11, Z - .085), (.033, yc + .14, Z - .015), cls="dark", tris=140)
        put(p, "mast", cyl((0, yc + .130, Z - .050), (0, yc + .270, Z - .050), .0115), (0, yc + .13, Z - .063), (.012, yc + .27, Z - .037), cls="dark", tris=100, vox=.003)
        put(p, "tip", lambda q: np.linalg.norm(q - V(0, yc + .278, Z - .050), axis=-1) - .024, (0, yc + .25, Z - .075), (.025, yc + .303, Z - .025), cls="second", tris=160, vox=.003)

    for item in (aegis, lifewright, herald, ravager, deadeye, beastcaller, dronewright):
        item(item.__name__)
