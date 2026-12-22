import { formatLapTime } from './hud.js';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Compute 12-13 monthly sector splits along the calendar track from recorded replay frames
export function computeMonthlySplits(track, record) {
  if (!track || !record || !record.frames || record.frames.length < 2) return [];
  const boundaries = [];
  let lastKey = '';
  for (let w = 0; w < 53; w++) {
    const day = track.calendar.days[w * 7];
    if (!day) continue;
    const key = day.date.slice(0, 7); // YYYY-MM
    if (key !== lastKey) {
      lastKey = key;
      const mIdx = Math.max(0, Math.min(11, Number(key.slice(5, 7)) - 1));
      boundaries.push({
        label: `${MONTHS_SHORT[mIdx]} ${key.slice(0, 4)}`,
        s: track.sForWeek(w),
      });
    }
  }
  boundaries.push({ label: 'Finish', s: track.finishS });

  // Helper: interpolate time when car passed arc length s
  const frames = record.frames;
  const timeAtS = (targetS) => {
    if (targetS <= frames[0].s) return frames[0].t;
    const last = frames[frames.length - 1];
    if (targetS >= last.s) return last.t;
    let lo = 0;
    let hi = frames.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (frames[mid].s <= targetS) lo = mid;
      else hi = mid;
    }
    const a = frames[lo];
    const b = frames[hi];
    const span = Math.max(0.01, b.s - a.s);
    return a.t + (b.t - a.t) * ((targetS - a.s) / span);
  };

  const splits = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const t0 = timeAtS(boundaries[i].s);
    const t1 = timeAtS(boundaries[i + 1].s);
    const dur = Math.max(0, t1 - t0);
    if (dur > 0.05) {
      splits.push({
        label: boundaries[i].label,
        startS: boundaries[i].s,
        startT: t0,
        duration: dur,
      });
    }
  }
  return splits;
}

// Render interactive Speed-vs-Distance telemetry chart onto <canvas id="telemetry-canvas">
export function drawTelemetryChart(canvas, track, record, cursorFrac = -1) {
  if (!canvas || !track || !record || !record.frames || record.frames.length < 2) return null;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const padL = 46;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxKmh = 350;

  // Clean paper-editorial chart background
  ctx.fillStyle = '#f6f3e8';
  ctx.fillRect(0, 0, w, h);

  // Horizontal speed gridlines (0, 100, 200, 300 km/h)
  ctx.font = '500 10.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const spd of [0, 100, 200, 300]) {
    const y = padT + plotH * (1 - spd / maxKmh);
    ctx.strokeStyle = 'rgba(9, 41, 34, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = '#4b615b';
    ctx.fillText(`${spd}`, padL - 8, y);
  }

  const frames = record.frames;
  const sMin = track.startS;
  const sSpan = Math.max(1, track.finishS - sMin);

  // Highlight boost zones in soft lime & rail-hit markers in vermilion
  for (let i = 1; i < frames.length; i++) {
    const f = frames[i];
    const x0 = padL + Math.max(0, Math.min(1, (frames[i - 1].s - sMin) / sSpan)) * plotW;
    const x1 = padL + Math.max(0, Math.min(1, (f.s - sMin) / sSpan)) * plotW;
    if (f.boost) {
      ctx.fillStyle = 'rgba(210, 255, 71, 0.42)';
      ctx.fillRect(x0, padT, Math.max(2, x1 - x0), plotH);
    }
    if (f.hit) {
      ctx.fillStyle = 'rgba(243, 57, 25, 0.22)';
      ctx.fillRect(x0, padT, Math.max(3, x1 - x0), plotH);
    }
  }

  // Filled area under speed curve
  ctx.beginPath();
  ctx.moveTo(padL, padT + plotH);
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const fx = Math.max(0, Math.min(1, (f.s - sMin) / sSpan));
    const fy = Math.max(0, Math.min(1, (f.speed * 3.6) / maxKmh));
    ctx.lineTo(padL + fx * plotW, padT + plotH * (1 - fy));
  }
  ctx.lineTo(padL + plotW, padT + plotH);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, 'rgba(9, 41, 34, 0.28)');
  grad.addColorStop(1, 'rgba(9, 41, 34, 0.03)');
  ctx.fillStyle = grad;
  ctx.fill();

  // Crisp speed line
  ctx.beginPath();
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const fx = Math.max(0, Math.min(1, (f.s - sMin) / sSpan));
    const fy = Math.max(0, Math.min(1, (f.speed * 3.6) / maxKmh));
    const px = padL + fx * plotW;
    const py = padT + plotH * (1 - fy);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#092922';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Red dots on rail-hit frames
  for (let i = 1; i < frames.length; i++) {
    if (frames[i].hit && !frames[i - 1].hit) {
      const fx = Math.max(0, Math.min(1, (frames[i].s - sMin) / sSpan));
      const fy = Math.max(0, Math.min(1, (frames[i].speed * 3.6) / maxKmh));
      ctx.fillStyle = '#f33919';
      ctx.beginPath();
      ctx.arc(padL + fx * plotW, padT + plotH * (1 - fy), 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Distance axis ticks (km)
  ctx.fillStyle = '#4b615b';
  ctx.textAlign = 'center';
  const totalKm = sSpan / 1000;
  for (let k = 0; k <= 4; k++) {
    const frac = k / 4;
    ctx.fillText(`${(totalKm * frac).toFixed(1)} km`, padL + frac * plotW, h - 10);
  }

  // Interactive cursor line + sampled frame return
  let selectedFrame = frames[Math.floor(frames.length * 0.5)];
  if (cursorFrac >= 0 && cursorFrac <= 1) {
    const targetS = sMin + cursorFrac * sSpan;
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < frames.length; i++) {
      const d = Math.abs(frames[i].s - targetS);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    selectedFrame = frames[bestIdx];
    const cx = padL + cursorFrac * plotW;
    const cy = padT + plotH * (1 - Math.min(1, (selectedFrame.speed * 3.6) / maxKmh));

    ctx.strokeStyle = '#f33919';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(cx, padT);
    ctx.lineTo(cx, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#f33919';
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fill();

    // Floating readout pill
    const lbl = `${Math.round(selectedFrame.speed * 3.6)} km/h · ${formatLapTime(selectedFrame.t)}`;
    const boxW = 148;
    const bx = Math.min(w - boxW - 6, Math.max(padL + 4, cx - boxW * 0.5));
    ctx.fillStyle = '#092922';
    ctx.beginPath();
    ctx.roundRect(bx, padT + 4, boxW, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#d2ff47';
    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    ctx.fillText(lbl, bx + boxW * 0.5, padT + 15.5);
  }

  return selectedFrame;
}
