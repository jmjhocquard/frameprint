import { Button } from '@base-ui/react/button';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Method } from '../../core/color.ts';
import { artElement, type PosterDoc } from '../../doc/document.ts';
import { patch, resetParams, setIn, setParam } from '../../doc/edit.ts';
import { COMPOSITIONS, compositionOf } from '../../poster/compositions/index.ts';
import {
  type Composition,
  type Control,
  controlsOf,
  type Group,
  isCounted,
  MOMENT,
  type ParamValues,
  PICK,
  paramOf,
} from '../../poster/compositions/kit.ts';
import { Icon } from '../../ui/Icon.tsx';
import { studio, useDoc } from '../context.ts';
import { Choose, Picker, Range, Section, Toggle } from '../fields.tsx';
import { PicturePicker } from '../PicturePicker.tsx';
import { Thumb } from '../Thumb.tsx';
import { focusBeside } from '../ui.ts';

const GROUPS: readonly { id: Group; title: string }[] = [
  { id: 'Color', title: 'Color fields' },
  { id: 'Photograph', title: 'Photographs' },
  { id: 'Abstract', title: 'Abstract forms' },
  { id: 'Type', title: 'Lettering' },
  { id: 'Analysis', title: 'Analysis' },
];

export const METHODS: readonly { value: Method; label: string }[] = [
  { value: 'vivid', label: 'Vivid: the color that stands out' },
  { value: 'dominant', label: 'Dominant: the largest group' },
  { value: 'average', label: 'Average: all light mixed' },
  { value: 'typical', label: 'Typical: in the middle of all' },
  { value: 'muted', label: 'Muted: the calmest main color' },
  { value: 'highlight', label: 'Highlight: the brightest part' },
  { value: 'shadow', label: 'Shadow: the darkest part' },
];

/** The artwork by itself on a small sheet, so that all of them can be compared. */
const artOnly = (doc: PosterDoc, composition: string): PosterDoc => ({
  ...doc,
  format: { width: 300, height: 400, unit: 'mm', dpi: 72, bleed: 0 },
  art: { ...doc.art, composition },
  layout: { ...doc.layout, scheme: 'bare' },
  elements: [artElement()],
});

function ArtOption({ composition, base }: { composition: Composition; base: PosterDoc }) {
  const { id, label } = composition;
  const shown = useMemo(() => artOnly(base, id), [base, id]);
  return (
    <Radio.Root value={id} className="art-option">
      <Thumb doc={shown} side={96} />
      <span>{label}</span>
    </Radio.Root>
  );
}

function ParamField({ control, values }: { control: Control; values: ParamValues | undefined }) {
  const { composition } = useDoc().art;
  const value = paramOf(control, values);
  const { id, label } = control;
  const change = (next: number | string | boolean) =>
    studio.edit(
      label,
      (doc) => {
        const changed = setParam(composition, id, next)(doc);
        // Whoever looks for a place in the film wants the picture from there.
        return id === MOMENT.id ? setParam(composition, PICK.id, 'hand')(changed) : changed;
      },
      `param-${composition}-${id}`,
    );
  switch (control.kind) {
    case 'range': {
      const { min, max, step, unit, least } = control;
      return (
        <Range
          {...{ label, min, max, step, unit, least }}
          isWhole={isCounted(control)}
          value={value as number}
          usual={control.value}
          onChange={change}
        />
      );
    }
    case 'choice':
      return (
        <Choose
          label={label}
          value={value as string}
          options={control.options.map(([v, name]) => ({ value: v, label: name }))}
          onChange={change}
        />
      );
    case 'switch':
      return <Toggle label={label} value={value as boolean} onChange={change} />;
  }
}

/** The way back to the settings, while the list of artworks has pushed them out of view. */
function BackToSettings({ label }: { label: string }) {
  const place = useRef<HTMLDivElement>(null);
  const [isAway, setAway] = useState(false);
  useEffect(() => {
    const settings = place.current?.previousElementSibling;
    if (!settings) return;
    const observer = new IntersectionObserver((all) => setAway(!all.at(-1)?.isIntersecting), {
      root: settings.parentElement,
    });
    observer.observe(settings);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={place} className="back-to-settings">
      {isAway && (
        <Button
          className="button"
          onClick={() => {
            const settings = place.current?.previousElementSibling;
            settings?.scrollIntoView({ block: 'nearest' });
            settings?.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
          }}
        >
          <Icon name="ArrowUp" size={14} /> Settings of {label}
        </Button>
      )}
    </div>
  );
}

export function ArtworkPanel() {
  const doc = useDoc();
  const { art, palette, paper, selection, type, fields, layout } = doc;
  const chosen = compositionOf(art.composition);
  const values = art.params[chosen.id];
  // What is usual depends on the version in which the poster was begun.
  const controls = controlsOf(chosen, doc.edition);
  const isChanged = controls.some((control) => paramOf(control, values) !== control.value);
  // Only what the small pictures show. Moving a text does not draw them again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  const base = useMemo(
    () => doc,
    [art.method, art.params, palette, paper, selection, type, fields, layout],
  );
  return (
    <>
      <Section
        title={chosen.label}
        action={
          isChanged && (
            <Button
              className="button quiet"
              onClick={(event) => {
                focusBeside(event.currentTarget);
                studio.edit('Reset artwork', resetParams(chosen.id));
              }}
            >
              Reset
            </Button>
          )
        }
      >
        <p className="secondary">{chosen.note}</p>
        <PicturePicker />
        {controls.map((control) => (
          <ParamField key={`${chosen.id}-${control.id}`} {...{ control, values }} />
        ))}
        {chosen.usesMethod && (
          <Picker
            label="Color of a frame"
            value={art.method}
            options={METHODS}
            onChange={(method) => studio.edit('Color of a frame', setIn('art', { method }))}
          />
        )}
      </Section>
      <BackToSettings label={chosen.label} />
      <RadioGroup
        className="art-gallery"
        aria-label="Artwork"
        value={chosen.id}
        onValueChange={(id) =>
          studio.edit('Artwork', (now) =>
            patch(now, { art: patch(now.art, { composition: id as string }) }),
          )
        }
      >
        {GROUPS.map(({ id, title }) => (
          <div key={id} className="art-group">
            <h3>{title}</h3>
            <div className="art-options">
              {COMPOSITIONS.filter(({ group }) => group === id).map((composition) => (
                <ArtOption key={composition.id} {...{ composition, base }} />
              ))}
            </div>
          </div>
        ))}
      </RadioGroup>
    </>
  );
}
