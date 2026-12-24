import { Button } from '@base-ui/react/button';
import { Drawer } from '@base-ui/react/drawer';
import { Menu } from '@base-ui/react/menu';
import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { ArrowUUpRightIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpRight';
import { CornersInIcon } from '@phosphor-icons/react/dist/csr/CornersIn';
import { CornersOutIcon } from '@phosphor-icons/react/dist/csr/CornersOut';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { ExportIcon } from '@phosphor-icons/react/dist/csr/Export';
import { FilePngIcon } from '@phosphor-icons/react/dist/csr/FilePng';
import { FileSvgIcon } from '@phosphor-icons/react/dist/csr/FileSvg';
import { FolderOpenIcon } from '@phosphor-icons/react/dist/csr/FolderOpen';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import { type ReactNode, useState } from 'react';
import { IconButton } from './IconButton.tsx';

export type Format = 'png' | 'png-large' | 'svg';

interface ToolbarProps {
  compact: boolean;
  /** File name of the video on the stage, or `null` for the demo. */
  fileName: string | null;
  length: string;
  /** Pixel size of the PNG at a given scale, such as "3000 × 2250 px". */
  dimensions: (scale: number) => string;
  /** Whether everything but the poster is out of the way. */
  solo: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canExport: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onResetSettings: () => void;
  onCloseVideo: () => void;
  onImport: () => void;
  onSolo: () => void;
  onExport: (format: Format) => void;
}

const isMac = /mac|iphone|ipad/i.test(navigator.userAgent);
const COMMAND = isMac ? '⌘' : 'Ctrl+';

function ExportControl({ compact, dimensions, canExport, onExport }: ToolbarProps) {
  const [open, setOpen] = useState(false);
  const formats: { format: Format; icon: ReactNode; name: string; detail: string }[] = [
    { format: 'png', icon: <FilePngIcon size={24} />, name: 'PNG image', detail: dimensions(1) },
    {
      format: 'png-large',
      icon: <FilePngIcon size={24} />,
      name: 'Large PNG for print',
      detail: dimensions(2),
    },
    {
      format: 'svg',
      icon: <FileSvgIcon size={24} />,
      name: 'SVG vector',
      detail: 'Any size, fonts embedded',
    },
  ];
  const trigger = (
    <Button className="button primary" disabled={!canExport} focusableWhenDisabled>
      <ExportIcon size={18} aria-hidden="true" />
      <span className="button-label">Export</span>
    </Button>
  );
  const describe = ({ icon, name, detail }: (typeof formats)[number]) => (
    <>
      {icon}
      <span>
        {name}
        <span className="secondary">{detail}</span>
      </span>
    </>
  );

  if (compact) {
    return (
      <Drawer.Root open={open} onOpenChange={setOpen}>
        <Drawer.Trigger render={trigger} />
        <Drawer.Portal>
          <Drawer.Backdrop className="backdrop" />
          <Drawer.Viewport className="sheet-viewport">
            <Drawer.Popup className="sheet">
              <Drawer.Content>
                <div className="sheet-head">
                  <Drawer.Title className="sheet-title">Export poster</Drawer.Title>
                  <Drawer.Close className="icon-button" aria-label="Close">
                    <XIcon size={20} />
                  </Drawer.Close>
                </div>
                {formats.map((item) => (
                  <Button
                    key={item.format}
                    className="menu-item"
                    data-format={item.format}
                    onClick={() => {
                      setOpen(false);
                      onExport(item.format);
                    }}
                  >
                    {describe(item)}
                  </Button>
                ))}
              </Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.Root>
    );
  }
  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger render={trigger} />
      <Menu.Portal>
        <Menu.Positioner className="positioner" align="end" sideOffset={6}>
          <Menu.Popup className="menu">
            {formats.map((item) => (
              <Menu.Item
                key={item.format}
                className="menu-item"
                data-format={item.format}
                onClick={() => onExport(item.format)}
              >
                {describe(item)}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function Toolbar(props: ToolbarProps) {
  const { compact, fileName, length, canUndo, canRedo, solo } = props;
  const { onUndo, onRedo, onResetSettings, onCloseVideo, onImport, onSolo } = props;
  return (
    <header className="toolbar">
      <h1 className="wordmark" translate="no">
        Frameprint
      </h1>
      <div className="source">
        <p className="source-name" title={fileName ?? undefined}>
          {fileName ?? 'Synthetic demo'}
        </p>
        {!compact && <span className="secondary number length">{length}</span>}
        {!compact && fileName && (
          <IconButton label="Close video" onClick={onCloseVideo}>
            <XIcon size={16} />
          </IconButton>
        )}
      </div>

      <div className="toolbar-group">
        <IconButton label="Undo" shortcut={`${COMMAND}Z`} disabled={!canUndo} onClick={onUndo}>
          <ArrowUUpLeftIcon size={18} />
        </IconButton>
        {!compact && (
          <>
            <IconButton
              label="Redo"
              shortcut={isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z'}
              disabled={!canRedo}
              onClick={onRedo}
            >
              <ArrowUUpRightIcon size={18} />
            </IconButton>
            <IconButton label="Reset poster settings" onClick={onResetSettings}>
              <ArrowCounterClockwiseIcon size={18} />
            </IconButton>
            <IconButton
              className="solo"
              label={solo ? 'Show the tools' : 'Show only the poster'}
              shortcut="F"
              onClick={onSolo}
            >
              {solo ? <CornersInIcon size={18} /> : <CornersOutIcon size={18} />}
            </IconButton>
          </>
        )}
        {compact && (
          <Menu.Root>
            <Menu.Trigger className="icon-button" aria-label="More actions">
              <DotsThreeIcon size={22} weight="bold" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="positioner" align="end" sideOffset={6}>
                <Menu.Popup className="menu">
                  <Menu.Item className="menu-item" disabled={!canRedo} onClick={onRedo}>
                    <ArrowUUpRightIcon size={20} />
                    Redo
                  </Menu.Item>
                  <Menu.Item className="menu-item" onClick={onResetSettings}>
                    <ArrowCounterClockwiseIcon size={20} />
                    Reset poster settings
                  </Menu.Item>
                  {fileName && (
                    <Menu.Item className="menu-item" onClick={onCloseVideo}>
                      <XIcon size={20} />
                      Close video
                    </Menu.Item>
                  )}
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
        )}
      </div>

      <div className="toolbar-group">
        <Button className="button" onClick={onImport} aria-label="Import video">
          <FolderOpenIcon size={18} aria-hidden="true" />
          <span className="button-label">Import video</span>
        </Button>
        <ExportControl {...props} />
      </div>
    </header>
  );
}
