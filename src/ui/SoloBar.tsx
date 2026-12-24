import type { RefObject } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { useMedia, WIDE } from './useMedia.ts';

interface SoloBarProps {
  full: boolean;
  exitRef: RefObject<HTMLButtonElement | null>;
  onFull: () => void;
  onExit: () => void;
}

/** All that is left beside the poster when it has the window to itself. */
export function SoloBar({ full, exitRef, onFull, onExit }: SoloBarProps) {
  // Away from the other button.
  const side = useMedia(WIDE) ? 'left' : 'bottom';
  return (
    <header className="solo-bar">
      <h1 className="visually-hidden">Frameprint</h1>
      <IconButton ref={exitRef} side={side} label="Show the tools" shortcut="Esc" onClick={onExit}>
        <Icon name="CornersIn" size={20} />
      </IconButton>
      <IconButton
        side={side}
        label={full ? 'Fit the window' : 'Show at full size'}
        onClick={onFull}
      >
        <Icon name={full ? 'MagnifyingGlassMinus' : 'MagnifyingGlassPlus'} size={20} />
      </IconButton>
    </header>
  );
}
