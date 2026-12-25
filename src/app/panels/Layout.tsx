import { Button } from '@base-ui/react/button';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useMemo } from 'react';
import type { Layout, PosterDoc } from '../../doc/document.ts';
import { isBuiltIn, resetPlaces, setIn } from '../../doc/edit.ts';
import { compositionOf } from '../../poster/compositions/index.ts';
import { SCHEMES, type Scheme, schemeOf } from '../../poster/schemes.ts';
import { studio, useDoc } from '../context.ts';
import { Range, Section, Toggle } from '../fields.tsx';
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

export function LayoutPanel() {
  const doc = useDoc();
  const { layout, elements } = doc;
  const { bleeds, label } = compositionOf(doc.art.composition);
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
          note={edges ?? (bleeds ? undefined : `${label} always keeps its margin.`)}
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
      </Section>
    </>
  );
}
