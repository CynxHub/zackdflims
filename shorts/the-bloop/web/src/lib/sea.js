// Above the water: a moonlit night sky and the open-ocean surface (Gerstner swell on a polar grid that is
// dense near the camera and sparse toward the horizon).
import * as THREE from 'three';
import { NOISE } from './glsl.js';

export const MOON = new THREE.Vector3(0.0, Math.sin(0.2), -Math.cos(0.2)).normalize();  // ~11.5 deg above the horizon, ahead (-z)

const SKY_GLSL = NOISE + /* glsl */`
uniform vec3 uMoon; uniform float uTime;
vec3 nightSky(vec3 d){
  float h = clamp(d.y, -0.2, 1.0);
  vec3 c = mix(vec3(0.012, 0.02, 0.036), vec3(0.001, 0.002, 0.006), smoothstep(0.0, 0.5, h));
  float m = max(dot(d, uMoon), 0.0);
  // moon: disc with faint maria, then a wide halo
  float disc = smoothstep(0.99986, 0.99992, m);
  vec3 tang = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
  vec2 mp = vec2(dot(d - uMoon, tang), dot(d - uMoon, cross(tang, uMoon))) * 90.0;
  float maria = 0.82 + 0.18 * smoothstep(-0.2, 0.4, snoise(vec3(mp * 1.8, 1.0)));
  c += vec3(2.6, 2.55, 2.4) * 9.0 * disc * maria;
  c += vec3(0.55, 0.6, 0.7) * (pow(m, 800.0) * 1.2 + pow(m, 60.0) * 0.12 + pow(m, 8.0) * 0.03);
  // clouds: a broken layer, silver where the moon lights it
  if (d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.08) * 1.6 + vec2(uTime * 0.015, 0.0);
    float cl = smoothstep(0.05, 0.65, fbm5(vec3(cp, 3.0)) * 0.9 + 0.25);
    float edge = pow(m, 40.0) * 1.3 + pow(m, 6.0) * 0.035;
    vec3 ccol = vec3(0.006, 0.008, 0.013) + vec3(0.5, 0.55, 0.65) * edge * (1.0 - cl * 0.6);
    c = mix(c, ccol, cl * smoothstep(0.0, 0.08, d.y) * 0.92);
    // stars where the sky is clear
    vec3 sd = d * 340.0; vec3 cell = floor(sd); vec3 f = fract(sd) - 0.5;
    float r = hash13(cell);
    float star = step(0.9965, r) * smoothstep(0.22, 0.0, length(f)) * (1.0 - cl);
    c += vec3(0.8, 0.85, 1.0) * star * (0.4 + 1.6 * hash13(cell + 7.0)) * smoothstep(0.03, 0.2, d.y) * (1.0 - smoothstep(0.96, 1.0, m));
  }
  return c;
}`;

export function nightSkyDome() {
  const m = new THREE.ShaderMaterial({
    uniforms: { uMoon: { value: MOON }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = (modelMatrix*vec4(position,1.)).xyz - cameraPosition; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z = gl_Position.w*0.9999; }`,
    fragmentShader: SKY_GLSL + `varying vec3 vD; void main(){ gl_FragColor = vec4(nightSky(normalize(vD)), 1.0); }`,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1500, 64, 32), m);
  mesh.frustumCulled = false; mesh.renderOrder = -100;
  mesh.onBeforeRender = (r, s, c) => mesh.position.copy(c.position);
  mesh.userData.u = m.uniforms;
  return mesh;
}

// Gerstner swell, evaluated identically in the vertex shader (displacement) and fragment shader (normals)
const WAVES = /* glsl */`
uniform float uTime;
const int NW = 7;
void waveParams(int i, out vec2 D, out float K, out float A, out float Q){
  if(i==0){ D=normalize(vec2(0.2,-1.0)); K=0.055; A=0.55; Q=0.5; }
  else if(i==1){ D=normalize(vec2(-0.5,-1.0)); K=0.09; A=0.32; Q=0.5; }
  else if(i==2){ D=normalize(vec2(0.8,-0.6)); K=0.16; A=0.17; Q=0.6; }
  else if(i==3){ D=normalize(vec2(-0.9,-0.3)); K=0.29; A=0.085; Q=0.6; }
  else if(i==4){ D=normalize(vec2(0.3,-0.9)); K=0.52; A=0.045; Q=0.7; }
  else if(i==5){ D=normalize(vec2(-0.2,1.0)); K=0.95; A=0.022; Q=0.7; }
  else { D=normalize(vec2(1.0,0.1)); K=1.7; A=0.011; Q=0.7; }
}
vec3 gerstner(vec2 p, float t, out vec3 N){
  vec3 o = vec3(p.x, 0.0, p.y); vec3 nn = vec3(0.0, 1.0, 0.0);
  for(int i=0;i<NW;i++){
    vec2 D; float K, A, Q; waveParams(i, D, K, A, Q);
    float w = sqrt(9.81 * K); float ph = K * dot(D, p) - w * t + float(i) * 1.3;
    float c = cos(ph), s = sin(ph);
    o.x += Q * A * D.x * c; o.z += Q * A * D.y * c; o.y += A * s;
    nn.x -= D.x * K * A * c; nn.z -= D.y * K * A * c; nn.y -= Q * K * A * s;
  }
  N = normalize(nn);
  return o;
}`;

export function oceanAbove({ rings = 220, seg = 300, r0 = 0.25, grow = 1.042 } = {}) {
  // polar grid, re-centred under the camera each frame (snapped so the waves don't swim)
  const pos = [], idx = [];
  let r = 0;
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = j / seg * Math.PI * 2;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
    r = i === 0 ? r0 : r * grow;
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = a + seg, d = b + seg;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const uniforms = { uTime: { value: 0 }, uMoon: { value: MOON }, uCenter: { value: new THREE.Vector2() } };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WAVES + /* glsl */`
      uniform vec2 uCenter; varying vec3 vW; varying vec2 vP;
      void main(){
        vec2 p = position.xz + uCenter;
        float fade = 1.0 - smoothstep(300.0, 1400.0, length(position.xz));   // waves flatten into the distance
        vec3 N; vec3 o = gerstner(p, uTime, N);
        o = mix(vec3(p.x, 0.0, p.y), o, fade);
        vW = o; vP = p;
        gl_Position = projectionMatrix * viewMatrix * vec4(o, 1.0);
      }`,
    fragmentShader: WAVES + SKY_GLSL.replace('uniform float uTime;', '') + /* glsl */`
      varying vec3 vW; varying vec2 vP;
      void main(){
        vec3 N; gerstner(vP, uTime, N);
        float dist = length(vW - cameraPosition);
        // capillary ripples, fading with distance
        float e = 0.08; vec3 q = vec3(vP * 1.4, uTime * 0.6);
        vec2 g = vec2(snoise(q + vec3(e,0,0)) - snoise(q - vec3(e,0,0)), snoise(q + vec3(0,e,0)) - snoise(q - vec3(0,e,0))) / (2.0*e);
        q = vec3(vP * 4.3, uTime * 1.1);
        g += 0.5 * vec2(snoise(q + vec3(e,0,0)) - snoise(q - vec3(e,0,0)), snoise(q + vec3(0,e,0)) - snoise(q - vec3(0,e,0))) / (2.0*e);
        N = normalize(N + vec3(g.x, 0.0, g.y) * 0.05 * exp(-dist * 0.02));
        vec3 v = normalize(vW - cameraPosition);
        vec3 rd = reflect(v, N); rd.y = abs(rd.y);
        float F = 0.02 + 0.98 * pow(1.0 - max(dot(-v, N), 0.0), 5.0);
        vec3 refl = nightSky(rd);
        // sparkle: sharp highlights of the moon on the facets (glitter path)
        float sp = pow(max(dot(rd, uMoon), 0.0), 2200.0) * 40.0 + pow(max(dot(rd, uMoon), 0.0), 160.0) * 0.5;
        vec3 deep = vec3(0.0010, 0.0035, 0.0060) * (0.7 + 0.6 * max(N.y, 0.0));
        vec3 col = mix(deep, refl, F) + vec3(0.9, 0.92, 1.0) * sp * F;
        // horizon haze
        float hz = smoothstep(200.0, 1400.0, dist);
        col = mix(col, nightSky(normalize(vec3(v.x, 0.004, v.z))), hz);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (rd, s, c) => { uniforms.uCenter.value.set(Math.round(c.position.x), Math.round(c.position.z)); mesh.position.set(0, 0, 0); };
  mesh.userData.u = uniforms;
  return mesh;
}
