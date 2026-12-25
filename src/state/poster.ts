import type { Frame } from '../core/film.ts';
import type { PosterDoc } from '../doc/document.ts';
import { type Composed, compose, type Film } from '../poster/compose.ts';
import type { TypeBook } from '../type/library.ts';
import { type FilmScan, isDemo, samplesOf } from './film.ts';

/** The poster as it is now, with the samples it is made of. */
export interface Poster {
  scene: Composed;
  samples: readonly (Frame | null)[];
  /** The selection leaves no moment to draw, so this is the poster from before. */
  isEmpty: boolean;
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
    samples: (Frame | null)[];
  } | null = null;

  const samplesFor = (film: FilmScan, { selection }: PosterDoc) => {
    if (chosen?.film !== film || chosen.selection !== selection) {
      chosen = { film, selection, samples: samplesOf(film, selection) };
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
      duration: film.duration,
      isSynthetic: isDemo(film),
    };
    const poster = { scene: compose(doc, used, book), samples: used.samples, isEmpty };
    last = { doc, film, book, poster };
    return poster;
  };
}
export type Composer = ReturnType<typeof createComposer>;
