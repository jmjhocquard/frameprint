import { Button } from '@base-ui/react/button';
import { Radio } from '@base-ui/react/radio';
import { RadioGroup } from '@base-ui/react/radio-group';
import { useEffect, useRef, useState } from 'react';
import type { Element, TextElement, Voice } from '../../doc/document.ts';
import { patch, setVoice } from '../../doc/edit.ts';
import { PAIRINGS, type Pairing, usualVoice } from '../../doc/presets.ts';
import { fontUrl } from '../../state/fonts.ts';
import { fonts, studio, useDoc, useFonts } from '../context.ts';
import { Section } from '../fields.tsx';
import { TypeControls } from '../TypeControls.tsx';
import { focusBeside } from '../ui.ts';

/** One line in the letters of a voice, with its weight and its axes. */
function Line({ voice, children }: { voice: Voice; children: string }) {
  const { families } = useFonts();
  const family = families.get(voice.font);
  const { weight, italic } = voice;
  const place = useRef<HTMLSpanElement>(null);
  const [face, setFace] = useState<string | null>(null);
  useEffect(() => {
    const element = place.current;
    if (!family || !element) return;
    let isGone = false;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.at(-1)?.isIntersecting) return;
      observer.disconnect();
      fonts
        .showFace(family, fontUrl, { weight, italic })
        .then((name) => !isGone && setFace(name))
        .catch(() => undefined);
    });
    observer.observe(element);
    return () => {
      isGone = true;
      observer.disconnect();
    };
  }, [family, weight, italic]);
  const axes = Object.entries({ ...voice.axes, wght: voice.weight });
  return (
    <span
      ref={place}
      style={{
        ...(face && { fontFamily: `"${face}"` }),
        fontVariationSettings: axes.map(([tag, value]) => `"${tag}" ${value}`).join(', '),
        letterSpacing: `${voice.tracking / 1000}em`,
        ...(voice.case === 'upper' && { textTransform: 'uppercase' }),
        ...(voice.case === 'lower' && { textTransform: 'lowercase' }),
      }}
    >
      {children}
    </span>
  );
}

const hasOwnFont = (e: Element): e is TextElement =>
  e.kind === 'text' && e.source !== 'free' && e.style.font !== undefined;

const isSameVoice = (a: Voice, b: Voice) => patch(a, b) === a;

export function TypePanel() {
  const doc = useDoc();
  const { type, fields, elements } = doc;
  const title = fields.title.trim() || 'Untitled';
  const chosen = PAIRINGS.find(
    (p) => isSameVoice(type.display, p.type.display) && isSameVoice(type.text, p.type.text),
  );
  const use = (pairing: Pairing) =>
    studio.edit(`Type ${pairing.name}`, (doc) => patch(doc, { type: pairing.type }));
  const own = elements.filter(hasOwnFont).length;
  return (
    <>
      <Section title="Pairings">
        <RadioGroup
          className="pairings"
          aria-label="Pairings"
          value={chosen?.id ?? ''}
          onValueChange={(id) => {
            const pairing = PAIRINGS.find((p) => p.id === id);
            if (pairing) use(pairing);
          }}
        >
          {PAIRINGS.map((pairing) => (
            <Radio.Root key={pairing.id} value={pairing.id} className="pairing">
              <span className="pairing-title">
                <Line voice={pairing.type.display}>{title.slice(0, 40)}</Line>
              </span>
              <span className="pairing-text">
                <Line voice={pairing.type.text}>Directed by, 1927, 98 minutes</Line>
              </span>
              <span className="pairing-name secondary">{pairing.name}</span>
            </Radio.Root>
          ))}
        </RadioGroup>
      </Section>
      {own > 0 && (
        <p className="secondary">
          {own === 1 ? 'One text has' : `${own} texts have`} a font of {own === 1 ? 'its' : 'their'}{' '}
          own and will not change with these.{' '}
          <Button
            className="link"
            onClick={(event) => {
              focusBeside(event.currentTarget);
              studio.edit('One type for all', (doc) =>
                patch(doc, {
                  elements: doc.elements.map((e) => {
                    if (!hasOwnFont(e)) return e;
                    // Weight and axes were chosen for the font that goes away with them.
                    const { font: _, weight: _w, italic: _i, axes: _a, ...style } = e.style;
                    return patch(e, { style });
                  }),
                }),
              );
            }}
          >
            Use these for all
          </Button>
        </p>
      )}
      <Section title="Title" isFolded={false}>
        <TypeControls
          style={type.display}
          usual={usualVoice(type, 'display')}
          preview={(change) => setVoice('display', change)(doc)}
          onChange={(label, change, key) =>
            studio.edit(label, setVoice('display', change), `display-${key}`)
          }
        />
      </Section>
      <Section title="Small text" isFolded>
        <TypeControls
          style={type.text}
          usual={usualVoice(type, 'text')}
          preview={(change) => setVoice('text', change)(doc)}
          onChange={(label, change, key) =>
            studio.edit(label, setVoice('text', change), `text-${key}`)
          }
        />
      </Section>
    </>
  );
}
