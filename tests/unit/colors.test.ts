import { describe, expect, it } from 'vitest';
import type { Frame } from '../../src/core/film.ts';
import { arrangeColors, moveColor, releaseOrder, setColor } from '../../src/doc/colors.ts';
import { DEFAULT_PALETTE, type PaletteSettings } from '../../src/doc/document.ts';
import { filmPalette } from '../../src/poster/palette.ts';
import { frame } from './support.ts';

const frames: Frame[] = [
  [200, 30, 30],
  [30, 160, 60],
  [30, 60, 190],
  [230, 220, 200],
].map((color, i) => {
  const rgb = color as [number, number, number];
  return frame(i, { average: rgb, palette: [{ rgb, share: 1 }] });
});
const settings = (change: Partial<PaletteSettings> = {}): PaletteSettings => ({
  ...DEFAULT_PALETTE,
  ...change,
});
const shown = (palette: PaletteSettings) => filmPalette(frames, palette);
const hexes = (palette: PaletteSettings) => shown(palette).map(({ hex }) => hex);

describe('colors set by hand', () => {
  it('are changed and released where they are kept, not where they are seen', () => {
    // The film has four colors, so the one in place 7 is seen as number 4 or 5.
    const palette = settings({ fixed: [null, null, null, null, null, null, '#ff00ff'] });
    const last = shown(palette).at(-1);
    expect(last).toMatchObject({ hex: '#ff00ff', at: 6, isFixed: true });
    expect(shown(palette).length).toBeLessThan(7);
    const changed = { ...palette, ...setColor(palette, last?.at ?? 0, '#00ffff') };
    expect(shown(changed).filter(({ isFixed }) => isFixed)).toHaveLength(1);
    expect(hexes(changed).at(-1)).toBe('#00ffff');
    const released = { ...palette, ...setColor(palette, last?.at ?? 0, null) };
    expect(released.fixed).toEqual([]);
    expect(shown(released).every(({ isFixed }) => !isFixed)).toBe(true);
  });

  it('are not joined by the same color of the film', () => {
    const palette = settings();
    const before = shown(palette);
    expect(before).toHaveLength(4);
    before.forEach(({ at, hex }) => {
      const kept = shown({ ...palette, ...setColor(palette, at, hex) });
      expect(kept.map((color) => color.hex)).toEqual(before.map((color) => color.hex));
    });
  });

  it('are also not joined by it when the tone of the palette is changed', () => {
    const palette = settings({ lightness: 0.12, saturation: 0.7 });
    const [first] = shown(palette);
    const kept = shown({ ...palette, ...setColor(palette, 0, first?.hex ?? '') });
    expect(kept).toHaveLength(4);
  });
});

describe('an order of one’s own', () => {
  const locked = settings(setColor(settings(), 1, '#ff00ff'));
  const moved = { ...locked, ...moveColor(shown(locked), 0, 2) };

  it('moves a color as far as wanted', () => {
    const [a, b, c, ...rest] = hexes(locked);
    expect(hexes(moved)).toEqual([b, c, a, ...rest]);
    const back = { ...moved, ...moveColor(shown(moved), 2, 0) };
    expect(hexes(back)).toEqual(hexes(locked));
  });

  it('ends with another order, without what was set by hand', () => {
    const sorted = { ...moved, order: 'light', ...releaseOrder(moved) } as PaletteSettings;
    expect(shown(sorted).filter(({ isFixed }) => isFixed)).toMatchObject([{ hex: '#ff00ff' }]);
    const film = shown(sorted).filter(({ isFixed }) => !isFixed);
    expect(film.map(({ lab }) => lab[0])).toEqual(
      film.map(({ lab }) => lab[0]).toSorted((p, q) => q - p),
    );
    const free = settings(arrangeColors(shown(settings())));
    expect(releaseOrder(free)).toEqual({ fixed: [], arranged: [] });
  });

  it('leaves the tone to the palette, except for colors set by hand', () => {
    const darker = shown({ ...moved, lightness: -0.15 });
    shown(moved).forEach((color, i) => {
      const next = darker[i];
      if (color.isFixed) expect(next?.hex).toBe(color.hex);
      else expect(next?.lab[0]).toBeLessThan(color.lab[0]);
      expect(next?.raw).toBe(color.raw);
    });
  });
});
