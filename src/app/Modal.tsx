import { Dialog } from '@base-ui/react/dialog';
import type { ReactNode } from 'react';
import { Icon } from '../ui/Icon.tsx';
import { dialog } from './ui.ts';

/** The frame of every dialog. It is there as long as the `dialog` atom names it. */
export function Modal(props: {
  title: string;
  className?: string;
  /** While something is being made, a stray click must not throw it away. */
  isBusy?: boolean;
  children: ReactNode;
}) {
  const { title, className = '', isBusy = false, children } = props;
  return (
    <Dialog.Root
      open
      onOpenChange={(open, details) => {
        if (open || (isBusy && details.reason === 'outside-press')) return;
        dialog.set(null);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className={`dialog ${className}`}>
          <div className="dialog-head">
            <Dialog.Title className="dialog-title">{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label="Close">
              <Icon name="X" size={18} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
