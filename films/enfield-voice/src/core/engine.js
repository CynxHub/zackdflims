// Renderer + cinematic post pipeline.
//   scene (HDR, MSAA, depth) -> half-res bokeh depth of field -> bloom mip chain -> final grade at output size
// Everything is driven by the fx object a shot returns for each frame, so a frame depends only on its time.
import * as THREE from 'three';

const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const DEPTH = `
uniform sampler2D tDepth; uniform float uNear, uFar;
float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - d * (uFar - uNear)); }
uniform float uFocus, uAperture, uMaxBlur;
// signed circle of confusion in pass pixels: <0 in front of focus, >0 behind
float coc(float z){ return clamp(uAperture * (1.0 - uFocus / z) * 60.0, -uMaxBlur, uMaxBlur); }
`;

// Single-pass scatter-as-gather bokeh (after Dennis Gustafsson), run at half resolution.
const DOF_FS = `
varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; ${DEPTH}
const float GOLDEN = 2.39996323;
void main(){
  float cz = viewZ(vUv); float cs = abs(coc(cz));
  vec3 col = texture2D(tColor, vUv).rgb; float tot = 1.0;
  float radius = 0.75;
  for (int i = 0; i < 64; i++) {
    if (radius >= uMaxBlur) break;
    float ang = float(i) * GOLDEN;
    vec2 tc = vUv + vec2(cos(ang), sin(ang)) * uTexel * radius;
    vec3 sc = texture2D(tColor, tc).rgb; float sz = viewZ(tc);
    float ss = abs(coc(sz));
    if (sz > cz) ss = clamp(ss, 0.0, cs * 2.0);
    float m = smoothstep(radius - 0.5, radius + 0.5, ss);
    col += mix(col / tot, sc, m); tot += 1.0;
    radius += 1.35 / radius;
  }
  gl_FragColor = vec4(col / tot, 1.0);
}`;

const PREFILTER_FS = `
varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; uniform float uThreshold, uKnee;
void main(){
  vec3 c = vec3(0.0);
  c += texture2D(tColor, vUv + uTexel * vec2(-1.0, -1.0)).rgb; c += texture2D(tColor, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tColor, vUv + uTexel * vec2(-1.0, 1.0)).rgb;  c += texture2D(tColor, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25; c = min(c, vec3(60.0));
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee); rq = rq * rq / (4.0 * uKnee + 1e-4);
  float w = max(rq, br - uThreshold) / max(br, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}`;
const DOWN_FS = `
varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel;
vec3 s(vec2 o){ return texture2D(tColor, vUv + o * uTexel).rgb; }
void main(){
  vec3 a = s(vec2(-2,-2)), b = s(vec2(0,-2)), c = s(vec2(2,-2)), d = s(vec2(-1,-1)), e = s(vec2(1,-1)), f = s(vec2(-2,0)), g = s(vec2(0,0)),
       h = s(vec2(2,0)), i = s(vec2(-1,1)), j = s(vec2(1,1)), k = s(vec2(-2,2)), l = s(vec2(0,2)), m = s(vec2(2,2));
  vec3 r = (d + e + i + j) * 0.125 + (a + b + f + g) * 0.03125 + (b + c + g + h) * 0.03125 + (f + g + k + l) * 0.03125 + (g + h + l + m) * 0.03125;
  gl_FragColor = vec4(r, 1.0);
}`;
const UP_FS = `
varying vec2 vUv; uniform sampler2D tColor; uniform sampler2D tPrev; uniform vec2 uTexel; uniform float uWeight;
void main(){
  vec3 r = vec3(0.0);
  r += texture2D(tColor, vUv + uTexel * vec2(-1,-1)).rgb * 1.0; r += texture2D(tColor, vUv + uTexel * vec2(0,-1)).rgb * 2.0; r += texture2D(tColor, vUv + uTexel * vec2(1,-1)).rgb * 1.0;
  r += texture2D(tColor, vUv + uTexel * vec2(-1,0)).rgb * 2.0;  r += texture2D(tColor, vUv).rgb * 4.0;                       r += texture2D(tColor, vUv + uTexel * vec2(1,0)).rgb * 2.0;
  r += texture2D(tColor, vUv + uTexel * vec2(-1,1)).rgb * 1.0;  r += texture2D(tColor, vUv + uTexel * vec2(0,1)).rgb * 2.0;  r += texture2D(tColor, vUv + uTexel * vec2(1,1)).rgb * 1.0;
  gl_FragColor = vec4(texture2D(tPrev, vUv).rgb + r / 16.0 * uWeight, 1.0);
}`;

const FINAL_FS = `
varying vec2 vUv;
uniform sampler2D tSharp, tDof, tBloom; uniform float uDofOn;
${DEPTH}
uniform float uExposure, uBloom, uSat, uContrast, uLift, uVignette, uGrain, uCA, uTime, uFade, uFlash, uSplit, uHalation;
uniform vec3 uTint, uShadowTint, uHighTint, uBloomTint;
uniform vec2 uRes;
vec3 sceneAt(vec2 uv){
  vec3 s = texture2D(tSharp, uv).rgb;
  if (uDofOn > 0.5) {
    float c = abs(coc(viewZ(uv)));
    s = mix(s, texture2D(tDof, uv).rgb, smoothstep(0.6, 2.2, c));
  }
  return s + texture2D(tBloom, uv).rgb * uBloom * uBloomTint;
}
vec3 aces(vec3 x){ // Narkowicz fit, with a little more toe for a filmic black
  x *= 0.6; return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float hash(vec2 p){ p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
void main(){
  vec2 uv = vUv;
  vec2 d = (uv - 0.5) * uCA;
  vec3 col;
  col.r = sceneAt(uv + d).r; col.g = sceneAt(uv).g; col.b = sceneAt(uv - d).b;
  col *= uExposure;
  col = aces(col);
  // grade in display space
  col = pow(col, vec3(1.0 / 2.2));
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  col = (col - 0.5) * uContrast + 0.5;
  col = mix(col * uShadowTint, col * uHighTint, smoothstep(0.05, 0.75, l)) * mix(vec3(1.0), uTint, 1.0);
  col = col * (1.0 - uLift) + uLift * vec3(0.55, 0.62, 0.7);
  vec2 q = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  col *= 1.0 - uVignette * smoothstep(0.18, 0.75, length(q) * 1.25);
  float g = hash(uv * uRes + fract(uTime * 7.31) * 913.0) - 0.5;
  col += g * uGrain * (0.6 + 0.8 * (1.0 - l));
  col = mix(col, vec3(1.0), uFlash);
  col *= 1.0 - uFade;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function pass(fs, uniforms) {
  const m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
  q.frustumCulled = false;
  const s = new THREE.Scene(); s.add(q);
  return { m, s, u: uniforms };
}
const U = v => ({ value: v });
const depthUniforms = () => ({ tDepth: U(null), uNear: U(0.1), uFar: U(100), uFocus: U(3), uAperture: U(0), uMaxBlur: U(10) });

export const DEFAULT_FX = {
  exposure: 1.0, bloom: 0.5, bloomThreshold: 1.0, bloomTint: [1.0, 0.92, 0.85],
  dof: null, // {focus, aperture, maxBlur}
  sat: 0.82, contrast: 1.08, lift: 0.035, tint: [1, 1, 1], shadowTint: [0.86, 0.97, 1.08], highTint: [1.06, 1.0, 0.92],
  vignette: 0.55, grain: 0.055, ca: 0.0025, fade: 0, flash: 0,
};

export class Engine {
  constructor(canvas, { width = 1080, height = 1920, scale = 1 } = {}) {
    this.W = width; this.H = height;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance', alpha: false });
    const r = this.renderer;
    r.setPixelRatio(1);
    r.setSize(width, height, false);
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // the final pass writes display values itself
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = true;
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.dofPass = pass(DOF_FS, { tColor: U(null), uTexel: U(new THREE.Vector2()), ...depthUniforms() });
    this.prePass = pass(PREFILTER_FS, { tColor: U(null), uTexel: U(new THREE.Vector2()), uThreshold: U(1), uKnee: U(0.5) });
    this.downPass = pass(DOWN_FS, { tColor: U(null), uTexel: U(new THREE.Vector2()) });
    this.upPass = pass(UP_FS, { tColor: U(null), tPrev: U(null), uTexel: U(new THREE.Vector2()), uWeight: U(1) });
    this.finalPass = pass(FINAL_FS, {
      tSharp: U(null), tDof: U(null), tBloom: U(null), uDofOn: U(0), ...depthUniforms(),
      uExposure: U(1), uBloom: U(0.5), uSat: U(1), uContrast: U(1), uLift: U(0), uVignette: U(0.4), uGrain: U(0.05), uCA: U(0.002),
      uTime: U(0), uFade: U(0), uFlash: U(0), uSplit: U(0), uHalation: U(0),
      uTint: U(new THREE.Color(1, 1, 1)), uShadowTint: U(new THREE.Color(1, 1, 1)), uHighTint: U(new THREE.Color(1, 1, 1)),
      uBloomTint: U(new THREE.Color(1, 1, 1)), uRes: U(new THREE.Vector2(width, height)),
    });
    this.setScale(scale);
  }

  setScale(scale) {
    this.scale = scale;
    const w = Math.round(this.W * scale), h = Math.round(this.H * scale);
    this.rw = w; this.rh = h;
    for (const rt of this.rts || []) rt.dispose();
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    this.sceneRT = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    this.sceneRT.depthTexture = new THREE.DepthTexture(w, h);
    this.sceneRT.depthTexture.type = THREE.UnsignedIntType;
    this.dofRT = new THREE.WebGLRenderTarget(w >> 1, h >> 1, opt);
    this.bloomRT = [];
    let bw = w >> 1, bh = h >> 1;
    for (let i = 0; i < 6; i++) { this.bloomRT.push(new THREE.WebGLRenderTarget(Math.max(1, bw), Math.max(1, bh), opt)); bw >>= 1; bh >>= 1; }
    this.upRT = this.bloomRT.slice(0, 5).map(rt => new THREE.WebGLRenderTarget(rt.width, rt.height, opt));
    this.rts = [this.sceneRT, this.dofRT, ...this.bloomRT, ...this.upRT];
  }

  _run(p, target) { this.renderer.setRenderTarget(target); this.renderer.render(p.s, this.ortho); }

  render(scene, camera, fxIn = {}, t = 0) {
    const fx = { ...DEFAULT_FX, ...fxIn };
    const r = this.renderer;
    camera.aspect = this.W / this.H; camera.updateProjectionMatrix();
    r.setRenderTarget(this.sceneRT);
    r.render(scene, camera);

    // depth of field
    const dof = fx.dof;
    const dofOn = !!(dof && dof.aperture > 0);
    const setDepth = u => {
      u.tDepth.value = this.sceneRT.depthTexture; u.uNear.value = camera.near; u.uFar.value = camera.far;
      u.uFocus.value = dof ? dof.focus : 3; u.uAperture.value = dofOn ? dof.aperture * this.scale : 0;
    };
    if (dofOn) {
      const u = this.dofPass.u;
      u.tColor.value = this.sceneRT.texture; u.uTexel.value.set(1 / this.dofRT.width, 1 / this.dofRT.height);
      setDepth(u); u.uMaxBlur.value = (dof.maxBlur ?? 9) * this.scale;
      this._run(this.dofPass, this.dofRT);
    }
    // bloom
    {
      const p = this.prePass.u;
      p.tColor.value = this.sceneRT.texture; p.uTexel.value.set(0.5 / this.rw, 0.5 / this.rh);
      p.uThreshold.value = fx.bloomThreshold; p.uKnee.value = fx.bloomThreshold * 0.5;
      this._run(this.prePass, this.bloomRT[0]);
      for (let i = 1; i < this.bloomRT.length; i++) {
        const d = this.downPass.u; d.tColor.value = this.bloomRT[i - 1].texture;
        d.uTexel.value.set(1 / this.bloomRT[i - 1].width, 1 / this.bloomRT[i - 1].height);
        this._run(this.downPass, this.bloomRT[i]);
      }
      // upsample: up[i] = bloom[i] + tent(up[i+1])
      let src = this.bloomRT[this.bloomRT.length - 1];
      for (let i = this.upRT.length - 1; i >= 0; i--) {
        const u = this.upPass.u; u.tColor.value = src.texture; u.tPrev.value = this.bloomRT[i].texture;
        u.uTexel.value.set(1 / src.width, 1 / src.height); u.uWeight.value = 1.0;
        this._run(this.upPass, this.upRT[i]);
        src = this.upRT[i];
      }
    }
    // final
    const f = this.finalPass.u;
    f.tSharp.value = this.sceneRT.texture; f.tDof.value = this.dofRT.texture; f.tBloom.value = this.upRT[0].texture;
    f.uDofOn.value = dofOn ? 1 : 0; setDepth(f); f.uMaxBlur.value = ((dof && dof.maxBlur) ?? 9) * this.scale;
    f.uExposure.value = fx.exposure; f.uBloom.value = fx.bloom * 0.18; f.uSat.value = fx.sat; f.uContrast.value = fx.contrast;
    f.uLift.value = fx.lift; f.uVignette.value = fx.vignette; f.uGrain.value = fx.grain; f.uCA.value = fx.ca;
    f.uTime.value = t; f.uFade.value = fx.fade; f.uFlash.value = fx.flash;
    f.uTint.value.setRGB(...fx.tint); f.uShadowTint.value.setRGB(...fx.shadowTint); f.uHighTint.value.setRGB(...fx.highTint);
    f.uBloomTint.value.setRGB(...fx.bloomTint);
    this._run(this.finalPass, null);
  }

  /** a soft image-based light for PBR reflections, made from a few emissive panels */
  envFrom(build) {
    const s = new THREE.Scene();
    build(s);
    const tex = this.pmrem.fromScene(s, 0.04).texture;
    return tex;
  }
}
