import { FILM_DARK, FILM_LIGHT, type Layout, type Method, type RatioId } from '../core/compose.ts';
import { COMPACT } from './useMedia.ts';

export interface Look {
  layout: Layout;
  ratio: RatioId;
  method: Method;
  /** A hex value, or one of the papers mixed from the film. */
  background: string;
}

export const DEFAULT_LOOK: Look = {
  layout: 'strata',
  // An upright poster fills an upright screen.
  ratio: matchMedia(COMPACT).matches ? '3:4' : '4:3',
  method: 'vivid',
  background: '#f4f3ee',
};

export const LAYOUTS: readonly { value: Layout; label: string; description: string }[] = [
  { value: 'strata', label: 'Strata', description: "The film's main colors as layers over time" },
  { value: 'barcode', label: 'Barcode', description: 'One vertical stripe per frame' },
  { value: 'horizon', label: 'Horizon', description: 'Each frame blurred into one column' },
  { value: 'scenes', label: 'Scenes', description: 'Passages as wide as they are long' },
  { value: 'squares', label: 'Squares', description: 'The main colors of each frame, nested' },
  { value: 'rings', label: 'Rings', description: 'One ring per frame, from the center out' },
  { value: 'contact', label: 'Pictures', description: 'A contact sheet of the frames' },
  { value: 'palette', label: 'Palette', description: 'The main colors with their values' },
  { value: 'rows', label: 'Rows', description: 'One horizontal stripe per frame' },
  { value: 'grid', label: 'Grid', description: 'One plain block per frame' },
];

export const layoutOf = (value: Layout) =>
  LAYOUTS.find((layout) => layout.value === value) as (typeof LAYOUTS)[number];

export const RATIOS: readonly RatioId[] = ['2:3', '3:4', '1:1', '4:3', '16:9'];

export const METHODS: readonly { value: Method; label: string; meaning: string }[] = [
  { value: 'average', label: 'Average', meaning: 'All pixels mixed as light, often muted' },
  { value: 'dominant', label: 'Dominant', meaning: 'The largest group of similar pixels' },
  { value: 'vivid', label: 'Vivid', meaning: 'The main color that stands out most' },
];

export const PAPERS: readonly { value: string; label: string }[] = [
  { value: '#f4f3ee', label: 'Stock' },
  { value: '#ffffff', label: 'White' },
  { value: FILM_LIGHT, label: 'Light tint from the film' },
  { value: FILM_DARK, label: 'Dark tint from the film' },
  { value: '#1b1b1c', label: 'Charcoal' },
];
