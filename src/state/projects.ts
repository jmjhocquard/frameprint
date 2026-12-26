import type { PosterDoc } from '../doc/document.ts';
import { DocError, num, orNull, record, text } from '../doc/read.ts';
import { readDoc } from '../doc/validate.ts';
import { type FilmScan, isDemo, readFilm, storedFilm } from './film.ts';
import {
  deleteProject,
  readAll,
  readOne,
  readSetting,
  renameProject,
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
/** Letters that the name of a project may have, also in a file. */
const MAX_NAME = 200;
/** Larger than the largest film with its pictures, and small enough to open. */
export const MAX_PROJECT_BYTES = 200_000_000;

/** A name that is not too long. The end that tells two projects apart is never cut off. */
const nameOf = (base: string, end = '') => `${base.slice(0, MAX_NAME - end.length)}${end}`;

/** Films that have been checked. They never change, and hold a lot. */
const sound = new WeakSet<FilmScan>();
/** Throws a `DocError` if something could be written but not opened again. */
function check(doc: PosterDoc, film: FilmScan) {
  readDoc(doc);
  if (sound.has(film)) return;
  readFilm(storedFilm(film), film.id);
  sound.add(film);
}

/** A project as a file: the design and what was read of the film, but not the video. */
export function projectFile(name: string | null, doc: PosterDoc, film: FilmScan): Blob {
  check(doc, film);
  const content = {
    ...{ type: PROJECT_TYPE, version: FILE_VERSION },
    ...{ name: name && nameOf(name), doc, film: storedFilm(film) },
  };
  return new Blob([JSON.stringify(content)], { type: 'application/json' });
}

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
    name: orNull(text(MAX_NAME))(fields.name ?? null, 'name'),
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

/**
 * The name that a film is stored under: what it is, which of its moments have been read, and what
 * they look like. Two projects can go on from the same film in different ways, and neither may
 * write over the other.
 */
export function filmKey(film: FilmScan): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  const moments = film.frames.map((f) => [f.time, ...f.average, f.picture.length]);
  for (const letter of moments.join()) {
    const code = letter.charCodeAt(0);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  const hash = [a, b].map((part) => (part >>> 0).toString(36)).join('');
  // Every project has its own copy of the demo's moments under one name.
  return `${isDemo(film) ? 'demo' : film.id}~${film.frames.length}-${hash}`;
}

/** For a fault of ours. Without it, the project would be lost with the next visit. */
export const UNSOUND = 'The last change cannot be stored. Undo it, and the project is kept again.';

/** The poster on screen would be lost, because it could not be kept. */
export class UnkeptError extends Error {}

/** Waits this long after the last change, so that a drag is not saved at every step. */
const PAUSE = 900;
/** Browsers can put off drawing while the page is hidden. Saving must not wait for that. */
const PATIENCE = 3000;
const LAST = 'last-project';

/**
 * Keeps the open project in the browser as it changes. The demo is kept only once something has
 * been changed, and a film only after it has been read completely.
 */
export class Keeper {
  private readonly studio: Studio;
  private readonly draw: () => Promise<string>;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving: Promise<boolean> = Promise.resolve(true);
  private writing: Promise<boolean> = Promise.resolve(true);
  /** When this page last stored or opened each project, to notice changes from other tabs. */
  private readonly seen = new Map<string, number>();
  /** The last small picture of the poster, and whether the poster has changed since. */
  private thumb = { id: '', url: '', isOld: false };
  private hasFailed = false;
  /** What the last planned save was for. */
  private planned: readonly unknown[] = [];

  /** `draw` makes the small picture of the poster. */
  constructor(studio: Studio, draw: () => Promise<string>) {
    this.studio = studio;
    this.draw = draw;
    studio.keep = () => this.save();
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
    this.thumb = { ...this.thumb, isOld: true };
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.save(), PAUSE);
  }

  /** Whether closing the page now would lose something. */
  isAtRisk(): boolean {
    const { status } = this.studio.getState().project;
    return status === 'unsaved' || status === 'failed';
  }

  /** Stores the project now, with a new picture. Returns whether everything has been kept. */
  save(): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.saving = this.saving.then(() => this.store());
    return this.saving;
  }

  private async store(): Promise<boolean> {
    const { id } = this.studio.getState().project;
    if (!this.isAtRisk() && !(this.thumb.isOld && this.thumb.id === id)) return true;
    const before = this.thumb.id === id ? this.thumb.url : '';
    // A change while it is being drawn makes it old again.
    this.thumb = { id, url: before, isOld: false };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(before), PATIENCE);
    });
    const url = await Promise.race([this.draw().catch(() => ''), late]);
    clearTimeout(timer);
    this.thumb = { ...this.thumb, id, url };
    if (this.isAtRisk()) return this.flush();
    // Stored without waiting for the picture, which follows now.
    if (this.studio.getState().project.id === id) {
      await updateProject(id, { thumb: url }).catch(() => undefined);
    }
    return true;
  }

  /**
   * Stores the project at once, with the picture from before. For a page that is about to go. Calls
   * wait for each other, so that the last state wins.
   */
  flush(): Promise<boolean> {
    this.writing = this.writing.then(() => this.write());
    return this.writing;
  }

  private async write(): Promise<boolean> {
    const { studio } = this;
    const state = studio.getState();
    const { project } = state;
    const { doc } = designOf(state);
    const film = filmOf(state);
    if (!this.isAtRisk()) return true;
    if (film.expected !== null) return false;
    try {
      check(doc, film);
      const seen = this.seen.get(project.id) ?? null;
      const savedAt = Math.max(Date.now(), (seen ?? 0) + 1);
      const filmId = filmKey(film);
      const about = {
        ...{ title: doc.fields.title, film: film.name },
        count: film.frames.length,
      };
      const { id, name, createdAt } = project;
      if (this.thumb.id !== id) this.thumb = { id, url: '', isOld: true };
      const thumb = this.thumb.url;
      let entry: StoredProject = { id, name, createdAt, savedAt, filmId, doc, thumb, about };
      const kept = { ...storedFilm(film), id: filmId };
      if ((await saveProject(entry, kept, seen)) === 'conflict') {
        // Another tab has worked on it. Neither version may be lost, so this one becomes a copy.
        const copy = {
          id: crypto.randomUUID(),
          name: nameOf(name ?? (doc.fields.title || 'Untitled'), ' (copy)'),
        };
        entry = { ...entry, ...copy };
        await saveProject(entry, kept, null);
        if (studio.getState().project.id === id) {
          this.thumb = { ...this.thumb, id: copy.id };
          studio.setProject(copy);
          studio.notify('info', 'This project was changed in another tab, so yours is now a copy.');
        }
      }
      this.hasFailed = false;
      this.seen.set(entry.id, savedAt);
      const now = studio.getState();
      if (now.project.id !== entry.id) return false;
      void writeSetting(LAST, entry.id);
      const isSame = now.project.name === entry.name && designOf(now).doc === doc;
      if (isSame && filmOf(now) === film) {
        studio.setProject({ status: 'saved' });
        return true;
      }
      // What changed while it was being written is saved next.
      this.plan();
      return false;
    } catch (error) {
      if (studio.getState().project.id === project.id) studio.setProject({ status: 'failed' });
      // Said once. The state stays visible beside the name of the project.
      if (!this.hasFailed && error instanceof StorageError) studio.notify('error', error.message);
      if (!this.hasFailed && error instanceof DocError) studio.notify('error', UNSOUND);
      this.hasFailed = true;
      return false;
    }
  }

  /** Makes sure that another project can take the place of the open one. */
  private async leave(isForced: boolean): Promise<void> {
    // More than once, since something can change while it is being written.
    for (let i = 0; i < 3; i++) {
      const isKept = await this.save();
      const state = this.studio.getState();
      // Reading that is under way would stop, and what it was to bring would be lost.
      if (state.job) break;
      if (isKept) return;
      if (state.project.status === 'failed' || filmOf(state).expected !== null) break;
    }
    if (!isForced) throw new UnkeptError();
  }

  private async load(id: string) {
    const entry = await readOne('projects', id);
    const stored = entry && (await readOne('films', entry.filmId));
    if (!entry || !stored) return null;
    // Under its key a film is stored with what has been read of it. The demo keeps it, because the
    // open one is not the demo of a new project.
    const [root = ''] = entry.filmId.split('~');
    const film = readFilm(stored, root === 'demo' ? entry.filmId : root);
    return { entry, doc: readDoc(entry.doc), film };
  }

  private show({ entry, doc, film }: NonNullable<Awaited<ReturnType<Keeper['load']>>>) {
    const { id, name, createdAt, savedAt, thumb } = entry;
    this.seen.set(id, savedAt);
    this.thumb = { id, url: thumb, isOld: false };
    this.studio.open({ id, name, createdAt, status: 'saved' }, doc, film);
    void writeSetting(LAST, id);
  }

  /**
   * Opens a stored project. Returns whether it could be read. This, `take` and `create` throw an
   * `UnkeptError` if the poster on screen would be lost, unless they are forced.
   */
  async open(id: string, isForced = false): Promise<boolean> {
    await this.leave(isForced);
    const found = await this.load(id);
    if (found) this.show(found);
    return found !== null;
  }

  /** Opens what was open when the page was last closed, unless something has begun already. */
  async resume(): Promise<boolean> {
    const { id } = this.studio.getState().project;
    const last = await readSetting(LAST);
    if (typeof last !== 'string') return false;
    // A project that cannot be read any more must not keep the app from starting.
    const found = await this.load(last).catch(() => null);
    const { project, job } = this.studio.getState();
    if (!found || job || project.id !== id || project.status !== 'new') return false;
    this.show(found);
    return true;
  }

  /** The next visit begins with the demo. The project stays in the list. */
  forgetLast = (): Promise<void> => writeSetting(LAST, null);

  /**
   * Puts the content of a project file on screen, as a project of its own. One that is `new` is kept
   * only once it has been changed.
   */
  async take(
    { name, doc, film }: ProjectContent,
    isForced = false,
    status: 'unsaved' | 'new' = 'unsaved',
  ): Promise<void> {
    await this.leave(isForced);
    const project: Project = { id: crypto.randomUUID(), name, createdAt: Date.now(), status };
    this.studio.open(project, doc, film);
  }

  async create(isForced = false): Promise<void> {
    await this.leave(isForced);
    await this.forgetLast();
    await this.studio.create();
  }

  /** Goes on with a copy. The project it was made from stays as it was last saved. */
  async duplicate(): Promise<void> {
    await this.save();
    const { project, history } = this.studio.getState();
    const name = project.name ?? (history.present.state.doc.fields.title || 'Untitled');
    this.studio.setProject({
      ...{ id: crypto.randomUUID(), name: nameOf(name, ' copy'), createdAt: Date.now() },
      status: 'unsaved',
    });
    await this.save();
  }

  async rename(id: string, name: string): Promise<void> {
    const next = nameOf(name.trim()) || null;
    if (this.studio.getState().project.id === id) {
      this.studio.setProject({ name: next, status: 'unsaved' });
      await this.save();
      return;
    }
    return renameProject(id, next);
  }

  /** Deletes a stored project for good. If it is the open one, the app starts over. */
  async remove(id: string): Promise<void> {
    const isOpen = this.studio.getState().project.id === id;
    if (isOpen && this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await Promise.all([this.saving, this.writing]);
    await deleteProject(id);
    if (!isOpen) return;
    this.studio.setProject({ status: 'new' });
    await this.create(true);
  }
}
