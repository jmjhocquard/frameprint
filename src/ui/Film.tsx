import { type PointerEvent, type RefObject, useEffect, useRef, useState } from 'react';
import type { Method } from '../core/compose.ts';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { METHODS } from './looks.ts';

interface FilmProps {
  /** Runs down the side of the workspace, or across it on phones. */
  vertical: boolean;
  frames: readonly Frame[];
  total: number;
  method: Method;
  index: number;
  /** The picked sample, while the pointer previews another one. */
  held: number | null;
  disabled: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onPick: (index: number) => void;
  onPreview: (index: number | null) => void;
}

/** One hard-edged color per sample, as a single background image. */
function trackImage(frames: readonly Frame[], total: number, method: Method, vertical: boolean) {
  if (frames.length === 0) return 'none';
  const at = (i: number) => `${((i / total) * 100).toFixed(4)}%`;
  const stops = frames.map((frame, i) => `${frameHex(frame, method)} ${at(i)} ${at(i + 1)}`);
  const end = `transparent ${at(frames.length)}`;
  return `linear-gradient(${vertical ? 180 : 90}deg, ${stops.join(', ')}, ${end})`;
}

export const sampleText = (index: number, total: number) => `Sample ${index + 1} of ${total}`;

/** A sample in words, such as "Sample 49 of 72, 1:04.6, #246978, 50% of pixels". */
export function describeSample(
  frame: Frame | undefined,
  index: number,
  total: number,
  method: Method,
): string {
  const parts = [sampleText(index, total)];
  if (frame) parts.push(formatTime(frame.time), frameHex(frame, method));
  if (frame && method === 'dominant') {
    parts.push(`${Math.round(frame.dominantShare * 100)}% of pixels`);
  }
  return parts.join(', ');
}

/**
 * The film itself: sampled pictures with a color track beside them, where a print carries its
 * sound. The gate marks one sample and can be dragged anywhere along the film.
 */
export function Film(props: FilmProps) {
  const { vertical, frames, total, method, index, held, disabled, inputRef } = props;
  const { onPick, onPreview } = props;
  const pictures = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState(12);
  const aspect = frames[0]?.aspect ?? 16 / 9;

  useEffect(() => {
    const element = pictures.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = element;
      // Upright video would leave room for one picture, so slots are never narrower than this.
      const length = vertical ? h / (w / Math.max(1, aspect)) : w / (h * Math.max(0.8, aspect));
      setSlots(Math.min(total, Math.max(1, Math.round(length))));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [vertical, aspect, total]);

  const sampleAt = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = vertical
      ? (event.clientY - box.top) / box.height
      : (event.clientX - box.left) / box.width;
    return Math.min(total - 1, Math.max(0, Math.floor(at * total)));
  };
  const frame = frames[index];

  return (
    <div
      className="film"
      data-vertical={vertical || undefined}
      data-disabled={disabled || undefined}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        inputRef.current?.focus({ preventScroll: true });
        onPick(sampleAt(event));
      }}
      onPointerMove={(event) => {
        if (disabled) return;
        // Captured only by a drag that began here.
        if (event.currentTarget.hasPointerCapture(event.pointerId)) onPick(sampleAt(event));
        else if (event.pointerType === 'mouse' && event.buttons === 0) onPreview(sampleAt(event));
      }}
      onPointerLeave={() => onPreview(null)}
    >
      <div ref={pictures} className="pictures">
        {Array.from({ length: slots }, (_, slot) => {
          const shown = frames[Math.floor(((slot + 0.5) / slots) * total)];
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: A slot is a fixed place on the film.
            <div key={slot} className="slot">
              {shown && <img src={shown.picture} alt="" draggable={false} />}
            </div>
          );
        })}
      </div>
      <div className="tracks">
        {METHODS.map(({ value }) => (
          <div
            key={value}
            className="track"
            data-active={value === method || undefined}
            style={{ backgroundImage: trackImage(frames, total, value, vertical) }}
          />
        ))}
      </div>
      {held !== null && <div className="gate held" style={{ '--at': (held + 0.5) / total }} />}
      {frame && (
        <div
          className="gate"
          data-late={index > total / 2 || undefined}
          style={{ '--at': (index + 0.5) / total }}
        >
          <span className="gate-time number">{formatTime(frame.time)}</span>
        </div>
      )}
      <input
        ref={inputRef}
        type="range"
        min={0}
        max={total - 1}
        value={index}
        disabled={disabled}
        aria-label="Marked frame"
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-valuetext={describeSample(frame, index, total, method)}
        onChange={(event) => onPick(event.currentTarget.valueAsNumber)}
      />
    </div>
  );
}
