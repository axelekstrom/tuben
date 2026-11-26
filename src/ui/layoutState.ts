/**
 * Pure (DOM-free) layout persistence logic for rearrangeable cards.
 * A layout is an ordered list of card ids per column.
 */

export const LAYOUT_STORAGE_KEY = 'tuben-online.layout.v1';
export const LAYOUT_VERSION = 1;

export type ColumnLayout = Record<string, string[]>;

export interface StoredLayout {
  version: number;
  columns: ColumnLayout;
}

export function serializeLayout(layout: ColumnLayout): string {
  return JSON.stringify({ version: LAYOUT_VERSION, columns: layout } satisfies StoredLayout);
}

/**
 * Merge a saved layout with the default one.
 * - Unknown columns and unknown/duplicate card ids are dropped.
 * - Cards missing from the saved layout are inserted into their default column,
 *   after the card that precedes them by default (or at the start).
 * - Any unparseable input falls back to the defaults.
 */
export function resolveLayout(defaults: ColumnLayout, saved: unknown): ColumnLayout {
  const cols = Object.keys(defaults);
  const known = new Set(cols.flatMap((c) => defaults[c]));
  const out: ColumnLayout = Object.fromEntries(cols.map((c) => [c, [] as string[]]));

  let parsed: unknown = saved;
  if (typeof saved === 'string') {
    try {
      parsed = JSON.parse(saved);
    } catch {
      parsed = null;
    }
  }
  const columns =
    parsed && typeof parsed === 'object' && (parsed as StoredLayout).columns && typeof (parsed as StoredLayout).columns === 'object'
      ? (parsed as StoredLayout).columns
      : null;

  const placed = new Set<string>();
  if (columns) {
    for (const c of cols) {
      const list = (columns as Record<string, unknown>)[c];
      if (!Array.isArray(list)) continue;
      for (const id of list) {
        if (typeof id === 'string' && known.has(id) && !placed.has(id)) {
          out[c].push(id);
          placed.add(id);
        }
      }
    }
  }

  // Insert missing cards at a sensible default position
  for (const c of cols) {
    defaults[c].forEach((id, i) => {
      if (placed.has(id)) return;
      const prev = defaults[c].slice(0, i).reverse().find((p) => out[c].includes(p));
      const at = prev ? out[c].indexOf(prev) + 1 : 0;
      out[c].splice(at, 0, id);
      placed.add(id);
    });
  }
  return out;
}

/** Move a card to a column at an index (index counted without the moved card). */
export function moveCard(layout: ColumnLayout, id: string, toCol: string, index: number): ColumnLayout {
  if (!(toCol in layout)) return layout;
  const out: ColumnLayout = Object.fromEntries(Object.entries(layout).map(([c, ids]) => [c, ids.filter((x) => x !== id)]));
  const list = out[toCol];
  list.splice(Math.max(0, Math.min(list.length, index)), 0, id);
  return out;
}

export function layoutsEqual(a: ColumnLayout, b: ColumnLayout): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => (b[k] ?? []).join('|') === a[k].join('|'));
}
