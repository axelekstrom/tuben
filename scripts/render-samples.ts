/**
 * Render demo WAVs with the TubeN Online synthesizer and verify the f0 track.
 * Run: npx vite-node scripts/render-samples.ts
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { computeAcoustics } from '../src/acoustics/model';
import { FANT_1970_PRESETS } from '../src/acoustics/presets';
import { getContourPreset, makeContourFn } from '../src/acoustics/contour';
import { DEFAULT_SYNTH_SETTINGS, encodeWav, synthesizeWithSettings } from '../src/acoustics/synth';
import { trackF0 } from '../tests/pitch';

mkdirSync('samples', { recursive: true });
const jobs = [
  { file: 'samples/a-statement.wav', preset: FANT_1970_PRESETS.a, contour: 'falling', dur: 1.2 },
  { file: 'samples/i-question.wav', preset: FANT_1970_PRESETS.i, contour: 'rising', dur: 1.2 }
];
for (const j of jobs) {
  const ac = computeAcoustics(j.preset.sections, { model: 'lossy', numFormants: 5 });
  const L = j.preset.sections.reduce((a, s) => a + s.length, 0);
  const settings = { ...DEFAULT_SYNTH_SETTINGS, durationSec: j.dur, contour: getContourPreset(j.contour) };
  const { samples, sampleRate } = synthesizeWithSettings(ac.formants, settings, L);
  writeFileSync(j.file, encodeWav(samples, sampleRate));
  const fn = makeContourFn(settings.contour);
  const tr = trackF0(samples, sampleRate).filter((p) => p.t > 0.05 && p.t < j.dur - 0.05);
  const errs = tr.map((p) => Math.abs(p.f0 / fn(p.t / j.dur) - 1)).sort((a, b) => a - b);
  const pick = (t: number) => {
    const q = tr.reduce((b, p) => (Math.abs(p.t - t) < Math.abs(b.t - t) ? p : b));
    return `${q.t.toFixed(2)}s: ${q.f0.toFixed(1)} Hz (target ${fn(q.t / j.dur).toFixed(1)})`;
  };
  console.log(
    JSON.stringify({
      file: j.file,
      sampleRate,
      samples: samples.length,
      durationSec: samples.length / sampleRate,
      formants: ac.formants.map((f) => [f.frequency, f.bandwidth]),
      frames: tr.length,
      medianErrPct: +(100 * errs[Math.floor(errs.length / 2)]).toFixed(2),
      p90ErrPct: +(100 * errs[Math.floor(errs.length * 0.9)]).toFixed(2),
      maxErrPct: +(100 * errs[errs.length - 1]).toFixed(2),
      checkpoints: [0.1, 0.4, 0.8, 1.1].map(pick)
    }, null, 1)
  );
}
