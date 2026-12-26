import { Button } from '@base-ui/react/button';
import { frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { indexAt } from '../core/selection.ts';
import { freeNeighbor, moveSample, swappedFrom, swapSample } from '../editor/moments.ts';
import { MAX_FRAMES } from '../state/film.ts';
import { canRead } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { markedFrame, studio, useDoc, useFilm, useStudio } from './context.ts';
import { editSelection, useParts } from './FilmTools.tsx';
import { copyText, type Option, Section, Segments } from './fields.tsx';
import { putOnPoster } from './PicturePicker.tsx';
import { METHODS } from './panels/Artwork.tsx';

/** Moments that one press reads around the marked frame. */
const CLOSER = 24;

/** The marked frame, and what was decided about it. */
function useMarked() {
  const { samples, partOf, hasFew } = useParts();
  const frame = useStudio(markedFrame);
  const { selection } = useDoc();
  const time = frame?.time ?? Number.NaN;
  const near = (times: readonly number[]) => times.some((t) => Math.abs(t - time) <= 0.002);
  const place = samples.findIndex((sample) => sample.time === time);
  const isByHand = selection.mode === 'manual';
  const choice = near(selection.excluded)
    ? 'never'
    : near(selection.included) && !isByHand
      ? 'always'
      : 'auto';
  const part = partOf(time);
  // Chosen by hand, a frame is taken out again whether its picture is seen or only its colors.
  const isUsed = isByHand ? place >= 0 : part === 'picture';
  const isReading = useFilm().expected !== null;
  const facts = { frame, samples, selection, place, part, isUsed };
  return { ...facts, hasFew, isByHand, choice, isReading } as const;
}

function decideOn(time: number, use: Choice) {
  // The poster can show another frame in the middle after this, and the next press would be about
  // that one.
  studio.mark(time);
  if (use === 'always') putOnPoster(time);
  else studio.setMoment(time, use);
}

/** The one decision that is made again and again while looking through a film. */
export function UseToggle() {
  const { frame, isUsed, isReading } = useMarked();
  return (
    <Button
      className="button quiet use-toggle"
      disabled={!frame || isReading}
      onClick={() => frame && decideOn(frame.time, isUsed ? 'never' : 'always')}
    >
      <Icon name={isUsed ? 'Prohibit' : 'Plus'} size={14} /> {isUsed ? 'Leave out' : 'Use frame'}
    </Button>
  );
}

type Choice = 'auto' | 'always' | 'never';
const CHOICES: readonly Option<Choice>[] = [
  { value: 'auto', label: 'Automatic' },
  { value: 'always', label: 'Use' },
  { value: 'never', label: 'Leave out' },
];
const BY_HAND: readonly Option<Choice>[] = [
  { value: 'always', label: 'Yes' },
  { value: 'never', label: 'No' },
];

/** Everything about the marked frame: what it looks like, its colors and its part in the poster. */
export function FrameSection() {
  const film = useFilm();
  const { frame, samples, selection, place, part, isUsed, ...rest } = useMarked();
  const { hasFew, isByHand, choice, isReading } = rest;
  const { method } = useDoc().art;
  const isBusy = useStudio((state) => state.job !== null) || isReading;
  const canReadMore = useStudio(canRead);
  if (!frame) return null;
  const { time } = frame;
  const reading = frameHex(frame, method);
  const colors = frame.palette.map(({ rgb }) => frameHex({ ...frame, vivid: rgb }, 'vivid'));
  const times = samples.map((s) => s.time);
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
  const trait = film.traits[indexAt(film.frames, time)];
  const reason =
    part === 'colors'
      ? choice === 'always'
        ? 'Another picture is shown for this part of the film. Of this one, only the colors are used.'
        : 'Only the colors of this frame are used.'
      : trait?.dark
        ? 'This frame is dark.'
        : trait?.flat
          ? 'This frame is one even tone.'
          : trait?.repeat
            ? 'This frame looks like the one before it.'
            : trait?.credits
              ? 'This frame shows the end credits.'
              : null;
  return (
    <Section title="Marked frame">
      <figure className="marked">
        {frame.picture && <img src={frame.picture} alt="" />}
        <figcaption>
          <span className="number marked-time">{formatTime(time)}</span>
          <Button
            className="button quiet number"
            aria-label={`Copy ${reading}, the ${method} color`}
            title={METHODS.find(({ value }) => value === method)?.label}
            onClick={() => void copyText(reading)}
          >
            <span className="chip" style={{ background: reading }} />
            {reading.toUpperCase()}
          </Button>
        </figcaption>
      </figure>
      <div className="chips joined">
        {colors.map((hex, i) => (
          <Button
            // Two main colors can round to the same value.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={i}
            className="chip"
            style={{ background: hex }}
            aria-label={`Copy ${hex}`}
            title={hex.toUpperCase()}
            onClick={() => void copyText(hex)}
          />
        ))}
      </div>
      <Segments
        label="On the poster"
        value={isByHand ? (isUsed ? 'always' : 'never') : choice}
        options={isByHand ? BY_HAND : CHOICES}
        disabled={isReading}
        onChange={(next) => decideOn(time, next)}
      />
      {reason && part !== 'picture' && <p className="secondary">{reason}</p>}
      {/* What does not apply is only disabled, or what lies below would jump from frame to frame. */}
      <fieldset className="frame-row" data-off={!isUsed || undefined}>
        <legend className="visually-hidden">Another picture in its place</legend>
        <span>Swap with a neighbor</span>
        <IconButton
          label="Swap for the frame before"
          disabled={earlier === null}
          onClick={() => swap(earlier)}
        >
          <Icon name="CaretLeft" size={14} />
        </IconButton>
        <IconButton
          label="Swap for the frame after"
          disabled={later === null}
          onClick={() => swap(later)}
        >
          <Icon name="CaretRight" size={14} />
        </IconButton>
        <IconButton label="Undo swap" disabled={original === null} onClick={() => swap(original)}>
          <Icon name="ArrowCounterClockwise" size={14} />
        </IconButton>
      </fieldset>
      {/* With a few pictures of many, their places are those of the film. */}
      {!hasFew && (
        <fieldset className="frame-row" data-off={!isUsed || undefined}>
          <legend className="visually-hidden">Its place in the poster</legend>
          <span className="number">
            {isUsed ? `Place ${place + 1} of ${times.length}` : 'Not on the poster'}
          </span>
          <IconButton
            label="Move earlier in the poster"
            disabled={place <= 0}
            onClick={() => move(-1)}
          >
            <Icon name="ArrowUp" size={14} />
          </IconButton>
          <IconButton
            label="Move later in the poster"
            disabled={place < 0 || place === times.length - 1}
            onClick={() => move(1)}
          >
            <Icon name="ArrowDown" size={14} />
          </IconButton>
        </fieldset>
      )}
      {canReadMore && (
        <Button
          className="button"
          focusableWhenDisabled
          disabled={isBusy || film.frames.length + CLOSER > MAX_FRAMES}
          onClick={() => void readCloser()}
        >
          Read more frames around it
        </Button>
      )}
    </Section>
  );
}
