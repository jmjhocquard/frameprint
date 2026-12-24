import { Button } from '@base-ui/react/button';
import { Drawer } from '@base-ui/react/drawer';
import type { ReactElement, ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { Format } from './Toolbar.tsx';

interface ExportSheetProps {
  open: boolean;
  trigger: ReactElement;
  items: { format: Format; content: ReactNode }[];
  onOpenChange: (open: boolean) => void;
  onExport: (format: Format) => void;
}

/** The export formats on phones, in a sheet that slides up and can be swiped away. */
export default function ExportSheet(props: ExportSheetProps) {
  const { open, trigger, items, onOpenChange, onExport } = props;
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Trigger render={trigger} />
      <Drawer.Portal>
        <Drawer.Backdrop className="backdrop" />
        <Drawer.Viewport className="sheet-viewport">
          <Drawer.Popup className="sheet">
            <Drawer.Content>
              <div className="sheet-head">
                <Drawer.Title className="sheet-title">Export poster</Drawer.Title>
                <Drawer.Close className="icon-button" aria-label="Close">
                  <Icon name="X" size={20} />
                </Drawer.Close>
              </div>
              {items.map(({ format, content }) => (
                <Button
                  key={format}
                  className="menu-item"
                  data-format={format}
                  onClick={() => {
                    onOpenChange(false);
                    onExport(format);
                  }}
                >
                  {content}
                </Button>
              ))}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
