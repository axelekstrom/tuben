/**
 * Kelly, J. L. & Lochbaum, C. C. (1962). "Speech synthesis." Proc. 4th Int.
 * Congr. Acoustics, Copenhagen, paper G42 — reflection-coefficient
 * ("Kelly–Lochbaum") digital waveguide of the vocal tract.
 *
 * The area function is resampled into N equal sections whose length equals
 * the distance sound travels in one sample, l = c/fs (one-sample delay per
 * direction per section). To keep the total length exact, fs is adjusted to
 * fs_eff = N·c/L with N = round(L·fs_nominal/c).
 * Pressure-wave scattering at the junction between sections k and k+1
 * (k toward the glottis, k+1 toward the lips), r_k = (A_k − A_{k+1})/(A_k + A_{k+1}):
 *     p⁺_{k+1} = (1 + r_k)·p⁺_k − r_k·p⁻_{k+1}
 *     p⁻_k     = r_k·p⁺_k + (1 − r_k)·p⁻_{k+1}
 * Glottis: volume-velocity source with reflection r_g (0.98 ≈ high glottal
 * impedance):  p⁺_0 = r_g·p⁻_0 + ((1 + r_g)/2)·Z_1·U_g.
 * Lips: frequency-dependent reflection R_L(z) of a baffled piston,
 * Z_L = (sL_r R_r)/(R_r + sL_r) (Flanagan 1972: R_r = 128ρc/(9π²A),
 * L_r = 8ρa/(3πA)), normalised by Z_N = ρc/A_N and mapped to z by the
 * bilinear transform; R_L = (Z_L − Z_N)/(Z_L + Z_N) (first-order IIR).
 * Lip volume velocity U_L = (p⁺ − p⁻)/Z_N. A small per-traversal attenuation
 * (default 0.9995) stands in for wall/viscous losses.
 * The transfer function U_L/U_g is the FFT of the impulse response; formants
 * are picked as spectral peaks with 3-dB bandwidths.
 */
import type { FormantResult, TubeSection } from './model';
import { fft, nextPow2 } from './fft';
import { findPeaks, measureBandwidth3dB, refinePeakFreq } from './peaks';

export interface KLOptions {
  sampleRate?: number;       // nominal fs (Hz), default 88200
  c?: number;                // cm/s
  glottalReflection?: number; // default 0.98
  lipRadiation?: 'piston' | 'open'; // 'open' ⇒ R_L = −1 (ideal open end)
  attenuation?: number;      // per-section, per-direction gain (≤ 1)
  irSeconds?: number;        // impulse response length, default 0.75 s
}

export interface KLTract {
  areas: Float64Array; // glottis → lips (index 0 = glottis)
  fs: number;          // effective sample rate
  sectionLength: number;
}

const C_DEFAULT = 35300;

/** Resample a lips→glottis area function into N equal sections, glottis→lips. */
export function resampleAreaFunction(sections: TubeSection[], n: number): Float64Array {
  const L = sections.reduce((s, x) => s + x.length, 0);
  // build cumulative from glottis
  const fromGlottis = [...sections].reverse();
  const out = new Float64Array(n);
  const dx = L / n;
  let segIdx = 0;
  let segStart = 0;
  for (let i = 0; i < n; i++) {
    const x0 = i * dx;
    const x1 = x0 + dx;
    let acc = 0;
    let x = x0;
    while (x < x1 - 1e-12 && segIdx < fromGlottis.length) {
      const segEnd = segStart + fromGlottis[segIdx].length;
      const end = Math.min(segEnd, x1);
      acc += (end - x) * fromGlottis[segIdx].area;
      x = end;
      if (end >= segEnd - 1e-12) {
        segStart = segEnd;
        segIdx++;
      }
    }
    out[i] = acc / dx;
  }
  return out;
}

export function makeKLTract(sections: TubeSection[], opts: KLOptions = {}): KLTract {
  const c = opts.c ?? C_DEFAULT;
  const fsNom = opts.sampleRate ?? 88200;
  const L = sections.reduce((s, x) => s + x.length, 0);
  const n = Math.max(2, Math.round((L * fsNom) / c));
  return { areas: resampleAreaFunction(sections, n), fs: (n * c) / L, sectionLength: L / n };
}

/**
 * Run the waveguide for an input volume-velocity signal (at tract.fs).
 * Returns the lip volume velocity (units of the input; Z cancels).
 */
export function runKL(tract: KLTract, input: Float64Array, opts: KLOptions = {}, outLength = input.length): Float64Array {
  const A = tract.areas;
  const N = A.length;
  const rg = opts.glottalReflection ?? 0.98;
  const att = opts.attenuation ?? 0.9995;
  const r = new Float64Array(N - 1);
  for (let k = 0; k < N - 1; k++) r[k] = (A[k] - A[k + 1]) / (A[k] + A[k + 1]);
  // normalised characteristic impedances Z_k ∝ 1/A_k (ρc cancels in U_L/U_g)
  const Z1 = 1 / A[0];
  const ZN = 1 / A[N - 1];

  // Lip reflection filter (bilinear transform of the baffled-piston load)
  let b0 = -1;
  let b1 = 0;
  let a1 = 0;
  if ((opts.lipRadiation ?? 'piston') === 'piston') {
    const c = opts.c ?? C_DEFAULT;
    const aLip = Math.sqrt(A[N - 1] / Math.PI);
    const Rn = 128 / (9 * Math.PI * Math.PI); // R_r / Z_N
    const Ln = (8 * aLip) / (3 * Math.PI * c); // L_r / Z_N  (seconds)
    const K = 2 * tract.fs;
    // R(s) = (s Ln (Rn − 1) − Rn) / (s Ln (Rn + 1) + Rn)
    const nb0 = K * Ln * (Rn - 1) - Rn;
    const nb1 = -K * Ln * (Rn - 1) - Rn;
    const na0 = K * Ln * (Rn + 1) + Rn;
    const na1 = -K * Ln * (Rn + 1) + Rn;
    b0 = nb0 / na0;
    b1 = nb1 / na0;
    a1 = na1 / na0;
  }

  let fwd = new Float64Array(N); // p⁺ entering section k at its glottal end
  let bwd = new Float64Array(N); // p⁻ entering section k at its lip end
  let nf = new Float64Array(N);
  let nb = new Float64Array(N);
  const out = new Float64Array(outLength);
  let xPrev = 0;
  let yPrev = 0;
  for (let t = 0; t < outLength; t++) {
    // waves arriving after one-sample propagation through each section
    // fwd[k] arrives at the lip end of k; bwd[k] arrives at the glottal end of k
    for (let k = 0; k < N - 1; k++) {
      const pf = fwd[k] * att;
      const pb = bwd[k + 1] * att;
      nf[k + 1] = (1 + r[k]) * pf - r[k] * pb;
      nb[k] = r[k] * pf + (1 - r[k]) * pb;
    }
    const u = t < input.length ? input[t] : 0;
    nf[0] = rg * bwd[0] * att + 0.5 * (1 + rg) * Z1 * u;
    // lips
    const inc = fwd[N - 1] * att;
    const refl = b0 * inc + b1 * xPrev - a1 * yPrev;
    xPrev = inc;
    yPrev = refl;
    nb[N - 1] = refl;
    out[t] = (inc - refl) / ZN;
    const tf = fwd;
    fwd = nf;
    nf = tf;
    const tb = bwd;
    bwd = nb;
    nb = tb;
  }
  return out;
}

/** Complex transfer U_L/U_g on a frequency grid via the FFT of the impulse response. */
export function klTransfer(
  sections: TubeSection[],
  freqs: Float64Array,
  opts: KLOptions = {}
): { re: Float64Array; im: Float64Array; tract: KLTract } {
  const tract = makeKLTract(sections, opts);
  const nfft = nextPow2(Math.round((opts.irSeconds ?? 0.75) * tract.fs));
  const imp = new Float64Array(1);
  imp[0] = 1;
  const h = runKL(tract, imp, opts, nfft);
  const re = new Float64Array(h);
  const im = new Float64Array(nfft);
  fft(re, im);
  const df = tract.fs / nfft;
  const outRe = new Float64Array(freqs.length);
  const outIm = new Float64Array(freqs.length);
  for (let i = 0; i < freqs.length; i++) {
    const pos = freqs[i] / df;
    const k = Math.floor(pos);
    const fr = pos - k;
    if (k + 1 >= nfft / 2) {
      outRe[i] = 0;
      outIm[i] = 0;
      continue;
    }
    outRe[i] = re[k] * (1 - fr) + re[k + 1] * fr;
    outIm[i] = im[k] * (1 - fr) + im[k + 1] * fr;
  }
  return { re: outRe, im: outIm, tract };
}

export function computeKellyLochbaum(
  sections: TubeSection[],
  freqs: Float64Array,
  numFormants: number,
  opts: KLOptions = {}
): { transferDb: Float64Array; peakFunction: Float64Array; formants: FormantResult[]; note: string } {
  const { re, im, tract } = klTransfer(sections, freqs, opts);
  const transferDb = new Float64Array(freqs.length);
  const peakFunction = new Float64Array(freqs.length);
  for (let i = 0; i < freqs.length; i++) {
    const m2 = re[i] * re[i] + im[i] * im[i];
    transferDb[i] = Math.max(-120, 10 * Math.log10(Math.max(m2, 1e-12)));
    peakFunction[i] = m2 / (1 + m2);
  }
  const idx = findPeaks(transferDb, freqs, 80, 80, 0.3, numFormants);
  const formants = idx.map((k, n) => ({
    index: n + 1,
    frequency: Math.round(refinePeakFreq(transferDb, freqs, k)),
    bandwidth: Math.round(measureBandwidth3dB(transferDb, freqs, k)),
    magnitudeDb: Number(transferDb[k].toFixed(1))
  }));
  return {
    transferDb,
    peakFunction,
    formants,
    note: `${tract.areas.length} sections × ${tract.sectionLength.toFixed(3)} cm, fs_eff = ${Math.round(tract.fs)} Hz`
  };
}
