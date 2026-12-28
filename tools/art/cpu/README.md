# Turning concept art into 3D on a plain CPU

`tools/art/convert.py` uses the free hosted copy of TRELLIS, which allows about one model a day. These scripts run the same open model
(Microsoft TRELLIS, MIT; FlexiCubes and DINOv2, Apache 2.0) on this machine without a graphics card: about 10 to 20 minutes a model on four
cores, with 15 GB of memory. Nothing here is part of the game, and nothing it downloads belongs in the repo.

```bash
tools/art/cpu/setup.sh /path/outside/the/repo              # once: packages, sources and weights, about 9 GB
tools/art/cpu/convert.sh /path/outside/the/repo spitter three-quarter back   # writes art/spitter/spitter-raw.glb
```

- Which views to use is written in each `art/<name>/README.md`: the main view first. Views that contradict it do harm; leave them out.
- `stage.py` runs the model in stages (`cond`, `ss` the rough shape, `slat` the detail, `mesh`, `gs` the colours). `SEED` and `STEPS` can be set.
- `finish.py` closes the raw surface, keeps the largest part, thins it to 60,000 triangles, unwraps it and paints a texture from the
  model's own colours.
- `cpu.patch` changes TRELLIS from CUDA half precision to CPU bfloat16, and `stubs/` stands in for spconv, xformers and kaolin, which
  need a graphics card.
- The result is raw material. A builder in `tools/creatures/` (see `build-tyrant.mjs`) makes the game model from it.
- Look at it from six sides with `node tools/art/view.mjs art/<name>/<name>-raw.glb <out.png>`.
