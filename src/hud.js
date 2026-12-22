import { CELL, rowToZ, weekToX } from './track.js';

const LEVEL_COLORS_LIGHT = ['#ebedf0', '#9be9a8', '#40c463', '#30a14e', '#216e39'];
const LEVEL_COLORS_DARK = ['rgba(255,255,255,0.09)', '#1b4d33', '#2d7a4a', '#39b55d', '#63f085'];

export function formatLapTime(sec) {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const ms = Math.floor((rem - whole) * 1000);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

export function drawCalendarPreview(canvas, calendar, track) {
  if (!canvas || !calendar) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const cellW = w / 53;
  const cellH = h / 7;
  const pad = 1.6;

  for (const d of calendar.days) {
    if (d.week >= 53) continue;
    ctx.fillStyle = LEVEL_COLORS_LIGHT[d.level] || LEVEL_COLORS_LIGHT[0];
    ctx.fillRect(
      d.week * cellW + pad * 0.5,
      d.dow * cellH + pad * 0.5,
      Math.max(1, cellW - pad),
      Math.max(1, cellH - pad)
    );
  }

  // Draw red racing centerline across the contribution calendar
  if (track && track.pts) {
    ctx.save();
    ctx.strokeStyle = '#f33919';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < track.knotCount; i += 16) {
      const wk = track.weeks[i];
      const row = track.pts[i].z / CELL + 3;
      const px = (wk / 53) * w;
      const py = ((row + 0.5) / 7) * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function renderHud(canvas, ctxData) {
  const {
    visible,
    state,
    track,
    sample,
    ghostSample,
    ghostDelta,
    upcomingTurn,
    countdownText,
    isReplay,
    camName,
  } = ctxData;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (canvas.width !== Math.floor(vw * dpr) || canvas.height !== Math.floor(vh * dpr)) {
    canvas.width = Math.floor(vw * dpr);
    canvas.height = Math.floor(vh * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);
  if (!visible || !track || !state || !sample) return;

  // 0. CINEMATIC SPEED LINES & EDGE VIGNETTE (boost / high-speed anime-arcade motion feel!)
  const kmhLive = Math.abs(state.speed) * 3.6;
  const speedIntensity = Math.max(0, Math.min(1, (kmhLive - 205) / 100)) + (state.boost > 0 ? 0.55 : 0);
  if (speedIntensity > 0.04) {
    ctx.save();
    const cx = vw * 0.5;
    const cy = vh * 0.48;
    const maxR = Math.hypot(cx, cy);
    const tNow = performance.now() * 0.015;
    const lineCount = state.boost > 0 ? 34 : 20;
    ctx.strokeStyle = state.boost > 0
      ? `rgba(210, 255, 71, ${Math.min(0.42, speedIntensity * 0.30)})`
      : `rgba(255, 255, 250, ${Math.min(0.24, speedIntensity * 0.22)})`;
    ctx.lineWidth = state.boost > 0 ? 2.2 : 1.4;
    for (let i = 0; i < lineCount; i++) {
      const a = (i / lineCount) * Math.PI * 2 + Math.sin(i * 12.3 + Math.floor(tNow)) * 0.08;
      const r0 = maxR * (0.62 + ((i * 37 + Math.floor(tNow * 1.7)) % 18) * 0.014);
      const r1 = maxR * 1.05;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle red impact edge pulse on guardrail hit
  if (state.hit > 0.04) {
    ctx.save();
    const g = ctx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.35, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.72);
    g.addColorStop(0, 'rgba(243, 57, 25, 0)');
    g.addColorStop(1, `rgba(243, 57, 25, ${Math.min(0.38, state.hit * 0.65)})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, vw, vh);
    ctx.restore();
  }

  const progress = Math.max(0, Math.min(1, (state.s - track.startS) / Math.max(1, track.raceLength)));

  // 1. TOP-LEFT: Lap Timer, Handle/Mode & Ghost Delta
  const tlX = 18;
  const tlY = 16;
  ctx.save();
  roundRect(ctx, tlX, tlY, 206, 76, 12);
  ctx.fillStyle = 'rgba(9, 41, 34, 0.80)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(252, 252, 249, 0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.font = '600 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = isReplay ? '#52e5ff' : '#d2ff47';
  ctx.textAlign = 'left';
  ctx.fillText(
    isReplay ? `REPLAY · @${track.calendar.handle}` : `@${track.calendar.handle} · ${Math.round(progress * 100)}%`,
    tlX + 12,
    tlY + 19
  );

  ctx.font = '700 30px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#fcfcf9';
  ctx.fillText(formatLapTime(state.lapTime), tlX + 12, tlY + 52);

  if (ghostDelta !== null && state.started) {
    const ahead = ghostDelta <= 0;
    const sign = ahead ? '-' : '+';
    ctx.font = '600 11.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = ahead ? '#d2ff47' : '#ff6b52';
    ctx.fillText(`GHOST ${sign}${Math.abs(ghostDelta).toFixed(3)}s`, tlX + 12, tlY + 69);
  } else {
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(252,252,249,0.62)';
    ctx.fillText(`CAM: ${camName.toUpperCase()}`, tlX + 12, tlY + 69);
  }
  ctx.restore();

  // 2. TOP-CENTER: Contribution-Grid Minimap & Date Context + Upcoming Turn Alert
  const leftBound = 240;
  const rightBound = vw - 395;
  const availW = rightBound - leftBound;
  const mapW = Math.min(310, Math.max(0, availW - 28));
  if (mapW >= 180) {
    const mcX = leftBound + (availW - mapW) * 0.5;
    const mcY = 14;
    const gridH = 42;

    ctx.save();
    roundRect(ctx, mcX - 10, mcY, mapW + 20, gridH + 30, 12);
    ctx.fillStyle = 'rgba(9, 41, 34, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(252, 252, 249, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const day = track.calendar.days[sample.dayIndex];
    const dateLabel = day ? day.date : '';
    const commitLabel = sample.isBridge
      ? 'OPEN WATER · BRIDGE'
      : sample.dayCount > 0
      ? `${sample.dayCount} COMMIT${sample.dayCount === 1 ? '' : 'S'}`
      : 'QUIET DAY';

    ctx.font = '600 10.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = 'rgba(252, 252, 249, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(dateLabel, mcX, mcY + 15);
    ctx.textAlign = 'right';
    ctx.fillStyle = sample.isBridge ? '#52e5ff' : sample.dayCount > 0 ? '#d2ff47' : 'rgba(252,252,249,0.55)';
    ctx.fillText(commitLabel, mcX + mapW, mcY + 15);

    const cellW = mapW / 53;
    const cellH = gridH / 7;
    const gTop = mcY + 21;
    for (const d of track.calendar.days) {
      if (d.week >= 53) continue;
      ctx.fillStyle = LEVEL_COLORS_DARK[d.level] || LEVEL_COLORS_DARK[0];
      ctx.fillRect(mcX + d.week * cellW + 0.6, gTop + d.dow * cellH + 0.6, Math.max(1, cellW - 1.2), Math.max(1, cellH - 1.2));
    }

    // Racing line on minimap
    ctx.strokeStyle = 'rgba(243, 57, 25, 0.9)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < track.knotCount; i += 24) {
      const px = mcX + (track.weeks[i] / 53) * mapW;
      const py = gTop + ((track.pts[i].z / CELL + 3.5) / 7) * gridH;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // Ghost dot
    if (ghostSample) {
      const gx = mcX + (ghostSample.week / 53) * mapW;
      const gy = gTop + ((ghostSample.pos.z / CELL + 3.5) / 7) * gridH;
      ctx.fillStyle = '#52e5ff';
      ctx.beginPath();
      ctx.arc(gx, gy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player dot
    const px = mcX + (sample.week / 53) * mapW;
    const py = gTop + ((sample.pos.z / CELL + 3.5) / 7) * gridH;
    ctx.fillStyle = '#d2ff47';
    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#092922';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // Upcoming Turn Alert right underneath minimap
    if (upcomingTurn && state.started) {
      const near = upcomingTurn.dist < 65;
      const label = upcomingTurn.dist <= 18
        ? `TURN ${String(upcomingTurn.number).padStart(2, '0')} NOW`
        : `TURN ${String(upcomingTurn.number).padStart(2, '0')} · ${Math.round(upcomingTurn.dist)} M`;
      const arrow = upcomingTurn.dir > 0 ? '↱' : '↰';

      ctx.save();
      const bw = 186;
      const bx = (vw - bw) * 0.5;
      const by = mcY + gridH + 38;
      roundRect(ctx, bx, by, bw, 30, 8);
      ctx.fillStyle = near ? 'rgba(243, 57, 25, 0.92)' : 'rgba(9, 41, 34, 0.84)';
      ctx.fill();
      ctx.strokeStyle = near ? '#ffd93d' : 'rgba(210, 255, 71, 0.45)';
      ctx.lineWidth = 1.4;
      ctx.stroke();

      ctx.font = '700 13px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#fcfcf9';
      ctx.textAlign = 'center';
      ctx.fillText(`${arrow}  ${label}  ${arrow}`, vw * 0.5, by + 19.5);
      ctx.restore();
    }
  }

  // 3. Transient Status Pills (RAIL CONTACT / STREAK BOOST / COUNTDOWN PROMPT)
  if (countdownText) {
    ctx.save();
    const tw = 260;
    const tx = (vw - tw) * 0.5;
    const ty = vh - 160;
    roundRect(ctx, tx, ty, tw, 38, 999);
    ctx.fillStyle = 'rgba(9, 41, 34, 0.86)';
    ctx.fill();
    ctx.strokeStyle = '#d2ff47';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = '700 14px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#d2ff47';
    ctx.textAlign = 'center';
    ctx.fillText(countdownText, vw * 0.5, ty + 24);
    ctx.restore();
  } else if (state.hit > 0.05) {
    ctx.save();
    const tw = 168;
    const tx = (vw - tw) * 0.5;
    const ty = vh - 154;
    roundRect(ctx, tx, ty, tw, 30, 999);
    ctx.fillStyle = 'rgba(243, 57, 25, 0.92)';
    ctx.fill();
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#fcfcf9';
    ctx.textAlign = 'center';
    ctx.fillText('RAIL CONTACT', vw * 0.5, ty + 19.5);
    ctx.restore();
  } else if (state.portalGlow > 0.25) {
    ctx.save();
    const tw = 178;
    const tx = (vw - tw) * 0.5;
    const ty = vh - 154;
    roundRect(ctx, tx, ty, tw, 30, 999);
    ctx.fillStyle = 'rgba(40, 185, 86, 0.92)';
    ctx.fill();
    ctx.font = '700 12px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#092922';
    ctx.textAlign = 'center';
    ctx.fillText('STREAK PORTAL BOOST', vw * 0.5, ty + 19.5);
    ctx.restore();
  } else if (state.drifting && state.charge >= 0.42) {
    ctx.save();
    const tw = 212;
    const tx = (vw - tw) * 0.5;
    const ty = vh - 154;
    roundRect(ctx, tx, ty, tw, 28, 999);
    ctx.fillStyle = 'rgba(210, 255, 71, 0.94)';
    ctx.fill();
    ctx.font = '700 11.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#092922';
    ctx.textAlign = 'center';
    ctx.fillText('BOOST READY — RELEASE DRIFT!', vw * 0.5, ty + 18.5);
    ctx.restore();
  }

  // 4. BOTTOM-CENTER: Digital Speedometer, Gear Box, RPM Shift Dots, DRS/Aero/Wind Telemetry & Drift Boost Gauge
  const dashW = 296;
  const dashH = 98;
  const dx = (vw - dashW) * 0.5;
  const dy = vh - dashH - 16;

  ctx.save();
  roundRect(ctx, dx, dy, dashW, dashH, 14);
  ctx.fillStyle = 'rgba(9, 41, 34, 0.84)';
  ctx.fill();
  ctx.strokeStyle = state.boost > 0 ? '#d2ff47' : state.drs ? '#4be374' : 'rgba(252, 252, 249, 0.18)';
  ctx.lineWidth = state.boost > 0 || state.drs ? 2 : 1;
  ctx.stroke();

  // RPM 12-dot Shift Bar across top
  const dots = 12;
  const litDots = Math.round(state.rpm * dots);
  for (let i = 0; i < dots; i++) {
    const dotX = dx + 22 + i * 22.9;
    const dotY = dy + 14;
    const lit = i < litDots;
    let col = 'rgba(252,252,249,0.14)';
    if (lit) {
      if (state.boost > 0) col = '#d2ff47';
      else if (i < 6) col = '#40c463';
      else if (i < 9) col = '#ffd93d';
      else col = '#f33919';
    }
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 4.2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gear Box (left)
  roundRect(ctx, dx + 14, dy + 26, 44, 42, 8);
  ctx.fillStyle = state.boost > 0 ? '#d2ff47' : '#f33919';
  ctx.fill();
  ctx.font = '700 26px "Anton", sans-serif';
  ctx.fillStyle = state.boost > 0 ? '#092922' : '#fcfcf9';
  ctx.textAlign = 'center';
  ctx.fillText(state.gear === 0 ? 'R' : String(state.gear), dx + 36, dy + 56);

  // Digital Speed (center)
  const kmh = Math.round(Math.abs(state.speed) * 3.6);
  ctx.font = '700 40px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#fcfcf9';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh).padStart(3, '0'), dx + 178, dy + 60);

  ctx.font = '600 10.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(252,252,249,0.65)';
  ctx.textAlign = 'left';
  ctx.fillText('KM/H', dx + 183, dy + 46);

  // Live DRS + Aero Downforce / Wind micro-telemetry badges on right side of dash!
  roundRect(ctx, dx + 183, dy + 52, 36, 16, 4);
  ctx.fillStyle = state.drs ? '#4be374' : 'rgba(252,252,249,0.10)';
  ctx.fill();
  ctx.font = '700 9.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = state.drs ? '#092922' : 'rgba(252,252,249,0.42)';
  ctx.textAlign = 'center';
  ctx.fillText('DRS', dx + 201, dy + 63.5);

  // Live Downforce G & Wind Vector Arrow (right edge)
  const gVal = Math.abs(state.latG || 0).toFixed(1);
  const dfVal = (state.downforceG || 0).toFixed(1);
  ctx.textAlign = 'right';
  ctx.font = '600 9.5px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(210,255,71,0.88)';
  ctx.fillText(`${gVal}G`, dx + dashW - 14, dy + 38);
  ctx.fillStyle = 'rgba(130,226,255,0.85)';
  ctx.fillText(`DF ${dfVal}G`, dx + dashW - 14, dy + 51);

  // Wind indicator arrow + speed
  const wx = dx + dashW - 44;
  const wy = dy + 62;
  ctx.save();
  ctx.translate(wx, wy);
  ctx.rotate(state.windRelAngle || 0);
  ctx.strokeStyle = sample.isBridge ? '#52e5ff' : 'rgba(252,252,249,0.58)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.lineTo(0, 5);
  ctx.moveTo(-3, 2);
  ctx.lineTo(0, 5);
  ctx.lineTo(3, 2);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = sample.isBridge ? '#52e5ff' : 'rgba(252,252,249,0.6)';
  ctx.fillText(`${Math.round(state.windKmh || 0)}`, dx + dashW - 14, dy + 65);

  // Slipstream pill if drafting behind ghost
  if (state.slipstream) {
    roundRect(ctx, dx + 68, dy - 26, 160, 22, 999);
    ctx.fillStyle = 'rgba(82, 229, 255, 0.90)';
    ctx.fill();
    ctx.font = '700 10.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#092922';
    ctx.textAlign = 'center';
    ctx.fillText('SLIPSTREAM TOW', dx + 148, dy - 11.5);
  }

  // Drift Charge / Active Boost Gauge along bottom of dash
  const barX = dx + 14;
  const barY = dy + 78;
  const barW = dashW - 28;
  const barH = 8;
  roundRect(ctx, barX, barY, barW, barH, 4);
  ctx.fillStyle = 'rgba(252,252,249,0.12)';
  ctx.fill();

  const fillFrac = state.boost > 0 ? Math.min(1, state.boost / 1.8) : state.charge;
  if (fillFrac > 0.01) {
    roundRect(ctx, barX, barY, barW * fillFrac, barH, 4);
    ctx.fillStyle = state.boost > 0 || state.charge >= 0.42 ? '#d2ff47' : '#ff8c2e';
    ctx.fill();
  }
  ctx.restore();
}
