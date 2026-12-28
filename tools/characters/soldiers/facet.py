"""Flat slabs with beveled edges: convex solids from a few corner points, for armour that is built from blocks instead of moulded to the body."""
import numpy as np
from scipy.spatial import ConvexHull
import sdf


def mirrored(pts):
    """the points and their mirror images, for solids across the middle of the body"""
    P = np.asarray(pts, float); return np.concatenate([P, P * [-1, 1, 1]])


class Hull:
    """The convex solid round `pts`, every edge cut by a flat bevel about `bevel` wide."""

    def __init__(self, pts, bevel=.006):
        h = ConvexHull(np.asarray(pts, float), qhull_options="QJ Pp" if len(pts) < 5 else "Qt"); E = h.equations; key = {}; cut = {}
        ids = [key.setdefault(tuple(np.round(e, 4)), len(key)) for e in E]; planes = np.array([E[ids.index(i)] for i in range(len(key))])
        for i, near in enumerate(h.neighbors):
            for j in near:
                a, b = ids[i], ids[j]
                if a < b and planes[a, :3] @ planes[b, :3] < .97:
                    n = planes[a, :3] + planes[b, :3]; n /= np.linalg.norm(n); e = h.points[list(set(h.simplices[i]) & set(h.simplices[j]))[0]]; cut[a, b] = np.r_[n, -(n @ e) + bevel * .5]
        self.flat = planes; self.planes = np.concatenate([planes, list(cut.values())]) if bevel and cut else planes

    def __call__(self, p):
        return self.far(p, self.planes)

    @staticmethod
    def far(p, planes):
        d = np.full(p.shape[:-1], -1e9)
        for e in planes:
            d = np.maximum(d, p @ e[:3] + e[3])
        return d

    def shell(self, thick, open_, reach=.2):
        """hollow, with no wall on the faces that look along `open_`"""
        gone = self.flat[:, :3] @ sdf.unit(np.asarray(open_, float)) > .45; inner = self.flat.copy(); inner[:, 3] += np.where(gone, -reach, thick)
        return lambda p: np.maximum(self(p), -self.far(p, inner))

    def band(self, open_, width, thick, grow=.005):
        """a raised border along the open edges of the shell"""
        gone = self.flat[self.flat[:, :3] @ sdf.unit(np.asarray(open_, float)) > .45]; wall = self.shell(thick, open_)
        return lambda p: np.maximum(np.maximum(self(p) - grow, wall(p) - grow), np.minimum.reduce([-(p @ e[:3] + e[3]) - width for e in gone]))


def rings(axis, rows, corner=.4):
    """corner points of an eight-sided tube along a limb. rows: (t, front, back, out, in) in metres from the axis = (a, u, F, S)"""
    a, u, F, S = axis; P = []
    for t, f, b, o, i in rows:
        for x, z in ((o, f), (i, f), (o, b), (i, b)):
            k = corner * min(abs(x), abs(z)); P += [a + u * t + S * (x - np.sign(x) * k) + F * z, a + u * t + S * x + F * (z - np.sign(z) * k)]
    return np.array(P)


def frame(a, b, front=(0, 0, 1)):
    u = sdf.unit(b - a); F = np.asarray(front, float); F = sdf.unit(F - (F @ u) * u); S = np.cross(u, F); return a, u, F, S if S[0] > 0 else -S


def seams(fn, *lines):
    """fine grooves cut where (coordinate function, half width, depth) is near zero; baked, not meshed"""
    def f(p):
        d = fn(p)
        if sdf.FINE:
            for at, w, k in lines:
                d = d + k * sdf.sat((w - np.abs(at(p))) / (w * .5))
        return d
    return f


def slat(pts, thick, plane, bevel=.006):
    """a flat board with the outline `pts` (2D) in the plane (origin, u, v), beveled all round"""
    o, u, v = (np.asarray(x, float) for x in plane); u = sdf.unit(u); v = sdf.unit(v - (v @ u) * u); n = np.cross(u, v)
    return lambda p: sdf.cmax(sdf.poly(np.stack([(p - o) @ u, (p - o) @ v], -1), pts), np.abs((p - o) @ n) - thick / 2, bevel)


def ribbon(curve, half, steps=14):
    """outline of a band `half` wide to each side of a smooth curve through the given 2D points"""
    from scipy.interpolate import CubicSpline
    C = np.asarray(curve, float); k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]; f = CubicSpline(k, C); t = np.linspace(0, k[-1], steps); T = f(t, 1); N = np.stack([-T[:, 1], T[:, 0]], 1) / np.linalg.norm(T, axis=1)[:, None]
    return np.concatenate([f(t) + N * half, (f(t) - N * half)[::-1]])


# ---- smooth shells: a form without edges, and outlines that are curves
def loft(axis, rows, square=2.3):
    """a smooth tube along a limb or the trunk: rows (t, front, back, out, in) in metres from the axis = (a, u, F, S); `square` > 2 fills the corners"""
    from scipy.interpolate import PchipInterpolator
    a, u, F, S = axis; T = np.array(rows, float); T[:, 1:] = np.abs(T[:, 1:]); g = PchipInterpolator(T[:, 0], T[:, 1:])

    def f(p):
        w = p - a; z, x = w @ F, w @ S; R = g(np.clip(w @ u, T[0, 0], T[-1, 0])); r = np.hypot(x, z) + 1e-9
        k = (np.abs(z) / np.where(z > 0, R[..., 0], R[..., 1])) ** square + (np.abs(x) / np.where(x > 0, R[..., 2], R[..., 3])) ** square
        return .93 * (r - r / (k + 1e-12) ** (1 / square))
    return f


def curve(pts, n=40, closed=True):
    """a smooth line through the 2D points"""
    from scipy.interpolate import CubicSpline
    P = np.asarray(pts, float); P = np.concatenate([P, P[:1]]) if closed else P; k = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1) ** .5)]
    return CubicSpline(k, P, bc_type="periodic" if closed else "natural")(np.linspace(0, k[-1], n, endpoint=not closed))


def inset(line, d):
    """a closed outline moved inward by d"""
    T = np.roll(line, -1, 0) - np.roll(line, 1, 0); N = np.stack([-T[:, 1], T[:, 0]], 1) / np.linalg.norm(T, axis=1)[:, None]; x, y = line.T
    return line + N * d * np.sign((x * np.roll(y, -1) - np.roll(x, -1) * y).sum())
