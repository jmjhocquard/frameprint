import { Button } from '@base-ui/react/button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { listProjects, type ProjectEntry, UnkeptError } from '../state/projects.ts';
import { StorageError } from '../state/storage.ts';
import { Icon } from '../ui/Icon.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { keeper, studio, useStudio } from './context.ts';
import { TextInput } from './fields.tsx';
import { chooseFile, openFile, PROJECT_TYPES } from './files.ts';
import { leaveFor } from './leave.ts';
import { Modal } from './Modal.tsx';
import { newProject } from './Toolbar.tsx';
import { TryFilms } from './TryFilms.tsx';
import { dialog, foldFilmPanel, useStepFocus } from './ui.ts';

const dateText = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
const nameOf = ({ name, about }: ProjectEntry) => name ?? (about.title.trim() || 'Untitled');

function Entry(props: { entry: ProjectEntry; onChange: () => Promise<void> }) {
  const { entry, onChange } = props;
  const isOpen = useStudio((state) => state.project.id === entry.id);
  const [name, setName] = useState<string | null>(null);
  const [isDeleting, setDeleting] = useState(false);
  const label = nameOf(entry);
  const place = useRef<HTMLLIElement>(null);
  useStepFocus(place, name !== null ? 'rename' : isDeleting ? 'delete' : null);

  const run = async (work: () => Promise<unknown>) => {
    try {
      await work();
      await onChange();
    } catch (error) {
      studio.notify(
        'error',
        error instanceof StorageError ? error.message : `${label} could not be changed.`,
      );
    }
  };
  const open = async () => {
    await leaveFor(async (isForced) => {
      const isThere = await keeper.open(entry.id, isForced).catch((error) => {
        if (error instanceof UnkeptError) throw error;
        return false;
      });
      if (isThere) {
        dialog.set(null);
        foldFilmPanel();
      } else studio.notify('error', `${label} is damaged and could not be opened.`);
    });
  };

  return (
    <li className="project-entry" ref={place}>
      <Button className="project-open" onClick={() => (isOpen ? dialog.set(null) : void open())}>
        {entry.thumb ? <img src={entry.thumb} alt="" /> : <span className="no-thumb" />}
        <span className="project-words">
          <span className="project-title">{label}</span>
          <span className="secondary">
            {entry.about.film ?? 'Demo film'},{' '}
            {isOpen ? 'open now' : dateText.format(entry.savedAt)}
          </span>
        </span>
      </Button>
      {name !== null ? (
        <form
          className="rename"
          onSubmit={(event) => {
            event.preventDefault();
            setName(null);
            void run(() => keeper.rename(entry.id, name));
          }}
        >
          <TextInput isBare label="New name" value={name} maxLength={200} onChange={setName} />
          <Button className="button" type="submit">
            Rename
          </Button>
        </form>
      ) : isDeleting ? (
        <div className="row">
          <span>Delete for good?</span>
          <Button
            className="button danger"
            onClick={() => {
              // The project beside it takes the keyboard, or the button for a new one.
              const own = place.current;
              const beside = own?.nextElementSibling ?? own?.previousElementSibling;
              const next = (beside ?? own?.parentElement?.nextElementSibling)?.querySelector(
                'button',
              );
              void run(() => keeper.remove(entry.id)).then(() => next?.focus());
            }}
          >
            Delete
          </Button>
          <Button className="button" data-safe onClick={() => setDeleting(false)}>
            Keep
          </Button>
        </div>
      ) : (
        <div className="row">
          <IconButton label={`Rename ${label}`} data-step="rename" onClick={() => setName(label)}>
            <Icon name="PencilSimple" size={16} />
          </IconButton>
          <IconButton
            label={`Delete ${label}`}
            data-step="delete"
            onClick={() => setDeleting(true)}
          >
            <Icon name="Trash" size={16} />
          </IconButton>
        </div>
      )}
    </li>
  );
}

export default function ProjectsDialog() {
  const [entries, setEntries] = useState<ProjectEntry[] | null>(null);
  const [problem, setProblem] = useState('');
  const load = useCallback(async () => {
    try {
      setEntries(await listProjects());
    } catch (error) {
      setEntries([]);
      setProblem(error instanceof StorageError ? error.message : 'The projects cannot be read.');
    }
  }, []);
  useEffect(() => {
    // What is open is shown as it is now, not as it was at the last save.
    void keeper.save().then(load);
  }, [load]);
  return (
    <Modal title="Projects" className="projects">
      <p className="secondary">
        Projects are kept in this browser only. Clearing its data deletes them, so save important
        ones as files.
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      {entries?.length === 0 && !problem && (
        <p>Nothing here yet. A project is kept as soon as you change something.</p>
      )}
      <ul className="project-list">
        {entries?.map((entry) => (
          <Entry key={entry.id} entry={entry} onChange={load} />
        ))}
      </ul>
      <div className="row">
        <Button
          className="button"
          onClick={() => {
            dialog.set(null);
            void newProject();
          }}
        >
          New project
        </Button>
        <Button
          className="button"
          onClick={async () => {
            const file = await chooseFile(PROJECT_TYPES);
            if (!file) return;
            dialog.set(null);
            await openFile(file);
          }}
        >
          Open project file
        </Button>
      </div>
      <section className="dialog-part">
        <h3>Films to try</h3>
        <TryFilms />
      </section>
    </Modal>
  );
}
