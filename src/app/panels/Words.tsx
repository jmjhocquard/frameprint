import { Button } from '@base-ui/react/button';
import type { Field, TextElement } from '../../doc/document.ts';
import { FIELDS } from '../../doc/document.ts';
import { setElement, setField } from '../../doc/edit.ts';
import { compositionOf } from '../../poster/compositions/index.ts';
import { Icon } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { studio, useDoc } from '../context.ts';
import { Section, TextInput } from '../fields.tsx';
import { FIELD_NAMES } from '../names.ts';
import { add } from '../shortcuts.ts';

const HINTS: Partial<Record<Field, string>> = {
  ...{ year: 'e.g. 1927', runtime: 'e.g. 98 minutes', country: 'e.g. Germany' },
};
const LONG: readonly Field[] = ['title', 'credits', 'notes'];

/** Shows or hides an element without taking away its words. */
function Eye({ element, name }: { element: TextElement; name: string }) {
  const { id, visible } = element;
  return (
    <IconButton
      label={visible ? `Hide ${name.toLowerCase()}` : `Show ${name.toLowerCase()}`}
      onClick={() =>
        studio.edit(
          visible ? `Hide ${name}` : `Show ${name}`,
          setElement(id, { visible: !visible }),
        )
      }
    >
      <Icon name={visible ? 'Eye' : 'EyeSlash'} size={16} />
    </IconButton>
  );
}

export function WordsPanel() {
  const { fields, elements, art } = useDoc();
  const composition = compositionOf(art.composition);
  const textOf = (source: string) =>
    elements.find((e): e is TextElement => e.kind === 'text' && e.id === source);
  const facts = textOf('facts');
  return (
    <>
      <p className="secondary">
        You write these yourself: nothing is looked up. Empty ones take no room on the poster.
      </p>
      <div className="words">
        {FIELDS.map((field) => {
          const element = textOf(field);
          const name = FIELD_NAMES[field];
          return (
            <div key={field} className="word-row">
              <TextInput
                label={name}
                value={fields[field]}
                placeholder={HINTS[field]}
                isLong={LONG.includes(field)}
                field={field}
                onChange={(value) => studio.edit(name, setField(field, value), `field-${field}`)}
              />
              {element && <Eye element={element} name={name} />}
            </div>
          );
        })}
        {composition.drawsTitle && (
          <p className="secondary">{composition.label} draws the title as part of the artwork.</p>
        )}
        {facts && (
          <div className="word-row fact-row">
            <span>
              Film facts
              <span className="note secondary">
                Length, number of frames and how they were read, always as measured
              </span>
            </span>
            <Eye element={facts} name="Film facts" />
          </div>
        )}
      </div>
      <Section title="More text">
        <Button
          className="button"
          onClick={() => add({ kind: 'text', text: 'New text' }, 'Add text')}
        >
          <Icon name="Plus" size={14} /> Add text
        </Button>
      </Section>
    </>
  );
}
