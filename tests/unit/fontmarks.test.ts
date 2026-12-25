import { describe, expect, it } from 'vitest';
import {
  filterFonts,
  foundriesOf,
  groupFonts,
  isVariable,
  matchesWords,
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

describe('searching fonts', () => {
  it('finds words in any order, by their beginning', () => {
    expect(matchesWords('Syne Velvetyne Display', 'velvetyne display')).toBe(true);
    expect(matchesWords('Syne Velvetyne Display', 'display syn')).toBe(true);
    expect(matchesWords('Syne Velvetyne Display', 'display mono')).toBe(false);
    expect(matchesWords('Façade Semi-Condensed', 'facade condensed ')).toBe(true);
    expect(matchesWords('Anything', '')).toBe(true);
  });
  it('tells serifs from sans serifs', () => {
    expect(matchesWords('Newsreader Serif', 'serif')).toBe(true);
    expect(matchesWords('Archivo Sans serif', 'serif')).toBe(false);
    expect(matchesWords('Archivo Sans serif', 'sans')).toBe(true);
    expect(matchesWords('Archivo Sans serif', 'sans serif')).toBe(true);
  });
  it('can be left to one kind', () => {
    const serifs = filterFonts(BUNDLED, { ...NO_FILTER, kind: 'serif' }, NO_MARKS);
    expect(serifs.length).toBeGreaterThan(0);
    expect(serifs.every((family) => family.class === 'serif')).toBe(true);
  });
});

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
