import { type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { indexAt, nearestIndex, standFor } from '../core/selection.ts';
import { timeMarks } from '../editor/ruler.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { holdWhilePressed, markedFrame, studio, useDoc, useFilm, useStudio } from './context.ts';
import { OnlyThisScene, type Part, SceneSteps, setLimit, useParts } from './FilmTools.tsx';
import { type FilmPlace, FrameCard, useSceneInBar, wordsFor } from './FrameTools.tsx';
import { JobBar } from './Notices.tsx';
import { filmZoom, hoverTime, useAtom } from './ui.ts';

const MAX_ZOOM = 16;
/** On a phone the film runs under a mark, long enough for a finger to stop it at a frame. */
const RUNNING_ZOOM = 4;
/** A film that has moved in the last milliseconds is still on its way. */
const ROLLING = 100;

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

/**
 * The film with the frame that is marked on it, and between the two the way from scene to scene.
 */
export function Timeline({ place }: { place: FilmPlace }) {
  const { seen, partOf } = useParts();
  const { expected, frames } = useFilm();
  const frame = useStudio(markedFrame);
  // `Notices` shows the rest there.
  const hasJob = useStudio(
    ({ job }) => job !== null && (place !== 'panel' || job.kind === 'import'),
  );
  const isReading = expected !== null;
  const hasScene = useSceneInBar(place);
  // While it is read, all of the film is in view, to see how far that has come.
  const isRunning = (place === 'phone' || place === 'side') && !isReading;
  const least = isRunning ? RUNNING_ZOOM : 1;
  const zoom = Math.max(least, useAtom(filmZoom));
  const index = frame ? indexAt(frames, frame.time) : -1;
  return (
    <>
      <FrameCard place={place} />
      <div className="film-side">
        <div className="film-bar">
          {hasJob ? (
            <JobBar />
          ) : (
            <>
              <SceneSteps time={frame?.time ?? 0} disabled={isReading} />
              {hasScene && <OnlyThisScene />}
            </>
          )}
          {/* While it is read, a phone has room for no more than how far that has come. */}
          {(!hasJob || place === 'dock') && (
            <div className="toolbar-group push">
              <IconButton
                label="Show more of the film"
                side="top"
                disabled={zoom <= least}
                onClick={() => filmZoom.set(zoom / 2)}
              >
                <Icon name="MagnifyingGlassMinus" size={16} />
              </IconButton>
              <IconButton
                label="Look at the film more closely"
                side="top"
                disabled={zoom >= MAX_ZOOM}
                onClick={() => filmZoom.set(zoom * 2)}
              >
                <Icon name="MagnifyingGlassPlus" size={16} />
              </IconButton>
            </div>
          )}
        </div>
        <Strip {...{ zoom, seen, partOf, index, isReading, isRunning, frame }} />
      </div>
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
  /** Whether the mark stays in the middle, and the film moves below it. */
  isRunning: boolean;
  frame: Frame | undefined;
}
function Strip(props: StripProps) {
  const { zoom, seen, partOf, index, isReading, isRunning, frame } = props;
  const film = useFilm();
  const { selection, art } = useDoc();
  const hovered = useAtom(hoverTime);
  const { frames, traits, scenes, duration } = film;
  const view = useRef<HTMLDivElement>(null);
  /** The width of the strip, and the height of the pictures in it. */
  const [size, setSize] = useState({ width: 800, height: 40 });
  const aspect = Math.max(0.8, frames[0]?.aspect ?? 16 / 9);

  // Before the first paint: a film of another length would scroll, and so mark another frame.
  useLayoutEffect(() => {
    const element = view.current;
    if (!element) return;
    const measure = () => {
      const pictures = element.querySelector('.film-pictures');
      setSize({ width: element.clientWidth, height: pictures?.clientHeight ?? 40 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The marked frame stays in view when the film is stretched, or marked from the poster.
  const time = frame?.time ?? 0;
  /** Not while the pointer marks it: the film would run away from under it. */
  const isMarking = useRef(false);
  /** Where a finger came down that may be about to scroll, which the browser decides a little later. */
  const landed = useRef<{ x: number; y: number } | null>(null);
  /** When the user last moved the film. A finger that stops it does not point at a frame. */
  const moved = useRef(Number.NEGATIVE_INFINITY);
  const length = size.width * zoom;
  /** Where the film was put from here, which is not a move of the user. */
  const put = useRef(Number.NaN);
  /** The frame that the user has moved the film to. It stays as it lies, or it would jerk. */
  const reached = useRef<number | null>(null);
  /** Where a mouse has taken hold of the running film. */
  const pulled = useRef<{ x: number; from: number; hasMoved: boolean } | null>(null);
  // Together with a change of the length, before the browser can report a scroll that comes of it.
  useLayoutEffect(() => {
    const element = view.current;
    const isThere = reached.current === time;
    reached.current = null;
    if (!element || !isRunning || isThere) return;
    element.scrollLeft = (time / duration) * length;
    put.current = element.scrollLeft;
  }, [time, duration, length, isRunning]);
  const follow = () => {
    const element = view.current;
    if (!element || Math.abs(element.scrollLeft - put.current) < 2) return;
    put.current = Number.NaN;
    moved.current = performance.now();
    if (!isRunning) return;
    const found = frames[nearestIndex(frames, (element.scrollLeft / length) * duration)];
    if (!found || found.time === markedFrame(studio.getState())?.time) return;
    reached.current = found.time;
    studio.mark(found.time);
  };
  useEffect(() => {
    const element = view.current;
    if (!element || isRunning || zoom === 1 || isMarking.current) return;
    const place = (time / duration) * element.clientWidth * zoom;
    const { scrollLeft, clientWidth } = element;
    if (place < scrollLeft + 24 || place > scrollLeft + clientWidth - 24) {
      element.scrollLeft = place - clientWidth / 2;
      put.current = element.scrollLeft;
    }
  }, [time, duration, zoom, isRunning]);

  const band = useMemo(
    () => bandOf(frames, duration, (f) => frameHex(f, art.method)),
    [frames, duration, art.method],
  );
  const pictureHeight = Math.max(20, size.height);
  const slots = Math.max(1, Math.round(length / (pictureHeight * aspect)));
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
    <div className="film-view" data-running={isRunning || undefined}>
      <div ref={view} className="strip" data-zoomed={zoom > 1 || undefined} onScroll={follow}>
        <div
          className="film"
          style={{ width: isRunning ? length : `${zoom * 100}%` }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            // A finger marks once it moves along the film, or is lifted again.
            if (event.pointerType === 'touch') {
              if (performance.now() - moved.current < ROLLING) return;
              landed.current = { x: event.clientX, y: event.clientY };
              return;
            }
            if (isRunning) {
              const from = view.current?.scrollLeft ?? 0;
              pulled.current = { x: event.clientX, from, hasMoved: false };
            } else {
              isMarking.current = true;
              mark(event);
            }
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.querySelector('input')?.focus({ preventScroll: true });
          }}
          onPointerMove={(event) => {
            const { current: pull } = pulled;
            if (pull) {
              const by = event.clientX - pull.x;
              pull.hasMoved ||= Math.abs(by) > 3;
              if (pull.hasMoved && view.current) view.current.scrollLeft = pull.from - by;
              return;
            }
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
            // The mouse has moved the film, or else it points at a frame of it.
            else if (pulled.current?.hasMoved === false) mark(event);
            pulled.current = null;
            landed.current = null;
            isMarking.current = false;
          }}
          onPointerCancel={() => {
            pulled.current = null;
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
              const isThere =
                found && (!isReading || Math.abs(found.time - wanted) < duration / 20);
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
          {frame && !isRunning && <div className="gate" style={{ left: at(time, duration) }} />}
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
                ? wordsFor(frame, partOf(frame.time), frameHex(frame, art.method))
                : 'No frame yet'
            }
            onChange={(event) => {
              const next = frames[event.currentTarget.valueAsNumber];
              if (next) studio.mark(next.time);
            }}
          />
        </div>
      </div>
      {isRunning && <div className="gate" />}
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
