"""TRELLIS on the CPU, in stages. stage.py cond|ss|slat|mesh <run dir> [images...]"""
import os, sys, json, time, types
H = os.path.dirname(os.path.abspath(__file__)); S = os.environ.get('TRELLIS_HOME', H); sys.path[:0] = [H + '/stubs', S + '/src', S + '/dinov2']
os.environ.update(ATTN_BACKEND='sdpa', SPARSE_ATTN_BACKEND='xformers', XFORMERS_DISABLED='1')
import numpy as np, torch
from PIL import Image
from scipy import ndimage
torch.set_grad_enabled(False); torch.set_num_threads(int(os.environ.get('T', '4')))
W = S + '/w/'; cmd, run, *rest = sys.argv[1:]; os.makedirs(run, exist_ok=True); t0 = time.time()
def model(name):
    from safetensors.torch import load_file
    from trellis import models
    c = json.load(open(f'{W}ckpts/{name}.json'))
    if os.environ.get('F32'): c['args']['use_fp16'] = False
    m = getattr(models, c['name'])(**c['args'])
    print(name, m.load_state_dict(load_file(f'{W}ckpts/{name}.safetensors'), strict=False)); m.eval()
    if c['args'].get('use_fp16') is False: m.float()
    if c['args'].get('use_fp16'): m.convert_to_fp16()
    return m
def cut(p):   # the plain grey background away, by flood from the border
    a = np.asarray(Image.open(p).convert('RGB')).astype(float); bg = np.median(a[:30].reshape(-1, 3), 0)
    lab, n = ndimage.label(np.abs(a - bg).max(2) < 14); size = np.bincount(lab.ravel()); edge = np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    out = np.isin(lab, [i for i in range(1, n + 1) if i in edge or size[i] > 400]); al = 1 - ndimage.gaussian_filter(out.astype(float), .7)
    ys, xs = np.where(al > .8); cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2; h = int(max(np.ptp(xs), np.ptp(ys)) * 1.2) // 2
    im = Image.fromarray((np.dstack([a, al * 255])).astype('uint8'), 'RGBA').crop((int(cx - h), int(cy - h), int(cx + h), int(cy + h))).resize((518, 518), Image.LANCZOS)
    b = np.asarray(im).astype(np.float32) / 255; return b[..., :3] * b[..., 3:]
def sampler(cond, kw, net, x):
    from trellis.pipelines.samplers import FlowEulerGuidanceIntervalSampler as F
    s = F(1e-5); old = s._inference_model; i = [0]
    def inf(m, xt, t, cond, **k):
        c = cond[i[0] % len(cond)][None]; i[0] += 1; print(f'step {i[0]} t={t:.2f} {time.time()-t0:.0f}s', flush=True); return old(m, xt, t, cond=c, **k)
    s._inference_model = inf
    return s.sample(net, x, cond=cond, neg_cond=torch.zeros_like(cond[:1]), steps=kw['steps'], rescale_t=3.0, cfg_strength=kw['cfg'], cfg_interval=[.5, 1.], verbose=False).samples
N = int(os.environ.get('STEPS', '25')); seed = int(os.environ.get('SEED', '7'))
if cmd == 'cond':
    from dinov2.hub.backbones import dinov2_vitl14_reg
    im = np.stack([cut(p) for p in rest]); Image.fromarray((np.concatenate(im, 1) * 255).astype('uint8')).save(run + '/cond.png')
    m = dinov2_vitl14_reg(pretrained=False); print(m.load_state_dict(torch.load(W + 'dinov2_l_reg.pth', weights_only=True))); m.eval()
    x = torch.from_numpy(im).permute(0, 3, 1, 2).float(); x = (x - torch.tensor([.485, .456, .406])[:, None, None]) / torch.tensor([.229, .224, .225])[:, None, None]
    f = m(x, is_training=True)['x_prenorm']; torch.save(torch.nn.functional.layer_norm(f, f.shape[-1:]), run + '/cond.pt')
elif cmd == 'ss':
    cond = torch.load(run + '/cond.pt'); torch.manual_seed(seed); net = model('ss_flow_img_dit_L_16l8_fp16')
    z = sampler(cond, dict(steps=N, cfg=7.5), net, torch.randn(1, 8, 16, 16, 16)); dec = model('ss_dec_conv3d_16l8_fp16')
    co = torch.argwhere(dec(z) > 0)[:, [0, 2, 3, 4]].int(); print('voxels', len(co), co.min(0)[0], co.max(0)[0]); torch.save(co, run + '/coords.pt')
elif cmd == 'slat':
    from trellis.modules import sparse as sp
    cond = torch.load(run + '/cond.pt'); co = torch.load(run + '/coords.pt'); torch.manual_seed(seed); net = model('slat_flow_img_dit_L_64l8p2_fp16')
    s = sampler(cond, dict(steps=N, cfg=3.0), net, sp.SparseTensor(feats=torch.randn(len(co), 8), coords=co)); q = json.load(open(W + 'pipeline.json'))['args']['slat_normalization']
    torch.save(s.feats * torch.tensor(q['std']) + torch.tensor(q['mean']), run + '/slat.pt')
elif cmd == 'gs':   # colours: the Gaussian decoder's points, as position, colour, opacity and size
    from trellis.modules import sparse as sp
    from trellis.models.structured_latent_vae.decoder_gs import SLatGaussianDecoder as D
    from trellis.models.structured_latent_vae.base import SparseTransformerBase as Base
    co = torch.load(run + '/coords.pt'); f = torch.load(run + '/slat.pt'); d = model('slat_dec_gs_swin8_B_64l8gs32_fp16')
    x = sp.SparseTensor(feats=f, coords=co); h = Base.forward(d, x).type(x.dtype); h = h.replace(torch.nn.functional.layer_norm(h.feats, h.feats.shape[-1:])); h = d.out_layer(h).feats; o = {}
    for k, v in d.layout.items(): o[k] = h[:, v['range'][0]:v['range'][1]].reshape(-1, *v['shape']) * d.rep_config['lr'].get(k, 1.0)
    xyz = (co[:, 1:].float() + .5) / d.resolution; off = torch.tanh(o['_xyz'] + d.offset_perturbation) / d.resolution * .5 * d.rep_config['voxel_size']
    import math; ob = math.log(.1 / .9); sb = math.log(math.expm1(4e-3))
    p = (xyz[:, None] + off - .5).reshape(-1, 3); c = (o['_features_dc'].reshape(-1, 3) * .28209479 + .5).clip(0, 1); a = torch.sigmoid(o['_opacity'].reshape(-1) + ob); s_ = torch.nn.functional.softplus(o['_scaling'].reshape(-1, 3) + sb)
    print(p.shape, 'colour', c.mean(0), 'opacity', a.mean(), 'size', s_.mean()); np.savez(run + '/gs.npz', p=p.numpy(), c=c.numpy(), a=a.numpy(), s=s_.numpy(), r=o['_rotation'].reshape(-1, 4).numpy())
elif cmd == 'mesh':
    from trellis.modules import sparse as sp
    co = torch.load(run + '/coords.pt'); f = torch.load(run + '/slat.pt'); m = model('slat_dec_mesh_swin8_B_64l8m256c_fp16')(sp.SparseTensor(feats=f, coords=co))[0]
    v, t, a = m.vertices.float().numpy(), m.faces.numpy(), m.vertex_attrs.float().numpy(); print(v.shape, t.shape, v.min(0), v.max(0), a.min(0), a.max(0)); np.savez(run + '/mesh.npz', v=v, t=t, c=a[:, :3].clip(0, 1))
    import trimesh; trimesh.Trimesh(v[:, [0, 2, 1]] * [1, 1, -1], t, vertex_colors=(a[:, :3].clip(0, 1) * 255).astype('uint8'), process=False).export(run + '/mesh.glb')
print(cmd, 'done in %.0f s' % (time.time() - t0))
