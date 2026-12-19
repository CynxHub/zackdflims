// Atmosphere: volumetric-looking light shafts, drifting dust, fog banks, the night sky.
import * as THREE from 'three';
import { rng } from '../core/util.js';
import { glowSprite } from './textures.js';

const NOISE = /* glsl */`
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * n2(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

/** a soft beam of light (torch, window, lamp): an open cone, brightest along its axis, fading with distance */
export function beam({ length = 3, r0 = 0.03, r1 = 0.6, color = 0xffe8c0, intensity = 0.25, noise = 1 } = {}) {
  const geo = new THREE.CylinderGeometry(r0, r1, length, 48, 24, true);
  geo.translate(0, -length / 2, 0);
  geo.rotateX(-Math.PI / 2); // apex at the origin, opening along +Z (aim it with lookAt)
  const mat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uInt: { value: intensity }, uLen: { value: length }, uTime: { value: 0 }, uNoise: { value: noise } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying float vZ; varying vec3 vP;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vZ = position.z; vP = position; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: NOISE + `uniform vec3 uColor; uniform float uInt, uLen, uTime, uNoise; varying vec3 vN; varying vec3 vV; varying float vZ; varying vec3 vP;
      void main(){
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float along = clamp(vZ / uLen, 0.0, 1.0);
        float fall = pow(1.0 - along, 1.7) * smoothstep(0.0, 0.06, along);
        float motes = mix(1.0, 0.65 + 0.7 * fbm(vec2(atan(vP.y, vP.x) * 2.0, vZ * 2.5 - uTime * 0.15) + uTime * 0.03), uNoise);
        gl_FragColor = vec4(uColor * uInt * edge * fall * motes, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 10; m.frustumCulled = false;
  m.userData.update = t => { mat.uniforms.uTime.value = t; };
  m.userData.mat = mat;
  return m;
}

/** dust motes drifting in a box; lit only where a beam or lamp would catch them (brightness given) */
export function dust({ count = 400, size = [3, 2.4, 3], center = [0, 1.2, 0], color = 0xffe6c0, brightness = 0.5, pointSize = 0.012, seed = 3 } = {}) {
  const R = rng(seed), pos = new Float32Array(count * 3), ph = new Float32Array(count);
  for (let i = 0; i < count; i++) { for (let a = 0; a < 3; a++) pos[i * 3 + a] = center[a] + (R() - 0.5) * size[a]; ph[i] = R() * 100; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('phase', new THREE.BufferAttribute(ph, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uB: { value: brightness }, uSize: { value: pointSize }, uScale: { value: 1000 }, uMap: { value: glowSprite() } },
    vertexShader: `attribute float phase; uniform float uTime, uSize, uScale; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uTime*0.13+phase)*0.08, sin(uTime*0.09+phase*1.7)*0.06 - mod(uTime*0.01+phase, 1.0)*0.05, cos(uTime*0.11+phase*0.7)*0.08);
        vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = uSize * uScale / -mv.z; vA = 0.5 + 0.5 * sin(uTime * 0.7 + phase * 3.0); }`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uB; varying float vA;
      void main(){ float a = texture2D(uMap, gl_PointCoord).r; gl_FragColor = vec4(uColor * a * uB * vA, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 11;
  pts.userData.update = (t, scale = 1) => { mat.uniforms.uTime.value = t; mat.uniforms.uScale.value = 1000 * scale; };
  pts.userData.mat = mat;
  return pts;
}

/** a fog bank: a big camera-facing-ish plane with drifting noise */
export function fogSheet({ w = 30, h = 6, color = 0x8a9ab0, opacity = 0.25, speed = 0.04, scale = 0.25, seed = 0 } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uOp: { value: opacity }, uSpeed: { value: speed }, uScale: { value: scale }, uSeed: { value: seed } },
    vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: NOISE + `uniform float uTime, uOp, uSpeed, uScale, uSeed; uniform vec3 uColor; varying vec2 vUv; varying vec3 vW;
      void main(){
        float n = fbm(vW.xz * uScale + vec2(uTime * uSpeed, uSeed) + vec2(0.0, vW.y * 0.3));
        float v = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
        float e = smoothstep(0.0, 0.15, vUv.x) * smoothstep(1.0, 0.85, vUv.x);
        gl_FragColor = vec4(uColor, uOp * v * e * smoothstep(0.3, 0.8, n));
      }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.renderOrder = 5;
  m.userData.update = t => { mat.uniforms.uTime.value = t; };
  return m;
}

/** night sky: graded dome, a hazy moon behind moving cloud, faint stars */
export function nightSky({ moonDir = [-0.35, 0.42, -0.84], moon = 1.0 } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMoon: { value: new THREE.Vector3(...moonDir).normalize() }, uMoonI: { value: moon } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: NOISE + `uniform float uTime, uMoonI; uniform vec3 uMoon; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD); float y = max(d.y, 0.0);
        vec3 col = mix(vec3(0.05, 0.065, 0.09), vec3(0.008, 0.012, 0.024), pow(y, 0.45));
        // sodium glow of the city on the horizon
        col += vec3(0.09, 0.05, 0.02) * exp(-y * 9.0);
        float md = dot(d, uMoon);
        vec2 cuv = d.xz / (0.25 + d.y) * 1.3;
        float cl = fbm(cuv * 1.6 + vec2(uTime * 0.012, 0.0));
        float clouds = smoothstep(0.42, 0.78, cl);
        float halo = pow(max(md, 0.0), 400.0) * 0.5 + pow(max(md, 0.0), 30.0) * 0.06;
        float disc = smoothstep(0.99975, 0.99985, md);
        vec3 moonC = vec3(0.75, 0.82, 0.95) * uMoonI;
        col += moonC * halo * (1.0 - clouds * 0.6);
        col += moonC * 1.6 * disc * (1.0 - clouds * 0.85);
        col = mix(col, vec3(0.035, 0.04, 0.05) + moonC * halo * 0.6, clouds * 0.75 * smoothstep(0.0, 0.2, y));
        float st = step(0.9985, h21(floor(d.xz / (d.y + 0.3) * 260.0))) * (1.0 - clouds) * smoothstep(0.1, 0.5, y);
        col += vec3(0.6) * st * 0.5;
        gl_FragColor = vec4(col, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = -1;
  m.userData.update = t => { mat.uniforms.uTime.value = t; };
  return m;
}

/** a glow sprite (lamp halos, street light) */
export function halo(color = 0xffb060, size = 1, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity }));
  s.scale.set(size, size, 1); s.renderOrder = 12;
  return s;
}
