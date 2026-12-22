// Post-processing chain: ground-truth ambient occlusion, sun shafts, bloom for emissives, a split-toned film grade with
// vignette and grain, and FXAA/SMAA, driven by the quality preset (post / ao / shafts / bloom / grain / aa). Preset 'off' (Low) bypasses the
// composer entirely and renders straight to the canvas exactly as before.
//
// Colour pipeline: the scene renders linear HDR into a half-float target (three applies no tone
// mapping there), bloom works on that linear data, then OutputPass applies the renderer's tone
// mapping and sRGB encoding once. Grade, vignette and AA run after it on display-referred colour
// (the grade shader writes raw values, so nothing is encoded twice).

import { Color, HalfFloatType, Vector2, Vector3, WebGLRenderTarget } from 'three';
import { RenderPipeline } from 'three/webgpu';
import {
  Fn, Loop, pass, renderOutput, dot, mix, smoothstep, length, clamp, uv, uniform, rtt, float, pow, time, vec2, vec3, vec4,
  screenCoordinate, interleavedGradientNoise, isBackgroundDepth,
} from 'three/tsl';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { depthAwareBlur } from 'three/examples/jsm/tsl/display/depthAwareBlur.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { smaa } from 'three/examples/jsm/tsl/display/SMAANode.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { getQuality, onQualityChange } from './quality.js';
import { SUN_DIR } from './atmosphere.js';
import { LOOK } from './look-data.js';

/** Post tunables per level (data, not logic). */
export const POST_TUNING = Object.freeze({
  low: Object.freeze({ bloomStrength: 0.32, bloomRadius: 0.5, bloomThreshold: 1.1, bloomScale: 0.5, msaa: 0 }),
  high: Object.freeze({ bloomStrength: 0.42, bloomRadius: 0.68, bloomThreshold: 1.05, bloomScale: 1, msaa: 4 }),
  ao: Object.freeze({
    radius: 1.5,            // m of the occlusion search
    thickness: 1.2,         // m a surface is assumed to be deep
    strength: 1.35,         // exponent on the occlusion
    sunlit: 0.45,           // share of it kept on sunlit (bright) surfaces: occlusion belongs to the ambient light
    fade: [70, 170],        // m over which it fades out (haze takes over)
  }),
  shafts: Object.freeze({ length: 0.62, decay: 0.965, strength: 0.34, scale: 0.4 }),
  grade: Object.freeze({
    contrast: 1.07,         // around mid grey
    saturation: 0.98,
    shadowTint: [0.93, 0.99, 1.09],     // cool shadows (sky fill)
    highlightTint: [1.05, 1.0, 0.94],   // warm highlights
    vignette: 0.3,          // darkening at the corners, 0..1
    vignetteStart: 0.42,    // distance from centre where it begins (0 centre .. ~0.7 corner)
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

function buildTslGrade(input, grain = 0) {
  const g = POST_TUNING.grade;
  const l = dot(input.rgb, vec3(0.2126, 0.7152, 0.0722));
  let col = mix(vec3(l), input.rgb, float(g.saturation));
  col = col.sub(0.5).mul(float(g.contrast)).add(0.5);
  col = col.mul(mix(vec3(...g.shadowTint), vec3(...g.highlightTint), smoothstep(0.1, 0.9, l)));
  const d = length(uv().sub(0.5).mul(vec2(1.0, 0.8)));
  col = col.mul(float(1.0).sub(float(g.vignette).mul(smoothstep(g.vignetteStart, 0.8, d))));
  if (grain) col = col.add(interleavedGradientNoise(screenCoordinate.xy.add(time.mul(60.0).fract().mul(97.0))).sub(0.5).mul(grain));
  return vec4(clamp(col, 0.0, 1.0), input.a);
}

/** Occluded scene colour: half-resolution GTAO, blurred along depth, weighted towards the ambient part of the light. */
function buildAo(color, scenePass, cam, preset, made) {
  const A = POST_TUNING.ao;
  const depth = scenePass.getTextureNode('depth');
  const aoPass = ao(depth, null, cam);
  aoPass.resolutionScale = preset.ao;
  aoPass.radius.value = A.radius;
  aoPass.thickness.value = A.thickness;
  aoPass.samples.value = preset.aoSamples;
  made.push(aoPass);
  const raw = aoPass.getTextureNode();
  const texel = vec2(1.0).div(vec2(raw.size()));
  const across = rtt(depthAwareBlur(raw, depth, vec2(texel.x, 0.0), cam));
  across.setResolutionScale?.(preset.ao);
  made.push(across);
  const blurred = depthAwareBlur(across, depth, vec2(0.0, texel.y), cam).r;
  const z = scenePass.getViewZNode().negate();
  const lum = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  const keep = mix(1.0, A.sunlit, smoothstep(0.25, 1.1, lum)).mul(float(1.0).sub(smoothstep(A.fade[0], A.fade[1], z)));
  return vec4(color.rgb.mul(mix(1.0, pow(clamp(blurred, 0.0, 1.0), A.strength), keep)), color.a);
}

/** Light shafts: open sky near the sun smeared away from it in screen space at low resolution. */
function buildShafts(scenePass, sunPos, preset, made) {
  const S = POST_TUNING.shafts;
  const depth = scenePass.getTextureNode('depth');
  const march = Fn(() => {
    const p = uv().toVar();
    const step = sunPos.xy.sub(p).mul(S.length / preset.shafts).toVar();
    p.addAssign(step.mul(interleavedGradientNoise(screenCoordinate.xy)));
    const sum = float(0.0).toVar(), w = float(1.0).toVar();
    Loop(preset.shafts, () => {
      const q = clamp(p, 0.001, 0.999);
      const near = smoothstep(0.55, 0.0, length(q.sub(sunPos.xy).mul(vec2(1.6, 1.0))));
      sum.addAssign(isBackgroundDepth(depth.sample(q).r).select(1.0, 0.0).mul(near).mul(w));
      w.mulAssign(S.decay);
      p.addAssign(step);
    });
    return vec4(vec3(sum.div(preset.shafts)), 1.0);
  })();
  const tex = rtt(march);
  tex.setResolutionScale?.(S.scale);
  made.push(tex);
  const sun = new Color(LOOK.sun.color);
  return vec3(sun.r, sun.g, sun.b).mul(tex.r).mul(sunPos.z).mul(S.strength);
}

const keyOf = (p) => [p.post, p.bloom, p.aa, p.ao, p.aoSamples, p.shafts, p.grain].join('|');

export function createPost(game) {
  const renderer = game.renderer;
  const isWebGPU = Boolean(renderer?.isWebGPURenderer);
  let composer = null;
  let postProcessing = null;
  let scenePass = null;
  let made = [];                         // effect nodes with render targets of their own
  const sunPos = uniform(new Vector3()); // sun on screen: uv x, uv y, visibility 0..1
  const sunView = new Vector3();
  let activeCam = game.camera;
  let level = 'off';
  let key = '';
  let w = innerWidth, h = innerHeight;

  function dispose() {
    if (postProcessing) {
      for (const n of made) n.dispose?.();
      made = [];
      scenePass?.dispose?.();
      postProcessing.dispose?.();
      postProcessing = null;
      scenePass = null;
    }
    if (composer) {
      for (const p of composer.passes) p.dispose?.();
      composer.renderTarget1.dispose();
      composer.renderTarget2.dispose();
      composer = null;
    }
    key = '';
  }

  function build(preset) {
    dispose();
    const t = POST_TUNING[preset.post] || POST_TUNING.low;
    if (isWebGPU) {
      postProcessing = new RenderPipeline(renderer);
      postProcessing.outputColorTransform = false;
      scenePass = pass(game.scene, activeCam || game.camera);
      const scene = scenePass.getTextureNode('output');
      let out = scene;
      if (preset.ao > 0) out = buildAo(out, scenePass, activeCam || game.camera, preset, made);
      if (preset.shafts > 0) out = vec4(out.rgb.add(buildShafts(scenePass, sunPos, preset, made)), out.a);
      if (preset.bloom) {
        const glow = bloom(scene, t.bloomStrength, t.bloomRadius, t.bloomThreshold);
        made.push(glow);
        out = out.add(glow);
      }
      out = renderOutput(out);
      out = buildTslGrade(out, preset.grain);
      if (preset.aa === 'smaa') out = smaa(out);
      else if (preset.aa === 'fxaa') out = fxaa(out);
      postProcessing.outputNode = out;
      key = keyOf(preset);
      return;
    }
    const size = renderer.getDrawingBufferSize(new Vector2());
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: t.msaa });
    composer = new EffectComposer(renderer, target);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    composer.addPass(new RenderPass(game.scene, game.camera));
    if (preset.bloom) {
      const res = new Vector2(Math.max(2, w * t.bloomScale), Math.max(2, h * t.bloomScale));
      composer.addPass(new UnrealBloomPass(res, t.bloomStrength, t.bloomRadius, t.bloomThreshold));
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
    key = keyOf(preset);
  }

  function setQuality(preset = getQuality()) {
    const p = typeof preset === 'string' ? { ...getQuality(), post: preset, bloom: preset !== 'off', aa: preset === 'high' ? 'smaa' : 'fxaa' } : preset;
    level = p.post;
    if (level === 'off') { dispose(); return; }
    if (keyOf(p) !== key) build(p);
  }

  function render(cam) {
    activeCam = cam;
    if (postProcessing) {
      if (scenePass && scenePass.camera !== cam) scenePass.camera = cam;
      cam.updateMatrixWorld();
      const facing = sunView.copy(SUN_DIR).transformDirection(cam.matrixWorldInverse).z * -1; // 1 looking straight at the sun
      sunView.copy(cam.position).addScaledVector(SUN_DIR, 800).project(cam);
      sunPos.value.set(sunView.x * 0.5 + 0.5, 0.5 - sunView.y * 0.5, Math.max(0, Math.min(1, (facing - 0.25) / 0.45)));
      postProcessing.render();
      return;
    }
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
