import * as THREE from 'three';
import { ROAD_HALF_WIDTH } from './track.js';

const MAX_LAT = ROAD_HALF_WIDTH - 1.02;
const MASS = 798; // Modern F1 minimum mass (kg)
const GRAVITY = 9.81;
const AIR_RHO = 1.225;

// 8-speed close-ratio F1 gearbox top speeds (m/s)
const GEAR_MAX_V = [0, 21.5, 31.5, 42.0, 52.5, 62.5, 72.0, 81.5, 97.0];

export function createPhysicsState(track) {
  return {
    s: track.startS - 8.2,
    lat: 0,
    latVel: 0,       // Lateral velocity relative to track centerline (m/s)
    yaw: 0,          // Heading angle relative to track tangent (rad)
    yawRate: 0,      // Rotational inertia yaw velocity (rad/s)
    speed: 0,        // Forward speed along car nose (m/s)
    prevSpeed: 0,
    accel: 0,        // Longitudinal acceleration (m/s^2)
    latG: 0,         // Lateral cornering G-force
    downforceG: 0,   // Aerodynamic downforce in Gs (v^2 scaling)
    weightTransfer: 0, // -1 = heavy front braking load, +1 = heavy rear throttle squat
    drs: false,      // Active Drag Reduction System on straights / boost
    drsOpen: 0,      // Smoothed 0..1 rear-wing flap opening animation
    slipstream: false, // Catching aerodynamic tow behind ghost car
    windKmh: 0,      // Current local wind speed (km/h)
    windRelAngle: 0, // Relative wind angle to car nose (rad, 0 = headwind)
    crosswind: 0,    // Lateral crosswind force on chassis
    turn: 0,         // Smoothed steering input (-1..+1)
    slip: 0,         // Rear tire slip angle / tail-whip angle (rad)
    drifting: false,
    driftDir: 0,
    charge: 0,
    boost: 0,
    portalGlow: 0,
    hit: 0,
    railHits: 0,
    boostCount: 0,
    shiftCut: 0,     // Brief 70ms F1 seamless shift torque pulse
    dist: 0,
    topSpeed: 0,
    gear: 1,
    rpm: 0.2,
    lapTime: 0,
    started: false,
    finished: false,
    lastPortalIdx: -1,
  };
}

// Precompute notable turns along the track for HUD turn alerts
export function extractTurns(track) {
  const turns = [];
  let inTurn = false;
  let peakIdx = 0;
  let peakVal = 0;
  let startIdx = 0;

  for (let i = 16; i < track.knotCount - 16; i++) {
    const k = track.curvatures[i];
    const ak = Math.abs(k);
    if (!inTurn && ak > 0.0036) {
      inTurn = true;
      startIdx = i;
      peakIdx = i;
      peakVal = k;
    } else if (inTurn) {
      if (ak > Math.abs(peakVal)) {
        peakIdx = i;
        peakVal = k;
      }
      if (ak < 0.0022) {
        inTurn = false;
        if (Math.abs(peakVal) > 0.0042) {
          turns.push({
            number: turns.length + 1,
            startS: track.arcLen[startIdx],
            apexS: track.arcLen[peakIdx],
            dir: peakVal > 0 ? 1 : -1,
            severity: Math.min(3, Math.floor(Math.abs(peakVal) / 0.0045)),
          });
        }
      }
    }
  }
  return turns;
}

export function getUpcomingTurn(turns, s) {
  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    const dist = t.apexS - s;
    if (dist > -18 && dist < 210) {
      return { ...t, dist };
    }
  }
  return null;
}

// Compute coastal wind field: sheltered inside skyscraper canyon, gusty across open bridges & offshore ocean!
function sampleCoastalWind(sample, lapTime, isOffshore) {
  // Prevailing coastal sea breeze rotating slowly over time
  const worldWindAngle = 1.15 + Math.sin(lapTime * 0.09) * 0.45;
  const gust = 0.85 + 0.35 * Math.sin(lapTime * 0.72 + sample.s * 0.006);
  const exposure = isOffshore ? 1.0 : sample.isBridge ? 0.92 : sample.dayCount > 0 ? 0.24 : 0.48;
  const windMs = (5.5 + 11.5 * exposure) * gust; // ~6 km/h sheltered -> ~48 km/h exposed bridge gust

  const wx = Math.cos(worldWindAngle) * windMs;
  const wz = Math.sin(worldWindAngle) * windMs;

  // Project onto car/track basis (headwind positive when blowing against +tangent)
  const headwind = -(wx * sample.tangent.x + wz * sample.tangent.z);
  const crosswind = wx * sample.right.x + wz * sample.right.z;
  const relAngle = Math.atan2(crosswind, headwind);

  return { windMs, headwind, crosswind, relAngle };
}

export function stepPhysics(state, input, track, dt, ghostFrame = null) {
  const sample = track.sampleAt(state.s);
  state.prevSpeed = state.speed;

  const throttle = input.throttle ? 1 : 0;
  const brake = input.brake ? 1 : 0;
  const steerRaw = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const driftHeld = Boolean(input.drift);

  // Speed-sensitive steering response: snappy at low speed, progressive & surgical at 280 km/h
  const speedNorm = THREE.MathUtils.clamp(Math.abs(state.speed) / 80, 0, 1);
  const steerSpeed = THREE.MathUtils.lerp(11.5, 6.8, speedNorm);
  state.turn += (steerRaw - state.turn) * Math.min(1, dt * steerSpeed);

  // Timers
  if (state.boost > 0) state.boost = Math.max(0, state.boost - dt);
  if (state.portalGlow > 0) state.portalGlow = Math.max(0, state.portalGlow - dt * 1.4);
  if (state.hit > 0) state.hit = Math.max(0, state.hit - dt);
  if (state.shiftCut > 0) state.shiftCut = Math.max(0, state.shiftCut - dt);

  // 1. COASTAL WIND & AERODYNAMIC ENVIRONMENT
  const wind = sampleCoastalWind(sample, state.lapTime, track.isOffshore);
  state.windKmh = wind.windMs * 3.6;
  state.windRelAngle = wind.relAngle;
  state.crosswind = wind.crosswind;

  // Slipstream (aerodynamic tow behind Ghost car within 3..38 m and aligned laterally)
  let inSlipstream = false;
  if (ghostFrame && state.speed > 35) {
    const dsGhost = ghostFrame.s - state.s;
    const dLatGhost = Math.abs(ghostFrame.lat - state.lat);
    if (dsGhost > 3.0 && dsGhost < 38.0 && dLatGhost < 2.8) {
      inSlipstream = true;
    }
  }
  state.slipstream = inSlipstream;

  // Active DRS: opens automatically on straights above 165 km/h when steering smoothly, or whenever boosting!
  const straightEnough = Math.abs(sample.curvature) < 0.0024 && Math.abs(state.yaw) < 0.085 && !state.drifting;
  const drsActive = (state.speed > 46 && throttle > 0 && straightEnough) || state.boost > 0;
  state.drs = drsActive;
  state.drsOpen += ((drsActive ? 1 : 0) - state.drsOpen) * Math.min(1, dt * 11);

  // True Airspeed (car speed + headwind component) drives downforce & drag!
  const airSpeed = Math.max(0, state.speed + wind.headwind);
  const qDyn = 0.5 * AIR_RHO * airSpeed * airSpeed; // Dynamic pressure (Pa)

  // Aerodynamic Downforce (Cl*A ~ 3.25 m^2 -> ~2.6G at 290 km/h; slightly reduced when DRS flap opens!)
  const clArea = drsActive ? 2.45 : 3.35;
  const downforceN = qDyn * clArea;
  state.downforceG = downforceN / (MASS * GRAVITY);

  // Aerodynamic Drag (Cd*A drops significantly with DRS open and in Ghost Slipstream!)
  let cdArea = 0.94;
  if (drsActive) cdArea *= 0.76; // -24% drag with DRS open
  if (inSlipstream) cdArea *= 0.72; // -28% drag in ghost tow
  // High slip angle adds induced side-body aero drag
  cdArea += Math.abs(state.slip) * 0.42;
  const aeroDragN = qDyn * cdArea;

  // 2. WEIGHT TRANSFER & 8-SPEED F1 POWERBAND TORQUE
  const targetTransfer = THREE.MathUtils.clamp((throttle * 0.75 - brake * 1.15) * (state.speed > 2 ? 1 : 0.4), -1, 1);
  state.weightTransfer += (targetTransfer - state.weightTransfer) * Math.min(1, dt * 9.5);

  // 8-speed F1 seamless gearbox with proper upshift/downshift hysteresis (prevents gear chatter!)
  const prevGear = state.gear;
  if (state.speed < -0.5) {
    state.gear = 0;
  } else {
    let g = Math.max(1, prevGear);
    while (g < 8 && state.speed >= GEAR_MAX_V[g] * 0.94) g++;
    while (g > 1 && state.speed < GEAR_MAX_V[g - 1] * 0.78) g--;
    state.gear = g;
  }
  if (state.gear > prevGear && prevGear > 0 && state.speed > 10) {
    state.shiftCut = 0.04; // Brief 40ms seamless F1 upshift pulse (never kills momentum)
  }

  const gLo = state.gear > 0 ? GEAR_MAX_V[state.gear - 1] * 0.70 : 0;
  const gHi = state.gear > 0 ? GEAR_MAX_V[state.gear] : 20;
  const rpmFrac = THREE.MathUtils.clamp((Math.abs(state.speed) - gLo) / Math.max(4, gHi - gLo), 0, 1);
  state.rpm = THREE.MathUtils.clamp(
    0.22 + rpmFrac * 0.76 + (throttle && state.speed < 2 ? 0.38 : 0),
    0.16,
    1.0
  );

  // F1 V6 Hybrid torque curve: explosive MGU-K launch + peak power at 70–95% RPM + seamless shift dip
  const powerBand = 0.80 + 0.32 * Math.sin(rpmFrac * Math.PI * 0.85);
  const gearTorqueScale = [0, 1.35, 1.20, 1.08, 0.98, 0.91, 0.85, 0.80, 0.75][state.gear] || 0.75;
  const shiftFactor = state.shiftCut > 0 ? 0.65 : 1.0;

  let longForce = 0;
  if (throttle > 0) {
    const baseDrive = 23500 * gearTorqueScale * powerBand * shiftFactor * (1 - 0.14 * speedNorm);
    const boostForce = state.boost > 0 ? 15500 : 0;
    const slipstreamBonus = inSlipstream ? 2400 : 0;
    longForce += baseDrive + boostForce + slipstreamBonus;
  }

  // Carbon-ceramic F1 braking scaled by aero downforce (more downforce = harder braking without lockup!)
  if (brake > 0) {
    if (state.speed > 1.2) {
      const brakeGrip = (1.65 + state.downforceG * 0.95) * MASS * GRAVITY;
      longForce -= Math.min(48000, brakeGrip * 1.15);
    } else {
      longForce -= 11500; // Reverse gear
    }
  }

  // Rolling resistance, kerb scrub, drift scrub & road slope gravity
  const onKerb = Math.abs(state.lat) > ROAD_HALF_WIDTH - 1.75;
  const rollDrag = 190 * state.speed + (onKerb ? 185 * state.speed : 0);
  const driftScrub = state.drifting ? Math.abs(state.slip) * state.speed * 420 : 0;
  const gradeForce = -MASS * GRAVITY * sample.grade * 0.92;

  const netLongForce = longForce - aeroDragN - rollDrag - driftScrub + gradeForce;
  const maxAllowedSpeed = state.boost > 0 ? 97.5 : drsActive ? 87.5 : 81.5;
  state.speed = THREE.MathUtils.clamp(state.speed + (netLongForce / MASS) * dt, -18, maxAllowedSpeed);
  if (!throttle && !brake && Math.abs(state.speed) < 0.22) state.speed = 0;

  state.accel = (state.speed - state.prevSpeed) / Math.max(0.001, dt);
  if (state.speed > state.topSpeed) state.topSpeed = state.speed;

  // 3. DRIFT INITIATION, TAIL-WHIP OVERSTEER ("การสะบัด") & YAW-INERTIA DYNAMICS
  // Can initiate drift with Shift/Space OR aggressive trail-braking turn-in!
  const trailBrakeSnap = brake > 0 && Math.abs(state.turn) > 0.65 && state.speed > 36;
  const canDrift = state.speed > 26 && (Math.abs(steerRaw) > 0.08 || state.drifting);

  if (driftHeld && canDrift) {
    if (!state.drifting) {
      state.drifting = true;
      state.driftDir = steerRaw !== 0 ? Math.sign(steerRaw) : Math.sign(sample.curvature || state.yaw || 1);
      // Initial tail-whip kick when snapping into a drift!
      state.yawRate += state.driftDir * 1.45;
    }
    const chargeRate = 0.44 + Math.min(0.48, Math.abs(sample.curvature) * 58) + Math.abs(state.slip) * 0.95;
    state.charge = Math.min(1, state.charge + dt * chargeRate);
  } else {
    if (state.drifting) {
      if (state.charge >= 0.42) {
        state.boost = Math.max(state.boost, 0.95 + state.charge * 1.4);
        state.boostCount++;
      }
      // Subtle snap-straightening counter-kick when catching the rear out of a drift!
      state.yawRate -= state.driftDir * 0.85;
      state.drifting = false;
      state.driftDir = 0;
    }
    state.charge = Math.max(0, state.charge - dt * 1.9);
  }

  // Front vs Rear grip balance modulated by aero downforce + weight transfer!
  // Front braking weight transfer sharpens turn-in; rear throttle load stabilizes exits
  const totalGripG = 1.55 + state.downforceG * 0.88; // ~1.6G low speed -> ~3.8G high speed!
  const frontBite = 1.0 - state.weightTransfer * 0.22; // Stronger front turn-in when braking
  const rearGrip = (state.drifting ? 0.56 : trailBrakeSnap ? 0.72 : 1.0) * (1.0 + state.weightTransfer * 0.16);

  // Target yaw angular velocity driven by steering + front bite, opposed by yaw inertia & aero stability
  const lowSpdBlend = THREE.MathUtils.clamp(Math.abs(state.speed) / 18, 0, 1);
  const revSign = state.speed >= 0 ? 1 : -1;
  // Natural steering authority scales cleanly with grip & speed
  const maxTurnYawRate = (state.drifting ? 1.85 : 1.42) * frontBite * lowSpdBlend * revSign;
  const desiredYawRate = state.turn * maxTurnYawRate;

  // Track curvature bends the centerline away -> centrifugal pull
  const roadYawRate = sample.curvature * state.speed;
  const bankAssist = -sample.bank * 0.72 * lowSpdBlend;

  // Yaw angular acceleration (real rotational inertia + aerodynamic self-stabilizing fins!)
  const yawStiffness = state.drifting ? 7.8 : 13.5 * rearGrip;
  const yawDamping = state.drifting ? 3.8 : 6.4 + state.downforceG * 1.4;
  const yawAccel = (desiredYawRate - roadYawRate + bankAssist - state.yaw * (state.drifting ? 1.45 : 3.2)) * yawStiffness - state.yawRate * yawDamping;

  state.yawRate += yawAccel * dt;
  state.yawRate = THREE.MathUtils.clamp(state.yawRate, -2.6, 2.6);
  state.yaw += state.yawRate * dt;
  state.yaw = THREE.MathUtils.clamp(state.yaw, -0.62, 0.62);

  // Compute physical rear slip angle (tail-whip angle) from yawRate vs lateral grip
  const oversteerSlip = state.drifting
    ? state.driftDir * 0.24 + state.turn * 0.18 + state.yawRate * 0.08
    : (state.yawRate * 0.11 + (trailBrakeSnap ? state.turn * 0.14 : 0)) / Math.max(0.65, rearGrip);
  state.slip += (THREE.MathUtils.clamp(oversteerSlip, -0.44, 0.44) - state.slip) * Math.min(1, dt * 10.5);

  // Lateral velocity with real tire grip + centrifugal force + crosswind push on exposed bridges!
  const targetLatVel = state.speed * Math.sin(state.yaw);
  const lateralGripRate = (state.drifting ? 5.2 : 10.5) * Math.min(1.5, totalGripG * 0.55);
  // Crosswind pushes laterally proportional to exposed bridge wind^2
  const crosswindAcc = Math.sign(wind.crosswind) * wind.crosswind * wind.crosswind * 0.012 * lowSpdBlend;
  // Centrifugal outward push when exceeding high-speed corner grip
  const centrifugalAcc = -sample.curvature * state.speed * state.speed;
  const bankGravityAcc = GRAVITY * Math.sin(sample.bank) * 1.35;
  const prevLatVel = state.latVel;

  state.latVel += (targetLatVel - state.latVel) * Math.min(1, dt * lateralGripRate);
  state.latVel += (crosswindAcc + (centrifugalAcc + bankGravityAcc) * (state.drifting ? 0.16 : 0.07)) * dt;
  state.latVel = THREE.MathUtils.clamp(state.latVel, -24, 24);

  // Instantaneous lateral G-force for HUD & body roll
  const rawLatG = (state.speed * (state.yawRate + roadYawRate) + (state.latVel - prevLatVel) / Math.max(0.001, dt) * 0.2) / GRAVITY;
  state.latG += (THREE.MathUtils.clamp(rawLatG, -4.5, 4.5) - state.latG) * Math.min(1, dt * 10);

  // Advance track-space position (s, lat)
  const ds = state.speed * Math.cos(state.yaw) * dt;
  state.s = THREE.MathUtils.clamp(state.s + ds, track.startS - 12, track.totalLength - 4);
  state.lat += state.latVel * dt;
  state.dist += Math.abs(state.speed * dt);

  // 4. GUARDRAIL COLLISION & GLANCING BOUNCE
  if (Math.abs(state.lat) > MAX_LAT) {
    const sign = Math.sign(state.lat);
    state.lat = sign * MAX_LAT;
    // Glancing deflection off barrier
    state.latVel = -sign * Math.min(5.5, Math.abs(state.latVel) * 0.35 + 1.2);
    state.yaw = -sign * Math.min(0.11, Math.abs(state.yaw) * 0.4);
    state.yawRate = -sign * 0.65;
    if (state.hit <= 0 && Math.abs(state.speed) > 12) {
      state.railHits++;
    }
    state.hit = 0.55;
    state.speed *= Math.max(0.78, 1 - dt * 1.35);
  }

  // 5. STREAK SPEED PORTALS
  for (let i = 0; i < track.portals.length; i++) {
    const p = track.portals[i];
    if (i !== state.lastPortalIdx && Math.abs(state.s - p.s) < 6.0 && state.speed > 10) {
      state.lastPortalIdx = i;
      state.portalGlow = 1.1;
      state.boost = Math.max(state.boost, 1.1);
      state.boostCount++;
      break;
    }
  }

  // 6. LAP TIMING & FINISH
  if (state.started && !state.finished) {
    state.lapTime += dt;
    if (state.s >= track.finishS) {
      state.finished = true;
    }
  }

  return sample;
}

const _basis = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _upAxis = new THREE.Vector3(0, 1, 0);

// Place car rig cleanly onto track-space (s, lat, yaw + tail-whip slip angle)
export function applyCarTransform(carRoot, track, s, lat, yaw, slip = 0) {
  const sample = track.sampleAt(s);
  carRoot.position
    .copy(sample.pos)
    .addScaledVector(sample.right, lat)
    .addScaledVector(sample.up, 0.03);

  _basis.makeBasis(sample.tangent, sample.up, sample.right);
  _quat.setFromRotationMatrix(_basis);
  // Expressive tail-whip yaw angle in world space
  _yawQuat.setFromAxisAngle(_upAxis, -(yaw + slip * 0.68));
  carRoot.quaternion.copy(_quat).multiply(_yawQuat);
  return sample;
}
