import type { TubeSection } from '../acoustics/model';
import { normalizeContour } from '../acoustics/contour';
import { DEFAULT_SYNTH_SETTINGS, DURATION_MAX, DURATION_MIN, type SynthSettings } from '../acoustics/synth';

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
    '# TubeN Online vocal tract sequence (lips -> glottis)',
    '# Each line: length_cm  area_cm2'
  ];
  const body = sections.map(
    (s) => `${Number(s.length.toFixed(4))} ${Number(s.area.toFixed(4))}`
  );
  return [...header, ...body, ''].join('\n');
}

/**
 * Synthesis settings are stored on a comment line beginning "#@synth " followed
 * by JSON. Because it is a "#" comment, older TubeN builds simply ignore it,
 * and files without it load with default settings (backward compatible both ways).
 */
const SYNTH_TAG = '#@synth ';

export interface TubeFile {
  sections: TubeSection[];
  synth: SynthSettings | null; // null when the file has no synthesis block
}

const num = (v: unknown, def: number, lo: number, hi: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : def;

export function sanitizeSynthSettings(raw: unknown): SynthSettings {
  const d = DEFAULT_SYNTH_SETTINGS;
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  let contour = d.contour.map((p) => ({ ...p }));
  if (Array.isArray(o.f0)) {
    const pts = (o.f0 as unknown[])
      .map((q) => (Array.isArray(q) ? { t: Number(q[0]), hz: Number(q[1]) } : null))
      .filter((q): q is { t: number; hz: number } => !!q && Number.isFinite(q.t) && Number.isFinite(q.hz));
    if (pts.length >= 1) contour = normalizeContour(pts);
  }
  const sr = Number(o.sampleRate);
  return {
    durationSec: num(o.duration, d.durationSec, DURATION_MIN, DURATION_MAX),
    contour,
    shiftSt: num(o.shiftSt, d.shiftSt, -12, 12),
    rd: num(o.rd, d.rd, 0.3, 2.7),
    aspiration: num(o.aspiration, d.aspiration, 0, 1),
    jitter: num(o.jitter, d.jitter, 0, 0.05),
    shimmer: num(o.shimmer, d.shimmer, 0, 0.3),
    sampleRate: [16000, 22050, 44100].includes(sr) ? sr : d.sampleRate
  };
}

export function formatTubeFile(sections: TubeSection[], synth: SynthSettings): string {
  const block = {
    version: 1,
    duration: Number(synth.durationSec.toFixed(3)),
    f0: synth.contour.map((p) => [Number(p.t.toFixed(4)), Number(p.hz.toFixed(2))]),
    shiftSt: synth.shiftSt,
    rd: synth.rd,
    aspiration: synth.aspiration,
    jitter: synth.jitter,
    shimmer: synth.shimmer,
    sampleRate: synth.sampleRate
  };
  const text = formatTubeText(sections);
  const lines = text.split('\n');
  lines.splice(2, 0, '# Synthesis settings (TubeN Online; ignored by older versions):', SYNTH_TAG + JSON.stringify(block));
  return lines.join('\n');
}

export function parseTubeFile(text: string): TubeFile {
  const sections = parseTubeText(text);
  let synth: SynthSettings | null = null;
  for (const line of text.split(/\r?\n/)) {
    const tl = line.trim();
    if (tl.startsWith(SYNTH_TAG.trim())) {
      try {
        synth = sanitizeSynthSettings(JSON.parse(tl.slice(SYNTH_TAG.trim().length).trim()));
      } catch {
        synth = null;
      }
    }
  }
  return { sections, synth };
}
