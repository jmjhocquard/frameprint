import { useSyncExternalStore } from 'react';

/** Phones held upright: the artwork on top, one tool panel at a time below it. */
export const COMPACT = '(max-width: 599px) and (min-height: 400px)';

/** Phones held sideways. The film would leave no room for the poster, so it becomes a panel. */
export const LOW = '(max-height: 499px) and (min-width: 600px), (max-height: 399px)';

/** Too narrow for every action in a row: the rare ones move into a menu. */
export const SLIM = '(max-width: 899px)';

/** The window is wider than it is high, so controls beside the poster cost it nothing. */
export const WIDE = '(min-aspect-ratio: 1 / 1)';

/** Changes when the window moves to another screen, or when the page is magnified. */
export function usePixelRatio(): number {
  return useSyncExternalStore(
    (notify) => {
      let list: MediaQueryList;
      // A query only knows one ratio, so each change needs the next query.
      const watch = () => {
        list = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
        list.addEventListener('change', changed, { once: true });
      };
      const changed = () => {
        watch();
        notify();
      };
      watch();
      // Magnifying the page also changes how many CSS pixels wide it is.
      window.addEventListener('resize', notify);
      return () => {
        list.removeEventListener('change', changed);
        window.removeEventListener('resize', notify);
      };
    },
    () => devicePixelRatio,
  );
}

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
