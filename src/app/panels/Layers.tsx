import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import type { Element } from '../../doc/document.ts';
import { moveTo, setElement } from '../../doc/edit.ts';
import { Icon, type IconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { studio, useDoc, usePoster, useStudio } from '../context.ts';
import { nameOf } from '../names.ts';
import { add, markedTime } from '../shortcuts.ts';

const FIGURE_ICONS = {
  ...{ rule: 'LineSegment', block: 'Rectangle', disc: 'Circle', frame: 'Square' },
} as const;
const iconOf = (element: Element): IconName =>
  element.kind === 'figure'
    ? FIGURE_ICONS[element.figure]
    : ({ art: 'SquaresFour', text: 'TextT', picture: 'Image', swatches: 'Swatches' } as const)[
        element.kind
      ];

export function AddMenu() {
  const items: readonly { label: string; icon: IconName; run: () => void }[] = [
    {
      ...{ label: 'Text', icon: 'TextT' },
      run: () => add({ kind: 'text', text: 'New text' }, 'Add text'),
    },
    {
      ...{ label: 'Picture of the marked frame', icon: 'Image' },
      run: () => add({ kind: 'picture', time: markedTime() }, 'Add picture'),
    },
    {
      ...{ label: 'Palette', icon: 'Swatches' },
      run: () => add({ kind: 'swatches' }, 'Add palette'),
    },
    ...(
      [
        ['rule', 'Line'],
        ['block', 'Block'],
        ['disc', 'Disc'],
        ['frame', 'Frame'],
      ] as const
    ).map(([figure, label]) => ({
      ...{ label, icon: FIGURE_ICONS[figure] },
      run: () => add({ kind: 'figure', figure }, `Add ${label.toLowerCase()}`),
    })),
  ];
  return (
    <Menu.Root>
      <Menu.Trigger className="button">
        <Icon name="Plus" size={14} /> Add
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="positioner" sideOffset={4} align="start">
          <Menu.Popup className="menu">
            {items.map(({ label, icon, run }) => (
              <Menu.Item key={label} className="menu-item" onClick={run}>
                <Icon name={icon} size={16} />
                {label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Everything on the poster, the front first. Parts without words are told apart by a note. */
export function LayersPanel() {
  const { elements } = useDoc();
  const selected = useStudio((state) => state.selected);
  const poster = usePoster();
  const drawn = new Set(poster?.scene.layers.map(({ id }) => id));
  const choose = (id: string, isAdding: boolean) => {
    if (!isAdding) return studio.select([id]);
    studio.select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  };
  return (
    <>
      <AddMenu />
      <ul className="layers">
        {elements.toReversed().map((element) => {
          const { id, visible, locked } = element;
          const name = nameOf(element);
          const place = elements.indexOf(element);
          const isEmpty = visible && !drawn.has(id);
          return (
            <li
              key={id}
              className="layer"
              data-selected={selected.includes(id) || undefined}
              data-faint={!visible || isEmpty || undefined}
            >
              <Button
                className="layer-name"
                aria-pressed={selected.includes(id)}
                onClick={(event) =>
                  choose(id, event.shiftKey || event.ctrlKey || event.metaKey)
                }
              >
                <Icon name={iconOf(element)} size={16} />
                <span>{name}</span>
                {isEmpty && <span className="secondary">empty</span>}
              </Button>
              <span className="layer-moves">
                <IconButton
                  label={`Bring ${name} forward`}
                  disabled={place === elements.length - 1}
                  onClick={() => studio.edit('Move forward', moveTo(id, place + 1))}
                >
                  <Icon name="ArrowUp" size={14} />
                </IconButton>
                <IconButton
                  label={`Send ${name} back`}
                  disabled={place === 0}
                  onClick={() => studio.edit('Move back', moveTo(id, place - 1))}
                >
                  <Icon name="ArrowDown" size={14} />
                </IconButton>
              </span>
              <IconButton
                label={locked ? `Unlock ${name}` : `Lock ${name}`}
                aria-pressed={locked}
                onClick={() =>
                  studio.edit(locked ? 'Unlock' : 'Lock', setElement(id, { locked: !locked }))
                }
              >
                <Icon name={locked ? 'LockSimple' : 'LockSimpleOpen'} size={14} />
              </IconButton>
              <IconButton
                label={visible ? `Hide ${name}` : `Show ${name}`}
                aria-pressed={!visible}
                onClick={() =>
                  studio.edit(visible ? 'Hide' : 'Show', setElement(id, { visible: !visible }))
                }
              >
                <Icon name={visible ? 'Eye' : 'EyeSlash'} size={14} />
              </IconButton>
            </li>
          );
        })}
      </ul>
    </>
  );
}
