// Rendering pipeline: HDR scene -> depth-of-field (half-res scatter-as-gather from the depth
// buffer) -> bloom -> filmic tone map + grade (cold shadows, warm highlights, vignette, grain,
// slight chromatic aberration). Deterministic per frame.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GLOBAL } from './materials.js';
import { patchFog } from './atmosphere.js';

const FS_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Pipeline {
  constructor(canvas, W, H) {
    patchFog();
    this.W = W; this.H = H;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false });
    r.setPixelRatio(1);
    r.setSize(W, H, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.info.autoReset = true;

    const depthTexture = new THREE.DepthTexture(W, H);
    depthTexture.type = THREE.UnsignedIntType;
    this.rtScene = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4, depthTexture, depthBuffer: true });
    this.rtFull = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
    const hw = Math.round(W / 2), hh = Math.round(H / 2);
    this.rtHalfA = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType });
    this.rtHalfB = new THREE.WebGLRenderTarget(hw, hh, { type: THREE.HalfFloatType });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qScene = new THREE.Scene(); this.qScene.add(this.quad);
    this.qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const depthFns = `
      uniform sampler2D tDepth; uniform float uNear, uFar, uFocus, uAperture, uMaxCoc;
      float linDepth(vec2 uv){ float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
      float cocAt(vec2 uv){ float d = linDepth(uv); return clamp(abs(d - uFocus) / max(d, 1e-3) * uAperture, 0.0, uMaxCoc) * sign(d - uFocus); }`;
    // 1) downsample colour + signed CoC (pixels at full res) into half-res
    this.mDown = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 100 }, uFocus: { value: 5 }, uAperture: { value: 0 }, uMaxCoc: { value: 24 }, uTexel: { value: new THREE.Vector2(1 / W, 1 / H) } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tColor; uniform vec2 uTexel; ${depthFns} varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tColor, vUv + uTexel * vec2(-0.5,-0.5)).rgb + texture2D(tColor, vUv + uTexel * vec2(0.5,-0.5)).rgb
                 + texture2D(tColor, vUv + uTexel * vec2(-0.5,0.5)).rgb + texture2D(tColor, vUv + uTexel * vec2(0.5,0.5)).rgb;
          gl_FragColor = vec4(min(c * 0.25, vec3(40.0)), cocAt(vUv));
        }`,
      depthTest: false, depthWrite: false,
    });
    // 2) half-res gather: samples contribute when their own CoC reaches this pixel
    this.mBlur = new THREE.ShaderMaterial({
      uniforms: { tHalf: { value: null }, uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) }, uMaxCoc: { value: 24 } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tHalf; uniform vec2 uTexel; uniform float uMaxCoc; varying vec2 vUv;
        void main(){
          vec4 c0 = texture2D(tHalf, vUv);
          float cc = abs(c0.a) * 0.5;
          vec3 acc = c0.rgb; float wsum = 1.0; float cover = cc;
          float R = uMaxCoc * 0.5;
          for (int i = 0; i < 40; i++) {
            float fi = float(i) + 0.5;
            float r = sqrt(fi / 40.0) * R;
            float a = fi * 2.39996323;
            vec2 o = vec2(cos(a), sin(a)) * r;
            vec4 s = texture2D(tHalf, vUv + o * uTexel);
            float sc = abs(s.a) * 0.5;
            // background samples may not bleed over a sharper foreground
            float behind = step(c0.a, s.a) * step(0.0, s.a);
            float reach = mix(sc, min(sc, cc + 0.5), behind);
            float w = smoothstep(r - 1.0, r + 0.5, reach);
            acc += s.rgb * w; wsum += w; cover = max(cover, sc * w);
          }
          gl_FragColor = vec4(acc / wsum, cover);
        }`,
      depthTest: false, depthWrite: false,
    });
    // 3) composite blurred over sharp
    this.mComp = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tBlur: { value: null }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 100 }, uFocus: { value: 5 }, uAperture: { value: 0 }, uMaxCoc: { value: 24 } },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tColor, tBlur; ${depthFns} varying vec2 vUv;
        void main(){
          vec3 s = texture2D(tColor, vUv).rgb;
          vec4 b = texture2D(tBlur, vUv);
          float coc = abs(cocAt(vUv));
          float k = clamp(max(coc, b.a * 2.0) / 2.5 - 0.15, 0.0, 1.0);
          gl_FragColor = vec4(mix(s, b.rgb, k), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.mCopy = new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null } }, vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tColor; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tColor, vUv); }`,
      depthTest: false, depthWrite: false,
    });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.6, 0.55, 0.85);
    // 4) final: exposure, filmic tone map, grade, vignette, grain, chromatic aberration
    this.mFinal = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uVig: { value: 0.45 }, uGrain: { value: 0.05 },
        uSat: { value: 0.8 }, uContrast: { value: 1.08 }, uLift: { value: new THREE.Vector3(0.0, 0.006, 0.018) },
        uGain: { value: new THREE.Vector3(1.0, 0.98, 0.96) }, uCA: { value: 0.0015 }, uFlicker: { value: 0 }, uMono: { value: 0 },
        uRes: { value: new THREE.Vector2(W, H) }, uSepia: { value: 0 },
      },
      vertexShader: FS_VERT,
      fragmentShader: `uniform sampler2D tColor; uniform float uExposure, uTime, uVig, uGrain, uSat, uContrast, uCA, uFlicker, uMono, uSepia;
        uniform vec3 uLift, uGain; uniform vec2 uRes; varying vec2 vUv;
        vec3 RRTAndODTFit(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
        vec3 ACESFilm(vec3 c){
          const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
          const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
          c /= 0.6; c = I * c; c = RRTAndODTFit(c); c = O * c; return clamp(c, 0.0, 1.0); }
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        void main(){
          vec2 d = vUv - 0.5;
          vec3 c;
          c.r = texture2D(tColor, vUv - d * uCA).r;
          c.g = texture2D(tColor, vUv).g;
          c.b = texture2D(tColor, vUv + d * uCA).b;
          c *= uExposure * (1.0 - uFlicker * (0.5 + 0.5 * sin(uTime * 53.0) * sin(uTime * 17.0)));
          c = ACESFilm(c);
          c = clamp(c, 0.0, 1.0);
          // to display space
          c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat);
          c = mix(c, vec3(l) * vec3(1.07, 0.98, 0.82), uSepia);
          c = mix(c, vec3(l), uMono);
          c = (c - 0.5) * uContrast + 0.5;
          c = c * uGain + uLift * (1.0 - c);
          vec2 q = d * vec2(uRes.x / uRes.y, 1.0);
          float v = smoothstep(0.85, 0.2, length(q) * 1.35);
          c *= mix(1.0, v, uVig);
          float g = h12(vUv * uRes + fract(uTime * 7.17) * 913.0) - 0.5;
          float g2 = h12(vUv * uRes * 0.5 + fract(uTime * 3.3) * 377.0) - 0.5;
          c += (g * 0.7 + g2 * 0.5) * uGrain * (0.6 + 0.4 * (1.0 - l));
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.moonDirView = new THREE.Vector3();
  }

  pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.qScene, this.qCam);
  }

  // state: {exposure, bloom:{strength,radius,threshold}, dof:{focus, aperture, maxCoc}, grade:{...}}
  render(scene, camera, state = {}, time = 0) {
    const r = this.renderer;
    camera.aspect = this.W / this.H; camera.updateProjectionMatrix();
    // moon glints in view space
    const moon = scene.userData.moonDir;
    if (moon) { this.moonDirView.copy(moon).transformDirection(camera.matrixWorldInverse); GLOBAL.sparkDir.value.copy(this.moonDirView); }
    GLOBAL.time.value = time;
    r.toneMapping = THREE.NoToneMapping;
    r.setRenderTarget(this.rtScene);
    r.clear();
    r.render(scene, camera);
    let src = this.rtScene.texture;
    const dof = state.dof;
    if (dof && dof.aperture > 0) {
      const scale = this.H / 1920;
      for (const m of [this.mDown, this.mComp]) {
        m.uniforms.tDepth.value = this.rtScene.depthTexture;
        m.uniforms.uNear.value = camera.near; m.uniforms.uFar.value = camera.far;
        m.uniforms.uFocus.value = dof.focus; m.uniforms.uAperture.value = dof.aperture * scale;
        m.uniforms.uMaxCoc.value = (dof.maxCoc ?? 28) * scale;
      }
      this.mBlur.uniforms.uMaxCoc.value = (dof.maxCoc ?? 28) * scale;
      this.mDown.uniforms.tColor.value = src;
      this.pass(this.mDown, this.rtHalfA);
      this.mBlur.uniforms.tHalf.value = this.rtHalfA.texture;
      this.pass(this.mBlur, this.rtHalfB);
      this.mComp.uniforms.tColor.value = src; this.mComp.uniforms.tBlur.value = this.rtHalfB.texture;
      this.pass(this.mComp, this.rtFull);
    } else {
      this.mCopy.uniforms.tColor.value = src;
      this.pass(this.mCopy, this.rtFull);
    }
    const b = state.bloom || {};
    this.bloom.strength = b.strength ?? 0.55;
    this.bloom.radius = b.radius ?? 0.6;
    this.bloom.threshold = b.threshold ?? 0.9;
    if (this.bloom.strength > 0) this.bloom.render(r, null, this.rtFull, 0, false);
    const f = this.mFinal.uniforms, gr = state.grade || {};
    f.tColor.value = this.rtFull.texture;
    f.uExposure.value = state.exposure ?? 1;
    f.uTime.value = time;
    f.uVig.value = gr.vignette ?? 0.5;
    f.uGrain.value = gr.grain ?? 0.045;
    f.uSat.value = gr.saturation ?? 0.78;
    f.uContrast.value = gr.contrast ?? 1.08;
    f.uCA.value = gr.ca ?? 0.0018;
    f.uFlicker.value = gr.flicker ?? 0;
    f.uMono.value = gr.mono ?? 0;
    f.uSepia.value = gr.sepia ?? 0;
    if (gr.lift) f.uLift.value.set(...gr.lift); else f.uLift.value.set(0.0, 0.008, 0.024);
    if (gr.gain) f.uGain.value.set(...gr.gain); else f.uGain.value.set(1.0, 0.985, 0.95);
    this.pass(this.mFinal, null);
  }
}
