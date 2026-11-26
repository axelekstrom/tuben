import { describe, expect, it } from 'vitest';
import { computeAcoustics } from '../src/acoustics/model';
import { FANT_1970_PRESETS, FOUR_TUBE_PRESETS } from '../src/acoustics/presets';
import { lfParamsFromRd, sampleLfPulse } from '../src/acoustics/glottal';
import { evalContour, getContourPreset, makeContourFn, normalizeContour } from '../src/acoustics/contour';
import { DEFAULT_SYNTH_SETTINGS, encodeWav, synthesizeVowel, synthesizeWithSettings } from '../src/acoustics/synth';
import { formatTubeFile, formatTubeText, parseTubeFile } from '../src/io/files';
import { trackF0 } from './pitch';

describe('LF glottal source', () => {
  for (const rd of [0.3, 1.0, 2.7]) {
    it(`pulse shape sanity at Rd = ${rd}`, () => {
      const p = lfParamsFromRd(rd);
      expect(p.tp).toBeGreaterThan(0.2);
      expect(p.te).toBeGreaterThan(p.tp);
      expect(p.te).toBeLessThan(1);
      const s = sampleLfPulse(rd, 8000);
      // Net flow over one period ≈ 0 (glottis closes back to baseline)
      let sum = 0;
      let flow = 0;
      let minFlow = 0;
      for (const v of s) {
        sum += v;
        flow += v / s.length;
        minFlow = Math.min(minFlow, flow);
      }
      expect(Math.abs(sum / s.length)).toBeLessThan(1e-4);
      expect(minFlow).toBeGreaterThan(-1e-3); // flow never meaningfully negative
      // Main negative excitation Ee = 1 at Te, positive lobe before Tp
      const iTe = Math.round(p.te * s.length);
      expect(s[iTe]).toBeCloseTo(-1, 1);
      expect(s[Math.round(p.tp * 0.5 * s.length)]).toBeGreaterThan(0);
      expect(Math.min(...s)).toBeGreaterThanOrEqual(-1.01);
      expect(Math.abs(s[s.length - 1])).toBeLessThan(0.01);
    });
  }

  it('breathier Rd gives larger open quotient and steeper spectral tilt', () => {
    const tense = lfParamsFromRd(0.5);
    const lax = lfParamsFromRd(2.5);
    expect(lax.te).toBeGreaterThan(tense.te);
    expect(lax.ta).toBeGreaterThan(tense.ta);
  });
});

describe('f0 contour interpolation', () => {
  it('passes through control points and pins endpoints', () => {
    const pts = [{ t: 0.1, hz: 120 }, { t: 0.5, hz: 150 }, { t: 0.9, hz: 90 }];
    const n = normalizeContour(pts);
    expect(n[0].t).toBe(0);
    expect(n[n.length - 1].t).toBe(1);
    expect(evalContour(n, 0.5)).toBeCloseTo(150, 6);
    expect(evalContour(n, 0)).toBeCloseTo(120, 6);
    expect(evalContour(n, 1)).toBeCloseTo(90, 6);
  });

  it('is monotone (no overshoot) between points (PCHIP)', () => {
    const pts = [{ t: 0, hz: 100 }, { t: 0.3, hz: 200 }, { t: 0.35, hz: 200 }, { t: 1, hz: 80 }];
    const fn = makeContourFn(pts);
    for (let i = 0; i <= 1000; i++) {
      const v = fn(i / 1000);
      expect(v).toBeLessThanOrEqual(200 + 1e-6);
      expect(v).toBeGreaterThanOrEqual(80 - 1e-6);
    }
    // monotone rising segment
    let prev = 0;
    for (let i = 0; i <= 300; i++) {
      const v = fn(i / 1000);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });

  it('interpolates geometrically (semitone domain) and applies shift', () => {
    const fn = makeContourFn([{ t: 0, hz: 100 }, { t: 1, hz: 400 }]);
    expect(fn(0.5)).toBeCloseTo(200, 4);
    expect(makeContourFn([{ t: 0, hz: 100 }, { t: 1, hz: 100 }], 12)(0.3)).toBeCloseTo(200, 4);
    expect(makeContourFn([{ t: 0, hz: 300 }, { t: 1, hz: 300 }], 12)(0.3)).toBe(400); // clamped
  });

  it('presets are valid', () => {
    for (const id of ['flat', 'falling', 'rising', 'rise-fall', 'sv-accent1', 'sv-accent2']) {
      const p = getContourPreset(id);
      expect(p[0].t).toBe(0);
      expect(p[p.length - 1].t).toBe(1);
    }
  });
});

describe('Synthesis with duration and f0 contour', () => {
  const fa = computeAcoustics(FANT_1970_PRESETS.a.sections, { model: 'lossy', numFormants: 5 });

  for (const [dur, fs] of [[0.2, 16000], [1.2, 22050], [3.0, 44100]] as const) {
    it(`output length = ${dur} s × ${fs} Hz`, () => {
      const { samples, sampleRate } = synthesizeVowel(fa.formants, { durationSec: dur, sampleRate: fs });
      expect(sampleRate).toBe(fs);
      expect(samples.length).toBe(Math.round(dur * fs));
      const peak = samples.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      expect(peak).toBeCloseTo(0.9, 3);
      expect(Math.abs(samples[0])).toBeLessThan(0.02);
      expect(Math.abs(samples[samples.length - 1])).toBeLessThan(0.02);
      expect(encodeWav(samples, sampleRate).length).toBe(44 + samples.length * 2);
    });
  }

  for (const id of ['falling', 'rising', 'sv-accent2']) {
    it(`autocorrelation f0 track follows the "${id}" contour within 3 %`, () => {
      const contour = getContourPreset(id);
      const dur = 1.2;
      const { samples, sampleRate } = synthesizeVowel(fa.formants, {
        durationSec: dur,
        sampleRate: 16000,
        contour,
        rd: 1.0,
        aspiration: 0.1,
        jitter: 0.005,
        shimmer: 0.03
      });
      const fn = makeContourFn(contour);
      const track = trackF0(samples, sampleRate).filter((p) => p.t > 0.05 && p.t < dur - 0.05);
      expect(track.length).toBeGreaterThan(50);
      const errs = track.map((p) => Math.abs(p.f0 / fn(p.t / dur) - 1));
      errs.sort((a, b) => a - b);
      const median = errs[Math.floor(errs.length / 2)];
      const p90 = errs[Math.floor(errs.length * 0.9)];
      expect(median).toBeLessThan(0.015);
      expect(p90).toBeLessThan(0.03);
    });
  }

  it('constant f0 option still works (back-compat)', () => {
    const { samples, sampleRate } = synthesizeVowel(fa.formants, { f0: 150, durationSec: 0.8, sampleRate: 16000 });
    const track = trackF0(samples, sampleRate).filter((p) => p.t > 0.05 && p.t < 0.75);
    const mean = track.reduce((a, p) => a + p.f0, 0) / track.length;
    expect(mean).toBeGreaterThan(148);
    expect(mean).toBeLessThan(152);
  });

  it('synthesizeWithSettings honours default settings', () => {
    const r = synthesizeWithSettings(fa.formants, DEFAULT_SYNTH_SETTINGS, 17.5);
    expect(r.samples.length).toBe(Math.round(DEFAULT_SYNTH_SETTINGS.durationSec * DEFAULT_SYNTH_SETTINGS.sampleRate));
    expect(r.samples.every((x) => Number.isFinite(x))).toBe(true);
  });
});

describe('Tube file round-trip with synthesis settings', () => {
  it('round-trips sections, duration, contour and source params', () => {
    const synth = {
      ...DEFAULT_SYNTH_SETTINGS,
      durationSec: 1.75,
      contour: getContourPreset('sv-accent2'),
      shiftSt: -3,
      rd: 1.6,
      aspiration: 0.4,
      sampleRate: 44100
    };
    const txt = formatTubeFile(FOUR_TUBE_PRESETS.u.sections, synth);
    const back = parseTubeFile(txt);
    expect(back.sections).toEqual(FOUR_TUBE_PRESETS.u.sections);
    expect(back.synth).not.toBeNull();
    expect(back.synth!.durationSec).toBe(1.75);
    expect(back.synth!.shiftSt).toBe(-3);
    expect(back.synth!.rd).toBe(1.6);
    expect(back.synth!.aspiration).toBe(0.4);
    expect(back.synth!.sampleRate).toBe(44100);
    expect(back.synth!.contour).toEqual(synth.contour);
  });

  it('loads old-format files (no synthesis block) with synth = null', () => {
    const old = '# TubeN vocal tract sequence (lips -> glottis)\n# Each line: length_cm  area_cm2\n2 2\n6 5\n6 0.2\n2 2\n';
    const r = parseTubeFile(old);
    expect(r.sections).toEqual([
      { length: 2, area: 2 },
      { length: 6, area: 5 },
      { length: 6, area: 0.2 },
      { length: 2, area: 2 }
    ]);
    expect(r.synth).toBeNull();
    expect(parseTubeFile(formatTubeText(FOUR_TUBE_PRESETS.i.sections)).synth).toBeNull();
  });

  it('loads the original TubeN 2-line comma format', () => {
    const r = parseTubeFile('2, 6, 6, 2\n2.0, 0.2, 5.0, 2.0\n');
    expect(r.sections).toEqual(FOUR_TUBE_PRESETS.i.sections);
    expect(r.synth).toBeNull();
  });

  it('tolerates a corrupt synthesis block and clamps out-of-range values', () => {
    const base = formatTubeText(FOUR_TUBE_PRESETS.a.sections);
    expect(parseTubeFile('#@synth {not json\n' + base).synth).toBeNull();
    const r = parseTubeFile('#@synth {"duration": 99, "rd": 0.01, "f0": [[0, 1000], [1, 10]]}\n' + base);
    expect(r.synth!.durationSec).toBe(3);
    expect(r.synth!.rd).toBe(0.3);
    expect(r.synth!.contour[0].hz).toBe(400);
    expect(r.synth!.contour[1].hz).toBe(50);
  });
});
