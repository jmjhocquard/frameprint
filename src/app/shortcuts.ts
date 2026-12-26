import { frameHex } from '../core/film.ts';
import { formatTime } from '../core/sampling.ts';
import { nearestIndex } from '../core/selection.ts';
import { addElement, duplicate, hasRoom, removeElements, reorder } from '../doc/edit.ts';
import { LIMITS } from '../doc/validate.ts';
import { docOf, filmOf, selectedElements } from '../state/studio.ts';
import { keeper, studio } from './context.ts';
import { chooseFile, openFile, VIDEO_TYPES } from './files.ts';
import { nudge, placesNow } from './places.ts';
import { askZoom, dialog, isPreview, singleKeys } from './ui.ts';

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? '⌘' : 'Ctrl';
export const keysOf = (...keys: string[]) => keys.join(isMac ? ' ' : '+');

/** Why nothing can be exported while a film is read. */
export const NOT_YET = 'The film is still being read. Export the poster once that is done.';
export function openExport() {
  if (filmOf(studio.getState()).expected === null) dialog.set('export');
  else studio.notify('info', NOT_YET);
}

/** What the dialog of shortcuts lists. Those of one key can be turned off. */
export const SHORTCUTS: readonly {
  title: string;
  keys: readonly (readonly [keys: string, does: string, isSingle?: true])[];
}[] = [
  {
    title: 'Everywhere',
    keys: [
      [keysOf(MOD, 'Z'), 'Undo'],
      [keysOf(MOD, 'Shift', 'Z'), 'Redo'],
      [keysOf(MOD, 'O'), 'Import a film'],
      [keysOf(MOD, 'E'), 'Export'],
      [keysOf(MOD, 'S'), 'Save the project now'],
      ['← →', 'With nothing selected: mark another frame, with Shift ten further'],
      ['P', 'Show the poster alone, or go back', true],
    ],
  },
  {
    title: 'View',
    keys: [
      ['+', 'Zoom in', true],
      ['−', 'Zoom out', true],
      ['0', 'Show the whole poster', true],
      ['1', 'Show at real size', true],
      ['Space and drag', 'Move the view'],
      ['Arrow keys', 'Move the view while the poster is alone and zoomed in'],
    ],
  },
  {
    title: 'Selected elements',
    keys: [
      ['Arrow keys', 'Move, with Shift ten times as far'],
      [keysOf(MOD, 'D'), 'Duplicate'],
      ['Delete', 'Remove, or hide a part of the film'],
      [keysOf(MOD, ']'), 'One layer forward'],
      [keysOf(MOD, '['), 'One layer back'],
      [keysOf(MOD, 'A'), 'Select everything that is not locked'],
      ['Escape', 'Select nothing'],
    ],
  },
  {
    title: 'While dragging',
    keys: [
      ['Shift', 'Keep the direction, the proportions, or steps of 15°'],
      ['Alt', 'Do not snap, and resize from the middle'],
    ],
  },
];

export function selectAll() {
  const { elements } = docOf(studio.getState());
  studio.select(elements.filter((e) => e.visible && !e.locked).map(({ id }) => id));
}
const sayFull = () =>
  studio.notify(
    'info',
    `A poster can have ${LIMITS.elements} elements. Remove some to add others.`,
  );

export function duplicateSelected() {
  const { selected } = studio.getState();
  if (!hasRoom(docOf(studio.getState()), selected.length)) return sayFull();
  let made: string[] = [];
  studio.edit('Duplicate', (doc) => {
    const copy = duplicate(doc, selected, (id) => placesNow([id])[0]?.place ?? null);
    made = copy.ids;
    return made.length > 0 ? copy.doc : doc;
  });
  if (made.length > 0) studio.select(made);
}
export function removeSelected() {
  const { selected } = studio.getState();
  studio.edit('Remove', removeElements(selected));
  studio.select(
    selected.filter((id) =>
      docOf(studio.getState()).elements.some((e) => e.id === id && e.visible),
    ),
  );
}
export function add(what: Parameters<typeof addElement>[1], label: string) {
  if (!hasRoom(docOf(studio.getState()))) return sayFull();
  let id = '';
  studio.edit(label, (doc) => {
    const added = addElement(doc, what);
    id = added.id;
    return added.doc;
  });
  studio.select([id]);
}
export const markedTime = () => {
  const { marked } = studio.getState();
  const { frames } = filmOf(studio.getState());
  return marked ?? frames[Math.floor(frames.length / 2)]?.time ?? 0;
};

/** Marks another frame of the film. The film says so by itself only while it has the focus. */
function stepFrame(by: number) {
  const { frames } = filmOf(studio.getState());
  const next =
    frames[Math.min(frames.length - 1, Math.max(0, nearestIndex(frames, markedTime()) + by))];
  if (!next) return;
  studio.mark(next.time);
  const hex = frameHex(next, docOf(studio.getState()).art.method);
  studio.announce(`Frame at ${formatTime(next.time)}, ${hex}`);
}

const TYPING =
  'textarea, select, [contenteditable], input:not([type=range], [type=checkbox], [type=radio])';
/** Controls that need the arrow keys for themselves. */
const ARROWS =
  'input, [role=slider], [role=radio], [role=tab], [role=menu], [role=menuitem], [role=listbox], [role=combobox], [role=toolbar], [role=separator], .strip';

/** The shortcut for a key press, or `null`. What it returns is run instead of the usual action. */
export function shortcutFor(event: KeyboardEvent): (() => void) | null {
  const target = event.target instanceof Element ? event.target : null;
  const isTyping = target?.closest(TYPING) != null;
  const hasMod = isMac ? event.metaKey : event.ctrlKey;
  const key = event.key.toLowerCase();
  // An open dialog or menu has the keyboard to itself. One that is fading out has not: whoever
  // removes something from a menu can take it back at once.
  const popup = target?.closest('[role=dialog], [role=menu], [role=listbox]');
  if (dialog.get() || (popup && !popup.hasAttribute('data-closed'))) return null;

  if (hasMod && !event.altKey) {
    if (key === 's') return () => void saveNow();
    if (key === 'e') return openExport;
    if (key === 'o') {
      return () => void chooseFile(VIDEO_TYPES).then((file) => file && openFile(file));
    }
    // Fields have an undo of their own for what is typed.
    if (isTyping) return null;
    if (key === 'z') return event.shiftKey ? studio.redo : studio.undo;
    if (key === 'y') return studio.redo;
    const { selected } = studio.getState();
    if (key === 'a') {
      return selectAll;
    }
    if (selected.length === 0) return null;
    if (key === 'd') return duplicateSelected;
    const [only] = selected;
    if (selected.length === 1 && only) {
      if (key === ']') return () => studio.edit('Move forward', reorder(only, 'forward'));
      if (key === '[') return () => studio.edit('Move back', reorder(only, 'backward'));
    }
    return null;
  }
  if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return null;

  if (key === 'escape') {
    if (isPreview.get()) return () => isPreview.set(false);
    return studio.getState().selected.length > 0 ? () => studio.select([]) : null;
  }
  const movable = selectedElements(studio.getState()).some(({ locked }) => !locked);
  if (movable && !isPreview.get()) {
    if (key === 'delete' || key === 'backspace') return removeSelected;
    const step = event.shiftKey ? 30 : 3;
    const by = {
      ...{ arrowleft: [-step, 0], arrowright: [step, 0] },
      ...{ arrowup: [0, -step], arrowdown: [0, step] },
    }[key];
    if (by && !target?.closest(ARROWS)) return () => nudge(by[0] as number, by[1] as number);
  }
  const isSideways = key === 'arrowleft' || key === 'arrowright';
  if (isSideways && !isPreview.get() && !target?.closest(ARROWS)) {
    if (studio.getState().selected.length > 0) return null;
    return () => stepFrame((key === 'arrowleft' ? -1 : 1) * (event.shiftKey ? 10 : 1));
  }
  // A list that is closed still takes letters and numbers, to jump to an entry.
  if (!singleKeys.get() || target?.closest('[role=combobox]')) return null;
  if (key === 'p') return event.repeat ? null : () => isPreview.set(!isPreview.get());
  if (key === '+' || key === '=') return () => askZoom('in');
  if (key === '-') return () => askZoom('out');
  if (key === '0') return () => askZoom('fit');
  if (key === '1') return () => askZoom('actual');
  return null;
}

export async function saveNow() {
  const { project } = studio.getState();
  if (project.status === 'new') studio.setProject({ status: 'unsaved' });
  await keeper.save();
  if (studio.getState().project.status === 'saved') {
    studio.announce('The project is saved in this browser.');
  }
}
