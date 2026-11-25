import type { TubeSection } from './model';

export interface TubePreset {
  id: string;
  label: string;
  vowel: 'a' | 'i' | 'u';
  group: 'four-tube' | 'fant-1970';
  description: string;
  sections: TubeSection[];
}

function zipSections(lengths: number[], areas: number[]): TubeSection[] {
  return lengths.map((length, idx) => ({ length, area: areas[idx] }));
}

/**
 * Four-tube configurations (lengths [2, 6, 6, 2] cm, lips -> glottis)
 * from Zhang et al. (2024) Table 1 / Beskow tuben README.
 * Note: Table 1 in the paper visually repeats the 3rd area column;
 * the actual four-tube configurations for [2, 6, 6, 2] cm are 4 values each.
 */
export const FOUR_TUBE_PRESETS: Record<'a' | 'i' | 'u', TubePreset> = {
  a: {
    id: '4tube-a',
    label: '/a/ (4-tube)',
    vowel: 'a',
    group: 'four-tube',
    description: 'Four-tube [a] (Table 1 / README): L=[2,6,6,2] cm, A=[2.0,5.0,0.2,2.0] cm² (lips → glottis)',
    sections: zipSections([2, 6, 6, 2], [2.0, 5.0, 0.2, 2.0])
  },
  i: {
    id: '4tube-i',
    label: '/i/ (4-tube)',
    vowel: 'i',
    group: 'four-tube',
    description: 'Four-tube [i] (Table 1 / README): L=[2,6,6,2] cm, A=[2.0,0.2,5.0,2.0] cm² (lips → glottis)',
    sections: zipSections([2, 6, 6, 2], [2.0, 0.2, 5.0, 2.0])
  },
  u: {
    id: '4tube-u',
    label: '/u/ (4-tube)',
    vowel: 'u',
    group: 'four-tube',
    description: 'Four-tube [u] (Table 1 / README): L=[2,6,6,2] cm, A=[0.1,5.0,1.0,2.0] cm² (lips → glottis)',
    sections: zipSections([2, 6, 6, 2], [0.1, 5.0, 1.0, 2.0])
  }
};

/**
 * Detailed Russian-articulation configurations from Fant (1970)
 * as shipped in the original TubeN GUI example buttons (lips -> glottis).
 */
export const FANT_1970_PRESETS: Record<'a' | 'i' | 'u', TubePreset> = {
  a: {
    id: 'fant-a',
    label: '/a/ (Fant 1970)',
    vowel: 'a',
    group: 'fant-1970',
    description: 'Fant (1970) 22-section [a] (17.5 cm, lips → glottis)',
    sections: zipSections(
      [1.5, 0.5, 3.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      [5, 6.5, 8, 6.5, 5, 4, 3.2, 1.6, 2.6, 2, 1.6, 1.3, 1, 0.65, 1, 1.6, 2.6, 4, 1, 1.3, 1.6, 2.6]
    )
  },
  i: {
    id: 'fant-i',
    label: '/i/ (Fant 1970)',
    vowel: 'i',
    group: 'fant-1970',
    description: 'Fant (1970) 16-section [i] (16.0 cm, lips → glottis, Paper Fig. 1 & 3)',
    sections: zipSections(
      [1, 0.5, 0.5, 0.5, 0.5, 3, 0.5, 0.5, 0.5, 0.5, 1, 4, 1, 1, 0.5, 0.5],
      [4, 3.2, 1.6, 1.3, 1, 0.65, 1.3, 2.6, 4, 6.5, 8, 10.5, 8, 2, 2.6, 3.2]
    )
  },
  u: {
    id: 'fant-u',
    label: '/u/ (Fant 1970)',
    vowel: 'u',
    group: 'fant-1970',
    description: 'Fant (1970) 26-section [u] (19.5 cm, lips → glottis)',
    sections: zipSections(
      [1, 1, 0.5, 0.5, 0.5, 2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.5, 0.5, 0.5, 0.5, 0.5, 1.5, 0.5, 0.5, 0.5, 0.5, 1, 1.5, 1, 1],
      [0.65, 0.32, 2, 5, 10.5, 13, 10.5, 8, 6.5, 5, 3.2, 2.6, 2, 1.6, 1.3, 2, 1.6, 1, 1.3, 1.6, 3.2, 5, 8, 10.5, 2, 2.6]
    )
  }
};

export const TABLE2_TARGETS = {
  a: { fant1969: [600, 925, 2540], tubenPaper: [592, 960, 2817] },
  i: { fant1969: [255, 2190, 3150], tubenPaper: [256, 2199, 2986] },
  u: { fant1969: [290, 595, 2330], tubenPaper: [276, 668, 2629] }
} as const;
