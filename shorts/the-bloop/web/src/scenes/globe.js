// SCENE 2b: the globe. Pull back from the hydrophone to space: wavefronts spread across the Pacific from the far
// south and reach NOAA's equatorial array (mooring positions from NOAA PMEL's deployment map) more than 5,000 km away.
// The origin is marked as unknown here: the iceberg explanation is revealed in scene 4.
import * as THREE from 'three';
import { cam, place, kf, range, smooth, easeOut, easeInOut, lerp, clamp, rng } from '../lib/anim.js';

const D2R = Math.PI / 180;
// matches three's SphereGeometry UV layout (u = 0 at longitude -180)
export function ll(lat, lon, r = 1) {
  const phi = (lon + 180) * D2R, th = lat * D2R;
  return new THREE.Vector3(-Math.cos(phi) * Math.cos(th) * r, Math.sin(th) * r, Math.sin(phi) * Math.cos(th) * r);
}
// NOAA PMEL eastern equatorial Pacific hydrophone array (deployment map)
export const ARRAY = [[12, -95], [8, -95], [0, -95], [-8, -95], [8, -110], [0, -110], [-8, -110]];
// NOAA: the iceberg(s) "most likely were between Bransfield Straits and the Ross Sea, or possibly at Cape Adare"
export const SOURCE_ARC = [[-62.8, -58], [-65.5, -66], [-68.5, -76], [-70.5, -90], [-72, -104], [-73.5, -118], [-74.5, -134], [-75.5, -152], [-76.5, -170], [-71.3, 170.2]];

function arcSamples(n = 48) {
  const pts = SOURCE_ARC.map(([a, b]) => ll(a, b));
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1) * (pts.length - 1), k = Math.floor(Math.min(f, pts.length - 1.001)), u = f - k;
    out.push(new THREE.Vector3().copy(pts[k]).lerp(pts[k + 1], u).normalize());
  }
  return out;
}

export function buildGlobe({ assets }) {
  const scene = new THREE.Scene();
  const SUN = ll(6, -35).normalize();
  const arc = arcSamples();
  const arrC = ll(0, -102).normalize();
  const srcC = ll(-72, -100).normalize();
  const uniforms = {
    tEarth: { value: assets.earth }, tLand: { value: assets.land }, uSun: { value: SUN },
    uFront: { value: 0 }, uArc: { value: arc }, uRingI: { value: 1 },
    uA: { value: srcC }, uB: { value: arrC }, uLine: { value: 0 }, uTime: { value: 0 },
  };
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 256, 160), new THREE.ShaderMaterial({
    uniforms,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vN = normalize(position); vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      uniform sampler2D tEarth, tLand; uniform vec3 uSun, uArc[48], uA, uB; uniform float uFront, uRingI, uLine, uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      float gc(vec3 a, vec3 b){ return acos(clamp(dot(a, b), -1.0, 1.0)); }
      void main(){
        vec3 n = normalize(vN);
        vec3 col = texture2D(tEarth, vUv).rgb;
        float land = texture2D(tLand, vUv).r;
        float d = max(dot(n, uSun), 0.0);
        float term = smoothstep(-0.12, 0.25, dot(n, uSun));
        vec3 v = normalize(cameraPosition - vW);
        vec3 lit = col * (0.035 + 1.35 * d) * mix(0.25, 1.0, term);
        // sun glint on the sea
        vec3 h = normalize(uSun + v);
        lit += vec3(1.0, 0.95, 0.85) * pow(max(dot(n, h), 0.0), 90.0) * 0.55 * (1.0 - land) * term;
        // night side: a faint blue so the planet never goes fully black
        lit += col * vec3(0.05, 0.09, 0.16) * (1.0 - term) * 0.6;
        // distance from the source region (min over samples along the Antarctic coast)
        float ds = 10.0;
        for (int i = 0; i < 48; i++) ds = min(ds, gc(n, uArc[i]));
        // wavefronts: the leading front plus trailing echoes, on the ocean only
        float sea = 1.0 - smoothstep(0.3, 0.6, land);
        float rings = 0.0;
        for (int k = 0; k < 4; k++) {
          float r = uFront - float(k) * 0.085;
          if (r <= 0.0) continue;
          float x = (ds - r) / (0.0035 + 0.003 * float(k));
          rings += exp(-x * x) * (1.0 - float(k) * 0.24);
        }
        float inside = smoothstep(uFront, uFront - 0.05, ds) * exp(-(uFront - ds) * 3.0) * step(0.001, uFront);
        vec3 wave = vec3(0.45, 0.85, 1.0) * (rings * 1.1 + inside * 0.16) * sea * uRingI;
        // the origin: a red band along the coast
        float org = exp(-pow(ds / 0.012, 2.0)) * (0.7 + 0.3 * sin(uTime * 6.0));
        wave += vec3(1.0, 0.18, 0.1) * org * 1.6 * uRingI;
        // dashed great-circle line from origin to the array
        vec3 ax = normalize(cross(uA, uB));
        float off = abs(asin(clamp(dot(n, ax), -1.0, 1.0)));
        float ta = gc(n, uA), tb = gc(n, uB), tab = gc(uA, uB);
        float along = step(ta + tb, tab + 0.002);
        float dash = step(0.5, fract(ta / 0.035 - uTime * 0.8));
        float lineK = exp(-pow(off / 0.0022, 2.0)) * along * dash * step(ta, uLine * tab);
        wave += vec3(1.0, 0.95, 0.8) * lineK * 1.2;
        gl_FragColor = vec4(lit + wave, 1.0);
      }`,
  }));
  scene.add(earth);
  // atmosphere rim
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(1.03, 128, 80), new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN } },
    vertexShader: `varying vec3 vN; varying vec3 vW; void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 v = normalize(cameraPosition - vW); float f = 1.0 - abs(dot(vN, v));
        float lit = smoothstep(-0.3, 0.6, dot(vN, uSun));
        vec3 c = vec3(0.25, 0.55, 1.0) * pow(f, 3.0) * (0.15 + 1.6 * lit);
        gl_FragColor = vec4(c, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide,
  }));
  scene.add(atmo);
  const atmoF = new THREE.Mesh(new THREE.SphereGeometry(1.004, 128, 80), new THREE.ShaderMaterial({
    uniforms: { uSun: { value: SUN } },
    vertexShader: atmo.material.vertexShader,
    fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 v = normalize(cameraPosition - vW); float f = 1.0 - max(dot(vN, v), 0.0);
        float lit = smoothstep(-0.2, 0.5, dot(vN, uSun));
        gl_FragColor = vec4(vec3(0.3, 0.6, 1.0) * pow(f, 2.5) * 0.9 * lit, 1.0); }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(atmoF);
  // stars
  const r = rng(91), sp = [];
  for (let i = 0; i < 4000; i++) {
    const v = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize().multiplyScalar(80);
    sp.push(v.x, v.y, v.z);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x9fb4d0, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.7 })));
  // the hydrophones: glowing markers (round, additive) that flash when the front reaches them
  const mpos = [], mflash = [];
  const marks = ARRAY.map(([a, b]) => {
    const p = ll(a, b, 1.003);
    mpos.push(p.x, p.y, p.z); mflash.push(0);
    return { p, d: Math.min(...arc.map(q => Math.acos(Math.min(1, p.clone().normalize().dot(q))))) };
  });
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.Float32BufferAttribute(mpos, 3));
  mg.setAttribute('aFlash', new THREE.Float32BufferAttribute(mflash, 1));
  const markU = { uPix: { value: 1 } };
  const markPts = new THREE.Points(mg, new THREE.ShaderMaterial({
    uniforms: markU,
    vertexShader: `attribute float aFlash; uniform float uPix; varying float vF;
      void main(){ vF = aFlash; vec4 mv = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
        gl_PointSize = (0.018 + 0.05 * aFlash) * uPix / -mv.z; }`,
    fragmentShader: `varying float vF; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0) discard;
      float core = smoothstep(0.32, 0.18, r); float glow = pow(1.0 - r, 2.5);
      vec3 c = vec3(1.0, 0.98, 0.9) * core * 2.2 + vec3(0.45, 0.85, 1.0) * glow * (0.8 + 2.5 * vF);
      gl_FragColor = vec4(c, 1.0); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  markPts.frustumCulled = false;
  scene.add(markPts);
  const camera = cam(36, 0.01, 200);
  const toScreen = (v) => { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * 1080, y: (1 - p.y) / 2 * 1920, front: p.z < 1 }; };
  const maxD = Math.max(...marks.map(m => m.d));

  return {
    scene, camera,
    update(lt, ctx) {
      const T = ctx.dur;
      // camera: from just above the array, pull back to frame the eastern Pacific from the equator to Antarctica
      const k = easeInOut(range(lt, 0.0, 1.3));
      const lat = lerp(-2, -38, k) - lt * 0.6, lon = lerp(-104, -98, k) + lt * 1.0;
      const dist = lerp(1.18, 3.55, easeOut(range(lt, 0.0, 1.4))) + lt * 0.04;
      const target = ll(lat, lon).normalize();
      const pos = target.clone().multiplyScalar(dist);
      // look a little south of the target so the array sits high in frame
      const north = new THREE.Vector3(0, 1, 0);
      camera.up.copy(north.clone().addScaledVector(target, -north.dot(target)).normalize());
      camera.position.copy(pos);
      camera.lookAt(target.clone().multiplyScalar(lerp(0.85, 0.0, k)));
      camera.updateMatrixWorld(true);
      uniforms.uTime.value = ctx.t;
      // the front: starts as the camera settles, reaches the farthest hydrophone ~1.4 s later
      const fk = range(lt, 0.55, 0.55 + Math.min(1.9, T * 0.55));
      uniforms.uFront.value = fk * (maxD + 0.25);
      uniforms.uLine.value = easeOut(range(lt, 1.2, 2.0));
      markU.uPix.value = camera.projectionMatrix.elements[5] * 960;
      marks.forEach((m, i) => {
        const hit = uniforms.uFront.value - m.d;
        mg.attributes.aFlash.array[i] = hit > 0 ? Math.exp(-hit * 14) : 0;
      });
      mg.attributes.aFlash.needsUpdate = true;
      // labels
      const s0 = toScreen(ll(0, -102.5, 1.01));
      const aIn = smooth(range(lt, 1.0, 1.4)) * (1 - range(lt, T, T + 0.3));
      ctx.ov.pin('arr', { x: s0.x, y: s0.y, text: 'NOAA hydrophones', sub: 'real array, 1997', a: aIn, side: 'right', color: '#7fdcff', dx: 70, dy: -90 });
      const s1 = toScreen(ll(-68.5, -92, 1.01));
      ctx.ov.pin('org', { x: s1.x, y: s1.y, text: 'Origin?', sub: 'far South Pacific', a: smooth(range(lt, 0.6, 1.0)) * (1 - range(lt, T, T + 0.3)), side: 'right', color: '#ff5a4a', dx: 70, dy: -110 });
      const s2 = toScreen(ll(-36, -103, 1.01));
      ctx.ov.pin('dist', { x: s2.x, y: s2.y, text: 'over 5,000 km', sub: '3,100+ miles (NOAA)', a: smooth(range(lt, 1.5, 1.9)) * (1 - range(lt, T, T + 0.3)), side: 'right', color: '#ffe9b0', dx: 90, dy: 0 });
      return { fx: { exposure: 1.1, bloom: 0.7, bloomThreshold: 0.75, bloomRadius: 0.5, vignette: 0.5, grain: 0.03, chroma: 0.0012, contrast: 1.06, lift: [0, 0.002, 0.006] } };
    },
  };
}

let _glow = null;
function glowTex() {
  if (_glow) return _glow;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c);
  return _glow;
}
