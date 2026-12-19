// Night atmosphere: exponential height fog (patched into every built-in material), a moonlit
// cloudy sky dome, deterministic snowfall with lens-blurred foreground flakes, and drifting mist.
import * as THREE from 'three';
import { noiseTexture } from './textures.js';

// ---------- height fog ----------
// THREE.Fog's near/far uniforms are reused: near = density, far = height falloff.
// fogColor is the colour of the fog lit by the moon.
let patched = false;
export function patchFog() {
  if (patched) return; patched = true;
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = `#ifdef USE_FOG
    varying float vFogDepth; varying vec3 vFogWorld;
  #endif`;
  C.fog_vertex = `#ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vec4 fogWP = vec4( transformed, 1.0 );
    #ifdef USE_INSTANCING
      fogWP = instanceMatrix * fogWP;
    #endif
    vFogWorld = ( modelMatrix * fogWP ).xyz;
  #endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogWorld;
    uniform float fogNear; uniform float fogFar;
    float heightFog( vec3 camP, vec3 p ) {
      vec3 d = p - camP; float dist = length( d );
      float k = max( fogFar, 1e-3 );
      float dy = d.y;
      float base = fogNear * exp( - k * max( camP.y, -2.0 ) );
      float f = abs( dy ) > 1e-3 ? ( 1.0 - exp( - k * dy ) ) / ( k * dy ) : 1.0;
      return 1.0 - exp( - dist * base * f );
    }
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    float fogFactor = heightFog( cameraPosition, vFogWorld );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp( fogFactor, 0.0, 1.0 ) );
  #endif`;
}

export function makeFog(color = 0x1a2433, density = 0.035, falloff = 0.18) {
  const f = new THREE.Fog(color, density, falloff);
  return f;
}

// ---------- sky ----------
export function makeSky({ top = 0x05080f, horizon = 0x243246, moonDir = [0.35, 0.42, -0.84], moonSize = 0.022,
  cloud = 0.6, stars = 0.5, glow = 0x6f86a8, dawn = 0 } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color(top) }, uHorizon: { value: new THREE.Color(horizon) },
      uGlow: { value: new THREE.Color(glow) },
      uMoon: { value: new THREE.Vector3(...moonDir).normalize() }, uMoonSize: { value: moonSize },
      uCloud: { value: cloud }, uStars: { value: stars }, uTime: { value: 0 }, uDawn: { value: dawn },
      uNoise: { value: noiseTexture() }, uFogColor: { value: new THREE.Color(0x1a2433) }, uFogAmt: { value: 0.0 },
    },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = normalize((modelMatrix*vec4(position,1.0)).xyz - cameraPosition);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 uTop, uHorizon, uGlow, uMoon, uFogColor; uniform float uMoonSize, uCloud, uStars, uTime, uDawn, uFogAmt;
      uniform sampler2D uNoise; varying vec3 vDir;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main(){
        vec3 d = normalize(vDir);
        float y = max(d.y, -0.05);
        vec3 c = mix(uHorizon, uTop, pow(smoothstep(-0.02, 0.65, y), 0.7));
        c += vec3(0.9,0.55,0.45) * uDawn * pow(1.0 - smoothstep(0.0, 0.35, y), 2.0) * 0.35;
        float md = dot(d, uMoon);
        float ang = acos(clamp(md, -1.0, 1.0));
        // stars
        vec2 sp = d.xz / (d.y + 1.2) * 340.0;
        float st = step(0.9965, h21(floor(sp))) * smoothstep(0.05, 0.4, y) * uStars;
        c += vec3(0.75, 0.8, 1.0) * st * (0.4 + 0.6 * h21(floor(sp) + 7.0));
        // clouds: two scrolling noise layers projected on a dome
        vec2 cp = d.xz / (d.y + 0.25);
        float n = texture2D(uNoise, cp * 0.18 + vec2(uTime * 0.004, 0.0)).r;
        n = n * 0.65 + texture2D(uNoise, cp * 0.55 - vec2(uTime * 0.007, uTime * 0.002)).r * 0.35;
        float cov = smoothstep(0.62 - uCloud * 0.35, 0.82, n);
        // moon disc + halo; clouds dim it and are silver-lined around it
        float hasMoon = step(0.001, uMoonSize);
        float disc = hasMoon * smoothstep(uMoonSize, uMoonSize * 0.86 - 1e-4, ang);
        vec3 moonC = vec3(1.0, 0.97, 0.9) * 6.0 * disc * (1.0 - cov * 0.92);
        float halo = (exp(-ang * 9.0) * 0.55 + exp(-ang * 2.5) * 0.12) * mix(0.25, 1.0, hasMoon);
        vec3 cloudC = mix(uHorizon * 0.55, uGlow * 0.9, halo * 1.4 + 0.08);
        c = mix(c, cloudC, cov * 0.92);
        c += uGlow * halo * (1.0 - cov * 0.5) * 0.9;
        c += moonC;
        c = mix(c, uFogColor, uFogAmt * (1.0 - smoothstep(0.0, 0.45, y)));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), mat);
  m.renderOrder = -100; m.frustumCulled = false;
  m.onBeforeRender = (r, s, cam) => { m.position.copy(cam.position); m.updateMatrixWorld(); };
  return m;
}

// ---------- snowfall ----------
// Deterministic: a flake's position is a pure function of (seed, time). Flakes live in a box that
// follows the camera; near flakes grow into soft out-of-focus discs.
export function makeSnowfall({ count = 9000, box = [24, 14, 24], speed = 0.9, size = 0.03, wind = [0.25, 0, 0.05],
  color = 0xdfe8ff, opacity = 0.85, focus = 6, blur = 1.0 } = {}) {
  const g = new THREE.BufferGeometry();
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = Math.sin(i * 12.9898) * 43758.5453, b = Math.sin(i * 78.233) * 12543.123, c = Math.sin(i * 37.719) * 3758.5453, d2 = Math.sin(i * 4.1414) * 9758.5453;
    seeds[i * 4] = a - Math.floor(a); seeds[i * 4 + 1] = b - Math.floor(b); seeds[i * 4 + 2] = c - Math.floor(c); seeds[i * 4 + 3] = d2 - Math.floor(d2);
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uSpeed: { value: speed }, uSize: { value: size },
      uWind: { value: new THREE.Vector3(...wind) }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity },
      uFocus: { value: focus }, uBlur: { value: blur }, uScale: { value: 1920 }, uCam: { value: new THREE.Vector3() },
      uLight: { value: new THREE.Color(1, 1, 1) },
    },
    vertexShader: `attribute vec4 seed; uniform float uTime, uSpeed, uSize, uFocus, uBlur, uScale; uniform vec3 uBox, uWind, uCam;
      varying float vA; varying float vSoft;
      void main(){
        float sp = uSpeed * (0.6 + seed.w * 0.8);
        vec3 p = vec3(seed.x, 1.0 - fract(seed.y + uTime * sp / uBox.y), seed.z) * uBox;
        p.xz += uWind.xz * uTime * (0.7 + seed.w * 0.6);
        p.x += sin(uTime * (0.6 + seed.z) + seed.x * 40.0) * 0.25;
        p.z += cos(uTime * (0.5 + seed.x) + seed.y * 30.0) * 0.2;
        // wrap the box around the camera
        vec3 o = uCam - uBox * 0.5;
        p = o + mod(p - o, uBox);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = -mv.z;
        float s = uSize * (0.35 + pow(seed.w, 3.0) * 1.4);
        float coc = abs(dist - uFocus) / max(dist, 0.1) * uBlur * 0.06;
        float px = s / max(dist, 0.05) * uScale * projectionMatrix[1][1] * 0.5;
        float blurPx = coc * uScale * 0.06;
        gl_PointSize = clamp(px + blurPx, 1.0, 140.0);
        vSoft = clamp(blurPx / max(px + blurPx, 1.0), 0.0, 1.0);
        vA = (px / gl_PointSize) * (px / gl_PointSize) * 1.0 + 0.15 * (1.0 - vSoft);
        vA = clamp(vA, 0.02, 1.0) * (0.45 + 0.55 * fract(seed.x * 17.0)) * smoothstep(0.05, 0.6, dist) * (1.0 - smoothstep(uBox.z * 0.42, uBox.z * 0.5, dist));
      }`,
    fragmentShader: `uniform vec3 uColor, uLight; uniform float uOpacity; varying float vA; varying float vSoft;
      void main(){
        vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0;
        float a = mix(1.0 - smoothstep(0.55, 1.0, r), (1.0 - smoothstep(0.75, 1.0, r)) * (0.55 + 0.45 * smoothstep(0.4, 0.95, r)), vSoft);
        gl_FragColor = vec4(uColor * uLight, a * vA * uOpacity);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.renderOrder = 10;
  pts.onBeforeRender = (r, s, cam) => {
    mat.uniforms.uCam.value.copy(cam.position);
    mat.uniforms.uScale.value = r.getDrawingBufferSize(_v2).y;
  };
  pts.userData.set = (t) => { mat.uniforms.uTime.value = t; };
  return pts;
}
const _v2 = new THREE.Vector2();

// ---------- drifting mist ----------
// Large soft planes with scrolling noise. Depth-fade is approximated by fading where they cross the ground.
export function makeMist({ width = 30, depth = 30, height = 0.0, layers = 4, color = 0x9db0c8, opacity = 0.22, y0 = 0.2, spacing = 0.45, scale = 0.08 } = {}) {
  const group = new THREE.Group();
  const mats = [];
  for (let i = 0; i < layers; i++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uNoise: { value: noiseTexture() }, uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity }, uSeed: { value: i * 7.31 }, uScale: { value: scale } },
      vertexShader: `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uColor; uniform float uOpacity, uTime, uSeed, uScale; varying vec3 vW; varying vec2 vUv;
        void main(){
          vec2 p = vW.xz * uScale + vec2(uTime * 0.012 + uSeed, uTime * 0.004);
          float n = texture2D(uNoise, p).r * 0.6 + texture2D(uNoise, p * 2.7 - vec2(uTime * 0.01, 0.0)).r * 0.4;
          float a = smoothstep(0.38, 0.8, n);
          float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
          float camFade = smoothstep(0.6, 3.5, distance(cameraPosition, vW));
          gl_FragColor = vec4(uColor, a * edge * uOpacity * camFade);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.y = y0 + height + i * spacing;
    m.renderOrder = 5;
    group.add(m);
  }
  group.userData.set = (t) => mats.forEach((m) => (m.uniforms.uTime.value = t));
  group.userData.mats = mats;
  return group;
}

// vertical fog banks: billboards facing the camera, for depth in long views
export function makeFogBanks(positions, { color = 0x7f93ad, opacity = 0.35, size = [14, 6] } = {}) {
  const group = new THREE.Group();
  const mats = [];
  positions.forEach((p, i) => {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uNoise: { value: noiseTexture() }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uSeed: { value: i * 3.7 } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform sampler2D uNoise; uniform vec3 uColor; uniform float uOpacity, uTime, uSeed; varying vec2 vUv; varying vec3 vW;
        void main(){
          vec2 p = vUv * vec2(1.2, 0.5) + vec2(uTime * 0.01 + uSeed, 0.0);
          float n = texture2D(uNoise, p).r * 0.7 + texture2D(uNoise, p * 3.1 + uSeed).g * 0.3;
          float a = smoothstep(0.3, 0.75, n) * smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x) * smoothstep(1.0, 0.35, vUv.y) * smoothstep(0.0, 0.08, vUv.y);
          float camFade = smoothstep(1.0, 5.0, distance(cameraPosition, vW));
          gl_FragColor = vec4(uColor, a * uOpacity * camFade);
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, fog: false,
    });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), mat);
    m.position.set(p[0], p[1] + size[1] / 2, p[2]);
    m.renderOrder = 4;
    m.onBeforeRender = (r, s, cam) => { m.quaternion.copy(cam.quaternion); m.updateMatrixWorld(); };
    group.add(m);
  });
  group.userData.set = (t) => mats.forEach((m) => (m.uniforms.uTime.value = t));
  return group;
}
