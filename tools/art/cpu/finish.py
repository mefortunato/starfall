"""finish.py <run dir> <out.glb>: seals the raw surface, thins it, unwraps it and paints a texture from the Gaussian colours."""
import io, sys, time, numpy as np, trimesh, xatlas, fast_simplification
from scipy import ndimage
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
from PIL import Image
run, out = sys.argv[1:3]; t0 = time.time(); say = lambda *a: print('%4.0fs' % (time.time() - t0), *a, flush=True)
z = np.load(run + "/mesh.npz"); v, t = z["v"], z["t"]; k, part = connected_components(coo_matrix((np.ones(2 * len(t)), (t[:, [0, 1]].T.ravel(), t[:, [1, 2]].T.ravel())), shape=(len(v),) * 2), directed=False)
keep = np.bincount(part[t[:, 0]], minlength=k)[part[t[:, 0]]] >= 2000; used, t = np.unique(t[keep], return_inverse=True); v = v[used]; t = t.reshape(-1, 3)   # loose crumbs off
N, C, PAD = 400, 3, 10; h = 1.02 / N
def cell(p): return np.clip(((p + .51) / h).astype(int) + PAD, 0, N + 2 * PAD - 1)
g = np.zeros((N + 2 * PAD,) * 3, bool); tri = v[t]
for a, b in ((1/3, 1/3), (0, 0), (1, 0), (0, 1), (.5, .5), (.5, 0), (0, .5)): g[tuple(cell(tri[:, 0] * (1 - a - b) + tri[:, 1] * a + tri[:, 2] * b).T)] = True
d = ndimage.distance_transform_edt(~g); far = d > C; lab, _ = ndimage.label(far); outside = lab == lab[0, 0, 0]   # the air that can be reached with the gaps closed
solid = ndimage.distance_transform_edt(~outside) > C + .5; lab, n = ndimage.label(solid); solid = lab == 1 + np.argmax(np.bincount(lab.ravel())[1:])
f = ndimage.gaussian_filter(solid.astype(np.float32), 1.0); mv, mt, _, _ = marching_cubes(f, .5); mv = (mv - PAD + .5) * h - .51; say('sealed', mv.shape, mt.shape)
kd = cKDTree(v); dist, i = kd.query(mv, k=4, workers=4); near = v[i].mean(1) - mv; w = np.clip(1 - dist[:, 0] / (2.5 * h), 0, 1)[:, None]; near *= w
e = np.r_[mt[:, [0, 1]], mt[:, [1, 2]], mt[:, [2, 0]]]; A = coo_matrix((np.ones(len(e) * 2, np.float32), (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), shape=(len(mv),) * 2).tocsr(); A = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
for _ in range(4): near = .4 * near + .6 * (A @ near)   # neighbours move together, or the surface folds into slits
mv = mv + near   # back onto the detailed surface
m = trimesh.Trimesh(mv, mt[:, ::-1], process=False)
if m.volume < 0: m.invert()
sv, st = fast_simplification.simplify(m.vertices.astype(np.float32), m.faces.astype(np.int32), target_count=60000); say('thinned', len(st))
vm, ix, uv = xatlas.parametrize(sv, st); P = sv[vm]; nrm = trimesh.Trimesh(sv, st, process=False).vertex_normals[vm]; say('unwrapped', len(P))
S = 2048; tex = np.zeros((S, S, 3), np.float32); hit = np.zeros((S, S), bool); pos = np.zeros((S, S, 3), np.float32); q = uv * S - .5
for f3 in ix:   # every texel's place on the surface
    a, b, c = q[f3]; lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)), 0).astype(int); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)), S - 1).astype(int)
    x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); D = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    if abs(D) < 1e-9: continue
    u1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / D; u2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / D; k = (u1 > -.01) & (u2 > -.01) & (u1 + u2 < 1.01)
    p = u1[k][:, None] * P[f3[0]] + u2[k][:, None] * P[f3[1]] + (1 - u1 - u2)[k][:, None] * P[f3[2]]; pos[y[k], x[k]] = p; hit[y[k], x[k]] = True
say('rastered', hit.mean())
G = np.load(run + '/gs.npz'); keep = G['a'] > .3; gp, gc, ga, gs = G['p'][keep], G['c'][keep], G['a'][keep], G['s'][keep].mean(1); kd = cKDTree(gp)
d, i = kd.query(pos[hit], k=12, workers=4); w = ga[i] * np.exp(-.5 * (d / np.maximum(gs[i] * 1.2, .0016)) ** 2) + 1e-9 / (d + 1e-6); tex[hit] = (gc[i] * w[..., None]).sum(1) / w.sum(1)[:, None]
_, idx = ndimage.distance_transform_edt(~hit, return_indices=True); tex = tex[idx[0], idx[1]]; q = io.BytesIO(); Image.fromarray((tex.clip(0, 1) * 255).astype("uint8")).save(q, "JPEG", quality=90); img = Image.open(q); say('painted')
up = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); mat = trimesh.visual.material.PBRMaterial(baseColorTexture=img, metallicFactor=0., roughnessFactor=.8)
trimesh.Trimesh(up(P), ix, vertex_normals=up(nrm), visual=trimesh.visual.TextureVisuals(uv=np.stack([uv[:, 0], 1 - uv[:, 1]], 1), material=mat), process=False).export(out); say('wrote', out)
