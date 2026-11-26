import {
  ACOUSTIC_MODELS,
  computeAcoustics,
  type AcousticModelType,
  type AcousticsOutput,
  type TubeSection
} from '../acoustics/model';

export interface ModelComparison {
  results: { id: AcousticModelType; label: string; color: string; out: AcousticsOutput; ms: number }[];
}

/** Compute every acoustic model for the same tube (F1–F5). */
export function compareModels(sections: TubeSection[], numFormants = 5): ModelComparison {
  const results = ACOUSTIC_MODELS.map((m) => {
    const t0 = performance.now();
    const out = computeAcoustics(sections, { model: m.id, numFormants });
    return { id: m.id, label: m.short, color: m.color, out, ms: performance.now() - t0 };
  });
  return { results };
}

/** CSV: one row per model, F1..F5 and B1..B5 (Hz). */
export function comparisonCsv(cmp: ModelComparison, nF = 5): string {
  const head = ['model', ...Array.from({ length: nF }, (_, i) => `F${i + 1}_Hz`), ...Array.from({ length: nF }, (_, i) => `B${i + 1}_Hz`)];
  const rows = cmp.results.map((r) => {
    const f = Array.from({ length: nF }, (_, i) => (r.out.formants[i] ? String(r.out.formants[i].frequency) : ''));
    const b = Array.from({ length: nF }, (_, i) =>
      r.out.formants[i] && r.id !== 'lossless' ? String(r.out.formants[i].bandwidth) : ''
    );
    return [`"${r.label}"`, ...f, ...b].join(',');
  });
  return [head.join(','), ...rows].join('\n') + '\n';
}

function setupCanvas(canvas: HTMLCanvasElement, w: number, h: number): CanvasRenderingContext2D {
  const dpr = Math.max(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** Overlay of all models' transfer functions (each normalised to 0 dB at DC). */
export function renderComparePlot(canvas: HTMLCanvasElement, cmp: ModelComparison | null, w: number, h = 280): void {
  const ctx = setupCanvas(canvas, w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  if (!cmp || cmp.results.length === 0 || cmp.results[0].out.freqs.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '500 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Load a tube configuration to compare models.', w / 2, h / 2);
    return;
  }
  const pad = { left: 52, right: 14, top: 14, bottom: 52 };
  const pw = w - pad.left - pad.right;
  const ph = h - pad.top - pad.bottom;
  const freqs = cmp.results[0].out.freqs;
  const maxF = freqs[freqs.length - 1];
  // Normalise each curve to its value at the lowest frequency so shapes are comparable
  const curves = cmp.results.map((r) => {
    const base = r.out.transferDb[0];
    return Array.from(r.out.transferDb, (v) => v - base);
  });
  let hi = -Infinity;
  for (const c of curves) for (const v of c) hi = Math.max(hi, v);
  const yMax = Math.ceil((hi + 5) / 10) * 10;
  const yMin = Math.max(yMax - 90, -60);
  const xOf = (f: number) => pad.left + (f / maxF) * pw;
  const yOf = (db: number) => pad.top + ((yMax - Math.max(yMin, Math.min(yMax, db))) / (yMax - yMin)) * ph;

  ctx.strokeStyle = '#eef2f6';
  ctx.lineWidth = 1;
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillStyle = '#475569';
  for (let f = 0; f <= maxF; f += 1000) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, pad.top);
    ctx.lineTo(x, pad.top + ph);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillText(String(f), x, pad.top + ph + 14);
  }
  for (let db = yMin; db <= yMax; db += 20) {
    const y = yOf(db);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + pw, y);
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(String(db), pad.left - 6, y + 3.5);
  }
  ctx.strokeStyle = '#94a3b8';
  ctx.strokeRect(pad.left, pad.top, pw, ph);
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Frequency (Hz)', pad.left + pw / 2, pad.top + ph + 28);
  ctx.save();
  ctx.translate(13, pad.top + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('|U_lips/U_glottis| (dB re. DC)', 0, 0);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(pad.left, pad.top, pw, ph);
  ctx.clip();
  cmp.results.forEach((r, k) => {
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = r.id === 'lossless' ? 1.1 : r.id === 'lossy' ? 2.6 : 1.6;
    ctx.setLineDash(r.id === 'lossless' ? [4, 3] : []);
    ctx.beginPath();
    const c = curves[k];
    const stride = Math.max(1, Math.floor(c.length / Math.max(400, pw * 2)));
    for (let i = 0; i < c.length; i += stride) {
      const x = xOf(freqs[i]);
      const y = yOf(c[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
  ctx.restore();

  // Legend (below the axis, wraps)
  ctx.setLineDash([]);
  ctx.font = '600 11px system-ui, sans-serif';
  let lx = pad.left;
  let ly = h - 9;
  for (const r of cmp.results) {
    const label = r.label;
    const tw = ctx.measureText(label).width + 30;
    if (lx + tw > w - 4) {
      lx = pad.left;
      ly -= 0; // single row; overflow just clips gracefully
    }
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(r.id === 'lossless' ? [4, 3] : []);
    ctx.beginPath();
    ctx.moveTo(lx, ly - 4);
    ctx.lineTo(lx + 18, ly - 4);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#1e293b';
    ctx.textAlign = 'left';
    ctx.fillText(label, lx + 22, ly);
    lx += tw;
  }
}

/** Formant/bandwidth table, models as columns. */
export function renderCompareTable(table: HTMLTableElement, cmp: ModelComparison | null, nF = 5): void {
  if (!cmp) {
    table.innerHTML = '';
    return;
  }
  const head = `<thead><tr><th></th>${cmp.results
    .map((r) => `<th><span class="swatch" style="background:${r.color}"></span>${r.label}</th>`)
    .join('')}</tr></thead>`;
  let body = '<tbody>';
  for (let i = 0; i < nF; i++) {
    body += `<tr><td><strong>F${i + 1}</strong> / B${i + 1}</td>`;
    for (const r of cmp.results) {
      const f = r.out.formants[i];
      if (!f) {
        body += '<td>—</td>';
        continue;
      }
      const bw = r.id === 'lossless' ? '—' : String(f.bandwidth);
      body += `<td>${f.frequency} <span class="bw">/ ${bw}</span></td>`;
    }
    body += '</tr>';
  }
  body += '</tbody>';
  table.innerHTML = head + body;
}
