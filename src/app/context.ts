import { useRef, useSyncExternalStore } from 'react';
import type { Frame } from '../core/film.ts';
import { isDark } from '../core/scan.ts';
import { browserTools, FontLibrary, type FontState } from '../state/fonts.ts';
import { createComposer, type Poster } from '../state/poster.ts';
import { Keeper } from '../state/projects.ts';
import { browserReader } from '../state/reader.ts';
import { designOf, docOf, filmOf, Studio, type StudioState } from '../state/studio.ts';
import { drawThumb } from './thumbs.ts';

/** The app has one of each. They live as long as the page, outside of React. */
export const studio = new Studio(browserReader);
export const fonts = new FontLibrary(browserTools);

/** Joins the studio and the fonts into the poster on screen. */
class PosterView {
  private readonly composer = createComposer();
  private last: Poster | null = null;
  private readonly listeners = new Set<() => void>();
  private prepared: unknown = null;
  /** What the last poster shows, once all of its fonts are there. */
  private settled: { doc: unknown; film: unknown } | null = null;

  constructor() {
    const change = () => {
      this.prepare();
      for (const listener of this.listeners) listener();
    };
    studio.subscribe(change);
    fonts.subscribe(change);
  }

  /** Asks for the fonts of a new document. They come later, and with them a new poster. */
  private prepare() {
    const doc = docOf(studio.getState());
    const { families } = fonts.getState();
    if (this.prepared === doc || !families) return;
    this.prepared = doc;
    void fonts.prepare(doc);
  }

  /** `null` until the first font has arrived. */
  get = (): Poster | null => {
    const { doc } = designOf(studio.getState());
    const film = filmOf(studio.getState());
    const { book } = fonts.getState();
    if (!book) return null;
    const isReady = fonts.isReady(doc);
    if (!isReady) this.settled = null;
    // Fonts that only the pickers and small pictures need do not change this poster.
    else if (this.settled?.doc === doc && this.settled.film === film) return this.last;
    // The old poster stays while a font is on its way, instead of a flash of another one.
    if (isReady || !this.last) this.last = this.composer(doc, film, book);
    if (isReady) this.settled = { doc, film };
    return this.last;
  };
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    this.prepare();
    return () => this.listeners.delete(listener);
  };
}
export const poster = new PosterView();

/** A small picture of the open poster, for the list of projects. */
async function thumbOfPoster(): Promise<string> {
  const current = poster.get();
  if (!current) return '';
  const canvas = document.createElement('canvas');
  await drawThumb(canvas, current.scene, 240);
  return canvas.toDataURL('image/jpeg', 0.8);
}
export const keeper = new Keeper(studio, thumbOfPoster);

/** Everything that changes until the pointer is let go is one step for undo. */
export function holdWhilePressed() {
  studio.hold();
  const end = () => {
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    // After the control itself has heard of it, and made its last change.
    setTimeout(studio.settle);
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** Reads a part of the state. Lists and objects made anew are taken as equal if their parts are. */
export function useStudio<T>(pick: (state: StudioState) => T): T {
  const last = useRef<{ value: T } | null>(null);
  const read = () => {
    const value = pick(studio.getState());
    if (last.current && isSame(last.current.value, value)) return last.current.value;
    last.current = { value };
    return value;
  };
  return useSyncExternalStore(studio.subscribe, read);
}
function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

export const useDoc = () => useStudio(docOf);
export const useFilm = () => useStudio(filmOf);
export const useFonts = (): FontState => useSyncExternalStore(fonts.subscribe, fonts.getState);
export const usePoster = (): Poster | null => useSyncExternalStore(poster.subscribe, poster.get);

/**
 * The frame that is being looked at: the marked one, or else the middle of the film, or the picture
 * on the poster that is nearest to it.
 */
export function markedFrame(state: StudioState): Frame | undefined {
  const { frames } = filmOf(state);
  const { marked } = state;
  if (marked === null) {
    // Films begin with black, which says nothing about how the reading goes.
    if (filmOf(state).expected !== null) return frames.find((f) => !isDark(f)) ?? frames[0];
    const middle = Math.floor(frames.length / 2);
    const pictures = poster.get()?.pictures;
    const shown = [...frames.keys()].filter((i) => pictures?.has((frames[i] as Frame).time));
    const [first = middle, ...rest] = shown;
    const isNearer = (i: number, than: number) => Math.abs(i - middle) < Math.abs(than - middle);
    return frames[rest.reduce((best, i) => (isNearer(i, best) ? i : best), first)];
  }
  return frames.reduce<Frame | undefined>(
    (best, frame) =>
      !best || Math.abs(frame.time - marked) < Math.abs(best.time - marked) ? frame : best,
    undefined,
  );
}
