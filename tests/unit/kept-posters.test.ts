import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, it } from 'vitest';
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

const drawn = ({ change }: Kept['posters'][number]) => {
  const scene = compose(readDoc({ ...kept.base, ...change }), film(72), book);
  return createHash('sha256')
    .update(sceneToSvg(scene, { title: 'Kept' }))
    .digest('hex')
    .slice(0, 16);
};

describe('posters saved with version 2.0.0', () => {
  it('covers every artwork, layout and look of that version', () => {
    const count = (kind: string) => kept.posters.filter(({ name }) => name.startsWith(kind)).length;
    expect([count('artwork'), count('layout'), count('look')]).toEqual([33, 9, 16]);
  });

  it.each(kept.posters)('$name looks as it did', (poster) => {
    expect(drawn(poster)).toBe(poster.drawn);
  });
});
