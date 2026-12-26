import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import {
  type FocusEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PosterDoc } from '../../doc/document.ts';
import {
  applyParts,
  FAMILIES,
  type Family,
  isInUse,
  LOOKS,
  PART_LABELS,
  PARTS,
  type Part,
  type Preset,
  partsOf,
  presetFile,
  readPresetContent,
} from '../../doc/presets.ts';
import { download, fileName } from '../../state/exports.ts';
import { erase, readAll, write } from '../../state/storage.ts';
import { Icon } from '../../ui/Icon.tsx';
import { studio, useDoc, useStudio } from '../context.ts';
import { type Option, Picker, Section, TextInput } from '../fields.tsx';
import { chooseFile, openFile, storePresets } from '../files.ts';
import { kept } from '../kept.ts';
import { Thumb } from '../Thumb.tsx';
import { designBefore, endTrial, trial, tryDesign } from '../trial.ts';
import { atom, focusBeside, focusStage, presetsChanged, useAtom, useStepFocus } from '../ui.ts';

/** Which parts of a look are taken over. The choice stays while other panels are open. */
const chosenParts = atom<readonly Part[]>(PARTS);

const BEFORE = 'Before';

type Kind = 'all' | 'favorites' | Family | 'own';
const KINDS: readonly Option<Kind>[] = [
  { value: 'all', label: 'All looks' },
  { value: 'favorites', label: 'Favorites' },
  ...FAMILIES.map((family) => ({ value: family, label: family })),
  { value: 'own', label: 'Your own' },
];
const chosenKind = atom<Kind>('all');
/** Looks marked with a star, by their id, kept in this browser. */
const favorites = kept<readonly string[]>('favorite-looks', [], (stored) =>
  Array.isArray(stored) ? stored.filter((id) => typeof id === 'string').slice(0, 500) : [],
);

type Own = Preset & { createdAt: number };
/** Writes a preset of the user back to its place in the list. */
const store = ({ id, name, createdAt, parts }: Own) =>
  write('presets', { id, name, createdAt, preset: { name, parts } });

/** The presets of the user. One that cannot be read any more is left out. */
function useOwnPresets(): readonly Own[] {
  const changes = useAtom(presetsChanged);
  const [own, setOwn] = useState<readonly Own[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: read again after every change
  useEffect(() => {
    let isGone = false;
    readAll('presets')
      .catch(() => [])
      .then((stored) => {
        if (isGone) return;
        setOwn(
          stored
            .toSorted((a, b) => b.createdAt - a.createdAt)
            .flatMap(({ id, createdAt, preset }) => {
              try {
                return [{ id, createdAt, ...readPresetContent(preset, 'preset') }];
              } catch {
                return [];
              }
            }),
        );
      });
    return () => {
      isGone = true;
    };
  }, [changes]);
  return own;
}

/** The document for the small pictures. It changes only with what a look leaves as it is. */
function useBase(): PosterDoc {
  const doc = useDoc();
  const parts = useAtom(chosenParts);
  const { fields, format, selection, elements, palette, paper, art, type, layout } = doc;
  const { fixed, arranged } = palette;
  const left = (part: Part, value: unknown) => (parts.includes(part) ? null : value);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only these parts are still seen
  return useMemo(
    () => doc,
    [
      ...[fields, format, selection, elements, fixed, arranged],
      ...[left('art', art), left('color', palette), left('color', paper)],
      ...[left('type', type), left('layout', layout)],
    ],
  );
}

/** Long enough that a pointer on its way to somewhere else tries nothing. */
const REST = 220;

/** Long enough to rest on the next look, which then takes the place of the one before. */
const LINGER = REST + 80;

/** What happens next with trials. All looks share it, so that they can follow one another. */
let next: ReturnType<typeof setTimeout> | undefined;
/** The look that the pointer rests on, which is not tried yet. */
let waiting: object | null = null;
/** The look that is tried. */
let trying: object | null = null;
function stopTrying() {
  clearTimeout(next);
  waiting = null;
  // What else is shown, such as the design from before, is none of its business.
  if (trying) endTrial();
  trying = null;
}

/** How a look is tried on the poster, by coming to rest on it. A finger cannot rest, so it applies it. */
function useTrying(label: string, doc: PosterDoc) {
  const isApplied = useRef(false);
  const begin = () => {
    clearTimeout(next);
    waiting = null;
    // Another look can be on its way while this one is still shown.
    if (trying === isApplied && trial.get()?.label === label) return;
    waiting = isApplied;
    next = setTimeout(() => {
      waiting = null;
      trying = isApplied;
      void tryDesign(label, doc);
    }, REST);
  };
  // A search can take the look away from under the pointer, which then never leaves it.
  useEffect(
    () => () => {
      if (waiting === isApplied) stopTrying();
      if (trying !== isApplied) return;
      // The pointer can rest on the next look already, which goes on.
      endTrial();
      trying = null;
    },
    [],
  );
  return {
    // A pointer that does not move has not come to the look: the look came to it, out of a menu.
    onPointerMove: (event: PointerEvent) =>
      event.pointerType === 'mouse' && !isApplied.current && begin(),
    onPointerLeave: () => {
      isApplied.current = false;
      clearTimeout(next);
      waiting = null;
      next = setTimeout(stopTrying, LINGER);
    },
    onFocus: (event: FocusEvent) => event.currentTarget.matches(':focus-visible') && begin(),
    onBlur: stopTrying,
    /** What was tried is there to stay now, and is not tried again until the pointer comes back. */
    keep: () => {
      isApplied.current = true;
      stopTrying();
    },
  };
}

/** What a look is to the poster: it was made with it, and may have been changed since. */
type Use = 'as it is' | 'changed' | null;

/** The looks that the poster has now, or else the one that it was made with before the last changes. */
function useUses(all: readonly Preset[]): (preset: Preset) => Use {
  const history = useStudio((state) => state.history);
  return useMemo(() => {
    const { past, present } = history;
    const { doc, filmId } = present.state;
    const inUse = all.filter(({ parts }) => isInUse(doc, parts));
    const steps = [...past, present];
    // Without one that was chosen here, it is the one that the project was opened with.
    const isStart = ({ label }: { label: string }) =>
      label.startsWith('Look ') || label === 'Reset the design';
    const from = steps.findLast(isStart) ?? past[0];
    const changed =
      inUse.length === 0 && from?.state.filmId === filmId
        ? all.find(({ parts }) => isInUse(from.state.doc, parts))
        : undefined;
    return (preset) =>
      inUse.includes(preset) ? 'as it is' : preset === changed ? 'changed' : null;
  }, [history, all]);
}

interface LookProps {
  preset: Preset;
  base: PosterDoc;
  use: Use;
  /** What else there is to do with it, beside the star. */
  children?: ReactNode;
}
function LookButton({ preset, base, use, children }: LookProps) {
  const parts = useAtom(chosenParts);
  const shown = useMemo(() => applyParts(base, preset.parts, parts), [base, preset, parts]);
  const { keep, ...trying } = useTrying(`Trying ${preset.name}`, shown);
  const isFavorite = useAtom(favorites.value).includes(preset.id);
  return (
    <div className="look-place">
      <Button
        className="look"
        aria-current={use !== null || undefined}
        {...trying}
        onClick={() => {
          keep();
          studio.edit(`Look ${preset.name}`, (doc) => applyParts(doc, preset.parts, parts));
        }}
      >
        <span className="look-picture">
          <Thumb doc={shown} side={180} />
        </span>
        <span className="look-name">
          {preset.name}
          {use === 'changed' && <span className="secondary"> changed</span>}
        </span>
        {preset.note && <span className="look-note secondary">{preset.note}</span>}
      </Button>
      <Button
        className="look-star"
        aria-label={`Mark ${preset.name} as a favorite`}
        aria-pressed={isFavorite}
        onClick={(event) => {
          // Among the favorites the look goes away with its star.
          if (isFavorite && chosenKind.get() === 'favorites') focusBeside(event.currentTarget);
          void favorites.change((ids) =>
            isFavorite ? ids.filter((id) => id !== preset.id) : [...ids, preset.id],
          );
        }}
      >
        <Icon name={isFavorite ? 'StarFill' : 'Star'} size={16} />
      </Button>
      {children}
    </div>
  );
}

/** Which parts a look brings along. The rest of the poster stays as it is. */
function PartsMenu() {
  const parts = useAtom(chosenParts);
  const names = parts.map((part) => PART_LABELS[part].toLowerCase());
  const isAll = parts.length === PARTS.length;
  return (
    <Menu.Root>
      <Menu.Trigger className="button quiet parts-menu">
        <span>{isAll ? 'Whole design' : `Only ${names.join(', ')}`}</span>
        <Icon name="CaretDown" size={12} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="positioner" align="start" sideOffset={4}>
          <Menu.Popup className="menu">
            {PARTS.map((part) => {
              const isOn = parts.includes(part);
              return (
                <Menu.CheckboxItem
                  key={part}
                  className="menu-item"
                  checked={isOn}
                  // With nothing chosen, a look would do nothing at all.
                  disabled={isOn && parts.length === 1}
                  onCheckedChange={(on) =>
                    chosenParts.set(PARTS.filter((p) => (p === part ? on : parts.includes(p))))
                  }
                >
                  <span className="menu-check">
                    <Menu.CheckboxItemIndicator>
                      <Icon name="Check" size={12} />
                    </Menu.CheckboxItemIndicator>
                  </span>
                  {PART_LABELS[part]}
                </Menu.CheckboxItem>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Shows the design from before on the stage, until it is pressed again or anything changes. */
function Compare() {
  const isShown = useAtom(trial)?.label === BEFORE;
  // Read anew after every change, which is when the answer can be another one.
  const before = useStudio(({ history }) => history) && designBefore();
  return (
    <Button
      className="button quiet"
      aria-pressed={isShown}
      disabled={!before}
      onClick={() => (isShown || !before ? endTrial() : void tryDesign(BEFORE, before))}
    >
      <Icon name="SquareSplitHorizontal" size={16} />
      Before
    </Button>
  );
}

function OwnPreset({ preset, base, use }: { preset: Own; base: PosterDoc; use: Use }) {
  const [name, setName] = useState<string | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const isRenaming = name !== null;
  useStepFocus(place, isRenaming ? 'rename' : null);
  const change = async (work: Promise<unknown>) => {
    try {
      await work;
      presetsChanged.set(presetsChanged.get() + 1);
      return true;
    } catch (error) {
      studio.notify('error', error instanceof Error ? error.message : 'That did not work.');
      return false;
    }
  };
  const rename = () => {
    const next = name?.trim().slice(0, 100);
    setName(null);
    if (!next || next === preset.name) return;
    void change(store({ ...preset, name: next }));
  };
  return (
    <div className="own-look" ref={place}>
      <LookButton {...{ preset, base, use }}>
        {name === null && (
          <Menu.Root>
            <Menu.Trigger
              className="icon-button"
              aria-label={`More for ${preset.name}`}
              data-step="rename"
            >
              <Icon name="DotsThree" size={18} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="positioner" align="end">
                <Menu.Popup className="menu">
                  <Menu.Item className="menu-item" onClick={() => setName(preset.name)}>
                    Rename
                  </Menu.Item>
                  <Menu.Item
                    className="menu-item"
                    onClick={() => {
                      const copy = `${preset.name.slice(0, 95)} copy`;
                      void storePresets([{ name: copy, parts: preset.parts }]);
                    }}
                  >
                    Duplicate
                  </Menu.Item>
                  <Menu.Item
                    className="menu-item"
                    onClick={() => download(presetFile([preset]), fileName(preset.name, 'json'))}
                  >
                    Save as file
                  </Menu.Item>
                  <Menu.Item
                    className="menu-item"
                    onClick={() =>
                      void change(erase('presets', preset.id)).then((isDone) => {
                        if (!isDone) return;
                        studio.notify('info', `Deleted the preset ${preset.name}.`, {
                          label: 'Bring back',
                          run: () => void change(store(preset)),
                        });
                      })
                    }
                  >
                    Delete
                  </Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </LookButton>
      {name !== null && (
        <form
          className="rename"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            setName(null);
          }}
          onSubmit={(event) => {
            event.preventDefault();
            rename();
          }}
        >
          <TextInput label="Name" value={name} maxLength={100} onChange={setName} />
          <Button className="button" type="submit">
            Rename
          </Button>
        </form>
      )}
    </div>
  );
}

function SavePreset() {
  const [name, setName] = useState('');
  const parts = useAtom(chosenParts);
  const save = async () => {
    const { doc } = studio.getState().history.present.state;
    const given = (name.trim() || doc.fields.title.trim() || 'My look').slice(0, 100);
    if (await storePresets([{ name: given, parts: partsOf(doc, parts) }])) {
      studio.announce(`Saved the preset ${given}`);
      setName('');
    }
  };
  return (
    <form
      className="save-look"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <TextInput
        label="Keep this design as a preset"
        placeholder="Name"
        value={name}
        maxLength={100}
        onChange={setName}
      />
      <Button className="button" type="submit">
        Save
      </Button>
    </form>
  );
}

export function LooksPanel() {
  const own = useOwnPresets();
  const base = useBase();
  const [query, setQuery] = useState('');
  const kind = useAtom(chosenKind);
  const liked = useAtom(favorites.value);
  useEffect(() => void favorites.load(), []);
  useEffect(
    () => () => {
      stopTrying();
      endTrial();
    },
    [],
  );
  const count = useRef(own.length);
  useEffect(() => {
    const isFewer = own.length < count.current;
    count.current = own.length;
    if (!isFewer) return;
    // The menu that deleted a preset is gone with it, and gives the focus to nothing.
    const timer = setTimeout(() => {
      if (document.activeElement === document.body) focusStage();
    }, 100);
    return () => clearTimeout(timer);
  }, [own]);

  const words = query.trim().toLowerCase().split(/\s+/);
  const fits = (preset: Preset, family: string) => {
    if (kind === 'favorites' ? !liked.includes(preset.id) : kind !== 'all' && kind !== family) {
      return false;
    }
    const text = `${preset.name} ${preset.note ?? ''} ${family}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const uses = useUses(useMemo(() => [...own, ...LOOKS], [own]));
  const looks = LOOKS.filter((look) => fits(look, look.family));
  const mine = own.filter((preset) => fits(preset, 'own'));
  const isEmpty = looks.length === 0 && mine.length === 0;
  return (
    <>
      <div className="look-tools">
        <div className="search">
          <Icon name="MagnifyingGlass" size={16} />
          <TextInput
            isBare
            label="Search looks"
            placeholder="Search"
            {...{ value: query }}
            onChange={setQuery}
          />
        </div>
        <Picker
          isBare
          label="Kind of look"
          value={kind}
          options={KINDS}
          onChange={chosenKind.set}
        />
        <PartsMenu />
        <Compare />
      </div>
      {isEmpty && (
        <p className="secondary">
          {kind === 'favorites' && liked.length === 0
            ? 'Mark a look with its star, and it is kept here.'
            : 'No look fits. Try another word, or all kinds.'}
        </p>
      )}
      {looks.length > 0 && (
        <div className="looks" onPointerLeave={stopTrying}>
          {looks.map((preset) => (
            <LookButton key={preset.id} {...{ preset, base, use: uses(preset) }} />
          ))}
        </div>
      )}
      <Section title="Your presets">
        <SavePreset />
        {mine.length > 0 && (
          <div className="looks" onPointerLeave={stopTrying}>
            {mine.map((preset) => (
              <OwnPreset key={preset.id} {...{ preset, base, use: uses(preset) }} />
            ))}
          </div>
        )}
        <div className="row">
          <Button
            className="button quiet"
            onClick={() =>
              void chooseFile('.json,application/json').then((file) => file && openFile(file))
            }
          >
            Open preset file
          </Button>
          {own.length > 0 && (
            <Button
              className="button quiet"
              onClick={() => download(presetFile(own), 'Frameprint presets.json')}
            >
              Save all as file
            </Button>
          )}
        </div>
      </Section>
    </>
  );
}
