/**
 * Sondhi, M. M. & Schroeter, J. (1987). "A hybrid time-frequency domain
 * articulatory speech synthesizer." IEEE Trans. ASSP 35(7), 955–967
 * (wall/loss model from Sondhi, M. M. 1974, "Model for wave propagation in a
 * lossy vocal tract," JASA 55(5), 1070–1075).
 *
 * Per-section chain matrix (glottis → lips), with s = jω:
 *     A = D = cosh(σl/c),  B = −(ρc/A)·γ·sinh(σl/c),  C = −(A/ρc)·sinh(σl/c)/γ
 *     α = √(jω·c1)                                   (viscous + thermal)
 *     β = jω·ω0² / ((jω + a)·jω + b) + α             (yielding walls + thermal)
 *     γ = √((α + jω)/(β + jω)),   σ = γ·(β + jω)
 * Constants (Sondhi & Schroeter 1987, Table I): a = 130π rad/s (wall
 * resistance/mass), b = (30π)² (rad/s)² (wall stiffness/mass), c1 = 4 rad/s,
 * ω0² = (406π)² (rad/s)² (lowest closed-tract resonance with rigid air),
 * c = 3.5e4 cm/s, ρ = 1.14e−3 g/cm³.
 * Equivalent per-unit-length line: Z' = (ρ/A)(jω + α), Y' = (A/ρc²)(jω + β),
 * so γ_line = σ/c and Zc = (ρc/A)·γ — the sign convention of B and C only
 * reflects the direction of the matrix and is absorbed by our engine.
 *
 * Lip radiation: a pulsating sphere whose radius r equals that of the lip
 * opening (r = √(A_lips/π)):  Z_L = ρc/(4πr²) · (r²ω² + j·c·r·ω)/(c² + r²ω²).
 * CAVEAT: the original IEEE paper was not accessible; the radiation form and
 * constants are taken from secondary sources reproducing the model (Kaburagi
 * 2019, Interspeech; kino 2014, "音声合成の手法", a derivation following S&S).
 * Nasal branch, sinus and glottal model of the full synthesizer are not used
 * (closed glottis, oral tract only).
 */
import type { FormantResult, TubeSection } from './model';
import { chainResponse, type LineModel } from './chain';
import { cadd, cdiv, cmul, csqrt, cx } from './complex';
import { findPeaks, measureBandwidth3dB, refinePeakFreq } from './peaks';

export const SS_CONSTANTS = {
  a: 130 * Math.PI,
  b: (30 * Math.PI) ** 2,
  c1: 4,
  w0sq: (406 * Math.PI) ** 2,
  c: 3.5e4,
  rho: 1.14e-3
};

export interface SondhiSchroeterOptions {
  walls?: boolean;
  losses?: boolean;
  radiation?: 'sphere' | 'none';
}

export function sondhiSchroeterLine(opts: SondhiSchroeterOptions = {}): LineModel {
  const K = SS_CONSTANTS;
  const walls = opts.walls !== false;
  const losses = opts.losses !== false;
  return {
    zPerLen(omega, area) {
      const alpha = losses ? csqrt(cx(0, omega * K.c1)) : cx(0);
      return cmul(cx(K.rho / area), cadd(cx(0, omega), alpha));
    },
    yPerLen(omega, area) {
      const alpha = losses ? csqrt(cx(0, omega * K.c1)) : cx(0);
      // β = jω ω0² / ((jω + a) jω + b) + α
      const den = cx(K.b - omega * omega, K.a * omega);
      const wallTerm = walls ? cdiv(cx(0, omega * K.w0sq), den) : cx(0);
      const beta = cadd(wallTerm, alpha);
      return cmul(cx(area / (K.rho * K.c * K.c)), cadd(cx(0, omega), beta));
    },
    zRad(omega, A0) {
      if (opts.radiation === 'none') return cx(0);
      const r = Math.sqrt(A0 / Math.PI);
      const k = K.rho * K.c / (4 * Math.PI * r * r);
      const den = K.c * K.c + r * r * omega * omega;
      return cx((k * r * r * omega * omega) / den, (k * K.c * r * omega) / den);
    }
  };
}

export function computeSondhiSchroeter(
  sections: TubeSection[],
  freqs: Float64Array,
  numFormants: number,
  opts: SondhiSchroeterOptions = {}
): { transferDb: Float64Array; peakFunction: Float64Array; formants: FormantResult[]; note: string } {
  const { transferDb, peakFunction } = chainResponse(sections, freqs, sondhiSchroeterLine(opts));
  const idx = findPeaks(transferDb, freqs, 80, 80, 0.3, numFormants);
  const formants = idx.map((k, n) => ({
    index: n + 1,
    frequency: Math.round(refinePeakFreq(transferDb, freqs, k)),
    bandwidth: Math.round(measureBandwidth3dB(transferDb, freqs, k)),
    magnitudeDb: Number(transferDb[k].toFixed(1))
  }));
  return { transferDb, peakFunction, formants, note: 'peak-picked |H|, 3-dB bandwidths' };
}
