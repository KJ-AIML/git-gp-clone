import * as THREE from 'three';
import './style.css';
import { buildPresetCalendar, fetchGitHubCalendar } from './calendar.js';
import { buildTrack } from './track.js';
import { loadCarGeometries, buildCarRig } from './car.js';
import { buildWorld } from './world.js';
import { createPhysicsState, extractTurns, getUpcomingTurn, stepPhysics, applyCarTransform } from './physics.js';
import {
  ReplayRecorder,
  sampleReplayAt,
  computeGhostDelta,
  encodeRecordHash,
  decodeRecordHash,
  loadBestRecord,
  saveBestRecord,
} from './replay.js';
import { SoundEngine } from './audio.js';
import { drawCalendarPreview, renderHud, formatLapTime } from './hud.js';
import { RacingVFX } from './vfx.js';
import { computeMonthlySplits, drawTelemetryChart } from './telemetry.js';

// DOM refs
const screenCanvas = document.getElementById('screen');
const hudCanvas = document.getElementById('hud');
const landingEl = document.getElementById('landing');
const finishModalEl = document.getElementById('finish-modal');
const pauseModalEl = document.getElementById('pause-modal');
const haModalEl = document.getElementById('ha-modal');
const telemetryModalEl = document.getElementById('telemetry-modal');
const replayBarEl = document.getElementById('replay-bar');
const topbarEl = document.getElementById('topbar');
const touchEl = document.getElementById('touch-controls');

const telCanvas = document.getElementById('telemetry-canvas');
const telTitle = document.getElementById('tel-title');
const telKpis = document.getElementById('tel-kpis');
const telSplits = document.getElementById('tel-splits');
const telCursorInfo = document.getElementById('tel-cursor-info');

const repPlayBtn = document.getElementById('rep-play');
const repSlider = document.getElementById('rep-slider');
const repTimeEl = document.getElementById('rep-time');
const repSpeedBtn = document.getElementById('rep-speed');

const userForm = document.getElementById('user-form');
const userInput = document.getElementById('github-user');
const statusLine = document.getElementById('status-line');
const calendarStats = document.getElementById('calendar-stats');
const previewCanvas = document.getElementById('calendar-preview');
const presetCards = Array.from(document.querySelectorAll('.preset-card'));

const finishBadge = document.getElementById('finish-badge');
const finishTimeEl = document.getElementById('finish-time');
const finishMetaEl = document.getElementById('finish-meta');
const statTopSpeed = document.getElementById('stat-top-speed');
const statBridges = document.getElementById('stat-bridges');
const statPeak = document.getElementById('stat-peak');
const shareStatus = document.getElementById('share-status');

const tbCam = document.getElementById('tb-cam');
const tbTime = document.getElementById('tb-time');
const tbAudio = document.getElementById('tb-audio');

// Three.js Renderer & Scene
const renderer = new THREE.WebGLRenderer({
  canvas: screenCanvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const fog = new THREE.FogExp2(0xe6ecdc, 0.00046);
scene.fog = fog;

// Procedural Sunlit Sky-and-Horizon PMREM Environment Map (gives glossy clearcoat car + glass skyscrapers real sky reflections!)
function createSkyEnvMap(webglRenderer) {
  const pmrem = new THREE.PMREMGenerator(webglRenderer);
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vD;
        void main() {
          float y = vD.y;
          vec3 sky = mix(vec3(0.95, 0.95, 0.88), vec3(0.32, 0.62, 0.95), smoothstep(0.0, 0.65, max(y, 0.0)));
          vec3 ground = mix(vec3(0.70, 0.78, 0.72), vec3(0.28, 0.42, 0.36), smoothstep(0.0, 0.6, max(-y, 0.0)));
          vec3 col = y >= 0.0 ? sky : ground;
          float sun = pow(max(dot(normalize(vD), normalize(vec3(0.45, 0.48, -0.75))), 0.0), 24.0);
          col += vec3(1.8, 1.65, 1.35) * sun;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  envScene.add(envDome);
  const rt = pmrem.fromScene(envScene, 0.03);
  pmrem.dispose();
  envDome.geometry.dispose();
  envDome.material.dispose();
  return rt.texture;
}

scene.environment = createSkyEnvMap(renderer);

const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 6500);

// Golden-hour Sunlight + Bright Sky Hemisphere (matching git.gp's warm sunlit daylight!)
const hemiLight = new THREE.HemisphereLight(0xe6f5ff, 0x62806d, 1.35);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xfff5dc, 2.55);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(1024, 1024);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 360;
const sd = 72;
sunLight.shadow.camera.left = -sd;
sunLight.shadow.camera.right = sd;
sunLight.shadow.camera.top = sd;
sunLight.shadow.camera.bottom = -sd;
sunLight.shadow.bias = -0.0004;
scene.add(sunLight);
scene.add(sunLight.target);

// Night-race front floodlight attached ahead of the car
const headlight = new THREE.PointLight(0xfff2cc, 0, 95, 1.3);
scene.add(headlight);

const sunOffset = new THREE.Vector3(95, 118, -145);
const sunDir = sunOffset.clone().normalize();

// App State
const sound = new SoundEngine();
const recorder = new ReplayRecorder();
const vfx = new RacingVFX(scene);
const CAM_MODES = ['Chase', 'Onboard', 'Crane', 'Trackside'];

let carAsset = null;
let playerCar = null;
let ghostCar = null;
let world = null;
let currentCalendar = null;
let currentTrack = null;
let currentTurns = [];
let physState = null;

let mode = 'menu'; // 'menu' | 'countdown' | 'race' | 'paused' | 'finish' | 'replay'
let selectedPreset = 0;
let camIdx = 0;
let isNight = false;
let nightMix = 0;

let countdownTimer = 0;
let lastBeepCount = 0;
let ghostReplay = null;
let lastFinishedRecord = null;
let replayPlayhead = 0;
let replayPaused = false;
let replaySpeed = 1.0;
let selectedTelemetryFrame = null;
let homeAwayState = null; // { homeHandle, awayHandle, leg: 1|2, leg1Time: number }

// Input State
const input = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  drift: false,
};

function setupResize() {
  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', onResize);
}

function updateCalendarSummaryUI(cal, track) {
  const km = (track.raceLength / 1000).toFixed(2);
  calendarStats.textContent = `${cal.totalCommits} commits · ${cal.gaps.length} bridges · ${km} km`;
  drawCalendarPreview(previewCanvas, cal, track);
}

function loadTrackIntoScene(calendar, sharedRecord = null) {
  currentCalendar = calendar;
  currentTrack = buildTrack(calendar);
  currentTurns = extractTurns(currentTrack);

  if (world) world.dispose();
  world = buildWorld(scene, currentTrack);

  // Load ghost: prioritize shared URL #record, else localStorage PB
  ghostReplay = sharedRecord || loadBestRecord(calendar.handle);

  if (playerCar) scene.remove(playerCar.root);
  if (ghostCar) scene.remove(ghostCar.root);

  playerCar = buildCarRig(carAsset, false);
  scene.add(playerCar.root);

  ghostCar = buildCarRig(carAsset, true);
  ghostCar.root.visible = Boolean(ghostReplay);
  scene.add(ghostCar.root);

  physState = createPhysicsState(currentTrack);
  applyCarTransform(playerCar.root, currentTrack, physState.s, physState.lat, physState.yaw, 0);
  if (ghostReplay) {
    const f0 = sampleReplayAt(ghostReplay, 0);
    if (f0) applyCarTransform(ghostCar.root, currentTrack, f0.s, f0.lat, f0.yaw, 0);
  }

  updateCalendarSummaryUI(calendar, currentTrack);
}

function showOverlay(which) {
  landingEl.classList.toggle('hidden', which !== 'menu');
  finishModalEl.classList.toggle('hidden', which !== 'finish');
  pauseModalEl.classList.toggle('hidden', which !== 'paused');
  haModalEl?.classList.toggle('hidden', which !== 'homeaway');
  telemetryModalEl?.classList.toggle('hidden', which !== 'telemetry');
  replayBarEl?.classList.toggle('hidden', which !== 'replay');
  const inGame = which === 'race' || which === 'countdown' || which === 'replay';
  topbarEl.classList.toggle('hidden', !inGame);
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  touchEl.classList.toggle('hidden', !(inGame && isTouch && which !== 'replay'));
}

function startRace(startAtS = null) {
  sound.init();
  physState = createPhysicsState(currentTrack);
  if (typeof startAtS === 'number') {
    physState.s = Math.max(currentTrack.startS, Math.min(currentTrack.finishS - 20, startAtS));
    physState.speed = 38.0; // Rolling corner practice entry!
    physState.started = true;
    recorder.reset();
    vfx.resetSkids();
    world?.setStartLightCount(-1);
    mode = 'race';
    showOverlay('race');
    return;
  }
  recorder.reset();
  vfx.resetSkids();
  countdownTimer = 3.1;
  lastBeepCount = 0;
  mode = 'countdown';
  if (ghostCar) ghostCar.root.visible = Boolean(ghostReplay);
  world?.setStartLightCount(0);
  showOverlay('countdown');
}

function startReplayPlayback(startTime = 0) {
  const rep = lastFinishedRecord || ghostReplay;
  if (!rep || !rep.frames.length) return;
  sound.init();
  replayPlayhead = Math.max(0, Math.min(rep.lapTime, startTime));
  replayPaused = false;
  replaySpeed = 1.0;
  if (repPlayBtn) repPlayBtn.textContent = 'Pause';
  if (repSpeedBtn) repSpeedBtn.textContent = '1×';
  physState = createPhysicsState(currentTrack);
  physState.started = true;
  if (ghostCar) ghostCar.root.visible = false;
  world?.setStartLightCount(-1);
  mode = 'replay';
  showOverlay('replay');
}

function openTelemetryModal() {
  const rep = lastFinishedRecord || ghostReplay;
  if (!rep || !currentTrack) return;
  telTitle.textContent = `@${currentCalendar.handle} · ${formatLapTime(rep.lapTime)}`;
  const km = (currentTrack.raceLength / 1000).toFixed(2);
  telKpis.innerHTML = `
    <div class="stat-box"><span class="micro-label">DISTANCE</span><strong>${km} km</strong></div>
    <div class="stat-box"><span class="micro-label">TOP SPEED</span><strong>${Math.round(rep.topSpeed * 3.6)} km/h</strong></div>
    <div class="stat-box"><span class="micro-label">BOOSTS</span><strong>${String(rep.boostCount || 0).padStart(2, '0')}</strong></div>
    <div class="stat-box"><span class="micro-label">RAIL HITS</span><strong>${String(rep.railHits || 0).padStart(2, '0')}</strong></div>
  `;
  selectedTelemetryFrame = drawTelemetryChart(telCanvas, currentTrack, rep, 0.5);
  if (selectedTelemetryFrame) {
    telCursorInfo.textContent = `${Math.round(selectedTelemetryFrame.speed * 3.6)} km/h at ${formatLapTime(selectedTelemetryFrame.t)}`;
  }

  const splits = computeMonthlySplits(currentTrack, rep);
  telSplits.innerHTML = '';
  for (const sp of splits) {
    const div = document.createElement('div');
    div.className = 'split-cell';
    div.innerHTML = `<span>${sp.label}</span><strong>${sp.duration.toFixed(2)}s</strong>`;
    div.title = 'Click to jump into Replay at this month';
    div.addEventListener('click', () => startReplayPlayback(sp.startT));
    telSplits.appendChild(div);
  }
  showOverlay('telemetry');
}

async function finishRace() {
  mode = 'finish';
  recorder.capture(physState, true);
  const record = recorder.finalize(
    currentCalendar.handle,
    physState.lapTime,
    physState.topSpeed,
    physState.railHits,
    physState.boostCount
  );
  lastFinishedRecord = record;
  const isNewBest = saveBestRecord(record);
  if (isNewBest || !ghostReplay) {
    ghostReplay = record;
  }

  // Handle Home & Away 2-Leg Challenge progression!
  if (homeAwayState && homeAwayState.leg === 1) {
    homeAwayState.leg1Time = record.lapTime;
    homeAwayState.leg = 2;
    finishBadge.textContent = `LEG 1 COMPLETE · HOME @${homeAwayState.homeHandle}`;
    finishTimeEl.textContent = formatLapTime(record.lapTime);
    finishMetaEl.textContent = `Next up: Away Leg @${homeAwayState.awayHandle}! Click "Race Ghost Again (R)" to start Leg 2.`;
    statTopSpeed.textContent = `${Math.round(record.topSpeed * 3.6)} km/h`;
    statBridges.textContent = String(currentTrack.crossings.length);
    statPeak.textContent = `${currentCalendar.peakCount} commits`;
    shareStatus.textContent = 'Preparing Leg 2 Away Track...';
    sound.update(physState, false);
    showOverlay('finish');
    const awayCal = await fetchGitHubCalendar(homeAwayState.awayHandle);
    loadTrackIntoScene(awayCal);
    shareStatus.textContent = `Ready for Leg 2 (@${awayCal.handle}) — Press R or click Race Ghost Again!`;
    return;
  }

  if (homeAwayState && homeAwayState.leg === 2) {
    const total = homeAwayState.leg1Time + record.lapTime;
    finishBadge.textContent = `HOME & AWAY AGGREGATE (${homeAwayState.homeHandle} + ${homeAwayState.awayHandle})`;
    finishTimeEl.textContent = formatLapTime(total);
    finishMetaEl.textContent = `Home: ${formatLapTime(homeAwayState.leg1Time)} + Away: ${formatLapTime(record.lapTime)}`;
    homeAwayState = null;
  } else {
    finishBadge.textContent = isNewBest ? 'NEW TRACK RECORD' : 'CHEQUERED FLAG';
    finishTimeEl.textContent = formatLapTime(record.lapTime);
    finishMetaEl.textContent = `@${currentCalendar.handle} · ${(currentTrack.raceLength / 1000).toFixed(2)} km · ${record.boostCount} boosts · ${record.railHits} rail hits`;
  }

  statTopSpeed.textContent = `${Math.round(record.topSpeed * 3.6)} km/h`;
  statBridges.textContent = String(currentTrack.crossings.length);
  statPeak.textContent = `${currentCalendar.peakCount} commits`;
  shareStatus.textContent = '';

  sound.update(physState, false);
  showOverlay('finish');
}

function openMenu() {
  mode = 'menu';
  sound.update(physState || { rpm: 0, gear: 1, speed: 0, boost: 0, charge: 0 }, false);
  showOverlay('menu');
}

function togglePause() {
  if (mode === 'race' || mode === 'replay') {
    mode = 'paused';
    sound.update(physState, false);
    showOverlay('paused');
  } else if (mode === 'paused') {
    mode = 'race';
    showOverlay('race');
  }
}

function cycleCamera() {
  camIdx = (camIdx + 1) % CAM_MODES.length;
  tbCam.textContent = `${CAM_MODES[camIdx]} (V)`;
}

function toggleNight() {
  isNight = !isNight;
  tbTime.textContent = isNight ? 'Night (N)' : 'Day (N)';
}

function toggleAudio() {
  sound.init();
  sound.setMuted(!sound.muted);
  tbAudio.textContent = sound.muted ? 'SFX Off (M)' : 'SFX On (M)';
}

// Camera controller supporting Chase (with drift swing-out, banking Dutch roll & shake), Onboard, Crane, Trackside
const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _camUp = new THREE.Vector3(0, 1, 0);
let smoothCamRoll = 0;
let smoothDriftSwing = 0;

function updateCamera(dt, elapsed) {
  if (!currentTrack || !physState) return;

  if (mode === 'menu') {
    const cruiseS = currentTrack.startS + ((elapsed * 26) % Math.max(200, currentTrack.raceLength * 0.75));
    const sp = currentTrack.sampleAt(cruiseS);
    const ahead = currentTrack.sampleAt(cruiseS + 95);
    camera.up.set(0, 1, 0);
    camera.position.copy(sp.pos).addScaledVector(sp.up, 26).addScaledVector(sp.right, Math.sin(elapsed * 0.25) * 28);
    camera.lookAt(ahead.pos.x, ahead.pos.y + 8, ahead.pos.z);
    camera.fov += (60 - camera.fov) * Math.min(1, dt * 4);
    camera.updateProjectionMatrix();
    return;
  }

  const sample = currentTrack.sampleAt(physState.s);
  const carPos = playerCar.root.position;
  const speedRatio = THREE.MathUtils.clamp(physState.speed / 82, 0, 1.15);
  const boostFov = physState.boost > 0 ? 9.5 : 0;

  // Expressive micro-shake on rail hit, apex kerb rumble, or high-speed turbo boost
  const onKerb = Math.abs(physState.lat) > 7.15 && physState.speed > 12;
  const shakeMag =
    (physState.hit > 0 ? physState.hit * 0.24 : 0) +
    (onKerb ? 0.045 : 0) +
    (physState.boost > 0 ? 0.028 : 0) +
    Math.max(0, speedRatio - 0.85) * 0.025;
  const sx = shakeMag ? (Math.sin(elapsed * 67) * shakeMag) : 0;
  const sy = shakeMag ? (Math.cos(elapsed * 53) * shakeMag * 0.7) : 0;

  if (camIdx === 0) {
    // Heroic dynamic F1 Chase camera: swings smoothly outside on drift + Dutch-roll banking into corners!
    const targetSwing = physState.slip * 4.4 + physState.turn * 0.75 * speedRatio;
    smoothDriftSwing += (targetSwing - smoothDriftSwing) * Math.min(1, dt * 7.0);

    const targetRoll = THREE.MathUtils.clamp(
      (physState.turn * 0.048 + physState.slip * 0.085) * speedRatio + sample.bank * 0.45,
      -0.095,
      0.095
    );
    smoothCamRoll += (targetRoll - smoothCamRoll) * Math.min(1, dt * 7.5);

    const back = 6.2 + speedRatio * 1.1 + (physState.boost > 0 ? 0.48 : 0);
    const height = 2.42 + speedRatio * 0.18;
    _camPos
      .copy(carPos)
      .addScaledVector(sample.tangent, -back)
      .addScaledVector(sample.up, height + sy)
      .addScaledVector(sample.right, -smoothDriftSwing + sx);
    _camLook
      .copy(carPos)
      .addScaledVector(sample.tangent, 16)
      .addScaledVector(sample.up, 1.52)
      .addScaledVector(sample.right, physState.turn * 1.25);

    camera.position.lerp(_camPos, Math.min(1, dt * 12));
    _camUp.copy(sample.up).addScaledVector(sample.right, smoothCamRoll).normalize();
    camera.up.copy(_camUp);
    camera.lookAt(_camLook);
    const targetFov = 58 + speedRatio * 14 + boostFov;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
  } else if (camIdx === 1) {
    // Onboard F1 T-Cam right over halo & helmet with track banking + kerb shake
    _tmpDir.set(1, 0, 0).applyQuaternion(playerCar.root.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(playerCar.root.quaternion);
    _camPos.copy(carPos).addScaledVector(_tmpDir, -0.36).addScaledVector(up, 1.28 + sy * 0.4);
    _camLook.copy(_camPos).addScaledVector(_tmpDir, 28).addScaledVector(up, -0.95);
    camera.up.copy(up);
    camera.position.copy(_camPos);
    camera.lookAt(_camLook);
    const targetFov = 68 + speedRatio * 10 + boostFov;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
    camera.updateProjectionMatrix();
  } else if (camIdx === 2) {
    // Crane high broadcast angle
    camera.up.set(0, 1, 0);
    _camPos.copy(carPos).addScaledVector(sample.tangent, -15).addScaledVector(sample.up, 14.5).addScaledVector(sample.right, 6);
    _camLook.copy(carPos).addScaledVector(sample.tangent, 12);
    camera.position.lerp(_camPos, Math.min(1, dt * 7));
    camera.lookAt(_camLook);
    camera.fov += (54 - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
  } else {
    // Trackside dynamic TV camera snapped every 180 m
    camera.up.set(0, 1, 0);
    const anchorS = Math.floor((physState.s + 110) / 180) * 180 + 75;
    const tvSample = currentTrack.sampleAt(anchorS);
    const side = Math.floor(anchorS / 180) % 2 === 0 ? 1 : -1;
    _camPos.copy(tvSample.pos).addScaledVector(tvSample.right, side * 14).addScaledVector(tvSample.up, 5.2);
    camera.position.copy(_camPos);
    camera.lookAt(carPos.x, carPos.y + 0.9, carPos.z);
    camera.fov += (40 - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();
  }
}

function pollGamepad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = pads && pads[0];
  if (!gp) return null;
  const steer = Math.abs(gp.axes[0] || 0) > 0.16 ? gp.axes[0] : 0;
  return {
    throttle: (gp.buttons[7]?.value || 0) > 0.2,
    brake: (gp.buttons[6]?.value || 0) > 0.2,
    left: steer < -0.16 || gp.buttons[14]?.pressed,
    right: steer > 0.16 || gp.buttons[15]?.pressed,
    drift: gp.buttons[0]?.pressed || gp.buttons[2]?.pressed,
  };
}

// Event Bindings
function bindEvents() {
  const keyMap = {
    KeyW: 'throttle',
    ArrowUp: 'throttle',
    KeyS: 'brake',
    ArrowDown: 'brake',
    KeyA: 'left',
    ArrowLeft: 'left',
    KeyD: 'right',
    ArrowRight: 'right',
    Space: 'drift',
    ShiftLeft: 'drift',
    ShiftRight: 'drift',
  };

  window.addEventListener('keydown', (e) => {
    if (document.activeElement === userInput) return;
    if (keyMap[e.code]) {
      input[keyMap[e.code]] = true;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      return;
    }
    if (e.code === 'KeyV') cycleCamera();
    else if (e.code === 'KeyN') toggleNight();
    else if (e.code === 'KeyM') toggleAudio();
    else if (e.code === 'KeyR' && mode !== 'menu') startRace();
    else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (mode === 'race' || mode === 'paused' || mode === 'replay') togglePause();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (keyMap[e.code]) input[keyMap[e.code]] = false;
  });

  // Touch buttons
  const bindTouch = (id, key) => {
    const el = document.getElementById(id);
    if (!el) return;
    const on = (e) => {
      e.preventDefault();
      input[key] = true;
    };
    const off = (e) => {
      e.preventDefault();
      input[key] = false;
    };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('pointercancel', off);
  };
  bindTouch('touch-left', 'left');
  bindTouch('touch-right', 'right');
  bindTouch('touch-gas', 'throttle');
  bindTouch('touch-drift', 'drift');

  // Preset cards
  presetCards.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedPreset = Number(btn.dataset.preset) || 0;
      presetCards.forEach((b) => b.classList.toggle('active', b === btn));
      userInput.value = '';
      statusLine.textContent = '';
      loadTrackIntoScene(buildPresetCalendar(selectedPreset));
    });
  });

  // Form submit -> load GitHub user or active preset and start race
  userForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const typed = userInput.value.trim();
    if (typed) {
      statusLine.textContent = `Fetching @${typed}'s GitHub calendar...`;
      const cal = await fetchGitHubCalendar(typed);
      statusLine.textContent = cal.isFallback
        ? `Offline/rate-limit fallback: deterministic track generated for @${cal.handle}`
        : `Loaded live GitHub calendar for @${cal.handle}!`;
      loadTrackIntoScene(cal);
    }
    startRace();
  });

  // Topbar & Modal buttons
  document.getElementById('tb-menu').addEventListener('click', openMenu);
  document.getElementById('tb-cam').addEventListener('click', cycleCamera);
  document.getElementById('tb-time').addEventListener('click', toggleNight);
  document.getElementById('tb-audio').addEventListener('click', toggleAudio);
  document.getElementById('tb-restart').addEventListener('click', startRace);

  document.getElementById('btn-retry').addEventListener('click', () => startRace());
  document.getElementById('btn-race-data')?.addEventListener('click', openTelemetryModal);
  document.getElementById('btn-watch-replay')?.addEventListener('click', () => startReplayPlayback(0));
  document.getElementById('btn-menu').addEventListener('click', openMenu);

  // Home & Away 2-Leg Challenge controls
  document.getElementById('btn-open-ha')?.addEventListener('click', () => showOverlay('homeaway'));
  document.getElementById('btn-ha-close')?.addEventListener('click', () => showOverlay('menu'));
  document.getElementById('ha-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const homeH = (document.getElementById('ha-home')?.value || 'sundaze').trim();
    const awayH = (document.getElementById('ha-away')?.value || 'monsoon').trim();
    homeAwayState = { homeHandle: homeH, awayHandle: awayH, leg: 1, leg1Time: 0 };
    const homeCal = await fetchGitHubCalendar(homeH);
    loadTrackIntoScene(homeCal);
    startRace();
  });

  // Telemetry interactive scrubbing & Watch/Practice actions
  document.getElementById('btn-tel-close')?.addEventListener('click', () => showOverlay('finish'));
  document.getElementById('btn-tel-watch')?.addEventListener('click', () => {
    startReplayPlayback(selectedTelemetryFrame ? selectedTelemetryFrame.t : 0);
  });
  document.getElementById('btn-tel-practice')?.addEventListener('click', () => {
    startRace(selectedTelemetryFrame ? Math.max(currentTrack.startS, selectedTelemetryFrame.s - 35) : null);
  });
  const scrubTelemetry = (clientX) => {
    const rep = lastFinishedRecord || ghostReplay;
    if (!rep || !telCanvas) return;
    const rect = telCanvas.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left - 46 * (rect.width / telCanvas.width)) / Math.max(1, rect.width - 62 * (rect.width / telCanvas.width))));
    selectedTelemetryFrame = drawTelemetryChart(telCanvas, currentTrack, rep, frac);
    if (selectedTelemetryFrame) {
      telCursorInfo.textContent = `${Math.round(selectedTelemetryFrame.speed * 3.6)} km/h at ${formatLapTime(selectedTelemetryFrame.t)}`;
    }
  };
  let scrubbingTel = false;
  telCanvas?.addEventListener('pointerdown', (e) => { scrubbingTel = true; scrubTelemetry(e.clientX); });
  window.addEventListener('pointermove', (e) => { if (scrubbingTel) scrubTelemetry(e.clientX); });
  window.addEventListener('pointerup', () => { scrubbingTel = false; });

  // Replay Scrubber Bar controls
  repPlayBtn?.addEventListener('click', () => {
    replayPaused = !replayPaused;
    repPlayBtn.textContent = replayPaused ? 'Play' : 'Pause';
  });
  document.getElementById('rep-back')?.addEventListener('click', () => {
    replayPlayhead = Math.max(0, replayPlayhead - 5.0);
  });
  repSlider?.addEventListener('input', () => {
    const rep = lastFinishedRecord || ghostReplay;
    if (!rep) return;
    replayPlayhead = (Number(repSlider.value) / 1000) * rep.lapTime;
  });
  repSpeedBtn?.addEventListener('click', () => {
    const speeds = [0.5, 1.0, 2.0];
    replaySpeed = speeds[(speeds.indexOf(replaySpeed) + 1) % speeds.length];
    repSpeedBtn.textContent = `${replaySpeed}×`;
  });
  document.getElementById('rep-exit')?.addEventListener('click', () => {
    mode = 'finish';
    sound.update(physState, false);
    showOverlay('finish');
  });
  document.getElementById('btn-share').addEventListener('click', async () => {
    if (!lastFinishedRecord) return;
    const hash = encodeRecordHash(lastFinishedRecord);
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(url);
      shareStatus.textContent = 'Copied #record link with full ghost replay to clipboard!';
    } catch {
      shareStatus.textContent = 'URL hash updated! Copy the address bar to share.';
    }
  });

  document.getElementById('btn-resume').addEventListener('click', togglePause);
  document.getElementById('btn-pause-restart').addEventListener('click', startRace);
  document.getElementById('btn-pause-menu').addEventListener('click', openMenu);
}

// Main Animation Loop
const clock = new THREE.Clock();
let prevRailHits = 0;
let prevPortalIdx = -1;
let prevGear = 1;
let prevBoostCount = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  const elapsed = clock.elapsedTime;

  // Smooth Day/Night crossfade
  const targetNight = isNight ? 1 : 0;
  nightMix += (targetNight - nightMix) * Math.min(1, dt * 3.5);
  hemiLight.intensity = THREE.MathUtils.lerp(1.38, 0.72, nightMix);
  hemiLight.color.setHex(nightMix > 0.5 ? 0x5c8ab8 : 0xe6f5ff);
  hemiLight.groundColor.setHex(nightMix > 0.5 ? 0x162b26 : 0x62806d);
  sunLight.intensity = THREE.MathUtils.lerp(2.55, 0.95, nightMix);
  sunLight.color.setHex(nightMix > 0.5 ? 0x8cc5ff : 0xfff5dc);
  fog.color.lerpColors(new THREE.Color(0xe6ecdc), new THREE.Color(0x0b1622), nightMix);
  fog.density = THREE.MathUtils.lerp(0.00044, 0.00070, nightMix);

  if (world) world.update(elapsed, nightMix, sunDir);

  let currentSample = null;
  let ghostSample = null;
  let ghostDelta = null;
  let countdownText = '';

  if (currentTrack && physState && playerCar) {
    const gp = pollGamepad();
    const mergedInput = gp
      ? {
          throttle: input.throttle || gp.throttle,
          brake: input.brake || gp.brake,
          left: input.left || gp.left,
          right: input.right || gp.right,
          drift: input.drift || gp.drift,
        }
      : input;

    if (mode === 'countdown') {
      countdownTimer -= dt;
      // 5 lights light up sequentially from 3.0s down to 0.5s, then GO at 0
      const litCount = countdownTimer > 0 ? Math.min(5, Math.max(0, Math.ceil((3.1 - countdownTimer) / 0.52))) : -1;
      world?.setStartLightCount(litCount);

      if (litCount > lastBeepCount && litCount > 0) {
        lastBeepCount = litCount;
        sound.playCountdownBeep(false);
      }

      countdownText = mergedInput.throttle ? 'REVVED — WAIT FOR LIGHTS OUT!' : 'HOLD W OR ↑ TO LAUNCH';
      physState.rpm = mergedInput.throttle ? 0.78 + Math.sin(elapsed * 32) * 0.06 : 0.2;
      sound.update(physState, true);

      if (countdownTimer <= 0) {
        world?.setStartLightCount(-1);
        sound.playCountdownBeep(true);
        physState.started = true;
        // Perfect launch bonus if holding throttle at lights out
        if (mergedInput.throttle) physState.boost = 0.55;
        prevRailHits = 0;
        prevPortalIdx = -1;
        prevGear = 1;
        prevBoostCount = 0;
        mode = 'race';
        showOverlay('race');
      }
      currentSample = applyCarTransform(playerCar.root, currentTrack, physState.s, physState.lat, physState.yaw, 0);
      playerCar.updateVisuals(physState, elapsed, nightMix);
    } else if (mode === 'race') {
      const gfNow = ghostReplay ? sampleReplayAt(ghostReplay, physState.lapTime) : null;
      currentSample = stepPhysics(physState, mergedInput, currentTrack, dt, gfNow);
      applyCarTransform(playerCar.root, currentTrack, physState.s, physState.lat, physState.yaw, physState.slip);
      playerCar.updateVisuals(physState, elapsed, nightMix);
      recorder.capture(physState);

      if (physState.railHits > prevRailHits) {
        prevRailHits = physState.railHits;
        sound.playRailThud();
      }
      if (physState.lastPortalIdx !== prevPortalIdx) {
        prevPortalIdx = physState.lastPortalIdx;
        sound.playPortalChime();
        vfx.emitShiftPop(playerCar.root, true);
      }
      if (physState.boostCount > prevBoostCount) {
        prevBoostCount = physState.boostCount;
        sound.playBoostFire();
        vfx.emitShiftPop(playerCar.root, true);
      }
      if (physState.gear !== prevGear && physState.gear > 0) {
        const up = physState.gear > prevGear;
        prevGear = physState.gear;
        sound.playGearShift(up);
        if (up) vfx.emitShiftPop(playerCar.root, false);
      }
      sound.update(physState, true);

      // Update Ghost Car
      if (gfNow && ghostCar) {
        ghostSample = applyCarTransform(ghostCar.root, currentTrack, gfNow.s, gfNow.lat, gfNow.yaw, 0);
        ghostCar.updateVisuals({ ...physState, dist: gfNow.s, speed: gfNow.speed, turn: 0, slip: 0, accel: 0 }, elapsed, nightMix);
        ghostDelta = computeGhostDelta(ghostReplay, physState.s, physState.lapTime);
      }

      if (physState.finished) finishRace();
    } else if (mode === 'replay') {
      const rep = lastFinishedRecord || ghostReplay;
      if (!replayPaused) {
        replayPlayhead += dt * replaySpeed;
      }
      if (rep && replayPlayhead > rep.lapTime + 0.6) replayPlayhead = 0;
      if (rep && repSlider && repTimeEl) {
        repSlider.value = String(Math.round((Math.min(replayPlayhead, rep.lapTime) / Math.max(0.1, rep.lapTime)) * 1000));
        repTimeEl.textContent = formatLapTime(replayPlayhead).slice(0, -2);
      }
      const rf = sampleReplayAt(rep, replayPlayhead);
      if (rf) {
        physState.lapTime = replayPlayhead;
        physState.s = rf.s;
        physState.lat = rf.lat;
        physState.yaw = rf.yaw;
        physState.speed = rf.speed;
        physState.dist = rf.s;
        physState.boost = rf.boost ? 0.5 : 0;
        physState.drifting = Boolean(rf.drift);
        const kmh = rf.speed * 3.6;
        physState.gear = Math.min(8, Math.max(1, Math.ceil(kmh / 38)));
        physState.rpm = THREE.MathUtils.clamp((kmh % 38) / 38 * 0.7 + 0.28, 0.2, 0.98);
        currentSample = applyCarTransform(playerCar.root, currentTrack, rf.s, rf.lat, rf.yaw, 0);
        playerCar.updateVisuals(physState, elapsed, nightMix);
        sound.update(physState, !replayPaused);
      }
    } else {
      currentSample = currentTrack.sampleAt(physState.s);
      playerCar.updateVisuals(physState, elapsed, nightMix);
    }

    // Move shadow-casting directional light frustum to stay centered on the car
    const focus = mode === 'menu' ? camera.position : playerCar.root.position;
    sunLight.position.copy(focus).add(sunOffset);
    sunLight.target.position.copy(focus);
    sunLight.target.updateMatrixWorld();

    // Update night-race headlight pool ahead of the car
    if (currentSample && mode !== 'menu') {
      headlight.position
        .copy(playerCar.root.position)
        .addScaledVector(currentSample.tangent, 12)
        .addScaledVector(currentSample.up, 3.2);
      headlight.intensity = nightMix * 85;
    } else {
      headlight.intensity = 0;
    }
  }

  updateCamera(dt, elapsed);

  // Update dynamic racing VFX (curved world-space wingtip vortex ribbons, tire smoke, skid marks, sparks!)
  vfx.update(dt, camera, playerCar?.root, physState, mode === 'race' || mode === 'replay', currentSample);

  // Keep sky dome & water centered on camera so far clip plane never clips the sky!
  if (world) {
    world.sky.mesh.position.copy(camera.position);
    world.water.mesh.position.set(camera.position.x, 0, camera.position.z);
  }

  renderer.render(scene, camera);

  // Render 2D HUD overlay
  const hudVisible = mode === 'countdown' || mode === 'race' || mode === 'replay';
  renderHud(hudCanvas, {
    visible: hudVisible,
    state: physState,
    track: currentTrack,
    sample: currentSample,
    ghostSample,
    ghostDelta,
    upcomingTurn: currentSample ? getUpcomingTurn(currentTurns, physState.s) : null,
    countdownText,
    isReplay: mode === 'replay',
    camName: CAM_MODES[camIdx],
  });
}

async function boot() {
  setupResize();
  bindEvents();

  carAsset = await loadCarGeometries();

  // Check if launched via a shared #record=a0.gp1.<handle>.<payload> link!
  const shared = decodeRecordHash(window.location.hash);
  if (shared) {
    statusLine.textContent = `Loaded shared #record for @${shared.handle} (${formatLapTime(shared.lapTime)}) — Race their ghost!`;
    userInput.value = shared.handle;
    const cal = await fetchGitHubCalendar(shared.handle);
    loadTrackIntoScene(cal, shared);
  } else {
    loadTrackIntoScene(buildPresetCalendar(0));
  }

  showOverlay('menu');
  animate();
}

boot();
