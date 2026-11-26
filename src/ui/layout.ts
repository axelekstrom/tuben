import { LAYOUT_STORAGE_KEY, layoutsEqual, resolveLayout, serializeLayout, type ColumnLayout } from './layoutState';

export interface LayoutController {
  reset(): void;
  current(): ColumnLayout;
}

function readDomLayout(root: HTMLElement): ColumnLayout {
  const out: ColumnLayout = {};
  root.querySelectorAll<HTMLElement>('[data-col]').forEach((col) => {
    out[col.dataset.col!] = Array.from(col.querySelectorAll<HTMLElement>(':scope > [data-card-id]')).map(
      (c) => c.dataset.cardId!
    );
  });
  return out;
}

function applyDomLayout(root: HTMLElement, layout: ColumnLayout): void {
  const cards = new Map<string, HTMLElement>();
  root.querySelectorAll<HTMLElement>('[data-card-id]').forEach((c) => cards.set(c.dataset.cardId!, c));
  for (const [colId, ids] of Object.entries(layout)) {
    const col = root.querySelector<HTMLElement>(`[data-col="${colId}"]`);
    if (!col) continue;
    for (const id of ids) {
      const el = cards.get(id);
      if (el) col.appendChild(el);
    }
  }
}

function storageGet(): string | null {
  try {
    return window.localStorage.getItem(LAYOUT_STORAGE_KEY);
  } catch {
    return null;
  }
}

function storageSet(v: string | null): void {
  try {
    if (v === null) window.localStorage.removeItem(LAYOUT_STORAGE_KEY);
    else window.localStorage.setItem(LAYOUT_STORAGE_KEY, v);
  } catch {
    // storage unavailable (private mode etc.) — layout just isn't persisted
  }
}

/**
 * Make every [data-card-id] inside [data-col] containers draggable by its
 * .drag-grip, using pointer events. A placeholder marks the drop position.
 * onChange is called after any move/reset so canvases can be redrawn.
 */
export function initRearrangeableLayout(root: HTMLElement, onChange: () => void): LayoutController {
  const defaults = readDomLayout(root);
  const restored = resolveLayout(defaults, storageGet());
  if (!layoutsEqual(restored, defaults)) applyDomLayout(root, restored);

  const columns = () => Array.from(root.querySelectorAll<HTMLElement>('[data-col]'));

  let drag: {
    card: HTMLElement;
    placeholder: HTMLElement;
    offX: number;
    offY: number;
    pointerId: number;
    grip: HTMLElement;
  } | null = null;

  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    drag.card.style.left = `${e.clientX - drag.offX}px`;
    drag.card.style.top = `${e.clientY - drag.offY}px`;

    // Choose column under the pointer (nearest by x if between columns)
    const cols = columns();
    let target = cols[0];
    let bestDx = Infinity;
    for (const c of cols) {
      const r = c.getBoundingClientRect();
      const dx = e.clientX < r.left ? r.left - e.clientX : e.clientX > r.right ? e.clientX - r.right : 0;
      if (dx < bestDx) {
        bestDx = dx;
        target = c;
      }
    }
    cols.forEach((c) => c.classList.toggle('drop-target', c === target));

    // Insertion point by vertical midpoints of the other cards
    const others = Array.from(target.querySelectorAll<HTMLElement>(':scope > [data-card-id]')).filter(
      (c) => c !== drag!.card
    );
    let before: HTMLElement | null = null;
    for (const c of others) {
      const r = c.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        before = c;
        break;
      }
    }
    if (before) {
      if (drag.placeholder.nextElementSibling !== before || drag.placeholder.parentElement !== target)
        target.insertBefore(drag.placeholder, before);
    } else if (drag.placeholder.parentElement !== target || target.lastElementChild !== drag.placeholder) {
      target.appendChild(drag.placeholder);
    }
  };

  const finish = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { card, placeholder, grip } = drag;
    placeholder.replaceWith(card);
    card.classList.remove('dragging');
    card.style.cssText = '';
    document.body.classList.remove('is-dragging');
    columns().forEach((c) => c.classList.remove('drop-target'));
    try {
      grip.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    drag = null;
    const now = readDomLayout(root);
    storageSet(layoutsEqual(now, defaults) ? null : serializeLayout(now));
    requestAnimationFrame(onChange);
  };

  root.addEventListener('pointerdown', (e) => {
    const grip = (e.target as HTMLElement).closest<HTMLElement>('.drag-grip');
    if (!grip || e.button !== 0 || drag) return;
    const card = grip.closest<HTMLElement>('[data-card-id]');
    if (!card || !root.contains(card)) return;
    e.preventDefault();

    const r = card.getBoundingClientRect();
    const placeholder = document.createElement('div');
    placeholder.className = 'card-placeholder';
    placeholder.style.height = `${r.height}px`;
    card.parentElement!.insertBefore(placeholder, card);

    card.classList.add('dragging');
    card.style.width = `${r.width}px`;
    card.style.left = `${r.left}px`;
    card.style.top = `${r.top}px`;
    document.body.appendChild(card); // lift out of the column while dragging
    document.body.classList.add('is-dragging');

    drag = { card, placeholder, offX: e.clientX - r.left, offY: e.clientY - r.top, pointerId: e.pointerId, grip };
    try {
      grip.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    onMove(e);
  });

  return {
    reset() {
      storageSet(null);
      applyDomLayout(root, defaults);
      requestAnimationFrame(onChange);
    },
    current: () => readDomLayout(root)
  };
}
