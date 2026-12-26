import { Button } from '@base-ui/react/button';
import { Popover } from '@base-ui/react/popover';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { type ReactNode, useState } from 'react';
import { contrast, parseHex } from '../core/color.ts';
import { type Frame, frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { indexAt } from '../core/selection.ts';
import { addColor, MAX_COLORS } from '../doc/colors.ts';
import type { Element, FigureElement, TextElement } from '../doc/document.ts';
import { setElement, setIn, setPaper, setStyle } from '../doc/edit.ts';
import { freeNeighbor, moveSample, swappedFrom, swapSample } from '../editor/moments.ts';
import { compositionOf } from '../poster/compositions/index.ts';
import { colorUse } from '../state/coloruse.ts';
import { MAX_FRAMES } from '../state/film.ts';
import { canRead, docOf, filmOf } from '../state/studio.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { NARROW, useMedia } from '../ui/useMedia.ts';
import {
  fonts,
  markedFrame,
  poster,
  studio,
  useDoc,
  useFilm,
  usePoster,
  useStudio,
} from './context.ts';
import { editSelection, OnlyThisScene, type Part, useParts } from './FilmTools.tsx';
import { copyText, type Option, Section, Segments } from './fields.tsx';
import { nameOf } from './names.ts';
import { useInsteadOfPanel } from './overPanel.ts';
import { putOnPoster } from './PicturePicker.tsx';
import { METHODS } from './panels/Artwork.tsx';
import { stepFrame } from './shortcuts.ts';
import { isFrameLarge, useAtom } from './ui.ts';
import { showFrameLarge } from './workspace.ts';

/**
 * Where the film stands: below the stage, on a phone below or beside the poster, or, where there is
 * no room for either, in its panel.
 */
export type FilmPlace = 'dock' | 'phone' | 'side' | 'panel';

/** Whether the row above the film has room for more than the way from scene to scene. */
export function useSceneInBar(place: FilmPlace) {
  const [isNarrow, isWide] = [useMedia(NARROW), useMedia('(min-width: 1100px)')];
  return place === 'dock' && (isNarrow || isWide);
}

/** What is known about a moment, in words. */
const PART_WORDS: Record<Part, string> = {
  ...{ picture: 'in the poster', colors: 'only its colors', none: 'not in the poster' },
};
export const wordsFor = (frame: Frame, part: Part, hex: string) =>
  [formatTime(frame.time), hex.toUpperCase(), PART_WORDS[part]].join(', ');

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
function UseToggle() {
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

/** To the frame beside the marked one, which a finger could not hit on the film. */
function FrameSteps() {
  const { frames } = useFilm();
  const frame = useStudio(markedFrame);
  const index = frame ? indexAt(frames, frame.time) : -1;
  return (
    <div className="frame-steps">
      <IconButton
        label="Frame before"
        shortcut="←"
        side="top"
        disabled={index <= 0}
        onClick={() => stepFrame(-1)}
      >
        <Icon name="CaretLeft" size={16} />
      </IconButton>
      <IconButton
        label="Frame after"
        shortcut="→"
        side="top"
        disabled={index < 0 || index >= frames.length - 1}
        onClick={() => stepFrame(1)}
      >
        <Icon name="CaretRight" size={16} />
      </IconButton>
    </div>
  );
}

/** When it is, and what the poster makes of it. */
function MomentWords() {
  const { frame, part } = useMarked();
  const film = useFilm();
  const trait = frame && film.traits[indexAt(film.frames, frame.time)];
  const words = [
    PART_WORDS[part],
    ...(trait?.dark ? ['dark'] : []),
    ...(trait?.fade ? ['fade'] : trait?.flat ? ['one even tone'] : []),
    ...(trait?.repeat ? ['like the one before'] : []),
    ...(trait?.credits ? ['end credits'] : []),
  ].join(', ');
  return (
    <p className="moment-words" title={frame && words}>
      {frame ? (
        <>
          <span className="number marked-time">{formatTime(frame.time)}</span>
          <span className="visually-hidden">, </span>
          <span className="moment-part">{words}</span>
        </>
      ) : (
        <span className="moment-part">No frame yet</span>
      )}
    </p>
  );
}

/** What a color can be given to besides the paper and the palette: what is selected, or the title. */
type Inked = TextElement | FigureElement;
const isInked = (element: Element | undefined): element is Inked =>
  element?.kind === 'text' || element?.kind === 'figure';
const isTitle = (element: Element) => element.kind === 'text' && element.source === 'title';
function useInked(): Inked | undefined {
  const { elements } = useDoc();
  const selected = useStudio((state) => state.selected);
  const only = selected.length === 1 ? elements.find(({ id }) => id === selected[0]) : undefined;
  const found =
    isInked(only) && only.visible
      ? only
      : elements.find((element) => isTitle(element) && element.visible);
  return isInked(found) ? found : undefined;
}

function addToPalette(hex: string) {
  const shown = poster.get();
  if (!shown) return;
  studio.edit('Add color', setIn('palette', addColor(shown.scene.palette, hex)));
  const doc = docOf(studio.getState());
  const { duration } = filmOf(studio.getState());
  const { book } = fonts.getState();
  const { label, usesMethod } = compositionOf(doc.art.composition);
  const film = { samples: shown.samples, duration };
  const isSeen =
    doc.elements.some(({ kind, visible }) => kind === 'swatches' && visible) ||
    !book ||
    colorUse(doc, film, book).palette;
  if (isSeen) studio.announce(`${hex} is in the palette`);
  else if (usesMethod && !doc.palette.snap) {
    studio.notify('info', `Added to the palette. ${label} shows a color of every frame instead.`, {
      label: 'Use the palette',
      run: () => studio.edit('Only palette colors', setIn('palette', { snap: true })),
    });
  } else studio.notify('info', `Added to the palette, which ${label} does not show.`);
}

/** Below this contrast, letters are lost on their paper. */
const LOST = 1.25;

/** Says what has been colored, or that it cannot be told from the paper any more. */
function reportColor(text: string, name: string, own: string | undefined, paper: string) {
  const [ink, ground] = [parseHex(own ?? ''), parseHex(paper)];
  if (!ink || !ground || contrast(ink, ground) >= LOST) studio.announce(text);
  else {
    const back = { label: 'Undo', run: () => studio.undo() };
    // Only until the next change, or it would take back that one.
    studio.notify('info', `${name} and paper are nearly the same color now.`, back, true);
  }
}

/** Puts a color of the frame on the poster, each in one step for undo. */
function UseColor({ hex }: { hex: string }) {
  const doc = useDoc();
  const palette = usePoster()?.scene.palette ?? [];
  const { ground, label } = compositionOf(doc.art.composition);
  const inked = useInked();
  const own = inked && (inked.kind === 'text' ? inked.style.color : inked.color);
  const name = !inked || isTitle(inked) ? 'Title' : nameOf(inked);
  const isIn = palette.some((color) => color.hex === hex);
  const isFull = palette.length >= MAX_COLORS;
  const ink = () => {
    if (!inked) return;
    const { id, kind } = inked;
    const change =
      kind === 'text'
        ? setStyle(id, { color: hex })
        : setElement<FigureElement>(id, { color: hex });
    studio.edit('Color', change);
    // An artwork that fills the sheet has a color of its own below the letters.
    reportColor(`${name} is ${hex}`, name, hex, ground ? '' : doc.paper);
  };
  return (
    <fieldset className="use-color">
      <legend className="visually-hidden">Use {hex} on the poster</legend>
      <span className="secondary" aria-hidden="true">
        Use on
      </span>
      <span className="use-arrow">
        <Icon name="ArrowRight" size={14} />
      </span>
      <Button
        className="button quiet"
        aria-label="Color the paper"
        title={ground ? `${label} colors the whole sheet itself` : 'Print on this color'}
        disabled={ground !== undefined || doc.paper === hex}
        focusableWhenDisabled
        onClick={() => {
          studio.edit('Paper', setPaper(hex));
          reportColor(`The paper is ${hex}`, name, own, hex);
        }}
      >
        Paper
      </Button>
      <Button
        className="button quiet"
        aria-label="Add to the palette"
        title={isIn ? 'In the palette' : isFull ? 'The palette is full' : 'Add it to the palette'}
        disabled={palette.length === 0 || isIn || isFull}
        focusableWhenDisabled
        onClick={() => addToPalette(hex)}
      >
        Palette
      </Button>
      <Button
        className="button quiet"
        aria-label={name === 'Title' ? 'Color the title' : `Color ${name}`}
        title={inked ? `Set ${name} in this color` : 'The poster shows no title'}
        disabled={!inked || inked.locked || own === hex}
        focusableWhenDisabled
        onClick={ink}
      >
        <span className="use-color-name">{name}</span>
      </Button>
    </fieldset>
  );
}

/** The colors of a frame, of which one is chosen, and what can be done with that one. */
function FrameColors({ frame, isShort }: { frame: Frame; isShort: boolean }) {
  const { method } = useDoc().art;
  const reading = frameHex(frame, method);
  // Two main colors can round to the same value.
  const colors = [
    ...new Set([
      reading,
      ...frame.palette.map(({ rgb }) => frameHex({ ...frame, vivid: rgb }, 'vivid')),
    ]),
  ];
  // Another frame begins with the color that the poster takes from it.
  const [chosen, choose] = useState({ time: frame.time, hex: reading });
  const isKept = chosen.time === frame.time && colors.includes(chosen.hex);
  const hex = isKept ? chosen.hex : reading;
  return (
    <>
      <RadioGroup
        className="frame-colors"
        aria-label="Colors of this frame"
        value={hex}
        onValueChange={(next) => choose({ time: frame.time, hex: next as string })}
      >
        {colors.map((color) => (
          <Radio.Root
            key={color}
            value={color}
            className="frame-color"
            style={{ background: color }}
            aria-label={color === reading ? `${color}, the ${method} color` : color}
            title={
              color === reading
                ? `${color.toUpperCase()}, ${METHODS.find(({ value }) => value === method)?.label}`
                : color.toUpperCase()
            }
          />
        ))}
      </RadioGroup>
      <div className="frame-color-row">
        {!isShort && (
          <Button
            className="button quiet number copy-color"
            aria-label={
              hex === reading ? `Copy ${hex}, the ${method} color` : `Copy ${hex}, a main color`
            }
            title="Copy"
            onClick={() => void copyText(hex)}
          >
            <span className="chip" style={{ background: hex }} />
            {hex.toUpperCase()}
          </Button>
        )}
        <UseColor hex={hex} />
      </div>
    </>
  );
}

/**
 * The marked frame beside the film: its picture, its time and its colors, and what the poster gets of
 * them. What is needed less often is in a window of its own. Where it stands above the film it takes
 * room from the poster, so there it has a short form, which its picture opens and closes.
 */
export function FrameCard({ place }: { place: FilmPlace }) {
  const frame = useStudio(markedFrame);
  const isNarrow = useMedia(NARROW);
  const isHigh = useMedia(place === 'phone' ? '(min-height: 700px)' : '(min-height: 900px)');
  const wanted = useAtom(isFrameLarge);
  const hasScene = !useSceneInBar(place);
  const isAbove = place === 'phone' || (place === 'dock' && isNarrow);
  const isShort = isAbove && !(wanted ?? isHigh);
  const picture = frame?.picture && <img src={frame.picture} alt="" />;
  const name = isShort ? 'Show the frame larger' : 'Show the frame smaller';
  const more = <FrameOptions key="more" hasScene={hasScene} />;
  const choices = [<FrameSteps key="steps" />, <UseToggle key="use" />];
  return (
    <section className="frame-card" aria-label="Marked frame" data-short={isShort || undefined}>
      {isAbove ? (
        <Button
          className="marked"
          aria-label={name}
          title={name}
          onClick={() => showFrameLarge(isShort)}
        >
          {picture}
          <span className="marked-size">
            <Icon name="CaretDown" size={14} />
          </span>
        </Button>
      ) : (
        <div className="marked">{picture}</div>
      )}
      <div className="frame-head">
        <MomentWords />
        {/* In the order in which they are seen. */}
        {isShort || place === 'dock' ? [...choices, more] : [more, ...choices]}
      </div>
      {frame && <FrameColors frame={frame} isShort={isShort} />}
    </section>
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

function FrameOptions({ hasScene }: { hasScene: boolean }): ReactNode {
  const hasFrame = useStudio(markedFrame) !== undefined;
  const instead = useInsteadOfPanel();
  return (
    <Popover.Root>
      <Popover.Trigger
        className="icon-button frame-more"
        aria-label="More about this frame"
        title="More about this frame"
        disabled={!hasFrame}
      >
        <Icon name="DotsThree" size={20} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className="positioner"
          collisionPadding={8}
          {...(instead?.positioner ?? { side: 'top', align: 'start', sideOffset: 8 })}
        >
          <Popover.Popup className="popover frame-options" aria-label="This frame">
            <FrameSettings />
            {hasScene && <OnlyThisScene />}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Its part in the poster: whether it is there, in whose place, and which one it is. */
function FrameSettings() {
  const film = useFilm();
  const { frame, samples, selection, place, part, isUsed, ...rest } = useMarked();
  const { hasFew, isByHand, choice, isReading } = rest;
  const isBusy = useStudio((state) => state.job !== null) || isReading;
  const canReadMore = useStudio(canRead);
  if (!frame) return null;
  const { time } = frame;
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
    <Section title="This frame" isFirst>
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
