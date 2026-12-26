import { type RefObject, useEffect, useRef, useSyncExternalStore } from 'react';
import { TINY } from '../ui/useMedia.ts';

/** A value outside of React that components can follow. It is about the view, never the poster. */
export interface Atom<T> {
  get(): T;
  set(value: T): void;
  subscribe(listener: () => void): () => void;
}
export function atom<T>(value: T): Atom<T> {
  let current = value;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next) {
      if (Object.is(next, current)) return;
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
export const useAtom = <T>(source: Atom<T>): T =>
  useSyncExternalStore(source.subscribe, source.get);

/** In the order of the work: from the film to the finished sheet. */
export type PanelId = 'film' | 'looks' | 'artwork' | 'color' | 'text' | 'sheet' | 'layers';

/** The open panel, or `null` if the poster has all the room. A first visit begins with the film. */
export const openPanel = atom<PanelId | null>('film');
/** Goes on in another panel, with the keyboard at its tab if it was in the one before. */
export function goToPanel(id: PanelId) {
  // Asked before the change: when the old panel lets go of the focus is up to the browser.
  const isInside = document.activeElement?.closest('.panel');
  openPanel.set(id);
  if (isInside) document.querySelector<HTMLElement>(`.rail-tab[data-tab=${id}]`)?.focus();
}
/** Whether the properties are in a column of their own now, and not in the panel for layers. */
export const hasColumn = atom(false);
/** What was open before an element was selected, to go back to it. */
const panelBefore = atom<{ id: PanelId | null } | null>(null);

/** Shows the properties of what has just been selected on the poster, where they are not in view. */
export function showSelected() {
  if (hasColumn.get() || openPanel.get() === 'layers') return;
  panelBefore.set({ id: openPanel.get() });
  openPanel.set('layers');
}
/** Nothing is selected any more, so the panel from before comes back. */
export function leaveSelected() {
  const before = panelBefore.get();
  panelBefore.set(null);
  if (before && openPanel.get() === 'layers') openPanel.set(before.id);
}

/** How long a second click of two may take, in milliseconds. */
export const DOUBLE = 350;

/** The two halves of the panel for text. */
export const textPart = atom<'words' | 'type'>('words');
/** The poster alone, without any tools. */
export const isPreview = atom(false);
/** The time of the moment under the pointer, on the poster or in the timeline. */
export const hoverTime = atom<number | null>(null);
export const dialog = atom<'export' | 'projects' | 'shortcuts' | 'leave' | null>(null);
/** What was asked for while the poster on screen was not kept, to do it after all. */
export const leaving = atom<{ go: () => Promise<void> } | null>(null);

/** Sizes of the parts of the workspace in pixels, or `null` for the usual ones. */
export const filmHeight = atom<number | null>(null);
export const panelWidth = atom<number | null>(null);
export const columnWidth = atom<number | null>(null);
/** The panel on a phone, as a part of the height of the window. */
export const sheetShare = atom<number | null>(null);
/** Whether the properties have a column of their own, where there is room for one. */
export const isColumnOpen = atom(true);
/** Whether it shows now. After a click it waits a moment, because a second one may follow. */
export const isColumnShown = atom(false);
/** How much of the stage that column lies over, in pixels. */
export const columnCover = atom(0);
/**
 * Whether the picture and the colors of the marked frame show above the film, where that takes room
 * from the poster. `null` leaves it to the height of the window.
 */
export const isFrameOpen = atom<boolean | null>(null);
/** How many times longer the film is than the window for it. */
export const filmZoom = atom(1);
/** Prints are judged in neutral light. The dark room is for working at night. */
export const room = atom<'light' | 'dark'>(
  // What `room.js` has found for the first paint.
  globalThis.document?.documentElement.dataset.room === 'dark' ? 'dark' : 'light',
);

/** What the poster is shown at: its scale, and whether all of it is in view. */
export const viewState = atom<{ scale: number; isFit: boolean } | null>(null);

/** Rises whenever the presets of the user have changed. */
export const presetsChanged = atom(0);
/** Shortcuts of a single key can be in the way of speech input, so they can be turned off. */
export const singleKeys = atom(true);
/** Until the last project has been looked for. */
export const isStarting = atom(true);

export interface Guides {
  margins: boolean;
  thirds: boolean;
  columns: boolean;
  snap: boolean;
}
export const guides = atom<Guides>({ margins: false, thirds: false, columns: false, snap: true });

/** What the stage can be asked for from anywhere, such as the keyboard. */
export const zoomRequest = atom<{ to: 'fit' | 'in' | 'out' | 'actual'; id: number }>({
  ...{ to: 'fit', id: 0 },
});
export const askZoom = (to: 'fit' | 'in' | 'out' | 'actual') =>
  zoomRequest.set({ to, id: zoomRequest.get().id + 1 });

/** For controls that go away when they are used: the keyboard goes on at the poster. */
export const focusStage = () => document.querySelector<HTMLElement>('.stage')?.focus();

/** After a change that may have taken the focused control away: only then the keyboard goes on there. */
export const catchFocus = (goOn: () => void) =>
  setTimeout(() => document.activeElement === document.body && goOn());

/**
 * For buttons that go away once they are used: whoever works with the keyboard goes on at what comes
 * next to them, instead of at the top of the page.
 */
export function focusBeside(button: HTMLElement) {
  if (!button.matches(':focus-visible')) return;
  const area = button.closest('.panel, .inspector, .popover, .dialog');
  const all = [
    ...(area?.querySelectorAll<HTMLElement>('button, input, textarea, [tabindex]') ?? []),
  ];
  const usable = all.filter((e) => e === button || (e.tabIndex >= 0 && !e.matches(':disabled')));
  const at = usable.indexOf(button);
  const next = usable[at + 1] ?? usable[at - 1];
  if (next) next.focus();
  else focusStage();
}

/**
 * For a row that turns into a question or a field, and back: the keyboard goes on in the field or at
 * the safe answer (`data-safe`), and later at the control that began it (`data-step`), or at the
 * first one of the row if that is not there any more.
 */
export function useStepFocus(place: RefObject<HTMLElement | null>, step: string | null) {
  const last = useRef(step);
  useEffect(() => {
    const before = last.current;
    last.current = step;
    if (before === step) return;
    // After a menu has given the focus back to its button, which the field takes the place of.
    const timer = setTimeout(() => {
      const find = (what: string) => place.current?.querySelector<HTMLElement>(what);
      const input = step === null ? null : find('input');
      if (input instanceof HTMLInputElement) input.select();
      // A field takes the focus with its selection, though not everywhere.
      const goOn =
        step === null ? (find(`[data-step="${before}"]`) ?? find('button')) : find('[data-safe]');
      (input ?? goOn)?.focus();
    });
    return () => clearTimeout(timer);
  }, [place, step]);
}

/** The same for controls of the timeline, whose keyboard is the film. */
export const focusFilm = () =>
  document.querySelector<HTMLElement>('.film-input')?.focus({ preventScroll: true });

/** The same while a film may be on its way: then the button that stops it comes first. */
export function focusJobOrFilm() {
  const cancel = document.querySelector<HTMLElement>('.film-bar .job .button');
  if (cancel) cancel.focus();
  else focusFilm();
  // The film can be hidden by another panel.
  catchFocus(focusStage);
}

/** A film has been chosen, so its panel gives the room to the poster and to the frames. */
export function foldFilmPanel() {
  if (openPanel.get() !== 'film' || matchMedia(TINY).matches) return;
  const isInside = document.activeElement?.closest('.panel');
  openPanel.set(null);
  if (isInside) catchFocus(focusJobOrFilm);
}

/** Puts the cursor into the words of the selected free text, wherever its settings are shown. */
export function editOwnText() {
  const find = () => document.querySelector<HTMLElement>('[data-field="own-text"]');
  if (hasColumn.get()) isColumnShown.set(true);
  else if (!find()) openPanel.set('layers');
  requestAnimationFrame(() => find()?.focus());
}

/** Puts the cursor into the field for a text of the film, once its panel is there. */
export function editField(field: string) {
  textPart.set('words');
  openPanel.set('text');
  isPreview.set(false);
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-field="${CSS.escape(field)}"]`,
    );
    input?.focus();
    input?.select();
  });
}
