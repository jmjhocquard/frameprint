import { useSyncExternalStore } from 'react';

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

export const PANELS = ['looks', 'artwork', 'color', 'type', 'layout', 'words', 'layers'] as const;
export type PanelId = (typeof PANELS)[number];
/** On phones the timeline and the selected element are panels too. */
export type ViewId = PanelId | 'film' | 'selected';

/** The open panel, or `null` if the poster has all the room. */
export const openPanel = atom<ViewId | null>('looks');
/** The poster alone, without any tools. */
export const isPreview = atom(false);
/** The time of the moment under the pointer, on the poster or in the timeline. */
export const hoverTime = atom<number | null>(null);
export const dialog = atom<'export' | 'projects' | 'shortcuts' | 'leave' | null>(null);
/** What was asked for while the poster on screen was not kept, to do it after all. */
export const leaving = atom<{ go: () => Promise<void> } | null>(null);

/** The height of the film strip in pixels, or `null` for the usual one. */
export const filmHeight = atom<number | null>(null);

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

/** The same for controls of the timeline, whose keyboard is the film. */
export const focusFilm = () =>
  document.querySelector<HTMLElement>('.film-input')?.focus({ preventScroll: true });

/** Puts the cursor into the words of the selected free text, wherever its settings are shown. */
export function editOwnText() {
  const find = () => document.querySelector<HTMLElement>('[data-field="own-text"]');
  if (!find()) openPanel.set('selected');
  requestAnimationFrame(() => find()?.focus());
}

/** Puts the cursor into the field for a text of the film, once its panel is there. */
export function editField(field: string) {
  openPanel.set('words');
  isPreview.set(false);
  requestAnimationFrame(() => {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      `[data-field="${CSS.escape(field)}"]`,
    );
    input?.focus();
    input?.select();
  });
}
