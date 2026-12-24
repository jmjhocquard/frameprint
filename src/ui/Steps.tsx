import { Button } from '@base-ui/react/button';
import { Progress } from '@base-ui/react/progress';
import { CaretLeftIcon } from '@phosphor-icons/react/dist/csr/CaretLeft';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { formatTime } from '../core/sampling.ts';
import type { Job } from '../state/useFilm.ts';
import { sampleText } from './Film.tsx';
import { IconButton } from './IconButton.tsx';

export interface StepsProps {
  index: number;
  total: number;
  time: number | undefined;
  duration: number;
  job: Job | null;
  onPick: (index: number) => void;
  onCancel: () => void;
  onCancelFocus: () => void;
}

/** Where you are in the film and how to move, or how far a sampling job has come. */
export function Steps(props: StepsProps) {
  const { index, total, time, duration, job, onPick, onCancel, onCancelFocus } = props;
  if (job) {
    const opening = job.duration === null;
    return (
      <div className="steps">
        <Progress.Root
          className="progress"
          value={opening ? null : job.frames.length}
          max={job.total}
        >
          <Progress.Label className="progress-label number">
            {opening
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
    );
  }
  return (
    <div className="steps">
      <IconButton
        label="Previous sample"
        shortcut="←"
        disabled={index === 0}
        onClick={() => onPick(index - 1)}
      >
        <CaretLeftIcon size={18} weight="bold" />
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
        disabled={index === total - 1}
        onClick={() => onPick(index + 1)}
      >
        <CaretRightIcon size={18} weight="bold" />
      </IconButton>
      <span className="number time">
        {time !== undefined && formatTime(time)}
        <span className="secondary"> / {formatTime(duration)}</span>
      </span>
    </div>
  );
}
