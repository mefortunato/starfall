#!/bin/bash
# setup.sh <folder outside the repo>: everything convert.sh needs (about 9 GB with the Python packages; a few minutes).
set -eu; H="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; cd "$1"; mkdir -p src dinov2 w/ckpts
get() { [ -s "$2" ] || { curl -fsSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"; }; }
tgz() { curl -fsSL --retry 3 "https://codeload.github.com/$1/tar.gz/$2" | tar xz -C "$3" --strip-components=1; }
pids=()
[ -x venv/bin/python ] || { (python3 -m venv venv && venv/bin/pip -q install torch torchvision --index-url https://download.pytorch.org/whl/cpu &&
  venv/bin/pip -q install numpy pillow easydict safetensors tqdm scipy trimesh huggingface_hub rembg onnxruntime xatlas scikit-image fast-simplification) & pids+=($!); }
[ -f src/patched ] || { (tgz microsoft/TRELLIS 193e0502b5cb3eb5997ec457d5340e95d09b158e src; F=src/trellis/representations/mesh/flexicubes; mkdir -p $F
  tgz MaxtirError/FlexiCubes 815e075a2a400d06c48d94c347674344ed6ae5c5 $F; patch -s -d src -p1 < "$H/cpu.patch"; touch src/patched) & pids+=($!); }
[ -f dinov2/hubconf.py ] || { tgz facebookresearch/dinov2 7764ea0f912e53c92e82eb78a2a1631e92725fc8 dinov2 & pids+=($!); }
B=https://huggingface.co/microsoft/TRELLIS-image-large/resolve/main
(get $B/pipeline.json w/pipeline.json; for f in ss_flow_img_dit_L_16l8 ss_dec_conv3d_16l8 slat_flow_img_dit_L_64l8p2 slat_dec_mesh_swin8_B_64l8m256c slat_dec_gs_swin8_B_64l8gs32; do
  get $B/ckpts/${f}_fp16.json w/ckpts/${f}_fp16.json; get $B/ckpts/${f}_fp16.safetensors w/ckpts/${f}_fp16.safetensors; done) & pids+=($!)
get https://dl.fbaipublicfiles.com/dinov2/dinov2_vitl14/dinov2_vitl14_reg4_pretrain.pth w/dinov2_l_reg.pth & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done; echo ready
