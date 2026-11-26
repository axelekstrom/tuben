import type { FormantResult, TubeSection } from './model';
import { makeKLTract, runKL, type KLOptions } from './kellyLochbaum';
import { lfDerivative, lfParamsFromRd } from './glottal';
import { makeContourFn, type ContourPoint } from './contour';

/** User-facing synthesis settings (also stored in saved tube files). */
export interface SynthSettings {
  durationSec: number;    // 0.2 – 3.0 s
  contour: ContourPoint[]; // f0 contour (Hz over normalised time)
  shiftSt: number;        // global f0 shift in semitones (−12 … +12)
  rd: number;             // LF shape parameter: 0.3 (pressed) … 2.7 (breathy)
  aspiration: number;     // aspiration noise level 0 … 1
  jitter: number;         // period perturbation, fraction (e.g. 0.005 = 0.5 %)
  shimmer: number;        // amplitude perturbation, fraction (e.g. 0.03 = 3 %)
  sampleRate: number;     // Hz
}

export const DEFAULT_SYNTH_SETTINGS: SynthSettings = {
  durationSec: 1.0,
  contour: [
    { t: 0, hz: 100 },
    { t: 1, hz: 100 }
  ],
  shiftSt: 0,
  rd: 1.0,
  aspiration: 0.15,
  jitter: 0.005,
  shimmer: 0.03,
  sampleRate: 22050
};

export const DURATION_MIN = 0.2;
export const DURATION_MAX = 3.0;

export interface SynthOptions {
  f0?: number;              // constant f0 (Hz), used when no contour is given; default 100
  contour?: ContourPoint[]; // time-varying f0 contour (overrides f0)
  shiftSt?: number;
  durationSec?: number;     // default 1.0
  sampleRate?: number;      // default 16000
  fadeSec?: number;         // raised-cosine onset/offset, default 0.025
  rd?: number;              // LF Rd, default 1.0
  aspiration?: number;      // 0 … 1, default 0
  jitter?: number;          // default 0
  shimmer?: number;         // default 0
  tractLengthCm?: number;   // for higher-pole correction above the computed formants
  higherPoles?: boolean;    // default true
  seed?: number;            // RNG seed for reproducible jitter / shimmer / noise
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const OVERSAMPLE = 4;

/** Windowed-sinc low-pass FIR for decimation by OVERSAMPLE. */
function designDecimator(taps = 95): Float64Array {
  const h = new Float64Array(taps);
  const fc = 0.45 / OVERSAMPLE; // normalised to oversampled rate
  const mid = (taps - 1) / 2;
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - mid;
    const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  return h;
}

export interface SourceResult {
  source: Float64Array;   // glottal flow derivative + aspiration at fs
  f0Track: Float64Array;  // instantaneous f0 per output sample (Hz, incl. jitter)
}

/**
 * Generate the LF flow-derivative excitation with time-varying f0.
 * Phase is accumulated sample by sample at 4× oversampling; each new glottal
 * period draws its own jitter / shimmer perturbation. The LF derivative already
 * represents dUg/dt, i.e. the glottal flow combined with the +6 dB/oct lip
 * radiation characteristic (first-difference equivalent), by linearity.
 */
export function generateLfSource(numSamples: number, fs: number, opts: SynthOptions = {}): SourceResult {
  const rand = mulberry32(opts.seed ?? 12345);
  const lf = lfParamsFromRd(opts.rd ?? 1.0);
  const f0fn = opts.contour ? makeContourFn(opts.contour, opts.shiftSt ?? 0) : () => (opts.f0 ?? 100) * Math.pow(2, (opts.shiftSt ?? 0) / 12);
  const jitter = Math.max(0, opts.jitter ?? 0);
  const shimmer = Math.max(0, opts.shimmer ?? 0);
  const asp = Math.max(0, Math.min(1, opts.aspiration ?? 0));

  const fsHi = fs * OVERSAMPLE;
  const nHi = numSamples * OVERSAMPLE;
  const hi = new Float64Array(nHi);
  const f0Track = new Float64Array(numSamples);

  let phase = 0;
  let jit = 1;
  let amp = 1;
  const clampPert = (x: number, lim: number) => Math.max(-lim, Math.min(lim, x));
  const denom = Math.max(1, nHi - 1);
  let prevNoise = 0;
  for (let n = 0; n < nHi; n++) {
    const f0 = f0fn(n / denom) * jit;
    if (n % OVERSAMPLE === 0) f0Track[n / OVERSAMPLE] = f0;
    const voiced = amp * lfDerivative(lf, phase);
    // Aspiration: high-passed white noise, pulsed with the open phase
    const w = gaussian(rand);
    const hp = w - prevNoise;
    prevNoise = w;
    const env = phase <= lf.te ? 1 : 0.35;
    hi[n] = voiced + asp * 0.12 * env * hp;

    phase += f0 / fsHi;
    if (phase >= 1) {
      phase -= 1;
      jit = 1 + clampPert(jitter * gaussian(rand), 3 * jitter);
      amp = 1 + clampPert(shimmer * gaussian(rand), 3 * shimmer);
    }
  }

  // Anti-alias low-pass and decimate
  const h = designDecimator();
  const mid = (h.length - 1) / 2;
  const source = new Float64Array(numSamples);
  for (let m = 0; m < numSamples; m++) {
    const c = m * OVERSAMPLE;
    let acc = 0;
    for (let k = 0; k < h.length; k++) {
      const idx = c + k - mid;
      if (idx >= 0 && idx < nHi) acc += h[k] * hi[idx];
    }
    source[m] = acc;
  }
  return { source, f0Track };
}

/** Apply an all-pole second-order resonator (unity DC gain) in place. */
function applyFormantResonator(signal: Float64Array, freqHz: number, bwHz: number, fs: number): void {
  const f = Math.max(50, Math.min(fs * 0.47, freqHz));
  const bw = Math.max(20, Math.min(1200, bwHz));
  const theta = (2 * Math.PI * f) / fs;
  const r = Math.exp((-Math.PI * bw) / fs);
  const a1 = -2 * r * Math.cos(theta);
  const a2 = r * r;
  const b0 = 1 + a1 + a2;
  let y1 = 0;
  let y2 = 0;
  for (let n = 0; n < signal.length; n++) {
    const y = b0 * signal[n] - a1 * y1 - a2 * y2;
    y2 = y1;
    y1 = y;
    signal[n] = y;
  }
}

/**
 * Higher-pole correction: neutral quarter-wave resonances (2k−1)·c/(4L) of the
 * tract that lie above the highest computed formant and below ~0.45·fs.
 */
export function higherPoleFrequencies(formants: FormantResult[], tractLengthCm: number, fs: number): number[] {
  const c = 35300;
  const L = Math.max(5, tractLengthCm);
  const spacing = c / (2 * L);
  const top = formants.reduce((m, f) => Math.max(m, f.frequency), 0);
  const out: number[] = [];
  for (let k = 1; k < 40; k++) {
    const fk = ((2 * k - 1) * c) / (4 * L);
    if (fk > fs * 0.45) break;
    if (fk > top + 0.6 * spacing) out.push(fk);
  }
  return out;
}

/**
 * Synthesize a vowel: LF glottal source (time-varying f0, jitter, shimmer,
 * aspiration) through a cascade of formant resonators at the computed
 * formant frequencies / bandwidths plus higher-pole correction, DC-blocked,
 * raised-cosine faded and peak-normalised to 0.9.
 */
export function synthesizeVowel(
  formants: FormantResult[],
  options: SynthOptions = {}
): { samples: Float32Array; sampleRate: number; f0Track: Float64Array } {
  const sampleRate = options.sampleRate ?? 16000;
  const durationSec = options.durationSec ?? 1.0;
  const fadeSec = options.fadeSec ?? 0.025;
  const numSamples = Math.max(1, Math.round(sampleRate * durationSec));

  if (formants.length === 0) {
    return { samples: new Float32Array(numSamples), sampleRate, f0Track: new Float64Array(numSamples) };
  }

  const { source: work, f0Track } = generateLfSource(numSamples, sampleRate, options);

  for (const fmt of formants) {
    applyFormantResonator(work, fmt.frequency, fmt.bandwidth || 80, sampleRate);
  }
  if (options.higherPoles !== false) {
    const L = options.tractLengthCm ?? 17.5;
    for (const fk of higherPoleFrequencies(formants, L, sampleRate)) {
      applyFormantResonator(work, fk, 120 + 0.04 * fk, sampleRate);
    }
  }

  // DC blocker (one-pole high-pass, ~20 Hz)
  const R = Math.exp((-2 * Math.PI * 20) / sampleRate);
  let xPrev = 0;
  let yPrev = 0;
  for (let i = 0; i < numSamples; i++) {
    const y = work[i] - xPrev + R * yPrev;
    xPrev = work[i];
    yPrev = y;
    work[i] = y;
  }

  // Raised-cosine onset / offset
  const fadeSamples = Math.min(Math.floor(numSamples / 3), Math.round(fadeSec * sampleRate));
  for (let i = 0; i < fadeSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    work[i] *= w;
    work[numSamples - 1 - i] *= w;
  }

  let peak = 0;
  for (let i = 0; i < numSamples; i++) peak = Math.max(peak, Math.abs(work[i]));
  const out = new Float32Array(numSamples);
  const scale = peak > 1e-12 ? 0.9 / peak : 0;
  for (let i = 0; i < numSamples; i++) out[i] = work[i] * scale;

  return { samples: out, sampleRate, f0Track };
}

/**
 * Band-limited resampling by windowed-sinc interpolation (Blackman window,
 * cutoff 0.45·min(fsIn, fsOut)). Used for the KL waveguide path, which runs at
 * fs_eff = N·c/L (typically ≈ 88 kHz) and is brought down to the output rate.
 */
export function resampleSinc(x: Float64Array, fsIn: number, fsOut: number, numOut: number): Float64Array {
  const y = new Float64Array(numOut);
  const fc = (0.45 * Math.min(fsIn, fsOut)) / fsIn; // cycles per input sample
  const half = Math.ceil(8 / fc / 2) ; // ≈ 8 zero crossings each side
  for (let n = 0; n < numOut; n++) {
    const t = (n * fsIn) / fsOut;
    const c = Math.floor(t);
    let acc = 0;
    for (let k = c - half; k <= c + half; k++) {
      if (k < 0 || k >= x.length) continue;
      const d = t - k;
      const arg = 2 * fc * d;
      const sinc = Math.abs(arg) < 1e-9 ? 1 : Math.sin(Math.PI * arg) / (Math.PI * arg);
      const w = 0.42 + 0.5 * Math.cos((Math.PI * d) / (half + 1)) + 0.08 * Math.cos((2 * Math.PI * d) / (half + 1));
      acc += x[k] * 2 * fc * sinc * w;
    }
    y[n] = acc;
  }
  return y;
}

/**
 * Optional time-domain path: drive a Kelly–Lochbaum (1962) waveguide of the
 * current tube with the LF flow derivative (dUg/dt ⇒ the output is dU_L/dt,
 * i.e. radiated pressure up to a constant), then resample to the output rate.
 */
export function synthesizeKL(
  sections: TubeSection[],
  s: SynthSettings,
  klOpts: KLOptions = {}
): { samples: Float32Array; sampleRate: number; f0Track: Float64Array } {
  const sampleRate = s.sampleRate;
  const numOut = Math.max(1, Math.round(sampleRate * s.durationSec));
  if (sections.length === 0) {
    return { samples: new Float32Array(numOut), sampleRate, f0Track: new Float64Array(numOut) };
  }
  const tract = makeKLTract(sections, klOpts);
  const nIn = Math.ceil(tract.fs * s.durationSec) + 64;
  const { source } = generateLfSource(nIn, tract.fs, {
    durationSec: s.durationSec,
    contour: s.contour,
    shiftSt: s.shiftSt,
    rd: s.rd,
    aspiration: s.aspiration,
    jitter: s.jitter,
    shimmer: s.shimmer,
    sampleRate: tract.fs
  });
  const lips = runKL(tract, source, klOpts, nIn);
  const work = resampleSinc(lips, tract.fs, sampleRate, numOut);
  const { f0Track } = generateLfSource(numOut, sampleRate, {
    durationSec: s.durationSec,
    contour: s.contour,
    shiftSt: s.shiftSt,
    rd: s.rd,
    jitter: s.jitter,
    shimmer: s.shimmer,
    sampleRate
  });
  // DC blocker, fades, normalisation (as in the formant path)
  const R = Math.exp((-2 * Math.PI * 20) / sampleRate);
  let xPrev = 0;
  let yPrev = 0;
  for (let i = 0; i < numOut; i++) {
    const y = work[i] - xPrev + R * yPrev;
    xPrev = work[i];
    yPrev = y;
    work[i] = y;
  }
  const fadeSamples = Math.min(Math.floor(numOut / 3), Math.round(0.025 * sampleRate));
  for (let i = 0; i < fadeSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    work[i] *= w;
    work[numOut - 1 - i] *= w;
  }
  let peak = 0;
  for (let i = 0; i < numOut; i++) peak = Math.max(peak, Math.abs(work[i]));
  const out = new Float32Array(numOut);
  const scale = peak > 1e-12 ? 0.9 / peak : 0;
  for (let i = 0; i < numOut; i++) out[i] = work[i] * scale;
  return { samples: out, sampleRate, f0Track };
}

/** Convenience: synthesize from user-facing SynthSettings. */
export function synthesizeWithSettings(
  formants: FormantResult[],
  s: SynthSettings,
  tractLengthCm?: number
): { samples: Float32Array; sampleRate: number; f0Track: Float64Array } {
  return synthesizeVowel(formants, {
    durationSec: s.durationSec,
    contour: s.contour,
    shiftSt: s.shiftSt,
    rd: s.rd,
    aspiration: s.aspiration,
    jitter: s.jitter,
    shimmer: s.shimmer,
    sampleRate: s.sampleRate,
    tractLengthCm
  });
}

/**
 * Encode mono Float32 samples into a standard 16-bit PCM RIFF/WAVE byte array.
 */
export function encodeWav(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    view.setInt16(offset, int16, true);
    offset += 2;
  }

  return new Uint8Array(buffer);
}

/**
 * Timestamped WAV filename in hh-mm-ss.wav format, matching the paper.
 */
export function formatTimestampFilename(date = new Date(), ext = 'wav'): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}.${ext}`;
}
