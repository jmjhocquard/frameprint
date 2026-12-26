import type { CSSProperties } from 'react';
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

/** The same, and on larger screens a window that lies over the panel it belongs to. */
export function useOverPanel(trigger: () => HTMLElement | null) {
  const instead = useInsteadOfPanel();
  if (instead) return instead;
  // Beside the trigger from top to bottom, and inside the panel from left to right.
  const anchor = () => {
    const own = trigger();
    const around = own?.closest('.panel, .inspector');
    if (!own || !around) return own;
    return {
      getBoundingClientRect() {
        const { left, width } = around.getBoundingClientRect();
        const { top, height } = own.getBoundingClientRect();
        return new DOMRect(left, top, width, height);
      },
    };
  };
  return {
    positioner: {
      anchor,
      side: 'right',
      align: 'center',
      sideOffset: ({ positioner }: { positioner: { width: number } }) => -positioner.width - 8,
    } as const,
    popup: {},
  };
}
