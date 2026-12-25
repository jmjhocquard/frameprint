import { Button } from '@base-ui/react/button';
import { Select } from '@base-ui/react/select';
import { useMemo, useState } from 'react';
import type { Frame } from '../core/film.ts';
import { parseTime } from '../core/sampling.ts';
import type { Mode } from '../core/selection.ts';
import { setIn } from '../doc/edit.ts';
import { modeChange } from '../editor/moments.ts';
import { sceneAt, sceneBeside, spread } from '../editor/ruler.ts';
import { samplesOf } from '../state/film.ts';
import { filmOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { studio, useDoc, useFilm, useStudio } from './context.ts';
import { focusFilm } from './ui.ts';

export const editSelection = (
  label: string,
  change: Parameters<typeof setIn<'selection'>>[1],
  key?: string,
) => studio.edit(label, setIn('selection', change), key ?? null);

const MODES: readonly { value: Mode; label: string; note: string }[] = [
  { value: 'even', label: 'Evenly in time', note: 'The same time between all of them' },
  { value: 'scenes', label: 'Every scene', note: 'The longest first, and more from long ones' },
  { value: 'change', label: 'Where it changes', note: 'More where the picture moves on' },
  { value: 'color', label: 'Most different colors', note: 'As unlike each other as they can be' },
  { value: 'manual', label: 'By hand', note: 'The ones you choose, beginning with these' },
];
/** Pictures beside the name of a mode. */
const SHOWN = 8;

/** A few of the frames that each mode would take, to tell them apart by more than their names. */
function ModeItems({ samples }: { samples: readonly Frame[] }) {
  const film = useFilm();
  const { selection } = useDoc();
  const frames = useMemo(
    () =>
      MODES.map(({ value }) => {
        const all: readonly (Frame | null)[] =
          value === 'manual'
            ? samples
            : samplesOf(film, { ...selection, ...modeChange(selection.mode, value) });
        return spread(
          all.filter((frame) => frame !== null),
          SHOWN,
        );
      }),
    [film, selection, samples],
  );
  return MODES.map(({ value, label, note }, i) => (
    <Select.Item key={value} value={value} className="menu-item mode-item">
      <div className="mode-words">
        <Select.ItemText>{label}</Select.ItemText>
        <span className="secondary">{note}</span>
      </div>
      <Select.ItemIndicator className="item-check">
        <Icon name="Check" size={12} />
      </Select.ItemIndicator>
      <span className="mode-frames" aria-hidden="true">
        {frames[i]?.map((frame) => (
          <img key={frame.time} src={frame.picture} alt="" />
        ))}
      </span>
    </Select.Item>
  ));
}

export function ModePicker(props: {
  samples: readonly Frame[];
  disabled: boolean;
  onChange: (mode: Mode) => void;
}) {
  const { samples, disabled, onChange } = props;
  const { mode } = useDoc().selection;
  return (
    <Select.Root
      items={MODES}
      {...{ value: mode, disabled }}
      onValueChange={(next) => next !== null && onChange(next)}
    >
      <Select.Trigger className="select" aria-label="How frames are chosen">
        <Select.Value />
        <Select.Icon className="select-icon">
          <Icon name="CaretDown" size={12} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          className="positioner"
          {...{ side: 'top', sideOffset: 4, collisionPadding: 8, alignItemWithTrigger: false }}
        >
          <Select.Popup className="menu mode-menu">
            <Select.List>
              <ModeItems samples={samples} />
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}

/** Goes from scene to scene, and takes the frames of the poster from a single one. */
export function SceneSteps({ time, disabled }: { time: number; disabled: boolean }) {
  const { scenes, frames } = useFilm();
  const { mode, from, to } = useDoc().selection;
  // A film that is still being opened has no scenes, and the controls keep their place for it.
  const here = Math.max(0, sceneAt(scenes, time));
  const scene = scenes[here];
  const [before, after] = scene
    ? [sceneBeside(scenes, frames, time, -1), sceneBeside(scenes, frames, time, 1)]
    : [null, null];
  const span = {
    // The film begins and ends by itself, so there is no limit to set.
    from: !scene || here === 0 ? null : Number(scene.start.toFixed(3)),
    to: !scene || here === scenes.length - 1 ? null : Number(scene.end.toFixed(3)),
  };
  // Back goes to the start of this scene first, unless the mark is there already.
  const isInside = before !== null && sceneAt(scenes, before) === here;
  const isOnly = span.from === from && span.to === to;
  return (
    <div className="scene-steps">
      <IconButton
        label={isInside ? 'Start of this scene' : 'Scene before'}
        side="top"
        disabled={disabled || before === null}
        onClick={() => studio.mark(before)}
      >
        <Icon name="CaretLeft" size={14} />
      </IconButton>
      <span className="number secondary scene-count">
        Scene {here + 1} of {Math.max(1, scenes.length)}
      </span>
      <IconButton
        label="Scene after"
        side="top"
        disabled={disabled || after === null}
        onClick={() => studio.mark(after)}
      >
        <Icon name="CaretRight" size={14} />
      </IconButton>
      {mode !== 'manual' && (
        <Button
          className="button quiet"
          disabled={disabled || isOnly}
          onClick={() => {
            editSelection('Only this scene', span);
            // This button is disabled by the change.
            focusFilm();
          }}
        >
          Only this scene
        </Button>
      )}
    </div>
  );
}

/** Puts the frame at a typed time into the poster, whether it has been read before or not. */
export function AddByTime() {
  const { duration } = useFilm();
  // Only one thing is read at a time. What has been typed waits in the field.
  const isBusy = useStudio((state) => state.job !== null || filmOf(state).expected !== null);
  const [text, setText] = useState('');
  const time = parseTime(text);
  const isUsable = time !== null && time <= duration;
  const add = async (wanted: number) => {
    const added = await studio.addMoment(wanted);
    if (added === null) return;
    // The next time may have been typed while this one was read.
    setText((now) => (now === text ? '' : now));
    studio.mark(added);
  };
  return (
    <form
      className="time-field push"
      onSubmit={(event) => {
        event.preventDefault();
        if (isUsable && !isBusy) void add(time);
      }}
    >
      <input
        className="text-input number"
        aria-label="Time of a frame to add"
        autoComplete="off"
        placeholder="0:00.0"
        title="Minutes and seconds, such as 1:15.5"
        aria-invalid={(text.trim() !== '' && !isUsable) || undefined}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button
        className="button quiet"
        type="submit"
        disabled={!isUsable || isBusy}
        focusableWhenDisabled
      >
        Add frame
      </Button>
    </form>
  );
}
