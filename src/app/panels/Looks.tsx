import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { PosterDoc } from '../../doc/document.ts';
import {
  applyParts,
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
import { studio, useDoc } from '../context.ts';
import { Section, TextInput } from '../fields.tsx';
import { chooseFile, openFile, storePresets } from '../files.ts';
import { Thumb } from '../Thumb.tsx';
import { atom, focusStage, presetsChanged, useAtom } from '../ui.ts';

/** Which parts of a look are taken over. The choice stays while other panels are open. */
const chosenParts = atom<readonly Part[]>(PARTS);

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

function LookButton({ preset, base }: { preset: Preset; base: PosterDoc }) {
  const parts = useAtom(chosenParts);
  const shown = useMemo(() => applyParts(base, preset.parts, parts), [base, preset, parts]);
  return (
    <Button
      className="look"
      onClick={() =>
        studio.edit(`Look ${preset.name}`, (doc) => applyParts(doc, preset.parts, parts))
      }
    >
      <Thumb doc={shown} />
      <span className="look-name">{preset.name}</span>
      {preset.note && <span className="look-note secondary">{preset.note}</span>}
    </Button>
  );
}

function PartSwitches() {
  const parts = useAtom(chosenParts);
  return (
    <fieldset className="parts">
      <legend className="field-name">A look changes</legend>
      {PARTS.map((part) => {
        const isOn = parts.includes(part);
        return (
          <Button
            key={part}
            className="part"
            aria-pressed={isOn}
            onClick={() => {
              const next = PARTS.filter((p) => (p === part ? !isOn : parts.includes(p)));
              // With nothing chosen, a look would do nothing at all.
              if (next.length > 0) chosenParts.set(next);
            }}
          >
            {isOn && <Icon name="Check" size={12} />}
            {PART_LABELS[part]}
          </Button>
        );
      })}
    </fieldset>
  );
}

function OwnPreset({ preset, base }: { preset: Own; base: PosterDoc }) {
  const [name, setName] = useState<string | null>(null);
  const place = useRef<HTMLDivElement>(null);
  const isRenaming = name !== null;
  const wasRenaming = useRef(isRenaming);
  useEffect(() => {
    if (wasRenaming.current === isRenaming) return;
    wasRenaming.current = isRenaming;
    // After the menu has given the focus back to its button, which the field takes the place of.
    const timer = setTimeout(() => {
      const input = place.current?.querySelector('input');
      if (input) input.select();
      else place.current?.querySelector<HTMLElement>('.icon-button')?.focus();
    });
    return () => clearTimeout(timer);
  }, [isRenaming]);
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
      <LookButton {...{ preset, base }} />
      {name === null ? (
        <Menu.Root>
          <Menu.Trigger className="icon-button" aria-label={`More for ${preset.name}`}>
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
      ) : (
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
  return (
    <>
      <PartSwitches />
      <div className="looks">
        {LOOKS.map((preset) => (
          <LookButton key={preset.id} {...{ preset, base }} />
        ))}
      </div>
      <Section title="Your presets">
        <SavePreset />
        {own.length > 0 && (
          <div className="looks">
            {own.map((preset) => (
              <OwnPreset key={preset.id} {...{ preset, base }} />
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
