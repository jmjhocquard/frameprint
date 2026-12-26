import { useRef } from 'react';
import { writeSetting } from '../state/storage.ts';
import { useAtom } from './ui.ts';
import { type Reach, within } from './workspace.ts';

interface SplitterProps {
  reach: Reach;
  label: string;
  /** Which edge of its part it is. The part grows when that edge is pulled outwards. */
  edge: 'top' | 'left' | 'right';
  /** Reads the size on screen, which a small window can limit, when a drag begins. */
  measure: (splitter: HTMLElement) => number | undefined;
  /** How many units of the size one pixel is. */
  scale?: () => number;
}

/** The edge between two parts of the workspace. It is dragged, or moved with the arrow keys. */
export function Splitter({ reach, label, edge, measure, scale = () => 1 }: SplitterProps) {
  const size = useAtom(reach.size) ?? reach.usual;
  const from = useRef<{ at: number; size: number } | null>(null);
  const isUpright = edge !== 'top';
  const outwards = edge === 'right' ? 1 : -1;
  const keep = () => void writeSetting(reach.setting, reach.size.get());
  const change = (next: number | null) => {
    reach.size.set(next === null ? null : within(reach, next));
    if (!from.current) keep();
  };
  const grow = isUpright ? (outwards > 0 ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp';
  const shrink = isUpright ? (outwards > 0 ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown';
  return (
    // biome-ignore lint/a11y/useSemanticElements: a rule cannot be moved
    <div
      className="splitter"
      data-edge={edge}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={isUpright ? 'vertical' : 'horizontal'}
      aria-valuemin={reach.least}
      aria-valuemax={reach.most}
      aria-valuenow={size}
      title="Drag to resize, double-click to reset"
      onDoubleClick={() => change(null)}
      onKeyDown={(event) => {
        const { key } = event;
        if (key === grow) change(size + reach.step);
        else if (key === shrink) change(size - reach.step);
        else if (key === 'Home') change(reach.least);
        else if (key === 'End') change(reach.most);
        else return;
        event.preventDefault();
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const at = isUpright ? event.clientX : event.clientY;
        from.current = { at, size: measure(event.currentTarget) ?? size };
      }}
      onPointerMove={(event) => {
        const start = from.current;
        if (!start) return;
        const moved = (isUpright ? event.clientX : event.clientY) - start.at;
        if (moved !== 0) change(start.size + moved * outwards * scale());
      }}
      onLostPointerCapture={() => {
        from.current = null;
        keep();
      }}
    />
  );
}
