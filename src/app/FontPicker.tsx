import { Button } from '@base-ui/react/button';
import { Popover } from '@base-ui/react/popover';
import { Select } from '@base-ui/react/select';
import { useEffect, useId, useRef, useState } from 'react';
import type { PosterDoc } from '../doc/document.ts';
import {
  type FontFilter,
  type FontMarks,
  filterFonts,
  foundriesOf,
  groupFonts,
  matchesWords,
  NO_FILTER,
  NO_MARKS,
  readMarks,
  withFavorite,
  withRecent,
} from '../state/fontmarks.ts';
import { fontUrl, isLocal } from '../state/fonts.ts';
import { docOf } from '../state/studio.ts';
import type { FontFamily } from '../type/library.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { COMPACT, useMedia } from '../ui/useMedia.ts';
import { fonts, studio, useDoc, useFonts } from './context.ts';
import { Picker, Toggle } from './fields.tsx';
import { chooseFile, FONT_TYPES, openFont } from './files.ts';
import { kept } from './kept.ts';
import { endTrial, tryDesign } from './trial.ts';
import { atom, focusBeside, sheetShare, useAtom } from './ui.ts';
import { SHEET } from './workspace.ts';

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

/* What was marked is the same in every picker, and is kept in this browser. */

const marks = kept<FontMarks>('font-marks', NO_MARKS, readMarks);
const filter = atom<FontFilter>(NO_FILTER);

/** A few words in the letters of a family, once they are in view and the font has arrived. */
function Sample({ family, text }: { family: FontFamily; text: string }) {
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
    <span
      ref={place}
      className="font-sample"
      style={face ? { fontFamily: `"${face}"` } : {}}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}

/** Beside the list and not in it, where the arrow keys belong to the fonts. */
function FontFilters({ all }: { all: readonly FontFamily[] }) {
  const { kind, foundry, isVariable, isFavorite } = useAtom(filter);
  const count = [kind !== null, foundry !== null, isVariable, isFavorite].filter(Boolean).length;
  const change = (next: Partial<FontFilter>) => filter.set({ ...filter.get(), ...next });
  return (
    <Popover.Root>
      <Popover.Trigger
        className="button quiet"
        aria-label={count > 0 ? `Filter fonts, ${count} set` : 'Filter fonts'}
      >
        <Icon name="SlidersHorizontal" size={16} />
        {count > 0 && <span className="number">{count}</span>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="positioner" sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="popover" aria-label="Filter fonts">
            <Picker
              label="Kind"
              value={kind ?? ''}
              options={[
                { value: '', label: 'All kinds' },
                ...CLASSES.filter(([id]) => all.some((family) => family.class === id)).map(
                  ([value, title]) => ({ value, label: title }),
                ),
              ]}
              onChange={(id) => change({ kind: id || null })}
            />
            <Picker
              label="Foundry"
              value={foundry ?? ''}
              options={[
                { value: '', label: 'All foundries' },
                ...foundriesOf(all).map(({ name, count: fonts }) => ({
                  value: name,
                  label: `${name} (${fonts})`,
                })),
              ]}
              onChange={(name) => change({ foundry: name || null })}
            />
            <Toggle
              label="Variable fonts only"
              note="Weight or width without steps"
              value={isVariable}
              onChange={(on) => change({ isVariable: on })}
            />
            <Toggle
              label="Favorites only"
              value={isFavorite}
              onChange={(on) => change({ isFavorite: on })}
            />
            {count > 0 && (
              <Button
                className="button"
                onClick={(event) => {
                  focusBeside(event.currentTarget);
                  filter.set(NO_FILTER);
                }}
              >
                Show all fonts
              </Button>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The poster keeps the name of a deleted font, so bringing it back brings everything back. */
async function deleteFont({ slug, family }: FontFamily) {
  const uses = fonts.usesOf(docOf(studio.getState()), slug);
  const bringBack = await fonts.removeLocal(slug);
  studio.notify(
    'info',
    uses > 0 ? `Deleted ${family}. Archivo stands in for it on this poster.` : `Deleted ${family}.`,
    { label: 'Bring back', run: () => void bringBack() },
  );
}

/** How many ways of drawing the letters a family brings along. */
function stylesOf({ files }: FontFamily): string {
  if (files.some(({ axes }) => axes.length > 0)) return 'variable';
  return files.length === 1 ? 'one style' : `${files.length} styles`;
}

/** Long enough that a pointer or an arrow key on its way through the list tries nothing. */
const REST = 180;

/** What a font is found by: its name, its foundry, its class and what it is like. */
const wordsOf = ({ family, foundry, designer, class: kind, tags }: FontFamily) =>
  [family, foundry, designer, CLASSES.find(([id]) => id === kind)?.[1] ?? '', ...tags].join(' ');

export function FontPicker(props: {
  label: string;
  value: string;
  /** The poster with another font, to show it on the stage before it is chosen. */
  withFont: (slug: string) => PosterDoc;
  onChange: (slug: string) => void;
}) {
  const { label, value, withFont } = props;
  const id = useId();
  const { families } = useFonts();
  const { title } = useDoc().fields;
  const marked = useAtom(marks.value);
  const wanted = useAtom(filter);
  useEffect(() => void marks.load(), []);
  const all = [...families.values()];
  const groups = groupFonts(filterFonts(all, wanted, marked), marked, CLASSES);
  const chosen = families.get(value);
  const isFavorite = marked.favorites.includes(value);
  // Long titles would only show their beginning anyway.
  const sample = title.trim().replace(/\s+/g, ' ').slice(0, 40);
  const isCompact = useMedia(COMPACT);
  const share = useAtom(sheetShare) ?? SHEET.usual;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stopTrying = () => {
    clearTimeout(timer.current);
    endTrial();
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const tryFont = (slug: string | undefined) => {
    clearTimeout(timer.current);
    const family = slug === undefined ? undefined : families.get(slug);
    if (!family || slug === value) return endTrial();
    timer.current = setTimeout(
      () => void tryDesign(`Trying ${family.family}`, withFont(family.slug)),
      REST,
    );
  };
  const onChange = (slug: string) => {
    stopTrying();
    if (slug === value) return;
    void marks.change((now) => withRecent(now, slug));
    props.onChange(slug);
  };
  return (
    <div className="font-field">
      <span className="field-name" id={id}>
        {label}
      </span>
      <div className="font-row">
        <Select.FilterProvider filter={matchesWords}>
          <Select.Root
            items={all.map(({ slug, family }) => ({ value: slug, label: family }))}
            value={value}
            onValueChange={(next) => next !== null && onChange(next as string)}
            onItemHighlighted={(slug) => tryFont(slug as string | undefined)}
            onOpenChange={(isOpen) => !isOpen && stopTrying()}
          >
            <Select.Trigger className="select" aria-labelledby={id}>
              <Select.Value>{() => chosen?.family ?? 'A font that is not here'}</Select.Value>
              <Select.Icon className="select-icon">
                <Icon name="CaretDown" size={12} />
              </Select.Icon>
            </Select.Trigger>
            <Select.Portal>
              <Select.Positioner
                className="positioner"
                sideOffset={4}
                collisionPadding={8}
                // On a phone it takes the place of the panel, so that the poster stays in view.
                {...(isCompact && { anchor: () => document.querySelector('.rail'), side: 'top' })}
              >
                <Select.Popup
                  className="menu font-menu"
                  aria-labelledby={id}
                  {...(isCompact && { style: { height: `${share}dvh`, minHeight: '14rem' } })}
                >
                  <Select.Input
                    className="text-input"
                    aria-label="Search fonts"
                    placeholder="A name, or a word such as condensed"
                  />
                  <Select.Empty className="secondary font-empty">
                    No font fits these words and filters.
                  </Select.Empty>
                  <Select.List className="font-list" aria-labelledby={id}>
                    {groups.map((group) => (
                      <Select.Group key={group.title}>
                        <Select.GroupLabel className="menu-title">{group.title}</Select.GroupLabel>
                        {group.fonts.map((family) => (
                          <Select.Item
                            key={family.slug}
                            value={family.slug}
                            // Fonts are found by what they are like as well, such as `condensed`.
                            label={wordsOf(family)}
                            className="menu-item font-item"
                          >
                            <div className="font-words">
                              <Sample family={family} text={sample || family.family} />
                              <span className="secondary font-line">
                                <Select.ItemText>{family.family}</Select.ItemText>
                                <span>{stylesOf(family)}</span>
                              </span>
                            </div>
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
        {chosen && (
          <IconButton
            label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={() => void marks.change((now) => withFavorite(now, value, !isFavorite))}
          >
            <Icon name={isFavorite ? 'StarFill' : 'Star'} size={16} />
          </IconButton>
        )}
        <FontFilters all={all} />
      </div>
      <div className="row font-about">
        <span className="secondary">
          {chosen && !isLocal(chosen.slug) && `By ${chosen.foundry || chosen.designer}`}
          {chosen && isLocal(chosen.slug) && 'Imported, only in this browser'}
        </span>
        {chosen && isLocal(chosen.slug) && (
          <Button
            className="button quiet"
            onClick={(event) => {
              focusBeside(event.currentTarget);
              void deleteFont(chosen);
            }}
          >
            Delete font
          </Button>
        )}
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
      </div>
    </div>
  );
}
