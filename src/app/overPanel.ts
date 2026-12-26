import { type CSSProperties, useMemo } from 'react';
import { COMPACT, useMedia } from '../ui/useMedia.ts';
import { sheetShare, useAtom } from './ui.ts';
import { SHEET } from './workspace.ts';

/** On a phone a list or a small window takes the place of the panel, so that the poster stays in view. */
export function useInsteadOfPanel() {
  const isCompact = useMedia(COMPACT);
  const share = useAtom(sheetShare) ?? SHEET.usual;
  if (!isCompact) return null;
  const style: CSSProperties = { height: `${share}dvh`, minHeight: '14rem' };
  return {
    positioner: { anchor: () => document.querySelector('.rail'), side: 'top' } as const,
    popup: { style },
  };
}

/**
 * The same, and on larger screens a window that lies over the panel it belongs to. With another
 * `key`, it goes to where the trigger is then.
 */
export function useOverPanel(trigger: () => HTMLElement | null, key: unknown = null) {
  const instead = useInsteadOfPanel();
  // Beside the trigger from top to bottom, and inside the panel from left to right.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new anchor is what moves the window
  const anchor = useMemo(
    () => ({
      getBoundingClientRect() {
        const own = trigger();
        const { top, height, ...beside } = (own ?? document.body).getBoundingClientRect().toJSON();
        const around = own?.closest('.panel, .inspector')?.getBoundingClientRect() ?? beside;
        return new DOMRect(around.left, top, around.width, height);
      },
      // What scrolls around it moves the window along.
      get contextElement() {
        return trigger() ?? document.body;
      },
    }),
    [key],
  );
  if (instead) return instead;
  return {
    positioner: {
      anchor,
      side: 'right',
      align: 'center',
      sideOffset: ({ positioner }: { positioner: { width: number } }) => -positioner.width - 8,
    } as const,
    // It comes out of the color at its left, and not out of its own far edge.
    popup: { style: { transformOrigin: 'left center' } as CSSProperties },
  };
}
