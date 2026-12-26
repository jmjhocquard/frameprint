import { ContextMenu } from '@base-ui/react/context-menu';
import type { ReactNode } from 'react';
import type { TextElement } from '../doc/document.ts';
import { elementOf, reorder, resetPlaces, setElement } from '../doc/edit.ts';
import { docOf, selectedElements } from '../state/studio.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { studio, useStudio } from './context.ts';
import { selectionName } from './names.ts';
import { add, duplicateSelected, keysOf, MOD, removeSelected, selectAll } from './shortcuts.ts';
import { askZoom, dialog, editField, editOwnText } from './ui.ts';

/** Puts the cursor where the words of a text are written. */
export function editWords({ source }: TextElement) {
  if (source === 'free' || source === 'facts') editOwnText();
  else editField(source);
}

function Item(props: { icon: IconName; label: string; keys?: string; onClick: () => void }) {
  return (
    <ContextMenu.Item className="menu-item" onClick={props.onClick}>
      <Icon name={props.icon} size={16} />
      {props.label}
      {props.keys && <kbd>{props.keys}</kbd>}
    </ContextMenu.Item>
  );
}

function ElementItems() {
  const elements = useStudio(selectedElements);
  const ids = elements.map(({ id }) => id);
  const only = elements.length === 1 ? elements[0] : undefined;
  const isLocked = elements.every(({ locked }) => locked);
  const isPlaced = elements.some(({ place, rotation }) => place !== null || rotation !== 0);
  const lock = (locked: boolean) =>
    studio.edit(locked ? 'Lock' : 'Unlock', (doc) =>
      ids.reduce((next, id) => setElement(id, { locked })(next), doc),
    );
  return (
    <ContextMenu.Group>
      <ContextMenu.GroupLabel className="menu-title">
        {selectionName(elements)}
      </ContextMenu.GroupLabel>
      {only?.kind === 'text' && !isLocked && (
        <Item icon="PencilSimple" label="Edit words" onClick={() => editWords(only)} />
      )}
      {only?.kind !== 'art' && (
        <Item icon="Copy" label="Duplicate" keys={keysOf(MOD, 'D')} onClick={duplicateSelected} />
      )}
      {only && (
        <>
          <Item
            icon="ArrowLineUp"
            label="To the front"
            onClick={() => studio.edit('Bring to front', reorder(only.id, 'front'))}
          />
          <Item
            icon="ArrowLineDown"
            label="To the back"
            onClick={() => studio.edit('Send to back', reorder(only.id, 'back'))}
          />
        </>
      )}
      {isPlaced && !isLocked && (
        <Item
          icon="ArrowCounterClockwise"
          label="Back to the layout"
          onClick={() => studio.edit('Back to the layout', resetPlaces(ids))}
        />
      )}
      <Item
        icon={isLocked ? 'LockSimpleOpen' : 'LockSimple'}
        label={isLocked ? 'Unlock' : 'Lock'}
        onClick={() => lock(!isLocked)}
      />
      {!isLocked && <Item icon="Trash" label="Remove" keys="Delete" onClick={removeSelected} />}
    </ContextMenu.Group>
  );
}

/** The menu of the right mouse button, or of a long touch, on the poster. */
export function StageMenu({ children }: { children: ReactNode }) {
  const hasSelection = useStudio((state) =>
    state.selected.some((id) => elementOf(docOf(state), id)),
  );
  return (
    <ContextMenu.Root>
      {children}
      <ContextMenu.Portal>
        <ContextMenu.Positioner className="positioner" collisionPadding={8}>
          <ContextMenu.Popup className="menu">
            {hasSelection ? (
              <ElementItems />
            ) : (
              <>
                <Item
                  icon="TextT"
                  label="Add text"
                  onClick={() => add({ kind: 'text', text: 'New text' }, 'Add text')}
                />
                <Item
                  icon="SelectionAll"
                  label="Select everything"
                  keys={keysOf(MOD, 'A')}
                  onClick={selectAll}
                />
              </>
            )}
            <ContextMenu.Separator className="menu-line" />
            <Item
              icon="FrameCorners"
              label="Show the whole poster"
              keys="0"
              onClick={() => askZoom('fit')}
            />
            <Item
              icon="Export"
              label="Export…"
              keys={keysOf(MOD, 'E')}
              onClick={() => dialog.set('export')}
            />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
