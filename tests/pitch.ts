/** Simple autocorrelation f0 tracker used for verification (tests + sample checks). */
export function trackF0(
  x: Float32Array | Float64Array,
  fs: number,
  frameSec = 0.04,
  hopSec = 0.01,
  fmin = 50,
  fmax = 400
): { t: number; f0: number }[] {
  const N = Math.round(frameSec * fs);
  const hop = Math.round(hopSec * fs);
  const lagMin = Math.floor(fs / fmax);
  const lagMax = Math.ceil(fs / fmin);
  const out: { t: number; f0: number }[] = [];
  for (let start = 0; start + N + lagMax < x.length; start += hop) {
    let e0 = 0;
    for (let i = 0; i < N; i++) e0 += x[start + i] * x[start + i];
    if (e0 < 1e-6) continue;
    let best = -Infinity;
    let bestLag = 0;
    const r = new Float64Array(lagMax + 2);
    for (let lag = lagMin; lag <= lagMax + 1; lag++) {
      let acc = 0;
      let el = 0;
      for (let i = 0; i < N; i++) {
        acc += x[start + i] * x[start + i + lag];
        el += x[start + i + lag] * x[start + i + lag];
      }
      r[lag] = acc / Math.sqrt(e0 * el + 1e-12);
    }
    for (let lag = lagMin + 1; lag <= lagMax; lag++) {
      if (r[lag] > best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) {
        best = r[lag];
        bestLag = lag;
      }
    }
    // Prefer the shortest lag whose peak is close to the best one (avoid octave-down errors)
    for (let lag = lagMin + 1; lag < bestLag; lag++) {
      if (r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1] && r[lag] > 0.9 * best) {
        bestLag = lag;
        break;
      }
    }
    if (bestLag === 0 || best < 0.5) continue;
    const a = r[bestLag - 1];
    const b = r[bestLag];
    const c = r[bestLag + 1];
    const d = a - 2 * b + c;
    const frac = d !== 0 ? (0.5 * (a - c)) / d : 0;
    out.push({ t: (start + N / 2) / fs, f0: fs / (bestLag + frac) });
  }
  return out;
}
