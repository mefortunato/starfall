"""CPU stand-in for the two spconv classes TRELLIS uses: a sparse tensor and a same-shape (submanifold) convolution."""
import torch, torch.nn as nn, torch.nn.functional as F
class ConvAlgo: Native = 0; MaskImplicitGemm = 1
class SparseConvTensor:
    def __init__(self, features, indices, spatial_shape, batch_size, grid=None, voxel_num=None, indice_dict=None, benchmark=False, **kw):
        self._features = features; self.indices = indices; self.spatial_shape = spatial_shape; self.batch_size = batch_size
        self.grid = grid; self.voxel_num = voxel_num; self.indice_dict = indice_dict or {}; self.benchmark = benchmark
        self.benchmark_record = {}; self.thop_mode = False; self.thrust_allocator = None; self._timer = None; self.force_algo = None; self.int8_scale = None
    @property
    def features(self): return self._features
    @features.setter
    def features(self, v): self._features = v
    def replace_feature(self, f):
        t = SparseConvTensor(f, self.indices, self.spatial_shape, self.batch_size); t.indice_dict = self.indice_dict; return t
_cache = {}
def neighbours(ind, k):
    key = (ind.shape[0], k, hash(ind[::max(1, len(ind)//997)].numpy().tobytes()), int(ind.sum()))
    if key in _cache: return _cache[key]
    c = ind.long(); R = 1024 + 4; r = k // 2
    code = lambda q: ((q[:, 0] * R + q[:, 1] + 2) * R + q[:, 2] + 2) * R + q[:, 3] + 2
    s, order = code(c).sort(); out = []
    for a in range(-r, r + 1):
        for b in range(-r, r + 1):
            for d in range(-r, r + 1):
                q = code(c + torch.tensor([0, a, b, d])); p = torch.searchsorted(s, q).clamp(max=len(s) - 1)
                out.append(torch.where(s[p] == q, order[p], torch.full_like(p, len(s))))
    if len(_cache) > 12: _cache.clear()
    _cache[key] = torch.stack(out, 1); return _cache[key]
class SubMConv3d(nn.Module):
    def __init__(self, i, o, k, dilation=1, bias=True, **kw):
        super().__init__(); assert dilation == 1
        self.in_channels, self.out_channels, self.k = i, o, k
        self.weight = nn.Parameter(torch.zeros(o, k, k, k, i)); self.bias = nn.Parameter(torch.zeros(o)) if bias else None
    def forward(self, x):
        f = x.features; w = self.weight.to(f.dtype)
        if self.k == 1: y = F.linear(f, w[:, 0, 0, 0])
        else:
            n = neighbours(x.indices, self.k); wf = w.reshape(self.out_channels, -1); step = max(1, int(6e8 // (n.shape[1] * f.shape[1] * 4)))
            pad = torch.cat([f, f.new_zeros(1, f.shape[1])]); y = torch.cat([F.linear(pad[n[i:i + step]].flatten(1), wf) for i in range(0, len(f), step)])
        if self.bias is not None: y = y + self.bias.to(y.dtype)
        return x.replace_feature(y)
class SparseConv3d(nn.Module): pass
class SparseInverseConv3d(nn.Module): pass
