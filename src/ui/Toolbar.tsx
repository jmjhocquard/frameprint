import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { lazy, type ReactNode, type RefObject, Suspense, useState } from 'react';
import { Icon } from './Icon.tsx';
import { IconButton } from './IconButton.tsx';
import { JobStatus, type JobStatusProps } from './Steps.tsx';

export type Format = 'png' | 'png-large' | 'svg';

/** Only phones need the sheet, so only they load it. */
const ExportSheet = lazy(() => import('./ExportSheet.tsx'));

interface ToolbarProps {
  compact: boolean;
  /** Keeps only the frequent actions in sight and the others in a menu. */
  slim: boolean;
  /** The running job, unless it is shown elsewhere. */
  job: JobStatusProps | null;
  moreRef: RefObject<HTMLButtonElement | null>;
  /** File name of the video on the stage, or `null` for the demo. */
  fileName: string | null;
  length: string;
  /** Pixel size of the PNG at a given scale, such as "3000 × 2250 px". */
  dimensions: (scale: number) => string;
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
export const COMMAND = isMac ? '⌘' : 'Ctrl+';

function ExportControl({ compact, dimensions, canExport, onExport }: ToolbarProps) {
  const [open, setOpen] = useState(false);
  const formats: { format: Format; icon: ReactNode; name: string; detail: string }[] = [
    {
      format: 'png',
      icon: <Icon name="FilePng" size={24} />,
      name: 'PNG image',
      detail: dimensions(1),
    },
    {
      format: 'png-large',
      icon: <Icon name="FilePng" size={24} />,
      name: 'Large PNG for print',
      detail: dimensions(2),
    },
    {
      format: 'svg',
      icon: <Icon name="FileSvg" size={24} />,
      name: 'SVG vector',
      detail: 'Any size, fonts embedded',
    },
  ];
  const trigger = (
    <Button className="button primary" disabled={!canExport} focusableWhenDisabled>
      <Icon name="Export" size={18} />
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
      <Suspense fallback={trigger}>
        <ExportSheet
          open={open}
          trigger={trigger}
          items={formats.map((item) => ({ format: item.format, content: describe(item) }))}
          onOpenChange={setOpen}
          onExport={onExport}
        />
      </Suspense>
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
  const { slim, job, moreRef, fileName, length, canUndo, canRedo } = props;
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
        {!slim && !job && <span className="secondary number length">{length}</span>}
        {!slim && !job && fileName && (
          <IconButton label="Close video" onClick={onCloseVideo}>
            <Icon name="X" size={16} />
          </IconButton>
        )}
        {job && <JobStatus {...job} />}
      </div>

      <div className="toolbar-group edits">
        <IconButton label="Undo" shortcut={`${COMMAND}Z`} disabled={!canUndo} onClick={onUndo}>
          <Icon name="ArrowUUpLeft" size={18} />
        </IconButton>
        {!slim && (
          <>
            <IconButton
              label="Redo"
              shortcut={isMac ? '⇧⌘Z' : 'Ctrl+Shift+Z'}
              disabled={!canRedo}
              onClick={onRedo}
            >
              <Icon name="ArrowUUpRight" size={18} />
            </IconButton>
            <IconButton label="Reset poster settings" onClick={onResetSettings}>
              <Icon name="ArrowCounterClockwise" size={18} />
            </IconButton>
            <IconButton label="Show only the poster" shortcut={`${COMMAND}.`} onClick={onSolo}>
              <Icon name="CornersOut" size={18} />
            </IconButton>
          </>
        )}
        {slim && (
          <Menu.Root>
            <Menu.Trigger ref={moreRef} className="icon-button" aria-label="More actions">
              <Icon name="DotsThree" size={22} />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className="positioner" align="end" sideOffset={6}>
                <Menu.Popup className="menu">
                  <Menu.Item className="menu-item" onClick={onSolo}>
                    <Icon name="CornersOut" size={20} />
                    Show only the poster
                  </Menu.Item>
                  <Menu.Item className="menu-item" disabled={!canRedo} onClick={onRedo}>
                    <Icon name="ArrowUUpRight" size={20} />
                    Redo
                  </Menu.Item>
                  <Menu.Item className="menu-item" onClick={onResetSettings}>
                    <Icon name="ArrowCounterClockwise" size={20} />
                    Reset poster settings
                  </Menu.Item>
                  {fileName && (
                    <Menu.Item className="menu-item" onClick={onCloseVideo}>
                      <Icon name="X" size={20} />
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
          <Icon name="FolderOpen" size={18} />
          <span className="button-label">Import video</span>
        </Button>
        <ExportControl {...props} />
      </div>
    </header>
  );
}
