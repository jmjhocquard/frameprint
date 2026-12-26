import { useEffect, useState } from 'react';
import type { Frame } from '../core/film.ts';
import { filmOf } from '../state/studio.ts';
import { columnsFor } from '../ui/columns.ts';
import { useFilm, useStudio } from './context.ts';

/** As long as the sheet takes to clear, in styles/stage.css. */
const CLEARING = 320;

interface Shown {
  frames: readonly Frame[];
  count: number;
  aspect: number;
  name: string | null;
}

/**
 * A contact sheet that fills while a film is read. A poster needs the whole film, so what could be
 * drawn of it before that would only be a wrong one that keeps changing.
 */
export function ReadingSheet({ width, height }: { width: number; height: number }) {
  const film = useFilm();
  const isImport = useStudio(
    (state) => state.job?.kind === 'import' && filmOf(state).expected !== null,
  );
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    if (isImport && film.expected !== null) {
      const aspect = film.frames[0]?.aspect ?? film.width / film.height;
      setShown({ frames: film.frames, count: film.expected, aspect, name: film.name });
      return;
    }
    const timer = setTimeout(() => setShown(null), CLEARING);
    return () => clearTimeout(timer);
  }, [isImport, film]);
  if (!shown) return null;
  const { frames, count, aspect, name } = shown;
  return (
    <div className="reading-sheet" data-done={!isImport || undefined} aria-hidden="true">
      <div
        className="reading-frames"
        style={{
          gridTemplateColumns: `repeat(${columnsFor(count, aspect, width * 0.92, height * 0.92)}, 1fr)`,
        }}
      >
        {Array.from({ length: count }, (_, i) => {
          const picture = frames[i]?.picture;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: a place on the sheet is nothing else
            <span key={i} style={{ aspectRatio: aspect }}>
              {picture && <img src={picture} alt="" />}
            </span>
          );
        })}
      </div>
      {/* The bar of the job says the same out loud. */}
      {!frames.some(({ picture }) => picture) && (
        <p className="reading-words">
          <strong>{name}</strong>
          <span className="number">Reading the first of {count} frames</span>
        </p>
      )}
    </div>
  );
}
