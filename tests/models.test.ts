import { describe, expect, it } from 'vitest';
import { ACOUSTIC_MODELS, computeAcoustics, type TubeSection } from '../src/acoustics/model';
import { computeBadinFant } from '../src/acoustics/badinFant';
import { computeKellyLochbaum, makeKLTract, resampleAreaFunction } from '../src/acoustics/kellyLochbaum';
import { computeSondhiSchroeter } from '../src/acoustics/sondhiSchroeter';
import { fft } from '../src/acoustics/fft';
import { FANT_1970_PRESETS } from '../src/acoustics/presets';
import { MERMELSTEIN_PRESETS, mermelsteinTubes, resampleSections, tubeBoundaries, scaledTubeBoundaries, LENGTH_PRESETS } from '../src/articulatory/mermelstein';
import { compareModels, comparisonCsv } from '../src/ui/comparePanel';
import { synthesizeKL, resampleSinc, DEFAULT_SYNTH_SETTINGS } from '../src/acoustics/synth';

const FREQS = (() => {
  const f = new Float64Array(6000);
  for (let i = 0; i < f.length; i++) f[i] = i + 1;
  return f;
})();
const rel = (a: number, b: number) => Math.abs(a - b) / b;
const NT: TubeSection[] = [{ length: 16.5444, area: 6 }]; // Badin & Fant (1984) neutral tube

describe('all five models on a uniform 17.5 cm tube', () => {
  const U = [{ length: 17.5, area: 5 }];
  const ideal = [504, 1513, 2521]; // c/4L, 3c/4L, 5c/4L at c = 35300
  for (const m of ACOUSTIC_MODELS) {
    it(`${m.short}: F1–F3 ≈ 500/1500/2500 Hz (±7 %)`, () => {
      const r = computeAcoustics(U, { model: m.id, numFormants: 5 });
      expect(r.formants.length).toBeGreaterThanOrEqual(3);
      ideal.forEach((f, i) => expect(rel(r.formants[i].frequency, f)).toBeLessThan(0.07));
    });
  }
});

describe('Badin & Fant (1984) against published neutral-tube values (STL-QPSR 2-3/1984)', () => {
  it('Table VII(A): SKF radiation + viscous/thermal losses, rigid walls — F1–F5 within 0.5 %', () => {
    const r = computeBadinFant(NT, FREQS, 5, { radiation: 'skf', viscousThermal: true, walls: 'none' });
    [502.2, 1507.8, 2521.7, 3545.6, 4580.4].forEach((f, i) => expect(rel(r.formants[i].frequency, f)).toBeLessThan(0.005));
  });
  it('Table IVa(D): wall shift with Fw = 190 Hz — F1–F5 within 1.5 %', () => {
    const r = computeBadinFant(NT, FREQS, 5, { radiation: 'skf-reactance', viscousThermal: false, walls: 'distributed-reactance' });
    [539.7, 1534.5, 2557.4, 3598.5, 4656.4].forEach((f, i) => expect(rel(r.formants[i].frequency, f)).toBeLessThan(0.015));
    // the wall raises F1 by ~7 % but leaves F5 almost untouched
    const rigid = computeBadinFant(NT, FREQS, 5, { radiation: 'skf-reactance', viscousThermal: false, walls: 'none' });
    expect(r.formants[0].frequency / rigid.formants[0].frequency).toBeGreaterThan(1.05);
    expect(r.formants[4].frequency / rigid.formants[4].frequency).toBeLessThan(1.01);
  });
  it('Table VIII(1): viscous + heat-conduction bandwidths within 10 %', () => {
    const r = computeBadinFant(NT, FREQS, 5, { radiation: 'skf-reactance', viscousThermal: true, walls: 'none' });
    [4.8, 8.7, 11.4, 13.8, 15.9].forEach((b, i) => expect(rel(r.formants[i].bandwidth, b)).toBeLessThan(0.1));
  });
  it('Table VIII(2): radiation bandwidths F2–F5 within 10 %', () => {
    const r = computeBadinFant(NT, FREQS, 5, { radiation: 'skf', viscousThermal: false, walls: 'none' });
    [29.5, 80.1, 142.1, 205.3].forEach((b, i) => expect(rel(r.formants[i + 1].bandwidth, b)).toBeLessThan(0.1));
  });
  it('Table VIII(5): total bandwidths within 10 %', () => {
    const r = computeBadinFant(NT, FREQS, 5, {});
    [18.3, 39.2, 91.6, 155.3, 219.7].forEach((b, i) => expect(rel(r.formants[i].bandwidth, b)).toBeLessThan(0.1));
  });
});

describe('Kelly–Lochbaum (1962) waveguide', () => {
  it('converges to the lossless chain-matrix (LF 1975) result with fine sampling', () => {
    const lossless = computeAcoustics(FANT_1970_PRESETS.a.sections, { model: 'lossless', numFormants: 5 }).formants;
    const kl = computeKellyLochbaum(FANT_1970_PRESETS.a.sections, FREQS, 5, {
      sampleRate: 352800,
      lipRadiation: 'open',
      glottalReflection: 1,
      attenuation: 0.9999,
      irSeconds: 2
    }).formants;
    lossless.forEach((f, i) => expect(rel(kl[i].frequency, f.frequency)).toBeLessThan(0.005));
  });
  it('error shrinks as the sampling rate increases', () => {
    const ref = computeAcoustics(FANT_1970_PRESETS.a.sections, { model: 'lossless', numFormants: 2 }).formants[1].frequency;
    const err = (fs: number) =>
      Math.abs(
        computeKellyLochbaum(FANT_1970_PRESETS.a.sections, FREQS, 2, {
          sampleRate: fs,
          lipRadiation: 'open',
          glottalReflection: 1,
          attenuation: 0.9999,
          irSeconds: 1
        }).formants[1].frequency - ref
      );
    expect(err(88200)).toBeLessThan(err(22050));
  });
  it('resamples into equal sections preserving the mean area and exact length', () => {
    const a = resampleAreaFunction(FANT_1970_PRESETS.a.sections, 64);
    const L = FANT_1970_PRESETS.a.sections.reduce((s, x) => s + x.length, 0);
    const vol = FANT_1970_PRESETS.a.sections.reduce((s, x) => s + x.length * x.area, 0);
    expect(a.reduce((s, x) => s + x, 0) * (L / 64)).toBeCloseTo(vol, 6);
    const t = makeKLTract(FANT_1970_PRESETS.a.sections);
    expect(t.sectionLength * t.areas.length).toBeCloseTo(L, 9);
  });
  it('time-domain KL synthesis produces a finite, normalised signal of the right length', () => {
    const r = synthesizeKL(FANT_1970_PRESETS.a.sections, { ...DEFAULT_SYNTH_SETTINGS, durationSec: 0.3 });
    expect(r.samples.length).toBe(Math.round(0.3 * r.sampleRate));
    let peak = 0;
    for (const v of r.samples) {
      expect(Number.isFinite(v)).toBe(true);
      peak = Math.max(peak, Math.abs(v));
    }
    expect(peak).toBeCloseTo(0.9, 3);
  });
  it('band-limited resampler preserves a low-frequency sine', () => {
    const fsIn = 88200;
    const x = new Float64Array(8820).map((_, i) => Math.sin((2 * Math.PI * 440 * i) / fsIn));
    const y = resampleSinc(x, fsIn, 16000, 1600);
    for (let n = 200; n < 1400; n += 97) expect(y[n]).toBeCloseTo(Math.sin((2 * Math.PI * 440 * n) / 16000), 2);
  });
});

describe('Sondhi–Schroeter (1987)', () => {
  it('yielding walls raise F1 of a uniform tube and losses give finite bandwidths', () => {
    const U = [{ length: 17.5, area: 5 }];
    const rigid = computeSondhiSchroeter(U, FREQS, 3, { walls: false });
    const soft = computeSondhiSchroeter(U, FREQS, 3, {});
    expect(soft.formants[0].frequency).toBeGreaterThan(rigid.formants[0].frequency);
    soft.formants.forEach((f) => expect(f.bandwidth).toBeGreaterThan(10));
  });
});

describe('FFT', () => {
  it('forward + inverse round trip and a known bin', () => {
    const n = 64;
    const re = new Float64Array(n).map((_, i) => Math.cos((2 * Math.PI * 5 * i) / n));
    const im = new Float64Array(n);
    const r0 = re.slice();
    fft(re, im, false);
    expect(re[5]).toBeCloseTo(n / 2, 9);
    expect(Math.abs(re[7])).toBeLessThan(1e-9);
    fft(re, im, true);
    // inverse may or may not scale; normalise by comparing ratios
    const scale = re[0] / r0[0];
    for (let i = 0; i < n; i++) expect(re[i] / scale).toBeCloseTo(r0[i], 9);
  });
});

describe('Mermelstein (1973) articulatory model', () => {
  const f = (k: keyof typeof MERMELSTEIN_PRESETS) =>
    computeAcoustics(mermelsteinTubes(MERMELSTEIN_PRESETS[k], 20).tubes, { model: 'lossy', numFormants: 3 }).formants.map(
      (x) => x.frequency
    );
  it('presets give the classic vowel-triangle ordering', () => {
    const [i, a, u, n] = [f('i'), f('a'), f('u'), f('neutral')];
    expect(i[0]).toBeLessThan(400);
    expect(u[0]).toBeLessThan(400);
    expect(a[0]).toBeGreaterThan(600);
    expect(i[1]).toBeGreaterThan(2000);
    expect(u[1]).toBeLessThan(1100);
    expect(a[1]).toBeGreaterThan(u[1]);
    expect(a[1]).toBeLessThan(i[1]);
    expect(Math.abs(n[0] - 500)).toBeLessThan(80);
  });
  it('resampling into N tubes preserves length and yields N positive sections', () => {
    for (const n of [8, 20, 40]) {
      const r = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, n);
      expect(r.tubes.length).toBe(n);
      const L = r.raw.reduce((s, x) => s + x.length, 0);
      expect(r.tubes.reduce((s, x) => s + x.length, 0)).toBeCloseTo(L, 2) // section lengths are rounded to 0.001 cm;
      r.tubes.forEach((t) => expect(t.area).toBeGreaterThan(0));
    }
  });
});

describe('Mermelstein N-tube drawing support', () => {
  it('resampleSections returns exactly N equal sections with total length preserved', () => {
    const raw = mermelsteinTubes(MERMELSTEIN_PRESETS.a, 20).raw;
    const L = raw.reduce((s, x) => s + x.length, 0);
    for (const n of [4, 8, 13, 40, 60]) {
      const t = resampleSections(raw, n);
      expect(t.length).toBe(n);
      expect(t.reduce((s, x) => s + x.length, 0)).toBeCloseTo(L, 2);
      t.forEach((x) => expect(x.length).toBeCloseTo(L / n, 3));
    }
  });
  it('tubeBoundaries gives N + 1 cross-lines equally spaced along the same centreline length', () => {
    for (const k of ['neutral', 'i', 'a', 'u'] as const) {
      const r = mermelsteinTubes(MERMELSTEIN_PRESETS[k], 20);
      const L = r.raw.reduce((s, x) => s + x.length, 0);
      for (const n of [8, 20, 40]) {
        const b = tubeBoundaries(r.geometry, n);
        expect(b.length).toBe(n + 1);
        expect(b[0].s).toBe(0);
        expect(b[n].s).toBeCloseTo(L, 6);
        for (let i = 1; i <= n; i++) expect(b[i].s - b[i - 1].s).toBeCloseTo(L / n, 9);
        expect(Math.abs(b[n].m.x - r.geometry.lipEnd)).toBeLessThanOrEqual(0.0501); // ends at the lip end (areaFunction drops a < 0.05 cm tail)
        // boundaries move along the tract: centreline points are distinct
        for (let i = 1; i <= n; i++) expect(Math.hypot(b[i].m.x - b[i - 1].m.x, b[i].m.y - b[i - 1].m.y)).toBeGreaterThan(0);
      }
    }
  });
});

describe('Mermelstein total-length scaling', () => {
  const F = (tubes: TubeSection[]) => computeAcoustics(tubes, { model: 'lossy', numFormants: 3 }).formants.map((f) => f.frequency);
  it('total length equals the target for raw and resampled tubes (both scaling modes)', () => {
    for (const k of ['neutral', 'i', 'a', 'u'] as const) {
      for (const target of [10, LENGTH_PRESETS.child, LENGTH_PRESETS.female, 14, LENGTH_PRESETS.male, 22]) {
        for (const scaleAreas of [true, false]) {
          const r = mermelsteinTubes(MERMELSTEIN_PRESETS[k], 20, { targetLength: target, scaleAreas });
          expect(r.length).toBeCloseTo(target, 9);
          expect(r.raw.reduce((s, x) => s + x.length, 0)).toBeCloseTo(target, 9);
          expect(r.tubes.reduce((s, x) => s + x.length, 0)).toBeCloseTo(target, 2);
          expect(r.tubes.length).toBe(20);
        }
      }
    }
  });
  it('natural length is unchanged without a target; areas scale by s² only when requested', () => {
    const nat = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, 20);
    expect(nat.scale).toBe(1);
    expect(nat.length).toBeCloseTo(nat.naturalLength, 9);
    const s = 12 / nat.naturalLength;
    const whole = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, 20, { targetLength: 12 });
    const lenOnly = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, 20, { targetLength: 12, scaleAreas: false });
    whole.raw.forEach((x, i) => expect(x.area).toBeCloseTo(Math.max(0.05, nat.raw[i].area * s * s), 9));
    lenOnly.raw.forEach((x, i) => expect(x.area).toBeCloseTo(nat.raw[i].area, 9));
  });
  it('formants scale inversely with length: 2/3 length ⇒ ≈ 1.5 × F1–F3', () => {
    for (const scaleAreas of [true, false]) {
      const nat = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, 20);
      const short = mermelsteinTubes(MERMELSTEIN_PRESETS.neutral, 20, { targetLength: (2 / 3) * nat.naturalLength, scaleAreas });
      const f0 = F(nat.tubes);
      const f1 = F(short.tubes);
      // losses / wall resonance make F1 deviate most from the ideal ratio
      f1.forEach((f, i) => expect(Math.abs(f / f0[i] - 1.5)).toBeLessThan(i === 0 ? 0.15 : 0.08));
    }
  });
  it('scaled drawing boundaries span the target length', () => {
    const r = mermelsteinTubes(MERMELSTEIN_PRESETS.a, 20, { targetLength: 14 });
    const b = scaledTubeBoundaries(r.geometry, 20, r.scale);
    expect(b.length).toBe(21);
    expect(b[20].s).toBeCloseTo(14, 9);
    expect(b[0].m.y).toBeCloseTo(r.geometry.glottis.y, 9); // anchored at the glottis
  });
});

describe('model comparison', () => {
  it('computes all five models and exports CSV', () => {
    const cmp = compareModels(FANT_1970_PRESETS.a.sections, 5);
    expect(cmp.results.map((r) => r.id)).toEqual(ACOUSTIC_MODELS.map((m) => m.id));
    const csv = comparisonCsv(cmp).trim().split('\n');
    expect(csv[0]).toBe('model,F1_Hz,F2_Hz,F3_Hz,F4_Hz,F5_Hz,B1_Hz,B2_Hz,B3_Hz,B4_Hz,B5_Hz');
    expect(csv.length).toBe(6);
  });
});
