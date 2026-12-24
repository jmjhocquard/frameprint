import { useSyncExternalStore } from 'react';

/** Narrow or portrait screens: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px), (max-width: 899px) and (max-aspect-ratio: 1/1)';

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
