import { Button } from '@base-ui/react/button';
import { Menu } from '@base-ui/react/menu';
import { useRef, useState } from 'react';
import { defaultDoc } from '../doc/document.ts';
import { resetDesign } from '../doc/edit.ts';
import { download, fileName } from '../state/exports.ts';
import { redoLabel, undoLabel } from '../state/history.ts';
import { projectFile, UNSOUND } from '../state/projects.ts';
import { docOf, filmOf, type Project } from '../state/studio.ts';
import { Icon, type IconName } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { Mark } from '../ui/Mark.tsx';
import { COMPACT, LOW, ROOMY, useMedia } from '../ui/useMedia.ts';
import { keeper, studio, useDoc, usePoster, useStudio } from './context.ts';
import { chooseFile, importFilm, openFile, PROJECT_TYPES } from './files.ts';
import { leaveFor } from './leave.ts';
import { keysOf, MOD, NOT_YET, openExport, saveNow } from './shortcuts.ts';
import { dialog, isColumnOpen, room, useAtom } from './ui.ts';
import { PreviewButton, ViewBar } from './ViewBar.tsx';
import { chooseRoom, resetWorkspace, showColumn } from './workspace.ts';

export const newProject = () => leaveFor((isForced) => keeper.create(isForced));
const openProjectFile = async () => {
  const file = await chooseFile(PROJECT_TYPES);
  if (file) await openFile(file);
};

export function saveProjectFile() {
  const state = studio.getState();
  if (filmOf(state).expected !== null) {
    studio.notify('info', 'The film is still being read. Save the file once it is done.');
    return;
  }
  const doc = docOf(state);
  const name = state.project.name ?? doc.fields.title;
  try {
    download(projectFile(state.project.name, doc, filmOf(state)), fileName(name, 'frameprint'));
  } catch {
    studio.notify('error', UNSOUND);
  }
}

const STATUS: Record<Project['status'], string> = {
  ...{ new: '', unsaved: 'Saving…', saved: 'Saved in this browser', failed: 'Not saved' },
};

/** The name of the project. A click turns it into a field. */
function ProjectName() {
  const project = useStudio((state) => state.project);
  const { fields } = useDoc();
  const [draft, setDraft] = useState<string | null>(null);
  const isDone = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const name = project.name ?? (fields.title.trim() || 'Untitled');
  const finish = (isKept: boolean) => {
    // Enter and Escape remove the field, which also takes the focus away from it.
    if (isDone.current) return;
    isDone.current = true;
    if (isKept && draft !== null && draft.trim() !== name) {
      void keeper.rename(project.id, draft);
    }
    setDraft(null);
  };
  return (
    <div className="project">
      {draft === null ? (
        <Button
          ref={button}
          className="project-name"
          title="Rename project"
          onClick={() => {
            isDone.current = false;
            setDraft(name);
          }}
        >
          <span className="visually-hidden">Project: </span>
          {name}
        </Button>
      ) : (
        <input
          className="text-input project-field"
          aria-label="Project name"
          // The field stands where the button was that opened it.
          // biome-ignore lint/a11y/noAutofocus: the click asked for exactly this field
          autoFocus
          maxLength={200}
          value={draft}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' && event.key !== 'Escape') return;
            event.stopPropagation();
            finish(event.key === 'Enter');
            // The button is back once this change has been drawn.
            requestAnimationFrame(() => button.current?.focus());
          }}
        />
      )}
      <span className="project-status" data-failed={project.status === 'failed' || undefined}>
        {STATUS[project.status]}
      </span>
    </div>
  );
}

function Item(props: { icon: IconName; label: string; keys?: string; onClick: () => void }) {
  return (
    <Menu.Item className="menu-item" onClick={props.onClick}>
      <Icon name={props.icon} size={16} />
      {props.label}
      {props.keys && <kbd>{props.keys}</kbd>}
    </Menu.Item>
  );
}

/** The colors of the open film in the sign of the app: as many as can be told apart in it. */
const STRIPES = 4;
const DEMO_STRIPES = ['#1f5a74', '#d99a3d', '#9c3b56', '#2f4a3a'];
function useStripes(): readonly string[] {
  const palette = usePoster()?.scene.palette ?? [];
  if (palette.length === 0) return DEMO_STRIPES;
  const last = palette.length - 1;
  const at = (i: number) => Math.round((i * last) / (STRIPES - 1));
  return Array.from({ length: STRIPES }, (_, i) => palette[at(i)]?.hex ?? '');
}

export function Toolbar() {
  const history = useStudio((state) => state.history);
  const isBusy = useStudio((state) => state.job?.kind === 'import');
  const isReading = useStudio((state) => filmOf(state).expected !== null);
  const hasFilm = useStudio((state) => filmOf(state).name !== null);
  const isCompact = useMedia(COMPACT);
  const isLow = useMedia(LOW);
  const isRoomy = useMedia(ROOMY);
  const hasColumn = useAtom(isColumnOpen);
  const light = useAtom(room);
  const stripes = useStripes();
  const undone = undoLabel(history);
  const redone = redoLabel(history);
  return (
    <header className="toolbar">
      <h1 className="visually-hidden">Frameprint</h1>
      <Menu.Root>
        <Menu.Trigger className="brand" aria-label="Frameprint menu">
          <Mark colors={stripes} size={22} />
          <span className="wordmark">Frameprint</span>
          <Icon name="CaretDown" size={12} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className="positioner" sideOffset={4} align="start">
            <Menu.Popup className="menu">
              <Item icon="Plus" label="New project" onClick={() => void newProject()} />
              <Item icon="Cards" label="Projects…" onClick={() => dialog.set('projects')} />
              <Item
                icon="FolderOpen"
                label="Open project file…"
                onClick={() => void openProjectFile()}
              />
              <Menu.Separator className="menu-line" />
              <Item
                icon="FloppyDisk"
                label="Save now"
                keys={keysOf(MOD, 'S')}
                onClick={() => void saveNow()}
              />
              <Item icon="DownloadSimple" label="Save as file" onClick={saveProjectFile} />
              <Item icon="Copy" label="Duplicate" onClick={() => void keeper.duplicate()} />
              <Menu.Separator className="menu-line" />
              <Item
                icon="FilmStrip"
                label="Import film…"
                keys={keysOf(MOD, 'O')}
                onClick={() => void importFilm()}
              />
              {hasFilm && (
                <Item
                  icon="LinkBreak"
                  label="Go back to Low Light Ferry"
                  onClick={() => void studio.closeFilm()}
                />
              )}
              <Item
                icon="ArrowCounterClockwise"
                label="Reset the design"
                onClick={() => studio.edit('Reset the design', resetDesign(defaultDoc()))}
              />
              <Menu.Separator className="menu-line" />
              <Item
                icon={light === 'dark' ? 'Sun' : 'Moon'}
                label={light === 'dark' ? 'Light room' : 'Dark room'}
                onClick={() => chooseRoom(light === 'dark' ? 'light' : 'dark')}
              />
              {isRoomy && !isLow && (
                <Item
                  icon="SidebarSimple"
                  label={
                    hasColumn ? 'Properties in the Layers panel' : 'Properties beside the poster'
                  }
                  onClick={() => showColumn(!hasColumn)}
                />
              )}
              <Item icon="Layout" label="Reset the workspace" onClick={resetWorkspace} />
              <Item
                icon="Keyboard"
                label="Keyboard shortcuts"
                onClick={() => dialog.set('shortcuts')}
              />
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <ProjectName />
      <div className="toolbar-group">
        <IconButton
          label={undone ? `Undo ${undone.toLowerCase()}` : 'Undo'}
          shortcut={keysOf(MOD, 'Z')}
          disabled={!undone && !isBusy}
          onClick={studio.undo}
        >
          <Icon name="ArrowUUpLeft" size={18} />
        </IconButton>
        <IconButton
          label={redone ? `Redo ${redone.toLowerCase()}` : 'Redo'}
          shortcut={keysOf(MOD, 'Shift', 'Z')}
          disabled={!redone}
          onClick={studio.redo}
        >
          <Icon name="ArrowUUpRight" size={18} />
        </IconButton>
      </div>
      <div className="toolbar-group actions">
        {!isCompact && !isLow && <ViewBar side="bottom" />}
        {(!isCompact || isLow) && <PreviewButton />}
        {isCompact ? (
          <IconButton label="Import film" onClick={() => void importFilm()}>
            <Icon name="FilmStrip" size={18} />
          </IconButton>
        ) : (
          <Button className="button" onClick={() => void importFilm()}>
            Import film
          </Button>
        )}
        <Button
          className="button primary"
          disabled={isReading}
          focusableWhenDisabled
          title={isReading ? NOT_YET : undefined}
          onClick={openExport}
        >
          Export
        </Button>
      </div>
    </header>
  );
}
