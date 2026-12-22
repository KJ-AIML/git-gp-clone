import { zlibSync, unzlibSync } from 'fflate';

// Shareable #record=a0.gp1.<handle>.<payload> encoder/decoder matching git.gp's hash-replay architecture.
// Frames sampled at 20 Hz: [t_ms, s_dm, lat_cm, yaw_mrad, speed_dm, flags]

const STORAGE_PREFIX = 'gitgp-clone-best:';

function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export class ReplayRecorder {
  constructor() {
    this.reset();
  }

  reset() {
    this.frames = [];
    this.nextSampleT = 0;
  }

  capture(state, force = false) {
    if (!force && state.lapTime < this.nextSampleT) return;
    this.nextSampleT = state.lapTime + 0.05; // 20 Hz
    this.frames.push({
      t: Number(state.lapTime.toFixed(3)),
      s: Number(state.s.toFixed(2)),
      lat: Number(state.lat.toFixed(2)),
      yaw: Number((state.yaw + state.slip * 0.55).toFixed(3)),
      speed: Number(state.speed.toFixed(1)),
      boost: state.boost > 0 ? 1 : 0,
      drift: state.drifting ? 1 : 0,
      hit: state.hit > 0.15 ? 1 : 0,
    });
  }

  finalize(handle, lapTime, topSpeed, railHits, boostCount) {
    return {
      handle,
      lapTime: Number(lapTime.toFixed(3)),
      topSpeed: Number(topSpeed.toFixed(1)),
      railHits,
      boostCount,
      frames: this.frames.slice(),
    };
  }
}

// Smooth linear interpolation of ghost / replay frames at time t
export function sampleReplayAt(replay, t) {
  if (!replay || !replay.frames || !replay.frames.length) return null;
  const frames = replay.frames;
  if (t <= frames[0].t) return frames[0];
  const last = frames[frames.length - 1];
  if (t >= last.t) return last;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = Math.max(0.0001, b.t - a.t);
  const f = (t - a.t) / span;

  return {
    t,
    s: a.s + (b.s - a.s) * f,
    lat: a.lat + (b.lat - a.lat) * f,
    yaw: a.yaw + (b.yaw - a.yaw) * f,
    speed: a.speed + (b.speed - a.speed) * f,
    boost: f < 0.5 ? a.boost : b.boost,
    drift: f < 0.5 ? a.drift : b.drift,
  };
}

// Estimate ghost time delta at current track distance s
export function computeGhostDelta(ghostReplay, currentS, currentTime) {
  if (!ghostReplay || !ghostReplay.frames || ghostReplay.frames.length < 2) return null;
  const frames = ghostReplay.frames;
  if (currentS <= frames[0].s) return 0;
  const last = frames[frames.length - 1];
  if (currentS >= last.s) return currentTime - last.t;

  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].s <= currentS) lo = mid;
    else hi = mid;
  }
  const a = frames[lo];
  const b = frames[hi];
  const span = Math.max(0.01, b.s - a.s);
  const f = (currentS - a.s) / span;
  const ghostTimeAtS = a.t + (b.t - a.t) * f;
  return currentTime - ghostTimeAtS;
}

export function encodeRecordHash(record) {
  // Compact delta-packed array for short URL hashes
  const packedFrames = [];
  let prevS = 0;
  for (let i = 0; i < record.frames.length; i += 2) {
    // 10 Hz in URL hash keeps link compact even for 90s laps
    const f = record.frames[i];
    const sDeci = Math.round(f.s * 10);
    packedFrames.push([
      Math.round(f.t * 100),
      sDeci - prevS,
      Math.round(f.lat * 100),
      Math.round(f.yaw * 1000),
      Math.round(f.speed * 10),
    ]);
    prevS = sDeci;
  }
  // Ensure final frame included
  const last = record.frames[record.frames.length - 1];
  if (last) {
    const sDeci = Math.round(last.s * 10);
    packedFrames.push([
      Math.round(last.t * 100),
      sDeci - prevS,
      Math.round(last.lat * 100),
      Math.round(last.yaw * 1000),
      Math.round(last.speed * 10),
    ]);
  }

  const payload = {
    h: record.handle,
    lt: Math.round(record.lapTime * 1000),
    ts: Math.round(record.topSpeed * 10),
    rh: record.railHits || 0,
    bc: record.boostCount || 0,
    f: packedFrames,
  };
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  const compressed = zlibSync(raw, { level: 6 });
  const slug = (record.handle || 'sundaze').replace(/[^a-zA-Z0-9_-]/g, '');
  return `#record=a0.gp1.${slug}.${toBase64Url(compressed)}`;
}

export function decodeRecordHash(hash) {
  if (!hash || !hash.startsWith('#record=')) return null;
  try {
    const body = hash.slice('#record='.length);
    const parts = body.split('.');
    if (parts.length < 4 || parts[0] !== 'a0' || parts[1] !== 'gp1') return null;
    const b64 = parts.slice(3).join('.');
    const bytes = fromBase64Url(b64);
    const json = new TextDecoder().decode(unzlibSync(bytes));
    const p = JSON.parse(json);
    if (!p || !Array.isArray(p.f)) return null;

    let accS = 0;
    const frames = p.f.map((row) => {
      accS += row[1];
      return {
        t: row[0] / 100,
        s: accS / 10,
        lat: row[2] / 100,
        yaw: row[3] / 1000,
        speed: row[4] / 10,
        boost: 0,
        drift: 0,
      };
    });

    return {
      handle: p.h || parts[2],
      lapTime: p.lt / 1000,
      topSpeed: p.ts / 10,
      railHits: p.rh || 0,
      boostCount: p.bc || 0,
      frames,
    };
  } catch {
    return null;
  }
}

export function loadBestRecord(handle) {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + handle.toLowerCase());
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveBestRecord(record) {
  try {
    const key = STORAGE_PREFIX + record.handle.toLowerCase();
    const prev = loadBestRecord(record.handle);
    if (!prev || record.lapTime < prev.lapTime) {
      localStorage.setItem(key, JSON.stringify(record));
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
