import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, ROAD_HALF_WIDTH, weekToX } from './track.js';

// Sun-washed realistic weathered racing asphalt (matches git.gp's crisp grey tarmac)
function createAsphaltTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#484d50';
  ctx.fillRect(0, 0, 512, 512);

  // Fine asphalt stone aggregate & mottled sun-bleached weathering
  const img = ctx.getImageData(0, 0, 512, 512);
  const d = img.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const i = (y * 512 + x) * 4;
      const mottle = Math.sin(x * 0.035) * Math.cos(y * 0.025) * 7 + Math.sin((x + y) * 0.06) * 5;
      const grit = (rand() - 0.5) * 30;
      const delta = mottle + grit;
      d[i] = Math.max(20, Math.min(240, d[i] + delta));
      d[i + 1] = Math.max(20, Math.min(240, d[i + 1] + delta));
      d[i + 2] = Math.max(20, Math.min(240, d[i + 2] + delta));
    }
  }
  ctx.putImageData(img, 0, 0);

  // Twin subtle dark rubber racing grooves
  for (const gx of [162, 350]) {
    const grad = ctx.createLinearGradient(gx - 68, 0, gx + 68, 0);
    grad.addColorStop(0, 'rgba(18,20,22,0)');
    grad.addColorStop(0.5, 'rgba(16,18,20,0.34)');
    grad.addColorStop(1, 'rgba(18,20,22,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(gx - 68, 0, 136, 512);
  }

  // Crisp FIA white track limit lines
  ctx.fillStyle = 'rgba(248, 248, 244, 0.88)';
  ctx.fillRect(10, 0, 8, 512);
  ctx.fillRect(494, 0, 8, 512);

  // Subtle dashed center line
  ctx.fillStyle = 'rgba(244, 245, 240, 0.45)';
  for (let y = 24; y < 512; y += 128) {
    ctx.fillRect(253, y, 6, 50);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Two-tone metallic slate-teal & crisp white FIA concrete barrier texture (matches final_step_105.png!)
function createBarrierTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');

  // Top metallic rail cap (u ~ 0.33..0.66) & inner wall (u ~ 0..0.33)
  // Fill entire width with clean two-tone bands along U (cross-section)
  // u = 0..0.18: dark slate lower curb
  ctx.fillStyle = '#253935';
  ctx.fillRect(0, 0, 256, 128);

  // Bright off-white horizontal safety fascia on upper-inner wall
  ctx.fillStyle = '#e5eae6';
  ctx.fillRect(26, 0, 56, 128);

  // Slate-teal metallic top rail
  ctx.fillStyle = '#334d47';
  ctx.fillRect(82, 0, 92, 128);

  // Subtle panel seam joints along length (V)
  ctx.fillStyle = 'rgba(15, 26, 23, 0.32)';
  for (let y = 0; y < 128; y += 32) {
    ctx.fillRect(0, y, 256, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createKerbTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ea3b1e';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f6f6f0';
  ctx.fillRect(0, 128, 64, 128);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 0, 5, 256);
  ctx.fillRect(59, 0, 5, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Luminous sunlit architectural emerald glass curtain-wall facade (matches final_step_105.png!)
function createGlassFacadeTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');

  // Bright warm sunlit architectural sage-emerald base (NEVER muddy dark black!)
  ctx.fillStyle = '#7ec78c';
  ctx.fillRect(0, 0, 512, 512);

  const floors = 8;
  const fh = 512 / floors;
  const cols = 10;
  const cw = 512 / cols;

  for (let f = 0; f < floors; f++) {
    const y = f * fh;

    // Glass reflection & translucent interior depth gradient per floor
    const g = ctx.createLinearGradient(0, y, 0, y + fh);
    g.addColorStop(0.0, '#498b63'); // Under-slab shadow inside glass
    g.addColorStop(0.22, '#78c387'); // Mid glass reflection
    g.addColorStop(0.58, '#a7dca7'); // Sunlit sky reflection band
    g.addColorStop(0.84, '#6eb87f'); // Lower glass tint
    g.addColorStop(1.0, '#3e7a56');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 512, fh);

    // Subtle interior translucent office depth panels
    for (let col = 0; col < cols; col++) {
      const h = (f * 19 + col * 11) % 7;
      if (h === 0 || h === 3) {
        ctx.fillStyle = 'rgba(242, 248, 224, 0.22)';
        ctx.fillRect(col * cw + 4, y + 10, cw - 8, fh - 16);
      } else if (h === 2) {
        ctx.fillStyle = 'rgba(26, 78, 56, 0.22)';
        ctx.fillRect(col * cw + 4, y + 10, cw - 8, fh - 16);
      }
    }

    // Crisp sunlit pale-cream concrete structural floor slab band (key visual signature of git.gp!)
    ctx.fillStyle = '#d7e6cf';
    ctx.fillRect(0, y, 512, 8);
    ctx.fillStyle = '#97bf9b';
    ctx.fillRect(0, y + 8, 512, 3);
  }

  // Fine architectural vertical glass mullions
  for (let col = 0; col <= cols; col++) {
    const x = Math.round(col * cw);
    ctx.fillStyle = 'rgba(42, 92, 66, 0.55)';
    ctx.fillRect(x - 1, 0, 3, 512);
    ctx.fillStyle = 'rgba(232, 248, 232, 0.40)';
    ctx.fillRect(x + 2, 0, 2, 512);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Night-only subtle warm office interior glow (0 intensity during daytime!)
function createGlassEmissiveTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);

  const floors = 8;
  const fh = 512 / floors;
  const cols = 10;
  const cw = 512 / cols;
  for (let f = 0; f < floors; f++) {
    for (let col = 0; col < cols; col++) {
      const h = (f * 31 + col * 17) % 13;
      if (h < 4) {
        ctx.fillStyle = h === 0 ? '#e6ffc2' : h === 1 ? '#ffeab0' : '#8bf0b8';
        ctx.fillRect(col * cw + 5, f * fh + 14, cw - 10, fh - 22);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Sleek minimal overhead month gantry sign ("12 DEC 2025 ^") matching final_step_105.png
function createMonthSignTexture(dayNum, monthStr, yearStr) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#182420';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#3c5148';
  ctx.lineWidth = 4;
  ctx.strokeRect(3, 3, 506, 122);

  // Subtle green accent bar at left
  ctx.fillStyle = '#79c987';
  ctx.fillRect(10, 12, 8, 104);

  ctx.textBaseline = 'middle';
  ctx.font = '700 66px "Anton", "Impact", sans-serif';
  ctx.fillStyle = '#e7f59b';
  ctx.textAlign = 'left';
  ctx.fillText(dayNum, 36, 68);

  ctx.fillStyle = '#fcfcf9';
  ctx.fillText(monthStr, 134, 68);

  ctx.font = '600 24px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#b4c6bc';
  ctx.textAlign = 'right';
  ctx.fillText(yearStr, 480, 44);
  ctx.fillStyle = '#d2ff47';
  ctx.font = '700 32px "IBM Plex Mono", monospace';
  ctx.fillText('^', 476, 86);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignTexture(title, subtitle, accent = '#d2ff47', bg = '#15241f') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#334a41';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = accent;
  ctx.fillRect(12, 12, 10, 104);

  ctx.fillStyle = '#fcfcf9';
  ctx.font = '700 58px "Anton", "Impact", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 38, 66);

  if (subtitle) {
    ctx.fillStyle = accent;
    ctx.font = '600 26px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(subtitle, 484, 66);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Start gantry crisp white GIT.GP panel matching final_step_105.png
function createStartBoardTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#f8f7f0';
  ctx.fillRect(0, 0, 512, 160);

  ctx.fillStyle = '#1b2421';
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 152, 512, 8);

  ctx.save();
  ctx.translate(256, 84);
  ctx.transform(1, 0, -0.22, 1, 0, 0);
  ctx.font = '700 96px "Anton", "Impact", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#202b27';
  ctx.fillText('GIT', -20, 4);

  // Checkered red pixel bridge dot
  const sq = 12;
  for (let r = 0; r < 3; r++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#f33919' : '#f7cfc5';
      ctx.fillRect(-14 + col * sq, -14 + r * sq, sq, sq);
    }
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#202b27';
  ctx.fillText('GP', 30, 4);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Dot-matrix F1 LED light pod lens texture (gives authentic glowing red LED dots like final_step_105.png!)
function createLedPodTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');

  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, '#ff8e47');
  g.addColorStop(0.55, '#ff3214');
  g.addColorStop(1, '#991206');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle LED matrix dots
  ctx.fillStyle = 'rgba(255, 225, 175, 0.35)';
  for (let y = 10; y < 120; y += 10) {
    for (let x = 10; x < 120; x += 10) {
      if (Math.hypot(x - 64, y - 64) < 54) {
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlowHaloTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 64);
  g.addColorStop(0, 'rgba(255, 70, 28, 0.85)');
  g.addColorStop(0.45, 'rgba(255, 45, 16, 0.34)');
  g.addColorStop(1, 'rgba(255, 30, 10, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBrakeBoardTexture(meters) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8f7f0';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#182420';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.fillStyle = '#f33919';
  ctx.fillRect(8, 8, 112, 20);
  ctx.fillStyle = '#182420';
  ctx.font = '700 54px "Anton", "Impact", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(meters), 64, 78);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#182420';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#ffd93d';
  for (let i = 0; i < 3; i++) {
    const x = 30 + i * 74;
    ctx.beginPath();
    ctx.moveTo(x, 18);
    ctx.lineTo(x + 36, 18);
    ctx.lineTo(x + 68, 64);
    ctx.lineTo(x + 36, 110);
    ctx.lineTo(x, 110);
    ctx.lineTo(x + 32, 64);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRooftopNumberTexture(numStr) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d7e6cf';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#2d6c4d';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(64, 64, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#1c4d38';
  ctx.font = '700 44px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numStr, 64, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Rounded-corner architectural footprint for smooth modern skyscrapers!
function createRoundedTowerGeometry(width, depth, height, cornerRadius = 3.2) {
  const r = Math.min(cornerRadius, width * 0.28, depth * 0.28);
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
    curveSegments: 4,
  });
  // Extrude goes along +Z; rotate -90 deg around X so it rises upward along +Y!
  geo.rotateX(-Math.PI / 2);

  // Re-project clean box/cylindrical architectural UVs so facade floors & mullions line up seamlessly!
  const nonIdx = geo.index ? geo.toNonIndexed() : geo;
  nonIdx.computeVertexNormals();
  const pos = nonIdx.attributes.position;
  const nrm = nonIdx.attributes.normal;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nrm.getX(i));
    const ny = Math.abs(nrm.getY(i));
    if (ny > 0.7) {
      uvs[i * 2] = (x + hw) / 28;
      uvs[i * 2 + 1] = (z + hd) / 28;
    } else {
      const horiz = nx > 0.5 ? z : x;
      uvs[i * 2] = horiz / 26;
      uvs[i * 2 + 1] = y / 34;
    }
  }
  nonIdx.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return nonIdx;
}

// Upward-facing track ribbon geometry
function buildRibbonGeometry(track, leftOffset, rightOffset, yOffset, uScale = 1, vPerMeter = 0.045, step = 2) {
  const indices = [];
  const positions = [];
  const normals = [];
  const uvs = [];

  let rowCount = 0;
  for (let i = 0; i < track.knotCount; i += step) {
    const p = track.pts[i];
    const r = track.rights[i];
    const u = track.ups[i];
    const s = track.arcLen[i];

    const lx = p.x + r.x * leftOffset + u.x * yOffset;
    const ly = p.y + r.y * leftOffset + u.y * yOffset;
    const lz = p.z + r.z * leftOffset + u.z * yOffset;

    const rx = p.x + r.x * rightOffset + u.x * yOffset;
    const ry = p.y + r.y * rightOffset + u.y * yOffset;
    const rz = p.z + r.z * rightOffset + u.z * yOffset;

    positions.push(lx, ly, lz, rx, ry, rz);
    normals.push(u.x, u.y, u.z, u.x, u.y, u.z);
    uvs.push(0, s * vPerMeter, uScale, s * vPerMeter);

    if (rowCount > 0) {
      const a = (rowCount - 1) * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    rowCount++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// Sculpted two-tone FIA concrete-and-steel guardrail
function buildBarrierGeometry(track, side, offset, height = 1.02, thickness = 0.52, step = 3) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const inner = side * offset;
  const outer = side * (offset + thickness);

  let ring = 0;
  for (let i = 0; i < track.knotCount; i += step) {
    const p = track.pts[i];
    const r = track.rights[i];
    const u = track.ups[i];
    const s = track.arcLen[i];

    const pts4 = [
      [inner, -0.22],
      [inner, height],
      [outer, height],
      [outer, -0.9],
    ];
    for (let k = 0; k < 4; k++) {
      const [ro, uo] = pts4[k];
      positions.push(
        p.x + r.x * ro + u.x * uo,
        p.y + r.y * ro + u.y * uo,
        p.z + r.z * ro + u.z * uo
      );
      uvs.push(k / 3, s * 0.14);
    }
    if (ring > 0) {
      const base = (ring - 1) * 4;
      const next = ring * 4;
      for (let k = 0; k < 3; k++) {
        const a = base + k;
        const b = base + k + 1;
        const c = next + k;
        const d = next + k + 1;
        if (side > 0) {
          indices.push(a, c, b, b, c, d);
        } else {
          indices.push(a, b, c, b, d, c);
        }
      }
    }
    ring++;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildDeckSlabGeometry(track, step = 3) {
  const positions = [];
  const indices = [];
  const hw = ROAD_HALF_WIDTH + 2.0;
  const depth = 2.2;

  let ring = 0;
  for (let i = 0; i < track.knotCount; i += step) {
    const p = track.pts[i];
    const r = track.rights[i];
    const u = track.ups[i];
    const profile = [
      [-hw, -0.08],
      [-hw * 0.86, -depth],
      [hw * 0.86, -depth],
      [hw, -0.08],
    ];
    for (const [ro, uo] of profile) {
      positions.push(
        p.x + r.x * ro + u.x * uo,
        p.y + r.y * ro + u.y * uo,
        p.z + r.z * ro + u.z * uo
      );
    }
    if (ring > 0) {
      const a0 = (ring - 1) * 4;
      const b0 = ring * 4;
      for (let k = 0; k < 3; k++) {
        indices.push(a0 + k, b0 + k, a0 + k + 1, a0 + k + 1, b0 + k, b0 + k + 1);
      }
    }
    ring++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Animated glossy coastal harbour water shader
function createWaterMesh() {
  const geo = new THREE.PlaneGeometry(14000, 14000, 1, 1);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNight: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.55, -0.7).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uNight;
      uniform vec3 uSunDir;
      varying vec3 vWorldPos;

      float wave(vec2 p, float t) {
        float w = 0.0;
        w += sin(p.x * 0.055 + t * 1.15 + sin(p.y * 0.03)) * 0.45;
        w += sin(p.y * 0.072 - t * 0.92 + p.x * 0.025) * 0.35;
        w += cos((p.x - p.y) * 0.11 + t * 1.65) * 0.20;
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float e = 0.6;
        float h0 = wave(p, uTime);
        float hx = wave(p + vec2(e, 0.0), uTime);
        float hz = wave(p + vec2(0.0, e), uTime);
        vec3 n = normalize(vec3((h0 - hx) * 0.22, 1.0, (h0 - hz) * 0.22));

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);

        vec3 dayDeep = vec3(0.11, 0.38, 0.48);
        vec3 dayShallow = vec3(0.22, 0.62, 0.68);
        vec3 nightDeep = vec3(0.02, 0.08, 0.14);
        vec3 nightShallow = vec3(0.05, 0.18, 0.26);

        vec3 deepCol = mix(dayDeep, nightDeep, uNight);
        vec3 shallowCol = mix(dayShallow, nightShallow, uNight);
        vec3 baseCol = mix(deepCol, shallowCol, clamp(h0 * 0.35 + 0.5, 0.0, 1.0));

        vec3 skyReflect = mix(vec3(0.75, 0.90, 0.98), vec3(0.10, 0.20, 0.32), uNight);
        vec3 col = mix(baseCol, skyReflect, fresnel * 0.72);

        vec3 halfV = normalize(uSunDir + viewDir);
        float spec = pow(max(dot(n, halfV), 0.0), 96.0);
        vec3 sunTint = mix(vec3(1.0, 0.94, 0.78), vec3(0.55, 0.85, 1.0), uNight);
        col += sunTint * spec * (1.35 - uNight * 0.55);

        float dist = length(cameraPosition - vWorldPos);
        float fogF = smoothstep(550.0, 3200.0, dist);
        vec3 fogCol = mix(vec3(0.90, 0.92, 0.85), vec3(0.05, 0.11, 0.17), uNight);
        col = mix(col, fogCol, fogF);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = 0;
  return { mesh, material: mat };
}

// Golden-hour cumulus sky dome (centered on camera every frame!)
function createSkyDome() {
  const geo = new THREE.SphereGeometry(4200, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uNight: { value: 0 },
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.45, 0.42, -0.78).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uNight;
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);

        // Crisp cobalt-azure sky fading to warm golden-cream coastal horizon (matches final_step_105.png!)
        vec3 dayZenith = vec3(0.22, 0.52, 0.89);
        vec3 dayMid = vec3(0.54, 0.78, 0.96);
        vec3 dayHorizon = vec3(0.95, 0.94, 0.84);
        vec3 dayCol = mix(dayHorizon, mix(dayMid, dayZenith, pow(h, 0.62)), smoothstep(0.0, 0.48, h));

        vec3 nightZenith = vec3(0.02, 0.06, 0.13);
        vec3 nightHorizon = vec3(0.07, 0.16, 0.24);
        vec3 nightCol = mix(nightHorizon, nightZenith, pow(h, 0.55));

        vec3 col = mix(dayCol, nightCol, uNight);

        float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
        col += mix(vec3(1.0, 0.90, 0.68), vec3(0.3, 0.5, 0.8), uNight) * pow(sunAmt, 12.0) * (0.48 - uNight * 0.28);
        col += vec3(1.0, 0.98, 0.88) * smoothstep(0.996, 0.9992, sunAmt) * (1.0 - uNight * 0.85);

        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.18) * 1.35 + vec2(uTime * 0.006, uTime * 0.002);
          float cl = fbm(uv);
          float cloudMask = smoothstep(0.44, 0.76, cl) * smoothstep(0.02, 0.22, d.y);
          vec3 cloudCol = mix(vec3(1.0, 0.99, 0.96), vec3(0.14, 0.22, 0.30), uNight);
          col = mix(col, cloudCol, cloudMask * (0.82 - uNight * 0.52));
        }

        if (uNight > 0.1 && d.y > 0.1) {
          vec2 st = floor(d.xz / (d.y + 0.25) * 140.0);
          float s = step(0.993, hash(st));
          col += vec3(0.85, 0.95, 1.0) * s * uNight * smoothstep(0.1, 0.45, d.y);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), material: mat };
}

// Heroic Start Gantry matching final_step_105.png (angled vermilion A-frames + GIT.GP fascia + 5 glowing LED pods)
function buildStartGantry(track) {
  const s0 = track.startS;
  const sample = track.sampleAt(s0);
  const group = new THREE.Group();
  group.position.copy(sample.pos);
  const basis = new THREE.Matrix4().makeBasis(sample.tangent, sample.up, sample.right);
  group.quaternion.setFromRotationMatrix(basis);

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e2925, roughness: 0.42, metalness: 0.45 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xee4222, roughness: 0.32, metalness: 0.18 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0x5c6b64, roughness: 0.48, metalness: 0.35 });

  const span = ROAD_HALF_WIDTH * 2 + 4.4;
  const h = 6.2;

  // Sculpted angled A-frame red/dark legs on left & right
  for (const side of [-1, 1]) {
    const innerLeg = new THREE.Mesh(new THREE.BoxGeometry(1.0, h + 1.0, 0.9), darkMat);
    innerLeg.position.set(0, h * 0.48, side * (span * 0.5 + 0.25));
    innerLeg.castShadow = true;
    group.add(innerLeg);

    const outerStrut = new THREE.Mesh(new THREE.BoxGeometry(1.45, h * 0.88, 0.72), redMat);
    outerStrut.position.set(-0.08, h * 0.40, side * (span * 0.5 + 1.15));
    outerStrut.rotation.x = side * -0.18;
    outerStrut.castShadow = true;
    group.add(outerStrut);
  }

  // Main overhead fascia beam + top canopy cap
  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.35, span + 2.2), darkMat);
  beam.position.set(0, h, 0);
  beam.castShadow = true;
  group.add(beam);

  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, span + 2.8), capMat);
  roofCap.position.set(0, h + 1.28, 0);
  group.add(roofCap);

  const redTrim = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.16, span + 2.5), redMat);
  redTrim.position.set(0, h + 1.08, 0);
  group.add(redTrim);

  // Left & Right GIT.GP crisp off-white signboards facing approaching car (-X)
  const boardTex = createStartBoardTexture();
  const boardMat = new THREE.MeshStandardMaterial({
    map: boardTex,
    roughness: 0.34,
    metalness: 0.04,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: boardTex,
    emissiveIntensity: 0.18,
  });
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.15), boardMat);
    panel.position.set(-0.69, h, side * 6.95);
    panel.rotation.y = -Math.PI / 2;
    group.add(panel);
  }

  // Center F1 5-Red-Light Pod Housing with dot-matrix lenses + glowing bloom halos
  const podBox = new THREE.Mesh(new THREE.BoxGeometry(1.52, 2.25, 6.7), darkMat);
  podBox.position.set(-0.08, h, 0);
  group.add(podBox);

  const ledTex = createLedPodTexture();
  const haloTex = createGlowHaloTexture();
  const startLights = [];
  const startHalos = [];

  for (let i = 0; i < 5; i++) {
    const z = (i - 2) * 1.24;
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.18, 24), darkMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.set(-0.82, h, z);
    group.add(rim);

    const lensMat = new THREE.MeshStandardMaterial({
      color: 0x3b1210,
      map: ledTex,
      emissive: new THREE.Color(0xff2c10),
      emissiveMap: ledTex,
      emissiveIntensity: 0.0,
      roughness: 0.2,
    });
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 0.20, 24), lensMat);
    lens.rotation.z = Math.PI / 2;
    lens.position.set(-0.84, h, z);
    group.add(lens);
    startLights.push(lensMat);

    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), haloMat);
    halo.position.set(-0.96, h, z);
    halo.rotation.y = -Math.PI / 2;
    group.add(halo);
    startHalos.push(haloMat);
  }

  // Painted white start line & F1 grid box aligned to car start position (s = startS - 8.2)
  const gridMat = new THREE.MeshBasicMaterial({ color: 0xf8f8f2, side: THREE.DoubleSide });
  const startLine = new THREE.Mesh(new THREE.PlaneGeometry(0.58, ROAD_HALF_WIDTH * 2), gridMat);
  startLine.rotation.x = -Math.PI / 2;
  startLine.position.set(-5.2, 0.038, 0);
  group.add(startLine);

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 0.22), gridMat);
    rail.rotation.x = -Math.PI / 2;
    rail.position.set(-8.6, 0.038, side * 1.92);
    group.add(rail);
  }
  const frontBar = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 4.06), gridMat);
  frontBar.rotation.x = -Math.PI / 2;
  frontBar.position.set(-5.8, 0.038, 0);
  group.add(frontBar);

  return { group, startLights, startHalos };
}

function buildFinishGantry(track) {
  const sample = track.sampleAt(track.finishS);
  const group = new THREE.Group();
  group.position.copy(sample.pos);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sample.tangent, sample.up, sample.right));

  const darkMat = new THREE.MeshStandardMaterial({ color: 0x162822, roughness: 0.4, metalness: 0.45 });
  const span = ROAD_HALF_WIDTH * 2 + 4.0;
  const h = 7.0;

  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, h + 0.8, 1.1), darkMat);
    leg.position.set(0, h * 0.5, side * (span * 0.5 + 0.3));
    group.add(leg);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.2, span + 1.4), darkMat);
  beam.position.set(0, h, 0);
  group.add(beam);

  const tex = createSignTexture('FINISH · 52 WKS', 'GIT.GP', '#d2ff47', '#13241f');
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: tex,
    emissiveIntensity: 0.35,
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(span - 0.6, 1.85), mat);
  sign.position.set(-0.57, h, 0);
  sign.rotation.y = -Math.PI / 2;
  group.add(sign);

  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const ctx = c.getContext('2d');
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 2; x++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#fcfcf9' : '#121f1a';
      ctx.fillRect(x * 32, y * 32, 32, 32);
    }
  }
  const chkTex = new THREE.CanvasTexture(c);
  const chk = new THREE.Mesh(
    new THREE.PlaneGeometry(1.8, ROAD_HALF_WIDTH * 2),
    new THREE.MeshBasicMaterial({ map: chkTex, side: THREE.DoubleSide })
  );
  chk.rotation.x = -Math.PI / 2;
  chk.position.set(0, 0.04, 0);
  group.add(chk);

  return group;
}

// Overhead Month Gantries ("12 DEC 2025 ^")
function buildMonthGantries(track) {
  const group = new THREE.Group();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x263833, roughness: 0.45, metalness: 0.55 });
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  let lastMonth = -1;
  for (let w = 1; w < 52; w++) {
    const day = track.calendar.days[w * 7];
    if (!day) continue;
    const m = Number(day.date.slice(5, 7)) - 1;
    const yr = day.date.slice(0, 4);
    if (m === lastMonth) continue;
    lastMonth = m;

    const s = track.sForWeek(w);
    const sample = track.sampleAt(s);
    if (sample.isBridge) continue;

    const g = new THREE.Group();
    g.position.copy(sample.pos);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(sample.tangent, sample.up, sample.right));

    const side = w % 2 === 0 ? 1 : -1;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.22, 7.6, 8), poleMat);
    pole.position.set(0, 3.8, side * (ROAD_HALF_WIDTH + 1.9));
    g.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 7.8), poleMat);
    arm.position.set(0, 7.2, side * (ROAD_HALF_WIDTH - 1.8));
    g.add(arm);

    const tex = createMonthSignTexture(String(m + 1).padStart(2, '0'), months[m] || '', yr);
    const signMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: tex,
      emissiveIntensity: 0.22,
      roughness: 0.42,
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.45, 5.8), [
      poleMat,
      signMat,
      poleMat,
      poleMat,
      poleMat,
      poleMat,
    ]);
    board.position.set(0, 6.7, side * (ROAD_HALF_WIDTH - 3.6));
    g.add(board);

    group.add(g);
  }
  return group;
}

// Streak Portals
function buildStreakPortals(track) {
  const group = new THREE.Group();
  const portalGlowMats = [];
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1d352e, roughness: 0.38, metalness: 0.55 });
  const span = ROAD_HALF_WIDTH * 2 + 2.4;
  const h = 6.4;

  for (const p of track.portals) {
    const g = new THREE.Group();
    g.position.copy(p.sample.pos);
    g.quaternion.setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(p.sample.tangent, p.sample.up, p.sample.right)
    );

    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x4be374,
      emissive: new THREE.Color(0x63f58a),
      emissiveIntensity: 1.2,
      roughness: 0.2,
    });
    portalGlowMats.push(glowMat);

    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, h, 0.75), frameMat);
      col.position.set(0, h * 0.5, side * (span * 0.5));
      g.add(col);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.84, h - 0.6, 0.22), glowMat);
      strip.position.set(0, h * 0.5, side * (span * 0.5 - 0.34));
      g.add(strip);
    }

    const top = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, span + 0.8), frameMat);
    top.position.set(0, h + 0.3, 0);
    g.add(top);

    const topStrip = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, span - 0.2), glowMat);
    topStrip.position.set(0, h - 0.16, 0);
    g.add(topStrip);

    group.add(g);
  }
  return { group, portalGlowMats };
}

// Suspension Bridges
function buildSuspensionBridges(track) {
  const group = new THREE.Group();
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0xec4824, roughness: 0.36, metalness: 0.25 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xe6ede9, roughness: 0.28, metalness: 0.7 });
  const deckSpan = ROAD_HALF_WIDTH + 2.4;

  for (const c of track.crossings) {
    const lenS = c.endS - c.startS;
    if (lenS < 80) continue;

    const tFracs = [0.28, 0.72];
    const towerTops = [[], []];

    for (const tf of tFracs) {
      const sample = track.sampleAt(c.startS + lenS * tf);
      const pylonH = 44 + Math.min(24, c.lengthDays * 0.55);

      const g = new THREE.Group();
      g.position.copy(sample.pos);
      g.quaternion.setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(sample.tangent, new THREE.Vector3(0, 1, 0), sample.right)
      );

      for (const side of [-1, 1]) {
        const z = side * deckSpan;
        const col = new THREE.Mesh(new THREE.BoxGeometry(2.6, pylonH + sample.pos.y + 4, 2.2), pylonMat);
        col.position.set(0, (pylonH - sample.pos.y) * 0.5 - 2, z);
        col.castShadow = true;
        g.add(col);

        const worldTop = sample.pos
          .clone()
          .addScaledVector(sample.right, z)
          .add(new THREE.Vector3(0, pylonH - 2, 0));
        towerTops[side < 0 ? 0 : 1].push(worldTop);
      }

      for (const yBar of [pylonH - 4, pylonH * 0.58]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.1, deckSpan * 2), pylonMat);
        bar.position.set(0, yBar, 0);
        g.add(bar);
      }

      if (tf < 0.5) {
        const tex = createSignTexture(`${c.lengthDays} DAYS OFF`, 'BRIDGE BAY', '#ffd93d', '#182620');
        const bMat = new THREE.MeshStandardMaterial({
          map: tex,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: tex,
          emissiveIntensity: 0.25,
        });
        const banner = new THREE.Mesh(new THREE.PlaneGeometry(deckSpan * 1.7, 3.2), bMat);
        banner.position.set(-1.05, 11.5, 0);
        banner.rotation.y = -Math.PI / 2;
        g.add(banner);
      }

      group.add(g);
    }

    const startSample = track.sampleAt(c.startS);
    const endSample = track.sampleAt(c.endS);

    for (let sIdx = 0; sIdx < 2; sIdx++) {
      const side = sIdx === 0 ? -1 : 1;
      const z = side * deckSpan;
      const pStart = startSample.pos.clone().addScaledVector(startSample.right, z).add(new THREE.Vector3(0, 1.5, 0));
      const pTop1 = towerTops[sIdx][0];
      const pTop2 = towerTops[sIdx][1];
      const pEnd = endSample.pos.clone().addScaledVector(endSample.right, z).add(new THREE.Vector3(0, 1.5, 0));

      const midSag = pTop1.clone().lerp(pTop2, 0.5);
      midSag.y = Math.max(startSample.pos.y + 18, (pTop1.y + pTop2.y) * 0.5 - 24);

      const curve = new THREE.CatmullRomCurve3([pStart, pTop1, midSag, pTop2, pEnd]);
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.32, 6, false), cableMat));

      const hangers = 14;
      for (let h = 1; h < hangers; h++) {
        const frac = h / hangers;
        const deckSample = track.sampleAt(c.startS + lenS * frac);
        const topPt = curve.getPoint(frac);
        const botPt = deckSample.pos.clone().addScaledVector(deckSample.right, z);
        const len = Math.max(1, topPt.y - botPt.y);
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, len, 5), cableMat);
        rod.position.set(botPt.x, botPt.y + len * 0.5, botPt.z);
        group.add(rod);
      }
    }
  }

  return group;
}

// Luminous Rounded-Corner Architectural Emerald Glass Skyscrapers (matches final_step_105.png!)
function buildSkyscrapers(track) {
  const group = new THREE.Group();
  const facadeTex = createGlassFacadeTexture();
  const emissiveTex = createGlassEmissiveTexture();

  // Luminous sunlit sage-to-emerald architectural glass tints (bright, NEVER dark muddy black!)
  const levelColors = [
    new THREE.Color('#d2edd0'),
    new THREE.Color('#bce5b8'),
    new THREE.Color('#9cdba0'),
    new THREE.Color('#7ec989'),
    new THREE.Color('#66b877'),
  ];

  const baseGlassMat = new THREE.MeshPhysicalMaterial({
    map: facadeTex,
    emissive: new THREE.Color(0x9effb2),
    emissiveMap: emissiveTex,
    emissiveIntensity: 0.0, // Clean sunlit glass by day; glowing offices at night!
    roughness: 0.16,
    metalness: 0.14,
    clearcoat: 0.65,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
  });

  const slabMat = new THREE.MeshStandardMaterial({ color: 0xdbe7d4, roughness: 0.55, metalness: 0.1 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff3f26 });

  const bodyBuckets = [[], [], [], [], []];
  const capParts = [];
  const beaconParts = [];
  const roofLabels = [];

  for (const t of track.towers) {
    const h = t.height;
    const w = t.width;
    const d = t.depth;
    const lvl = Math.max(0, Math.min(4, t.level));

    const addRounded = (bw, bh, bd, ox, oy, oz, rad = 3.4) => {
      const g = createRoundedTowerGeometry(bw, bd, bh, rad);
      g.translate(t.x + ox, oy, t.z + oz);
      bodyBuckets[lvl].push(g);
    };

    if (t.kind === 0) {
      addRounded(w, h, d, 0, 0, 0, 3.8);
    } else if (t.kind === 1) {
      addRounded(w, h * 0.64, d, 0, 0, 0, 3.6);
      addRounded(w * 0.74, h * 0.36, d * 0.74, 0, h * 0.64, 0, 3.0);
    } else if (t.kind === 2) {
      addRounded(w * 1.06, h * 0.34, d * 1.06, 0, 0, 0, 3.8);
      addRounded(w * 0.72, h * 0.66, d * 0.88, -w * 0.1, h * 0.34, 0, 3.2);
    } else if (t.kind === 3) {
      addRounded(w * 0.96, h, d * 0.96, 0, 0, 0, Math.min(w, d) * 0.28);
    } else {
      addRounded(w * 0.94, h * 0.78, d * 0.94, 0, 0, 0, 3.5);
      addRounded(w * 0.58, h * 0.22, d * 0.66, w * 0.12, h * 0.78, -d * 0.06, 2.4);
    }

    // Crisp pale-sage rooftop parapet cap
    const cap = createRoundedTowerGeometry(w * 0.82, d * 0.82, 1.3, 2.8);
    cap.translate(t.x, h, t.z);
    capParts.push(cap);

    if (h > 52) {
      const spire = new THREE.CylinderGeometry(0.18, 0.28, 5.8, 6);
      spire.translate(t.x, h + 4.1, t.z);
      capParts.push(spire.toNonIndexed());

      const bulb = new THREE.SphereGeometry(0.65, 8, 6);
      bulb.translate(t.x, h + 7.2, t.z);
      beaconParts.push(bulb.toNonIndexed());
    }

    if (t.isPeak) {
      const tex = createSignTexture(`${t.count} COMMITS`, t.date, '#d2ff47', '#132620');
      const bMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: tex,
        emissiveIntensity: 0.45,
        side: THREE.DoubleSide,
      });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(34, 9.5), bMat);
      board.position.set(t.x, h + 8.5, t.z);
      board.rotation.y = Math.PI * 0.25;
      group.add(board);
    } else if (t.dayIndex % 11 === 0 && h > 32) {
      roofLabels.push(t);
    }
  }

  const levelGlassMats = [];
  for (let lvl = 0; lvl < 5; lvl++) {
    if (!bodyBuckets[lvl].length) continue;
    const merged = mergeGeometries(bodyBuckets[lvl], false);
    const mat = baseGlassMat.clone();
    mat.color = levelColors[lvl];
    const mesh = new THREE.Mesh(merged, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    levelGlassMats.push(mat);
  }

  if (capParts.length) {
    const capMesh = new THREE.Mesh(mergeGeometries(capParts, false), slabMat);
    capMesh.receiveShadow = true;
    group.add(capMesh);
  }

  if (beaconParts.length) {
    group.add(new THREE.Mesh(mergeGeometries(beaconParts, false), beaconMat));
  }

  const padGeo = new THREE.PlaneGeometry(14, 14);
  padGeo.rotateX(-Math.PI / 2);
  for (const t of roofLabels.slice(0, 18)) {
    const tex = createRooftopNumberTexture(String(t.dayOfMonth));
    const m = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: tex }));
    m.position.set(t.x, t.height + 1.38, t.z);
    group.add(m);
  }

  return { group, levelGlassMats, beaconMat };
}

// Realistic Curved Coastal Palm Tree Geometry (curved trunk + gracefully arching feathery fronds!)
function createPalmTreeGeometries() {
  // Curved tapering trunk
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.32, 3.0, 0.14),
    new THREE.Vector3(0.55, 6.2, 0.22),
    new THREE.Vector3(0.42, 8.8, 0.16),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 10, 0.26, 7, false);
  // Taper trunk radius slightly toward top
  const tp = trunkGeo.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    const center = trunkCurve.getPoint(THREE.MathUtils.clamp(y / 8.8, 0, 1));
    const taper = 1.45 - 0.72 * THREE.MathUtils.clamp(y / 8.8, 0, 1);
    tp.setX(i, center.x + (tp.getX(i) - center.x) * taper);
    tp.setZ(i, center.z + (tp.getZ(i) - center.z) * taper);
  }
  trunkGeo.computeVertexNormals();

  // 10 gracefully arching multi-segment palm fronds radiating from crown (0.42, 8.7, 0.16)
  const crownParts = [];
  const frondCount = 10;
  for (let f = 0; f < frondCount; f++) {
    const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.22;
    const lift = f % 2 === 0 ? 1.25 : 0.65;
    const reach = f % 2 === 0 ? 4.3 : 3.6;

    // Arching blade made of 4 quad segments tapering to a drooping tip
    const segs = 4;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = t * reach;
      const y = 8.7 + Math.sin(t * Math.PI * 0.78) * lift - t * t * 1.45;
      const w = Math.sin(t * Math.PI) * 0.78 + 0.08;
      pts.push({ r, y, w });
    }

    const pos = [];
    const idx = [];
    for (let s = 0; s <= segs; s++) {
      const { r, y, w } = pts[s];
      // Left edge, midrib (slightly raised), right edge -> V-folded palm frond!
      pos.push(r, y - 0.14, -w);
      pos.push(r, y + 0.06, 0);
      pos.push(r, y - 0.14, w);
      if (s > 0) {
        const p0 = (s - 1) * 3;
        const p1 = s * 3;
        idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1);
        idx.push(p0 + 1, p1 + 1, p0 + 2, p0 + 2, p1 + 1, p1 + 2);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setIndex(idx);
    fg.rotateY(yaw);
    fg.translate(0.42, 0, 0.16);
    fg.computeVertexNormals();
    crownParts.push(fg.toNonIndexed());
  }

  return { trunkGeo, crownGeo: mergeGeometries(crownParts, false) };
}

function buildPropsAndLand(track) {
  const group = new THREE.Group();

  if (!track.isOffshore) {
    const landMat = new THREE.MeshStandardMaterial({ color: 0x5c8b68, roughness: 0.90, metalness: 0.02 });
    const shoreMat = new THREE.MeshStandardMaterial({ color: 0xe3dcc6, roughness: 0.86 });
    const landBoxes = [];
    const shoreBoxes = [];

    for (let w = 0; w < 53; w++) {
      let inBridge = false;
      for (const c of track.crossings) {
        if (w >= c.startWeek - 0.1 && w <= c.endWeek + 0.1) {
          inBridge = true;
          break;
        }
      }
      if (inBridge) continue;

      const x = weekToX(w + 0.5);
      const land = new THREE.BoxGeometry(CELL + 8, 5.2, 7 * CELL + 80);
      land.translate(x, -0.4, 0);
      landBoxes.push(land);

      const shore = new THREE.BoxGeometry(CELL + 18, 2.2, 7 * CELL + 110);
      shore.translate(x, -0.6, 0);
      shoreBoxes.push(shore);
    }

    if (landBoxes.length) {
      const m1 = new THREE.Mesh(mergeGeometries(landBoxes, false), landMat);
      m1.receiveShadow = true;
      group.add(m1);
      const m2 = new THREE.Mesh(mergeGeometries(shoreBoxes, false), shoreMat);
      m2.receiveShadow = true;
      group.add(m2);
    }
  }

  // Lush Coastal Palm Trees
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a6246, roughness: 0.85 });
  const frondMat = new THREE.MeshStandardMaterial({
    color: 0x458b4e,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });

  const treePositions = [];
  for (const sp of track.treeSpots) {
    if (sp.seed % 3 === 0) continue;
    treePositions.push({
      x: sp.x + (((sp.seed * 37) % 24) - 12),
      y: 2.2,
      z: sp.z + (((sp.seed * 53) % 24) - 12),
      scale: 0.88 + ((sp.seed * 19) % 45) / 100,
      rot: (sp.seed * 1.7) % (Math.PI * 2),
    });
  }
  if (!track.isOffshore) {
    for (let i = 28; i < track.knotCount - 28; i += 24) {
      if (track.bridgeFlags[i]) continue;
      const side = (i / 24) % 2 === 0 ? 1 : -1;
      const p = track.pts[i];
      const r = track.rights[i];
      treePositions.push({
        x: p.x + r.x * side * (ROAD_HALF_WIDTH + 4.4),
        y: Math.max(2.0, p.y - 1.1),
        z: p.z + r.z * side * (ROAD_HALF_WIDTH + 4.4),
        scale: 0.92 + ((i * 13) % 35) / 100,
        rot: i * 0.7,
      });
    }
  }

  if (treePositions.length) {
    const { trunkGeo, crownGeo } = createPalmTreeGeometries();
    const instTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    const instCrown = new THREE.InstancedMesh(crownGeo, frondMat, treePositions.length);
    const dummy = new THREE.Object3D();

    treePositions.forEach((tp, idx) => {
      dummy.position.set(tp.x, tp.y, tp.z);
      dummy.rotation.set(0, tp.rot, 0.05);
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      instTrunk.setMatrixAt(idx, dummy.matrix);
      instCrown.setMatrixAt(idx, dummy.matrix);
    });
    group.add(instTrunk, instCrown);
  }

  // Sleek Curved Streetlamps
  const lampCount = Math.floor(track.knotCount / 36);
  const poleParts = [];
  const poleVert = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 6);
  poleVert.translate(0, 3.1, 0);
  const poleArm = new THREE.BoxGeometry(0.12, 0.12, 2.0);
  poleArm.translate(0, 6.1, -0.9);
  poleParts.push(poleVert.toNonIndexed(), poleArm.toNonIndexed());
  const lampPostGeo = mergeGeometries(poleParts, false);
  const lampPostMat = new THREE.MeshStandardMaterial({ color: 0x384b45, roughness: 0.38, metalness: 0.65 });
  const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0xfff3cb });
  const bulbGeo = new THREE.BoxGeometry(0.32, 0.12, 0.72);

  const instLamps = new THREE.InstancedMesh(lampPostGeo, lampPostMat, lampCount);
  const instBulbs = new THREE.InstancedMesh(bulbGeo, lampBulbMat, lampCount);
  const dummy = new THREE.Object3D();
  const basis = new THREE.Matrix4();

  for (let k = 0; k < lampCount; k++) {
    const idx = Math.min(track.knotCount - 1, k * 36 + 12);
    const side = k % 2 === 0 ? 1 : -1;
    const p = track.pts[idx];
    const u = track.ups[idx];
    const r = track.rights[idx];

    dummy.position.copy(p).addScaledVector(r, side * (ROAD_HALF_WIDTH + 1.55));
    const zAxis = r.clone().multiplyScalar(side);
    const xAxis = new THREE.Vector3().crossVectors(u, zAxis).normalize();
    basis.makeBasis(xAxis, u, zAxis);
    dummy.quaternion.setFromRotationMatrix(basis);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    instLamps.setMatrixAt(k, dummy.matrix);

    const bulbPos = dummy.position
      .clone()
      .addScaledVector(u, 6.02)
      .addScaledVector(zAxis, -1.65);
    dummy.position.copy(bulbPos);
    dummy.updateMatrix();
    instBulbs.setMatrixAt(k, dummy.matrix);
  }
  group.add(instLamps, instBulbs);

  // Guardrail glowing amber/lime reflector studs
  const studCount = Math.floor(track.knotCount / 8) * 2;
  const studGeo = new THREE.BoxGeometry(0.32, 0.12, 0.08);
  const studMat = new THREE.MeshBasicMaterial({ color: 0xe6ff7a });
  const instStuds = new THREE.InstancedMesh(studGeo, studMat, studCount);
  let si = 0;
  for (let i = 0; i < track.knotCount && si < studCount - 1; i += 8) {
    const p = track.pts[i];
    const r = track.rights[i];
    const u = track.ups[i];
    const t = track.tangents[i];
    basis.makeBasis(t, u, r);
    for (const side of [-1, 1]) {
      dummy.position.copy(p).addScaledVector(r, side * (ROAD_HALF_WIDTH + 0.92)).addScaledVector(u, 0.62);
      dummy.quaternion.setFromRotationMatrix(basis);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      instStuds.setMatrixAt(si++, dummy.matrix);
    }
  }
  group.add(instStuds);

  // Glowing Yellow Turn Chevron Boards + F1 100m / 50m Brake Distance Marker Boards!
  const chevTex = createChevronTexture();
  const chevMat = new THREE.MeshStandardMaterial({
    map: chevTex,
    emissive: new THREE.Color(0xffd93d),
    emissiveMap: chevTex,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  const chevGeo = new THREE.BoxGeometry(0.18, 1.45, 3.2);
  const brake100Mat = new THREE.MeshStandardMaterial({ map: createBrakeBoardTexture(100), roughness: 0.4 });
  const brake50Mat = new THREE.MeshStandardMaterial({ map: createBrakeBoardTexture(50), roughness: 0.4 });
  const brakeGeo = new THREE.BoxGeometry(0.14, 1.15, 1.15);
  let lastChev = -40;
  let lastBrakeTurn = -80;
  for (let i = 24; i < track.knotCount - 24; i += 4) {
    const curv = track.curvatures[i];
    if (Math.abs(curv) > 0.0042 && i - lastChev > 14) {
      lastChev = i;
      const outerSide = curv > 0 ? -1 : 1;
      const p = track.pts[i];
      const r = track.rights[i];
      const u = track.ups[i];
      const t = track.tangents[i];

      const board = new THREE.Mesh(chevGeo, chevMat);
      board.position.copy(p).addScaledVector(r, outerSide * (ROAD_HALF_WIDTH + 1.45)).addScaledVector(u, 1.55);
      basis.makeBasis(t, u, r);
      board.quaternion.setFromRotationMatrix(basis);
      board.rotateY(outerSide * -0.42);
      group.add(board);

      // Place 100m and 50m FIA brake marker boards before major turns
      if (i - lastBrakeTurn > 70) {
        lastBrakeTurn = i;
        for (const [distM, matB] of [[100, brake100Mat], [50, brake50Mat]]) {
          const bS = track.arcLen[i] - distM;
          if (bS > track.startS + 30) {
            const bs = track.sampleAt(bS);
            const bm = new THREE.Mesh(brakeGeo, matB);
            bm.position.copy(bs.pos).addScaledVector(bs.right, outerSide * (ROAD_HALF_WIDTH + 1.5)).addScaledVector(bs.up, 1.45);
            basis.makeBasis(bs.tangent, bs.up, bs.right);
            bm.quaternion.setFromRotationMatrix(basis);
            group.add(bm);
          }
        }
      }
    }
  }

  // Distant coastal hills
  const mtnMat = new THREE.MeshStandardMaterial({ color: 0x628b7f, roughness: 0.95, flatShading: true });
  const mtnParts = [];
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const rx = Math.cos(a) * 3200;
    const rz = Math.sin(a) * 1650;
    const rad = 180 + ((k * 73) % 190);
    const mh = 110 + ((k * 97) % 165);
    const cone = new THREE.ConeGeometry(rad, mh, 6);
    cone.translate(rx, mh * 0.42 - 12, rz);
    mtnParts.push(cone.toNonIndexed());
  }
  group.add(new THREE.Mesh(mergeGeometries(mtnParts, false), mtnMat));

  // Sailboats & Buoys
  const buoyGeo = new THREE.ConeGeometry(1.1, 2.8, 6);
  const buoyMat = new THREE.MeshStandardMaterial({ color: 0xf33919, roughness: 0.4 });
  const sailMat = new THREE.MeshStandardMaterial({ color: 0xfcfcf9, roughness: 0.5, side: THREE.DoubleSide });
  for (let k = 0; k < 16; k++) {
    const bx = weekToX((k * 3.3 + 2) % 52);
    const bz = (k % 2 === 0 ? 1 : -1) * (390 + (k * 47) % 340);
    if (k % 3 === 0) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(7.5, 1.6, 2.4), buoyMat);
      hull.position.y = 0.6;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(3.4, 9.5, 3), sailMat);
      sail.position.set(0.4, 5.8, 0);
      sail.scale.set(0.18, 1, 1);
      boat.add(hull, sail);
      boat.position.set(bx, 0, bz);
      boat.rotation.y = k * 1.1;
      group.add(boat);
    } else {
      const buoy = new THREE.Mesh(buoyGeo, buoyMat);
      buoy.position.set(bx, 1.1, bz);
      group.add(buoy);
    }
  }

  return { group, lampBulbMat, chevMat };
}

export function buildWorld(scene, track) {
  const root = new THREE.Group();
  scene.add(root);

  const sky = createSkyDome();
  root.add(sky.mesh);

  const water = createWaterMesh();
  root.add(water.mesh);

  // Asphalt Road Deck
  const asphaltTex = createAsphaltTexture();
  const roadGeo = buildRibbonGeometry(track, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0, 1, 0.055, 2);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltTex,
    roughness: 0.76,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });
  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  root.add(roadMesh);

  // Red/White FIA Kerbs
  const kerbTex = createKerbTexture();
  const kerbMat = new THREE.MeshStandardMaterial({
    map: kerbTex,
    roughness: 0.65,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const kerbL = new THREE.Mesh(
    buildRibbonGeometry(track, -(ROAD_HALF_WIDTH + 0.98), -ROAD_HALF_WIDTH, 0.03, 1, 0.16, 2),
    kerbMat
  );
  const kerbR = new THREE.Mesh(
    buildRibbonGeometry(track, ROAD_HALF_WIDTH, ROAD_HALF_WIDTH + 0.98, 0.03, 1, 0.16, 2),
    kerbMat
  );
  kerbL.receiveShadow = true;
  kerbR.receiveShadow = true;
  root.add(kerbL, kerbR);

  // Vivid Teal-Green FIA Run-off Aprons
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x2ba072,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  const apronL = new THREE.Mesh(
    buildRibbonGeometry(track, -(ROAD_HALF_WIDTH + 1.85), -(ROAD_HALF_WIDTH + 0.95), 0.015, 1, 0.05, 3),
    apronMat
  );
  const apronR = new THREE.Mesh(
    buildRibbonGeometry(track, ROAD_HALF_WIDTH + 0.95, ROAD_HALF_WIDTH + 1.85, 0.015, 1, 0.05, 3),
    apronMat
  );
  apronL.receiveShadow = true;
  apronR.receiveShadow = true;
  root.add(apronL, apronR);

  // Two-Tone Metallic Slate/White FIA Barriers
  const railTex = createBarrierTexture();
  const railMat = new THREE.MeshStandardMaterial({
    map: railTex,
    roughness: 0.36,
    metalness: 0.42,
    envMapIntensity: 1.1,
  });
  const railL = new THREE.Mesh(buildBarrierGeometry(track, -1, ROAD_HALF_WIDTH + 1.0, 1.02, 0.52, 3), railMat);
  const railR = new THREE.Mesh(buildBarrierGeometry(track, 1, ROAD_HALF_WIDTH + 1.0, 1.02, 0.52, 3), railMat);
  railL.receiveShadow = true;
  railR.receiveShadow = true;
  root.add(railL, railR);

  const deckMat = new THREE.MeshStandardMaterial({
    color: 0x344641,
    roughness: 0.75,
    metalness: 0.2,
    side: THREE.DoubleSide,
  });
  root.add(new THREE.Mesh(buildDeckSlabGeometry(track), deckMat));

  const startGantry = buildStartGantry(track);
  root.add(startGantry.group);
  root.add(buildFinishGantry(track));
  root.add(buildMonthGantries(track));

  const portals = buildStreakPortals(track);
  root.add(portals.group);
  root.add(buildSuspensionBridges(track));

  const skyscrapers = buildSkyscrapers(track);
  root.add(skyscrapers.group);

  const props = buildPropsAndLand(track);
  root.add(props.group);

  return {
    root,
    sky,
    water,
    startLights: startGantry.startLights,
    startHalos: startGantry.startHalos,
    levelGlassMats: skyscrapers.levelGlassMats,
    portalGlowMats: portals.portalGlowMats,
    lampBulbMat: props.lampBulbMat,
    chevMat: props.chevMat,
    update(time, nightMix, sunDir) {
      water.material.uniforms.uTime.value = time;
      water.material.uniforms.uNight.value = nightMix;
      water.material.uniforms.uSunDir.value.copy(sunDir);

      sky.material.uniforms.uTime.value = time;
      sky.material.uniforms.uNight.value = nightMix;
      sky.material.uniforms.uSunDir.value.copy(sunDir);

      // Luminous daytime glass (0 emissive) -> warm glowing offices at night!
      const glassEm = nightMix * 0.92;
      for (const m of skyscrapers.levelGlassMats) {
        m.emissiveIntensity = glassEm;
      }

      const pulse = 1.1 + Math.sin(time * 5.0) * 0.3 + nightMix * 0.8;
      for (const m of portals.portalGlowMats) {
        m.emissiveIntensity = pulse;
      }
      props.chevMat.emissiveIntensity = 0.55 + nightMix * 0.85;
      // Subtle aviation beacon pulse on tall skyscrapers
      const bPulse = 0.55 + 0.45 * Math.sin(time * 4.2);
      skyscrapers.beaconMat.color.setRGB(1.0, 0.18 * bPulse, 0.10 * bPulse);
    },
    setStartLightCount(count) {
      for (let i = 0; i < startGantry.startLights.length; i++) {
        const lit = count > 0 && i < count;
        startGantry.startLights[i].emissiveIntensity = lit ? 3.2 : 0.0;
        startGantry.startLights[i].color.setHex(lit ? 0xff4824 : 0x3b1210);
        startGantry.startHalos[i].opacity = lit ? 0.92 : 0.0;
      }
    },
    dispose() {
      scene.remove(root);
      root.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m.map) m.map.dispose();
            if (m.emissiveMap) m.emissiveMap.dispose();
            m.dispose();
          }
        }
      });
    },
  };
}
