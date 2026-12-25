import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime, parseTime } from '../core/sampling.ts';
import { indexAt, nearestIndex } from '../core/selection.ts';
import {
  freeNeighbor,
  modeChange,
  moveSample,
  ORDERS,
  type Order,
  orderSamples,
  swappedFrom,
  swapSample,
} from '../editor/moments.ts';
import { timeMarks } from '../editor/ruler.ts';
import { MAX_FRAMES } from '../state/film.ts';
import { writeSetting } from '../state/storage.ts';
import { canRead, docOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import {
  holdWhilePressed,
  markedFrame,
  studio,
  useDoc,
  useFilm,
  usePoster,
  useStudio,
} from './context.ts';
import { AddByTime, editSelection, ModePicker, SceneSteps } from './FilmTools.tsx';
import { NumberInput, Toggle } from './fields.tsx';
import { filmHeight, focusFilm, hoverTime, useAtom } from './ui.ts';

const MAX_ZOOM = 16;
/** Moments that one press reads around the marked frame. */
const CLOSER = 24;

const HEIGHTS = { least: 64, most: 320, usual: 94, step: 8 } as const;
export const heightWithin = (height: number) =>
  Math.round(Math.min(HEIGHTS.most, Math.max(HEIGHTS.least, height)));

/** The upper edge of the film. Dragging it, or the arrow keys, makes the pictures larger. */
function FilmSize() {
  const height = useAtom(filmHeight) ?? HEIGHTS.usual;
  const from = useRef<{ y: number; height: number } | null>(null);
  const keep = () => void writeSetting('film-height', filmHeight.get());
  const change = (next: number | null) => {
    filmHeight.set(next === null ? null : heightWithin(next));
    if (!from.current) keep();
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a rule cannot be moved
    <div
      className="film-size"
      role="separator"
      tabIndex={0}
      aria-label="Height of the film"
      aria-orientation="horizontal"
      aria-valuemin={HEIGHTS.least}
      aria-valuemax={HEIGHTS.most}
      aria-valuenow={height}
      title="Drag to make the film higher, double-click to reset"
      onDoubleClick={() => change(null)}
      onKeyDown={(event) => {
        const { key } = event;
        if (key === 'ArrowUp') change(height + HEIGHTS.step);
        else if (key === 'ArrowDown') change(height - HEIGHTS.step);
        else if (key === 'Home') change(HEIGHTS.least);
        else if (key === 'End') change(HEIGHTS.most);
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        // What is on screen counts, which low windows limit.
        const strip = event.currentTarget.parentElement?.querySelector('.strip');
        from.current = { y: event.clientY, height: strip?.clientHeight ?? height };
      }}
      onPointerMove={(event) => {
        const start = from.current;
        if (start) change(start.height + start.y - event.clientY);
      }}
      onLostPointerCapture={() => {
        from.current = null;
        keep();
      }}
    />
  );
}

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
function wordsFor(frame: Frame, isUsed: boolean, flags: readonly string[], hex: string) {
  const all = [formatTime(frame.time), hex, isUsed ? 'in the poster' : 'not in the poster'];
  return [...all, ...flags].join(', ');
}

export function Timeline() {
  const film = useFilm();
  const doc = useDoc();
  const poster = usePoster();
  const frame = useStudio(markedFrame);
  const { selection } = doc;
  const samples = useMemo(
    () => (poster && !poster.isEmpty ? poster.samples.filter((s) => s !== null) : []),
    [poster],
  );
  const used = useMemo(() => new Set(samples.map((s) => s.time)), [samples]);
  const isReading = film.expected !== null;
  const index = frame ? indexAt(film.frames, frame.time) : -1;
  const trait = film.traits[index];
  const flags = [
    ...(trait?.dark ? ['dark'] : []),
    ...(trait?.fade ? ['fade'] : trait?.flat ? ['one even tone'] : []),
    ...(trait?.repeat ? ['like the one before'] : []),
  ];
  const words = frame
    ? wordsFor(frame, used.has(frame.time), flags, frameHex(frame, doc.art.method))
    : '';
  const [zoom, setZoom] = useState(1);
  // A film that has just been opened has no frame yet. The bar of the last one holds the place, or
  // all that lies above would jump, and the button to cancel would leave the pointer.
  const [last, setLast] = useState(frame);
  if (frame && frame !== last) setLast(frame);
  const barFrame = frame ?? last;
  return (
    <>
      <FilmSize />
      <div className="film-bar">
        <ModePicker
          samples={samples}
          disabled={isReading}
          onChange={(mode) => {
            // By hand begins with what is there, instead of an empty poster.
            if (mode === 'manual') studio.pickByHand(samples.map(({ time }) => time));
            else editSelection('Choose frames', modeChange(selection.mode, mode));
          }}
        />
        {selection.mode === 'manual' ? (
          <span className="number secondary">{samples.length} frames</span>
        ) : (
          <div className="count">
            <NumberInput
              label="Frames"
              value={selection.count}
              isWhole
              {...{ min: 1, max: 240, step: 1 }}
              onChange={(count) => editSelection('Number of frames', { count }, 'count')}
            />
            {!isReading && samples.length < selection.count && (
              <span className="secondary number">{samples.length} found</span>
            )}
          </div>
        )}
        <LeaveOut used={used} />
        <OrderMenu samples={samples} />
        <Span />
        <AddByTime />
        <div className="toolbar-group">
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
      <Strip {...{ zoom, used, index, isReading, frame }} />
      {barFrame && (
        <MomentBar
          {...{ frame: barFrame, samples, isReading, isHidden: !frame }}
          isUsed={used.has(barFrame.time)}
        >
          <span className="chip" style={{ background: frameHex(barFrame, doc.art.method) }} />
          <span className="number moment-words" title={words}>
            {words}
          </span>
        </MomentBar>
      )}
    </>
  );
}

/* The film itself */

interface StripProps {
  zoom: number;
  used: ReadonlySet<number>;
  index: number;
  isReading: boolean;
  frame: Frame | undefined;
}
function Strip({ zoom, used, index, isReading, frame }: StripProps) {
  const film = useFilm();
  const { selection, art } = useDoc();
  const hovered = useAtom(hoverTime);
  const height = useAtom(filmHeight);
  const { frames, scenes, duration } = film;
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
          isMarking.current = true;
          mark(event);
          // Fingers move the film along once it is longer than the window.
          if (event.pointerType === 'touch' && zoom > 1) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.querySelector('input')?.focus({ preventScroll: true });
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) mark(event);
          else if (event.pointerType !== 'touch') hoverTime.set(nearest(event) ?? null);
        }}
        onPointerLeave={() => hoverTime.set(null)}
        onPointerUp={() => {
          isMarking.current = false;
        }}
        onPointerCancel={() => {
          isMarking.current = false;
        }}
      >
        <div className="film-pictures">
          {Array.from({ length: slots }, (_, slot) => {
            const wanted = ((slot + 0.5) / slots) * duration;
            const found = frames[nearestIndex(frames, wanted)];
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
            .filter((f) => used.has(f.time))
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
              ? wordsFor(frame, used.has(frame.time), [], frameHex(frame, art.method))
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

/** Sets a limit and keeps the two apart. At the ends of the film there is none. */
function setLimit(side: 'from' | 'to', time: number, duration: number) {
  const { from, to } = docOf(studio.getState()).selection;
  const least = Math.min(duration / 50, 1);
  const label = side === 'from' ? 'Start of the part' : 'End of the part';
  if (side === 'from') {
    const next = Math.min(time, (to ?? duration) - least);
    editSelection(label, { from: next <= least / 4 ? null : Number(next.toFixed(3)) }, 'from');
  } else {
    const next = Math.max(time, (from ?? 0) + least);
    const isEnd = next >= duration - least / 4;
    editSelection(label, { to: isEnd ? null : Number(next.toFixed(3)) }, 'to');
  }
}

/* Controls above it */

function TimeInput(props: { label: string; time: number; onChange: (time: number) => void }) {
  const { label, time, onChange } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const isWrong = draft !== null && parseTime(draft) === null;
  const finish = () => {
    const value = draft === null ? null : parseTime(draft);
    if (value !== null) onChange(value);
    setDraft(null);
  };
  return (
    <label className="time-field">
      <span className="secondary">{label}</span>
      <input
        className="text-input number"
        autoComplete="off"
        aria-invalid={isWrong || undefined}
        title="Minutes and seconds, such as 1:15.5"
        value={draft ?? formatTime(time)}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finish}
        onKeyDown={(event) => {
          if (event.key === 'Enter') finish();
          if (event.key === 'Escape') setDraft(null);
        }}
      />
    </label>
  );
}

/** The part of the film that frames are taken from. */
function Span() {
  const { duration } = useFilm();
  const { mode, from, to } = useDoc().selection;
  if (mode === 'manual') return null;
  const set = (side: 'from' | 'to') => (time: number) => {
    setLimit(side, Math.min(time, duration), duration);
    studio.settle();
  };
  return (
    <div className="film-span">
      <TimeInput label="From" time={from ?? 0} onChange={set('from')} />
      <TimeInput label="to" time={to ?? duration} onChange={set('to')} />
      {(from !== null || to !== null) && (
        <Button
          className="reset"
          aria-label="Use the whole film"
          title="Use the whole film"
          onClick={() => {
            editSelection('Whole film', { from: null, to: null });
            // This button goes away with the change.
            focusFilm();
          }}
        >
          <Icon name="ArrowCounterClockwise" size={12} />
        </Button>
      )}
    </div>
  );
}

function LeaveOut({ used }: { used: ReadonlySet<number> }) {
  const film = useFilm();
  const { mode, skipDark, skipFlat, skipRepeats, excluded } = useDoc().selection;
  if (mode === 'manual') return null;
  const count = [skipDark, skipFlat, skipRepeats].filter(Boolean).length;
  const many = (pick: (trait: (typeof film.traits)[number]) => boolean) => {
    const found = film.frames.filter((_, i) => {
      const trait = film.traits[i];
      return trait !== undefined && pick(trait);
    });
    const shown = found.filter(({ time }) => used.has(time)).length;
    const all = `${found.length} of ${film.frames.length} moments`;
    return shown > 0 ? `${all}, ${shown} in the poster` : all;
  };
  return (
    <Popover.Root>
      <Popover.Trigger className="button quiet">
        Leave out{count > 0 && <span className="number"> {count}</span>}
        <Icon name="CaretDown" size={12} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="positioner" side="top" sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="popover" aria-label="Leave out">
            <Toggle
              label="Dark frames"
              note={many(({ dark }) => dark)}
              value={skipDark}
              onChange={(on) => editSelection('Dark frames', { skipDark: on })}
            />
            <Toggle
              label="Even tones, such as fades"
              note={many(({ flat }) => flat)}
              value={skipFlat}
              onChange={(on) => editSelection('Even tones', { skipFlat: on })}
            />
            <Toggle
              label="Frames like the one before"
              note={many(({ repeat }) => repeat)}
              value={skipRepeats}
              onChange={(on) => editSelection('Repeated frames', { skipRepeats: on })}
            />
            {excluded.length > 0 && (
              <Button
                className="button"
                onClick={() => editSelection('Bring frames back', { excluded: [] })}
              >
                Bring back {excluded.length} left out by hand
              </Button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Another shuffle each time, without the same one twice in a row. */
let shuffles = 0;

function OrderMenu({ samples }: { samples: readonly Frame[] }) {
  const { selection, art } = useDoc();
  const choose = (value: Order) => {
    const order = orderSamples(samples, value, art.method, ++shuffles);
    editSelection('Order of frames', { order });
  };
  return (
    <Menu.Root>
      <Menu.Trigger className="button quiet">
        Order{selection.order && <span className="secondary"> changed</span>}
        <Icon name="CaretDown" size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="positioner" side="top" sideOffset={6} collisionPadding={8}>
          <Menu.Popup className="menu">
            {ORDERS.map(({ value, label }) => (
              <Menu.Item key={value} className="menu-item" onClick={() => choose(value)}>
                {label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/* What can be done with the marked frame */

function MomentBar(props: {
  frame: Frame;
  samples: readonly Frame[];
  isUsed: boolean;
  isReading: boolean;
  isHidden: boolean;
  children: ReactNode;
}) {
  const { frame, samples, isUsed, isReading, isHidden, children } = props;
  const { time } = frame;
  const film = useFilm();
  const { selection } = useDoc();
  const canReadMore = useStudio(canRead);
  const isBusy = useStudio((state) => state.job !== null) || isReading;
  const near = (times: readonly number[]) => times.some((t) => Math.abs(t - time) <= 0.002);
  const isExcluded = near(selection.excluded);
  const isPinned = selection.mode !== 'manual' && near(selection.included);
  const times = samples.map((s) => s.time);
  const place = times.indexOf(time);
  const [earlier, later] = [-1, 1].map((step) =>
    isUsed ? freeNeighbor(film.frames, times, time, step as -1 | 1) : null,
  );
  const swap = (shown: number | null | undefined) => {
    if (shown == null) return;
    editSelection('Swap frame', swapSample(selection, time, shown));
    studio.mark(shown);
  };
  const original = swappedFrom(selection, time);
  const move = (step: -1 | 1) =>
    editSelection('Move frame', { order: moveSample(samples, time, step) });
  // The part around the marked frame, about a tenth of the film but not less than two seconds.
  const reach = Math.max(1, film.duration / 20);
  const readCloser = () =>
    studio.readMore(
      {
        from: Math.max(0, time - reach),
        to: Math.min(film.duration, time + reach),
        count: CLOSER,
      },
      'Read more moments',
    );

  return (
    <fieldset
      className="moment-bar"
      aria-label="Frame actions"
      style={isHidden ? { visibility: 'hidden' } : undefined}
    >
      {children}
      <SceneSteps time={time} disabled={isReading} />
      <div className="moment-actions">
        {isUsed ? (
          <Button className="button quiet" onClick={() => studio.setMoment(time, 'never')}>
            <Icon name="Prohibit" size={14} /> Leave out
          </Button>
        ) : (
          <Button className="button quiet" onClick={() => studio.setMoment(time, 'always')}>
            <Icon name="Plus" size={14} /> {isExcluded ? 'Bring back' : 'Use frame'}
          </Button>
        )}
        {/* What does not apply to a frame is only disabled. The poster would change its size if the
            bar had one row for some frames and two for others. */}
        {selection.mode !== 'manual' && (
          <Button
            className="button quiet"
            focusableWhenDisabled
            disabled={!isPinned && !isExcluded}
            onClick={() => studio.setMoment(time, 'auto')}
          >
            Decide by itself
          </Button>
        )}
        <div className="scene-steps">
          <IconButton
            label="Swap for the frame before"
            side="top"
            disabled={earlier === null}
            onClick={() => swap(earlier)}
          >
            <Icon name="CaretLeft" size={14} />
          </IconButton>
          <span className="secondary">Swap</span>
          <IconButton
            label="Swap for the frame after"
            side="top"
            disabled={later === null}
            onClick={() => swap(later)}
          >
            <Icon name="CaretRight" size={14} />
          </IconButton>
          <IconButton
            label="Undo swap"
            side="top"
            disabled={original === null}
            onClick={() => swap(original)}
          >
            <Icon name="ArrowCounterClockwise" size={14} />
          </IconButton>
        </div>
        <div className="scene-steps">
          <span className="number secondary moment-place">
            {isUsed ? `Place ${place + 1} of ${times.length}` : 'No place'}
          </span>
          <IconButton
            label="Move earlier in the poster"
            side="top"
            disabled={place <= 0}
            onClick={() => move(-1)}
          >
            <Icon name="ArrowUp" size={14} />
          </IconButton>
          <IconButton
            label="Move later in the poster"
            side="top"
            disabled={place < 0 || place === times.length - 1}
            onClick={() => move(1)}
          >
            <Icon name="ArrowDown" size={14} />
          </IconButton>
        </div>
        {canReadMore && (
          <Button
            className="button quiet push"
            focusableWhenDisabled
            disabled={isBusy || film.frames.length + CLOSER > MAX_FRAMES}
            onClick={() => void readCloser()}
          >
            Read closer here
          </Button>
        )}
      </div>
    </fieldset>
  );
}
