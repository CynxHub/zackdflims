// Post pipeline: each shot renders HDR into its own target; a mix pass blends two shots during a transition;
// bloom; then one final pass for tone mapping (ACES), underwater warp, acoustic ring distortion, chromatic
// aberration, vignette, grain, colour grade and fades.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { NOISE, TONE } from './glsl.js';

const FX_DEFAULT = { bloom: 0.5, bloomRadius: 0.55, bloomThreshold: 0.9, exposure: 1, warp: 0, chroma: 0.0015, vignette: 0.45, grain: 0.035,
  fade: 0, flash: 0, saturation: 1, contrast: 1.08 };
function lerpFx(a, b, k) {
  const o = { ...b };
  for (const key of Object.keys(FX_DEFAULT)) {
    const x = a[key] ?? FX_DEFAULT[key], y = b[key] ?? FX_DEFAULT[key];
    o[key] = x + (y - x) * k;
  }
  for (const key of ['lift', 'gain']) {
    const x = a[key] ?? (key === 'lift' ? [0, 0.006, 0.012] : [1, 1, 1]), y = b[key] ?? (key === 'lift' ? [0, 0.006, 0.012] : [1, 1, 1]);
    o[key] = x.map((v, i) => v + (y[i] - v) * k);
  }
  o.ring = k < 0.5 ? a.ring : b.ring; o.ringAmp = k < 0.5 ? a.ringAmp : b.ringAmp;
  return o;
}

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Post {
  constructor(renderer, W, H, { msaa = 4 } = {}) {
    this.r = renderer; this.W = W; this.H = H;
    const opt = { type: THREE.HalfFloatType, samples: msaa, depthBuffer: true };
    this.rtA = new THREE.WebGLRenderTarget(W, H, opt);
    this.rtB = new THREE.WebGLRenderTarget(W, H, opt);
    this.rtMix = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.5, 0.55, 0.9);
    this.mixMat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: null }, tB: { value: null }, uK: { value: 0 }, uType: { value: 0 }, uDir: { value: new THREE.Vector2(0, 1) } },
      vertexShader: VS,
      fragmentShader: /* glsl */`
        uniform sampler2D tA, tB; uniform float uK, uType; uniform vec2 uDir; varying vec2 vUv;
        vec3 blurDir(sampler2D t, vec2 uv, vec2 d){ vec3 s = vec3(0.0); for(int i=0;i<12;i++){ float f = float(i)/11.0 - 0.5; s += texture2D(t, uv + d*f).rgb; } return s/12.0; }
        vec3 zoomBlur(sampler2D t, vec2 uv, float amt){ vec3 s = vec3(0.0); vec2 c = vec2(0.5); for(int i=0;i<12;i++){ float f = float(i)/11.0; s += texture2D(t, c + (uv-c)*(1.0 - amt*f)).rgb; } return s/12.0; }
        void main(){
          float k = uK;
          if (uType < 0.5) {                               // crossfade
            gl_FragColor = vec4(mix(texture2D(tA, vUv).rgb, texture2D(tB, vUv).rgb, k), 1.0);
          } else if (uType < 1.5) {                        // whip: both slide along uDir with heavy motion blur
            float e = k * k * (3.0 - 2.0 * k);
            float sp = sin(3.14159 * k);
            vec2 d = uDir * sp * 0.25;
            vec3 a = blurDir(tA, vUv + uDir * e, d);
            vec3 b = blurDir(tB, vUv - uDir * (1.0 - e), d);
            gl_FragColor = vec4(mix(a, b, smoothstep(0.4, 0.6, k)), 1.0);
          } else {                                          // zoom-through dissolve
            float sp = sin(3.14159 * k);
            vec3 a = zoomBlur(tA, (vUv - 0.5) / (1.0 + k * 0.6) + 0.5, sp * 0.35);
            vec3 b = zoomBlur(tB, (vUv - 0.5) * (1.0 + (1.0 - k) * 0.6) + 0.5, sp * 0.35);
            gl_FragColor = vec4(mix(a, b, smoothstep(0.3, 0.7, k)), 1.0);
          }
        }`,
      depthTest: false, depthWrite: false,
    });
    this.mixQuad = new FullScreenQuad(this.mixMat);
    this.finalMat = new THREE.ShaderMaterial({
      uniforms: {
        tIn: { value: null }, uTime: { value: 0 }, uRes: { value: new THREE.Vector2(W, H) },
        uExposure: { value: 1 }, uWarp: { value: 0.0 }, uChroma: { value: 0.0015 }, uVig: { value: 0.45 }, uGrain: { value: 0.035 },
        uRing: { value: new THREE.Vector4(0.5, 0.5, -1, 0.06) }, uRingAmp: { value: 0 },
        uFade: { value: 0 }, uFlash: { value: 0 }, uFlashCol: { value: new THREE.Color(0.75, 0.9, 1.0) },
        uLift: { value: new THREE.Vector3(0.0, 0.006, 0.012) }, uGain: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
        uSat: { value: 1.0 }, uContrast: { value: 1.08 }, uShakeUV: { value: new THREE.Vector2() },
      },
      vertexShader: VS,
      fragmentShader: NOISE + TONE + /* glsl */`
        uniform sampler2D tIn; uniform float uTime, uExposure, uWarp, uChroma, uVig, uGrain, uRingAmp, uFade, uFlash, uSat, uContrast;
        uniform vec2 uRes, uShakeUV; uniform vec4 uRing; uniform vec3 uFlashCol, uLift, uGain;
        varying vec2 vUv;
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 uv = vUv + uShakeUV;
          float asp = uRes.x / uRes.y;
          // underwater refraction wobble
          if (uWarp > 0.0) {
            vec3 q = vec3(uv * vec2(asp, 1.0) * 3.0, uTime * 0.35);
            uv += vec2(snoise(q), snoise(q + vec3(17.0, 3.0, 0.0))) * uWarp * 0.004;
          }
          // acoustic wavefront: a ring that refracts the image outward as it passes
          if (uRing.z > 0.0) {
            vec2 d = (uv - uRing.xy) * vec2(asp, 1.0);
            float r = length(d);
            float x = (r - uRing.z) / uRing.w;
            float prof = exp(-x * x) * x * -2.0;            // derivative-of-gaussian: compress then rarefy
            uv -= normalize(d + 1e-5) / vec2(asp, 1.0) * prof * uRingAmp;
          }
          vec2 c = uv - 0.5;
          float ca = uChroma * (0.3 + dot(c, c) * 2.5);
          vec3 col;
          col.r = texture2D(tIn, uv + c * ca).r;
          col.g = texture2D(tIn, uv).g;
          col.b = texture2D(tIn, uv - c * ca).b;
          col *= uExposure;
          col = aces(col);
          // grade (display-referred)
          col = toSRGB(col);
          col = col * uGain + uLift * (1.0 - col);
          float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(l), col, uSat);
          col = (col - 0.5) * uContrast + 0.5;
          vec2 q = (vUv - 0.5) * vec2(asp, 1.0);
          col *= 1.0 - uVig * smoothstep(0.25, 0.85, length(q) * 1.15);
          col = mix(col, uFlashCol, uFlash);
          float gr = h12(vUv * uRes + fract(uTime * 13.7) * 811.0) - 0.5;
          col += gr * uGrain * (0.6 + 0.4 * (1.0 - l));
          col *= 1.0 - uFade;
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.finalQuad = new FullScreenQuad(this.finalMat);
  }

  // a: { scene, camera, fx } ; bFn: () => { scene, camera, fx } for the incoming shot (null: no transition)
  // mix: { k, type, dir } ; over: final-pass overrides (time, fade)
  render(a, bFn, mix, over = {}) {
    const r = this.r;
    r.setRenderTarget(this.rtA); r.clear(); r.render(a.scene, a.camera);
    let src = this.rtA, fx = a.fx || {};
    if (bFn) {
      const b = bFn();
      r.setRenderTarget(this.rtB); r.clear(); r.render(b.scene, b.camera);
      const u = this.mixMat.uniforms;
      u.tA.value = this.rtA.texture; u.tB.value = this.rtB.texture; u.uK.value = mix.k;
      u.uType.value = { fade: 0, whip: 1, zoom: 2 }[mix.type] ?? 0;
      if (mix.dir) u.uDir.value.set(mix.dir[0], mix.dir[1]);
      r.setRenderTarget(this.rtMix); this.mixQuad.render(r);
      src = this.rtMix;
      fx = lerpFx(fx, b.fx || {}, mix.k);
    }
    fx = { ...fx, ...over };
    this.bloom.strength = fx.bloom ?? 0.5;
    this.bloom.radius = fx.bloomRadius ?? 0.55;
    this.bloom.threshold = fx.bloomThreshold ?? 0.9;
    if (this.bloom.strength > 0) this.bloom.render(r, null, src, 0, false);
    const f = this.finalMat.uniforms;
    f.tIn.value = src.texture;
    f.uTime.value = fx.time ?? 0;
    f.uExposure.value = fx.exposure ?? 1;
    f.uWarp.value = fx.warp ?? 0;
    f.uChroma.value = fx.chroma ?? 0.0015;
    f.uVig.value = fx.vignette ?? 0.45;
    f.uGrain.value = fx.grain ?? 0.035;
    f.uFade.value = fx.fade ?? 0;
    f.uFlash.value = fx.flash ?? 0;
    if (fx.flashColor) f.uFlashCol.value.setRGB(...fx.flashColor);
    f.uSat.value = fx.saturation ?? 1;
    f.uContrast.value = fx.contrast ?? 1.08;
    f.uLift.value.set(...(fx.lift ?? [0.0, 0.006, 0.012]));
    f.uGain.value.set(...(fx.gain ?? [1, 1, 1]));
    f.uShakeUV.value.set(...(fx.shakeUV ?? [0, 0]));
    if (fx.ring) { f.uRing.value.set(fx.ring[0], fx.ring[1], fx.ring[2], fx.ring[3] ?? 0.06); f.uRingAmp.value = fx.ringAmp ?? 0.02; }
    else { f.uRing.value.z = -1; f.uRingAmp.value = 0; }
    r.setRenderTarget(null); this.finalQuad.render(r);
  }
}
