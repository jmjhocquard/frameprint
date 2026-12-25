import { ContextMenu } from '@base-ui/react/context-menu';
import type { ReactNode } from 'react';
import type { TextElement } from '../doc/document.ts';
import { elementOf, reorder, resetPlaces, setElement } from '../doc/edit.ts';
import { docOf, selectedElements } from '../state/studio.ts';
import { studio, useStudio } from './context.ts';
import { selectionName } from './names.ts';
import { add, duplicateSelected, removeSelected, selectAll } from './shortcuts.ts';
import { askZoom, dialog, editField, editOwnText } from './ui.ts';

/** Puts the cursor where the words of a text are written. */
export function editWords({ source }: TextElement) {
  if (source === 'free' || source === 'facts') editOwnText();
  else editField(source);
}

function Item({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <ContextMenu.Item className="menu-item" onClick={onClick}>
      {label}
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
        <Item label="Edit words" onClick={() => editWords(only)} />
      )}
      {only?.kind !== 'art' && <Item label="Duplicate" onClick={duplicateSelected} />}
      {only && (
        <>
          <Item
            label="To the front"
            onClick={() => studio.edit('Bring to front', reorder(only.id, 'front'))}
          />
          <Item
            label="To the back"
            onClick={() => studio.edit('Send to back', reorder(only.id, 'back'))}
          />
        </>
      )}
      {isPlaced && !isLocked && (
        <Item
          label="Back to the layout"
          onClick={() => studio.edit('Back to the layout', resetPlaces(ids))}
        />
      )}
      <Item label={isLocked ? 'Unlock' : 'Lock'} onClick={() => lock(!isLocked)} />
      {!isLocked && <Item label="Remove" onClick={removeSelected} />}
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
                  label="Add text"
                  onClick={() => add({ kind: 'text', text: 'New text' }, 'Add text')}
                />
                <Item label="Select everything" onClick={selectAll} />
              </>
            )}
            <ContextMenu.Separator className="menu-line" />
            <Item label="Show the whole poster" onClick={() => askZoom('fit')} />
            <Item label="Export…" onClick={() => dialog.set('export')} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
