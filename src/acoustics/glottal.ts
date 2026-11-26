/**
 * Liljencrants–Fant (LF) glottal flow-derivative model, parameterised by the
 * single "shape" parameter Rd (Fant 1995; Fant, Liljencrants & Lin 1985).
 *
 * All timing is in normalised time (one fundamental period T0 = 1).
 *   Open phase   0 ≤ t ≤ Te : E(t) =  E0 · e^{αt} · sin(ωg t),  ωg = π / Tp
 *   Return phase Te < t ≤ 1 : E(t) = −Ee/(ε Ta) · [e^{−ε(t−Te)} − e^{−ε(1−Te)}]
 * Ee is normalised to 1 (so the main negative excitation peak is E(Te) = −1).
 * α is solved so that the net flow over one period is zero (closed glottis
 * returns to baseline), ε so that the return phase is continuous with Ee.
 */

export interface LfParams {
  rd: number;
  tp: number;  // instant of peak flow (fraction of T0)
  te: number;  // instant of main excitation (fraction of T0)
  ta: number;  // effective return-phase time constant (fraction of T0)
  alpha: number;
  epsilon: number;
  e0: number;
  wg: number;
}

export const RD_MIN = 0.3;
export const RD_MAX = 2.7;

/** Solve ε·Ta = 1 − exp(−ε·(1 − Te)) for ε > 0 (Newton with bisection fallback). */
function solveEpsilon(ta: number, tb: number): number {
  // f(ε) = ε ta − 1 + exp(−ε tb), root > 0 exists when ta < tb
  const f = (e: number) => e * ta - 1 + Math.exp(-e * tb);
  let lo = 1e-6;
  let hi = 1 / ta + 1;
  while (f(hi) < 0) hi *= 2;
  // ensure lo is on negative side (f(0)=0, slope ta - tb < 0 near 0)
  lo = Math.min(1e-3 / tb, hi / 2);
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    if (f(mid) > 0) hi = mid;
    else lo = mid;
  }
  return 0.5 * (lo + hi);
}

function netFlow(alpha: number, tp: number, te: number, ta: number, eps: number): number {
  const wg = Math.PI / tp;
  const ste = Math.sin(wg * te);
  const e0 = -1 / (Math.exp(alpha * te) * ste);
  const open =
    (e0 * (Math.exp(alpha * te) * (alpha * ste - wg * Math.cos(wg * te)) + wg)) / (alpha * alpha + wg * wg);
  const tb = 1 - te;
  const ret = -(1 / (eps * ta)) * ((1 - Math.exp(-eps * tb)) / eps - tb * Math.exp(-eps * tb));
  return open + ret;
}

const cache = new Map<number, LfParams>();

/** Compute LF timing and shape constants for a given Rd (clamped to 0.3–2.7). */
export function lfParamsFromRd(rdIn: number): LfParams {
  const rd = Math.max(RD_MIN, Math.min(RD_MAX, rdIn));
  const key = Math.round(rd * 1000);
  const hit = cache.get(key);
  if (hit) return hit;

  const rap = (-1 + 4.8 * rd) / 100;
  const rkp = (22.4 + 11.8 * rd) / 100;
  const rgp = (0.25 * rkp) / ((0.11 * rd) / (0.5 + 1.2 * rkp) - rap);
  const tp = 1 / (2 * rgp);
  const te = tp * (1 + rkp);
  const ta = Math.max(1e-4, rap);
  const tb = 1 - te;
  const eps = solveEpsilon(ta, tb);

  // Bisection on α: net flow decreases as α grows (more skewed, larger negative lobe).
  let lo = -200;
  let hi = 400;
  let flo = netFlow(lo, tp, te, ta, eps);
  for (let i = 0; i < 200; i++) {
    const mid = 0.5 * (lo + hi);
    const fm = netFlow(mid, tp, te, ta, eps);
    if (Math.sign(fm) === Math.sign(flo)) {
      lo = mid;
      flo = fm;
    } else hi = mid;
  }
  const alpha = 0.5 * (lo + hi);
  const wg = Math.PI / tp;
  const e0 = -1 / (Math.exp(alpha * te) * Math.sin(wg * te));
  const p: LfParams = { rd, tp, te, ta, alpha, epsilon: eps, e0, wg };
  cache.set(key, p);
  return p;
}

/** LF flow derivative at normalised phase φ ∈ [0, 1). */
export function lfDerivative(p: LfParams, phase: number): number {
  const t = phase - Math.floor(phase);
  if (t <= p.te) return p.e0 * Math.exp(p.alpha * t) * Math.sin(p.wg * t);
  const tb = 1 - p.te;
  return -(1 / (p.epsilon * p.ta)) * (Math.exp(-p.epsilon * (t - p.te)) - Math.exp(-p.epsilon * tb));
}

/** Sample one LF period (flow derivative) at N points, for plotting and tests. */
export function sampleLfPulse(rd: number, n = 512): Float64Array {
  const p = lfParamsFromRd(rd);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = lfDerivative(p, i / n);
  return out;
}
