import { describe, expect, it } from 'vitest';
import {
  filterFonts,
  foundriesOf,
  groupFonts,
  isVariable,
  NO_FILTER,
  NO_MARKS,
  readMarks,
  withFavorite,
  withRecent,
} from '../../src/state/fontmarks.ts';
import { BUNDLED } from '../../src/state/fonts.ts';

const CLASSES = [...new Set(BUNDLED.map((family) => family.class))].map(
  (kind) => [kind, kind] as const,
);
const some = BUNDLED.slice(0, 7).map(({ slug }) => slug) as [string, string, ...string[]];

describe('marked fonts', () => {
  it('keep the last few that were used, the newest first and each once', () => {
    const marks = [...some, some[1]].reduce(withRecent, NO_MARKS);
    expect(marks.recent).toHaveLength(5);
    expect(marks.recent[0]).toBe(some[1]);
    expect(new Set(marks.recent).size).toBe(5);
  });

  it('can be favorites, and stop being so', () => {
    const marks = withFavorite(withFavorite(NO_MARKS, 'a', true), 'a', true);
    expect(marks.favorites).toEqual(['a']);
    expect(withFavorite(marks, 'a', false).favorites).toEqual([]);
  });

  it('are read from the store without anything that is damaged', () => {
    expect(readMarks(undefined)).toEqual(NO_MARKS);
    expect(readMarks('x')).toEqual(NO_MARKS);
    expect(readMarks({ favorites: ['a', 1, 'a', null], recent: 'b' })).toEqual({
      favorites: ['a'],
      recent: [],
    });
  });
});

describe('the font list', () => {
  it('has every font once, with favorites and recent ones on top', () => {
    const marks = { favorites: [some[0], 'gone'], recent: [some[1], some[0]] };
    const groups = groupFonts(BUNDLED, marks, CLASSES);
    expect(groups.slice(0, 2).map(({ title, fonts }) => [title, fonts.map((f) => f.slug)])).toEqual(
      [
        ['Favorites', [some[0]]],
        ['Recently used', [some[1]]],
      ],
    );
    const slugs = groups.flatMap(({ fonts }) => fonts.map(({ slug }) => slug));
    expect(slugs).toHaveLength(BUNDLED.length);
    expect(new Set(slugs).size).toBe(BUNDLED.length);
  });

  it('can show only one foundry, variable fonts or favorites', () => {
    const [foundry] = foundriesOf(BUNDLED);
    if (!foundry) throw new Error('No foundries.');
    const of = (change: object, marks = NO_MARKS) =>
      filterFonts(BUNDLED, { ...NO_FILTER, ...change }, marks);
    expect(of({})).toHaveLength(BUNDLED.length);
    expect(of({ foundry: foundry.name })).toHaveLength(foundry.count);
    const variable = of({ isVariable: true });
    expect(variable.length).toBeGreaterThan(0);
    expect(variable.length).toBeLessThan(BUNDLED.length);
    expect(variable.every(isVariable)).toBe(true);
    expect(of({ isFavorite: true })).toEqual([]);
    const marks = withFavorite(NO_MARKS, some[0], true);
    expect(of({ isFavorite: true }, marks).map(({ slug }) => slug)).toEqual([some[0]]);
  });

  it('counts the fonts of every foundry', () => {
    const total = foundriesOf(BUNDLED).reduce((sum, { count }) => sum + count, 0);
    expect(total).toBe(BUNDLED.filter(({ foundry }) => foundry).length);
  });
});
