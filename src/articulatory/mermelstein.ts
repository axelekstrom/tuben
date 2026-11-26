/**
 * Mermelstein-style articulatory model (after Mermelstein, P. 1973,
 * "Articulatory model for the study of speech production," JASA 53(4),
 * 1070–1082; as used in the Haskins ASY synthesizer, Rubin, Baer &
 * Mermelstein 1981).
 *
 * Midsagittal plane, centimetres, x forward (toward the lips), y up.
 * Parameters (as in Mermelstein 1973): jaw angle (rotation about the
 * condyle), tongue-body centre (x, y in the jaw frame, fixed radius circle),
 * tongue tip (x, y in the jaw frame), lip protrusion and lip opening, velum
 * lowering and hyoid position (moves larynx / tongue root).
 *
 * The vocal tract is sampled by Mermelstein's grid: horizontal lines in the
 * larynx/pharynx, radial lines from a fixed centre in the oral cavity and
 * vertical lines in the lip tube. Each grid line gives a sagittal distance d;
 * areas follow the Heinz & Stevens (1964) power law A = α·d^β per region.
 *
 * HONEST APPROXIMATIONS
 *  - The fixed contours (posterior pharyngeal wall, velum, hard palate,
 *    incisors) are hand-drawn adult-male-like shapes, not Mermelstein's
 *    digitised X-ray contours; parameter ranges are similar but not identical.
 *  - α/β coefficients are representative values in the Heinz & Stevens
 *    spirit (pharynx β = 1.5, oral β = 1.5, lips β = 1.5 with region α),
 *    not the exact published tables (which vary by speaker and position).
 *  - The velum only reshapes the oral outline; there is no nasal branch, so
 *    lowering it does not nasalise the output.
 *  - The tongue tip is a straight blade from the tongue-body tangent.
 */
import type { TubeSection } from '../acoustics/model';

export interface Pt {
  x: number;
  y: number;
}

export interface MermelsteinParams {
  jaw: number;       // jaw opening angle (deg), 0 … 20
  tongueX: number;   // tongue-body centre x offset in jaw frame (cm), −1.5 … 1.5
  tongueY: number;   // tongue-body centre y offset in jaw frame (cm), −1.5 … 1.5
  tipX: number;      // tongue-tip x offset in jaw frame (cm), −1.5 … 1
  tipY: number;      // tongue-tip y offset in jaw frame (cm), −1 … 2
  lipProtrusion: number; // cm, 0 … 1.2
  lipOpening: number;    // vertical lip opening (cm), 0.05 … 2.5
  velum: number;     // 0 = raised … 1 = lowered
  hyoidX: number;    // hyoid x offset (cm), −0.8 … 0.8
  hyoidY: number;    // hyoid y offset (cm), −1 … 1 (down = longer pharynx)
}

export const MERMELSTEIN_DEFAULT: MermelsteinParams = {
  jaw: 8,
  tongueX: 0,
  tongueY: 0,
  tipX: 0,
  tipY: 0,
  lipProtrusion: 0.2,
  lipOpening: 1.0,
  velum: 0,
  hyoidX: 0,
  hyoidY: 0
};

export const MERMELSTEIN_RANGES: Record<keyof MermelsteinParams, [number, number, number, string]> = {
  jaw: [0, 20, 0.5, 'Jaw angle (°)'],
  tongueX: [-1.5, 1.5, 0.05, 'Tongue body x (cm)'],
  tongueY: [-1.5, 1.5, 0.05, 'Tongue body y (cm)'],
  tipX: [-1.5, 1, 0.05, 'Tongue tip x (cm)'],
  tipY: [-1, 2, 0.05, 'Tongue tip y (cm)'],
  lipProtrusion: [0, 1.2, 0.05, 'Lip protrusion (cm)'],
  lipOpening: [0.05, 2.5, 0.05, 'Lip opening (cm)'],
  velum: [0, 1, 0.05, 'Velum lowering'],
  hyoidX: [-0.8, 0.8, 0.05, 'Hyoid x (cm)'],
  hyoidY: [-1, 1, 0.05, 'Hyoid y (cm)']
};

/**
 * Presets found by a constrained random search (2500 iterations per vowel,
 * penalising closures and distance from the rest posture) so that the lossy
 * Fant (1972) model of the 20-tube resampling lands near textbook values
 * (Peterson & Barney-style male: i 270/2290/3010, a 730/1090/2440,
 * u 300/870/2240; neutral 500/1500/2500). They are plausible, not measured.
 */
export const MERMELSTEIN_PRESETS: Record<'neutral' | 'i' | 'a' | 'u', MermelsteinParams> = {
  neutral: { jaw: 5.05, tongueX: 0.65, tongueY: 0.2, tipX: 0.05, tipY: 0.25, lipProtrusion: 0.2, lipOpening: 0.9, velum: 0, hyoidX: 0.05, hyoidY: -0.05 },
  i: { jaw: 0, tongueX: 1.05, tongueY: 1.2, tipX: 0.05, tipY: 1.95, lipProtrusion: 0.15, lipOpening: 0.8, velum: 0, hyoidX: 0.45, hyoidY: 0.75 },
  a: { jaw: 14.2, tongueX: -0.4, tongueY: -0.5, tipX: -0.15, tipY: -0.6, lipProtrusion: 0.15, lipOpening: 1.9, velum: 0, hyoidX: -0.8, hyoidY: -0.15 },
  u: { jaw: 2.4, tongueX: -0.3, tongueY: 0.75, tipX: 0.15, tipY: 0.35, lipProtrusion: 0.7, lipOpening: 0.4, velum: 0, hyoidX: 0.35, hyoidY: -0.65 }
};

export const AREA_COEFFS = {
  pharynx: { alpha: 1.6, beta: 1.5 },
  oral: { alpha: 1.8, beta: 1.5 },
  lips: { alpha: 2.0, beta: 1.5 }
};

const JAW_PIVOT: Pt = { x: 1.0, y: 10.0 };
const JAW_GLIDE = 0.035; // cm of forward condylar glide per degree of opening (approximation)
const TONGUE_C0: Pt = { x: 3.5, y: 6.4 };
const TONGUE_R = 2.0;
const TIP0: Pt = { x: 6.4, y: 8.0 };
const LOWER_INCISOR0: Pt = { x: 7.35, y: 8.45 };
const UPPER_INCISOR: Pt = { x: 7.6, y: 8.6 };
const GRID_CENTRE: Pt = { x: 3.4, y: 5.0 };
const HYOID0: Pt = { x: 1.8, y: 2.4 };

const rot = (p: Pt, c: Pt, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) };
};
const add = (a: Pt, b: Pt): Pt => ({ x: a.x + b.x, y: a.y + b.y });
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Tangent point on circle (c, r) from external point p; side = +1/−1 picks the tangent. */
function tangentPoint(p: Pt, c: Pt, r: number, side: number): Pt {
  const d = dist(p, c);
  if (d <= r + 1e-6) {
    const a = Math.atan2(p.y - c.y, p.x - c.x);
    return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
  }
  const base = Math.atan2(p.y - c.y, p.x - c.x);
  const off = Math.acos(r / d);
  const a = base + side * off;
  return { x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) };
}

export interface MermelsteinGeometry {
  outer: Pt[];   // posterior/superior wall (glottis → lips)
  inner: Pt[];   // anterior/inferior wall: larynx, tongue, floor, lower lip
  tongueCentre: Pt;
  tongueRadius: number;
  jawPivot: Pt;
  lowerIncisor: Pt;
  gridLines: { a: Pt; b: Pt; region: 'pharynx' | 'oral' | 'lips'; d: number }[];
  glottis: Pt;
  lipEnd: number;
}

export function buildGeometry(p: MermelsteinParams): MermelsteinGeometry {
  const jawRot = -p.jaw; // opening rotates the mandible clockwise (down at the front)
  const hy: Pt = { x: HYOID0.x + p.hyoidX, y: HYOID0.y + p.hyoidY };
  const gy = hy.y - 2.4;
  const glottis: Pt = { x: 0.7, y: gy };

  const glide: Pt = { x: JAW_GLIDE * p.jaw, y: 0 };
  const jawT = (q: Pt) => add(rot(q, JAW_PIVOT, jawRot), glide);
  const tc = add(jawT(TONGUE_C0), { x: p.tongueX, y: p.tongueY });
  const tip = add(jawT(TIP0), { x: p.tipX, y: p.tipY });
  const li = jawT(LOWER_INCISOR0);

  // Outer wall (fixed) with velum lowering
  const v = p.velum;
  const outer: Pt[] = [
    { x: 0, y: gy },
    { x: 0, y: 3 },
    { x: 0, y: 5.5 },
    { x: 0.05, y: 7.0 },
    { x: 0.3, y: 8.0 },
    { x: 1.4, y: 8.3 - 0.8 * v },
    { x: 2.4, y: 9.2 - 0.5 * v },
    { x: 3.4, y: 9.9 - 0.15 * v },
    { x: 5.0, y: 10.3 },
    { x: 6.2, y: 10.1 },
    { x: 7.0, y: 9.5 },
    UPPER_INCISOR
  ];
  const lipStart = 7.8;
  const lipEnd = 8.8 + p.lipProtrusion;
  const lipMid = (UPPER_INCISOR.y + li.y) / 2;
  const yUL = lipMid + p.lipOpening / 2;
  const yLL = lipMid - p.lipOpening / 2;
  outer.push({ x: lipStart, y: Math.max(yUL, lipMid + 0.02) }, { x: lipEnd, y: Math.max(yUL, lipMid + 0.02) });

  // Inner wall
  const inner: Pt[] = [{ x: 1.4, y: gy }, { x: 1.45, y: gy + 1.2 }, hy];
  const tb = tangentPoint(hy, tc, TONGUE_R, -1); // posterior tangent (root side)
  const tf = tangentPoint(tip, tc, TONGUE_R, +1); // upper-front tangent (blade side)
  inner.push(tb);
  // arc from tb over the top to tf (counter-clockwise → clockwise over top)
  let a0 = Math.atan2(tb.y - tc.y, tb.x - tc.x);
  let a1 = Math.atan2(tf.y - tc.y, tf.x - tc.x);
  // go clockwise (decreasing angle) from back (≈ π) over the top (π/2) to front
  if (a0 < a1) a0 += 2 * Math.PI;
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    inner.push({ x: tc.x + TONGUE_R * Math.cos(a), y: tc.y + TONGUE_R * Math.sin(a) });
  }
  inner.push(tf, tip);
  inner.push(li);
  inner.push({ x: lipStart, y: Math.min(yLL, lipMid - 0.02) }, { x: lipEnd, y: Math.min(yLL, lipMid - 0.02) });

  const gridLines = sampleGrid(outer, inner, glottis, lipEnd);
  return { outer, inner, tongueCentre: tc, tongueRadius: TONGUE_R, jawPivot: JAW_PIVOT, lowerIncisor: li, gridLines, glottis, lipEnd };
}

/** Intersections (parameter t along ray o + t·dir) with a polyline. */
function rayHits(o: Pt, dir: Pt, poly: Pt[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < poly.length - 1; i++) {
    const a = poly[i];
    const b = poly[i + 1];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = dir.x * ey - dir.y * ex;
    if (Math.abs(den) < 1e-12) continue;
    const wx = a.x - o.x;
    const wy = a.y - o.y;
    const t = (wx * ey - wy * ex) / den;
    const u = (wx * dir.y - wy * dir.x) / den;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) out.push(t);
  }
  return out.sort((x, y) => x - y);
}

function sampleGrid(outer: Pt[], inner: Pt[], glottis: Pt, lipEnd: number): MermelsteinGeometry['gridLines'] {
  const lines: MermelsteinGeometry['gridLines'] = [];
  // 1) Larynx / pharynx: horizontal lines from behind the posterior wall
  for (let y = glottis.y + 0.25; y < GRID_CENTRE.y; y += 0.5) {
    const o: Pt = { x: -3, y };
    const d: Pt = { x: 1, y: 0 };
    const to = rayHits(o, d, outer)[0];
    if (to === undefined) continue;
    const ti = rayHits(o, d, inner).find((t) => t > to);
    const tIn = ti ?? to;
    lines.push({ a: { x: o.x + to, y }, b: { x: o.x + tIn, y }, region: 'pharynx', d: Math.max(0, tIn - to) });
  }
  // 2) Oral cavity: radial lines from the grid centre, from back (180°) to the incisors
  const aEnd = (Math.atan2(UPPER_INCISOR.y - GRID_CENTRE.y, UPPER_INCISOR.x - GRID_CENTRE.x) * 180) / Math.PI;
  for (let ang = 180; ang > aEnd + 1; ang -= 7.5) {
    const r = (ang * Math.PI) / 180;
    const d: Pt = { x: Math.cos(r), y: Math.sin(r) };
    const to = rayHits(GRID_CENTRE, d, outer)[0];
    if (to === undefined) continue;
    const ins = rayHits(GRID_CENTRE, d, inner).filter((t) => t < to);
    const allIn = rayHits(GRID_CENTRE, d, inner);
    // tongue penetrating the palate ⇒ closure
    const ti = ins.length ? ins[ins.length - 1] : allIn.length ? to : 0;
    const a = { x: GRID_CENTRE.x + d.x * ti, y: GRID_CENTRE.y + d.y * ti };
    const b = { x: GRID_CENTRE.x + d.x * to, y: GRID_CENTRE.y + d.y * to };
    lines.push({ a, b, region: 'oral', d: Math.max(0, to - ti) });
  }
  // 3) Incisors / lips: vertical lines
  for (let x = UPPER_INCISOR.x + 0.25; x < lipEnd; x += 0.4) {
    const o: Pt = { x, y: 2 };
    const d: Pt = { x: 0, y: 1 };
    const ti = rayHits(o, d, inner);
    const to = rayHits(o, d, outer);
    if (!to.length) continue;
    const tOut = to[0];
    const below = ti.filter((t) => t <= tOut);
    const tIn = below.length ? below[below.length - 1] : tOut;
    lines.push({ a: { x, y: o.y + tIn }, b: { x, y: o.y + tOut }, region: 'lips', d: Math.max(0, tOut - tIn) });
  }
  return lines;
}

export const MIN_AREA = 0.05;

export function distanceToArea(d: number, region: 'pharynx' | 'oral' | 'lips'): number {
  const { alpha, beta } = AREA_COEFFS[region];
  return Math.max(MIN_AREA, alpha * Math.pow(Math.max(0, d), beta));
}

/** Raw area function (lips → glottis) from the grid line midpoints. */
export function areaFunction(g: MermelsteinGeometry): TubeSection[] {
  const pts = g.gridLines.map((l) => ({
    m: { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 },
    A: distanceToArea(l.d, l.region)
  }));
  const fromGlottis: TubeSection[] = [];
  let prev = { m: { x: 0.7, y: g.glottis.y }, A: pts[0]?.A ?? 1 };
  for (const p of pts) {
    const len = dist(prev.m, p.m);
    if (len > 1e-3) fromGlottis.push({ length: len, area: (prev.A + p.A) / 2 });
    prev = p;
  }
  // final segment out to the lip end
  const last = pts[pts.length - 1];
  if (last && g.lipEnd - last.m.x > 0.05) fromGlottis.push({ length: g.lipEnd - last.m.x, area: last.A });
  return fromGlottis.reverse();
}

/** Resample a (lips → glottis) area function into n equal-length tubes. */
export function resampleSections(sections: TubeSection[], n: number): TubeSection[] {
  const L = sections.reduce((s, x) => s + x.length, 0);
  const dx = L / n;
  const out: TubeSection[] = [];
  let idx = 0;
  let segStart = 0;
  for (let i = 0; i < n; i++) {
    const x0 = i * dx;
    const x1 = x0 + dx;
    let acc = 0;
    let x = x0;
    while (x < x1 - 1e-12 && idx < sections.length) {
      const segEnd = segStart + sections[idx].length;
      const end = Math.min(segEnd, x1);
      acc += (end - x) * sections[idx].area;
      x = end;
      if (end >= segEnd - 1e-12) {
        segStart = segEnd;
        idx++;
      }
    }
    out.push({ length: Number(dx.toFixed(4)), area: Number(Math.max(MIN_AREA, acc / dx).toFixed(3)) });
  }
  return out;
}

export interface MermelsteinLengthOptions {
  /** Target total vocal-tract length in cm (null/undefined = natural length of the posture). */
  targetLength?: number | null;
  /**
   * true (default): whole-anatomy scaling, i.e. all linear dimensions scale by
   * s = target/natural, so section lengths scale by s and areas by s².
   * false: length only, so section lengths scale by s and areas are unchanged.
   */
  scaleAreas?: boolean;
}

export const LENGTH_RANGE: [number, number, number] = [10, 22, 0.1];
export const LENGTH_PRESETS = { child: 12, female: 14.5, male: 17.5 } as const;

export interface MermelsteinResult {
  geometry: MermelsteinGeometry; // unscaled (natural) geometry; draw with `scale` about the glottis
  raw: TubeSection[];            // scaled raw area function (lips → glottis)
  tubes: TubeSection[];          // scaled, resampled into n equal tubes
  naturalLength: number;         // cm, before scaling
  length: number;                // cm, after scaling (= target when given)
  scale: number;                 // linear factor s
  areaScale: number;             // s² or 1
}

export function mermelsteinTubes(
  p: MermelsteinParams,
  n = 20,
  opts: MermelsteinLengthOptions = {}
): MermelsteinResult {
  const geometry = buildGeometry(p);
  const natural = areaFunction(geometry);
  const naturalLength = natural.reduce((a, x) => a + x.length, 0);
  const target = opts.targetLength;
  const scale = target && target > 0 && naturalLength > 0 ? target / naturalLength : 1;
  const areaScale = opts.scaleAreas === false ? 1 : scale * scale;
  const raw = natural.map((x) => ({ length: x.length * scale, area: Math.max(MIN_AREA, x.area * areaScale) }));
  const tubes = resampleSections(raw, Math.max(2, Math.round(n)));
  return { geometry, raw, tubes, naturalLength, length: naturalLength * scale, scale, areaScale };
}

export interface TubeBoundary {
  a: Pt;   // point on the posterior/superior wall
  b: Pt;   // point on the anterior/inferior wall
  m: Pt;   // centreline point
  s: number; // distance along the centreline from the glottis (cm)
}

/**
 * Boundaries of n equal-length tubes along the centreline used by areaFunction
 * (glottis → lips, n + 1 entries). Each boundary is a cross-line obtained by
 * interpolating the neighbouring grid lines' wall points at that arc length,
 * so section k spans boundaries k and k+1 and matches tubes[n − 1 − k].
 */
export function tubeBoundaries(g: MermelsteinGeometry, n: number): TubeBoundary[] {
  const lines = g.gridLines;
  if (lines.length === 0) return [];
  const mid = (l: { a: Pt; b: Pt }) => ({ x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 });
  const shift = (p: Pt, dx: number, dy: number) => ({ x: p.x + dx, y: p.y + dy });
  const first = lines[0];
  const fm = mid(first);
  const start = { x: 0.7, y: g.glottis.y };
  const rail: { a: Pt; b: Pt; m: Pt; s: number }[] = [
    { a: shift(first.a, start.x - fm.x, start.y - fm.y), b: shift(first.b, start.x - fm.x, start.y - fm.y), m: start, s: 0 }
  ];
  let s = 0;
  let prev = start;
  for (const l of lines) {
    const m = mid(l);
    const len = dist(prev, m);
    if (len <= 1e-3) continue; // same rule as areaFunction
    s += len;
    rail.push({ a: l.a, b: l.b, m, s });
    prev = m;
  }
  const last = lines[lines.length - 1];
  const lm = mid(last);
  if (g.lipEnd - lm.x > 0.05) {
    const dx = g.lipEnd - lm.x;
    s += dx;
    rail.push({ a: shift(last.a, dx, 0), b: shift(last.b, dx, 0), m: { x: g.lipEnd, y: lm.y }, s });
  }
  const L = s;
  const out: TubeBoundary[] = [];
  let j = 0;
  const lerp = (p: Pt, q: Pt, t: number) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  for (let k = 0; k <= n; k++) {
    const target = (k / n) * L;
    while (j < rail.length - 2 && rail[j + 1].s < target) j++;
    const r0 = rail[j];
    const r1 = rail[Math.min(j + 1, rail.length - 1)];
    const t = r1.s > r0.s ? Math.min(1, Math.max(0, (target - r0.s) / (r1.s - r0.s))) : 0;
    out.push({ a: lerp(r0.a, r1.a, t), b: lerp(r0.b, r1.b, t), m: lerp(r0.m, r1.m, t), s: target });
  }
  return out;
}

/** Uniformly scale a geometry about an anchor (default: the glottis) for drawing. */
export function scaleGeometry(g: MermelsteinGeometry, s: number, anchor: Pt = g.glottis): MermelsteinGeometry {
  if (s === 1) return g;
  const T = (p: Pt): Pt => ({ x: anchor.x + (p.x - anchor.x) * s, y: anchor.y + (p.y - anchor.y) * s });
  return {
    outer: g.outer.map(T),
    inner: g.inner.map(T),
    tongueCentre: T(g.tongueCentre),
    tongueRadius: g.tongueRadius * s,
    jawPivot: T(g.jawPivot),
    lowerIncisor: T(g.lowerIncisor),
    gridLines: g.gridLines.map((l) => ({ ...l, a: T(l.a), b: T(l.b), d: l.d * s })),
    glottis: T(g.glottis),
    lipEnd: anchor.x + (g.lipEnd - anchor.x) * s
  };
}

/** Section boundaries for a scaled tract: computed on the natural geometry, then scaled. */
export function scaledTubeBoundaries(g: MermelsteinGeometry, n: number, s: number, anchor: Pt = g.glottis): TubeBoundary[] {
  const T = (p: Pt): Pt => ({ x: anchor.x + (p.x - anchor.x) * s, y: anchor.y + (p.y - anchor.y) * s });
  return tubeBoundaries(g, n).map((b) => ({ a: T(b.a), b: T(b.b), m: T(b.m), s: b.s * s }));
}
