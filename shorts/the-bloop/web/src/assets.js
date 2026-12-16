// Loads the generated assets and builds the shared environment map.
import * as THREE from 'three';

const base = new URL('../assets/', import.meta.url);

function tex(loader, name, srgb = true) {
  return new Promise((ok, fail) => loader.load(new URL(name, base).href, t => {
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    ok(t);
  }, undefined, fail));
}

// A soft underwater light probe: bright, blue-green above, black below. Used for reflections on metal and skin.
function waterEnv(renderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  const sc = new THREE.Scene();
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 vD; void main(){ float y = vD.y;
      vec3 c = mix(vec3(0.0,0.004,0.008), vec3(0.06,0.22,0.3), smoothstep(-0.2, 0.9, y));
      c += vec3(0.3,0.5,0.6) * pow(max(y,0.0), 12.0) * 0.8;
      gl_FragColor = vec4(c,1.); }`,
  });
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m));
  const rt = pm.fromScene(sc, 0.03);
  pm.dispose();
  return rt.texture;
}

export async function loadAssets(renderer) {
  const L = new THREE.TextureLoader();
  const [earth, land, spec] = await Promise.all([
    tex(L, 'earth.jpg'),
    tex(L, 'landmask.png', false),
    fetch(new URL('bloop_spec.json', base)).then(r => r.json()),
  ]);
  earth.wrapS = THREE.RepeatWrapping;
  land.wrapS = THREE.RepeatWrapping;
  return { earth, land, spec, env: waterEnv(renderer) };
}
