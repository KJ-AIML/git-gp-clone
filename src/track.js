import * as THREE from 'three';

// Matches git.gp's verified track constants:
// - 88 m per week column
// - 53 weeks (x from -0.375 to 52.375 weeks -> ~4.64 km span)
// - 48 spline samples per week -> 2,533 knots
// - Road half-width 8.8 m (17.6 m total), clearance 15 m for skyscrapers
// - Curvature clamp 0.0201, grade clamp 11.35%, banking clamp +/-0.119 rad (~6.8 deg)

export const CELL = 88;
export const WEEK_START = -0.375;
export const WEEK_END = 52.375;
export const SAMPLES_PER_WEEK = 48;
export const ROAD_HALF_WIDTH = 8.8;
export const TOWER_SETBACK = 15.0;

export function weekToX(w) {
  return (w - 26) * CELL;
}

export function rowToZ(r) {
  return (r - 3) * CELL;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Uniform cubic B-spline basis evaluation
function evalBSpline(ctrl, t) {
  const n = ctrl.length;
  const u = clamp(t, 0, n - 1);
  const i = Math.min(Math.floor(u), n - 2);
  const f = u - i;
  const p0 = ctrl[Math.max(0, i - 1)];
  const p1 = ctrl[i];
  const p2 = ctrl[Math.min(n - 1, i + 1)];
  const p3 = ctrl[Math.min(n - 1, i + 2)];

  const f2 = f * f;
  const f3 = f2 * f;
  const b0 = (-f3 + 3 * f2 - 3 * f + 1) / 6;
  const b1 = (3 * f3 - 6 * f2 + 4) / 6;
  const b2 = (-3 * f3 + 3 * f2 + 3 * f + 1) / 6;
  const b3 = f3 / 6;
  return b0 * p0 + b1 * p1 + b2 * p2 + b3 * p3;
}

// Dynamic Programming lateral router across weeks 0..52 (state space +/-11 quarter-weeks)
function solveCenterlineZ(calendar) {
  const WEEKS = 53;
  const HALF_STATE = 10; // -10..+10 in 0.25-row increments -> +/-2.5 rows (+/-220 m)
  const STATES = HALF_STATE * 2 + 1;
  const MAX_STEP = 4;

  // Build week-by-row density map
  const density = Array.from({ length: WEEKS }, () => new Float32Array(7));
  for (const d of calendar.days) {
    if (d.week < WEEKS) {
      density[d.week][d.dow] = d.count;
    }
  }

  // Cost of placing centerline at quarter-row q in week w
  function cellCost(w, q) {
    const row = 3 + q * 0.25;
    let cost = 0;
    for (let r = 0; r < 7; r++) {
      const c = density[w][r];
      if (c > 0) {
        const dist = Math.abs(row - r);
        if (dist < 0.72) {
          cost += (1.2 - dist) * (3.5 + Math.log1p(c) * 2.2);
        }
      }
    }
    // Gentle centering pull so track doesn't drift off the calendar
    cost += (q * 0.25) * (q * 0.25) * 0.14;
    // Slight sinusoidal aesthetic encouragement for offshore / sparse stretches
    if (calendar.totalCommits === 0) {
      const targetQ = Math.sin(w * 0.24) * 5.8 + Math.cos(w * 0.11) * 2.4;
      cost += Math.abs(q - targetQ) * 1.4;
    }
    return cost;
  }

  const dp = Array.from({ length: WEEKS }, () => new Float64Array(STATES).fill(1e18));
  const prev = Array.from({ length: WEEKS }, () => new Int16Array(STATES).fill(0));
  const prevSlope = Array.from({ length: WEEKS }, () => new Int16Array(STATES).fill(0));

  // Start near center row 3 (q = 0)
  for (let s = 0; s < STATES; s++) {
    const q = s - HALF_STATE;
    dp[0][s] = cellCost(0, q) + q * q * 1.6;
  }

  for (let w = 1; w < WEEKS; w++) {
    for (let s = 0; s < STATES; s++) {
      const q = s - HALF_STATE;
      const base = cellCost(w, q);
      let bestCost = 1e18;
      let bestPrev = HALF_STATE;
      let bestStep = 0;

      const lo = Math.max(0, s - MAX_STEP);
      const hi = Math.min(STATES - 1, s + MAX_STEP);
      for (let ps = lo; ps <= hi; ps++) {
        const step = s - ps;
        const accel = step - prevSlope[w - 1][ps];
        // Penalize abrupt kinks while rewarding flowing S-bends
        const smoothPen = step * step * 0.48 + accel * accel * 0.62;
        const cand = dp[w - 1][ps] + base + smoothPen;
        if (cand < bestCost) {
          bestCost = cand;
          bestPrev = ps;
          bestStep = step;
        }
      }
      dp[w][s] = bestCost;
      prev[w][s] = bestPrev;
      prevSlope[w][s] = bestStep;
    }
  }

  // Backtrack from best finish state near center
  let endState = HALF_STATE;
  let bestEnd = 1e18;
  for (let s = 0; s < STATES; s++) {
    const q = s - HALF_STATE;
    const c = dp[WEEKS - 1][s] + q * q * 0.9;
    if (c < bestEnd) {
      bestEnd = c;
      endState = s;
    }
  }

  const ctrlRows = new Array(WEEKS + 2);
  let cur = endState;
  for (let w = WEEKS - 1; w >= 0; w--) {
    ctrlRows[w + 1] = 3 + (cur - HALF_STATE) * 0.25;
    cur = prev[w][cur];
  }
  ctrlRows[0] = ctrlRows[1];
  ctrlRows[WEEKS + 1] = ctrlRows[WEEKS];
  return ctrlRows;
}

export function buildTrack(calendar) {
  const ctrlRows = solveCenterlineZ(calendar);
  const totalWeeks = WEEK_END - WEEK_START; // 52.75
  const knotCount = Math.round(totalWeeks * SAMPLES_PER_WEEK) + 1; // 2533

  // Identify bridge week ranges (gaps >= 14 days)
  const crossings = calendar.gaps.map((g, idx) => ({
    id: idx,
    startWeek: Math.max(0.5, g.startWeek + 0.15),
    endWeek: Math.min(51.5, g.endWeek - 0.15),
    lengthDays: g.length,
    midWeek: (g.startWeek + g.endWeek) * 0.5,
  })).filter((c) => c.endWeek - c.startWeek >= 1.4);

  const isOffshore = calendar.totalCommits === 0;

  // Weekly activity smoothed for subtle elevation modulation
  const weekCommits = new Float32Array(53);
  for (const d of calendar.days) {
    if (d.week < 53) weekCommits[d.week] += d.count;
  }

  // 1. Sample raw X, Z, Y along B-spline
  const pts = new Array(knotCount);
  const weeks = new Float32Array(knotCount);
  const bridgeFlags = new Uint8Array(knotCount);

  for (let i = 0; i < knotCount; i++) {
    const u = i / (knotCount - 1);
    const w = WEEK_START + u * totalWeeks;
    weeks[i] = w;
    const x = weekToX(w);

    // Map w in [-0.375, 52.375] to ctrlRows index [0.625, 53.375]
    const row = evalBSpline(ctrlRows, w + 1);
    const z = rowToZ(row);

    // Check bridge span
    let bridgeLift = 0;
    let onBridge = false;
    for (const c of crossings) {
      if (w >= c.startWeek && w <= c.endWeek) {
        onBridge = true;
        const bt = (w - c.startWeek) / (c.endWeek - c.startWeek);
        // Smooth suspension bridge deck arch
        bridgeLift = Math.sin(bt * Math.PI) * 14.5 + 3.5;
        break;
      }
    }
    bridgeFlags[i] = onBridge ? 1 : 0;

    // Elevation profile: base 7.5 m + rolling highway undulation + commit density hills
    const wIdx = clamp(Math.floor(w), 0, 52);
    const activity = Math.log1p(weekCommits[wIdx]);
    let y =
      7.5 +
      Math.sin(w * 0.19) * 3.8 +
      Math.cos(w * 0.085 + 0.7) * 2.6 +
      (isOffshore ? Math.sin(w * 0.31) * 2.2 : activity * 0.85) +
      bridgeLift;

    // Keep start/finish zones level and crisp
    const startBlend = clamp((w - 0.1) / 1.4, 0, 1);
    const endBlend = clamp((51.9 - w) / 1.4, 0, 1);
    const edge = Math.min(startBlend, endBlend);
    y = 7.5 * (1 - edge) + y * edge;

    pts[i] = new THREE.Vector3(x, y, z);
  }

  // Clamp road grade <= 11.35% (0.1135) with forward-backward relaxation
  const MAX_GRADE = 0.1135;
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i < knotCount; i++) {
      const dx = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      const maxDy = dx * MAX_GRADE;
      pts[i].y = clamp(pts[i].y, pts[i - 1].y - maxDy, pts[i - 1].y + maxDy);
    }
    for (let i = knotCount - 2; i >= 0; i--) {
      const dx = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z);
      const maxDy = dx * MAX_GRADE;
      pts[i].y = clamp(pts[i].y, pts[i + 1].y - maxDy, pts[i + 1].y + maxDy);
    }
  }

  // 2. Compute arc lengths, tangents, curvature, and road banking
  const arcLen = new Float64Array(knotCount);
  const tangents = new Array(knotCount);
  const curvatures = new Float32Array(knotCount);
  const banks = new Float32Array(knotCount);
  const rights = new Array(knotCount);
  const ups = new Array(knotCount);
  const grades = new Float32Array(knotCount);

  for (let i = 1; i < knotCount; i++) {
    arcLen[i] = arcLen[i - 1] + pts[i].distanceTo(pts[i - 1]);
  }
  const totalLength = arcLen[knotCount - 1];

  const worldUp = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < knotCount; i++) {
    const i0 = Math.max(0, i - 2);
    const i1 = Math.min(knotCount - 1, i + 2);
    const t = new THREE.Vector3().subVectors(pts[i1], pts[i0]).normalize();
    tangents[i] = t;
    grades[i] = t.y;
  }

  // Signed XZ curvature
  for (let i = 0; i < knotCount; i++) {
    const i0 = Math.max(0, i - 6);
    const i1 = Math.min(knotCount - 1, i + 6);
    const t0 = tangents[i0];
    const t1 = tangents[i1];
    const ds = Math.max(0.001, arcLen[i1] - arcLen[i0]);
    // 2D cross product in XZ plane: positive = turning right, negative = turning left
    const crossY = t0.z * t1.x - t0.x * t1.z;
    curvatures[i] = clamp(crossY / ds, -0.0201, 0.0201);
  }

  // Smooth banking from curvature clamped to +/-0.119 rad
  for (let i = 0; i < knotCount; i++) {
    let sum = 0;
    let cnt = 0;
    for (let k = -10; k <= 10; k++) {
      const idx = clamp(i + k, 0, knotCount - 1);
      sum += curvatures[idx];
      cnt++;
    }
    const avgK = sum / cnt;
    const rawBank = clamp(avgK * 14.5, -0.119, 0.119);
    // Flatten banking on bridges & start/finish
    const flat = bridgeFlags[i] ? 0.25 : 1.0;
    banks[i] = rawBank * flat;

    const flatRight = new THREE.Vector3().crossVectors(tangents[i], worldUp).normalize();
    const flatUp = new THREE.Vector3().crossVectors(flatRight, tangents[i]).normalize();
    const cb = Math.cos(banks[i]);
    const sb = Math.sin(banks[i]);
    // Rotate (flatRight, flatUp) around tangent by bank angle
    rights[i] = flatRight.clone().multiplyScalar(cb).addScaledVector(flatUp, sb).normalize();
    ups[i] = flatUp.clone().multiplyScalar(cb).addScaledVector(flatRight, -sb).normalize();
  }

  // Compute startS (week 0) and finishS (week 52)
  const startKnot = Math.round((0 - WEEK_START) * SAMPLES_PER_WEEK);
  const finishKnot = Math.round((52 - WEEK_START) * SAMPLES_PER_WEEK);
  const startS = arcLen[startKnot];
  const finishS = arcLen[finishKnot];
  const raceLength = finishS - startS;

  // Binary-search sampler along arc length s
  function sampleAt(s) {
    const sc = clamp(s, 0, totalLength);
    let lo = 0;
    let hi = knotCount - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (arcLen[mid] <= sc) lo = mid;
      else hi = mid;
    }
    const span = arcLen[hi] - arcLen[lo];
    const alpha = span > 1e-6 ? (sc - arcLen[lo]) / span : 0;

    const pos = new THREE.Vector3().lerpVectors(pts[lo], pts[hi], alpha);
    const tangent = new THREE.Vector3().lerpVectors(tangents[lo], tangents[hi], alpha).normalize();
    const right = new THREE.Vector3().lerpVectors(rights[lo], rights[hi], alpha).normalize();
    const up = new THREE.Vector3().lerpVectors(ups[lo], ups[hi], alpha).normalize();
    const week = weeks[lo] + (weeks[hi] - weeks[lo]) * alpha;
    const bank = banks[lo] + (banks[hi] - banks[lo]) * alpha;
    const curvature = curvatures[lo] + (curvatures[hi] - curvatures[lo]) * alpha;
    const grade = grades[lo] + (grades[hi] - grades[lo]) * alpha;
    const isBridge = bridgeFlags[lo] === 1 || bridgeFlags[hi] === 1;

    const wIdx = clamp(Math.floor(week), 0, 52);
    const dayOffset = clamp(Math.floor((week - wIdx) * 7), 0, 6);
    const dayIndex = wIdx * 7 + dayOffset;
    const dayObj = calendar.days[dayIndex] || { count: 0, dow: 0, level: 0 };

    return {
      s: sc,
      pos,
      tangent,
      right,
      up,
      week,
      bank,
      curvature,
      grade,
      isBridge,
      dayIndex,
      dayCount: dayObj.count,
      dayDow: dayObj.dow,
      dayLevel: dayObj.level,
    };
  }

  function sForWeek(w) {
    const idx = clamp(Math.round((w - WEEK_START) * SAMPLES_PER_WEEK), 0, knotCount - 1);
    return arcLen[idx];
  }

  // Check distance from an (x, z) point to nearest track knot in nearby weeks
  function minDistanceToTrackXZ(x, z, approxWeek) {
    const centerIdx = clamp(Math.round((approxWeek - WEEK_START) * SAMPLES_PER_WEEK), 0, knotCount - 1);
    const lo = Math.max(0, centerIdx - SAMPLES_PER_WEEK * 2);
    const hi = Math.min(knotCount - 1, centerIdx + SAMPLES_PER_WEEK * 2);
    let bestSq = Infinity;
    let bestY = 7.5;
    for (let i = lo; i <= hi; i += 2) {
      const dx = pts[i].x - x;
      const dz = pts[i].z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestSq) {
        bestSq = d2;
        bestY = pts[i].y;
      }
    }
    return { dist: Math.sqrt(bestSq), trackY: bestY };
  }

  // 3. Generate skyscrapers for every active commit day with >= 15 m road setback
  const towers = [];
  const treeSpots = [];

  for (const d of calendar.days) {
    if (d.week >= 53) continue;
    const x = weekToX(d.week + 0.5);
    const z = rowToZ(d.dow);

    // Skip cells inside a bridge bay
    let inBridge = false;
    for (const c of crossings) {
      if (d.week >= c.startWeek - 0.3 && d.week <= c.endWeek + 0.3) {
        inBridge = true;
        break;
      }
    }
    if (inBridge || isOffshore) continue;

    const { dist } = minDistanceToTrackXZ(x, z, d.week + 0.5);
    const halfFootprint = d.count > 0 ? 22 : 12;

    if (d.count > 0) {
      // Push tower laterally outward if its footprint intrudes on road setback
      let tx = x;
      let tz = z;
      const minClearance = ROAD_HALF_WIDTH + TOWER_SETBACK + halfFootprint * 0.72;
      if (dist < minClearance) {
        // Find local track center Z at this week and push away
        const sample = sampleAt(sForWeek(d.week + 0.5));
        const sign = z >= sample.pos.z ? 1 : -1;
        tz = sample.pos.z + sign * (minClearance + 4);
      }

      const isPeak = d.index === calendar.peakIndex && d.count > 0;
      // Exact git.gp height formula: 16 + min(133, log1p(n)*22 + level*6) + (peak ? 34 : 0)
      const height = 16 + Math.min(133, Math.log1p(d.count) * 22 + d.level * 6) + (isPeak ? 34 : 0);
      const width = 26 + ((d.index * 17) % 14);
      const depth = 26 + ((d.index * 31) % 14);
      const kind = d.index % 5; // 5 architectural profiles

      towers.push({
        dayIndex: d.index,
        week: d.week,
        dow: d.dow,
        date: d.date,
        count: d.count,
        level: d.level,
        isPeak,
        x: tx,
        z: tz,
        width,
        depth,
        height,
        kind,
        dayOfMonth: Number(d.date.slice(8, 10)) || 1,
      });
    } else if (dist > ROAD_HALF_WIDTH + 16) {
      // Candidate foliage spot on empty land cells
      treeSpots.push({ x, z, week: d.week, dow: d.dow, seed: d.index });
    }
  }

  // 4. Generate streak portals for streaks >= 3 days
  const portals = [];
  for (const st of calendar.streaks) {
    const startW = st.startDay / 7;
    const endW = st.endDay / 7;
    const count = Math.max(1, Math.min(4, Math.floor(st.length / 5)));
    for (let k = 0; k < count; k++) {
      const w = startW + ((k + 0.5) / count) * Math.max(0.25, endW - startW);
      if (w < 0.8 || w > 51.2) continue;
      const s = sForWeek(w);
      const sample = sampleAt(s);
      if (sample.isBridge) continue;
      portals.push({
        s,
        week: w,
        streakLength: st.length,
        sample,
      });
    }
  }

  // Enrich crossings with exact world start/end s
  const enrichedCrossings = crossings.map((c) => ({
    ...c,
    startS: sForWeek(c.startWeek),
    endS: sForWeek(c.endWeek),
  }));

  return {
    calendar,
    isOffshore,
    knotCount,
    pts,
    weeks,
    arcLen,
    tangents,
    rights,
    ups,
    banks,
    curvatures,
    grades,
    bridgeFlags,
    totalLength,
    startS,
    finishS,
    raceLength,
    crossings: enrichedCrossings,
    towers,
    portals,
    treeSpots,
    sampleAt,
    sForWeek,
  };
}
