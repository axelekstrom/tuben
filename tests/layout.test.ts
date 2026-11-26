import { describe, expect, it } from 'vitest';
import { layoutsEqual, moveCard, resolveLayout, serializeLayout } from '../src/ui/layoutState';

const DEFAULTS = {
  left: ['tube-editor', 'examples', 'synthesis'],
  center: ['schematic', 'transfer', 'voice-source'],
  right: ['info', 'sections']
};

describe('Layout persistence', () => {
  it('returns defaults for missing / corrupt saved data', () => {
    expect(resolveLayout(DEFAULTS, null)).toEqual(DEFAULTS);
    expect(resolveLayout(DEFAULTS, '{not json')).toEqual(DEFAULTS);
    expect(resolveLayout(DEFAULTS, '{"columns": 5}')).toEqual(DEFAULTS);
  });

  it('round-trips a moved layout through serialize/resolve', () => {
    const moved = moveCard(DEFAULTS, 'voice-source', 'left', 0);
    expect(moved.left).toEqual(['voice-source', 'tube-editor', 'examples', 'synthesis']);
    expect(moved.center).toEqual(['schematic', 'transfer']);
    const restored = resolveLayout(DEFAULTS, serializeLayout(moved));
    expect(restored).toEqual(moved);
    expect(layoutsEqual(restored, DEFAULTS)).toBe(false);
  });

  it('reorders within a column', () => {
    const m = moveCard(DEFAULTS, 'schematic', 'center', 2);
    expect(m.center).toEqual(['transfer', 'voice-source', 'schematic']);
  });

  it('drops unknown ids, duplicates and unknown columns', () => {
    const saved = JSON.stringify({
      version: 1,
      columns: {
        left: ['ghost', 'sections', 'sections', 'tube-editor'],
        center: ['transfer', 'schematic', 'voice-source', 'examples', 'synthesis'],
        right: ['info'],
        bogus: ['old-card']
      }
    });
    const r = resolveLayout(DEFAULTS, saved);
    expect(r).toEqual({
      left: ['sections', 'tube-editor'],
      center: ['transfer', 'schematic', 'voice-source', 'examples', 'synthesis'],
      right: ['info']
    });
    expect(Object.keys(r)).toEqual(['left', 'center', 'right']);
  });

  it('re-inserts cards missing from the saved layout at their default spot', () => {
    // e.g. a layout saved before the "voice-source" and "sections" cards existed
    const saved = { version: 1, columns: { left: ['examples', 'tube-editor', 'synthesis'], center: ['transfer', 'schematic'], right: ['info'] } };
    const r = resolveLayout(DEFAULTS, saved);
    expect(r.center).toEqual(['transfer', 'voice-source', 'schematic']);
    expect(r.right).toEqual(['info', 'sections']);
    expect(r.left).toEqual(['examples', 'tube-editor', 'synthesis']);
    const all = Object.values(r).flat().sort();
    expect(all).toEqual(Object.values(DEFAULTS).flat().sort());
  });

  it('ignores moves to unknown columns', () => {
    expect(moveCard(DEFAULTS, 'info', 'nowhere', 0)).toBe(DEFAULTS);
  });
});
