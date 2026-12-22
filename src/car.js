import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// Exact linear-space 14-material PBR palette matching git.gp's mare.glb (rich Vermilion red + dark charcoal slicks!)
const MAT_PALETTE = {
  Arches:    { color: [0.004, 0.006, 0.008], rough: 0.55, metal: 0.15, emissive: 0.0 },
  Carbon:    { color: [0.012, 0.015, 0.018], rough: 0.36, metal: 0.32, emissive: 0.0 },
  Flame:     { color: [1.0,   0.082, 0.010], rough: 0.20, metal: 0.18, emissive: 0.0 },
  Lettering: { color: [0.98,  0.95,  0.86 ], rough: 0.30, metal: 0.04, emissive: 0.18 },
  Magnesium: { color: [0.68,  0.34,  0.08 ], rough: 0.24, metal: 0.76, emissive: 0.0 },
  Petrol:    { color: [0.005, 0.036, 0.030], rough: 0.26, metal: 0.40, emissive: 0.0 },
  Porcelain: { color: [0.97,  0.94,  0.86 ], rough: 0.22, metal: 0.10, emissive: 0.0 },
  Rain:      { color: [1.0,   0.06,  0.008], rough: 0.24, metal: 0.12, emissive: 2.0 },
  Signal:    { color: [0.67,  0.98,  0.06 ], rough: 0.24, metal: 0.12, emissive: 0.26 },
  Titanium:  { color: [0.36,  0.40,  0.39 ], rough: 0.22, metal: 0.85, emissive: 0.0 },
  Vermilion: { color: [0.96,  0.032, 0.006], rough: 0.19, metal: 0.20, emissive: 0.0 },
  Visor:     { color: [0.008, 0.09,  0.12 ], rough: 0.06, metal: 0.88, emissive: 0.0 },
  Rubber:    { color: [0.008, 0.010, 0.012], rough: 0.72, metal: 0.02, emissive: 0.0 },
  Slick:     { color: [0.016, 0.018, 0.021], rough: 0.625, metal: 0.03, emissive: 0.0 },
};

export const WHEEL_RADIUS = 0.405;
const WHEEL_POSITIONS = {
  FrontL: [1.66, 0.405, -0.92],
  FrontR: [1.66, 0.405,  0.92],
  RearL:  [-1.62, 0.405, -0.94],
  RearR:  [-1.62, 0.405,  0.94],
};

function mat4(tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(tx, ty, tz), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

// Stamp vertex color + vec3 surface(roughness, metalness, emissiveFlag)
// IMPORTANT: compute smooth vertex normals BEFORE converting to non-indexed so curved lofted & Lathe surfaces stay silky smooth!
function stampPart(rawGeo, matName, transform) {
  const work = rawGeo.clone();
  if (!work.attributes.normal) work.computeVertexNormals();
  if (transform) work.applyMatrix4(transform);
  let geo = work.index ? work.toNonIndexed() : work;
  if (geo.attributes.uv) geo.deleteAttribute('uv');

  const count = geo.attributes.position.count;
  const spec = MAT_PALETTE[matName] || MAT_PALETTE.Carbon;

  const colors = new Float32Array(count * 3);
  const surface = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = spec.color[0];
    colors[i * 3 + 1] = spec.color[1];
    colors[i * 3 + 2] = spec.color[2];
    surface[i * 3] = spec.rough;
    surface[i * 3 + 1] = spec.metal;
    surface[i * 3 + 2] = spec.emissive;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('surface', new THREE.BufferAttribute(surface, 3));
  return geo;
}

// Smooth parametric cross-section lofting along X:
// Each station: { x, yBot, yTop, halfW, topPow, botPow, zCenter }
// Generates silky superellipse/aerodynamic curved body surfaces with capped ends!
function createLoftedBody(stations, radialSegs = 28, capStart = true, capEnd = true) {
  const ringPts = [];
  for (const st of stations) {
    const yc = (st.yBot + st.yTop) * 0.5;
    const ry = Math.max(0.004, (st.yTop - st.yBot) * 0.5);
    const rz = Math.max(0.004, st.halfW);
    const zc = st.zCenter || 0;
    const topP = st.topPow ?? 1.85;
    const botP = st.botPow ?? 2.6;

    const ring = [];
    for (let j = 0; j <= radialSegs; j++) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const p = sa >= 0 ? topP : botP;
      const y = yc + Math.sign(sa) * Math.pow(Math.abs(sa), 2 / p) * ry;
      const z = zc + Math.sign(ca) * Math.pow(Math.abs(ca), 2 / p) * rz;
      ring.push([st.x, y, z]);
    }
    ringPts.push(ring);
  }

  const positions = [];
  const indices = [];
  const stride = radialSegs + 1;

  for (let i = 0; i < ringPts.length; i++) {
    for (let j = 0; j < stride; j++) {
      const p = ringPts[i][j];
      positions.push(p[0], p[1], p[2]);
    }
  }

  for (let i = 0; i < ringPts.length - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  // End caps
  if (capStart) {
    const st0 = stations[0];
    const centerIdx = positions.length / 3;
    positions.push(st0.x, (st0.yBot + st0.yTop) * 0.5, st0.zCenter || 0);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(centerIdx, j, j + 1);
    }
  }
  if (capEnd) {
    const lastRing = (ringPts.length - 1) * stride;
    const stN = stations[stations.length - 1];
    const centerIdx = positions.length / 3;
    positions.push(stN.x, (stN.yBot + stN.yTop) * 0.5, stN.zCenter || 0);
    for (let j = 0; j < radialSegs; j++) {
      indices.push(centerIdx, lastRing + j + 1, lastRing + j);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Smooth tube along arbitrary 3D points (for Halo, wishbones, pushrods, mirror stalks)
function createStrut(p1, p2, r1 = 0.02, r2 = r1, radial = 10) {
  const curve = new THREE.LineCurve3(new THREE.Vector3(...p1), new THREE.Vector3(...p2));
  const geo = new THREE.TubeGeometry(curve, 2, (r1 + r2) * 0.5, radial, false);
  return geo;
}

function createCurvedTube(pts, radius, tubularSegs = 24, radialSegs = 10) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
}

// Crisp high-res CanvasTexture decals for rear wing ("||| GIT.GP |||"), nosecone grid & sidepods
function createRearWingDecalTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 140;
  const ctx = c.getContext('2d');

  // Deep satin black wing panel with thin vermilion border
  ctx.fillStyle = '#121817';
  ctx.fillRect(0, 0, 512, 140);
  ctx.fillStyle = '#f23a18';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 132, 512, 8);

  // Triple diagonal vermilion accent bars on left & right ("||| GIT.GP |||")
  ctx.save();
  ctx.transform(1, 0, -0.22, 1, 18, 0);
  ctx.fillStyle = '#f23a18';
  for (let i = 0; i < 3; i++) {
    ctx.fillRect(28 + i * 24, 24, 13, 92);
    ctx.fillRect(396 + i * 24, 24, 13, 92);
  }

  // Bold italicized GIT.GP white lettering
  ctx.fillStyle = '#fcfcf9';
  ctx.font = '700 84px "Anton", "Impact", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('GIT', 175, 74);
  ctx.fillStyle = '#f23a18';
  ctx.fillRect(236, 86, 16, 16);
  ctx.fillStyle = '#fcfcf9';
  ctx.fillText('GP', 310, 74);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNoseDecalTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Mini GitHub contribution squares decal on nosecone
  const greens = ['#9be9a8', '#40c463', '#30a14e', '#216e39', '#fcfcf9'];
  const cols = 7;
  const rows = 5;
  const sz = 24;
  const gap = 6;
  const ox = (256 - (cols * sz + (cols - 1) * gap)) * 0.5;
  const oy = (256 - (rows * sz + (rows - 1) * gap)) * 0.5;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = greens[(r * 5 + col * 3) % greens.length];
      ctx.fillRect(ox + col * (sz + gap), oy + r * (sz + gap), sz, sz);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// High-poly sculpted F1 single-seater Coach (+X forward, +Y up, +Z right)
function buildProceduralCoachGeometry() {
  const parts = [];
  const push = (geo, mat, m) => parts.push(stampPart(geo, mat, m));

  // 1. Sculpted Central Monocoque + Tapered Nose + Engine Cover (Lofted superellipse sections!)
  const fuselageStations = [
    { x: -2.26, yBot: 0.25, yTop: 0.44, halfW: 0.14, topPow: 2.0, botPow: 2.4 },
    { x: -2.00, yBot: 0.20, yTop: 0.64, halfW: 0.22, topPow: 2.0, botPow: 2.6 },
    { x: -1.55, yBot: 0.17, yTop: 0.86, halfW: 0.30, topPow: 1.9, botPow: 2.8 },
    { x: -1.05, yBot: 0.16, yTop: 0.99, halfW: 0.35, topPow: 1.8, botPow: 3.0 },
    { x: -0.46, yBot: 0.16, yTop: 1.07, halfW: 0.36, topPow: 1.7, botPow: 3.2 }, // Roll hoop airbox peak
    { x: -0.18, yBot: 0.16, yTop: 0.74, halfW: 0.37, topPow: 2.2, botPow: 3.2 }, // Behind cockpit rim
    { x:  0.48, yBot: 0.17, yTop: 0.72, halfW: 0.35, topPow: 2.2, botPow: 3.0 }, // Cockpit front bulkhead
    { x:  1.10, yBot: 0.19, yTop: 0.60, halfW: 0.27, topPow: 2.0, botPow: 2.6 }, // Front suspension bulkhead
    { x:  1.72, yBot: 0.20, yTop: 0.44, halfW: 0.19, topPow: 1.9, botPow: 2.4 }, // Tapered nose mid
    { x:  2.22, yBot: 0.20, yTop: 0.32, halfW: 0.13, topPow: 1.8, botPow: 2.2 }, // Nose tip shoulder
    { x:  2.42, yBot: 0.21, yTop: 0.27, halfW: 0.08, topPow: 1.6, botPow: 2.0 }, // Rounded nose tip
  ];
  push(createLoftedBody(fuselageStations, 32), 'Vermilion');

  // Sleek white dorsal center stripe along engine cover & nose
  const dorsalStripe = createLoftedBody([
    { x: -1.96, yBot: 0.61, yTop: 0.66, halfW: 0.032, topPow: 2.4, botPow: 2.4 },
    { x: -1.05, yBot: 0.96, yTop: 1.01, halfW: 0.042, topPow: 2.4, botPow: 2.4 },
    { x: -0.46, yBot: 1.04, yTop: 1.09, halfW: 0.048, topPow: 2.4, botPow: 2.4 },
  ], 14);
  push(dorsalStripe, 'Porcelain');

  // Airbox dark oval intake scoop
  push(new THREE.CylinderGeometry(0.11, 0.13, 0.16, 16), 'Arches', mat4(-0.40, 0.94, 0, 0, 0, Math.PI / 2, 1.0, 1.0, 1.25));

  // Dorsal Shark Fin (smooth curved profile behind airbox)
  const finShape = new THREE.Shape();
  finShape.moveTo(-0.55, 1.04);
  finShape.quadraticCurveTo(-1.12, 1.08, -1.78, 0.88);
  finShape.lineTo(-1.86, 0.64);
  finShape.lineTo(-0.55, 0.90);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.028, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  finGeo.translate(0, 0, -0.014);
  push(finGeo, 'Vermilion');

  // Yellow F1 T-Cam Broadcast Pod on top of airbox (distinctive detail from real git.gp!)
  push(new THREE.BoxGeometry(0.08, 0.12, 0.045), 'Carbon', mat4(-0.46, 1.12, 0));
  push(new THREE.BoxGeometry(0.11, 0.055, 0.34), 'Signal', mat4(-0.46, 1.19, 0));
  push(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 10), 'Arches', mat4(-0.42, 1.19, 0.14, 0, 0, Math.PI / 2));
  push(new THREE.CylinderGeometry(0.022, 0.022, 0.07, 10), 'Arches', mat4(-0.42, 1.19, -0.14, 0, 0, Math.PI / 2));

  // 2. Twin Sculpted Aerodynamic Coke-Bottle Sidepods (smooth lofted shells!)
  for (const side of [-1, 1]) {
    const podStations = [
      { x: -1.85, yBot: 0.19, yTop: 0.34, halfW: 0.07, zCenter: side * 0.24, topPow: 2.0, botPow: 2.5 },
      { x: -1.42, yBot: 0.18, yTop: 0.56, halfW: 0.17, zCenter: side * 0.42, topPow: 2.0, botPow: 2.8 },
      { x: -0.82, yBot: 0.17, yTop: 0.65, halfW: 0.27, zCenter: side * 0.56, topPow: 2.1, botPow: 3.2 },
      { x: -0.15, yBot: 0.19, yTop: 0.67, halfW: 0.29, zCenter: side * 0.59, topPow: 2.2, botPow: 3.4 },
      { x:  0.42, yBot: 0.24, yTop: 0.64, halfW: 0.26, zCenter: side * 0.56, topPow: 2.2, botPow: 2.8 },
      { x:  0.64, yBot: 0.32, yTop: 0.58, halfW: 0.20, zCenter: side * 0.52, topPow: 2.0, botPow: 2.2 },
    ];
    push(createLoftedBody(podStations, 24), 'Vermilion');

    // Flame-orange glossy shoulder highlight ridge along sidepod upper lip
    const ridgeStations = [
      { x: -1.30, yBot: 0.52, yTop: 0.59, halfW: 0.14, zCenter: side * 0.45, topPow: 2.0, botPow: 2.0 },
      { x: -0.55, yBot: 0.61, yTop: 0.68, halfW: 0.22, zCenter: side * 0.58, topPow: 2.0, botPow: 2.0 },
      { x:  0.38, yBot: 0.59, yTop: 0.66, halfW: 0.21, zCenter: side * 0.56, topPow: 2.0, botPow: 2.0 },
    ];
    push(createLoftedBody(ridgeStations, 16), 'Flame');

    // Dark recessed radiator intake throat
    push(new THREE.BoxGeometry(0.14, 0.24, 0.34), 'Arches', mat4(0.56, 0.45, side * 0.54, 0, side * -0.12, 0));

    // Carbon floor edge wing + curled bargeboard deflector
    push(new THREE.BoxGeometry(1.95, 0.04, 0.34), 'Carbon', mat4(-0.42, 0.14, side * 0.72));
    push(new THREE.BoxGeometry(0.55, 0.28, 0.035), 'Carbon', mat4(0.74, 0.31, side * 0.68, 0, side * 0.22, 0));

    // Aerodynamic wing mirrors on slim curved stalks
    push(createStrut([0.48, 0.68, side * 0.36], [0.56, 0.78, side * 0.63], 0.014, 0.014, 8), 'Carbon');
    push(new THREE.BoxGeometry(0.11, 0.075, 0.18), 'Vermilion', mat4(0.56, 0.80, side * 0.66, 0, side * -0.16, 0));
    push(new THREE.BoxGeometry(0.02, 0.06, 0.15), 'Visor', mat4(0.50, 0.80, side * 0.66, 0, side * -0.16, 0));
  }

  // 3. Carbon Floor Undertray + Sculpted 7-Fin Rear Diffuser (just like real git.gp!)
  push(new THREE.BoxGeometry(3.45, 0.055, 1.56), 'Carbon', mat4(-0.22, 0.125, 0));
  // Diffuser upturned ramp
  push(new THREE.BoxGeometry(0.95, 0.05, 1.18), 'Carbon', mat4(-2.06, 0.20, 0, 0, 0, 0.20));
  // Diffuser upper arch lip (vermilion trim)
  push(new THREE.BoxGeometry(0.18, 0.045, 1.24), 'Flame', mat4(-2.36, 0.33, 0));
  // 7 crisp vertical diffuser strakes + outer vermilion fences
  for (let i = -3; i <= 3; i++) {
    const zPos = i * 0.175;
    const isOuter = Math.abs(i) === 3;
    push(new THREE.BoxGeometry(0.62, 0.21, 0.024), isOuter ? 'Flame' : 'Carbon', mat4(-2.14, 0.21, zPos));
  }

  // 4. Central Metallic Exhaust Pipe + Glowing Rear LED Rain Light Array
  const exhaustOuter = new THREE.CylinderGeometry(0.088, 0.098, 0.32, 20);
  push(exhaustOuter, 'Titanium', mat4(-2.24, 0.48, 0, 0, 0, Math.PI / 2));
  const exhaustInner = new THREE.CylinderGeometry(0.068, 0.068, 0.34, 18);
  push(exhaustInner, 'Arches', mat4(-2.25, 0.48, 0, 0, 0, Math.PI / 2));

  // Rear rain light housing + glowing vertical orange-red LED bars (matching final_step_105.png!)
  push(new THREE.BoxGeometry(0.12, 0.19, 0.13), 'Carbon', mat4(-2.34, 0.31, 0));
  for (const lz of [-0.032, 0, 0.032]) {
    push(new THREE.BoxGeometry(0.04, 0.14, 0.02), 'Rain', mat4(-2.39, 0.31, lz));
  }

  // 5. Sculpted Rear Wing Assembly (Curved Endplates + Swan-Neck Pylons + Dual Airfoil Planes + Beam Wing)
  // Upper airfoil mainplane & DRS flap (positioned cleanly ahead of rear-facing GIT.GP livery plate!)
  const rwMain = new THREE.BoxGeometry(0.32, 0.044, 1.38);
  push(rwMain, 'Vermilion', mat4(-1.98, 0.86, 0, 0, 0, 0.12));
  const rwTopCap = new THREE.BoxGeometry(0.24, 0.042, 1.38);
  push(rwTopCap, 'Flame', mat4(-2.14, 1.07, 0, 0, 0, 0.18));
  // Lower beam wing
  push(new THREE.BoxGeometry(0.22, 0.036, 1.24), 'Vermilion', mat4(-2.12, 0.56, 0, 0, 0, 0.18));

  // Sculpted side endplates with aero cutouts
  const epShape = new THREE.Shape();
  epShape.moveTo(-2.34, 0.36);
  epShape.lineTo(-1.84, 0.36);
  epShape.quadraticCurveTo(-1.80, 0.72, -1.86, 1.08);
  epShape.lineTo(-2.34, 1.08);
  epShape.closePath();
  const epGeo = new THREE.ExtrudeGeometry(epShape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  for (const side of [-1, 1]) {
    push(epGeo, 'Vermilion', mat4(0, 0, side * 0.71 - 0.02));
    push(new THREE.BoxGeometry(0.46, 0.05, 0.055), 'Porcelain', mat4(-2.10, 1.08, side * 0.71));
    // Swan-neck titanium pylons
    push(createCurvedTube([
      [-1.88, 0.52, side * 0.11],
      [-1.98, 0.72, side * 0.12],
      [-2.04, 0.90, side * 0.12],
    ], 0.024, 12, 8), 'Carbon');
  }

  // 6. Sculpted Multi-Element Front Wing (3 sweeping airfoil tiers + curved endplates)
  push(new THREE.BoxGeometry(0.42, 0.042, 2.02), 'Carbon', mat4(2.14, 0.145, 0, 0, 0, 0.06));
  push(new THREE.BoxGeometry(0.26, 0.038, 1.94), 'Vermilion', mat4(1.98, 0.215, 0, 0, 0, 0.22));
  push(new THREE.BoxGeometry(0.18, 0.034, 1.88), 'Flame', mat4(1.86, 0.285, 0, 0, 0, 0.34));
  push(new THREE.BoxGeometry(0.10, 0.032, 1.96), 'Porcelain', mat4(2.34, 0.135, 0));
  for (const side of [-1, 1]) {
    push(new THREE.BoxGeometry(0.56, 0.26, 0.045), 'Vermilion', mat4(2.08, 0.24, side * 1.01));
    push(new THREE.BoxGeometry(0.42, 0.045, 0.052), 'Porcelain', mat4(2.08, 0.36, side * 1.01));
    // Nosecone mounting pillars
    push(new THREE.BoxGeometry(0.26, 0.14, 0.035), 'Carbon', mat4(2.12, 0.20, side * 0.10));
  }

  // 7. Cockpit Opening, Driver Helmet (stripes + metallic dark visor) & Curved Carbon Halo
  push(new THREE.CylinderGeometry(0.28, 0.26, 0.18, 18), 'Arches', mat4(0.08, 0.65, 0, 0, 0, 0, 1.45, 1.0, 0.95));
  // Driver shoulders
  push(new THREE.BoxGeometry(0.26, 0.18, 0.42), 'Carbon', mat4(0.02, 0.68, 0));
  // Driver sculpted helmet
  push(new THREE.SphereGeometry(0.175, 22, 16), 'Vermilion', mat4(-0.02, 0.85, 0, 0, 0, 0, 1.12, 1.0, 0.94));
  // Yellow helmet top racing stripe
  push(new THREE.TorusGeometry(0.172, 0.018, 8, 20, Math.PI * 0.8), 'Signal', mat4(-0.02, 0.85, 0, 0, 0, 0.25));
  // Glossy metallic dark-teal visor
  push(new THREE.SphereGeometry(0.168, 20, 12, -Math.PI * 0.34, Math.PI * 0.68, Math.PI * 0.24, Math.PI * 0.34), 'Visor', mat4(0.03, 0.855, 0));

  // Curved Carbon Halo Hoop + Front Central Pillar
  push(createCurvedTube([
    [-0.22, 0.82, -0.30],
    [0.08, 0.93, -0.26],
    [0.42, 0.94, 0.0],
    [0.08, 0.93, 0.26],
    [-0.22, 0.82, 0.30],
  ], 0.032, 28, 10), 'Carbon');
  push(createCurvedTube([
    [0.42, 0.94, 0.0],
    [0.52, 0.82, 0.0],
    [0.60, 0.68, 0.0],
  ], 0.026, 10, 8), 'Carbon');

  // 8. Realistic Double Wishbone A-Arms + Diagonal Pushrods (Front & Rear!)
  for (const side of [-1, 1]) {
    // Front upper A-arm (2 struts forming V)
    push(createStrut([1.84, 0.46, side * 0.22], [1.66, 0.49, side * 0.82], 0.016), 'Carbon');
    push(createStrut([1.40, 0.48, side * 0.26], [1.66, 0.49, side * 0.82], 0.016), 'Carbon');
    // Front lower A-arm
    push(createStrut([1.82, 0.26, side * 0.20], [1.66, 0.29, side * 0.82], 0.017), 'Carbon');
    push(createStrut([1.36, 0.27, side * 0.24], [1.66, 0.29, side * 0.82], 0.017), 'Carbon');
    // Front diagonal pushrod
    push(createStrut([1.56, 0.56, side * 0.24], [1.66, 0.31, side * 0.80], 0.014), 'Titanium');

    // Rear upper A-arm
    push(createStrut([-1.44, 0.50, side * 0.28], [-1.62, 0.50, side * 0.80], 0.018), 'Carbon');
    push(createStrut([-1.86, 0.46, side * 0.22], [-1.62, 0.50, side * 0.80], 0.018), 'Carbon');
    // Rear lower A-arm
    push(createStrut([-1.44, 0.26, side * 0.26], [-1.62, 0.29, side * 0.80], 0.018), 'Carbon');
    push(createStrut([-1.90, 0.26, side * 0.20], [-1.62, 0.29, side * 0.80], 0.018), 'Carbon');
    // Rear diagonal pullrod / drive shaft
    push(createStrut([-1.58, 0.38, side * 0.24], [-1.62, 0.40, side * 0.84], 0.024), 'Titanium');
  }

  return mergeGeometries(parts, false);
}

// High-poly F1 Slick Tire sculpted with LatheGeometry (rounded shoulders, bulged sidewalls, deep dish rim, brake caliper!)
function buildProceduralWheelGeometry(isRear, isRight) {
  const parts = [];
  const push = (geo, mat, m) => parts.push(stampPart(geo, mat, m));

  const halfW = isRear ? 0.255 : 0.205;
  const R = WHEEL_RADIUS;
  const rimR = 0.242;
  const outSign = isRight ? 1 : -1;

  // 1. Lathe-profile rounded F1 slick tire casing (axis along Y -> rotated to Z)
  const tirePts = [
    new THREE.Vector2(rimR, -halfW * 0.90),
    new THREE.Vector2(rimR + 0.055, -halfW * 0.98),
    new THREE.Vector2(R - 0.055, -halfW * 1.00),
    new THREE.Vector2(R - 0.015, -halfW * 0.92),
    new THREE.Vector2(R, -halfW * 0.76),
    new THREE.Vector2(R + 0.004, 0),
    new THREE.Vector2(R, halfW * 0.76),
    new THREE.Vector2(R - 0.015, halfW * 0.92),
    new THREE.Vector2(R - 0.055, halfW * 1.00),
    new THREE.Vector2(rimR + 0.055, halfW * 0.98),
    new THREE.Vector2(rimR, halfW * 0.90),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 36);
  push(tireGeo, 'Slick', mat4(0, 0, 0, Math.PI / 2, 0, 0));

  // 2. White/Porcelain sidewall tire compound arcs (matches final_step_105.png outer sidewall highlight!)
  for (const arcIdx of [0, 1]) {
    const startA = arcIdx * Math.PI + 0.28;
    const stripe = new THREE.RingGeometry(rimR + 0.038, rimR + 0.068, 20, 1, startA, Math.PI * 0.62);
    push(stripe, 'Porcelain', mat4(0, 0, outSign * (halfW * 0.985), outSign > 0 ? 0 : Math.PI, 0, 0));
  }
  // Thin Vermilion Pirelli-style soft compound ring
  const redRing = new THREE.RingGeometry(rimR + 0.012, rimR + 0.028, 36);
  push(redRing, 'Vermilion', mat4(0, 0, outSign * (halfW * 0.982), outSign > 0 ? 0 : Math.PI, 0, 0));

  // 3. Deep-dish wheel rim barrel + carbon aero wheel cover spokes
  const barrel = new THREE.CylinderGeometry(rimR, rimR, halfW * 1.72, 28, 1, true);
  push(barrel, 'Carbon', mat4(0, 0, 0, Math.PI / 2, 0, 0));

  // Inner metallic brake rotor
  const disc = new THREE.CylinderGeometry(0.185, 0.185, 0.036, 20);
  push(disc, 'Titanium', mat4(0, 0, -outSign * 0.04, Math.PI / 2, 0, 0));

  // Forged Magnesium 10-spoke star hub + center-lock nut
  const hub = new THREE.CylinderGeometry(0.062, 0.072, halfW * 1.15, 16);
  push(hub, 'Magnesium', mat4(0, 0, outSign * 0.04, Math.PI / 2, 0, 0));
  const nut = new THREE.CylinderGeometry(0.034, 0.038, 0.055, 6);
  push(nut, 'Vermilion', mat4(0, 0, outSign * (halfW * 0.72), Math.PI / 2, 0, 0));

  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const spoke = new THREE.BoxGeometry(rimR * 0.92, 0.024, 0.032);
    push(
      spoke,
      'Magnesium',
      mat4(Math.cos(a) * rimR * 0.48, Math.sin(a) * rimR * 0.48, outSign * (halfW * 0.56), 0, 0, a)
    );
  }

  return mergeGeometries(parts, false);
}

function bakeGLBPart(group) {
  const geos = [];
  group.updateMatrixWorld(true);
  const invRoot = group.matrixWorld.clone().invert();

  group.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    let g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
    const relMat = new THREE.Matrix4().multiplyMatrices(invRoot, obj.matrixWorld);
    g.applyMatrix4(relMat);
    if (g.attributes.uv) g.deleteAttribute('uv');
    if (!g.attributes.normal) g.computeVertexNormals();

    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const matName = mat?.name || 'Carbon';
    const col = mat?.color ? mat.color.clone() : new THREE.Color(0.5, 0.5, 0.5);
    if (matName === 'Vermilion' || matName === 'Flame') col.multiplyScalar(1.13);

    const rough = typeof mat?.roughness === 'number' ? mat.roughness : 0.35;
    const metal = typeof mat?.metalness === 'number' ? mat.metalness : 0.25;
    let emFlag = 0.0;
    if (matName === 'Rain') emFlag = 2.0;
    else if (matName === 'Lettering') emFlag = 0.36;
    else if (matName === 'Signal') emFlag = 0.24;

    const cnt = g.attributes.position.count;
    const colors = new Float32Array(cnt * 3);
    const surface = new Float32Array(cnt * 3);
    for (let i = 0; i < cnt; i++) {
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
      surface[i * 3] = rough;
      surface[i * 3 + 1] = metal;
      surface[i * 3 + 2] = emFlag;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('surface', new THREE.BufferAttribute(surface, 3));
    geos.push(g);
  });

  return geos.length ? mergeGeometries(geos, false) : null;
}

// Automotive Clearcoat MeshPhysicalMaterial + custom vertex-baked PBR shader
export function createCarMaterial() {
  const uniforms = {
    uLamp: { value: 0.95 },
    uNight: { value: 0.0 },
    uPortal: { value: 0.0 },
    uBoost: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.26,
    metalness: 0.22,
    clearcoat: 0.42,
    clearcoatRoughness: 0.16,
    side: THREE.DoubleSide,
    envMapIntensity: 0.68,
  });

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 surface;
        varying vec3 vSurf;
        varying vec3 vBodyPos;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vSurf = surface;
        vBodyPos = position;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uLamp;
        uniform float uNight;
        uniform float uPortal;
        uniform float uBoost;
        uniform float uTime;
        varying vec3 vSurf;
        varying vec3 vBodyPos;`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = vSurf.x;
        // Procedural slick-tire wear band for roughness in (0.61, 0.64)
        if (vSurf.x > 0.61 && vSurf.x < 0.64) {
          float band = sin(vBodyPos.z * 58.0) * 0.5 + 0.5;
          float grain = fract(sin(dot(floor(vBodyPos.xy * 90.0), vec2(12.9898, 78.233))) * 43758.5453);
          float wear = mix(0.0, 0.08, band * 0.55 + grain * 0.45);
          diffuseColor.rgb += vec3(wear * 0.48, wear * 0.46, wear * 0.44);
          roughnessFactor = clamp(roughnessFactor + wear * 1.3, 0.48, 0.92);
        }`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = vSurf.y;`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (vSurf.z > 1.0) {
          totalEmissiveRadiance += diffuseColor.rgb * uLamp;
        } else if (vSurf.z > 0.05) {
          totalEmissiveRadiance += diffuseColor.rgb * vSurf.z * (0.55 + uNight * 1.15);
        }
        float isRed = step(0.55, diffuseColor.r) * step(diffuseColor.g, 0.25);
        totalEmissiveRadiance += vec3(0.11, 0.015, 0.005) * isRed * (0.25 + uNight * 0.55 + uBoost * 0.4);
        totalEmissiveRadiance += vec3(0.08, 0.95, 0.35) * uPortal * (0.28 + (1.0 - vSurf.x) * 0.55);`
      );
  };

  mat.userData.uniforms = uniforms;
  return mat;
}

// Translucent Fresnel + Scanline Ghost Car shader
export function createGhostMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0x52e5ff) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndv, 2.2);
        float scan = 0.72 + 0.28 * sin(gl_FragCoord.y * 1.6 - uTime * 7.0);
        float alpha = clamp((0.18 + fresnel * 0.72) * 0.58 * scan, 0.0, 0.85);
        vec3 col = mix(uColor * 0.7, vec3(0.85, 0.98, 1.0), fresnel);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createDropShadow() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  const g = ctx.createRadialGradient(128, 64, 16, 128, 64, 108);
  g.addColorStop(0, 'rgba(6, 10, 12, 0.65)');
  g.addColorStop(0.58, 'rgba(6, 10, 12, 0.30)');
  g.addColorStop(1, 'rgba(6, 10, 12, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const wheels = [
    [128 + 56, 64 - 30],
    [128 + 56, 64 + 30],
    [128 - 54, 64 - 31],
    [128 - 54, 64 + 31],
  ];
  for (const [wx, wy] of wheels) {
    const wg = ctx.createRadialGradient(wx, wy, 2, wx, wy, 19);
    wg.addColorStop(0, 'rgba(2, 6, 8, 0.72)');
    wg.addColorStop(1, 'rgba(2, 6, 8, 0)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx, wy, 19, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(7.6, 3.8),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.88 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.032;
  return mesh;
}

export async function loadCarGeometries() {
  const glbUrl = new URLSearchParams(window.location.search).get('glb');
  if (glbUrl) {
    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(glbUrl);
      const names = ['Coach', 'FrontL', 'FrontR', 'RearL', 'RearR'];
      const parts = {};
      const positions = {};
      let ok = true;
      for (const n of names) {
        const node = gltf.scene.getObjectByName(n);
        if (!node) {
          ok = false;
          break;
        }
        parts[n] = bakeGLBPart(node);
        positions[n] = node.position.clone();
      }
      if (ok) return { parts, positions, source: 'glb' };
    } catch {
      // Fallback to high-poly procedural F1 model
    }
  }

  const parts = {
    Coach: buildProceduralCoachGeometry(),
    FrontL: buildProceduralWheelGeometry(false, false),
    FrontR: buildProceduralWheelGeometry(false, true),
    RearL: buildProceduralWheelGeometry(true, false),
    RearR: buildProceduralWheelGeometry(true, true),
  };
  const positions = {};
  for (const [k, v] of Object.entries(WHEEL_POSITIONS)) {
    positions[k] = new THREE.Vector3(v[0], v[1], v[2]);
  }
  positions.Coach = new THREE.Vector3(0, 0, 0);
  return { parts, positions, source: 'procedural' };
}

export function buildCarRig(carAsset, isGhost = false) {
  const root = new THREE.Group();
  const mat = isGhost ? createGhostMaterial() : createCarMaterial();

  const coach = new THREE.Mesh(carAsset.parts.Coach, mat);
  coach.position.copy(carAsset.positions.Coach);
  coach.castShadow = !isGhost;
  coach.receiveShadow = !isGhost;
  root.add(coach);

  let drsPivot = null;
  // Add crisp GIT.GP rear-wing livery plate & nosecone contribution-grid decal (non-ghost)
  if (!isGhost && carAsset.source === 'procedural') {
    const rwTex = createRearWingDecalTexture();
    // Hinge DRS flap cleanly at its top trailing edge around the car's transverse Z-axis (like real F1 DRS!)
    drsPivot = new THREE.Group();
    drsPivot.position.set(-2.33, 1.07, 0);
    const rwPlate = new THREE.Mesh(
      new THREE.PlaneGeometry(1.34, 0.34),
      new THREE.MeshStandardMaterial({
        map: rwTex,
        roughness: 0.32,
        metalness: 0.12,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: rwTex,
        emissiveIntensity: 0.14,
        side: THREE.DoubleSide,
      })
    );
    rwPlate.position.set(0, -0.16, 0);
    rwPlate.rotation.y = -Math.PI / 2;
    drsPivot.add(rwPlate);
    coach.add(drsPivot);

    // Nosecone contribution grid decal (visible in Onboard T-Cam!)
    const noseTex = createNoseDecalTexture();
    const nosePlate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.28, 0.28),
      new THREE.MeshBasicMaterial({ map: noseTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -1 })
    );
    nosePlate.position.set(1.52, 0.515, 0);
    nosePlate.rotation.set(-Math.PI / 2, 0.22, -Math.PI / 2);
    coach.add(nosePlate);
  }

  const wheels = {};
  for (const name of ['FrontL', 'FrontR', 'RearL', 'RearR']) {
    const pivot = new THREE.Group();
    pivot.position.copy(carAsset.positions[name]);
    const mesh = new THREE.Mesh(carAsset.parts[name], mat);
    mesh.castShadow = !isGhost;
    mesh.receiveShadow = !isGhost;
    pivot.add(mesh);
    root.add(pivot);
    wheels[name] = { pivot, mesh };
  }

  let exhaustFlame = null;
  let underGlow = null;

  if (!isGhost) {
    root.add(createDropShadow());

    const flameGeo = new THREE.ConeGeometry(0.11, 0.95, 12);
    flameGeo.rotateZ(Math.PI / 2);
    flameGeo.translate(-0.46, 0, 0);
    exhaustFlame = new THREE.Mesh(
      flameGeo,
      new THREE.MeshBasicMaterial({
        color: 0xd2ff47,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    exhaustFlame.position.set(-2.40, 0.48, 0);
    coach.add(exhaustFlame);

    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gctx = glowCanvas.getContext('2d');
    const gg = gctx.createRadialGradient(64, 64, 6, 64, 64, 60);
    gg.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    gg.addColorStop(0.5, 'rgba(255, 255, 255, 0.35)');
    gg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    gctx.fillStyle = gg;
    gctx.fillRect(0, 0, 128, 128);
    const glowTex = new THREE.CanvasTexture(glowCanvas);

    underGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 1.9),
      new THREE.MeshBasicMaterial({
        color: 0xff4b1f,
        map: glowTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    underGlow.rotation.x = -Math.PI / 2;
    underGlow.position.set(-2.05, 0.089, 0);
    coach.add(underGlow);
  }

  return {
    root,
    coach,
    wheels,
    material: mat,
    exhaustFlame,
    underGlow,
    isGhost,
    updateVisuals(state, time, nightMix) {
      const speedNorm = Math.min(1, Math.abs(state.speed) / 60);
      const onKerb = Math.abs(state.lat || 0) > 7.15 && Math.abs(state.speed) > 10;
      const kerbRumble = onKerb ? Math.sin(time * 75) * 0.018 : 0;

      // Expressive F1 suspension heave, aero squat (downforce compresses ride height!), braking dive, and lateral G body roll!
      const aeroSquat = Math.min(0.042, (state.downforceG || 0) * 0.015);
      coach.position.y = carAsset.positions.Coach.y - aeroSquat + 0.008 * Math.sin(state.dist * 0.72) * speedNorm + kerbRumble;
      const targetPitch = THREE.MathUtils.clamp((state.weightTransfer || 0) * 0.022 + state.accel * 0.0009, -0.032, 0.026);
      const targetRoll = THREE.MathUtils.clamp(-(state.latG || 0) * 0.022 - state.slip * 0.065, -0.095, 0.095);
      coach.rotation.z += (targetPitch - coach.rotation.z) * 0.22;
      coach.rotation.x += (targetRoll - coach.rotation.x) * 0.20;

      // Physically open the Rear Wing DRS flap cleanly around transverse Z-axis (opens slot gap horizontally!)
      if (drsPivot) {
        const drsAmt = state.drsOpen || 0;
        drsPivot.rotation.z = drsAmt * 0.44;
      }

      const spinAngle = -state.dist / WHEEL_RADIUS;
      // Crisp visual steering + expressive drift counter-steer on front wheels!
      const steerAngle = -state.turn * 0.25 + state.slip * 0.44;

      wheels.FrontL.pivot.rotation.y = steerAngle;
      wheels.FrontR.pivot.rotation.y = steerAngle;
      wheels.FrontL.mesh.rotation.z = spinAngle;
      wheels.FrontR.mesh.rotation.z = spinAngle;
      wheels.RearL.mesh.rotation.z = spinAngle;
      wheels.RearR.mesh.rotation.z = spinAngle;

      if (isGhost) {
        mat.uniforms.uTime.value = time;
      } else {
        const u = mat.userData.uniforms;
        const braking = state.speed < 2 || state.accel < -5 || state.hit > 0;
        u.uLamp.value = braking ? 4.8 : 1.1;
        u.uNight.value = nightMix;
        u.uPortal.value = state.portalGlow;
        u.uBoost.value = state.boost > 0 ? 1.0 : 0.0;
        u.uTime.value = time;

        if (exhaustFlame) {
          const bf = state.boost > 0 ? 0.85 + Math.sin(time * 55) * 0.15 : 0;
          exhaustFlame.material.opacity = bf;
          exhaustFlame.scale.set(0.7 + bf * 1.4, 0.8 + bf * 0.4, 0.8 + bf * 0.4);
        }
        if (underGlow) {
          underGlow.material.opacity = state.boost > 0 ? 0.55 : Math.min(0.35, state.charge * 0.35);
          underGlow.material.color.setHex(state.boost > 0 ? 0xd2ff47 : 0xff4b1f);
        }
      }
    },
  };
}
