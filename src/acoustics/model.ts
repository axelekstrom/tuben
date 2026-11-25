export interface TubeSection {
  length: number; // cm (> 0)
  area: number;   // cm^2 (> 0)
}

export type AcousticModelType = 'lossy' | 'lossless';

export interface FormantResult {
  index: number;      // 1-based (F1, F2, ...)
  frequency: number;  // Hz
  bandwidth: number;  // Hz (3-dB down width; nominal in lossless mode)
  magnitudeDb: number;// dB at peak
}

export interface AcousticsOptions {
  numFormants?: number;     // 1..5, default 4
  model?: AcousticModelType;// 'lossy' (Fant 1972) or 'lossless' (LF 1975)
  topFreq?: number;         // default 8000 Hz
  c?: number;               // speed of sound in cm/s, default 35300
  rho?: number;             // air density in g/cm^3, default 0.00114
  mu?: number;              // air dynamic viscosity in dyn*s/cm^2, default 1.86e-4
  wallMass?: number;        // Fant 1972 effective wall mass M_w in g/cm^2, default 1.5
  wallResistance?: number;  // Fant 1972 wall resistance R_w in dyn*s/cm^3, default 1600
}

export interface AcousticsOutput {
  model: AcousticModelType;
  freqs: Float64Array;      // 1..topFreq Hz
  peakFunction: Float64Array; // [0, 1] spectral peak indicator
  transferDb: Float64Array;   // 20*log10|H(f)| in dB
  formants: FormantResult[];
  totalLength: number;
}

/**
 * Principal complex square root with Re(result) >= 0.
 */
function complexSqrt(re: number, im: number): [number, number] {
  const r = Math.hypot(re, im);
  if (r === 0) return [0, 0];
  const u = Math.sqrt(0.5 * (r + re));
  const vMag = Math.sqrt(0.5 * (r - re));
  const v = im >= 0 ? vMag : -vMag;
  return [u, v];
}

/**
 * Complex cosh(a + j*b) and sinh(a + j*b).
 */
function complexCoshSinh(a: number, b: number): [number, number, number, number] {
  // Clamp real argument slightly to avoid Infinity for extreme inputs
  const ca = Math.min(Math.max(a, -40), 40);
  const cha = Math.cosh(ca);
  const sha = Math.sinh(ca);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  return [cha * cb, sha * sb, sha * cb, cha * sb];
}

/**
 * Find local maxima in an array with minimum spacing and prominence.
 */
function findPeaks(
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
function refinePeakFreq(y: Float64Array, freqs: Float64Array, idx: number): number {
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
function measureBandwidth3dB(db: Float64Array, freqs: Float64Array, idx: number): number {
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

/**
 * Evaluate second-order cascade resonator frequency response in dB (for lossless mode visualization).
 */
function cascadeTransferDb(freqs: Float64Array, formants: FormantResult[], fs = 16000): Float64Array {
  const out = new Float64Array(freqs.length);
  for (let k = 0; k < freqs.length; k++) {
    const f = freqs[k];
    const w = (2 * Math.PI * f) / fs;
    let mag = 1.0;
    for (const fmt of formants) {
      const theta = (2 * Math.PI * fmt.frequency) / fs;
      const r = Math.exp((-Math.PI * fmt.bandwidth) / fs);
      const a1 = -2 * r * Math.cos(theta);
      const a2 = r * r;
      const denRe = 1 + a1 * Math.cos(w) + a2 * Math.cos(2 * w);
      const denIm = -a1 * Math.sin(w) - a2 * Math.sin(2 * w);
      const denMag = Math.hypot(denRe, denIm);
      mag /= Math.max(denMag, 1e-6);
    }
    out[k] = 20 * Math.log10(Math.max(mag, 1e-4));
  }
  return out;
}

/**
 * Compute glottis-to-lips volume-velocity transfer function, peak function,
 * and formant frequencies/bandwidths for a sequence of cylindrical sections
 * ordered from LIPS (index 0) to GLOTTIS (index N-1).
 */
export function computeAcoustics(
  sections: TubeSection[],
  options: AcousticsOptions = {}
): AcousticsOutput {
  const numFormants = Math.max(1, Math.min(5, Math.round(options.numFormants ?? 4)));
  const model: AcousticModelType = options.model ?? 'lossy';
  const topFreq = Math.round(options.topFreq ?? 8000);
  const c = options.c ?? 35300;
  const rho = options.rho ?? 0.00114;
  const mu = options.mu ?? 1.86e-4;
  const wallMass = options.wallMass ?? 1.5;
  const wallResistance = options.wallResistance ?? 1600;

  if (sections.length === 0) {
    return {
      model,
      freqs: new Float64Array(0),
      peakFunction: new Float64Array(0),
      transferDb: new Float64Array(0),
      formants: [],
      totalLength: 0
    };
  }

  for (const s of sections) {
    if (!(s.length > 0 && s.area > 0 && Number.isFinite(s.length) && Number.isFinite(s.area))) {
      throw new Error('All tube sections must have finite positive length and area.');
    }
  }

  const totalLength = sections.reduce((acc, s) => acc + s.length, 0);
  const freqs = new Float64Array(topFreq);
  for (let i = 0; i < topFreq; i++) freqs[i] = i + 1;

  if (model === 'lossless') {
    // Liljencrants & Fant (1975) determinant method: l = [0, ...L], a = [1, ...A]
    const L = [0, ...sections.map((s) => s.length)];
    const A = [1, ...sections.map((s) => s.area)];
    const peakFunction = new Float64Array(topFreq);

    for (let i = 0; i < topFreq; i++) {
      const wc = (2 * Math.PI * freqs[i]) / c;
      let v = wc * L[1];
      let d1 = 1.0;
      let y = Math.cos(v) - wc * L[0] * Math.sin(v);
      for (let k = 2; k < L.length; k++) {
        const v1 = v;
        v = wc * L[k];
        const d2 = d1;
        d1 = y;
        const kp = A[k] / A[k - 1];
        const sinV1 = Math.sin(v1);
        const bp = Math.abs(sinV1) < 1e-12 ? kp * (v / (v1 || 1e-12)) : (kp * Math.sin(v)) / sinV1;
        const dp = Math.cos(v) + bp * Math.cos(v1);
        y = dp * d1 - bp * d2;
      }
      peakFunction[i] = 1.0 / (1.0 + y * y);
    }

    const peakIndices = findPeaks(peakFunction, freqs, 80, 100, 0.01, numFormants);
    const provisional: FormantResult[] = peakIndices.map((idx, n) => ({
      index: n + 1,
      frequency: Math.round(refinePeakFreq(peakFunction, freqs, idx)),
      bandwidth: 100,
      magnitudeDb: 0
    }));
    const transferDb = cascadeTransferDb(freqs, provisional, topFreq * 2);
    for (let n = 0; n < provisional.length; n++) {
      const idx = peakIndices[n];
      provisional[n].magnitudeDb = Number(transferDb[idx].toFixed(1));
    }

    return {
      model,
      freqs,
      peakFunction,
      transferDb,
      formants: provisional,
      totalLength
    };
  }

  // Lossy chain-matrix model (Fant 1972 / Flanagan 1972 / Sondhi & Schroeter 1987)
  const peakFunction = new Float64Array(topFreq);
  const transferDb = new Float64Array(topFreq);

  const A0 = sections[0].area;
  const aLip = Math.sqrt(A0 / Math.PI);
  const Rr = (128 * rho * c) / (9 * Math.PI * Math.PI * A0);
  const Lr = (8 * rho * aLip) / (3 * Math.PI * A0);

  // Precompute per-section geometry constants
  const secLen = sections.map((s) => s.length);
  const secArea = sections.map((s) => s.area);
  const secCirc = secArea.map((a) => 2 * Math.sqrt(Math.PI * a));
  const secLac = secArea.map((a) => rho / a);
  const secCac = secArea.map((a) => a / (rho * c * c));

  for (let i = 0; i < topFreq; i++) {
    const w = 2 * Math.PI * freqs[i];

    // Radiation impedance Z_rad = (j*w*Lr * Rr) / (Rr + j*w*Lr)
    const xl = w * Lr;
    const radDen = Rr * Rr + xl * xl;
    const zRadRe = (Rr * xl * xl) / radDen;
    const zRadIm = (Rr * Rr * xl) / radDen;

    // Accumulate M = M_{N-1} * ... * M_0
    // We only need row 1 (M10, M11) for H = 1 / (M10 * Zrad + M11),
    // but we maintain all 4 complex entries of M for full accuracy across sections.
    let m00r = 1, m00i = 0;
    let m01r = 0, m01i = 0;
    let m10r = 0, m10i = 0;
    let m11r = 1, m11i = 0;

    // Wall mechanical impedance Z_w = R_w + j*w*M_w
    const zwDen = wallResistance * wallResistance + w * wallMass * (w * wallMass);
    const invZwRe = wallResistance / zwDen;
    const invZwIm = -(w * wallMass) / zwDen;

    for (let k = 0; k < sections.length; k++) {
      const area = secArea[k];
      const circ = secCirc[k];
      const len = secLen[k];
      const Lac = secLac[k];
      const Cac = secCac[k];

      // Viscous & thermal losses
      const rv = (circ / (area * area)) * Math.sqrt((rho * mu * w) / 2);
      const gt = 0.475 * rv * (Cac / Lac);

      const zRe = rv;
      const zIm = w * Lac;
      const yRe = gt + circ * invZwRe;
      const yIm = w * Cac + circ * invZwIm;

      // gamma = sqrt(Z * Y)
      const zyRe = zRe * yRe - zIm * yIm;
      const zyIm = zRe * yIm + zIm * yRe;
      const [gRe, gIm] = complexSqrt(zyRe, zyIm);

      // Z0 = sqrt(Z / Y)
      const yMag2 = yRe * yRe + yIm * yIm;
      const zDivYRe = (zRe * yRe + zIm * yIm) / yMag2;
      const zDivYIm = (zIm * yRe - zRe * yIm) / yMag2;
      const [z0Re, z0Im] = complexSqrt(zDivYRe, zDivYIm);

      // invZ0 = 1 / Z0
      const z0Mag2 = z0Re * z0Re + z0Im * z0Im;
      const invZ0Re = z0Re / z0Mag2;
      const invZ0Im = -z0Im / z0Mag2;

      const [chRe, chIm, shRe, shIm] = complexCoshSinh(gRe * len, gIm * len);

      // Section matrix A:
      // A00 = ch, A01 = Z0 * sh, A10 = sh / Z0, A11 = ch
      const a01Re = z0Re * shRe - z0Im * shIm;
      const a01Im = z0Re * shIm + z0Im * shRe;
      const a10Re = invZ0Re * shRe - invZ0Im * shIm;
      const a10Im = invZ0Re * shIm + invZ0Im * shRe;

      // N = A * M
      const n00r = chRe * m00r - chIm * m00i + (a01Re * m10r - a01Im * m10i);
      const n00i = chRe * m00i + chIm * m00r + (a01Re * m10i + a01Im * m10r);

      const n01r = chRe * m01r - chIm * m01i + (a01Re * m11r - a01Im * m11i);
      const n01i = chRe * m01i + chIm * m01r + (a01Re * m11i + a01Im * m11r);

      const n10r = a10Re * m00r - a10Im * m00i + (chRe * m10r - chIm * m10i);
      const n10i = a10Re * m00i + a10Im * m00r + (chRe * m10i + chIm * m10r);

      const n11r = a10Re * m01r - a10Im * m01i + (chRe * m11r - chIm * m11i);
      const n11i = a10Re * m01i + a10Im * m01r + (chRe * m11i + chIm * m11r);

      m00r = n00r; m00i = n00i;
      m01r = n01r; m01i = n01i;
      m10r = n10r; m10i = n10i;
      m11r = n11r; m11i = n11i;
    }

    // D_eff = M10 * Z_rad + M11
    const deffRe = m10r * zRadRe - m10i * zRadIm + m11r;
    const deffIm = m10r * zRadIm + m10i * zRadRe + m11i;
    const deffMag2 = deffRe * deffRe + deffIm * deffIm;
    const hMag = 1.0 / Math.sqrt(Math.max(deffMag2, 1e-24));

    peakFunction[i] = 1.0 / (1.0 + deffMag2);
    transferDb[i] = 20 * Math.log10(Math.max(hMag, 1e-6));
  }

  const peakIndices = findPeaks(transferDb, freqs, 80, 80, 0.3, numFormants);
  const formants: FormantResult[] = peakIndices.map((idx, n) => ({
    index: n + 1,
    frequency: Math.round(refinePeakFreq(transferDb, freqs, idx)),
    bandwidth: Math.round(measureBandwidth3dB(transferDb, freqs, idx)),
    magnitudeDb: Number(transferDb[idx].toFixed(1))
  }));

  return {
    model,
    freqs,
    peakFunction,
    transferDb,
    formants,
    totalLength
  };
}
