import { useSyncExternalStore } from 'react';

/** Phones held upright: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px) and (min-height: 400px)';

/** Phones held sideways. The film would leave no room for the poster, so it becomes a panel. */
export const LOW = '(max-height: 499px) and (min-width: 600px), (max-height: 399px)';

/** From here on the properties have a column of their own. Below, they are in the panels. */
export const ROOMY = '(min-width: 1280px)';

/** Large screens, on which a panel can be wider without taking room from the poster. */
export const VAST = '(min-width: 1900px)';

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
