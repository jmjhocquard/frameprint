import { Button } from '@base-ui/react/button';
import { Progress } from '@base-ui/react/progress';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { SkipBackIcon } from '@phosphor-icons/react/dist/csr/SkipBack';
import { SkipForwardIcon } from '@phosphor-icons/react/dist/csr/SkipForward';
import type { RefObject } from 'react';
import type { Method } from '../core/compose.ts';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import type { Job } from '../state/useFilm.ts';
import { Filmstrip } from './Filmstrip.tsx';
import { IconButton } from './IconButton.tsx';

interface TransportProps {
  frames: Frame[];
  total: number;
  duration: number;
  method: Method;
  index: number;
  job: Job | null;
  stripRef: RefObject<HTMLInputElement | null>;
  onPick: (index: number) => void;
  onCancel: () => void;
  onCancelFocus: () => void;
}

/** The dock under the artwork: where you are in the film, and how to move. */
export function Transport(props: TransportProps) {
  const { frames, total, duration, method, index, job, stripRef } = props;
  const { onPick, onCancel, onCancelFocus } = props;
  const frame = frames[index];
  const reading = job !== null && job.duration === null;
  const position = `Sample ${index + 1} of ${total}`;
  const valueText = frame
    ? [
        position,
        formatTime(frame.time),
        frameHex(frame, method),
        method === 'dominant' && `${Math.round(frame.dominantShare * 100)}% of pixels`,
      ]
        .filter(Boolean)
        .join(', ')
    : position;

  return (
    <section className="transport" aria-label="Frames">
      {job ? (
        <div key="job" className="transport-row">
          <Progress.Root
            className="progress"
            value={reading ? null : job.frames.length}
            max={job.total}
          >
            <Progress.Label className="progress-label number">
              {reading
                ? `Opening ${job.file.name}…`
                : `Sampling ${job.frames.length} of ${job.total}`}
            </Progress.Label>
            <Progress.Track className="progress-track">
              <Progress.Indicator className="progress-fill" />
            </Progress.Track>
          </Progress.Root>
          <Button className="button" onFocus={onCancelFocus} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      ) : (
        <div key="steps" className="transport-row">
          <span className="number time">{frame && formatTime(frame.time)}</span>
          <div className="steps">
            <IconButton
              label="First sample"
              shortcut="Home"
              disabled={index === 0}
              onClick={() => onPick(0)}
            >
              <SkipBackIcon size={18} weight="fill" />
            </IconButton>
            <IconButton
              label="Previous sample"
              shortcut="←"
              disabled={index === 0}
              onClick={() => onPick(index - 1)}
            >
              <CaretLeftIcon size={20} weight="bold" />
            </IconButton>
            <span className="number position">
              <span className="visually-hidden">{position}</span>
              <span aria-hidden="true">
                {index + 1} <span className="secondary">/ {total}</span>
              </span>
            </span>
            <IconButton
              label="Next sample"
              shortcut="→"
              disabled={index === total - 1}
              onClick={() => onPick(index + 1)}
            >
              <CaretRightIcon size={20} weight="bold" />
            </IconButton>
            <IconButton
              label="Last sample"
              shortcut="End"
              disabled={index === total - 1}
              onClick={() => onPick(total - 1)}
            >
              <SkipForwardIcon size={18} weight="fill" />
            </IconButton>
          </div>
          <span className="number time end">{formatTime(duration)}</span>
        </div>
      )}
      <Filmstrip
        frames={frames}
        total={total}
        method={method}
        index={index}
        disabled={job !== null}
        valueText={valueText}
        inputRef={stripRef}
        onPick={onPick}
      />
    </section>
  );
}
