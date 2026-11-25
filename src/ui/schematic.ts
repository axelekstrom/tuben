import type { TubeSection } from '../acoustics/model';

export interface SchematicCallbacks {
  onSelect: (index: number) => void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Render an interactive symmetrical vocal tract tube schematic (lips at left -> glottis at right),
 * styled after Figure 1 of Zhang et al. (2024).
 */
export function renderTubeSchematic(
  container: HTMLElement,
  sections: TubeSection[],
  selectedIndex: number | null,
  callbacks: SchematicCallbacks
): void {
  container.innerHTML = '';

  if (sections.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'schematic-empty';
    empty.innerHTML =
      '<strong>No tube sections loaded.</strong><span>Click <em>Add</em> or pick an example vowel preset ([a], [i], [u]) on the left.</span>';
    container.appendChild(empty);
    return;
  }

  const width = 760;
  const height = 270;
  const pad = { left: 62, right: 50, top: 24, bottom: 42 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const totalLength = sections.reduce((s, x) => s + x.length, 0);
  const maxArea = Math.max(...sections.map((s) => s.area), 2);
  const xScale = plotW / Math.max(totalLength, 1);
  const yCenter = pad.top + plotH / 2;
  const maxTickArea = Math.ceil(maxArea * 1.15);
  const yPerCm2 = (plotH / 2) / maxTickArea;

  const svg = el('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'tube-svg',
    role: 'img',
    'aria-label': 'Vocal tract tube schematic from lips to glottis'
  });

  // Subtle horizontal grid lines
  const yStep = maxTickArea <= 6 ? 2 : maxTickArea <= 12 ? 2 : 4;
  for (let v = -Math.floor(maxTickArea / yStep) * yStep; v <= maxTickArea; v += yStep) {
    if (v === 0) continue;
    const y = yCenter - v * yPerCm2;
    svg.appendChild(
      el('line', {
        x1: pad.left,
        y1: y,
        x2: pad.left + plotW,
        y2: y,
        stroke: '#eef1f6',
        'stroke-width': 1
      })
    );
    svg.appendChild(
      el('line', {
        x1: pad.left - 4,
        y1: y,
        x2: pad.left,
        y2: y,
        stroke: '#64748b',
        'stroke-width': 1
      })
    );
    const lbl = el('text', {
      x: pad.left - 8,
      y: y + 3.5,
      'text-anchor': 'end',
      'font-size': 10,
      fill: '#475569'
    });
    lbl.textContent = String(Math.abs(v));
    svg.appendChild(lbl);
  }

  // Draw rectangles for each tube section
  let xCursor = 0;
  sections.forEach((sec, idx) => {
    const rx = pad.left + xCursor * xScale;
    const rw = Math.max(2, sec.length * xScale);
    const rh = Math.max(3, sec.area * 2 * yPerCm2);
    const ry = yCenter - rh / 2;
    const isSel = idx === selectedIndex;

    const rect = el('rect', {
      x: rx,
      y: ry,
      width: rw,
      height: rh,
      fill: isSel ? 'rgba(217, 70, 58, 0.84)' : 'rgba(41, 109, 186, 0.80)',
      stroke: isSel ? '#7f1d1d' : '#1e3a5f',
      'stroke-width': isSel ? 2 : 1,
      class: 'tube-section-rect',
      'data-index': idx
    });

    const title = el('title');
    title.textContent = `Section ${idx + 1}: L = ${sec.length} cm, A = ${sec.area} cm² (x = ${xCursor.toFixed(1)}–${(xCursor + sec.length).toFixed(1)} cm)`;
    rect.appendChild(title);

    rect.addEventListener('click', (ev) => {
      ev.stopPropagation();
      callbacks.onSelect(idx);
    });

    svg.appendChild(rect);
    xCursor += sec.length;
  });

  // Centerline X-axis
  svg.appendChild(
    el('line', {
      x1: pad.left,
      y1: yCenter,
      x2: pad.left + plotW,
      y2: yCenter,
      stroke: '#334155',
      'stroke-width': 1.2
    })
  );

  // Y-axis
  svg.appendChild(
    el('line', {
      x1: pad.left,
      y1: pad.top,
      x2: pad.left,
      y2: height - pad.bottom,
      stroke: '#334155',
      'stroke-width': 1.2
    })
  );

  // Y-axis unit label
  const yUnit = el('text', {
    x: pad.left - 8,
    y: pad.top - 8,
    'text-anchor': 'end',
    'font-size': 11,
    'font-weight': 600,
    fill: '#1e293b'
  });
  yUnit.textContent = 'Area (cm²)';
  svg.appendChild(yUnit);

  // X-axis ticks (distance from lips in cm)
  const xStep = totalLength <= 10 ? 1 : totalLength <= 24 ? 2 : 4;
  for (let cm = 0; cm <= Math.floor(totalLength + 0.001); cm += xStep) {
    const x = pad.left + cm * xScale;
    svg.appendChild(
      el('line', {
        x1: x,
        y1: yCenter - 3,
        x2: x,
        y2: yCenter + 4,
        stroke: '#334155',
        'stroke-width': 1
      })
    );
    if (cm > 0) {
      const lbl = el('text', {
        x,
        y: yCenter + 15,
        'text-anchor': 'middle',
        'font-size': 10,
        fill: '#334155'
      });
      lbl.textContent = String(cm);
      svg.appendChild(lbl);
    }
  }

  const xUnit = el('text', {
    x: pad.left + plotW + 12,
    y: yCenter + 4,
    'text-anchor': 'start',
    'font-size': 11,
    'font-weight': 600,
    fill: '#1e293b'
  });
  xUnit.textContent = 'cm';
  svg.appendChild(xUnit);

  // Orientation labels: Lips (left) and Glottis (right)
  const lipsLbl = el('text', {
    x: pad.left,
    y: height - 12,
    'text-anchor': 'start',
    'font-size': 11,
    'font-weight': 600,
    fill: '#1d5bbf'
  });
  lipsLbl.textContent = '← Lips (0 cm)';
  svg.appendChild(lipsLbl);

  const glottisLbl = el('text', {
    x: pad.left + plotW,
    y: height - 12,
    'text-anchor': 'end',
    'font-size': 11,
    'font-weight': 600,
    fill: '#b91c1c'
  });
  glottisLbl.textContent = `Glottis (${totalLength.toFixed(1)} cm) →`;
  svg.appendChild(glottisLbl);

  container.appendChild(svg);
}
