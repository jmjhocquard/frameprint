import { Button } from '@base-ui/react/button';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useMemo, useState } from 'react';
import type { Layout, PosterDoc } from '../../doc/document.ts';
import { isBuiltIn, patch, resetPlaces, setIn, turnSheet } from '../../doc/edit.ts';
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
} from '../../doc/format.ts';
import { compositionOf } from '../../poster/compositions/index.ts';
import { bleedsOf } from '../../poster/compositions/kit.ts';
import { SCHEMES, type Scheme, schemeOf } from '../../poster/schemes.ts';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { studio, useDoc } from '../context.ts';
import { NumberInput, type Option, Picker, Range, Section, Segments, Toggle } from '../fields.tsx';
import { Thumb } from '../Thumb.tsx';
import { focusBeside } from '../ui.ts';

const change = (label: string, layout: Partial<Layout>, key?: string) =>
  studio.edit(label, setIn('layout', layout), key ?? null);

function SchemeOption({ scheme, base }: { scheme: Scheme; base: PosterDoc }) {
  const { id, label, note } = scheme;
  const shown = useMemo(() => ({ ...base, layout: { ...base.layout, scheme: id } }), [base, id]);
  return (
    <Radio.Root value={id} className="art-option" title={note}>
      <Thumb doc={shown} side={96} />
      <span>{label}</span>
    </Radio.Root>
  );
}

function LayoutSection() {
  const doc = useDoc();
  const { layout, elements } = doc;
  const chosen = compositionOf(doc.art.composition);
  const bleeds = bleedsOf(chosen, doc.art.params[chosen.id], doc.edition);
  const { artShares, usesGap, edges } = schemeOf(layout.scheme);
  const [least, most] = artShares ?? [0.3, 0.95];
  const within = (share: number) => Math.min(most, Math.max(least, share));
  // Added elements, and copies, have no place in a layout that they could go back to.
  const moved = elements.filter((e) => e.place && isBuiltIn(e));
  // The layouts show themselves, so nothing that was moved by hand stands in their way.
  const base = useMemo(
    () => resetPlaces(doc.elements.filter(isBuiltIn).map(({ id }) => id))(doc),
    [doc],
  );
  return (
    <>
      <Section title="Layout">
        <RadioGroup
          className="art-options"
          aria-label="Layout"
          value={layout.scheme}
          onValueChange={(scheme) => change('Layout', { scheme: scheme as string })}
        >
          {SCHEMES.map((scheme) => (
            <SchemeOption key={scheme.id} {...{ scheme, base }} />
          ))}
        </RadioGroup>
        {moved.length > 0 && (
          <p className="secondary">
            {moved.length === 1 ? 'One element was' : `${moved.length} elements were`} moved by hand
            and will not follow the layout.{' '}
            <Button
              className="link"
              onClick={(event) => {
                focusBeside(event.currentTarget);
                studio.edit('Reset places', resetPlaces(moved.map(({ id }) => id)));
              }}
            >
              Put them back
            </Button>
          </p>
        )}
      </Section>
      <Section title="Spacing">
        <Range
          label="Margin"
          value={layout.margin}
          {...{ min: 0, max: 0.2, step: 0.005, usual: 0.05, unit: '%' }}
          onChange={(margin) => change('Margin', { margin }, 'margin')}
        />
        <Range
          label="Space between"
          disabled={!usesGap}
          value={layout.gap}
          {...{ min: 0, max: 0.2, step: 0.005, usual: 0.04, unit: '%' }}
          onChange={(gap) => change('Space between', { gap }, 'gap')}
        />
        <Range
          label="Size of the artwork"
          disabled={!artShares}
          value={within(layout.artShare)}
          {...{ min: least, max: most, step: 0.01, usual: within(0.8), unit: '%' }}
          onChange={(artShare) => change('Size of the artwork', { artShare }, 'art-share')}
        />
        <Toggle
          label="Run to the edges"
          note={edges ?? (bleeds ? undefined : `${chosen.label} always keeps its margin.`)}
          disabled={edges !== undefined || !bleeds}
          value={edges === undefined && bleeds && layout.fullBleed}
          onChange={(fullBleed) => change('Run to the edges', { fullBleed })}
        />
        <Toggle
          label="Say what names are"
          note="Such as Director and Year, before the details"
          value={layout.labels}
          onChange={(labels) => change('Labels', { labels })}
        />
        <Toggle
          label="Say how it was made"
          note="In the small print, beside the running time"
          value={layout.facts === 'full'}
          onChange={(full) => change('Small print', { facts: full ? 'full' : 'short' })}
        />
      </Section>
    </>
  );
}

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

/** The paper, and how the parts of the poster stand on it. */
export function SheetPanel() {
  return (
    <>
      <FormatSection />
      <LayoutSection />
    </>
  );
}
