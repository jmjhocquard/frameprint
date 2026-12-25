import { Button } from '@base-ui/react/button';
import { useState } from 'react';
import { frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import type {
  Element,
  FigureElement,
  PictureElement,
  Place,
  SwatchElement,
  TextElement,
  TextStyle,
} from '../doc/document.ts';
import {
  align,
  clearStyle,
  distribute,
  type Edge,
  patch,
  reorder,
  resetPlaces,
  type Shift,
  setElement,
  setStyle,
  turnSheet,
} from '../doc/edit.ts';
import {
  convert,
  DPI,
  type Format,
  formatProblem,
  MAX_BLEED,
  PRESETS,
  pixelSize,
  presetOf,
  type Unit,
} from '../doc/format.ts';
import { styleOf } from '../poster/compose.ts';
import { isDemo } from '../state/film.ts';
import { canRead, fileOf, selectedElements } from '../state/studio.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { markedFrame, studio, useDoc, useFilm, usePoster, useStudio } from './context.ts';
import {
  ColorField,
  copyText,
  NumberInput,
  type Option,
  Picker,
  Range,
  Section,
  Segments,
  TextInput,
  Toggle,
} from './fields.tsx';
import { chooseFile, VIDEO_TYPES } from './files.ts';
import { selectionName } from './names.ts';
import { METHODS } from './panels/Artwork.tsx';
import { movePlaces, placesNow } from './places.ts';
import { duplicateSelected, removeSelected } from './shortcuts.ts';
import { TypeControls } from './TypeControls.tsx';
import { editField, focusStage } from './ui.ts';

export function Inspector() {
  const elements = useStudio(selectedElements);
  if (elements.length === 0) {
    return (
      <>
        <FormatSection />
        <FrameSection />
        <FilmSection />
      </>
    );
  }
  const only = elements.length === 1 ? (elements[0] as Element) : null;
  return (
    <>
      <div className="inspector-head">
        <h2>{selectionName(elements)}</h2>
        <IconButton label="Duplicate" disabled={only?.kind === 'art'} onClick={duplicateSelected}>
          <Icon name="Copy" size={16} />
        </IconButton>
        <IconButton
          label="Remove"
          disabled={elements.every(({ locked }) => locked)}
          onClick={() => {
            removeSelected();
            focusStage();
          }}
        >
          <Icon name="Trash" size={16} />
        </IconButton>
        <IconButton
          label="Done"
          onClick={() => {
            studio.select([]);
            focusStage();
          }}
        >
          <Icon name="X" size={16} />
        </IconButton>
      </div>
      {only?.locked ? (
        <p className="secondary">
          This is locked.{' '}
          <Button
            className="link"
            onClick={() => studio.edit('Unlock', setElement(only.id, { locked: false }))}
          >
            Unlock it
          </Button>{' '}
          to change it.
        </p>
      ) : (
        <>
          {only && <OwnSettings element={only} />}
          <PlaceSection elements={elements} />
        </>
      )}
    </>
  );
}

/* A selected element */

const SOFT: readonly Option<'ink' | 'quiet' | 'own'>[] = [
  { value: 'ink', label: 'Ink' },
  { value: 'quiet', label: 'Quiet' },
  { value: 'own', label: 'Color' },
];

/** Ink and its quieter mix follow the paper. Another color stays what it is. */
function InkField(props: { value: string; onChange: (color: string, key?: string) => void }) {
  const { value, onChange } = props;
  const poster = usePoster();
  const { ink = '#1b1b1c', palette = [] } = poster?.scene ?? {};
  const kind = value === 'ink' || value === 'quiet' ? value : 'own';
  return (
    <>
      <Segments
        label="Color"
        value={kind}
        options={SOFT}
        onChange={(next) => onChange(next === 'own' ? (palette[0]?.hex ?? ink) : next)}
      />
      {kind === 'own' && (
        <ColorField
          label="Own color"
          value={value}
          film={palette.map(({ hex }) => hex)}
          onChange={(hex) => onChange(hex, 'color')}
        />
      )}
    </>
  );
}

function OwnSettings({ element }: { element: Element }) {
  switch (element.kind) {
    case 'art':
      return null;
    case 'text':
      return <TextSettings element={element} />;
    case 'picture':
      return <PictureSettings element={element} />;
    case 'swatches':
      return <SwatchSettings element={element} />;
    case 'figure':
      return <FigureSettings element={element} />;
  }
}

const ALIGNS: readonly Option<TextStyle['align']>[] = [
  { value: 'left', label: 'Left', icon: 'TextAlignLeft' },
  { value: 'center', label: 'Center', icon: 'TextAlignCenter' },
  { value: 'right', label: 'Right', icon: 'TextAlignRight' },
];
const TURNS: readonly Option<TextStyle['turn']>[] = [
  { value: 'none', label: 'Level' },
  { value: 'up', label: 'Upward' },
  { value: 'down', label: 'Downward' },
];

function TextSettings({ element }: { element: TextElement }) {
  const { id, source, style } = element;
  const { type } = useDoc();
  const poster = usePoster();
  const layer = poster?.scene.layers.find((l) => l.id === id);
  const full = styleOf(element, type);
  const change = (label: string, next: Partial<TextStyle>, key?: string) =>
    studio.edit(label, setStyle(id, next), key ? `${id}-${key}` : null);
  const hasOwn = Object.keys(style).length > 0;
  const size = style.size ?? layer?.size ?? 0.03;
  return (
    <>
      <Section
        title="Text"
        action={
          hasOwn && (
            <Button
              className="button quiet"
              onClick={() => studio.edit('Reset text', clearStyle(id))}
            >
              Reset
            </Button>
          )
        }
      >
        {source === 'free' ? (
          <TextInput
            isLong
            label="Words"
            field="own-text"
            value={element.text}
            onChange={(text) => studio.edit('Text', setElement(id, { text }), `${id}-words`)}
          />
        ) : source === 'facts' ? (
          <p className="secondary">These are measured, so they cannot be written by hand.</p>
        ) : (
          <Button className="button" onClick={() => editField(source)}>
            <Icon name="PencilSimple" size={14} /> Edit words
          </Button>
        )}
        <Toggle
          label="Size to fit"
          note={element.place ? 'As large as its box allows' : 'The layout decides'}
          value={!style.size}
          onChange={(fits) => change('Size to fit', { size: fits ? null : size })}
        />
        {style.size != null && (
          <Range
            label="Size"
            value={style.size}
            {...{ min: 0.004, max: 0.6, step: 0.001, usual: layer?.size ?? style.size, unit: '%' }}
            onChange={(next) => change('Size', { size: next }, 'size')}
          />
        )}
        <Segments
          label="Alignment"
          value={full.align}
          options={ALIGNS}
          onChange={(next) => change('Alignment', { align: next })}
        />
        <InkField
          value={full.color}
          onChange={(color, key) => change('Text color', { color }, key)}
        />
        {element.place && (
          <>
            <Segments
              label="Direction"
              value={full.turn}
              options={TURNS}
              onChange={(turn) => change('Direction', { turn })}
            />
            <Toggle
              label="Break long lines"
              value={full.wrap}
              onChange={(wrap) => change('Break long lines', { wrap })}
            />
          </>
        )}
      </Section>
      <Section title="Letters" isFolded>
        <TypeControls
          style={full}
          usual={styleOf({ ...element, style: {} }, type)}
          onChange={change}
        />
      </Section>
    </>
  );
}

function PictureSettings({ element }: { element: PictureElement }) {
  const { id, focus, zoom, time } = element;
  const frame = useStudio(markedFrame);
  const change = (label: string, next: Partial<PictureElement>, key: string) =>
    studio.edit(label, setElement<PictureElement>(id, next), `${id}-${key}`);
  return (
    <Section title="Picture">
      <p className="secondary number">Frame at {formatTime(time)}</p>
      <Button
        className="button"
        disabled={!frame || frame.time === time}
        onClick={() => frame && change('Other frame', { time: frame.time }, 'time')}
      >
        Use the marked frame
      </Button>
      <Range
        label="Zoom"
        value={zoom}
        {...{ min: 1, max: 6, step: 0.05, usual: 1, unit: '%' }}
        onChange={(next) => change('Zoom', { zoom: next }, 'zoom')}
      />
      <Range
        label="Part shown, across"
        value={focus[0]}
        {...{ min: 0, max: 1, step: 0.01, usual: 0.5, unit: '%' }}
        onChange={(x) => change('Part shown', { focus: [x, focus[1]] }, 'focus-x')}
      />
      <Range
        label="Part shown, down"
        value={focus[1]}
        {...{ min: 0, max: 1, step: 0.01, usual: 0.5, unit: '%' }}
        onChange={(y) => change('Part shown', { focus: [focus[0], y] }, 'focus-y')}
      />
    </Section>
  );
}

function SwatchSettings({ element }: { element: SwatchElement }) {
  const { id, direction, labels } = element;
  return (
    <Section title="Palette">
      <Segments
        label="Direction"
        value={direction}
        options={[
          { value: 'across', label: 'Across' },
          { value: 'down', label: 'Down' },
        ]}
        onChange={(next) =>
          studio.edit('Direction', setElement<SwatchElement>(id, { direction: next }))
        }
      />
      <Toggle
        label="Show color values"
        value={labels}
        onChange={(next) =>
          studio.edit('Color values', setElement<SwatchElement>(id, { labels: next }))
        }
      />
    </Section>
  );
}

function FigureSettings({ element }: { element: FigureElement }) {
  const { id, figure, color, stroke } = element;
  const change = (label: string, next: Partial<FigureElement>, key?: string) =>
    studio.edit(label, setElement<FigureElement>(id, next), key ? `${id}-${key}` : null);
  return (
    <Section title="Shape">
      <InkField value={color} onChange={(next, key) => change('Color', { color: next }, key)} />
      {(figure === 'rule' || figure === 'frame') && (
        <Range
          label="Thickness"
          value={stroke}
          {...{ min: 0.0005, max: 0.08, step: 0.0005, usual: 0.004, unit: '%' }}
          onChange={(next) => change('Thickness', { stroke: next }, 'stroke')}
        />
      )}
    </Section>
  );
}

const EDGES: readonly (readonly [edge: Edge, label: string, icon: IconName])[] = [
  ['left', 'Align left', 'AlignLeftSimple'],
  ['center', 'Center across', 'AlignCenterHorizontalSimple'],
  ['right', 'Align right', 'AlignRightSimple'],
  ['top', 'Align top', 'AlignTopSimple'],
  ['middle', 'Center down', 'AlignCenterVerticalSimple'],
  ['bottom', 'Align bottom', 'AlignBottomSimple'],
];
const SHIFTS: readonly (readonly [shift: Shift, label: string])[] = [
  ['front', 'To front'],
  ['forward', 'Forward'],
  ['backward', 'Back'],
  ['back', 'To back'],
];

/** Where the selection stands on the sheet, in the unit of the format. */
function PlaceSection({ elements }: { elements: readonly Element[] }) {
  const { format } = useDoc();
  const poster = usePoster();
  const free = elements.filter(({ locked }) => !locked);
  const ids = free.map(({ id }) => id);
  // `poster` is what the places are read from, so they are read again when it changes.
  const placed = poster ? placesNow(ids) : [];
  const only = elements.length === 1 && placed.length === 1 ? elements[0] : undefined;
  const { place } = placed[0] ?? {};
  const step = { mm: 0.5, in: 0.02, px: 1 }[format.unit];
  const field = (label: string, key: keyof Place, side: number) => (
    <NumberInput
      label={label}
      unit={format.unit}
      value={Number(((place as Place)[key] * side).toFixed(format.unit === 'in' ? 3 : 2))}
      min={key === 'w' || key === 'h' ? step : side * -1.9}
      max={side * 2.9}
      step={step}
      onChange={(value) =>
        only &&
        movePlaces(
          'Place',
          [{ id: only.id, place: { ...(place as Place), [key]: value / side } }],
          `place-${only.id}-${key}`,
        )
      }
    />
  );
  const isMoved = free.some(({ place: own, rotation }) => own !== null || rotation !== 0);
  return (
    <Section
      title="Place"
      action={
        isMoved && (
          <Button
            className="button quiet"
            onClick={() => studio.edit('Reset place', resetPlaces(ids))}
          >
            Reset
          </Button>
        )
      }
    >
      <fieldset className="button-row" disabled={placed.length === 0}>
        <legend className="visually-hidden">
          {placed.length > 1 ? 'Line up with each other' : 'Line up with the sheet'}
        </legend>
        {EDGES.map(([edge, label, icon]) => (
          <IconButton
            key={edge}
            label={label}
            onClick={() => movePlaces('Align', align(placed, edge))}
          >
            <Icon name={icon} size={16} />
          </IconButton>
        ))}
      </fieldset>
      {placed.length > 2 && (
        <div className="row">
          <Button
            className="button quiet"
            onClick={() => movePlaces('Distribute', distribute(placed, 'x'))}
          >
            Even gaps across
          </Button>
          <Button
            className="button quiet"
            onClick={() => movePlaces('Distribute', distribute(placed, 'y'))}
          >
            Even gaps down
          </Button>
        </div>
      )}
      {only && place && (
        <>
          <div className="number-grid">
            {field('X', 'x', format.width)}
            {field('Y', 'y', format.height)}
            {field('Width', 'w', format.width)}
            {field('Height', 'h', format.height)}
          </div>
          <Range
            label="Rotation"
            value={only.rotation}
            {...{ min: -180, max: 180, step: 1, usual: 0, unit: '°' }}
            onChange={(rotation) =>
              studio.edit('Rotate', setElement(only.id, { rotation }), `${only.id}-rotation`)
            }
          />
          <Range
            label="Opacity"
            value={only.opacity}
            {...{ min: 0, max: 1, step: 0.01, usual: 1, unit: '%' }}
            onChange={(opacity) =>
              studio.edit('Opacity', setElement(only.id, { opacity }), `${only.id}-opacity`)
            }
          />
          <fieldset className="button-row">
            <legend className="field-name">Layer</legend>
            {SHIFTS.map(([shift, label]) => (
              <Button
                key={shift}
                className="button quiet"
                onClick={() => studio.edit(label, reorder(only.id, shift))}
              >
                {label}
              </Button>
            ))}
          </fieldset>
        </>
      )}
    </Section>
  );
}

/* The sheet */

const UNITS: readonly Option<Unit>[] = [
  { value: 'mm', label: 'mm' },
  { value: 'in', label: 'in' },
  { value: 'px', label: 'px' },
];

function FormatSection() {
  const { format } = useDoc();
  /** Sizes that cannot be made yet, while they are being typed. */
  const [draft, setDraft] = useState<Format | null>(null);
  const shown = draft ?? format;
  const problem = draft && formatProblem(draft);
  const { width, height, unit, dpi, bleed } = shown;
  const pixels = pixelSize(shown);
  const isWide = width > height;
  const preset = presetOf(format);
  const change = (label: string, next: Partial<Format>, key?: string) => {
    const wanted = { ...shown, ...next };
    if (formatProblem(wanted)) return setDraft(wanted);
    setDraft(null);
    studio.edit(label, (doc) => patch(doc, { format: wanted }), key ?? null);
  };
  const toUnit = (next: Unit) =>
    change('Unit', {
      ...{ unit: next, width: convert(width, unit, next, dpi) },
      height: convert(height, unit, next, dpi),
    });
  const side = (label: string, key: 'width' | 'height') => (
    <NumberInput
      {...{ label, unit, min: 0, max: 100_000 }}
      step={{ mm: 1, in: 0.5, px: 10 }[unit]}
      value={shown[key]}
      onChange={(value) => change('Size', { [key]: value }, key)}
    />
  );
  return (
    <Section title="Format">
      <div className="with-button">
        <Picker
          isBare
          label="Format"
          value={preset?.id ?? 'own'}
          options={[
            ...PRESETS.map(({ id, label }) => ({ value: id, label })),
            { value: 'own', label: 'Own size' },
          ]}
          onChange={(id) => {
            const next = PRESETS.find((p) => p.id === id);
            if (!next) return;
            const [short, long] = [next.width, next.height];
            change(`Format ${next.label}`, {
              ...(isWide ? { width: long, height: short } : { width: short, height: long }),
              unit: next.unit,
            });
          }}
        />
        <IconButton
          label={isWide ? 'Turn upright' : 'Turn on its side'}
          onClick={() => {
            setDraft(null);
            studio.edit('Turn sheet', turnSheet);
          }}
        >
          <Icon name="DeviceRotate" size={18} />
        </IconButton>
      </div>
      <div className="number-grid">
        {side('Width', 'width')}
        {side('Height', 'height')}
      </div>
      <Segments label="Unit" value={unit} options={UNITS} onChange={toUnit} />
      {unit !== 'px' && (
        <NumberInput
          label="Resolution"
          unit="dpi"
          value={dpi}
          {...{ min: DPI.min, max: DPI.max, step: 10 }}
          onChange={(next) => change('Resolution', { dpi: next }, 'dpi')}
        />
      )}
      <NumberInput
        label="Bleed"
        unit="mm"
        value={bleed}
        {...{ min: 0, max: MAX_BLEED, step: 0.5 }}
        onChange={(next) => change('Bleed', { bleed: next }, 'bleed')}
      />
      {problem ? (
        <p className="problem" role="alert">
          {problem} The poster keeps its last size until then.
        </p>
      ) : (
        <p className="secondary number">
          {pixels.width} × {pixels.height} pixels
        </p>
      )}
    </Section>
  );
}

/* The film */

function FrameSection() {
  const frame = useStudio(markedFrame);
  const { method } = useDoc().art;
  if (!frame) return null;
  const reading = frameHex(frame, method);
  const colors = frame.palette.map(({ rgb }) => frameHex({ ...frame, vivid: rgb }, 'vivid'));
  return (
    <Section title="Marked frame">
      <div className="marked">
        {frame.picture && <img src={frame.picture} alt="" />}
        <div className="marked-facts">
          <span className="number">{formatTime(frame.time)}</span>
          <Button
            className="button quiet number"
            aria-label={`Copy ${reading}, the ${method} color`}
            title={METHODS.find(({ value }) => value === method)?.label}
            onClick={() => void copyText(reading)}
          >
            <span className="chip" style={{ background: reading }} />
            {reading}
          </Button>
        </div>
      </div>
      <div className="chips">
        {colors.map((hex, i) => (
          <Button
            // Two main colors can round to the same value.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={i}
            className="chip"
            style={{ background: hex }}
            aria-label={`Copy ${hex}`}
            title={hex}
            onClick={() => void copyText(hex)}
          />
        ))}
      </div>
    </Section>
  );
}

const ACCURACY = {
  exact: 'Frames were found by the times that are written in the file.',
  checked: 'The browser found the frames, and their times agree with the file.',
  unverified: 'This browser does not say which frame it shows, so times can be off by a frame.',
} as const;

function FilmSection() {
  const film = useFilm();
  const file = useStudio(fileOf);
  const isReadable = useStudio(canRead);
  const isBusy = useStudio((state) => state.job !== null);
  if (isDemo(film)) return null;
  const { name, width, height, duration, rate, coding, accuracy, keepBars, crop } = film;
  return (
    <Section title="Film">
      <p className="film-name">{name}</p>
      <p className="secondary number">
        {width} × {height}, {formatTime(duration)}
        {rate > 0 && `, ${Number(rate.toFixed(2))} pictures per second`}, {coding}
      </p>
      <p className="secondary">{ACCURACY[accuracy]}</p>
      {(crop || keepBars) && file && (
        <Toggle
          label="Black bars are part of the picture"
          value={keepBars}
          disabled={isBusy}
          onChange={(keep) => void studio.setKeepBars(keep)}
        />
      )}
      {!isReadable && (
        <>
          <p className="secondary">
            The video itself is never stored. Choose it again to read more frames, or to export
            sharp pictures.
          </p>
          <Button
            className="button"
            onClick={() =>
              void chooseFile(VIDEO_TYPES).then((chosen) => chosen && studio.reconnect(chosen))
            }
          >
            Choose the video again
          </Button>
        </>
      )}
    </Section>
  );
}
