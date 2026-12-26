import type { PaletteSettings } from './document.ts';

/** A color of the palette on screen, as far as changing the palette needs it. */
export interface ShownColor {
  /** The place in `fixed` that decides about it. */
  at: number;
  hex: string;
  /** The same without the tone that is set for the whole palette. */
  raw: string;
  isFixed: boolean;
}
type Places = Pick<PaletteSettings, 'fixed' | 'arranged'>;

/** Nothing is left over from places at the end that the film decides anyway. */
function tidy(fixed: readonly (string | null)[]): (string | null)[] {
  const next = [...fixed];
  while (next.length > 0 && next.at(-1) === null) next.pop();
  return next;
}

/** Sets the color at a place by hand. `null` leaves it to the film again. */
export function setColor({ fixed, arranged }: Places, at: number, hex: string | null): Places {
  const next = Array.from({ length: Math.max(fixed.length, at + 1) }, (_, i) => fixed[i] ?? null);
  next[at] = hex;
  return { fixed: tidy(next), arranged: arranged.filter((place) => place !== at) };
}

/**
 * Keeps every color where it is on screen, for an order of one's own. Those that were not set by
 * hand are remembered as `arranged`, so another order can let go of them.
 */
export const arrangeColors = (colors: readonly ShownColor[]): Partial<PaletteSettings> => ({
  order: 'custom',
  fixed: colors.map(({ isFixed, hex, raw }) => (isFixed ? hex : raw)),
  arranged: colors.flatMap(({ isFixed }, i) => (isFixed ? [] : [i])),
});

/** Without what was set for the colors of one film, for another film or for a preset. */
export const withoutOwnColors = (palette: PaletteSettings): PaletteSettings => ({
  ...palette,
  ...{ fixed: [], arranged: [] },
  order: palette.order === 'custom' ? 'light' : palette.order,
});

export function moveColor(colors: readonly ShownColor[], from: number, to: number) {
  const next = [...colors];
  next.splice(to, 0, ...next.splice(from, 1));
  return arrangeColors(next);
}

/** Takes a color out and keeps the others, which would otherwise be found anew for one place less. */
export const removeColor = (colors: readonly ShownColor[], at: number) => ({
  ...arrangeColors(colors.filter((_, i) => i !== at)),
  size: Math.max(2, colors.length - 1),
});

/** Colors that a palette can have. */
export const MAX_COLORS = 16;

/** Adds a color by hand at the end, and keeps the others. */
export function addColor(colors: readonly ShownColor[], hex: string) {
  const own: ShownColor = { at: colors.length, hex, raw: hex, isFixed: true };
  return { ...arrangeColors([...colors, own]), size: colors.length + 1 };
}

/** Gives back to the film what only the order kept. Colors that were set by hand stay. */
export const releaseOrder = ({ fixed, arranged }: Places): Places => ({
  fixed: arranged.length > 0 ? tidy(fixed.map((c, i) => (arranged.includes(i) ? null : c))) : fixed,
  arranged: [],
});
