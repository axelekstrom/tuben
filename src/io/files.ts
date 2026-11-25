import type { TubeSection } from '../acoustics/model';

/**
 * Parse a tube sequence text file.
 * Supports:
 * 1) Standard "length area" per line (space, tab, or comma separated; # comments ignored)
 * 2) Original TubeN 2-line format: line 1 = comma-separated lengths, line 2 = comma-separated areas
 */
export function parseTubeText(text: string): TubeSection[] {
  const rawLines = text
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.length > 0);

  if (rawLines.length === 0) {
    throw new Error('File contains no tube section data.');
  }

  // Detect original 2-line comma-separated format:
  // e.g. line 0: "2, 6, 6, 2" and line 1: "2.0, 5.0, 0.2, 2.0"
  if (rawLines.length === 2) {
    const tokens0 = rawLines[0].split(/[\s,;]+/).filter(Boolean);
    const tokens1 = rawLines[1].split(/[\s,;]+/).filter(Boolean);
    if (tokens0.length > 2 && tokens0.length === tokens1.length) {
      const lengths = tokens0.map(Number);
      const areas = tokens1.map(Number);
      if (lengths.every((x) => Number.isFinite(x) && x > 0) && areas.every((x) => Number.isFinite(x) && x > 0)) {
        return lengths.map((length, i) => ({ length, area: areas[i] }));
      }
    }
  }

  // Otherwise parse each line as "length area"
  const sections: TubeSection[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const parts = rawLines[i].split(/[\s,;]+/).filter(Boolean);
    if (parts.length !== 2) {
      throw new Error(
        `Line ${i + 1} ("${rawLines[i]}") must have two numbers: length and area (or provide 2 lines of equal-length comma lists).`
      );
    }
    const length = Number(parts[0]);
    const area = Number(parts[1]);
    if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(area) || area <= 0) {
      throw new Error(`Line ${i + 1}: length and area must be positive numbers.`);
    }
    sections.push({ length, area });
  }

  return sections;
}

/**
 * Format tube sections as simple "length area" per line (lips -> glottis).
 */
export function formatTubeText(sections: TubeSection[]): string {
  const header = [
    '# TubeN vocal tract sequence (lips -> glottis)',
    '# Each line: length_cm  area_cm2'
  ];
  const body = sections.map(
    (s) => `${Number(s.length.toFixed(4))} ${Number(s.area.toFixed(4))}`
  );
  return [...header, ...body, ''].join('\n');
}
