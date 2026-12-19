// Materials: PBR materials over the procedural textures, plus shader patches for
// snow settling on upward-facing surfaces and moonlit glints in fresh snow.
import * as THREE from 'three';
import * as T from './textures.js';

// shared per-frame uniforms (updated by the renderer)
export const GLOBAL = {
  sparkDir: { value: new THREE.Vector3(0, 1, 0) }, // moon direction in view space
  sparkColor: { value: new THREE.Color(0.6, 0.7, 0.9) },
  time: { value: 0 },
};

const NOISE_GLSL = `
float snH(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float snN(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(snH(i+vec3(0,0,0)), snH(i+vec3(1,0,0)), f.x), mix(snH(i+vec3(0,1,0)), snH(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(snH(i+vec3(0,0,1)), snH(i+vec3(1,0,1)), f.x), mix(snH(i+vec3(0,1,1)), snH(i+vec3(1,1,1)), f.x), f.y), f.z); }
`;

// patch(mat, { snow: 0..1, sparkle: 0..1, worldUV: scale })
export function patch(mat, opt = {}) {
  const snow = opt.snow || 0, sparkle = opt.sparkle || 0, worldUV = opt.worldUV || 0;
  const snowLo = opt.snowLo ?? 0.55, snowHi = opt.snowHi ?? 0.8;
  if (!snow && !sparkle && !worldUV) return mat;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSnow = { value: snow };
    sh.uniforms.uSparkle = { value: sparkle };
    sh.uniforms.uSparkDir = GLOBAL.sparkDir;
    sh.uniforms.uSparkColor = GLOBAL.sparkColor;
    sh.uniforms.uWorldUV = { value: worldUV };
    mat.userData.shader = sh;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnW; varying vec3 vSnN;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 snWP = vec4(transformed, 1.0);
        vec3 snObjN = objectNormal;
        #ifdef USE_INSTANCING
          snWP = instanceMatrix * snWP; snObjN = mat3(instanceMatrix) * snObjN;
        #endif
        snWP = modelMatrix * snWP;
        vSnW = snWP.xyz; vSnN = normalize(mat3(modelMatrix) * snObjN);`);
    let fs = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vSnW; varying vec3 vSnN; uniform float uSnow, uSparkle, uWorldUV; uniform vec3 uSparkDir, uSparkColor;
        ${NOISE_GLSL}`);
    if (worldUV) {
      // ground: sample map/normal in world XZ so prints and terrain share one continuous surface
      fs = fs.replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D(map, vSnW.xz * uWorldUV);
          diffuseColor *= sampledDiffuseColor;
        #endif`).replace('#include <normal_fragment_maps>', `
        #ifdef USE_NORMALMAP_TANGENTSPACE
          vec3 mapN = texture2D(normalMap, vSnW.xz * uWorldUV).xyz * 2.0 - 1.0;
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);
        #else
          #include <normal_fragment_maps>
        #endif`);
    }
    if (snow) {
      fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
        float snCover = smoothstep(${snowLo.toFixed(3)}, ${snowHi.toFixed(3)}, vSnN.y + (snN(vSnW * 6.0) - 0.5) * 0.35) * uSnow;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.89, 0.95), snCover);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.8, snCover);`);
    }
    if (sparkle) {
      fs = fs.replace('#include <opaque_fragment>', `
        {
          float dv = length(vViewPosition);
          float freq = 240.0 / max(1.0, dv * 0.6);
          vec3 q = vSnW * freq;
          vec3 cell = floor(q);
          float h = snH(cell);
          vec3 jit = vec3(snH(cell + 3.1), snH(cell + 7.7), snH(cell + 1.3)) - 0.5;
          float dot0 = length(fract(q) - 0.5 - jit * 0.5);
          vec3 V = normalize(vViewPosition);
          vec3 r = reflect(-V, normalize(normal + jit * 1.6));
          float g = step(0.86, h) * smoothstep(0.12, 0.02, dot0) * pow(max(dot(r, uSparkDir), 0.0), 40.0);
          float fade = 1.0 - smoothstep(4.0, 18.0, dv);
          outgoingLight += uSparkColor * g * uSparkle * fade * 2.2;
        }
        #include <opaque_fragment>`);
    }
    sh.fragmentShader = fs;
  };
  mat.customProgramCacheKey = () => `p${snow ? 1 : 0}${sparkle ? 1 : 0}${worldUV ? 1 : 0}${snowLo}${snowHi}`;
  return mat;
}

const M = new Map();
function once(key, make) { if (!M.has(key)) M.set(key, make()); return M.get(key); }

export const mats = {
  snowGround: () => once('snowGround', () => {
    const s = T.snowTextures();
    const m = new THREE.MeshStandardMaterial({ color: 0xe9eef8, map: s.map, normalMap: s.normal, normalScale: new THREE.Vector2(0.55, 0.55), roughness: 0.82, metalness: 0 });
    return patch(m, { sparkle: 1, worldUV: 0.35 });
  }),
  snowCap: () => once('snowCap', () => {
    const s = T.snowTextures();
    const m = new THREE.MeshStandardMaterial({ color: 0xeaf0fa, map: s.map, normalMap: s.normal, normalScale: new THREE.Vector2(0.4, 0.4), roughness: 0.85 });
    return patch(m, { sparkle: 0.7, worldUV: 0.5 });
  }),
  plaster: (seed = 1, tint) => once('plaster' + seed + tint, () => {
    const t = T.plasterTextures(tint || [0.84, 0.81, 0.74], seed);
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.93 });
    return patch(m, { snow: 1, snowLo: 0.75, snowHi: 0.92 });
  }),
  stone: (seed = 2, red = 0.5) => once('stone' + seed + red, () => {
    const t = T.stoneTextures(seed, red);
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.9 });
    return patch(m, { snow: 1, snowLo: 0.6, snowHi: 0.85 });
  }),
  wood: (seed = 3, base) => once('wood' + seed + base, () => {
    const t = T.woodTextures(seed, base || [0.3, 0.2, 0.13]);
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughness: 0.78 });
    return patch(m, { snow: 1, snowLo: 0.6, snowHi: 0.85 });
  }),
  thatch: () => once('thatch', () => {
    const t = T.thatchTextures();
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.95 });
    return patch(m, { snow: 1, snowLo: 0.3, snowHi: 0.6 });
  }),
  slate: () => once('slate', () => new THREE.MeshStandardMaterial({ color: 0x2c3036, roughness: 0.6 })),
  iron: () => once('iron', () => patch(new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.55, metalness: 0.85 }), { snow: 1, snowLo: 0.7, snowHi: 0.9 })),
  rust: () => once('rust', () => new THREE.MeshStandardMaterial({ color: 0x3b2418, roughness: 0.7, metalness: 0.5 })),
  brass: () => once('brass', () => new THREE.MeshStandardMaterial({ color: 0x8a6a32, roughness: 0.35, metalness: 1 })),
  glassDark: () => once('glassDark', () => new THREE.MeshPhysicalMaterial({ color: 0x0b0f16, roughness: 0.05, metalness: 0, clearcoat: 1 })),
  bark: () => once('bark', () => {
    const t = T.barkTextures();
    const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughness: 0.95 });
    return patch(m, { snow: 1, snowLo: 0.45, snowHi: 0.75 });
  }),
  black: () => once('black', () => new THREE.MeshBasicMaterial({ color: 0x000000 })),
  candleWax: () => once('wax', () => new THREE.MeshPhysicalMaterial({ color: 0xe8dcc0, roughness: 0.45, transmission: 0, sheen: 0.4, sheenColor: new THREE.Color(0xffd9a0) })),
  flame: () => once('flame', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(4.0, 2.2, 0.8), toneMapped: true })),
  emberGlow: () => once('glow', () => new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.6, 0.6) })),
};

// cloth with a tint (wool coats, skirts, shawls)
export function cloth(color, kind = 'wool', rough = 0.95, snow = 0) {
  return once('cloth' + color + kind + rough + snow, () => {
    const t = T.clothTextures(kind);
    const m = new THREE.MeshStandardMaterial({ color, map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.6, 0.6), roughness: rough });
    m.map.repeat.set(kind === 'knit' ? 2 : 3, kind === 'knit' ? 2 : 3);
    return snow ? patch(m, { snow, snowLo: 0.75, snowHi: 0.95 }) : m;
  });
}

export function skin(tone = [0.78, 0.6, 0.5], seed = 5, age = 0.4) {
  return once('skin' + tone.join() + seed + age, () => {
    const t = T.skinTextures(seed, age);
    return new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(tone[0], tone[1], tone[2]), map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.35, 0.35),
      roughnessMap: t.rough, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0.55, 0.25, 0.2),
      specularIntensity: 0.55,
    });
  });
}

export function hair(color = 0x2a1e16) {
  return once('hair' + color, () => {
    const t = T.hairTextures();
    return new THREE.MeshStandardMaterial({ color, map: t.map, normalMap: t.normal, normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.55 });
  });
}

export function eye(iris) {
  return once('eye' + iris, () => new THREE.MeshPhysicalMaterial({ map: T.eyeTexture(iris), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03 }));
}

export function leather(color = 0x1e1510) {
  return once('leather' + color, () => patch(new THREE.MeshStandardMaterial({ color, roughness: 0.55 }), { snow: 0.8, snowLo: 0.7, snowHi: 0.9 }));
}
