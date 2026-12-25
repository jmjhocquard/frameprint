import type { PosterDoc } from '../doc/document.ts';
import { DocError, num, orNull, record, text } from '../doc/read.ts';
import { readDoc } from '../doc/validate.ts';
import { type FilmScan, isDemo, readFilm, storedFilm } from './film.ts';
import {
  deleteProject,
  readAll,
  readOne,
  readSetting,
  StorageError,
  type StoredProject,
  saveProject,
  updateProject,
  writeSetting,
} from './storage.ts';
import { designOf, filmOf, type Project, type Studio } from './studio.ts';

/* Files */

export const PROJECT_TYPE = 'frameprint-project';
const FILE_VERSION = 1;
/** Larger than the largest film with its pictures, and small enough to open. */
export const MAX_PROJECT_BYTES = 200_000_000;

/** A project as a file: the design and what was read of the film, but not the video. */
export const projectFile = (name: string | null, doc: PosterDoc, film: FilmScan): Blob =>
  new Blob(
    [
      JSON.stringify({
        type: PROJECT_TYPE,
        version: FILE_VERSION,
        name,
        doc,
        film: storedFilm(film),
      }),
    ],
    { type: 'application/json' },
  );

export interface ProjectContent {
  name: string | null;
  doc: PosterDoc;
  film: FilmScan;
}

/** Reads a project file, or throws an error whose message says what is wrong with it. */
export function readProject(source: string): ProjectContent {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new DocError('', 'is damaged or is not a Frameprint project.');
  }
  const fields = record(value, '');
  if (fields.type !== PROJECT_TYPE) throw new DocError('', 'is not a Frameprint project.');
  if (num(1, 1e6)(fields.version, 'version') > FILE_VERSION) {
    throw new DocError(
      '',
      'was made with a newer version of Frameprint. Reload the page to update.',
    );
  }
  return {
    name: orNull(text(200))(fields.name ?? null, 'name'),
    doc: readDoc(fields.doc),
    film: readFilm(fields.film, crypto.randomUUID()),
  };
}

/* The browser's storage */

/** What the list of projects shows. */
export type ProjectEntry = Pick<StoredProject, 'id' | 'name' | 'savedAt' | 'thumb' | 'about'>;

export async function listProjects(): Promise<ProjectEntry[]> {
  const all = await readAll('projects');
  return all
    .map(({ id, name, savedAt, thumb, about }) => ({ id, name, savedAt, thumb, about }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** Waits this long after the last change, so that a drag is not saved at every step. */
const PAUSE = 900;
const LAST = 'last-project';

/**
 * Keeps the open project in the browser as it changes. The demo is kept only once something has
 * been changed, and a film only after it has been read completely.
 */
export class Keeper {
  private readonly studio: Studio;
  private readonly draw: () => Promise<string>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<void> = Promise.resolve();
  /** When the open project was last stored by this page, to notice changes from other tabs. */
  private seen: number | null = null;
  /** Films that are in the store, with the number of their frames at that time. */
  private readonly stored = new Map<string, number>();
  private hasFailed = false;
  /** What the last planned save was for. */
  private planned: readonly unknown[] = [];

  /** `draw` makes the small picture of the poster. */
  constructor(studio: Studio, draw: () => Promise<string>) {
    this.studio = studio;
    this.draw = draw;
    studio.subscribe(() => this.plan());
  }

  private plan() {
    const state = this.studio.getState();
    const { project, job } = state;
    if (project.status !== 'unsaved' || job) return;
    // Pointing at a frame or selecting something also changes the state, but nothing to keep.
    const about = [state.history.present.state, filmOf(state), project];
    if (this.timer && about.every((part, i) => part === this.planned[i])) return;
    this.planned = about;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), PAUSE);
  }

  /** Stores the project now. Calls wait for each other, so that the last state wins. */
  save(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.saving = this.saving.then(() => this.store());
    return this.saving;
  }

  private async store(): Promise<void> {
    const { studio } = this;
    const state = studio.getState();
    const { project } = state;
    const { doc } = designOf(state);
    const film = filmOf(state);
    if (project.status === 'new' || project.status === 'saved' || film.expected !== null) return;
    try {
      const thumb = await this.draw().catch(() => '');
      const savedAt = Date.now();
      // Every project has its own copy of the demo's moments under one name.
      const filmId = isDemo(film) ? `demo-${film.frames.length}` : film.id;
      const about = {
        ...{ title: doc.fields.title, film: film.name },
        count: film.frames.length,
      };
      const { id, name, createdAt } = project;
      const entry: StoredProject = { id, name, createdAt, savedAt, filmId, doc, thumb, about };
      const isNew = this.stored.get(filmId) !== film.frames.length;
      const kept = { id: filmId, ...storedFilm(film) };
      let result = await saveProject(entry, kept, this.seen, isNew);
      if (result === 'conflict') {
        // Another tab has worked on it. Neither version may be lost, so this one becomes a copy.
        const copy = {
          id: crypto.randomUUID(),
          name: `${name ?? (doc.fields.title || 'Untitled')} (copy)`,
        };
        result = await saveProject({ ...entry, ...copy }, kept, null, true);
        if (studio.getState().project.id === id) {
          studio.setProject(copy);
          studio.notify('info', 'This project was changed in another tab, so yours is now a copy.');
        }
      }
      this.stored.set(filmId, film.frames.length);
      this.seen = savedAt;
      this.hasFailed = false;
      const now = studio.getState();
      void writeSetting(LAST, now.project.id);
      // What changed while it was being written is saved next.
      if (designOf(now).doc === doc && filmOf(now) === film) studio.setProject({ status: 'saved' });
      else this.plan();
    } catch (error) {
      studio.setProject({ status: 'failed' });
      // Said once. The state stays visible beside the name of the project.
      if (!this.hasFailed && error instanceof StorageError) studio.notify('error', error.message);
      this.hasFailed = true;
    }
  }

  /** Opens a stored project. Returns whether it could be read. */
  async open(id: string): Promise<boolean> {
    await this.save();
    const entry = await readOne('projects', id);
    const stored = entry && (await readOne('films', entry.filmId));
    if (!entry || !stored) return false;
    const doc = readDoc(entry.doc);
    const film = readFilm(stored, entry.filmId);
    const project: Project = {
      ...{ id: entry.id, name: entry.name, createdAt: entry.createdAt, status: 'saved' },
    };
    this.seen = entry.savedAt;
    this.stored.set(entry.filmId, film.frames.length);
    this.studio.open(project, doc, film);
    void writeSetting(LAST, id);
    return true;
  }

  /** Opens what was open when the page was last closed. */
  async resume(): Promise<boolean> {
    const last = await readSetting(LAST);
    if (typeof last !== 'string') return false;
    // A project that cannot be read any more must not keep the app from starting.
    return this.open(last).catch(() => false);
  }

  /** Puts the content of a project file on screen, as a project of its own. */
  async take({ name, doc, film }: ProjectContent): Promise<void> {
    await this.save();
    this.seen = null;
    const project: Project = {
      ...{ id: crypto.randomUUID(), name, createdAt: Date.now(), status: 'unsaved' },
    };
    this.studio.open(project, doc, film);
  }

  async create(): Promise<void> {
    await this.save();
    this.seen = null;
    await writeSetting(LAST, null);
    await this.studio.create();
  }

  /** Goes on with a copy. The project it was made from stays as it was last saved. */
  async duplicate(): Promise<void> {
    await this.save();
    const { project, history } = this.studio.getState();
    const name = project.name ?? (history.present.state.doc.fields.title || 'Untitled');
    this.seen = null;
    this.studio.setProject({
      ...{ id: crypto.randomUUID(), name: `${name} copy`, createdAt: Date.now() },
      status: 'unsaved',
    });
    await this.save();
  }

  async rename(id: string, name: string): Promise<void> {
    const next = name.trim().slice(0, 200) || null;
    if (this.studio.getState().project.id === id) {
      this.studio.setProject({ name: next, status: 'unsaved' });
      return this.save();
    }
    return updateProject(id, { name: next });
  }

  /** Deletes a stored project for good. If it is the open one, the app starts over. */
  async remove(id: string): Promise<void> {
    const isOpen = this.studio.getState().project.id === id;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.saving;
    await deleteProject(id);
    this.stored.clear();
    if (!isOpen) return;
    this.studio.setProject({ status: 'new' });
    await this.create();
  }
}
