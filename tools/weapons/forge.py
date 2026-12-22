"""Hard-surface building blocks for the weapons (Blender as a Python module). Authoring axes, in metres: f forward (muzzle), y up, x right; the hand is at the origin."""
import math
import bpy
import numpy as np
from mathutils import Matrix, Vector

CLASSES = ["paint", "second", "metal", "steel", "trim", "grip", "glow", "glass"]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for n in ("m", "edge"):
        bpy.data.materials.new(n)


def V(f, y, x=0.0):
    return Vector((x, y, -f))   # game axes: x right, y up, -z forward


def _obj(verts, faces):
    me = bpy.data.meshes.new("p"); me.from_pydata([tuple(v) for v in verts], [], faces); me.validate(); o = bpy.data.objects.new("p", me); bpy.context.collection.objects.link(o)
    me.materials.append(bpy.data.materials["m"]); me.materials.append(bpy.data.materials["edge"])
    import bmesh
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.recalc_face_normals(b, faces=b.faces); b.to_mesh(me); b.free()
    return o


# ---- solids: each returns an object
def prof(pts, x0, x1=None):
    """a side profile [(f, y)...] pushed across from x0 to x1 (one number: symmetric)"""
    x0, x1 = (-x0, x0) if x1 is None else (x0, x1); n = len(pts)
    return _obj([V(f, y, x0) for f, y in pts] + [V(f, y, x1) for f, y in pts], [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)])


def plan(pts, y0, y1):
    """a top view outline [(f, x)...] raised from y0 to y1"""
    n = len(pts)
    return _obj([V(f, y0, x) for f, x in pts] + [V(f, y1, x) for f, x in pts], [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)])


def front(pts, f0, f1, s1=1.0):
    """a front view outline [(x, y)...] run from f0 to f1 (scaled by s1 at the far end about its middle)"""
    n = len(pts); c = np.mean(pts, 0)
    return _obj([V(f0, y, x) for x, y in pts] + [V(f1, c[1] + (y - c[1]) * s1, c[0] + (x - c[0]) * s1) for x, y in pts], [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)])


def box(f, y, x, lf, ly, lx, rot=0.0, yaw=0.0, roll=0.0):
    o = prof([(-lf / 2, -ly / 2), (lf / 2, -ly / 2), (lf / 2, ly / 2), (-lf / 2, ly / 2)], lx / 2)
    o.data.transform(Matrix.Translation(V(f, y, x)) @ Matrix.Rotation(yaw, 4, "Y") @ Matrix.Rotation(rot, 4, "X") @ Matrix.Rotation(roll, 4, "Z"))
    return o


def lathe(pts, y=0.0, x=0.0, n=24, axis="f", at=0.0):
    """rings [(f, r)...] turned about a line along f (or 'y' / 'x', with `at` the f of the line)"""
    vs, fs = [], []
    for f, r in pts:
        for k in range(n):
            a = 2 * math.pi * (k + .5) / n; c, s = math.cos(a) * r, math.sin(a) * r
            vs.append(V(f, y + s, x + c) if axis == "f" else V(at + s, y + f, x + c) if axis == "y" else V(at + c, y + s, x + f))
    for i in range(len(pts) - 1):
        for k in range(n):
            fs.append([i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k])
    fs += [list(range(n))[::-1], list(range((len(pts) - 1) * n, len(pts) * n))]
    return _obj(vs, fs)


def tube(f0, f1, r, y=0.0, x=0.0, n=24, inner=0.0, ch=0.0, **k):
    """a barrel: chamfered ends, hollow at the front when `inner` is set"""
    c = ch or r * .12; p = [(f0, r - c), (f0 + c, r), (f1 - c, r), (f1, r - c)]
    if inner:
        p += [(f1, inner), (f1 - min(.05, (f1 - f0) * .6), inner), (f1 - min(.05, (f1 - f0) * .6), .0005)]
    return lathe(p, y, x, n, **k)


def path(pts, r, n=8):
    """a hose along [(f, y, x)...]"""
    P = [V(*p) for p in pts]; Q = []
    for i in range(len(P) - 1):   # Catmull-Rom
        a, b, c, d = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        Q += [0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) for t in np.linspace(0, 1, 6, endpoint=False)]
    Q.append(P[-1]); vs, fs = [], []; up = Vector((0, 1, .013))
    for i, q in enumerate(Q):
        t = (Q[min(i + 1, len(Q) - 1)] - Q[max(i - 1, 0)]).normalized(); u = t.cross(up).normalized(); w = u.cross(t)
        vs += [q + (u * math.cos(2 * math.pi * k / n) + w * math.sin(2 * math.pi * k / n)) * r for k in range(n)]
    for i in range(len(Q) - 1):
        fs += [[i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k] for k in range(n)]
    return _obj(vs, fs + [list(range(n))[::-1], list(range((len(Q) - 1) * n, len(Q) * n))])


def loft(rings):
    """rings of the same number of points [(f, y, x)...], closed at both ends"""
    n = len(rings[0]); vs = [V(*p) for r in rings for p in r]; fs = [[i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k] for i in range(len(rings) - 1) for k in range(n)]
    return _obj(vs, fs + [list(range(n))[::-1], list(range((len(rings) - 1) * n, len(rings) * n))])


def chamfered(w, h, c, cy=0.0):
    """an eight-sided front outline of width w and height h, for `front`"""
    a, b = w / 2, h / 2
    return [(-a + c, cy - b), (a - c, cy - b), (a, cy - b + c), (a, cy + b - c), (a - c, cy + b), (-a + c, cy + b), (-a, cy + b - c), (-a, cy - b + c)]


def rail(f0, f1, y, w=.020, step=.010):
    """an accessory rail: a toothed strip"""
    p = [(f0, y)]; f = f0
    while f + step <= f1 + 1e-6:
        p += [(f, y + .0045), (f + step * .55, y + .0045), (f + step * .55, y + .0018), (f + step, y + .0018)]; f += step
    return prof(p + [(f, y)], w / 2)


class Weapon:
    def __init__(self, name, **meta):
        self.name, self.meta, self.parts = name, meta, []

    def add(self, cls, o, bevel=.0012, cuts=(), seg=1, tier=0, angle=32, smooth=False, mirror=False):
        """finish a solid: cut holes, chamfer the edges (their faces are marked: paint wears there), keep it as class `cls`. tier: shown from that tier on; negative: up to it"""
        for c in cuts:
            m = o.modifiers.new("c", "BOOLEAN"); m.object = c; m.operation = "DIFFERENCE"; m.solver = "EXACT"
        if mirror:   # the same on the other side of the gun
            bpy.context.view_layer.objects.active = o
            dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); a = np.array([v.co for v in me.vertices]); f = [list(p.vertices) for p in me.polygons]; n = len(a)
            mm = bpy.data.meshes.new("q"); mm.from_pydata(np.concatenate([a, a * [-1, 1, 1]]).tolist(), [], f + [[i + n for i in q[::-1]] for q in f]); o.data = mm; mm.materials.append(bpy.data.materials["m"]); mm.materials.append(bpy.data.materials["edge"])
        if bevel:
            m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = seg; m.limit_method = "ANGLE"; m.angle_limit = math.radians(angle); m.material = 1; m.use_clamp_overlap = True; m.miter_outer = "MITER_ARC" if seg > 1 else "MITER_SHARP"
        dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.calc_loop_triangles()
        if not len(me.polygons):
            print("empty part", self.name, cls)
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", co); co = co.reshape(-1, 3)
        fn = np.array([p.normal for p in me.polygons]); area = np.array([p.area for p in me.polygons]); edge = np.array([p.material_index for p in me.polygons]); tri = np.array([t.vertices for t in me.loop_triangles]); tp = np.array([t.polygon_index for t in me.loop_triangles])
        # shading normals: a corner averages the faces round its vertex within 40 degrees, by area, so chamfers take the light and flats stay flat
        by = [[] for _ in co]
        for p in me.polygons:
            for v in p.vertices:
                by[v].append(p.index)
        nr = np.zeros((len(tri), 3, 3)); lim = math.cos(math.radians(62 if smooth else 48))
        for i, t in enumerate(tri):
            for k, v in enumerate(t):
                g = np.array(by[v]); g = g[fn[g] @ fn[tp[i]] > lim]; q = (fn[g] * (area[g] ** (1 if not smooth else .5))[:, None]).sum(0) + fn[tp[i]] * 1e-9; nr[i, k] = q / np.linalg.norm(q)
        self.parts.append(dict(cls=CLASSES.index(cls), tier=tier, pos=co[tri], nrm=nr, edge=edge[tp]))
        for x in (o, *cuts):
            bpy.data.objects.remove(x)
        return self

    def build(self, quality=96):
        """joined, welded arrays with baked occlusion"""
        import igl
        pos = np.concatenate([p["pos"] for p in self.parts]).reshape(-1, 3); nrm = np.concatenate([p["nrm"] for p in self.parts]).reshape(-1, 3)
        rep = lambda k, per=False: np.concatenate([np.repeat(p[k] if per else np.full(len(p["pos"]), p[k]), 3) for p in self.parts])
        cls, tier, edge = rep("cls"), rep("tier"), rep("edge", True)
        F = np.arange(len(pos)).reshape(-1, 3); base = tier <= 0
        ao = 1 - igl.ambient_occlusion(pos.astype(np.float64), F[base[::3]].astype(np.int64), (pos + nrm * .0006).astype(np.float64), nrm.astype(np.float64), quality).reshape(-1)
        key = np.concatenate([np.round(pos * 2e4), np.round(nrm * 60), cls[:, None], tier[:, None], edge[:, None]], 1).astype(np.int64)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); idx = inv.reshape(-1, 3)
        a = np.bincount(inv, ao) / np.bincount(inv)
        ok = (idx[:, 0] != idx[:, 1]) & (idx[:, 1] != idx[:, 2]) & (idx[:, 0] != idx[:, 2]); idx = idx[ok]
        return dict(pos=pos[first], nrm=nrm[first], cls=cls[first], tier=tier[first], edge=edge[first], ao=a, idx=idx, triTier=tier[first][idx[:, 0]])
