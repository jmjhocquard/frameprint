import { type CSSProperties, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PosterDoc } from '../doc/document.ts';
import { compose } from '../poster/compose.ts';
import { compositionOf } from '../poster/compositions/index.ts';
import { isDemo, keptOf, samplesOf } from '../state/film.ts';
import { filmOf } from '../state/studio.ts';
import { fonts, studio, useFilm } from './context.ts';
import { drawThumb, queueThumb } from './thumbs.ts';

/**
 * More colors than this cannot be told apart in a small picture. Artworks that show pictures get all
 * samples, because which pictures they choose depends on how many there are.
 */
const MOST = 60;

/**
 * A small picture of what the open film would look like with another design. It is drawn when it
 * comes into view and nothing else is going on.
 */
export function Thumb({ doc, side = 132 }: { doc: PosterDoc; side?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const key = useRef({});
  const film = useFilm();
  // Fonts that are there after a second try are not in the pictures from before it.
  const retries = useSyncExternalStore(fonts.subscribe, () => fonts.getState().retries);
  const [isSeen, setSeen] = useState(false);
  const [isDrawn, setDrawn] = useState(false);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      (all) => all.at(-1)?.isIntersecting && setSeen(true),
      {
        rootMargin: '120px',
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn again after a retry
  useEffect(() => {
    if (!isSeen || film.expected !== null) return;
    let drop: () => void = () => undefined;
    const draw = async () => {
      await fonts.prepare(doc);
      const { book } = fonts.getState();
      const element = canvas.current;
      const now = filmOf(studio.getState());
      if (!book || !element || now !== film) return;
      const { count } = doc.selection;
      const most = compositionOf(doc.art.composition).usesPictures ? count : MOST;
      const samples = samplesOf(
        film,
        { ...doc.selection, count: Math.min(most, count) },
        doc.edition,
      );
      const used = samples.length > 0 ? samples : film.frames.slice(0, 1);
      const scene = compose(
        doc,
        {
          samples: used,
          kept: keptOf(film, doc.selection),
          duration: film.duration,
          isSynthetic: isDemo(film),
        },
        book,
      );
      await drawThumb(element, scene, side * Math.min(2, devicePixelRatio));
      setDrawn(true);
    };
    // A setting that is being dragged changes many times a second.
    const timer = setTimeout(() => {
      drop = queueThumb(key.current, draw);
    }, 250);
    return () => {
      clearTimeout(timer);
      drop();
    };
  }, [doc, film, isSeen, side, retries]);

  const { width, height } = doc.format;
  return (
    <canvas
      ref={canvas}
      className="thumb"
      data-drawn={isDrawn || undefined}
      style={{ aspectRatio: `${width} / ${height}`, '--ratio': width / height } as CSSProperties}
    />
  );
}
