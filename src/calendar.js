// Deterministic calendar presets (matching git.gp's sundaze / monsoon / offshore)
// plus live GitHub contribution calendar loader with deterministic fallback.

export const PRESET_META = [
  { id: 0, slug: 'sundaze', name: 'City sprint', subtitle: '37-day bridge bay · 54-commit peak tower' },
  { id: 1, slug: 'monsoon', name: 'Harbour run', subtitle: '15-day coastal span · technical skyline' },
  { id: 2, slug: 'offshore', name: 'Offshore', subtitle: '0 commits · pure open-ocean circuit' },
];

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDays(isoStart, offset) {
  const d = new Date(isoStart + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

export function buildPresetCalendar(presetId) {
  const start = '2025-12-14';
  const days = new Array(365);

  if (presetId === 2) {
    // offshore: 0 commits across all 365 days -> open-ocean circuit
    for (let i = 0; i < 365; i++) {
      days[i] = { date: addDays(start, i), count: 0, level: 0 };
    }
    return finalizeCalendar('offshore', 'Offshore', days, true, 2);
  }

  const isSundaze = presetId === 0;
  const rng = mulberry32(hash32(isSundaze ? 'gitgp-sundaze-v3' : 'gitgp-monsoon-v3'));

  for (let i = 0; i < 365; i++) {
    const dow = i % 7;
    const weekdayBias = dow === 0 || dow === 6 ? 0.52 : 1.0;
    let count = 0;

    if (isSundaze && i >= 165 && i <= 201) {
      // 37-day zero-commit gap -> huge suspension bridge bay
      count = 0;
    } else if (!isSundaze && i > 265 && i < 281) {
      // 15-day zero-commit gap -> harbour suspension bridge
      count = 0;
    } else if (i >= 68 && i <= 91) {
      // Forced active streak -> glowing streak portals
      count = Math.floor(3 + rng() * (isSundaze ? 14 : 6));
    } else if (i === 220) {
      // Peak day tower with giant Anton billboard
      count = isSundaze ? 54 : 8;
    } else {
      const wave = 0.5 + 0.5 * Math.sin(i * 0.075 + (isSundaze ? 0.4 : 1.9));
      const p = (isSundaze ? 0.56 : 0.48) * weekdayBias * (0.65 + 0.55 * wave);
      if (rng() < p) {
        const raw = Math.pow(rng(), 2.1) * (isSundaze ? 22 : 8);
        count = Math.max(1, Math.round(raw));
      }
    }

    days[i] = { date: addDays(start, i), count, level: 0 };
  }

  return finalizeCalendar(
    isSundaze ? 'sundaze' : 'monsoon',
    isSundaze ? 'City sprint' : 'Harbour run',
    days,
    true,
    presetId
  );
}

export function buildSyntheticUserCalendar(handle) {
  const clean = handle.trim().toLowerCase() || 'racer';
  const rng = mulberry32(hash32('gh-user:' + clean));
  const start = '2025-12-14';
  const gapStart = 110 + Math.floor(rng() * 140);
  const gapLen = 16 + Math.floor(rng() * 18);
  const streakStart = 40 + Math.floor(rng() * 60);
  const streakLen = 12 + Math.floor(rng() * 14);
  const peakIdx = Math.min(340, gapStart + gapLen + 10 + Math.floor(rng() * 40));

  const days = new Array(365);
  for (let i = 0; i < 365; i++) {
    let count = 0;
    if (i >= gapStart && i < gapStart + gapLen) {
      count = 0;
    } else if (i >= streakStart && i < streakStart + streakLen) {
      count = 2 + Math.floor(rng() * 11);
    } else if (i === peakIdx) {
      count = 28 + Math.floor(rng() * 40);
    } else if (rng() < 0.52) {
      count = Math.max(1, Math.round(Math.pow(rng(), 2.2) * 18));
    }
    days[i] = { date: addDays(start, i), count, level: 0 };
  }
  return finalizeCalendar(clean, clean, days, false, -1, true);
}

export async function fetchGitHubCalendar(username) {
  const clean = username.trim().replace(/^@/, '').replace(/^https?:\/\/github\.com\//i, '').split('/')[0];
  if (!clean) return buildPresetCalendar(0);

  // Check if user typed one of the built-in presets
  const lower = clean.toLowerCase();
  if (lower === 'sundaze') return buildPresetCalendar(0);
  if (lower === 'monsoon') return buildPresetCalendar(1);
  if (lower === 'offshore') return buildPresetCalendar(2);

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(clean)}?y=last`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.contributions) || data.contributions.length < 300) {
      throw new Error('Incomplete calendar payload');
    }

    const slice = data.contributions.slice(-365);
    const days = slice.map((c) => ({
      date: c.date,
      count: Number(c.count) || 0,
      level: Number(c.level) || 0,
    }));
    return finalizeCalendar(clean, clean, days, false, -1, false);
  } catch {
    return buildSyntheticUserCalendar(clean);
  }
}

export function finalizeCalendar(handle, label, rawDays, isDemo = false, presetId = -1, isFallback = false) {
  // Pad or slice to 371 (53 weeks x 7 days) so every column has 7 rows
  const days = [];
  const baseDate = rawDays[0]?.date || '2025-12-14';
  for (let i = 0; i < 371; i++) {
    if (i < rawDays.length) {
      days.push({
        index: i,
        week: Math.floor(i / 7),
        dow: i % 7,
        date: rawDays[i].date,
        count: Math.max(0, Math.floor(rawDays[i].count || 0)),
        level: rawDays[i].level || 0,
      });
    } else {
      days.push({
        index: i,
        week: Math.floor(i / 7),
        dow: i % 7,
        date: addDays(baseDate, i),
        count: 0,
        level: 0,
      });
    }
  }

  let totalCommits = 0;
  let peakCount = 0;
  let peakIndex = -1;
  const nonZero = [];

  for (const d of days) {
    totalCommits += d.count;
    if (d.count > 0) nonZero.push(d.count);
    if (d.count > peakCount) {
      peakCount = d.count;
      peakIndex = d.index;
    }
  }

  // Compute GitHub-style quartile levels 0..4 when missing
  nonZero.sort((a, b) => a - b);
  const q1 = nonZero[Math.floor(nonZero.length * 0.25)] || 1;
  const q2 = nonZero[Math.floor(nonZero.length * 0.5)] || 3;
  const q3 = nonZero[Math.floor(nonZero.length * 0.75)] || 7;
  for (const d of days) {
    if (d.count === 0) d.level = 0;
    else if (d.count <= q1) d.level = 1;
    else if (d.count <= q2) d.level = 2;
    else if (d.count <= q3) d.level = 3;
    else d.level = 4;
  }

  // Detect zero-commit gaps >= 14 days (suspension bridges) and streaks >= 3 days (portals)
  const gaps = [];
  const streaks = [];
  let gStart = -1;
  let sStart = -1;

  for (let i = 0; i <= 365; i++) {
    const active = i < 365 && days[i].count > 0;
    if (!active && i < 365) {
      if (gStart === -1) gStart = i;
    } else if (gStart !== -1) {
      const len = i - gStart;
      if (len >= 14 && totalCommits > 0) {
        gaps.push({
          startDay: gStart,
          endDay: i - 1,
          length: len,
          startWeek: gStart / 7,
          endWeek: (i - 1) / 7,
        });
      }
      gStart = -1;
    }

    if (active) {
      if (sStart === -1) sStart = i;
    } else if (sStart !== -1) {
      const len = i - sStart;
      if (len >= 3) {
        streaks.push({
          startDay: sStart,
          endDay: i - 1,
          length: len,
          midWeek: (sStart + i - 1) / 14,
        });
      }
      sStart = -1;
    }
  }

  const longestStreak = streaks.reduce((m, s) => Math.max(m, s.length), 0);

  return {
    handle,
    label,
    isDemo,
    presetId,
    isFallback,
    days,
    totalCommits,
    peakCount,
    peakIndex,
    gaps,
    streaks,
    longestStreak,
  };
}
