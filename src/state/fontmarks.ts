import type { FontFamily } from '../type/library.ts';

/** What the user has marked in the font list. Fonts are named by their slug. */
export interface FontMarks {
  favorites: readonly string[];
  /** The last ones that were chosen, the newest first. */
  recent: readonly string[];
}
export const NO_MARKS: FontMarks = { favorites: [], recent: [] };
const MAX_RECENT = 5;
/** Far more than there are fonts, so only a damaged list is cut. */
const MAX_FAVORITES = 500;

/** Reads what was stored. Whatever is not a list of names is left out. */
export function readMarks(value: unknown): FontMarks {
  const names = (list: unknown, most: number) =>
    Array.isArray(list)
      ? [...new Set(list.filter((name) => typeof name === 'string'))].slice(0, most)
      : [];
  const { favorites, recent } = (value ?? {}) as Record<string, unknown>;
  return { favorites: names(favorites, MAX_FAVORITES), recent: names(recent, MAX_RECENT) };
}

export const withRecent = (marks: FontMarks, slug: string): FontMarks => ({
  ...marks,
  recent: [slug, ...marks.recent.filter((name) => name !== slug)].slice(0, MAX_RECENT),
});

export const withFavorite = (marks: FontMarks, slug: string, isOne: boolean): FontMarks => {
  const others = marks.favorites.filter((name) => name !== slug);
  return { ...marks, favorites: isOne ? [...others, slug] : others };
};

export interface FontFilter {
  /** `null` for all of them, as with the foundry. */
  kind: string | null;
  foundry: string | null;
  isVariable: boolean;
  isFavorite: boolean;
}
export const NO_FILTER: FontFilter = {
  ...{ kind: null, foundry: null, isVariable: false, isFavorite: false },
};

export const isVariable = (family: FontFamily): boolean =>
  family.files.some(({ axes }) => axes.length > 0);

export function filterFonts(
  families: readonly FontFamily[],
  { kind, foundry, isVariable: onlyVariable, isFavorite }: FontFilter,
  marks: FontMarks,
): FontFamily[] {
  return families.filter(
    (family) =>
      (kind === null || family.class === kind) &&
      (foundry === null || family.foundry === foundry) &&
      (!onlyVariable || isVariable(family)) &&
      (!isFavorite || marks.favorites.includes(family.slug)),
  );
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    // One word, or every font without serifs would be found by `serif`.
    .replace(/sans[\s-]+serif/g, 'sansserif');

/** Whether each word of a search begins a word of the text, in whatever order. */
export function matchesWords(text: string, search: string): boolean {
  const words = plain(text).split(/[\s-]+/);
  return plain(search)
    .split(/[\s-]+/)
    .every((wanted) => words.some((word) => word.startsWith(wanted)));
}

/** Foundries by name, with the number of their fonts. */
export function foundriesOf(families: readonly FontFamily[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { foundry } of families) {
    if (foundry) counts.set(foundry, (counts.get(foundry) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en'));
}

export interface FontGroup {
  title: string;
  fonts: FontFamily[];
}

/** The list in groups: favorites, what was used last, then every class. Each font is there once. */
export function groupFonts(
  families: readonly FontFamily[],
  marks: FontMarks,
  classes: readonly (readonly [id: string, title: string])[],
): FontGroup[] {
  const left = new Map(families.map((family) => [family.slug, family]));
  const take = (slugs: readonly string[]) =>
    slugs.flatMap((slug) => {
      const family = left.get(slug);
      left.delete(slug);
      return family ? [family] : [];
    });
  const byName = (fonts: FontFamily[]) =>
    fonts.sort((a, b) => a.family.localeCompare(b.family, 'en'));
  const groups = [
    { title: 'Favorites', fonts: byName(take(marks.favorites)) },
    { title: 'Recently used', fonts: take(marks.recent) },
  ];
  for (const [kind, title] of classes) {
    const fonts = [...left.values()].filter((family) => family.class === kind);
    groups.push({ title, fonts: byName(fonts) });
  }
  return groups.filter(({ fonts }) => fonts.length > 0);
}
