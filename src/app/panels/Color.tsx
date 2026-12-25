import { Button } from '@base-ui/react/button';
import { Popover } from '@base-ui/react/popover';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useMemo } from 'react';
import type { PaletteSettings } from '../../doc/document.ts';
import { DEFAULT_PALETTE } from '../../doc/document.ts';
import { patch, setIn, setPaper } from '../../doc/edit.ts';
import { compositionOf } from '../../poster/compositions/index.ts';
import { type PaletteColor, paperHex } from '../../poster/palette.ts';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { studio, useDoc, usePoster } from '../context.ts';
import { ColorField, ColorPad, copyText, Picker, Range, Section, Toggle } from '../fields.tsx';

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

const edit = (label: string, change: Partial<PaletteSettings>, key?: string) =>
  studio.edit(label, setIn('palette', change), key ?? null);

/** Sets the color at a place by hand. `null` leaves it to the film again. */
function fix(fixed: PaletteSettings['fixed'], at: number, hex: string | null) {
  const next = Array.from({ length: Math.max(fixed.length, at + 1) }, (_, i) => fixed[i] ?? null);
  next[at] = hex;
  // Nothing is left over from places that the film decides anyway.
  while (next.length > 0 && next.at(-1) === null) next.pop();
  return next;
}

function PaletteEntry(props: { color: PaletteColor; at: number; colors: readonly PaletteColor[] }) {
  const { color, at, colors } = props;
  const { palette } = useDoc();
  const { hex, share, isFixed } = color;
  const move = (step: -1 | 1) => {
    // An order of one's own needs every color to stay where it is put.
    const all = colors.map((c) => c.hex);
    [all[at], all[at + step]] = [all[at + step] as string, all[at] as string];
    edit('Move color', { order: 'custom', fixed: all });
  };
  return (
    <li className="palette-entry">
      <Popover.Root>
        <Popover.Trigger className="color-trigger" aria-label={`Color ${at + 1}, ${hex}`}>
          <span className="chip large" style={{ background: hex }} />
          <span className="number">{hex.toUpperCase()}</span>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            className="positioner"
            side="right"
            sideOffset={8}
            collisionPadding={8}
          >
            <Popover.Popup className="popover" aria-label={`Color ${at + 1}`}>
              <ColorPad
                value={hex}
                film={[]}
                onChange={(next) =>
                  edit('Change color', { fixed: fix(palette.fixed, at, next) }, `color-${at}`)
                }
              />
              <div className="row">
                <IconButton label="Move up" side="top" disabled={at === 0} onClick={() => move(-1)}>
                  <Icon name="ArrowUp" size={16} />
                </IconButton>
                <IconButton
                  label="Move down"
                  side="top"
                  disabled={at === colors.length - 1}
                  onClick={() => move(1)}
                >
                  <Icon name="ArrowDown" size={16} />
                </IconButton>
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
      <span className="number secondary" title="How much of the film looks like it">
        {Math.round(share * 100)}%
      </span>
      <IconButton
        label={isFixed ? `Leave color ${at + 1} to the film` : `Keep color ${at + 1} as it is`}
        onClick={() =>
          edit(isFixed ? 'Release color' : 'Keep color', {
            fixed: fix(palette.fixed, at, isFixed ? null : hex),
          })
        }
      >
        <Icon name={isFixed ? 'LockSimple' : 'LockSimpleOpen'} size={16} />
      </IconButton>
    </li>
  );
}

export function ColorPanel() {
  const { palette, paper, art } = useDoc();
  const poster = usePoster();
  const colors = poster?.scene.palette ?? [];
  const film = colors.map(({ hex }) => hex);
  const frames = useMemo(() => poster?.samples.filter((s) => s !== null) ?? [], [poster]);
  const composition = compositionOf(art.composition);
  const isOwn = !PAPERS.some(([value]) => value === paper);
  const isChanged = patch(palette, DEFAULT_PALETTE) !== palette;
  return (
    <>
      <Section
        title="Palette of the film"
        action={
          isChanged && (
            <Button className="button quiet" onClick={() => edit('Reset colors', DEFAULT_PALETTE)}>
              Reset
            </Button>
          )
        }
      >
        <ol className="palette">
          {colors.map((color, at) => (
            // A place in the palette stays the same while its color is being changed.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <PaletteEntry key={at} {...{ color, at, colors }} />
          ))}
        </ol>
        <div className="row">
          <Button
            className="button quiet"
            onClick={() => edit('Other colors', { variant: (palette.variant + 1) % 1000 })}
          >
            <Icon name="Shuffle" size={14} /> Other colors
          </Button>
          <Button className="button quiet" onClick={() => void copyText(film.join(', '))}>
            <Icon name="Copy" size={14} /> Copy all
          </Button>
        </div>
        <Range
          label="Number of colors"
          value={palette.size}
          {...{ min: 2, max: 16, step: 1, usual: DEFAULT_PALETTE.size }}
          onChange={(size) => edit('Number of colors', { size }, 'size')}
        />
        <Picker
          label="Order"
          value={palette.order}
          options={ORDERS}
          onChange={(order) =>
            edit('Order of colors', order === 'custom' ? { order, fixed: film } : { order })
          }
        />
      </Section>
      <Section title="Paper">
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
      </Section>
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
      <Section title="How colors are found" isFolded>
        <Range
          label="Weight of colorful areas"
          value={palette.hueWeight}
          {...{ min: 1, max: 6, step: 0.1, usual: DEFAULT_PALETTE.hueWeight }}
          onChange={(hueWeight) => edit('Weight of colorful areas', { hueWeight }, 'hue-weight')}
        />
        <Range
          label="Weight of light areas"
          value={palette.lightWeight}
          {...{ min: -1, max: 1, step: 0.05, usual: 0, unit: '%' }}
          onChange={(lightWeight) => edit('Weight of light areas', { lightWeight }, 'light-weight')}
        />
        <Range
          label="Merge similar colors"
          value={palette.merge}
          {...{ min: 0, max: 0.2, step: 0.005, usual: DEFAULT_PALETTE.merge }}
          onChange={(merge) => edit('Merge similar colors', { merge }, 'merge')}
        />
        <Toggle
          label="Without near black"
          value={palette.skipDark}
          onChange={(skipDark) => edit('Without near black', { skipDark })}
        />
        <Toggle
          label="Without near white"
          value={palette.skipLight}
          onChange={(skipLight) => edit('Without near white', { skipLight })}
        />
      </Section>
    </>
  );
}
