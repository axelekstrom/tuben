import type { TubeSection } from './model';
import { cabs2, cdiv, csqrt, type Cx } from './complex';

/**
 * Generic transmission-line chain-matrix engine.
 * Each cylindrical section k (ordered LIPS → GLOTTIS, as everywhere in TubeN)
 * is described by its series impedance Z'(ω) and shunt admittance Y'(ω) per
 * unit length. The section matrix is
 *     [ cosh γl      Zc sinh γl ]
 *     [ sinh γl / Zc  cosh γl   ],   γ = √(Z'Y'),  Zc = √(Z'/Y')
 * and M = A_{N−1} · … · A_0 maps lip-side (P, U) to glottis-side (P, U).
 * With lip load Z_L, the volume-velocity transfer is U_lips/U_glottis = 1/D,
 * D = M10·Z_L + M11 (closed / infinite-impedance glottis).
 */
export interface LineModel {
  zPerLen(omega: number, area: number, perimeter: number): Cx;
  yPerLen(omega: number, area: number, perimeter: number): Cx;
  zRad(omega: number, lipArea: number): Cx;
}

export function chainDenominator(sections: TubeSection[], omega: number, m: LineModel): Cx {
  let m00r = 1, m00i = 0, m01r = 0, m01i = 0, m10r = 0, m10i = 0, m11r = 1, m11i = 0;
  for (let k = 0; k < sections.length; k++) {
    const s = sections[k];
    const per = 2 * Math.sqrt(Math.PI * s.area); // circular perimeter (shape factor 1)
    const z = m.zPerLen(omega, s.area, per);
    const y = m.yPerLen(omega, s.area, per);
    // γ = √(ZY), Zc = √(Z/Y)
    const g = csqrt({ re: z.re * y.re - z.im * y.im, im: z.re * y.im + z.im * y.re });
    const yd = y.re * y.re + y.im * y.im;
    const zc = csqrt({ re: (z.re * y.re + z.im * y.im) / yd, im: (z.im * y.re - z.re * y.im) / yd });
    const a = Math.max(-40, Math.min(40, g.re * s.length));
    const b = g.im * s.length;
    const cha = Math.cosh(a), sha = Math.sinh(a), cb = Math.cos(b), sb = Math.sin(b);
    const chr = cha * cb, chi = sha * sb, shr = sha * cb, shi = cha * sb;
    const a01r = zc.re * shr - zc.im * shi, a01i = zc.re * shi + zc.im * shr;
    const zd = zc.re * zc.re + zc.im * zc.im;
    const izr = zc.re / zd, izi = -zc.im / zd;
    const a10r = izr * shr - izi * shi, a10i = izr * shi + izi * shr;
    const n00r = chr * m00r - chi * m00i + a01r * m10r - a01i * m10i;
    const n00i = chr * m00i + chi * m00r + a01r * m10i + a01i * m10r;
    const n01r = chr * m01r - chi * m01i + a01r * m11r - a01i * m11i;
    const n01i = chr * m01i + chi * m01r + a01r * m11i + a01i * m11r;
    const n10r = a10r * m00r - a10i * m00i + chr * m10r - chi * m10i;
    const n10i = a10r * m00i + a10i * m00r + chr * m10i + chi * m10r;
    const n11r = a10r * m01r - a10i * m01i + chr * m11r - chi * m11i;
    const n11i = a10r * m01i + a10i * m01r + chr * m11i + chi * m11r;
    m00r = n00r; m00i = n00i; m01r = n01r; m01i = n01i;
    m10r = n10r; m10i = n10i; m11r = n11r; m11i = n11i;
  }
  const zl = m.zRad(omega, sections[0].area);
  return { re: m10r * zl.re - m10i * zl.im + m11r, im: m10r * zl.im + m10i * zl.re + m11i };
}

/** Transfer magnitude (dB) and peak function on a frequency grid. */
export function chainResponse(
  sections: TubeSection[],
  freqs: Float64Array,
  m: LineModel
): { transferDb: Float64Array; peakFunction: Float64Array } {
  const transferDb = new Float64Array(freqs.length);
  const peakFunction = new Float64Array(freqs.length);
  for (let i = 0; i < freqs.length; i++) {
    const d2 = Math.max(cabs2(chainDenominator(sections, 2 * Math.PI * freqs[i], m)), 1e-24);
    transferDb[i] = Math.max(-120, -10 * Math.log10(d2));
    peakFunction[i] = 1 / (1 + d2);
  }
  return { transferDb, peakFunction };
}

/**
 * Complex pole estimate near a transfer-function peak (Badin & Fant 1984,
 * §1.3.1, after Fant 1960 p. 41): linearise D(s) = 1/T(s) around s = jω₀,
 * D(s) ≈ D(jω₀) + D'(s − jω₀) ⇒ s_n = jω₀ − j·D(jω₀)/(dD/dω), iterated.
 * Returns pole frequency F = Im(s_n)/2π and bandwidth B = −Re(s_n)/π (Hz).
 */
export function refinePole(
  sections: TubeSection[],
  f0: number,
  m: LineModel,
  iterations = 3
): { frequency: number; bandwidth: number } {
  let w = 2 * Math.PI * f0;
  let sigma = 0;
  for (let it = 0; it < iterations; it++) {
    const h = Math.max(1e-3 * w, 0.5);
    const d = chainDenominator(sections, w, m);
    const dp = chainDenominator(sections, w + h, m);
    const dm = chainDenominator(sections, w - h, m);
    const deriv = { re: (dp.re - dm.re) / (2 * h), im: (dp.im - dm.im) / (2 * h) };
    // s = jω − j·D/D'
    const q = cdiv(d, deriv); // D / (dD/dω)
    const sRe = q.im; // −j·q → re = q.im, im = −q.re
    const sIm = w - q.re;
    if (!Number.isFinite(sRe) || !Number.isFinite(sIm) || sIm <= 0) break;
    sigma = -sRe;
    if (Math.abs(sIm - w) < 1e-6) {
      w = sIm;
      break;
    }
    w = sIm;
  }
  return { frequency: w / (2 * Math.PI), bandwidth: Math.max(0, sigma / Math.PI) };
}
