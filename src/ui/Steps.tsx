import { Button } from '@base-ui/react/button';
import { Progress } from '@base-ui/react/progress';
import { formatTime } from '../core/sampling.ts';
import type { Job } from '../state/useFilm.ts';
import { sampleText } from './Film.tsx';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';

export interface StepsProps {
  index: number;
  total: number;
  time: number | undefined;
  duration: number;
  /** While a film is being sampled there is nothing to step through yet. */
  busy: boolean;
  onStep: (index: number) => void;
}

export interface JobStatusProps {
  job: Job;
  onCancel: () => void;
  onCancelFocus: () => void;
}

/** How far a sampling job has come, and the way out of it. */
export function JobStatus({ job, onCancel, onCancelFocus }: JobStatusProps) {
  const opening = job.duration === null;
  return (
    <div className="job">
      <Progress.Root
        className="progress"
        value={opening ? null : job.frames.length}
        max={job.total}
      >
        <Progress.Label className="progress-label number">
          {opening ? 'Opening…' : `Sampling ${job.frames.length} of ${job.total}`}
        </Progress.Label>
        <Progress.Track className="progress-track">
          <Progress.Indicator className="progress-fill" />
        </Progress.Track>
      </Progress.Root>
      <Button className="button" onFocus={onCancelFocus} onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

/** Where you are in the film, and how to move. */
export function Steps({ index, total, time, duration, busy, onStep }: StepsProps) {
  return (
    <div className="steps">
      <IconButton
        label="Previous sample"
        shortcut="←"
        disabled={busy || index === 0}
        onClick={() => onStep(index - 1)}
      >
        <Icon name="CaretLeft" size={18} />
      </IconButton>
      <span className="number position">
        <span className="visually-hidden">{sampleText(index, total)}</span>
        <span aria-hidden="true">
          {index + 1}
          <span className="secondary"> / {total}</span>
        </span>
      </span>
      <IconButton
        label="Next sample"
        shortcut="→"
        disabled={busy || index === total - 1}
        onClick={() => onStep(index + 1)}
      >
        <Icon name="CaretRight" size={18} />
      </IconButton>
      <span className="number time">
        {time !== undefined && formatTime(time)}
        <span className="secondary"> / {formatTime(duration)}</span>
      </span>
    </div>
  );
}
