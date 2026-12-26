import type { Frame } from '../core/film.ts';
import type { Edition, PosterDoc } from '../doc/document.ts';
import { type Composed, compose, type Film } from '../poster/compose.ts';
import type { Node } from '../poster/scene.ts';
import type { TypeBook } from '../type/library.ts';
import { type FilmScan, isDemo, keptOf, samplesOf } from './film.ts';

/** The poster as it is now, with the samples it is made of. */
export interface Poster {
  scene: Composed;
  samples: readonly (Frame | null)[];
  /** The times of the pictures in the artwork, or `null` if it shows only colors. */
  pictures: ReadonlySet<number> | null;
  /** The selection leaves no moment to draw, so this is the poster from before. */
  isEmpty: boolean;
}

function picturesOf({ layers }: Composed): ReadonlySet<number> | null {
  const times = new Set<number>();
  const look = (nodes: readonly Node[]) => {
    for (const node of nodes) {
      if (node.kind === 'image') times.add(node.time);
      else if (node.kind === 'clip') look(node.nodes);
    }
  };
  look(layers.find(({ id }) => id === 'art')?.nodes ?? []);
  return times.size > 0 ? times : null;
}

/**
 * Composes posters and remembers the last one, so that asking again costs nothing. A selection that
 * leaves nothing keeps the last poster on screen, or draws the whole film if there is none yet.
 */
export function createComposer() {
  let last: { doc: PosterDoc; film: FilmScan; book: TypeBook; poster: Poster } | null = null;
  let chosen: {
    film: FilmScan;
    selection: PosterDoc['selection'];
    edition: Edition;
    samples: (Frame | null)[];
  } | null = null;

  const samplesFor = (film: FilmScan, { selection, edition }: PosterDoc) => {
    const isSame = chosen?.film === film && chosen.edition === edition;
    if (!chosen || !isSame || chosen.selection !== selection) {
      chosen = { film, selection, edition, samples: samplesOf(film, selection, edition) };
    }
    return chosen.samples;
  };

  return (doc: PosterDoc, film: FilmScan, book: TypeBook): Poster => {
    if (last?.doc === doc && last.film === film && last.book === book) return last.poster;
    const samples = samplesFor(film, doc);
    const isEmpty = samples.length === 0;
    const known = last?.film === film ? last.poster.samples : film.frames.slice(0, 1);
    const used: Film = {
      samples: isEmpty ? known : samples,
      kept: keptOf(film, doc.selection),
      duration: film.duration,
      isSynthetic: isDemo(film),
    };
    const scene = compose(doc, used, book);
    const poster = { scene, samples: used.samples, pictures: picturesOf(scene), isEmpty };
    last = { doc, film, book, poster };
    return poster;
  };
}
export type Composer = ReturnType<typeof createComposer>;
