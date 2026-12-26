import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { type ComponentProps, useRef, useState } from 'react';
import type { Element, FilmFields } from '../../doc/document.ts';
import { moveInFrontOf, setElement } from '../../doc/edit.ts';
import { Icon, type IconName } from '../../ui/Icon.tsx';
import { IconButton } from '../../ui/IconButton.tsx';
import { studio, useDoc, usePoster, useStudio } from '../context.ts';
import { Section } from '../fields.tsx';
import { nameOf } from '../names.ts';
import { add, markedTime } from '../shortcuts.ts';
import { editField } from '../ui.ts';

const FIGURE_ICONS = {
  rule: 'LineSegment',
  block: 'Rectangle',
  disc: 'Circle',
  frame: 'Square',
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

/** A text of the film that has no words yet. It is part of the poster, but nothing is seen of it. */
const isUnwritten = (element: Element, fields: FilmFields): boolean =>
  element.kind === 'text' &&
  element.source !== 'facts' &&
  element.source !== 'free' &&
  fields[element.source].trim() === '';

interface Move {
  id: string;
  /** The gap that the layer would go to, counted from the front. */
  gap: number;
}

/**
 * Sorting by hand. The handle follows the pointer, or the arrow keys. Nothing moves until it is let
 * go: a line shows where the layer would go.
 */
function useSorting(shown: readonly Element[]) {
  const list = useRef<HTMLUListElement>(null);
  const [move, setMove] = useState<Move | null>(null);
  const put = (id: string, gap: number) => {
    const from = shown.findIndex((e) => e.id === id);
    if (gap === from || gap === from + 1) return;
    // The layer below the gap is the one that this one comes to lie on.
    const below = shown[gap]?.id ?? null;
    studio.edit('Change the order of layers', moveInFrontOf(id, below));
    const place = (gap > from ? gap - 1 : gap) + 1;
    const name = nameOf(shown[from] as Element);
    studio.announce(`${name} is layer ${place} of ${shown.length} now, from the front`);
  };
  const gapAt = (y: number) => {
    const rows = [...(list.current?.children ?? [])];
    const at = rows.findIndex((row) => {
      const { top, height } = row.getBoundingClientRect();
      return y < top + height / 2;
    });
    return at < 0 ? rows.length : at;
  };
  const handle = (id: string): ComponentProps<typeof IconButton> => ({
    label: `Move ${nameOf(shown.find((e) => e.id === id) as Element)}`,
    className: 'layer-handle',
    children: <Icon name="DotsSixVertical" size={16} />,
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setMove({ id, gap: gapAt(event.clientY) });
    },
    onPointerMove: (event) => {
      if (move) setMove({ id, gap: gapAt(event.clientY) });
    },
    onPointerUp: () => {
      if (move) put(id, move.gap);
      setMove(null);
    },
    onPointerCancel: () => setMove(null),
    onKeyDown: (event) => {
      if (event.key === 'Escape' && move) {
        event.stopPropagation();
        setMove(null);
      }
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      const from = shown.findIndex((e) => e.id === id);
      const to = from + step;
      if (to >= 0 && to < shown.length) put(id, step < 0 ? to : to + 1);
    },
  });
  return { list, move, handle };
}

/** Everything on the poster, the front first. Parts without words wait below. */
export function LayersPanel() {
  const { elements, fields } = useDoc();
  const selected = useStudio((state) => state.selected);
  const poster = usePoster();
  const drawn = new Set(poster?.scene.layers.map(({ id }) => id));
  const all = elements.toReversed();
  const shown = all.filter((element) => !isUnwritten(element, fields));
  const unwritten = all.filter((element) => isUnwritten(element, fields));
  const { list, move, handle } = useSorting(shown);
  const choose = (id: string, isAdding: boolean) => {
    if (!isAdding) return studio.select([id]);
    studio.select(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  };
  return (
    <>
      <AddMenu />
      <ul className="layers" ref={list}>
        {shown.map((element, i) => {
          const { id, visible, locked } = element;
          const name = nameOf(element);
          const isEmpty = visible && !drawn.has(id);
          const isLast = i === shown.length - 1;
          return (
            <li
              key={id}
              className="layer"
              data-selected={selected.includes(id) || undefined}
              data-faint={!visible || isEmpty || undefined}
              data-moving={move?.id === id || undefined}
              data-gap={
                move?.gap === i ? 'before' : isLast && move?.gap === i + 1 ? 'after' : undefined
              }
            >
              <IconButton {...handle(id)} />
              <Button
                className="layer-name"
                aria-pressed={selected.includes(id)}
                onClick={(event) => choose(id, event.shiftKey || event.ctrlKey || event.metaKey)}
              >
                <Icon name={iconOf(element)} size={16} />
                <span>{name}</span>
                {isEmpty && <span className="visually-hidden">not to be seen</span>}
              </Button>
              <IconButton
                label={locked ? `Unlock ${name}` : `Lock ${name}`}
                data-on={locked || undefined}
                onClick={() =>
                  studio.edit(locked ? 'Unlock' : 'Lock', setElement(id, { locked: !locked }))
                }
              >
                <Icon name={locked ? 'LockSimple' : 'LockSimpleOpen'} size={14} />
              </IconButton>
              <IconButton
                label={visible ? `Hide ${name}` : `Show ${name}`}
                data-on={!visible || undefined}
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
      {unwritten.length > 0 && (
        <Section title="Not written yet">
          <div className="row">
            {unwritten.map((element) => (
              <Button
                key={element.id}
                className="button quiet"
                onClick={() => element.kind === 'text' && editField(element.source)}
              >
                <Icon name="Plus" size={12} /> {nameOf(element)}
              </Button>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
