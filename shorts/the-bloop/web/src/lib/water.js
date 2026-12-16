// The underwater look, shared by every shot:
//  - U: one set of uniforms for the water (in-scatter colour, extinction per channel, depth falloff, acoustic pulse)
//  - uw(material): patches any built-in three.js material so it fades into the water physically
//    (per-channel extinction: red dies first, blue survives) instead of three's flat fog
//  - waterBackground, marineSnow, lightShafts, surfaceBelow, bubbles, pulseShell: the effects
import * as THREE from 'three';
import { NOISE } from './glsl.js';
import { rng } from './anim.js';

export const U = {
  uTime: { value: 0 },
  uWater: { value: new THREE.Color(0.02, 0.09, 0.13) },   // in-scatter colour (linear) near the surface, looking sideways
  uDensity: { value: 0.035 },                                 // extinction per metre (green channel)
  uAbs: { value: new THREE.Vector3(2.6, 1.0, 0.7) },          // relative extinction r, g, b
  uSurfaceY: { value: 0 },
  uDepthK: { value: 0.01 },                                   // ambient light dies with depth below the surface (per metre)
  uUp: { value: 1.8 }, uDown: { value: 0.06 },                // looking up is brighter, looking down near-black
  uSun: { value: new THREE.Vector3(0.15, 1, 0.1).normalize() },
  uSunGlow: { value: 0.6 },
  uPulse: { value: new THREE.Vector4(0, 0, 0, -1) },          // acoustic pulse centre xyz, radius (w<0: none)
  uPulseP: { value: new THREE.Vector2(2.0, 0.0) },            // width (m), push strength (m)
};

export const WATER_GLSL = /* glsl */`
uniform float uTime;
uniform vec3 uWater; uniform float uDensity; uniform vec3 uAbs; uniform float uSurfaceY, uDepthK, uUp, uDown;
uniform vec3 uSun; uniform float uSunGlow;
vec3 waterColor(vec3 dir, float y){
  float depth = max(0.0, uSurfaceY - y);
  float amb = exp(-depth * uDepthK);
  float up = smoothstep(-0.95, 1.0, dir.y);
  vec3 c = uWater * mix(uDown, uUp, pow(up, 1.6));
  float g = max(dot(dir, uSun), 0.0);
  c += uWater * uSunGlow * (pow(g, 6.0) * 0.9 + pow(g, 40.0) * 2.5);
  // depth tints the light toward deep blue
  vec3 tint = exp(-depth * uDepthK * vec3(1.6, 0.55, 0.25));
  return c * amb * mix(vec3(1.0), tint, 0.6);
}
vec3 waterFog(vec3 col, vec3 wpos){
  vec3 v = wpos - cameraPosition; float d = length(v); vec3 dir = v / max(d, 1e-4);
  vec3 T = exp(-uDensity * uAbs * d);
  // in-scatter: near objects take some of the light level at their own depth; far away it converges on the
  // background's colour, so distant geometry never draws a seam against the open water
  vec3 ws = waterColor(dir, mix(cameraPosition.y, wpos.y, 0.35 * exp(-d * uDensity * 1.5)));
  return col * T + ws * (1.0 - T);
}
`;

// Patch a built-in material (Standard/Physical/Basic/Lambert...) so it uses the water instead of fog.
export function uw(mat, { extra } = {}) {
  mat.fog = true;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    if (extra) Object.assign(sh.uniforms, extra.uniforms || {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUwPos;\n' + (extra?.vertexHead || ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (extra?.vertexBegin || ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 uwp = vec4(transformed, 1.0);
          #ifdef USE_BATCHING
            uwp = batchingMatrix * uwp;
          #endif
          #ifdef USE_INSTANCING
            uwp = instanceMatrix * uwp;
          #endif
          vUwPos = (modelMatrix * uwp).xyz; }`);
    if (extra?.vertexNormal) sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + extra.vertexNormal);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vUwPos;\n' + WATER_GLSL + (extra?.fragmentHead || ''))
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = waterFog(gl_FragColor.rgb, vUwPos);');
    if (extra?.fragmentMap) sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', extra.fragmentMap);
    if (extra?.fragmentNormal) sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + extra.fragmentNormal);
    if (extra?.fragmentRough) sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + extra.fragmentRough);
    if (extra?.fragmentEmissive) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + extra.fragmentEmissive);
    if (extra?.fragmentEnd) sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\n' + extra.fragmentEnd)
      .replace('gl_FragColor.rgb = waterFog(gl_FragColor.rgb, vUwPos);', 'gl_FragColor.rgb = waterFog(gl_FragColor.rgb, vUwPos);\n' + extra.fragmentEnd);
  };
  const key = 'uw:' + (extra?.key || '');
  mat.customProgramCacheKey = () => key;
  return mat;
}

// The water itself, wherever nothing else is hit. Follows the camera.
export function waterBackground() {
  const m = new THREE.ShaderMaterial({
    uniforms: { ...U },
    vertexShader: `varying vec3 vDir; void main(){ vDir = (modelMatrix*vec4(position,1.)).xyz - cameraPosition; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w*0.9999; }`,
    fragmentShader: WATER_GLSL + NOISE + `varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); vec3 c = waterColor(d, cameraPosition.y);
        // faint large-scale variation so the darkness is not a flat colour
        c *= 0.9 + 0.2 * snoise(d * 3.0 + vec3(0.0, uTime * 0.02, 0.0));
        gl_FragColor = vec4(c, 1.0); }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), m);
  mesh.frustumCulled = false; mesh.renderOrder = -100;
  mesh.onBeforeRender = (r, s, c) => mesh.position.copy(c.position);
  return mesh;
}

// Marine snow: drifting organic particles in a box that wraps around the camera (infinite field).
// Lit by the ambient water light, by a light carried with the camera and by one optional spot (torch).
export function marineSnow({ count = 16000, box = 18, size = 1, fall = 0.03, seed = 3, bright = 1, current = [0, 0, 0] } = {}) {
  const r = rng(seed);
  const pos = new Float32Array(count * 3), rnd = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = r(); pos[i * 3 + 1] = r(); pos[i * 3 + 2] = r();
    rnd[i * 4] = r(); rnd[i * 4 + 1] = r(); rnd[i * 4 + 2] = r(); rnd[i * 4 + 3] = r();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 4));
  const uniforms = {
    ...U,
    uBox: { value: box }, uSize: { value: size }, uFall: { value: fall }, uBright: { value: bright },
    uCurrent: { value: new THREE.Vector3(...current) },
    uPix: { value: 2600 }, uFocus: { value: 2.0 }, uAperture: { value: 6.0 },
    uAmb: { value: 1.0 }, uCamLight: { value: 0.0 },
    uLightPos: { value: new THREE.Vector3() }, uLightDir: { value: new THREE.Vector3(0, -1, 0) },
    uLightCol: { value: new THREE.Color(0, 0, 0) }, uLightCone: { value: 0.85 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_GLSL + /* glsl */`
      attribute vec4 aRnd;
      uniform float uBox, uSize, uFall, uBright, uPix, uFocus, uAperture, uAmb, uCamLight, uLightCone;
      uniform vec3 uCurrent, uLightPos, uLightDir, uLightCol;
      uniform vec4 uPulse; uniform vec2 uPulseP;
      varying vec3 vCol; varying float vSoft;
      void main(){
        float t = uTime;
        vec3 p = position * uBox;
        p.y -= t * uFall * (0.35 + aRnd.x);
        p += uCurrent * t * (0.8 + 0.4 * aRnd.y);
        p.x += sin(t * 0.31 * (0.5 + aRnd.y) + aRnd.z * 6.283) * 0.12;
        p.z += cos(t * 0.27 * (0.5 + aRnd.z) + aRnd.w * 6.283) * 0.12;
        p.y += sin(t * 0.23 * (0.5 + aRnd.w) + aRnd.x * 6.283) * 0.06;
        p = mod(p - cameraPosition + 0.5 * uBox, uBox) - 0.5 * uBox + cameraPosition;
        float edge = 1.0 - smoothstep(0.38, 0.5, max(max(abs(p.x - cameraPosition.x), abs(p.y - cameraPosition.y)), abs(p.z - cameraPosition.z)) / uBox);
        if (uPulse.w > 0.0) {
          vec3 rr = p - uPulse.xyz; float d = length(rr); float x = (d - uPulse.w) / uPulseP.x;
          p += rr / max(d, 1e-3) * uPulseP.y * exp(-x * x) * (0.6 + 0.8 * aRnd.z);
        }
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = max(-mv.z, 0.02);
        gl_Position = projectionMatrix * mv;
        float ws = 0.0035 * uSize * (0.3 + 1.8 * aRnd.y * aRnd.y);
        float px = uPix * ws / dist;
        float coc = uAperture * abs(1.0 - uFocus / dist);
        float tot = clamp(px + coc, 1.0, 90.0);
        gl_PointSize = tot;
        vSoft = clamp(coc / tot, 0.0, 1.0);
        float energy = (px * px + 0.6) / (tot * tot);
        // light reaching the particle
        float depth = max(0.0, uSurfaceY - p.y);
        vec3 amb = uWater * 2.2 * exp(-depth * uDepthK) * uAmb;
        float cl = uCamLight / (1.0 + dist * dist * 0.35);
        vec3 L = p - uLightPos; float ld = length(L);
        float spot = smoothstep(uLightCone, uLightCone + 0.08, dot(L / max(ld, 1e-3), uLightDir));
        vec3 torch = uLightCol * spot / (1.0 + ld * ld * 0.08);
        float T = exp(-uDensity * dist * 1.1);
        float tw = 0.75 + 0.25 * sin(t * (1.0 + 3.0 * aRnd.w) + aRnd.x * 40.0);  // tumbling flakes glint
        vCol = (amb + vec3(0.85, 0.9, 1.0) * cl + torch) * T * energy * uBright * tw * edge;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol; varying float vSoft;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
        float hard = 1.0 - smoothstep(0.55, 1.0, r);
        float disc = (1.0 - smoothstep(0.82, 1.0, r)) * (0.75 + 0.25 * smoothstep(0.5, 0.95, r));
        float a = mix(hard * hard, disc, vSoft);
        if (a < 0.003) discard;
        gl_FragColor = vec4(vCol * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  pts.onBeforeRender = (rdr, s, c) => { uniforms.uPix.value = c.projectionMatrix.elements[5] * 960; };
  pts.userData.u = uniforms;
  return pts;
}

// Volumetric-looking light shafts hanging from the surface: billboarded ribbons along the refracted light direction.
export function lightShafts({ count = 26, area = 40, len = 70, width = [0.5, 3.0], dir = [0.12, -1, 0.08], y0 = 0, seed = 7,
  intensity = 1, color = [0.55, 0.8, 1.0], center = [0, 0], fall = 2.2, keepOut = 0, nearFade = [2, 10] } = {}) {
  const r = rng(seed);
  const base = new THREE.PlaneGeometry(1, 1, 1, 12);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
  const st = new Float32Array(count * 4), ph = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    let x, z;
    do { x = (r() - 0.5) * area; z = (r() - 0.5) * area; } while (Math.hypot(x, z) < keepOut);
    st[i * 4] = center[0] + x; st[i * 4 + 1] = y0; st[i * 4 + 2] = center[1] + z;
    st[i * 4 + 3] = width[0] + (width[1] - width[0]) * r() ** 1.5;
    ph[i * 2] = r() * 100; ph[i * 2 + 1] = 0.6 + r() * 0.8;
  }
  g.setAttribute('aStart', new THREE.InstancedBufferAttribute(st, 4));
  g.setAttribute('aPh', new THREE.InstancedBufferAttribute(ph, 2));
  g.instanceCount = count;
  const uniforms = { ...U, uDir: { value: new THREE.Vector3(...dir).normalize() }, uLen: { value: len }, uInt: { value: intensity },
    uCol: { value: new THREE.Color(...color) }, uFall: { value: fall }, uNear: { value: new THREE.Vector2(...nearFade) } };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_GLSL + /* glsl */`
      attribute vec4 aStart; attribute vec2 aPh;
      uniform vec3 uDir; uniform float uLen;
      varying vec2 vUv; varying float vDist; varying float vFlick; varying float vFace;
      void main(){
        vUv = uv;
        vec3 s = aStart.xyz + vec3(sin(uTime * 0.11 * aPh.y + aPh.x), 0.0, cos(uTime * 0.09 * aPh.y + aPh.x * 1.3)) * 1.2;
        vec3 P = s + uDir * uLen * (1.0 - uv.y);
        vec3 toCam = cameraPosition - P;
        vec3 right = normalize(cross(uDir, toCam));
        P += right * (uv.x - 0.5) * aStart.w * (1.0 + (1.0 - uv.y) * 0.8);
        vDist = length(cameraPosition - P);
        vFace = abs(dot(normalize(toCam), uDir));
        vFlick = 0.55 + 0.45 * sin(uTime * 0.9 * aPh.y + aPh.x) * sin(uTime * 0.37 + aPh.x * 2.1);
        gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
      }`,
    fragmentShader: WATER_GLSL + /* glsl */`
      uniform float uInt, uFall; uniform vec3 uCol; uniform vec2 uNear;
      varying vec2 vUv; varying float vDist; varying float vFlick; varying float vFace;
      void main(){
        float s = 1.0 - vUv.y;                      // 0 at the surface, 1 at the far end
        float across = abs(vUv.x - 0.5) * 2.0;
        float prof = pow(1.0 - smoothstep(0.0, 1.0, across), 2.0);
        float a = prof * exp(-s * uFall) * smoothstep(0.0, 0.04, s) * (1.0 - smoothstep(0.75, 1.0, s));
        a *= vFlick * exp(-uDensity * vDist * 0.8) * (1.0 - vFace * 0.7) * smoothstep(uNear.x, uNear.y, vDist);
        gl_FragColor = vec4(uCol * a * uInt, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.userData.u = uniforms;
  return mesh;
}

// The underside of the sea surface: Snell's window, total internal reflection outside it, and the moon or sun through the waves.
export function surfaceBelow({ size = 1400, y = 0, sky = 'night', sunDir = [0.25, 0.9, -0.3], waveAmp = 1, intensity = 1 } = {}) {
  const uniforms = {
    ...U,
    uLight: { value: new THREE.Vector3(...sunDir).normalize() },
    uNight: { value: sky === 'night' ? 1 : 0 }, uWaveAmp: { value: waveAmp }, uInt: { value: intensity },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: WATER_GLSL + NOISE + /* glsl */`
      uniform vec3 uLight; uniform float uNight, uWaveAmp, uInt;
      varying vec3 vW;
      vec2 waveGrad(vec2 p, float t){
        vec2 g = vec2(0.0);
        vec2 D[5]; D[0]=normalize(vec2(1.0,0.3)); D[1]=normalize(vec2(-0.4,1.0)); D[2]=normalize(vec2(0.7,-0.8)); D[3]=normalize(vec2(-1.0,-0.2)); D[4]=normalize(vec2(0.2,1.0));
        float K[5]; K[0]=0.35; K[1]=0.62; K[2]=1.1; K[3]=1.9; K[4]=3.1;
        float A[5]; A[0]=0.35; A[1]=0.18; A[2]=0.09; A[3]=0.045; A[4]=0.02;
        for(int i=0;i<5;i++){ float w = sqrt(9.81*K[i]); g += D[i]*K[i]*A[i]*cos(dot(D[i],p)*K[i] - w*t + float(i)*1.7); }
        float e = 0.15; vec3 q = vec3(p*0.9, t*0.35);
        g += vec2(snoise(q+vec3(e,0,0))-snoise(q-vec3(e,0,0)), snoise(q+vec3(0,e,0))-snoise(q-vec3(0,e,0))) / (2.0*e) * 0.06;
        return g * uWaveAmp;
      }
      vec3 sky(vec3 d){
        float h = max(d.y, 0.0);
        vec3 night = mix(vec3(0.010,0.016,0.030), vec3(0.002,0.004,0.010), h);
        vec3 day = mix(vec3(0.75,0.85,0.95), vec3(0.25,0.45,0.75), h) * 3.0;
        vec3 c = mix(day, night, uNight);
        float m = max(dot(d, uLight), 0.0);
        float disc = smoothstep(0.99965, 0.99985, m);
        c += mix(vec3(14.0,12.0,9.0)*disc*4.0 + vec3(3.0,2.6,2.0)*pow(m,200.0)*2.0,
                 vec3(1.6,1.7,1.8)*disc*6.0 + vec3(0.12,0.14,0.18)*pow(m,60.0), uNight);
        return c;
      }
      void main(){
        vec2 g = waveGrad(vW.xz, uTime);
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));      // surface normal, pointing up into the air
        vec3 v = normalize(vW - cameraPosition);
        vec3 col;
        if (cameraPosition.y < vW.y) {                    // seen from below
          vec3 nd = -n;
          vec3 rr = refract(v, nd, 1.333);
          vec3 refl = reflect(v, nd);
          vec3 below = waterColor(refl, vW.y - 2.0) * 0.8;
          if (dot(rr, rr) < 1e-5) col = below;          // total internal reflection
          else {
            float c = clamp(dot(rr, n), 0.0, 1.0);
            float F = 0.02 + 0.98 * pow(1.0 - c, 5.0);
            col = mix(sky(rr) * uInt, below, F);
          }
        } else {
          col = sky(reflect(v, n)) * 0.3;
        }
        gl_FragColor = vec4(waterFog(col, vW), 1.0);
      }`,
    side: THREE.DoubleSide, depthWrite: true,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size, 1, 1), m);
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = y;
  mesh.frustumCulled = false;
  mesh.userData.u = uniforms;
  return mesh;
}

// Bubbles as camera-facing impostors. Each bubble: spawn time, start, initial velocity, radius, rise speed.
// spawn(i, r) -> { t0, p: [x,y,z], v: [vx,vy,vz], radius, rise, life }
export function bubbles(count, spawn, { seed = 5, light = [0.7, 0.85, 1.0], bright = 1 } = {}) {
  const r = rng(seed);
  const base = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index; g.attributes.position = base.attributes.position; g.attributes.uv = base.attributes.uv;
  const a0 = new Float32Array(count * 4), a1 = new Float32Array(count * 4), a2 = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const b = spawn(i, r);
    a0.set([b.p[0], b.p[1], b.p[2], b.t0], i * 4);
    a1.set([b.v[0], b.v[1], b.v[2], b.radius], i * 4);
    a2.set([b.rise, b.life ?? 30, r() * 100, b.drag ?? 2.5], i * 4);
  }
  g.setAttribute('a0', new THREE.InstancedBufferAttribute(a0, 4));
  g.setAttribute('a1', new THREE.InstancedBufferAttribute(a1, 4));
  g.setAttribute('a2', new THREE.InstancedBufferAttribute(a2, 4));
  g.instanceCount = count;
  const uniforms = { ...U, uLightC: { value: new THREE.Color(...light) }, uBright: { value: bright } };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_GLSL + /* glsl */`
      attribute vec4 a0, a1, a2;
      varying vec2 vUv; varying float vAlive; varying vec3 vW;
      void main(){
        vUv = uv;
        float age = uTime - a0.w;
        vAlive = step(0.0, age) * (1.0 - step(a2.y, age));
        age = max(age, 0.0);
        float k = a2.w;
        vec3 p = a0.xyz + a1.xyz * (1.0 - exp(-k * age)) / k;
        float rise = a2.x * (1.0 - exp(-age * 3.0));
        p.y += a2.x * age - a2.x * (1.0 - exp(-age * 3.0)) / 3.0;
        p.x += sin(age * 9.0 + a2.z) * a1.w * 0.6;
        p.z += cos(age * 7.0 + a2.z * 1.3) * a1.w * 0.6;
        // bubbles grow slightly as they rise
        float rad = a1.w * (1.0 + 0.03 * age);
        vec3 toCam = normalize(cameraPosition - p);
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
        vec3 up = cross(toCam, right);
        // slightly squashed, wobbling ellipsoids
        float sq = 1.0 - 0.18 * smoothstep(0.004, 0.02, a1.w) * (0.6 + 0.4 * sin(age * 20.0 + a2.z));
        vec3 P = p + (right * (uv.x - 0.5) / sq + up * (uv.y - 0.5) * sq) * rad * 2.0;
        vW = P;
        gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0) * vAlive;
      }`,
    fragmentShader: WATER_GLSL + /* glsl */`
      uniform vec3 uLightC; uniform float uBright;
      varying vec2 vUv; varying float vAlive; varying vec3 vW;
      void main(){
        if (vAlive < 0.5) discard;
        vec2 c = (vUv - 0.5) * 2.0; float r = length(c);
        if (r > 1.0) discard;
        float rim = pow(r, 6.0) * 1.3 + smoothstep(0.86, 1.0, r) * 0.8;
        float spec = exp(-pow(length(c - vec2(-0.35, 0.45)) / 0.16, 2.0)) * 1.6;
        float inner = smoothstep(0.75, 0.2, length(c - vec2(0.25, -0.35))) * 0.05;
        float a = clamp(rim + spec + inner, 0.0, 1.0) * (1.0 - smoothstep(0.96, 1.0, r));
        float depth = max(0.0, uSurfaceY - vW.y);
        vec3 col = uLightC * (rim + spec * 1.5) * uBright * exp(-depth * uDepthK * 0.7);
        col = waterFog(col, vW);
        gl_FragColor = vec4(col, a);
      }`,
    transparent: true, depthWrite: false,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.userData.u = uniforms;
  return mesh;
}

// An expanding acoustic wavefront: a thin shell that only glows at grazing angles (like a pressure front refracting light).
export function pulseShell({ color = [0.55, 0.85, 1.0], segments = 96 } = {}) {
  const uniforms = { ...U, uR: { value: 1 }, uI: { value: 0 }, uCol: { value: new THREE.Color(...color) }, uSeed: { value: 0 } };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec3 vN; varying vec3 vW; uniform float uR; void main(){ vec4 w = modelMatrix*vec4(position*uR,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: WATER_GLSL + NOISE + /* glsl */`
      uniform float uI, uR, uSeed; uniform vec3 uCol; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 v = normalize(cameraPosition - vW);
        float f = 1.0 - abs(dot(normalize(vN), v));
        float rim = pow(f, 3.0) * 0.55 + pow(f, 1.2) * 0.08;
        float n = 0.7 + 0.5 * snoise(vN * 4.0 + vec3(uSeed, uR * 0.05, 0.0));
        float d = length(cameraPosition - vW);
        float a = rim * n * uI * exp(-uDensity * d * 0.9);
        gl_FragColor = vec4(uCol * a, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, segments, segments / 2), m);
  mesh.frustumCulled = false;
  mesh.userData.u = uniforms;
  return mesh;
}

// Set the shared water look in one call
export function setWater({ color, density, abs, surfaceY, depthK, up, down, sun, sunGlow } = {}) {
  if (color) U.uWater.value.setRGB(...color);
  if (density != null) U.uDensity.value = density;
  if (abs) U.uAbs.value.set(...abs);
  if (surfaceY != null) U.uSurfaceY.value = surfaceY;
  if (depthK != null) U.uDepthK.value = depthK;
  if (up != null) U.uUp.value = up;
  if (down != null) U.uDown.value = down;
  if (sun) U.uSun.value.set(...sun).normalize();
  if (sunGlow != null) U.uSunGlow.value = sunGlow;
}
