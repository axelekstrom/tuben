import {
  MERMELSTEIN_DEFAULT,
  MERMELSTEIN_PRESETS,
  MERMELSTEIN_RANGES,
  mermelsteinTubes,
  scaleGeometry,
  scaledTubeBoundaries,
  LENGTH_RANGE,
  type MermelsteinGeometry,
  type MermelsteinParams,
  type Pt
} from '../articulatory/mermelstein';
import type { TubeSection } from '../acoustics/model';

/** Colour for a tube area (log scale, 0.05 … 15 cm²): red = narrow, blue = wide. */
export function areaColor(area: number, alpha = 1): string {
  const t = Math.min(1, Math.max(0, Math.log(area / 0.05) / Math.log(15 / 0.05)));
  // red (0) → amber → teal → blue (1)
  const stops = [
    [220, 38, 38],
    [245, 158, 11],
    [20, 184, 166],
    [37, 99, 235]
  ];
  const x = t * (stops.length - 1);
  const k = Math.min(stops.length - 2, Math.floor(x));
  const f = x - k;
  const c = stops[k].map((v, i) => Math.round(v + (stops[k + 1][i] - v) * f));
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

/**
 * Draw the midsagittal outline with the N resampled tube sections (equal
 * centreline length, shaded by area), the faint analysis grid, and a stepped
 * area-function strip of the N tubes underneath.
 * `tubes` are lips → glottis (tube-editor order).
 */
export function drawMermelstein(
  canvas: HTMLCanvasElement,
  g: MermelsteinGeometry,
  tubes: TubeSection[],
  w: number,
  h: number,
  scale = 1
): void {
  // The view is sized for max(scale, 1) about the glottis, so a shortened tract
  // is visibly smaller; a lengthened one is fitted (see the scale bar and label).
  const natural = g;
  const viewG = scaleGeometry(natural, Math.max(1, scale));
  g = scaleGeometry(natural, scale);
  const dpr = Math.max(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const n = tubes.length;
  const stripH = 86;
  const drawH = h - stripH;

  // Fit the view to the current outline (plus a margin)
  const all = [...viewG.outer, ...viewG.inner, viewG.glottis, viewG.jawPivot];
  const xr = [Math.min(...all.map((p) => p.x)) - 0.6, Math.max(...all.map((p) => p.x)) + 0.6];
  const yr = [Math.min(...all.map((p) => p.y)) - 0.6, Math.max(...all.map((p) => p.y)) + 0.6];
  const sc = Math.min((w - 16) / (xr[1] - xr[0]), (drawH - 12) / (yr[1] - yr[0]));
  const ox = (w - sc * (xr[1] - xr[0])) / 2 - xr[0] * sc;
  const oy = (drawH - sc * (yr[1] - yr[0])) / 2 + yr[1] * sc;
  const X = (p: Pt) => ox + p.x * sc;
  const Y = (p: Pt) => oy - p.y * sc;
  const poly = (pts: Pt[], color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
    ctx.stroke();
  };

  // N tube sections: shaded quads between consecutive equal-length boundaries
  const bounds = scaledTubeBoundaries(natural, n, scale); // glottis → lips, n + 1 entries
  for (let k = 0; k < bounds.length - 1; k++) {
    const p = bounds[k];
    const q = bounds[k + 1];
    const tube = tubes[n - 1 - k];
    ctx.fillStyle = areaColor(tube?.area ?? 1, 0.32);
    ctx.beginPath();
    ctx.moveTo(X(p.a), Y(p.a));
    ctx.lineTo(X(q.a), Y(q.a));
    ctx.lineTo(X(q.b), Y(q.b));
    ctx.lineTo(X(p.b), Y(p.b));
    ctx.closePath();
    ctx.fill();
  }
  // faint fixed analysis grid
  ctx.globalAlpha = 0.28;
  for (const l of g.gridLines) {
    ctx.strokeStyle = l.d < 0.08 ? '#dc2626' : '#94a3b8';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(X(l.a), Y(l.a));
    ctx.lineTo(X(l.b), Y(l.b));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // section boundaries (cross-lines) and centreline
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 1.1;
  for (const b of bounds) {
    ctx.beginPath();
    ctx.moveTo(X(b.a), Y(b.a));
    ctx.lineTo(X(b.b), Y(b.b));
    ctx.stroke();
  }
  ctx.setLineDash([2, 3]);
  poly(bounds.map((b) => b.m), '#475569', 0.8);
  ctx.setLineDash([]);
  // tongue body circle (faint) and jaw pivot
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = '#fdba74';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(X(g.tongueCentre), Y(g.tongueCentre), g.tongueRadius * sc, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  poly(g.outer, '#0f172a', 2.2);
  poly(g.inner, '#c2410c', 2.2);
  const dot = (p: Pt, c: string, label: string, left = false) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(X(p), Y(p), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = left ? 'right' : 'left';
    ctx.fillText(label, X(p) + (left ? -6 : 5), Y(p) + (left ? 3.5 : -4));
  };
  dot(g.jawPivot, '#64748b', 'condyle');
  dot(g.tongueCentre, '#c2410c', 'TB');
  dot(g.glottis, '#0f172a', 'glottis', true);
  // tube numbers at the ends (tube-editor numbering: 1 = lips)
  ctx.font = '600 10px system-ui, sans-serif';
  ctx.fillStyle = '#1e293b';
  if (bounds.length > 1) {
    const lipMid = { x: (bounds[n - 1].m.x + bounds[n].m.x) / 2, y: (bounds[n - 1].m.y + bounds[n].m.y) / 2 };
    ctx.textAlign = 'center';
    ctx.fillText('1', X(lipMid), Y(lipMid) + 3.5);
    const gMid = { x: (bounds[0].m.x + bounds[1].m.x) / 2, y: (bounds[0].m.y + bounds[1].m.y) / 2 };
    ctx.fillText(String(n), X(gMid), Y(gMid) + 3.5);
  }
  ctx.fillStyle = '#334155';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`N = ${n} tubes`, w - 8, 14);
  const Ltot = tubes.reduce((a, t) => a + t.length, 0);
  ctx.font = '10.5px system-ui, sans-serif';
  ctx.fillText(`L = ${Ltot.toFixed(1)} cm${Math.abs(scale - 1) > 1e-6 ? ` (×${scale.toFixed(2)})` : ''}`, w - 8, 28);
  // 2 cm scale bar (bottom-right of the drawing)
  const barPx = 2 * sc;
  const bx1 = w - 10;
  const by = drawH - 8;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(bx1 - barPx, by - 3);
  ctx.lineTo(bx1 - barPx, by);
  ctx.lineTo(bx1, by);
  ctx.lineTo(bx1, by - 3);
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.textAlign = 'center';
  ctx.fillText('2 cm', bx1 - barPx / 2, by - 5);

  // ---- stepped area-function strip (glottis left → lips right, like the drawing) ----
  const sx0 = 34;
  const sx1 = w - 8;
  const sy0 = drawH + 14;
  const sy1 = h - 16;
  const maxA = Math.max(4, ...tubes.map((t) => t.area));
  const L = tubes.reduce((a, t) => a + t.length, 0) || 1;
  const xs = (s: number) => sx0 + (s / L) * (sx1 - sx0);
  const ys = (a: number) => sy1 - (a / maxA) * (sy1 - sy0);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx0, sy0, sx1 - sx0, sy1 - sy0);
  let s0 = 0;
  for (let k = n - 1; k >= 0; k--) {
    const t = tubes[k];
    const xa = xs(s0);
    const xb = xs(s0 + t.length);
    ctx.fillStyle = areaColor(t.area, 0.75);
    ctx.fillRect(xa, ys(t.area), Math.max(0.5, xb - xa), sy1 - ys(t.area));
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(xa, ys(t.area));
    ctx.lineTo(xb, ys(t.area));
    ctx.moveTo(xb, sy1);
    ctx.lineTo(xb, ys(Math.max(t.area, tubes[k - 1]?.area ?? 0)));
    ctx.stroke();
    s0 += t.length;
  }
  ctx.fillStyle = '#475569';
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`${maxA.toFixed(maxA < 10 ? 1 : 0)}`, sx0 - 4, sy0 + 8);
  ctx.fillText('0', sx0 - 4, sy1);
  ctx.save();
  ctx.translate(10, (sy0 + sy1) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('A (cm²)', 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.fillText('glottis', sx0, h - 4);
  ctx.textAlign = 'right';
  ctx.fillText(`lips · ${n} × ${(L / n).toFixed(2)} cm = ${L.toFixed(1)} cm`, sx1, h - 4);
}

export const ARTIC_LENGTH_KEY = 'tuben-online.mermelstein-length.v1';

export interface ArticulatoryPanelOptions {
  root: HTMLElement;
  canvas: HTMLCanvasElement;
  onSend: (tubes: TubeSection[], label: string) => void;
  onInfo?: (text: string) => void;
}

export class ArticulatoryPanel {
  params: MermelsteinParams = { ...MERMELSTEIN_DEFAULT };
  nTubes = 20;
  live = false;
  presetLabel = 'neutral';
  private inputs = new Map<keyof MermelsteinParams, HTMLInputElement>();
  private outputs = new Map<keyof MermelsteinParams, HTMLOutputElement>();
  private lastTubes: TubeSection[] = [];
  private lastGeometry: MermelsteinGeometry | null = null;
  private lastScale = 1;
  /** Target total length (cm); null = natural length of the posture. */
  targetLength: number | null = null;
  scaleAreas = true;
  naturalLength = 0;
  private lenRange!: HTMLInputElement;
  private lenNum!: HTMLInputElement;
  private lenOut!: HTMLOutputElement;

  constructor(private o: ArticulatoryPanelOptions) {
    const sliders = o.root.querySelector<HTMLElement>('.artic-sliders')!;
    (Object.keys(MERMELSTEIN_RANGES) as (keyof MermelsteinParams)[]).forEach((k) => {
      const [lo, hi, step, label] = MERMELSTEIN_RANGES[k];
      const wrap = document.createElement('label');
      wrap.className = 'slider-field';
      wrap.innerHTML = `<span>${label} <output></output></span><input type="range" min="${lo}" max="${hi}" step="${step}" />`;
      const inp = wrap.querySelector('input')!;
      const out = wrap.querySelector('output')!;
      inp.dataset.param = k;
      inp.addEventListener('input', () => {
        this.params[k] = Number(inp.value);
        this.presetLabel = 'custom';
        this.update();
      });
      this.inputs.set(k, inp);
      this.outputs.set(k, out);
      sliders.appendChild(wrap);
    });
    o.root.querySelectorAll<HTMLButtonElement>('[data-artic-preset]').forEach((b) =>
      b.addEventListener('click', () => this.setPreset(b.dataset.articPreset as keyof typeof MERMELSTEIN_PRESETS))
    );
    const nInp = o.root.querySelector<HTMLInputElement>('#artic-ntubes')!;
    const applyN = (commit: boolean) => {
      const v = Math.round(Number(nInp.value));
      if (!Number.isFinite(v) || nInp.value.trim() === '') {
        if (commit) nInp.value = String(this.nTubes);
        return;
      }
      const clamped = Math.max(4, Math.min(60, v));
      if (commit) nInp.value = String(clamped);
      if (clamped !== this.nTubes) {
        this.nTubes = clamped;
        this.update(); // redraws immediately and pushes the new N when Live link is on
      }
    };
    nInp.addEventListener('input', () => applyN(false));
    nInp.addEventListener('change', () => applyN(true));
    const live = o.root.querySelector<HTMLInputElement>('#artic-live')!;
    live.addEventListener('change', () => {
      this.live = live.checked;
      if (this.live) this.send();
    });
    o.root.querySelector('#btn-artic-send')!.addEventListener('click', () => this.send());

    // ---- total vocal-tract length ----
    this.loadLengthSettings();
    this.lenRange = o.root.querySelector<HTMLInputElement>('#in-artic-length')!;
    this.lenNum = o.root.querySelector<HTMLInputElement>('#num-artic-length')!;
    this.lenOut = o.root.querySelector<HTMLOutputElement>('#out-artic-length')!;
    const [lmin, lmax, lstep] = LENGTH_RANGE;
    for (const el of [this.lenRange, this.lenNum]) {
      el.min = String(lmin);
      el.max = String(lmax);
      el.step = String(lstep);
    }
    this.lenRange.addEventListener('input', () => this.setLength(Number(this.lenRange.value)));
    this.lenNum.addEventListener('input', () => {
      const v = Number(this.lenNum.value);
      if (this.lenNum.value.trim() !== '' && Number.isFinite(v) && v >= lmin && v <= lmax) this.setLength(v, false);
    });
    this.lenNum.addEventListener('change', () => {
      const v = Number(this.lenNum.value);
      if (this.lenNum.value.trim() === '' || !Number.isFinite(v)) this.syncLengthInputs();
      else this.setLength(Math.max(lmin, Math.min(lmax, v)));
    });
    o.root.querySelector('#btn-artic-natural')!.addEventListener('click', () => this.setLength(null));
    o.root.querySelectorAll<HTMLButtonElement>('[data-artic-length]').forEach((b) =>
      b.addEventListener('click', () => this.setLength(Number(b.dataset.articLength)))
    );
    const chkScale = o.root.querySelector<HTMLInputElement>('#chk-artic-scale-areas')!;
    chkScale.checked = this.scaleAreas;
    chkScale.addEventListener('change', () => {
      this.scaleAreas = chkScale.checked;
      this.saveLengthSettings();
      this.update();
    });
    this.syncInputs();
    this.update(false);
  }

  /** Set the target total length (cm) or null for the posture's natural length. */
  setLength(cm: number | null, syncNumber = true): void {
    const [lmin, lmax] = LENGTH_RANGE;
    this.targetLength = cm === null ? null : Math.round(Math.max(lmin, Math.min(lmax, cm)) * 100) / 100;
    this.saveLengthSettings();
    this.update(true, syncNumber);
  }

  private syncLengthInputs(syncNumber = true): void {
    const L = this.targetLength ?? this.naturalLength;
    this.lenRange.value = String(L);
    if (syncNumber) this.lenNum.value = L.toFixed(this.targetLength === null ? 2 : Number.isInteger(L * 10) ? 1 : 2);
    this.lenOut.textContent =
      this.targetLength === null
        ? `natural ${this.naturalLength.toFixed(2)}`
        : `${this.targetLength} (natural ${this.naturalLength.toFixed(2)}, ×${(this.targetLength / this.naturalLength).toFixed(2)})`;
    const root = this.o.root;
    root.querySelector('#btn-artic-natural')!.classList.toggle('active', this.targetLength === null);
    root.querySelectorAll<HTMLButtonElement>('[data-artic-length]').forEach((b) =>
      b.classList.toggle('active', this.targetLength !== null && Number(b.dataset.articLength) === this.targetLength)
    );
  }

  private loadLengthSettings(): void {
    try {
      const raw = window.localStorage.getItem(ARTIC_LENGTH_KEY);
      if (!raw) return;
      const v = JSON.parse(raw) as { targetLength?: unknown; scaleAreas?: unknown };
      const [lmin, lmax] = LENGTH_RANGE;
      if (typeof v.targetLength === 'number' && v.targetLength >= lmin && v.targetLength <= lmax) this.targetLength = v.targetLength;
      if (typeof v.scaleAreas === 'boolean') this.scaleAreas = v.scaleAreas;
    } catch {
      // ignore corrupt / unavailable storage
    }
  }

  private saveLengthSettings(): void {
    try {
      window.localStorage.setItem(ARTIC_LENGTH_KEY, JSON.stringify({ targetLength: this.targetLength, scaleAreas: this.scaleAreas }));
    } catch {
      // ignore
    }
  }

  setPreset(id: keyof typeof MERMELSTEIN_PRESETS): void {
    this.params = { ...MERMELSTEIN_PRESETS[id] };
    this.presetLabel = id;
    this.syncInputs();
    this.update();
  }

  private syncInputs(): void {
    for (const [k, inp] of this.inputs) inp.value = String(this.params[k]);
  }

  send(): void {
    if (this.lastTubes.length) this.o.onSend(this.lastTubes.map((t) => ({ ...t })), this.presetLabel);
  }

  update(allowLive = true, syncNumber = true): void {
    for (const [k, out] of this.outputs) {
      const v = this.params[k];
      out.textContent = Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
    }
    const r = mermelsteinTubes(this.params, this.nTubes, { targetLength: this.targetLength, scaleAreas: this.scaleAreas });
    this.lastTubes = r.tubes;
    this.lastGeometry = r.geometry;
    this.lastScale = r.scale;
    this.naturalLength = r.naturalLength;
    if (this.lenRange) this.syncLengthInputs(syncNumber);
    this.render();
    const L = r.tubes.reduce((s, t) => s + t.length, 0);
    const minA = Math.min(...r.tubes.map((t) => t.area));
    const sc = Math.abs(r.scale - 1) > 1e-6 ? ` · ×${r.scale.toFixed(2)}${this.scaleAreas ? ' (areas ×' + r.areaScale.toFixed(2) + ')' : ' (length only)'}` : '';
    this.o.onInfo?.(`${r.tubes.length} tubes · L = ${L.toFixed(2)} cm${sc} · min area ${minA.toFixed(2)} cm²`);
    if (allowLive && this.live) this.send();
  }

  render(): void {
    const w = Math.max(220, this.o.canvas.clientWidth || 360);
    const h = Math.round(Math.min(380, Math.max(220, w * 0.9))) + 86;
    this.o.canvas.style.height = `${h}px`;
    if (!this.lastGeometry) {
      const r = mermelsteinTubes(this.params, this.nTubes, { targetLength: this.targetLength, scaleAreas: this.scaleAreas });
      this.lastGeometry = r.geometry;
      this.lastTubes = r.tubes;
      this.lastScale = r.scale;
    }
    drawMermelstein(this.o.canvas, this.lastGeometry, this.lastTubes, w, h, this.lastScale);
  }
}
