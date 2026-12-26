import type { Selection } from '../core/selection.ts';
import type { PosterDoc, Voice } from './document.ts';

/**
 * What version 2.0 gave to a new poster. Documents older than that are made from these values, so
 * that a later change of what is usual does not reach posters that somebody has kept.
 */
const voice = {
  ...{ weight: 400, italic: false, axes: {}, tracking: 0, leading: 1, case: 'as-typed' },
} satisfies Omit<Voice, 'font'>;

export const FIRST_SELECTION: Selection = {
  ...{ mode: 'even', count: 72, from: null, to: null },
  ...{ skipDark: false, skipFlat: false, skipRepeats: false, skipCredits: false, least: 0 },
  ...{ excluded: [], included: [], replaced: [], order: null },
};

export const FIRST_DESIGN: Pick<PosterDoc, 'edition' | 'palette' | 'layout' | 'type'> = {
  edition: 1,
  palette: {
    ...{ size: 8, hueWeight: 2.5, lightWeight: 0, lightness: 0, saturation: 1, contrast: 1 },
    ...{ merge: 0.045, skipDark: false, skipLight: false, order: 'light', snap: false },
    ...{ fixed: [], arranged: [], variant: 0 },
  },
  layout: {
    ...{ scheme: 'foot', margin: 0.05, gap: 0.04, artShare: 0.8, fullBleed: true, labels: true },
    facts: 'full',
  },
  type: {
    display: { ...voice, font: 'archivo', weight: 700, tracking: -10, leading: 0.98 },
    text: { ...voice, font: 'archivo', axes: { wdth: 88 }, leading: 1.28 },
  },
};
