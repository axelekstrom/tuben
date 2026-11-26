import { ACOUSTIC_MODELS, type AcousticsOutput, type TubeSection } from '../acoustics/model';
import type { ContourPoint } from '../acoustics/contour';
import { drawContourPanel } from './contourEditor';

function setupHiDpiCanvas(canvas: HTMLCanvasElement, cssW: number, cssH: number): CanvasRenderingContext2D {
  const dpr = Math.max(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/**
 * Draw the main vocal tract transfer function plot (dB vs frequency) with formant markers.
 */
export function renderTransferPlot(
  canvas: HTMLCanvasElement,
  acoustics: AcousticsOutput | null,
  cssW = 860,
  cssH = 260
): void {
  const ctx = setupHiDpiCanvas(canvas, cssW, cssH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssW, cssH);

  if (!acoustics || acoustics.freqs.length === 0) {
    ctx.fillStyle = '#64748b';
    ctx.font = '500 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Load a tube configuration to view the vocal-tract transfer function.', cssW / 2, cssH / 2);
    return;
  }

  drawTransferPanel(ctx, acoustics, 0, 0, cssW, cssH, {
    title:
      acoustics.model === 'lossy'
        ? 'Vocal Tract Transfer Function (Fant 1972 Lossy Transmission Line)'
        : acoustics.model === 'lossless'
          ? 'Vocal Tract Transfer Function (LF 1975 Cascade Equivalent)'
          : `Vocal Tract Transfer Function (${ACOUSTIC_MODELS.find((m) => m.id === acoustics.model)?.label ?? acoustics.model})`,
    showTitle: true
  });
}

function drawTransferPanel(
  ctx: CanvasRenderingContext2D,
  acoustics: AcousticsOutput,
  ox: number,
  oy: number,
  w: number,
  h: number,
  opts: { title: string; showTitle: boolean }
): void {
  const pad = { left: 58, right: 24, top: opts.showTitle ? 32 : 20, bottom: 38 };
  const pw = w - pad.left - pad.right;
  const ph = h - pad.top - pad.bottom;

  const { freqs, transferDb, formants } = acoustics;
  const maxFreq = freqs[freqs.length - 1] || 8000;

  let minDb = Infinity;
  let maxDb = -Infinity;
  for (let i = 0; i < transferDb.length; i++) {
    if (transferDb[i] < minDb) minDb = transferDb[i];
    if (transferDb[i] > maxDb) maxDb = transferDb[i];
  }
  const yMin = Math.floor(Math.max(-60, minDb - 5) / 10) * 10;
  const yMax = Math.ceil((maxDb + 8) / 10) * 10;

  const xOf = (f: number) => ox + pad.left + (f / maxFreq) * pw;
  const yOf = (db: number) => oy + pad.top + ((yMax - db) / Math.max(yMax - yMin, 1)) * ph;

  if (opts.showTitle) {
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(opts.title, ox + pad.left + pw / 2, oy + 18);
  }

  // Grid
  ctx.strokeStyle = '#eef2f6';
  ctx.lineWidth = 1;
  for (let f = 1000; f < maxFreq; f += 1000) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, oy + pad.top);
    ctx.lineTo(x, oy + pad.top + ph);
    ctx.stroke();
  }
  const dbStep = yMax - yMin > 60 ? 20 : 10;
  for (let db = yMin; db <= yMax; db += dbStep) {
    const y = yOf(db);
    ctx.beginPath();
    ctx.moveTo(ox + pad.left, y);
    ctx.lineTo(ox + pad.left + pw, y);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(db), ox + pad.left - 8, y + 3.5);
  }

  // Axes box
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + pad.left, oy + pad.top, pw, ph);

  // X tick labels
  ctx.fillStyle = '#475569';
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  for (let f = 0; f <= maxFreq; f += 1000) {
    const x = xOf(f);
    ctx.fillText(String(f), x, oy + pad.top + ph + 16);
  }

  // Axis labels
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Frequency (Hz)', ox + pad.left + pw / 2, oy + h - 6);

  ctx.save();
  ctx.translate(ox + 16, oy + pad.top + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Magnitude (dB)', 0, 0);
  ctx.restore();

  // Formant dashed lines + labels (placed cleanly to prevent overlap)
  const labelBoxes: Array<{ x: number; y: number }> = [];
  formants.forEach((fmt, idx) => {
    const x = xOf(fmt.frequency);
    ctx.save();
    ctx.strokeStyle = '#e11d48';
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, oy + pad.top);
    ctx.lineTo(x, oy + pad.top + ph);
    ctx.stroke();
    ctx.restore();

    const nearIdx = Math.min(transferDb.length - 1, Math.max(0, Math.round(fmt.frequency) - 1));
    const peakY = yOf(transferDb[nearIdx]);

    // Dot at peak
    ctx.fillStyle = '#be123c';
    ctx.beginPath();
    ctx.arc(x, peakY, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Label placement: stagger vertically if close horizontally
    let ly = Math.max(oy + pad.top + 14, peakY - 10);
    for (const prev of labelBoxes) {
      if (Math.abs(prev.x - x) < 58 && Math.abs(prev.y - ly) < 15) {
        ly = Math.min(oy + pad.top + ph - 10, peakY + 18 + (idx % 2) * 14);
      }
    }
    labelBoxes.push({ x, y: ly });

    const text = `F${fmt.index}: ${fmt.frequency} Hz`;
    ctx.font = '700 11px system-ui, -apple-system, sans-serif';
    const tw = ctx.measureText(text).width + 8;
    const bx = Math.min(ox + pad.left + pw - tw / 2, Math.max(ox + pad.left + tw / 2, x));

    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fillRect(bx - tw / 2, ly - 10, tw, 14);
    ctx.fillStyle = '#9f1239';
    ctx.textAlign = 'center';
    ctx.fillText(text, bx, ly + 1);
  });

  // Transfer curve (clip to plot box)
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox + pad.left, oy + pad.top, pw, ph);
  ctx.clip();

  ctx.strokeStyle = '#1d5bbf';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const stride = Math.max(1, Math.floor(freqs.length / 1600));
  for (let i = 0; i < freqs.length; i += stride) {
    const x = xOf(freqs[i]);
    const y = yOf(transferDb[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

export interface IllustratePanels {
  tube: boolean;
  peak: boolean;
  transfer: boolean;
  f0?: boolean;
}

export interface IllustrateF0 {
  points: ContourPoint[];
  shiftSt: number;
  durationSec: number;
}

/**
 * Draw the 3-panel Figure 3 style illustration (area vs distance from lips,
 * spectral peak function, and transfer function in dB).
 */
export function renderIllustrationCanvas(
  canvas: HTMLCanvasElement,
  sections: TubeSection[],
  acoustics: AcousticsOutput,
  panels: IllustratePanels = { tube: true, peak: true, transfer: true },
  cssW = 840,
  f0?: IllustrateF0
): void {
  const showF0 = !!panels.f0 && !!f0;
  const activeCount = [panels.tube, panels.peak, panels.transfer].filter(Boolean).length;
  if (activeCount === 0 && !showF0) return;

  const panelH = 215;
  const f0H = 175;
  const totalH = activeCount * panelH + (showF0 ? f0H : 0) + 16;
  const ctx = setupHiDpiCanvas(canvas, cssW, totalH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssW, totalH);

  let yCursor = 8;

  if (panels.tube) {
    drawTubeAreaPanel(ctx, sections, 0, yCursor, cssW, panelH);
    yCursor += panelH;
  }
  if (panels.peak) {
    drawPeakPanel(ctx, acoustics, 0, yCursor, cssW, panelH);
    yCursor += panelH;
  }
  if (panels.transfer) {
    drawTransferPanel(ctx, acoustics, 0, yCursor, cssW, panelH, {
      title: 'Transfer Function',
      showTitle: true
    });
    yCursor += panelH;
  }
  if (showF0 && f0) {
    const shiftTxt = Math.abs(f0.shiftSt) > 1e-3 ? `, shift ${f0.shiftSt > 0 ? '+' : ''}${f0.shiftSt} st` : '';
    drawContourPanel(ctx, f0.points, f0.shiftSt, f0.durationSec, 0, yCursor, cssW, f0H, {
      title: `f₀ Contour (${f0.durationSec.toFixed(2)} s${shiftTxt})`
    });
  }
}

function drawTubeAreaPanel(
  ctx: CanvasRenderingContext2D,
  sections: TubeSection[],
  ox: number,
  oy: number,
  w: number,
  h: number
): void {
  const pad = { left: 58, right: 24, top: 30, bottom: 38 };
  const pw = w - pad.left - pad.right;
  const ph = h - pad.top - pad.bottom;

  const totalLen = sections.reduce((s, x) => s + x.length, 0);
  const maxArea = Math.max(...sections.map((s) => s.area), 1) * 1.12;

  ctx.fillStyle = '#0f172a';
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Tube Area Function (Lips → Glottis)', ox + pad.left + pw / 2, oy + 18);

  const xOf = (cm: number) => ox + pad.left + (cm / Math.max(totalLen, 1)) * pw;
  const yOf = (a: number) => oy + pad.top + ((maxArea - a) / maxArea) * ph;

  // Grid & Y ticks
  ctx.strokeStyle = '#eef2f6';
  ctx.lineWidth = 1;
  const stepA = maxArea <= 6 ? 1 : maxArea <= 15 ? 2 : 5;
  for (let a = 0; a <= maxArea; a += stepA) {
    const y = yOf(a);
    ctx.beginPath();
    ctx.moveTo(ox + pad.left, y);
    ctx.lineTo(ox + pad.left + pw, y);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(a), ox + pad.left - 8, y + 3.5);
  }

  // Bars
  let cur = 0;
  for (const s of sections) {
    const x0 = xOf(cur);
    const x1 = xOf(cur + s.length);
    const yTop = yOf(s.area);
    const yBot = yOf(0);
    ctx.fillStyle = 'rgba(41, 109, 186, 0.72)';
    ctx.fillRect(x0, yTop, Math.max(1, x1 - x0), yBot - yTop);
    ctx.save();
    ctx.strokeStyle = '#1e293b';
    ctx.setLineDash([3, 2]);
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, yTop, Math.max(1, x1 - x0), yBot - yTop);
    ctx.restore();
    cur += s.length;
  }

  // Border
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  ctx.strokeRect(ox + pad.left, oy + pad.top, pw, ph);

  // X ticks
  const stepX = totalLen <= 10 ? 1 : totalLen <= 24 ? 2 : 4;
  ctx.fillStyle = '#475569';
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  for (let cm = 0; cm <= Math.floor(totalLen + 0.001); cm += stepX) {
    ctx.fillText(String(cm), xOf(cm), oy + pad.top + ph + 16);
  }

  ctx.fillStyle = '#1e293b';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('Distance from lips (cm)', ox + pad.left + pw / 2, oy + h - 6);

  ctx.save();
  ctx.translate(ox + 16, oy + pad.top + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Area (cm²)', 0, 0);
  ctx.restore();
}

function drawPeakPanel(
  ctx: CanvasRenderingContext2D,
  acoustics: AcousticsOutput,
  ox: number,
  oy: number,
  w: number,
  h: number
): void {
  const pad = { left: 58, right: 24, top: 30, bottom: 38 };
  const pw = w - pad.left - pad.right;
  const ph = h - pad.top - pad.bottom;

  const { freqs, peakFunction, formants, model } = acoustics;
  const maxFreq = freqs[freqs.length - 1] || 8000;

  ctx.fillStyle = '#0f172a';
  ctx.font = '600 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    model === 'lossy'
      ? 'Peak Function (Lossy Chain Determinant)'
      : model === 'lossless'
        ? 'Peak Function: Determinant (LF 1975)'
        : `Peak Function 1/(1+|D|²) — ${ACOUSTIC_MODELS.find((m) => m.id === model)?.label ?? model}`,
    ox + pad.left + pw / 2,
    oy + 18
  );

  const xOf = (f: number) => ox + pad.left + (f / maxFreq) * pw;
  const yOf = (y: number) => oy + pad.top + (1 - y) * ph;

  ctx.strokeStyle = '#eef2f6';
  ctx.lineWidth = 1;
  for (let f = 1000; f < maxFreq; f += 1000) {
    const x = xOf(f);
    ctx.beginPath();
    ctx.moveTo(x, oy + pad.top);
    ctx.lineTo(x, oy + pad.top + ph);
    ctx.stroke();
  }
  for (const v of [0, 0.25, 0.5, 0.75, 1.0]) {
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(ox + pad.left, y);
    ctx.lineTo(ox + pad.left + pw, y);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = '11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(v.toFixed(2), ox + pad.left - 8, y + 3.5);
  }

  ctx.strokeStyle = '#94a3b8';
  ctx.strokeRect(ox + pad.left, oy + pad.top, pw, ph);

  ctx.fillStyle = '#475569';
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  for (let f = 0; f <= maxFreq; f += 1000) {
    ctx.fillText(String(f), xOf(f), oy + pad.top + ph + 16);
  }

  ctx.fillStyle = '#1e293b';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.fillText('Frequency (Hz)', ox + pad.left + pw / 2, oy + h - 6);

  ctx.save();
  ctx.translate(ox + 16, oy + pad.top + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('Peak Y(f)', 0, 0);
  ctx.restore();

  // Curve
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox + pad.left, oy + pad.top, pw, ph);
  ctx.clip();

  ctx.strokeStyle = '#296dba';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  const stride = Math.max(1, Math.floor(freqs.length / 1600));
  for (let i = 0; i < freqs.length; i += stride) {
    const x = xOf(freqs[i]);
    const y = yOf(peakFunction[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // Peak markers
  for (const fmt of formants) {
    const idx = Math.min(peakFunction.length - 1, Math.max(0, Math.round(fmt.frequency) - 1));
    const x = xOf(fmt.frequency);
    const y = yOf(peakFunction[idx]);
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
}
