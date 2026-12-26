import { useSyncExternalStore } from 'react';

/** Phones held upright: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px) and (min-height: 400px)';

/** Phones held sideways. The film stands beside the poster, which would have no room above it. */
export const LOW = '(max-height: 499px) and (min-width: 600px), (max-height: 399px)';

/** The smallest windows, in which the film has no place of its own and stays in its panel. */
export const TINY = '(max-width: 599px) and (max-height: 399px)';

/**
 * Too narrow for the marked frame to stand beside the film, so it stands above it. A window with
 * little height has it beside the film for longer, because the poster needs that height.
 */
export const NARROW = '(max-width: 719px), (max-width: 899px) and (min-height: 900px)';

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
