import { Button } from '@base-ui/react/button';
import { Popover } from '@base-ui/react/popover';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useId, useMemo, useState } from 'react';
import { type Frame, frameHex } from '../../core/film.ts';
import { formatTime } from '../../core/sampling.ts';
import {
  addColor,
  arrangeColors,
  moveColor,
  releaseOrder,
  removeColor,
  setColor,
} from '../../doc/colors.ts';
import type { PaletteSettings } from '../../doc/document.ts';
import { DEFAULT_PALETTE } from '../../doc/document.ts';
import { patch, setIn, setPaper } from '../../doc/edit.ts';
import { compositionOf } from '../../poster/compositions/index.ts';
import {
  clearest,
  type PaletteColor,
  paperHex,
  type Trace,
  tracesOf,
} from '../../poster/palette.ts';
import { type ColorUse, colorUse } from '../../state/coloruse.ts';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import {
  markedFrame,
  studio,
  useDoc,
  useFilm,
  useFonts,
  usePoster,
  useStudio,
} from '../context.ts';
import { ColorField, ColorPad, copyText, Picker, Range, Section, Toggle } from '../fields.tsx';
import { useOverPanel } from '../overPanel.ts';
import { focusBeside } from '../ui.ts';

const PAPERS: readonly (readonly [value: string, label: string])[] = [
  ['#f4f3ee', 'Stock'],
  ['#ffffff', 'White'],
  ['film-light', 'Light tint from the film'],
  ['film-dark', 'Dark tint from the film'],
  ['#1b1b1c', 'Charcoal'],
  ['#000000', 'Black'],
];
const ORDERS: readonly { value: PaletteSettings['order']; label: string }[] = [
  { value: 'light', label: 'Light to dark' },
  { value: 'hue', label: 'By hue' },
  { value: 'share', label: 'Largest first' },
  { value: 'time', label: 'As they appear in the film' },
  { value: 'custom', label: 'My own order' },
];

/** Colors that a palette can have. */
const MOST = 16;

const edit = (label: string, change: Partial<PaletteSettings>, key?: string) =>
  studio.edit(label, setIn('palette', change), key ?? null);

/** Film frames that show a color, to go to them. */
const SHOWN = 4;

/** Where a color comes from: how much of the picture it covers along the film, and where most. */
function Origin({
  trace,
  hex,
  duration,
}: {
  trace: readonly Trace[];
  hex: string;
  duration: number;
}) {
  const best = clearest(trace, SHOWN);
  const most = Math.max(0.05, ...trace.map(({ share }) => share));
  if (best.length === 0) {
    return <p className="secondary">None of the frames on the poster have this color.</p>;
  }
  const width = 100 / trace.length;
  return (
    <div className="origin">
      <span className="field-name">Where it is in the film</span>
      <svg
        className="origin-film"
        viewBox="0 0 100 10"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {trace.map(({ frame, share }) => (
          <rect
            key={frame.time}
            x={Math.min(100 - width, (frame.time / duration) * 100)}
            y={10 - (share / most) * 10}
            {...{ width, height: (share / most) * 10, fill: hex }}
          />
        ))}
      </svg>
      <div className="origin-frames">
        {best.map(({ time, picture }) => (
          <Button
            key={time}
            className="origin-frame"
            aria-label={`Go to ${formatTime(time)} in the film`}
            onClick={() => studio.mark(time)}
          >
            {picture ? <img src={picture} alt="" /> : <span />}
            <span className="number">{formatTime(time)}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

/** What can be done with one color. One popover serves them all, so it can go along with a move. */
function PaletteList(props: { colors: readonly PaletteColor[]; frames: readonly Frame[] }) {
  const { colors, frames } = props;
  const { duration } = useFilm();
  const { palette } = useDoc();
  const base = useId();
  const [open, setOpen] = useState({ at: 0, isOpen: false });
  const idOf = (at: number) => `${base}-${at}`;
  const current = colors[open.at];
  const over = useOverPanel(() => document.getElementById(idOf(open.at)), open.at);
  // The order of the poster can be another one than that of the film.
  const traces = useMemo(
    () =>
      open.isOpen
        ? tracesOf(
            colors,
            frames.toSorted((a, b) => a.time - b.time),
          )
        : [],
    [colors, frames, open.isOpen],
  );
  const move = (step: -1 | 1) => {
    edit('Move color', moveColor(colors, open.at, open.at + step));
    setOpen({ ...open, at: open.at + step });
  };
  return (
    <Popover.Root
      open={open.isOpen && current !== undefined}
      triggerId={idOf(open.at)}
      onOpenChange={(isOpen, { trigger }) => {
        const at = colors.findIndex((_, i) => idOf(i) === trigger?.id);
        setOpen({ at: isOpen && at >= 0 ? at : open.at, isOpen });
      }}
    >
      <ol className="palette">
        {colors.map(({ at, hex, share, isFixed }, i) => (
          // A place in the palette stays the same while its color is being changed.
          <li className="palette-entry" key={at}>
            <Popover.Trigger
              id={idOf(i)}
              className="color-trigger"
              aria-label={`Color ${i + 1}, ${hex}`}
            >
              <span className="chip large" style={{ background: hex }} />
              <span className="number">{hex.toUpperCase()}</span>
            </Popover.Trigger>
            <span className="number secondary" title="How much of the film looks like it">
              {Math.round(share * 100)}%
            </span>
            <IconButton
              label={isFixed ? `Leave color ${i + 1} to the film` : `Keep color ${i + 1} as it is`}
              onClick={() =>
                edit(
                  isFixed ? 'Release color' : 'Keep color',
                  setColor(palette, at, isFixed ? null : hex),
                )
              }
            >
              <Icon name={isFixed ? 'LockSimple' : 'LockSimpleOpen'} size={16} />
            </IconButton>
          </li>
        ))}
      </ol>
      <Popover.Portal>
        <Popover.Positioner className="positioner" collisionPadding={8} {...over.positioner}>
          <Popover.Popup className="popover" aria-label={`Color ${open.at + 1}`} {...over.popup}>
            {current && (
              <ColorPad
                value={current.hex}
                film={[]}
                onChange={(hex) =>
                  edit('Change color', setColor(palette, current.at, hex), `color-${current.at}`)
                }
              />
            )}
            {current && (
              <Origin trace={traces[open.at] ?? []} hex={current.hex} duration={duration} />
            )}
            <div className="row">
              <IconButton
                label="Move up"
                side="top"
                disabled={open.at === 0}
                onClick={() => move(-1)}
              >
                <Icon name="ArrowUp" size={16} />
              </IconButton>
              <IconButton
                label="Move down"
                side="top"
                disabled={open.at >= colors.length - 1}
                onClick={() => move(1)}
              >
                <Icon name="ArrowDown" size={16} />
              </IconButton>
              <Button
                className="button quiet push"
                disabled={colors.length <= 2}
                focusableWhenDisabled
                onClick={() => {
                  edit('Remove color', removeColor(colors, open.at));
                  setOpen({ ...open, isOpen: false });
                }}
              >
                <Icon name="Trash" size={14} /> Remove
              </Button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Which settings of color can be seen. Not worked out anew for every step of a slider. */
function useColorUse(): ColorUse {
  const doc = useDoc();
  const film = useFilm();
  const poster = usePoster();
  const { book } = useFonts();
  const { snap } = doc.palette;
  const isEmpty = !poster || !book || film.expected !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: only these change the answer
  return useMemo(
    () =>
      isEmpty
        ? { palette: true, tone: true }
        : colorUse(doc, { samples: poster.samples, duration: film.duration }, book),
    [isEmpty, doc.art, snap, film, book],
  );
}

export function ColorPanel() {
  const { palette, paper, art } = useDoc();
  const poster = usePoster();
  const colors = poster?.scene.palette ?? [];
  const film = colors.map(({ hex }) => hex);
  const frames = useMemo(() => poster?.samples.filter((s) => s !== null) ?? [], [poster]);
  const marked = useStudio(markedFrame);
  const composition = compositionOf(art.composition);
  const use = useColorUse();
  const isUnused = !use.palette && !use.tone;
  const isOfFrames = !use.palette && use.tone && composition.usesMethod && !palette.snap;
  const isArranged = palette.arranged.length > 0;
  const isOwn = !PAPERS.some(([value]) => value === paper);
  const isChanged = patch(palette, DEFAULT_PALETTE) !== palette;
  const paperPart = (
    <Section title="Paper">
      {composition.ground ? (
        <p className="secondary">
          {composition.label} colors the whole sheet itself, so no paper is seen.
        </p>
      ) : (
        <>
          <RadioGroup
            className="papers"
            aria-label="Paper"
            value={isOwn ? 'own' : paper}
            onValueChange={(value) =>
              value !== 'own' && studio.edit('Paper', setPaper(value as string))
            }
          >
            {PAPERS.map(([value, label]) => (
              <Radio.Root
                key={value}
                value={value}
                className="paper-option"
                aria-label={label}
                title={label}
              >
                <span className="chip" style={{ background: paperHex(value, frames) }} />
              </Radio.Root>
            ))}
          </RadioGroup>
          <ColorField
            label="Own color"
            value={paperHex(paper, frames)}
            film={film}
            onChange={(hex) => studio.edit('Paper', setPaper(hex), 'paper')}
          />
        </>
      )}
    </Section>
  );
  return (
    <>
      {isUnused && paperPart}
      <Section
        title="Palette of the film"
        action={
          isChanged && (
            <Button
              className="button quiet"
              onClick={(event) => {
                focusBeside(event.currentTarget);
                edit('Reset colors', DEFAULT_PALETTE);
              }}
            >
              Reset
            </Button>
          )
        }
      >
        {isUnused && (
          <p className="secondary">
            {composition.label} shows pictures as they are, so changing these colors changes nothing
            on the poster.
          </p>
        )}
        {isOfFrames && (
          <p className="secondary">
            Every frame shows a color of its own, and not one of these.{' '}
            <Button
              className="link"
              onClick={(event) => {
                focusBeside(event.currentTarget);
                edit('Only palette colors', { snap: true });
              }}
            >
              Use these colors
            </Button>
          </p>
        )}
        <PaletteList {...{ colors, frames }} />
        <div className="row">
          <Button
            className="button quiet"
            disabled={isArranged}
            focusableWhenDisabled
            onClick={() => edit('Other colors', { variant: (palette.variant + 1) % 1000 })}
          >
            <Icon name="Shuffle" size={14} /> Other colors
          </Button>
          <Button
            className="button quiet"
            title={marked && `Adds ${frameHex(marked, art.method)}, the color of the marked frame`}
            disabled={!marked || colors.length === 0 || colors.length >= MOST}
            focusableWhenDisabled
            onClick={() =>
              marked && edit('Add color', addColor(colors, frameHex(marked, art.method)))
            }
          >
            <Icon name="Plus" size={14} /> Add color
          </Button>
          <Button className="button quiet" onClick={() => void copyText(film.join(', '))}>
            <Icon name="Copy" size={14} /> Copy all
          </Button>
        </div>
        <Range
          label="Number of colors"
          value={palette.size}
          isWhole
          {...{ min: 2, max: MOST, step: 1, usual: DEFAULT_PALETTE.size }}
          onChange={(size) => edit('Number of colors', { size }, 'size')}
        />
        <Picker
          label="Order"
          value={palette.order}
          options={ORDERS}
          onChange={(order) =>
            edit(
              'Order of colors',
              order === 'custom' ? arrangeColors(colors) : { order, ...releaseOrder(palette) },
            )
          }
        />
        {isArranged && (
          <p className="secondary">
            Your own order keeps these colors. Choose another order to find other ones.
          </p>
        )}
      </Section>
      {!isUnused && paperPart}
      {use.tone && (
        <Section title="Tone">
          <Range
            label="Lightness"
            value={palette.lightness}
            {...{ min: -0.3, max: 0.3, step: 0.01, usual: 0, unit: '%' }}
            onChange={(lightness) => edit('Lightness', { lightness }, 'lightness')}
          />
          <Range
            label="Contrast"
            value={palette.contrast}
            {...{ min: 0.4, max: 2, step: 0.01, usual: 1, unit: '%' }}
            onChange={(contrast) => edit('Contrast', { contrast }, 'contrast')}
          />
          <Range
            label="Saturation"
            value={palette.saturation}
            {...{ min: 0, max: 2, step: 0.01, usual: 1, unit: '%' }}
            onChange={(saturation) => edit('Saturation', { saturation }, 'saturation')}
          />
          {composition.usesMethod && (
            <Toggle
              label="Only colors of the palette"
              note="Each frame takes the one closest to it"
              value={palette.snap}
              onChange={(snap) => edit('Only palette colors', { snap })}
            />
          )}
        </Section>
      )}
      <Section title="How colors are found" isFolded>
        <Range
          label="Weight of colorful areas"
          disabled={isArranged}
          value={palette.hueWeight}
          {...{ min: 1, max: 6, step: 0.1, usual: DEFAULT_PALETTE.hueWeight }}
          onChange={(hueWeight) => edit('Weight of colorful areas', { hueWeight }, 'hue-weight')}
        />
        <Range
          label="Weight of light areas"
          disabled={isArranged}
          value={palette.lightWeight}
          {...{ min: -1, max: 1, step: 0.05, usual: 0, unit: '%' }}
          onChange={(lightWeight) => edit('Weight of light areas', { lightWeight }, 'light-weight')}
        />
        <Range
          label="Merge similar colors"
          disabled={isArranged}
          value={palette.merge}
          {...{ min: 0, max: 0.2, step: 0.005, usual: DEFAULT_PALETTE.merge }}
          onChange={(merge) => edit('Merge similar colors', { merge }, 'merge')}
        />
        <Toggle
          label="Without near black"
          disabled={isArranged}
          value={palette.skipDark}
          onChange={(skipDark) => edit('Without near black', { skipDark })}
        />
        <Toggle
          label="Without near white"
          disabled={isArranged}
          value={palette.skipLight}
          onChange={(skipLight) => edit('Without near white', { skipLight })}
        />
      </Section>
    </>
  );
}
