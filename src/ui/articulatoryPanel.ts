import {
  MERMELSTEIN_DEFAULT,
  MERMELSTEIN_PRESETS,
  MERMELSTEIN_RANGES,
  mermelsteinTubes,
  type MermelsteinGeometry,
  type MermelsteinParams,
  type Pt
} from '../articulatory/mermelstein';
import type { TubeSection } from '../acoustics/model';

/** Draw the midsagittal outline, grid lines and tongue-body circle. */
export function drawMermelstein(canvas: HTMLCanvasElement, g: MermelsteinGeometry, w: number, h: number): void {
  const dpr = Math.max(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  // Fit the view to the current outline (plus a margin)
  const all = [...g.outer, ...g.inner, g.glottis, g.jawPivot];
  const xr = [Math.min(...all.map((p) => p.x)) - 0.6, Math.max(...all.map((p) => p.x)) + 0.6];
  const yr = [Math.min(...all.map((p) => p.y)) - 0.6, Math.max(...all.map((p) => p.y)) + 0.6];
  const sc = Math.min((w - 16) / (xr[1] - xr[0]), (h - 16) / (yr[1] - yr[0]));
  const ox = (w - sc * (xr[1] - xr[0])) / 2 - xr[0] * sc;
  const oy = (h - sc * (yr[1] - yr[0])) / 2 + yr[1] * sc;
  const X = (p: Pt) => ox + p.x * sc;
  const Y = (p: Pt) => oy - p.y * sc;
  const poly = (pts: Pt[], color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
    ctx.stroke();
  };
  // airway fill between grid line ends
  ctx.fillStyle = 'rgba(29, 91, 191, 0.07)';
  ctx.beginPath();
  g.gridLines.forEach((l, i) => (i ? ctx.lineTo(X(l.a), Y(l.a)) : ctx.moveTo(X(l.a), Y(l.a))));
  [...g.gridLines].reverse().forEach((l) => ctx.lineTo(X(l.b), Y(l.b)));
  ctx.closePath();
  ctx.fill();
  // grid lines
  for (const l of g.gridLines) {
    ctx.strokeStyle = l.d < 0.08 ? '#dc2626' : l.region === 'pharynx' ? '#93c5fd' : l.region === 'oral' ? '#a5b4fc' : '#99f6e4';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(X(l.a), Y(l.a));
    ctx.lineTo(X(l.b), Y(l.b));
    ctx.stroke();
  }
  // tongue body circle (faint)
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = '#fdba74';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(X(g.tongueCentre), Y(g.tongueCentre), g.tongueRadius * sc, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // jaw line pivot → lower incisor
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(X(g.jawPivot), Y(g.jawPivot));
  ctx.lineTo(X(g.lowerIncisor), Y(g.lowerIncisor));
  ctx.stroke();
  poly(g.outer, '#0f172a', 2.2);
  poly(g.inner, '#c2410c', 2.2);
  const dot = (p: Pt, c: string, label: string) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(X(p), Y(p), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, X(p) + 5, Y(p) - 4);
  };
  dot(g.jawPivot, '#64748b', 'condyle');
  dot(g.tongueCentre, '#c2410c', 'TB');
  dot(g.glottis, '#0f172a', 'glottis');
  ctx.fillStyle = '#64748b';
  ctx.font = '10.5px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('lips →', w - 8, 14);
}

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
    nInp.addEventListener('change', () => {
      this.nTubes = Math.max(4, Math.min(60, Math.round(Number(nInp.value) || 20)));
      nInp.value = String(this.nTubes);
      this.update();
    });
    const live = o.root.querySelector<HTMLInputElement>('#artic-live')!;
    live.addEventListener('change', () => {
      this.live = live.checked;
      if (this.live) this.send();
    });
    o.root.querySelector('#btn-artic-send')!.addEventListener('click', () => this.send());
    this.syncInputs();
    this.update(false);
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

  update(allowLive = true): void {
    for (const [k, out] of this.outputs) {
      const v = this.params[k];
      out.textContent = Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
    }
    const r = mermelsteinTubes(this.params, this.nTubes);
    this.lastTubes = r.tubes;
    this.render();
    const L = r.tubes.reduce((s, t) => s + t.length, 0);
    const minA = Math.min(...r.tubes.map((t) => t.area));
    this.o.onInfo?.(`${r.tubes.length} tubes · L = ${L.toFixed(2)} cm · min area ${minA.toFixed(2)} cm²`);
    if (allowLive && this.live) this.send();
  }

  render(): void {
    const w = Math.max(220, this.o.canvas.clientWidth || 360);
    const h = Math.round(Math.min(380, Math.max(220, w * 0.9)));
    this.o.canvas.style.height = `${h}px`;
    drawMermelstein(this.o.canvas, mermelsteinTubes(this.params, this.nTubes).geometry, w, h);
  }
}
