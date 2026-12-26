import type { PosterDoc } from '../doc/document.ts';
import { compose, type Film } from '../poster/compose.ts';
import type { TypeBook } from '../type/library.ts';

/** Which settings of color can be seen in an artwork. */
export interface ColorUse {
  /** The colors of the palette, one by one. */
  palette: boolean;
  /** Lightness, contrast and saturation. */
  tone: boolean;
}

/** Finds out by drawing the artwork with other colors, so that nothing has to be kept in step. */
export function colorUse(doc: PosterDoc, film: Film, book: TypeBook): ColorUse {
  // Some artworks are made of the title. The other texts have nothing to do with it.
  const elements = doc.elements.filter(({ id }) => id === 'art' || id === 'title');
  const drawn = (change: Partial<PosterDoc['palette']>) => {
    const palette = { ...doc.palette, ...change };
    const { paper, layers } = compose({ ...doc, elements, palette }, film, book);
    const art = layers.find(({ id }) => id === 'art');
    // The pictures themselves are long, and never change.
    return JSON.stringify([paper, art?.nodes], (key, value) => (key === 'href' ? '' : value));
  };
  const now = drawn({});
  const { size, lightness } = doc.palette;
  return {
    palette: now !== drawn({ order: 'custom', fixed: Array(size).fill('#00ff80'), arranged: [] }),
    tone: now !== drawn({ lightness: lightness > 0 ? -0.2 : 0.2 }),
  };
}
