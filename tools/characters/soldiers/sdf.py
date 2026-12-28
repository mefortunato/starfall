"""Solid modelling for the armour: signed distance fields on the reference body.

Units are metres on the 1.8 m reference body, x = the soldier's left, y = up, z = forward. Everything is modelled for x >= 0 and mirrored.
A plate is a region drawn in 2D on a chart (a cylinder unrolled round the torso or a limb, or a sphere round the head or shoulder) and
raised off a base field (the skin, or a smooth form), so it follows the body it sits on by construction."""
import numpy as np
from scipy.ndimage import map_coordinates, spline_filter, gaussian_filter

V = lambda *a: np.array(a, np.float64)
unit = lambda v: v / np.linalg.norm(v)


class Grid:
    """A distance field sampled on a regular grid, read back with a cubic spline (smooth normals)."""

    def __init__(self, lo, step, data):
        self.lo, self.step, self.shape = np.asarray(lo), step, data.shape
        self.c = spline_filter(data.astype(np.float32), 3, output=np.float32)

    def __call__(self, p):
        q = (p - self.lo) / self.step
        c = np.clip(q, 1, np.array(self.shape) - 2)
        out = np.linalg.norm(q - c, axis=-1) * self.step
        return map_coordinates(self.c, c.reshape(-1, 3).T, order=3, prefilter=False, mode="nearest").reshape(p.shape[:-1]) + out


def mesh_grid(verts, tris, lo, hi, step, sigma=0.0):
    import igl
    n = np.ceil((np.asarray(hi) - lo) / step).astype(int) + 1
    ax = [lo[i] + step * np.arange(n[i]) for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3)
    d = igl.signed_distance(np.asfortranarray(P), np.asfortranarray(verts.astype(np.float64)), np.asfortranarray(tris.astype(np.int64)), sign_type=igl.SIGNED_DISTANCE_TYPE_FAST_WINDING_NUMBER)[0]
    d = d.reshape(n)
    if sigma:
        d = gaussian_filter(d, sigma / step)
    return Grid(lo, step, d)


# ---------------------------------------------------------------- 2D
def poly(q, pts):
    """signed distance to a closed polygon (negative inside)"""
    P = np.asarray(pts, float); d = np.full(q.shape[:-1], 1e9); s = np.ones(q.shape[:-1])
    for i in range(len(P)):
        a, b = P[i], P[i - 1]; e = b - a; w = q - a
        if e @ e < 1e-14:
            continue
        t = np.clip((w @ e) / (e @ e), 0, 1); r = w - t[..., None] * e
        d = np.minimum(d, (r * r).sum(-1))
        c1 = q[..., 1] >= a[1]; c2 = q[..., 1] < b[1]; c3 = e[0] * w[..., 1] > e[1] * w[..., 0]
        s = np.where((c1 & c2 & c3) | (~c1 & ~c2 & ~c3), -s, s)
    return s * np.sqrt(d)


def line(q, pts):
    """distance to an open polyline"""
    P = np.asarray(pts, float); d = np.full(q.shape[:-1], 1e9)
    for a, b in zip(P[:-1], P[1:]):
        e = b - a; w = q - a; t = np.clip((w @ e) / max(e @ e, 1e-12), 0, 1); r = w - t[..., None] * e
        d = np.minimum(d, (r * r).sum(-1))
    return np.sqrt(d)


def rect(cx, cy, w, h, c=0.0, rot=0.0):
    """a rectangle with chamfered corners, as polygon points"""
    x, y = w / 2, h / 2
    p = [(-x + c, -y), (x - c, -y), (x, -y + c), (x, y - c), (x - c, y), (-x + c, y), (-x, y - c), (-x, -y + c)] if c else [(-x, -y), (x, -y), (x, y), (-x, y)]
    co, si = np.cos(rot), np.sin(rot)
    return [(cx + a * co - b * si, cy + a * si + b * co) for a, b in p]


sat = lambda x: np.clip(x, 0.0, 1.0)
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(sat(x))


def cmax(a, b, r):
    """intersection with a chamfered edge that is slightly rounded"""
    if r <= 0:
        return np.maximum(a, b)
    m = np.maximum(a, b); c = (a + b + r) * 0.70710678
    k = r * 0.35; h = sat(0.5 + 0.5 * (c - m) / k)
    return m * (1 - h) + c * h + k * h * (1 - h)


def smin(a, b, k):
    h = sat(0.5 + 0.5 * (b - a) / k)
    return b * (1 - h) + a * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


# ---------------------------------------------------------------- 3D forms
def euler(x=0, y=0, z=0):
    c, s = np.cos, np.sin
    X = np.array([[1, 0, 0], [0, c(x), -s(x)], [0, s(x), c(x)]]); Y = np.array([[c(y), 0, s(y)], [0, 1, 0], [-s(y), 0, c(y)]]); Z = np.array([[c(z), -s(z), 0], [s(z), c(z), 0], [0, 0, 1]])
    return Z @ Y @ X


def ellipsoid(c, r, R=None):
    c, r = np.asarray(c, float), np.asarray(r, float)

    def f(p):
        q = p - c
        if R is not None:
            q = q @ R
        k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-6)
    return f


def box(c, half, r=0.0, R=None, taper=0.0):
    c, h = np.asarray(c, float), np.asarray(half, float)

    def f(p):
        q = p - c
        if R is not None:
            q = q @ R
        hh = h - r
        if taper:   # narrower toward +y
            s = 1 - taper * (q[..., 1] / h[1])
            q = np.stack([q[..., 0] / s, q[..., 1], q[..., 2]], -1)
        a = np.abs(q) - hh
        return np.linalg.norm(np.maximum(a, 0), axis=-1) + np.minimum(a.max(-1), 0) - r
    return f


def cyl(a, b, r0, r1=None, rnd=0.0015):
    a, b = np.asarray(a, float), np.asarray(b, float); L = np.linalg.norm(b - a); u = (b - a) / L; r1 = r0 if r1 is None else r1

    def f(p):
        w = p - a; t = w @ u; rr = np.linalg.norm(w - t[..., None] * u, axis=-1)
        return cmax(rr - (r0 + (r1 - r0) * sat(t / L)), np.abs(t - L / 2) - L / 2, rnd * 2)
    return f


def torus(c, axis, R, r, sq=0.0):
    c = np.asarray(c, float); u = unit(np.asarray(axis, float))

    def f(p):
        w = p - c; t = w @ u; rr = np.linalg.norm(w - t[..., None] * u, axis=-1)
        return np.hypot(rr - R, t) - r if not sq else cmax(np.abs(rr - R) - r, np.abs(t) - sq, r * 0.6)
    return f


def horn(pts, r0, r1):
    """a tapering tube along a polyline"""
    P = np.asarray(pts, float); n = len(P) - 1

    def f(p):
        d = np.full(p.shape[:-1], 1e9)
        for i in range(n):
            a, b = P[i], P[i + 1]; e = b - a; w = p - a; t = sat((w @ e) / (e @ e))
            d = np.minimum(d, np.linalg.norm(w - t[..., None] * e, axis=-1) - (r0 + (r1 - r0) * (i + t) / n))
        return d * 0.95
    return f


def blade(pts, thick, bevel, plane):
    """a flat plate with the outline `pts` (2D) in the plane (origin, u, v)"""
    o, u, v = (np.asarray(x, float) for x in plane); u = unit(u); v = unit(v - (v @ u) * u); n = np.cross(u, v)

    def f(p):
        w = p - o; q = np.stack([w @ u, w @ v], -1); d2 = poly(q, pts); t = np.abs(w @ n)
        return np.maximum(d2, t - thick / 2 * sat(0.12 - d2 / bevel))
    return f


def union(*fs):
    return lambda p: np.minimum.reduce([f(p) for f in fs])


# ---------------------------------------------------------------- charts: p -> (s, t) in metres
def round_axis(a, b, front=(0, 0, 1), R0=0.06, out=(1, 0, 0)):
    """unrolled cylinder round the axis a -> b: s = arc from the front (+ = `out`), t = metres along the axis from a"""
    a, b = np.asarray(a, float), np.asarray(b, float); u = unit(b - a); F = np.asarray(front, float); F = unit(F - (F @ u) * u); S = np.cross(u, F)
    if S @ np.asarray(out, float) < 0:
        S = -S

    def f(p):
        w = p - a
        return np.stack([np.arctan2(w @ S, w @ F) * R0, w @ u], -1)
    f.radial = lambda p: np.linalg.norm((p - a) - ((p - a) @ u)[..., None] * u, axis=-1)
    f.at = lambda s, t, r: a + u * t + r * (np.cos(s / R0) * F + np.sin(s / R0) * S)
    return f


def sphere_chart(c, R0, R=None):
    """longitude and latitude round c: s = R0 * angle from +z toward +x, t = R0 * angle up"""
    c = np.asarray(c, float)

    def f(p):
        q = p - c
        if R is not None:
            q = q @ R
        return np.stack([np.arctan2(q[..., 0], q[..., 2]) * R0, np.arctan2(q[..., 1], np.hypot(q[..., 0], q[..., 2])) * R0], -1)
    return f


def planar(o, u, v):
    o, u, v = np.asarray(o, float), unit(np.asarray(u, float)), unit(np.asarray(v, float))
    return lambda p: np.stack([(p - o) @ u, (p - o) @ v], -1)


# ---------------------------------------------------------------- plates
FINE = True   # hairline detail (grooves, bolts) is left out while meshing and baked into the normal map instead


def height(q, o, deco):
    """surface relief: what is added to the plate's height at chart position q (o = distance to the outline)"""
    h = np.zeros(q.shape[:-1])
    for d in deco:
        k = d[0]
        if not FINE and k in ("groove", "loop", "inset", "bolt"):
            continue
        if k == "ridge":      # polyline, height, falloff: a faceted crease
            h += d[2] * sat(1 - line(q, d[1]) / d[3])
        elif k == "raise":    # polygon, height (negative = recess), edge width
            h += d[2] * sat(0.5 - poly(q, d[1]) / d[3])
        elif k == "groove":   # polyline, width, depth
            h -= d[3] * sat((d[2] * 0.75 - line(q, d[1])) / (d[2] * 0.45))
        elif k == "loop":     # closed groove
            h -= d[3] * sat((d[2] * 0.75 - np.abs(poly(q, d[1]))) / (d[2] * 0.45))
        elif k == "lip":      # width, height: a rolled edge
            h += d[2] * sat((d[1] + o) / (d[1] * 0.35))
        elif k == "inset":    # distance from the edge, width, depth: a groove that follows the outline
            h -= d[3] * sat((d[2] * 0.75 - np.abs(o + d[1])) / (d[2] * 0.45))
        elif k == "bolt":     # s, t, radius, height
            r = np.hypot(q[..., 0] - d[1], q[..., 1] - d[2])
            h += d[4] * sat((d[3] - r) / 0.0012) - 0.0012 * sat(1 - np.abs(r - d[3] - 0.0012) / 0.0014) - 0.0014 * sat((d[3] * 0.45 - r) / 0.0008)
        elif k == "tilt":     # origin (s, t), direction, slope: a plane, for wedge forms
            h += ((q[..., 0] - d[1][0]) * d[2][0] + (q[..., 1] - d[1][1]) * d[2][1]) * d[3]
        elif k == "dome":     # s, t, radius, height
            r = np.hypot(q[..., 0] - d[1], q[..., 1] - d[2]) / d[3]
            h += d[4] * sat(1 - r * r)
        else:
            raise KeyError(k)
    return h


class Part:
    def __init__(self, name, piece, fn, lo, hi, cls="plate", tris=600, w=None, stiff=0.5, base=None, paint=None, vox=0.004, only=None, side=None, far=.12):
        self.__dict__.update(locals()); del self.__dict__["self"]

    def __call__(self, p):
        return self.fn(p)


def plate(base, chart, outline, off, bevel=0.004, deco=(), under=0.0025, thick=None, half=True, rmax=None, tuck=0.006):
    """a plate fn: `outline` on `chart`, raised `off` above `base`. thick=None: solid down to the base (hugs it); else a shell of that thickness."""
    outs = outline if isinstance(outline[0][0], (tuple, list)) else [outline]

    def f(p):
        q = chart(p)
        if half == "s":
            q = np.stack([np.abs(q[..., 0]), q[..., 1]], -1)
        o = np.minimum.reduce([poly(q, x) for x in outs]); d = base(p)
        if under and thick is None:
            o = o + under * sat((0.0055 - d) / 0.0015)
        top = d - (off(q) if callable(off) else off) - height(q, o, deco)
        r = cmax(o, top, bevel)
        r = np.maximum(r, -(d + tuck)) if thick is None else cmax(r, (off if not callable(off) else 0) - thick - d, 0.0015)
        if rmax:
            r = np.maximum(r, chart.radial(p) - rmax)
        return r
    return f
