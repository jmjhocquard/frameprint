import { Button } from '@base-ui/react/button';
import { Select } from '@base-ui/react/select';
import { useMemo, useState } from 'react';
import type { Frame } from '../core/film.ts';
import { formatTime, parseTime } from '../core/sampling.ts';
import type { Mode } from '../core/selection.ts';
import { setIn } from '../doc/edit.ts';
import { modeChange } from '../editor/moments.ts';
import { sceneAt, sceneBeside, spread } from '../editor/ruler.ts';
import { samplesOf } from '../state/film.ts';
import { docOf, filmOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { markedFrame, studio, useDoc, useFilm, usePoster, useStudio } from './context.ts';
import { focusBeside } from './ui.ts';

export const editSelection = (
  label: string,
  change: Parameters<typeof setIn<'selection'>>[1],
  key?: string,
) => studio.edit(label, setIn('selection', change), key ?? null);

/** The moments on the poster, in its order. */
export function useSamples(): readonly Frame[] {
  const poster = usePoster();
  return useMemo(
    () => (poster && !poster.isEmpty ? poster.samples.filter((s) => s !== null) : []),
    [poster],
  );
}

/** What the poster makes of a frame: its picture shows, or only its colors count, or nothing. */
export type Part = 'picture' | 'colors' | 'none';

/** The frames that can be seen on the poster, and what it makes of the others. */
export function useParts() {
  const samples = useSamples();
  const pictures = usePoster()?.pictures ?? null;
  return useMemo(() => {
    const read = new Set(samples.map(({ time }) => time));
    const seen = pictures ?? read;
    const partOf = (time: number): Part =>
      seen.has(time) ? 'picture' : read.has(time) ? 'colors' : 'none';
    return { samples, seen, partOf, hasFew: seen.size < read.size };
  }, [samples, pictures]);
}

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
  const { selection, edition } = useDoc();
  const frames = useMemo(
    () =>
      MODES.map(({ value }) => {
        const all: readonly (Frame | null)[] =
          value === 'manual'
            ? samples
            : samplesOf(film, { ...selection, ...modeChange(selection.mode, value) }, edition);
        return spread(
          all.filter((frame) => frame !== null),
          SHOWN,
        );
      }),
    [film, selection, edition, samples],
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
          {...{ sideOffset: 4, collisionPadding: 8, alignItemWithTrigger: false }}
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

/** Goes from scene to scene. */
export function SceneSteps({ time, disabled }: { time: number; disabled: boolean }) {
  const { scenes, frames } = useFilm();
  // A film that is still being opened has no scenes, and the controls keep their place for it.
  const here = Math.max(0, sceneAt(scenes, time));
  const scene = scenes[here];
  const [before, after] = scene
    ? [sceneBeside(scenes, frames, time, -1), sceneBeside(scenes, frames, time, 1)]
    : [null, null];
  // Back goes to the start of this scene first, unless the mark is there already.
  const isInside = before !== null && sceneAt(scenes, before) === here;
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
    </div>
  );
}

/** Takes the frames of the poster from the scene of the marked frame alone. */
export function OnlyThisScene() {
  const { scenes, expected } = useFilm();
  const { mode, from, to } = useDoc().selection;
  const time = useStudio(markedFrame)?.time ?? 0;
  const here = Math.max(0, sceneAt(scenes, time));
  const scene = scenes[here];
  if (mode === 'manual') return null;
  const span = {
    // The film begins and ends by itself, so there is no limit to set.
    from: !scene || here === 0 ? null : Number(scene.start.toFixed(3)),
    to: !scene || here === scenes.length - 1 ? null : Number(scene.end.toFixed(3)),
  };
  return (
    <Button
      className="button quiet"
      disabled={expected !== null || (span.from === from && span.to === to)}
      focusableWhenDisabled
      onClick={() => editSelection('Only this scene', span)}
    >
      Only this scene
    </Button>
  );
}

/** Puts the frame at a typed time into the poster, whether it has been read before or not. */
export function AddByTime() {
  const { duration } = useFilm();
  // Only one thing is read at a time. What has been typed waits in the field.
  const isBusy = useStudio((state) => state.job !== null || filmOf(state).expected !== null);
  const [text, setText] = useState('');
  const marked = useStudio((state) => markedFrame(state)?.time);
  /** Begins at the marked frame, since a time is found by looking for it. */
  const start = marked === undefined ? '' : formatTime(marked);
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
      className="time-field"
      onSubmit={(event) => {
        event.preventDefault();
        if (isUsable && !isBusy) void add(time);
      }}
    >
      <input
        className="text-input number"
        aria-label="Time of a frame to add"
        autoComplete="off"
        placeholder={start || '0:00.0'}
        title="Minutes and seconds, such as 1:15.5"
        aria-invalid={(text.trim() !== '' && !isUsable) || undefined}
        value={text}
        onFocus={(event) => {
          if (text !== '' || !start) return;
          const input = event.target;
          setText(start);
          // In Safari, selecting also moves the focus, back to a field that may have been left by now.
          requestAnimationFrame(() => document.activeElement === input && input.select());
        }}
        onBlur={({ currentTarget, relatedTarget }) => {
          // Left as it was given, it follows the marked frame again.
          if (text === start && !currentTarget.form?.contains(relatedTarget)) setText('');
        }}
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

/** Sets a limit and keeps the two apart. At the ends of the film there is none. */
export function setLimit(side: 'from' | 'to', time: number, duration: number) {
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
export function Span() {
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
          onClick={(event) => {
            // This button goes away with the change.
            focusBeside(event.currentTarget);
            editSelection('Whole film', { from: null, to: null });
          }}
        >
          <Icon name="ArrowCounterClockwise" size={12} />
        </Button>
      )}
    </div>
  );
}
