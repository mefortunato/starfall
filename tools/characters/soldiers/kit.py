"""Turns the solids of families.py into game meshes: marching cubes -> decimate -> unwrap -> bake (normal, occlusion, wear) -> skin weights."""
import json, os
import numpy as np
from scipy.spatial import cKDTree
import sdf
from races import BODIES, REFERENCE

HEIGHT = 1.8
DETAIL = 0.62   # share of each part's nominal triangle budget: the baked normals carry the rest
CLASSES = ["plate", "second", "dark", "trim", "cloth", "glow", "visor"]


class Body:
    """All bodies at 1.8 m, the reference one with its distance fields, joints and skin weights."""

    def __init__(self, work):
        self.work = work
        d = np.load(os.path.join(work, "bodies.npz")); m = self.meta = json.load(open(os.path.join(work, "bodies.json")))
        self.ids = np.array(sorted(m["groups"]["body"])); self.remap = -np.ones(d[REFERENCE].shape[0], int); self.remap[self.ids] = np.arange(len(self.ids))
        self.faces = [i for i, f in enumerate(m["topo"]["body"]["faces"]) if all(self.remap[v] >= 0 for v in f)]
        self.quads = [self.remap[m["topo"]["body"]["faces"][i]] for i in self.faces]
        self.tris = np.array([(q[0], q[k], q[k + 1]) for q in self.quads for k in range(1, len(q) - 1)])
        self.v, self.k, self.y0, self.raw = {}, {}, {}, d
        for b in BODIES:
            v = d[b][self.ids]; self.y0[b] = v[:, 1].min(); self.k[b] = HEIGHT / np.ptp(v[:, 1]); self.v[b] = self.norm(b, v)
        self.bones = [b for b in m["parent"] if b != "Root"]
        self.ref = self.v[REFERENCE]
        W = np.zeros((d[REFERENCE].shape[0], len(self.bones)))
        for i, b in enumerate(self.bones):
            for vi, w in m["weights"].get(b, []):
                W[vi, i] = w
        W = W[self.ids]; self.W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)
        self.tree = cKDTree(self.ref)
        self._f = None

    def norm(self, b, v):
        return (v - [0, self.y0[b], 0]) * self.k[b]

    def joint(self, bone, end="head", body=REFERENCE):
        return self.norm(body, np.array(self.meta["joints"][body][bone][end]))

    def fields(self):
        """the reference body as drawn (in its suit), which armour is built on: whole, and the hand in finer steps"""
        if self._f is None:
            import pickle
            p = os.path.join(self.work, "fields.pkl")
            if os.path.exists(p):
                self._f = pickle.load(open(p, "rb"))
            else:
                import suit
                worn = suit.shape(self, REFERENCE, suit.bare(self))
                a = sdf.mesh_grid(worn, self.tris, np.array([-0.06, -0.04, -0.2]), [0.72, 1.92, 0.42], 0.006, sigma=0.005)
                h = sdf.mesh_grid(worn, self.tris, np.array([0.46, 0.94, 0.14]), [0.70, 1.20, 0.40], 0.0035, sigma=0.0022)
                self._f = (a, h); pickle.dump(self._f, open(p, "wb"))
        return self._f


def mesh_part(part, body):
    sdf.FINE = False
    try:
        return _mesh_part(part, body)
    finally:
        sdf.FINE = True


def crosses(part):
    """a part for one side only that reaches over the middle of the body: it is not cut there"""
    return bool(part.side) and part.lo[0] < 0


def other_side(fn):
    return lambda p: fn(p * [-1, 1, 1])


def _mesh_part(part, body):
    """marching cubes on x >= 0, buried faces dropped, simplified to the part's triangle budget"""
    from skimage.measure import marching_cubes
    lo, hi = np.array(part.lo, float), np.array(part.hi, float); vx = part.vox
    mid = lo[0] <= 0 and not crosses(part)
    lo -= vx * np.array([0.37, 0.41, 0.43])   # off the round numbers parts are cut at: a face on a grid plane comes out as zero-area triangles
    if mid:
        lo[0] = 0.0
    n = np.ceil((hi - lo) / vx).astype(int) + 1
    ax = [lo[i] + vx * np.arange(n[i]) for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing="ij"), -1)
    D = np.stack([part(P[i]) for i in range(n[0])]).astype(np.float32)
    pad = np.pad(D, ((0 if mid else 1, 1), (1, 1), (1, 1)), constant_values=vx)
    if pad.min() >= 0:
        raise SystemExit(f"{part.name}: empty solid")
    v, f, _, _ = marching_cubes(pad, 0.0, spacing=(vx,) * 3)
    v = v - [0 if mid else vx, vx, vx] + lo
    f = f[:, ::-1]
    n_ = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); c = v[f].mean(1); L = np.linalg.norm(n_, axis=1); ok = L > 1e-14
    s = np.sign((part(c[ok] + n_[ok] / L[ok, None] * vx * 0.5)).mean())
    if s < 0:
        f = f[:, ::-1]
    if mid:
        f = f[~(np.abs(v[f][:, :, 0]) < 1e-6).all(1)]
    target = part.tris * DETAIL
    if part.base is not None:   # the buried faces go after this: a ragged edge cut first uses up the budget and tears the surface
        seen = (part.base(v)[f] > -0.0012).any(1); target /= max(seen.mean(), 0.35)
    v, f = simplify(v, f, target)
    if part.base is not None:   # faces inside the body under a plate are never seen
        f = f[(part.base(v)[f] > -0.0012).any(1) | (part.base(v[f].mean(1)) > -0.0012)]
    if len(f) < 20:
        raise SystemExit(f"{part.name}: nothing left above the body")
    if mid:
        e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1); u, cnt = np.unique(e, axis=0, return_counts=True)
        b = np.unique(u[cnt == 1]); b = b[np.abs(v[b, 0]) < vx * 1.5]; v[b, 0] = 0.0
    free = np.abs(v[:, 0]) > 1e-9 if mid else np.ones(len(v), bool)
    for _ in range(3):   # back onto the true surface
        g = grad(part, v, 0.0008); st = np.clip(part(v), -0.004, 0.004)[:, None] * g
        if part.base is not None:
            st[part.base(v) < 0.002] = 0
        st[~free, 0] = 0; v = v - st * 0.8
    return v, f


def simplify(v, f, target):
    import bpy
    me = bpy.data.meshes.new("t"); me.from_pydata(v.tolist(), [], f.tolist()); o = bpy.data.objects.new("t", me); bpy.context.scene.collection.objects.link(o)
    m = o.modifiers.new("d", "DECIMATE"); m.ratio = min(1.0, target / len(f)); m.use_collapse_triangulate = True
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg).to_mesh(); e.calc_loop_triangles()
    v2 = np.empty(len(e.vertices) * 3); e.vertices.foreach_get("co", v2); f2 = np.empty(len(e.loop_triangles) * 3, int); e.loop_triangles.foreach_get("vertices", f2)
    v2, f2 = v2.reshape(-1, 3), f2.reshape(-1, 3); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    keep = np.linalg.norm(np.cross(v2[f2[:, 1]] - v2[f2[:, 0]], v2[f2[:, 2]] - v2[f2[:, 0]]), axis=1) > 1e-10
    return v2, f2[keep]


def grad(fn, p, e=0.0007):
    g = np.stack([fn(p + np.eye(3)[i] * e) - fn(p - np.eye(3)[i] * e) for i in range(3)], -1)
    return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)


def unwrap(v, f, margin):
    """smart-projected, packed UVs per face corner"""
    import bpy
    me = bpy.data.meshes.new("u"); me.from_pydata(v.tolist(), [], f.tolist()); o = bpy.data.objects.new("u", me); bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=np.radians(58), island_margin=0.0, area_weight=0.3, correct_aspect=False, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(margin=margin, margin_method="FRACTION", rotate=True, rotate_method="ANY", shape_method="CONCAVE")
    bpy.ops.object.mode_set(mode="OBJECT")
    uv = np.empty(len(f) * 6); o.data.uv_layers[0].data.foreach_get("uv", uv); bpy.data.objects.remove(o)
    return uv.reshape(-1, 3, 2)


def corner_normals(v, f, angle=50, mid=None):
    """angle-limited smooth normals per face corner"""
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]; fn = np.cross(b - a, c - a); area = np.linalg.norm(fn, axis=1, keepdims=True); u = fn / np.maximum(area, 1e-12)
    inc = [[] for _ in range(len(v))]
    for i, t in enumerate(f):
        for x in t:
            inc[x].append(i)
    co = np.cos(np.radians(angle)); N = np.empty((len(f), 3, 3))
    for i, t in enumerate(f):
        for k, x in enumerate(t):
            j = np.array(inc[x]); w = j[(u[j] @ u[i]) > co]; n = fn[w].sum(0)
            if mid is not None and abs(v[x, 0]) < 1e-9:
                n[0] = 0 if abs(u[i, 0]) < 0.9 else n[0]
            N[i, k] = n / max(np.linalg.norm(n), 1e-12)
    return N


def raster(uv, size):
    """texel -> (triangle, barycentric): arrays of texel index, face and weights"""
    T, F, B = [], [], []
    for i, t in enumerate(uv * size - 0.5):
        lo = np.maximum(np.floor(t.min(0)).astype(int), 0); hi = np.minimum(np.ceil(t.max(0)).astype(int), size - 1)
        if (hi < lo).any():
            continue
        X, Y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); d = (t[1, 1] - t[2, 1]) * (t[0, 0] - t[2, 0]) + (t[2, 0] - t[1, 0]) * (t[0, 1] - t[2, 1])
        if abs(d) < 1e-9:
            continue
        w0 = ((t[1, 1] - t[2, 1]) * (X - t[2, 0]) + (t[2, 0] - t[1, 0]) * (Y - t[2, 1])) / d; w1 = ((t[2, 1] - t[0, 1]) * (X - t[2, 0]) + (t[0, 0] - t[2, 0]) * (Y - t[2, 1])) / d; w2 = 1 - w0 - w1
        e = 0.7 / max(np.sqrt(abs(d)), 1.0); m = (w0 >= -e) & (w1 >= -e) & (w2 >= -e)
        if m.any():
            T.append((Y[m] * size + X[m])); F.append(np.full(m.sum(), i)); B.append(np.stack([w0[m], w1[m], w2[m]], 1))
    T, F, B = np.concatenate(T), np.concatenate(F), np.concatenate(B)
    out = np.clip(-B.min(1), 0, None); o = np.lexsort((out, T)); T, F, B = T[o], F[o], B[o]; first = np.r_[True, T[1:] != T[:-1]]
    return T[first], F[first], B[first]


def tangent(p, uv, N):
    """the frame three.js derives in the shader for a mesh without tangents: gradients of u and v on the triangle, square to N"""
    e1, e2 = p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]; d1, d2 = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]; n = np.cross(e1, e2)
    g1, g2 = np.cross(e2, n), np.cross(n, e1); k = (n * n).sum(1, keepdims=True) + 1e-20
    gu = (g1 * d1[:, :1] + g2 * d2[:, :1]) / k; gv = (g1 * d1[:, 1:] + g2 * d2[:, 1:]) / k
    return gu, gv


def bake(parts, V_, F_, UV, NC, part_of, size, body):
    """normal (rg), and mask: r occlusion, g wear (0.5 = flat, more = exposed edge, less = crevice), b accent paint"""
    skin = body.fields()[0]
    T, Fi, B = raster(UV, size); P = (V_[F_[Fi]] * B[:, :, None]).sum(1); N = (NC[Fi] * B[:, :, None]).sum(1); N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
    gu, gv = tangent(V_[F_], UV, None); gu, gv = gu[Fi], gv[Fi]
    gu = gu - (gu * N).sum(1, keepdims=True) * N; gv = gv - (gv * N).sum(1, keepdims=True) * N
    s = 1 / np.sqrt(np.maximum(np.maximum((gu * gu).sum(1), (gv * gv).sum(1)), 1e-20))[:, None]; gu, gv = gu * s, gv * s
    nrm = np.zeros((size * size, 2)); mask = np.zeros((size * size, 3)); nrm[:] = 0.5; mask[:] = (1, 0.5, 0)
    owner = part_of[Fi]; lohi = [(np.array(p.lo) - 0.03, np.array(p.hi) + 0.03) for p in parts]
    for i, part in enumerate(parts):
        k = owner == i
        if not k.any():
            continue
        p, n = P[k], N[k]
        for _ in range(3):
            d = np.clip(part(p), -0.006, 0.006); p = p - d[:, None] * grad(part, p, 0.0015) * 0.9
        g = grad(part, p, 0.0006); flip = (g * n).sum(1) < 0.05; g[flip] = n[flip]
        A = np.stack([gu[k], gv[k], n], -1); x = np.linalg.solve(A, g[:, :, None])[:, :, 0]; x /= np.maximum(np.linalg.norm(x, axis=1, keepdims=True), 1e-9)
        # (a part worn on both sides shares its map between them, so a neighbour on one side only must not shade it)
        near = [other_side(q) if part.side and q.side and part.side != q.side else q for j, q in enumerate(parts) if j != i and q.piece == part.piece and (part.side or not q.side) and (lohi[i][0] < lohi[j][1]).all() and (lohi[j][0] < lohi[i][1]).all()]
        occ = np.zeros(len(p))
        for h, w in ((0.004, 0.5), (0.011, 0.55), (0.026, 0.5)):
            a = p + g * h; m = np.minimum(part(a), skin(np.abs(a) * [1, 0, 0] + a * [0, 1, 1]))
            for q in near:
                m = np.minimum(m, q(a))
            occ += w * np.clip((h - m) / h, 0, 1)
        e = 0.0032; lap = sum(part(p + np.eye(3)[a] * e * s_) for a in range(3) for s_ in (1, -1)) - 6 * part(p)
        t = T[k]; nrm[t] = x[:, :2] * 0.5 + 0.5; mask[t, 0] = np.clip(1 - occ, 0.06, 1); mask[t, 1] = np.clip(0.5 + lap / e * 0.55, 0, 1)
        if part.paint is not None:
            mask[t, 2] = np.clip(part.paint(p), 0, 1)
    fill = np.zeros(size * size, bool); fill[T] = True
    return dilate(nrm, fill, size), dilate(mask, fill, size)


def dilate(a, fill, size):
    from scipy.ndimage import distance_transform_edt
    a = a.reshape(size, size, -1); f = fill.reshape(size, size); _, idx = distance_transform_edt(~f, return_indices=True)
    return a[idx[0], idx[1]]


def weights(part, v, body):
    """bone weights of a part: the skin under it, evened out over the part by `stiff`, or a fixed mix"""
    if isinstance(part.w, dict):
        w = np.zeros((len(v), len(body.bones)))
        for b, x in part.w.items():
            w[:, body.bones.index(b)] = x
        return w
    d, i = body.tree.query(v, k=24); g = np.exp(-((d - d[:, :1]) / 0.02) ** 2); g /= g.sum(1, keepdims=True)
    w = (body.W[i] * g[:, :, None]).sum(1)
    if part.only:   # not the arm hanging beside the hip, and so on
        w[:, [k for k, b in enumerate(body.bones) if not any(b.startswith(o) for o in part.only)]] = 0; w /= np.maximum(w.sum(1, keepdims=True), 1e-6)
    m = w.mean(0); w = w * (1 - part.stiff) + m * part.stiff
    return w


def top4(w):
    i = np.argsort(-w, axis=1)[:, :4]; x = np.take_along_axis(w, i, 1); x[x < 0.02] = 0; return i, x / x.sum(1, keepdims=True)


def build(parts, body, size):
    """-> dict of arrays for the x >= 0 half, welded per (vertex, uv, normal)"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    vs, fs, po, off = [], [], [], 0
    for i, p in enumerate(parts):
        v, f = mesh_part(p, body); vs.append(v); fs.append(f + off); po.append(np.full(len(f), i)); off += len(v)
    V_, F_, PO = np.concatenate(vs), np.concatenate(fs), np.concatenate(po)
    UV = unwrap(V_, F_, 3.0 / size); NC = corner_normals(V_, F_, 50, True)
    nrm, mask = bake(parts, V_, F_, UV, NC, PO, size, body)
    W = np.concatenate([weights(p, v, body) for p, v in zip(parts, vs)]); vp = np.concatenate([np.full(len(v), i) for i, v in enumerate(vs)])
    key = np.concatenate([F_.reshape(-1, 1), np.round(UV.reshape(-1, 2) * 8192), np.round(NC.reshape(-1, 3) * 64)], 1).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); src = F_.reshape(-1)[first]
    d, bi = body.tree.query(V_, k=4); bw = 1 / (d + 0.004) ** 2; bw /= bw.sum(1, keepdims=True)
    ji, jw = top4(W)
    return dict(pos=V_[src], nrm=NC.reshape(-1, 3)[first], uv=UV.reshape(-1, 2)[first], ji=ji[src], jw=jw[src], bi=bi[src], bw=bw[src], part=vp[src],
                idx=inv.reshape(-1, 3), tri_part=PO, normal=nrm, mask=mask)
