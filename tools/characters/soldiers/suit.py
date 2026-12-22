"""The undersuit every soldier wears: its shape (a padded layer over the skin) and its stitched panels, in the body's own UVs."""
import numpy as np
import sdf
from sdf import poly, line, rect, sat
from design import TOR, BAK, UA, FA, TH, CA, CAB, THB, WR, HX, HY, HN
from kit import raster, tangent, dilate


def zones(p, W, bones):
    """which chart each point belongs to, from its bone weights (soft)"""
    g = lambda *n: W[:, [i for i, b in enumerate(bones) if b.startswith(n)]].sum(1)
    return dict(torso=g("spine", "pelvis", "clavicle"), ua=g("upperarm"), fa=g("lowerarm"), th=g("thigh"), ca=g("calf"), foot=g("foot", "ball"), hand=g("hand", "thumb", "index", "middle", "ring", "pinky"), neck=g("neck"))


def relief(p, Z):
    """-> (height in metres, pad 0..1). p is mirrored to x >= 0."""
    p = p * [1, 1, 1]; p[:, 0] = np.abs(p[:, 0]); n = len(p); h = np.zeros(n); pad = np.zeros(n)

    def panel(q, pts, hh, w, k, edge=.006):
        nonlocal h, pad
        m = sat(.5 - poly(q, pts) / edge) * k; h += hh * m; pad = np.maximum(pad, m)

    def seam(q, pts, k, w=.0035, d=.0022):
        nonlocal h
        x = line(q, pts); h -= d * sat(1.4 - x / (w * .5)) * k; h += .0006 * sat(1 - np.abs(x - w * 1.9) / .0012) * k

    def ribs(q, t0, t1, step, s0, s1, k, d=.0026):
        nonlocal h, pad
        s, t = q[:, 0], q[:, 1]; m = sat((t - t0) / .006) * sat((t1 - t) / .006) * sat((s - s0) / .006) * sat((s1 - s) / .006) * k
        h += m * d * (np.abs(np.sin((t - t0) / step * np.pi)) ** .6 - .4); pad = np.maximum(pad, m * .9)
    k = sat(Z["torso"] * 2 - .5); q, b = TOR(p), BAK(p); s = np.abs(q[:, 0]); q = np.stack([s, q[:, 1]], 1); b = np.stack([np.abs(b[:, 0]), b[:, 1]], 1)
    seam(q, [(0, .95), (0, 1.55)], k, .005, .003); seam(q, [(.10, .93), (.115, 1.10), (.14, 1.22), (.21, 1.30)], k); seam(q, [(.06, 1.50), (.10, 1.40), (.20, 1.33)], k); seam(q, [(.0, 1.235), (.14, 1.22)], k)
    panel(q, [(.018, 1.27), (.09, 1.25), (.165, 1.30), (.17, 1.34), (.095, 1.38), (.07, 1.44), (.018, 1.44)], .0035, 0, k)
    for y in (1.175, 1.125, 1.075, 1.025):
        panel(q, rect(.052, y, .076, .038, .008), .003, 0, k, .005)
    ribs(q, 1.04, 1.27, .014, .155, .33, k)
    seam(b, [(.035, .95), (.045, 1.18), (.09, 1.33), (.11, 1.52)], k); ribs(b, 1.02, 1.47, .017, -.01, .030, k); panel(b, [(.075, 1.17), (.14, 1.22), (.17, 1.33), (.13, 1.44), (.115, 1.33)], .003, 0, k)
    ribs(q, 1.505, 1.60, .011, -.01, .6, sat(Z["neck"] * 2 - .2))
    k = sat(Z["ua"] * 2 - .5); q = UA(p); panel(q, [(.03, .02), (.14, .02), (.15, .10), (.086, .135), (.02, .10)], .004, 0, k); seam(q, [(.0, .0), (-.01, .27)], k); seam(q, [(.086, .135), (.086, .27)], k); seam(q, [(-.2, .165), (.2, .165)], k)
    e = sat(Z["ua"] + Z["fa"] - .5) * 2; ribs(FA(p), -.040, .050, .012, -.2, .2, sat(e))
    k = sat(Z["fa"] * 2 - .5); q = FA(p); seam(q, [(0, .05), (.01, .27)], k); panel(q, [(.03, .08), (.11, .08), (.10, .20), (.04, .20)], .0035, 0, k); seam(q, [(-.2, .225), (.2, .225)], k, .006, .003)
    k = sat(Z["th"] * 2 - .5); q, b = TH(p), THB(p); panel(q, [(-.03, .13), (.07, .10), (.14, .14), (.13, .28), (.08, .37), (-.02, .37), (-.05, .26)], .0045, 0, k); seam(q, [(-.075, .10), (-.075, .44)], k); seam(q, [(.165, -.02), (.15, .46)], k); seam(q, [(-.06, .25), (.14, .23)], k)
    ribs(b, .06, .13, .013, -.09, .09, k); ribs(b, .37, .47, .013, -.08, .08, k)
    kn = sat(Z["th"] + Z["ca"]); q = CA(p); panel(q, [(-.045, -.045), (.045, -.045), (.055, .01), (.035, .055), (-.035, .055), (-.055, .01)], .008, 0, kn, .010); seam(q, [(-.05, .005), (.05, .005)], kn)
    k = sat(Z["ca"] * 2 - .5); b = CAB(p); seam(q, [(.10, .02), (.08, .40)], k); seam(q, [(-.10, .02), (-.08, .40)], k); panel(q, [(-.035, .09), (.035, .09), (.03, .32), (-.03, .32)], .004, 0, k); ribs(b, .10, .30, .016, -.05, .05, k)
    k = sat(Z["hand"] * 2 - .5) * sat((((p - WR) @ HN) + .004) / .006); q = np.stack([(p - WR) @ HX, (p - WR) @ HY], 1)
    panel(q, [(-.025, .025), (.025, .025), (.030, .085), (-.030, .085)], .0025, 0, k, .004); [seam(q, [(s, .09), (s * 1.15, .125)], k, .003, .0015) for s in (-.016, .001, .018)]
    return h, pad


def bare(body):
    """1 where the skin shows: the head and the top of the neck"""
    return ((body.W[:, [body.bones.index("head"), body.bones.index("neck_01")]] @ [1, .8] > .5) & (body.ref[:, 1] > 1.545)).astype(float)


def shape(body, bid, skinmask):
    """the suit is not skin tight: smooth the anatomy under it, lift it off the skin and add its pads"""
    v = body.v[bid].copy(); n = len(v); from scipy.sparse import coo_matrix, diags
    e = np.concatenate([np.stack([q, np.roll(q, 1)], 1) for q in map(np.asarray, body.quads)]); e = np.concatenate([e, e[:, ::-1]])
    A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)).tocsr(); A.data[:] = 1; L = diags(1 / np.asarray(A.sum(1)).ravel()) @ A
    Z = zones(body.ref, body.W, body.bones); s = 1 - skinmask
    for _ in range(4):
        s = np.minimum(1 - skinmask, L @ s)   # fade in from the collar
    fine = np.maximum(Z["hand"], 0)
    k = (s * (1 - fine) * .75)[:, None]; p = v
    def smooth(p, k, n):   # there and back again (Taubin), so that limbs keep their thickness
        for _ in range(n):
            p = p + (L @ p - p) * k; p = p - (L @ p - p) * k * 1.05
        return p
    p = smooth(v, k, 10)
    hip = (s * sat((.10 - np.abs(body.ref[:, 1] - .93)) / .05) * sat((Z["torso"] + Z["th"])))[:, None] * .7
    p = smooth(p, hip, 22)
    N = np.zeros_like(p); t = body.tris; f = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]]); [np.add.at(N, t[:, i], f) for i in range(3)]; N /= np.linalg.norm(N, axis=1, keepdims=True)
    h, _ = relief(body.ref, Z); trousers = np.minimum(1, Z["th"] + Z["ca"])
    return p + N * (s * ((.0055 + .0065 * trousers) * (1 - fine) + .0012 * fine + np.maximum(h, 0) * .9 * (1 - fine)))[:, None]


def bake_suit(body, uvs, tris, corner_v, size):
    """normal and mask (occlusion, wear, pad) of the suit in the body's UV layout"""
    P_, W = body.ref, body.W; T, Fi, B = raster(uvs, size); c = corner_v[Fi]; P = (P_[c] * B[:, :, None]).sum(1); w = (W[c] * B[:, :, None]).sum(1)
    gu, gv = tangent(P_[corner_v], uvs, None); fn = np.cross(P_[corner_v[:, 1]] - P_[corner_v[:, 0]], P_[corner_v[:, 2]] - P_[corner_v[:, 0]])
    N = fn[Fi] / np.linalg.norm(fn[Fi], axis=1, keepdims=True); s = 1 / np.sqrt(np.maximum(np.maximum((gu * gu).sum(1), (gv * gv).sum(1)), 1e-20))[:, None]; U, Vv = (gu * s)[Fi], (gv * s)[Fi]
    Z = zones(P, w, body.bones); e = .0008; H = lambda p: relief(p, Z)[0]
    dx = (H(P + U * e) - H(P - U * e)) / (2 * e); dy = (H(P + Vv * e) - H(P - Vv * e)) / (2 * e); h, pad = relief(P, Z)
    n = np.stack([-dx, -dy, np.ones(len(dx))], 1); n /= np.linalg.norm(n, axis=1, keepdims=True); r = .004
    around = np.mean([H(P + d * r) for d in (U, -U, Vv, -Vv)], 0); cav = np.clip((around - h) / .0022, -1, 1)
    nrm = np.full((size * size, 2), .5); mask = np.tile([1., .5, 0], (size * size, 1)); nrm[T] = n[:, :2] * .5 + .5
    mask[T] = np.stack([np.clip(1 - .75 * np.maximum(cav, 0), .1, 1), np.clip(.5 - .4 * cav, 0, 1), pad], 1); fill = np.zeros(size * size, bool); fill[T] = True
    return dilate(nrm, fill, size), dilate(mask, fill, size)
