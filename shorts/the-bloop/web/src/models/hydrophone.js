// NOAA PMEL-style autonomous hydrophone mooring (after PMEL's mooring diagram): a 41-inch syntactic-foam float
// on top, a short chain, then the autonomous hydrophone (pressure case + sensor element in a guard) clamped to the
// 3/16" jacketed mooring line, which runs down toward the acoustic release and anchor kilometres below.
import * as THREE from 'three';
import { uw } from '../lib/water.js';
import { rng } from '../lib/anim.js';

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function floatTextures() {
  const r = rng(77);
  const map = canvasTex(2048, 1024, (g, w, h) => {
    g.fillStyle = '#e09a12'; g.fillRect(0, 0, w, h);
    // foam mottling
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = r() < 0.5 ? `rgba(255,205,90,${r() * 0.12})` : `rgba(150,85,10,${r() * 0.12})`;
      g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 10, 0, Math.PI * 2); g.fill();
    }
    // scuffs and scrapes from deployments
    g.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
      let x = r() * w, y = h * (0.15 + r() * 0.7);
      g.strokeStyle = r() < 0.7 ? `rgba(70,45,20,${0.15 + r() * 0.35})` : `rgba(255,235,190,${0.2 + r() * 0.3})`;
      g.lineWidth = 1 + r() * 4;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 4; k++) { x += (r() - 0.3) * 60; y += (r() - 0.5) * 20; g.lineTo(x, y); }
      g.stroke();
    }
    // grime toward the bottom
    const gr = g.createLinearGradient(0, h * 0.55, 0, h);
    gr.addColorStop(0, 'rgba(60,40,15,0)'); gr.addColorStop(1, 'rgba(60,40,15,0.45)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    // equator seam / bumper band
    g.fillStyle = '#2a2d30'; g.fillRect(0, h * 0.488, w, h * 0.024);
    // stencil markings (two places around the sphere)
    g.font = 'bold 54px sans-serif'; g.fillStyle = 'rgba(20,20,20,0.82)'; g.textAlign = 'center';
    for (const x of [0.25, 0.75]) {
      g.fillText('DEEP WATER FLOAT', w * x, h * 0.40);
      g.font = 'bold 40px sans-serif'; g.fillText('41 IN  ·  6000 M', w * x, h * 0.445); g.font = 'bold 54px sans-serif';
    }
  });
  return map;
}

function caseDecal() {
  return canvasTex(1024, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    // a printed label band on the pressure case
    g.fillStyle = 'rgba(235,238,240,0.92)'; g.fillRect(w * 0.08, h * 0.30, w * 0.36, h * 0.40);
    g.fillStyle = '#111'; g.font = 'bold 46px sans-serif'; g.textAlign = 'left';
    g.fillText('AUTONOMOUS', w * 0.1, h * 0.43);
    g.fillText('HYDROPHONE', w * 0.1, h * 0.53);
    g.font = '32px monospace'; g.fillText('S/N 07 · 1997', w * 0.1, h * 0.63);
    g.fillStyle = '#d23'; g.fillRect(w * 0.08, h * 0.30, w * 0.36, h * 0.03);
  });
}

export function makeHydrophone({ lineDown = 160 } = {}) {
  const group = new THREE.Group();
  const yellow = uw(new THREE.MeshStandardMaterial({ map: floatTextures(), roughness: 0.62, metalness: 0, envMapIntensity: 0.5 }));
  const steel = uw(new THREE.MeshStandardMaterial({ color: 0x8d969d, roughness: 0.38, metalness: 1.0, envMapIntensity: 0.7 }));
  const galv = uw(new THREE.MeshStandardMaterial({ color: 0x7d8488, roughness: 0.55, metalness: 0.9, envMapIntensity: 1.0 }));
  const anod = uw(new THREE.MeshStandardMaterial({ color: 0x55697a, roughness: 0.42, metalness: 0.75, envMapIntensity: 0.6 }));
  const black = uw(new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.5, metalness: 0.0, envMapIntensity: 0.6 }));
  const rope = uw(new THREE.MeshStandardMaterial({ color: 0x1b1c1e, roughness: 0.7 }));

  // --- float: 41" (1.04 m) syntactic foam sphere, centre at y = 0
  const R = 0.52;
  const float = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 96), yellow);
  group.add(float);
  const band = new THREE.Mesh(new THREE.TorusGeometry(R + 0.004, 0.018, 16, 160), black);
  band.rotation.x = Math.PI / 2; group.add(band);
  // through-rod with padeyes top and bottom
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 2 * R + 0.16, 24), steel);
  group.add(rod);
  for (const s of [1, -1]) {
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 40), steel);
    plate.position.y = s * (R - 0.005); group.add(plate);
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 14, 40), steel);
    eye.position.y = s * (R + 0.11); group.add(eye);
    const web = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.025), steel);
    web.position.y = s * (R + 0.05); group.add(web);
  }
  // shackle + chain below the float
  let y = -(R + 0.16);
  const shackle = new THREE.Group();
  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 12, 40, Math.PI * 1.25), galv);
  bow.rotation.z = Math.PI + Math.PI * 0.125 * -1; shackle.add(bow);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.13, 14), galv);
  pin.rotation.z = Math.PI / 2; pin.position.y = 0.02; shackle.add(pin);
  shackle.position.y = y; group.add(shackle);
  y -= 0.07;
  const linkGeo = new THREE.TorusGeometry(0.035, 0.011, 12, 32);
  for (let i = 0; i < 9; i++) {
    const l = new THREE.Mesh(linkGeo, galv);
    l.scale.set(0.7, 1.35, 1);
    l.position.y = y - i * 0.068;
    l.rotation.y = i % 2 ? Math.PI / 2 : 0;
    l.rotation.z = Math.sin(i * 1.7) * 0.06;
    group.add(l);
  }
  y -= 9 * 0.068 + 0.05;
  const topOfLine = y;

  // --- the mooring line (vibrates: "strumming" when the wave passes)
  const strum = { uStrum: { value: 0 }, uStrumT: { value: 0 } };
  const lineLen = lineDown;
  const lineGeo = new THREE.CylinderGeometry(0.0065, 0.0065, lineLen, 10, 600, true);
  lineGeo.translate(0, -lineLen / 2, 0);
  const lineMat = uw(new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.65 }), {
    key: 'line', extra: {
      uniforms: strum,
      vertexHead: 'uniform float uStrum, uStrumT;',
      vertexBegin: `{ float s = -position.y; float env = smoothstep(0.0, 1.5, s) * exp(-s * 0.025);
        transformed.x += uStrum * env * sin(s * 2.1 - uStrumT * 38.0) * 0.012;
        transformed.z += uStrum * env * cos(s * 1.7 - uStrumT * 31.0) * 0.008;
        transformed.x += sin(s * 0.08 + 1.0) * s * 0.004; }`,
    },
  });
  const line = new THREE.Mesh(lineGeo, lineMat);
  line.position.y = topOfLine;
  group.add(line);
  // thimble / eye splice at the top of the line
  const thimble = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 10, 28), galv);
  thimble.scale.set(0.8, 1.3, 1); thimble.position.y = topOfLine + 0.02; group.add(thimble);

  // --- the autonomous hydrophone, clamped to the line a little below the float
  const H = new THREE.Group();
  const caseLen = 1.25, cr = 0.076;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, caseLen, 72, 1), anod);
  H.add(body);
  const decal = new THREE.Mesh(new THREE.CylinderGeometry(cr + 0.0012, cr + 0.0012, 0.42, 72, 1, true),
    uw(new THREE.MeshStandardMaterial({ map: caseDecal(), transparent: true, roughness: 0.5, alphaTest: 0.05 })));
  decal.position.y = 0.12; decal.rotation.y = -0.6; H.add(decal);
  for (const s of [1, -1]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(cr + 0.012, cr + 0.012, 0.07, 72), steel);
    cap.position.y = s * (caseLen / 2 + 0.02); H.add(cap);
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.014, 6), galv);
      bolt.position.set(Math.cos(a) * (cr + 0.004), s * (caseLen / 2 + 0.058), Math.sin(a) * (cr + 0.004));
      H.add(bolt);
    }
  }
  // top: underwater connector + lifting bail
  const conn = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.07, 24), black);
  conn.position.set(0.03, caseLen / 2 + 0.09, 0); H.add(conn);
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 10, 32, Math.PI), steel);
  bail.position.set(-0.02, caseLen / 2 + 0.06, 0); H.add(bail);
  // bottom: the hydrophone element (the "underwater microphone") inside a guard cage
  const elem = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.08, 8, 24), black);
  elem.position.y = -(caseLen / 2 + 0.16); H.add(elem);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.06, 20), black);
  neck.position.y = -(caseLen / 2 + 0.085); H.add(neck);
  for (let k = 0; k < 4; k++) {
    const a = k / 4 * Math.PI * 2 + Math.PI / 4;
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.24, 8), steel);
    bar.position.set(Math.cos(a) * 0.07, -(caseLen / 2 + 0.17), Math.sin(a) * 0.07); H.add(bar);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.007, 8, 40), steel);
  ring.rotation.x = Math.PI / 2; ring.position.y = -(caseLen / 2 + 0.29); H.add(ring);
  // clamps to the line
  for (const yy of [0.42, -0.42]) {
    const cl = new THREE.Mesh(new THREE.TorusGeometry(cr + 0.006, 0.01, 10, 64), galv);
    cl.rotation.x = Math.PI / 2; cl.position.y = yy; H.add(cl);
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 0.03), galv);
    br.position.set(cr + 0.05, yy, 0); H.add(br);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.07, 12), black);
    grip.position.set(cr + 0.105, yy, 0); H.add(grip);
  }
  // the case hangs beside the line: line at x = 0, case axis at x = -(cr + 0.105)
  H.position.set(-(cr + 0.105), topOfLine - 0.95, 0);
  group.add(H);

  group.userData = { strum, hydrophone: H, float, sensorY: H.position.y - (caseLen / 2 + 0.16) };
  return group;
}
