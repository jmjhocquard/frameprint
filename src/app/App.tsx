import '../styles/studio.css';
import { Button } from '@base-ui/react/button';
import { Tabs } from '@base-ui/react/tabs';
import { Tooltip } from '@base-ui/react/tooltip';
import { Component, type DragEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { readSetting } from '../state/storage.ts';
import { filmOf } from '../state/studio.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { roomLight } from '../ui/room.ts';
import { COMPACT, LOW, useMedia } from '../ui/useMedia.ts';
import {
  fonts,
  keeper,
  markedFrame,
  studio,
  useDoc,
  useFonts,
  usePoster,
  useStudio,
} from './context.ts';
import ExportDialog from './ExportDialog.tsx';
import { openFile, VIDEO_TYPES } from './files.ts';
import { Inspector } from './Inspector.tsx';
import { LeaveDialog } from './LeaveDialog.tsx';
import { DemoNote, Notices } from './Notices.tsx';
import ProjectsDialog from './ProjectsDialog.tsx';
import { ArtworkPanel } from './panels/Artwork.tsx';
import { ColorPanel } from './panels/Color.tsx';
import { LayersPanel } from './panels/Layers.tsx';
import { LayoutPanel } from './panels/Layout.tsx';
import { LooksPanel } from './panels/Looks.tsx';
import { TypePanel } from './panels/Type.tsx';
import { WordsPanel } from './panels/Words.tsx';
import ShortcutsDialog from './ShortcutsDialog.tsx';
import { Stage } from './Stage.tsx';
import { shortcutFor } from './shortcuts.ts';
import { heightWithin, Timeline } from './Timeline.tsx';
import { saveProjectFile, Toolbar } from './Toolbar.tsx';
import {
  dialog,
  filmHeight,
  isPreview,
  isStarting,
  openPanel,
  singleKeys,
  useAtom,
  type ViewId,
} from './ui.ts';

/** From here on the inspector has a column of its own. Below, it is one of the panels. */
const ROOMY = '(min-width: 1280px)';

const PANELS: readonly { id: ViewId; label: string; icon: IconName; Panel: () => ReactNode }[] = [
  { id: 'looks', label: 'Looks', icon: 'Cards', Panel: LooksPanel },
  { id: 'artwork', label: 'Artwork', icon: 'SquaresFour', Panel: ArtworkPanel },
  { id: 'color', label: 'Color', icon: 'Palette', Panel: ColorPanel },
  { id: 'type', label: 'Type', icon: 'TextAa', Panel: TypePanel },
  { id: 'layout', label: 'Layout', icon: 'Layout', Panel: LayoutPanel },
  { id: 'words', label: 'Words', icon: 'Article', Panel: WordsPanel },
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
    singleKeys.set((await readSetting('single-keys')) !== false);
    const height = await readSetting('film-height');
    if (typeof height === 'number') filmHeight.set(heightWithin(height));
    // The project opens without its imported fonts too, and says which ones are missing.
    await fonts.restoreLocal().catch(() => undefined);
    await keeper.resume();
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

function Workspace() {
  const frame = useStudio(markedFrame);
  const summary = useStudio((state) => state.summary);
  const isCompact = useMedia(COMPACT);
  const isRoomy = useMedia(ROOMY);
  const isLow = useMedia(LOW);
  const isAlone = useAtom(isPreview);
  const [isDropping, setDropping] = useState(false);
  const activity = useActivity();
  const exit = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void begin();
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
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
    // Firefox leaves a control where it is as long as a part of it can be seen.
    const show = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.matches(':focus-visible')) return;
      if (target.closest('.panel, .inspector')) target.scrollIntoView({ block: 'nearest' });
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

  const wasAlone = useRef(false);
  useEffect(() => {
    if (isAlone) exit.current?.focus();
    else if (wasAlone.current) document.querySelector<HTMLElement>('[data-preview]')?.focus();
    wasAlone.current = isAlone;
  }, [isAlone]);

  const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only for dropping files; the toolbar opens the same ones
    <div
      className="workspace"
      style={roomLight(frame)}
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
      <Panels {...{ isCompact, isRoomy, isLow, isHidden: isAlone }} />
      <main className="stage-area">
        <Stage />
        <DemoNote />
        <Notices />
      </main>
      {!isAlone && isRoomy && (
        <aside className="inspector" aria-label="Properties">
          <Inspector />
        </aside>
      )}
      {!isAlone && !isCompact && !isLow && (
        <section className="timeline" aria-label="Film">
          <Timeline />
        </section>
      )}
      {isDropping && (
        <div className="drop-note" aria-hidden="true">
          Drop a video, a project, presets or a font
        </div>
      )}
      <Dialogs />
    </div>
  );
}

function Panels(props: {
  isCompact: boolean;
  isRoomy: boolean;
  isLow: boolean;
  isHidden: boolean;
}) {
  const { isCompact, isRoomy, isLow, isHidden } = props;
  const wanted = useAtom(openPanel);
  const isSelecting = useStudio((state) => state.selected.length > 0);
  /** What was open before a click or a key press, to tell the second one on a tab from the first. */
  const before = useRef<ViewId | null>(null);
  const views = [
    ...PANELS,
    ...(isRoomy
      ? []
      : [
          {
            ...{ id: 'selected', label: isSelecting ? 'Selected' : 'Format', Panel: Inspector },
            icon: isSelecting ? 'SlidersHorizontal' : 'FrameCorners',
          } as const,
        ]),
    ...(isCompact || isLow
      ? [{ id: 'film', label: 'Film', icon: 'FilmStrip', Panel: Timeline } as const]
      : []),
  ];
  // A window that has grown shows these two in places of their own.
  const open = views.some(({ id }) => id === wanted) ? wanted : null;
  if (isHidden) return null;
  return (
    <Tabs.Root
      className="panels"
      render={<section aria-label="Tools" />}
      orientation={isCompact ? 'horizontal' : 'vertical'}
      value={open}
      onValueChange={(next) => openPanel.set(next as ViewId | null)}
    >
      <Tabs.List className="rail" aria-label="Panels">
        {views.map(({ id, label, icon }) => (
          <Tabs.Tab
            key={id}
            value={id}
            className="rail-tab"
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
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {views.map(({ id, label, Panel }) => (
        <Tabs.Panel key={id} value={id} className="panel" data-panel={id}>
          <h2 className={id === 'film' ? 'visually-hidden' : 'panel-title'}>{label}</h2>
          <Panel />
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
