// Post-processing chain (V.2): bloom for emissives, a subtle colour grade, a light vignette and
// FXAA/SMAA, driven by the quality preset (post / bloom / aa). Preset 'off' (Low) bypasses the
// composer entirely and renders straight to the canvas exactly as before.
//
// Colour pipeline: the scene renders linear HDR into a half-float target (three applies no tone
// mapping there), bloom works on that linear data, then OutputPass applies the renderer's tone
// mapping and sRGB encoding once. Grade, vignette and AA run after it on display-referred colour
// (the grade shader writes raw values, so nothing is encoded twice).

import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { getQuality, onQualityChange } from './quality.js';

/** Post tunables per level (data, not logic). */
export const POST_TUNING = Object.freeze({
  low: Object.freeze({ bloomStrength: 0.35, bloomRadius: 0.4, bloomThreshold: 0.95, bloomScale: 0.5, msaa: 0 }),
  high: Object.freeze({ bloomStrength: 0.5, bloomRadius: 0.55, bloomThreshold: 0.9, bloomScale: 1, msaa: 4 }),
  grade: Object.freeze({
    contrast: 1.06,        // around mid grey
    saturation: 1.08,
    shadowTint: [0.97, 0.98, 1.04],     // cool shadows
    highlightTint: [1.04, 1.01, 0.96],  // warm highlights
    vignette: 0.28,        // darkening at the corners, 0..1
    vignetteStart: 0.55,   // distance from centre where it begins (0 centre .. ~0.7 corner)
  }),
});

const GradeShader = {
  name: 'StarfallGrade',
  uniforms: {
    tDiffuse: { value: null },
    contrast: { value: 1 }, saturation: { value: 1 },
    shadowTint: { value: [1, 1, 1] }, highlightTint: { value: [1, 1, 1] },
    vignette: { value: 0 }, vignetteStart: { value: 0.5 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float contrast, saturation, vignette, vignetteStart;
    uniform vec3 shadowTint, highlightTint; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.5) * contrast + 0.5;
      col *= mix(shadowTint, highlightTint, smoothstep(0.1, 0.9, l));
      float d = length((vUv - 0.5) * vec2(1.0, 0.8));
      col *= 1.0 - vignette * smoothstep(vignetteStart, 0.8, d);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};

export function createPost(game) {
  const renderer = game.renderer;
  let composer = null;
  let level = 'off';
  let key = '';
  let w = innerWidth, h = innerHeight;

  function dispose() {
    if (!composer) return;
    for (const p of composer.passes) p.dispose?.();
    composer.renderTarget1.dispose();
    composer.renderTarget2.dispose();
    composer = null;
    key = '';
  }

  function build(preset) {
    dispose();
    const t = POST_TUNING[preset.post] || POST_TUNING.low;
    const size = renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: t.msaa });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    composer.addPass(new RenderPass(game.scene, game.camera));
    if (preset.bloom) {
      const res = new Vector2(Math.max(2, w * t.bloomScale), Math.max(2, h * t.bloomScale));
      composer.addPass(new UnrealBloomPass(res, t.bloomStrength, t.bloomRadius, preset.bloomThreshold ?? t.bloomThreshold));
    }
    composer.addPass(new OutputPass());
    const g = POST_TUNING.grade;
    const grade = new ShaderPass(GradeShader);
    Object.assign(grade.uniforms, {
      contrast: { value: g.contrast }, saturation: { value: g.saturation },
      shadowTint: { value: g.shadowTint }, highlightTint: { value: g.highlightTint },
      vignette: { value: g.vignette }, vignetteStart: { value: g.vignetteStart },
    });
    composer.addPass(grade);
    if (preset.aa === 'smaa') composer.addPass(new SMAAPass());
    else if (preset.aa === 'fxaa') composer.addPass(new FXAAPass());
    key = `${preset.post}|${preset.bloom}|${preset.aa}|${preset.bloomThreshold}`;
  }

  function setQuality(preset = getQuality()) {
    const p = typeof preset === 'string' ? { post: preset, bloom: preset !== 'off', aa: preset === 'high' ? 'smaa' : 'fxaa' } : preset;
    level = p.post;
    if (level === 'off') { dispose(); return; }
    if (`${p.post}|${p.bloom}|${p.aa}|${p.bloomThreshold}` !== key) build(p);
  }

  function render(cam) {
    if (!composer) { renderer.render(game.scene, cam); return; }
    if (composer._pr !== renderer.getPixelRatio()) { composer._pr = renderer.getPixelRatio(); composer.setPixelRatio(composer._pr); composer.setSize(w, h); }
    composer.passes[0].camera = cam;
    composer.render();
  }

  function resize(nw, nh) {
    w = nw; h = nh;
    if (!composer) return;
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }

  setQuality(getQuality());
  const unsub = onQualityChange((p) => setQuality(p));

  return {
    render, resize, setQuality,
    dispose() { unsub(); dispose(); },
  };
}
