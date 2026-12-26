import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { askZoom, type Guides, guides as guidesAtom, useAtom, viewState } from './ui.ts';

const GUIDES: readonly (readonly [keyof Guides, string])[] = [
  ['margins', 'Margins'],
  ['thirds', 'Thirds'],
  ['columns', 'Columns'],
  ['snap', 'Snap to lines'],
];

/** How the poster is looked at. It never changes the poster itself. */
export function ViewBar({ side = 'left' }: { side?: 'left' | 'bottom' }) {
  const shown = useAtom(guidesAtom);
  const view = useAtom(viewState);
  return (
    <div className="view-bar" role="toolbar" aria-label="View">
      <Menu.Root>
        <Menu.Trigger className="icon-button" aria-label="Guides" title="Guides">
          <Icon name="GridFour" size={16} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="positioner" side={side} sideOffset={6}>
            <Menu.Popup className="menu">
              {GUIDES.map(([id, label]) => (
                <Menu.CheckboxItem
                  key={id}
                  className="menu-item"
                  checked={shown[id]}
                  onCheckedChange={(on) => guidesAtom.set({ ...shown, [id]: on })}
                >
                  <span className="menu-check">
                    <Menu.CheckboxItemIndicator>
                      <Icon name="Check" size={12} />
                    </Menu.CheckboxItemIndicator>
                  </span>
                  {label}
                </Menu.CheckboxItem>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <IconButton label="Zoom out" shortcut="−" side={side} onClick={() => askZoom('out')}>
        <Icon name="MagnifyingGlassMinus" size={16} />
      </IconButton>
      <Button
        className="zoom-value number"
        title={view?.isFit ? 'Show at real size' : 'Show the whole poster'}
        disabled={!view}
        onClick={() => askZoom(view?.isFit ? 'actual' : 'fit')}
      >
        <span className="visually-hidden">Zoom, </span>
        {view ? `${Math.round(view.scale * 100)}%` : '–'}
      </Button>
      <IconButton label="Zoom in" shortcut="+" side={side} onClick={() => askZoom('in')}>
        <Icon name="MagnifyingGlassPlus" size={16} />
      </IconButton>
    </div>
  );
}
