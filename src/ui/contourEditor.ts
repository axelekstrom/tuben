import {
  F0_MAX,
  F0_MIN,
  clampHz,
  hzToSt,
  makeContourFn,
  normalizeContour,
  stToHz,
  type ContourPoint
} from '../acoustics/contour';

export interface ContourLayout {
  left: number;
  top: number;
  pw: number;
  ph: number;
}

export function contourLayout(ox: number, oy: number, w: number, h: number, compact = false): ContourLayout {
  const pad = compact
    ? { left: 44, right: 12, top: 12, bottom: 30 }
    : { left: 58, right: 24, top: 30, bottom: 38 };
  return { left: ox + pad.left, top: oy + pad.top, pw: w - pad.left - pad.right, ph: h - pad.top - pad.bottom };
}

const ST_LO = hzToSt(F0_MIN);
const ST_HI = hzToSt(F0_MAX);
const TICKS_HZ = [50, 75, 100, 150, 200, 300, 400];

export const xOfT = (L: ContourLayout, t: number) => L.left + t * L.pw;
export const yOfHz = (L: ContourLayout, hz: number) => L.top + ((ST_HI - hzToSt(hz)) / (ST_HI - ST_LO)) * L.ph;
export const tOfX = (L: ContourLayout, x: number) => Math.max(0, Math.min(1, (x - L.left) / L.pw));
export const hzOfY = (L: ContourLayout, y: number) =>
  clampHz(stToHz(ST_HI - ((y - L.top) / L.ph) * (ST_HI - ST_LO)));

export interface DrawContourOptions {
  title?: string;
  compact?: boolean;
  showPoints?: boolean;
  selected?: number | null;
}

/** Draw an f0 contour panel (semitone-scaled y axis, 50–400 Hz; x in seconds). */
export function drawContourPanel(
  ctx: CanvasRenderingContext2D,
  points: ContourPoint[],
  shiftSt: number,
  durationSec: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
  opts: DrawContourOptions = {}
): ContourLayout {
  const L = contourLayout(ox, oy, w, h, opts.compact);
  const font = opts.compact ? '10.5px' : '11px';

  if (opts.title) {
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(opts.title, L.left + L.pw / 2, oy + 18);
  }

  // Grid
  ctx.lineWidth = 1;
  for (const hz of TICKS_HZ) {
    const y = yOfHz(L, hz);
    ctx.strokeStyle = hz === 100 ? '#dbe3ee' : '#eef2f6';
    ctx.beginPath();
    ctx.moveTo(L.left, y);
    ctx.lineTo(L.left + L.pw, y);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.font = `${font} system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillText(String(hz), L.left - 6, y + 3.5);
  }
  const step = durationSec <= 0.6 ? 0.1 : durationSec <= 1.6 ? 0.2 : 0.5;
  ctx.textAlign = 'center';
  for (let s = 0; s <= durationSec + 1e-6; s += step) {
    const x = xOfT(L, s / durationSec);
    ctx.strokeStyle = '#eef2f6';
    ctx.beginPath();
    ctx.moveTo(x, L.top);
    ctx.lineTo(x, L.top + L.ph);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.fillText(s.toFixed(step < 0.5 ? 1 : 1), x, L.top + L.ph + 13);
  }
  ctx.strokeStyle = '#94a3b8';
  ctx.strokeRect(L.left, L.top, L.pw, L.ph);

  ctx.fillStyle = '#1e293b';
  ctx.font = `600 ${font} system-ui, -apple-system, sans-serif`;
  ctx.fillText('Time (s)', L.left + L.pw / 2, L.top + L.ph + (opts.compact ? 26 : 30));
  ctx.save();
  ctx.translate(ox + (opts.compact ? 10 : 16), L.top + L.ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('f₀ (Hz, semitone scale)', 0, 0);
  ctx.restore();

  const pts = normalizeContour(points);
  const drawCurve = (shift: number, color: string, width: number, dash: number[] = []) => {
    const fn = makeContourFn(pts, shift);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.left, L.top, L.pw, L.ph);
    ctx.clip();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    const N = Math.max(60, Math.round(L.pw));
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = xOfT(L, t);
      const y = yOfHz(L, fn(t));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  };

  if (Math.abs(shiftSt) > 1e-3) {
    drawCurve(0, '#94a3b8', 1.2, [4, 3]);
    drawCurve(shiftSt, '#c2410c', 2);
  } else {
    drawCurve(0, '#c2410c', 2);
  }

  if (opts.showPoints !== false) {
    pts.forEach((p, i) => {
      const x = xOfT(L, p.t);
      const y = yOfHz(L, p.hz);
      ctx.beginPath();
      ctx.arc(x, y, i === opts.selected ? 6 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = i === 0 || i === pts.length - 1 ? '#1d5bbf' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#1d5bbf';
      ctx.stroke();
    });
  }
  return L;
}

/**
 * Interactive contour editor on a canvas.
 * - Drag points (endpoints move vertically only)
 * - Click empty space to add a point
 * - Double-click or right-click an interior point to remove it
 */
export class ContourEditor {
  private points: ContourPoint[];
  private drag: number | null = null;
  private hover: number | null = null;
  private layout: ContourLayout | null = null;
  private cssW = 600;
  private cssH = 190;

  constructor(
    private canvas: HTMLCanvasElement,
    initial: ContourPoint[],
    private getView: () => { shiftSt: number; durationSec: number },
    private onChange: (pts: ContourPoint[], committed: boolean) => void
  ) {
    this.points = normalizeContour(initial);
    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    canvas.addEventListener('pointerup', (e) => this.onUp(e));
    canvas.addEventListener('pointercancel', (e) => this.onUp(e));
    canvas.addEventListener('dblclick', (e) => this.removeAt(e));
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.removeAt(e);
    });
  }

  getPoints(): ContourPoint[] {
    return this.points.map((p) => ({ ...p }));
  }

  setPoints(pts: ContourPoint[]): void {
    this.points = normalizeContour(pts);
    this.render();
  }

  resize(w: number, h: number): void {
    this.cssW = w;
    this.cssH = h;
    this.render();
  }

  render(): void {
    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * dpr);
    this.canvas.height = Math.round(this.cssH * dpr);
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    const v = this.getView();
    this.layout = drawContourPanel(ctx, this.points, v.shiftSt, v.durationSec, 0, 0, this.cssW, this.cssH, {
      compact: true,
      selected: this.drag ?? this.hover
    });
  }

  private pos(e: MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * this.cssW,
      y: ((e.clientY - r.top) / r.height) * this.cssH
    };
  }

  private hit(x: number, y: number): number | null {
    if (!this.layout) return null;
    let best: number | null = null;
    let bestD = 81;
    this.points.forEach((p, i) => {
      const dx = xOfT(this.layout!, p.t) - x;
      const dy = yOfHz(this.layout!, p.hz) - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  private inside(x: number, y: number): boolean {
    const L = this.layout;
    return !!L && x >= L.left - 4 && x <= L.left + L.pw + 4 && y >= L.top - 4 && y <= L.top + L.ph + 4;
  }

  private onDown(e: PointerEvent): void {
    if (e.button !== 0 || !this.layout) return;
    const { x, y } = this.pos(e);
    let idx = this.hit(x, y);
    if (idx === null) {
      if (!this.inside(x, y)) return;
      const t = tOfX(this.layout, x);
      if (t <= 0.005 || t >= 0.995) return;
      this.points.push({ t, hz: hzOfY(this.layout, y) });
      this.points.sort((a, b) => a.t - b.t);
      idx = this.points.findIndex((p) => p.t === t);
      this.onChange(this.getPoints(), false);
    }
    this.drag = idx;
    this.canvas.setPointerCapture(e.pointerId);
    this.render();
  }

  private onMove(e: PointerEvent): void {
    if (!this.layout) return;
    const { x, y } = this.pos(e);
    if (this.drag === null) {
      const h = this.hit(x, y);
      if (h !== this.hover) {
        this.hover = h;
        this.canvas.style.cursor = h === null ? 'crosshair' : 'grab';
        this.render();
      }
      return;
    }
    const i = this.drag;
    const n = this.points.length;
    const p = this.points[i];
    p.hz = hzOfY(this.layout, y);
    if (i > 0 && i < n - 1) {
      const lo = this.points[i - 1].t + 0.01;
      const hi = this.points[i + 1].t - 0.01;
      p.t = Math.max(lo, Math.min(hi, tOfX(this.layout, x)));
    }
    this.onChange(this.getPoints(), false);
    this.render();
  }

  private onUp(e: PointerEvent): void {
    if (this.drag === null) return;
    this.drag = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    this.onChange(this.getPoints(), true);
    this.render();
  }

  private removeAt(e: MouseEvent): void {
    const { x, y } = this.pos(e);
    const idx = this.hit(x, y);
    if (idx === null || idx === 0 || idx === this.points.length - 1) return;
    this.points.splice(idx, 1);
    this.drag = null;
    this.hover = null;
    this.onChange(this.getPoints(), true);
    this.render();
  }
}
