import { type CSSProperties, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { indexAt, nearestIndex, standFor } from '../core/selection.ts';
import { timeMarks } from '../editor/ruler.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { holdWhilePressed, markedFrame, studio, useDoc, useFilm, useStudio } from './context.ts';
import { type Part, SceneSteps, setLimit, useParts } from './FilmTools.tsx';
import { UseToggle } from './FrameTools.tsx';
import { JobBar } from './Notices.tsx';
import { filmHeight, hoverTime, useAtom } from './ui.ts';

const MAX_ZOOM = 16;

/** Where a moment is on the film, for CSS. */
const at = (time: number, duration: number) => `${((time / duration) * 100).toFixed(3)}%`;

/** One color for every moment, as wide as the time until the next one. */
function bandOf(frames: readonly Frame[], duration: number, colorOf: (frame: Frame) => string) {
  if (frames.length === 0) return 'none';
  const stops = frames.map((frame, i) => {
    const [before, after] = [frames[i - 1], frames[i + 1]];
    const from = before ? (before.time + frame.time) / 2 : 0;
    const to = after ? (after.time + frame.time) / 2 : Math.min(duration, frame.time * 2);
    return `${colorOf(frame)} ${at(from, duration)} ${at(to, duration)}`;
  });
  return `linear-gradient(90deg, ${stops.join(', ')}, transparent 0)`;
}

/** What is known about a moment, in words. */
const PART_WORDS: Record<Part, string> = {
  ...{ picture: 'in the poster', colors: 'only its colors', none: 'not in the poster' },
};

function wordsFor(frame: Frame, part: Part, flags: readonly string[], hex: string) {
  return [formatTime(frame.time), hex.toUpperCase(), PART_WORDS[part], ...flags].join(', ');
}

/**
 * The film with one row above it: what the marked frame is, whether the poster uses it, and the way
 * to the next scene. Everything else about frames is in the panel and beside the poster.
 */
export function Timeline({ isInPanel = false }: { isInPanel?: boolean }) {
  const film = useFilm();
  const doc = useDoc();
  const { seen, partOf } = useParts();
  const frame = useStudio(markedFrame);
  // `Notices` shows the rest there.
  const hasJob = useStudio(({ job }) => job !== null && (!isInPanel || job.kind === 'import'));
  const isReading = film.expected !== null;
  const index = frame ? indexAt(film.frames, frame.time) : -1;
  const trait = film.traits[index];
  const flags = [
    ...(trait?.dark ? ['dark'] : []),
    ...(trait?.fade ? ['fade'] : trait?.flat ? ['one even tone'] : []),
    ...(trait?.repeat ? ['like the one before'] : []),
    ...(trait?.credits ? ['end credits'] : []),
  ];
  const hex = frame && frameHex(frame, doc.art.method);
  const words = frame ? wordsFor(frame, partOf(frame.time), flags, hex as string) : '';
  const [zoom, setZoom] = useState(1);
  return (
    <>
      <div className="film-bar">
        {hasJob ? (
          <JobBar />
        ) : (
          <>
            <span className="chip" style={{ background: hex }} />
            <span className="number moment-words" title={words}>
              {frame && (
                <>
                  {formatTime(frame.time)},{' '}
                  <span className="moment-hex">{hex?.toUpperCase()}, </span>
                  {[PART_WORDS[partOf(frame.time)], ...flags].join(', ')}
                </>
              )}
            </span>
            <UseToggle />
            <SceneSteps time={frame?.time ?? 0} disabled={isReading} />
          </>
        )}
        <div className="toolbar-group push">
          <IconButton
            label="Show more of the film"
            side="top"
            disabled={zoom <= 1}
            onClick={() => setZoom(zoom / 2)}
          >
            <Icon name="MagnifyingGlassMinus" size={16} />
          </IconButton>
          <IconButton
            label="Look at the film more closely"
            side="top"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => setZoom(zoom * 2)}
          >
            <Icon name="MagnifyingGlassPlus" size={16} />
          </IconButton>
        </div>
      </div>
      <Strip {...{ zoom, seen, partOf, index, isReading, frame }} />
    </>
  );
}

/* The film itself */

interface StripProps {
  zoom: number;
  seen: ReadonlySet<number>;
  partOf: (time: number) => Part;
  index: number;
  isReading: boolean;
  frame: Frame | undefined;
}
function Strip({ zoom, seen, partOf, index, isReading, frame }: StripProps) {
  const film = useFilm();
  const { selection, art } = useDoc();
  const hovered = useAtom(hoverTime);
  const height = useAtom(filmHeight);
  const { frames, traits, scenes, duration } = film;
  const view = useRef<HTMLDivElement>(null);
  /** The width of the strip, and the height of the pictures in it. */
  const [size, setSize] = useState({ width: 800, height: 40 });
  const aspect = Math.max(0.8, frames[0]?.aspect ?? 16 / 9);

  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const pictures = element.querySelector('.film-pictures');
      setSize({ width: element.clientWidth, height: pictures?.clientHeight ?? 40 });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The marked frame stays in view when the film is stretched, or marked from the poster.
  const time = frame?.time ?? 0;
  /** Not while the pointer marks it: the film would run away from under it. */
  const isMarking = useRef(false);
  /** Where a finger came down that may be about to scroll, which the browser decides a little later. */
  const landed = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const element = view.current;
    if (!element || zoom === 1 || isMarking.current) return;
    const place = (time / duration) * element.clientWidth * zoom;
    const { scrollLeft, clientWidth } = element;
    if (place < scrollLeft + 24 || place > scrollLeft + clientWidth - 24) {
      element.scrollLeft = place - clientWidth / 2;
    }
  }, [time, duration, zoom]);

  const band = useMemo(
    () => bandOf(frames, duration, (f) => frameHex(f, art.method)),
    [frames, duration, art.method],
  );
  const pictureHeight = Math.max(20, size.height);
  const slots = Math.max(1, Math.round((size.width * zoom) / (pictureHeight * aspect)));
  const length = size.width * zoom;
  // A label needs about 72 pixels, and half of one at the end of the film.
  const labels = timeMarks(0, duration, Math.floor(length / 72)).filter(
    (mark) => ((duration - mark) / duration) * length > 24,
  );
  const timeAt = (event: PointerEvent) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - left) / width)) * duration;
  };
  const nearest = (event: PointerEvent) => frames[nearestIndex(frames, timeAt(event))]?.time;
  const mark = (event: PointerEvent) => {
    const found = nearest(event);
    if (found !== undefined) studio.mark(found);
  };
  const { from, to } = selection;

  return (
    <div
      ref={view}
      className="strip"
      data-zoomed={zoom > 1 || undefined}
      style={height === null ? {} : ({ '--film-height': `${height}px` } as CSSProperties)}
    >
      <div
        className="film"
        style={{ width: `${zoom * 100}%` }}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          // A finger marks once it moves along the film, or is lifted again.
          if (event.pointerType === 'touch') {
            landed.current = { x: event.clientX, y: event.clientY };
            return;
          }
          isMarking.current = true;
          mark(event);
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.querySelector('input')?.focus({ preventScroll: true });
        }}
        onPointerMove={(event) => {
          if (landed.current) {
            const { x, y } = landed.current;
            const [along, across] = [Math.abs(event.clientX - x), Math.abs(event.clientY - y)];
            if (Math.max(along, across) < 6) return;
            // Up and down it scrolls the panel, and along a film that is stretched, the film.
            if (zoom === 1 && along < across) return;
            landed.current = null;
            if (zoom > 1) return;
            isMarking.current = true;
          }
          if (isMarking.current) mark(event);
          else if (event.pointerType !== 'touch') hoverTime.set(nearest(event) ?? null);
        }}
        onPointerLeave={() => hoverTime.set(null)}
        onPointerUp={(event) => {
          if (landed.current) {
            mark(event);
            event.currentTarget.querySelector('input')?.focus({ preventScroll: true });
          }
          landed.current = null;
          isMarking.current = false;
        }}
        onPointerCancel={() => {
          landed.current = null;
          isMarking.current = false;
        }}
      >
        <div className="film-pictures">
          {Array.from({ length: slots }, (_, slot) => {
            const wanted = ((slot + 0.5) / slots) * duration;
            const half = duration / slots / 2;
            const found = frames[standFor(frames, traits, wanted - half, wanted + half)];
            // While it is read, the film ends where reading has come to.
            const isThere = found && (!isReading || Math.abs(found.time - wanted) < duration / 20);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: a slot is a fixed place on the film
              <div key={slot} className="film-slot">
                {isThere && found.picture && <img src={found.picture} alt="" draggable={false} />}
              </div>
            );
          })}
        </div>
        <div className="film-band" style={{ backgroundImage: band }} />
        <div className="film-samples">
          {frames
            .filter((f) => seen.has(f.time))
            .map((f) => (
              <i key={f.time} style={{ left: at(f.time, duration) }} />
            ))}
          {selection.excluded.map((t) => (
            <i key={`x${t}`} className="excluded" style={{ left: at(t, duration) }} />
          ))}
        </div>
        <div className="film-times number" aria-hidden="true">
          {labels.map((mark) => (
            <span key={mark} style={{ left: at(mark, duration) }}>
              {formatTime(mark).replace(/\.0$/, '')}
            </span>
          ))}
        </div>
        {scenes.slice(1).map(({ start }) => (
          <i key={start} className="film-cut" style={{ left: at(start, duration) }} />
        ))}
        {from !== null && (
          <div className="film-out" style={{ left: 0, width: at(from, duration) }} />
        )}
        {to !== null && <div className="film-out" style={{ left: at(to, duration), right: 0 }} />}
        {hovered !== null && hovered !== time && (
          <div className="gate hovered" style={{ left: at(hovered, duration) }} />
        )}
        {frame && <div className="gate" style={{ left: at(time, duration) }} />}
        {selection.mode !== 'manual' && (
          <>
            <Limit side="from" time={from ?? 0} />
            <Limit side="to" time={to ?? duration} />
          </>
        )}
        <input
          type="range"
          className="film-input"
          aria-label="Marked frame"
          min={0}
          max={Math.max(0, frames.length - 1)}
          value={Math.max(0, index)}
          disabled={frames.length === 0}
          aria-valuetext={
            frame
              ? wordsFor(frame, partOf(frame.time), [], frameHex(frame, art.method))
              : 'No frame yet'
          }
          onChange={(event) => {
            const next = frames[event.currentTarget.valueAsNumber];
            if (next) studio.mark(next.time);
          }}
        />
      </div>
    </div>
  );
}

/** The start or the end of the part that is used. It has a field beside the film as well. */
function Limit({ side, time }: { side: 'from' | 'to'; time: number }) {
  const { duration } = useFilm();
  return (
    <div
      className="limit"
      data-side={side}
      style={{ left: at(time, duration) }}
      onPointerDown={(event) => {
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        holdWhilePressed();
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        event.stopPropagation();
        const film = event.currentTarget.parentElement as HTMLElement;
        const { left, width } = film.getBoundingClientRect();
        setLimit(side, ((event.clientX - left) / width) * duration, duration);
      }}
    />
  );
}
