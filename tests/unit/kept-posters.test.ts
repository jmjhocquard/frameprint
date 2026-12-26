import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
import { defaultDoc, type PosterDoc } from '../../src/doc/document.ts';
import { applyParts, type PresetParts, partsOf, readPresetFile } from '../../src/doc/presets.ts';
import { readDoc } from '../../src/doc/validate.ts';
import { compose } from '../../src/poster/compose.ts';
import { sceneToSvg } from '../../src/poster/svg.ts';
import type { TypeBook } from '../../src/type/library.ts';
import { film, testBook } from './support.ts';

/**
 * Posters that were saved with version 2.0.0, and what that version drew for them. A poster that
 * somebody has kept must not change with an update, so this file is never written again. To draw
 * something in another way, add a parameter or an artwork, and leave the saved ones as they are.
 */
interface Kept {
  base: Record<string, unknown>;
  posters: { name: string; change: Record<string, unknown>; drawn: string }[];
}
const FILE = new URL('../fixtures/posters-2.0.0.json', import.meta.url);
const kept: Kept = JSON.parse(await readFile(FILE, 'utf8'));

let book: TypeBook;
beforeAll(async () => {
  book = await testBook();
});

const hashOf = (doc: PosterDoc) => {
  const scene = compose(doc, film(72), book);
  return createHash('sha256')
    .update(sceneToSvg(scene, { title: 'Kept' }))
    .digest('hex')
    .slice(0, 16);
};
const drawn = ({ change }: Kept['posters'][number]) => hashOf(readDoc({ ...kept.base, ...change }));

describe('posters saved with version 2.0.0', () => {
  it('covers every artwork, layout and look of that version', () => {
    const count = (kind: string) => kept.posters.filter(({ name }) => name.startsWith(kind)).length;
    expect([count('artwork'), count('layout'), count('look')]).toEqual([33, 9, 16]);
  });

  it.each(kept.posters)('$name looks as it did', (poster) => {
    expect(drawn(poster)).toBe(poster.drawn);
  });
});

/** Settings that somebody has kept as a preset of their own, and what version 2.0.0 drew with them. */
const PRESETS: [composition: string, params: Record<string, string | number>, drawn: string][] = [
  ['hero', { strip: 0.08 }, '70d7ea67bbf10e01'],
  ['slit', { axis: 'y' }, 'd7c6554fcb6bc867'],
  ['dots', { columns: 24 }, '18bf9c1d923884f0'],
  ['pleats', { folds: 9 }, 'f39ab2df19ca9182'],
  ['portholes', { rim: 0.2 }, '622e5a2fe83e3fbb'],
  ['constellation', { size: 2 }, '787211eddf8ffa3a'],
  ['lettering', { fill: 'pictures' }, '7c68f80085876f42'],
];

describe('presets kept with version 2.0.0', () => {
  it.each(PRESETS)('%s with %j looks as it did', (composition, params, drawn) => {
    const { edition: _, ...parts } = partsOf(readDoc(kept.base));
    const preset = {
      name: 'Mine',
      parts: { ...parts, art: { ...parts.art, composition, params } },
    };
    const file = { type: 'frameprint-presets', version: 1, presets: [preset] };
    const [read] = readPresetFile(JSON.stringify(file));
    const { fields } = readDoc(kept.base);
    const fresh = { ...defaultDoc(), format: readDoc(kept.base).format, fields };
    expect(hashOf(applyParts(fresh, read?.parts as PresetParts))).toBe(drawn);
  });
});
