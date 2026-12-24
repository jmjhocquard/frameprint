import { Button } from '@base-ui/react/button';
import { Progress } from '@base-ui/react/progress';
import { type RefObject, useEffect, useRef, useState } from 'react';
import type { Method } from '../core/compose.ts';
import { type Frame, type FramePixels, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import type { Job, Notice } from '../state/useFilm.ts';

function Thumbnail({ pixels }: { pixels: FramePixels | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !pixels) return;
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const image = new ImageData(pixels.width, pixels.height);
    image.data.set(pixels.data);
    canvas.getContext('2d')?.putImageData(image, 0, 0);
  }, [pixels]);
  return <canvas ref={ref} className="thumbnail" role="img" aria-label="Sampled frame" />;
}

function CopyHex({ hex }: { hex: string }) {
  const [result, setResult] = useState<{ hex: string; text: string } | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hex);
      setResult({ hex, text: 'Copied' });
    } catch {
      setResult({ hex, text: 'Copy failed' });
    }
  };
  const shown = result?.hex === hex ? result.text : null;
  return (
    <>
      <Button className="button small" onClick={copy} aria-label={`Copy ${hex}`}>
        {shown ?? 'Copy'}
      </Button>
      <span className="visually-hidden" role="status">
        {shown}
      </span>
    </>
  );
}

interface HolderProps {
  frames: Frame[];
  total: number;
  method: Method;
  marked: number;
  job: Job | null;
  notice: Notice | null;
  stripRef: RefObject<HTMLInputElement | null>;
  onMark: (index: number) => void;
  onBlur: () => void;
  onCancelFocus: () => void;
  onCancel: () => void;
  onDismiss: () => void;
}

/** The ivory holder under the poster: one marked frame, or whatever the app is busy with. */
export function Holder(props: HolderProps) {
  const { frames, total, method, marked, job, notice, stripRef } = props;
  const { onMark, onBlur, onCancelFocus, onCancel, onDismiss } = props;
  const frame = job ? frames.at(-1) : frames[marked];
  const hex = frame && frameHex(frame, method);
  const share = frame && method === 'dominant' && `${Math.round(frame.dominantShare * 100)}%`;
  const position = `Sample ${marked + 1} of ${total}`;
  const reading = job?.duration === null;

  return (
    <section className="holder" aria-label="Frame reader">
      <Thumbnail pixels={frame?.pixels} />
      {job ? (
        // Keys stop React from turning a focused Cancel button into Dismiss.
        <div key="job" className="readout">
          <Progress.Root className="progress" value={reading ? null : frames.length} max={total}>
            <Progress.Label className="readout-lead">
              {reading ? 'Reading video' : `Sampling ${frames.length} of ${total}`}
            </Progress.Label>
            <Progress.Track className="progress-track">
              <Progress.Indicator className="progress-fill" />
            </Progress.Track>
          </Progress.Root>
          <Button className="button small" onFocus={onCancelFocus} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : notice ? (
        <div key="notice" className={`readout notice ${notice.tone}`}>
          <p role={notice.tone === 'error' ? 'alert' : 'status'}>{notice.text}</p>
          <Button className="button small" onClick={onDismiss}>
            Dismiss
          </Button>
        </div>
      ) : (
        frame &&
        hex && (
          <div className="readout">
            <span className="chip" style={{ background: hex }} aria-hidden="true" />
            <p className="facts">
              <span className="readout-lead">{position}</span>
              <span className="data">{formatTime(frame.time)}</span>
              <span className="data">{hex}</span>
              {share && <span className="data">{share} of pixels</span>}
            </p>
            <CopyHex hex={hex} />
          </div>
        )
      )}
      <div className="strip">
        <div className="strip-colors" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => {
            const sampled = frames[i];
            const background = sampled ? frameHex(sampled, method) : undefined;
            // biome-ignore lint/suspicious/noArrayIndexKey: position is a sample's identity.
            return <span key={i} style={{ background }} />;
          })}
        </div>
        <input
          ref={stripRef}
          type="range"
          min={0}
          max={total - 1}
          value={Math.min(marked, total - 1)}
          disabled={job !== null}
          aria-label="Marked frame"
          aria-valuetext={
            frame && hex
              ? [position, formatTime(frame.time), hex, share && `${share} of pixels`]
                  .filter(Boolean)
                  .join(', ')
              : position
          }
          style={{ '--total': total }}
          onChange={(event) => onMark(event.currentTarget.valueAsNumber)}
          onPointerDown={() => onMark(marked)}
          onFocus={(event) => event.currentTarget.matches(':focus-visible') && onMark(marked)}
          onBlur={onBlur}
        />
      </div>
    </section>
  );
}
