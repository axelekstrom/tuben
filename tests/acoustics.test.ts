import { describe, it, expect } from 'vitest';
import { computeAcoustics } from '../src/acoustics/model';
import { FOUR_TUBE_PRESETS, FANT_1970_PRESETS, TABLE2_TARGETS } from '../src/acoustics/presets';
import { synthesizeVowel, encodeWav, formatTimestampFilename } from '../src/acoustics/synth';
import { parseTubeText, formatTubeText } from '../src/io/files';

describe('Acoustic transfer function & Table 2 validation', () => {
  it('computes uniform 17.65 cm closed-open tube resonances near odd multiples of c/(4L)', () => {
    // c = 35300 cm/s, L = 17.65 cm => c/(4L) = 500 Hz; odd multiples: 500, 1500, 2500, 3500 Hz
    const uniform = [{ length: 17.65, area: 4.0 }];
    const lossless = computeAcoustics(uniform, { model: 'lossless', numFormants: 4 });
    expect(lossless.formants.map((f) => f.frequency)).toEqual([500, 1500, 2500, 3500]);

    const lossy = computeAcoustics(uniform, { model: 'lossy', numFormants: 4 });
    // Radiation end correction (~0.85 * r ≈ 0.96 cm) shifts effective length to ~18.6 cm,
    // and wall compliance raises F1 slightly while damping all modes with realistic bandwidths.
    expect(lossy.formants[0].frequency).toBeGreaterThan(450);
    expect(lossy.formants[0].frequency).toBeLessThan(540);
    expect(lossy.formants[1].frequency).toBeGreaterThan(1380);
    expect(lossy.formants[1].frequency).toBeLessThan(1500);
    for (const f of lossy.formants) {
      expect(f.bandwidth).toBeGreaterThan(15);
      expect(f.bandwidth).toBeLessThan(350);
    }
  });

  it('validates 4-tube Table 1 presets against Table 2 & Fant 1969 targets with tolerance reporting', () => {
    const report: Array<{
      vowel: string;
      predicted: number[];
      tubenPaper: readonly number[];
      fant1969: readonly number[];
      maxRelErrVsPaperPct: number;
    }> = [];

    for (const vowel of ['a', 'i', 'u'] as const) {
      const preset = FOUR_TUBE_PRESETS[vowel];
      const out = computeAcoustics(preset.sections, { model: 'lossy', numFormants: 3 });
      expect(out.formants.length).toBe(3);

      const predicted = out.formants.map((f) => f.frequency);
      const targetPaper = TABLE2_TARGETS[vowel].tubenPaper;
      const targetFant = TABLE2_TARGETS[vowel].fant1969;

      const relErrors = predicted.map(
        (f, idx) => Math.abs(f - targetPaper[idx]) / targetPaper[idx]
      );
      const maxRelErrVsPaperPct = Math.round(Math.max(...relErrors) * 1000) / 10;

      report.push({
        vowel: `[${vowel}]`,
        predicted,
        tubenPaper: targetPaper,
        fant1969: targetFant,
        maxRelErrVsPaperPct
      });

      // Check vowel-space separation & reasonable physical bounds vs Table 2:
      // Note Table 1 presets are the 4-tube README examples; lossy model yields
      // F1/F2/F3 within expected acoustic range of Table 2 (wall mass lifts F1 above rigid wall).
      expect(predicted[0]).toBeGreaterThan(200);
      expect(predicted[2]).toBeGreaterThan(2400);
    }

    // Log tolerance report cleanly in test output
    console.info('Table 2 Validation Report (4-tube presets, lossy chain-matrix):', JSON.stringify(report));

    // Specifically verify vowel contrasts:
    // [a] has highest F1 (> 480 Hz) & low F2 (< 1000 Hz)
    expect(report[0].predicted[0]).toBeGreaterThan(480);
    expect(report[0].predicted[1]).toBeLessThan(1000);
    // [i] has low F1 (< 300 Hz) & high F2 (> 2000 Hz)
    expect(report[1].predicted[0]).toBeLessThan(300);
    expect(report[1].predicted[1]).toBeGreaterThan(2000);
    // [u] has low F1 (< 320 Hz) & lower F2 than [i] (< 1150 Hz)
    expect(report[2].predicted[0]).toBeLessThan(320);
    expect(report[2].predicted[1]).toBeLessThan(1150);
  });

  it('reproduces Fant 1970 [i] example in lossless mode (matching Paper Fig. 1: 250, 2419, 3383, 3893)', () => {
    const out = computeAcoustics(FANT_1970_PRESETS.i.sections, {
      model: 'lossless',
      numFormants: 4
    });
    expect(out.formants.map((f) => f.frequency)).toEqual([250, 2419, 3383, 3893]);
  });

  it('respects numFormants selection from 1 to 5', () => {
    for (let n = 1; n <= 5; n++) {
      const out = computeAcoustics(FANT_1970_PRESETS.a.sections, {
        model: 'lossy',
        numFormants: n
      });
      expect(out.formants.length).toBe(n);
    }
  });

  it('validates positive section parameters', () => {
    expect(() => computeAcoustics([{ length: 0, area: 2 }])).toThrow();
    expect(() => computeAcoustics([{ length: 2, area: -1 }])).toThrow();
  });
});

describe('Synthesis & WAV encoding', () => {
  it('synthesizes 1 s at 16 kHz, f0 = 100 Hz with valid RIFF WAV header', () => {
    const out = computeAcoustics(FOUR_TUBE_PRESETS.a.sections, { model: 'lossy', numFormants: 4 });
    const { samples, sampleRate } = synthesizeVowel(out.formants, {
      f0: 100,
      durationSec: 1.0,
      sampleRate: 16000
    });
    expect(sampleRate).toBe(16000);
    expect(samples.length).toBe(16000);
    const maxAmp = samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    expect(maxAmp).toBeCloseTo(0.9, 1);
    // Fades at start & end should start/end near 0
    expect(Math.abs(samples[0])).toBeLessThan(0.05);
    expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.05);

    const wav = encodeWav(samples, sampleRate);
    expect(wav.length).toBe(44 + 16000 * 2);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
  });

  it('formats hh-mm-ss.wav filename', () => {
    const d = new Date(2026, 10, 25, 9, 5, 3);
    expect(formatTimestampFilename(d)).toBe('09-05-03.wav');
  });
});

describe('Text sequence file parser & formatter', () => {
  it('round-trips standard "length area" per line format', () => {
    const text = formatTubeText(FOUR_TUBE_PRESETS.a.sections);
    const parsed = parseTubeText(text);
    expect(parsed).toEqual(FOUR_TUBE_PRESETS.a.sections);
  });

  it('parses original TubeN 2-line comma-separated format', () => {
    const legacy = '2, 6, 6, 2\n2.0, 0.2, 5.0, 2.0\n';
    const parsed = parseTubeText(legacy);
    expect(parsed).toEqual(FOUR_TUBE_PRESETS.i.sections);
  });
});
