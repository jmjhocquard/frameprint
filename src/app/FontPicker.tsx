import { Button } from '@base-ui/react/button';
import { Select } from '@base-ui/react/select';
import { useEffect, useId, useRef, useState } from 'react';
import { fontUrl, isLocal } from '../state/fonts.ts';
import type { FontFamily } from '../type/library.ts';
import { Icon } from '../ui/Icon.tsx';
import { fonts, useFonts } from './context.ts';
import { chooseFile, FONT_TYPES, openFont } from './files.ts';

const CLASSES: readonly (readonly [id: string, title: string])[] = [
  ['local', 'Your fonts'],
  ['sans', 'Sans serif'],
  ['serif', 'Serif'],
  ['slab', 'Slab serif'],
  ['display', 'Display'],
  ['experimental', 'Experimental'],
  ['mono', 'Monospaced'],
  ['script', 'Script'],
  ['blackletter', 'Blackletter'],
];

/** A name set in its own letters, once it has come into view and its font has arrived. */
function Sample({ family }: { family: FontFamily }) {
  const place = useRef<HTMLSpanElement>(null);
  const [face, setFace] = useState<string | null>(null);
  useEffect(() => {
    const element = place.current;
    if (!element) return;
    let isGone = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      // Without its font a name is still readable in the one of the interface.
      fonts
        .showFace(family, fontUrl)
        .then((name) => !isGone && setFace(name))
        .catch(() => undefined);
    });
    observer.observe(element);
    return () => {
      isGone = true;
      observer.disconnect();
    };
  }, [family]);
  return (
    <span ref={place} className="font-sample" style={face ? { fontFamily: `"${face}"` } : {}}>
      {family.family}
    </span>
  );
}

export function FontPicker(props: {
  label: string;
  value: string;
  onChange: (slug: string) => void;
}) {
  const { label, value, onChange } = props;
  const id = useId();
  const { families } = useFonts();
  const all = [...families.values()];
  const groups = CLASSES.map(([kind, title]) => ({
    ...{ kind, title },
    fonts: all
      .filter((family) => family.class === kind)
      .sort((a, b) => a.family.localeCompare(b.family, 'en')),
  })).filter((group) => group.fonts.length > 0);
  const chosen = families.get(value);
  return (
    <div className="font-field">
      <span className="field-name" id={id}>
        {label}
      </span>
      <Select.FilterProvider>
        <Select.Root
          items={all.map(({ slug, family }) => ({ value: slug, label: family }))}
          value={value}
          onValueChange={(next) => next !== null && onChange(next as string)}
        >
          <Select.Trigger className="select" aria-labelledby={id}>
            <Select.Value>{() => chosen?.family ?? 'A font that is not here'}</Select.Value>
            <Select.Icon className="select-icon">
              <Icon name="CaretDown" size={12} />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Positioner className="positioner" sideOffset={4} collisionPadding={8}>
              <Select.Popup className="menu font-menu">
                <Select.Input
                  className="text-input"
                  aria-label="Search fonts"
                  placeholder="A name, or a word such as condensed"
                />
                <Select.Empty className="secondary font-empty">
                  No font fits these words.
                </Select.Empty>
                <Select.List className="font-list">
                  {groups.map((group) => (
                    <Select.Group key={group.kind}>
                      <Select.GroupLabel className="menu-title">{group.title}</Select.GroupLabel>
                      {group.fonts.map((family) => (
                        <Select.Item
                          key={family.slug}
                          value={family.slug}
                          // Fonts are found by what they are like as well, such as `condensed`.
                          label={[family.family, group.title, ...family.tags].join(' ')}
                          className="menu-item font-item"
                        >
                          <Select.ItemText>
                            <Sample family={family} />
                          </Select.ItemText>
                          <Select.ItemIndicator className="item-check">
                            <Icon name="Check" size={12} />
                          </Select.ItemIndicator>
                        </Select.Item>
                      ))}
                    </Select.Group>
                  ))}
                </Select.List>
              </Select.Popup>
            </Select.Positioner>
          </Select.Portal>
        </Select.Root>
      </Select.FilterProvider>
      <div className="row font-about">
        <span className="secondary">
          {chosen && !isLocal(chosen.slug) && `By ${chosen.foundry || chosen.designer}`}
          {chosen && isLocal(chosen.slug) && 'Imported, only in this browser'}
        </span>
        {chosen && isLocal(chosen.slug) ? (
          <Button
            className="button quiet"
            onClick={() => {
              onChange('archivo');
              void fonts.removeLocal(chosen.slug);
            }}
          >
            Delete font
          </Button>
        ) : (
          <Button
            className="button quiet"
            onClick={async () => {
              const file = await chooseFile(FONT_TYPES);
              const slug = file && (await openFont(file));
              if (slug) onChange(slug);
            }}
          >
            Import font
          </Button>
        )}
      </div>
    </div>
  );
}
