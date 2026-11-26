/**
 * f0 contour model: control points with normalised time t ∈ [0, 1] and f0 in Hz.
 * Interpolation is monotone piecewise-cubic Hermite (PCHIP, Fritsch–Carlson)
 * in the semitone domain, so contours never overshoot between control points.
 */

export interface ContourPoint {
  t: number;  // normalised time 0..1
  hz: number; // f0 in Hz
}

export const F0_MIN = 50;
export const F0_MAX = 400;
const REF_HZ = 100;

export const hzToSt = (hz: number) => 12 * Math.log2(hz / REF_HZ);
export const stToHz = (st: number) => REF_HZ * Math.pow(2, st / 12);
export const clampHz = (hz: number) => Math.max(F0_MIN, Math.min(F0_MAX, hz));

/** Sort, clamp and pin endpoints to t = 0 and t = 1. */
export function normalizeContour(points: ContourPoint[]): ContourPoint[] {
  const pts = points
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.hz))
    .map((p) => ({ t: Math.max(0, Math.min(1, p.t)), hz: clampHz(p.hz) }))
    .sort((a, b) => a.t - b.t);
  if (pts.length === 0) return [{ t: 0, hz: 100 }, { t: 1, hz: 100 }];
  if (pts.length === 1) return [{ t: 0, hz: pts[0].hz }, { t: 1, hz: pts[0].hz }];
  pts[0].t = 0;
  pts[pts.length - 1].t = 1;
  // drop interior duplicates in time
  const out: ContourPoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].t - out[out.length - 1].t > 1e-4 || i === pts.length - 1) out.push(pts[i]);
  }
  out[out.length - 1].t = 1;
  return out;
}

/** Fritsch–Carlson PCHIP slopes. */
function pchipSlopes(x: number[], y: number[]): number[] {
  const n = x.length;
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(x[i + 1] - x[i]);
    d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  }
  const m = new Array<number>(n).fill(0);
  if (n === 2) {
    m[0] = m[1] = d[0];
    return m;
  }
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  const endSlope = (h0: number, h1: number, d0: number, d1: number) => {
    let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (Math.sign(s) !== Math.sign(d0)) s = 0;
    else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) s = 3 * d0;
    return s;
  };
  m[0] = endSlope(h[0], h[1], d[0], d[1]);
  m[n - 1] = endSlope(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  return m;
}

/** Build a fast evaluator f(t) → Hz for a contour (t in 0..1). */
export function makeContourFn(points: ContourPoint[], shiftSt = 0): (t: number) => number {
  const pts = normalizeContour(points);
  const x = pts.map((p) => p.t);
  const y = pts.map((p) => hzToSt(p.hz));
  const m = pchipSlopes(x, y);
  return (tIn: number) => {
    const t = Math.max(0, Math.min(1, tIn));
    let k = 0;
    while (k < x.length - 2 && t > x[k + 1]) k++;
    const h = x[k + 1] - x[k];
    const s = (t - x[k]) / h;
    const s2 = s * s;
    const s3 = s2 * s;
    const st =
      (2 * s3 - 3 * s2 + 1) * y[k] + (s3 - 2 * s2 + s) * h * m[k] + (-2 * s3 + 3 * s2) * y[k + 1] + (s3 - s2) * h * m[k + 1];
    return clampHz(stToHz(st + shiftSt));
  };
}

export function evalContour(points: ContourPoint[], t: number, shiftSt = 0): number {
  return makeContourFn(points, shiftSt)(t);
}

export interface ContourPreset {
  id: string;
  label: string;
  points: ContourPoint[];
}

/** Stylised presets (approximations for demonstration, not measured norms). */
export const CONTOUR_PRESETS: ContourPreset[] = [
  { id: 'flat', label: 'Flat (100 Hz)', points: [{ t: 0, hz: 100 }, { t: 1, hz: 100 }] },
  {
    id: 'falling',
    label: 'Falling (statement)',
    points: [{ t: 0, hz: 118 }, { t: 0.2, hz: 125 }, { t: 0.65, hz: 108 }, { t: 1, hz: 80 }]
  },
  {
    id: 'rising',
    label: 'Rising (question)',
    points: [{ t: 0, hz: 105 }, { t: 0.55, hz: 100 }, { t: 1, hz: 165 }]
  },
  {
    id: 'rise-fall',
    label: 'Rise–fall',
    points: [{ t: 0, hz: 100 }, { t: 0.45, hz: 145 }, { t: 1, hz: 85 }]
  },
  {
    id: 'sv-accent1',
    label: 'Swedish accent 1 (stylised)',
    points: [{ t: 0, hz: 105 }, { t: 0.3, hz: 138 }, { t: 0.65, hz: 98 }, { t: 1, hz: 88 }]
  },
  {
    id: 'sv-accent2',
    label: 'Swedish accent 2 (stylised, two-peaked)',
    points: [
      { t: 0, hz: 112 },
      { t: 0.2, hz: 135 },
      { t: 0.45, hz: 96 },
      { t: 0.72, hz: 132 },
      { t: 1, hz: 88 }
    ]
  }
];

export function getContourPreset(id: string): ContourPoint[] {
  const p = CONTOUR_PRESETS.find((c) => c.id === id) ?? CONTOUR_PRESETS[0];
  return p.points.map((q) => ({ ...q }));
}
