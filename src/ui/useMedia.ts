import { useSyncExternalStore } from 'react';

/** Phones held upright: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px)';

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
