/** Peak picking and bandwidth helpers shared by all acoustic models. */

/**
 * Find local maxima in an array with minimum spacing and prominence.
 */
export function findPeaks(
  y: Float64Array,
  freqs: Float64Array,
  minFreq: number,
  minDistanceHz: number,
  minProminence: number,
  maxPeaks: number
): number[] {
  const n = y.length;
  const candidates: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (freqs[i] < minFreq) continue;
    if (y[i] > y[i - 1] && y[i] >= y[i + 1]) {
      // Check prominence within +/- minDistanceHz window (or nearest higher peak)
      let leftMin = y[i];
      for (let j = i - 1; j >= 0; j--) {
        if (y[j] < leftMin) leftMin = y[j];
        if (y[j] > y[i]) break;
      }
      let rightMin = y[i];
      for (let j = i + 1; j < n; j++) {
        if (y[j] < rightMin) rightMin = y[j];
        if (y[j] > y[i]) break;
      }
      const prom = y[i] - Math.max(leftMin, rightMin);
      if (prom >= minProminence) {
        candidates.push(i);
      }
    }
  }

  // Enforce minimum peak-to-peak frequency distance, keeping taller peaks first
  const byHeight = [...candidates].sort((a, b) => y[b] - y[a]);
  const kept: number[] = [];
  for (const idx of byHeight) {
    const f = freqs[idx];
    if (kept.every((k) => Math.abs(freqs[k] - f) >= minDistanceHz)) {
      kept.push(idx);
    }
  }
  kept.sort((a, b) => a - b);
  return kept.slice(0, maxPeaks);
}

/**
 * Parabolic interpolation around discrete peak index for sub-Hz precision.
 */
export function refinePeakFreq(y: Float64Array, freqs: Float64Array, idx: number): number {
  if (idx <= 0 || idx >= y.length - 1) return freqs[idx];
  const y0 = y[idx - 1];
  const y1 = y[idx];
  const y2 = y[idx + 1];
  const denom = y0 - 2 * y1 + y2;
  if (Math.abs(denom) < 1e-12) return freqs[idx];
  const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / denom));
  const step = freqs[1] - freqs[0];
  return freqs[idx] + delta * step;
}

/**
 * Measure 3-dB bandwidth from dB magnitude curve around peak index.
 */
export function measureBandwidth3dB(db: Float64Array, freqs: Float64Array, idx: number): number {
  const thresh = db[idx] - 3.010299956639812;
  const step = freqs[1] - freqs[0];

  let leftF = freqs[0];
  for (let i = idx - 1; i >= 0; i--) {
    if (db[i] <= thresh) {
      const frac = (thresh - db[i]) / Math.max(db[i + 1] - db[i], 1e-9);
      leftF = freqs[i] + frac * step;
      break;
    }
    if (i > 0 && db[i - 1] > db[i] && db[i] > thresh) {
      // Hit a valley higher than -3 dB; mirror half-bandwidth from right side if available
      leftF = NaN;
      break;
    }
  }

  let rightF = freqs[freqs.length - 1];
  for (let i = idx + 1; i < db.length; i++) {
    if (db[i] <= thresh) {
      const frac = (thresh - db[i]) / Math.max(db[i - 1] - db[i], 1e-9);
      rightF = freqs[i] - frac * step;
      break;
    }
    if (i < db.length - 1 && db[i + 1] > db[i] && db[i] > thresh) {
      rightF = NaN;
      break;
    }
  }

  if (Number.isFinite(leftF) && Number.isFinite(rightF)) {
    return Math.max(10, rightF - leftF);
  }
  if (Number.isFinite(leftF)) {
    return Math.max(10, 2 * (freqs[idx] - leftF));
  }
  if (Number.isFinite(rightF)) {
    return Math.max(10, 2 * (rightF - freqs[idx]));
  }
  return 80;
}

