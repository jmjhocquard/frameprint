import '../styles/studio.css';
import { Button } from '@base-ui/react/button';
import { Tabs } from '@base-ui/react/tabs';
import { Tooltip } from '@base-ui/react/tooltip';
import {
  Component,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { filmOf } from '../state/studio.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { COMPACT, LOW, ROOMY, TINY, useMedia, VAST } from '../ui/useMedia.ts';
import { fonts, keeper, studio, useDoc, useFonts, usePoster, useStudio } from './context.ts';
import ExportDialog from './ExportDialog.tsx';
import type { FilmPlace } from './FrameTools.tsx';
import { openFile, VIDEO_TYPES } from './files.ts';
import { Selected } from './Inspector.tsx';
import { LeaveDialog } from './LeaveDialog.tsx';
import { DemoNote, Notices } from './Notices.tsx';
import ProjectsDialog from './ProjectsDialog.tsx';
import { ArtworkPanel } from './panels/Artwork.tsx';
import { ColorPanel } from './panels/Color.tsx';
import { Begin, FilmPanel } from './panels/Film.tsx';
import { LayersPanel } from './panels/Layers.tsx';
import { LooksPanel } from './panels/Looks.tsx';
import { SheetPanel } from './panels/Sheet.tsx';
import { TextPanel } from './panels/Text.tsx';
import ShortcutsDialog from './ShortcutsDialog.tsx';
import { Splitter } from './Splitter.tsx';
import { Stage } from './Stage.tsx';
import { shortcutFor } from './shortcuts.ts';
import { Timeline } from './Timeline.tsx';
import { saveProjectFile, Toolbar } from './Toolbar.tsx';
import {
  catchFocus,
  columnCover,
  hasColumn as columnShown,
  columnWidth,
  DOUBLE,
  dialog,
  filmHeight,
  focusFilm,
  focusStage,
  foldFilmPanel,
  isColumnOpen,
  isColumnShown,
  isPreview,
  isStarting,
  leaveSelected,
  openPanel,
  type PanelId,
  panelWidth,
  room,
  sheetShare,
  useAtom,
} from './ui.ts';
import {
  COLUMN,
  FILM,
  PANEL,
  type Reach,
  restoreWorkspace,
  SHEET,
  WIDE_PANEL,
} from './workspace.ts';

const PANELS: readonly { id: PanelId; label: string; icon: IconName; Panel: () => ReactNode }[] = [
  { id: 'film', label: 'Film', icon: 'FilmStrip', Panel: FilmPanel },
  { id: 'looks', label: 'Looks', icon: 'Cards', Panel: LooksPanel },
  { id: 'artwork', label: 'Artwork', icon: 'SquaresFour', Panel: ArtworkPanel },
  { id: 'color', label: 'Color', icon: 'Palette', Panel: ColorPanel },
  { id: 'text', label: 'Text', icon: 'TextAa', Panel: TextPanel },
  { id: 'sheet', label: 'Sheet', icon: 'FrameCorners', Panel: SheetPanel },
  { id: 'layers', label: 'Layers', icon: 'Stack', Panel: LayersPanel },
];

function Dialogs() {
  const open = useAtom(dialog);
  return (
    <DialogGuard key={open}>
      {open === 'export' && <ExportDialog />}
      {open === 'projects' && <ProjectsDialog />}
      {open === 'shortcuts' && <ShortcutsDialog />}
      {open === 'leave' && <LeaveDialog />}
    </DialogGuard>
  );
}

/** Keeps a dialog that breaks from taking the whole page with it. */
class DialogGuard extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };
  static getDerivedStateFromError = () => ({ hasFailed: true });
  override componentDidCatch() {
    dialog.set(null);
    studio.notify(
      'error',
      'This part of Frameprint could not be opened. Save your project as a file, then reload the page.',
      { label: 'Save file', run: saveProjectFile },
    );
  }
  override render() {
    return this.state.hasFailed ? null : this.props.children;
  }
}

/** The last resort. The project itself is kept apart from the interface, so it can be saved. */
class PageGuard extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };
  static getDerivedStateFromError = () => ({ hasFailed: true });
  override render() {
    if (!this.state.hasFailed) return this.props.children;
    return (
      <main className="crash">
        <h1>Frameprint stopped</h1>
        <p>
          Something went wrong while drawing the page. Your project is still here: save it as a
          file, then reload. If the same happens again, start with the demo. The project stays in
          your list.
        </p>
        <Button className="button primary" onClick={saveProjectFile}>
          Save project file
        </Button>
        <Button className="button" onClick={() => location.reload()}>
          Reload
        </Button>
        <Button
          className="button"
          onClick={() => void keeper.forgetLast().then(() => location.reload())}
        >
          Start with the demo
        </Button>
      </main>
    );
  }
}

/** Looks for the last project, then draws the demo if there is none. Runs once a page. */
let hasBegun = false;
async function begin() {
  if (hasBegun) return;
  hasBegun = true;
  try {
    await restoreWorkspace();
    // The project opens without its imported fonts too, and says which ones are missing.
    await fonts.restoreLocal().catch(() => undefined);
    // The film is there already, so the work goes on at the poster and at its frames.
    if (await keeper.resume()) foldFilmPanel();
  } catch {
    // Without a store the app starts as on a first visit.
  }
  isStarting.set(false);
  await studio.start();
}

export function App() {
  return (
    <PageGuard>
      <Tooltip.Provider delay={500}>
        <Workspace />
      </Tooltip.Provider>
    </PageGuard>
  );
}

/** One word for what the app is doing, for the page and for tests that wait for it. */
function useActivity(): 'starting' | 'reading' | 'drawing' | 'stopped' | 'idle' {
  const isEarly = useAtom(isStarting);
  const isReading = useStudio((state) => state.job !== null || filmOf(state).expected !== null);
  const poster = usePoster();
  const doc = useDoc();
  const { loading, failed } = useFonts();
  if (isEarly) return 'starting';
  if (isReading) return 'reading';
  if (!poster && loading.size === 0 && failed.size > 0) return 'stopped';
  return poster && (loading.size === 0 || fonts.isReady(doc)) ? 'idle' : 'drawing';
}

const pixels = (size: number) => `${size}px`;

/**
 * What changes with every step of a splitter or a font on its way. It is apart from the workspace, so
 * that nothing inside of it is drawn again for that.
 */
function Shell(props: { isAlone: boolean; panel: Reach; children: ReactNode }) {
  const { isAlone, panel, children } = props;
  const film = useAtom(filmHeight);
  const sizes = {
    '--panel-width': pixels(useAtom(panelWidth) ?? panel.usual),
    '--column-width': pixels(useAtom(columnWidth) ?? COLUMN.usual),
    '--sheet-share': `${useAtom(sheetShare) ?? SHEET.usual}dvh`,
    // Without one, the usual height goes by that of the window.
    ...(film !== null && { '--film-height': pixels(film) }),
  } as CSSProperties;
  const [isDropping, setDropping] = useState(false);
  const activity = useActivity();
  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only for dropping files; the toolbar opens the same ones
    <div
      className="workspace"
      style={sizes}
      data-activity={activity}
      data-alone={isAlone || undefined}
      onDragOver={(event) => {
        // The whole page accepts files: a miss would make the browser open the file itself.
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(false);
        const [file] = event.dataTransfer.files;
        if (file) void openFile(file);
      }}
    >
      {children}
      {isDropping && (
        <div className="drop-note" aria-hidden="true">
          Drop a video, a project, presets or a font
        </div>
      )}
    </div>
  );
}

function Workspace() {
  const summary = useStudio((state) => state.summary);
  const isCompact = useMedia(COMPACT);
  const isRoomy = useMedia(ROOMY);
  const isLow = useMedia(LOW);
  const panel = useMedia(VAST) ? WIDE_PANEL : PANEL;
  const isAlone = useAtom(isPreview);
  const hasColumn = useAtom(isColumnOpen) && isRoomy;
  const light = useAtom(room);
  const exit = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void begin();
    const press = (event: KeyboardEvent) => {
      // A button that is off keeps every key to itself, even one that went off by being pressed.
      const isOff =
        event.target instanceof Element && event.target.closest('button[data-disabled]');
      if (event.defaultPrevented && !isOff) return;
      const run = shortcutFor(event);
      if (!run) return;
      event.preventDefault();
      run();
    };
    // A phone can end a page in the background without another word.
    const hide = () => document.visibilityState === 'hidden' && void keeper.flush();
    const leavePage = (event: BeforeUnloadEvent) => {
      if (!keeper.isAtRisk()) return;
      void keeper.flush();
      event.preventDefault();
      // Older browsers only ask if this is set.
      event.returnValue = true;
    };
    // Firefox leaves a control where it is as long as a part of it can be seen, and WebKit shows a
    // number without the slider that belongs to it.
    const show = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
      if (!target.closest('.panel, .inspector')) return;
      (target.closest('.range') ?? target).scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('focusin', show);
    window.addEventListener('keydown', press);
    window.addEventListener('beforeunload', leavePage);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('focusin', show);
      window.removeEventListener('keydown', press);
      window.removeEventListener('beforeunload', leavePage);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  // Before the tooltip of the button, which would take the first press for itself.
  useEffect(() => {
    if (!isAlone) return;
    const leave = (event: KeyboardEvent) => {
      const isInMenu = event.target instanceof Element && event.target.closest('[role=menu]');
      if (event.key !== 'Escape' || dialog.get() || isInMenu) return;
      event.preventDefault();
      event.stopPropagation();
      isPreview.set(false);
    };
    window.addEventListener('keydown', leave, true);
    return () => window.removeEventListener('keydown', leave, true);
  }, [isAlone]);

  // Menus and dialogs hang outside of the workspace, and stand in the same room.
  useEffect(() => {
    document.documentElement.dataset.room = light;
    // For `room.js`, which needs it before the first paint of the next visit.
    try {
      localStorage.setItem('frameprint-room', light);
    } catch {
      // Then the page is light for a moment.
    }
    const color = getComputedStyle(document.documentElement).getPropertyValue('--rail').trim();
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', color);
  }, [light]);

  const wasAlone = useRef(false);
  useEffect(() => {
    if (isAlone) exit.current?.focus();
    else if (wasAlone.current) document.querySelector<HTMLElement>('[data-preview]')?.focus();
    wasAlone.current = isAlone;
  }, [isAlone]);

  const isTiny = useMedia(TINY);
  const place: FilmPlace = isTiny ? 'panel' : isCompact ? 'phone' : isLow ? 'side' : 'dock';
  // On a phone an open panel lies where the film is, so that the poster keeps its size.
  const isCovered = useAtom(openPanel) !== null && place !== 'dock';
  const hasFilm = !isAlone && place !== 'panel' && !isCovered;
  return (
    <Shell isAlone={isAlone} panel={panel}>
      <p className="visually-hidden" role="status">
        {summary}
      </p>
      <input
        type="file"
        accept={VIDEO_TYPES}
        hidden
        data-testid="file-input"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          // Clearing the value lets the same file be chosen twice in a row.
          event.currentTarget.value = '';
          if (file) void openFile(file);
        }}
      />
      {isAlone ? (
        <header className="alone-bar">
          <h1 className="visually-hidden">Frameprint</h1>
          <IconButton ref={exit} label="Back to editing" onClick={() => isPreview.set(false)}>
            <Icon name="CornersIn" size={18} />
          </IconButton>
        </header>
      ) : (
        <Toolbar />
      )}
      <Panels {...{ isCompact, hasColumn, place, isHidden: isAlone, panel }} />
      <main className="stage-area">
        <Stage hasBar={isCompact || isLow} />
        <DemoNote />
        <Notices film={hasFilm ? 'dock' : isTiny && !isAlone ? 'panel' : null} />
      </main>
      {!isAlone && hasColumn && <Properties />}
      {hasFilm && (
        <section className="timeline" aria-label="Film">
          {place === 'dock' && (
            <Splitter
              {...{ reach: FILM, label: 'Height of the film', edge: 'top' }}
              measure={(edge) => edge.parentElement?.querySelector('.strip')?.clientHeight}
            />
          )}
          <Timeline place={place} />
        </section>
      )}
      <Dialogs />
    </Shell>
  );
}

/** What is selected, in a column over the edge of the stage for as long as something is. */
function Properties() {
  const isSelecting = useStudio((state) => state.selected.length > 0);
  const width = useAtom(columnWidth) ?? COLUMN.usual;
  const isShown = useAtom(isColumnShown);
  useEffect(() => {
    if (!isSelecting) return;
    // The second click of two must not find the poster in another place.
    const timer = setTimeout(() => isColumnShown.set(true), DOUBLE);
    return () => {
      clearTimeout(timer);
      isColumnShown.set(false);
    };
  }, [isSelecting]);
  useEffect(() => {
    columnCover.set(isShown ? width : 0);
    return () => columnCover.set(0);
  }, [isShown, width]);
  if (!isShown || !isSelecting) return null;
  return (
    <aside className="column" aria-label="Properties">
      <Splitter
        {...{ reach: COLUMN, label: 'Width of the properties', edge: 'left' }}
        measure={(edge) => edge.parentElement?.clientWidth}
      />
      <div className="inspector">
        <Selected />
      </div>
    </aside>
  );
}

function Panels(props: {
  isCompact: boolean;
  hasColumn: boolean;
  place: FilmPlace;
  isHidden: boolean;
  panel: Reach;
}) {
  const { isCompact, hasColumn, place, isHidden, panel } = props;
  const open = useAtom(openPanel);
  const isSelecting = useStudio((state) => state.selected.length > 0);
  /** What was open before a click or a key press, to tell the second one on a tab from the first. */
  const before = useRef<PanelId | null>(null);
  // Without a column, what is selected shows its properties above the layers, which says so.
  const showsSelected = isSelecting && !hasColumn;
  useEffect(() => columnShown.set(hasColumn), [hasColumn]);
  const wasSelecting = useRef(false);
  useEffect(() => {
    if (!isSelecting) leaveSelected();
    // The properties went away, maybe with the focus in them.
    if (wasSelecting.current && !isSelecting) catchFocus(focusStage);
    wasSelecting.current = isSelecting;
  }, [isSelecting]);
  if (isHidden) return null;
  const isOverFilm = place === 'phone' || place === 'side';
  return (
    <Tabs.Root
      className="panels"
      render={<section aria-label="Tools" />}
      orientation={isCompact ? 'horizontal' : 'vertical'}
      value={open}
      onValueChange={(next) => openPanel.set(next as PanelId | null)}
    >
      <Tabs.List className="rail" aria-label="Panels">
        {PANELS.map(({ id, label, icon }) => (
          <Tabs.Tab
            key={id}
            value={id}
            className="rail-tab"
            data-tab={id}
            onPointerDown={() => {
              before.current = openPanel.get();
            }}
            onKeyDown={(event) => {
              const isPress = event.key === 'Enter' || event.key === ' ';
              if (isPress && !event.repeat) before.current = openPanel.get();
            }}
            onClick={() => {
              // The open tab closes its panel, which gives the poster more room.
              if (before.current === id) openPanel.set(null);
              before.current = null;
            }}
          >
            <Icon name={icon} size={20} />
            <span>{label}</span>
            {id === 'layers' && showsSelected && <i className="rail-mark" />}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {PANELS.map(({ id, label, Panel }) => (
        <Tabs.Panel key={id} value={id} className="panel" data-panel={id}>
          <Splitter
            {...(isCompact
              ? { reach: SHEET, label: 'Height of the panel', edge: 'top' }
              : { reach: panel, label: 'Width of the panel', edge: 'right' })}
            measure={({ parentElement }) =>
              isCompact
                ? ((parentElement?.clientHeight ?? 0) / innerHeight) * 100
                : parentElement?.clientWidth
            }
            scale={() => (isCompact ? 100 / innerHeight : 1)}
          />
          <div className="panel-body">
            <div className="panel-head">
              <h2 className="panel-title">{label}</h2>
              {isOverFilm && (
                <IconButton
                  label="Back to the film"
                  onClick={() => {
                    openPanel.set(null);
                    catchFocus(focusFilm);
                  }}
                >
                  <Icon name="X" size={18} />
                </IconButton>
              )}
            </div>
            {id === 'film' && <Begin isAbove />}
            {id === 'film' && place === 'panel' && <Timeline place="panel" />}
            {id === 'layers' && showsSelected && <Selected />}
            <Panel />
          </div>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
