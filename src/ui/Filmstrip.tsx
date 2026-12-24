import { type RefObject, useEffect, useRef } from 'react';
import type { Method } from '../core/compose.ts';
import { type Frame, frameHex } from '../core/film.ts';
import { toCanvas } from './pixels.ts';

interface FilmstripProps {
  frames: Frame[];
  total: number;
  method: Method;
  index: number;
  disabled: boolean;
  valueText: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onPick: (index: number) => void;
}

/** One hard-edged color per sample, as a single background image. */
function bandImage(frames: Frame[], total: number, method: Method): string {
  if (frames.length === 0) return 'none';
  const at = (i: number) => `${((i / total) * 100).toFixed(4)}%`;
  const stops = frames.map((frame, i) => `${frameHex(frame, method)} ${at(i)} ${at(i + 1)}`);
  return `linear-gradient(90deg, ${stops.join(', ')}, transparent ${at(frames.length)})`;
}

/** Fills the width with as many sampled pictures as fit, each above the time it was taken. */
function drawPictures(canvas: HTMLCanvasElement, frames: Frame[], total: number) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const first = frames[0]?.pixels;
  const context = canvas.getContext('2d');
  if (!context || width === 0) return;
  const density = Math.min(2, devicePixelRatio);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  if (!first) return;
  const wanted = Math.max(1.2, first.width / first.height) * height;
  const count = Math.min(total, Math.max(1, Math.round(width / wanted)));
  const slot = canvas.width / count;
  for (let k = 0; k < count; k++) {
    const frame = frames[Math.floor(((k + 0.5) / count) * total)];
    if (!frame) continue;
    const { width: w, height: h } = frame.pixels;
    // Crop the picture to its slot instead of squashing it.
    const scale = Math.max(slot / w, canvas.height / h);
    const cropW = slot / scale;
    const cropH = canvas.height / scale;
    context.drawImage(
      toCanvas(frame.pixels),
      (w - cropW) / 2,
      (h - cropH) / 2,
      cropW,
      cropH,
      k * slot,
      0,
      slot,
      canvas.height,
    );
  }
}

/** Sampled pictures over the two color readings of every sample, with one draggable playhead. */
export function Filmstrip(props: FilmstripProps) {
  const { frames, total, method, index, disabled, valueText, inputRef, onPick } = props;
  const pictures = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = pictures.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => drawPictures(canvas, frames, total));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [frames, total]);

  return (
    <div className="filmstrip">
      <canvas ref={pictures} className="pictures" />
      <div className="bands">
        {(['average', 'dominant'] as const).map((band) => (
          <div
            key={band}
            className="band"
            data-active={band === method || undefined}
            style={{ backgroundImage: bandImage(frames, total, band) }}
          />
        ))}
      </div>
      <div className="playhead" style={{ '--at': (index + 0.5) / total }} />
      <input
        ref={inputRef}
        type="range"
        min={0}
        max={total - 1}
        value={index}
        disabled={disabled}
        aria-label="Marked frame"
        aria-valuetext={valueText}
        onPointerDown={() => onPick(index)}
        onChange={(event) => onPick(event.currentTarget.valueAsNumber)}
      />
    </div>
  );
}
