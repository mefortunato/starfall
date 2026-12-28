import torch
from torch.nn.functional import scaled_dot_product_attention as sdpa
class fmha:
    class BlockDiagonalMask:
        def __init__(s, q, k): s.q, s.k = q, k
        @classmethod
        def from_seqlens(c, q, k=None): return c(list(q), list(k if k is not None else q))
def _one(q, k, v): return sdpa(q.transpose(1, 2), k.transpose(1, 2), v.transpose(1, 2)).transpose(1, 2)
def memory_efficient_attention(q, k, v, mask=None):   # [B, N, H, C]
    if mask is None: return _one(q, k, v)
    # blocks of different lengths: group equal ones so windows run as batches
    Q, K, V = q[0].split(mask.q), k[0].split(mask.k), v[0].split(mask.k); out = [None] * len(Q); groups = {}
    for i, p in enumerate(zip(mask.q, mask.k)): groups.setdefault(p, []).append(i)
    for ids in groups.values():
        r = _one(torch.stack([Q[i] for i in ids]), torch.stack([K[i] for i in ids]), torch.stack([V[i] for i in ids]))
        for j, i in enumerate(ids): out[i] = r[j]
    return torch.cat(out)[None]
