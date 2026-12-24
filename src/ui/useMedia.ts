import { useSyncExternalStore } from 'react';

/** Phones held upright: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px)';

/** Too narrow for every action in a row: the rare ones move into a menu. */
export const SLIM = '(max-width: 899px)';

/** The window is wider than it is high, so controls beside the poster cost it nothing. */
export const WIDE = '(min-aspect-ratio: 1 / 1)';

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const list = matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    () => matchMedia(query).matches,
  );
}
