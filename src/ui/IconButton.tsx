import { Button } from '@base-ui/react/button';
import { Tooltip } from '@base-ui/react/tooltip';
import type { ComponentProps, ReactNode } from 'react';

interface IconButtonProps extends Omit<ComponentProps<typeof Button>, 'aria-label' | 'className'> {
  label: string;
  className?: string;
  /** Shown after the label, for example "Ctrl+Z". */
  shortcut?: string;
  /** Where the tooltip opens if there is room. */
  side?: 'bottom' | 'left' | 'top';
  children: ReactNode;
}

/** An icon-only button. Its label names it for assistive technology and fills its tooltip. */
export function IconButton({
  label,
  className = '',
  shortcut,
  side = 'bottom',
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        render={
          <Button
            {...props}
            focusableWhenDisabled
            className={`icon-button ${className}`}
            aria-label={label}
          />
        }
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner side={side} sideOffset={6} collisionPadding={8}>
          <Tooltip.Popup className="tooltip">
            {label}
            {shortcut && <kbd>{shortcut}</kbd>}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
