/**
 * Badin, P. & Fant, G. (1984). "Notes on vocal tract computation."
 * STL-QPSR 25(2-3), 53–108, KTH Stockholm.
 * https://www.speech.kth.se/qpsr/1984/1984_25_2-3_053-108.pdf
 *
 * Lossy chain-matrix (T-cell, Fig. 2 / Fig. 11) vocal tract with
 *  - viscous series resistance  R = (S/A²)·√(ωρμ/2)                 (Eq. 31a)
 *  - heat-conduction conductance G = S·(η−1)/(ρc²)·√(λω/(2 c_p ρ))   (Eq. 31b)
 *    (S = perimeter, shape factor 1 = circular cross-section)
 *  - complex characteristic impedance (Eq. 33 is the first-order form; we use
 *    the exact √(Z'/Y'), which the paper's Table III shows differs little)
 *  - distributed yielding-wall shunt per Fig. 11 / Eq. 34:
 *        Y' = jωC + G + 1/(jωL_w + R_w)
 *    with wall thickness ∝ A^−0.5 so that the local wall resonance is
 *    independent of A (Fant 1972; §2.3.1):  F_w = 1/(2π√(L_w C)) = 190 Hz and
 *    B_w0 = R_w/(2π L_w) = 76 Hz (§2.3.3, condition 3; Table IVa(D)/IVb(C)).
 *    The paper's network omits wall compliance (stiffness) — "The wall
 *    compliance and the wall radiation impedance have been omitted" (p. 80) —
 *    so stiffness defaults to 0 here, but can be set for experiments.
 *  - radiation load: Stevens–Kasowski–Fant (SKF) analog network (§2.1.1.2,
 *    Fig. 8), which the paper found to match the piston-in-sphere (PIS) model
 *    within 0.5 % in pole frequency and ~7× cheaper (§2.1.2):
 *        Z_L = ( L1 ∥ C ∥ R ) + L2,   L1 = 4.23e−4/√A0,  R = 45.9/A0,
 *        C = 1.033e−7·A0^{3/2},  L2 = 7.11e−5/√A0        (CGS acoustic units)
 *    NOTE: Fig. 8 prints "L1 = 4.23e−4·√A0". That is dimensionally
 *    inconsistent with the other elements (the corner frequency R/L1 must scale
 *    as A0^−1/2) and contradicts Fig. 9 (normalised reactance ≈ 0.2 at 2 kHz
 *    for A0 = 2 cm²), which is reproduced only with L1 = 4.23e−4/√A0. We treat
 *    it as a misprint.
 *  - closed glottis (infinite glottal impedance), no subglottal system.
 * Pole frequencies and bandwidths are obtained as in §1.3.1 (linearised
 * complex pole search around each transfer-function peak).
 *
 * Constants: c = 35300 cm/s (the paper's neutral tube NT, 16.5444 cm with end
 * correction 0.8√(A0/π), resonates at odd multiples of 500 Hz ⇒ c = 35300),
 * ρ = 1.14e−3 g/cm³ (consistent with R → 45.9/A0 ≈ 1.14 ρc/A0 in Fig. 9),
 * μ = 1.86e−4 dyn·s/cm², λ = 0.055e−3 cal/(cm·s·°C), c_p = 0.24 cal/(g·°C),
 * η = 1.4 (Fant 1960 / Flanagan 1972 values; the paper cites these sources).
 */
import type { FormantResult, TubeSection } from './model';
import { chainResponse, refinePole, type LineModel } from './chain';
import { cadd, cdiv, cx, type Cx } from './complex';
import { findPeaks } from './peaks';

export interface BadinFantOptions {
  c?: number;
  rho?: number;
  mu?: number;
  lambda?: number; // cal/(cm·s·°C)
  cp?: number;     // cal/(g·°C)
  eta?: number;
  radiation?: 'skf' | 'skf-reactance' | 'none';
  viscousThermal?: boolean;
  walls?: 'distributed' | 'distributed-reactance' | 'none';
  wallFreq?: number;      // F_w, Hz (190)
  wallBandwidth?: number; // B_w0, Hz (76)
  wallStiffness?: boolean; // add a compliance branch (not in the paper)
}

export const BF_DEFAULTS: Required<BadinFantOptions> = {
  c: 35300,
  rho: 1.14e-3,
  mu: 1.86e-4,
  lambda: 0.055e-3,
  cp: 0.24,
  eta: 1.4,
  radiation: 'skf',
  viscousThermal: true,
  walls: 'distributed',
  wallFreq: 190,
  wallBandwidth: 76,
  wallStiffness: false
};

/** SKF radiation network of Fig. 8: (L1 ∥ C ∥ R) in series with L2. */
export function skfRadiation(omega: number, A0: number, reactanceOnly = false): Cx {
  const L1 = 4.23e-4 / Math.sqrt(A0);
  const R = 45.9 / A0;
  const C = 1.033e-7 * Math.pow(A0, 1.5);
  const L2 = 7.11e-5 / Math.sqrt(A0);
  // admittance of the parallel part: 1/(jωL1) + jωC + 1/R
  const y = cx(1 / R, omega * C - 1 / (omega * L1));
  const z = cadd(cdiv(cx(1), y), cx(0, omega * L2));
  return reactanceOnly ? cx(0, z.im) : z;
}

export function badinFantLine(opts: BadinFantOptions = {}): LineModel {
  const o = { ...BF_DEFAULTS, ...opts };
  const { c, rho, mu, eta } = o;
  const lamOverCp = o.lambda / o.cp; // g/(cm·s); calories cancel
  const ww = 2 * Math.PI * o.wallFreq;
  return {
    zPerLen(omega, area, per) {
      const R = o.viscousThermal ? (per / (area * area)) * Math.sqrt((omega * rho * mu) / 2) : 0; // Eq. 31a
      return cx(R, (omega * rho) / area);
    },
    yPerLen(omega, area, per) {
      const C = area / (rho * c * c);
      const G = o.viscousThermal ? ((per * (eta - 1)) / (rho * c * c)) * Math.sqrt((lamOverCp * omega) / (2 * rho)) : 0; // Eq. 31b
      let y = cx(G, omega * C);
      if (o.walls !== 'none') {
        // Fig. 11: L_w C = 1/ω_w², R_w = 2π B_w0 L_w  (per unit length)
        const Lw = 1 / (ww * ww * C);
        const Rw = o.walls === 'distributed' ? 2 * Math.PI * o.wallBandwidth * Lw : 0;
        // optional wall stiffness: series compliance with K chosen as 30π rad/s
        // mechanical resonance (Sondhi 1974 value) — not part of Badin & Fant
        const Kterm = o.wallStiffness ? ((30 * Math.PI) ** 2 * Lw) / omega : 0;
        y = cadd(y, cdiv(cx(1), cx(Rw, omega * Lw - Kterm)));
      }
      return y;
    },
    zRad(omega, A0) {
      if (o.radiation === 'none') return cx(0, 0);
      return skfRadiation(omega, A0, o.radiation === 'skf-reactance');
    }
  };
}

export function computeBadinFant(
  sections: TubeSection[],
  freqs: Float64Array,
  numFormants: number,
  opts: BadinFantOptions = {}
): { transferDb: Float64Array; peakFunction: Float64Array; formants: FormantResult[]; note: string } {
  const line = badinFantLine(opts);
  const { transferDb, peakFunction } = chainResponse(sections, freqs, line);
  const idx = findPeaks(transferDb, freqs, 80, 80, 0.3, numFormants);
  const formants = idx.map((k, n) => {
    const p = refinePole(sections, freqs[k], line);
    return {
      index: n + 1,
      frequency: Math.round(p.frequency * 10) / 10,
      bandwidth: Math.round(p.bandwidth * 10) / 10,
      magnitudeDb: Number(transferDb[k].toFixed(1))
    };
  });
  return { transferDb, peakFunction, formants, note: 'complex poles (§1.3.1)' };
}
