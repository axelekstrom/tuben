import type { FormantResult } from './model';

export interface SynthOptions {
  f0?: number;          // Hz, default 100
  durationSec?: number; // seconds, default 1.0
  sampleRate?: number;  // Hz, default 16000
  fadeSec?: number;     // fade-in/out duration, default 0.04
}

/**
 * Generate a Rosenberg-C glottal volume-velocity pulse train, differentiated
 * by a first-difference lip-radiation filter (1 - 0.96 z^-1) for natural
 * -6 dB/octave spectral slope.
 */
function generateGlottalDerivativeSource(
  numSamples: number,
  fs: number,
  f0: number
): Float64Array {
  const period = fs / f0;
  const tpFrac = 0.40; // opening phase
  const tnFrac = 0.16; // closing phase
  const flow = new Float64Array(numSamples);

  for (let n = 0; n < numSamples; n++) {
    const phase = (n % period) / period;
    if (phase < tpFrac) {
      const u = phase / tpFrac;
      flow[n] = 0.5 * (1 - Math.cos(Math.PI * u));
    } else if (phase < tpFrac + tnFrac) {
      const u = (phase - tpFrac) / tnFrac;
      flow[n] = Math.cos(0.5 * Math.PI * u);
    } else {
      flow[n] = 0;
    }
  }

  // Differentiate flow (models dUg/dt + lip radiation)
  const deriv = new Float64Array(numSamples);
  let prev = 0;
  for (let n = 0; n < numSamples; n++) {
    deriv[n] = flow[n] - 0.96 * prev;
    prev = flow[n];
  }
  return deriv;
}

/**
 * Apply an all-pole second-order resonator (2-pole formant filter) in-place.
 * Normalized so DC / peak scaling remains well-behaved before final normalization.
 */
function applyFormantResonator(
  signal: Float64Array,
  freqHz: number,
  bwHz: number,
  fs: number
): void {
  const f = Math.max(50, Math.min(fs * 0.47, freqHz));
  const bw = Math.max(20, Math.min(800, bwHz));
  const theta = (2 * Math.PI * f) / fs;
  const r = Math.exp((-Math.PI * bw) / fs);
  const a1 = -2 * r * Math.cos(theta);
  const a2 = r * r;
  // Unity DC gain factor: b0 = 1 + a1 + a2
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
 * Synthesize a 1-second static vowel at f0 = 100 Hz using a cascade formant
 * synthesizer driven by a differentiated Rosenberg glottal pulse train.
 */
export function synthesizeVowel(
  formants: FormantResult[],
  options: SynthOptions = {}
): { samples: Float32Array; sampleRate: number } {
  const sampleRate = options.sampleRate ?? 16000;
  const f0 = options.f0 ?? 100;
  const durationSec = options.durationSec ?? 1.0;
  const fadeSec = options.fadeSec ?? 0.04;
  const numSamples = Math.max(1, Math.round(sampleRate * durationSec));

  if (formants.length === 0) {
    return { samples: new Float32Array(numSamples), sampleRate };
  }

  const work = generateGlottalDerivativeSource(numSamples, sampleRate, f0);

  for (const fmt of formants) {
    applyFormantResonator(work, fmt.frequency, fmt.bandwidth || 80, sampleRate);
  }

  // Remove DC offset before fades so start/end taper cleanly to zero
  let mean = 0;
  for (let i = 0; i < numSamples; i++) mean += work[i];
  mean /= numSamples;
  for (let i = 0; i < numSamples; i++) work[i] -= mean;

  // Apply smooth raised-cosine fade-in / fade-out
  const fadeSamples = Math.min(Math.floor(numSamples / 3), Math.round(fadeSec * sampleRate));
  for (let i = 0; i < fadeSamples; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fadeSamples));
    work[i] *= w;
    work[numSamples - 1 - i] *= w;
  }

  let peak = 0;
  for (let i = 0; i < numSamples; i++) {
    const a = Math.abs(work[i]);
    if (a > peak) peak = a;
  }

  const out = new Float32Array(numSamples);
  const scale = peak > 1e-12 ? 0.9 / peak : 0;
  for (let i = 0; i < numSamples; i++) {
    out[i] = work[i] * scale;
  }

  return { samples: out, sampleRate };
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
